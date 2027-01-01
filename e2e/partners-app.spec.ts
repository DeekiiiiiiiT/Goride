import { randomUUID } from "node:crypto";
import { test as base, type Page } from "@playwright/test";
import * as XLSX from "../apps/partners/node_modules/xlsx"; // the app's own copy
import { ean, fakeCamera, hold } from "./partnersCamera";
import { btn, call, expect, isPhone, lit, look, menu, open, person, sBtn, sha, sheet, sql, store, test, toast, type Person, type Store } from "./partnersCheckHelpers";
import { back, HOME, left, phoneApp, RETURN, type Phone } from "./partnersPhone";
import { garage, putAway } from "./mechanicsHelpers";

/** The Android app: plan §16.23. "a7" is scenario 7 there. What only a real phone can show is checked by hand on one. */
// The app's files come from the stand-in, so Chrome takes the page for a far-away one and would wait for a yes before it calls this PC.
test.use({ baseURL: HOME, launchOptions: { args: ["--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessForWorkers"] } });
const only = (...p: string[]) => base.skip(!p.includes(base.info().project.name), `for ${p.join(" and ")}`);
test.beforeEach(() => { only("phone", "tablet"); });
const low = (s: Store, name = "Brake pads") => s.item({ name, count: 1, lowStockAt: 5 });
const phones = (who: Person) => Number(sql(`select count(*) from partners.phone where user_id = ${lit(who.id)}`));
const push = (s: Store, who: Person) => sql(`select morning_push from partners.member where user_id = ${lit(who.id)} and business_id = ${lit(s.id)}`) === "t";
const setPush = (s: Store, who: Person) => sql(`update partners.member set morning_push = true where user_id = ${lit(who.id)} and business_id = ${lit(s.id)}`);
const sw = (page: Page) => sheet(page).getByRole("switch", { name: "Alert my phone" });
const reorder = (page: Page) => expect(page.getByRole("heading", { name: "Reorder", exact: true }).first()).toBeVisible();
/** The sign-in service swaps the code in the link for this person. */
const swapFor = (page: Page, who: Person) => page.route(/token\?grant_type=pkce/, (r) => r.fulfill({ json: who.session, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version" } }));

test("a1: first opening without a connection: letters, icons and the sign-in page", async ({ page }) => {
  const asked: string[] = []; page.on("request", (r) => { if (!r.url().startsWith(HOME)) asked.push(r.url()); });
  const phone = await phoneApp(page); await page.context().setOffline(true); await page.goto("/"); await expect(btn(page, /^Sign in$/).last()).toBeVisible(); await look(page, "app-first-offline");
  expect(await page.evaluate(async () => { await Promise.all(["16px Inter", "600 20px 'Space Grotesk'", "24px 'Material Symbols Outlined'"].map((f) => document.fonts.load(f))); return [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/["']/g, "")).sort(); })).toEqual(["Inter", "Material Symbols Outlined", "Space Grotesk"]);
  expect(asked.filter((u) => /google/.test(u))).toEqual([]); expect(phone.of("SplashScreen", "hide").length).toBe(1); expect(await page.evaluate(() => navigator.serviceWorker?.controller ?? null)).toBeNull();
});

test("a2, a3: email, Google closed halfway, Google, signed out, opened again", async ({ page }) => {
  const s = await store(); await s.item({}); const phone = await phoneApp(page); await page.goto("/sign-in");
  await page.getByLabel("Email").fill(s.owner.email); await page.getByLabel("Password", { exact: true }).fill("wrong-Password1"); await btn(page, "Sign in").last().click(); await expect(page.getByText(/don't match|isn't right|wrong/i).first()).toBeVisible();
  await btn(page, /Google/).click(); await expect.poll(() => phone.of("Browser", "open").length).toBe(1); const u = new URL(phone.of("Browser", "open")[0].url); expect([u.searchParams.get("provider"), u.searchParams.get("redirect_to")]).toEqual(["google", RETURN]); expect(new URL(page.url()).pathname).toBe("/sign-in");
  // Closed halfway: back here, and it can be opened again.
  await expect(btn(page, /Google/)).toBeEnabled(); await phone.tell("appUrlOpen", { url: `${RETURN}?error=access_denied` }); await expect(page.getByText("That sign-in stopped. Try again.")).toBeVisible(); await look(page, "app-sign-in-stopped");
  await btn(page, /Google/).click(); await swapFor(page, s.owner); const code = randomUUID(); await phone.tell("appUrlOpen", { url: `${RETURN}?code=${code}` }); await expect(page.getByLabel("Stock at a glance")).toBeVisible(); expect(phone.of("Browser", "close").length).toBeGreaterThan(0);
  // Android hands the same link over again when it reopens the app.
  phone.launch = `${RETURN}?code=${code}`; await page.unroute(/token\?grant_type=pkce/); await page.goto("/"); await expect(page.getByLabel("Stock at a glance")).toBeVisible();
  await page.goto("/account"); await expect(page.getByText("1.0.5")).toBeVisible(); await look(page, "app-account"); await btn(page, "Sign out").first().click(); await expect(page).toHaveURL(/sign-in/); await expect(page.getByText(/another device|stopped/)).toHaveCount(0); await page.goto("/"); await expect(page).toHaveURL(/sign-in/);
  await page.getByLabel("Email").fill(s.owner.email); await page.getByLabel("Password", { exact: true }).fill(s.owner.password); await btn(page, "Sign in").last().click(); await expect(page.getByLabel("Stock at a glance")).toBeVisible();
});

test("a4: a password link and a used one come back to the app", async ({ page }) => {
  // The test copy has no mail service: its yes is played here.
  only("phone"); const who = await person("Pat Password"); const phone = await phoneApp(page); await page.route("**/auth/v1/recover*", (r) => r.fulfill({ json: {}, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version" } })); await page.goto("/reset"); await page.getByLabel("Email").fill(who.email); await btn(page, /Send/).click(); await expect(page.getByText(/Open it on this phone/)).toBeVisible(); await look(page, "app-reset-sent");
  await phone.tell("appUrlOpen", { url: `${RETURN}?error=access_denied&error_code=otp_expired` }); await page.goto("/sign-in"); await expect(page.getByText("That link has expired. Ask for a new one.")).toBeVisible();
  // The app was closed: the link starts it.
  await swapFor(page, who); phone.launch = `${RETURN}?code=${randomUUID()}`; await page.goto("/"); await expect(page.getByLabel(/New password/).first()).toBeVisible(); expect(page.url()).not.toContain("code=");
});

test("a5, a28: an invite link; a made-up link or address goes nowhere", async ({ page }) => {
  only("phone"); const s = await store(); const ann = await person("Ann Invited"); const make = async () => { const r = await s.must("POST", "/invites", { email: ann.email, role: "manager" }); const t = sha(randomUUID()); sql(`update partners.invite set token_hash = ${lit(sha(t))} where id = ${lit(r.inviteId)}`); return `https://partners.roamplug.app/invite#${t}`; };
  const link = await make(); const phone = await phoneApp(page); await page.goto("/sign-in"); await phone.tell("appUrlOpen", { url: link }); await expect(page.getByText(s.name)).toBeVisible(); expect(page.url()).not.toContain("#");
  for (const url of ["https://evil.test/invite", "https://partners.roamplug.app.evil.test/reorder", "https://partners.roamplug.app/admin", "http://partners.roamplug.app/reorder", "javascript:alert(1)"]) { await phone.tell("appUrlOpen", { url }); await expect(page.getByText(s.name)).toBeVisible(); }
  // Opened by the link while closed.
  phone.launch = link; await open(page, ann, "/"); await expect(btn(page, "Accept invite")).toBeVisible(); phone.launch = null; await btn(page, "Accept invite").click(); await toast(page, "You've joined");
  for (const url of ["https://evil.test/", "//evil.test/reorder", "/admin", "javascript:alert(1)", undefined]) { await page.goto("/stock"); await expect(page.getByRole("heading", { name: "Stock" }).first()).toBeVisible(); await phone.tell("pushNotificationActionPerformed", { notification: { data: { url } } }, "PushNotifications"); await expect(page).toHaveURL(`${HOME}/`); }
});

test("a6: nothing sits under the clock or the phone's buttons", async ({ page }) => {
  const s = await store(); await s.item({}); await phoneApp(page); await open(page, s.owner, "/"); await page.evaluate(() => { document.documentElement.style.setProperty("--android-safe-t", "40px"); document.documentElement.style.setProperty("--android-safe-b", "48px"); });
  await expect(page.getByLabel("Stock at a glance")).toBeVisible(); await look(page, "app-bars");
  const inside = () => page.evaluate(() => { const top = document.querySelector('[role="dialog"]') ?? document.body; return [...top.querySelectorAll<HTMLElement>("button, a[href]")].filter((e) => { let f = e as HTMLElement | null; while (f && !["fixed", "sticky"].includes(getComputedStyle(f).position)) f = f.parentElement; if (!f) return false; const r = e.getBoundingClientRect(); return r.height && !(e.closest(".sr-only") || e.classList.contains("sr-only")) && (r.top < 39.5 || r.bottom > innerHeight - 47.5); }).map((e) => e.getAttribute("aria-label") || e.innerText); });
  expect(await inside()).toEqual([]); await btn(page, "Sell").last().click(); await expect(sheet(page)).toBeVisible(); await page.waitForTimeout(400); if (isPhone(page)) expect(await inside()).toEqual([]);
});

test("a7: Android's Back", async ({ page }) => {
  const s = await store(); const id = await s.item({ name: "Oil filter" }); const phone = await phoneApp(page); await fakeCamera(page); await open(page, s.owner, "/"); await expect(page.getByLabel("Stock at a glance")).toBeVisible();
  await btn(page, "Sell").last().click(); await expect(sheet(page)).toBeVisible(); await sheet(page).getByRole("searchbox").fill("oil"); await back(phone); await expect(sheet(page)).toHaveCount(0); expect(phone.of("App", "minimizeApp").length).toBe(0);
  // The camera over a sheet: the camera goes, the sheet stays.
  await btn(page, "Sell").last().click(); await sBtn(page, "Scan with the camera").click(); const layer = page.locator("[data-camera]"); await expect(layer.getByText("Point at the barcode")).toBeVisible({ timeout: 15_000 }); await back(phone); await expect(layer).toHaveCount(0); await expect(sheet(page)).toBeVisible(); await back(phone); await expect(sheet(page)).toHaveCount(0);
  // A menu, then the page before, then Home, then out.
  await page.goto("/stock"); await page.getByText("Oil filter").first().click(); await expect(page).toHaveURL(new RegExp(id)); await btn(page, "More actions").first().click(); await expect(page.getByRole("menu")).toBeVisible(); await back(phone); await expect(page.getByRole("menu")).toHaveCount(0); await expect(page).toHaveURL(new RegExp(id));
  await back(phone); await expect(page).toHaveURL(/\/stock$/); await back(phone); await expect(page).toHaveURL(`${HOME}/`); await expect(page.getByLabel("Stock at a glance")).toBeVisible(); await back(phone); await left(phone);
  // Opened from a link, with nothing before it.
  const q = await page.context().newPage(); const two = await phoneApp(q); await q.goto("/reorder"); await reorder(q); await back(two); await expect(q).not.toHaveURL(/reorder/); await q.close();
  // On the sign-in page it leaves too; a form that has typed text acts as its close button does.
  await page.goto("/stock/new"); await btn(page, "Not in the list, add without linking").click(); await page.getByLabel(/^Name/).first().fill("Half typed"); await back(phone); await expect(page).not.toHaveURL(/stock\/new/);
});

test("a8: the camera refused for good: Open settings; and scanning offline", async ({ page }) => {
  only("phone"); const CODE = ean("490000000777"); const s = await store(); await s.item({ name: "Spark plug", barcode: CODE }); const phone = await phoneApp(page); await fakeCamera(page, { fail: "NotAllowedError" }); await open(page, s.owner); await btn(page, "Scan with the camera").first().click();
  await expect(page.getByText("Allow the camera in your phone's settings.")).toBeVisible(); await look(page, "app-camera-blocked"); await btn(page, "Open settings").click(); await expect.poll(() => phone.of("NativeSettings", "openAndroid").length).toBe(1); expect(JSON.stringify(phone.of("NativeSettings", "openAndroid")[0])).toMatch(/application_details/i); await back(phone); await expect(page.locator("[data-camera]")).toHaveCount(0);
  // The reader comes from the phone, even when it wasn't used while connected.
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("partners-kept:"))), { timeout: 20_000 }).toBe(true); await page.evaluate(() => { (window as any).__camera.fail = undefined; }); await page.context().setOffline(true); await expect(page.getByText("You're offline. You can still sell.")).toBeVisible();
  await btn(page, "Scan with the camera").first().click(); await expect(page.locator("[data-camera]").getByText("Point at the barcode")).toBeVisible({ timeout: 15_000 }); await hold(page, CODE); await expect(sheet(page).getByText("Spark plug")).toBeVisible();
});

test("a10: receipt and labels open Android's print window with their paper", async ({ page }) => {
  only("phone"); const s = await store(); const id = await s.item({ name: "Oil filter" }); const sold = await s.sell([[id, 1]]); const phone = await phoneApp(page); await open(page, s.owner, "/moves"); await btn(page, "Options for this move").first().click(); await page.getByRole("menuitem", { name: "See sale" }).click(); expect(sold.saleId).toBeTruthy(); await sBtn(page, /Receipt/).click(); await sBtn(page, /^Print/).click();
  await expect.poll(() => phone.of("PrintPage", "print")).toEqual([{ name: "Receipt", paper: "letter" }]);
  await page.goto(`/labels?item=${id}`); const print = btn(page, /^Print/).last(); await expect(print).toBeEnabled(); await print.click(); await expect.poll(() => phone.of("PrintPage", "print").length).toBe(2); expect(phone.of("PrintPage", "print")[1]).toEqual({ name: "Labels", paper: "letter" });
});

test("a11: files are made on the phone and shared; cancelled; the phone is full", async ({ page }) => {
  only("phone"); const s = await store("approved", "Accents & Co"); await s.item({ name: "Écrou 12 mm", sku: "0012" }); const phone = await phoneApp(page); await open(page, s.owner, "/stock"); const get = async () => { await menu(page, "Download"); };
  await get(); await expect.poll(() => phone.of("Share", "share").length).toBe(1); const w = phone.of("Filesystem", "writeFile")[0]; expect([w.directory, phone.of("Share", "share")[0].files]).toEqual(["CACHE", [`file:///cache/${w.path}`]]); const book = XLSX.read(Buffer.from(w.data, "base64")); expect(JSON.stringify(book.Sheets[book.SheetNames[0]])).toContain("Écrou 12 mm"); await expect(sheet(page)).toHaveCount(0);
  phone.share = "cancel"; await get(); await expect.poll(() => phone.of("Share", "share").length).toBe(2); await expect(sheet(page)).toHaveCount(0); await expect(page.getByText(/couldn't|wasn't/)).toHaveCount(0);
  phone.full = true; await get(); await expect(page.getByText("This phone is full. The file wasn't saved.")).toBeVisible(); await look(page, "app-phone-full"); phone.full = false; phone.share = "ok"; await page.goto("/uploads/new"); await btn(page, "Download template").click(); await expect.poll(() => phone.of("Filesystem", "writeFile").length).toBe(4);
});

test("a13: every page opens in the app, light and dark", async ({ page }) => {
  base.setTimeout(90_000); const s = await store(); const id = await s.item({ name: "Oil filter" }); await s.sell([[id, 1]]); await phoneApp(page); await open(page, s.owner, "/");
  for (const dark of [true, false]) for (const p of ["/", "/stock", `/stock/${id}`, `/stock/${id}/edit`, "/stock/new", "/moves", "/holds", "/asked", "/labels", "/prices", "/counts", "/sales", "/sales/not-selling", "/reorder", "/suppliers", "/uploads", "/uploads/new", "/more", "/business", "/shops", "/staff", "/account", "/offline-sales"]) {
    await page.goto(p); await page.evaluate((d) => document.documentElement.classList.toggle("dark", d), dark); await expect(page.locator("main")).toBeVisible(); await look(page, `app${p.replace(id, "item").replaceAll("/", "-")}${dark ? "" : "-light"}`); await expect(page.getByText(/couldn't find that page|Couldn't load/)).toHaveCount(0);
  }
});

test("a14: sold without a connection, closed, reopened, connected: sent once", async ({ page }) => {
  only("phone"); const s = await store(); const id = await s.item({ name: "Oil filter" }); await phoneApp(page); await open(page, s.owner); await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("partners-kept:"))), { timeout: 20_000 }).toBe(true);
  await page.context().setOffline(true); await page.reload(); await expect(page.getByText("You're offline. You can still sell.")).toBeVisible(); const box = page.getByRole("searchbox", { name: "Scan a barcode or search parts" }).first(); await box.fill("oil"); await btn(page, "Sell Oil filter").click(); await sBtn(page, "Save sale").click(); await toast(page, /Saved on this/); await page.reload(); await expect(page.getByRole("link", { name: /Offline sales/ })).toContainText("1 to send");
  await page.context().setOffline(false); await expect.poll(() => s.count(id), { timeout: 20_000 }).toBe(3); expect(Number(sql(`select count(*) from partners.sale where business_id = ${lit(s.id)}`))).toBe(1);
});

test("a14: the phone died right after Saved: the sale comes back and is sent once", async ({ page }) => {
  const s = await store(); const id = await s.item({ name: "Oil filter" }); await phoneApp(page); await open(page, s.owner); await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("partners-kept:"))), { timeout: 20_000 }).toBe(true);
  await page.context().setOffline(true); await expect(page.getByText("You're offline. You can still sell.")).toBeVisible(); await page.getByRole("searchbox", { name: "Scan a barcode or search parts" }).first().fill("oil"); await btn(page, "Sell Oil filter").click(); await sBtn(page, "Save sale").click(); await toast(page, /Saved on this/);
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("partners-sales:")) localStorage.removeItem(k); }); await page.reload(); if (isPhone(page)) await expect(page.getByRole("link", { name: /Offline sales/ })).toContainText("1 to send");
  await page.context().setOffline(false); await expect.poll(() => s.count(id), { timeout: 20_000 }).toBe(3); await page.reload(); await expect(page.getByLabel("Stock at a glance")).toBeVisible(); await page.waitForTimeout(1500); expect(Number(sql(`select count(*) from partners.sale where business_id = ${lit(s.id)}`))).toBe(1);
});

