/**
 * What a recorded trip route really says: the distance driven, and where the recording is missing.
 * A hole is never saved as a real straight line: its km are an estimate and the trip says so
 * (`distanceEstimated`), so Fleet can show it. Pure, no phone or network here.
 */
import { straightLineRoadKm } from '@roam/fuel-core/roadFactor';
import type { RoutePoint } from '../types/tripSession';

export type LatLon = { lat: number; lon: number };

/** A hole the car moved across: from the last point before it to the first point after it. */
export type RouteGap = { from: LatLon; to: LatLon; seconds: number; straightKm: number };

export type RouteMeasure = {
  /** Recorded km + the estimate for each hole. null = nothing is known (no location at all). */
  distanceKm: number | null;
  recordedKm: number;
  gaps: RouteGap[];
  /** The longest time without any point, also when the car did not move. */
  longestGapSec: number;
  estimated: boolean;
};

/** What is saved with the trip (no places in it: those are in the route). */
export type TripDistanceInfo = {
  recordedKm: number;
  gapKm: number;
  gapCount: number;
  longestGapSec: number;
  /** How the missing km were worked out. */
  gapMethod?: 'road' | 'straight_line';
};

/** No point for this long while the car moved on = a hole in the recording. */
export const GAP_SECONDS = 90;
export const GAP_KM = 0.25;
/** No point for this long, even at the same place: the car may have gone and come back. */
export const BLIND_SECONDS = 300;
export const MAX_ACCURACY_M = 100;
/** Cut off with less than this seen: the distance is not known. */
const MIN_SEEN_KM = 1;
/** Faster than any car here: a wrong location, not a move. */
const MAX_SPEED_MPS = 55;
/** Standing still, a phone's location wanders about this much. */
const MIN_STEP_M = 12;
const MAX_STEP_M = 40;

export function metresBetween(a: LatLon, b: LatLon): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function usable(p: RoutePoint | null | undefined): p is RoutePoint {
  return (
    !!p &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lon) &&
    Number.isFinite(p.timestamp) &&
    Math.abs(p.lat) <= 90 &&
    Math.abs(p.lon) <= 180 &&
    !(p.lat === 0 && p.lon === 0)
  );
}

function tooFast(a: RoutePoint, b: RoutePoint): boolean {
  const m = metresBetween(a, b);
  return m > 200 && m / Math.max(1, (b.timestamp - a.timestamp) / 1000) > MAX_SPEED_MPS;
}

/** Puts new points into the route: by time, each moment once. */
export function mergeRoute(route: RoutePoint[], more: RoutePoint[]): RoutePoint[] {
  const fresh = more.filter(usable);
  if (fresh.length === 0) return route;
  const last = route[route.length - 1];
  if ((!last || fresh[0].timestamp > last.timestamp) && fresh.every((p, i) => i === 0 || p.timestamp > fresh[i - 1].timestamp)) {
    return [...route, ...fresh];
  }
  const byTime = new Map<number, RoutePoint>();
  for (const p of [...route, ...fresh]) byTime.set(p.timestamp, p);
  return [...byTime.values()].sort((a, b) => a.timestamp - b.timestamp);
}

/** Drops unusable, very rough and impossible points (a jump and back). */
export function cleanRoute(points: RoutePoint[]): RoutePoint[] {
  const rows = mergeRoute([], points).filter((p) => p.accuracy == null || p.accuracy <= MAX_ACCURACY_M);
  const out: RoutePoint[] = [];
  let doubted: RoutePoint | null = null;
  for (const p of rows) {
    const last = out[out.length - 1];
    if (!last || !tooFast(last, p)) {
      out.push(p);
      doubted = null;
    } else if (doubted && !tooFast(doubted, p)) {
      // Two points in a row agree on the new place: the older one was wrong, or there is a hole.
      if (out.length === 1) out.pop();
      out.push(doubted, p);
      doubted = null;
    } else {
      doubted = p;
    }
  }
  return out;
}

/**
 * @param start where the trip began, when the phone knew it
 * @param end   a fresh location at the end; null = the phone could not say, so the last stretch is unknown
 */
