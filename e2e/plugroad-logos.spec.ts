import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, lit, look, person, PLUG_KEY, sql, test, type Person } from "./partnersCheckHelpers";
import { TESTCOPY_API } from "./testcopySlot";

/** Companies' logos from Dominion, and the price signs on a station's page (docs/plans/plug-simpler.md §Logos). */
test.use({ timezoneId: "America/Jamaica", locale: "en-US" });
type Here = { lat: number; lng: number };
const ROOMY = "a7e5ca70-0000-4000-8000-000000000102", STORE = "https://media.roamfleet.co/catalogue/logos/e2e/";
const spot = (): Here => ({ lat: 17.62 + Math.random() * 0.02, lng: -78.5 + Math.random() * 2.4 });
const DRAWN = (tint: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="#fff"/><rect x="40" y="170" width="432" height="172" rx="30" fill="${tint}"/></svg>`;
let places: string[] = [], brands: string[] = []; const asked: string[] = []; let down = false;
test.afterEach(() => { if (places.length) sql(`delete from places.place where id in (${places.map(lit).join(",")})`); if (brands.length) sql(`delete from places.brand where id in (${brands.map(lit).join(",")})`); places = []; brands = []; });
test.beforeEach(async ({ page }) => {
  asked.length = 0; down = false; const ip = `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250)).join(".")}`;
  // The logos live in Roam's store: drawn ones stand in.
  await page.route("https://media.roamfleet.co/**", async (r) => { asked.push(r.request().url()); if (down) await r.abort(); else await r.fulfill({ contentType: "image/svg+xml", body: DRAWN(r.request().url().includes("red") ? "#d4141c" : "#0a7d3c") }); });
  await page.route("**/functions/v1/**", async (r) => {
    const headers = { ...r.request().headers(), "cf-connecting-ip": ip, "x-forwarded-for": ip }; if (!r.request().url().includes("/v1/nearby")) return void await r.continue({ headers }).catch(() => { /* the page has closed */ });
    try { const answer = await r.fetch({ headers }), body = await answer.json(); if (body.rows) body.rows = body.rows.filter((x: { id: string }) => places.includes(x.id)); await r.fulfill({ response: answer, json: body }); } catch { /* the page has closed, or the signal is off */ await r.abort().catch(() => { /* already over */ }); }
  });
});
function company(name: string, file: string | null, types = "{gas_station}") {
  const id = randomUUID(), slug = `e2e-${id.slice(0, 8)}`; brands.push(id); sql(`insert into places.brand (id, slug, name, place_types, logo_url, active) values (${lit(id)}, ${lit(slug)}, ${lit(name)}, ${lit(types)}, ${file ? lit(STORE + file) : "null"}, true)`); return id;
}
function pump(at: Here, north: number, name: string, brand: string | null, prices: Record<string, number> = {}, east = 0) {
  const id = `e2e-${randomUUID()}`; places.push(id); const cards = Object.fromEntries(Object.entries(prices).map(([g, price]) => [g, { price, reports: 2, observed_at: new Date(Date.now() - 86_400_000).toISOString() }]));
  sql(`insert into places.place (id, place_type, name, lat, lng, country, status, parish, brand_id) values (${lit(id)}, 'gas_station', ${lit(name)}, ${at.lat + north / 111_195}, ${at.lng + east / 105_900}, 'JM', 'verified', 'Kingston', ${brand ? lit(brand) : "null"});
    insert into places.public_place (id, name, place_type, lat, lng) select id, name, place_type, lat, lng from places.place where id = ${lit(id)} on conflict (id) do nothing;
    update places.public_place set facility_types = '{fuel_pump}', prices = ${lit(JSON.stringify(cards))}, price_updated_at = now() where id = ${lit(id)}`);
  return id;
}
const stand = async (page: Page, at: Here) => { await page.context().grantPermissions(["geolocation"]); await page.context().setGeolocation({ latitude: at.lat, longitude: at.lng, accuracy: 10 }); };
const btn = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const row = (page: Page, name: string) => page.locator(`[data-live-row=place][data-live-name="${name}"]`);
const go = async (page: Page, path: string) => { await page.goto(`/#${path}`); };
const pin = (page: Page, name: string | RegExp) => page.locator(".leaflet-marker-pane").getByRole("button", { name, includeHidden: true });
const ALL = { e10_87: 212.5, e10_90: 220, diesel: 280.5, ulsd: 291 };
async function driver(): Promise<{ p: Person; car: string }> {
  const p = await person("Dana Driver"), car = randomUUID(); await fetch(`${TESTCOPY_API}/functions/v1/explorer/join`, { method: "POST", headers: { Authorization: `Bearer ${p.session.access_token}`, "Content-Type": "application/json" } });
  sql(`insert into explorer.user_vehicle (id, user_id, catalog_variant_id, year, make, model, plate, starting_odometer, fitness_scanned_at, registration_scanned_at, label_state) values (${lit(car)}, ${lit(p.id)}, ${lit(ROOMY)}, 2020, 'Toyota', 'Roomy', '7421 KP', 47000, now(), now(), 'confirmed')`); return { p, car };
}
async function signedIn(page: Page, who: Person, path: string) { await page.goto("/#/welcome"); await page.evaluate(([k, s]) => localStorage.setItem(k, s), [PLUG_KEY, JSON.stringify(who.session)]); await page.goto("about:blank"); await go(page, path); }