test("a15, a17: explained once on Reorder, then turned on", async ({ page }) => {
  const s = await store(); await low(s); const phone = await phoneApp(page); await open(page, s.owner, "/reorder"); await expect(sheet(page).getByRole("heading", { name: "Alerts on your phone" })).toBeVisible(); await expect(sheet(page).getByText("At 7:00 am, only when there's something new.")).toBeVisible(); await look(page, "app-alerts-ask"); expect(phone.of("PushNotifications", "requestPermissions").length).toBe(0);
  await sBtn(page, "Turn on").click(); await toast(page, "Phone alerts are on"); await expect(sheet(page)).toHaveCount(0); expect([push(s, s.owner), phones(s.owner), phone.of("PushNotifications", "createChannel")[0].id]).toEqual([true, 1, "reorder"]); expect(phone.of("PushNotifications", "removeAllDeliveredNotifications").length).toBeGreaterThan(0);
  await page.reload(); await reorder(page); await page.waitForTimeout(1200); await expect(sheet(page)).toHaveCount(0);
});

test("a15: Not now is never asked again; the switch stays in Morning alerts", async ({ page }) => {
  only("phone"); const s = await store(); await low(s); const m = await s.join("Mia Manager", "manager"); const phone = await phoneApp(page); await open(page, m, "/reorder"); await sBtn(page, "Not now").click(); await expect(sheet(page)).toHaveCount(0); expect(phone.of("PushNotifications", "requestPermissions").length).toBe(0); await page.goto("/"); await page.goto("/reorder"); await reorder(page); await page.waitForTimeout(1200); await expect(sheet(page)).toHaveCount(0);
  await menu(page, "Morning alerts"); await expect(sw(page)).toHaveAttribute("aria-checked", "false"); await sw(page).click(); await toast(page, "Phone alerts are on"); await expect(sw(page)).toHaveAttribute("aria-checked", "true"); await look(page, "app-morning-alerts"); expect(push(s, m)).toBe(true);
  // a29: the email's switch is its own.
  const mail = sheet(page).getByRole("switch", { name: "Morning email" }); await expect(mail).toHaveAttribute("aria-checked", "false"); await mail.click(); await toast(page, "Morning email is on"); await expect(sw(page)).toHaveAttribute("aria-checked", "true"); await sw(page).click(); await toast(page, "Phone alerts are off"); await expect(mail).toHaveAttribute("aria-checked", "true"); expect(push(s, m)).toBe(false);
});

