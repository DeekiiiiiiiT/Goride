import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { openCarTab, openVehicles } from "./fleetVehiclesCheckHelpers";
import { openFillMenu, openFuel, pickMenu } from "./fleetFuelCheckHelpers";
import { isPhone } from "./fleetMaintenanceCheckHelpers";
import { TESTCOPY_API, TESTCOPY_PORTS } from "./testcopySlot";

/**
 * Roam Fleet's maps on our own map background (docs/plans/plug-own-map.md §9). Needs the map files: node scripts/street-map-refresh.mjs
 *   $env:TESTCOPY_SLOT = "c"; node node_modules/@playwright/test/cli.js test -c playwright.fleetmap.config.ts
 * The tracker server is outside the test copy, so its answers are made up here.
 */
const LAND = { light: "#ffffff", dark: "#475878" } as const, SEA = "#b5d6f6", MAPS = "**/roam-public/maps/**";
const TOWN = { lat: 18.4712, lng: -77.9188 };
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
/** The live site's own list of allowed addresses. The test copy's two addresses stand in for the live ones: nothing else is let in. */
const liveRules = (JSON.parse(readFileSync("apps/fleet/vercel.json", "utf8")).headers as { headers: { key: string; value: string }[] }[]).flatMap((h) => h.headers).find((h) => h.key === "Content-Security-Policy")!.value;

const asked = new WeakMap<Page, string[]>(), refused = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page, baseURL }) => {
  const list: string[] = [], no: string[] = []; asked.set(page, list); refused.set(page, no);
  page.on("request", (r) => list.push(r.url())); page.on("console", (m) => { if (/Content Security Policy/i.test(m.text())) no.push(m.text()); });
  await page.route((u) => u.origin === new URL(baseURL!).origin, async (r) => {
    if (r.request().resourceType() !== "document") return r.fallback();
    const api = TESTCOPY_API, files = `http://127.0.0.1:${TESTCOPY_PORTS.dominion + 9}`;
    const rules = liveRules.replace("https://media.roamfleet.co", files).replace(/https:\/\/\*\.supabase\.co/g, api).replace("wss://*.supabase.co", api.replace("http", "ws"));
    const a = await r.fetch(); await r.fulfill({ response: a, headers: { ...a.headers(), "content-security-policy": rules } });
  });
});
test.afterEach(async ({ page }) => {
  expect((asked.get(page) ?? []).filter((u) => /tile\.openstreetmap|cartocdn|unpkg|mapbox|googleapis\.com\/maps/.test(u))).toEqual([]);
  expect(refused.get(page)).toEqual([]);
});

