/**
 * A quick fill: the driver taps Save seconds after the last photo, and Android gives no location while the camera is
 * on top. The readings of the next few seconds still count for that photo (PHOTO_WINDOW_MS), so the saved item waits
 * on the phone until then and takes them along. If the app is closed meanwhile, the item goes with what it has.
 */
import { PHOTO_WINDOW_MS, type GpsReading } from '@roam/fuel-core/fillGps';
import { withReading, type FuelPhotoDraft } from './fuelPhotoFill';
import { listenForReadings } from './fuelGpsListener';

/** When the saved fill may go: undefined = now. No readings so far = location is off or refused: never ask again. */
export function holdUntil(d: FuelPhotoDraft, nowMs: number): number | undefined {
  if (!d.readings?.length) return undefined;
  const pump = d.payment === 'gas_card' ? undefined : d.photoTimes?.pump;
  const last = Math.max(d.photoTimes?.odometer?.taken ?? 0, pump?.taken ?? 0);
  const until = last + PHOTO_WINDOW_MS;
  // A photo time ahead of the clock (the phone's time was changed) never holds a fill longer than the window.
  return last > 0 && until > nowMs && last <= nowMs ? until : undefined;
}

export function listenAfterSave(
  saved: FuelPhotoDraft,
  untilMs: number,
  keep: (d: FuelPhotoDraft) => Promise<void>,
  done: () => void,
  listen: (on: (r: GpsReading) => void, problem: () => void) => () => void = listenForReadings,
): void {
  let draft = saved;
  let writes: Promise<void> = Promise.resolve();
  const stop = listen(
    (r) => {
      draft = withReading(draft, r);
      const next = draft;
      writes = writes.then(() => keep(next)).catch(() => undefined);
    },
    () => undefined,
  );
  setTimeout(() => {
    stop();
    void writes.then(done);
  }, Math.max(0, untilMs - Date.now()));
}