test("a garage never opens Reorder: Home and Jobs ask, staff too; refused, then allowed in settings", async ({ page }) => {
  const g = await garage({}), phone = await phoneApp(page), on = page.getByRole("button", { name: "Turn on", exact: true }); try {
    await open(page, g.owner, "/"); await expect(page.getByText("Get an alert for each new order")).toBeVisible(); await look(page, "app-orders-ask"); expect(phone.of("PushNotifications", "requestPermissions").length).toBe(0); await on.click(); await toast(page, "Order alerts are on"); await expect(on).toHaveCount(0); expect(phones(g.owner)).toBe(1); await page.reload(); await expect(page.getByText("No new orders")).toBeVisible(); await page.waitForTimeout(1000); await expect(on).toHaveCount(0);
    only("phone"); const staff = await g.join("Sam Staff", "staff"); phone.allowed = "prompt"; phone.says = "denied"; await open(page, staff, "/jobs"); await on.click(); await expect(page.getByText("Order alerts are off in this phone's settings. New orders won't ring here.")).toBeVisible(); await look(page, "app-orders-refused"); expect(phones(staff)).toBe(0); await btn(page, "Open settings").click(); await expect.poll(() => phone.of("NativeSettings", "openAndroid").length).toBe(1);
    phone.allowed = "granted"; await phone.away(); await expect(page.getByText(/Order alerts are off/)).toHaveCount(0); await expect.poll(() => phones(staff)).toBe(1);
    // Each kind has its own switch in the phone's settings: "Reorder alerts" off leaves orders alone, "New orders" off says so.
    phone.on = false; sql(`delete from partners.phone where user_id = ${lit(staff.id)}`); await page.reload(); await expect(page.getByText("No jobs yet")).toBeVisible(); await expect.poll(() => phones(staff)).toBe(1); await expect(page.getByText(/Order alerts are off/)).toHaveCount(0);
    phone.jobsOn = false; await phone.away(); await expect(page.getByText(/Order alerts are off/)).toBeVisible(); phone.jobsOn = true; await phone.away(); await expect(page.getByText(/Order alerts are off/)).toHaveCount(0);
  } finally { putAway([g]); }
});

