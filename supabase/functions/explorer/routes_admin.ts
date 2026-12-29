/**
 * Dominion → Places and Maps → Routes (docs/plans/roam-plug-revamp.md §4, §7).
 * Staff check a way of a route. Only the owner puts it live, takes it down, or changes a fare people see.
 * Nobody who sent a report is named here: people are only counted.
 */
import type { Context, Hono } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { DominionAction } from "../../../packages/auth-client/src/dominionPermissions.ts";
import type { FuelCan, FuelUser } from "./fuel_guard.ts";
import type { Tell } from "./my_vehicle.ts";
import { readOpening } from "./plug_things.ts";
import { type Answers, type Book, type FileRow, lookAtFile, MAX_ROWS } from "./route_file.ts";

type Row = Record<string, unknown>;
export type RoutesDeps = {
  admin: () => SupabaseClient;
  can: FuelCan;
  tell: Tell;
  nameOf: (id: string) => Promise<string | null>;
  /** Keeps a stand's photo (hidden place and time already taken out). Gives back its key. */
  keepPhoto: (sb: SupabaseClient, place: string, raw: unknown, second?: boolean) => Promise<string>;
  /** Photos of a stand that isn't saved yet: kept, or taken away again when the stand wasn't. */
  photos: { keep: (raw: unknown) => Promise<string>; drop: (keys: string[]) => Promise<void> };
};

/** Something the person can fix, in plain words. */
export class Say extends Error {
  constructor(message: string, readonly status: 400 | 403 | 404 | 409 | 413 | 422 = 400, readonly more: Row = {}) { super(message); }
}
export const isOwner = (who: FuelUser) => who.role === "platform_owner" || who.role === "superadmin";
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STAMP = /^\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:\d\d)$/;
const STATES = new Set(["", "published", "to_check", "ready", "unknown", "taken_down", "no_stand", "no_fare"]);

/** Checks the person's right, runs the work, and turns a refusal into plain words. */
export function desk(deps: Pick<RoutesDeps, "admin" | "can">) {
  return (right: DominionAction, sorry: string, what: (c: Context, sb: SupabaseClient, who: FuelUser) => Promise<unknown>) => async (c: Context) => {
    const who = await deps.can(c, right);
    if (who instanceof Response) return who;
    try {
      const out = await what(c, deps.admin(), who);
      return c.json((out ?? { ok: true }) as Row);
    } catch (err) {
      if (err instanceof Say) return c.json({ error: err.message, ...err.more }, err.status);
      const { code, message, details } = err as { code?: string; message?: string; details?: string };
      // The database's own refusals: PT400, PT403, PT404, PT409. The words are written for people.
      const status = /^PT(4\d\d)$/.exec(code || "")?.[1];
      if (status) return c.json({ error: message, ...(status === "409" && /^[a-z_,]+$/.test(details || "") ? { missing: String(details).split(",") } : {}) }, Number(status) as 409);
      console.error("[dominion routes]", message || "failed");
      return c.json({ error: sorry }, 500);
    }
  };
}
export async function ask<T>(sb: SupabaseClient, schema: string, fn: string, args: Row): Promise<T> {
  const { data, error } = await sb.schema(schema).rpc(fn, args);
  if (error) throw error;
  return data as T;
}
export const bodyOf = async (c: Context): Promise<Row> => {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Say("Try again");
  return body as Row;
};
export const readCountry = (v: unknown): string => {
  const code = String(v || "").toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) throw new Say("Choose a country");
  return code;
};
export const words = (v: unknown, most: number): string => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, most);
export const readReason = (v: unknown): string => {
  const reason = words(v, 200);
  if (reason.length < 3) throw new Say("Say why in a few words");
  return reason;
};
export const readSeen = (v: unknown): string => {
  if (typeof v !== "string" || !STAMP.test(v)) throw new Say("Open it again, then try once more", 409);
  return v;
};
export function readMoney(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0 || n >= 1_000_000) throw new Say("Type the fare as a number");
  return Math.round(n * 100) / 100;
}
const readRoute = (v: string) => { if (!UUID.test(v)) throw new Say("That route is gone", 404); return v; };
const readWay = (v: string) => { if (v !== "ab" && v !== "ba") throw new Say("That route is gone", 404); return v; };

