/**
 * Dominion → Places and Maps → Countries (docs/plans/roam-plug-revamp.md §10), and how many papers may be scanned in a day.
 * Staff fill a country in while it is being built. Only the owner switches one on or off, or changes one that is live.
 */
import type { Hono } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { ask, bodyOf, desk, isOwner, readCountry, readSeen, type RoutesDeps, Say, words } from "./routes_admin.ts";

type Row = Record<string, unknown>;
export type CountriesDeps = Pick<RoutesDeps, "admin" | "can" | "tell"> & {
  /** One email to someone who asked to be told. */
  email: (to: string, country: string, once: string) => Promise<"sent" | "refused" | "unknown">;
  /** Carries on after the answer has gone back. */
  later: (work: Promise<unknown>) => void;
};
const digits = (v: string) => v.replace(/[^0-9]/g, "");
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const KINDS = ["police", "ambulance", "fire"];

/** Only the known fields, each one checked. An empty box is saved as "not filled in yet". */
export function readCountryFields(body: Row, now: { phone_pattern?: string | null }): Row {
  const out: Row = {};
  const text = (key: string, most: number) => { if (body[key] !== undefined) out[key] = words(body[key], most) || null; };
  if (body.name !== undefined) { const name = words(body.name, 80); if (name.length < 2) throw new Say("Type the country's name"); out.name = name; }
  if (body.box !== undefined) {
    const b = (body.box || {}) as Row, box = ["min_lat", "max_lat", "min_lng", "max_lng"].map((k) => (b[k] === null || b[k] === undefined || b[k] === "" ? null : Number(b[k])));
    const empty = box.every((n) => n === null);
    if (!empty && (box.some((n) => n === null || !Number.isFinite(n)) || Math.abs(box[0]!) > 90 || Math.abs(box[1]!) > 90 || Math.abs(box[2]!) > 180 || Math.abs(box[3]!) > 180 || box[0]! >= box[1]! || box[2]! >= box[3]!)) throw new Say("Check the four edges of the map area");
    Object.assign(out, { min_lat: box[0], max_lat: box[1], min_lng: box[2], max_lng: box[3] });
  }
  if (typeof body.has_land_border === "boolean") out.has_land_border = body.has_land_border;
  if (body.currency !== undefined) { const v = words(body.currency, 3).toUpperCase(); if (v && !/^[A-Z]{3}$/.test(v)) throw new Say("The money code has 3 letters, like BBD"); out.currency = v || null; }
  text("money_sign", 6);
  if (body.time_zone !== undefined) {
    const v = words(body.time_zone, 60);
    if (v) try { new Intl.DateTimeFormat("en", { timeZone: v }); } catch { throw new Say("Choose a clock from the list"); }
    out.time_zone = v || null;
  }
  if (body.week_starts_on !== undefined) { const n = Number(body.week_starts_on); if (!Number.isInteger(n) || n < 1 || n > 7) throw new Say("Choose the day the week starts"); out.week_starts_on = n; }
  if (body.distance_unit !== undefined) { if (body.distance_unit !== "km" && body.distance_unit !== "mi") throw new Say("Choose km or miles"); out.distance_unit = body.distance_unit; }
  text("area_name", 30); text("area_name_plural", 30);
  if (body.areas !== undefined) {
    if (!Array.isArray(body.areas) || body.areas.length > 200) throw new Say("Type each area on its own line");
    out.areas = [...new Set(body.areas.map((a) => words(a, 60)).filter(Boolean))];
  }
  if (body.dial_code !== undefined) { const v = digits(words(body.dial_code, 6)); if (v && !/^[1-9][0-9]{0,2}$/.test(v)) throw new Say("The country's dialling code is 1 to 3 numbers"); out.dial_code = v || null; }
  if (body.phone_example !== undefined) {
    const v = words(body.phone_example, 24), n = digits(v).length;
    if (v && (n < 5 || n > 14)) throw new Say("Type a full phone number without the country's code");
    out.phone_example = v || null;
    // A rule that already fits is kept. Otherwise: as many numbers as the example has.
    if (!v) out.phone_pattern = null;
    else if (!now.phone_pattern || !new RegExp(now.phone_pattern).test(digits(v))) out.phone_pattern = `^[0-9]{${n}}$`;
  }
  if (body.emergency !== undefined) {
    if (!Array.isArray(body.emergency)) throw new Say("Check the emergency numbers");
    out.emergency = (body.emergency as Row[]).map((e) => ({ kind: String(e?.kind), number: digits(words(e?.number, 20)) })).filter((e) => e.number).map((e) => {
      if (!KINDS.includes(e.kind) || e.number.length < 2 || e.number.length > 15) throw new Say("Check the emergency numbers");
      return e;
    });
  }
  if (body.papers !== undefined) {
    if (!Array.isArray(body.papers) || body.papers.some((p) => p !== "fitness" && p !== "registration")) throw new Say("Choose the papers");
    out.papers = [...new Set(body.papers)];
  }
  return out;
}

