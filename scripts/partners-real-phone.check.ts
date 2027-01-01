/**
 * Drives "Plug Partners TEST" on the plugged-in phone (plan §16.23, the scenarios marked R). Fake people and stores only.
 *   node scripts/partners-phone-build.mjs --slot=b            build and install it first; the phone stays unlocked (its screen sleeps after 2 minutes without a touch)
 *   TESTCOPY_SLOT=b node node_modules/@playwright/test/cli.js test -c scripts/partners-real-phone.config.ts
 * It never sends anything: share, print and WhatsApp windows are opened and closed again.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { _android, expect, test, type AndroidDevice, type Page } from "@playwright/test";
import { TESTCOPY_API } from "../e2e/testcopySlot";
import { btn, lit, menu, sBtn, sha, sheet, sql, store, toast, type Person } from "../e2e/partnersCheckHelpers";
import { driver, garage, order, orderPhoto, putAway, stateOf } from "../e2e/mechanicsHelpers";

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
async function attach() {
  // The tool sometimes misses an app that was just restarted: a fresh look finds it. If the app itself had stopped, this says so.
  for (let turn = 0; ; turn++) {
    try { const v = await device.webView({ pkg: PKG }, { timeout: 6000 }); page = await v.page(); page.setDefaultTimeout(10_000); return; } catch (e) {
      const pid = sh(`pidof ${PKG}`); const crashed = sh("logcat -d -b crash -t 40").includes(PKG);
      console.log(`      attach again: running ${pid || "no"}, in front ${inFront()}, crashed ${crashed}`); if (turn > 2 || !pid || crashed) throw e; await wait(1500);
      await device.close(); device = (await _android.devices())[0];
    }
  }
}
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
/** Taps what the phone itself shows (Android's own question, the list of messages), by its words or its id. */
async function tap(what: RegExp) {
  let seen = "";
  for (let i = 0; i < 8; i++) {
    sh("uiautomator dump /sdcard/plug-partners-ui.xml"); const x = sh("cat /sdcard/plug-partners-ui.xml; rm -f /sdcard/plug-partners-ui.xml"); seen = [...x.matchAll(/ (?:text|resource-id)="([^"]+)"/g)].map((m) => m[1]).join(" | ").slice(0, 600);
    const n = (x.match(/<node [^>]*>/g) ?? []).find((v) => what.test(`${/ text="([^"]*)"/.exec(v)?.[1]} ${/resource-id="([^"]*)"/.exec(v)?.[1]}`)); const b = n && /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(n);
    if (b) { sh(`input tap ${(+b[1] + +b[3]) / 2} ${(+b[2] + +b[4]) / 2}`); return; } await wait(700);
  }
  throw new Error(`Not on the phone's screen: ${what}. ${seen}`);
}
/** Google delivers it, sent with the owner's own gcloud sign-in; the same message as the server's (_shared/fcmSend.ts, morningPush). */
async function google(token: string, title: string, body: string, business: string, job?: string) {
  const key = spawnSync("gcloud", ["auth", "print-access-token"], { encoding: "utf8", shell: true }).stdout.trim();
  const r = await fetch("https://fcm.googleapis.com/v1/projects/roam-rush/messages:send", { method: "POST", headers: { Authorization: `Bearer ${key}`, "x-goog-user-project": "roam-rush", "Content-Type": "application/json" }, body: JSON.stringify({ message: { token, notification: { title, body }, data: { url: job ? `/jobs/${job}?business=${business}` : `/reorder?business=${business}` }, android: job ? { priority: "HIGH", ttl: "1800s", notification: { channel_id: "jobs", tag: `job-${job}` } } : { priority: "NORMAL", ttl: "10800s", notification: { channel_id: "reorder", tag: `reorder-${business}` } } } }) });
  if (!r.ok) throw new Error(`Google: ${r.status} ${(await r.text()).slice(0, 300)}`);
}
/** This app's messages on the phone now. */
const messages = () => sh("dumpsys notification --noredact").split("NotificationRecord(").slice(1).filter((n) => n.includes(`pkg=${PKG}`) && /android\.title=/.test(n)).map((n) => `${/android\.title=\w* ?\(?([^)\n]*)/.exec(n)?.[1]}|${/android\.text=\w* ?\(?([^)\n]*)/.exec(n)?.[1]}|${/channel=(\w+)/.exec(n)?.[1]}`);
const tokenOf = (who: Person) => sql(`select token from partners.phone where user_id = ${lit(who.id)}`);
const isOn = (who: Person) => sql(`select morning_push from partners.member where user_id = ${lit(who.id)}`);
async function lowStore() { const s = await store(); await s.item({ name: "Brake pads", count: 1, lowStockAt: 5 }); await signIn(s.owner); await go("/reorder"); return s; }

