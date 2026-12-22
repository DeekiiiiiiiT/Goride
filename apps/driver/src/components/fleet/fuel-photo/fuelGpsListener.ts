/**
 * Keeps reading the phone's location while the fuel screen is open, one reading after another, so
 * each photo has several to choose from. Quiet: it never blocks a step and never asks the driver
 * anything after the first permission prompt.
 */
import type { GpsReading } from '@roam/fuel-core/fillGps';
import { withTimeout } from '@roam/fuel-core/phoneOutbox';
import { readDriverGeolocationFix, type DriverGeolocationFix } from '../../../utils/nativeLocationAccess';

const HIGH = { enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 };
const LOW = { enableHighAccuracy: false, timeout: 12_000, maximumAge: 0 };
/** The phone's own limit can be ignored while the camera is open; this one can't. */
const READ_LIMIT_MS = 20_000;
const GAP_MS = 1_500;
const RETRY_MS = 3_000;

export function toReading(fix: DriverGeolocationFix, nowMs: number): GpsReading | null {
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
  read: (o: typeof HIGH) => Promise<DriverGeolocationFix> = readDriverGeolocationFix,
): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let misses = 0;

  const step = async () => {
    let fix: DriverGeolocationFix | null = null;
    let why = 'Location took too long';
    try {
      // Two misses in a row (thick canopy): take what the network can give, then try sharp again.
      fix = await withTimeout(read(misses > 0 && misses % 3 === 2 ? LOW : HIGH), READ_LIMIT_MS, 'Location');
      why = fix.error || 'No location';
    } catch {
      /* took too long */
    }
    if (stopped) return;
    const reading = fix && toReading(fix, Date.now());
    if (reading) {
      misses = 0;
      onReading(reading);
    } else {
      misses += 1;
      // Asking again would show the permission prompt over and over. The next photo starts it again.
      const ended = /denied|not supported/i.test(why);
      onProblem(why, ended);
      if (ended) return;
    }
    timer = setTimeout(() => void step(), reading ? GAP_MS : RETRY_MS);
  };

  void step();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
