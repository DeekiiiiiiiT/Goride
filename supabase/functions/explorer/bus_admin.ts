/**
 * Dominion → Routes → Buses (docs/plans/jutc-buses.md §6, §8). Load a bus company's own page, and check where its stops really are.
 *
 * GET  /admin/buses                 fuel.view      when it was read, how many stops are left
 * GET  /admin/buses/stops           fuel.view      part=check | done, 50 at a time; q, skip
 * GET  /admin/buses/next            fuel.view      what to look at now: a group, or one. stop = that one
 * GET  /admin/buses/town            fuel.view      lat, lng: the town that pin is in
 * GET  /admin/buses/list            fuel.view      part=all | ready | live | hidden | waiting | down | reports; kind, q, skip
 * GET  /admin/buses/routes/:id      fuel.view      one bus: its stops, fares, and what people said
 * POST /admin/buses/publish         fuel.settings  { mark }: every ready one, if they are the ones that were shown
 * POST /admin/buses/routes/:id/publish | down | up | fare   fuel.settings  { seen }, and for a fare { kind, amount, from, day }
 * POST /admin/buses/routes/:id/reports   stations.edit  { until, used, reason }
 * POST /admin/buses/check           stations.edit  one step. { more: true }: carry on
 * POST /admin/buses/held            fuel.settings  { use }: a reading that looked wrong
 * POST /admin/buses/stops/right     stations.edit  { right: [{ id, seen }], wrong: [id] }
 * POST /admin/buses/stops/skip      stations.edit  { ids }
 * POST /admin/buses/stops/:id       stations.edit  { seen } and { lat, lng, town } or { place } or { same }. On a bus people see, staff's move waits for the owner
 * GET  /admin/buses/changes         fuel.view      part=fares | buses | stops | away; skip: what waits for the owner
 * POST /admin/buses/changes/use | not-now | bring-back   fuel.settings  { key, rev }: only what was shown
 * POST /admin/buses/changes/fares   fuel.settings  { mark }: every fare, if they are the ones that were shown
 * POST /admin/buses/setting         stations.edit  { on }: the daily check
 * POST /jobs/bus-check              cron secret    one step
 */
import type { Hono } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { isLocalSupabaseStack } from "../_shared/serviceKey.ts";
import { doubtReading, priced, readBuses, Unread } from "./bus_read.ts";
import type { CronAuthResult } from "../_shared/authorizeCronOrServiceRole.ts";
import type { FuelCan } from "./fuel_guard.ts";
import { ask, bodyOf, desk, isOwner, readMoney, readReason, readSeen, type RoutesDeps, Say, UUID, words } from "./routes_admin.ts";
import { get, markOf, siteOf, Trouble } from "./ta_pull.ts";

const JUTC = "https://jutc.gov.jm", SOURCE = "jutc", PAGE_BYTES = 2_000_000;
const STAMP = /^\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:\d\d)$/;
type Start = { claim: string; step: "read" | "load" | "none"; origin: string; path: string; routes: number; fares: number; allowed: string | null };
/** failing = it ran out of tries, and nothing has worked since. */
export type Stepped = { more: boolean; why: string | null; held: boolean; failing: boolean };

