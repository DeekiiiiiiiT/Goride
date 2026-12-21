/**
 * Pull from T-Tag: page side of the Roam extension flow (plan docs/plans/ttag-pull.md §5–6).
 * The Fleet page asks the server to start, hands the one-time ticket to the extension,
 * then shows progress and the server's summary. It never sees the T-Tag password.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { API_ENDPOINTS } from '../../../services/apiConfig';
import { publicAnonKey } from '../../../utils/supabase/info';
import {
  ttagPullApi,
  TtagPullError,
  type TtagPullStatus,
  type TtagSummary,
} from '../../../services/ttagPullApi';
import { rangeLabel, whenLabel } from './ttagPullFormat';

const CHANNEL = 'roam-ttag';

export type ProblemKind = 'signed_out' | 'site_down' | 'site_changed' | 'too_old' | 'paused' | 'limit' | 'extension_busy' | 'extension_failed' | 'extension_reload';

export type TtagOverlay =
  | null
  | { kind: 'extension'; variant: 'normal' | 'unsupported' | 'not_found' }
  | { kind: 'progress'; runId: string; range: string; step: 1 | 2 | 3; label: string; pct: number }
  | { kind: 'summary'; summary: TtagSummary; range: string }
  | { kind: 'problem'; problem: ProblemKind; body?: string };

export function browserKind(): 'chrome' | 'edge' | 'other' {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent;
  if (/Edg\//.test(ua)) return 'edge';
  if (/Chrome\//.test(ua) && !/OPR\/|Firefox\//.test(ua)) return 'chrome';
  return 'other';
}

export function extensionStoreUrl(): string {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
  const edge = browserKind() === 'edge';
  return (edge ? env.VITE_TTAG_EXTENSION_EDGE_URL : env.VITE_TTAG_EXTENSION_CHROME_URL)
    || env.VITE_TTAG_EXTENSION_CHROME_URL
    || 'https://chromewebstore.google.com/search/Roam%20Fleet';
}

function post(type: string, extra: Record<string, unknown> = {}) {
  window.postMessage({ channel: CHANNEL, type, requestId: String(Date.now()), ...extra }, window.location.origin);
}

/** Ask the bridge for its version (and whether it is mid-pull); null when the extension is not there. */
export function pingExtension(timeoutMs = 900): Promise<{ version: string; busy: boolean; stale?: boolean } | null> {
  return new Promise((resolve) => {
    const requestId = `ping-${Date.now()}`;
    const done = (v: { version: string; busy: boolean; stale?: boolean } | null) => {
      window.removeEventListener('message', onMsg);
      clearTimeout(timer);
      resolve(v);
    };
    const onMsg = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const msg = event.data as { channel?: string; type?: string; requestId?: string; extensionVersion?: string; version?: string; busy?: boolean; stale?: boolean };
      if (!msg || msg.channel !== CHANNEL || msg.type !== 'ROAM_TTAG_PONG') return;
      done({ version: String(msg.extensionVersion ?? msg.version ?? '0.0.0'), busy: msg.busy === true, stale: msg.stale === true });
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    window.addEventListener('message', onMsg);
    window.postMessage({ channel: CHANNEL, type: 'ROAM_TTAG_PING', requestId }, window.location.origin);
  });
}

function problemFromStopReason(reason: string | null | undefined): ProblemKind | null {
  if (reason === 'signed_out') return 'signed_out';
  if (reason === 'site_down') return 'site_down';
  if (reason === 'site_changed') return 'site_changed';
  if (reason === 'paused') return 'paused';
  return null;
}

function limitBody(err: TtagPullError): string {
  const reason = String(err.body.reason ?? '');
  const next = whenLabel(typeof err.body.nextAllowedAt === 'string' ? err.body.nextAllowedAt : null);
  const tail = next ? ` Next pull: ${next}.` : '';
  if (reason === 'gap') return `Pulls need a gap between them.${tail}`;
  if (reason === 'day') return `You've used today's pulls.${tail}`;
  if (reason === 'week') return `You've used this week's pulls.${tail}`;
  if (reason === 'month') return `You've used this month's pulls.${tail}`;
  return `Too many fleets are pulling right now.${next ? ` Try again at ${next}.` : ' Try again soon.'}`;
}

