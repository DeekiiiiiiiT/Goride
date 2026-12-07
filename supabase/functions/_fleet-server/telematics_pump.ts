/**
 * Roam Tracking, Phase 3 part 3: "Was it at the pump?" (docs/roam-tracking-pump-check-plan.md).
 * Pure maths: the fill's time window, distance from the car to the station, and the result.
 */
import type { ServerPosition } from "./telematics_now.ts";

/** The car counts as "at the pump" when it came this close to the station. */
export const PUMP_RADIUS_M = 150;
/** A fill with a time is checked from this long before to this long after it. */
export const PUMP_WINDOW_MIN = 45;
/** A result is saved only once its window ended this long ago (late positions can still arrive before that). */
export const PUMP_SETTLE_MIN = 30;
/** The tracking server keeps raw positions this long. */
export const PUMP_KEEP_DAYS = 90;

export type PumpResult = "at_pump" | "not_at_pump" | "no_data" | "cant_check";

export type PumpCheck = {
  entryId: string;
  result: PumpResult;
  /** Plain reason for "cant_check". */
  reason: string | null;
  nearestM: number | null;
  nearestAt: string | null;
  atFrom: string | null;
  atTo: string | null;
  windowFrom: string | null;
  windowTo: string | null;
  /** True when the fill has only a date (the window is that whole day). */
  allDay: boolean;
  /** Saved results and results that are ready to save. */
  final: boolean;
};

export type PumpFill = {
  entryId: string;
  date: string;
  time: string | null;
  stationId: string | null;
  station: { lat: number; lng: number } | null;
};

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const HM = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/;
const JAMAICA = "-05:00"; // Jamaica keeps UTC-5 all year.

/** The window to look at: 45 min each side of the fill time, or the whole Jamaica day when there's no time. */
export function pumpWindow(date: string, time: string | null): { from: number; to: number; allDay: boolean } | null {
  if (!YMD.test(date)) return null;
  const m = time ? HM.exec(time.trim()) : null;
  if (m) {
    const hh = m[1].padStart(2, "0");
    const at = Date.parse(`${date}T${hh}:${m[2]}:${m[3] ?? "00"}${JAMAICA}`);
    if (Number.isFinite(at)) {
      const w = PUMP_WINDOW_MIN * 60_000;
      return { from: at - w, to: at + w, allDay: false };
    }
  }
  const from = Date.parse(`${date}T00:00:00${JAMAICA}`);
  if (!Number.isFinite(from)) return null;
  return { from, to: from + 86_400_000 - 1000, allDay: true };
}

/** Metres between two spots (haversine). */
export function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000;
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export type PathPoint = { lat: number; lng: number; at: string };

/** The positions inside [from, to] that have a usable spot, oldest first. */
export function pointsInWindow(positions: ServerPosition[], from: number, to: number): PathPoint[] {
  const out: PathPoint[] = [];
  for (const p of positions) {
    const at = Date.parse(String(p?.fixTime ?? ""));
    const lat = Number(p?.latitude);
    const lng = Number(p?.longitude);
    if (!Number.isFinite(at) || at < from || at > to) continue;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) continue;
    out.push({ lat, lng, at: new Date(at).toISOString() });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

const iso = (ms: number) => new Date(ms).toISOString();

export function cantCheck(entryId: string, reason: string, w: { from: number; to: number; allDay: boolean } | null): PumpCheck {
  return {
    entryId,
    result: "cant_check",
    reason,
    nearestM: null,
    nearestAt: null,
    atFrom: null,
    atTo: null,
    windowFrom: w ? iso(w.from) : null,
    windowTo: w ? iso(w.to) : null,
    allDay: w?.allDay ?? false,
    final: false,
  };
}

/** Checks one fill against the car's positions (positions may cover more than the window). */
export function checkPump(fill: PumpFill, positions: ServerPosition[], nowMs: number): PumpCheck {
  const w = pumpWindow(fill.date, fill.time);
  if (!w) return cantCheck(fill.entryId, "no date on this fill", null);
  if (!fill.stationId) return cantCheck(fill.entryId, "no station on this fill", w);
  const st = fill.station;
  if (!st || !Number.isFinite(st.lat) || !Number.isFinite(st.lng)) {
    return cantCheck(fill.entryId, "station location unknown", w);
  }
  if (w.from > nowMs) return cantCheck(fill.entryId, "fill time is in the future", w);
  if (nowMs - w.to > PUMP_KEEP_DAYS * 86_400_000) return cantCheck(fill.entryId, "too old to check", w);

  const pts = pointsInWindow(positions, w.from, w.to);
  const final = nowMs - w.to >= PUMP_SETTLE_MIN * 60_000;
  const base = {
    entryId: fill.entryId,
    reason: null,
    windowFrom: iso(w.from),
    windowTo: iso(w.to),
    allDay: w.allDay,
    final,
  };
  if (!pts.length) {
    return { ...base, result: "no_data", nearestM: null, nearestAt: null, atFrom: null, atTo: null };
  }

  let nearest = pts[0];
  let nearestM = Infinity;
  let atFrom: string | null = null;
  let atTo: string | null = null;
  for (const p of pts) {
    const d = distanceM(p.lat, p.lng, st.lat, st.lng);
    if (d < nearestM) {
      nearestM = d;
      nearest = p;
    }
    if (d <= PUMP_RADIUS_M) {
      if (!atFrom) atFrom = p.at;
      atTo = p.at;
    }
  }
  return {
    ...base,
    result: atFrom ? "at_pump" : "not_at_pump",
    nearestM: Math.round(nearestM),
    nearestAt: nearest.at,
    atFrom,
    atTo,
  };
}

/** At most `max` points for the map: evenly thinned, always keeping the first, last and closest ones. */
export function thinPath(points: PathPoint[], max: number, keepAt: string | null): PathPoint[] {
  if (points.length <= max) return points;
  const step = (points.length - 1) / (max - 1);
  const keep = new Set<number>();
  for (let i = 0; i < max; i++) keep.add(Math.round(i * step));
  if (keepAt) {
    const k = points.findIndex((p) => p.at === keepAt);
    if (k >= 0) keep.add(k);
  }
  return [...keep].sort((a, b) => a - b).map((i) => points[i]);
}

/** A saved database row back into a PumpCheck. */
export function savedToCheck(r: Record<string, unknown>): PumpCheck {
  const s = (v: unknown) => (v == null ? null : new Date(String(v)).toISOString());
  const from = s(r.window_from);
  const to = s(r.window_to);
  const allDay = from != null && to != null && Date.parse(to) - Date.parse(from) > 12 * 3_600_000;
  return {
    entryId: String(r.fuel_entry_id),
    result: String(r.result) as PumpResult,
    reason: null,
    nearestM: r.nearest_m == null ? null : Number(r.nearest_m),
    nearestAt: s(r.nearest_at),
    atFrom: s(r.at_from),
    atTo: s(r.at_to),
    windowFrom: from,
    windowTo: to,
    allDay,
    final: true,
  };
}
