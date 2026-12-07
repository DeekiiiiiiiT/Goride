/**
 * "Was it at the pump?" routes (docs/roam-tracking-pump-check-plan.md).
 *   POST {basePath}/telematics/pump-check            body { entryIds: string[] } (max 200)
 *   GET  {basePath}/telematics/pump-check/:entryId/path
 * Saved results are reused only while the fill is unchanged; a result is saved only after the tracker reported
 * past the window. Positions are read live from the tracking server with the read-only login; only final results are saved,
 * in fleet.fuel_fill_tracker_check (through public RPCs). Always one org.
 */
import type { Context, Hono } from "npm:hono@4.3.11";
import { requirePermission } from "./rbac_middleware.ts";
import { getOrgId } from "./org_scope.ts";
import { getServiceClient } from "./service_client.ts";
import type { ServerDevice, ServerPosition } from "./telematics_now.ts";
import { readDevicePositions, readTrackingServer } from "./telematics_routes.ts";
import {
  cantCheck,
  checkPump,
  type PathPoint,
  type PumpCheck,
  type PumpFill,
  pointsInWindow,
  pumpWindow,
  savedToCheck,
  thinPath,
} from "./telematics_pump.ts";

export const MAX_PUMP_IDS = 200;
const MAX_PATH_POINTS = 500;
/** Fills on one tracker closer than this are read in one call to the tracking server. */
const MERGE_GAP_MS = 6 * 3_600_000;

export type FillRow = { id: string; vehicle_id: string; date: string; time: string | null; station_id: string | null };
export type StationRow = { id: string; name: string | null; lat: number | null; lng: number | null };
/** The tracker on a car now, and when it was put on (null = before we kept that date). */
export type TrackerOnCar = { tracker: string; sinceMs: number | null };
/** The tracking server's device list plus each device's latest position. */
export type ServerNow = { devices: ServerDevice[]; positions: ServerPosition[] };

/** Everything the check needs from outside, so tests can stand in for the database and the tracking server. */
export type PumpDeps = {
  savedChecks(orgId: string, ids: string[]): Promise<Record<string, unknown>[]>;
  fills(orgId: string, ids: string[]): Promise<FillRow[]>;
  trackers(orgId: string, vehicleIds: string[]): Promise<Map<string, TrackerOnCar>>;
  stations(ids: string[]): Promise<StationRow[]>;
  devices(): Promise<ServerNow | { error: string }>;
  positions(deviceId: number, fromMs: number, toMs: number): Promise<ServerPosition[]>;
  save(orgId: string, rows: Record<string, unknown>[]): Promise<void>;
};

const norm = (s: unknown) => String(s ?? "").trim().toUpperCase();
const fixMs = (p: ServerPosition) => Date.parse(String(p?.fixTime ?? ""));

/** A saved result still counts only while the fill's car, station and time are what they were when it was saved. */
export function savedStillFits(r: Record<string, unknown>, f: FillRow): boolean {
  if (String(r.vehicle_id ?? "") !== f.vehicle_id) return false;
  if ((r.station_id == null ? null : String(r.station_id)) !== f.station_id) return false;
  const w = pumpWindow(String(f.date).slice(0, 10), f.time);
  if (!w) return false;
  return Date.parse(String(r.window_from ?? "")) === w.from && Date.parse(String(r.window_to ?? "")) === w.to;
}

/** Latest fix time per device, from the server's "latest position" list. */
export function latestFixByDevice(positions: ServerPosition[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const p of positions) {
    if (!p || p.deviceId == null) continue;
    const t = fixMs(p);
    if (Number.isFinite(t) && t > (out.get(p.deviceId) ?? -Infinity)) out.set(p.deviceId, t);
  }
  return out;
}

/** Positions from before the tracker went on this car belong to the car it was on before. */
const sinceOnly = (positions: ServerPosition[], sinceMs: number | null) =>
  sinceMs == null ? positions : positions.filter((p) => fixMs(p) >= sinceMs);