export function useTtagPull({ onFinished }: { onFinished?: () => void } = {}) {
  const [status, setStatus] = useState<TtagPullStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [overlay, setOverlayState] = useState<TtagOverlay>(null);
  const overlayRef = useRef<TtagOverlay>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const [starting, setStarting] = useState(false);
  const runRef = useRef<{ runId: string; range: string } | null>(null);
  /** True while Cancel is closing the run, so the extension's "ticket no longer valid" isn't shown as a failure. */
  const cancellingRef = useRef(false);
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;

  /** Open/close a pop-up while remembering the button that opened it. */
  const setOverlay = useCallback((next: TtagOverlay | ((cur: TtagOverlay) => TtagOverlay)) => {
    const cur = overlayRef.current;
    const value = typeof next === 'function' ? next(cur) : next;
    if (value && !cur && !openerRef.current) {
      const active = document.activeElement;
      openerRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
    } else if (!value && cur) {
      const opener = openerRef.current;
      openerRef.current = null;
      if (opener?.isConnected) {
        let tries = 0;
        const restore = () => {
          if (!opener.isConnected || tries++ > 120) return;
          const openDialog = document.querySelector(
            '[data-slot="dialog-content"]:not([data-state="closed"]), [data-slot="sheet-content"]:not([data-state="closed"])',
          );
          if (openDialog) {
            requestAnimationFrame(restore);
            return;
          }
          opener.focus();
          if (document.activeElement !== opener) requestAnimationFrame(restore);
        };
        requestAnimationFrame(restore);
      }
    }
    overlayRef.current = value;
    setOverlayState(value);
  }, []);

  const loadStatus = useCallback(async () => {
    setStatusError(null);
    try {
      const next = await ttagPullApi.status();
      setStatus(next);
      return next;
    } catch (error) {
      setStatus(null);
      setStatusError(error instanceof Error ? error.message : "Couldn't load T-Tag status");
      return null;
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const finish = useCallback(
    (summary: TtagSummary) => {
      // Only the run this page started; a late second answer (e.g. after Cancel) is ignored.
      if (!runRef.current || (summary.runId && summary.runId !== runRef.current.runId)) return;
      const range = runRef.current.range;
      runRef.current = null;
      const problem = summary.status !== 'done' ? problemFromStopReason(summary.stopReason) : null;
      setOverlay(problem ? { kind: 'problem', problem } : { kind: 'summary', summary, range });
      void loadStatus();
      onFinishedRef.current?.();
    },
    [loadStatus],
  );

  /** The extension refused or lost the run: close it on the server and say what happened. */
  const failRun = useCallback(
    async (message?: string) => {
      const run = runRef.current;
      if (!run || cancellingRef.current) return;
      runRef.current = null;
      setOverlay({ kind: 'problem', problem: 'extension_failed', ...(message ? { body: message } : {}) });
      try {
        await ttagPullApi.stop(run.runId);
      } catch {
        /* the server also closes it after its idle timeout */
      }
      void loadStatus();
      onFinishedRef.current?.();
    },
    [loadStatus],
  );

  // Progress and the final result come from the extension's page bridge.
  useEffect(() => {
    const onMsg = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const msg = event.data as {
        channel?: string;
        type?: string;
        event?: { phase?: string; tagNumber?: string; dayIndex?: number; dayCount?: number; label?: string };
        result?: { ok?: boolean; summary?: TtagSummary; message?: string };
        response?: { ok?: boolean; message?: string } | null;
      };
      if (!msg || msg.channel !== CHANNEL) return;
      if (msg.type === 'ROAM_TTAG_EVENT' && msg.event) {
        const e = msg.event;
        setOverlay((cur) => {
          if (!cur || cur.kind !== 'progress') return cur;
          if (e.phase === 'sign_in_done') return { ...cur, step: 2 };
          if (e.phase === 'reading') {
            const count = Math.max(1, Number(e.dayCount ?? 1));
            const index = Math.min(count, Math.max(1, Number(e.dayIndex ?? 1)));
            return { ...cur, step: 2, label: e.label || `${e.tagNumber ?? ''}: day ${index} of ${count}`, pct: Math.round((index / count) * 100) };
          }
          if (e.phase === 'saving') return { ...cur, step: 3, pct: 100 };
          return cur;
        });
      }
      if (msg.type === 'ROAM_TTAG_RESPONSE' && msg.response && msg.response.ok === false) void failRun(msg.response.message);
      if (msg.type === 'ROAM_TTAG_RESULT') {
        if (msg.result?.summary) finish(msg.result.summary);
        else void failRun(msg.result?.message);
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [finish, failRun]);

  // Safety net: if the extension goes quiet, the server's status still ends the run.
  const progressRunId = overlay?.kind === 'progress' ? overlay.runId : null;
  useEffect(() => {
    if (!progressRunId) return;
    const timer = setInterval(async () => {
      const next = await loadStatus();
      const last = (next as (TtagPullStatus & { lastRun?: TtagSummary | null }) | null)?.lastRun;
      if (next && !next.running && last && last.runId === progressRunId && runRef.current?.runId === progressRunId) finish(last);
    }, 15_000);
    return () => clearInterval(timer);
  }, [progressRunId, loadStatus, finish]);

  /** Pull from T-Tag button. */
  const startPull = useCallback(async () => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body) openerRef.current = active;
    if (browserKind() === 'other') {
      setOverlay({ kind: 'extension', variant: 'unsupported' });
      return;
    }
    setStarting(true);
    try {
      const ext = await pingExtension();
      if (!ext) {
        setOverlay((cur) => ({ kind: 'extension', variant: cur?.kind === 'extension' ? 'not_found' : 'normal' }));
        return;
      }
      if (ext.stale) {
        // The extension was updated while this page was open; this page must reload to reach it.
        setOverlay({ kind: 'problem', problem: 'extension_reload' });
        return;
      }
      if (ext.busy) {
        setOverlay({ kind: 'problem', problem: 'extension_busy' });
        return;
      }
      const start = await ttagPullApi.start(ext.version);
      const range = rangeLabel(start.tags.flatMap((t) => t.days));
      runRef.current = { runId: start.runId, range };
      setOverlay({ kind: 'progress', runId: start.runId, range, step: 1, label: '', pct: 0 });
      const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
      post('ROAM_TTAG_START', {
        payload: {
          runId: start.runId,
          ticket: start.ticket,
          apiBase: API_ENDPOINTS.toll,
          publicKey: publicAnonKey,
          targets: start.tags,
          pageCap: start.pageCap,
          ...(env.VITE_TTAG_TEST_ORIGIN ? { ttagOrigin: env.VITE_TTAG_TEST_ORIGIN } : {}),
        },
      });
      void loadStatus();
    } catch (error) {
      if (error instanceof TtagPullError) {
        if (error.code === 'TTAG_PULL_LIMIT') setOverlay({ kind: 'problem', problem: 'limit', body: limitBody(error) });
        else if (error.code === 'TTAG_PULL_PAUSED') setOverlay({ kind: 'problem', problem: 'paused' });
        else if (error.code === 'TTAG_EXTENSION_TOO_OLD') setOverlay({ kind: 'problem', problem: 'too_old' });
        else {
          setOverlay(null);
          void loadStatus();
          const { toast } = await import('sonner');
          toast.error(error.message);
        }
      } else {
        const { toast } = await import('sonner');
        toast.error("Couldn't start the pull. Try again.");
      }
    } finally {
      setStarting(false);
    }
  }, [loadStatus]);

  /** Cancel on the progress pop-up: the extension stops; saved rows and finished days stay. */
  const cancelPull = useCallback(async () => {
    const run = runRef.current;
    if (!run) {
      post('ROAM_TTAG_CANCEL');
      setOverlay(null);
      return;
    }
    cancellingRef.current = true;
    post('ROAM_TTAG_CANCEL');
    try {
      const res = await ttagPullApi.stop(run.runId);
      if (res.summary) finish(res.summary);
      else {
        runRef.current = null;
        setOverlay(null);
        void loadStatus();
      }
    } catch {
      runRef.current = null;
      setOverlay(null);
      void loadStatus();
    } finally {
      cancellingRef.current = false;
    }
  }, [finish, loadStatus]);

  /** "Open T-Tag again": ask the extension to reopen its sign-in tab (ROAM_TTAG_OPEN). */
  const reopenTtag = useCallback(() => post('ROAM_TTAG_OPEN'), []);

  return { status, statusError, loadStatus, overlay, setOverlay, starting, startPull, cancelPull, reopenTtag };
}

export type TtagPullController = ReturnType<typeof useTtagPull>;