test("look: a station shows its company's logo in the list and on the map, small; one with none keeps the pump", async ({ page }) => {
  const at = spot(), red = company("Red Oil", "red.png"), none = company("Plain Oil", null); await stand(page, at); pump(at, 500, "Red One", red, ALL, 700); pump(at, 500, "Plain One", none, {}, -700); 
  await go(page, "/nearby?show=fuel"); await expect(row(page, "Red One").locator(".rp-tile.logo img")).toBeVisible(); await expect(row(page, "Plain One").locator(".rp-tile.logo")).toHaveCount(0);
  await expect(pin(page, /^Red One/)).toHaveClass(/logo/); await expect(pin(page, /^Plain One/)).not.toHaveClass(/logo/); await expect.poll(() => pin(page, /^Red One/).locator("img").evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0); await look(page, "logo-near");
  expect(asked.length).toBeGreaterThan(0); expect(asked.every((u) => u.includes("/cdn-cgi/image/width=192,"))).toBe(true);
});
test("look: a group of one company has its logo and number; two companies keep the pump", async ({ page }) => {
  const at = spot(), red = company("Red Oil", "red.png"), green = company("Green Oil", "green.png"); await stand(page, at); for (const n of [0, 20]) pump(at, 900 + n, `Red ${n}`, red); pump(at, 900, "Mixed Red", red, {}, 1700); pump(at, 920, "Mixed Green", green, {}, 1700);
  await go(page, "/nearby?show=fuel"); await expect(row(page, "Red 0")).toBeVisible(); const many = page.locator(".rp-pin:has(.rp-pincount)"); await expect(many).toHaveCount(2); await expect(many.and(page.locator(".logo"))).toHaveCount(1); await expect(many.locator(".rp-pincount")).toHaveText(["2", "2"]); await look(page, "logo-groups");
});
test("a logo that can't load: the pump takes its place, in the list and on the map", async ({ page }) => {
  down = true; const at = spot(), red = company("Red Oil", "red-down.png"); await stand(page, at); pump(at, 700, "Red One", red, ALL); await go(page, "/nearby?show=fuel"); await expect(row(page, "Red One")).toBeVisible();
  await expect(page.locator(".rp-tile.logo, .rp-pin.logo")).toHaveCount(0); await expect.poll(() => pin(page, /^Red One/).locator("img").evaluate((i: HTMLImageElement) => [i.naturalWidth > 0, i.src.endsWith(".svg")])).toEqual([true, true]);
});
test("signal back: the logo is on the map again, no restart", async ({ page }) => {
  down = true; const at = spot(), red = company("Red Oil", "red-back.png"); await stand(page, at); pump(at, 700, "Red One", red, ALL); await go(page, "/nearby?show=fuel"); await expect(pin(page, /^Red One/)).not.toHaveClass(/logo/);
  down = false; await pin(page, /^Red One/).click(); await expect(page.locator(".rp-pin.on.logo")).toBeVisible();
});
test("look: a station's page: its logo, and every price sign readable, light and dark", async ({ page }) => {
  const at = spot(), red = company("Red Oil", "red.png"); await stand(page, at); const id = pump(at, 700, "Red One", red, ALL);
  for (const dark of [false, true]) {
    await page.goto("/#/welcome"); await page.evaluate((d) => localStorage.setItem("plug-theme", d ? "dark" : "light"), dark); await page.goto("about:blank"); await go(page, `/places/${id}`);
    const signs = page.getByRole("region", { name: "Fuel prices" }).locator("[data-live-row=price]"); await expect(signs).toHaveCount(4); await expect(page.locator("html")).toHaveClass(dark ? /dark/ : /^(?!.*dark)/); await expect(page.locator(".rp-placehead .rp-tile.logo")).toBeVisible(); await look(page, `logo-place${dark ? "-dark" : ""}`);
    // The name is over the price, on one line each, and nothing is cut off.
    for (const box of await signs.evaluateAll((all) => all.map((s) => { const b = s.querySelector("b")!, p = s.querySelector("strong")!, r = (e: Element) => e.getBoundingClientRect(), lines = (e: Element) => { const g = document.createRange(); g.selectNodeContents(e); return g.getClientRects().length; }; return { over: r(b).bottom <= r(p).top + 1, lines: [lines(b), lines(p)], fits: s.scrollWidth <= s.clientWidth + 1 && s.scrollHeight <= s.clientHeight + 1, tall: r(s).height }; }))) { expect(box).toMatchObject({ over: true, lines: [1, 1], fits: true }); expect(box.tall).toBeGreaterThan(60); }
  }
});
test("look: fuel bought there has the logo in Spending, and in the list to choose from", async ({ page }) => {
  const at = spot(), red = company("Red Oil", "red.png"), { p, car } = await driver(); await stand(page, at); const id = pump(at, 30, "Red One", red, ALL), old = pump(at, 800, "No Company", null);
  for (const [n, s] of [id, old].entries()) sql(`insert into explorer.fuel_log (user_id, vehicle_id, station_id, litres, amount, price_per_litre, grade, odometer, client_id, created_at) values (${lit(p.id)}, ${lit(car)}, ${lit(s)}, 30, 6375, 212.5, 'e10_87', ${47100 + n * 100}, gen_random_uuid()::text, now() - interval '${n + 1} minutes')`);
  await signedIn(page, p, "/garage/spending"); await expect(btn(page, /^Red One/).locator(".rp-tile.logo img")).toBeVisible(); await expect(btn(page, /^No Company/).locator(".rp-tile.logo")).toHaveCount(0); await look(page, "logo-spending");
  await go(page, "/fuel?step=3"); await btn(page, "Change station").click(); await expect(page.getByRole("dialog").getByRole("button", { name: /^Red One/ }).locator(".rp-tile.logo")).toBeVisible(); await look(page, "logo-choose"); await page.getByRole("dialog").getByRole("button", { name: /^Red One/ }).click(); await expect(page.locator(".rp-drive:has-text('Red One') .rp-tile.logo")).toBeVisible();
});
test("look: a car with no picture yet shows its maker's logo; its own picture wins; neither loads: the little car", async ({ page }) => {
  const { p } = await driver(); let picture: string | null = null; const makerLogo = `${STORE}red-maker.png`, pic = page.locator(".rp-carpic");
  await page.route("**/functions/v1/explorer/my-vehicle", async (r) => { const got = await r.fetch(), body = await got.json(); expect(body.vehicle).toHaveProperty("makerLogo"); Object.assign(body.vehicle, { makerLogo, picture: { url: picture, coming: false } }); await r.fulfill({ response: got, json: body }); });
  await signedIn(page, p, "/garage"); await expect(pic).toHaveClass(/logo/); await look(page, "logo-maker"); picture = `${STORE}car.png`; await page.reload(); await expect(pic.locator("img")).toHaveAttribute("src", /width=480/); await expect(pic).not.toHaveClass(/logo|none/);
  down = true; await page.reload(); await expect(pic).toHaveClass(/none/);
});
test("look: adding an ATM: each bank has its logo", async ({ page }) => {
  const name = `Bank ${randomUUID().slice(0, 4)}`; company(name, "green.png", "{atm}"); const at = spot(), p = await person("Dana Driver"); await stand(page, at); await signedIn(page, p, "/add");
  await page.getByRole("radio", { name: "ATM" }).click(); await btn(page, /Next|Continue/).click(); for (let n = 0; n < 3 && !(await page.getByRole("group", { name: /^Which/ }).isVisible()); n++) { await btn(page, /Next|Continue|Yes|here/i).last().click(); await page.waitForTimeout(700); }
  await expect(page.getByRole("group", { name: /^Which/ }).getByRole("button", { name }).locator(".rp-tile.logo img")).toBeVisible(); await look(page, "logo-banks");
});
