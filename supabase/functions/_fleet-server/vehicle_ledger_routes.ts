/**
 * The Vehicles section as one ledger: the one list of cars a maker's manual backs, the one set of counts, and the
 * cars that are in the catalogue twice. Staff read; the owner joins. Dominion only.
 */
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { requireAuth } from "./rbac_middleware.ts";
import { assertCatalogGovernResponse, assertCatalogStaffReadResponse, catalogActorId } from "./catalog_access.ts";

type RouteApp = {
  get: (path: string, ...handlers: unknown[]) => void;
  post: (path: string, ...handlers: unknown[]) => void;
};

const PREFIX = "/make-server-37f42386/admin/catalog/vehicle-ledger";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** P0001 and 23505 are messages the database writes for people; anything else stays in the log. */
function fail(c: Context, error: unknown, fallback: string) {
  const e = (error ?? {}) as { message?: string; code?: string };
  console.error("[vehicle-ledger] failed", e.code ?? "", e.message ?? error);
  if ((e.code === "P0001" || e.code === "23505") && e.message) return c.json({ error: e.message }, 409);
  return c.json({ error: fallback }, 500);
}

async function twoCars(c: Context): Promise<{ keep: string; drop: string } | null> {
  const body = (await c.req.json().catch(() => null)) as { keepId?: unknown; dropId?: unknown } | null;
  const keep = String(body?.keepId ?? "");
  const drop = String(body?.dropId ?? "");
  return UUID_RE.test(keep) && UUID_RE.test(drop) && keep.toLowerCase() !== drop.toLowerCase() ? { keep, drop } : null;
}

export function registerVehicleLedgerRoutes(route: RouteApp, supabase: SupabaseClient): void {
  const noStore = (c: Context, body: unknown) => {
    c.header("Cache-Control", "private, no-store");
    return c.json(body as Record<string, unknown>);
  };

  // Every screen asks once for this list and shows the badge from it, so no two screens can disagree.
  route.get(`${PREFIX}/manuals`, requireAuth(), async (c: Context) => {
    const denied = assertCatalogStaffReadResponse(c);
    if (denied) return denied;
    try {
      const { data, error } = await supabase.rpc("catalog_manual_index");
      if (error) throw error;
      return noStore(c, data ?? { verified: [], other_years: [], models: {} });
    } catch (error) {
      return fail(c, error, "Could not read which cars have a manual");
    }
  });

  route.get(`${PREFIX}/counts`, requireAuth(), async (c: Context) => {
    const denied = assertCatalogStaffReadResponse(c);
    if (denied) return denied;
    try {
      const { data, error } = await supabase.rpc("vehicle_section_counts");
      if (error) throw error;
      return noStore(c, data ?? {});
    } catch (error) {
      return fail(c, error, "Could not count the vehicles");
    }
  });

  route.get(`${PREFIX}/doubles`, requireAuth(), async (c: Context) => {
    const denied = assertCatalogStaffReadResponse(c);
    if (denied) return denied;
    try {
      const [doubles, joined] = await Promise.all([
        supabase.rpc("catalog_doubles"),
        supabase.from("vehicle_catalog")
          .select("id, make, model, chassis_code, engine_code, production_start_year, production_end_year, merged_into_id, retired_at")
          .like("status_reason", "joined:%").order("retired_at", { ascending: false }).limit(50),
      ]);
      if (doubles.error) throw doubles.error;
      if (joined.error) throw joined.error;
      return noStore(c, { doubles: doubles.data ?? [], joined: joined.data ?? [] });
    } catch (error) {
      return fail(c, error, "Could not look for cars that are in twice");
    }
  });

  route.post(`${PREFIX}/join`, requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    const cars = await twoCars(c);
    if (!cars) return c.json({ error: "Pick two different cars" }, 400);
    try {
      const { data, error } = await supabase.rpc("catalog_join_cars", { p_keep: cars.keep, p_drop: cars.drop, p_actor: catalogActorId(c) });
      if (error) throw error;
      return noStore(c, { ok: true, moved: data });
    } catch (error) {
      return fail(c, error, "Could not join these cars");
    }
  });

  route.post(`${PREFIX}/not-same`, requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    const cars = await twoCars(c);
    if (!cars) return c.json({ error: "Pick two different cars" }, 400);
    try {
      const [car_a, car_b] = [cars.keep.toLowerCase(), cars.drop.toLowerCase()].sort();
      const { error } = await supabase.from("catalog_not_same_car")
        .upsert({ car_a, car_b, decided_by: catalogActorId(c) }, { onConflict: "car_a,car_b", ignoreDuplicates: true });
      if (error) throw error;
      return noStore(c, { ok: true });
    } catch (error) {
      return fail(c, error, "Could not save that");
    }
  });

  route.post(`${PREFIX}/unjoin/:id`, requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    const id = String(c.req.param("id") ?? "");
    if (!UUID_RE.test(id)) return c.json({ error: "Unknown car" }, 400);
    try {
      const { error } = await supabase.rpc("catalog_unjoin_car", { p_drop: id, p_actor: catalogActorId(c) });
      if (error) throw error;
      return noStore(c, { ok: true });
    } catch (error) {
      return fail(c, error, "Could not undo that");
    }
  });
}