export async function runPumpChecks(
  deps: PumpDeps,
  orgId: string,
  entryIds: string[],
  nowMs: number,
): Promise<{ checks: Record<string, PumpCheck>; error?: string }> {
  const ids = [...new Set(entryIds.map(String).filter(Boolean))].slice(0, MAX_PUMP_IDS);
  const checks: Record<string, PumpCheck> = {};
  if (!ids.length) return { checks };

  const fills = await deps.fills(orgId, ids);
  if (!fills.length) return { checks };
  const fillById = new Map(fills.map((f) => [f.id, f]));
  for (const r of await deps.savedChecks(orgId, ids)) {
    const f = fillById.get(String(r.fuel_entry_id));
    if (f && savedStillFits(r, f)) checks[f.id] = savedToCheck(r);
  }
  const missing = fills.filter((f) => !checks[f.id]);
  if (!missing.length) return { checks };

  const trackerByVehicle = await deps.trackers(orgId, [...new Set(missing.map((f) => f.vehicle_id))]);
  const tracked = missing.filter((f) => trackerByVehicle.has(f.vehicle_id));
  if (!tracked.length) return { checks };

  const stationIds = [...new Set(tracked.map((f) => f.station_id).filter((s): s is string => !!s))];
  const stationById = new Map((stationIds.length ? await deps.stations(stationIds) : []).map((s) => [s.id, s]));
  const toPumpFill = (f: FillRow): PumpFill => {
    const s = f.station_id ? stationById.get(f.station_id) : undefined;
    const spot = s && s.lat != null && s.lng != null ? { lat: Number(s.lat), lng: Number(s.lng) } : null;
    return { entryId: f.id, date: String(f.date).slice(0, 10), time: f.time, stationId: f.station_id, station: spot };
  };

  // Fills that can't be checked whatever the tracker says need no positions.
  type Need = { fill: FillRow; pf: PumpFill; on: TrackerOnCar; from: number; to: number; windowTo: number };
  const needPositions: Need[] = [];
  for (const f of tracked) {
    const pf = toPumpFill(f);
    const first = checkPump(pf, [], nowMs);
    if (first.result === "cant_check") {
      checks[f.id] = first;
      continue;
    }
    const w = pumpWindow(pf.date, pf.time)!;
    const on = trackerByVehicle.get(f.vehicle_id)!;
    if (on.sinceMs != null && on.sinceMs > w.to) {
      checks[f.id] = cantCheck(f.id, "tracker put on after this fill", w);
      continue;
    }
    const from = on.sinceMs != null ? Math.max(w.from, on.sinceMs) : w.from;
    needPositions.push({ fill: f, pf, on, from, to: Math.min(w.to, nowMs), windowTo: w.to });
  }
  if (!needPositions.length) return { checks };

  const live = await deps.devices();
  if ("error" in live) return { checks, error: live.error };
  const deviceByTracker = new Map(live.devices.filter((d) => d?.uniqueId).map((d) => [norm(d.uniqueId), d.id]));
  const lastFix = latestFixByDevice(live.positions);

  const toSave: Record<string, unknown>[] = [];
  const byTracker = new Map<string, Need[]>();
  for (const n of needPositions) byTracker.set(n.on.tracker, [...(byTracker.get(n.on.tracker) ?? []), n]);
  try {
    for (const [tracker, list] of byTracker) {
      const deviceId = deviceByTracker.get(norm(tracker));
      list.sort((a, b) => a.from - b.from);
      // Merge close windows so one call covers several fills.
      const groups: { from: number; to: number; items: Need[] }[] = [];
      for (const n of list) {
        const g = groups[groups.length - 1];
        if (g && n.from - g.to <= MERGE_GAP_MS) {
          g.to = Math.max(g.to, n.to);
          g.items.push(n);
        } else groups.push({ from: n.from, to: n.to, items: [n] });
      }
      for (const g of groups) {
        // A tracker the server doesn't know sends nothing: "no data", not saved (it may be connected later).
        const positions = deviceId == null ? [] : await deps.positions(deviceId, g.from, g.to);
        for (const n of g.items) {
          const check = checkPump(n.pf, sinceOnly(positions, n.on.sinceMs), nowMs);
          // Saved only once the tracker has reported after the window: positions it buffered offline
          // can't still be on their way.
          const reportedAfter = deviceId != null && (lastFix.get(deviceId) ?? -Infinity) > n.windowTo;
          if (!reportedAfter) check.final = false;
          checks[n.fill.id] = check;
          if (check.final && check.result !== "cant_check") {
            toSave.push({
              fuel_entry_id: n.fill.id,
              vehicle_id: n.fill.vehicle_id,
              tracker_id: tracker,
              station_id: n.fill.station_id,
              result: check.result,
              nearest_m: check.nearestM,
              nearest_at: check.nearestAt,
              at_from: check.atFrom,
              at_to: check.atTo,
              window_from: check.windowFrom,
              window_to: check.windowTo,
            });
          }
        }
      }
    }
  } catch (e) {
    console.error("[telematics/pump-check] tracking server", e instanceof Error ? e.message : e);
    if (toSave.length) await deps.save(orgId, toSave);
    return { checks, error: "The tracking server isn't answering right now." };
  }
  if (toSave.length) await deps.save(orgId, toSave);
  return { checks };
}

