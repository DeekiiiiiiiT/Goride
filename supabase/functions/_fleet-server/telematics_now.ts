/**
 * Roam Tracking, "Where is it now" (plan docs/roam-tracking-where-is-it-now-plan.md, W-04 to W-08).
 * Pure helpers: the tracking server's device list + latest positions, matched to ONE company's vehicles.
 * Nothing here stores anything; positions stay on the tracking server.
 */

export type TrackerState = "online" | "last_seen" | "offline" | "not_reporting";

/** A fix younger than this is "Online". */
export const ONLINE_MS = 10 * 60_000;
/** A fix older than this is "Offline". */
export const OFFLINE_MS = 24 * 60 * 60_000;

/** Online under 10 min, Last seen up to 24 h, Offline after that; no fix at all = Not reporting yet. */
export function trackerState(lastFixAt: string | null, nowMs: number): TrackerState {
  if (!lastFixAt) return "not_reporting";
  const t = Date.parse(lastFixAt);
  if (!Number.isFinite(t)) return "not_reporting";
  const age = nowMs - t;
  if (age < ONLINE_MS) return "online";
  if (age <= OFFLINE_MS) return "last_seen";
  return "offline";
}

/** The tracking server reports speed in knots. */
export function knotsToKmh(knots: unknown): number | null {
  const n = Number(knots);
  if (knots == null || !Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 1.852);
}

export type ServerDevice = { id: number; uniqueId: string; lastUpdate?: string | null };
export type ServerPosition = {
  deviceId: number;
  fixTime?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  speed?: number | null;
  course?: number | null;
  attributes?: Record<string, unknown> | null;
};
export type CompanyVehicle = { id: string; gps_tracker_id: string };

export type VehicleNow = {
  vehicleId: string;
  trackerId: string;
  state: TrackerState;
  lastFixAt: string | null;
  lat: number | null;
  lng: number | null;
  speedKmh: number | null;
  /** true / false when the tracker reports it; null when it can't tell (the phone app). */
  engineOn: boolean | null;
  heading: number | null;
};

const norm = (s: unknown) => String(s ?? "").trim().toUpperCase();

/**
 * One row per company vehicle that has a tracker ID. Only trackers on THIS company's vehicles are looked up,
 * so another company's tracker can never appear in the answer.
 */
export function buildVehiclesNow(
  vehicles: CompanyVehicle[],
  devices: ServerDevice[],
  positions: ServerPosition[],
  nowMs: number,
): VehicleNow[] {
  const deviceByTracker = new Map<string, ServerDevice>();
  for (const d of devices) if (d && d.uniqueId) deviceByTracker.set(norm(d.uniqueId), d);
  const positionByDevice = new Map<number, ServerPosition>();
  for (const p of positions) {
    if (!p || p.deviceId == null) continue;
    const prev = positionByDevice.get(p.deviceId);
    if (!prev || String(p.fixTime ?? "") > String(prev.fixTime ?? "")) positionByDevice.set(p.deviceId, p);
  }

  const out: VehicleNow[] = [];
  for (const v of vehicles) {
    const trackerId = norm(v.gps_tracker_id);
    if (!trackerId) continue;
    const device = deviceByTracker.get(trackerId);
    const pos = device ? positionByDevice.get(device.id) : undefined;
    const hasSpot = pos != null && Number.isFinite(Number(pos.latitude)) && Number.isFinite(Number(pos.longitude));
    const lastFixAt = hasSpot ? (pos!.fixTime ?? null) : null;
    const ignition = pos?.attributes?.ignition;
    out.push({
      vehicleId: v.id,
      trackerId,
      state: trackerState(lastFixAt, nowMs),
      lastFixAt,
      lat: hasSpot ? Number(pos!.latitude) : null,
      lng: hasSpot ? Number(pos!.longitude) : null,
      speedKmh: hasSpot ? knotsToKmh(pos!.speed) : null,
      engineOn: typeof ignition === "boolean" ? ignition : null,
      heading: hasSpot && Number.isFinite(Number(pos!.course)) ? Number(pos!.course) : null,
    });
  }
  return out;
}

/** "email:password" → a Basic sign-in header; null when the secret is missing or malformed. */
export function readerAuthHeader(secret: string | undefined | null): string | null {
  const s = String(secret ?? "").trim();
  const i = s.indexOf(":");
  if (i <= 0 || i === s.length - 1) return null;
  return `Basic ${btoa(s)}`;
}