const drawn = (map: Locator) => map.evaluate((el) => {
  const seen = new Set<string>(); let blank = 0, all = 0;
  for (const c of el.querySelectorAll<HTMLCanvasElement>("canvas.leaflet-tile")) {
    all += 1; if (!c.width) { blank += 1; continue; }
    const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data; let any = false;
    for (let i = 0; i < d.length; i += 4 * 37) if (d[i + 3] === 255) { any = true; seen.add(`#${[d[i], d[i + 1], d[i + 2]].map((v) => v.toString(16).padStart(2, "0")).join("")}`); }
    if (!any) blank += 1;
  }
  return { all, blank, colours: [...seen] };
});
const whole = (map: Locator, colour: string = LAND.light) => expect.poll(async () => { const d = await drawn(map); return d.all > 0 && d.blank === 0 && d.colours.includes(colour); }, { timeout: 20_000 }).toBe(true);
const words = (map: Locator) => map.locator(".leaflet-control-attribution");
const credit = async (map: Locator) => { await map.scrollIntoViewIfNeeded(); await expect(words(map)).toBeVisible(); await expect(words(map)).toHaveText("© OpenStreetMap"); await expect(words(map).getByRole("link")).toHaveAttribute("href", "https://www.openstreetmap.org/copyright"); };
const dark = (page: Page) => page.addInitScript(() => localStorage.setItem("preference_dark_mode", "true"));
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/fleetmap-look/${name}-${isPhone(page) ? "phone" : "desktop"}.png` });
/** Lets the real answer through with something added to it, or gives a made-up one. */
async function change(page: Page, url: RegExp, how: (body: any) => any, made = false) {
  await page.route(url, async (r) => {
    if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: CORS });
    if (made) return r.fulfill({ headers: CORS, json: how(null) });
    const a = await r.fetch(); await r.fulfill({ response: a, json: how(await a.json()) });
  });
}
/** Every car has a tracker, in Montego Bay and driving. */
async function trackers(page: Page, state = "online") {
  const ids = new Set<string>();
  await change(page, /\/functions\/v1\/.*\/vehicles(\?.*)?$/, (b) => { for (const v of Array.isArray(b) ? b : b.vehicles ?? b.data ?? []) { v.gpsTrackerId = "test-1"; ids.add(v.id); } return b; });
  const at = new Date(Date.now() - (state === "online" ? 0 : 3 * 3600_000)).toISOString();
  await change(page, /\/telematics\/now/, () => ({ checkedAt: new Date().toISOString(), vehicles: [...ids].map((vehicleId) => ({ vehicleId, trackerId: "test-1", state, lastFixAt: at, ...TOWN, speedKmh: 42, engineOn: true, heading: 90 })) }), true);
}
const carMap = (page: Page) => page.getByRole("img", { name: /^Map showing/ });
const openWhere = async (page: Page, state?: string) => { await trackers(page, state); await openVehicles(page); await openCar(page); await openCarTab(page, "Where is it now"); await expect(carMap(page).first()).toBeVisible(); };
/** The car's own page: a tap on its card, or View details behind ⋯. */
async function openCar(page: Page) {
  const inside = page.getByRole("tab", { name: "Performance" }), item = page.getByRole("menuitem", { name: "View details" }).or(page.getByRole("dialog").getByRole("button", { name: "View details" }));
  await page.getByRole("button", { name: /More actions for .*4101TC/ }).first().click(); await expect(inside.or(item).first()).toBeVisible(); if (!(await inside.count())) await item.first().click(); await expect(inside).toBeVisible({ timeout: 30_000 });
}
const pinOn = (map: Locator) => expect(map.locator(".leaflet-marker-icon").first()).toBeVisible();

for (const t of ["light", "dark"] as const) test(`where is it now, ${t}: streets, the car on top, credited`, async ({ page }) => {
  test.skip(t === "dark" && isPhone(page), "Fleet on a phone is always light"); if (t === "dark") await dark(page);
  await openWhere(page); await credit(carMap(page)); await whole(carMap(page), LAND[t]); await pinOn(carMap(page)); await shot(page, `where-${t}`);
});
test("the bigger map: drawn, zooms in, closes back to the small one", async ({ page }) => {
  await openWhere(page); await whole(carMap(page)); await page.getByRole("button", { name: /bigger map/i }).click();
  const big = page.getByRole("dialog").getByRole("img", { name: /^Map showing/ }); await whole(big); await pinOn(big); await shot(page, "bigger");
  await big.getByRole("button", { name: "Zoom in" }).click(); await page.waitForTimeout(500); await whole(big);
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).first().click(); await expect(big).toHaveCount(0); await whole(carMap(page));
});
test("a tracker gone quiet: the last spot still has its streets", async ({ page }) => { await openWhere(page, "last_seen"); await whole(carMap(page)); await pinOn(carMap(page)); });
test("dark switched on with the map open: it changes at once", async ({ page }) => {
  test.skip(isPhone(page), "Fleet on a phone is always light"); await openWhere(page); await whole(carMap(page)); await page.evaluate(() => document.documentElement.classList.add("dark")); await whole(carMap(page), LAND.dark);
});
test("the map file can't be read: plain with the car still on it, nobody else asked, then it draws itself", async ({ page }) => {
  await page.route(MAPS, (r) => r.abort()); await openWhere(page); await pinOn(carMap(page)); expect((await drawn(carMap(page))).colours).toEqual([]); await shot(page, "plain"); await page.unroute(MAPS); await whole(carMap(page));
});
test("the credit fades by itself, the map stays, and it is back when the app opens again", async ({ page }) => {
  await openWhere(page); await credit(carMap(page)); await expect(words(carMap(page))).toBeHidden({ timeout: 8_000 }); await whole(carMap(page));
  await page.reload(); if (!(await carMap(page).count())) await openCarTab(page, "Where is it now").catch(() => openWhere(page)); await credit(carMap(page));
});

const LINE = [[18.4712, -77.9188], [18.4735, -77.9150], [18.4760, -77.9105], [18.4790, -77.9060]].map(([lat, lng], i) => ({ lat, lng, lon: lng, at: new Date(Date.now() - (30 - i) * 60_000).toISOString(), timestamp: Date.now() - (30 - i) * 60_000 }));
for (const result of ["at_pump", "not_at_pump"] as const) test(`the pump check, ${result}: station, path and streets`, async ({ page }) => {
  const check = (entryId: string) => ({ entryId, result, reason: null, nearestM: result === "at_pump" ? 40 : 900, nearestAt: LINE[1].at, atFrom: LINE[0].at, atTo: LINE[2].at, windowFrom: LINE[0].at, windowTo: LINE[3].at, allDay: false, final: true });
  await trackers(page); await page.route(/\/telematics\/pump-check$/, async (r) => r.request().method() === "OPTIONS" ? r.fulfill({ status: 204, headers: CORS }) : r.fulfill({ headers: CORS, json: { checks: Object.fromEntries((r.request().postDataJSON().entryIds as string[]).map((id) => [id, check(id)])) } }));
  await change(page, /\/telematics\/pump-check\/[^/]+\/path/, () => ({ station: { name: "Test Station", ...TOWN }, points: LINE, check: check("x") }), true);
  // The fake fills can be in an earlier week: step back until there are some.
  await openFuel(page, "logs"); const more = page.getByRole("button", { name: /^(More actions for|Row actions)/ }).filter({ visible: true });
  for (let i = 0; i < 4 && !(await more.count()); i += 1) { await page.getByRole("button", { name: "Previous period" }).click(); await page.waitForTimeout(1500); }
  await openFillMenu(page); await pickMenu(page, /^View details$/i); const see = page.getByRole("button", { name: /see on map/i }).first(); await see.scrollIntoViewIfNeeded(); await see.click();
  const map = page.getByRole("dialog").last().locator(".leaflet-container"); await credit(map); await whole(map); await expect(map.locator("path.leaflet-interactive").first()).toBeVisible(); await pinOn(map); await shot(page, `pump-${result}`);
});

const withPlaces = (t: any) => ({ ...t, startLat: LINE[0].lat, startLng: LINE[0].lng, endLat: LINE[3].lat, endLng: LINE[3].lng, pickupLocation: "Sam Sharpe Square", dropoffLocation: "Airport" });
async function openTrip(page: Page, route: unknown[], then: "View route" | "Edit" = "View route") {
  await change(page, /\/trips\/(search|filtered|list|query)[^/]*$/, (b) => { for (const k of ["data", "trips"]) if (Array.isArray(b?.[k])) b[k] = b[k].map(withPlaces); return b; });
  await change(page, /\/trips\/ledger-trip$/, (b) => ({ ...b, trip: { ...withPlaces(b.trip), route, isManual: true } }));
  await page.goto("/ledgers"); await openRow(page); const view = page.getByRole("button", { name: then === "Edit" ? /^Edit/ : then }).first(); await expect(view).toBeEnabled({ timeout: 20_000 }); await view.click(); return page.getByTestId("trip-route-sheet");
}
async function openRow(page: Page) {
  const row = page.getByRole("button", { name: /Andre Campbell/ }).or(page.getByRole("row").filter({ hasText: "Andre Campbell" })).filter({ visible: true }).first(); await expect(row).toBeVisible({ timeout: 30_000 }); await row.click();
}
test("a trip's route: laid out right under the live site's rules, line and both pins on the streets", async ({ page }) => {
  const box = await openTrip(page, LINE), map = box.locator(".leaflet-container"); await credit(map); await whole(map); await expect(map.locator("path.leaflet-interactive")).toHaveCount(1); await expect(map.locator(".leaflet-marker-icon")).toHaveCount(2);
  // The layout file used to come from an address the live site refuses: without it the map's own parts fall down the page.
  expect(await map.locator(".leaflet-map-pane").evaluate((e) => getComputedStyle(e).position)).toBe("absolute"); await shot(page, "trip"); await box.getByRole("button", { name: "Close" }).first().click(); await expect(box).toHaveCount(0);
});
test("the small map in the edit-trip form: drawn, with the trip's line", async ({ page }) => {
  await openTrip(page, LINE, "Edit"); const map = page.locator(".leaflet-container"); await map.scrollIntoViewIfNeeded(); await credit(map); await whole(map); await expect(map.locator("path.leaflet-interactive")).toHaveCount(1); await shot(page, "edit-trip");
});
test("a trip with no route saved says so, with no map", async ({ page }) => { const box = await openTrip(page, []); await expect(box.getByText("No route saved for this trip")).toBeVisible(); await expect(box.locator(".leaflet-container")).toHaveCount(0); });

const cells = LINE.map((p, i) => ({ lat: p.lat, lng: p.lng, count: 5 + i }));
async function openBusy(page: Page, dropoffCells: unknown[] = cells) {
  await change(page, /\/trips\/analytics$/, (b) => ({ ...b, geo: { ...b.geo, gpsTrips: 26, completedTrips: 30, cells, dropoffCells } }));
  await page.goto("/trip-analytics"); if (isPhone(page)) { const m = page.getByRole("tab", { name: "Map", exact: true }).or(page.getByRole("button", { name: "Map", exact: true })).first(); await expect(m).toBeVisible({ timeout: 30_000 }); await m.click(); }
  const map = page.locator(".leaflet-container").first(); await expect(map).toBeVisible({ timeout: 30_000 }); return map;
}
test("busy areas: the glow sits on the streets, pickups and dropoffs", async ({ page }) => {
  const map = await openBusy(page); await credit(map); await whole(map, SEA); await expect(map.locator("canvas.leaflet-heatmap-layer")).toHaveCount(1); await shot(page, "busy");
  await page.getByRole("button", { name: /^Drop-?offs$/ }).or(page.getByRole("radio", { name: /^Drop-?offs$/ })).or(page.getByRole("tab", { name: /^Drop-?offs$/ })).first().click(); await whole(page.locator(".leaflet-container").first(), SEA);
});

for (const t of ["light", "dark"] as const) test(`Map data in Help, ${t}: a real button to the licence`, async ({ page, context }) => {
  test.skip(t === "dark" && isPhone(page), "Fleet on a phone is always light"); if (t === "dark") await dark(page);
  await context.route(/openstreetmap\.org/, (r) => r.fulfill({ body: "licence" })); await page.goto("/settings?tab=help"); const link = page.getByRole("link", { name: /OpenStreetMap/ }); await link.scrollIntoViewIfNeeded(); await expect(link).toBeVisible();
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(isPhone(page) ? 48 : 44); await shot(page, `map-data-${t}`); const [tab] = await Promise.all([context.waitForEvent("page"), link.click()]); expect(tab.url()).toBe("https://www.openstreetmap.org/copyright");
});
