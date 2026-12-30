/** Me: what someone sent and what became of it, their alerts, and their name. docs/plans/roam-plug-revamp.md §7. */
import type { Context, Hono } from "npm:hono@4.3.11";
import type { SupabaseClient, User } from "npm:@supabase/supabase-js@2";
import { isId } from "./my_vehicle.ts";

export type AccountDeps = { admin: () => SupabaseClient; who: (c: Context) => Promise<User>; /** False when it isn't theirs. */ takeBackPin: (sb: SupabaseClient, user: User, placeId: string) => Promise<boolean> };
export const SWITCHES = ["service", "papers", "fuel", "reports", "news"] as const;
const TABLE: Record<string, string> = { report: "place_report", fare: "fare_report", route: "route_suggestion", bus: "bus_report" };

export type Home = { started: "foot" | "drive"; ids: string[]; trip: boolean; car: boolean; changed: boolean; at: number };
/** Their own Home as the phone sent it, or nothing when any part of it isn't right. The database checks it again. */
export function readHome(b: Record<string, unknown>): Home | null {
  const { started, ids, trip, car, changed, at } = b;
  if ((started !== "foot" && started !== "drive") || typeof trip !== "boolean" || typeof car !== "boolean" || typeof changed !== "boolean" || typeof at !== "number" || !Number.isFinite(at)) return null;
  if (!Array.isArray(ids) || !ids.length || ids.length > 7 || new Set(ids).size !== ids.length || !ids.every((i) => typeof i === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(i))) return null;
  return { started, ids, trip, car, changed, at: Math.max(0, Math.floor(at)) };
}

