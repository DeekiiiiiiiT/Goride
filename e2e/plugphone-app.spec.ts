import { randomUUID } from "node:crypto";
import { expect, lit, person, sql, store, test, roamPerson, type Person } from "./partnersCheckHelpers";
import { adb, attach, inFront, open, PHONE, PKG, sh, wait } from "./plugPhone";
import { TESTCOPY_API } from "./testcopySlot";
import type { Page } from "@playwright/test";

/** What only the app on a real phone can show: Android's own questions, Back, the keyboard, the camera, other apps, closing and reopening. It never calls, sends or shares anything: those windows are opened and closed. */
test.skip(!PHONE, "needs a real phone");
const port = new URL(TESTCOPY_API).port, signal = (on: boolean) => adb(...(on ? ["reverse", `tcp:${port}`, `tcp:${port}`] : ["reverse", "--remove", `tcp:${port}`]));
const back = () => sh("input keyevent 4"), btn = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const ours = () => expect.poll(inFront, { timeout: 12_000 }).toContain(PKG), other = (what = /./) => expect.poll(() => { const f = inFront(); return f && !f.startsWith(PKG) && what.test(f) ? "another app" : f; }, { timeout: 15_000 }).toBe("another app");
const at = (page: Page, path: string) => page.goto(`/#${path}`);
/** Closed by force and opened again, as after the phone ran out of battery. */
async function reopen() { sh(`am force-stop ${PKG}`); await wait(500); await open(); const { page } = await attach(); page.setDefaultTimeout(12_000); return page; }
async function signIn(page: Page, who: Person) {
  await at(page, "/signin"); await page.getByRole("textbox", { name: "Email" }).fill(who.email); await page.getByLabel("Password", { exact: true }).fill(who.password); const tick = page.getByRole("checkbox"); if (await tick.count() && await tick.getAttribute("aria-checked") === "false") await tick.click(); await page.locator("form").getByRole("button", { name: "Sign in", exact: true }).click(); await expect(page.getByRole("textbox", { name: "Email" })).toHaveCount(0);
}
async function driver() {
  const p = await person("Phone Driver"); const r = await fetch(`${TESTCOPY_API}/functions/v1/explorer/join`, { method: "POST", headers: { Authorization: `Bearer ${p.session.access_token}`, "Content-Type": "application/json" } }); expect(r.status).toBe(200);
  const car = randomUUID(); sql(`insert into explorer.user_vehicle (id, user_id, catalog_variant_id, year, make, model, plate, starting_odometer, fitness_scanned_at, registration_scanned_at, created_at) values (${lit(car)}, ${lit(p.id)}, 'a7e5ca70-0000-4000-8000-000000000102', 2020, 'Toyota', 'Roomy', '7421 KP', 47000, now(), now(), now() - interval '30 days');
    insert into explorer.odometer_reading (user_id, vehicle_id, reading, source, recorded_at) values (${lit(p.id)}, ${lit(car)}, 47000, 'start', now() - interval '30 days'), (${lit(p.id)}, ${lit(car)}, 47500, 'fuel', now() - interval '3 days');
    insert into explorer.fuel_log (id, user_id, vehicle_id, litres, amount, price_per_litre, grade, odometer, client_id, created_at) values (gen_random_uuid(), ${lit(p.id)}, ${lit(car)}, 34, 6066, 178.4, 'e10_87', 47500, gen_random_uuid()::text, now() - interval '3 days');`);
  return { p, car };
}
/** A real finger on it. */
async function press(page: Page, l: ReturnType<Page["locator"]>) { await expect(l).toBeVisible(); await wait(500); const d = await page.evaluate(() => devicePixelRatio), b = (await l.boundingBox())!; sh(`input tap ${Math.round((b.x + b.width / 2) * d)} ${Math.round((b.y + b.height / 2) * d)}`); }
/** Taps what Android itself shows. */
async function tap(what: RegExp) {
  let seen = "";
  for (let i = 0; i < 8; i++) {
    sh("uiautomator dump /sdcard/plug-ui.xml"); const x = sh("cat /sdcard/plug-ui.xml; rm -f /sdcard/plug-ui.xml"); seen = [...x.matchAll(/ (?:text|resource-id)="([^"]+)"/g)].map((m) => m[1]).join(" | ").slice(0, 500);
    const n = (x.match(/<node [^>]*>/g) ?? []).find((v) => what.test(`${/ text="([^"]*)"/.exec(v)?.[1]} ${/resource-id="([^"]*)"/.exec(v)?.[1]}`)), b = n && /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(n);
    if (b) { sh(`input tap ${(+b[1] + +b[3]) / 2} ${(+b[2] + +b[4]) / 2}`); return; } await wait(600);
  }
  throw new Error(`Not on the phone's screen: ${what}. ${seen}`);
}
test.afterEach(() => { signal(true); if (!inFront().startsWith(PKG)) back(); });

