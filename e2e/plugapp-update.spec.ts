import type { Page } from "@playwright/test";
import { expect, look, test } from "./partnersCheckHelpers";
import { androidPhone, type Phone } from "./phone-signin/androidApp";

/**
 * "A new version is ready" in the installed Roam Plug app. The app runs as in the Android app and a pretend Google Play
 * answers (e2e/phone-signin/androidApp.ts). Google's own window needs a real phone. Admin's side: plugadmin-messages.spec.ts.
 */
const newer = (build = 8, more: Record<string, unknown> = {}) => ({ info: { updateAvailability: 2, currentVersionCode: String(build), availableVersionCode: "10", currentVersionName: "1.0.7", immediateUpdateAllowed: true, ...more } });
const nothing = { info: { updateAvailability: 1, currentVersionCode: "8" } };
const panel = (page: Page) => page.getByRole("dialog", { name: "A new version is ready" });
const must = (page: Page) => page.getByRole("dialog", { name: "Update to keep going" });
const inPanel = (page: Page, name: string) => panel(page).getByRole("button", { name, exact: true });
const atHome = (page: Page) => expect(page.getByRole("group", { name: "Your buttons" })).toBeVisible({ timeout: 20_000 });
const later = (page: Page) => page.evaluate(() => localStorage.getItem("plug-update-later"));
const back = (page: Page) => page.evaluate(() => { const w = window as any; w.Capacitor.fromNative({ callbackId: w.__heard.backButton, pluginId: "App", methodName: "addListener", success: true, save: true, data: { canGoBack: true } }); });
const returned = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
const none = async (page: Page) => { await page.waitForTimeout(1800); await expect(panel(page)).toHaveCount(0); await expect(must(page)).toHaveCount(0); };

