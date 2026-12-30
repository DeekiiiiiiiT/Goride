import { expect, test, type Page, type Route } from "@playwright/test";
import { standIn } from "./plug-stand-in";

/** The garage and the inbox: "nothing yet" only when the server says so, and the normal bottom bar throughout. */
const CAR = { id: "car-1", nickname: "My Roomy", year: 2019, make: "Toyota", model: "Roomy", plate: "7421 KP", chassis: "M900A-0612345", color: null, fuel: null, cc: null, body: null, grade: null, catalogId: null, adding: true, scanned: true, odometer: 210, kmADay: null, addedOn: "2026-12-01" };
const LISTS = [
  { route: "/garage", api: "**/explorer/my-vehicle", tab: "Vehicle", wait: "Loading your vehicle", empty: "Add your vehicle", failed: "Couldn't load your vehicle", none: { vehicle: null }, some: { vehicle: CAR, plan: [], services: [], fills: [], papers: [] }, shows: "My Roomy" },
  { route: "/me/alerts", api: "**/explorer/me/alerts", tab: "", wait: "Loading your alerts", empty: "No alerts yet", failed: "Couldn't load your alerts", none: { rows: [] }, some: { rows: [{ id: "a1", title: "Your place is live", body: "Thanks", kind: "reports", link: null, read_at: null, created_at: "2026-12-01T12:00:00Z" }] }, shows: "Your place is live" },
];
const shot = async (page: Page, name: string) => { if (process.env.PLUG_SHOTS) await page.screenshot({ path: `${process.env.PLUG_SHOTS}/lf-${name}.png` }); };

async function normalBar(page: Page, tab: string) {
  if (!tab) { await expect(page.getByRole("button", { name: "Go back" })).toBeVisible(); return; }
  const bar = page.getByRole("navigation", { name: "Main" });
  await expect(bar.getByRole("button")).toHaveText(tab === "Vehicle" ? [/Home/, /Go/, /Help/, /Vehicle/, /Me/] : [/Home/, /Go/, /Help/, /Me/]);
  await expect(bar.getByRole("button", { name: tab, exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.locator(".rp-body nav")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
}

for (const list of LISTS) {
  const { route, api, tab, wait, empty, failed, none, some, shows } = list, key = tab || "alerts";
  const refuse = (r: Route) => r.fulfill({ status: 500, json: { error: "down" } });
  const failedPage = (page: Page) => page.getByRole("alert").filter({ hasText: failed });

  test.describe(route, () => {
    test.beforeEach(async ({ page }) => { await standIn(page, { persist: true }); });

    test("nothing there: the empty page, with the normal bar", async ({ page }) => {
      await page.goto(`/#${route}`);
      await expect(page.getByRole(tab ? "button" : "heading", { name: empty })).toBeVisible();
      await expect(page.getByRole("alert")).toHaveCount(0);
      await normalBar(page, tab);
      await shot(page, `${key}-empty`);
    });

    test("while loading: the normal bar", async ({ page }) => {
      let let_go = () => {};
      const held = new Promise<void>((done) => { let_go = done; });
      await page.route(api, async (r) => { await held; await r.fulfill({ json: none }); });
      await page.goto(`/#${route}`);
      await expect(page.getByRole("status", { name: wait })).toBeVisible();
      await normalBar(page, tab);
      await shot(page, `${key}-loading`);
      let_go();
      await expect(page.getByRole(tab ? "button" : "heading", { name: empty })).toBeVisible();
    });

    test("the server fails: says so, and Try again works", async ({ page }) => {
      await page.route(api, refuse);
      await page.goto(`/#${route}`);
      await expect(failedPage(page)).toBeVisible();
      await expect(page.getByText(empty)).toHaveCount(0);
      await normalBar(page, tab);
      await shot(page, `${key}-failed`);
      const button = page.getByRole("button", { name: "Try again" });
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(48);
      // The second try has had its answer before the server comes back.
      const second = page.waitForResponse(api); await button.click(); await second;
      await expect(failedPage(page)).toBeVisible();
      await page.unroute(api);
      await page.route(api, (r) => r.fulfill({ json: some }));
      await page.getByRole("button", { name: "Try again" }).click();
      await expect(page.getByText(shows).first()).toBeVisible();
      await expect(failedPage(page)).toHaveCount(0);
    });

    test("signal lost, then back: loads again by itself", async ({ page, context }) => {
      await page.goto("/#/me/settings");
      await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
      await page.waitForLoadState("networkidle");
      await page.route(api, (r) => r.abort("internetdisconnected"));
      await context.setOffline(true);
      await page.evaluate((to) => { location.hash = to; }, route);
      await expect(page.getByRole("alert").filter({ hasText: "No signal" })).toBeVisible();
      await expect(page.getByText(empty)).toHaveCount(0);
      await page.unroute(api);
      await page.route(api, (r) => r.fulfill({ json: some }));
      await context.setOffline(false);
      await expect(page.getByText(shows).first()).toBeVisible();
    });

    test("no answer for 15 seconds: says it couldn't load", async ({ page }) => {
      await page.clock.install();
      const asked = page.waitForRequest(api); await page.route(api, () => new Promise(() => {}));
      await page.goto(`/#${route}`);
      await expect(page.getByRole("status", { name: wait })).toBeVisible();
      await asked; await page.clock.runFor(16_000);
      await expect(failedPage(page)).toBeVisible();
    });

    test("loads, then a second look fails: what was there stays", async ({ page }) => {
      let asked = 0;
      await page.route(api, (r) => (asked++ ? refuse(r) : r.fulfill({ json: some })));
      await page.goto(`/#${route}`);
      await expect(page.getByText(shows).first()).toBeVisible();
      const second = page.waitForResponse(api); await page.evaluate(() => window.dispatchEvent(new Event("online"))); await second;
      await page.waitForTimeout(300);
      await expect(page.getByText(shows).first()).toBeVisible();
      await expect(page.getByText(empty)).toHaveCount(0);
      await shot(page, `${key}-second`);
    });
  });

  test(`${route} signed out: asked to sign in, not told it failed`, async ({ page }) => {
    await standIn(page);
    await page.route(api, (r) => r.fulfill({ status: 400, json: { error: "Sign in" } }));
    await page.goto(`/#${route}`);
    await page.waitForLoadState("networkidle");
    await expect(failedPage(page)).toHaveCount(0);
    await shot(page, `${key}-signedout`);
  });
}

test("signed in, but the sign-in can't be renewed: never told the garage is empty", async ({ page }) => {
  await standIn(page, { persist: true });
  await page.goto("/#/me/settings");
  await page.waitForLoadState("networkidle");
  await page.route("**/auth/v1/**", (r) => r.abort("internetdisconnected"));
  await page.route("**/explorer/my-vehicle", (r) => r.fulfill({ status: 400, json: { error: "Sign in required" } }));
  await page.evaluate(() => {
    const key = "sb-example-auth-plug";
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), expires_at: Math.floor(Date.now() / 1000) - 60 }));
  });
  await page.evaluate(() => { location.hash = "/garage"; });
  await expect(page.getByRole("alert").filter({ hasText: "Couldn't load your vehicle" })).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText("Add your vehicle")).toHaveCount(0);
});