/** One short step: read the page, or put what was read in the tables. Each saves everything or nothing. now = a person asked; the timer reads only when a day is due. */
export async function busStep(db: SupabaseClient, how: { now: boolean; daily?: boolean }, call: typeof fetch = fetch): Promise<Stepped> {
  const start = await ask<Start>(db, "places", "bus_start", { p_source: SOURCE, p_now: how.now, p_daily: how.daily === true }), mine = { p_source: SOURCE, p_claim: start.claim };
  const end = (p_error: string | null) => ask<boolean>(db, "places", "bus_end", { ...mine, p_error });
  try {
    let more = false, held: string | null = null;
    if (start.step === "load") await ask(db, "places", "bus_load", mine);
    if (start.step === "read") {
      const { bytes } = await get(siteOf(start.origin, isLocalSupabaseStack(), JUTC), start.path, false, "GET", call, PAGE_BYTES);
      const reading = readBuses(new TextDecoder().decode(bytes)), mark = await markOf(reading);
      held = mark === start.allowed ? null : doubtReading(reading, start);
      await ask(db, "places", "bus_read", { ...mine, p_reading: reading, p_mark: mark, p_routes: reading.routes.length, p_fares: priced(reading), p_held: held });
      more = !held;
    }
    return { more, why: held, held: Boolean(held), failing: await end(null) === true };
  } catch (err) {
    const known = err instanceof Trouble || err instanceof Unread, why = known || err instanceof Say ? err.message : "Something went wrong. Nothing was changed";
    const failing = await end(why).catch(() => { console.error("[bus] step not closed"); return false; });
    if (!known) throw err;
    return { more: false, why, held: false, failing: failing === true };
  }
}

const idOf = (v: unknown): string => { if (typeof v !== "string" || !UUID.test(v)) throw new Say("That stop is gone", 404); return v; };
const seenOf = (v: unknown): string => { if (typeof v !== "string" || !STAMP.test(v)) throw new Say("These changed. Look again", 409); return v; };
const listOf = (v: unknown): unknown[] => { if (!Array.isArray(v) || v.length > 10) throw new Say("Try again"); return v; };
const spotOf = (v: unknown, most: number): number => { const n = typeof v === "number" ? v : NaN; if (!Number.isFinite(n) || Math.abs(n) > most) throw new Say("Put the pin where the stop is"); return n; };

