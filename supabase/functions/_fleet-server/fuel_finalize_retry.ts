/** How long a running job may go quiet before it counts as dead (same as the job claim). */
const STALE_MS = 2 * 60 * 1000;

/**
 * May a second press of Finalize replace this job's numbers? Yes when it failed, hasn't started, or
 * died part way. A job that is really running is left alone.
 */
export function finalizeJobTakesFreshNumbers(
  job: { state?: unknown; updated_at?: unknown },
  nowMs = Date.now(),
): boolean {
  if (job.state === "failed" || job.state === "queued") return true;
  if (job.state !== "running") return false;
  const last = Date.parse(String(job.updated_at || ""));
  return Number.isFinite(last) && nowMs - last > STALE_MS;
}
