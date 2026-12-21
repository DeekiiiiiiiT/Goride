/**
 * Pull from Advance Fleet Card: page side of the Roam staff reader (contract §5).
 * The page asks the server to start, hands the one-time ticket to the extension, shows progress,
 * then imports the staged text part by part with the staff member's own sign-in and matches
 * the saved lines to drivers' fuel logs. It never sees the JAA password.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { functionsUrl } from '@roam/api-client';
import { publicAnonKey } from '../../utils/supabase/info';
import { gasCardsApi, GasCardsError, type ImportResult, type LateLine, type PullStatus } from './gasCardsApi';
import { matchToDriverLogs } from './gasCardsFiles';
import { shortRange, type ProblemReason } from './gasCardsFormat';

const CHANNEL = 'roam-staff';

export type PullPanel =
  | null
  | { kind: 'progress'; runId: string; from: string; to: string; step: 1 | 2 | 3; label: string; pct: number }
  | { kind: 'summary'; source: 'pull' | 'upload'; result: ImportResult; late: LateLine[]; from: string | null; to: string | null; finishedAt: string }
  | { kind: 'problem'; reason: ProblemReason; nextAllowedAt?: string | null; from?: string; to?: string; message?: string };

export function browserKind(): 'chrome' | 'edge' | 'other' {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent;
  if (/Android|iPhone|iPad|Mobile/i.test(ua)) return 'other';
  if (/Edg\//.test(ua)) return 'edge';
  if (/Chrome\//.test(ua) && !/OPR\/|Firefox\//.test(ua)) return 'chrome';
  return 'other';
}

function post(type: string, extra: Record<string, unknown> = {}) {
  window.postMessage({ channel: CHANNEL, type, requestId: `${type}-${Date.now()}`, ...extra }, window.location.origin);
}

export type ExtensionState = { version: string; busy: boolean; stale: boolean } | null;

/** Ask the staff reader for its version; null when it isn't installed. */
export function pingExtension(timeoutMs = 900): Promise<ExtensionState> {
  return new Promise((resolve) => {
    const done = (v: ExtensionState) => {
      window.removeEventListener('message', onMsg);
      clearTimeout(timer);
      resolve(v);
    };
    const onMsg = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const msg = event.data as { channel?: string; type?: string; version?: string; busy?: boolean; stale?: boolean };
      if (!msg || msg.channel !== CHANNEL || msg.type !== 'ROAM_STAFF_PONG') return;
      done({ version: String(msg.version ?? '0.0.0'), busy: msg.busy === true, stale: msg.stale === true });
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    window.addEventListener('message', onMsg);
    post('ROAM_STAFF_PING');
  });
}

const STOP_REASONS = new Set<ProblemReason>([
  'signin_timeout', 'cancelled', 'signed_out', 'site_changed', 'site_down', 'export_unreadable', 'export_incomplete',
  'wrong_account', 'paused', 'idle_timeout', 'import_failed',
]);
const asReason = (r: unknown): ProblemReason => (STOP_REASONS.has(r as ProblemReason) ? (r as ProblemReason) : 'extension_failed');

