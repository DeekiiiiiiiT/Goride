/**
 * Finish the Tolls step right after Seal tolls.
 *
 * Sealing queues a background recheck of every driver week. Until it runs, the server still holds the
 * toll problems saved before the seal and refuses the step ("Cannot complete step while actionable items
 * remain"). So: wait while the recheck is pending, try again after each refusal, and only give up when the
 * recheck has finished and the server still refuses — that is a real toll problem.
 *
 * Fuel Finalize works the same way (11 Dec: "Fuel is locked, but the step did not complete" — the saved
 * "fuel not locked" check was still there until the recheck ran), so `stepId` picks the step.
 */
import type { RunStepId } from '@roam/finance-core';
import { ReconApiError, type ReconRunPayload } from '../../../services/reconApi';

export const SEAL_WAIT_EVERY_MS = 3000;
export const SEAL_WAIT_MAX_MS = 120_000;
/** Refusals after the recheck finished before we believe the problem is real. */
const REFUSALS_WHEN_QUIET = 2;

export type CompleteTollsDeps = {
  fetchRun: () => Promise<ReconRunPayload>;
  completeTolls: (expectedVersion: number) => Promise<ReconRunPayload>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Called once when the step has to wait for the recheck (show "Checking the sealed week…"). */
  onWaiting?: () => void;
  /** The step to finish once the recheck is done (default: tolls). */
  stepId?: RunStepId;
};

function stepStatusOf(run: ReconRunPayload, stepId: RunStepId): string {
  return run.evaluation.steps.find((s) => s.id === stepId)?.status ?? 'locked';
}

/** Recheck work still queued. A paused calculator will not run it, so there is nothing to wait for. */
const pendingOf = (run: ReconRunPayload) => (run.calculator?.paused ? 0 : run.calculator?.pendingUnits ?? 0);

export async function completeTollsAfterSeal(deps: CompleteTollsDeps): Promise<ReconRunPayload> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? (() => Date.now());
  const deadline = now() + SEAL_WAIT_MAX_MS;
  let quietRefusals = 0;
  let toldWaiting = false;
  let lastRefusal: ReconApiError | null = null;

  const wait = async () => {
    if (!toldWaiting) {
      toldWaiting = true;
      deps.onWaiting?.();
    }
    await sleep(SEAL_WAIT_EVERY_MS);
  };

  for (;;) {
    const payload = await deps.fetchRun();
    const status = stepStatusOf(payload, deps.stepId ?? ('tolls' as RunStepId));
    if (status === 'complete' || status === 'locked') return payload;
    if (status !== 'in_progress' && status !== 'ready' && status !== 'stale') return payload;

    const pending = pendingOf(payload);
    if (pending > 0) {
      if (now() >= deadline) break;
      await wait();
      continue;
    }

    try {
      return await deps.completeTolls(payload.run.version);
    } catch (err) {
      // 409 = the week changed under us, or the saved checks still show a toll problem.
      if (!(err instanceof ReconApiError && err.status === 409)) throw err;
      lastRefusal = err;
      if (/actionable/i.test(err.message)) {
        quietRefusals += 1;
        if (quietRefusals >= REFUSALS_WHEN_QUIET) throw err;
      }
      if (now() >= deadline) break;
      await wait();
    }
  }

  throw lastRefusal ?? new ReconApiError('Still checking the sealed week. Try Continue again in a minute.', 409);
}
