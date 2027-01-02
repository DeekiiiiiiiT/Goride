import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, lit, look, person, PLUG_KEY, sql, test, type Person } from "./partnersCheckHelpers";
import { TESTCOPY_API } from "./testcopySlot";

/** Gas stations near you: how far, every fuel's price, theirs on the map, and keeping up while they drive (docs/plans/plug-fuel-near.md). */
test.use({ timezoneId: "America/Jamaica", locale: "en-US" });
type Here = { lat: number; lng: number };
const ROOMY = "a7e5ca70-0000-4000-8000-000000000102";
/** Each test looks from its own spot off the coast. */
const spot = (): Here => ({ lat: 17.62 + Math.random() * 0.02, lng: -78.5 + Math.random() * 2.4 });
const BOOK = "E2E fuel book: ";
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
let mine: string[] = []; const asks: string[] = [];
test.afterEach(() => { if (mine.length) sql(`delete from places.place where id in (${mine.map(lit).join(",")})`); mine = []; });
test.beforeEach(async ({ page }) => {
  const ip = `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250)).join(".")}`; asks.length = 0;
  await page.route("**/functions/v1/**", async (r) => {
    const url = r.request().url(), headers = { ...r.request().headers(), "cf-connecting-ip": ip, "x-forwarded-for": ip }; asks.push(url);
    if (!url.includes("/v1/nearby")) return void await r.continue({ headers }).catch(() => undefined);
    // Other tests put places down at the same time: this one sees its own.
    try { const answer = await r.fetch({ headers }), body = await answer.json(); if (body.rows) body.rows = body.rows.filter((x: { id: string }) => mine.includes(x.id)); await r.fulfill({ response: answer, json: body }); } catch { await r.abort().catch(() => undefined); }
  });
});
function pump(at: Here, north: number, name: string, prices: Record<string, [number, number]> = {}, o: { east?: number; type?: string } = {}) {
  const id = `e2e-${randomUUID()}`; mine.push(id); const cards = Object.fromEntries(Object.entries(prices).map(([g, [price, days]]) => [g, { price, reports: 2, observed_at: daysAgo(days) }]));
  sql(`insert into places.place (id, place_type, name, lat, lng, country, status, parish) values (${lit(id)}, ${lit(o.type || "gas_station")}, ${lit(name)}, ${at.lat + north / 111_195}, ${at.lng + (o.east || 0) / 105_900}, 'JM', 'verified', 'Kingston');
    insert into places.public_place (id, name, place_type, lat, lng) select id, name, place_type, lat, lng from places.place where id = ${lit(id)} on conflict (id) do nothing;
    update places.public_place set facility_types = ${o.type ? "'{}'" : "'{fuel_pump}'"}, prices = ${lit(JSON.stringify(cards))}, price_updated_at = now() where id = ${lit(id)}`);
  return id;
}
const stand = async (page: Page, at: Here, north = 0) => { await page.context().grantPermissions(["geolocation"]); await page.context().setGeolocation({ latitude: at.lat + north / 111_195, longitude: at.lng, accuracy: 10 }); };
const btn = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const rows = (page: Page) => page.locator("[data-live-row=place]").evaluateAll((els) => els.map((e) => e.getAttribute("data-live-name")));
const row = (page: Page, name: string) => page.locator(`[data-live-row=place][data-live-name="${name}"]`);
const listed = (page: Page, names: string[]) => expect.poll(() => rows(page), { timeout: 12_000 }).toEqual(names);
const go = async (page: Page, path: string) => { await page.goto(`/#${path}`); };
const fuel = (page: Page, far = "") => go(page, `/nearby?show=fuel${far}`);
const nearby = () => asks.filter((a) => a.includes("/v1/nearby"));
async function driver(label: string, fuelWords = "Regular unleaded"): Promise<Person> {
  const p = await person("Dana Driver"); await fetch(`${TESTCOPY_API}/functions/v1/explorer/join`, { method: "POST", headers: { Authorization: `Bearer ${p.session.access_token}`, "Content-Type": "application/json" } });
  sql(`insert into explorer.user_vehicle (id, user_id, catalog_variant_id, year, make, model, plate, starting_odometer, fitness_scanned_at, registration_scanned_at, label_state) values (gen_random_uuid(), ${lit(p.id)}, ${lit(ROOMY)}, 2020, 'Toyota', 'Roomy', '7421 KP', 47000, now(), now(), ${lit(label)})`);
  // What its maker's manual prints.
  sql(`delete from public.maintenance_manual where title = ${lit(BOOK + fuelWords)}; with m as (insert into public.maintenance_manual (platform_id, market, title, file_key, file_sha256, page_count, page_from, page_to, pages) select id, 'JP', ${lit(BOOK + fuelWords)}, 'e2e/x.pdf', md5(random()::text) || md5(random()::text), 1, 1, 1, '{1}' from public.vehicle_platform limit 1 returning id) insert into public.maintenance_manual_spec_row (manual_id, evidence_page, kind, key, value, version_ids, status) select id, 1, 'fuel', 'fuel_grade', ${lit(JSON.stringify({ value: fuelWords }))}, array[${lit(ROOMY)}::uuid], 'active' from m`);
  return p;
}
async function signedIn(page: Page, who: Person, path: string) { await page.goto("/#/welcome"); await page.evaluate(([k, s]) => localStorage.setItem(k, s), [PLUG_KEY, JSON.stringify(who.session)]); await page.goto("about:blank"); await go(page, path); }
const pins = (page: Page) => page.locator(".rp-pin"), tags = (page: Page) => page.locator(".rp-pinprice");

