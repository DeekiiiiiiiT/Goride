/**
 * Where a fuel fill happened, judged from the phone's GPS readings around each photo.
 *
 * The phone keeps reading while the fuel screen is open. For each photo, `pickSpot` takes the best
 * reading near that moment and records how sure it is. `gpsDoubt` (used by the phone and the server)
 * says why a spot can't be trusted; a doubtful fill goes to Roam's Station checks, never to the driver.
 * Pure: no clock, no storage, no network.
 */

export interface GpsReading {
  lat: number;
  lng: number;
  /** Metres. */
  accuracy: number;
  /** Phone clock when the reading arrived. */
  atMs: number;
  /** The GPS's own time of the reading (ISO). */
  fixAt: string;
  /** Metres a second, when the phone knows it. */
  speed?: number;
  mock?: boolean;
}

export interface PhotoSpot {
  lat: number;
  lng: number;
  accuracy: number;
  fixAt: string;
  photoAt: string;
  /** Readings near the photo, and how many of them (this one included) agree on the place. */
  readings: number;
  agree: number;
  speed?: number;
  moving?: boolean;
  mock?: boolean;
}

export type FillPhoto = 'odometer' | 'pump';

export interface GpsEvidence {
  v: 1;
  /** The photo taken at the pump: the pump photo, or the odometer photo for a Gas Card fill. */
  wanted: FillPhoto;
  odometer?: PhotoSpot;
  pump?: PhotoSpot;
}

export type GpsDoubt = 'mock' | 'no_reading' | 'moving' | 'apart' | 'weak' | 'single';

/** Readings this long before the camera opened and after the photo came back count for that photo. */
export const PHOTO_WINDOW_MS = 15_000;
export const WEAK_ACCURACY_M = 50;
export const APART_M = 150;
const BACKED_M = 75;
/** 3 m/s = 11 km/h: faster than rolling along a forecourt. */
export const MOVING_MPS = 3;
const AGREE_MIN_M = 20;
const AGREE_MAX_M = 60;

export function metresBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function usableReading(r: GpsReading): boolean {
  return (
    Number.isFinite(r.lat) && Number.isFinite(r.lng) && !(r.lat === 0 && r.lng === 0) &&
    Number.isFinite(r.accuracy) && r.accuracy > 0 && Number.isFinite(r.atMs)
  );
}

/** The best reading for one photo, or undefined when the phone had none near that moment. */
export function pickSpot(all: GpsReading[], openedMs: number, takenMs: number): PhotoSpot | undefined {
  const near = all
    .filter((r) => usableReading(r) && r.atMs >= openedMs - PHOTO_WINDOW_MS && r.atMs <= takenMs + PHOTO_WINDOW_MS)
    .sort((a, b) => a.atMs - b.atMs);
  if (!near.length) return undefined;

  const scored = near.map((r, i) => {
    // One reading delivered twice must not agree with itself.
    const agree = near.filter(
      (o, j) =>
        j === i ||
        (o.fixAt !== r.fixAt && metresBetween(o, r) <= Math.min(AGREE_MAX_M, Math.max(AGREE_MIN_M, o.accuracy + r.accuracy))),
    ).length;
    const prev = near[i - 1];
    const seconds = prev ? (r.atMs - prev.atMs) / 1000 : 0;
    const drift = prev && seconds > 0 ? metresBetween(prev, r) - prev.accuracy - r.accuracy : 0;
    const moving = r.speed != null ? r.speed > MOVING_MPS : seconds > 0 && drift / seconds > MOVING_MPS;
    const away = r.atMs < openedMs ? openedMs - r.atMs : r.atMs > takenMs ? r.atMs - takenMs : 0;
    return { r, agree, moving, away };
  });
  // Standing still first, then up to 3 readings that agree, then the sharpest, then nearest the photo.
  scored.sort(
    (a, b) =>
      Number(a.moving) - Number(b.moving) ||
      Math.min(3, b.agree) - Math.min(3, a.agree) ||
      a.r.accuracy - b.r.accuracy ||
      a.away - b.away,
  );
  const best = scored[0];
  return {
    lat: best.r.lat,
    lng: best.r.lng,
    accuracy: best.r.accuracy,
    fixAt: best.r.fixAt,
    photoAt: new Date(takenMs).toISOString(),
    readings: near.length,
    agree: best.agree,
    ...(best.r.speed != null ? { speed: Math.round(best.r.speed * 10) / 10 } : {}),
    ...(best.moving ? { moving: true } : {}),
    ...(near.some((r) => r.mock) ? { mock: true } : {}),
  };
}

function spotOf(v: unknown): PhotoSpot | null {
  if (!v || typeof v !== 'object') return null;
  const s = v as PhotoSpot;
  return Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lng)) && s.lat != null && s.lng != null ? s : null;
}

/** The evidence on a fill's locationMetadata; null for fills from older app versions. */
export function evidenceOf(location: unknown): GpsEvidence | null {
  const e = location && typeof location === 'object' ? (location as { evidence?: unknown }).evidence : null;
  if (!e || typeof e !== 'object' || (e as GpsEvidence).v !== 1) return null;
  const x = e as GpsEvidence;
  return {
    v: 1,
    wanted: x.wanted === 'odometer' ? 'odometer' : 'pump',
    ...(spotOf(x.odometer) ? { odometer: x.odometer } : {}),
    ...(spotOf(x.pump) ? { pump: x.pump } : {}),
  };
}

/** Why this fill's place can't be trusted, or null. Older fills carry no evidence, so no doubt either. */
export function gpsDoubt(location: unknown): GpsDoubt | null {
  const e = evidenceOf(location);
  if (!e) return null;
  const main = e[e.wanted];
  if (e.odometer?.mock || e.pump?.mock) return 'mock';
  if (!main) return 'no_reading';
  if (main.moving) return 'moving';
  if (e.odometer && e.pump) {
    const apart = metresBetween(e.odometer, e.pump);
    if (apart > Math.max(APART_M, Number(e.odometer.accuracy) + Number(e.pump.accuracy))) return 'apart';
  }
  if (!(Number(main.accuracy) <= WEAK_ACCURACY_M)) return 'weak';
  // One reading at the pump is enough when the odometer photo's spot backs it up.
  const other = e.wanted === 'pump' ? e.odometer : undefined;
  const backed = other && other.fixAt !== main.fixAt && metresBetween(other, main) <= BACKED_M;
  if (!(Number(main.agree) >= 2) && !backed) return 'single';
  return null;
}