export function registerCountriesAdmin(app: Hono, deps: CountriesDeps) {
  const on = desk(deps);
  const one = async (sb: SupabaseClient, code: string) => {
    const [found] = await ask<Row[]>(sb, "geo", "desk_countries", { p_code: code });
    if (!found) throw new Say("That country is gone", 404);
    return found;
  };

  /** Everyone who asked. Each name leaves the list before the message goes, so nobody is told twice. */
  const tellWaiting = async (code: string, name: string) => {
    const sb = deps.admin();
    for (let round = 0; round < 1000; round++) {
      const { data, error } = await sb.schema("explorer").from("country_interest").select("user_id").eq("country", code).limit(20);
      if (error) throw error;
      if (!data?.length) return;
      const mails: { to: string; once: string }[] = [];
      await Promise.all(data.map(async ({ user_id }) => {
        const { data: gone, error: goneError } = await sb.schema("explorer").from("country_interest").delete().match({ user_id, country: code }).select("user_id");
        if (goneError) throw goneError;
        if (!gone?.length) return;
        try {
          await deps.tell(sb, String(user_id), `Roam Plug is in ${name}`, "Have a look around.", { kind: "news", link: "/country", asked: true });
          const { data: person } = await sb.auth.admin.getUserById(String(user_id));
          if (person.user?.email) mails.push({ to: person.user.email, once: `${code}-${user_id}` });
        } catch (err) { console.warn("[countries] not told", (err as Error)?.message || "unknown"); }
      }));
      // One at a time: the mail service turns away a burst. A second try can't send twice, it carries the same mark.
      for (const mail of mails) {
        try {
          if (await deps.email(mail.to, name, mail.once) !== "sent") { await wait(2000); await deps.email(mail.to, name, mail.once); }
        } catch (err) { console.warn("[countries] not emailed", (err as Error)?.message || "unknown"); }
        await wait(600);
      }
    }
  };

  app.get("/admin/countries", on("fuel.view", "Couldn't load the countries", async (_c, sb) => ({ countries: await ask(sb, "geo", "desk_countries", {}) })));
  app.get("/admin/countries/:code", on("fuel.view", "Couldn't load this country", (c, sb) => one(sb, readCountry(c.req.param("code")))));
  app.post("/admin/countries", on("stations.edit", "Couldn't add the country", async (c, sb) => {
    const body = await bodyOf(c), code = readCountry(body.code), fields = readCountryFields({ name: body.name ?? "" }, {});
    const { error } = await sb.schema("geo").from("country").insert({ code, name: fields.name });
    if (error?.code === "23505") throw new Say("That country is already here", 409);
    if (error) throw error;
    return { code };
  }));
  app.patch("/admin/countries/:code", on("stations.edit", "Couldn't save the country", async (c, sb, who) => {
    const body = await bodyOf(c), code = readCountry(c.req.param("code")), now = await one(sb, code);
    if (now.status !== "building" && !isOwner(who)) throw new Say("People use this country now. Only the owner can change it", 403);
    const { data, error } = await sb.schema("geo").from("country").update(readCountryFields(body, now)).eq("code", code).eq("updated_at", readSeen(body.seen)).select("code");
    if (error?.code === "23514") throw new Say("A country that is switched on can't lose any of these", 409);
    if (error?.code === "P0001") throw new Say(error.message);
    if (error) throw error;
    if (!data?.length) throw new Say("Someone else just changed this country", 409);
    const { data: ready } = await sb.schema("geo").rpc("country_ready", { p_code: code });
    return { ready };
  }));
  app.post("/admin/countries/:code/switch", on("fuel.settings", "Couldn't switch it", async (c, sb) => {
    const body = await bodyOf(c), code = readCountry(c.req.param("code"));
    if (typeof body.on !== "boolean") throw new Say("Try again");
    const now = await one(sb, code);
    await ask(sb, "geo", "switch_country", { p_code: code, p_on: body.on, p_seen: readSeen(body.seen) });
    if (body.on) deps.later(tellWaiting(code, String(now.name)).catch((err) => console.error("[countries] telling stopped", (err as Error)?.message || "unknown")));
  }));
  app.post("/admin/countries/:code/taxis", on("stations.edit", "Couldn't add it", async (c, sb, who) => {
    const body = await bodyOf(c), code = readCountry(c.req.param("code")), now = await one(sb, code), name = words(body.name, 40);
    if (now.status !== "building" && !isOwner(who)) throw new Say("People use this country now. Only the owner can change it", 403);
    if (name.length < 3) throw new Say("Type the kind of taxi");
    const slug = name.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    if (!slug) throw new Say("Type the kind of taxi");
    const { error } = await sb.schema("places").from("transport_type").insert({ country: code, slug, name, short_name: name, icon: body.icon === "bus" ? "bus" : "taxi", sort: (now.transport as unknown[]).length + 1 });
    if (error?.code === "23505") throw new Say("That kind is already here", 409);
    if (error) throw error;
  }));

  app.get("/admin/scan-limit", on("fuel.view", "Couldn't load the limit", async (_c, sb) => {
    const { data, error } = await sb.schema("explorer").from("app_setting").select("paper_reads_a_day").eq("only_row", true).single();
    if (error) throw error;
    return { limit: data.paper_reads_a_day };
  }));
  app.put("/admin/scan-limit", on("fuel.settings", "Couldn't save the limit", async (c, sb) => {
    const limit = (await bodyOf(c)).limit;
    if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 0 || limit > 100_000) throw new Say("Type a whole number up to 100,000");
    const { error } = await sb.schema("explorer").from("app_setting").update({ paper_reads_a_day: limit }).eq("only_row", true);
    if (error) throw error;
    return { limit };
  }));
}