/** What a person may change on one way. Anything else that is sent is left out. */
export function readChange(body: Row): Row {
  const out: Row = {};
  if (body.type !== undefined) out.type = words(body.type, 40);
  if (body.via !== undefined) out.via = words(body.via, 80);
  if (body.stands !== undefined) {
    if (!Array.isArray(body.stands) || body.stands.length > 6 || body.stands.some((s) => typeof s !== "string" || s.length > 80)) throw new Say("Choose up to 6 stands");
    out.stands = body.stands;
  }
  // Picked up anywhere in the community: no stand.
  if (typeof body.anywhere === "boolean") out.anywhere = body.anywhere;
  if (body.fare !== undefined) {
    out.fare = readMoney(body.fare);
    if (out.fare === null) throw new Say("Type the usual fare");
    if (body.asked === true) out.asked = true;
  }
  if (typeof body.back === "boolean") {
    out.back = body.back;
    const fare = readMoney(body.back_fare);
    if (body.back && fare !== null) out.back_fare = fare;
  }
  if (body.ready === true) out.ready = true;
  return out;
}

const real = (v: unknown, least: number, most: number, sorry: string) => { const n = typeof v === "number" ? v : NaN; if (!(n >= least && n <= most)) throw new Say(sorry); return n; };
/** The whole place where taxis and buses park. */
export function readCentre(body: Row) {
  const key = String(body.key || ""), name = words(body.name, 80), town = words(body.town, 40);
  if (!UUID.test(key)) throw new Say("Try again");
  if (name.length < 3) throw new Say("Give the transport centre a name");
  if (!town) throw new Say("Choose the town the transport centre is in");
  return { key, name, town, lat: real(body.lat, -90, 90, "Put the pin on the map"), lng: real(body.lng, -180, 180, "Put the pin on the map") };
}
/** A stand pinned on the street: where it is, how to find it, and where its taxis go. */
export function readStand(body: Row) {
  const key = String(body.key || ""), name = words(body.name, 80), goes = body.goes === undefined ? [] : body.goes, different = body.different === undefined ? [] : body.different, seen = new Set<string>();
  if (!UUID.test(key)) throw new Say("Try again");
  if (name.length < 3) throw new Say("Give the stand a name");
  if (!Array.isArray(goes) || goes.length > 60) throw new Say("That's too many places for one stand");
  if (!Array.isArray(different) || different.length > 60 || different.some((d) => typeof d !== "string" || d.length > 80)) throw new Say("Try again");
  const accuracy = Number(body.accuracy);
  return {
    country: readCountry(body.country), key, centre: body.centre && typeof body.centre === "object" ? readCentre(body.centre as Row) : null,
    stand: {
      town: words(body.town, 40), name, lat: real(body.lat, -90, 90, "Put the pin on the map"), lng: real(body.lng, -180, 180, "Put the pin on the map"), accuracy: accuracy > 0 && accuracy < 100_000 ? Math.round(accuracy * 10) / 10 : null,
      how: words(body.how, 160) || null, park: words(body.park, 80) || null, opening: readOpening(body.opening), different, into: typeof body.into === "string" ? words(body.into, 80) || null : null, mend: body.mend === true,
      goes: goes.map((g) => {
        const x = (g && typeof g === "object" ? g : {}) as Row, town = words(x.town, 40) || null, to = words(x.name, 80), type = words(x.type, 40);
        if (!town && to.length < 2) throw new Say("Say where the taxis go");
        if (!type) throw new Say("Choose the kind of taxi");
        const same = town ? `${town}|${type}|${x.route ?? ""}` : to.toLowerCase();
        if (seen.has(same)) throw new Say("One of the places is there twice");
        seen.add(same);
        return { town, name: to, type, route: typeof x.route === "string" && UUID.test(x.route) ? x.route : null, fare: readMoney(x.fare), back: x.back === true };
      }),
    },
  };
}

