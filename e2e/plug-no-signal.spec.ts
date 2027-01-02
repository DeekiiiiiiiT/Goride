import { expect, test, type Page, type Route } from "@playwright/test";
import { standIn } from "./plug-stand-in";

/** Opening Roam Plug signed in, with no signal or the server down: say so, never sign anyone out. */
const KEY = "sb-example-auth-plug";
const JOIN = "**/explorer/join";
const page_ = (page: Page) => page.getByRole("alert").filter({ hasText: /No signal|Couldn't (open Roam Plug|load your vehicle)/ });
const again = (page: Page) => page_(page).getByRole("button", { name: "Try again" });
const drop = (r: Route) => r.abort("internetdisconnected");
const signedIn = (page: Page) => page.evaluate((key) => Boolean(localStorage.getItem(key)), KEY);
const shot = async (page: Page, name: string) => { if (process.env.PLUG_SHOTS) await page.screenshot({ path: `${process.env.PLUG_SHOTS}/ns-${name}.png` }); };

/** The saved sign-in is a day old, as when the app is opened the next morning. */
async function oldSignIn(page: Page) {
  await page.addInitScript((key) => {
    const saved = JSON.parse(localStorage.getItem(key) || "null");
    if (saved) localStorage.setItem(key, JSON.stringify({ ...saved, expires_at: Math.floor(Date.now() / 1000) - 86_400 }));
  }, KEY);
}
async function opens(page: Page) {
  await expect(page_(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add your vehicle" })).toBeVisible();
  expect(await signedIn(page)).toBe(true);
}
/** The page says it couldn't load, with a way to try again. The rest of the app stays open. */
async function blocked(page: Page) {
  await expect(page_(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);
  await expect(page.getByText("Failed to fetch")).toHaveCount(0);
  expect((await again(page).boundingBox())!.height).toBeGreaterThanOrEqual(48);
  expect(await signedIn(page)).toBe(true);
}

test("no signal: No connection, Try again keeps trying, then opens the same page", async ({ page }) => {
  await standIn(page, { persist: true });
  await page.route("**/explorer/**", drop);
  await page.goto("/#/garage");
  await blocked(page);
  await shot(page, "offline");
  await again(page).click();
  await blocked(page);
  await page.unroute("**/explorer/**", drop);
  await again(page).click();
  await opens(page);
});

test("signal comes back: opens by itself", async ({ page }) => {
  await standIn(page, { persist: true });
  await page.route("**/explorer/**", drop);
  await page.goto("/#/garage");
  await blocked(page);
  await page.unroute("**/explorer/**", drop);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await opens(page);
});

test("from the opening page: straight to Home, signal or not", async ({ page }) => {
  await page.addInitScript(() => { if (localStorage.getItem("plug-driving") === null) localStorage.setItem("plug-driving", "false"); }); // said Pedestrian before
  await standIn(page, { persist: true });
  await page.route(JOIN, drop);
  await page.goto("/");
  await expect(page).toHaveURL(/#\/home$/);
  await page.getByRole("button", { name: "Taxi", exact: true }).click();
  await expect(page.locator("[data-live-row=place]").first()).toBeVisible();
  await expect(page_(page)).toHaveCount(0);
  expect(await signedIn(page)).toBe(true);
});

test("the server is down: says it couldn't open, and can be tried again", async ({ page }) => {
  await standIn(page, { persist: true });
  const down = (r: Route) => r.fulfill({ status: 503, json: { error: "down" } });
  await page.route(JOIN, down);
  await page.goto("/#/garage");
  await blocked(page);
  await page.unroute(JOIN, down);
  await again(page).click();
  await opens(page);
});

test("no answer for 15 seconds, then a late one: opens by itself", async ({ page }) => {
  await page.clock.install();
  await standIn(page, { persist: true });
  let answer = () => {};
  const held = new Promise<void>((done) => { answer = done; });
  await page.route(JOIN, async (r) => { await held; await r.fulfill({ json: { ok: true, displayName: "Test Driver" } }); });
  await page.goto("/#/garage");
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await page.clock.runFor(16_000);
  await blocked(page);
  answer();
  await opens(page);
});

for (const [name, status, error] of [["the wrong kind of account", 403, "This account can't use Plug"], ["a sign-in the server refuses", 400, "Sign in required"]] as const) {
  test(`${name}: still told so, with Sign out`, async ({ page }) => {
    await standIn(page, { persist: true });
    await page.route(JOIN, (r) => r.fulfill({ status, json: { error } }));
    await page.goto("/#/garage");
    await expect(page.getByText(error)).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
    await expect(page_(page)).toHaveCount(0);
  });
}

test("a day-old sign-in with no signal: still signed in, and opens when connected", async ({ page }) => {
  await standIn(page, { persist: true });
  await oldSignIn(page);
  await page.route("**/auth/v1/**", drop);
  await page.goto("/#/garage");
  await expect(page_(page)).toBeVisible({ timeout: 20_000 });
  await blocked(page);
  await again(page).click();
  await blocked(page);
  await page.unroute("**/auth/v1/**", drop);
  await again(page).click();
  await opens(page);
});

test("a day-old sign-in, phone says it's offline: No connection within seconds, not the welcome page", async ({ page }) => {
  await page.addInitScript(() => { if (localStorage.getItem("plug-driving") === null) localStorage.setItem("plug-driving", "false"); }); // said Pedestrian before
  await standIn(page, { persist: true });
  await oldSignIn(page);
  await page.addInitScript(() => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false }));
  await page.route("**/auth/v1/**", drop);
  await page.route("**/explorer/**", drop);
  await page.goto("/");
  await expect(page).toHaveURL(/#\/home$/, { timeout: 4_000 });
  await page.goto("/#/garage");
  await expect(page_(page)).toBeVisible({ timeout: 4_000 });
  await blocked(page);
  await page.waitForTimeout(2_000);
  await expect(page).not.toHaveURL(/welcome/);
});

test("a sign-in that has ended for good: signed out as before", async ({ page }) => {
  await standIn(page, { persist: true });
  await oldSignIn(page);
  await page.route("**/auth/v1/token**", (r) => r.fulfill({ status: 400, json: { error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" } }));
  await page.goto("/#/me");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(page_(page)).toHaveCount(0);
});

test("not signed in, no signal: the page isn't blocked", async ({ page }) => {
  await standIn(page);
  await page.route("**/explorer/**", drop);
  await page.goto("/");
  await expect(page).toHaveURL(/#\/welcome$/);
  await expect(page_(page)).toHaveCount(0);
});

test("a fuel log saved offline is sent once, not again when the pages reload", async ({ page }) => {
  await standIn(page, { persist: true });
  await page.addInitScript(() => localStorage.setItem("roam-plug-offline", JSON.stringify([{ id: "job-1", path: "/fuel-logs", body: { litres: 10 }, at: new Date().toISOString() }])));
  let sent = 0;
  await page.route("**/explorer/fuel-logs", async (r) => {
    if (r.request().method() !== "POST") return r.fallback();
    sent += 1;
    await new Promise((done) => setTimeout(done, 500));
    await r.fulfill({ json: { ok: true } });
  });
  await page.route(JOIN, drop);
  await page.goto("/#/garage");
  await blocked(page);
  await page.unroute(JOIN, drop);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await opens(page);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("roam-plug-offline"))).toBe("[]");
  expect(sent).toBe(1);
});

test("the sign-in runs out while cut off: renewed, not told to sign out", async ({ page }) => {
  await standIn(page, { persist: true });
  await page.route(JOIN, (r) => (r.request().headers().authorization?.includes("test-access-token") ? drop(r) : r.fulfill({ status: 400, json: { error: "Sign in required" } })));
  await page.route("**/auth/v1/token**", drop);
  await page.goto("/#/garage");
  await blocked(page);
  await page.evaluate((key) => {
    const saved = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...saved, expires_at: Math.floor(Date.now() / 1000) - 60 }));
  }, KEY);
  await page.unroute("**/auth/v1/token**", drop);
  await page.unroute(JOIN);
  await page.route(JOIN, (r) => (r.request().headers().authorization?.includes("test-access-token") ? r.fallback() : r.fulfill({ status: 400, json: { error: "Sign in required" } })));
  await again(page).click();
  await opens(page);
});

test("the server keeps failing for one account: Try again, and a way to sign out", async ({ page }) => {
  await standIn(page, { persist: true });
  await page.route(JOIN, (r) => r.fulfill({ status: 400, json: { error: "Could not open Roam Plug" } }));
  await page.goto("/#/garage");
  await expect(page_(page)).toContainText("Couldn't open Roam Plug");
  await expect(again(page)).toBeVisible();
  await page_(page).getByRole("button", { name: "Sign out" }).click();
  await expect(page_(page)).toHaveCount(0);
  expect(await signedIn(page)).toBe(false);
});

test("no signal: what was near last time can still be opened", async ({ page }) => {
  await standIn(page, { persist: true });
  await page.goto("/#/nearby");
  await expect(page.getByText("Total Half Way Tree").first()).toBeVisible();
  await page.route("**/explorer/**", drop);
  await page.route("**/platform-catalog/**", drop);
  await page.goto("/#/garage");
  // Nearby asks for the car too. When that answer came in time, Vehicle opens from it, which is right; here it never came.
  await page.evaluate(() => { for (const key of Object.keys(localStorage)) if (key.endsWith("vehicle")) localStorage.removeItem(key); });
  await page.reload();
  await blocked(page);
  await shot(page, "stations-button");
  await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Home" }).click();
  await page.goto("/#/nearby");
  await expect(page_(page)).toHaveCount(0);
  await expect(page.getByText("Total Half Way Tree").first()).toBeVisible();
  await shot(page, "stations");
  await page.unroute("**/explorer/**", drop);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.goto("/#/garage");
  await opens(page);
});
