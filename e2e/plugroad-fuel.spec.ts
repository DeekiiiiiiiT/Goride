import { randomUUID } from "node:crypto";
import type { BrowserContext, Page } from "@playwright/test";
import { expect, lit, look, person, PLUG_KEY, sql, test, type Person } from "./partnersCheckHelpers";
import { TESTCOPY_API } from "./testcopySlot";

/** Roam Plug: Roam names the station of a fill only when it's sure, and asks nobody (docs/plans/plug-fuel-station.md; the numbers are its scenarios). */
test.use({ timezoneId: "America/Jamaica", locale: "en-US" });
test.setTimeout(75_000);
let places: string[] = [];
test.afterEach(() => { if (places.length) { const ids = places.map(lit).join(","); sql(`delete from places.plug_price_report where place_id in (${ids}); delete from places.place where id in (${ids})`); } places = []; });
test.beforeEach(async ({ page }) => {
  const ip = `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250)).join(".")}`;
  await page.route("**/functions/v1/**", async (r) => { await r.continue({ headers: { ...r.request().headers(), "cf-connecting-ip": ip, "x-forwarded-for": ip } }).catch(() => undefined); });
});
const one = (q: string) => sql(q);
const btn = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
type Spot = { lat: number; lng: number };
/** Its own corner of the sea, so no other test's station is near. */
const spot = (): Spot => ({ lat: 17.6203 + Math.floor(Math.random() * 360) * 0.001, lng: -78.4497 + Math.floor(Math.random() * 1500) * 0.001 });
function station(here: Spot, east: number, name: string, pin = "confirmed") {
  const id = `e2e-${randomUUID()}`; places.push(id);
  sql(`insert into places.place (id, place_type, name, lat, lng, country, status, pin_state, parish) values (${lit(id)}, 'gas_station', ${lit(name)}, ${here.lat}, ${here.lng + east / 105_900}, 'JM', 'verified', ${lit(pin)}, 'Kingston');
    insert into places.public_place (id, name, place_type, lat, lng) select id, name, place_type, lat, lng from places.place where id = ${lit(id)} on conflict (id) do nothing;`);
  return id;
}
async function api(p: Person, method: string, path: string, body?: unknown) {
  const r = await fetch(`${TESTCOPY_API}/functions/v1/explorer${path}`, { method, headers: { Authorization: `Bearer ${p.session.access_token}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() as any };
}
async function driver() {
  const p = await person("Dana Fuel"), car = randomUUID(); expect((await api(p, "POST", "/join")).status).toBe(200);
  sql(`insert into explorer.user_vehicle (id, user_id, year, make, model, starting_odometer, fitness_scanned_at, registration_scanned_at, created_at) values (${lit(car)}, ${lit(p.id)}, 2020, 'Toyota', 'Roomy', 47000, now(), now(), now() - interval '60 days');
    insert into explorer.odometer_reading (user_id, vehicle_id, reading, source, recorded_at) values (${lit(p.id)}, ${lit(car)}, 47000, 'start', now() - interval '60 days');`);
  return { p, car };
}
async function signedIn(page: Page, who: Person, path: string) {
  await page.goto("/#/welcome"); await page.evaluate(([k, s]) => { localStorage.setItem(k, s); }, [PLUG_KEY, JSON.stringify(who.session)]); await page.goto("about:blank"); await page.goto(`/#${path}`);
}
/** A real phone gives a new reading each time, half a metre or so off the last. The fake one repeats itself. */
async function stand(context: BrowserContext, here: Spot) {
  await context.grantPermissions(["geolocation"]); let n = 0;
  const step = () => context.setGeolocation({ latitude: here.lat + (n++ % 3) * 0.000005, longitude: here.lng, accuracy: 8 }).catch(() => undefined);
  await step(); const t = setInterval(step, 700); return () => clearInterval(t);
}
/** Past both photos. With no signal the app goes straight there by itself. */
async function toCheck(page: Page) { for (const n of [1, 2]) { if (!(await page.evaluate(() => navigator.onLine))) break; await expect(page.locator(`[data-plug-screen="log-fuel-${n}"]`)).toBeVisible(); await btn(page, "Type it instead").click(); } await expect(page.getByRole("textbox", { name: "Odometer" })).toBeVisible(); }
async function toNumbers(page: Page, km = "47400") {
  await btn(page, "Log fuel").click(); await toCheck(page); await page.getByRole("textbox", { name: "Odometer" }).fill(km);
  await page.getByLabel("You paid").fill("5000"); await page.getByLabel("Litres").fill("28"); await page.getByRole("radio", { name: "87", exact: true }).click();
}
const save = async (page: Page) => { await btn(page, "Save").click(); await expect(btn(page, "Done")).toBeVisible(); };
/** What the server kept: station, who said it, why not, readings, price reports. */
const kept = (car: string) => one(`select concat_ws('/', coalesce(f.station_id, 'none'), coalesce(f.station_from, '-'), coalesce(g.why, 'sure'), coalesce(jsonb_array_length(g.readings->'readings') >= 5, false), (select count(*) from places.plug_price_report r where r.fuel_log_id = f.id)) from explorer.fuel_log f left join explorer.fuel_gps g on g.fuel_log_id = f.id where f.vehicle_id = ${lit(car)}`);

test("look: 1. parked at a checked station: nobody is asked, Roam names it, and the price is sent for checking", async ({ page, context }) => {
  const { p, car } = await driver(), here = spot(), id = station(here, 12, "Sure Gas"); const leave = await stand(context, here);
  await signedIn(page, p, "/garage"); await toNumbers(page); await expect(page.getByText("Added when we're sure")).toBeVisible(); await expect(page.getByText(/Where did you fill up|Choose where/)).toHaveCount(0); await look(page, "pf-numbers");
  await page.waitForTimeout(9_000); await save(page); leave(); await expect(page.getByText("Sure Gas")).toBeVisible(); await look(page, "pf-saved");
  expect(kept(car)).toBe(`${id}/roam/sure/t/1`); await btn(page, "Done").click(); await page.goto("/#/garage/history"); await expect(page.getByText("Sure Gas").first()).toBeVisible();
});
test("2. a station whose pin nobody checked: saved, blank, no price", async ({ page, context }) => {
  const { p, car } = await driver(), here = spot(); station(here, 12, "Unchecked Gas", "unchecked"); const leave = await stand(context, here);
  await signedIn(page, p, "/garage"); await toNumbers(page); await page.waitForTimeout(9_000); await save(page); leave(); await expect(page.getByText("Unchecked Gas")).toHaveCount(0); expect(kept(car)).toBe("none/-/pin_unchecked/t/0");
});
test("5. location off: saved, blank", async ({ page }) => {
  const { p, car } = await driver(); await signedIn(page, p, "/garage"); await toNumbers(page); await save(page); expect(kept(car)).toMatch(/^none\/-\/no_reading\/f\/0$/);
});
test("7. they pick another station: it's on their log, and no price is sent", async ({ page, context }) => {
  const { p, car } = await driver(), here = spot(); station(here, 12, "Sure Gas"); const other = station(here, 900, "Other Gas"); const leave = await stand(context, here);
  await signedIn(page, p, "/garage"); await toNumbers(page); await btn(page, "Change station").click(); await page.getByRole("dialog").getByRole("button", { name: /Other Gas/ }).click(); await page.waitForTimeout(9_000); await save(page); leave();
  await expect(page.getByText("Other Gas")).toBeVisible(); expect(kept(car)).toBe(`${other}/person/sure/t/0`);
});
test("12. no signal: the readings wait with the fill and are judged when it's sent, once", async ({ page, context }) => {
  const { p, car } = await driver(), here = spot(), id = station(here, 12, "Sure Gas"); const leave = await stand(context, here);
  await signedIn(page, p, "/garage"); await expect(btn(page, "Log fuel")).toBeVisible(); await context.setOffline(true); await toNumbers(page); await page.waitForTimeout(9_000); await btn(page, "Save").click(); await expect(page.getByText("No signal. It will send by itself")).toBeVisible(); leave();
  await context.setOffline(false); await expect.poll(() => kept(car), { timeout: 20_000 }).toBe(`${id}/roam/sure/t/1`); await page.waitForTimeout(1_000); expect(one(`select count(*) from explorer.fuel_log where vehicle_id = ${lit(car)}`)).toBe("1");
});

/* ---------- The server alone: what a phone, an old app or a cheat could send ---------- */
const log = (here: Spot, more = {}) => { const t = Date.now() - 20_000; return { photos: { pump: { opened: t, taken: t + 18_000 } }, readings: Array.from({ length: 10 }, (_, i) => ({ lat: here.lat + (i % 3) * 0.000005, lng: here.lng, accuracy: 6, speed: 0, atMs: t + i * 1500, fixAt: new Date(t + i * 1500).toISOString(), ...more })) }; };
const fill = (car: string, more = {}, km = 47_400) => ({ vehicleId: car, clientId: randomUUID(), odometer: km, amount: 5000, litres: 28, grade: "e10_87", filledAt: new Date().toISOString(), ...more });
async function sends(more: (here: Spot, ids: { sure: string }) => Record<string, unknown>, second?: number) {
  const { p, car } = await driver(), here = spot(), sure = station(here, 12, "Sure Gas"); if (second) station(here, second, "Next Door Gas");
  const r = await api(p, "POST", "/fuel-logs", fill(car, more(here, { sure }))); expect(r.status, JSON.stringify(r.body)).toBe(200); return { p, car, here, sure, r };
}
test("3, 4. two stations close together, or none near: blank, and no station is made", async () => {
  expect(kept((await sends((h) => ({ gpsLog: log(h) }), 34)).car)).toBe("none/-/close_rival/t/0");
  const { p, car } = await driver(), before = one("select count(*) from places.place where status = 'learnt'"); expect((await api(p, "POST", "/fuel-logs", fill(car, { gpsLog: log(spot()), stationName: "Made up", brand: "Texaco" }))).status).toBe(200);
  expect(kept(car)).toBe("none/-/no_station/t/0"); expect(one("select count(*) from places.place where status = 'learnt'")).toBe(before);
});
test("6. an older app's single spot: saved, blank, no price; a picked one is only a note", async () => {
  expect(kept((await sends((h) => ({ lat: h.lat, lng: h.lng, accuracyM: 5 }))).car)).toBe("none/-/sure/f/0");
  const s = await sends((h, { sure }) => ({ lat: h.lat, lng: h.lng, accuracyM: 5, stationId: sure })); expect(kept(s.car)).toBe(`${s.sure}/person/sure/f/0`);
});
test("8, 9, 10. the same station picked; it's not listed; a made-up location", async () => {
  const same = await sends((h, { sure }) => ({ gpsLog: log(h), stationId: sure })); expect(kept(same.car)).toBe(`${same.sure}/roam/sure/t/1`); expect(same.r.body.priceStatus).not.toBe("published");
  expect(kept((await sends((h) => ({ gpsLog: log(h), stationNone: true }))).car)).toBe("none/-/sure/t/0");
  expect(kept((await sends((h) => ({ gpsLog: log(h, { mock: true }) }))).car)).toBe("none/-/mock/t/0");
});
test("8b. they pick a shop with a pump, or a place that has since gone: never swapped for the station nearby", async () => {
  const shop = await sends((h) => { const id = station(h, 900, "Pump Mart"); sql(`update places.place set place_type = 'supermarket' where id = ${lit(id)}; update places.public_place set place_type = 'supermarket', facility_types = '{fuel_pump}' where id = ${lit(id)}`); return { gpsLog: log(h), stationId: id }; });
  expect(kept(shop.car)).toMatch(/^e2e-.*\/person\/sure\/t\/0$/); expect(kept(shop.car)).not.toContain(shop.sure);
  expect(kept((await sends((h) => ({ gpsLog: log(h), stationId: "gone-station" }))).car)).toBe("none/-/sure/t/0");
});
test("11, 13. too far from the last fill to be true is still saved; the same fill twice is one", async () => {
  const { p, car, here } = await sends((h) => ({ gpsLog: log(h) })); const far = { lat: here.lat + 0.9, lng: here.lng }; station(far, 12, "Far Gas");
  const again = fill(car, { gpsLog: log(far) }, 47_500); expect((await api(p, "POST", "/fuel-logs", again)).status).toBe(200); expect((await api(p, "POST", "/fuel-logs", again)).body.again).toBe(true);
  expect(one(`select coalesce(f.station_id, 'none') || '/' || g.why || '/' || (select count(*) from explorer.fuel_log x where x.vehicle_id = f.vehicle_id) from explorer.fuel_log f join explorer.fuel_gps g on g.fuel_log_id = f.id where f.vehicle_id = ${lit(car)} and f.odometer = 47500`)).toBe("none/too_far/2");
});
test("21. Download my data has their own readings, and nobody else's", async () => {
  const a = await sends((h) => ({ gpsLog: log(h) })), b = await driver();
  expect((await api(a.p, "GET", "/me/export")).body.fuel_gps).toHaveLength(1); expect((await api(b.p, "GET", "/me/export")).body.fuel_gps).toHaveLength(0);
});
