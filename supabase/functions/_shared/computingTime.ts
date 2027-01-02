/**
 * An edge function worker has about 2 seconds of computing time in its whole life, every call it answers together. When
 * most of it is used (about nine tenths) the runtime sends `beforeunload` with the reason "cpu"; a moment later it kills
 * the worker, and no catch or finally runs. Work that can wait asks `computingTimeLow()` before it starts.
 *
 * The runtime gives no way to read the time used (`process.cpuUsage()` is always 0 there), so this warning is all there is.
 */
let low = false;

globalThis.addEventListener?.("beforeunload", (event) => {
  if ((event as CustomEvent<{ reason?: string } | null>).detail?.reason === "cpu") low = true;
});

/** True once the runtime has said this worker's computing time is nearly used. It never goes back to false. */
export function computingTimeLow(): boolean {
  return low;
}