const fars = (page: Page) => page.getByRole("group", { name: "How far" }), far = (page: Page, km: number) => fars(page).getByRole("button", { name: `${km} km`, exact: true });
test("look: distance buttons: starts at 4 km, 2, 6 and 10 to choose, and never asks the server again for it", async ({ page }) => {
  const at = spot(); await stand(page, at); pump(at, 900, "One"); pump(at, 3200, "Three"); pump(at, 5200, "Five"); pump(at, 9000, "Nine"); pump(at, 12_000, "Twelve");
  await fuel(page); await listed(page, ["One", "Three"]); const asked = nearby().length; await expect(fars(page).getByRole("button")).toHaveText(["2 km", "4 km", "6 km", "10 km"]); await expect(far(page, 4)).toHaveAttribute("aria-pressed", "true"); await look(page, "fn-far");
  await far(page, 6).click(); await listed(page, ["One", "Three", "Five"]); await far(page, 10).click(); await listed(page, ["One", "Three", "Five", "Nine"]); await expect(far(page, 10)).toHaveAttribute("aria-pressed", "true"); await expect.poll(() => pinsInView(page)).toBe(true); await look(page, "fn-far-10");
  await far(page, 2).click(); await listed(page, ["One"]); await page.reload(); await listed(page, ["One"]); expect(nearby().length).toBeLessThanOrEqual(asked + 2); expect(new Set(nearby()).size).toBe(1);
  // No second set of them in the filter, and nothing to pick a place with.
  await btn(page, /^More/).click(); await expect(page.getByRole("dialog", { name: "What are you looking for?" })).toBeVisible(); await expect(page.getByRole("dialog").getByText(/km|How far/)).toHaveCount(0);
});
test("every kind of place keeps to the distance, and the distance stays with another kind", async ({ page }) => {
  const at = spot(); await stand(page, at); pump(at, 1000, "Pharm", {}, { type: "pharmacy" }); pump(at, 7000, "Pharm far", {}, { type: "pharmacy" }); pump(at, 8000, "Fuel far");
  await go(page, "/nearby"); await listed(page, ["Pharm"]); await far(page, 10).click(); await listed(page, ["Pharm", "Pharm far", "Fuel far"]); await go(page, "/nearby?show=pharmacy&far=10000"); await listed(page, ["Pharm", "Pharm far"]); await go(page, "/nearby?show=fuel"); await expect(page.getByText("None within 4 km. The nearest:")).toBeVisible(); await listed(page, ["Fuel far"]);
});
test("mechanics and parts stores: no picture to pick them by, and only Roam's partners are ever shown", async ({ page }) => {
  const at = spot(), w = `Wre${randomUUID().slice(0, 4)}`; await stand(page, at); pump(at, 300, `${w} Garage`, {}, { type: "mechanic_garage" }); pump(at, 400, `${w} Parts`, {}, { type: "parts_store" }); pump(at, 500, `${w} Tyres`, {}, { type: "tyre_shop" }); pump(at, 600, `${w} Chemist`, {}, { type: "pharmacy" });
  await go(page, "/nearby"); await listed(page, [`${w} Chemist`]); await btn(page, /^More/).click(); const sheet = page.getByRole("dialog"); await expect(sheet.getByRole("button", { name: "Air", exact: true })).toBeVisible(); await expect(sheet.getByRole("button", { name: /Mechanic|Parts/ })).toHaveCount(0); await btn(page, "Close").click();
  for (const kind of ["mechanic", "parts"]) { await go(page, `/nearby?show=${kind}`); await expect(page.getByText("Nothing close by right now")).toBeVisible(); await listed(page, []); }
  await go(page, "/search"); await expect(btn(page, "Beach")).toBeVisible(); await expect(page.getByRole("button", { name: /^(Mechanic|Parts store)$/ })).toHaveCount(0); await page.getByRole("textbox", { name: "Search" }).fill(w); await expect(row(page, `${w} Chemist`)).toBeVisible(); expect(await rows(page)).toEqual([`${w} Chemist`]);
  await go(page, "/add"); await expect(page.getByRole("radio", { name: "ATM" })).toBeVisible(); await expect(page.getByRole("radio", { name: "Mechanic" })).toHaveCount(0);
});
/** Every pin and group is in the part of the map that shows: not under the list, the round buttons or the edge. */
const pinsInView = (page: Page, only = "") => page.evaluate((only) => {
  const box = (e: Element) => e.getBoundingClientRect(), map = box(document.querySelector(".rp-map")!), list = box(document.querySelector(".rp-panel")!), side = [...document.querySelectorAll(".rp-over button")].map(box), marks = [...document.querySelectorAll(".leaflet-marker-icon")].filter((e) => !e.querySelector(".rp-me") && (!only || e.querySelector("button")?.getAttribute("aria-label")?.startsWith(only))).map((e) => box(e.firstElementChild || e));
  return marks.length > 0 && marks.every((m) => m.left >= map.left && m.right <= map.right && m.top >= map.top && m.bottom <= list.top + 1 && side.every((b) => m.right <= b.left || m.left >= b.right || m.bottom <= b.top || m.top >= b.bottom));
}, only);
for (const [name, two] of [["side by side", [[1500, 0], [1500, 140]]], ["one above the other", [[1400, 0], [1560, 0]]], ["three of them", [[1400, 0], [1500, 150], [1620, -60]]]] as const) test(`look: a group is tapped: ${name} come apart and every one is in view`, async ({ page }) => {
  const at = spot(); await stand(page, at); two.forEach(([north, east], i) => pump(at, north, `G${i}`, { e10_87: [210 + i, 1] }, { east })); pump(at, -1700, "Lone");
  await fuel(page); await expect(row(page, "G0")).toBeVisible(); const group = page.locator(".leaflet-marker-icon:has(.rp-pincount)"), ours = page.locator('.leaflet-marker-icon button[aria-label^="G"]'); await expect(group).toHaveCount(1); await page.waitForTimeout(500);
  // On the smallest phone the lone one is in the group as well: that one comes off first.
  for (let i = 0; i < 3 && await group.count(); i++) { await group.first().click(); await page.waitForTimeout(700); } expect(await ours.count()).toBe(two.length); expect(await pinsInView(page, "G")).toBe(true); await expect(row(page, "G1")).toHaveCount(1); await look(page, `fn-split-${two.length}`);
});
const CARD = { versions: [{ effectiveFrom: "2021-01-01", vehicleClasses: [{ id: "class1", label: "Class 1", examples: "Cars, SUVs", description: "Less than 1.7m high" }, { id: "class2", label: "Class 2", examples: "Minibuses, small trucks", description: "More than 1.7m high, less than 5.5m long" }] }] };
const tollRows = (near: Here) => [["Portmore", 17.968, -76.854, 380, 370, 710], ["May Pen", 17.939, -77.238, 270, 260, 430], ["Mammee Bay", 18.346, -77.148, 0, 0, 0]].map(([name, lat, lng, cash, tag, van]) => ({ id: `t-${name}`, name, type: "toll_plaza", lat, lng, address: null, area: null, country: "JM", phone: null, shop: false, hours: null, has: [], prices: {}, price_updated_at: null, toll: { trips: [], prices: cash ? CARD.versions[0].vehicleClasses.map((c, i) => ({ id: c.id, label: c.label, who: c.examples, about: c.description, tag: i ? null : tag, cash: i ? van : cash })) : [] }, near }));
test("look: tolls: every one with its price, however far, and with the location off", async ({ page }) => {
  await page.route("**/v1/toll-prices**", (r) => r.fulfill({ json: { rows: tollRows(spot()), next: null } }));
  await go(page, "/nearby?show=tolls"); await page.evaluate(() => { localStorage.setItem("plug-country", '"JM"'); }); await page.reload(); await go(page, "/nearby?show=tolls"); await listed(page, ["Mammee Bay", "May Pen", "Portmore"]); await expect(row(page, "Portmore")).toContainText(/Cash\$380.*Tag\$370/); await expect(fars(page)).toHaveCount(0); await expect(page.getByText("Where are you?")).toHaveCount(0); await expect.poll(() => pinsInView(page)).toBe(true); await look(page, "fn-tolls-off");
  await page.getByRole("group", { name: "Vehicle" }).getByRole("button", { name: "Minibuses" }).click(); await expect(row(page, "Portmore")).toContainText("$710"); await page.reload(); await expect(row(page, "May Pen")).toContainText("$430");
  await stand(page, { lat: 17.94, lng: -77.2 }); await page.reload(); await listed(page, ["May Pen", "Portmore", "Mammee Bay"]); await expect(row(page, "Portmore")).toContainText("37 km"); await expect(page.getByText(/None within/)).toHaveCount(0); await look(page, "fn-tolls");
  // My location tapped while looking at something else never hides the tolls.
  await go(page, "/nearby?show=fuel"); await expect(fars(page)).toBeVisible(); await btn(page, "My location").click(); await page.waitForTimeout(600); await go(page, "/nearby?show=tolls"); await expect.poll(() => pinsInView(page)).toBe(true); await fuel(page); await expect(fars(page)).toBeVisible(); await expect(page.getByRole("group", { name: "Vehicle" })).toHaveCount(0);
});
test("look: one toll says what every vehicle pays", async ({ page }) => {
  const id = pump(spot(), 0, "Toll Road", {}, { type: "toll_plaza" }); await page.route("**/v1/toll-prices**", (r) => r.fulfill({ json: { rows: [{ ...tollRows(spot())[0], id }] } }));
  await go(page, `/places/${id}`); const card = page.getByRole("region", { name: "Toll prices" }); await expect(card).toContainText(/Cars, SUVs.*Cash\$380.*Tag\$370.*Minibuses.*Cash\$710/s); await look(page, "fn-toll-page");
});
test("the server gives every toll to anyone, and finds one by name from anywhere", async () => {
  const id = pump(spot(), 0, `Zoll ${randomUUID().slice(0, 4)}`, {}, { type: "toll_plaza" }), ask = async (q: string) => (await (await fetch(`${TESTCOPY_API}/functions/v1/platform-catalog${q}`, { headers: { "x-forwarded-for": "10.9.8.6" } })).json()) as any;
  expect((await ask("/v1/toll-prices?country=JM")).rows.map((r: { id: string }) => r.id)).toContain(id); expect((await ask("/v1/search?country=JM&q=zoll")).places.map((r: { id: string }) => r.id)).toContain(id); expect(Array.isArray((await ask("/v1/tolls")).plazas)).toBe(true);
});
test("nothing within 4 km: the nearest one, and it says so; nothing at all says so too", async ({ page }) => {
  const at = spot(); await stand(page, at); pump(at, 12_000, "Twelve"); pump(at, 15_000, "Fifteen"); await fuel(page); await listed(page, ["Twelve"]); await expect(page.getByText("None within 4 km. The nearest:")).toBeVisible(); await look(page, "fn-nearest");
  sql(`delete from places.place where id in (${mine.map(lit).join(",")})`); mine = []; await page.route("**/v1/nearby**", (r) => r.fulfill({ json: { rows: [], next: null } })); await page.reload(); await expect(page.getByText("Know a good one?")).toBeVisible();
});
test("the server keeps the rest to itself, whatever is asked", async () => {
  const at = spot(); const a = pump(at, 3000, "Near"), b = pump(at, 12_500, "Away"), atm = pump(at, 9000, "Cash", {}, { type: "pharmacy" });
  const ask = async (q: string, app?: string) => { const r = await fetch(`${TESTCOPY_API}/functions/v1/platform-catalog${q}`, { headers: { "x-forwarded-for": "10.9.8.7", ...(app ? { "x-roam-app": app } : {}) } }); return { status: r.status, body: await r.json() as any }; };
  const got = (await ask(`/v1/nearby?country=JM&lat=${at.lat}&lng=${at.lng}&types=gas_station,pharmacy&metres=50000`)).body.rows.map((r: { id: string }) => r.id); expect([got.includes(a), got.includes(b), got.includes(atm)]).toEqual([true, false, true]);
  const words = `Hid${randomUUID().slice(0, 5)}`, far = pump(at, 14_000, words), found = async (q: string) => (await ask(`/v1/search?country=JM&q=${words}${q}`)).body.places.map((r: { id: string }) => r.id); expect([await found(""), await found(`&lat=${at.lat}&lng=${at.lng}`), await found(`&lat=${at.lat + 0.1}&lng=${at.lng}`)]).toEqual([[], [], [far]]);
  expect([(await ask("/v1/stations")).status, (await ask("/stations")).status, (await ask("/v1/places")).status, (await ask("/places")).status, (await ask(`/places/search?facility=fuel_pump&lat=${at.lat}&lng=${at.lng}`)).status]).toEqual([410, 410, 410, 410, 410]);
  // Roam Fleet and Roam Driver already on phones, and one station by itself.
  expect((await ask("/v1/stations?limit=5", "fleet")).body.stations.length).toBeGreaterThan(0); expect((await ask(`/v1/stations/${a}`)).body.station.name).toBe("Near"); expect((await ask(`/v1/places/${atm}`)).status).toBe(200);
});
test("the signed-in list is for people in a company only", async () => {
  const p = await person("No Company"), ask = async (token?: string) => { const r = await fetch(`${TESTCOPY_API}/functions/v1/fleet-fuel/stations`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }); await r.text(); return r.status; };
  expect(await ask()).toBe(401); expect(await ask(p.session.access_token)).toBe(403);
});
test("every fuel's price on the row, none guessed, ULSD left for its page, a week-old price faded", async ({ page }) => {
  const at = spot(); await stand(page, at); const id = pump(at, 800, "All Four", { e10_87: [211.7, 1], e10_90: [219.4, 1], diesel: [280.5, 20], ulsd: [290.1, 1] }); pump(at, 1500, "Just 90", { e10_90: [218, 2] }); pump(at, 2200, "No Prices");
  await fuel(page); await listed(page, ["All Four", "Just 90", "No Prices"]); const prices = (n: string) => row(page, n).locator("[data-live-row=price]");
  await expect(prices("All Four")).toHaveText([/^87\$211\.70$/, /^90\$219\.40$/, /^Diesel\$280\.50\s*3 wk$/]); await expect(prices("Just 90")).toHaveText([/^90\$218\.00$/]); await expect(prices("No Prices")).toHaveCount(0);
  await expect(prices("All Four").nth(2)).toHaveClass(/old/); await expect(prices("All Four").nth(0)).not.toHaveClass(/old/); await expect(page.locator(".rp-fuelprice.mine")).toHaveCount(0); await expect(tags(page)).toHaveCount(0); await expect(page.locator("body")).not.toContainText("J$"); await look(page, "fn-prices");
  await go(page, `/places/${id}`); await expect(page.getByRole("region", { name: "Fuel prices" })).toContainText("ULSD$290.10"); await expect(page.locator("body")).not.toContainText("J$");
});
test("a verified car: its fuel stands out, and its price is on the map; a group says the cheapest", async ({ page }) => {
  const at = spot(); await stand(page, at); pump(at, 850, "Alone", { e10_87: [211.7, 1], e10_90: [219.4, 1] }); pump(at, -900, "Pair A", { e10_87: [209.89, 1] }); pump(at, -915, "Pair B", { e10_87: [212, 2] }); pump(at, 400, "Only 90", { e10_90: [218, 1] }, { east: 1500 });
  await signedIn(page, await driver("confirmed"), "/nearby?show=fuel"); await listed(page, ["Alone", "Pair A", "Pair B", "Only 90"]);
  await expect(row(page, "Alone").locator(".rp-fuelprice.mine")).toHaveText(/87\$211\.70/); await expect(row(page, "Only 90").locator(".mine")).toHaveCount(0); await expect(tags(page).filter({ hasText: "$211.70" })).toHaveText("$211.70");
  const group = page.locator(".rp-pin").filter({ has: page.locator(".rp-pincount") }); await expect(group).toHaveCount(1); await expect(group.locator(".rp-pincount")).toHaveText("2"); await expect(group.locator("img")).toHaveAttribute("src", /fuel-pump/); await expect(tags(page).filter({ hasText: "from" })).toHaveText("from $209.89"); await expect(tags(page)).toHaveCount(2); await look(page, "fn-mine");
  // It still opens out on a tap.
  await group.click(); await expect(tags(page).filter({ hasText: "$212.00" })).toBeVisible();
});
test("not verified, or signed out: plain icons and nothing pointed out", async ({ page }) => {
  const at = spot(); await stand(page, at); pump(at, 300, "Alone", { e10_87: [211.7, 1] });
  await signedIn(page, await driver("waiting"), "/nearby?show=fuel"); await listed(page, ["Alone"]); await page.waitForTimeout(1200); await expect(page.locator(".rp-fuelprice.mine")).toHaveCount(0); await expect(tags(page)).toHaveCount(0); await expect(pins(page)).toHaveCount(1);
});
test("a mixed group keeps the plain number", async ({ page }) => {
  const at = spot(); await stand(page, at); pump(at, 300, "Gas", {}); pump(at, 310, "Gas two", {}, { type: "pharmacy" }); await go(page, "/nearby?show=fuel,pharmacy"); await listed(page, ["Gas", "Gas two"]); await expect(page.locator(".rp-many")).toHaveText("2");
});
test("while they drive: distances keep up, pins don't blink, the server is asked only now and then", async ({ page }) => {
  const at = { lat: 17.6301, lng: -78.5 + Math.random() * 2.4 }; await stand(page, at); pump(at, 2000, "Ahead"); pump(at, -3000, "Behind"); await fuel(page); await listed(page, ["Ahead", "Behind"]); await expect(row(page, "Ahead")).toContainText("2.0 km");
  await pins(page).first().evaluate((e) => e.setAttribute("data-same", "1")); const asked = nearby().length;
  await stand(page, at, 40); await page.waitForTimeout(900); await expect(row(page, "Ahead")).toContainText("2.0 km");
  await stand(page, at, 300); await expect(row(page, "Ahead")).toContainText("1.7 km"); expect(nearby().length).toBe(asked); await expect(page.locator("[data-same]")).toHaveCount(1);
  for (const n of [700, 1100, 1600]) { await stand(page, at, n); await page.waitForTimeout(400); } await expect(row(page, "Ahead")).toContainText("400 m"); await listed(page, ["Ahead"]); expect(nearby().length - asked).toBeLessThanOrEqual(2); await expect(page.getByRole("status", { name: /Loading/ })).toHaveCount(0);
});
test("the map goes along, leaves a dragged map alone, and the button brings it back", async ({ page }) => {
  const at = { lat: 17.6301, lng: -78.5 + Math.random() * 2.4 }; await stand(page, at); pump(at, 500, "Ahead"); await fuel(page); await listed(page, ["Ahead"]); await page.waitForTimeout(500);
  const dot = async () => { const b = (await page.locator(".rp-me").boundingBox())!; return Math.round(b.y); }; const was = await dot(); await stand(page, at, 250); await expect(row(page, "Ahead")).toContainText("250 m"); await expect.poll(dot).toBeGreaterThan(was - 12); await page.waitForTimeout(500); expect(Math.abs(await dot() - was)).toBeLessThan(12);
  const map = (await page.locator(".rp-map").first().boundingBox())!; await page.mouse.move(map.x + 60, map.y + 60); await page.mouse.down(); await page.mouse.move(map.x + 60, map.y + 160, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(700); const dragged = await dot(); expect(dragged).toBeGreaterThan(was + 50);
  await stand(page, at, 380); await expect(row(page, "Ahead")).toContainText("120 m"); await page.waitForTimeout(600); expect(Math.abs(await dot() - was)).toBeGreaterThan(20); await btn(page, "My location").click(); await expect.poll(async () => Math.abs(await dot() - was)).toBeLessThan(12);
});
test("it stops when Nearby is left or the phone is put away", async ({ page }) => {
  await page.addInitScript(() => { const g = navigator.geolocation as any, w = g.watchPosition.bind(g), c = g.clearWatch.bind(g); (window as any).__on = 0; g.watchPosition = (...a: unknown[]) => { (window as any).__on++; return w(...a); }; g.clearWatch = (id: number) => { (window as any).__on--; c(id); }; });
  const on = () => page.evaluate(() => (window as any).__on), hide = (v: boolean) => page.evaluate((h) => { Object.defineProperty(document, "hidden", { configurable: true, get: () => h }); document.dispatchEvent(new Event("visibilitychange")); }, v);
  const at = spot(); await stand(page, at); pump(at, 500, "Ahead"); await fuel(page); await listed(page, ["Ahead"]); await expect.poll(on).toBe(1); await hide(true); await expect.poll(on).toBe(0); await hide(false); await expect.poll(on).toBe(1); await go(page, "/home"); await expect.poll(on).toBe(0);
});
test("signal lost on the road: the stations stay", async ({ page }) => {
  const at = { lat: 17.6301, lng: -78.5 + Math.random() * 2.4 }; await stand(page, at); pump(at, 2000, "Ahead"); await fuel(page); await listed(page, ["Ahead"]); await page.route("**/v1/nearby**", (r) => r.abort()); await stand(page, at, 1200); await expect(row(page, "Ahead")).toContainText("800 m"); await expect(page.getByText("Couldn't load places")).toHaveCount(0);
  // Signal back: it asks again by itself, and Parts knows where they are now too.
  pump(at, 1500, "Just there"); await page.unroute("**/v1/nearby**"); await expect(row(page, "Just there")).toBeVisible({ timeout: 25_000 }); expect(await page.evaluate(() => Number(sessionStorage.getItem("plug-lat")))).toBeCloseTo(at.lat + 1200 / 111200, 2);
});
test("a picked station stays on the map while they drive", async ({ page }) => {
  const at = { lat: 17.6301, lng: -78.5 + Math.random() * 2.4 }; await stand(page, at); const id = pump(at, 900, "Picked"); await go(page, `/nearby?show=fuel&p=${id}`); await expect(row(page, "Picked")).toContainText("900 m"); await page.waitForTimeout(800); const y = async () => Math.round((await pins(page).first().boundingBox())!.y), was = await y();
  await stand(page, at, 400); await expect(row(page, "Picked")).toContainText("500 m"); await page.waitForTimeout(700); expect(Math.abs(await y() - was)).toBeLessThan(6);
});
test("dark, and the small phone: look", async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem("plug-theme", "dark"); } catch { /* a blank page */ } }); const at = spot(); await stand(page, at); pump(at, 650, "A Very Long Gas Station Name Half Way Tree", { e10_87: [211.7, 1], e10_90: [219.4, 30], diesel: [280.5, 1] }); pump(at, -700, "Two", { e10_87: [209.89, 12] }); pump(at, -710, "Three", { e10_87: [214, 12] });
  await signedIn(page, await driver("confirmed"), "/nearby?show=fuel"); await expect(tags(page)).toHaveCount(2); await expect(tags(page).filter({ hasText: "from" })).toHaveClass(/old/); await look(page, "fn-dark");
});
test("Search with the location off asks where they are, and never says nothing was found", async ({ page }) => {
  await go(page, "/nearby?show=tolls"); await page.evaluate(() => { localStorage.setItem("plug-country", "\"JM\""); }); await page.reload(); await go(page, "/search"); await page.getByRole("textbox", { name: "Search" }).fill("half way tree pharm"); await expect(page.getByText("Where are you?")).toBeVisible({ timeout: 15_000 }); await expect(page.getByText(/Nothing found/)).toHaveCount(0); await expect(btn(page, "Add a place")).toHaveCount(0);
});
