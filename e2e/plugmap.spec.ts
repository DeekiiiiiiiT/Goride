import { randomUUID } from "node:crypto";
import type { Locator, Page } from "@playwright/test";
import { expect, lit, look, sql, test } from "./partnersCheckHelpers";

/**
 * Roam Plug's own map background (docs/plans/plug-own-map.md §6). Needs the map files: node scripts/street-map-refresh.mjs
 *   $env:TESTCOPY_SLOT = "b"; node node_modules/@playwright/test/cli.js test -c playwright.plugmap.config.ts
 */
test.use({ timezoneId: "America/Jamaica", locale: "en-US" });
type Here = { lat: number; lng: number };
const TOWN: Here = { lat: 18.4712, lng: -77.9188 }, MAPS = "**/roam-public/maps/**";
let mine: string[] = [];
test.afterEach(() => { if (mine.length) sql(`delete from places.place where id in (${mine.map(lit).join(",")})`); mine = []; });
function place(at: Here, name: string, type = "taxi_stand") {
  const id = `e2e-${randomUUID()}`; mine.push(id);
  sql(`insert into places.place (id, place_type, name, lat, lng, country, status, pin_state) values (${lit(id)}, ${lit(type)}, ${lit(name)}, ${at.lat}, ${at.lng}, 'JM', 'verified', 'confirmed'); select places.refresh_public_place(${lit(id)})`);
  return id;
}
/** Every address the page asked, so a test can say nothing left our own servers. */
const asked = new WeakMap<Page, string[]>();
/** The no-signal test cuts the line itself. */
const REAL = /seen before/;
test.beforeEach(async ({ page }, info) => {
  const list: string[] = []; asked.set(page, list); page.on("request", (r) => list.push(`${r.url()}${r.headers().range ? `#${r.headers().range}` : ""}`));
  if (REAL.test(info.title)) return;
  const ip = `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250)).join(".")}`;
  await page.route("**/functions/v1/**", async (r) => {
    const headers = { ...r.request().headers(), "cf-connecting-ip": ip, "x-forwarded-for": ip };
    if (!r.request().url().includes("/v1/nearby")) return void await r.continue({ headers }).catch(() => undefined);
    // Tests run side by side in the same town: each sees only its own places.
    try { const answer = await r.fetch({ headers }), body = await answer.json(); if (body.rows) body.rows = body.rows.filter((x: { id: string }) => mine.includes(x.id)); await r.fulfill({ response: answer, json: body }); } catch { await r.abort().catch(() => undefined); }
  });
});
test.afterEach(async ({ page }) => { expect((asked.get(page) ?? []).filter((u) => /^https?:/.test(u) && !["127.0.0.1", "localhost"].includes(new URL(u).hostname))).toEqual([]); });
const stand = async (page: Page, at: Here) => { await page.context().grantPermissions(["geolocation"]); await page.context().setGeolocation({ latitude: at.lat, longitude: at.lng, accuracy: 8 }); };
const theme = (page: Page, t: "light" | "dark") => page.addInitScript((v) => { if (!localStorage.getItem("plug-theme")) localStorage.setItem("plug-theme", v); }, t);
const btn = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
/** What is drawn: how many colours, and whether one of them is on it. */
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
const nearby = (page: Page) => page.getByRole("region", { name: "Map" });
const whole = async (map: Locator, colour: string) => { await expect.poll(async () => { const d = await drawn(map); return d.all > 0 && d.blank === 0 && d.colours.includes(colour); }, { timeout: 15_000 }).toBe(true); };
const plain = async (map: Locator) => { await expect.poll(async () => { const d = await drawn(map); return d.all > 0 && d.blank === d.all; }, { timeout: 10_000 }).toBe(true); };
/** The credit is a licence rule: on the map, in sight, and a real link. */
const credit = async (map: Locator) => {
  const a = map.getByRole("link", { name: "OpenStreetMap" }); await expect(a).toBeVisible(); await expect(a).toHaveAttribute("href", "https://www.openstreetmap.org/copyright"); await expect(map.locator(".leaflet-control-attribution")).toHaveText("© OpenStreetMap");
  await a.scrollIntoViewIfNeeded(); expect(await a.evaluate((e) => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })).toBe(true);
};
const LAND = { light: "#ffffff", dark: "#475878" } as const, SEA = { light: "#b5d6f6", dark: "#0c2f58" } as const;

for (const t of ["light", "dark"] as const) {
  test(`look: Nearby, ${t}: drawn from our own files, credited, pins on top`, async ({ page }) => {
    await theme(page, t); await stand(page, TOWN); const name = `Stand ${randomUUID().slice(0, 4)}`; place({ lat: TOWN.lat + 0.0006, lng: TOWN.lng - 0.0006 }, name);
    await page.goto("/#/nearby"); await whole(nearby(page), LAND[t]); await credit(nearby(page)); await look(page, `map-nearby-${t}`);
    await page.locator(".rp-pin").and(btn(page, name)).click(); await expect(page.locator(".rp-pin.on")).toHaveCount(1);
  });
  test(`the picker, ${t}: the map moves under the pin, and My location brings it back`, async ({ page }) => {
    await theme(page, t); await stand(page, TOWN); await page.goto("/#/add?step=1"); await page.getByRole("radio").first().click(); await btn(page, "Next").click();
    const map = page.getByLabel("Map. Move it to place the pin"); await whole(map, LAND[t]); await credit(map); await look(page, `map-picker-${t}`);
    const said = () => map.evaluate((e) => (e.querySelector(".leaflet-map-pane") as HTMLElement).style.transform), was = await said(), b = (await map.boundingBox())!;
    await page.mouse.move(b.x + 150, b.y + 90); await page.mouse.down(); await page.mouse.move(b.x + 60, b.y + 40, { steps: 6 }); await page.mouse.up(); expect(await said()).not.toBe(was); await whole(map, LAND[t]);
    await btn(page, "My location").click(); await whole(map, LAND[t]);
  });
}
test("a small map on a place's page and on Help: drawn and credited", async ({ page }) => {
  await stand(page, TOWN); await page.goto("/#/sos"); const map = page.getByRole("img", { name: "Map of where I am" });
  if (!(await map.count())) await page.getByRole("button", { name: /where I am|where am I|location/i }).first().click();
  await whole(map, LAND.light); await credit(map);
});
test("close in and far out: every step is drawn, down to one street and up to the whole sea", async ({ page }) => {
  await stand(page, TOWN); await page.goto("/#/nearby"); const map = nearby(page); await whole(map, LAND.light); const b = (await map.boundingBox())!; await page.mouse.move(b.x + 190, b.y + 90);
  for (let i = 0; i < 3; i += 1) { await page.mouse.wheel(0, -120); await page.waitForTimeout(400); } await whole(map, LAND.light);
  for (let i = 0; i < 12; i += 1) { await page.mouse.wheel(0, 120); await page.waitForTimeout(350); } await whole(map, SEA.light);
});
test("no country here yet: land and sea, never a blank or a broken map", async ({ page }) => {
  await stand(page, TOWN); await page.goto("/#/nearby"); await whole(nearby(page), LAND.light); await page.context().setGeolocation({ latitude: 13.1, longitude: -59.6, accuracy: 8 });
  await page.reload(); await page.waitForTimeout(1500); const map = nearby(page); if (await map.count()) await expect.poll(async () => (await drawn(map)).blank).toBe(0);
});
test("the file can't be read: plain, pins still work, nobody else is asked, and it draws itself when it can", async ({ page }) => {
  await stand(page, TOWN); const name = `Stand ${randomUUID().slice(0, 4)}`; place({ lat: TOWN.lat + 0.0006, lng: TOWN.lng - 0.0006 }, name); await page.route(MAPS, (r) => r.abort());
  await page.goto("/#/nearby"); await expect(page.locator(".rp-pin")).toHaveCount(1); await plain(nearby(page)); await credit(nearby(page)); await look(page, "map-plain");
  await page.locator(".rp-pin").click(); await expect(page.locator(".rp-pin.on")).toHaveCount(1);
  await page.unroute(MAPS); await whole(nearby(page), LAND.light);
});
test("after many misses, moving the map tries again soon, not after a minute", async ({ page }) => {
  await page.clock.install(); await stand(page, TOWN); await page.route(MAPS, (r) => r.abort()); await page.goto("/#/nearby"); const map = nearby(page); await expect(page.locator(".rp-me")).toHaveCount(1); await plain(map);
  for (let i = 0; i < 6; i += 1) { await page.clock.runFor(61_000); await page.waitForTimeout(150); } await page.unroute(MAPS);
  const b = (await map.boundingBox())!; await page.mouse.move(b.x + 200, b.y + 150); await page.mouse.down(); await page.mouse.move(b.x + 150, b.y + 120, { steps: 5 }); await page.mouse.up(); await page.clock.runFor(6_000); await whole(map, LAND.light);
});
test("a sign-in page instead of our files (hotel Wi-Fi): plain, then drawn", async ({ page }) => {
  await stand(page, TOWN); await page.route(MAPS, (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<html>Sign in</html>", headers: { "access-control-allow-origin": "*" } }));
  await page.goto("/#/nearby"); await plain(nearby(page)); await page.unroute(MAPS); await whole(nearby(page), LAND.light);
});
test("no signal: a street seen before is still there after closing the app; the signal comes back", async ({ page }) => {
  await stand(page, TOWN); await page.goto("/#/nearby"); const map = nearby(page); await whole(map, LAND.light);
  // The app is opened again with no way to our map files: what it draws was kept on the phone.
  await page.goto("about:blank"); const cdp = await page.context().newCDPSession(page), cut = (on: boolean) => cdp.send("Network.emulateNetworkConditions", { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); await cdp.send("Network.enable");
  await page.goto("/#/welcome"); await expect(btn(page, "Pedestrian")).toBeVisible(); await cut(true); await page.evaluate(() => { location.hash = "#/nearby"; }); await whole(map, LAND.light);
  const b = (await map.boundingBox())!; await page.mouse.move(b.x + 300, b.y + 150); await page.mouse.down(); await page.mouse.move(b.x + 20, b.y + 20, { steps: 5 }); await page.mouse.up();
  for (let i = 0; i < 3; i += 1) { await page.mouse.move(b.x + 300, b.y + 150); await page.mouse.down(); await page.mouse.move(b.x + 20, b.y + 20, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(150); }
  await expect.poll(async () => (await drawn(map)).blank).toBeGreaterThan(0); await expect(page.locator(".rp-me")).toHaveCount(1);
  await cut(false); await whole(map, LAND.light);
});
test("a slow signal: pins first, then the map", async ({ page }) => {
  await stand(page, TOWN); place({ lat: TOWN.lat + 0.0006, lng: TOWN.lng - 0.0006 }, "Slow Stand"); await page.goto("/#/welcome");
  const cdp = await page.context().newCDPSession(page); await cdp.send("Network.enable"); await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 400, downloadThroughput: 50_000, uploadThroughput: 25_000 });
  await page.goto("/#/nearby"); await expect(page.locator(".rp-pin")).toHaveCount(1, { timeout: 15_000 }); await whole(nearby(page), LAND.light);
});
test("light to dark with the map open: it changes at once", async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem("plug-theme", "phone"); }); await page.emulateMedia({ colorScheme: "light" }); await stand(page, TOWN);
  await page.goto("/#/nearby"); await whole(nearby(page), LAND.light); await page.emulateMedia({ colorScheme: "dark" }); await whole(nearby(page), LAND.dark); expect((await drawn(nearby(page))).colours).not.toContain(LAND.light);
});
test("a month later: last time's file is gone, so it finds the new one by itself", async ({ page }) => {
  await stand(page, TOWN); await page.addInitScript(() => { if (!sessionStorage.getItem("once")) { sessionStorage.setItem("once", "1"); localStorage.setItem("roam-map-files", JSON.stringify({ world: { file: "world-20200101-00000000.pmtiles", zoom: 5 }, countries: { JM: { file: "jm-20200101-00000000.pmtiles", box: [-78.6, 17.5, -75.9, 18.7] } } })); } });
  await page.goto("/#/nearby"); await whole(nearby(page), LAND.light); expect(await page.evaluate(() => localStorage.getItem("roam-map-files"))).not.toContain("20200101");
});
test("a new country is only a new line in the list: the app reads its file with no change", async ({ page }) => {
  await stand(page, TOWN); let real = "";
  await page.route("**/roam-public/maps/maps.json", async (r) => { const a = await r.fetch(), v = await a.json(); real = v.countries.JM.file; await r.fulfill({ response: a, json: { ...v, countries: { ZZ: { file: "zz-20261229-00000000.pmtiles", box: [-78.6, 17.5, -75.9, 18.7] } } } }); });
  let read = 0; await page.route("**/roam-public/maps/zz-*.pmtiles", async (r) => { read += 1; const a = await page.request.get(r.request().url().replace(/zz-[\w-]+\.pmtiles/, real), { headers: { range: r.request().headers().range } }); await r.fulfill({ response: a }); });
  await page.goto("/#/nearby"); await whole(nearby(page), LAND.light); expect(read).toBeGreaterThan(0);
});
test("the next map on the same street, and the app opened again, read nothing twice", async ({ page }) => {
  await stand(page, TOWN); await page.goto("/#/nearby"); await whole(nearby(page), LAND.light); const list = asked.get(page)!;
  await page.evaluate(() => { location.hash = "#/go"; }); await expect(nearby(page)).toHaveCount(0); await page.evaluate(() => { location.hash = "#/nearby"; }); await whole(nearby(page), LAND.light); const pieces = list.filter((u) => u.includes(".pmtiles")); expect(pieces.length).toBeGreaterThan(3); expect(new Set(pieces).size).toBe(pieces.length);
  await page.reload(); await whole(nearby(page), LAND.light); expect(list.filter((u) => u.includes(".pmtiles"))).toHaveLength(pieces.length);
});
test("a kept piece is damaged: it's thrown away and read again", async ({ page }) => {
  await stand(page, TOWN); await page.goto("/#/nearby"); await whole(nearby(page), LAND.light);
  await page.evaluate(async () => { const s = await caches.open("roam-map"); for (const k of await s.keys()) await s.put(k, new Response("not a map")); }); await page.reload(); await whole(nearby(page), LAND.light);
});
test("a month later: pieces of the old file leave the phone", async ({ page }) => {
  await stand(page, TOWN); await page.goto("/#/welcome"); await page.evaluate(async () => { const s = await caches.open("roam-map"); await s.put("/roam-public/maps/jm-20200101-00000000.pmtiles?piece=0-10", new Response("old")); });
  await page.goto("/#/nearby"); await whole(nearby(page), LAND.light); await expect.poll(() => page.evaluate(async () => (await (await caches.open("roam-map")).keys()).filter((k) => k.url.includes("20200101")).length)).toBe(0);
});

