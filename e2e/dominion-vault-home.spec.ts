import { expect, test, type Page } from "@playwright/test";
import { FULL, goodLook, home, light, reply, signedIn } from "./dominionVaultFakes";

/** Every state of Dominion's Home and menu, with made-up answers. The list is in docs/plans/dominion-vault.md. */
const isPhone = (p: Page) => p.viewportSize()!.width < 700;
const wide = (p: Page) => p.viewportSize()!.width >= 1024;
const open = async (p: Page) => { await p.goto("/"); await expect(home(p)).toBeVisible(); };
const sheet = (p: Page) => p.getByRole("dialog");
const bad = (r: Parameters<typeof reply>[0]) => reply(r, 500, { error: "no" });
const stopped = { items: [{ id: "n1", kind: "engine_paused", state: "open", payload: {}, created_at: new Date().toISOString() }] };

for (const mode of ["dark", "light"] as const) test(`H01 a full Home, ${mode}`, async ({ page }) => {
  if (mode === "light") await light(page);
  await signedIn(page); await open(page);
  await expect(page.getByTestId("home-waiting")).toHaveAccessibleName(/^16 waiting/);
  await expect(page.getByTestId("home-door-stations")).toContainText("92");
  await expect(page.getByTestId("home-door-stations")).toContainText("388 verified of 412");
  await page.waitForTimeout(1500);
  await goodLook(page, "home");
  if (isPhone(page)) {
    const over = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight - parseFloat(getComputedStyle(document.querySelector(".dv-frame")!).getPropertyValue("--dv-bar") || "0") * 16);
    expect(over, "Home fits one phone view").toBeLessThanOrEqual(1);
  }
});
test("H02 nothing waiting", async ({ page }) => {
  await signedIn(page, { home: { vehicles: (r) => reply(r, 200, { waiting: 0 }), places: (r) => reply(r, 200, { pending: 0 }) } }); await open(page);
  await expect(page.getByTestId("home-waiting")).toHaveAccessibleName(/^0 waiting/); await goodLook(page, "zero");
});
test("H03 very big numbers fit", async ({ page }) => {
  await signedIn(page, { home: { vehicles: (r) => reply(r, 200, { waiting: 88888 }), places: (r) => reply(r, 200, { pending: 77777 }), stats: (r) => reply(r, 200, { fuelStationCount: 123456, stationVerified: 123000 }) } }); await open(page);
  await expect(page.getByTestId("home-waiting")).toContainText("166,665"); await goodLook(page, "big");
});
test("H04 a count that didn't load is a dash, never a zero", async ({ page }) => {
  await signedIn(page, { home: { places: bad } }); await open(page);
  await expect(page.getByTestId("home-waiting")).toHaveAccessibleName(/not loaded/);
  await expect(page.getByTestId("home-waiting")).toContainText("–");
});
test("H05 scores, changes or apps fail: only that part says so", async ({ page }) => {
  await signedIn(page, { home: { quality: bad, changes: bad, consumers: bad } }); await open(page);
  await expect(page.getByText("Couldn’t load this").locator("visible=true").first()).toBeVisible();
  await expect(page.getByTestId("home-waiting")).toHaveAccessibleName(/^16 waiting/); await goodLook(page, "parts failed");
});
test("H06 no signal: one message, Try again brings it back", async ({ page }) => {
  let off = true; await signedIn(page);
  await page.route(/\/admin\/quality$/, (r) => (off ? r.abort("failed") : r.fallback())); await page.goto("/");
  await expect(page.getByRole("heading", { name: "Couldn’t load Overview" })).toBeVisible(); await goodLook(page, "failed");
  off = false; await page.getByRole("button", { name: "Try again" }).click(); await expect(home(page)).toBeVisible();
});
test("H07 loading shows Home's shapes, no jump", async ({ page }) => {
  await signedIn(page, { home: { quality: async (r) => { await new Promise((d) => setTimeout(d, 1500)); await reply(r, 200, FULL.quality); } } }); await page.goto("/");
  await expect(page.getByTestId("home-loading")).toBeVisible();
  // Read in one go: the shapes are drawn once while Home's file loads and again while its numbers do.
  const top = () => page.evaluate(() => document.querySelector(".dv-ring")!.getBoundingClientRect().top);
  const a = await top(); await expect(home(page)).toBeVisible(); await page.waitForTimeout(1300);
  expect(Math.abs(a - (await top())), "the ring stays put").toBeLessThan(9);
});
test("H08 nothing scored, no changes, no apps yet", async ({ page }) => {
  await signedIn(page, { home: { quality: (r) => reply(r, 200, { scores: [] }), changes: (r) => reply(r, 200, { changes: [] }), consumers: (r) => reply(r, 200, { consumers: [] }) } }); await open(page);
  await expect(page.getByTestId("home-door-tolls")).toContainText("Not scored yet");
  if (isPhone(page)) await page.locator(".dv-two").getByRole("button", { name: "Changes" }).click();
  await expect(page.getByText("No changes yet").locator("visible=true").first()).toBeVisible();
});
for (const [id, to] of [["home-waiting", "change-requests"], ["home-door-stations", "fuel-stations"], ["home-door-tolls", "toll-stations"], ["home-door-vehicles", "motor-vehicles"], ["home-door-maps", "world-jamaica&view=checks"], ["home-door-places", "places-home"]] as const)
  test(`H09 ${id} opens ${to}`, async ({ page }) => { await signedIn(page); await open(page); await page.getByTestId(id).click(); await expect(page).toHaveURL(new RegExp(`page=${to}`)); });
