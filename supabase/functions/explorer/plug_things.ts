/** What a signed-in person keeps or sends from Roam Plug's screens: saved places, "Something's wrong", "Tell me when it is".
 *  Plan: docs/plans/roam-plug-revamp.md §11. Every row is the person's own and goes with their account. */
import type { Context, Hono } from "npm:hono@4.3.11";
import type { SupabaseClient, User } from "npm:@supabase/supabase-js@2";
import { livePlaceId } from "./live_place.ts";

export type ThingsDeps = {
  admin: () => SupabaseClient;
  who: (c: Context) => Promise<User>;
  /** False once this person has done it `max` times this hour. */
  hit: (sb: SupabaseClient, userId: string, action: string, max: number) => Promise<boolean>;
  /** Who they are to the places register: a code that isn't their name, and whether they work for Roam. */
  standing: (userId: string) => Promise<{ hash: string; staff: boolean }>;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WHAT = ["closed", "moved", "hours", "price", "not_here", "other"];

export type Report = { id: string; what: string; grade: string | null; price: number | null; note: string | null };
/** What was sent, or why it can't be used. */
export function readReport(body: Record<string, unknown>): Report | string {
  if (typeof body.key !== "string" || !UUID.test(body.key)) return "Try again";
  if (!WHAT.includes(String(body.what))) return "Choose what's wrong";
  const what = String(body.what);
  const note = typeof body.note === "string" ? body.note.replaceAll("\0", "").trim().slice(0, 300) || null : null;
  let price: number | null = null, grade: string | null = null;
  if (what === "price" && body.price != null && body.price !== "") {
    price = Math.round(Number(body.price) * 100) / 100;
    if (!(price > 0) || price >= 1e9) return "Check the price";
    grade = typeof body.grade === "string" && /^[a-z0-9_]{2,20}$/.test(body.grade) ? body.grade : null;
  }
  return { id: body.key, what, grade, price, note };
}

const text = (v: unknown, most: number) => (typeof v === "string" ? v.replaceAll("\0", "").trim().slice(0, most) : "");
const amount = (v: unknown) => { const n = Math.round(Number(v) * 100) / 100; return n > 0 && n < 1e6 ? n : null; };
export type FareReport = { route: string; way: string; amount: number; paid: string };
/** What someone paid on one route, or why it can't be used. */
export function readFare(body: Record<string, unknown>): FareReport | string {
  if (typeof body.route !== "string" || !UUID.test(body.route) || !["ab", "ba"].includes(String(body.way))) return "Try again";
  const paid = amount(body.amount);
  if (!paid) return "Check the amount";
  if (!["today", "week", "before"].includes(String(body.paid))) return "Choose when";
  return { route: body.route.toLowerCase(), way: String(body.way), amount: paid, paid: String(body.paid) };
}
export type BusReport = { id: string; bus: string; what: string; stop: string | null; amount: number | null; note: string | null };
/** What someone says is wrong with what we show about a bus. For us to fix: it never goes to the bus company. */
export function readBusReport(body: Record<string, unknown>): BusReport | string {
  if (typeof body.key !== "string" || !UUID.test(body.key) || typeof body.bus !== "string" || body.bus.length > 80) return "Try again";
  if (!["fare", "stop", "not_running", "other"].includes(String(body.what))) return "Choose what's wrong";
  const what = String(body.what), paid = what === "fare" && body.amount != null && body.amount !== "" ? amount(body.amount) : null, stop = what === "stop" ? text(body.stop, 80) : "";
  if (what === "fare" && body.amount != null && body.amount !== "" && !paid) return "Check the amount";
  if (what === "stop" && !stop) return "Choose the stop";
  return { id: body.key, bus: body.bus, what, stop: stop || null, amount: paid, note: text(body.note, 300) || null };
}
export type Suggestion = { id: string; country: string; from_name: string; to_name: string; type: string | null; fare: number | null; stand_note: string | null };
export function readSuggestion(body: Record<string, unknown>): Suggestion | string {
  if (typeof body.key !== "string" || !UUID.test(body.key) || !/^[A-Z]{2}$/.test(String(body.country))) return "Try again";
  const from_name = text(body.from, 80), to_name = text(body.to, 80);
  if (from_name.length < 2) return "Say where it leaves from";
  if (to_name.length < 2) return "Say where it goes";
  if (from_name.toLowerCase() === to_name.toLowerCase()) return "Choose two different towns";
  const fare = body.fare == null || body.fare === "" ? null : amount(body.fare);
  if (body.fare != null && body.fare !== "" && !fare) return "Check the fare";
  return { id: body.key, country: String(body.country), from_name, to_name, type: typeof body.type === "string" && /^[a-z][a-z0-9_]{1,39}$/.test(body.type) ? body.type : null, fare, stand_note: text(body.stand, 80) || null };
}

/** Where a phone says it is. A phone that can't tell well enough, or is told what to say, is refused. */
export function readSpot(body: Record<string, unknown>): { lat: number; lng: number; accuracy: number } | string {
  const lat = body.lat, lng = body.lng, accuracy = body.accuracyM;
  if (typeof lat !== "number" || typeof lng !== "number" || !(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)) return "We couldn't tell where you are";
  if (typeof accuracy !== "number" || !(accuracy > 0 && accuracy <= 50) || body.mockLocation === true) return "Move outside, then try again";
  return { lat, lng, accuracy };
}

/** A photo without the place and time a phone hides in it. Keeps only what draws the picture. Null when it isn't a whole JPEG. */
export function cleanJpeg(bytes: Uint8Array): Uint8Array | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const keep: Uint8Array[] = [bytes.subarray(0, 2)];
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const mark = bytes[at + 1];
    if (mark === 0xff) { at += 1; continue; }
    const size = (bytes[at + 2] << 8) | bytes[at + 3];
    if (size < 2 || at + 2 + size > bytes.length) return null;
    if (mark === 0xda) { // the picture itself, up to its own end: some phones add a second file after it
      let end = at + 2 + size;
      while (end + 1 < bytes.length && !(bytes[end] === 0xff && bytes[end + 1] === 0xd9)) {
        // A picture drawn in passes has more tables between them. A note there is left out too.
        const next = bytes[end + 1];
        if (bytes[end] === 0xff && ((next >= 0xe0 && next <= 0xef) || next === 0xfe)) {
          keep.push(bytes.subarray(at, end));
          at = end + 2 + ((bytes[end + 2] << 8) | bytes[end + 3]);
          end = at;
        } else end += 1;
      }
      if (end + 1 >= bytes.length) return null;
      keep.push(bytes.subarray(at, end + 2));
      const out = new Uint8Array(keep.reduce((n, part) => n + part.length, 0));
      let to = 0;
      for (const part of keep) { out.set(part, to); to += part.length; }
      return out;
    }
    if (!((mark >= 0xe0 && mark <= 0xef) || mark === 0xfe)) keep.push(bytes.subarray(at, at + 2 + size));
    at += 2 + size;
  }
  return null;
}

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
/** Opening hours as the shops keep them: { mon: ["08:00", "17:00"], sun: null }. Null when there are none. */
export function readOpening(raw: unknown): Record<string, [string, string] | null> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const given = raw as Record<string, unknown>, out: Record<string, [string, string] | null> = {};
  const time = (v: unknown) => typeof v === "string" && (/^([01]\d|2[0-3]):[0-5]\d$/.test(v) || v === "24:00");
  for (const day of DAYS) {
    const pair = given[day];
    out[day] = Array.isArray(pair) && pair.length === 2 && time(pair[0]) && time(pair[1]) && pair[0] !== pair[1] ? [pair[0], pair[1]] : null;
  }
  return Object.values(out).some(Boolean) ? out : null;
}