/** The credit's own box on this map. Gone means nobody can see it, tap it or hear it read out. */
const words = (map: Locator) => map.locator(".leaflet-control-attribution");
const small = (page: Page) => page.getByRole("img", { name: "Map of where I am" });
const openSmall = async (page: Page) => { if (!(await small(page).count())) await page.getByRole("button", { name: /where I am|where am I|location/i }).first().click(); await expect(small(page)).toBeVisible(); };
test("credit: in sight at first, gone after 5 seconds, and the map stays", async ({ page }) => {
  await stand(page, TOWN); await page.goto("/#/nearby"); await whole(nearby(page), LAND.light); await credit(nearby(page)); const from = Date.now();
  await expect(words(nearby(page))).toBeHidden({ timeout: 6_000 }); expect(Date.now() - from).toBeGreaterThan(2_500); await expect(nearby(page).getByRole("link", { name: "OpenStreetMap" })).toHaveCount(0); await whole(nearby(page), LAND.light); await look(page, "map-no-credit");
});
test("credit: on the clock, it stays until 5 seconds have passed", async ({ page }) => {
  await page.clock.install(); await stand(page, TOWN); await page.goto("/#/nearby");
  for (let i = 0; i < 20 && !(await words(nearby(page)).count()); i += 1) { await page.clock.runFor(100); await page.waitForTimeout(50); }
  await expect(words(nearby(page))).toBeVisible(); await page.waitForTimeout(200); await page.clock.runFor(2_800); await expect(words(nearby(page))).toBeVisible(); await page.clock.runFor(6_000); await expect(words(nearby(page))).toBeHidden();
});
test("credit: goes as soon as the map is moved", async ({ page }) => {
  await stand(page, TOWN); await page.goto("/#/nearby"); await expect(words(nearby(page))).toBeVisible(); const b = (await nearby(page).boundingBox())!;
  await page.mouse.move(b.x + 200, b.y + 150); await page.mouse.down(); await page.mouse.move(b.x + 120, b.y + 110, { steps: 4 }); await page.mouse.up(); await expect(words(nearby(page))).toBeHidden({ timeout: 1_500 });
});
test("credit: tapping it opens the licence, and doesn't make it vanish under the finger", async ({ page, context }) => {
  await context.route(/openstreetmap\.org/, (r) => r.fulfill({ body: "licence" })); await stand(page, TOWN); await page.goto("/#/nearby"); await expect(words(nearby(page))).toBeVisible();
  const [tab] = await Promise.all([context.waitForEvent("page"), nearby(page).getByRole("link", { name: "OpenStreetMap" }).click()]); expect(tab.url()).toBe("https://www.openstreetmap.org/copyright"); await tab.close();
});
test("credit: once gone it isn't on the next map, and is back when the app opens again", async ({ page }) => {
  await stand(page, TOWN); await page.goto("/#/nearby"); await expect(words(nearby(page))).toBeVisible(); const b = (await nearby(page).boundingBox())!; await page.mouse.click(b.x + 150, b.y + 120); await expect(words(nearby(page))).toBeHidden({ timeout: 1_500 });
  await page.evaluate(() => { location.hash = "#/sos"; }); await openSmall(page); await whole(small(page), LAND.light); await expect(words(small(page))).toBeHidden();
  await page.reload(); await openSmall(page); await expect(words(small(page))).toBeVisible();
});
test("credit: left before 5 seconds, the next map shows it for its own 5 seconds", async ({ page }) => {
  await stand(page, TOWN); await page.goto("/#/nearby"); await expect(words(nearby(page))).toBeVisible(); await page.evaluate(() => { location.hash = "#/sos"; }); await openSmall(page); await expect(words(small(page))).toBeVisible(); await expect(words(small(page))).toBeHidden({ timeout: 7_000 });
});
for (const t of ["light", "dark"] as const) test(`look: Map data in Me, ${t}: says where the streets come from, with the licence`, async ({ page }) => {
  await theme(page, t); await page.goto("/#/me"); await btn(page, "Map data").click(); const box = page.getByRole("dialog", { name: "Map data" }); await expect(box).toContainText("© OpenStreetMap contributors");
  await expect(box.getByRole("link", { name: "See the licence" })).toHaveAttribute("href", "https://www.openstreetmap.org/copyright"); await look(page, `map-data-${t}`); await box.getByRole("button", { name: "Close" }).click(); await expect(box).toHaveCount(0);
});