test("r17: refused on the phone: the switch stays off, Open settings opens this app's page, allowed there turns it on", async () => {
  const s = await lowStore(); await sBtn(page, "Turn on").click(); await expect.poll(inFront).toContain("permission"); await tap(/permission_deny|^Don.?t allow/i); await expect(sheet(page).getByText("Notifications are off for this app.")).toBeVisible(); expect(isOn(s.owner)).toBe("f");
  await sBtn(page, "Open settings").click(); await expect.poll(inFront).toMatch(OTHER); console.log("      settings:", inFront()); sh(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`); await start(); await expect.poll(() => isOn(s.owner), { timeout: 20_000 }).toBe("t");
});
test("r19, r20, r27: turned on, a real alert arrives, a second replaces it, tapping opens the list; closed and open", async () => {
  test.setTimeout(120_000); const s = await lowStore(); await sBtn(page, "Turn on").click(); await expect.poll(inFront).toContain("permission"); await tap(/permission_allow_button/); await toast(page, "Phone alerts are on"); const token = tokenOf(s.owner); expect(token.length).toBeGreaterThan(50);
  await go("/stock"); sh("input keyevent 3"); await wait(1000); const at = Date.now(); await google(token, "Time to reorder", "1 new part on your list", s.id); await expect.poll(() => messages(), { timeout: 40_000 }).toEqual(["Time to reorder|1 new part on your list|reorder"]); console.log("      arrived after", ((Date.now() - at) / 1000).toFixed(1), "s");
  await google(token, "Time to reorder", "2 new parts on your list", s.id); await expect.poll(() => messages(), { timeout: 40_000 }).toEqual(["Time to reorder|2 new parts on your list|reorder"]);
  sh("cmd statusbar expand-notifications"); await wait(1200); await tap(/^2 new parts on your list/); await expect.poll(inFront).toContain(PKG); await expect(page.getByRole("heading", { name: "Reorder", exact: true }).first()).toBeVisible(); await expect.poll(() => messages(), { timeout: 15_000 }).toEqual([]);
  // The app closed by the phone itself.
  await go("/stock"); await wait(2500); sh("input keyevent 3"); await wait(1500); sh(`am kill ${PKG}`); await wait(1000); console.log("      running before the closed test:", sh(`pidof ${PKG}`) || "no"); await google(token, "Time to reorder", "3 new parts on your list", s.id); await expect.poll(() => messages(), { timeout: 40_000 }).toEqual(["Time to reorder|3 new parts on your list|reorder"]);
  sh("cmd statusbar expand-notifications"); await wait(1200); await tap(/^3 new parts on your list/); await expect.poll(inFront, { timeout: 15_000 }).toContain(PKG); await wait(2500); await attach(); await expect(page.getByRole("heading", { name: "Reorder", exact: true }).first()).toBeVisible(); await expect(page.getByText("Brake pads").first()).toBeVisible();
});
test("r25: signed out: this phone is forgotten", async () => {
  const s = await lowStore(); sh(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`); await sBtn(page, "Turn on").click(); await toast(page, "Phone alerts are on"); expect(tokenOf(s.owner)).not.toBe(""); await go("/account"); await btn(page, "Sign out").first().click(); await expect(page.getByLabel("Email")).toBeVisible(); await expect.poll(() => tokenOf(s.owner), { timeout: 15_000 }).toBe("");
});
test("m1: a garage turns alerts on from Home, a real new-order alert arrives with the app closed, and a tap opens that order", async () => {
  test.setTimeout(150_000); const g = await garage({}), c = await driver(); try {
    await signIn(g.owner); await btn(page, "Turn on").click(); await expect.poll(inFront).toContain("permission"); await tap(/permission_allow_button/); await toast(page, "Order alerts are on"); const token = tokenOf(g.owner); expect(token.length).toBeGreaterThan(50);
    const { id } = await order(g, c.p, { car: c.car }); const [title, words] = JSON.parse(sql(`select jsonb_build_array(title, words) from partners.job_notice where order_id = ${lit(id)} and channel = 'phone' and user_id = ${lit(g.owner.id)}`)) as string[]; expect(title).toBe("New order"); expect(words).not.toMatch(/Dana|7421/);
    await wait(1500); sh("input keyevent 3"); await wait(1500); sh(`am kill ${PKG}`); await wait(1000); const at = Date.now(); await google(token, title, words, g.id, id); await expect.poll(() => messages(), { timeout: 40_000 }).toEqual([expect.stringMatching(/^New order\|.*\|jobs$/)]); console.log("      arrived after", ((Date.now() - at) / 1000).toFixed(1), "s");
    sh("cmd statusbar expand-notifications"); await wait(1200); await tap(/^New order/); await expect.poll(inFront, { timeout: 15_000 }).toContain(PKG); await wait(2500); await attach(); await expect(page.getByRole("heading", { level: 1 })).toHaveText("New job");
  } finally { putAway([g]); }
});
test("m2: an order from yes to checked in, a price with a big photo sent, and still there after a restart", async () => {
  test.setTimeout(150_000); const g = await garage({ problems: true, fee: 2000, feeOff: true }), c = await driver(); try {
    const { id } = await order(g, c.p, { car: c.car, problem: { area: "brakes", words: "They squeal", canDrive: true, photos: [await orderPhoto(c.p)] }, fee: 2000 }); await signIn(g.owner); await expect(page.getByRole("region", { name: "New", exact: true }).getByRole("link").first()).toBeVisible(); await go(`/jobs/${id}`);
    await expect(page.getByRole("list", { name: "Their photos" }).locator("img")).toHaveCount(1); await btn(page, /^Yes,/).click(); await toast(page, "Booked. The customer was told"); await btn(page, "Car is here").click(); await sheet(page).getByLabel("Odometer").fill("48250"); await sBtn(page, "Check in").click(); await toast(page, "Checked in"); await btn(page, "Send prices").click(); await btn(page, "Add a job").click();
    await sheet(page).getByLabel("Price", { exact: true }).fill("9500"); await sBtn(page, "More").click(); await sheet(page).getByTestId("photo-files").waitFor({ state: "attached" }); await sheet(page).getByTestId("photo-files").evaluate(async (box: HTMLInputElement) => { const k = document.createElement("canvas"); k.width = 3000; k.height = 2000; k.getContext("2d")!.fillRect(0, 0, 3000, 2000); const b = await new Promise<Blob>((r) => { k.toBlob((x) => r(x!), "image/jpeg"); }); const d = new DataTransfer(); d.items.add(new File([b], "a.jpg", { type: "image/jpeg" })); box.files = d.files; box.dispatchEvent(new Event("change", { bubbles: true })); });
    await expect(sheet(page).getByRole("button", { name: /Remove photo/ })).toHaveCount(1); await sBtn(page, "Add").click(); await btn(page, "Send to customer").click(); await toast(page, /Sent/); expect(sql(`select count(*) from partners.job_photo p join partners.job_line l on l.id = p.line_id join partners.job_quote q on q.id = l.quote_id where q.order_id = ${lit(id)}`)).toBe("1"); expect(stateOf(id)).toBe("at_shop"); await restart(); await go(`/jobs/${id}`); await expect(page.getByText("Waiting for their OK").first()).toBeVisible();
  } finally { putAway([g]); }
});
test("m3: no signal on Jobs: says so, a step isn't lost in silence, and it comes back", async () => {
  const g = await garage({}), c = await driver(); try {
    const { id } = await order(g, c.p, { car: c.car }); await signIn(g.owner); await expect(page.getByRole("region", { name: "New", exact: true }).getByRole("link").first()).toBeVisible(); await go(`/jobs/${id}`); const yes = btn(page, /^Yes,/); await expect(yes).toBeVisible(); /* Cuts a connection that is already open too. */ await page.context().setOffline(true); signal(false); if (await yes.isEnabled()) { await yes.click(); await expect(page.getByRole("alert").or(page.locator("[data-toast]")).or(page.getByText(/offline|connect/i)).first()).toBeVisible({ timeout: 20_000 }); } expect(stateOf(id)).toBe("asked");
    signal(true); await page.context().setOffline(false); await expect(yes).toBeEnabled({ timeout: 30_000 }); await yes.click(); await expect.poll(() => stateOf(id), { timeout: 20_000 }).toBe("accepted");
  } finally { putAway([g]); }
});
test("m4: Reorder alerts off in Android's settings: orders still ring; New orders off: the page says so", async () => {
  test.setTimeout(120_000); const g = await garage({}); const kind = async (id: string) => { sh("am force-stop com.android.settings"); sh(`am start -W -a android.settings.CHANNEL_NOTIFICATION_SETTINGS --es android.provider.extra.APP_PACKAGE ${PKG} --es android.provider.extra.CHANNEL_ID ${id}`); await wait(1500); await tap(/^(Show notifications|Allow notifications)|switch_widget|android:id\/checkbox/); await wait(800); sh(`am start -n ${PKG}/co.roam.plug.partners.MainActivity`); await wait(1500); };
  const on = (channel: string) => page.evaluate(async (c) => ((await (window as any).Capacitor.Plugins.PhoneBars.alertsOn({ channel: c })) as { on: boolean }).on, channel); try {
    sh(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`); await signIn(g.owner); await expect(page.getByText("No new orders")).toBeVisible(); expect([await on("reorder"), await on("jobs")]).toEqual([true, true]);
    await kind("reorder"); expect([await on("reorder"), await on("jobs"), await on("")]).toEqual([false, true, true]); await expect(page.getByText(/Order alerts are off/)).toHaveCount(0);
    await kind("jobs"); expect(await on("jobs")).toBe(false); await expect(page.getByText(/Order alerts are off/)).toBeVisible();
  } finally { putAway([g]); }
});
/** Only with UPDATE=1: installs the last built app over this one. The phone may ask "Install via USB?": tap Install. */
test("r36: an update over the top: still signed in, the waiting sale kept and sent", async () => {
  test.skip(process.env.UPDATE !== "1", "UPDATE=1 installs the app again"); test.setTimeout(150_000);
  const s = await store(); const id = await s.item({ name: "Oil filter" }); await signIn(s.owner); await expect(page.getByLabel("Stock at a glance")).toBeVisible(); await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("partners-kept:"))), { timeout: 20_000 }).toBe(true); await wait(2500);
  signal(false); await restart(); await expect(page.getByText("You're offline. You can still sell.")).toBeVisible({ timeout: 20_000 }); await page.getByRole("searchbox", { name: "Scan a barcode or search parts" }).first().fill("oil"); await btn(page, "Sell Oil filter").click(); await sBtn(page, "Save sale").click(); await toast(page, /Saved on this/); await wait(2500);
  const said = adb("install", "-r", join(process.env.USERPROFILE ?? "", ".roam-testcopy/plug-partners-test.apk")); console.log("      install:", said.split("\n").pop()); expect(said).toContain("Success");
  await start(); await wait(2000); await attach(); await expect(page.getByRole("link", { name: /Offline sales/ })).toContainText("1 to send", { timeout: 20_000 }); signal(true); await expect.poll(() => s.count(id), { timeout: 40_000 }).toBe(3);
});
