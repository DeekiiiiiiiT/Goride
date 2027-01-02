import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, lit, look, person, PLUG_KEY, sql, test, type Person } from "./partnersCheckHelpers";
import { TESTCOPY_API } from "./testcopySlot";

/** Log fuel with two photos, Fuel saved, and the fuel reminder (docs/plans/plug-home-and-signup.md §4.6, 4.7, 4.10; the numbers are its scenarios). */
test.use({ timezoneId: "America/Jamaica", locale: "en-US" });
test.beforeEach(async ({ page }) => {
  const ip = `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250)).join(".")}`;
  await page.route("**/functions/v1/**", async (r) => { await r.continue({ headers: { ...r.request().headers(), "cf-connecting-ip": ip, "x-forwarded-for": ip } }).catch(() => undefined); });
});
const btn = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const said = (page: Page, text: string | RegExp) => expect(page.locator(".rp-toast").filter({ hasText: text })).toBeVisible();
const alert = (page: Page) => page.getByRole("alert"), box = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });
async function api(p: Person, method: string, path: string, body?: unknown) {
  const form = body instanceof FormData;
  const r = await fetch(`${TESTCOPY_API}/functions/v1/explorer${path}`, { method, headers: { Authorization: `Bearer ${p.session.access_token}`, ...(form ? {} : { "Content-Type": "application/json" }) }, body: form ? body : body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() as any };
}
const ROOMY = "a7e5ca70-0000-4000-8000-000000000102";
/** A car, and fills so many days ago: [days, km, litres]. */
async function driver(fills: [number, number, number][] = [[-9, 47_508, 36], [-5, 48_005, 36.5]], catalog: string | null = ROOMY) {
  const p = await person("Dana Pump"), car = randomUUID(), user = lit(p.id), v = lit(car); expect((await api(p, "POST", "/join")).status).toBe(200);
  sql(`insert into explorer.user_vehicle (id, user_id, catalog_variant_id, year, make, model, plate, starting_odometer, fitness_scanned_at, registration_scanned_at, created_at) values (${v}, ${user}, ${catalog ? lit(catalog) : "null"}, 2020, 'Toyota', 'Roomy', '7421 KP', 47000, now(), now(), now() - interval '60 days');
    insert into explorer.odometer_reading (user_id, vehicle_id, reading, source, recorded_at) values (${user}, ${v}, 47000, 'start', now() - interval '60 days');
    ${fills.map(([day, km, litres]) => { const id = lit(randomUUID()); return `insert into explorer.fuel_log (id, user_id, vehicle_id, litres, amount, price_per_litre, grade, odometer, client_id, created_at) values (${id}, ${user}, ${v}, ${litres}, 6000, ${6000 / litres}, 'e10_87', ${km}, gen_random_uuid()::text, now() + interval '${day} days'); insert into explorer.odometer_reading (user_id, vehicle_id, reading, source, reference_id, recorded_at) values (${user}, ${v}, ${km}, 'fuel', ${id}, now() + interval '${day} days');`; }).join("\n")}`);
  return { p, car };
}
async function signedIn(page: Page, who: Person, path: string) {
  await page.goto("/#/welcome"); await page.evaluate(([k, s]) => { localStorage.setItem(k, s); }, [PLUG_KEY, JSON.stringify(who.session)]); await page.goto("about:blank"); await page.goto(`/#${path}`);
}
/** A made-up pump photo: hardly a picture at all, with its numbers after it, which only the test copy reads. */
const pump = (says: Record<string, unknown> | null) => ({ name: "pump.jpg", mimeType: "image/jpeg", buffer: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9]), Buffer.from(says ? `ROAMPUMP${JSON.stringify(says)}` : "nothing")]) });
const BOTH = { amount: 6244, amount_sure: true, liters: 35, liters_sure: true };
const give = (page: Page, label: string, file = pump(BOTH)) => page.getByLabel(label, { exact: true }).setInputFiles(file);
/** The dashboard reader costs money, so here its answer is made up. */
const dash = (page: Page, reading: number | null) => page.route("**/explorer/odometer-scan", (r) => r.fulfill({ json: { reading, unit: "km", confidence: "high" } }));
const screen = (page: Page, n: number) => page.locator(`[data-plug-screen="log-fuel-${n}"]`);
const last = (car: string) => sql(`select concat_ws('/', amount::float, litres::float, odometer::int) from explorer.fuel_log where vehicle_id = ${lit(car)} order by created_at desc limit 1`);
const reads = (p: Person) => sql(`select count(*) from explorer.pump_read where user_id = ${lit(p.id)}`);
const toPump = async (page: Page) => { await expect(screen(page, 1)).toBeVisible(); await btn(page, "Type it instead").click(); await expect(screen(page, 2)).toBeVisible(); };

