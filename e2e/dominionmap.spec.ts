import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { report, resetJaa, saveReport, undoAll } from "./jaaTestcopy";
import { open as openPartners, store } from "./partnersCheckHelpers";
import { fakeGoogle } from "./dominionMapFixture";
import { isPhone, setDark } from "./placesChecks";
import { resetStationChecks } from "./stationChecksTestcopy";
import { TESTCOPY_API, TESTCOPY_PORTS, testcopyUrl } from "./testcopySlot";

/** Dominion's and Roam Plug Partners' maps on our own map background (docs/plans/plug-own-map.md §11). Run: see playwright.dominionmap.config.ts */
/** Open land or built-up land, in each look (packages/street-map/src/look.ts). */
const LAND = { light: ["#eef2f8", "#e6ebf4"], dark: ["#141d33", "#19233c"] };
const LOOKS = ["light", "dark"] as const;
const MAPS = "**/roam-public/maps/**";
const DOMINION = testcopyUrl("dominion"), PARTNERS = testcopyUrl("partners");
/** The live Dominion site's own list of allowed addresses. The test copy's addresses stand in for the live ones. */
const RULES = (JSON.parse(readFileSync("apps/admin/vercel.json", "utf8")).headers as { headers: { key: string; value: string }[] }[])
  .flatMap((h) => h.headers).find((h) => h.key === "Content-Security-Policy")!.value
  .replace(/https:\/\/media\.roamfleet\.co/g, `http://127.0.0.1:${TESTCOPY_PORTS.dominion + 9}`)
  .replace(/https:\/\/\*\.supabase\.co/g, TESTCOPY_API).replace(/wss:\/\/\*\.supabase\.co/g, TESTCOPY_API.replace("http", "ws"));

