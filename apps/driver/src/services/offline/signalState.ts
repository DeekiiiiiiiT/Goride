/**
 * P0.2 — real signal state (plan 4.3). Pure rules; the timers and fetches live in signalMonitor.ts.
 *
 *  offline  ← the phone says offline · a read runs past 4 s · two probe failures · the first probe
 *             after "slow" fails
 *  slow     ← an online read takes 2.5–4 s (a probe starts at once)
 *  online   ← two probe successes at least 5 s apart after being offline · a quick read / probe
 *             while online or slow · one probe success the driver asked for (Try again, the
 *             sign-in screen's re-check)
 * A phone "online" event only starts a probe; it never turns the app online by itself.
 */

export type SignalStatus = 'online' | 'slow' | 'offline';

export const SIGNAL_LIMITS = {
  /** Probe: GET /fleet-core/ping. */
  probeMs: 2_000,
  /** A read slower than this is "slow". */
  slowReadMs: 2_500,
  /** A read past this means offline (also the screen-read budget). */
  offlineReadMs: 4_000,
  /** Quiet background refresh. */
  backgroundReadMs: 6_000,
  /** A Group-3 action the driver tapped. */
  actionMs: 8_000,
  /** Recovery: two probe successes at least this far apart. */
  recoverGapMs: 5_000,
  /** Probe cadence. */
  probeEveryOfflineMs: 15_000,
  probeEveryOnlineMs: 30_000,
} as const;

export interface SignalState {
  status: SignalStatus;
  /** Probe successes since going offline (recovery needs 2, ≥5 s apart). */
  okCount: number;
  lastOkAt: number | null;
  /** Consecutive failures while online (2 → offline). */
  failCount: number;
  /** Last time the status changed. */
  changedAt: number;
}

export type SignalEvent =
  | { type: 'phone_offline' }
  | { type: 'phone_online' }
  /** `asked`: the driver asked (Try again / sign-in re-check): one success is enough. */
  | { type: 'probe_ok'; ms: number; asked?: boolean }
  | { type: 'probe_fail' }
  /** A real read finished (ok) after `ms`. */
  | { type: 'read_ok'; ms: number }
  /** A read is still running past the offline limit, or failed for network reasons. */
  | { type: 'read_overrun' }
  | { type: 'request_network_error' };

export function initialSignal(phoneOnline: boolean, now = Date.now()): SignalState {
  return { status: phoneOnline ? 'online' : 'offline', okCount: 0, lastOkAt: null, failCount: 0, changedAt: now };
}

function to(s: SignalState, status: SignalStatus, now: number, patch: Partial<SignalState> = {}): SignalState {
  return {
    ...s,
    ...patch,
    status,
    changedAt: status === s.status ? s.changedAt : now,
  };
}

const goOffline = (s: SignalState, now: number) => to(s, 'offline', now, { okCount: 0, lastOkAt: null, failCount: 0 });

