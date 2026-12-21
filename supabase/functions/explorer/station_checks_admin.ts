/**
 * Dominion Fuel revamp S1 — Station checks (docs/plans/dominion-fuel-revamp.md §5.3, §8.2).
 *
 * GET  /admin/station-checks                      fuel.view   open checks, counts, filters, pages of 50
 * GET  /admin/station-checks/:id                  fuel.view   spot, nearby stations, 10-minute photo links
 * POST /admin/station-checks/:id/link             fuel.check  It's this station (+ alias / fence / pin)
 * POST /admin/station-checks/:id/verify           fuel.check  Verify the pending station (checklist)
 * POST /admin/station-checks/:id/add              fuel.check  Add a new station here (checklist)
 * POST /admin/station-checks/:id/not-a-station    fuel.check  Close; fills go back to their companies
 * GET  /admin/station-checks/stations?q=          fuel.view   find a station by name (checks with no GPS spot)
 * POST /admin/station-checks/retry-releases       fuel.check  "Try again" for fills that failed to go back 8 times
 *
 * Every action calls places.resolve_station_check only (one transaction: close + queue release).
 * The role comes from the database (platform.user_roles), never the sign-in token; refusals are 403.
 * Nothing here ever returns a driver, company, car, card or amount (customerKeys guard).
 */
import type { Hono } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { dominionCan, type DominionAction } from "../../../packages/auth-client/src/dominionPermissions.ts";

type Rec = Record<string, unknown>;
type Ctx = {
  req: { header: (name: string) => string | undefined; param: (k: string) => string; query: (k: string) => string | undefined; json: () => Promise<unknown>; raw: Request };
  json: (body: unknown, status?: number, headers?: Record<string, string>) => Response;
};
type PlatformUser = { id: string; email: string; role: string };

export type StationCheckDeps = {
  admin: () => SupabaseClient;
  requirePlatformAdmin: (c: Ctx) => Promise<PlatformUser | Response>;
  /** Active platform role names from the database. */
  roleNames: (userId: string) => Promise<string[]>;
  /** 10-minute read link for a stored photo key. */
  signPhoto: (key: string) => Promise<string>;
  audit: (actorId: string, action: string, checkId: string, request: Request) => Promise<void>;
};

