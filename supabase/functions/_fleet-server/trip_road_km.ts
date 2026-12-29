/**
 * POST /trips/road-km — the road distance across each stretch of a Roam trip the driver's phone did not record.
 * Paid Google calls, so: signed-in company people only, few legs, rate limited. Places are never logged.
 */
import type { Hono } from "npm:hono@4.3.11";
import {
  fetchLegacyDirectionsKm,
  fetchRoutesApiKm,
  googleMapsServerKey,
} from "../_shared/directionsRoute.ts";
import { assertRateLimit } from "../_shared/rateLimit.ts";
import { logProviderCall } from "./api_usage_logger.ts";
import { requireAuth, type RbacUser } from "./rbac_middleware.ts";

export const MAX_ROAD_LEGS = 10;
/** Jamaica end to end is about 235 km: a longer leg is a wrong location, not a drive. */
const MAX_LEG_KM = 250;

export type RoadPoint = { lat: number; lon: number };
export type RoadLeg = { from: RoadPoint; to: RoadPoint };

function readPoint(raw: unknown): RoadPoint | null {
  const p = raw as { lat?: unknown; lon?: unknown } | null;
  if (typeof p?.lat !== "number" || typeof p?.lon !== "number") return null;
  if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon) || Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180) return null;
  return { lat: p.lat, lon: p.lon };
}

/** null = the request itself is wrong. */
export function readRoadLegs(body: unknown): RoadLeg[] | null {
  const legs = (body as { legs?: unknown } | null)?.legs;
  if (!Array.isArray(legs) || legs.length === 0) return null;
  const out: RoadLeg[] = [];
  for (const leg of legs.slice(0, MAX_ROAD_LEGS)) {
    const from = readPoint((leg as { from?: unknown } | null)?.from);
    const to = readPoint((leg as { to?: unknown } | null)?.to);
    if (!from || !to) return null;
    out.push({ from, to });
  }
  return out;
}

export async function roadKmForLeg(leg: RoadLeg, apiKey: string, fetchFn: typeof fetch = fetch): Promise<number | null> {
  const args = { apiKey, fromLat: leg.from.lat, fromLng: leg.from.lon, toLat: leg.to.lat, toLng: leg.to.lon, fetchFn };
  let hit = await fetchLegacyDirectionsKm(args);
  if (hit.km == null && hit.failure?.legacyBlocked) hit = await fetchRoutesApiKm(args);
  return hit.km != null && hit.km <= MAX_LEG_KM ? Math.round(hit.km * 100) / 100 : null;
}

export function registerTripRoadKmRoute(app: Hono) {
  app.post("/make-server-37f42386/trips/road-km", requireAuth({ requireOrg: true }), async (c) => {
    const user = (c as unknown as { get(k: "rbacUser"): RbacUser | undefined }).get("rbacUser");
    const limited = await assertRateLimit(c, `fleet:trip-road-km:${user?.userId || "unknown"}`, { max: 20, windowMs: 60_000 });
    if (limited) return limited;

    const legs = readRoadLegs(await c.req.json().catch(() => null));
    if (!legs) return c.json({ error: "legs needed" }, 400);
    const apiKey = googleMapsServerKey();
    if (!apiKey) return c.json({ km: legs.map(() => null) });

    const km = await Promise.all(legs.map((leg) => roadKmForLeg(leg, apiKey)));
    const failed = km.every((v) => v == null);
    logProviderCall({
      provider: "google_maps",
      service: "directions",
      route: "/make-server-37f42386/trips/road-km",
      status: failed ? "error" : "success",
      httpStatus: failed ? 502 : 200,
      requests: legs.length,
    }).catch(() => {/* never break the answer */});
    return c.json({ km });
  });
}