export function useJaaPull({ token, onChanged }: { token: string; onChanged: () => void }) {
  const [status, setStatus] = useState<PullStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [ext, setExt] = useState<ExtensionState | undefined>(undefined);
  const [panel, setPanel] = useState<PullPanel>(null);
  const [starting, setStarting] = useState(false);
  const runRef = useRef<{ runId: string; from: string; to: string } | null>(null);
  const importingRef = useRef<string | null>(null);
  const cancellingRef = useRef(false);
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  const loadStatus = useCallback(async () => {
    try {
      const next = await gasCardsApi.status(token);
      setStatus(next);
      setStatusError(null);
      return next;
    } catch (error) {
      setStatusError(error instanceof Error ? error.message : "Couldn't load gas cards.");
      return null;
    }
  }, [token]);

  const checkExtension = useCallback(async () => {
    if (browserKind() === 'other') {
      setExt(null);
      return null;
    }
    const found = await pingExtension();
    setExt(found);
    return found;
  }, []);

  /** Import every staged part, then match the saved lines to drivers' fuel logs. */
  const runImport = useCallback(
    async (runId: string, from: string, to: string) => {
      if (importingRef.current === runId) return;
      importingRef.current = runId;
      setPanel({ kind: 'progress', runId, from, to, step: 3, label: 'Saving', pct: 100 });
      const late: LateLine[] = [];
      try {
        for (let i = 0; i < 1000; i += 1) {
          let step;
          try {
            step = await gasCardsApi.importPart(token, runId);
          } catch (error) {
            // Another open page is saving a part of this pull: wait for it.
            if (error instanceof GasCardsError && error.code === 'JAA_IMPORT_BUSY') {
              await new Promise((r) => setTimeout(r, 3000));
              continue;
            }
            // Another page finished this pull: show what it saved.
            if (error instanceof GasCardsError && error.code === 'JAA_RUN_NOT_READY') {
              const now = await gasCardsApi.status(token);
              const last = now.lastRun;
              if (last && last.runId === runId && (last.status === 'done' || last.status === 'failed')) {
                runRef.current = null;
                setPanel(
                  last.status === 'done' && last.summary?.result
                    ? { kind: 'summary', source: 'pull', result: last.summary.result, late, from, to, finishedAt: last.finishedAt || new Date().toISOString() }
                    : { kind: 'problem', reason: 'import_failed', from, to },
                );
                break;
              }
            }
            throw error;
          }
          if (step.savedEntries?.length) {
            try {
              late.push(...(await matchToDriverLogs(step.savedEntries)));
            } catch {
              /* matching can be run again from the fuel screens; the save already happened */
            }
          }
          if (step.partsLeft != null) {
            setPanel((cur) => (cur?.kind === 'progress' ? { ...cur, label: `Saving (${step.partsLeft} left)` } : cur));
          }
          if (step.done) {
            runRef.current = null;
            setPanel(
              step.ok === false
                ? { kind: 'problem', reason: 'import_failed', from, to }
                : { kind: 'summary', source: 'pull', result: step.result, late, from, to, finishedAt: new Date().toISOString() },
            );
            break;
          }
        }
      } catch (error) {
        runRef.current = null;
        setPanel({ kind: 'problem', reason: 'import_failed', from, to, message: error instanceof Error ? error.message : undefined });
      } finally {
        importingRef.current = null;
        void loadStatus();
        onChangedRef.current();
      }
    },
    [token, loadStatus],
  );

  /** A run that finished reading while no page imported it (closed tab, reload): import it now. */
  useEffect(() => {
    void (async () => {
      const s = await loadStatus();
      const r = s?.running;
      if (r && (r.status === 'read' || r.status === 'importing')) void runImport(r.runId, r.fromDate, r.toDate);
      // Reloaded while the reader is still signing in or reading: keep showing that pull's progress
      // (the reader still reports to this tab, and the safety poll ends it if the reader went quiet).
      else if (r && (r.status === 'waiting_sign_in' || r.status === 'reading') && !runRef.current) {
        runRef.current = { runId: r.runId, from: r.fromDate, to: r.toDate };
        setPanel({
          kind: 'progress', runId: r.runId, from: r.fromDate, to: r.toDate,
          step: r.status === 'reading' ? 2 : 1, label: `Reading ${shortRange(r.fromDate, r.toDate)}`,
          pct: r.status === 'reading' ? 33 : 8,
        });
      }
    })();
    void checkExtension();
  }, [loadStatus, checkExtension, runImport]);

  const failRun = useCallback(
    async (reason: ProblemReason, message?: string) => {
      const run = runRef.current;
      if (!run || cancellingRef.current) return;
      runRef.current = null;
      setPanel({ kind: 'problem', reason, from: run.from, to: run.to, message });
      try {
        await gasCardsApi.stop(token, run.runId);
      } catch {
        /* the server closes it after its idle time */
      }
      void loadStatus();
    },
    [token, loadStatus],
  );

  // Progress and result from the staff reader.
  useEffect(() => {
    const onMsg = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const msg = event.data as {
        channel?: string; type?: string; phase?: string; label?: string; step?: number | null; steps?: number | null;
        runId?: string | null; status?: string | null; reason?: string | null;
        response?: { ok?: boolean; code?: string; message?: string } | null;
      };
      if (!msg || msg.channel !== CHANNEL) return;
      if (msg.type === 'ROAM_STAFF_READY') void checkExtension();
      const run = runRef.current;
      if (msg.type === 'ROAM_STAFF_EVENT' && run && (!msg.runId || msg.runId === run.runId)) {
        setPanel((cur) => {
          if (!cur || cur.kind !== 'progress') return cur;
          if (msg.phase === 'sign_in_done') return { ...cur, step: 2 };
          if (msg.phase === 'reading') {
            const steps = Math.max(1, Number(msg.steps ?? 1));
            const step = Math.min(steps, Math.max(1, Number(msg.step ?? 1)));
            return { ...cur, step: 2, label: msg.label || cur.label, pct: Math.round((step / steps) * 66) };
          }
          if (msg.phase === 'saving') return { ...cur, step: 3, label: 'Saving', pct: 80 };
          return cur;
        });
      }
      if (msg.type === 'ROAM_STAFF_RESPONSE' && msg.response && msg.response.ok === false) {
        void failRun(msg.response.code === 'EXTENSION_RELOADED' ? 'extension_reload' : 'extension_failed', msg.response.message);
      }
      if (msg.type === 'ROAM_STAFF_RESULT' && run && (!msg.runId || msg.runId === run.runId)) {
        if (msg.status === 'done') void runImport(run.runId, run.from, run.to);
        else if (!cancellingRef.current) {
          runRef.current = null;
          setPanel({ kind: 'problem', reason: asReason(msg.reason), from: run.from, to: run.to });
          void loadStatus();
        }
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [checkExtension, failRun, runImport, loadStatus]);

  // Safety net: if the reader goes quiet, the server's status still ends the run.
  const progressRunId = panel?.kind === 'progress' ? panel.runId : null;
  useEffect(() => {
    if (!progressRunId) return;
    const timer = setInterval(async () => {
      if (importingRef.current) return;
      const next = await loadStatus();
      if (!next || runRef.current?.runId !== progressRunId) return;
      const r = next.running;
      if (r && r.runId === progressRunId && (r.status === 'read' || r.status === 'importing')) {
        void runImport(r.runId, r.fromDate, r.toDate);
        return;
      }
      const last = next.lastRun;
      if (!r && last && last.runId === progressRunId) {
        const run = runRef.current;
        runRef.current = null;
        if (last.status === 'done' && last.summary?.result) {
          setPanel({ kind: 'summary', source: 'pull', result: last.summary.result, late: [], from: last.fromDate, to: last.toDate, finishedAt: last.finishedAt || new Date().toISOString() });
        } else {
          setPanel({ kind: 'problem', reason: asReason(last.stopReason), from: run?.from, to: run?.to });
        }
      }
    }, 15_000);
    return () => clearInterval(timer);
  }, [progressRunId, loadStatus, runImport]);

  const startPull = useCallback(async () => {
    if (browserKind() === 'other') return;
    setStarting(true);
    try {
      const found = await checkExtension();
      if (!found) return;
      if (found.stale) {
        setPanel({ kind: 'problem', reason: 'extension_reload' });
        return;
      }
      if (found.busy) {
        setPanel({ kind: 'problem', reason: 'extension_busy' });
        return;
      }
      const start = await gasCardsApi.start(token, found.version);
      runRef.current = { runId: start.runId, from: start.fromDate, to: start.toDate };
      setPanel({ kind: 'progress', runId: start.runId, from: start.fromDate, to: start.toDate, step: 1, label: `Reading ${shortRange(start.fromDate, start.toDate)}`, pct: 8 });
      const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
      post('ROAM_STAFF_JAA_START', {
        payload: {
          runId: start.runId,
          ticket: start.ticket,
          // Always the full address: the dev server's same-origin proxy path isn't one the reader accepts.
          apiBase: functionsUrl,
          publicKey: publicAnonKey,
          fromDate: start.fromDate,
          toDate: start.toDate,
          companyCodes: start.companyCodes,
          rowCap: start.rowCap,
          ...(env.VITE_JAA_TEST_ORIGIN ? { jaaOrigin: env.VITE_JAA_TEST_ORIGIN } : {}),
        },
      });
      void loadStatus();
    } catch (error) {
      if (error instanceof GasCardsError) {
        if (error.code === 'JAA_PULL_LIMIT') setPanel({ kind: 'problem', reason: 'limit', nextAllowedAt: String(error.body.nextAllowedAt ?? '') || null });
        else if (error.code === 'JAA_PULL_PAUSED') setPanel({ kind: 'problem', reason: 'paused' });
        else if (error.code === 'JAA_EXTENSION_TOO_OLD') setPanel({ kind: 'problem', reason: 'too_old' });
        else if (error.code === 'JAA_PULL_RUNNING') setPanel({ kind: 'problem', reason: 'running' });
        else setPanel({ kind: 'problem', reason: 'extension_failed', message: error.message });
      } else {
        setPanel({ kind: 'problem', reason: 'extension_failed', message: "Couldn't start the pull. Try again." });
      }
      void loadStatus();
    } finally {
      setStarting(false);
    }
  }, [token, checkExtension, loadStatus]);

  /** Cancel: the reader stops; nothing was saved yet (rows only reach fleets at import). */
  const cancelPull = useCallback(async () => {
    const run = runRef.current;
    post('ROAM_STAFF_JAA_CANCEL');
    if (!run) {
      setPanel(null);
      return;
    }
    cancellingRef.current = true;
    runRef.current = null;
    try {
      await gasCardsApi.stop(token, run.runId);
    } catch {
      /* the server closes it after its idle time */
    } finally {
      cancellingRef.current = false;
      setPanel({ kind: 'problem', reason: 'cancelled', from: run.from, to: run.to });
      void loadStatus();
    }
  }, [token, loadStatus]);

  const reopenJaa = useCallback(() => post('ROAM_STAFF_JAA_OPEN'), []);

  return { status, statusError, loadStatus, ext, checkExtension, panel, setPanel, starting, startPull, cancelPull, reopenJaa };
}

export type JaaPullController = ReturnType<typeof useJaaPull>;