export function nextSignal(s: SignalState, e: SignalEvent, now = Date.now()): SignalState {
  switch (e.type) {
    case 'phone_offline':
      return goOffline(s, now);

    case 'phone_online':
      return s; // only a probe can bring the app online

    case 'read_overrun':
      return goOffline(s, now);

    case 'request_network_error':
      if (s.status === 'offline') return s;
      if (s.status === 'slow') return goOffline(s, now);
      return s.failCount + 1 >= 2 ? goOffline(s, now) : { ...s, failCount: s.failCount + 1 };

    case 'read_ok':
      if (s.status === 'offline') return s; // recovery is by probes only
      if (e.ms > SIGNAL_LIMITS.offlineReadMs) return goOffline(s, now);
      if (e.ms > SIGNAL_LIMITS.slowReadMs) return to(s, 'slow', now, { failCount: 0 });
      return to(s, 'online', now, { failCount: 0 });

    case 'probe_fail':
      if (s.status === 'slow') return goOffline(s, now);
      if (s.status === 'offline') return { ...s, okCount: 0, lastOkAt: null };
      return s.failCount + 1 >= 2 ? goOffline(s, now) : { ...s, failCount: s.failCount + 1 };

    case 'probe_ok': {
      if (s.status === 'offline') {
        // Phone checklist (18 Dec): Try again must not look dead for ~35 s once signal is back.
        if (e.asked) return to(s, 'online', now, { okCount: 0, lastOkAt: null, failCount: 0 });
        if (s.lastOkAt !== null && now - s.lastOkAt < SIGNAL_LIMITS.recoverGapMs) return s; // too soon to count
        const okCount = s.okCount + 1;
        if (okCount >= 2) return to(s, 'online', now, { okCount: 0, lastOkAt: null, failCount: 0 });
        return { ...s, okCount, lastOkAt: now };
      }
      // The probe reads no database, so it proves the server is reachable, not that reads are
      // quick: Slow stays until a real read comes back within 2.5 s.
      if (s.status === 'slow') return s.failCount ? { ...s, failCount: 0 } : s;
      if (e.ms > SIGNAL_LIMITS.slowReadMs) return to(s, 'slow', now, { failCount: 0 });
      return s.failCount ? { ...s, failCount: 0 } : s;
    }
  }
}

/** The one shared label (4.6). */
export function signalLabel(status: SignalStatus): string | null {
  if (status === 'offline') return 'Offline';
  if (status === 'slow') return 'Slow signal — showing the saved copy';
  return null;
}

/** When the next probe should run (ms from now). Entering Slow probes at once, then every 15 s. */
export function probeDelay(status: SignalStatus, justChanged = false): number {
  if (status === 'slow') return justChanged ? 0 : SIGNAL_LIMITS.probeEveryOfflineMs;
  if (status === 'offline') return SIGNAL_LIMITS.probeEveryOfflineMs;
  return SIGNAL_LIMITS.probeEveryOnlineMs;
}

export const NEEDS_SIGNAL_MESSAGE = 'Needs signal — nothing was changed. Your details are still here. Try again.';

export class NeedsSignalError extends Error {
  readonly code = 'NEEDS_SIGNAL';
  constructor() {
    super(NEEDS_SIGNAL_MESSAGE);
    this.name = 'NeedsSignalError';
  }
}

/**
 * Run one online-only job inside a time budget (default: the 8 s Group-3 limit). The job gets an
 * AbortSignal; past the budget it is aborted and the caller gets NeedsSignalError.
 */
export async function withSignalBudget<T>(
  job: (signal: AbortSignal) => Promise<T>,
  budgetMs: number = SIGNAL_LIMITS.actionMs,
): Promise<T> {
  const ctrl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      ctrl.abort();
      reject(new NeedsSignalError());
    }, budgetMs);
  });
  try {
    return await Promise.race([job(ctrl.signal), timeout]);
  } catch (e) {
    if (ctrl.signal.aborted || isNetworkError(e)) throw new NeedsSignalError();
    throw e;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * The server answered with a refusal (api.ts throws "Failed to fetch vehicles" etc. on an HTTP error),
 * not a lost connection — the browser's own message is just "Failed to fetch".
 */
export function isServerRefusal(e: unknown): boolean {
  const err = e as { message?: string; status?: number } | null;
  // Only "not for you" (403) or "not there" (404). A sign-in problem (401) or an outage (5xx) is
  // not an answer: the saved copy stays.
  if (err?.status !== 403 && err?.status !== 404) return false;
  return /^Failed to fetch \w/.test(String(err?.message || ''));
}

/** fetch() threw because there is no connection (not an HTTP error answer). */
export function isNetworkError(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  const name = (e as { name?: string }).name;
  const msg = String((e as { message?: string }).message || '');
  return (
    name === 'AbortError' ||
    (name === 'TypeError' && /fetch|network|load failed|internet/i.test(msg)) ||
    /Failed to fetch|NetworkError|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|name resolution/i.test(msg)
  );
}
