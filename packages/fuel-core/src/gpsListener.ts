/**
 * Reads the phone's location all the time a fuel screen is open (Roam Driver and Roam Plug). Quiet:
 * it never blocks a step and never asks anything after the first permission prompt.
 */
import type { GpsReading } from './fillGps';

/** One location from the phone, or why there was none. */
export type PhoneFix = {
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  timestamp: number | null;
  error: string | null;
  mock?: boolean;
  speed?: number | null;
};
/** Every location the phone makes, until the returned function is called. */
export type PhoneWatch = (onFix: (fix: PhoneFix) => void, sharp?: boolean) => () => void;

/** Nothing for this long: start again, taking turns with what the network alone can give. */
const QUIET_MS = 20_000;

export function toReading(fix: PhoneFix, nowMs: number): GpsReading | null {
  if (fix.lat == null || fix.lng == null) return null;
  return {
    lat: fix.lat,
    lng: fix.lng,
    accuracy: fix.accuracy ?? 0,
    atMs: nowMs,
    fixAt: new Date(fix.timestamp ?? nowMs).toISOString(),
    // iOS sends -1 when it doesn't know the speed.
    ...(fix.speed != null && fix.speed >= 0 ? { speed: fix.speed } : {}),
    ...(fix.mock !== undefined ? { mock: fix.mock } : {}),
  };
}

export function listenForReadings(
  onReading: (r: GpsReading) => void,
  /** `ended`: refused, so it stopped by itself. */
  onProblem: (why: string, ended: boolean) => void,
  watch: PhoneWatch,
): () => void {
  let ended = false;
  let stopWatch: () => void = () => undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const start = (sharp: boolean) => {
    let heard = false;
    const again = () => {
      stopWatch();
      if (!heard) onProblem('Location took too long', false);
      start(!sharp);
    };
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(again, QUIET_MS);
    };
    wait();
    const stopThis = watch((fix) => {
      if (ended) return;
      const reading = toReading(fix, Date.now());
      if (reading) {
        heard = true;
        // The network's own reading is only a stand-in: the sharp one is tried again on time.
        if (sharp) wait();
        onReading(reading);
        return;
      }
      const why = fix.error || 'No location';
      // Asking again would show the permission prompt over and over. The next photo starts it again.
      if (/denied|not supported/i.test(why)) stop();
      onProblem(why, ended);
    }, sharp);
    stopWatch = stopThis;
    if (ended) stopThis();
  };

  const stop = () => {
    ended = true;
    clearTimeout(timer);
    stopWatch();
  };
  start(true);
  return stop;
}
