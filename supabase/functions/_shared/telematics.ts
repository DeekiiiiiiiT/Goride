/**
 * Roam Tracking: shared rules for tracker IDs and the day totals the tracking server sends.
 * Used by fleet-core (vehicle save) and fleet-telematics-ingest (the tracking server's door).
 */

/** Letters and digits only, 6–20 long, upper case. "" / null → null (no tracker). Bad value → false. */
export function normalizeTrackerId(raw: unknown): string | null | false {
  if (raw == null) return null;
  const s = String(raw).replace(/[\s-]/g, "").toUpperCase();
  if (!s) return null;
  return /^[0-9A-Z]{6,20}$/.test(s) ? s : false;
}

export type TelematicsDayRow = {
  trackerId: string;
  day: string;
  distanceKm: number;
  startOdometerKm: number | null;
  endOdometerKm: number | null;
  engineMinutes: number;
  idleMinutes: number;
  movingMinutes: number;
  maxSpeedKmh: number | null;
  positions: number;
  firstFixAt: string | null;
  lastFixAt: string | null;
  lastLat: number | null;
  lastLng: number | null;
};

const MAX_ROWS = 2000;
/** A car can't drive more than this in one day; anything above is a bad GPS jump. */
const MAX_KM_PER_DAY = 2500;

function numOrNull(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function wholeMinutes(v: unknown): number {
  const n = numOrNull(v);
  if (n == null || n < 0) return 0;
  return Math.min(Math.round(n), 1440);
}

function isoOrNull(v: unknown): string | null {
  if (typeof v !== "string" || !v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * Checks and cleans a batch from the tracking server. Bad rows are dropped and counted,
 * never guessed. Distance above MAX_KM_PER_DAY is dropped too.
 */
export function cleanTelematicsDays(input: unknown): { rows: TelematicsDayRow[]; dropped: number } | { error: string } {
  if (!Array.isArray(input)) return { error: "rows must be a list" };
  if (input.length > MAX_ROWS) return { error: `too many rows (max ${MAX_ROWS})` };
  const rows: TelematicsDayRow[] = [];
  let dropped = 0;
  for (const raw of input) {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const trackerId = normalizeTrackerId(r.trackerId);
    const day = typeof r.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.day) ? r.day : null;
    const distanceKm = numOrNull(r.distanceKm) ?? 0;
    if (!trackerId || !day || distanceKm < 0 || distanceKm > MAX_KM_PER_DAY) {
      dropped++;
      continue;
    }
    const lat = numOrNull(r.lastLat);
    const lng = numOrNull(r.lastLng);
    const goodPoint = lat != null && lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    rows.push({
      trackerId,
      day,
      distanceKm: Math.round(distanceKm * 100) / 100,
      startOdometerKm: numOrNull(r.startOdometerKm),
      endOdometerKm: numOrNull(r.endOdometerKm),
      engineMinutes: wholeMinutes(r.engineMinutes),
      idleMinutes: wholeMinutes(r.idleMinutes),
      movingMinutes: wholeMinutes(r.movingMinutes),
      maxSpeedKmh: numOrNull(r.maxSpeedKmh),
      positions: Math.max(0, Math.trunc(numOrNull(r.positions) ?? 0)),
      firstFixAt: isoOrNull(r.firstFixAt),
      lastFixAt: isoOrNull(r.lastFixAt),
      lastLat: goodPoint ? lat : null,
      lastLng: goodPoint ? lng : null,
    });
  }
  return { rows, dropped };
}

/** Constant-time compare for the shared secret. */
export function sameSecret(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}
