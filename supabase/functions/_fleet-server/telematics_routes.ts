/**
 * Roam Tracking (Phase 3): the fleet's GPS day totals for a date range.
 *   GET {basePath}/telematics/days?from=YYYY-MM-DD&to=YYYY-MM-DD
 * Rows come from fleet.vehicle_telematics_day via public.telematics_days (one org, at most 62 days).
 */
import type { Context, Hono } from "npm:hono@4.3.11";
import { requirePermission } from "./rbac_middleware.ts";
import { getOrgId } from "./org_scope.ts";
import { getServiceClient } from "./service_client.ts";
import {
  buildVehiclesNow,
  type CompanyVehicle,
  readerAuthHeader,
  type ServerDevice,
  type ServerPosition,
} from "./telematics_now.ts";
import { registerPumpCheckRoutes } from "./telematics_pump_routes.ts";

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 62;

export function telematicsRangeError(from: string, to: string): string | null {
  if (!YMD.test(from) || !YMD.test(to)) return "from and to must be YYYY-MM-DD";
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return "to must be on or after from";
  if ((b - a) / 86_400_000 + 1 > MAX_DAYS) return `at most ${MAX_DAYS} days`;
  return null;
}

export function registerTelematicsRoutes(app: Hono, basePath: string): void {
  app.get(`${basePath}/telematics/days`, requirePermission("fuel.view"), async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId) return c.json({ error: "No organization" }, 403);
    const from = c.req.query("from") ?? "";
    const to = c.req.query("to") ?? "";
    const bad = telematicsRangeError(from, to);
    if (bad) return c.json({ error: bad }, 400);
    try {
      const { data, error } = await getServiceClient().rpc("telematics_days", {
        p_org: orgId,
        p_from: from,
        p_to: to,
      });
      if (error) throw error;
      const days = (data ?? []).map((r: Record<string, unknown>) => ({
        vehicleId: String(r.vehicle_id),
        day: String(r.day),
        trackerId: String(r.tracker_id),
        distanceKm: Number(r.distance_km) || 0,
        startOdometerKm: r.start_odometer_km == null ? null : Number(r.start_odometer_km),
        endOdometerKm: r.end_odometer_km == null ? null : Number(r.end_odometer_km),
        engineMinutes: Number(r.engine_minutes) || 0,
        idleMinutes: Number(r.idle_minutes) || 0,
        movingMinutes: Number(r.moving_minutes) || 0,
        maxSpeedKmh: r.max_speed_kmh == null ? null : Number(r.max_speed_kmh),
        positions: Number(r.positions) || 0,
        lastFixAt: r.last_fix_at == null ? null : String(r.last_fix_at),
      }));
      return c.json({ from, to, days });
    } catch (e) {
      console.error("[telematics/days]", e instanceof Error ? e.message : e);
      return c.json({ error: "Could not load tracking data" }, 500);
    }
  });

  // "Where is it now": read live from the tracking server with the read-only roam-reader login (nothing stored).
  app.get(`${basePath}/telematics/now`, requirePermission("vehicles.view"), async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId) return c.json({ error: "No organization" }, 403);
    try {
      const { data, error } = await getServiceClient()
        .from("fleet_vehicles")
        .select("id, gps_tracker_id")
        .eq("organization_id", orgId)
        .not("gps_tracker_id", "is", null)
        .limit(2000);
      if (error) throw error;
      const vehicles = (data ?? []) as CompanyVehicle[];
      if (!vehicles.length) return c.json({ vehicles: [], checkedAt: new Date().toISOString() });

      const live = await readTrackingServer();
      if ("error" in live) return c.json({ error: live.error, code: live.code }, live.status);
      return c.json({
        vehicles: buildVehiclesNow(vehicles, live.devices, live.positions, Date.now()),
        checkedAt: new Date(live.at).toISOString(),
      });
    } catch (e) {
      console.error("[telematics/now]", e instanceof Error ? e.message : e);
      return c.json({ error: "Could not load where the cars are" }, 500);
    }
  });

  // "Was it at the pump?": each fill on a tracked car checked against the car's positions.
  registerPumpCheckRoutes(app, basePath);
}

/** Positions of one device between two times, from the tracking server (history; nothing stored). */
export async function readDevicePositions(deviceId: number, fromMs: number, toMs: number): Promise<ServerPosition[]> {
  const auth = readerAuthHeader(Deno.env.get("ROAM_TRACKING_READER"));
  if (!auth) throw new Error("TRACKING_NOT_SET_UP");
  const base = (Deno.env.get("ROAM_TRACKING_URL") || "https://track.roamfleet.co").replace(/\/+$/, "");
  const q = new URLSearchParams({
    deviceId: String(deviceId),
    from: new Date(fromMs).toISOString(),
    to: new Date(toMs).toISOString(),
  });
  const res = await fetch(`${base}/api/positions?${q}`, {
    headers: { Authorization: auth, Accept: "application/json" },
    signal: AbortSignal.timeout(HISTORY_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`tracking server positions ${res.status}`);
  const body = await res.json();
  return Array.isArray(body) ? body : [];
}
const HISTORY_TIMEOUT_MS = 8_000;

/** The tracking server's answer is kept this long, so many page opens cost one call (plan W-07). */
export const NOW_CACHE_MS = 30_000;
const NOW_TIMEOUT_MS = 5_000;
/** Tests only: forget the cached answer. */
export function resetNowCache(): void {
  nowCache = null;
}
let nowCache: { at: number; devices: ServerDevice[]; positions: ServerPosition[] } | null = null;

type LiveAnswer =
  | { at: number; devices: ServerDevice[]; positions: ServerPosition[] }
  | { error: string; code: string; status: 503 };

export async function readTrackingServer(): Promise<LiveAnswer> {
  if (nowCache && Date.now() - nowCache.at < NOW_CACHE_MS) return nowCache;
  const auth = readerAuthHeader(Deno.env.get("ROAM_TRACKING_READER"));
  if (!auth) return { error: "Tracking isn't set up yet.", code: "TRACKING_NOT_SET_UP", status: 503 };
  const base = (Deno.env.get("ROAM_TRACKING_URL") || "https://track.roamfleet.co").replace(/\/+$/, "");
  const get = async (path: string) => {
    const res = await fetch(`${base}${path}`, {
      headers: { Authorization: auth, Accept: "application/json" },
      signal: AbortSignal.timeout(NOW_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`tracking server ${path} ${res.status}`);
    return await res.json();
  };
  try {
    const [devices, positions] = await Promise.all([get("/api/devices"), get("/api/positions")]);
    nowCache = {
      at: Date.now(),
      devices: Array.isArray(devices) ? devices : [],
      positions: Array.isArray(positions) ? positions : [],
    };
    return nowCache;
  } catch (e) {
    console.error("[telematics/now] tracking server", e instanceof Error ? e.message : e);
    return { error: "The tracking server isn't answering right now.", code: "TRACKING_SERVER_DOWN", status: 503 };
  }
}