type Idea = { id: string; user_id: string; from_name: string; to_name: string; type: string | null; fare: number | string | null; stand_note: string | null; created_at: string };
/** The same route asked for by several people is one card. */
export function groupIdeas(rows: Idea[]) {
  const groups = new Map<string, { ids: string[]; users: Set<string>; from: string; to: string; types: string[]; fares: number[]; notes: string[]; first_at: string }>();
  for (const r of rows) {
    const key = [r.from_name, r.to_name].map((n) => n.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")).join("|");
    const g = groups.get(key) || { ids: [], users: new Set<string>(), from: r.from_name, to: r.to_name, types: [], fares: [], notes: [], first_at: r.created_at };
    groups.set(key, g);
    g.ids.push(r.id);
    g.users.add(r.user_id);
    if (r.type && !g.types.includes(r.type)) g.types.push(r.type);
    if (r.fare != null && !g.fares.includes(Number(r.fare))) g.fares.push(Number(r.fare));
    if (r.stand_note && g.notes.length < 5 && !g.notes.includes(r.stand_note)) g.notes.push(r.stand_note);
  }
  return [...groups.values()].map(({ users, ...g }) => ({ ...g, people: users.size })).sort((a, b) => b.people - a.people || a.first_at.localeCompare(b.first_at));
}

export function readFile(body: Row): { country: string; name: string; rows: FileRow[]; answers: Answers } {
  const rows = body.rows;
  if (!Array.isArray(rows) || !rows.length) throw new Say("There are no rows in that file");
  if (rows.length > MAX_ROWS) throw new Say(`That file has more than ${MAX_ROWS.toLocaleString("en-US")} rows`, 413);
  const answers = (body.answers && typeof body.answers === "object" ? body.answers : {}) as Answers;
  return {
    country: readCountry(body.country), name: words(body.name, 200) || "File",
    rows: rows.map((r, i) => { const x = (r && typeof r === "object" ? r : {}) as Row; return { n: Number.isInteger(x.n) ? Number(x.n) : i + 1, area: words(x.area, 80), from: words(x.from, 160), to: words(x.to, 160), fare: typeof x.fare === "number" ? x.fare : x.fare == null ? null : words(x.fare, 40), type: x.type == null ? null : words(x.type, 60) }; }),
    answers: { names: answers.names || {}, fares: answers.fares || {}, fixed: answers.fixed || {} },
  };
}
type RawBook = { towns: [string, string, string | null, number, number][]; names: [string, string, string][]; types: [string, string, string][]; routes: [string, string, boolean, string, string, string | null, string, number | null, string, number | null][]; rows: Record<string, string> };
export const bookOf = (raw: RawBook): Book => ({
  towns: raw.towns.map(([id, name, area, lat, lng]) => ({ id, name, area: area || "", lat, lng })),
  names: raw.names.map(([area, key, id]) => ({ area, key, id })),
  types: raw.types.map(([slug, name, short]) => ({ slug, name, short })),
  routes: raw.routes.map(([id, type, sure, a, b, via, abState, abFare, baState, baFare]) => ({ id, type, sure, a, b, via, ab: { state: abState, fare: abFare }, ba: { state: baState, fare: baFare } })),
  rows: raw.rows,
});

export function registerRoutesAdmin(app: Hono, deps: RoutesDeps) {
  const on = desk(deps);
  /** Said to everyone it concerns. The decision is saved by then, so a message that can't be sent never undoes it. */
  const tellAll = async (sb: SupabaseClient, users: string[], title: string, body: string, link: string) => {
    for (const id of new Set(users)) {
      try { await deps.tell(sb, id, title, body, { kind: "reports", link }); } catch (err) { console.warn("[dominion routes] not told", (err as Error)?.message || "unknown"); }
    }
  };

  app.get("/admin/routes/home", on("fuel.view", "Couldn't load the routes", (c, sb) => ask(sb, "places", "desk_home", { p_country: readCountry(c.req.query("country")) })));
  app.get("/admin/routes", on("fuel.view", "Couldn't load the routes", (c, sb) => {
    const q = (name: string) => words(c.req.query(name), 80), state = q("state");
    if (!STATES.has(state)) throw new Say("Choose a state from the list");
    return ask(sb, "places", "desk_list", { p_country: readCountry(q("country")), p_words: q("q"), p_town: q("town"), p_type: q("type"), p_state: state, p_page: Math.min(Math.max(Number(q("p")) || 1, 1), 10_000) });
  }));
  app.get("/admin/routes/:id", on("fuel.view", "Couldn't load this route", async (c, sb) => {
    const found = await ask<{ history: (Row & { actor: string | null })[] } | null>(sb, "places", "desk_route", { p_route: readRoute(c.req.param("id")) });
    if (!found) throw new Say("That route is gone", 404);
    const ids = [...new Set(found.history.map((h) => h.actor).filter((v): v is string => Boolean(v)))];
    const names = new Map(await Promise.all(ids.map(async (id) => [id, await deps.nameOf(id).catch(() => null)] as const)));
    return { ...found, history: found.history.map(({ actor, ...h }) => ({ ...h, by: actor ? names.get(actor) || "Roam staff" : null })) };
  }));
  app.post("/admin/routes", on("stations.edit", "Couldn't add the route", async (c, sb, who) => {
    const body = await bodyOf(c);
    return ask(sb, "places", "add_route", { p_country: readCountry(body.country), p_type: words(body.type, 40), p_from: words(body.from, 40), p_to: words(body.to, 40), p_via: words(body.via, 80), p_fare: readMoney(body.fare), p_actor: who.id });
  }));
  app.patch("/admin/routes/:id/:way", on("stations.edit", "Couldn't save it", async (c, sb, who) => {
    const body = await bodyOf(c);
    await ask(sb, "places", "save_way", { p_route: readRoute(c.req.param("id")), p_way: readWay(c.req.param("way")), p_seen: readSeen(body.seen), p_actor: who.id, p_owner: isOwner(who), p_change: readChange(body) });
  }));
  app.post("/admin/routes/:id/publish", on("fuel.settings", "Couldn't publish it", async (c, sb, who) => ({
    ways: await ask(sb, "places", "publish_route", { p_route: readRoute(c.req.param("id")), p_seen: readSeen((await bodyOf(c)).seen), p_actor: who.id }),
  })));
  app.post("/admin/routes/:id/:way/down", on("fuel.settings", "Couldn't take it down", async (c, sb, who) => {
    const body = await bodyOf(c);
    await ask(sb, "places", "take_down_way", { p_route: readRoute(c.req.param("id")), p_way: readWay(c.req.param("way")), p_seen: readSeen(body.seen), p_actor: who.id, p_reason: readReason(body.reason) });
  }));

  app.get("/admin/towns", on("fuel.view", "Couldn't load the towns", async (c, sb) => ({ towns: await ask(sb, "geo", "plug_towns", { p_country: readCountry(c.req.query("country")), p_words: words(c.req.query("q"), 80), p_limit: 30 }) })));
  app.get("/admin/stands", on("fuel.view", "Couldn't load the stands", async (c, sb) => ({ stands: await ask(sb, "places", "desk_stands", { p_country: readCountry(c.req.query("country")), p_town: words(c.req.query("town"), 40) || null, p_words: words(c.req.query("q"), 80) }) })));
  app.get("/admin/stands/:id/ways", on("fuel.view", "Couldn't load this stand", async (c, sb) => {
    const p_place = words(c.req.param("id"), 80);
    const [ways, leads] = await Promise.all([ask(sb, "places", "desk_stand_ways", { p_place }), ask(sb, "places", "stand_leads", { p_place })]);
    return { ways, leads };
  }));
  app.get("/admin/stand-kit", on("stations.edit", "Couldn't load the towns", async (c, sb) => {
    const p = { p_country: readCountry(c.req.query("country")) }, [kit, centres] = await Promise.all([ask<Row>(sb, "places", "stand_kit", p), ask<Row>(sb, "places", "desk_centres", p)]);
    return { kit: { ...kit, ...centres } };
  }));
  const readKey = (v: string) => { if (!UUID.test(v)) throw new Say("That transport centre is gone", 404); return v; };
  app.post("/admin/centres", on("stations.edit", "Couldn't save the transport centre", async (c, sb, who) => {
    const body = await bodyOf(c), { key, ...p_centre } = readCentre(body);
    return ask(sb, "places", "save_centre", { p_country: readCountry(body.country), p_key: key, p_actor: who.id, p_centre });
  }));
  app.patch("/admin/centres/:key", on("stations.edit", "Couldn't save the transport centre", async (c, sb) => {
    const body = await bodyOf(c), { key, ...p_centre } = readCentre({ ...body, key: readKey(c.req.param("key")) });
    await ask(sb, "places", "change_centre", { p_country: readCountry(body.country), p_key: key, p_centre });
  }));
  app.delete("/admin/centres/:key", on("stations.edit", "Couldn't delete the transport centre", async (c, sb) => {
    await ask(sb, "places", "drop_centre", { p_country: readCountry(c.req.query("country")), p_key: readKey(c.req.param("key")) });
  }));
  app.post("/admin/stands/:id/centre", on("stations.edit", "Couldn't move the stand", async (c, sb) => {
    const body = await bodyOf(c);
    await ask(sb, "places", "move_stand", { p_country: readCountry(body.country), p_stand: words(c.req.param("id"), 80), p_key: body.centre ? readKey(String(body.centre)) : null });
  }));
  // Pinned on the street, sent when there is signal. Another stand close by is asked about, never joined.
  app.post("/admin/stands/pin", on("stations.edit", "Couldn't save the stand", async (c, sb, who) => {
    const body = await bodyOf(c), { country, key, stand, centre } = readStand(body);
    const { data: had, error } = await sb.schema("places").from("stand_survey").select("place_id").eq("key", key).maybeSingle();
    if (error) throw error;
    if (had) return { id: had.place_id, already: true };
    const CLOSE = "There is a stand close by";
    if (!stand.into) {
      const apart = await ask<string[] | null>(sb, "places", "apart_stands", { p_country: country, p_stand: stand });
      stand.different = [...new Set([...stand.different, ...(apart || [])])];
      const near = await ask<Row[]>(sb, "places", "near_stands", { p_country: country, p_lat: stand.lat, p_lng: stand.lng, p_not: stand.different });
      if (near.length) throw new Say(CLOSE, 409, { near });
    }
    const kept: string[] = [];
    try {
      for (const raw of [body.photo, body.photo2]) if (raw) kept.push(await deps.photos.keep(raw));
      const out = await ask<{ id?: string; near?: Row[]; already?: boolean }>(sb, "places", centre ? "save_centre_stand" : "save_stand", { p_country: country, p_key: key, p_actor: who.id, p_owner: isOwner(who), p_stand: { ...stand, photo_key: kept[0] ?? null, photo2_key: kept[1] ?? null }, ...(centre ? { p_centre: centre } : {}) });
      if (out.near) throw new Say(CLOSE, 409, { near: out.near });
      // The stand it was joined to may have its own photos: the ones nobody uses go.
      const { data: now } = await sb.schema("places").from("place").select("attributes").eq("id", out.id!).maybeSingle();
      const used = Object.values((now?.attributes || {}) as Row);
      if (now) await deps.photos.drop(kept.filter((k) => !used.includes(k)));
      return out;
    } catch (err) {
      // Only a refusal says for sure that nothing was saved. After a lost connection the photos may be in use.
      if (err instanceof Say || /^PT4/.test((err as { code?: string })?.code || "")) await deps.photos.drop(kept);
      throw err;
    }
  }));
  app.post("/admin/stands/:id/photo", on("stations.edit", "Couldn't save the photo", async (c, sb) => { const body = await bodyOf(c); return { photo: await deps.keepPhoto(sb, words(c.req.param("id"), 80), body.photo, body.second === true) }; }));

  app.get("/admin/fares-to-check", on("fuel.view", "Couldn't load the fares", async (c, sb) => ({ fares: await ask(sb, "places", "desk_fares", { p_country: readCountry(c.req.query("country")) }) })));
  app.post("/admin/fares-to-check/:id/:way", on("stations.edit", "Couldn't save that decision", async (c, sb, who) => {
    const body = await bodyOf(c), amount = readMoney(body.amount), route = readRoute(c.req.param("id")), way = readWay(c.req.param("way"));
    const done = await ask<{ users: string[]; live: boolean }>(sb, "places", "decide_fare", { p_route: route, p_way: way, p_seen: readSeen(body.seen), p_until: readSeen(body.until), p_amount: amount, p_reason: amount === null ? readReason(body.reason) : null, p_actor: who.id, p_owner: isOwner(who) });
    if (amount === null) await tellAll(sb, done.users, "We kept the usual fare", "Thanks for telling us. See why in your reports.", "/me/reports");
    else await tellAll(sb, done.users, "Thanks, you helped", done.live ? "The usual fare was changed." : "We're changing the usual fare.", "/me/reports");
    return { live: done.live };
  }));

  app.get("/admin/place-reports", on("fuel.view", "Couldn't load the reports", async (c, sb) => ({ reports: await ask(sb, "places", "desk_place_reports", { p_country: readCountry(c.req.query("country")) }) })));
  app.post("/admin/place-reports/:id", on("stations.edit", "Couldn't save that decision", async (c, sb, who) => {
    const body = await bodyOf(c), gone = body.gone === true, used = body.used === true || gone, place = words(c.req.param("id"), 80);
    if (gone) {
      const { error } = await sb.schema("places").rpc("save_register_update", { p_id: place, p_patch: { status: "closed" }, p_facilities: null, p_actor: who.id, p_reason: "It isn't there any more" });
      if (error) throw error;
      const { error: offError } = await sb.schema("places").rpc("refresh_public_place", { p_place_id: place });
      if (offError) throw offError;
    }
    const { data, error } = await sb.schema("explorer").from("place_report").update({ status: used ? "used" : "not_used", reason: used ? null : readReason(body.reason), decided_at: new Date().toISOString() })
      .eq("place_id", place).eq("status", "pending").lte("created_at", readSeen(body.until)).select("user_id");
    if (error) throw error;
    if (!data?.length) throw new Say("Someone already decided this one", 409);
    await tellAll(sb, data.map((r) => String(r.user_id)), used ? "Thanks, you helped" : "We left it as it was", gone ? "We took it off the map." : used ? "We fixed the place you told us about." : "Thanks for telling us. See why in your reports.", used && !gone ? `/places/${encodeURIComponent(place)}` : "/me/reports");
  }));

  app.get("/admin/route-ideas", on("fuel.view", "Couldn't load the suggestions", async (c, sb) => {
    const { data, error } = await sb.schema("explorer").from("route_suggestion").select("id,user_id,from_name,to_name,type,fare,stand_note,created_at").eq("status", "pending").eq("country", readCountry(c.req.query("country"))).order("created_at").limit(1000);
    if (error) throw error;
    return { ideas: groupIdeas((data || []) as Idea[]) };
  }));
  app.post("/admin/route-ideas", on("stations.edit", "Couldn't save that decision", async (c, sb) => {
    const body = await bodyOf(c), used = body.used === true, ids = Array.isArray(body.ids) ? body.ids.filter((v): v is string => typeof v === "string" && UUID.test(v)).slice(0, 1000) : [];
    if (!ids.length) throw new Say("Choose a suggestion");
    const users: string[] = [], change = { status: used ? "used" : "not_used", reason: used ? null : readReason(body.reason), decided_at: new Date().toISOString() };
    for (let at = 0; at < ids.length; at += 100) {
      const { data, error } = await sb.schema("explorer").from("route_suggestion").update(change).in("id", ids.slice(at, at + 100)).eq("status", "pending").select("user_id");
      if (error) throw error;
      users.push(...(data || []).map((r) => String(r.user_id)));
    }
    if (!users.length) throw new Say("Someone already decided this one", 409);
    await tellAll(sb, users, used ? "Thanks, you helped" : "We didn't add that route", used ? "We're checking the route you suggested." : "Thanks for telling us. See why in your reports.", "/me/reports");
  }));

  // The same reading both times: what the page showed is what gets loaded.
  const readBook = async (sb: SupabaseClient, country: string) => bookOf(await ask<RawBook>(sb, "places", "route_book", { p_country: country }));
  app.post("/admin/route-file/look", on("stations.edit", "Couldn't read that file", async (c, sb) => {
    const file = readFile(await bodyOf(c)), { counts, asks } = lookAtFile(file.rows, await readBook(sb, file.country), file.answers);
    return { counts, asks };
  }));
  app.post("/admin/route-file/load", on("stations.edit", "Couldn't load that file. Nothing was changed", async (c, sb, who) => {
    const body = await bodyOf(c), file = readFile(body), look = lookAtFile(file.rows, await readBook(sb, file.country), file.answers);
    if (look.counts.added !== body.added || look.counts.changed !== body.changed) throw new Say("The routes changed while you were looking. Look at the file again", 409, { counts: look.counts, asks: look.asks });
    return ask(sb, "places", "load_route_file", { p_country: file.country, p_actor: who.id, p_name: file.name, p_rows: look.rows, p_names: look.names, p_routes: look.routes });
  }));
}