export function measureRoute(args: {
  points: RoutePoint[];
  startedAt: number;
  endedAt: number;
  start?: LatLon | null;
  end?: LatLon | null;
}): RouteMeasure {
  const { startedAt, endedAt, start, end } = args;
  const inTrip = cleanRoute(args.points).filter((p) => p.timestamp >= startedAt - 60_000 && p.timestamp <= endedAt + 60_000);
  const rows: RoutePoint[] = [...inTrip];
  if (start && (!rows.length || rows[0].timestamp > startedAt)) rows.unshift({ ...start, timestamp: startedAt });
  if (end) {
    const last = rows[rows.length - 1];
    rows.push({ ...end, timestamp: Math.max(endedAt, (last?.timestamp ?? 0) + 1) });
  }

  if (rows.length === 0) {
    return { distanceKm: null, recordedKm: 0, gaps: [], longestGapSec: Math.max(0, Math.round((endedAt - startedAt) / 1000)), estimated: true };
  }

  const gaps: RouteGap[] = [];
  let recordedM = 0;
  let longestGapSec = Math.max(0, (rows[0].timestamp - startedAt) / 1000, (endedAt - rows[rows.length - 1].timestamp) / 1000);
  let from = rows[0];
  for (let i = 1; i < rows.length; i++) {
    const prev = rows[i - 1];
    const p = rows[i];
    const seconds = (p.timestamp - prev.timestamp) / 1000;
    longestGapSec = Math.max(longestGapSec, seconds);
    const straightKm = metresBetween(prev, p) / 1000;
    if ((seconds > GAP_SECONDS || tooFast(prev, p)) && straightKm > GAP_KM) {
      recordedM += metresBetween(from, prev);
      gaps.push({ from: { lat: prev.lat, lon: prev.lon }, to: { lat: p.lat, lon: p.lon }, seconds: Math.round(seconds), straightKm: round2(straightKm) });
      from = p;
      continue;
    }
    const step = Math.min(MAX_STEP_M, Math.max(MIN_STEP_M, p.accuracy ?? 0));
    const moved = metresBetween(from, p);
    if (moved >= step) {
      recordedM += moved;
      from = p;
    }
  }

  const recordedKm = round2(recordedM / 1000);
  const gapKm = gaps.reduce((sum, g) => sum + straightLineRoadKm(g.straightKm), 0);
  const lastAt = rows[rows.length - 1].timestamp;
  const unseenSec = end ? 0 : (endedAt - lastAt) / 1000;
  // One place and no end, or cut off with next to nothing seen: those few metres would look real.
  // More than that is kept and marked: km the phone did see must not be lost.
  const known = rows.length > 1 && !(unseenSec > BLIND_SECONDS && recordedKm + gapKm < MIN_SEEN_KM);
  return {
    distanceKm: known ? round2(recordedKm + gapKm) : null,
    recordedKm,
    // With no distance there is nothing to add road km to.
    gaps: known ? gaps : [],
    longestGapSec: Math.round(longestGapSec),
    estimated: !known || gaps.length > 0 || longestGapSec > BLIND_SECONDS || unseenSec > GAP_SECONDS,
  };
}

export function distanceInfoOf(m: RouteMeasure): TripDistanceInfo {
  return {
    recordedKm: m.recordedKm,
    gapKm: m.distanceKm == null ? 0 : round2(m.distanceKm - m.recordedKm),
    gapCount: m.gaps.length,
    longestGapSec: m.longestGapSec,
    ...(m.gaps.length ? { gapMethod: 'straight_line' as const } : {}),
  };
}

/**
 * The road km for each hole, when the server could work them out. A road shorter than the straight line, or
 * one the car could not have driven in that time, keeps the estimate.
 */
export function withRoadKm(
  info: TripDistanceInfo,
  gaps: RouteGap[],
  roadKm: (number | null | undefined)[],
): { distanceKm: number; info: TripDistanceInfo } {
  let gapKm = 0;
  let allRoad = gaps.length > 0;
  gaps.forEach((g, i) => {
    const km = roadKm[i];
    const possible = typeof km === 'number' && Number.isFinite(km) && km >= g.straightKm * 0.9 && km <= (g.seconds * MAX_SPEED_MPS) / 1000;
    if (!possible) allRoad = false;
    gapKm += possible ? (km as number) : straightLineRoadKm(g.straightKm);
  });
  return {
    distanceKm: round2(info.recordedKm + gapKm),
    info: { ...info, gapKm: round2(gapKm), gapMethod: allRoad ? 'road' : 'straight_line' },
  };
}

/** At most `max` points, spread evenly, first and last kept. */
export function thinRoute(points: RoutePoint[], max: number): RoutePoint[] {
  if (points.length <= max) return points;
  const out: RoutePoint[] = [];
  for (let i = 0; i < max; i++) out.push(points[Math.round((i * (points.length - 1)) / (max - 1))]);
  return out;
}