let asked: string[] = [], refused: string[] = [];
test.beforeEach(async ({ page }) => {
  asked = []; refused = [];
  page.on("request", (r) => asked.push(r.url()));
  page.on("console", (m) => { if (/Content Security Policy/i.test(m.text())) refused.push(m.text()); });
  // Partners has no such list.
  await page.route((u) => u.origin === DOMINION, async (r) => {
    if (r.request().resourceType() !== "document") return r.fallback();
    const a = await r.fetch(); await r.fulfill({ response: a, headers: { ...a.headers(), "content-security-policy": RULES } });
  });
});
test.afterEach(() => {
  expect(asked.filter((u) => /tile\.openstreetmap|cartocdn|unpkg|cdnjs|mapbox\.com/.test(u))).toEqual([]);
  expect(refused).toEqual([]);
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
const whole = (map: Locator, land: string[]) => expect.poll(async () => { const d = await drawn(map); return d.all > 0 && d.blank === 0 && land.some((c) => d.colours.includes(c)); }, { timeout: 25_000 }).toBe(true);
const words = (map: Locator) => map.locator(".leaflet-control-attribution");
async function credited(map: Locator) { await map.scrollIntoViewIfNeeded(); await expect(words(map)).toBeVisible(); await expect(words(map)).toHaveText("© OpenStreetMap"); }
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/dominionmap-look/${test.info().project.name}-${name}.png` });
const go = async (page: Page, look: "light" | "dark", query: string) => { await setDark(page, look === "dark"); await page.goto(`${DOMINION}/?page=${query}`); };
/** The one map on screen, drawn right through, with the credit on it. */
async function ready(page: Page, land: string[], name: string, map = page.locator(".leaflet-container:visible").first()) {
  await expect(map).toBeVisible({ timeout: 40_000 });
  await credited(map); await whole(map, land);
  expect(await map.locator(".leaflet-map-pane").evaluate((e) => getComputedStyle(e).position)).toBe("absolute");
  await shot(page, name);
  return map;
}

// ---- Places and Maps: these maps stay light in both looks, because their borders and names are drawn for a light map.
for (const look of LOOKS) {
  test(`Jamaica map, ${look}: borders on our map`, async ({ page }) => {
    await go(page, look, "world-jamaica"); const map = await ready(page, LAND.light, `jamaica-${look}`);
    await expect(map.locator("path.pm-area")).not.toHaveCount(0);
  });
  test(`one area and the border editor, ${look}`, async ({ page }) => {
    await go(page, look, "world-jamaica&area=JM0605"); await expect(page.locator("path.pm-line-picked, path.pm-line-circle").first()).toBeAttached({ timeout: 30_000 }); await ready(page, LAND.light, `area-${look}`);
    await go(page, look, "world-jamaica&edit=JM0605"); const map = await ready(page, LAND.light, `border-${look}`); await expect(map.locator("path.pm-line-live")).not.toHaveCount(0);
  });
  test(`map pins, ${look}`, async ({ page }) => {
    await go(page, look, "world-places"); await expect(page.locator(".pm-pinlist, .pm-empty").first()).toBeVisible({ timeout: 30_000 });
    const toMap = page.getByRole("button", { name: "Map", exact: true }).filter({ visible: true });
    if (!(await page.locator(".leaflet-container:visible").count()) && await toMap.count()) await toMap.last().click();
    if (await page.locator(".leaflet-container:visible").count()) await ready(page, LAND.light, `pins-${look}`); else test.info().annotations.push({ type: "note", description: "no pins map on this size" });
  });
  test(`a place's own map, ${look}`, async ({ page }) => {
    await go(page, look, "places-register"); await page.getByText("Cedar Fresh Half Way Tree").filter({ visible: true }).first().click({ timeout: 40_000 });
    const sheet = page.getByRole("dialog", { name: "Cedar Fresh Half Way Tree" }); const map = await ready(page, LAND.light, `place-${look}`, sheet.locator(".leaflet-container")); await expect(map.locator(".pm-mappin")).not.toHaveCount(0);
  });

  // ---- Fuel and tolls: light map in the light look, dark map in the dark one.
  test(`station checks, ${look}: the fill spot, then dragging a new station's pin`, async ({ page }) => {
    await resetStationChecks(); await go(page, look, "fuel-station-checks");
    await page.getByRole("list", { name: "Open station checks" }).getByRole("button").filter({ hasText: /Outside a station's fence/ }).click({ timeout: 40_000 });
    const map = await ready(page, LAND[look], `check-${look}`, page.getByRole("dialog").last().getByRole("img", { name: /Map of the fill spot/ })); await expect(map.locator("path.leaflet-interactive")).not.toHaveCount(0);
  });
  test(`station sheet, Location, ${look}`, async ({ page }) => {
    await go(page, look, "fuel-stations&q=TC+Buds"); await page.locator(".fd-st-row").filter({ hasText: "TC Buds Old Harbour Road" }).locator(".fd-st-open").click({ timeout: 40_000 });
    const sheet = page.getByRole("dialog").last(); await sheet.getByRole("tab", { name: "Location" }).click(); await ready(page, LAND[look], `station-${look}`, sheet.locator(".leaflet-container"));
  });
  test(`pins to check, ${look}: the pin can still be dragged`, async ({ page }) => {
    await go(page, look, "fuel-stations&tab=fixes&queue=pins"); await page.getByRole("button", { name: /^Start fixing$/ }).click({ timeout: 40_000 });
    const map = await ready(page, LAND[look], `fix-${look}`); await expect(map.locator(".fx-pin")).toBeVisible();
  });
  test(`station analytics, ${look}: every station on one map, and it opens`, async ({ page }) => {
    await go(page, look, "fuel-analytics"); const map = page.getByRole("img", { name: /^Map of \d+ stations$/ }); await ready(page, LAND[look], `analytics-${look}`, map);
    await expect(map.locator(".leaflet-marker-icon")).not.toHaveCount(0);
  });
  test(`toll map, ${look}: plazas on the streets`, async ({ page }) => {
    const plaza = (id: string, name: string, lat: number, lng: number, status: string) => ({ id, name, highway: "Highway 2000", direction: "Both", operator: "TransJamaican", location: { lat, lng }, geofenceRadius: 200, rates: [], status, dataSource: "manual", stats: { totalTransactions: 0, totalSpend: 0 } });
    await page.route(/\/toll-plazas(\?.*)?$/, (r) => r.request().method() === "GET" ? r.fulfill({ headers: { "access-control-allow-origin": "*" }, json: [plaza("t1", "Portmore", 17.9702, -76.8463, "verified"), plaza("t2", "Vineyards", 17.957, -77.14, "learnt")] }) : r.fallback());
    await go(page, look, "toll-stations"); await page.getByRole("button", { name: "Spatial" }).or(page.getByRole("tab", { name: "Spatial" })).click({ timeout: 40_000 });
    const map = await ready(page, LAND[look], `toll-${look}`); await expect(map.locator(".leaflet-marker-icon")).not.toHaveCount(0);
  });
  test(`Map data in the menu, ${look}`, async ({ page, context }) => {
    await context.route(/openstreetmap\.org/, (r) => r.fulfill({ body: "licence" })); await go(page, look, "dashboard");
    const menu = page.getByRole("button", { name: "Open menu" }); await expect(page.getByRole("button", { name: "Sign out" }).first()).toBeVisible({ timeout: 40_000 }); if (await menu.isVisible()) await menu.click();
    const link = page.getByRole("link", { name: "© OpenStreetMap" }); await link.scrollIntoViewIfNeeded(); await expect(link).toBeVisible();
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(isPhone(page) ? 48 : 44); expect(await link.locator("span").evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true); await shot(page, `menu-${look}`);
    const [tab] = await Promise.all([context.waitForEvent("page"), link.click()]); expect(tab.url()).toContain("openstreetmap.org/copyright");
  });
}
test("JAA match: my station's pin", async ({ page }) => {
  test.skip(isPhone(page), "a phone shows a Google Maps button here, not a map");
  resetJaa(); undoAll(); expect(saveReport(report(`M${test.info().project.name[0]}${Date.now().toString().slice(-6)}`))).toBe("saved");
  for (const look of LOOKS) {
    await go(page, look, "fuel-jaa"); await page.getByRole("button", { name: "Compare TC JAA Total Old Harbour" }).filter({ visible: true }).click({ timeout: 40_000 });
    const map = await ready(page, LAND[look], `jaa-${look}`, page.getByRole("img", { name: "Map with your pin" })); await expect(map.locator("path.leaflet-interactive")).toHaveCount(1);
  }
  undoAll();
});
test("Jamaica map: satellite takes our map away and gives it back", async ({ page }) => {
  await page.addInitScript(fakeGoogle); await page.route("**/maps-config**", (r) => r.fulfill({ json: { apiKey: "fake", key: "fake", mapsApiKey: "fake" } }));
  await page.route("**/maps.googleapis.com/**", (r) => r.fulfill({ contentType: "text/javascript", body: "Object.keys(window).filter(k => /map.*(ready|init|callback)|__.*maps/i.test(k)).forEach(k => typeof window[k] === 'function' && window[k]());" }));
  await go(page, "light", "world-jamaica"); const map = await ready(page, LAND.light, "before-satellite");
  const layers = async () => { if (isPhone(page)) await page.getByRole("button", { name: "Layers", exact: true }).click(); };
  await layers(); await page.getByRole("button", { name: "Satellite" }).click(); await expect(page.locator(".pm-satellite")).toBeAttached(); await expect(map.locator("canvas.leaflet-tile")).toHaveCount(0);
  if (isPhone(page)) await page.keyboard.press("Escape"); await layers(); await page.getByRole("button", { name: "Map", exact: true }).last().click();
  await expect(page.locator(".pm-satellite")).toHaveCount(0); await whole(map, LAND.light);
});
test("light to dark at once, zooms in, and the credit fades", async ({ page }) => {
  await go(page, "light", "fuel-analytics"); const map = await ready(page, LAND.light, "switch-before", page.getByRole("img", { name: /^Map of \d+ stations$/ }));
  await page.evaluate(() => document.documentElement.classList.add("dark")); await whole(map, LAND.dark);
  await map.getByRole("button", { name: "Zoom in" }).click(); await page.waitForTimeout(500); await whole(map, LAND.dark); await expect(words(map)).toBeHidden({ timeout: 8_000 });
});
for (const look of LOOKS) test(`no signal for the map, ${look}: pins stay, nobody else is asked, then it draws itself`, async ({ page }) => {
  await page.route(MAPS, (r) => r.abort()); await go(page, look, "fuel-analytics");
  const map = page.getByRole("img", { name: /^Map of \d+ stations$/ }); await expect(map.locator(".leaflet-marker-icon")).not.toHaveCount(0, { timeout: 40_000 }); expect((await drawn(map)).colours).toEqual([]);
  if (look === "dark") { const [r, g, b] = (await map.evaluate((e) => getComputedStyle(e).backgroundColor)).match(/\d+/g)!.map(Number); expect(r + g + b).toBeLessThan(250); }
  await map.scrollIntoViewIfNeeded(); await shot(page, `plain-${look}`); await page.unroute(MAPS); await whole(map, LAND[look]);
});

// ---- Roam Plug Partners
test.describe("Partners", () => {
test.use({ baseURL: PARTNERS });
for (const look of LOOKS) {
  test(`Partners shop page, ${look}: pin on the streets, moved with a tap`, async ({ page }) => {
    await page.addInitScript((v) => localStorage.setItem("partners-theme", v), look); const s = await store(); await openPartners(page, s.owner, `/shops/${s.shop}`);
    const map = await ready(page, LAND[look], `partners-shop-${look}`, page.getByRole("group", { name: "Where the shop is" })); const pin = map.locator(".shop-pin"), was = (await pin.boundingBox())!;
    await map.click({ position: { x: 70, y: 70 } }); await expect.poll(async () => Math.abs((await pin.boundingBox())!.x - was.x)).toBeGreaterThan(20); await whole(map, LAND[look]);
    await map.getByRole("button", { name: "Zoom in" }).click(); await page.waitForTimeout(500); await whole(map, LAND[look]); await expect(words(map)).toBeHidden({ timeout: 8_000 });
    await page.goto(`${PARTNERS}/shops`); await expect(page.getByText("Main shop").first()).toBeVisible();
    if (!isPhone(page)) await ready(page, LAND[look], `partners-shops-${look}`, page.getByRole("group", { name: "Map of Main shop" }));
    await page.goto(`${PARTNERS}/shops/new`); const island = page.getByRole("group", { name: "Where the shop is" }); await ready(page, LAND[look], `partners-new-${look}`, island); await island.click(); await expect(island.locator(".shop-pin")).toBeVisible();
  });
  test(`Partners map data in My account, ${look}`, async ({ page, context }) => {
    await context.route(/openstreetmap\.org/, (r) => r.fulfill({ body: "licence" })); await page.addInitScript((v) => localStorage.setItem("partners-theme", v), look);
    const s = await store(); await openPartners(page, s.owner, "/account"); const link = page.getByRole("link", { name: /OpenStreetMap/ }); await expect(link).toBeVisible();
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(isPhone(page) ? 48 : 44); await shot(page, `partners-account-${look}`);
    const [tab] = await Promise.all([context.waitForEvent("page"), link.click()]); expect(tab.url()).toContain("openstreetmap.org/copyright");
  });
}
test("Partners, no signal for the map: the pin still works, then the map draws itself", async ({ page }) => {
  await page.route(MAPS, (r) => r.abort()); const s = await store(); await openPartners(page, s.owner, `/shops/${s.shop}`);
  const map = page.getByRole("group", { name: "Where the shop is" }); await expect(map.locator(".shop-pin")).toBeVisible(); expect((await drawn(map)).colours).toEqual([]);
  const [r, g, b] = (await map.evaluate((e) => getComputedStyle(e).backgroundColor)).match(/\d+/g)!.map(Number); expect(r + g + b).toBeLessThan(250);
  await shot(page, "partners-plain"); await page.unroute(MAPS); await whole(map, LAND.dark);
});
});
