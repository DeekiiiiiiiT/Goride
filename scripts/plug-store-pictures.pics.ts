/**
 * Makes docs/store/plug/*.png from the app itself on the local test copy:
 *   pnpm testcopy --slot=a --only=plug --built
 * PLUG_PICS_OUT puts them somewhere else (the company website takes its own).
 *   TESTCOPY_SLOT=a node node_modules/@playwright/test/cli.js test -c scripts/plug-store-pictures.config.ts
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { lit, person, PLUG_KEY, sql, type Person } from "../e2e/partnersCheckHelpers";

const OUT = process.env.PLUG_PICS_OUT || join(__dirname, "../docs/store/plug"); mkdirSync(OUT, { recursive: true });
const HERE = { lat: 17.9912, lng: -76.9563 }, always = Object.fromEntries(["sun", "mon", "tue", "wed", "thu", "fri", "sat"].map((d) => [d, ["00:00", "24:00"]]));
const places: string[] = [], towns: string[] = [], routes: string[] = [];
/** Gas stations and ATMs must have a brand. This one is made up, so no real company is in the pictures. */
const BRAND = randomUUID();
let who: Person, main = "";

/** A sample place, some metres north and east of where the phone is. */
function place(type: string, name: string, north: number, east: number, o: { address?: string; park?: string; has?: string[]; prices?: unknown } = {}) {
  const id = `pics-${randomUUID()}`; places.push(id);
  const details = JSON.stringify({ opening: always, ...(o.park ? { park: o.park } : {}) });
  sql(`insert into places.place (id, place_type, name, lat, lng, country, status, address, attributes, parish, brand_id) values (${lit(id)}, ${lit(type)}, ${lit(name)}, ${HERE.lat + north / 111_195}, ${HERE.lng + east / 105_900}, 'JM', 'verified', ${o.address ? lit(o.address) : "null"}, ${lit(details)}::jsonb, 'St Catherine', ${/^(gas_station|atm)$/.test(type) ? lit(BRAND) : "null"});
    insert into places.public_place (id, name, place_type, lat, lng, address) select id, name, place_type, lat, lng, address from places.place where id = ${lit(id)} on conflict (id) do nothing;
    update places.public_place set facility_types = ${lit(`{${(o.has ?? []).join(",")}}`)}, details = details || ${lit(details)}::jsonb, prices = ${lit(JSON.stringify(o.prices ?? {}))}, price_updated_at = ${o.prices ? "now()" : "null"} where id = ${lit(id)};`);
  return id;
}
function town(name: string, lat: number, lng: number) {
  const id = `JM${randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase()}`; towns.push(id);
  sql(`insert into geo.boundaries (pcode, admin_level, name, slug, center_lat, center_lng) values (${lit(id)}, 3, ${lit(name)}, ${lit(id.toLowerCase())}, ${lat}, ${lng})`); return id;
}
function route(a: string, b: string, fare: number, stand: string, via?: string) {
  const id = randomUUID(); routes.push(id);
  const way = (w: string) => `insert into places.route_way (route_id, way, state, checked_at, published_at) values (${lit(id)}, '${w}', 'published', now(), now()); insert into places.route_fare (route_id, way, amount, currency, checked_on) values (${lit(id)}, '${w}', ${fare}, 'JMD', current_date);`;
  sql(`insert into places.route (id, country, type, town_a, town_b, via) values (${lit(id)}, 'JM', 'route_taxi', ${lit(a)}, ${lit(b)}, ${via ? lit(via) : "null"}); ${way("ab")} ${way("ba")} insert into places.route_stand values (${lit(id)}, 'a', ${lit(stand)});`); return id;
}
test.beforeAll(async () => {
  sql(`insert into places.brand (id, slug, name, place_types) values (${lit(BRAND)}, ${lit(`pics-${BRAND}`)}, 'Town', '{gas_station,atm}')`);
  const home = sql("select pcode from geo.boundaries where admin_level = 3 and name = 'Spanish Town' limit 1") || town("Spanish Town", HERE.lat, HERE.lng);
  const stand = place("taxi_stand", "Old Harbour Stand", 120, 90, { address: "Beside the clock tower", park: "Town Taxi Park", has: ["shelter"] });
  const other = place("taxi_stand", "Portmore Stand", -160, 130, { address: "Across from the market", park: "Town Taxi Park" });
  main = route(home, town("Old Harbour", 17.9414, -77.109), 240, stand);
  route(home, town("Linstead", 18.1368, -77.0317), 270, stand, "Bog Walk"); route(home, town("Greater Portmore", 17.95, -76.88), 180, other); route(home, town("Sligoville", 18.08, -76.9), 240, other);
  place("pharmacy", "Main Street Pharmacy", 210, -60); place("restaurant", "Corner Cook Shop", -90, -140); place("atm", "Bank ATM", 260, 40); place("supermarket", "Town Supermarket", -300, 60);
  place("gas_station", "Town Gas Station", 420, 300, { has: ["fuel_pump", "restroom", "air_water"], prices: { e10_87: 178.4, e10_90: 185.2, diesel: 182.1 } }); place("gas_station", "Bypass Gas Station", -900, 700, { has: ["fuel_pump"], prices: { e10_87: 180.1, e10_90: 187, diesel: 183.5 } });
  place("tyre_shop", "Bypass Tyre Repair", -600, 420, { has: ["air_water"] }); place("mechanic_garage", "Ward's Auto Garage", 700, -350);
  place("hospital", "Town Hospital", 640, 200); place("police_station", "Town Police Station", 380, -260);
  who = await person("Dana Brown");
  const user = lit(who.id), v = lit(randomUUID()), day = (n: number) => lit(new Date(Date.now() + n * 86_400_000).toISOString());
  sql(`insert into explorer.profile (user_id) values (${user}) on conflict do nothing;
    insert into explorer.user_vehicle (id, user_id, catalog_variant_id, year, make, model, plate, chassis, starting_odometer, created_at) values (${v}, ${user}, 'a7e5ca70-0000-4000-8000-000000000102', 2020, 'Toyota', 'Roomy', '1234 AB', 'M900A-0000000', 47000, ${day(-60)});
    insert into explorer.odometer_reading (user_id, vehicle_id, reading, source, recorded_at) values (${user}, ${v}, 47000, 'start', ${day(-60)}), (${user}, ${v}, 48900, 'service', ${day(-1)});
    ${[[-22, 47400, 30, 5352], [-12, 48150, 28, 4995], [-3, 48700, 27, 4817]].map(([d, km, litres, amount]) => { const id = lit(randomUUID()); return `insert into explorer.fuel_log (id, user_id, vehicle_id, litres, amount, price_per_litre, grade, odometer, client_id, created_at) values (${id}, ${user}, ${v}, ${litres}, ${amount}, ${amount / litres}, 'e10_87', ${km}, gen_random_uuid()::text, ${day(d)});`; }).join(" ")}
    insert into explorer.service_log (user_id, vehicle_id, op_code, jobs, odometer, done_on, done_by, shop, cost) values (${user}, ${v}, 'engine_oil', array['engine_oil'], 47200, (now() - interval '50 days')::date, 'shop', 'Ward''s Auto', 9500);
    insert into explorer.reminder (user_id, vehicle_id, kind, due_on) values (${user}, ${v}, 'fitness', (now() + interval '140 days')::date), (${user}, ${v}, 'registration', (now() + interval '95 days')::date);`);
});
test.afterAll(() => {
  if (routes.length) sql(`delete from places.route where id in (${routes.map(lit).join(",")})`);
  if (places.length) sql(`delete from places.place where id in (${places.map(lit).join(",")})`);
  sql(`delete from places.brand where id = ${lit(BRAND)}`);
  if (towns.length) sql(`delete from geo.boundaries where pcode in (${towns.map(lit).join(",")})`);
  if (who) sql(`delete from auth.users where id = ${lit(who.id)}`);
});
/** Only the samples: the test copy's own made-up places stay out of the pictures. */
async function ready(page: Page) {
  await page.context().grantPermissions(["geolocation"]); await page.context().setGeolocation({ latitude: HERE.lat, longitude: HERE.lng, accuracy: 8 });
  const ip = `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  await page.route("**/functions/v1/**", async (r) => {
    const headers = { ...r.request().headers(), "cf-connecting-ip": ip, "x-forwarded-for": ip }, url = r.request().url();
    // The test copy's own made-up part gets a real part's name.
    if (/\/my-vehicle/.test(url)) { const answer = await r.fetch({ headers }); return void await r.fulfill({ response: answer, body: (await answer.text()).replace(/Fx MM Part/g, "Oil filter") }); }
    if (!/\/(nearby|help)\?/.test(url)) return void await r.continue({ headers }).catch(() => undefined);
    const answer = await r.fetch({ headers }), body = await answer.json(), ours = (x: { id: string }) => places.includes(x.id);
    if (body.rows) body.rows = body.rows.filter(ours); for (const k in body.help) body.help[k] = body.help[k].filter(ours);
    await r.fulfill({ response: answer, json: body });
  });
  await page.goto("/#/welcome"); await page.evaluate(([k, s, home]) => { localStorage.setItem(k, s); localStorage.setItem("plug-mine-home", home); }, [PLUG_KEY, JSON.stringify(who.session), JSON.stringify({ started: "foot", ids: ["taxi", "food", "atm", "pharmacy", "fuel"], trip: true, car: true, changed: true, at: Date.now() - 1000 })]); await page.goto("about:blank");
}
async function shot(page: Page, name: string) {
  await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0); await page.evaluate(() => {
    // The orange "test copy" bar and the room it takes.
    const bar = [...document.querySelectorAll<HTMLElement>("div[role=status]")].find((e) => /TEST COPY/.test(e.textContent || "")); delete document.documentElement.dataset.testcopy; if (!bar) return;
    const room = bar.nextElementSibling as HTMLElement | null; bar.style.display = "none"; if (room) room.style.display = "none";
  });
  await page.waitForLoadState("networkidle").catch(() => undefined); await page.waitForTimeout(900); await page.screenshot({ path: join(OUT, `${name}.png`) });
}
const btn = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });

test.describe("phone", () => {
  // Play takes nothing longer than twice its width.
  test.use({ viewport: { width: 393, height: 780 }, isMobile: true, deviceScaleFactor: 2.75 });
  test("phone pictures", async ({ page }) => {
    await ready(page); await page.goto("/#/go"); await expect(page.locator("[data-live-row=route]").first()).toBeVisible(); await shot(page, "phone-1");
    await page.goto(`/#/routes/${main}.ab`); await expect(page.getByRole("link", { name: "Walk to the stand" })).toBeVisible(); await shot(page, "phone-2");
    await page.goto("/#/nearby"); await expect(page.locator("[data-live-row=place]").first()).toBeVisible(); await shot(page, "phone-3");
    await page.goto("/#/home"); await expect(btn(page, "Taxi").first()).toBeVisible(); await shot(page, "phone-4");
    await page.goto("/#/garage"); await expect(page.getByRole("heading", { name: /Toyota Roomy/ })).toBeVisible(); await shot(page, "phone-5");
    await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Help" }).click(); await shot(page, "phone-6");
  });
});
test.describe("tablet", () => {
  test.use({ viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2 });
  test("tablet pictures", async ({ page }) => {
    await ready(page); await page.goto(`/#/routes/${main}.ab`); await expect(page.getByRole("link", { name: "Walk to the stand" })).toBeVisible(); await shot(page, "tablet-1");
    await page.goto("/#/nearby"); await expect(page.locator("[data-live-row=place]").first()).toBeVisible(); await shot(page, "tablet-2");
  });
});
test("icon and banner", async ({ page }) => {
  const src = `data:image/png;base64,${readFileSync(join(__dirname, "../apps/plug/public/icons/icon-512.png")).toString("base64")}`;
  await page.goto("/"); await page.evaluate(() => document.fonts.ready); const font = await page.locator("h1").first().evaluate((e) => getComputedStyle(e).fontFamily);
  await page.setViewportSize({ width: 512, height: 512 }); await page.evaluate((s) => { document.body.innerHTML = `<img src="${s}" width="512" height="512" style="position:fixed;inset:0;z-index:99999">`; }, src); await page.waitForTimeout(200); await page.screenshot({ path: join(OUT, "icon-512.png") });
  await page.setViewportSize({ width: 1024, height: 500 });
  await page.evaluate(([s, f]) => { document.body.innerHTML = `<div style="position:fixed;inset:0;z-index:99999;display:flex;align-items:center;gap:56px;padding:0 84px;box-sizing:border-box;background:radial-gradient(800px 520px at 12% 20%,#2f7bff,#1456f0 45%,#0b2f8f 100%);color:#fff;font-family:${f.replace(/"/g, "'")}"><img src="${s}" width="260" height="260" style="border-radius:58px;box-shadow:0 24px 60px rgba(4,16,60,.45)"><div><div style="font-size:82px;font-weight:700;line-height:1;margin-bottom:22px">Roam Plug</div><div style="font-size:33px;line-height:1.3;opacity:.94">Taxi stands, usual fares<br>and places near you</div></div></div>`; }, [src, font]);
  await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(400); await page.screenshot({ path: join(OUT, "banner-1024x500.png") });
});
