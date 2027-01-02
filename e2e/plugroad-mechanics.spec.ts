import { btn, expect, look, sheet, sql, lit, test } from "./partnersCheckHelpers";
import { driver as carOwner, forTheCar } from "./plugCarKit";
import { driver, garage, go, ownIp, putAway, said, signedIn, somewhere, stand, title, type Garage } from "./mechanicsHelpers";

/** Finding a mechanic in Roam Plug: services, shops, the garage's page (docs/plans/plug-mechanics.md §9.1 M1, M3, M4). Ordering is in plugroad-orders. */
test.use({ timezoneId: "America/Jamaica", locale: "en-US" });
type Page = Parameters<typeof btn>[0];
let made: Garage[] = []; const shop = async (...a: Parameters<typeof garage>) => { const g = await garage(...a); made.push(g); return g; };
test.beforeEach(async ({ page }) => { await ownIp(page); }); test.afterEach(() => { putAway(made); made = []; });
const tile = (page: Page, name: string) => page.getByRole("group", { name: "Services" }).getByRole("button", { name });
const card = (page: Page, g: Garage) => page.locator(`[data-live-row=garage][data-live-name="${g.title}"]`);
const offer = (page: Page, code: string) => page.locator(`[data-live-row=service][data-live-name=${code}]`);
const all = async (page: Page) => { await expect(tile(page, "").first()).toBeVisible(); const more = tile(page, "More"); if (await more.isVisible()) await more.click(); };
const BRAKES = { mode: "look" as const };

