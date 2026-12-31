import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, lit, person, PLUG_KEY, roamPerson, sql, store, type Person, type Store } from "./partnersCheckHelpers";
import { TESTCOPY_API } from "./testcopySlot";

/** A made-up mechanic on the map and somebody with a car, for the mechanics scenarios (docs/plans/plug-mechanics.md §12). */
export type Service = { mode?: "set" | "look"; car?: number | null; suv?: number | null; pickup?: number | null; parts?: "included" | "bring" | "none"; note?: string };
export type Garage = Store & { title: string; lat: number; lng: number; place: string };
export const ALL_DAY = Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, ["00:00", "23:59"]]));
let roam: Promise<string> | null = null;
/** Off the coast, a few kilometres from every other check's. */
export const somewhere = () => ({ lat: 17.62 + Math.random() * 0.02, lng: -78.5 + Math.random() * 2.4 });
export async function garage(o: { services?: Record<string, Service>; orders?: boolean; problems?: boolean; fee?: number; feeOff?: boolean; anHour?: number; hours?: Record<string, unknown>; at?: { lat: number; lng: number }; sections?: ("auto_parts" | "mechanics")[]; title?: string; whatsapp?: boolean } = {}): Promise<Garage> {
  const title = o.title ?? `Garage ${randomUUID().slice(0, 5)}`, s = await store("approved", title, o.sections ?? ["mechanics"]), at = o.at ?? somewhere(), id = lit(s.shop), photo = randomUUID(), key = `partner-parts/${s.id}/${photo}`; roam ??= roamPerson("platform_owner").then((p) => p.id);
  const services = o.services ?? { oil_filter: { car: 8000, suv: 9000, pickup: 12000, parts: "included", note: "4 litres, 5W-30" } }, n = (v?: number | null) => (v == null ? "null" : String(v));
  sql(`update partners.location set name = ${lit(title)}, address = '5 Garage Road', phone = '876-555-0101', whatsapp = ${o.whatsapp ? "'876-555-0102'" : "null"}, lat = ${at.lat}, lng = ${at.lng}, on_plug = true, hours = ${lit(JSON.stringify(o.hours ?? ALL_DAY))}, orders_on = ${o.orders ?? true}, orders_since = now(), takes_problems = ${o.problems ?? false}, check_fee_jmd = ${o.problems ? n(o.fee ?? 2000) : "null"}, fee_off_if_fixed = ${o.feeOff ?? false}, cars_an_hour = ${o.anHour ?? 2} where id = ${id};
    insert into partners.photo (id, business_id, big_key, small_key, width, height, bytes, request_key, request_print, created_by, stored_at, plug_answer, plug_answered_at) values (${lit(photo)}, ${lit(s.id)}, ${lit(`${key}.jpg`)}, ${lit(`${key}-s.jpg`)}, 9, 9, 9, ${lit(`k-${photo}`)}, 'x', ${lit(s.owner.id)}, now(), 'yes', now()); insert into partners.shop_photo (location_id, business_id, photo_id) values (${id}, ${lit(s.id)}, ${lit(photo)});
    ${Object.entries(services).map(([code, v]) => `insert into partners.shop_service (location_id, business_id, service, is_on, mode, car_jmd, suv_jmd, pickup_jmd, parts, note, updated_by) values (${id}, ${lit(s.id)}, ${lit(code)}, true, ${lit(v.mode ?? "set")}, ${n(v.car)}, ${n(v.suv)}, ${n(v.pickup)}, ${(v.mode ?? "set") === "set" ? lit(v.parts ?? "none") : "null"}, ${v.note ? lit(v.note) : "null"}, ${lit(s.owner.id)});`).join("\n")}
    select partners.admin_check_shop(${lit(await roam)}, l.id, 'ok', null, partners.plug_print(l), null, ${lit(`k-${randomUUID()}`)}) from partners.location l where l.id = ${id}`);
  return { ...s, title, ...at, place: sql(`select place_id from partners.location where id = ${id}`) };
}
/** Off every list again, so one check never fills another's. */
export const putAway = (all: { shop: string }[]) => { if (all.length) sql(`update partners.location set orders_on = false where id in (${all.map((s) => lit(s.shop)).join(",")})`); };

export async function explorer(p: Person, method: string, path: string, body?: unknown) {
  const r = await fetch(`${TESTCOPY_API}/functions/v1/explorer${path}`, { method, headers: { Authorization: `Bearer ${p.session.access_token}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() as any };
}
const ROOMY = "a7e5ca70-0000-4000-8000-000000000102";
/** Somebody using Roam Plug, with a car unless told not to. `late`: its oil change is long overdue. */
export async function driver(o: { car?: boolean; late?: boolean; name?: string } = {}) {
  const p = await person(o.name ?? "Dana Test"); expect((await explorer(p, "POST", "/join")).status).toBe(200); if (o.car === false) return { p, car: null };
  const car = randomUUID(), day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
  sql(`insert into explorer.user_vehicle (id, user_id, catalog_variant_id, year, make, model, plate, chassis, starting_odometer, fitness_scanned_at, registration_scanned_at, created_at) values (${lit(car)}, ${lit(p.id)}, ${lit(ROOMY)}, 2020, 'Toyota', 'Roomy', '7421 KP', 'M900A-0612345', 47000, now(), now(), ${lit(day(60))});
    insert into explorer.odometer_reading (user_id, vehicle_id, reading, source, recorded_at) values (${lit(p.id)}, ${lit(car)}, 47000, 'start', ${lit(day(60))});
    ${o.late ? `insert into explorer.service_log (user_id, vehicle_id, op_code, jobs, odometer, done_on, done_by) values (${lit(p.id)}, ${lit(car)}, 'oil', array['oil'], 20000, ${lit(day(900).slice(0, 10))}, 'me');` : ""}`);
  return { p, car };
}
export async function signedIn(page: Page, who: Person, path: string) {
  await page.goto("/#/welcome"); await page.evaluate(([k, s]) => { localStorage.setItem(k, s); }, [PLUG_KEY, JSON.stringify(who.session)]); await page.goto("about:blank"); await page.goto(`/#${path}`);
}
export const stand = async (page: Page, at: { lat: number; lng: number }) => { await page.context().grantPermissions(["geolocation"]); await page.context().setGeolocation({ latitude: at.lat + 0.001, longitude: at.lng, accuracy: 10 }); };
export const go = async (page: Page, path: string) => { await page.goto(`/#${path}`); };
export const title = (page: Page, text: string) => expect(page.getByRole("heading", { level: 1 })).toHaveText(text);
export const said = (page: Page, text: string | RegExp) => expect(page.locator(".rp-toast").filter({ hasText: text })).toBeVisible();
/** A page that closed before the answer came has nothing left to change. */
export const ownIp = async (page: Page) => { const ip = `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250)).join(".")}`; await page.route("**/functions/v1/**", (r) => r.continue({ headers: { ...r.request().headers(), "cf-connecting-ip": ip, "x-forwarded-for": ip } }).catch(() => undefined)); };