function liveDeps(): PumpDeps {
  const db = getServiceClient();
  return {
    async savedChecks(orgId, ids) {
      const { data, error } = await db.rpc("telematics_pump_checks", { p_org: orgId, p_entry_ids: ids });
      if (error) throw error;
      return (data ?? []) as Record<string, unknown>[];
    },
    async fills(orgId, ids) {
      const { data, error } = await db
        .from("fleet_fuel_entries")
        .select("id, vehicle_id, date, time:payload_json->>time, station_id:payload_json->>matchedStationId")
        .eq("organization_id", orgId)
        .in("id", ids)
        .limit(MAX_PUMP_IDS);
      if (error) throw error;
      return ((data ?? []) as Record<string, unknown>[])
        .filter((r) => r.vehicle_id && r.date)
        .map((r) => ({
          id: String(r.id),
          vehicle_id: String(r.vehicle_id),
          date: String(r.date),
          time: r.time == null || r.time === "" ? null : String(r.time),
          station_id: r.station_id == null || r.station_id === "" ? null : String(r.station_id),
        }));
    },
    async trackers(orgId, vehicleIds) {
      const { data, error } = await db
        .from("fleet_vehicles")
        .select("id, gps_tracker_id, gps_tracker_since")
        .eq("organization_id", orgId)
        .in("id", vehicleIds)
        .not("gps_tracker_id", "is", null)
        .limit(MAX_PUMP_IDS);
      if (error) throw error;
      return new Map(
        ((data ?? []) as { id: string; gps_tracker_id: string; gps_tracker_since: string | null }[]).map((v) => {
          const since = v.gps_tracker_since ? Date.parse(v.gps_tracker_since) : NaN;
          return [v.id, { tracker: v.gps_tracker_id, sinceMs: Number.isFinite(since) ? since : null }];
        }),
      );
    },
    async stations(ids) {
      // Stations are shared master data (Dominion), not one company's.
      const { data, error } = await db.from("fleet_stations").select("id, name, lat, lng").in("id", ids).limit(MAX_PUMP_IDS);
      if (error) throw error;
      return (data ?? []) as StationRow[];
    },
    async devices() {
      const live = await readTrackingServer();
      return "error" in live ? { error: live.error } : { devices: live.devices, positions: live.positions };
    },
    positions: readDevicePositions,
    async save(orgId, rows) {
      const { error } = await db.rpc("telematics_save_pump_checks", { p_org: orgId, p_rows: rows });
      if (error) console.error("[telematics/pump-check] save", error.message);
    },
  };
}

export function registerPumpCheckRoutes(app: Hono, basePath: string): void {
  app.post(`${basePath}/telematics/pump-check`, requirePermission("vehicles.view"), async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId) return c.json({ error: "No organization" }, 403);
    let entryIds: unknown;
    try {
      entryIds = ((await c.req.json()) as { entryIds?: unknown })?.entryIds;
    } catch {
      return c.json({ error: "entryIds must be a list" }, 400);
    }
    if (!Array.isArray(entryIds) || entryIds.length > MAX_PUMP_IDS) {
      return c.json({ error: `entryIds must be a list of at most ${MAX_PUMP_IDS}` }, 400);
    }
    try {
      return c.json(await runPumpChecks(liveDeps(), orgId, entryIds.map(String), Date.now()));
    } catch (e) {
      console.error("[telematics/pump-check]", e instanceof Error ? e.message : e);
      return c.json({ error: "Could not check the fills" }, 500);
    }
  });

  app.get(`${basePath}/telematics/pump-check/:entryId/path`, requirePermission("vehicles.view"), async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId) return c.json({ error: "No organization" }, 403);
    const entryId = c.req.param("entryId");
    try {
      const deps = liveDeps();
      const [fill] = await deps.fills(orgId, [entryId]);
      if (!fill) return c.json({ error: "Fill not found" }, 404);
      const on = (await deps.trackers(orgId, [fill.vehicle_id])).get(fill.vehicle_id);
      if (!on) return c.json({ error: "This car has no tracker" }, 404);
      const [station] = fill.station_id ? await deps.stations([fill.station_id]) : [];
      const w = pumpWindow(String(fill.date).slice(0, 10), fill.time);
      if (!w) return c.json({ error: "No date on this fill" }, 400);
      const spotOf = station && station.lat != null && station.lng != null
        ? { lat: Number(station.lat), lng: Number(station.lng) }
        : null;
      if (on.sinceMs != null && on.sinceMs > w.to) {
        return c.json({
          station: spotOf ? { name: station?.name ?? null, ...spotOf } : null,
          points: [],
          check: cantCheck(entryId, "tracker put on after this fill", w),
        });
      }
      const live = await deps.devices();
      if ("error" in live) return c.json({ error: live.error }, 503);
      const dev = live.devices.find((d) => norm(d.uniqueId) === norm(on.tracker));
      const now = Date.now();
      const from = on.sinceMs != null ? Math.max(w.from, on.sinceMs) : w.from;
      const positions = dev ? sinceOnly(await deps.positions(dev.id, from, Math.min(w.to, now)), on.sinceMs) : [];
      const spot = spotOf;
      const check = checkPump(
        { entryId, date: String(fill.date).slice(0, 10), time: fill.time, stationId: fill.station_id, station: spot },
        positions,
        now,
      );
      const lf = dev ? latestFixByDevice(live.positions).get(dev.id) : undefined;
      if (!(lf != null && lf > w.to)) check.final = false;
      const points: PathPoint[] = thinPath(pointsInWindow(positions, w.from, w.to), MAX_PATH_POINTS, check.nearestAt);
      return c.json({
        station: spot ? { name: station?.name ?? null, ...spot } : null,
        points,
        check,
      });
    } catch (e) {
      console.error("[telematics/pump-check/path]", e instanceof Error ? e.message : e);
      return c.json({ error: "The tracking server isn't answering right now." }, 503);
    }
  });
}