export function registerMyAccount(app: Hono, deps: AccountDeps) {
  const run = (sorry: string, what: (c: Context, sb: SupabaseClient, user: User) => Promise<Response>) => async (c: Context) => {
    let user: User;
    try { user = await deps.who(c); } catch (err) { return c.json({ error: err instanceof Error ? err.message : "Sign in required" }, 401); }
    try { return await what(c, deps.admin(), user); } catch (err) {
      console.error("[my account]", (err as { message?: string })?.message || "failed");
      return c.json({ error: sorry }, 500);
    }
  };
  const body = async (c: Context): Promise<Record<string, unknown>> => { const raw = await c.req.text(); if (raw.length > 8192) return {}; try { const v = JSON.parse(raw || "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; } };
  const count = async (sb: SupabaseClient, table: string, user: User, unread = false) => {
    let q = sb.schema("explorer").from(table).select("user_id", { count: "exact", head: true }).eq("user_id", user.id);
    if (unread) q = q.is("read_at", null);
    const { count: n, error } = await q;
    if (error) throw error;
    return n || 0;
  };

  app.get("/me/summary", run("Couldn't load it", async (c, sb, user) => {
    const [unread, saved, reports] = await Promise.all([count(sb, "notification", user, true), count(sb, "saved_item", user), sb.schema("explorer").rpc("my_reports", { p_user: user.id })]);
    if (reports.error) throw reports.error;
    return c.json({ unread, saved, reports: (reports.data as unknown[]).length });
  }));
  app.get("/me/reports", run("Couldn't load what you sent", async (c, sb, user) => {
    const { data, error } = await sb.schema("explorer").rpc("my_reports", { p_user: user.id });
    if (error) throw error;
    return c.json({ rows: data });
  }));
  // Only while it's still being checked. After that it's part of the map, or already turned down.
  app.delete("/me/reports/:kind/:id", run("Couldn't take it back", async (c, sb, user) => {
    const kind = c.req.param("kind"), id = c.req.param("id");
    const db = sb.schema("explorer"), { data: rows, error } = await db.rpc("my_reports", { p_user: user.id });
    if (error) throw error;
    const mine = (rows as { kind: string; id: string; state: string }[]).find((r) => r.kind === kind && r.id === id);
    if (!mine) return c.json({ error: "We couldn't find that" }, 404);
    if (mine.state !== "waiting") return c.json({ error: "Roam already answered it" }, 409);
    if (kind === "place") {
      if (!(await deps.takeBackPin(sb, user, id))) return c.json({ error: "We couldn't find that" }, 404);
    } else {
      const gone = await db.from(TABLE[kind]).delete().match({ id, user_id: user.id, status: "pending" }).select("id");
      if (gone.error) throw gone.error;
      if (!gone.data.length) return c.json({ error: "Roam already answered it" }, 409);
    }
    return c.json({ ok: true });
  }));

  app.get("/me/alerts", run("Couldn't load your alerts", async (c, sb, user) => {
    const { data, error } = await sb.schema("explorer").from("notification").select("id,title,body,kind,link,read_at,created_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(100);
    if (error) throw error;
    return c.json({ rows: data });
  }));
  // One that was tapped, or all of them.
  app.post("/me/alerts/read", run("Couldn't save it", async (c, sb, user) => {
    const { id } = await body(c);
    let q = sb.schema("explorer").from("notification").update({ read_at: new Date().toISOString() }).eq("user_id", user.id).is("read_at", null);
    if (id !== undefined) { if (!isId(id)) return c.json({ error: "We couldn't find that" }, 404); q = q.eq("id", id); }
    const { error } = await q;
    if (error) throw error;
    return c.json({ ok: true });
  }));
  app.get("/me/alert-settings", run("Couldn't load it", async (c, sb, user) => {
    const { data, error } = await sb.schema("explorer").from("profile").select("alert_service,alert_papers,alert_fuel,alert_reports,alert_news").eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    return c.json(Object.fromEntries(SWITCHES.map((k) => [k, data ? data[`alert_${k}` as keyof typeof data] : k !== "news"])));
  }));
  app.put("/me/alert-settings", run("Couldn't save it", async (c, sb, user) => {
    const sent = await body(c), set = Object.fromEntries(SWITCHES.filter((k) => typeof sent[k] === "boolean").map((k) => [`alert_${k}`, sent[k]]));
    if (!Object.keys(set).length) return c.json({ error: "Choose one" }, 422);
    const { error } = await sb.schema("explorer").from("profile").update(set).eq("user_id", user.id);
    if (error) throw error;
    return c.json({ ok: true });
  }));
  // The country they look at, so a message about it reaches them. Said by the app, never worked out from where they are.
  app.put("/me/country", run("Couldn't save it", async (c, sb, user) => {
    const { code } = await body(c);
    if (typeof code !== "string" || !/^[A-Z]{2}$/.test(code)) return c.json({ error: "Choose a country" }, 422);
    const { data, error } = await sb.schema("geo").from("country").select("code").eq("code", code).eq("status", "live").maybeSingle();
    if (error) throw error;
    if (!data) return c.json({ error: "Choose a country" }, 422);
    const { error: saveError } = await sb.schema("explorer").from("profile").update({ country: code }).eq("user_id", user.id);
    if (saveError) throw saveError;
    return c.json({ ok: true });
  }));
  // Their own Home: which buttons and cards. The newest change wins, by the server's clock.
  app.get("/me/home", run("Couldn't load your Home", async (c, sb, user) => {
    const { data, error } = await sb.schema("explorer").from("profile").select("home").eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    return c.json({ home: data?.home ?? null });
  }));
  app.put("/me/home", run("Couldn't save your Home", async (c, sb, user) => {
    const home = readHome(await body(c));
    if (!home) return c.json({ error: "Choose 1 to 7 buttons" }, 422);
    const { data, error } = await sb.schema("explorer").rpc("save_home", { p_user: user.id, p_home: home });
    if (error) throw error;
    return c.json({ home: data });
  }));
  app.put("/me/name", run("Couldn't save it", async (c, sb, user) => {
    const { name } = await body(c), clean = typeof name === "string" ? name.replaceAll("\0", "").replace(/\s+/g, " ").trim().slice(0, 60) : "";
    if (clean.length < 2) return c.json({ error: "Type your name" }, 422);
    const { error } = await sb.schema("explorer").from("profile").update({ display_name: clean }).eq("user_id", user.id);
    if (error) throw error;
    return c.json({ ok: true, displayName: clean });
  }));
}
