/**
 * Dominion → Routes → Buses (docs/plans/jutc-buses.md §6, §8). Load a bus company's own page, and check where its stops really are.
 *
 * GET  /admin/buses                 fuel.view      when it was read, how many stops are left
 * GET  /admin/buses/stops           fuel.view      part=check | done, 50 at a time; q, skip
 * GET  /admin/buses/next            fuel.view      what to look at now: a group, or one. stop = that one
 * GET  /admin/buses/town            fuel.view      lat, lng: the town that pin is in
 * POST /admin/buses/check           stations.edit  one step. { more: true }: carry on
 * POST /admin/buses/held            fuel.settings  { use }: a reading that looked wrong
 * POST /admin/buses/stops/right     stations.edit  { right: [{ id, seen }], wrong: [id] }
 * POST /admin/buses/stops/skip      stations.edit  { ids }
 * POST /admin/buses/stops/:id       stations.edit  { seen } and { lat, lng, town } or { place } or { same }
 */
import type { Hono } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { isLocalSupabaseStack } from "../_shared/serviceKey.ts";
import { doubtReading, priced, readBuses, Unread } from "./bus_read.ts";
import type { FuelCan } from "./fuel_guard.ts";
import { ask, bodyOf, desk, isOwner, Say, UUID, words } from "./routes_admin.ts";
import { get, markOf, siteOf, Trouble } from "./ta_pull.ts";

const JUTC = "https://jutc.gov.jm", SOURCE = "jutc", PAGE_BYTES = 2_000_000;
const STAMP = /^\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:\d\d)$/;
type Start = { claim: string; step: "read" | "load" | "none"; origin: string; path: string; routes: number; fares: number; allowed: string | null };
export type Stepped = { more: boolean; why: string | null; held: boolean };

/** One short step: read the page, or put what was read in the tables. Each saves everything or nothing. */
export async function busStep(db: SupabaseClient, now: boolean, call: typeof fetch = fetch): Promise<Stepped> {
  const start = await ask<Start>(db, "places", "bus_start", { p_source: SOURCE, p_now: now }), mine = { p_source: SOURCE, p_claim: start.claim };
  let error: string | null = null;
  try {
    if (start.step === "none") return { more: false, why: null, held: false };
    if (start.step === "load") { await ask(db, "places", "bus_load", mine); return { more: false, why: null, held: false }; }
    try {
      const { bytes } = await get(siteOf(start.origin, isLocalSupabaseStack(), JUTC), start.path, false, "GET", call, PAGE_BYTES);
      const reading = readBuses(new TextDecoder().decode(bytes)), mark = await markOf(reading), held = mark === start.allowed ? null : doubtReading(reading, start);
      await ask(db, "places", "bus_read", { ...mine, p_reading: reading, p_mark: mark, p_routes: reading.routes.length, p_fares: priced(reading), p_held: held });
      return { more: !held, why: held, held: Boolean(held) };
    } catch (err) {
      if (!(err instanceof Trouble || err instanceof Unread)) throw err;
      error = err.message;
      return { more: false, why: error, held: false };
    }
  } catch (err) { error = "Something went wrong. Nothing was changed"; throw err; }
  finally { await ask(db, "places", "bus_end", { ...mine, p_error: error }).catch(() => console.error("[bus] step not closed")); }
}

const idOf = (v: unknown): string => { if (typeof v !== "string" || !UUID.test(v)) throw new Say("That stop is gone", 404); return v; };
const seenOf = (v: unknown): string => { if (typeof v !== "string" || !STAMP.test(v)) throw new Say("These changed. Look again", 409); return v; };
const listOf = (v: unknown): unknown[] => { if (!Array.isArray(v) || v.length > 10) throw new Say("Try again"); return v; };
const spotOf = (v: unknown, most: number): number => { const n = typeof v === "number" ? v : NaN; if (!Number.isFinite(n) || Math.abs(n) > most) throw new Say("Put the pin where the stop is"); return n; };

export function registerBusAdmin(app: Hono, deps: { admin: () => SupabaseClient; can: FuelCan }) {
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
  app.post("/admin/buses/check", on("stations.edit", "The check didn't work. Nothing was changed", async (c, sb) => busStep(sb, (await bodyOf(c)).more !== true)));
  app.post("/admin/buses/held", on("fuel.settings", UNSAVED, async (c, sb) => {
    const use = (await bodyOf(c)).use;
    if (typeof use !== "boolean") throw new Say("Try again");
    await ask(sb, "places", "bus_held", { p_source, p_use: use });
  }));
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