test("H10 Places and Vehicles buttons", async ({ page }) => {
  await signedIn(page); await open(page); await page.locator(".dv-split").getByRole("button", { name: /Places/ }).click(); await expect(page).toHaveURL(/page=places-review/);
  await page.goBack(); await expect(home(page)).toBeVisible(); await page.locator(".dv-split").getByRole("button", { name: /Vehicles/ }).click(); await expect(page).toHaveURL(/page=pending-motor-vehicles/);
});
test("H11 all changes open in a panel and close", async ({ page }) => {
  await signedIn(page); await open(page);
  const opener = isPhone(page) ? page.locator(".dv-two").getByRole("button", { name: "Changes" }) : page.getByRole("button", { name: "See all 14" });
  await opener.click(); await expect(sheet(page).getByRole("listitem")).toHaveCount(14); await expect(sheet(page)).toContainText("Price checked at the pump");
  await expect(sheet(page)).not.toContainText("a7e50001"); await page.waitForTimeout(400); await goodLook(page, "changes");
  await page.keyboard.press("Escape"); await expect(sheet(page)).toHaveCount(0); await expect(opener).toBeFocused();
});
test("H12 apps last sync", async ({ page }) => {
  await signedIn(page); await open(page); if (isPhone(page)) await page.locator(".dv-two").getByRole("button", { name: "Apps" }).click();
  await expect(page.getByText("Roam Fleet").locator("visible=true").first()).toBeVisible(); await expect(page.getByText("Not yet").locator("visible=true").first()).toBeVisible();
});
test("H13 Refresh asks again and keeps the page", async ({ page }) => {
  const calls = await signedIn(page); await open(page); const n = calls.quality; await page.getByRole("button", { name: "Refresh" }).locator("visible=true").click();
  await expect.poll(() => calls.quality).toBe(n + 1); await expect(home(page)).toBeVisible(); await expect(page.getByTestId("home-loading")).toHaveCount(0);
});
test("H14 an alert never pushes the page", async ({ page }) => {
  await signedIn(page); await open(page); await page.waitForTimeout(1200); const a = await page.locator(".dv-ring").boundingBox();
  await page.route(/\/notices$/, (r) => reply(r, 200, stopped)); await page.reload(); await expect(home(page)).toBeVisible();
  const bell = isPhone(page) ? page.getByRole("button", { name: /^Alerts/ }) : page.getByTestId("notice-engine_paused");
  await expect(bell).toBeVisible(); await page.waitForTimeout(1200); const b = await page.locator(".dv-ring").boundingBox(); expect(Math.abs(a!.y - b!.y)).toBeLessThan(2);
  await bell.click(); await expect(sheet(page).getByRole("button", { name: /^Open/ })).toBeVisible(); await page.waitForTimeout(400); await goodLook(page, "alert");
});
test("H15 find a page", async ({ page }) => {
  await signedIn(page); await open(page); await page.keyboard.press("Control+k"); const box = page.getByLabel("Find a page").locator("visible=true").first(); await expect(box).toBeFocused();
  await page.keyboard.type("zzzz"); await expect(page.getByText("No page called “zzzz”")).toBeVisible();
  const now = page.locator("input:focus"); await now.fill("activity"); await now.press("Enter"); await expect(page).toHaveURL(/page=activity-log/);
});
test("H16 the menu: opens, stays inside, Escape closes", async ({ page }) => {
  test.skip(wide(page), "always open on a computer"); await signedIn(page); await open(page); const b = page.getByRole("button", { name: "Open menu" }); await b.click();
  const menu = page.getByRole("dialog", { name: "Menu" }); await expect(menu).toBeVisible(); await page.waitForTimeout(400); await goodLook(page, "menu");
  await page.keyboard.press("Shift+Tab"); expect(await page.evaluate(() => !!document.activeElement?.closest("#dominion-menu"))).toBe(true);
  await page.keyboard.press("Escape"); await expect(menu).toHaveCount(0); await expect(b).toBeFocused();
  await b.click(); await menu.getByRole("button", { name: "Activity log" }).click(); await expect(page).toHaveURL(/activity-log/); await expect(menu).toHaveCount(0);
});
test("H17 light and dark switch, and it stays", async ({ page }) => {
  await signedIn(page); await open(page); if (isPhone(page)) await page.getByRole("button", { name: "Open menu" }).click();
  const was = await page.evaluate(() => document.documentElement.classList.contains("dark"));
  await page.getByRole("button", { name: /mode|theme|light|dark/i }).locator("visible=true").first().click();
  await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(!was);
  await page.reload(); await expect(home(page)).toBeVisible(); expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(!was);
});
test("H18 read-only person and a long name", async ({ page }) => {
  await signedIn(page, { role: "platform_analyst", name: "Bartholomew Montgomery-Featherstonehaugh Junior" }); await open(page); await goodLook(page, "analyst");
  if (!wide(page)) await page.getByRole("button", { name: "Open menu" }).click();
  await expect(page.getByText("Bartholomew").locator("visible=true").first()).toBeVisible(); await expect(page.getByRole("button", { name: "Staff and roles" })).toHaveCount(0);
});
test("H19 other pages keep working inside the new frame", async ({ page }) => {
  await signedIn(page); await page.goto("/?page=activity-log"); await expect(page.locator("main")).toBeVisible(); await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});
test("H20 turning a tablet sideways with the menu open closes it and the page still scrolls", async ({ page }) => {
  test.skip(wide(page) || isPhone(page), "tablets only"); await signedIn(page); await open(page); await page.getByRole("button", { name: "Open menu" }).click();
  await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible(); await page.setViewportSize({ width: 1180, height: 820 });
  await expect(page.getByRole("dialog", { name: "Menu" })).toHaveCount(0); await expect(page.locator("#dominion-menu")).toBeVisible();
  await page.mouse.move(700, 500); await page.mouse.wheel(0, 300); await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
});
test("H21 a phone with the browser's own bars showing: all of Home still fits", async ({ page }) => {
  test.skip(!isPhone(page), "phones only"); await page.setViewportSize({ width: 393, height: 753 }); await signedIn(page); await open(page); await page.waitForTimeout(1500);
  await expect(page.locator(".dv-two")).toBeInViewport({ ratio: 1 }); await goodLook(page, "home, short phone");
});