test("first opening with no connection: the welcome page, its letters and icons", async ({ page: _ }) => {
  signal(false); sh(`pm clear ${PKG}`); const page = await reopen(); await expect(btn(page, "Pedestrian")).toBeVisible(); expect(await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter((f) => f.status === "loaded").length; })).toBeGreaterThan(1);
});
test("Android asks for location: refused, it asks where you are; allowed, the map is where the phone is", async ({ page: _ }) => {
  sh(`pm clear ${PKG}`); let page = await reopen(); await btn(page, "Pedestrian").click(); await btn(page, "Taxi").click(); await expect.poll(inFront).toContain("permission"); await tap(/permission_deny|^Don.?t allow/i); await ours(); await expect(page.getByText("Where are you?")).toBeVisible();
  sh(`pm clear ${PKG}`); page = await reopen(); await btn(page, "Pedestrian").click(); await btn(page, "Taxi").click(); await expect.poll(inFront).toContain("permission"); await tap(/permission_allow_foreground|^While using/i); await ours(); await expect(page.locator(".leaflet-container")).toBeVisible({ timeout: 25_000 }); /* the phone may need a moment to find itself indoors */ await expect(page.getByText("Where are you?")).toHaveCount(0);
});
test("signed in, closed, reopened: still signed in; signed out, reopened: still out", async ({ page: first }) => {
  const { p } = await driver(); await signIn(first, p); await at(first, "/me"); await expect(btn(first, "Sign out")).toBeVisible(); await wait(2000);
  let page = await reopen(); await page.evaluate(() => { location.hash = "/me"; }); await expect(btn(page, "Sign out")).toBeVisible(); await btn(page, "Sign out").click(); await expect(btn(page, "Sign in")).toBeVisible(); await wait(1500);
  page = await reopen(); await page.evaluate(() => { location.hash = "/me"; }); await expect(btn(page, "Sign in")).toBeVisible();
});
test("the phone's Back: keyboard, sheet, page, then out; coming back keeps the page", async ({ page }) => {
  await page.context().grantPermissions(["geolocation"]); await page.context().setGeolocation({ latitude: 17.99, longitude: -76.95, accuracy: 12 }); await page.goto("/"); await btn(page, "Pedestrian").click(); await btn(page, "Taxi").click(); await expect(page).toHaveURL(/nearby/);
  await btn(page, /^More/).click(); await expect(page.getByRole("dialog", { name: "What are you looking for?" })).toBeVisible(); back(); await expect(page.getByRole("dialog")).toHaveCount(0); await expect(page).toHaveURL(/nearby/);
  await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Me", exact: true }).click(); await expect(page).toHaveURL(/#\/me/); sh("input keyevent 3"); await other(); await open(); await ours(); await expect(page).toHaveURL(/#\/me/); back(); await expect(page).toHaveURL(/nearby/); await ours();
  // Opened by a person, on its first page: Back leaves the app, and it is still there afterwards.
  const again = await reopen(); await expect(again).toHaveURL(/#\/home/); await wait(1500); back(); await other(); await open(); await ours(); await expect(again).toHaveURL(/#\/home/);
});
test("the keyboard never covers the box being typed in, and the top stays put", async ({ page }) => {
  await at(page, "/signin"); const box = page.getByLabel("Password", { exact: true }), tall = await page.evaluate(() => innerHeight), d = await page.evaluate(() => devicePixelRatio); await expect(box).toBeVisible(); const b = (await box.boundingBox())!; sh(`input tap ${Math.round((b.x + 60) * d)} ${Math.round((b.y + b.height / 2) * d)}`);
  await expect.poll(() => page.evaluate(() => innerHeight)).toBeLessThan(tall - 150); await wait(500); const now = (await box.boundingBox())!, h = await page.evaluate(() => innerHeight); expect(now.y).toBeGreaterThan(60); expect(now.y + now.height).toBeLessThanOrEqual(h + 1); back(); await expect.poll(() => page.evaluate(() => innerHeight)).toBe(tall); await expect(page).toHaveURL(/signin/);
});
test("the camera and the phone's files open for a paper, and closing them changes nothing", async ({ page }) => {
  const p = await person("Phone Papers"); await signIn(page, p); await at(page, "/garage/add"); await expect(page.getByRole("heading", { name: "Scan your fitness" })).toBeVisible();
  const files = page.locator("input[type=file]"), names = await files.evaluateAll((l) => l.map((e) => `${e.getAttribute("aria-label")}${e.hasAttribute("capture") ? " (camera)" : ""}`)); console.log("      buttons:", names.join(", ")); expect(names.length).toBeGreaterThan(1);
  for (let i = 0; i < names.length; i++) { await press(page, files.nth(i).locator("..")); await other(); console.log(`      ${names[i]}: ${inFront()}`); if (names[i].endsWith("(camera)")) expect(inFront()).toMatch(/camera/i); await wait(1200); for (let k = 0; k < 4 && !inFront().startsWith(PKG); k++) { back(); await wait(1000); } await ours(); await expect(page.getByRole("heading", { name: "Scan your fitness" })).toBeVisible(); await expect(page.getByRole("alert")).toHaveCount(0); }
});
test("Call, WhatsApp and Directions open the phone's own apps; Back returns", async ({ page: first }) => {
  let page = first;
  const s = await store(), roam = await roamPerson("platform_owner"); await s.item({ name: "Horn", price: 900 }); sql(`update partners.location set name = 'Phone Shop', address = '12 Hagley Park Road', phone = '876-555-0101', whatsapp = '6585550100', lat = 18.02, lng = -76.79 where id = ${lit(s.shop)}`);
  sql(`select partners.admin_check_shop(${lit(roam.id)}, l.id, 'ok', null, partners.plug_print(l), null, ${lit(`k-${randomUUID()}`)}) from partners.location l where l.id = ${lit(s.shop)}`); const id = sql(`select place_id from partners.location where id = ${lit(s.shop)}`);
  await at(page, `/places/${id}`); for (const name of ["Call", "WhatsApp", "Directions"]) { await press(page, page.getByRole("link", { name, exact: true })); await other(); console.log(`      ${name}: ${inFront()}`); if (name === "Call") expect(sh("dumpsys telephony.registry | grep -m1 mCallState")).toContain("0"); await wait(1200); for (let k = 0; k < 4 && !inFront().startsWith(PKG); k++) { back(); await wait(1000); } if (!inFront().startsWith(PKG)) await open(); await ours(); ({ page } = await attach()); await expect(page.getByRole("heading", { level: 1 })).toHaveText("Phone Shop"); }
});
test("Share and both downloads open the phone's own window; closing it is no error", async ({ page }) => {
  const { p } = await driver(); await signIn(page, p); const shut = async (what: string) => { await other(); console.log(`      ${what}: ${inFront()}`); await wait(1000); back(); await ours(); await expect(page.locator(".rp-toast").filter({ hasText: /Couldn't/ })).toHaveCount(0); };
  await at(page, "/garage/spending"); await btn(page, "Download my spending").click(); await shut("spending"); await at(page, "/me/privacy"); await btn(page, "Download my data").click(); await shut("my data");
  await page.context().grantPermissions(["geolocation"]); await page.context().setGeolocation({ latitude: 17.99, longitude: -76.95, accuracy: 12 }); await at(page, "/sos"); await btn(page, "Share where I am").click(); await page.getByRole("dialog").getByRole("button", { name: "Share", exact: true }).click(); await shut("where I am");
});
test("opened with no connection, fuel logged, app closed by force, opened again, connected: sent once", async ({ page: first }) => {
  const { p, car } = await driver(), count = () => sql(`select count(*) from explorer.fuel_log where vehicle_id = ${lit(car)}`); await signIn(first, p); await at(first, "/garage"); await expect(first.getByText("47,500 km")).toBeVisible(); await wait(2000);
  // Closed first: a line already open to the server outlives the cable being unlinked.
  signal(false); let page = await reopen(); await page.evaluate(() => { location.hash = "/garage"; }); await expect(page.getByText("47,500 km")).toBeVisible({ timeout: 25_000 }); await btn(page, "Log fuel").click(); await btn(page, "Type it instead").click(); await expect(page.getByRole("list", { name: /Step 2/ })).toBeVisible(); await btn(page, "Type it instead").click(); await page.getByRole("textbox", { name: "Odometer" }).fill("47900"); await page.getByLabel("You paid").fill("5000"); await page.getByLabel("Litres").fill("28"); await btn(page, "Save").click(); await expect(page.getByText("No signal. It will send by itself")).toBeVisible({ timeout: 30_000 }); await wait(1500);
  page = await reopen(); await page.evaluate(() => { location.hash = "/garage"; }); await expect(btn(page, /1 fill waiting for signal/)).toBeVisible({ timeout: 25_000 }); expect(count()).toBe("1"); signal(true); await expect.poll(count, { timeout: 60_000 }).toBe("2"); await wait(3000); expect(count()).toBe("2");
});
test("dark: the clock and the phone's buttons turn light, and back", async ({ page }) => {
  const light = () => /mLastAppearance=.*LIGHT_NAVIGATION_BARS/.test(sh("dumpsys window 2>/dev/null | grep mLastAppearance")); await at(page, "/me/settings"); await expect.poll(light).toBe(true); await page.getByRole("radio", { name: "Dark" }).or(btn(page, "Dark")).first().click(); await expect.poll(light).toBe(false); await page.getByRole("radio", { name: "Light" }).or(btn(page, "Light")).first().click(); await expect.poll(light).toBe(true);
});
test("Google opens over the app and Back returns to sign-in", async ({ page }) => {
  await at(page, "/signin"); await page.locator("form, main").getByRole("checkbox").first().click().catch(() => undefined); await btn(page, /Google/).first().click(); await other(); console.log("      google:", inFront()); await wait(1500); for (let k = 0; k < 3 && !inFront().startsWith(PKG); k++) { back(); await wait(1000); } await ours(); await expect(btn(page, /Google/).first()).toBeEnabled();
});
