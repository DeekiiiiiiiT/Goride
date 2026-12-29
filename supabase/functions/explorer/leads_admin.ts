import type { Hono } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { FuelCan } from "./fuel_guard.ts";

/** "To visit": places from an outside list that somebody still has to go and look at (docs/plans/places-architecture.md §7).
 *  Nothing here is a place. One is made by saving the Add form with `links.lead`. */
export function registerLeads(app: Hono, deps: { admin: () => SupabaseClient; can: FuelCan }) {
  const STATES = new Set(["to_visit", "done", "not_here", "dropped"]);
  const PAGE = 300;
  const failed = (err: unknown, fallback: string) => {
    const known = err as { code?: string; message?: string } | null;
    return known?.code === "PT409" ? { body: { error: known.message || fallback }, status: 409 as const } : (console.error("[leads]", known?.message || "failed"), { body: { error: fallback }, status: 500 as const });
  };

  app.get("/admin/leads", async (c) => {
    const who = await deps.can(c, "fuel.view");
    if (who instanceof Response) return who;
    try {
      const state = STATES.has(String(c.req.query("state"))) ? String(c.req.query("state")) : "to_visit";
      const page = Math.max(1, Math.floor(Number(c.req.query("page")) || 1));
      const type = String(c.req.query("type") || ""), q = String(c.req.query("q") || "").trim().slice(0, 80);
      const db = deps.admin().schema("places");
      let query = db.from("lead").select("id,place_type,name,address,lat,lng,country,state,place_id,decided_at,created_at,brand:brand_id(id,name,logo_url),source:source_id(name)", { count: "exact" }).eq("state", state);
      if (/^[a-z0-9_]{1,60}$/.test(type)) query = query.eq("place_type", type);
      if (q) {
        const like = `%${q.replace(/[\\%_]/g, "\\$&").replace(/["(),]/g, " ")}%`;
        query = query.or(`name.ilike."${like}",address.ilike."${like}"`);
      }
      const { data, error, count } = await query.order("name", { nullsFirst: false }).order("id").range((page - 1) * PAGE, page * PAGE - 1);
      if (error) throw error;
      return c.json({ rows: data || [], total: count || 0, page, pages: Math.max(1, Math.ceil((count || 0) / PAGE)) });
    } catch (err) {
      const answer = failed(err, "Could not load what is left to visit");
      return c.json(answer.body, answer.status);
    }
  });

  app.get("/admin/leads/sources", async (c) => {
    const who = await deps.can(c, "fuel.view");
    if (who instanceof Response) return who;
    try {
      const { data, error } = await deps.admin().schema("places").from("source").select("id,name,permission,permission_on").order("name").limit(200);
      if (error) throw error;
      return c.json({ rows: (data || []).filter((row) => row.permission_on) });
    } catch (err) {
      const answer = failed(err, "Could not load where lists came from");
      return c.json(answer.body, answer.status);
    }
  });

  app.post("/admin/leads/:id", async (c) => {
    const who = await deps.can(c, "stations.edit");
    if (who instanceof Response) return who;
    try {
      const id = c.req.param("id");
      if (!/^[0-9a-f-]{36}$/i.test(id)) return c.json({ error: "That one is gone" }, 404);
      const body = await c.req.json().catch(() => ({})) as { state?: string };
      const { error } = await deps.admin().schema("places").rpc("set_lead", { p_id: id, p_state: String(body.state || ""), p_actor: who.id });
      if (error) throw error;
      return c.json({ ok: true });
    } catch (err) {
      const answer = failed(err, "Could not save that");
      return c.json(answer.body, answer.status);
    }
  });
}