const ROLE_ORDER = ["superadmin", "platform_owner", "platform_support", "platform_analyst"];
const WHYS = new Set(["pending_station", "outside_fence", "no_station", "gps_unclear", "plug_pin"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PHOTOS = 6;

/** Keys that would carry customer data into Dominion (plan Rule 8). Any of them refuses the answer. */
const CUSTOMER_KEY = /^(organi[sz]ation(_?id)?|org_?id|company(_?id)?|driver(_?id|_?name)?|vehicle(_?id|_?plate)?|plate|card(_?number)?|amount|total_?cost|litres|liters|fuel_?volume)$/i;

export function customerKeys(value: unknown, found: string[] = []): string[] {
  if (!value || typeof value !== "object") return found;
  if (Array.isArray(value)) {
    for (const item of value) customerKeys(item, found);
    return found;
  }
  for (const [key, child] of Object.entries(value as Rec)) {
    if (CUSTOMER_KEY.test(key)) found.push(key);
    customerKeys(child, found);
  }
  return found;
}

export function dbRole(names: string[]): string | null {
  for (const r of ROLE_ORDER) if (names.includes(r)) return r;
  return null;
}

/** Database role + right, or a 403 in plain words. */
export async function requireFuelRight(c: Ctx, deps: StationCheckDeps, right: DominionAction): Promise<PlatformUser | Response> {
  const auth = await deps.requirePlatformAdmin(c);
  if (auth instanceof Response) return auth;
  const role = dbRole(await deps.roleNames(auth.id));
  if (!role) return c.json({ error: "You don't have a Dominion role." }, 403);
  if (!dominionCan(role, right)) return c.json({ error: "Your role can't do this." }, 403);
  return { ...auth, role };
}

/** The database's words → one plain line for the screen. */
export function plainError(message: string): string {
  const m = message.replace(/^.*?ERROR:\s*/i, "").trim();
  if (/already closed/i.test(m)) return "This station check is already closed.";
  if (/not found/i.test(m)) return "That station check is gone. Refresh the list.";
  if (/^Missing:|Not ready to verify|Verify this station first/i.test(m)) return m;
  if (/Say why|Pick a station|Name the station|Put the station/i.test(m)) return m;
  return "Couldn't save. Nothing was changed.";
}

function clean<T>(c: Ctx, data: T, status = 200): Response {
  if (customerKeys(data).length > 0) return c.json({ error: "Could not load station checks" }, 500);
  return c.json(data, status, { "Cache-Control": "no-store" });
}

async function body(c: Ctx): Promise<Rec> {
  const b = await c.req.json().catch(() => ({}));
  return b && typeof b === "object" ? (b as Rec) : {};
}

const reasonOf = (b: Rec) => (typeof b.reason === "string" ? b.reason.trim() : "");

export function attachStationCheckRoutes(app: Hono, deps: StationCheckDeps) {
  app.get("/admin/station-checks", async (c) => {
    const auth = await requireFuelRight(c as unknown as Ctx, deps, "fuel.view");
    if (auth instanceof Response) return auth;
    const why = c.req.query("why") || null;
    const sort = c.req.query("sort") === "oldest" ? "oldest" : "most_waiting";
    const page = Math.max(1, Number(c.req.query("page")) || 1);
    if (why && !WHYS.has(why)) return c.json({ error: "Unknown filter" }, 400);
    const { data, error } = await deps.admin().schema("places").rpc("station_check_list", {
      p_why: why,
      p_sort: sort,
      p_limit: 50,
      p_offset: (page - 1) * 50,
    });
    if (error || data == null) return c.json({ error: "Couldn't load station checks" }, 500);
    return clean(c as unknown as Ctx, { ...(data as Rec), page, pageSize: 50 });
  });

  // Registered before /:id. A check with no GPS spot has no nearby list: staff find its station by name.
  app.get("/admin/station-checks/stations", async (c) => {
    const auth = await requireFuelRight(c as unknown as Ctx, deps, "fuel.view");
    if (auth instanceof Response) return auth;
    const q = (c.req.query("q") || "").trim().slice(0, 60);
    if (q.length < 2) return clean(c as unknown as Ctx, { stations: [] });
    const like = `%${q.replace(/[\\%_]/g, (m) => "\\" + m)}%`;
    const { data, error } = await deps.admin().schema("places")
      .from("station_list_row")
      .select("id, name, status, address, parish_name")
      .in("status", ["verified", "pending", "learnt"])
      .ilike("name", like)
      .order("name")
      .limit(20);
    if (error) return c.json({ error: "Couldn't search stations" }, 500);
    return clean(c as unknown as Ctx, {
      stations: ((data || []) as Rec[]).map((r) => ({
        id: r.id, name: r.name, status: r.status, address: r.address ?? null, parish: r.parish_name ?? null,
      })),
    });
  });

  app.post("/admin/station-checks/retry-releases", async (c) => {
    const ctx = c as unknown as Ctx;
    const auth = await requireFuelRight(ctx, deps, "fuel.check");
    if (auth instanceof Response) return auth;
    const { data, error } = await deps.admin().schema("places").rpc("station_check_release_retry");
    if (error) {
      console.error("[station-checks] retry-releases:", error.message);
      return c.json({ error: "Couldn't try again. Nothing was changed." }, 500);
    }
    await deps.audit(auth.id, "fuel.station_check.retry_releases", "all", c.req.raw);
    return clean(ctx, { ok: true, retried: Number(data) || 0 });
  });

  app.get("/admin/station-checks/:id", async (c) => {
    const ctx = c as unknown as Ctx;
    const auth = await requireFuelRight(ctx, deps, "fuel.view");
    if (auth instanceof Response) return auth;
    const id = c.req.param("id");
    if (!UUID.test(id)) return c.json({ error: "That station check is gone. Refresh the list." }, 404);
    const sb = deps.admin().schema("places");
    const { data: check, error } = await sb
      .from("station_check")
      .select("id, why, place_id, lat, lng, spread_m, accuracy_m, first_seen, last_seen, status, resolution, resolved_place_id, resolved_at, reason")
      .eq("id", id)
      .maybeSingle();
    if (error) return c.json({ error: "Couldn't load this station check" }, 500);
    if (!check) return c.json({ error: "That station check is gone. Refresh the list." }, 404);

    const { data: items } = await sb
      .from("station_check_item")
      .select("source, photo_key, created_at, released_at, withdrawn_at, hand_review")
      .eq("check_id", id)
      .order("created_at", { ascending: true })
      .limit(200);
    const waiting = ((items || []) as Rec[]).filter((i) => !i.released_at && !i.withdrawn_at);

    let place: Rec | null = null;
    if (check.place_id) {
      const { data } = await sb.from("station_list_row").select("id, name, status, address, parish_name, pin_state, brand_name, geofence_m").eq("id", check.place_id).maybeSingle();
      place = (data as Rec) ?? null;
      if (place) {
        const { data: pin } = await sb.from("place").select("lat, lng").eq("id", check.place_id).maybeSingle();
        place = { ...place, lat: pin?.lat ?? null, lng: pin?.lng ?? null };
      }
    }
    let nearby: Rec[] = [];
    const lat = Number(check.lat ?? place?.lat);
    const lng = Number(check.lng ?? place?.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      const { data } = await sb.rpc("nearby", {
        p_lat: lat,
        p_lng: lng,
        p_radius_m: 1000,
        p_match_profile: "fuel",
        p_statuses: ["verified", "pending", "learnt"],
      });
      nearby = ((data || []) as Rec[]).slice(0, 8).map((n) => ({
        id: n.id,
        name: n.name,
        status: n.status,
        pinState: n.pin_state,
        fenceM: n.effective_geofence_m,
        distanceM: Math.round(Number(n.distance_m) || 0),
        lat: n.lat,
        lng: n.lng,
      }));
    }

    const photos: Array<{ url: string; at: string }> = [];
    for (const i of waiting) {
      if (photos.length >= MAX_PHOTOS || !i.photo_key) continue;
      try {
        photos.push({ url: await deps.signPhoto(String(i.photo_key)), at: String(i.created_at) });
      } catch (e) {
        console.warn("[station-checks] photo link failed", e instanceof Error ? e.message : e);
      }
    }

    let verifyMissing: string[] | null = null;
    if (check.place_id && place && place.status !== "verified") {
      const { data } = await sb.rpc("station_verify_missing", { p_place_id: check.place_id });
      verifyMissing = Array.isArray(data) ? (data as string[]) : null;
    }
    const { data: brands } = await sb.from("brand").select("id, name").eq("active", true).order("sort").limit(200);

    await deps.audit(auth.id, "fuel.station_check.viewed", id, c.req.raw);
    return clean(ctx, {
      check: {
        id: check.id,
        why: check.why,
        lat: check.lat,
        lng: check.lng,
        spreadM: check.spread_m,
        accuracyM: check.accuracy_m,
        firstSeen: check.first_seen,
        lastSeen: check.last_seen,
        status: check.status,
        resolution: check.resolution,
        resolvedAt: check.resolved_at,
        reason: check.reason,
      },
      place,
      nearby,
      photos,
      waiting: {
        fills: waiting.filter((i) => i.source === "fleet_fill").length,
        reports: waiting.filter((i) => i.source === "price_report").length,
        pins: waiting.filter((i) => i.source === "plug_pin").length,
        handReview: waiting.filter((i) => i.hand_review === true).length,
      },
      verifyMissing,
      brands: brands || [],
      canCheck: dominionCan(auth.role, "fuel.check"),
    });
  });

  const act = (path: string, resolution: string, build: (b: Rec) => { placeId: string | null; options: Rec } | string) => {
    app.post(`/admin/station-checks/:id/${path}`, async (c) => {
      const ctx = c as unknown as Ctx;
      const auth = await requireFuelRight(ctx, deps, "fuel.check");
      if (auth instanceof Response) return auth;
      const id = c.req.param("id");
      if (!UUID.test(id)) return c.json({ error: "That station check is gone. Refresh the list." }, 404);
      const b = await body(ctx);
      const reason = reasonOf(b);
      if (!reason) return c.json({ error: "Say why." }, 400);
      const built = build(b);
      if (typeof built === "string") return c.json({ error: built }, 400);
      const { data, error } = await deps.admin().schema("places").rpc("resolve_station_check", {
        p_check_id: id,
        p_resolution: resolution,
        p_place_id: built.placeId,
        p_reason: reason.slice(0, 500),
        p_actor: auth.id,
        p_options: built.options,
      });
      if (error) {
        const msg = plainError(error.message || "");
        const status = /already closed/i.test(msg) ? 409 : /gone/i.test(msg) ? 404 : msg.startsWith("Couldn't") ? 500 : 400;
        if (status === 500) console.error(`[station-checks] ${path} ${id}:`, error.message);
        return c.json({ error: msg }, status);
      }
      await deps.audit(auth.id, `fuel.station_check.${resolution}`, id, c.req.raw);
      const r = (data || {}) as Rec;
      return clean(ctx, { ok: true, resolution, placeId: r.place_id ?? null, fills: Number(r.fills) || 0, reports: Number(r.reports) || 0 });
    });
  };

  act("link", "linked", (b) => {
    const placeId = typeof b.placeId === "string" ? b.placeId.trim() : "";
    if (!placeId) return "Pick a station.";
    return {
      placeId,
      options: { add_alias: b.addAlias === true, widen_fence: b.widenFence === true, move_pin: b.movePin === true },
    };
  });
  act("verify", "verified", (b) => ({ placeId: typeof b.placeId === "string" && b.placeId ? b.placeId : null, options: {} }));
  act("add", "added", (b) => {
    const name = typeof b.name === "string" ? b.name.trim() : "";
    if (!name) return "Name the station.";
    const brandId = typeof b.brandId === "string" && UUID.test(b.brandId) ? b.brandId : null;
    if (!brandId) return "Pick a brand.";
    return { placeId: null, options: { name: name.slice(0, 120), brand_id: brandId } };
  });
  act("not-a-station", "not_a_station", () => ({ placeId: null, options: {} }));
}