test("a16: never cold: staff, an empty list, alerts already on, refused before", async ({ page }) => {
  only("phone"); const s = await store(); const id = await s.item({ name: "Plenty", count: 50 }); const phone = await phoneApp(page); const quiet = async () => { await page.waitForTimeout(1500); await expect(sheet(page)).toHaveCount(0); };
  await open(page, s.owner, "/reorder"); await expect(page.getByText("Nothing to reorder yet")).toBeVisible(); await quiet(); await low(s); expect(id).toBeTruthy(); const staff = await s.join("Sam Staff", "staff"); await open(page, staff, "/reorder"); await expect(page.getByText("This page is for owners and managers")).toBeVisible(); await quiet();
  phone.allowed = "granted"; setPush(s, s.owner); await open(page, s.owner, "/reorder"); await expect(page.getByText("Brake pads").first()).toBeVisible(); await quiet(); phone.allowed = "denied"; await page.reload(); await expect(page.getByText("Brake pads").first()).toBeVisible(); await quiet();
});

test("a17: refused, turned off later, allowed again in settings, no Google on this phone, offline", async ({ page }) => {
  only("phone"); const s = await store(); await low(s); const phone = await phoneApp(page, { says: "denied" }); await open(page, s.owner, "/reorder"); await sBtn(page, "Turn on").click(); await expect(sheet(page).getByText("Notifications are off for this app.")).toBeVisible(); await look(page, "app-alerts-refused"); expect(push(s, s.owner)).toBe(false); await sBtn(page, "Not now").click();
  await menu(page, "Morning alerts"); await expect(sheet(page).getByText("Notifications are off for this app.")).toBeVisible(); await expect(sw(page)).toHaveAttribute("aria-checked", "false"); await look(page, "app-morning-alerts-off"); await sBtn(page, "Open settings").click(); await expect.poll(() => phone.of("NativeSettings", "openAndroid").length).toBe(1); expect(JSON.stringify(phone.of("NativeSettings", "openAndroid")[0])).toMatch(/notification/i);
  phone.allowed = "granted"; await phone.away(); await toast(page, "Phone alerts are on"); await expect(sw(page)).toHaveAttribute("aria-checked", "true"); expect([push(s, s.owner), phones(s.owner)]).toEqual([true, 1]);
  // Later: only "Reorder alerts" is switched off in the phone's settings.
  phone.on = false; await page.reload(); await expect(sheet(page).getByText("Notifications are off for this app.")).toBeVisible(); await expect(sw(page)).toHaveAttribute("aria-checked", "false"); phone.on = true;
  sql(`update partners.member set morning_push = false where user_id = ${lit(s.owner.id)}`); phone.token = null; await page.reload(); await sw(page).click(); await expect(sheet(page).getByText("Alerts don't work on this phone.")).toBeVisible(); expect(push(s, s.owner)).toBe(false); await page.context().setOffline(true); await expect(sw(page)).toBeDisabled();
});

