/**
 * Roam Tracking, Fleet Admin "Trackers" screen (plan docs/roam-tracking-trackers-screen-plan.md).
 * Pure helpers: Roam's cars-with-a-tracker merged with the tracking server's tracker list (as roam-manager).
 */
import { readerAuthHeader, type ServerPosition, trackerState } from "./telematics_now.ts";

export type TrackerKind = "hardware" | "phone";
export type TrackerRowState =
  | "online"
  | "last_seen"
  | "offline"
  | "never"
  | "not_connected"
  | "cant_reach";

/** One car with a tracker, from public.telematics_admin_trackers(). */
export type RoamTrackerCar = {
  trackerId: string;
  vehicleId: string;
  orgId: string | null;
  company: string | null;
  plate: string | null;
  make: string | null;
  model: string | null;
  year: number | null;
};

export type ManagerDevice = {
  id: number;
  name?: string | null;
  uniqueId: string;
  attributes?: Record<string, unknown> | null;
};

export type TrackerRow = {
  trackerId: string;
  name: string | null;
  kind: TrackerKind;
  /** null = "Not on a car". */
  vehicleId: string | null;
  orgId: string | null;
  company: string | null;
  plate: string | null;
  car: string | null;
  state: TrackerRowState;
  lastReportAt: string | null;
};

export type TrackerCounts = { online: number; lastSeen: number; offline: number; notOnCar: number };

const norm = (s: unknown) => String(s ?? "").replace(/[\s-]/g, "").toUpperCase();

/** The type saved on the tracking server; otherwise a 15-digit number is a hardware tracker's IMEI. */
export function trackerKind(trackerId: string, attributes?: Record<string, unknown> | null): TrackerKind {
  const saved = attributes?.roamKind;
  if (saved === "hardware" || saved === "phone") return saved;
  return /^\d{15}$/.test(trackerId) ? "hardware" : "phone";
}

function carName(c: RoamTrackerCar): string | null {
  const s = [c.make, c.model, c.year].filter((x) => x != null && String(x).trim()).join(" ");
  return s || null;
}

/** Problems first: Offline, Never sent anything, Not on a car, Not connected, Can't reach; then the rest by plate. */
function sortRank(r: TrackerRow): number {
  if (r.state === "offline") return 0;
  if (r.state === "never") return 1;
  if (r.vehicleId == null) return 2;
  if (r.state === "not_connected") return 3;
  if (r.state === "cant_reach") return 4;
  return 5;
}

/**
 * One row per tracker: every car Roam has with a tracker, plus every tracker on the tracking server
 * that is on no car. `devices`/`positions` are null when the tracking server can't be reached.
 */
export function buildTrackerRows(
  cars: RoamTrackerCar[],
  devices: ManagerDevice[] | null,
  positions: ServerPosition[] | null,
  nowMs: number,
): { rows: TrackerRow[]; counts: TrackerCounts } {
  const serverUp = devices != null;
  const deviceByTracker = new Map<string, ManagerDevice>();
  for (const d of devices ?? []) if (d?.uniqueId) deviceByTracker.set(norm(d.uniqueId), d);
  const lastFix = new Map<number, string>();
  for (const p of positions ?? []) {
    if (!p || p.deviceId == null || !p.fixTime) continue;
    const prev = lastFix.get(p.deviceId);
    if (!prev || p.fixTime > prev) lastFix.set(p.deviceId, p.fixTime);
  }
  const stateOf = (d: ManagerDevice | undefined): { state: TrackerRowState; at: string | null } => {
    if (!serverUp) return { state: "cant_reach", at: null };
    if (!d) return { state: "not_connected", at: null };
    const at = lastFix.get(d.id) ?? null;
    const s = trackerState(at, nowMs);
    return { state: s === "not_reporting" ? "never" : s, at };
  };

  const rows: TrackerRow[] = [];
  const onCar = new Set<string>();
  for (const c of cars) {
    const id = norm(c.trackerId);
    if (!id) continue;
    onCar.add(id);
    const d = deviceByTracker.get(id);
    const { state, at } = stateOf(d);
    rows.push({
      trackerId: id,
      name: d?.name ?? null,
      kind: trackerKind(id, d?.attributes),
      vehicleId: c.vehicleId,
      orgId: c.orgId,
      company: c.company,
      plate: c.plate,
      car: carName(c),
      state,
      lastReportAt: at,
    });
  }
  for (const d of devices ?? []) {
    const id = norm(d.uniqueId);
    if (!id || onCar.has(id)) continue;
    const { state, at } = stateOf(d);
    rows.push({
      trackerId: id,
      name: d.name ?? null,
      kind: trackerKind(id, d.attributes),
      vehicleId: null,
      orgId: null,
      company: null,
      plate: null,
      car: null,
      state,
      lastReportAt: at,
    });
  }

  rows.sort((a, b) => sortRank(a) - sortRank(b) || String(a.plate ?? a.trackerId).localeCompare(String(b.plate ?? b.trackerId)));
  const counts: TrackerCounts = { online: 0, lastSeen: 0, offline: 0, notOnCar: 0 };
  for (const r of rows) {
    if (r.state === "online") counts.online++;
    else if (r.state === "last_seen") counts.lastSeen++;
    else if (r.state === "offline") counts.offline++;
    if (r.vehicleId == null) counts.notOnCar++;
  }
  return { rows, counts };
}

/** The login part of an "email:password" secret (never the password). */
export function secretEmail(secret: string | undefined | null): string | null {
  const s = String(secret ?? "").trim();
  const i = s.indexOf(":");
  return i > 0 ? s.slice(0, i).toLowerCase() : null;
}

export { readerAuthHeader as managerAuthHeader };
