/**
 * P0.2 — runs the signal rules (signalState.ts): probes /fleet-core/ping, watches the app's own
 * server requests, and listens to the phone's online/offline hints. One instance for the app.
 */
import {
  initialSignal,
  isNetworkError,
  NeedsSignalError,
  nextSignal,
  probeDelay,
  SIGNAL_LIMITS,
  type SignalEvent,
  type SignalState,
} from './signalState';
import { gateDecision, headersOf, isGatedWrite, isOutboxSending } from './actionGate';

export interface SignalMonitorDeps {
  /** The real fetch (never the observed one). */
  fetch: typeof fetch;
  pingUrl: string;
  headers?: Record<string, string>;
  now?: () => number;
  setTimeout?: typeof setTimeout;
  clearTimeout?: typeof clearTimeout;
  isVisible?: () => boolean;
}

/** Only the app's own reads count; photo storage uploads/downloads never do. */
export function isObservedUrl(url: string, pingUrl: string): boolean {
  if (!url || url.startsWith(pingUrl)) return false;
  if (/\/storage\/v1\//.test(url)) return false;
  return /\/(functions|rest|auth)\/v1\//.test(url);
}

export class SignalMonitor {
  private state: SignalState;
  private listeners = new Set<() => void>();
  private probeTimer: ReturnType<typeof setTimeout> | null = null;
  private probing = false;
  private started = false;
  /** Last time the app went to the background (reads across it are not timed). */
  private lastHiddenAt = -Infinity;
  private readonly d: Required<SignalMonitorDeps>;

  constructor(deps: SignalMonitorDeps, phoneOnline = true) {
    this.d = {
      headers: {},
      now: () => Date.now(),
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      isVisible: () => typeof document === 'undefined' || document.visibilityState !== 'hidden',
      ...deps,
    };
    this.state = initialSignal(phoneOnline, this.d.now());
  }

  getState = (): SignalState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  dispatch(e: SignalEvent): void {
    const prev = this.state;
    const next = nextSignal(prev, e, this.d.now());
    if (next === prev) return;
    this.state = next;
    if (next.status !== prev.status) {
      this.listeners.forEach((fn) => fn());
      if (!this.probing) this.schedule(true);
    }
  }

  /** One probe: 2 s limit, no user data. Any answer below 500 means the server is reachable. */
  async probe(asked = false): Promise<void> {
    if (this.probing) return;
    this.probing = true;
    const started = this.d.now();
    const ctrl = new AbortController();
    const timer = this.d.setTimeout(() => ctrl.abort(), SIGNAL_LIMITS.probeMs);
    try {
      const res = await this.d.fetch(this.d.pingUrl, {
        method: 'GET',
        headers: this.d.headers,
        cache: 'no-store',
        signal: ctrl.signal,
      });
      if (res.status >= 500) this.dispatch({ type: 'probe_fail' });
      else this.dispatch({ type: 'probe_ok', ms: this.d.now() - started, asked });
    } catch {
      this.dispatch({ type: 'probe_fail' });
    } finally {
      this.d.clearTimeout(timer);
      this.probing = false;
      this.schedule();
    }
  }

  /** Next probe for the current state: offline 15 s, slow now, online 30 s while in front. */
  schedule(justChanged = false): void {
    if (!this.started) return;
    if (this.probeTimer) this.d.clearTimeout(this.probeTimer);
    this.probeTimer = null;
    const status = this.state.status;
    if (status === 'online' && !this.d.isVisible()) return;
    let delay = probeDelay(status, justChanged);
    // Recovery: the second success must come at least 5 s after the first.
    if (status === 'offline' && this.state.lastOkAt !== null) {
      delay = Math.min(delay, Math.max(0, SIGNAL_LIMITS.recoverGapMs - (this.d.now() - this.state.lastOkAt)));
    }
    this.probeTimer = this.d.setTimeout(() => {
      this.probeTimer = null;
      void this.probe();
    }, delay);
  }

  /**
   * The driver asked (Try again, the sign-in screen): probe now and trust one good answer.
   * Resolves with the status after the check.
   */
  async checkNow(): Promise<SignalState['status']> {
    if (this.probeTimer) this.d.clearTimeout(this.probeTimer);
    this.probeTimer = null;
    // A probe already running would not count as asked: wait for it, then ask.
    for (let i = 0; this.probing && i < 30; i++) await new Promise((r) => this.d.setTimeout(r, 100));
    await this.probe(true);
    return this.state.status;
  }

  /** Probe now (phone online event, app back in front, "Send now"). */
  probeNow(): void {
    if (this.probeTimer) this.d.clearTimeout(this.probeTimer);
    this.probeTimer = null;
    void this.probe();
  }

  /** Watches one of the app's requests. Call with the real fetch's promise. */
  observe(url: string, method: string, run: () => Promise<Response>): Promise<Response> {
    if (!isObservedUrl(url, this.d.pingUrl)) return run();
    const isRead = method === 'GET' || method === 'HEAD';
    const started = this.d.now();
    // A phone in the background pauses the app: a read that spans that pause says nothing
    // about the signal, so it is neither Slow nor Offline.
    const wasHidden = () => !this.d.isVisible() || this.lastHiddenAt >= started;
    let overran = false;
    const overrun = isRead
      ? this.d.setTimeout(() => {
          overran = true;
          if (!wasHidden()) this.dispatch({ type: 'read_overrun' });
        }, SIGNAL_LIMITS.offlineReadMs)
      : null;
    return run().then(
      (res) => {
        if (overrun) this.d.clearTimeout(overrun);
        if (isRead && !overran && res.status < 500 && !wasHidden()) this.dispatch({ type: 'read_ok', ms: this.d.now() - started });
        return res;
      },
      (err) => {
        if (overrun) this.d.clearTimeout(overrun);
        if (isNetworkError(err) && !(err as { name?: string })?.name?.includes('Abort')) {
          this.dispatch({ type: 'request_network_error' });
          this.probeNow();
        }
        throw err;
      },
    );
  }

  /** One online-only action: past the 8 s limit it is stopped and the driver told "Needs signal". */
  private withActionBudget(realFetch: typeof fetch, input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const ctrl = new AbortController();
    const outer = init?.signal ?? (typeof Request !== 'undefined' && input instanceof Request ? input.signal : null);
    if (outer?.aborted) ctrl.abort();
    else outer?.addEventListener('abort', () => ctrl.abort(), { once: true });
    let timedOut = false;
    const timer = this.d.setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, SIGNAL_LIMITS.actionMs);
    return realFetch(input, { ...init, signal: ctrl.signal }).then(
      (res) => {
        this.d.clearTimeout(timer);
        return res;
      },
      (err) => {
        this.d.clearTimeout(timer);
        if (timedOut) {
          this.probeNow();
          throw new NeedsSignalError();
        }
        if (isNetworkError(err) && !outer?.aborted) {
          this.dispatch({ type: 'request_network_error' });
          this.probeNow();
          throw new NeedsSignalError();
        }
        throw err;
      },
    );
  }

  start(win: Window & typeof globalThis = window): () => void {
    if (this.started) return () => undefined;
    this.started = true;
    const onOffline = () => this.dispatch({ type: 'phone_offline' });
    const onOnline = () => {
      this.dispatch({ type: 'phone_online' });
      this.probeNow();
    };
    const onVisible = () => {
      if (!this.d.isVisible()) this.lastHiddenAt = this.d.now();
      else this.probeNow();
    };
    win.addEventListener('offline', onOffline);
    win.addEventListener('online', onOnline);
    win.document?.addEventListener('visibilitychange', onVisible);

    // Watch the app's own requests (one wrapper, no caller changes).
    const realFetch = win.fetch.bind(win);
    const observed: typeof fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
      // P1.6: an online-only action is refused at once with no signal, and gets 8 s otherwise.
      const gate = gateDecision(isGatedWrite(url, method, headersOf(input, init)), this.state.status, isOutboxSending());
      if (gate === 'refuse') return Promise.reject(new NeedsSignalError());
      if (gate === 'budget') return this.observe(url, method, () => this.withActionBudget(realFetch, input, init));
      return this.observe(url, method, () => realFetch(input, init));
    };
    win.fetch = observed;

    this.probeNow();
    return () => {
      this.started = false;
      if (this.probeTimer) this.d.clearTimeout(this.probeTimer);
      win.removeEventListener('offline', onOffline);
      win.removeEventListener('online', onOnline);
      win.document?.removeEventListener('visibilitychange', onVisible);
      if (win.fetch === observed) win.fetch = realFetch;
    };
  }
}