export function registerPlugThings(app: Hono, deps: ThingsDeps) {
  const run = (sorry: string, what: (c: Context, sb: SupabaseClient, user: User) => Promise<Response>) => async (c: Context) => {
    let user: User;
    try {
      user = await deps.who(c);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Sign in required" }, 401);
    }
    try {
      return await what(c, deps.admin(), user);
    } catch (err) {
      console.error("[plug things]", (err as { message?: string })?.message || "failed");
      return c.json({ error: sorry }, 500);
    }
  };
  const body = async (c: Context) => {
    const raw = await c.req.text();
    if (raw.length > 8192) return {};
    try { const v = JSON.parse(raw || "{}"); return v && typeof v === "object" ? v as Record<string, unknown> : {}; } catch { return {}; }
  };

  app.get("/saved", run("Couldn't load what you saved", async (c, sb, user) => {
    const [places, routes, buses] = await Promise.all(("saved_places saved_trips saved_buses").split(" ").map((fn) => sb.schema("explorer").rpc(fn, { p_user: user.id })));
    if (places.error || routes.error || buses.error) throw places.error || routes.error || buses.error;
    return c.json({ places: places.data, routes: routes.data, buses: buses.data });
  }));
  app.put("/saved/:kind/:id", run("Couldn't save it", async (c, sb, user) => {
    const kind = c.req.param("kind"), id = c.req.param("id");
    if (!["place", "route", "bus"].includes(kind) || id.length > 80) return c.json({ error: "We couldn't find that" }, 404);
    const { data, error } = await sb.schema("explorer").rpc("save_item", { p_user: user.id, p_kind: kind, p_item: id });
    if (error) throw error;
    if (data === "missing") return c.json({ error: "We couldn't find that" }, 404);
    if (data === "full") return c.json({ error: "You've saved 200. Remove one first" }, 409);
    return c.json({ ok: true });
  }));
  app.delete("/saved/:kind/:id", run("Couldn't remove it", async (c, sb, user) => {
    const kind = c.req.param("kind"), id = c.req.param("id");
    const { error } = await sb.schema("explorer").from("saved_item").delete().match({ user_id: user.id, kind, item_id: kind === "place" ? await livePlaceId(sb, id) : id });
    if (error) throw error;
    return c.json({ ok: true });
  }));

  /** "I'm here": where the phone is, at a place that's already on the map. What it's used for is never said. */
  app.post("/places/:id/spot", run("Couldn't send it", async (c, sb, user) => {
    const spot = readSpot(await body(c));
    if (typeof spot === "string") return c.json({ error: spot }, 422);
    if (!(await deps.hit(sb, user.id, "spot", 20))) return c.json({ error: "Wait an hour, then try again" }, 429);
    const id = await livePlaceId(sb, c.req.param("id")), by = await deps.standing(user.id);
    const { data, error } = await sb.schema("places").rpc("capture_place", { p_id: id, p_user_hash: by.hash, p_lat: spot.lat, p_lng: spot.lng, p_accuracy: spot.accuracy, p_trusted: by.staff, p_actor: user.id });
    if (error?.code === "PT404") return c.json({ error: error.message }, 404);
    if (error?.code === "PT409") return c.json({ error: error.message }, 409);
    if (error) throw error;
    return c.json(data);
  }));

  app.post("/places/:id/report", run("Couldn't send it", async (c, sb, user) => {
    const report = readReport(await body(c));
    if (typeof report === "string") return c.json({ error: report }, 422);
    const db = sb.schema("explorer");
    // Sent before, and the phone never heard back.
    const { data: had, error: hadError } = await db.from("place_report").select("user_id").eq("id", report.id).maybeSingle();
    if (hadError) throw hadError;
    if (had) return had.user_id === user.id ? c.json({ ok: true }) : c.json({ error: "Try again" }, 422);
    const id = await livePlaceId(sb, c.req.param("id"));
    const { data: place, error: placeError } = await sb.schema("places").from("public_place").select("id").eq("id", id).maybeSingle();
    if (placeError) throw placeError;
    if (!place) return c.json({ error: "We couldn't find that" }, 404);
    if (!(await deps.hit(sb, user.id, "report", 20))) return c.json({ error: "Wait an hour, then try again" }, 429);
    const { error } = await db.from("place_report").insert({ ...report, user_id: user.id, place_id: id });
    if (error && error.code !== "23505") throw error;
    return c.json({ ok: true });
  }));

  // What someone paid. It never changes the fare: staff look at it. One for each route, way and day, 10 a day.
  app.post("/fare-reports", run("Couldn't send it", async (c, sb, user) => {
    const fare = readFare(await body(c));
    if (typeof fare === "string") return c.json({ error: fare }, 422);
    const { data, error } = await sb.schema("explorer").rpc("send_fare_report", { p_user: user.id, p_route: fare.route, p_way: fare.way, p_amount: fare.amount, p_paid: fare.paid });
    if (error) throw error;
    if (data === "missing") return c.json({ error: "We couldn't find that" }, 404);
    if (data === "full") return c.json({ error: "That's 10 today. Try again tomorrow" }, 429);
    return c.json({ ok: true });
  }));
  app.post("/bus-reports", run("Couldn't send it", async (c, sb, user) => {
    const r = readBusReport(await body(c));
    if (typeof r === "string") return c.json({ error: r }, 422);
    const { data, error } = await sb.schema("explorer").rpc("send_bus_report", { p_user: user.id, p_id: r.id, p_bus: r.bus, p_what: r.what, p_stop: r.stop, p_amount: r.amount, p_note: r.note });
    if (error) throw error;
    if (data === "missing") return c.json({ error: "We couldn't find that bus" }, 404);
    if (data === "stop") return c.json({ error: "Choose the stop" }, 422);
    if (data === "again") return c.json({ error: "Try again" }, 422);
    if (data === "full") return c.json({ error: "That's 10 today. Try again tomorrow" }, 429);
    return c.json({ ok: true });
  }));
  app.post("/route-suggestions", run("Couldn't send it", async (c, sb, user) => {
    const idea = readSuggestion(await body(c));
    if (typeof idea === "string") return c.json({ error: idea }, 422);
    const db = sb.schema("explorer");
    const { data: had, error: hadError } = await db.from("route_suggestion").select("user_id").eq("id", idea.id).maybeSingle();
    if (hadError) throw hadError;
    if (had) return had.user_id === user.id ? c.json({ ok: true }) : c.json({ error: "Try again" }, 422);
    const { count, error: countError } = await db.from("route_suggestion").select("id", { count: "exact", head: true }).eq("user_id", user.id).gt("created_at", new Date(Date.now() - 86_400_000).toISOString());
    if (countError) throw countError;
    if ((count || 0) >= 5) return c.json({ error: "That's 5 today. Try again tomorrow" }, 429);
    const { error } = await db.from("route_suggestion").insert({ ...idea, user_id: user.id });
    if (error && error.code !== "23505") throw error;
    return c.json({ ok: true });
  }));

  // The tick on the sign-in page. The first one is kept.
  app.put("/consent", run("Couldn't save it", async (c, sb, user) => {
    const { error } = await sb.schema("explorer").from("profile").update({ consent_at: new Date().toISOString() }).eq("user_id", user.id).is("consent_at", null);
    if (error) throw error;
    return c.json({ ok: true });
  }));

  app.put("/country-interest/:code", run("Couldn't save it", async (c, sb, user) => {
    const code = c.req.param("code").toUpperCase();
    if (!/^[A-Z]{2}$/.test(code)) return c.json({ error: "Choose a country" }, 400);
    const { count, error: countError } = await sb.schema("explorer").from("country_interest").select("country", { count: "exact", head: true }).eq("user_id", user.id);
    if (countError) throw countError;
    if ((count || 0) >= 20) return c.json({ error: "You've asked about 20 countries" }, 409);
    const { error } = await sb.schema("explorer").from("country_interest").upsert({ user_id: user.id, country: code }, { onConflict: "user_id,country", ignoreDuplicates: true });
    if (error) throw error;
    return c.json({ ok: true });
  }));
  app.delete("/country-interest/:code", run("Couldn't remove it", async (c, sb, user) => {
    const { error } = await sb.schema("explorer").from("country_interest").delete().match({ user_id: user.id, country: c.req.param("code").toUpperCase() });
    if (error) throw error;
    return c.json({ ok: true });
  }));
}
