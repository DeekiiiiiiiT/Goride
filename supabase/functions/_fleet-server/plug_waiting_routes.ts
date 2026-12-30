/** Dominion's Roam Plug waiting cars: what we couldn't match from someone's papers, and the answers (docs/plans/plug-vehicle-verify.md §7).
 *  Staff see the car and how many are waiting, never who. The database decides whether an answer fits. */
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { guardRead, guardWrite } from "./catalog_research_routes.ts";

const PREFIX = "/make-server-37f42386/admin/plug-waiting";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REFUSED: Record<string, [string, 404 | 409 | 422]> = {
  missing: ["We couldn't find that car", 404],
  answered: ["Somebody already answered this one", 409],
  no_car: ["That car isn't in the catalogue any more", 409],
  no_fit: ["That car doesn't fit, or the papers fit another version too. Nothing was saved", 422],
  no_label: ["There is no ID label for this car", 409],
  code_taken: ["That label code already belongs to another car. Check it", 409],
  source: ["Say what you checked it against", 422],
  code: ["That chassis code isn't the one on the papers. Check it", 422],
  twin: ["That car is already in the catalogue. Choose it instead", 409],
};
const words = (v: unknown, most: number) => (typeof v === "string" ? v.replaceAll("\0", "").replace(/\s+/g, " ").trim().slice(0, most) : "");
const whole = (v: unknown, from: number, to: number) => { const n = v == null || v === "" ? null : Number(v); return n == null ? null : Number.isInteger(n) && n >= from && n <= to ? n : NaN; };

/** What the answer was checked against, and where. */
const CHECKED = ["owner_label", "parts_catalogue", "manual", "maker_recall"];
export const readSource = (b: Record<string, unknown>) => ({ kind: CHECKED.includes(String(b.checkedAgainst)) ? String(b.checkedAgainst) : null, note: words(b.source, 300) });

/** The new car's details, or what's wrong with them. */
export function readVersion(b: Record<string, unknown>, year = new Date().getUTCFullYear()): Record<string, string | number | null> | string {
  const car = {
    make: words(b.make, 60), model: words(b.model, 60), chassis_code: words(b.chassisCode, 20).toUpperCase(), engine_code: words(b.engineCode, 40), fuel: words(b.fuel, 40), gearbox: words(b.gearbox, 40), drive: words(b.drive, 20),
    body: words(b.body, 40), trim: words(b.trim, 80), full_model_code: words(b.fullModelCode, 40).toUpperCase(), from_year: whole(b.fromYear, 1950, year + 2), to_year: whole(b.toYear, 1950, year + 2), cc: whole(b.cc, 300, 20000),
  };
  if (!car.make) return "Type the make";
  if (!car.model) return "Type the model";
  if (!car.chassis_code) return "Type the chassis code";
  if (car.from_year == null || Number.isNaN(car.from_year)) return "Check the first year";
  if (Number.isNaN(car.to_year) || (car.to_year != null && car.to_year < car.from_year)) return "Check the last year";
  if (Number.isNaN(car.cc)) return "Check the engine size";
  return car;
}