test("a19: Send a test, and too many", async ({ page }) => {
  only("phone"); const s = await store(); setPush(s, s.owner); const phone = await phoneApp(page, { allowed: "granted" }); await open(page, s.owner, "/reorder"); await menu(page, "Morning alerts");
  // The test copy has no Google key, so the server's yes is played here; the real one is in scripts/partners-api-checks.mjs.
  const sent: any[] = []; await page.route("**/partners/phones/test", async (r) => { if (r.request().method() !== "POST") return r.fallback(); sent.push(r.request().postDataJSON()); await r.fulfill({ json: { ok: true }, headers: { "access-control-allow-origin": "*" } }); }); await sBtn(page, "Send a test").click(); await toast(page, "Sent. It should arrive in a few seconds."); expect(sent).toEqual([{ token: phone.token }]); await page.unroute("**/partners/phones/test");
  await sBtn(page, "Send a test").click(); await expect(sheet(page).getByText("The test didn't go out. Try again.")).toBeVisible(); await look(page, "app-test-failed"); for (let i = 0; i < 4; i++) await call(s.owner, "POST", "/phones/test", { token: phone.token }); await sBtn(page, "Send a test").click(); await expect(sheet(page).getByText(/You sent 5 tests\. Try again in \d+ minutes\./)).toBeVisible();
});

