/**
 * Roam Tracking (Phase 3): the fleet's GPS day totals for a date range.
 *   GET {basePath}/telematics/days?from=YYYY-MM-DD&to=YYYY-MM-DD
 * Rows come from fleet.vehicle_telematics_day via public.telematics_days (one org, at most 62 days).
 */
import type { Context, Hono } from "npm:hono@4.3.11";
import { requirePermission } from "./rbac_middleware.ts";
import { getOrgId } from "./org_scope.ts";
import { getServiceClient } from "./service_client.ts";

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
}
