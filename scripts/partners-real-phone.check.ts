/**
 * Drives "Plug Partners TEST" on the plugged-in phone (plan §16.23, the scenarios marked R). Fake people and stores only.
 *   node scripts/partners-phone-build.mjs --slot=b            build and install it first; the phone stays unlocked
 *   TESTCOPY_SLOT=b node node_modules/@playwright/test/cli.js test -c scripts/partners-real-phone.config.ts
 * It never sends anything: share, print and WhatsApp windows are opened and closed again.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { _android, expect, test, type AndroidDevice, type Page } from "@playwright/test";
import { TESTCOPY_API } from "../e2e/testcopySlot";
import { btn, lit, menu, sBtn, sha, sheet, sql, store, toast, type Person } from "../e2e/partnersCheckHelpers";

const PKG = "co.roam.plug.partners.testcopy"; const RETURN = `${PKG}://login`;
const exe = join(process.env.LOCALAPPDATA ?? "", "Android/Sdk/platform-tools/adb.exe"); const ADB = existsSync(exe) ? exe : "adb";
const adb = (...a: string[]) => { const r = spawnSync(ADB, a, { encoding: "utf8" }); return `${r.stdout}${r.stderr}`.trim(); };
const sh = (c: string) => adb("shell", c);
const inFront = () => /mCurrentFocus=Window\{\S+ \S+ ([^\s/]+)\/([^\s}]+)/.exec(sh("dumpsys window | grep mCurrentFocus"))?.slice(1, 3).join("/") ?? "";
/** Another app's window is really in front, not just "nothing yet". */
const OTHER = new RegExp(`^(?!${PKG.replace(/\./g, "\\.")})[\\w.]+/.`);
const port = new URL(TESTCOPY_API).port;
const signal = (on: boolean) => adb(...(on ? ["reverse", `tcp:${port}`, `tcp:${port}`] : ["reverse", "--remove", `tcp:${port}`]));
const back = () => sh("input keyevent 4");
let device: AndroidDevice; let page: Page;
const wait = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
async function attach() { const v = await device.webView({ pkg: PKG }, { timeout: 15_000 }); page = await v.page(); page.setDefaultTimeout(10_000); }
async function start(data?: string) { sh(`am start -W -n ${PKG}/co.roam.plug.partners.MainActivity${data ? ` -a android.intent.action.VIEW -d '${data}'` : ""}`); }
async function restart(data?: string) { sh(`am force-stop ${PKG}`); await wait(700); await start(data); await wait(1500); await attach(); }
async function signIn(who: Person) {
  await page.getByLabel("Email").fill(who.email); await page.getByLabel("Password", { exact: true }).fill(who.password); await btn(page, "Sign in").last().click(); await expect(page.getByLabel("Email")).toHaveCount(0);
}
const go = (path: string) => page.evaluate((p) => { window.history.pushState({ idx: 1 }, "", p); window.dispatchEvent(new PopStateEvent("popstate", { state: { idx: 1 } })); }, path);

test.describe.configure({ mode: "default" });
test.beforeAll(async () => { const all = await _android.devices(); if (!all.length) throw new Error("No phone is plugged in."); device = all[0]; });
test.beforeEach(async () => { signal(true); sh(`pm clear ${PKG}`); await restart(); });
test.afterAll(async () => { signal(true); await device?.close(); });