test("a25, a26: signing out without a connection, then connected; the next person has the phone", async ({ page }) => {
  only("phone"); const s = await store(); setPush(s, s.owner); const phone = await phoneApp(page, { allowed: "granted" }); await open(page, s.owner, "/account"); await expect.poll(() => phones(s.owner)).toBe(1);
  await page.context().setOffline(true); await btn(page, "Sign out").first().click(); await expect(page).toHaveURL(/sign-in/); expect(phones(s.owner)).toBe(1); await page.context().setOffline(false); await expect.poll(() => phones(s.owner), { timeout: 15_000 }).toBe(0);
  const m = await s.join("Mia Manager", "manager"); await open(page, m, "/"); await expect.poll(() => phones(m)).toBe(1); await open(page, s.owner, "/"); await expect.poll(() => [phones(m), phones(s.owner)]).toEqual([0, 1]); expect(phone.token).toBeTruthy();
});

test("a27: tapping the alert: open, another business, signed out, access lost; one that comes while open", async ({ page }) => {
  only("phone"); const s = await store("approved", "First Parts"); await low(s); const two = await store("approved", "Second Parts"); await low(two, "Clutch kit"); sql(`insert into partners.member (business_id, user_id, role, created_by) values (${lit(two.id)}, ${lit(s.owner.id)}, 'manager', ${lit(two.owner.id)})`);
  const phone = await phoneApp(page, { allowed: "denied" }); const tap = (id: string) => phone.tell("pushNotificationActionPerformed", { notification: { data: { url: `/reorder?business=${id}` } } }, "PushNotifications");
  await open(page, s.owner, `/?business=${s.id}`); await expect(page.getByLabel("Stock at a glance")).toBeVisible(); await tap(two.id); await reorder(page); await expect(page.getByText("Clutch kit").first()).toBeVisible(); await tap(s.id); await expect(page.getByText("Brake pads").first()).toBeVisible(); await expect(page.getByText("Clutch kit")).toHaveCount(0);
  await low(s, "Fan belt"); await phone.tell("pushNotificationReceived", {}, "PushNotifications"); await expect(page.getByText("Fan belt").first()).toBeVisible();
  sql(`update partners.member set role = 'staff' where user_id = ${lit(s.owner.id)} and business_id = ${lit(two.id)}`); await page.goto("/"); await tap(two.id); await expect(page.getByText("This page is for owners and managers")).toBeVisible(); await expect(page.getByText("Clutch kit")).toHaveCount(0);
  await page.goto(`/account?business=${s.id}`); await btn(page, "Sign out").first().click(); await expect(page).toHaveURL(/sign-in/); await tap(s.id); await expect(page).toHaveURL(/sign-in/); await page.getByLabel("Email").fill(s.owner.email); await page.getByLabel("Password", { exact: true }).fill(s.owner.password); await btn(page, "Sign in").last().click(); await expect(page.getByText("Brake pads").first()).toBeVisible();
});