export function registerPlugWaitingRoutes(app: { get: Function; post: Function }, supabase: SupabaseClient, tellReady: (sb: SupabaseClient) => Promise<unknown>, photo: { on: () => boolean; link: (path: string) => Promise<string>; tidy: (sb: SupabaseClient) => Promise<void> }) {
  const db = () => supabase.schema("explorer");
  const actor = (c: Context) => { const u = c.get("rbacUser") as { id?: string; userId?: string } | undefined; return u?.id ?? u?.userId ?? null; };
  const down = (c: Context, what: string, err: { message?: string } | null) => { console.error("[plug waiting]", what, err?.message || "failed"); return c.json({ error: "That didn't work. Try again" }, 500); };
  const sent = async (c: Context) => { try { const v = await c.req.json(); return v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {}; } catch { return {}; } };
  /** The answer's words, and an alert for everyone whose car is ready. */
  const answered = async (c: Context, data: unknown) => {
    const got = (data || {}) as { refused?: string; ready?: number; asked?: number };
    if (got.refused) { const [error, status] = REFUSED[got.refused] || REFUSED.missing; return c.json({ error, code: got.refused }, status); }
    // The answer is saved. An alert that doesn't go out is sent again in the morning.
    if (got.ready || got.asked) await tellReady(supabase).catch((err) => console.error("[plug waiting] alert", (err as Error)?.message || "failed"));
    if (photo.on()) await photo.tidy(supabase);
    return c.json(got);
  };

  app.get(PREFIX, async (c: Context) => {
    const denied = guardRead(c);
    if (denied) return denied;
    const { data, error } = await db().rpc("waiting_cars");
    if (error) return down(c, "list", error);
    return c.json({ items: data || [] });
  });
  app.get(`${PREFIX}/:job`, async (c: Context) => {
    const denied = guardRead(c);
    if (denied) return denied;
    const job = c.req.param("job"), find = words(c.req.query("find"), 60);
    if (!UUID.test(job)) return c.json({ error: REFUSED.missing[0] }, 404);
    const [car, choices] = await Promise.all([db().rpc("waiting_cars", { p_job: job }), db().rpc("waiting_choices", { p_job: job, p_find: find || null })]);
    if (car.error || choices.error) return down(c, "one", car.error || choices.error);
    const found = (car.data as unknown[] | null)?.[0];
    return found ? c.json({ car: found, choices: choices.data || [] }) : c.json({ error: REFUSED.missing[0] }, 404);
  });
  app.post(`${PREFIX}/:job/this-car`, async (c: Context) => {
    const denied = guardWrite(c);
    if (denied) return denied;
    const job = c.req.param("job"), said = await sent(c), { catalogId } = said;
    if (!UUID.test(job)) return c.json({ error: REFUSED.missing[0] }, 404);
    if (typeof catalogId !== "string" || !UUID.test(catalogId)) return c.json({ error: "Choose the car" }, 422);
    const { data, error } = await db().rpc("answer_waiting", { p_job: job, p_catalog: catalogId, p_actor: actor(c), p_source: readSource(said) });
    return error ? down(c, "answer", error) : answered(c, data);
  });
  app.post(`${PREFIX}/:job/new-version`, async (c: Context) => {
    const denied = guardWrite(c);
    if (denied) return denied;
    const job = c.req.param("job"), said = await sent(c), car = readVersion(said);
    if (!UUID.test(job)) return c.json({ error: REFUSED.missing[0] }, 404);
    if (typeof car === "string") return c.json({ error: car }, 422);
    const { data, error } = await db().rpc("add_waiting_version", { p_job: job, p_car: car, p_actor: actor(c), p_source: readSource(said) });
    return error ? down(c, "new version", error) : answered(c, data);
  });
  /** The label's photo, by a link that ends by itself. Null when there is none to see: the words we read are on the car. */
  app.get(`${PREFIX}/:job/photo`, async (c: Context) => {
    const denied = guardRead(c);
    if (denied) return denied;
    const job = c.req.param("job");
    if (!UUID.test(job)) return c.json({ error: REFUSED.missing[0] }, 404);
    const { data, error } = await db().rpc("waiting_photo", { p_job: job });
    if (error) return down(c, "photo", error);
    try { return c.json({ url: data && photo.on() ? await photo.link(String(data)) : null }, 200, { "Cache-Control": "no-store" }); } catch (err) { return down(c, "photo link", err as Error); }
  });
  app.post(`${PREFIX}/:job/clearer-photo`, async (c: Context) => {
    const denied = guardWrite(c);
    if (denied) return denied;
    const job = c.req.param("job");
    if (!UUID.test(job)) return c.json({ error: REFUSED.missing[0] }, 404);
    const { data, error } = await db().rpc("ask_clearer_label", { p_job: job, p_actor: actor(c) });
    return error ? down(c, "clearer photo", error) : answered(c, data);
  });
  /** After the catalogue was put right: whoever fits exactly one car now gets it. */
  app.post(`${PREFIX}/:job/check-again`, async (c: Context) => {
    const denied = guardWrite(c);
    if (denied) return denied;
    const job = c.req.param("job");
    if (!UUID.test(job)) return c.json({ error: REFUSED.missing[0] }, 404);
    const { data, error } = await db().rpc("settle_waiting", { p_job: job });
    return error ? down(c, "check again", error) : answered(c, { ready: Number(data) || 0 });
  });
  app.post(`${PREFIX}/codes/:id/turn-down`, async (c: Context) => {
    const denied = guardWrite(c);
    if (denied) return denied;
    const id = c.req.param("id");
    if (!UUID.test(id)) return c.json({ error: "We couldn't find that code" }, 404);
    const { data, error } = await db().rpc("turn_down_code", { p_code: id, p_actor: actor(c) });
    return error ? down(c, "turn down", error) : c.json({ checked: Number(data) || 0 });
  });
}
