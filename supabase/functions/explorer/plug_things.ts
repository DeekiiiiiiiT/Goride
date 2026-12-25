/** What a signed-in person keeps or sends from Roam Plug's screens: saved places, "Something's wrong", "Tell me when it is".
 *  Plan: docs/plans/roam-plug-revamp.md §11. Every row is the person's own and goes with their account. */
import type { Context, Hono } from "npm:hono@4.3.11";
import type { SupabaseClient, User } from "npm:@supabase/supabase-js@2";

export type ThingsDeps = {
  admin: () => SupabaseClient;
  who: (c: Context) => Promise<User>;
  /** False once this person has done it `max` times this hour. */
  hit: (sb: SupabaseClient, userId: string, action: string, max: number) => Promise<boolean>;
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
    const { data, error } = await sb.schema("explorer").rpc("saved_places", { p_user: user.id });
    if (error) throw error;
    return c.json({ places: data });
  }));
  app.put("/saved/:kind/:id", run("Couldn't save it", async (c, sb, user) => {
    const kind = c.req.param("kind"), id = c.req.param("id");
    // Taxi routes can be saved once they are here.
    if (kind !== "place" || id.length > 80) return c.json({ error: "We couldn't find that" }, 404);
    const { data, error } = await sb.schema("explorer").rpc("save_item", { p_user: user.id, p_kind: kind, p_item: id });
    if (error) throw error;
    if (data === "missing") return c.json({ error: "We couldn't find that" }, 404);
    if (data === "full") return c.json({ error: "You've saved 200. Remove one first" }, 409);
    return c.json({ ok: true });
  }));
  app.delete("/saved/:kind/:id", run("Couldn't remove it", async (c, sb, user) => {
    const { error } = await sb.schema("explorer").from("saved_item").delete().match({ user_id: user.id, kind: c.req.param("kind"), item_id: c.req.param("id") });
    if (error) throw error;
    return c.json({ ok: true });
  }));

  app.post("/places/:id/report", run("Couldn't send it", async (c, sb, user) => {
    const report = readReport(await body(c));
    if (typeof report === "string") return c.json({ error: report }, 422);
    const db = sb.schema("explorer");
    // Sent before, and the phone never heard back.
    const { data: had, error: hadError } = await db.from("place_report").select("user_id").eq("id", report.id).maybeSingle();
    if (hadError) throw hadError;
    if (had) return had.user_id === user.id ? c.json({ ok: true }) : c.json({ error: "Try again" }, 422);
    const id = c.req.param("id");
    const { data: place, error: placeError } = await sb.schema("places").from("public_place").select("id").eq("id", id).maybeSingle();
    if (placeError) throw placeError;
    if (!place) return c.json({ error: "We couldn't find that" }, 404);
    if (!(await deps.hit(sb, user.id, "report", 20))) return c.json({ error: "Wait an hour, then try again" }, 429);
    const { error } = await db.from("place_report").insert({ ...report, user_id: user.id, place_id: id });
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