test("a30: too old: the update page, waiting sales kept and sent after it", async ({ page }) => {
  const s = await store(); const id = await s.item({ name: "Oil filter" }); const phone = await phoneApp(page, { build: "0" }); const sale = { key: randomUUID(), business: s.id, shopId: s.shop, lines: [{ itemId: id, qty: 1, price: 100, name: "Oil filter", partNumber: null }], note: null, at: Date.now(), total: 100 };
  await page.goto("/sign-in"); await page.evaluate(([u, v]) => localStorage.setItem(`partners-sales:${u}`, v), [s.owner.id, JSON.stringify([sale])]); await open(page, s.owner, "/"); await expect(page.getByRole("heading", { name: "Update to keep going" })).toBeVisible(); await expect(page.getByText("1 sale is still on this phone. It's sent after you update.")).toBeVisible(); await look(page, "app-update"); await page.waitForTimeout(1500); expect(s.count(id)).toBe(4);
  phone.build = "5"; await page.reload(); await expect(page.getByLabel("Stock at a glance")).toBeVisible(); await expect.poll(() => s.count(id), { timeout: 15_000 }).toBe(3);
});

test("a31: deleting the account in the app: signed out, phones gone", async ({ page }) => {
  only("phone"); const s = await store(); const m = await s.join("Mia Manager", "manager"); await phoneApp(page, { allowed: "granted" }); await open(page, m, "/account"); await expect.poll(() => phones(m)).toBe(1); sql(`select platform.delete_own_account(${lit(m.id)})`); expect(phones(m)).toBe(0);
});

test("a17: refused on the first question, allowed in the phone's settings: back here it turns on by itself", async ({ page }) => {
  only("phone"); const s = await store(); await low(s); const phone = await phoneApp(page, { says: "denied" }); await open(page, s.owner, "/reorder"); await sBtn(page, "Turn on").click(); await sBtn(page, "Open settings").click(); await expect.poll(() => phone.of("NativeSettings", "openAndroid").length).toBe(1);
  await phone.away(); await page.waitForTimeout(500); expect(push(s, s.owner)).toBe(false); phone.allowed = "granted"; await phone.away(); await toast(page, "Phone alerts are on"); await expect(sheet(page)).toHaveCount(0); expect([push(s, s.owner), phones(s.owner)]).toEqual([true, 1]);
});

test("a26: a new shop in the app: no location button, the map is tapped", async ({ page }) => {
  only("phone"); const s = await store(); await phoneApp(page); await open(page, s.owner, "/shops/new"); await expect(page.getByText("Tap the map where the shop is", { exact: true })).toBeVisible(); await expect(btn(page, "Use my location")).toHaveCount(0);
});
