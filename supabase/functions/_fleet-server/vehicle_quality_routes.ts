/**
 * Dominion → Vehicles → Data quality: what is wrong with the car data, what is missing, and the owner's fixes.
 * Staff look; only the owner changes. The database counts and writes the log. Plan: docs/plans/data-quality-redesign.md
 */
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { requireAuth } from "./rbac_middleware.ts";
import { assertCatalogGovernResponse, assertCatalogStaffReadResponse, catalogActorId } from "./catalog_access.ts";

type RouteApp = {
  get: (path: string, ...handlers: unknown[]) => void;
  post: (path: string, ...handlers: unknown[]) => void;
};

const PREFIX = "/make-server-37f42386/admin/catalog/vehicle-quality";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GAPS = ["manual", "years", "frame", "parts", "numbers"];
const MOST = 500;
/** One removal of up to 500 parts can hold many more fits, and Undo gets them all. */
const MOST_UNDO = 5000;
const why = (value: unknown, most: number, empty: string) => (Array.isArray(value) && value.length > most ? "That is too many at once" : empty);

/** P0001 is a message the database writes for people; anything else stays in the log. */
function fail(c: Context, error: unknown, fallback: string) {
  const e = (error ?? {}) as { message?: string; code?: string };
  console.error("[vehicle-quality] failed", e.code ?? "", e.message ?? error);
  if (e.code === "P0001" && e.message) return c.json({ error: e.message }, 409);
  return c.json({ error: fallback }, 500);
}

const bodyOf = async (c: Context) => ((await c.req.json().catch(() => null /* an unreadable body has no ids: each route answers 400 */)) ?? {}) as Record<string, unknown>;

/** The ids to change, or null when the list is empty, too long or holds anything that is not an id. */
function idsFrom(value: unknown, most = MOST): string[] | null {
  if (!Array.isArray(value) || !value.length || value.length > most) return null;
  const ids = [...new Set(value.map((v) => String(v).toLowerCase()))];
  return ids.every((id) => UUID_RE.test(id)) ? ids : null;
}

export function registerVehicleQualityRoutes(route: RouteApp, supabase: SupabaseClient): void {
  const look = (path: string, sorry: string, read: (c: Context) => Promise<{ data?: unknown; error?: unknown; bad?: string }>) =>
    route.get(`${PREFIX}${path}`, requireAuth(), async (c: Context) => {
      const denied = assertCatalogStaffReadResponse(c);
      if (denied) return denied;
      try {
        const { data, error, bad } = await read(c);
        if (bad) return c.json({ error: bad }, 400);
        if (error) throw error;
        c.header("Cache-Control", "private, no-store");
        return c.json((data ?? []) as Record<string, unknown>);
      } catch (error) {
        return fail(c, error, sorry);
      }
    });
  const change = (path: string, sorry: string, write: (c: Context, body: Record<string, unknown>) => Promise<{ data?: unknown; error?: unknown; bad?: string }>) =>
    route.post(`${PREFIX}${path}`, requireAuth(), async (c: Context) => {
      const denied = assertCatalogGovernResponse(c);
      if (denied) return denied;
      try {
        const { data, error, bad } = await write(c, await bodyOf(c));
        if (bad) return c.json({ error: bad }, 400);
        if (error) throw error;
        return c.json((data ?? { ok: true }) as Record<string, unknown>);
      } catch (error) {
        return fail(c, error, sorry);
      }
    });

  look("/overview", "Could not check the car data", async () => await supabase.rpc("vehicle_quality_overview"));
  look("/fits", "Could not read the parts to check", async () => await supabase.rpc("vehicle_quality_fits"));
  look("/gone", "Could not read the parts that are gone", async () => await supabase.rpc("vehicle_quality_gone"));
  look("/gap", "Could not read this list", async (c) => {
    const gap = String(c.req.query("gap") ?? "");
    if (!GAPS.includes(gap)) return { bad: "Unknown list" };
    return await supabase.rpc("vehicle_quality_gap", { p_gap: gap, p_make: String(c.req.query("make") ?? "").trim().slice(0, 80) || null });
  });
  look("/in-use", "Could not read these cars", async () =>
    await supabase.from("vehicle_catalog_live")
      .select("id, make, model, chassis_code, catalog_trim, production_start_year, production_end_year")
      .eq("status_reason", "placeholder_in_use").order("make").order("model").order("id").limit(1000));
  // Why it failed is for the log, not for the screen.
  look("/makers", "Could not read these makers", async () =>
    await supabase.from("catalog_sync_job").select("make_key, run_after, last_done_at").eq("waiting", true).gte("attempts", 3).order("make_key"));

  change("/fits/confirm", "Could not confirm. Nothing was changed.", async (c, body) => {
    const ids = idsFrom(body.ids);
    if (!ids) return { bad: why(body.ids, MOST, "Pick at least one car") };
    if (body.note != null && typeof body.note !== "string") return { bad: "Write the note in words" };
    return await supabase.rpc("admin_check_fits", { p_ids: ids, p_note: body.note ?? null, p_actor: catalogActorId(c) });
  });
  change("/gone/remove", "Could not remove. Nothing was changed.", async (c, body) => {
    const groups = idsFrom(body.ids);
    if (!groups) return { bad: why(body.ids, MOST, "Pick at least one part") };
    return await supabase.rpc("admin_remove_gone_parts", { p_groups: groups, p_actor: catalogActorId(c) });
  });
  change("/undo", "Could not undo that", async (c, body) => {
    const ids = idsFrom(body.ids, MOST_UNDO);
    if (!ids) return { bad: why(body.ids, MOST_UNDO, "Nothing to undo") };
    return await supabase.rpc("admin_undo_fit_check", { p_ids: ids, p_actor: catalogActorId(c) });
  });
  change("/makers/retry", "Could not try again", async (_c, body) => {
    const make = String(body.make ?? "").trim();
    if (!make || make.length > 80) return { bad: "Unknown maker" };
    return await supabase.rpc("admin_retry_catalog_sync", { p_make: make });
  });
}