type Rules = { minBuild?: number; whatsNew?: string[]; whatsNewBuild?: number } | "down";
/** What Roam Plug Admin > Settings > App holds, answered here so every check has its own. */
async function rules(page: Page, r: Rules) {
  await page.unroute("**/explorer/app-version");
  await page.route("**/explorer/app-version", (route) => (r === "down" ? route.abort() : route.fulfill({ headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, json: { appUpdate: { minBuild: r.minBuild ?? null, whatsNew: r.whatsNew ?? [], whatsNewBuild: r.whatsNewBuild ?? null } } })));
}
const HOME = { started: "foot", ids: ["taxi", "bus", "atm"], trip: true, car: false, changed: true, at: 1 };
async function kept(page: Page, more: Record<string, unknown> = {}) {
  await page.goto("/"); await page.evaluate((all) => { for (const [k, v] of Object.entries(all)) localStorage.setItem(k, JSON.stringify(v)); }, { "plug-started": true, "plug-mine-home": HOME, ...more });
}
async function start(page: Page, path = "/") { await page.goto("about:blank"); await page.goto(path); }
async function open(page: Page, store: Parameters<Phone["play"]>[0], r: Rules = {}, more: Record<string, unknown> = {}): Promise<Phone> {
  const phone = await androidPhone(page); await rules(page, r); await kept(page, more); await phone.play(store); await start(page); await expect(page).toHaveURL(/#\/home$/); return phone;
}

test("look: a newer version: the panel, what is new, and Update hands over to Google Play", async ({ page }) => {
  const phone = await open(page, newer(), { whatsNew: ["Log fuel with one photo", "Your own buttons on Home", "Every bus and its stops"], whatsNewBuild: 9 });
  await expect(panel(page)).toContainText("Every bus and its stops"); const ticks = await panel(page).locator(".rp-tick").evaluateAll((t) => t.map((x) => Math.round(x.getBoundingClientRect().top))); expect(new Set(ticks).size, "a tick beside each line").toBe(3); await page.waitForTimeout(1200); await look(page, "update-panel");
  for (const n of ["Update", "Later"]) { const b = (await inPanel(page, n).boundingBox())!; expect(b.height).toBeGreaterThanOrEqual(48); await expect(inPanel(page, n)).toBeInViewport({ ratio: 1 }); }
  await page.evaluate(() => document.documentElement.classList.add("dark")); await look(page, "update-panel-dark");
  await inPanel(page, "Update").click(); await expect.poll(async () => (await phone.calls("AppUpdate", "performImmediateUpdate")).length).toBe(1); expect(await phone.calls("AppUpdate", "openAppStore")).toHaveLength(0);
});
test("nothing newer: nothing shows, also below the oldest version allowed", async ({ page }) => { await open(page, nothing, { minBuild: 99 }); await atHome(page); await none(page); });
test("Later: gone for today, back tomorrow", async ({ page }) => {
  await open(page, newer()); await inPanel(page, "Later").click(); await expect(panel(page)).toHaveCount(0); expect(await later(page)).toMatch(/^\d{4}-\d\d-\d\d$/); await none(page);
  await start(page); await atHome(page); await none(page);
  await page.evaluate(() => localStorage.setItem("plug-update-later", "2026-01-01")); await start(page); await expect(panel(page)).toBeVisible();
});
test("Back, Escape, the X and a tap outside are all Later; old news is not shown", async ({ page }) => {
  await open(page, newer(9), { whatsNew: ["Old news"], whatsNewBuild: 9 });
  const ways: [string, () => Promise<unknown>][] = [["Back", () => back(page)], ["Escape", () => page.keyboard.press("Escape")], ["X", () => inPanel(page, "Close").click()], ["outside", () => page.mouse.click(200, 110)]];
  for (const [name, shut] of ways) {
    await expect(panel(page), name).toBeVisible(); await expect(panel(page)).not.toContainText("Old news"); await shut(); await expect(panel(page), name).toHaveCount(0); await expect.poll(() => later(page), name).toMatch(/^\d{4}/); await expect(page).toHaveURL(/#\/home$/);
    await page.evaluate(() => localStorage.removeItem("plug-update-later")); await start(page);
  }
});
test("look: too old: a full screen with only Update; Escape, Tab and Back can't get past it", async ({ page }) => {
  const job = { path: "/pins", body: {}, at: "2026-12-30T10:00:00Z" };
  const phone = await open(page, newer(8), { minBuild: 9 }); await expect(must(page)).toBeVisible(); await expect(must(page).getByRole("button")).toHaveCount(1); await expect(must(page)).not.toContainText("saved");
  await page.keyboard.press("Escape"); await page.keyboard.press("Tab"); await page.keyboard.press("Tab"); await expect(must(page).getByRole("button", { name: "Update" })).toBeFocused(); await page.waitForTimeout(1200); await look(page, "update-must");
  await back(page); await expect.poll(async () => (await phone.calls("App", "minimizeApp")).length).toBe(1); await expect(must(page)).toBeVisible();
  await page.keyboard.press("Enter"); await expect.poll(async () => (await phone.calls("AppUpdate", "performImmediateUpdate")).length).toBe(1);
  await page.evaluate((j) => localStorage.setItem("roam-plug-offline", j), JSON.stringify([{ id: "a", ...job }, { id: "b", ...job }])); await start(page); await expect(must(page)).toContainText("2 saved items stay on this phone");
  await page.evaluate(() => document.documentElement.classList.add("dark")); await page.waitForTimeout(1200); await look(page, "update-must-dark");
});
test("exactly the oldest version allowed is fine; settings that can't be read stop nobody", async ({ page }) => {
  await open(page, newer(8), { minBuild: 8 }); await expect(panel(page)).toBeVisible(); await expect(must(page)).toHaveCount(0);
  await rules(page, "down"); await start(page); await expect(panel(page)).toBeVisible(); await expect(must(page)).toHaveCount(0);
});
test("Google says no: Cancel keeps the panel; failing or not allowed opens the store page; no store says so", async ({ page }) => {
  const phone = await open(page, { ...newer(), code: 1 }); const stores = async () => (await phone.calls("AppUpdate", "openAppStore")).length;
  await inPanel(page, "Update").click(); await expect.poll(async () => (await phone.calls("AppUpdate", "performImmediateUpdate")).length).toBe(1); await expect(inPanel(page, "Update")).toBeEnabled(); await expect(panel(page)).toBeVisible(); expect(await stores()).toBe(0);
  await phone.play({ ...newer(), code: 2 }); await inPanel(page, "Update").click(); await expect.poll(stores).toBe(1);
  await phone.play(newer(8, { immediateUpdateAllowed: false })); await expect(inPanel(page, "Update")).toBeEnabled(); await inPanel(page, "Update").click(); await expect.poll(stores).toBe(2);
  await phone.play({ ...newer(8, { immediateUpdateAllowed: false }), fail: ["openAppStore"] }); await expect(inPanel(page, "Update")).toBeEnabled(); await inPanel(page, "Update").click(); await expect(panel(page).getByRole("alert")).toContainText("Couldn't open the store"); await look(page, "update-no-store");
});
test("Google Play can't be asked: nothing shows and the app works", async ({ page }) => {
  await open(page, { ...newer(), fail: ["getAppUpdateInfo"] }, { minBuild: 99 }); await atHome(page); await none(page); await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Me", exact: true }).click(); await expect(page).toHaveURL(/#\/me$/);
});
for (const [name, r] of [["a new version", {}], ["must update", { minBuild: 9 }]] as const) {
  const shown = (page: Page) => (name === "must update" ? must(page) : panel(page));
  test(`${name}: no signal takes it away and it comes back; that isn't Later`, async ({ page, context }) => {
    await open(page, newer(), r); await expect(shown(page)).toBeVisible(); await context.setOffline(true); await expect(shown(page)).toHaveCount(0); expect(await later(page)).toBeNull(); await expect.poll(() => page.evaluate(() => history.state?.usr?.sheet ?? null)).toBeNull(); await context.setOffline(false); await expect(shown(page)).toBeVisible();
  });
  test(`${name} waits: not over another page or an open sheet, then shows on Home`, async ({ page }) => {
    const phone = await open(page, nothing, r); await atHome(page); await page.evaluate(() => { window.location.hash = "/me"; }); await expect(page).toHaveURL(/#\/me$/);
    await phone.play(newer()); await returned(page); await none(page); await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Home" }).click(); await expect(shown(page)).toBeVisible();
    await phone.play(nothing); await start(page); await atHome(page); await page.getByRole("button", { name: "Add", exact: true }).click(); await expect(page.getByRole("dialog", { name: "Your Home" })).toBeVisible();
    await phone.play(newer()); await returned(page); await none(page); await page.getByRole("dialog").getByRole("button", { name: "Done" }).click(); await expect(shown(page)).toBeVisible();
  });
}
test("an alert opens another page over the panel: not Later, it's there again on Home", async ({ page }) => {
  await open(page, newer()); await expect(panel(page)).toBeVisible(); await page.evaluate(() => { window.location.hash = "/me/settings"; }); await expect(panel(page)).toHaveCount(0); expect(await later(page)).toBeNull(); await page.evaluate(() => { window.location.hash = "/home"; }); await expect(panel(page)).toBeVisible();
});
test("a new driver is asked for their vehicle first, then about the update; never both", async ({ page }) => {
  await open(page, newer(), {}, { "plug-mine-home": { ...HOME, started: "drive", ids: ["fuel", "tolls", "mechanic"], trip: false, car: true }, "plug-mine-add-sheet": "due" });
  await expect(page.getByRole("dialog", { name: "Add your vehicle" })).toBeVisible({ timeout: 9000 }); await none(page); await expect(page.getByRole("dialog")).toHaveCount(1); await page.getByRole("dialog").getByRole("button", { name: "Later" }).click(); await expect(panel(page)).toBeVisible(); await expect(page.getByRole("dialog")).toHaveCount(1);
});
test("a new driver who must update: their first question doesn't open behind it, and is still owed", async ({ page }) => {
  await open(page, newer(), { minBuild: 9 }, { "plug-mine-home": { ...HOME, started: "drive", ids: ["fuel", "tolls", "mechanic"], trip: false, car: true }, "plug-mine-add-sheet": "due" });
  await expect(must(page)).toBeVisible(); await page.waitForTimeout(2500); await expect(page.getByRole("dialog")).toHaveCount(1); expect(await page.evaluate(() => localStorage.getItem("plug-mine-add-sheet"))).toBe('"due"');
});
test("too old stops at Welcome as well, but never over signing in; a plain new version waits for Home", async ({ page }) => {
  const phone = await androidPhone(page); await rules(page, { minBuild: 9 }); await page.goto("/"); await phone.play(newer()); await start(page); await expect(must(page)).toBeVisible(); await expect(page).toHaveURL(/#\/welcome$/);
  await start(page, "/#/signin"); await expect(page.getByRole("textbox", { name: "Email" })).toBeVisible(); await none(page);
  await rules(page, {}); await start(page); await expect(page.getByRole("button", { name: "Pedestrian" })).toBeVisible(); await none(page); await page.getByRole("button", { name: "Pedestrian" }).click(); await expect(panel(page)).toBeVisible();
});
test("the website never asks", async ({ page }) => { await kept(page); await page.evaluate(() => localStorage.setItem("__play", '{"info":{"updateAvailability":2}}')); await start(page); await atHome(page); await none(page); });
test("what Admin saved reaches the phone, with nobody signed in", async ({ page }) => {
  const phone = await androidPhone(page); await kept(page); await phone.play(newer()); const told = page.waitForResponse("**/explorer/app-version"); await start(page); const r = await told; expect(r.status()).toBe(200); expect(Object.keys((await r.json()).appUpdate).sort()).toEqual(["minBuild", "whatsNew", "whatsNewBuild"]); await expect(panel(page).or(must(page))).toBeVisible();
});