export function registerBusAdmin(app: Hono, deps: { admin: () => SupabaseClient; can: FuelCan; cron: (req: Request) => Promise<CronAuthResult>; tell: RoutesDeps["tell"] }) {
  const on = desk(deps), SORRY = "Couldn't get this. Try again", UNSAVED = "Couldn't save. Nothing was changed", p_source = SOURCE;
  app.get("/admin/buses", on("fuel.view", SORRY, (_c, sb) => ask(sb, "places", "bus_home", { p_source })));
  app.get("/admin/buses/stops", on("fuel.view", SORRY, (c, sb) => {
    const skip = Number(c.req.query("skip") || 0);
    if (!Number.isInteger(skip) || skip < 0 || skip > 100_000) throw new Say("Try again");
    return ask(sb, "places", "bus_stops", { p_source, p_done: c.req.query("part") === "done", p_words: words(c.req.query("q"), 80), p_skip: skip });
  }));
  app.get("/admin/buses/next", on("fuel.view", SORRY, (c, sb) => ask(sb, "places", "bus_next", { p_source, p_stop: c.req.query("stop") ? idOf(c.req.query("stop")) : null })));
  app.get("/admin/buses/town", on("fuel.view", SORRY, async (c, sb) => {
    const lat = spotOf(Number(c.req.query("lat") || NaN), 90), lng = spotOf(Number(c.req.query("lng") || NaN), 180), code = await ask<string | null>(sb, "geo", "town_at", { p_lat: lat, p_lng: lng });
    return { town: code ? await ask(sb, "geo", "plug_town", { p_pcode: code }) : null };
  }));
  app.post("/admin/buses/check", on("stations.edit", "The check didn't work. Nothing was changed", async (c, sb) => busStep(sb, { now: (await bodyOf(c)).more !== true })));
  const PARTS = new Set(["all", "ready", "live", "hidden", "waiting", "down", "reports"]), KINDS = new Set(["", "city", "express", "premium", "country"]);
  const busOf = (v: unknown): string => { if (typeof v !== "string" || !UUID.test(v)) throw new Say("That bus is gone", 404); return v; };
  app.get("/admin/buses/list", on("fuel.view", SORRY, (c, sb) => {
    const part = c.req.query("part") || "all", kind = c.req.query("kind") || "", skip = Number(c.req.query("skip") || 0);
    if (!PARTS.has(part) || !KINDS.has(kind) || !Number.isInteger(skip) || skip < 0 || skip > 100_000) throw new Say("Try again");
    return ask(sb, "places", "bus_list", { p_source, p_part: part, p_kind: kind, p_words: words(c.req.query("q"), 80), p_skip: skip });
  }));
  app.get("/admin/buses/routes/:id", on("fuel.view", SORRY, async (c, sb) => {
    const bus = await ask<Record<string, unknown> | null>(sb, "places", "bus_desk", { p_source, p_route: busOf(c.req.param("id")) });
    if (!bus) throw new Say("That bus is gone", 404);
    return bus;
  }));
  app.post("/admin/buses/publish", on("fuel.settings", UNSAVED, async (c, sb, who) => ask(sb, "places", "bus_publish_all", { p_source, p_mark: words((await bodyOf(c)).mark, 40) || null, p_actor: who.id })));
  app.post("/admin/buses/routes/:id/publish", on("fuel.settings", UNSAVED, async (c, sb, who) => { await ask(sb, "places", "bus_publish", { p_source, p_route: busOf(c.req.param("id")), p_seen: seenOf((await bodyOf(c)).seen), p_actor: who.id }); }));
  for (const way of ["down", "up"]) app.post(`/admin/buses/routes/:id/${way}`, on("fuel.settings", UNSAVED, async (c, sb) => { await ask(sb, "places", "bus_down", { p_source, p_route: busOf(c.req.param("id")), p_seen: seenOf((await bodyOf(c)).seen), p_down: way === "down" }); }));
  app.post("/admin/buses/routes/:id/fare", on("fuel.settings", UNSAVED, async (c, sb, who) => {
    const body = await bodyOf(c), amount = readMoney(body.amount), from = words(body.from, 200), day = String(body.day ?? "");
    if (!["cash", "card"].includes(String(body.kind))) throw new Say("Choose cash or card");
    if (!amount) throw new Say("Type the fare as a number");
    if (from.length < 3) throw new Say("Say where it came from");
    if (!/^20\d\d-\d\d-\d\d$/.test(day) || !(new Date(`${day}T00:00:00Z`).toJSON()?.slice(0, 10) === day)) throw new Say("Choose the day");
    await ask(sb, "places", "bus_type_fare", { p_source, p_route: busOf(c.req.param("id")), p_seen: seenOf(body.seen), p_kind: body.kind, p_amount: amount, p_note: from, p_day: day, p_actor: who.id });
  }));
  app.post("/admin/buses/routes/:id/reports", on("stations.edit", "Couldn't save that decision", async (c, sb) => {
    const body = await bodyOf(c), used = body.used === true, id = busOf(c.req.param("id"));
    const { data, error } = await sb.schema("explorer").from("bus_report").update({ status: used ? "used" : "not_used", reason: used ? null : readReason(body.reason), decided_at: new Date().toISOString() }).eq("route_id", id).eq("status", "pending").lte("created_at", readSeen(body.until)).select("user_id");
    if (error) throw error;
    if (!data?.length) throw new Say("Someone already decided this one", 409);
    // The decision is saved by now, so a message that can't be sent never turns it into an error.
    for (const user of new Set(data.map((r) => String(r.user_id)))) {
      try { await deps.tell(sb, user, used ? "Thanks, you helped" : "We left it as it was", used ? "We fixed what Roam Plug says about that bus." : "Thanks for telling us. See why in your reports.", { kind: "reports", link: "/me/reports" }); } catch (err) { console.warn("[bus] not told", (err as Error)?.message || "unknown"); }
    }
  }));
  app.post("/admin/buses/held", on("fuel.settings", UNSAVED, async (c, sb) => {
    const use = (await bodyOf(c)).use;
    if (typeof use !== "boolean") throw new Say("Try again");
    await ask(sb, "places", "bus_held", { p_source, p_use: use });
  }));
  const WAITING = new Set(["fares", "buses", "stops", "away"]), keyOf = (body: Record<string, unknown>) => { const p_key = words(body.key, 80), p_rev = words(body.rev, 40); if (!p_key || !p_rev) throw new Say("These changed. Look again", 409); return { p_source, p_key, p_rev }; };
  app.get("/admin/buses/changes", on("fuel.view", SORRY, (c, sb) => {
    const p_part = c.req.query("part") || "fares", p_skip = Number(c.req.query("skip") || 0);
    if (!WAITING.has(p_part) || !Number.isInteger(p_skip) || p_skip < 0 || p_skip > 100_000) throw new Say("Try again");
    return ask(sb, "places", "bus_changes", { p_source, p_part, p_skip });
  }));
  app.post("/admin/buses/changes/use", on("fuel.settings", UNSAVED, async (c, sb, who) => { await ask(sb, "places", "bus_use", { ...keyOf(await bodyOf(c)), p_actor: who.id }); }));
  for (const way of ["not-now", "bring-back"]) app.post(`/admin/buses/changes/${way}`, on("fuel.settings", UNSAVED, async (c, sb) => { await ask(sb, "places", "bus_later", { ...keyOf(await bodyOf(c)), p_away: way === "not-now" }); }));
  app.post("/admin/buses/changes/fares", on("fuel.settings", UNSAVED, async (c, sb, who) => ask(sb, "places", "bus_use_fares", { p_source, p_mark: words((await bodyOf(c)).mark, 40) || null, p_actor: who.id })));
  app.post("/admin/buses/setting", on("stations.edit", UNSAVED, async (c, sb) => {
    const value = (await bodyOf(c)).on;
    if (typeof value !== "boolean") throw new Say("Try again");
    await ask(sb, "places", "bus_daily", { p_source, p_on: value });
  }));
  app.post("/jobs/bus-check", async (c) => {
    const auth = await deps.cron(c.req.raw);
    if (!auth.ok) return c.json({ error: auth.error }, auth.status);
    try {
      const done = await busStep(deps.admin(), { now: false, daily: true });
      // Not a 200 once it has run out of tries, so Health says so.
      return c.json(done, done.failing ? 502 : 200);
    } catch (err) {
      if ((err as { code?: string }).code === "PT409") return c.json({ outcome: "running" }, 202);
      console.error("[bus] check", (err as { code?: string }).code || (err as Error).name);
      return c.json({ error: "The check didn't work" }, 500);
    }
  });
  app.post("/admin/buses/stops/right", on("stations.edit", UNSAVED, async (c, sb, who) => {
    const body = await bodyOf(c), right = listOf(body.right).map((r) => { const x = (r ?? {}) as Record<string, unknown>; return { id: idOf(x.id), seen: seenOf(x.seen) }; }), wrong = listOf(body.wrong).map(idOf);
    if (!right.length && !wrong.length) throw new Say("Choose at least one");
    return ask(sb, "places", "bus_right", { p_source, p_right: right, p_wrong: wrong, p_actor: who.id });
  }));
  app.post("/admin/buses/stops/skip", on("stations.edit", UNSAVED, async (c, sb) => { await ask(sb, "places", "bus_skip", { p_source, p_ids: listOf((await bodyOf(c)).ids).map(idOf) }); }));
  app.post("/admin/buses/stops/:id", on("stations.edit", UNSAVED, async (c, sb, who) => {
    const body = await bodyOf(c), id = idOf(c.req.param("id")), seen = seenOf(body.seen);
    const say = body.place !== undefined ? { place: words(body.place, 80) } : body.same !== undefined ? { same: idOf(body.same) } : { lat: spotOf(body.lat, 90), lng: spotOf(body.lng, 180), town: words(body.town, 40) };
    return ask(sb, "places", "bus_save", { p_source, p_stop: id, p_seen: seen, p_say: say, p_actor: who.id, p_owner: isOwner(who) });
  }));
}
