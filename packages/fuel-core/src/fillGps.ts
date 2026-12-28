/**
 * Where a fuel fill happened, judged from the phone's GPS readings around each photo.
 *
 * The phone keeps reading while the fuel screen is open. For each photo, `pickSpot` takes the best
 * reading near that moment and records how sure it is. `gpsDoubt` (used by the phone and the server)
 * says why a spot can't be trusted. `surePoint` and `sureStation` (the server) name the station only when the
 * proof is strong; anything less leaves the station blank. Nobody is ever asked which station it was.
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
  /** Where the parked car was, from readings that agree. null = looked for, not found. Absent on older apps. */
  still?: StillSpot | null;
}

/** Readings close together while the car stood still. */
export interface StillSpot {
  lat: number;
  lng: number;
  /** Middle accuracy of those readings, metres. */
  accuracy: number;
  /** Different readings, and the seconds from the first to the last. */
  n: number;
  spanS: number;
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
    still: stillSpot(all, openedMs, takenMs),
  };
}

const SHARP_M = 20;
const STILL_MPS = 1;
const CLUSTER_M = 20;
/** The still car is looked for from this long before the camera opened. */
export const STILL_BEFORE_MS = 20_000;
const middle = (v: number[]): number => {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
/** The GPS's own time: a stored reading handed over late counts for when it was made. */
const madeAt = (r: GpsReading) => Date.parse(r.fixAt) || r.atMs;

/** Sharp readings around a photo that stand on one spot; null when too many of them don't. */
export function stillSpot(all: GpsReading[], openedMs: number, takenMs: number): StillSpot | null {
  const seen = new Set<string>();
  const sharp = all.filter((r) => {
    if (!usableReading(r) || r.accuracy > SHARP_M || (r.speed != null && r.speed > STILL_MPS)) return false;
    if (madeAt(r) < openedMs - STILL_BEFORE_MS || madeAt(r) > takenMs + PHOTO_WINDOW_MS || seen.has(r.fixAt)) return false;
    seen.add(r.fixAt);
    return true;
  });
  if (!sharp.length) return null;
  const mid = { lat: middle(sharp.map((r) => r.lat)), lng: middle(sharp.map((r) => r.lng)) };
  const at = sharp.filter((r) => metresBetween(r, mid) <= CLUSTER_M);
  if (at.length * 3 < sharp.length * 2) return null;
  const times = at.map(madeAt);
  return {
    lat: middle(at.map((r) => r.lat)),
    lng: middle(at.map((r) => r.lng)),
    accuracy: Math.round(middle(at.map((r) => r.accuracy)) * 10) / 10,
    n: at.length,
    spanS: Math.round((Math.max(...times) - Math.min(...times)) / 1000),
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

/** When a photo's camera opened and the photo came back. */
export interface PhotoTimes {
  opened: number;
  taken: number;
}

/** What a phone sends with a fill. The server works the spots out again from it, then keeps it apart. */
export interface GpsLog {
  photos: Partial<Record<FillPhoto, PhotoTimes>>;
  readings: GpsReading[];
}

const LOG_LIMIT = 300;
const LOG_PAD_MS = 30_000;

/** The readings near the photos: all the server needs, and nothing of the trip there. */
export function gpsLogFor(all: GpsReading[], photos: GpsLog['photos']): GpsLog {
  const times = Object.values(photos).filter((t): t is PhotoTimes => !!t);
  const readings = all.filter((r) => times.some((t) => r.atMs >= t.opened - LOG_PAD_MS && r.atMs <= t.taken + LOG_PAD_MS));
  return { photos, readings: readings.slice(-LOG_LIMIT) };
}

/** A sent log, checked field by field; null when it can't be used. */
export function readGpsLog(v: unknown): GpsLog | null {
  if (!v || typeof v !== 'object') return null;
  const log = v as { photos?: unknown; readings?: unknown };
  if (!Array.isArray(log.readings) || !log.photos || typeof log.photos !== 'object') return null;
  const photos: GpsLog['photos'] = {};
  for (const kind of ['odometer', 'pump'] as const) {
    const t = (log.photos as Record<string, unknown>)[kind] as PhotoTimes | undefined;
    if (t && Number.isFinite(t.opened) && Number.isFinite(t.taken) && t.taken >= t.opened) {
      photos[kind] = { opened: t.opened, taken: t.taken };
    }
  }
  const readings = log.readings.slice(-LOG_LIMIT).flatMap((x): GpsReading[] => {
    if (!x || typeof x !== 'object') return [];
    const r = x as GpsReading;
    if (!usableReading(r) || typeof r.fixAt !== 'string' || !Number.isFinite(Date.parse(r.fixAt))) return [];
    return [{
      lat: r.lat,
      lng: r.lng,
      accuracy: r.accuracy,
      atMs: r.atMs,
      fixAt: new Date(r.fixAt).toISOString(),
      ...(typeof r.speed === 'number' && r.speed >= 0 ? { speed: r.speed } : {}),
      ...(r.mock === true ? { mock: true } : {}),
    }];
  });
  return { photos, readings };
}

/** The proof for a fill, worked out from its log. */
export function evidenceFrom(log: GpsLog, wanted: FillPhoto): GpsEvidence {
  const spot = (kind: FillPhoto) => {
    const t = log.photos[kind];
    return t ? pickSpot(log.readings, t.opened, t.taken) : undefined;
  };
  const odometer = spot('odometer');
  const pump = wanted === 'pump' ? spot('pump') : undefined;
  return { v: 1, wanted, ...(odometer ? { odometer } : {}), ...(pump ? { pump } : {}) };
}

/** Readings that must agree before a station is named, and how long the car stood there. */
export const SURE_READINGS = 5;
const SURE_SPAN_S = 8;
const SURE_BACKED_M = 25;
/** How near its pin a fill must be, and how clear of every other station. */
export const SURE_PIN_M = 50;
const RIVAL_NEAR_M = 50;
const RIVAL_MARGIN_M = 25;

export type NotSure = GpsDoubt | 'few' | 'no_station' | 'pin_unchecked' | 'close_rival';

const longStand = (s: StillSpot) => s.n >= SURE_READINGS && s.spanS >= SURE_SPAN_S;

/** The spot the car stood on when enough good readings say so; else why not. */
export function surePoint(location: unknown): { lat: number; lng: number; accuracy: number } | { why: NotSure } {
  const doubt = gpsDoubt(location);
  const e = evidenceOf(location);
  const main = e?.[e.wanted];
  if (!e || !main) return { why: doubt ?? 'no_reading' };
  if (main.still !== undefined) {
    // Readings that agree on a spot say more than the one best reading: only these two still count against it.
    if (doubt === 'mock' || doubt === 'apart') return { why: doubt };
    const s = main.still;
    const other = e.wanted === 'pump' ? e.odometer?.still : null;
    // A quick pump photo: 3 readings there, and the odometer photo's readings on the same spot.
    const backed = !!s && s.n >= 3 && !!other && longStand(other) && metresBetween(other, s) <= SURE_BACKED_M;
    return s && (longStand(s) || backed) ? { lat: s.lat, lng: s.lng, accuracy: s.accuracy } : { why: 'few' };
  }
  if (doubt) return { why: doubt };
  // Older app versions send only a count for each photo.
  if (!(Number(main.accuracy) <= SHARP_M)) return { why: 'weak' };
  if (Number(main.speed ?? 0) > STILL_MPS) return { why: 'moving' };
  if (!(Number(main.agree) >= SURE_READINGS)) return { why: 'few' };
  return { lat: Number(main.lat), lng: Number(main.lng), accuracy: Number(main.accuracy) };
}

export interface StationNear {
  id: string;
  /** verified, pending or learnt. */
  status: string;
  pinChecked: boolean;
  distanceM: number;
}

/**
 * The station a parked car was at, or why Roam can't say. `near` = every fuel station around the
 * spot, whatever its status: an unchecked one close by is still a reason not to be sure.
 */
export function sureStation(near: StationNear[]): { stationId: string } | { why: NotSure; stationId?: string } {
  const [first, ...rest] = [...near].sort((a, b) => a.distanceM - b.distanceM);
  if (!first || first.distanceM > SURE_PIN_M) return { why: 'no_station' };
  if (rest.some((r) => r.distanceM < RIVAL_NEAR_M || r.distanceM - first.distanceM < RIVAL_MARGIN_M)) return { why: 'close_rival' };
  if (first.status !== 'verified' || !first.pinChecked) return { why: 'pin_unchecked', stationId: first.id };
  return { stationId: first.id };
}