test("r1: first opening with nothing to connect to: letters, icons, sign-in page", async () => {
  signal(false); sh(`pm clear ${PKG}`); await restart(); await expect(btn(page, "Sign in").last()).toBeVisible();
  expect(await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter((f) => f.status === "loaded").length; })).toBeGreaterThan(1);
});
test("r2, r3: wrong password, sign in, close and reopen, sign out", async () => {
  const s = await store(); await s.item({}); await page.getByLabel("Email").fill(s.owner.email); await page.getByLabel("Password", { exact: true }).fill("Wrong-Password1"); await btn(page, "Sign in").last().click(); await expect(page.getByText(/don't match|isn't right|wrong/i).first()).toBeVisible();
  await signIn(s.owner); await expect(page.getByLabel("Stock at a glance")).toBeVisible(); await wait(2500); await restart(); await expect(page.getByLabel("Stock at a glance")).toBeVisible();
  await go("/account"); await expect(page.getByText(/^1\.0\./).first()).toBeVisible(); await btn(page, "Sign out").first().click(); await expect(page.getByLabel("Email")).toBeVisible(); await restart(); await expect(page.getByLabel("Email")).toBeVisible();
});
test("r2: Google opens over the app; Back returns; a stopped sign-in says so", async () => {
  await btn(page, /Google/).click(); await expect.poll(inFront, { timeout: 12_000 }).toMatch(OTHER); await wait(1500); console.log("      google:", inFront()); back(); await expect.poll(inFront).toContain(PKG); await expect(btn(page, /Google/)).toBeEnabled();
  await start(`${RETURN}?error=access_denied`); await expect(page.getByText("That sign-in stopped. Try again.")).toBeVisible();
});
test("r5: an invite link opens the invite, closed and open", async () => {
  const s = await store(); const r = await s.must("POST", "/invites", { email: `real-${s.id.slice(0, 8)}@local.test`, role: "staff" }); const t = sha(s.id); sql(`update partners.invite set token_hash = ${lit(sha(t))} where id = ${lit(r.inviteId)}`);
  await restart(`https://partners.roamplug.app/invite#${t}`); await expect(page.getByText(s.name).first()).toBeVisible(); await restart(); await start(`https://partners.roamplug.app/invite#${t}`); await expect(page.getByText(s.name).first()).toBeVisible();
});
test("r6: clear of the clock and the buttons; the keyboard doesn't cover the field", async () => {
  const [t, b] = await page.evaluate(() => { const e = document.createElement("div"); e.style.cssText = "position:fixed;padding-top:var(--safe-t);padding-bottom:var(--safe-b)"; document.body.append(e); const c = getComputedStyle(e); const r = [parseFloat(c.paddingTop), parseFloat(c.paddingBottom)]; e.remove(); return r; }); console.log("      bars", t, b); expect(t).toBeGreaterThan(10); expect(b).toBeGreaterThan(10);
  const s = await store(); await s.item({ name: "Oil filter" }); await signIn(s.owner); await expect(page.getByLabel("Stock at a glance")).toBeVisible(); const tall = await page.evaluate(() => window.visualViewport!.height); await btn(page, "Sell").last().click(); await sheet(page).getByRole("searchbox").fill("oil"); await sheet(page).getByText("Oil filter").first().click(); const note = sheet(page).getByLabel("Note"); const at = (await note.boundingBox())!; const k = await page.evaluate(() => devicePixelRatio); sh(`input tap ${Math.round((at.x + 40) * k)} ${Math.round((at.y + at.height / 2) * k)}`); await wait(2000);
  const now = await page.evaluate(() => window.visualViewport!.height); console.log("      height", tall, "with keyboard", now); expect(now).toBeLessThan(tall - 100); const y = (await note.boundingBox())!; expect(y.y + y.height).toBeLessThanOrEqual(now + 1);
});
test("r7: the phone's Back: keyboard, sheet, page, Home, out", async () => {
  const s = await store(); await s.item({}); await signIn(s.owner); await expect(page.getByLabel("Stock at a glance")).toBeVisible(); await btn(page, "Sell").last().click(); await expect(sheet(page)).toBeVisible(); await wait(800); if (/mInputShown=true/.test(sh("dumpsys input_method | grep mInputShown"))) { back(); await wait(600); } back(); await expect(sheet(page)).toHaveCount(0);
  await page.getByRole("link", { name: "Stock", exact: true }).first().click(); await expect(page.getByRole("heading", { name: "Stock" }).first()).toBeVisible(); back(); await expect(page.getByLabel("Stock at a glance")).toBeVisible(); back(); await expect.poll(inFront).toMatch(OTHER); await start(); await expect(page.getByLabel("Stock at a glance")).toBeVisible();
});
test("r8: the camera: Android asks, refused, then allowed and it runs", async () => {
  const s = await store(); await s.item({}); await signIn(s.owner); await btn(page, "Scan with the camera").first().click(); await expect.poll(inFront).toContain("permission"); back(); await wait(500); await expect.poll(inFront).toContain(PKG);
  console.log("      grant:", sh(`pm grant ${PKG} android.permission.CAMERA`) || "ok"); await restart(); await btn(page, "Scan with the camera").first().click(); await expect(page.locator("[data-camera]").getByText("Point at the barcode")).toBeVisible({ timeout: 20_000 });
  expect(await page.evaluate(() => { const v = document.querySelector("video"); return !!v && v.videoWidth > 0 && !v.paused; })).toBe(true); back(); await expect(page.locator("[data-camera]")).toHaveCount(0);
});
test("r10: print opens Android's print window for a receipt and labels", async () => {
  const s = await store(); const id = await s.item({ name: "Oil filter" }); await s.sell([[id, 1]]); await signIn(s.owner); await go("/moves"); await btn(page, "Options for this move").first().click(); await page.getByRole("menuitem", { name: "See sale" }).click(); await sBtn(page, /Receipt/).click(); await sBtn(page, /^Print/).click(); await expect.poll(inFront, { timeout: 15_000 }).toMatch(/print/i); await wait(2500); back(); await expect.poll(inFront).toContain(PKG);
  await go(`/labels?item=${id}`); const print = btn(page, /^Print/).last(); await expect(print).toBeEnabled(); await print.click(); await expect.poll(inFront, { timeout: 15_000 }).toMatch(/print/i); await wait(2500); back(); await expect.poll(inFront).toContain(PKG); await expect(page.getByText(/didn't open/)).toHaveCount(0);
});
test("r11: the stock file opens the share window; closing it is no error", async () => {
  const s = await store(); await s.item({}); await signIn(s.owner); await go("/stock"); await menu(page, "Download"); await expect.poll(inFront, { timeout: 15_000 }).toMatch(OTHER); console.log("      share:", inFront()); await wait(800); back(); await expect.poll(inFront).toContain(PKG); await expect(page.getByText(/couldn't|wasn't/)).toHaveCount(0);
});
test("r14: sold with no connection, closed, reopened, connected: sent once", async () => {
  const s = await store(); const id = await s.item({ name: "Oil filter" }); await signIn(s.owner); await expect(page.getByLabel("Stock at a glance")).toBeVisible(); await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("partners-kept:"))), { timeout: 20_000 }).toBe(true); await wait(2500);
  signal(false); await restart(); await expect(page.getByText("You're offline. You can still sell.")).toBeVisible({ timeout: 20_000 }); await page.getByRole("searchbox", { name: "Scan a barcode or search parts" }).first().fill("oil"); await btn(page, "Sell Oil filter").click(); await sBtn(page, "Save sale").click(); await toast(page, /Saved on this/);
  // Killed at once, as when the battery goes.
  await restart(); await expect(page.getByRole("link", { name: /Offline sales/ })).toContainText("1 to send"); signal(true); await expect.poll(() => s.count(id), { timeout: 40_000 }).toBe(3); await wait(2000); expect(Number(sql(`select count(*) from partners.sale where business_id = ${lit(s.id)}`))).toBe(1);
});
test("r17: a build without its Firebase file stays up, and Morning alerts says so plainly", async () => {
  const s = await store(); await s.item({ count: 1, lowStockAt: 5 }); await signIn(s.owner); await go("/reorder"); await menu(page, "Morning alerts"); await expect(sheet(page).getByText("Morning alerts").first()).toBeVisible(); await expect(sheet(page).getByText(/Notifications are off for this app|Alerts don't work on this phone/).or(sheet(page).getByRole("switch", { name: "Alert my phone" })).first()).toBeVisible(); expect(inFront()).toContain(PKG);
});
/** Only with UPDATE=1: installs the last built app over this one. The phone may ask "Install via USB?": tap Install. */
test("r36: an update over the top: still signed in, the waiting sale kept and sent", async () => {
  test.skip(process.env.UPDATE !== "1", "UPDATE=1 installs the app again"); test.setTimeout(150_000);
  const s = await store(); const id = await s.item({ name: "Oil filter" }); await signIn(s.owner); await expect(page.getByLabel("Stock at a glance")).toBeVisible(); await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("partners-kept:"))), { timeout: 20_000 }).toBe(true); await wait(2500);
  signal(false); await restart(); await expect(page.getByText("You're offline. You can still sell.")).toBeVisible({ timeout: 20_000 }); await page.getByRole("searchbox", { name: "Scan a barcode or search parts" }).first().fill("oil"); await btn(page, "Sell Oil filter").click(); await sBtn(page, "Save sale").click(); await toast(page, /Saved on this/); await wait(2500);
  const said = adb("install", "-r", join(process.env.USERPROFILE ?? "", ".roam-testcopy/plug-partners-test.apk")); console.log("      install:", said.split("\n").pop()); expect(said).toContain("Success");
  await start(); await wait(2000); await attach(); await expect(page.getByRole("link", { name: /Offline sales/ })).toContainText("1 to send", { timeout: 20_000 }); signal(true); await expect.poll(() => s.count(id), { timeout: 40_000 }).toBe(3);
});
