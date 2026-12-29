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

type SnapshotLike = { driverId?: unknown };

/**
 * An earlier try's snapshots for drivers the new numbers leave out. That try may have charged them,
 * so the retry has to take it back. Ones still waiting from the try before that are kept.
 */
export function snapshotsNoLongerInWeek(oldCursor: unknown, current: unknown[]): SnapshotLike[] {
  const cursor = (oldCursor && typeof oldCursor === "object" ? oldCursor : {}) as Record<string, unknown>;
  const idOf = (s: unknown) => String((s as SnapshotLike | null)?.driverId || "").trim();
  const seen = new Set(current.map(idOf));
  const left: SnapshotLike[] = [];
  for (const list of [cursor.snapshots, cursor.undoSnapshots]) {
    for (const snap of Array.isArray(list) ? list : []) {
      const id = idOf(snap);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      left.push(snap as SnapshotLike);
    }
  }
  return left;
}
