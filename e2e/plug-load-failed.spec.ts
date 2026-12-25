import { expect, test, type Page, type Route } from "@playwright/test";
import { standIn } from "./plug-stand-in";

/** The garage and the inbox: "nothing yet" only when the server says so, and the normal bottom bar throughout. */
const LISTS = [
  { route: "/garage", api: "**/explorer/garage", key: "vehicles", tab: "Vehicle", empty: "No vehicles yet", failed: "Couldn't load your garage", row: { id: "car-1", nickname: "My Roomy", make: "Toyota", model: "Roomy", year: 2019 }, shows: "My Roomy" },
  { route: "/inbox", api: "**/explorer/notifications", key: "notifications", tab: "Me", empty: "Nothing waiting", failed: "Couldn't load your inbox", row: { title: "Your place is live", body: "Thanks", kind: "place" }, shows: "Your place is live" },
];
const shot = async (page: Page, name: string) => { if (process.env.PLUG_SHOTS) await page.screenshot({ path: `${process.env.PLUG_SHOTS}/lf-${name}.png` }); };

async function normalBar(page: Page, tab: string) {
  const bar = page.locator("[data-plug-tabs]");
  await expect(bar.getByRole("button")).toHaveText(tab === "Vehicle" ? [/Nearby/, /Go/, /Help/, /Vehicle/, /Me/] : [/Nearby/, /Go/, /Help/, /Me/]);
  await expect(bar.getByRole("button", { name: tab, exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.locator("[data-plug-scroll] nav")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
}

for (const list of LISTS) {
  const { route, api, key, tab, empty, failed, row, shows } = list;
  const refuse = (r: Route) => r.fulfill({ status: 500, json: { error: "down" } });
  const failedPage = (page: Page) => page.getByRole("alert").filter({ hasText: failed });

  test.describe(route, () => {
    test.beforeEach(async ({ page }) => { await standIn(page, { persist: true }); });

    test("nothing there: the empty page, with the normal bar", async ({ page }) => {
      await page.goto(`/#${route}`);
      await expect(page.getByRole("heading", { name: empty })).toBeVisible();
      await expect(page.getByRole("alert")).toHaveCount(0);
      await normalBar(page, tab);
      await shot(page, `${key}-empty`);
    });

    test("while loading: the normal bar", async ({ page }) => {
      let let_go = () => {};
      const held = new Promise<void>((done) => { let_go = done; });
      await page.route(api, async (r) => { await held; await r.fulfill({ json: { [key]: [] } }); });
      await page.goto(`/#${route}`);
      await expect(page.locator('[data-plug-screen="15b-explore-loading.html"]')).toBeVisible();
      await normalBar(page, tab);
      await shot(page, `${key}-loading`);
      let_go();
      await expect(page.getByRole("heading", { name: empty })).toBeVisible();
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
      await page.route(api, (r) => r.fulfill({ json: { [key]: [row] } }));
      await page.getByRole("button", { name: "Try again" }).click();
      await expect(page.getByText(shows).first()).toBeVisible();
      await expect(failedPage(page)).toHaveCount(0);
    });

    test("signal lost, then back: loads again by itself", async ({ page, context }) => {
      await page.goto("/#/settings");
      await expect(page.locator("[data-plug-tabs]")).toBeVisible();
      await page.waitForLoadState("networkidle");
      await page.route(api, (r) => r.abort("internetdisconnected"));
      await context.setOffline(true);
      await page.evaluate((to) => { location.hash = to; }, route);
      await expect(failedPage(page)).toBeVisible();
      await expect(page.getByText(empty)).toHaveCount(0);
      await page.unroute(api);
      await page.route(api, (r) => r.fulfill({ json: { [key]: [row] } }));
      await context.setOffline(false);
      await expect(page.getByText(shows).first()).toBeVisible();
    });

    test("no answer for 15 seconds: says it couldn't load", async ({ page }) => {
      await page.clock.install();
      const asked = page.waitForRequest(api); await page.route(api, () => new Promise(() => {}));
      await page.goto(`/#${route}`);
      await expect(page.locator('[data-plug-screen="15b-explore-loading.html"]')).toBeVisible();
      await asked; await page.clock.runFor(16_000);
      await expect(failedPage(page)).toBeVisible();
    });

    test("loads, then the page's own second look fails: never says it is empty", async ({ page }) => {
      let asked = 0;
      await page.route(api, (r) => (asked++ ? refuse(r) : r.fulfill({ json: { [key]: [row] } })));
      await page.goto(`/#${route}`);
      await expect(page.getByRole("alert")).toContainText(/Could(n't| not) load/);
      await expect(page.getByText(/Inbox is empty|No new alerts|No cars in this garage|No vehicles yet/)).toHaveCount(0);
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
  await page.goto("/#/settings");
  await page.waitForLoadState("networkidle");
  await page.route("**/auth/v1/**", (r) => r.abort("internetdisconnected"));
  await page.route("**/explorer/garage", (r) => r.fulfill({ status: 400, json: { error: "Sign in required" } }));
  await page.evaluate(() => {
    const key = "sb-example-auth-plug";
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), expires_at: Math.floor(Date.now() / 1000) - 60 }));
  });
  await page.evaluate(() => { location.hash = "/garage"; });
  await expect(page.getByRole("alert").filter({ hasText: "Couldn't load your garage" })).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText("No vehicles yet")).toHaveCount(0);
});
