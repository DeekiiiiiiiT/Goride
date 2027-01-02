import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, expect, test, type Page } from "@playwright/test";
import { login } from "./driver-offline/support/accounts";
import { bill, HARBOUR, keepPackages, putOn, putPackagesBack, sell, setBank, settle, trialDay } from "./planHelpers";

/**
 * "Roam Fleet TEST" on a plugged-in phone: free days, look only and a late bill in the INSTALLED app, which never shows
 * a price, a bill or a way to buy (docs/plans/fleet-packages-by-line.md rule 48). TEST COPY only; all put back.
 * First: node scripts/driver-phone-build.mjs --app=fleet --install, and keep the relay running
 * (TESTCOPY_SLOT=b node scripts/driver-phone-relay.mjs). Then: npx playwright test -c scripts/fleet-real-phone.config.ts
 */
const PKG = "co.roamenterprise.fleet.testcopy", ADB = join(process.env.LOCALAPPDATA ?? "", "Android/Sdk/platform-tools/adb.exe"), PORT = 9336, RELAY = "http://127.0.0.1:54398/__ctl";
const adb = (...a: string[]) => { const r = spawnSync(ADB, a, { encoding: "utf8" }); return `${r.stdout}${r.stderr}`.trim(); };
const sh = (c: string) => adb("shell", c);
const shot = (name: string) => { if (process.env.PK_SHOTS) writeFileSync(join(process.env.PK_SHOTS, `real-${name}.png`), spawnSync(ADB, ["exec-out", "screencap", "-p"], { maxBuffer: 50_000_000 }).stdout); };
const signal = (on: boolean) => fetch(`${RELAY}?signal=${on ? "on" : "off"}`);
let page: Page;

async function start(): Promise<Page> {
  sh(`am force-stop ${PKG}; pm grant ${PKG} android.permission.POST_NOTIFICATIONS; input keyevent 224; monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`);
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => { setTimeout(r, 500); });
    const pid = sh(`pidof ${PKG}`);
    if (!pid) continue;
    adb("forward", `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`);
    const p = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`, { timeout: 4_000 }).then((b) => b.contexts()[0]?.pages()[0], () => undefined);
    if (p) return p;
  }
  throw new Error("Couldn't reach the app");
}
const go = (path: string) => page.evaluate((p) => { window.location.assign(p); }, path);
const plan = () => page.getByTestId("your-plan");
const pop = () => page.getByRole("dialog").last();
const chip = () => page.getByTestId("look-only").filter({ visible: true });
const BUY = /Choose a package|Change package|See the bills?|^Bills$|Pay for another year|^Add Rental|^Add Rideshare/;
/** No price, no bill, no way to buy. */
const clean = async () => { await expect(page.locator("body")).not.toContainText("J$"); await expect(page.getByRole("button", { name: BUY })).toHaveCount(0); };
const yours = async () => { await go("/settings?tab=plan"); await expect(plan()).toBeVisible({ timeout: 45_000 }); };

test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  await signal(true);
  keepPackages(); putPackagesBack(); sell();
  page = await start();
  page.setDefaultTimeout(25_000);
});
test.afterAll(async () => { await signal(true); putPackagesBack(true); adb("forward", "--remove", `tcp:${PORT}`); });

test("1. Sign in", async () => {
  const who = login("fleetOwner"), email = page.locator("#email"), nav = page.getByRole("button", { name: "More" }).or(page.getByRole("link", { name: "More" })).first();
  await expect(email.or(nav).first()).toBeVisible({ timeout: 45_000 });
  if (await email.isVisible()) {
    await email.fill(who.email);
    await page.locator("#password").fill(who.password);
    await page.getByRole("button", { name: "Sign in" }).click();
  }
  await expect(page.locator("#password")).toHaveCount(0, { timeout: 60_000 });
});
test("2. Free days: what they have, told behind the bell, nothing to buy", async () => {
  trialDay(HARBOUR, 24, "rideshare"); await settle();
  await yours();
  await expect(plan()).toContainText(/free days/i);
  await clean();
  shot("free-days");
  await page.getByTestId("alerts-bell").click();
  await expect(page.getByTestId("alerts-list")).toContainText(/Your free days end on/);
  await expect(page.getByTestId("alerts-list").getByRole("button", { name: BUY })).toHaveCount(0);
  shot("free-days-alert");
  sh("input keyevent 4"); // the phone's own Back closes the sheet, not the app
  await expect(page.getByTestId("alerts-list")).toHaveCount(0);
  expect(sh(`pidof ${PKG}`)).not.toBe("");
});
test("3. Look only after the free days: why, and nothing to buy", async () => {
  trialDay(HARBOUR, 45, "rideshare"); await settle();
  await yours();
  await chip().click();
  await expect(pop()).toContainText("Your free days are over.");
  await expect(pop()).toContainText("See and export everything");
  await clean();
  shot("look-only");
  sh("input keyevent 4");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
test("4. A late bill: look only says so, and no bill opens", async () => {
  putOn(HARBOUR, "starter", "rideshare"); setBank(); const id = bill(HARBOUR, 29); await settle();
  for (const path of [`/settings?tab=bills&bill=${id}`, "/settings?tab=bills", "/settings?tab=choose"]) {
    await go(path);
    await expect(plan()).toBeVisible({ timeout: 45_000 });
    await expect(page.getByTestId("bill")).toHaveCount(0);
    await expect(page.getByTestId("choose-plan")).toHaveCount(0);
    await clean();
  }
  await chip().click();
  await expect(pop()).toContainText("A bill is late.");
  await clean();
  shot("late");
});
test("5. No signal: the app stays usable and comes back", async () => {
  await yours();
  await signal(false);
  await go("/settings?tab=plan");
  await expect(plan().or(page.getByRole("button", { name: /try again/i })).first()).toBeVisible({ timeout: 45_000 });
  shot("no-signal");
  await signal(true);
  await yours();
});
test("6. Closed and opened again: still signed in, same answer", async () => {
  page = await start();
  page.setDefaultTimeout(25_000);
  await expect(page.locator("#password")).toHaveCount(0);
  await yours();
  await expect(chip()).toBeVisible({ timeout: 45_000 });
});