test("look: 1. two photos, then one page to check, then what it did for the car", async ({ page }) => {
  const { p, car } = await driver(); await dash(page, 48_502); await signedIn(page, p, "/fuel"); await expect(screen(page, 1)).toBeVisible(); await look(page, "pump-odometer");
  await give(page, "Take a photo of the odometer"); await expect(screen(page, 2)).toBeVisible(); await expect(page.getByText("The pump or the receipt")).toBeVisible(); await look(page, "pump-photo");
  await give(page, "Take a photo of the pump"); await expect(screen(page, 3)).toBeVisible(); await expect(box(page, "Odometer")).toHaveValue("48,502"); await expect(page.getByText("+497 km")).toBeVisible(); await expect(page.getByLabel("You paid")).toHaveValue("6,244"); await expect(page.getByLabel("Litres")).toHaveValue("35.0"); await expect(page.getByText("$178.40 a litre")).toBeVisible(); await look(page, "pump-check");
  await btn(page, "Save").click(); await expect(btn(page, "Done")).toBeVisible(); await expect(page.getByText("14.2", { exact: true })).toBeVisible(); await expect(page.getByText("497 km", { exact: true })).toBeVisible(); await expect(page.getByText("35.0 L of 87")).toBeVisible(); await expect(page.getByText("$6,244")).toBeVisible(); await expect(page.locator(".rp-savedfuel .big")).toContainText(/\d km(to|late for) /); await look(page, "pump-saved");
  expect(last(car)).toBe("6244/35/48502"); expect(reads(p)).toBe("1"); await page.locator(".rp-savedfuel .big").click(); await expect(page).toHaveURL(/garage\/plan/);
});
test("2. a number changed after the photo is the one saved", async ({ page }) => {
  const { p, car } = await driver(); await signedIn(page, p, "/fuel"); await toPump(page); await give(page, "Take a photo of the pump"); await box(page, "Odometer").fill("48502"); await page.getByLabel("Litres").fill("34.5"); await btn(page, "Save").click(); await expect(btn(page, "Done")).toBeVisible(); expect(last(car)).toBe("6244/34.5/48502");
});
test("3. a number it wasn't sure of is empty, and has to be typed", async ({ page }) => {
  const { p, car } = await driver(); await signedIn(page, p, "/fuel"); await toPump(page); await give(page, "Take a photo of the pump", pump({ ...BOTH, liters_sure: false })); await said(page, "Type the litres"); await expect(page.getByLabel("You paid")).toHaveValue("6,244"); await expect(page.getByLabel("Litres")).toHaveValue("");
  await box(page, "Odometer").fill("48502"); await btn(page, "Save").click(); await expect(alert(page)).toHaveText(/Type the litres/); await page.getByLabel("Litres").fill("35"); await btn(page, "Save").click(); await expect(btn(page, "Done")).toBeVisible(); expect(last(car)).toBe("6244/35/48502");
});
test("look: 4. a photo of something else: asks for the pump, and nothing is made up", async ({ page }) => {
  const { p } = await driver(); await signedIn(page, p, "/fuel"); await toPump(page); await give(page, "Take a photo of the pump", pump(null)); await expect(alert(page)).toHaveText(/Take a photo of the pump/); await expect(screen(page, 2)).toBeVisible(); await look(page, "pump-wrong"); await give(page, "Take a photo of the pump"); await expect(page.getByLabel("You paid")).toHaveValue("6,244");
  await give(page, "Scan the pump again", pump(null)); await said(page, "Take a photo of the pump"); await expect(page.getByLabel("You paid")).toHaveValue("6,244");
});
test("look: 5. a lost decimal point is asked about before it's saved", async ({ page }) => {
  const { p, car } = await driver(); await signedIn(page, p, "/fuel"); await toPump(page); await give(page, "Take a photo of the pump", pump({ amount: 6000, amount_sure: true, liters: 3000, liters_sure: true }));
  await said(page, "Type the litres"); await give(page, "Scan the pump again", pump({ amount: 6000, amount_sure: true, liters: 300, liters_sure: true })); await expect(page.getByLabel("Litres")).toHaveValue("300.0"); await box(page, "Odometer").fill("48502"); const before = last(car);
  await btn(page, "Save").click(); await expect(alert(page)).toHaveText(/Check the amount and litres\. If that's right, tap again/); expect(last(car)).toBe(before); await look(page, "pump-odd"); await page.getByLabel("Litres").fill("30"); await expect(alert(page)).toHaveCount(0); await btn(page, "Save").click(); await expect(btn(page, "Done")).toBeVisible(); expect(last(car)).toBe("6000/30/48502");
});
test("6. an odd price that's right can still be saved, and asks only once", async ({ page }) => {
  const { p, car } = await driver(); await signedIn(page, p, "/fuel?step=3"); await box(page, "Odometer").fill("50100"); await page.getByLabel("You paid").fill("1000"); await page.getByLabel("Litres").fill("20"); await btn(page, "Save").click(); await expect(alert(page)).toHaveText(/2,095 km since last time\. Check the amount and litres/); await btn(page, "Yes, save it").click(); await expect(btn(page, "Done")).toBeVisible(); expect(last(car)).toBe("1000/20/50100");
});
test("7. the 11th photo in a day is refused, and typing still saves", async ({ page }) => {
  const { p, car } = await driver(); sql(`insert into explorer.pump_read (user_id) select ${lit(p.id)} from generate_series(1, 10)`); await signedIn(page, p, "/fuel"); await toPump(page); await give(page, "Take a photo of the pump"); await said(page, "That's today's photo limit. Type the numbers"); await expect(screen(page, 3)).toBeVisible(); expect(reads(p)).toBe("10");
  await box(page, "Odometer").fill("48502"); await page.getByLabel("You paid").fill("6244"); await page.getByLabel("Litres").fill("35"); await btn(page, "Save").click(); await expect(btn(page, "Done")).toBeVisible(); expect(last(car)).toBe("6244/35/48502");
});
test("8. the reader is down: they type, and the server's own words never show", async ({ page }) => {
  const { p } = await driver(); await page.route("**/explorer/pump-scan", (r) => r.fulfill({ status: 503, json: { error: "secret", code: "down" } })); await signedIn(page, p, "/fuel"); await toPump(page); await give(page, "Take a photo of the pump"); await said(page, "We couldn't read it. Type the numbers"); await expect(screen(page, 3)).toBeVisible(); await expect(page.getByText("secret")).toHaveCount(0);
});
test("9. typing while a photo is still being read: its answer never lands on top", async ({ page }) => {
  const { p } = await driver(); let answer = () => undefined as void; const held = new Promise<void>((ok) => { answer = ok; }); await page.route("**/explorer/pump-scan", async (r) => { await held; await r.fulfill({ json: { amount: 9999, litres: 50 } }).catch(() => undefined); }); await signedIn(page, p, "/fuel"); await toPump(page);
  await give(page, "Take a photo of the pump"); await expect(page.getByText("Reading it…")).toBeVisible(); await btn(page, "Type it instead").click(); await page.getByLabel("You paid").fill("5000"); answer(); await page.waitForTimeout(900); await expect(page.getByLabel("You paid")).toHaveValue("5000"); await expect(page.getByLabel("Litres")).toHaveValue(""); await expect(screen(page, 3)).toBeVisible();
});
test("10. a dashboard it can't read: another try, or type it", async ({ page }) => {
  const { p } = await driver(); await dash(page, null); await signedIn(page, p, "/fuel"); await give(page, "Take a photo of the odometer"); await expect(alert(page)).toHaveText(/We couldn't read it\. Try again or type it/); await expect(screen(page, 1)).toBeVisible(); await toPump(page); await btn(page, "Type it instead").click(); await expect(box(page, "Odometer")).toHaveValue("");
  await page.unroute("**/explorer/odometer-scan"); await dash(page, 48_600); await give(page, "Scan the odometer"); await expect(box(page, "Odometer")).toHaveValue("48,600"); await expect(page.getByLabel("Scan the odometer again")).toBeAttached();
});
test("11. Back goes one step at a time and keeps the numbers; Close keeps them for later", async ({ page }) => {
  await page.addInitScript(() => { if (location.protocol !== "about:" && !localStorage.getItem("plug-mine-home")) localStorage.setItem("plug-mine-home", JSON.stringify({ started: "drive", ids: ["fuel", "tolls", "mechanic"], trip: false, car: true, changed: true, at: Date.now() - 1000 })); });
  const { p } = await driver(); await signedIn(page, p, "/garage"); await btn(page, "Log fuel").click(); await toPump(page); await give(page, "Take a photo of the pump"); await expect(screen(page, 3)).toBeVisible(); await btn(page, "Go back").click(); await expect(screen(page, 2)).toBeVisible(); await btn(page, "Go back").click(); await expect(screen(page, 1)).toBeVisible();
  await toPump(page); await btn(page, "Type it instead").click(); await expect(page.getByLabel("You paid")).toHaveValue("6,244"); await btn(page, "Close").click(); await said(page, "Kept for later"); await expect(page).toHaveURL(/#\/home/); await page.goto("/#/fuel?step=3"); await expect(page.getByLabel("You paid")).toHaveValue("6,244");
});
test("look: 12. the first fill says when km per litre comes; a car still being set up can log too, and gets the general plan's next service", async ({ page }) => {
  const { p } = await driver([], null); await signedIn(page, p, "/fuel?step=3"); await box(page, "Odometer").fill("47300"); await page.getByLabel("You paid").fill("6244"); await page.getByLabel("Litres").fill("35"); await page.getByRole("radio", { name: "90", exact: true }).click(); await btn(page, "Save").click(); await expect(page.getByText("Log your next fill to see your km per litre.")).toBeVisible(); await expect(page.locator(".rp-savedfuel .big")).toContainText(/(km|days?)(to|late for) /); await expect(page.getByText("35.0 L of 90")).toBeVisible(); await look(page, "pump-first");
});
test("look: 13. Fuel saved: late, by date only, and saved with no signal", async ({ page }) => {
  const { p } = await driver(); await signedIn(page, p, "/home"); const day = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Jamaica" });
  const show = async (more: Record<string, unknown>) => { await page.evaluate((s) => sessionStorage.setItem("plug-fuel-saved", JSON.stringify(s)), { station: "Manchester Road Gas", amount: 6244, litres: 35, grade: "e10_87", km: 497, rate: 14.2, usual: 13.6, next: null, later: false, ...more }); await page.goto("/#/me/settings"); await expect(page.locator("[data-plug-screen=settings]")).toBeVisible(); await page.goto("/#/fuel/saved"); await expect(btn(page, "Done")).toBeVisible(); }, big = page.locator(".rp-savedfuel .big");
  await show({ next: { code: "rotate_tires", every: 5000, name: "Rotate tires", leftKm: 484, dueOn: null, state: "soon" } }); await expect(big).toContainText("484 km"); await expect(big).toContainText("to Rotate tyres"); await expect(page.getByText("Usual 13.6")).toBeVisible(); await look(page, "saved-soon");
  await show({ rate: 12.1, next: { code: "oil", every: 5000, name: "Oil change", leftKm: -120, dueOn: null, state: "late" } }); await expect(big).toContainText("120 km"); await expect(big).toContainText("late for Oil change"); await look(page, "saved-late");
  await show({ next: { code: "wipers", every: null, name: "Wiper blades", leftKm: null, dueOn: day(12), state: "ok" } }); await expect(big).toContainText("14.2"); await expect(page.getByText("12 days")).toBeVisible(); await expect(page.getByText("to Wiper blades")).toBeVisible(); await look(page, "saved-date");
  // Late or nearly due by its date, with kilometres to spare: the date is what counts, as on the service plan.
  await show({ next: { code: "oil", every: 5000, name: "Oil change", leftKm: 2400, dueOn: day(-20), state: "late" } }); await expect(big).toHaveClass(/late/); await expect(big).toContainText("20 days"); await expect(big).toContainText("late for Oil change"); await expect(page.getByText("2,400 km")).toHaveCount(0); await look(page, "saved-late-day");
  await show({ next: { code: "oil", every: 5000, name: "Oil change", leftKm: 2400, dueOn: day(5), state: "soon" } }); await expect(big).toContainText("5 days"); await expect(big).not.toHaveClass(/late/);
  await show({ next: { code: "wipers", every: null, name: "Wiper blades", leftKm: null, dueOn: day(-3), state: "late" } }); await expect(big).toHaveClass(/late/); await expect(big).toContainText("3 days"); await expect(page.getByText("14.2", { exact: true })).toBeVisible();
  await show({ later: true }); await expect(big).toContainText("km per litre"); await expect(page.getByText("No signal. It will send by itself")).toBeVisible(); await look(page, "saved-later");
});
test("14. no signal: both photos are skipped, and the fill sends itself once", async ({ page, context }) => {
  const { p, car } = await driver(); await signedIn(page, p, "/garage"); await expect(page.getByText("48,005 km")).toBeVisible(); await context.setOffline(true); await btn(page, "Log fuel").click(); await expect(screen(page, 3)).toBeVisible(); await said(page, "No signal. Type the numbers"); await box(page, "Odometer").fill("48502"); await page.getByLabel("You paid").fill("6244"); await page.getByLabel("Litres").fill("35"); await btn(page, "Save").click(); await expect(page.getByText("No signal. It will send by itself")).toBeVisible();
  await context.setOffline(false); await expect.poll(() => last(car), { timeout: 15_000 }).toBe("6244/35/48502"); await page.waitForTimeout(1500); expect(sql(`select count(*) from explorer.fuel_log where vehicle_id = ${lit(car)}`)).toBe("3");
});
test("15. the server: only a real photo, only signed in, not when Fuel is off, and it's theirs to download", async () => {
  const { p } = await driver(); const send = (bytes: Buffer, who: Person | null = p) => { const f = new FormData(); f.append("country", "JM"); f.append("file", new File([new Uint8Array(bytes)], "p.jpg", { type: "image/jpeg" })); return fetch(`${TESTCOPY_API}/functions/v1/explorer/pump-scan`, { method: "POST", headers: who ? { Authorization: `Bearer ${who.session.access_token}` } : {}, body: f }).then(async (r) => ({ status: r.status, body: await r.json() as any })); };
  expect(await send(pump(BOTH).buffer)).toEqual({ status: 200, body: { amount: 6244, litres: 35 } }); expect((await send(pump(BOTH).buffer, null)).status).toBe(401); expect((await send(Buffer.from("not a photo"))).status).toBe(422); expect((await send(Buffer.concat([pump(BOTH).buffer, Buffer.alloc(5 * 1024 * 1024)]))).status).toBe(413); expect(reads(p)).toBe("1");
  expect((await api(p, "GET", "/me/export")).body.pump_read).toHaveLength(1);
});
test("16. two photos sent at the same moment can't both be the tenth", async () => {
  const { p } = await driver(); sql(`insert into explorer.pump_read (user_id) select ${lit(p.id)} from generate_series(1, 9)`); const send = () => { const f = new FormData(); f.append("file", new File([new Uint8Array(pump(BOTH).buffer)], "p.jpg", { type: "image/jpeg" })); return api(p, "POST", "/pump-scan", f).then((r) => r.status); }; expect((await Promise.all([send(), send(), send()])).sort()).toEqual([200, 429, 429]); expect(reads(p)).toBe("10");
});
test("look: 17. the fuel reminder: once for each fill, never with its switch off", async ({ page }) => {
  const every4: [number, number, number][] = [[-20, 47_100, 30], [-16, 47_500, 30], [-12, 47_900, 30]], a = await driver(every4, null), off = await driver(every4); await signedIn(page, off.p, "/me/alert-settings"); await expect(page.getByRole("switch", { name: "Fuel reminder" })).toHaveAttribute("aria-checked", "true"); await look(page, "alert-settings");
  const kept = page.waitForResponse((r) => r.url().endsWith("/me/alert-settings") && r.request().method() === "PUT"); await page.getByRole("switch", { name: "Fuel reminder" }).click(); await kept; const secret = sql("select value from private.fleet_ops_secrets where name = 'fleet_cron_secret'"), morning = () => fetch(`${TESTCOPY_API}/functions/v1/explorer/jobs/daily-alerts`, { method: "POST", headers: { "X-Fleet-Cron-Secret": secret } }).then((r) => r.status);
  const told = (p: Person) => sql(`select count(*) from explorer.notification where kind = 'fuel' and user_id = ${lit(p.id)}`); expect(await Promise.all([morning(), morning()])).toEqual([200, 200]); expect(await morning()).toBe(200); expect(told(a.p)).toBe("1"); expect(told(off.p)).toBe("0");
  await signedIn(page, a.p, "/me/alerts"); await expect(btn(page, /Filled up lately\?/)).toBeVisible(); await look(page, "alert-fuel"); await btn(page, /Filled up lately\?/).click(); await expect(screen(page, 1)).toBeVisible();
});
/** A pump read that answers only when it's told to. */
async function held(page: Page) { let answer = () => undefined as void; const wait = new Promise<void>((ok) => { answer = ok; }); await page.route("**/explorer/pump-scan", async (r) => { await wait; await r.fulfill({ json: { amount: 9999, litres: 50 } }).catch(() => undefined); }); return () => { answer(); return page.waitForTimeout(900); }; }
test("19. on the check page, a number typed or saved while a photo is read is kept", async ({ page }) => {
  const { p, car } = await driver(); const answer = await held(page); await signedIn(page, p, "/fuel?step=3"); await box(page, "Odometer").fill("48502"); await give(page, "Scan the pump"); await expect(page.getByText("Reading it…")).toBeVisible(); await page.getByLabel("You paid").fill("5000"); await expect(page.getByText("Reading it…")).toHaveCount(0); await page.getByLabel("Litres").fill("28"); await answer();
  await expect(page.getByLabel("You paid")).toHaveValue("5000"); await expect(page.getByLabel("Litres")).toHaveValue("28"); await btn(page, "Save").click(); await expect(btn(page, "Done")).toBeVisible(); expect(last(car)).toBe("5000/28/48502");
});
test("20. the phone's own Back while a photo is read: they stay where they went", async ({ page }) => {
  const { p } = await driver(); const answer = await held(page); await signedIn(page, p, "/fuel"); await toPump(page); await give(page, "Take a photo of the pump"); await expect(page.getByText("Reading it…")).toBeVisible(); await page.goBack(); await expect(screen(page, 1)).toBeVisible(); await expect(page.getByText("Fit the numbers in the frame")).toBeVisible(); await answer(); await expect(screen(page, 1)).toBeVisible();
  await btn(page, "Type it instead").click(); await btn(page, "Type it instead").click(); await expect(page.getByLabel("You paid")).toHaveValue("");
});
test("21. signal lost on the check page: Back leaves, ours and the phone's", async ({ page, context }) => {
  const { p } = await driver(); for (const phone of [false, true]) { await context.setOffline(false); await signedIn(page, p, "/garage"); await btn(page, "Log fuel").click(); await toPump(page); await btn(page, "Type it instead").click(); await box(page, "Odometer").fill("48502"); await context.setOffline(true); if (phone) await page.goBack(); else await btn(page, "Go back").click(); await said(page, "Kept for later"); await expect(page).toHaveURL(/#\/(home|welcome)/); }
});
test("look: 18. dark: the check page and Fuel saved", async ({ page }) => {
  const { p } = await driver(); await page.goto("/#/welcome"); await page.goto("/#/me/settings"); await btn(page, "Dark").click(); await signedIn(page, p, "/fuel"); await toPump(page); await give(page, "Take a photo of the pump"); await box(page, "Odometer").fill("48502"); await look(page, "dark-check"); await btn(page, "Save").click(); await expect(btn(page, "Done")).toBeVisible(); await look(page, "dark-saved");
});