test("Home, services, shops, the garage: picks are kept all the way", async ({ page }) => {
  const at = somewhere(), g = await shop({ at, services: { oil_filter: { car: 8000, suv: 9000, pickup: null, parts: "included", note: "4 litres, 5W-30" }, tyre_repair: { car: 1500, suv: 1500, pickup: 2000 }, brakes: BRAKES } }); await stand(page, at);
  await page.goto("/"); await btn(page, "Driver").click(); await sheet(page).getByRole("button", { name: "Later" }).click(); await expect(btn(page, "Mechanic")).toHaveCount(0); await btn(page, "Add").click(); await sheet(page).getByRole("button", { name: "Add Mechanic" }).click(); await sheet(page).getByRole("button", { name: "Done" }).click(); await btn(page, "Mechanic").click(); await title(page, "Mechanics"); await look(page, "p-services"); await btn(page, "Find a shop").click(); await said(page, "Pick what you need first");
  await tile(page, "Oil and filter").click(); await tile(page, "Tyre repair").click(); await expect(tile(page, "Oil and filter")).toHaveAttribute("aria-pressed", "true"); await look(page, "p-services-two"); await btn(page, /Find a shop/).click(); await title(page, "Choose a shop");
  await expect(card(page, g)).toContainText("$9,500"); await expect(card(page, g)).toContainText("Open"); await expect(card(page, g)).toContainText(/Today|Tomorrow/); await look(page, "p-shops"); await card(page, g).click(); await title(page, g.title); await expect(page.getByRole("tab", { name: "Services" })).toHaveAttribute("aria-selected", "true"); await expect(page.getByRole("tab", { name: "Parts" })).toHaveCount(0);
  await expect(offer(page, "oil_filter")).toHaveAttribute("aria-pressed", "true"); await expect(offer(page, "oil_filter")).toContainText("Parts included. 4 litres, 5W-30"); await expect(offer(page, "brakes")).toContainText("Price after a look"); await expect(btn(page, "Book $9,500")).toBeVisible(); await look(page, "p-garage");
  await offer(page, "brakes").click(); await expect(btn(page, "Book from $9,500")).toBeVisible(); await offer(page, "oil_filter").click(); await offer(page, "tyre_repair").click(); await expect(btn(page, "Book")).toBeVisible();
  // Back: what's ticked there is what's picked.
  await btn(page, "Go back").click(); await expect(page.getByRole("button", { name: /Take off/ })).toHaveCount(1); await expect(card(page, g)).toContainText("Price after a look");
});
test("the size of the car changes the price, and a size they don't do says so", async ({ page }) => {
  const at = somewhere(), g = await shop({ at, services: { oil_filter: { car: 8000, suv: null, pickup: 12000, parts: "bring" } } }); await stand(page, at); await go(page, "/mechanics?pick=oil"); await expect(tile(page, "Oil and filter")).toHaveAttribute("aria-pressed", "true"); await btn(page, /Find a shop/).click();
  await expect(card(page, g)).toContainText("$8,000"); await btn(page, "Prices for: Car").click(); await expect(sheet(page).getByText("How big is it?")).toBeVisible(); await look(page, "p-size"); await sheet(page).getByRole("button", { name: "Pickup or bus" }).click(); await expect(card(page, g)).toContainText("$12,000");
  await btn(page, "Prices for: Pickup or bus").click(); await sheet(page).getByRole("button", { name: "SUV or van" }).click(); await expect(card(page, g)).toHaveCount(0); await go(page, `/places/${g.place}`); await expect(offer(page, "oil_filter")).toBeDisabled(); await expect(offer(page, "oil_filter")).toContainText("Not for SUV or van"); await look(page, "p-garage-size");
});
test("near or cheapest first", async ({ page }) => {
  const at = somewhere(), dear = await shop({ at, services: { balancing: { car: 4000 } } }), cheap = await shop({ at: { lat: at.lat + 0.05, lng: at.lng }, services: { balancing: { car: 0 } } });
  await stand(page, at); await go(page, "/mechanics"); await all(page); await tile(page, "Wheel balancing").click(); await btn(page, /Find a shop/).click(); const names = () => page.locator("[data-live-row=garage]").evaluateAll((all) => all.map((e) => e.getAttribute("data-live-name")));
  await expect(card(page, cheap)).toContainText("Free"); await expect.poll(async () => { const n = await names(); return n.indexOf(dear.title) < n.indexOf(cheap.title); }).toBe(true); await btn(page, "Price").click(); await expect(page).toHaveURL(/sort=price/); await expect.poll(async () => { const n = await names(); return n.indexOf(cheap.title) < n.indexOf(dear.title); }).toBe(true);
});
test("nobody does all of it: says so, and changing works", async ({ page }) => {
  const at = somewhere(); await shop({ at, services: { spark_plugs: { car: 3000 } } }); await shop({ at, services: { belts: { car: 3500 } } }); await stand(page, at);
  await go(page, "/mechanics?pick=spark_plugs"); await expect(tile(page, "Spark plugs")).toHaveAttribute("aria-pressed", "true"); await all(page); await tile(page, "Belts").click(); await btn(page, /Find a shop/).click(); await expect(page.getByText("No shop does all of these")).toBeVisible(); await look(page, "p-none");
  await page.getByRole("button", { name: "Take off Belts" }).click(); await expect(page.locator("[data-live-row=garage]").first()).toBeVisible(); await page.getByRole("button", { name: "Take off Spark plugs" }).click(); await title(page, "Mechanics"); await go(page, "/mechanics/shops"); await expect(page.getByText("Pick what you need first")).toBeVisible();
});
test("five at most", async ({ page }) => {
  await page.route(/\/mechanics\/services\?/, (r) => r.fulfill({ json: { problems: false, services: ["brakes", "battery", "coolant", "belts", "ac_gas", "suspension"].map((code) => ({ code, name: `Job ${code}` })) } })); await go(page, "/mechanics");
  for (const c of ["brakes", "battery", "coolant", "belts", "ac_gas", "suspension"]) await tile(page, `Job ${c}`).click(); await said(page, "Up to 5 at a time"); await expect(tile(page, "Job suspension")).toHaveAttribute("aria-pressed", "false"); await expect(btn(page, /Find a shop/)).toContainText("5");
});
test("no shops anywhere, a server that's down, and no signal", async ({ page }) => {
  let how: "none" | "down" = "none"; await page.route(/\/mechanics\/services\?/, (r) => (how === "none" ? r.fulfill({ json: { problems: false, services: [] } }) : r.fulfill({ status: 500, json: { error: "x" } }))); await go(page, "/mechanics"); await expect(page.getByText("No shops here yet")).toBeVisible(); await look(page, "p-no-shops"); await expect(btn(page, "See mechanics on the map")).toHaveCount(0);
  how = "down"; await page.evaluate(() => localStorage.clear()); await page.goto("about:blank"); await go(page, "/mechanics"); await expect(page.getByText("Couldn't load services")).toBeVisible(); await look(page, "p-services-down"); how = "none"; await btn(page, "Try again").click(); await expect(page.getByText("No shops here yet")).toBeVisible();
});
test("shops won't load: Try again", async ({ page }) => {
  const at = somewhere(), g = await shop({ at }); await stand(page, at); let down = true; await page.route(/\/mechanics\/shops\?/, (r) => (down ? r.fulfill({ status: 500, json: { error: "x" } }) : r.fallback())); await go(page, "/mechanics?pick=oil"); await btn(page, /Find a shop.*|Find a shop/).click(); await expect(page.getByText("Couldn't load shops")).toBeVisible(); down = false; await btn(page, "Try again").click(); await expect(card(page, g)).toBeVisible();
});
test("not taking orders: prices show, nothing to tick, Call instead", async ({ page }) => {
  const g = await shop({ orders: false }); await go(page, `/places/${g.place}`); await expect(page.getByText("Not taking orders now. Call them.")).toBeVisible(); await expect(offer(page, "oil_filter")).toContainText("$8,000"); await expect(offer(page, "oil_filter")).not.toHaveAttribute("aria-pressed", /./); await expect(btn(page, /^Book/)).toHaveCount(0); await expect(page.getByRole("link", { name: /Call/ })).toHaveAttribute("href", "tel:+18765550101"); await look(page, "p-not-taking");
});
test("does both: Services, Parts and About", async ({ page }) => {
  const g = await shop({ sections: ["auto_parts", "mechanics"], whatsapp: true }); forTheCar(await g.item({})); await carOwner(page); await go(page, `/places/${g.place}`); await expect(offer(page, "oil_filter")).toBeVisible(); await page.getByRole("tab", { name: "Parts" }).click(); await expect(page.getByText("Oil filter").first()).toBeVisible(); await look(page, "p-both-parts"); await page.getByRole("tab", { name: "About" }).click(); await expect(page.getByRole("link", { name: "WhatsApp" })).toBeVisible(); await look(page, "p-both-about"); await page.reload(); await expect(page.getByRole("tab", { name: "About" })).toHaveAttribute("aria-selected", "true"); await page.getByRole("tab", { name: "Services" }).click(); await expect(offer(page, "oil_filter")).toBeVisible();
  // The garage sees the look and the call among its visits.
  await expect.poll(() => sql(`select string_agg(kind || count, ',' order by kind) from partners.plug_week where location_id = ${lit(g.shop)}`)).toBe("look1");
});
test("the car says what's due and how big it is", async ({ page }) => {
  const at = somewhere(), g = await shop({ at }); await stand(page, at); const { p } = await driver({ late: true }); await signedIn(page, p, "/garage"); await btn(page, /^Mechanic/).click(); await title(page, "Mechanics"); await expect(page.getByRole("group", { name: "Services" }).getByRole("button").first()).toContainText("Oil and filter"); await expect(tile(page, "Oil and filter")).toContainText("Due"); await look(page, "p-due");
  await go(page, "/garage/plan/oil"); await btn(page, "Book this").click(); await expect(tile(page, "Oil and filter")).toHaveAttribute("aria-pressed", "true"); await btn(page, /Find a shop/).click(); await expect(card(page, g)).toBeVisible();
});
test("signed out clears what was picked", async ({ page }) => {
  await shop(); const { p } = await driver(); await signedIn(page, p, "/mechanics?pick=oil"); await expect(tile(page, "Oil and filter")).toHaveAttribute("aria-pressed", "true"); expect(await page.evaluate(() => localStorage.getItem("plug-mine-job"))).toContain("oil_filter"); await go(page, "/me"); await btn(page, "Sign out").click(); const yes = sheet(page).getByRole("button", { name: "Sign out" }); if (await yes.isVisible().catch(() => false)) await yes.click(); await expect.poll(() => page.evaluate(() => localStorage.getItem("plug-mine-job") || "")).not.toContain("oil_filter");
});
test("dark, and a small phone", async ({ page }) => {
  const at = somewhere(), g = await shop({ at, services: { oil_filter: { car: 123456, suv: 9000, pickup: 1, parts: "bring", note: "Bring the oil and the filter for it" }, brakes: BRAKES } }); await stand(page, at); await page.setViewportSize({ width: 360, height: 640 }); await page.addInitScript(() => { if (location.origin !== "null") localStorage.setItem("plug-theme", "dark"); }); await go(page, "/mechanics?pick=oil"); await tile(page, "Brakes").click(); await look(page, "p-dark-services"); await btn(page, /Find a shop/).click(); await expect(card(page, g)).toContainText("+ price after a look"); await look(page, "p-dark-shops"); await card(page, g).click(); await expect(btn(page, "Book from $123,456")).toBeVisible(); await look(page, "p-dark-garage");
});
test("five picked before don't stop a tick at a shop that does something else", async ({ page }) => {
  const at = somewhere(), g = await shop({ at, services: { tyre_repair: { car: 1500, suv: 1500 } } }); await stand(page, at);
  await page.route(/\/mechanics\/services\?/, (r) => r.fulfill({ json: { problems: false, services: ["brakes", "battery", "coolant", "belts", "ac_gas"].map((code) => ({ code, name: `Job ${code}` })) } })); await go(page, "/mechanics"); for (const c of ["brakes", "battery", "coolant", "belts", "ac_gas"]) await tile(page, `Job ${c}`).click();
  await go(page, `/places/${g.place}`); await offer(page, "tyre_repair").click(); await expect(offer(page, "tyre_repair")).toHaveAttribute("aria-pressed", "true"); await expect(btn(page, "Book $1,500")).toBeVisible();
});
