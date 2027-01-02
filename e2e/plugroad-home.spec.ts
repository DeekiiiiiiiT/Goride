import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, lit, look, person, PLUG_KEY, sql, test, type Person } from "./partnersCheckHelpers";
import { TESTCOPY_API } from "./testcopySlot";

/** Roam Plug's Home, Your Home and Add your vehicle (docs/plans/plug-home-and-signup.md; the numbers are its done tests in §10). */
test.use({ timezoneId: "America/Jamaica", locale: "en-US" });
test.setTimeout(60_000);
const ROOMY = "a7e5ca70-0000-4000-8000-000000000102";
const asks: string[] = [];
test.beforeEach(async ({ page }) => {
  const ip = `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250)).join(".")}`; asks.length = 0;
  await page.route("**/functions/v1/**", async (r) => { asks.push(`${r.request().method()} ${r.request().url().split("/functions/v1")[1]} ${r.request().postData() ?? ""}`); await r.continue({ headers: { ...r.request().headers(), "cf-connecting-ip": ip, "x-forwarded-for": ip } }).catch(() => undefined); });
});
const btn = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const dlg = (page: Page) => page.getByRole("dialog");
const dBtn = (page: Page, name: string | RegExp) => dlg(page).getByRole("button", { name, exact: typeof name === "string" });
const go = async (page: Page, path: string) => { await page.goto(`/#${path}`); };
const atHome = (page: Page) => expect(page).toHaveURL(/#\/home$/);
const tabs = (page: Page) => page.getByRole("navigation", { name: "Main" }).getByRole("button");
const buttons = (page: Page) => page.getByRole("group", { name: "Your buttons" }).getByRole("button").evaluateAll((els) => els.map((e) => (e as HTMLElement).innerText.replace(/^(add|edit)\s*/, "").trim()));
const listed = (page: Page) => dlg(page).locator(".rp-mine li b").allInnerTexts();
const stand = async (page: Page) => { await page.context().grantPermissions(["geolocation"]); await page.context().setGeolocation({ latitude: 18.0128, longitude: -76.7967, accuracy: 12 }); };
async function api(p: Person, method: string, path: string, body?: unknown) {
  const r = await fetch(`${TESTCOPY_API}/functions/v1/explorer${path}`, { method, headers: { Authorization: `Bearer ${p.session.access_token}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() as any };
}
async function joined(name = "Dana Test") { const p = await person(name); expect((await api(p, "POST", "/join")).status).toBe(200); return p; }
async function withCar(o: { catalog?: boolean; fills?: [number, number, number][]; name?: string } = {}) {
  const p = await joined(), v = lit(randomUUID()), user = lit(p.id);
  sql(`insert into explorer.user_vehicle (id, user_id, catalog_variant_id, year, make, model, nickname, plate, starting_odometer, fitness_scanned_at, registration_scanned_at, created_at) values (${v}, ${user}, ${o.catalog === false ? "null" : lit(ROOMY)}, 2020, 'Toyota', 'Roomy', ${o.name ? lit(o.name) : "null"}, '7421 KP', 47000, now(), now(), now() - interval '60 days');
    insert into explorer.odometer_reading (user_id, vehicle_id, reading, source, recorded_at) values (${user}, ${v}, 47000, 'start', now() - interval '60 days');
    ${(o.fills || []).map(([day, km, litres]) => { const id = lit(randomUUID()); return `insert into explorer.fuel_log (id, user_id, vehicle_id, litres, amount, price_per_litre, grade, odometer, client_id, created_at) values (${id}, ${user}, ${v}, ${litres}, 6000, ${6000 / litres}, 'e10_87', ${km}, gen_random_uuid()::text, now() + interval '${day} days'); insert into explorer.odometer_reading (user_id, vehicle_id, reading, source, reference_id, recorded_at) values (${user}, ${v}, ${km}, 'fuel', ${id}, now() + interval '${day} days');`; }).join("\n")}`);
  return p;
}
async function signedIn(page: Page, who: Person, path = "/home", home?: Record<string, unknown>) {
  await page.goto("/#/welcome"); await page.evaluate(([k, s, h]) => { localStorage.setItem(k, s); if (h) localStorage.setItem("plug-mine-home", h); }, [PLUG_KEY, JSON.stringify(who.session), home ? JSON.stringify(home) : ""]); await page.goto("about:blank"); await page.goto(`/#${path}`);
}
const DRIVE = { started: "drive", ids: ["fuel", "tolls", "mechanic"], trip: false, car: true, changed: true, at: Date.now() - 1000 }, FOOT = { started: "foot", ids: ["taxi", "bus", "atm"], trip: true, car: false, changed: true, at: Date.now() - 1000 };
async function signIn(page: Page, who: Person) {
  await page.getByRole("textbox", { name: "Email" }).fill(who.email); await page.getByLabel("Password", { exact: true }).fill(who.password);
  const tick = page.getByRole("checkbox"); if (await tick.count() && await tick.getAttribute("aria-checked") === "false") await tick.click();
  await page.locator("form").getByRole("button", { name: "Sign in", exact: true }).click();
}
/** Everything that matters is on the first view, above the bottom bar, with nothing to scroll to sideways. */
async function fits(page: Page, last: string | RegExp) {
  const b = (await btn(page, last).last().boundingBox())!, bar = (await page.getByRole("navigation", { name: "Main" }).boundingBox())!, foot = await page.locator(".rp-foot").boundingBox().catch(() => null);
  if (bar.y > 300) expect(b.y + b.height).toBeLessThanOrEqual((foot ?? bar).y + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
}

test("look: 1, 2 pedestrian: Home at once, nothing asked, each button opens its own map", async ({ page }) => {
  await page.addInitScript(() => { (window as any).__asked = 0; const was = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation); navigator.geolocation.getCurrentPosition = (...a: Parameters<typeof was>) => { (window as any).__asked++; was(...a); }; });
  await page.goto("/"); await btn(page, "Pedestrian").click(); await atHome(page); await expect(dlg(page)).toHaveCount(0);
  await expect.poll(() => buttons(page)).toEqual(["Taxi", "Bus", "ATM", "Add"]); await expect(btn(page, "Where to?")).toBeVisible(); await expect(tabs(page)).toHaveText([/Home/, /Go/, /Help/, /Me/]); await expect(btn(page, "Log fuel")).toHaveCount(0); await expect(page.getByText(/On foot|Driving/)).toHaveCount(0);
  await page.waitForTimeout(900); expect(await page.evaluate(() => (window as any).__asked)).toBe(0); await look(page, "home-foot"); if (page.viewportSize()!.height > 800) await fits(page, "Add");
  await stand(page); for (const [name, id] of [["Taxi", "taxi"], ["Bus", "bus"], ["ATM", "atm"]]) { await btn(page, name).click(); await expect(page).toHaveURL(new RegExp(`nearby\\?show=${id}`)); await expect(btn(page, name).first()).toHaveAttribute("aria-pressed", "true"); if (id === "bus") await look(page, "home-nearby"); await btn(page, "Go back").click(); await atHome(page); }
  await btn(page, "Where to?").click(); await expect(page).toHaveURL(/go\/find/); await page.goBack(); await btn(page, "Search").click(); await expect(page).toHaveURL(/search/); await btn(page, "Go back").click(); await atHome(page);
});

test("look: 3, 4 driver: Home, then the vehicle's sheet once; Later leaves the card", async ({ page }) => {
  await page.goto("/"); await btn(page, "Driver").click(); await atHome(page); await expect(dlg(page).getByRole("heading", { name: "Add your vehicle" })).toBeVisible();
  for (const t of ["Have these with you", "Fitness", "Registration", "Your next service", "Your km per litre", "A reminder before your papers end"]) await expect(dlg(page).getByText(t, { exact: true })).toBeVisible(); await expect(dlg(page).getByText(/fuel/i)).toHaveCount(0); await look(page, "home-add");
  await dBtn(page, "Later").click(); await expect(dlg(page)).toHaveCount(0); await expect.poll(() => buttons(page)).toEqual(["Fuel", "ATM", "Tolls", "Add"]); await expect(tabs(page)).toHaveText([/Home/, /Go/, /Help/, /Vehicle/, /Me/]); await expect(btn(page, "Where to?")).toHaveCount(0); await expect(btn(page, "What do you need?")).toBeVisible(); await expect(page.getByText("Know when your next service is due")).toBeVisible(); await look(page, "home-drive"); if (page.viewportSize()!.height > 800) await fits(page, "Add your vehicle");
  await page.reload(); await expect(btn(page, "Fuel")).toBeVisible(); await page.waitForTimeout(1200); await expect(dlg(page)).toHaveCount(0); await btn(page, "Vehicle").click(); await expect(btn(page, "Add your vehicle")).toBeVisible(); await look(page, "home-vehicle-tab");
});

test("4 scan my papers, signed out: sign in, then the scan, and Back doesn't bring the sheet again", async ({ page }) => {
  const p = await joined(); await page.goto("/"); await btn(page, "Driver").click(); await dBtn(page, "Scan my papers").click(); await expect(page.getByText("Sign in to add your vehicle")).toBeVisible(); await signIn(page, p); await expect(page).toHaveURL(/garage\/add/); await expect(page.getByRole("heading", { name: "Scan your fitness" })).toBeVisible();
  await btn(page, "Go back").or(btn(page, "Close")).first().click(); await atHome(page); await page.waitForTimeout(600); await expect(dlg(page)).toHaveCount(0);
});

test("look: 5 to 7 Your Home: add, move, remove, five at most, one at least; the bar follows the vehicle", async ({ page }) => {
  await page.goto("/"); await btn(page, "Pedestrian").click(); await btn(page, "Add").click(); await expect(dlg(page).getByRole("heading", { name: "Your Home" })).toBeVisible(); await expect.poll(() => listed(page)).toEqual(["Taxi", "Bus", "ATM"]); await look(page, "home-yours");
  await expect(dBtn(page, "Move Taxi up")).toBeDisabled(); await expect(dBtn(page, "Move ATM down")).toBeDisabled(); await dBtn(page, "Move ATM up").click(); await expect.poll(() => listed(page)).toEqual(["Taxi", "ATM", "Bus"]); await dBtn(page, "Remove Bus").click(); await dBtn(page, "Remove Taxi").click(); await expect(dBtn(page, "Remove ATM")).toBeDisabled();
  for (const n of ["Food", "Pharmacy", "Fuel", "Find a part"]) await dBtn(page, `Add ${n}`).click(); await expect(dlg(page).getByText("Remove one first")).toBeVisible(); await expect(dBtn(page, "Add Taxi")).toBeDisabled(); await expect.poll(() => listed(page)).toHaveLength(5); await look(page, "home-yours-full");
  await dlg(page).getByRole("switch", { name: "My vehicle" }).click(); await dlg(page).getByRole("switch", { name: "Where to?" }).click(); await dBtn(page, "Done").click(); await expect(dlg(page)).toHaveCount(0); await expect.poll(() => buttons(page)).toEqual(["ATM", "Food", "Pharmacy", "Fuel", "Find a part", "Change"]); await expect(btn(page, "Vehicle")).toBeVisible(); await expect(btn(page, "Where to?")).toHaveCount(0); await look(page, "home-seven");
  await page.reload(); await expect.poll(() => buttons(page)).toHaveLength(6); await btn(page, "Find a part").click(); await expect(page).toHaveURL(/#\/parts$/); await go(page, "/nearby"); await expect(page.locator(".rp-services .own button")).toHaveCount(4); await look(page, "home-nearby-many"); await go(page, "/home");
  // Both cards off: a search box at the top, and the bar has no Vehicle.
  await btn(page, "Change").click(); await dlg(page).getByRole("switch", { name: "My vehicle" }).click(); await page.goBack(); await expect(dlg(page)).toHaveCount(0); await expect(btn(page, "Vehicle")).toHaveCount(0); await expect(btn(page, "What do you need?")).toBeVisible();
});

test("look: Nearby: three cards, a plus for two more, and five completely different ones", async ({ page }) => {
  const row = () => page.locator(".rp-services button").evaluateAll((els) => els.map((e) => (e.getAttribute("aria-label") || e.textContent || "").trim())), fit = () => page.locator(".rp-services").evaluate((e) => [...e.querySelectorAll("button")].every((b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.width >= 47.5 && r.height >= 48 && b.scrollWidth <= b.clientWidth + 1; }));
  await stand(page); await page.goto("/"); await btn(page, "Driver").click(); await dBtn(page, "Later").click(); await go(page, "/nearby"); await expect.poll(row).toEqual(["Fuel", "ATM", "Tolls", "Add a card", "More"]); await look(page, "home-cards-three");
  await btn(page, "Add a card").click(); await expect(dlg(page).getByText("2 left")).toBeVisible(); await dBtn(page, "Add Hotel").click(); await expect(dlg(page).getByText("1 left")).toBeVisible(); await dBtn(page, "Done").click(); await expect.poll(row).toEqual(["Fuel", "ATM", "Tolls", "Hotel", "Add a card", "More"]); expect(await fit()).toBe(true);
  await btn(page, "Add a card").click(); await dBtn(page, "Add Pharmacy").click(); await expect(dlg(page).getByText("Remove one first")).toBeVisible(); await dBtn(page, "Done").click(); await expect.poll(row).toEqual(["Fuel", "ATM", "Tolls", "Hotel", "Pharmacy", "More"]); expect(await fit()).toBe(true); await look(page, "home-cards-five");
  // All five swapped for others, from the filter, and Home has the same.
  await btn(page, "More").click(); await dBtn(page, "Change my cards").click(); await expect(dlg(page).getByRole("heading", { name: "Your cards" })).toBeVisible(); await look(page, "home-cards-sheet");
  for (const [off, on] of [["Fuel", "Food"], ["ATM", "Police"], ["Tolls", "Beach"], ["Hotel", "Taxi"], ["Pharmacy", "Parking"]]) { await dBtn(page, `Remove ${off}`).click(); await dBtn(page, `Add ${on}`).click(); }
  await dBtn(page, "Done").click(); await expect(dlg(page)).toHaveCount(0); await expect.poll(row).toEqual(["Food", "Police", "Beach", "Taxi", "Parking", "More"]); expect(await fit()).toBe(true); await page.reload(); await expect.poll(row).toHaveLength(6); await go(page, "/home"); await expect.poll(() => buttons(page)).toEqual(["Food", "Police", "Beach", "Taxi", "Parking", "Change"]);
});

test("look: start again asks which one, and never touches the vehicle", async ({ page }) => {
  await page.goto("/"); await btn(page, "Pedestrian").click(); await btn(page, "Add").click(); await dBtn(page, "Remove Bus").click(); await dBtn(page, "Start again").click(); await expect(dBtn(page, "Driver")).toBeVisible(); await look(page, "home-again"); await dBtn(page, "Close").click(); await expect.poll(() => listed(page)).toEqual(["Taxi", "ATM"]);
  await dBtn(page, "Start again").click(); await dBtn(page, "Driver").click(); await expect.poll(() => listed(page)).toEqual(["Fuel", "ATM", "Tolls"]); await dBtn(page, "Done").click(); await expect(btn(page, "Vehicle")).toBeVisible();
});

test("22 the Home goes with the account: another phone has it, signing out clears it, the next person never sees it", async ({ page }) => {
  const browser = page.context().browser()!, p = await joined(); await signedIn(page, p, "/home", FOOT); await btn(page, "Add").click(); await dBtn(page, "Add Hotel").click(); await dBtn(page, "Done").click(); await expect.poll(async () => (await api(p, "GET", "/me/home")).body.home?.ids).toEqual(["taxi", "bus", "atm", "hotel"]);
  const q = await browser.newContext({ viewport: { width: 393, height: 852 }, baseURL: new URL(page.url()).origin, serviceWorkers: "block" }), other = await q.newPage(); await other.goto("/"); await btn(other, "Sign in").click(); await signIn(other, p); await atHome(other); await expect.poll(() => buttons(other)).toEqual(["Taxi", "Bus", "ATM", "Hotel", "Add"]); await q.close();
  await go(page, "/me"); await btn(page, "Sign out").click(); await expect(page).toHaveURL(/welcome/); await go(page, "/home"); await expect(btn(page, "Driver")).toBeVisible(); expect(await page.evaluate(() => localStorage.getItem("plug-mine-home"))).toBeNull();
});

test("a change with no signal is kept and sent when it's back", async ({ page, context }) => {
  const p = await joined(); await signedIn(page, p, "/home", FOOT); await expect.poll(async () => (await api(p, "GET", "/me/home")).body.home?.ids?.length).toBe(3); await btn(page, "Add").click(); await context.setOffline(true); await dBtn(page, "Remove Bus").click(); await dBtn(page, "Done").click(); await expect.poll(() => buttons(page)).toEqual(["Taxi", "ATM", "Add"]); await page.waitForTimeout(500); expect((await api(p, "GET", "/me/home")).body.home.ids).toHaveLength(3);
  await context.setOffline(false); await expect.poll(async () => (await api(p, "GET", "/me/home")).body.home.ids).toEqual(["taxi", "atm"]);
});

test("23 the older app, opened again: nobody is asked, the vehicle stays on Home, the sheet only for a driver with none", async ({ page }) => {
  const p = await withCar(); await page.goto("/#/welcome"); await page.evaluate(([k, s]) => { localStorage.clear(); localStorage.setItem(k, s); localStorage.setItem("plug-started", "true"); localStorage.setItem("plug-driving", "false"); localStorage.setItem("plug-has-car", "true"); }, [PLUG_KEY, JSON.stringify(p.session)]); await page.goto("about:blank"); await page.goto("/"); await atHome(page); await expect(btn(page, /^My vehicle/)).toBeVisible(); await expect(btn(page, "Where to?")).toBeVisible(); await expect(dlg(page)).toHaveCount(0);
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("plug-started", "true"); localStorage.setItem("plug-driving", "true"); }); await page.goto("about:blank"); await page.goto("/"); await atHome(page); await expect(dlg(page).getByRole("heading", { name: "Add your vehicle" })).toBeVisible();
});

test("look: 25 to 27 the vehicle on Home: its next service, km per litre, one not in the catalogue, late, failed", async ({ page }) => {
  const p = await withCar({ name: "Work car", fills: [[-20, 47_500, 35], [-3, 48_005, 34]] }); await signedIn(page, p, "/home", DRIVE); const card = btn(page, /^My vehicle/); await expect(card).toContainText(/left|late|over/); await expect(card.locator(".rp-carpic")).toBeVisible(); await expect(dlg(page)).toHaveCount(0); await look(page, "home-car"); if (page.viewportSize()!.height > 800) await fits(page, /^My vehicle/); await card.click(); await expect(page).toHaveURL(/#\/garage$/); await page.goBack();
  await btn(page, "Log fuel").click(); await expect(page).toHaveURL(/#\/fuel$/); await btn(page, "Go back").or(btn(page, "Close")).first().click(); await atHome(page);
  const odd = await withCar({ catalog: false }); await signedIn(page, odd, "/home", DRIVE); await expect(btn(page, /^My vehicle/)).toBeVisible(); await expect(btn(page, "Log fuel")).toBeVisible(); await look(page, "home-car-adding");
  await page.route("**/explorer/my-vehicle", (r) => r.fulfill({ status: 500, json: { error: "x" } })); const third = await withCar(); await page.evaluate(() => localStorage.clear()); await signedIn(page, third, "/home", DRIVE); await expect(btn(page, "Try again")).toBeVisible(); await expect(btn(page, "Add your vehicle")).toHaveCount(0); await look(page, "home-car-failed"); await page.unroute("**/explorer/my-vehicle"); await btn(page, "Try again").click(); await expect(btn(page, /^My vehicle/)).toBeVisible();
});

test("28 fuel with no vehicle: its papers first, always", async ({ page }) => {
  const p = await joined(); await signedIn(page, p, "/home", DRIVE); await expect(btn(page, "Add your vehicle")).toBeVisible(); await btn(page, "Log fuel").click(); await expect(page).toHaveURL(/garage\/add/); await expect(page.getByRole("heading", { name: "Scan your fitness" })).toBeVisible(); await expect(page.getByText(/skip/i)).toHaveCount(0); await go(page, "/fuel?step=3"); await expect(page).toHaveURL(/garage\/add/);
});

test("29 no signal: Home opens with the vehicle that was saved, and says so", async ({ page }) => {
  const p = await withCar({ name: "Kept car" }); await signedIn(page, p, "/home", DRIVE); await expect(btn(page, /^My vehicle/)).toBeVisible(); await page.route(/\/(functions|auth)\/v1\//, (r) => r.abort()); await page.reload(); await expect(btn(page, /^My vehicle/)).toBeVisible({ timeout: 20_000 }); await btn(page, "No signal").click(); await expect(page.locator(".rp-toast")).toContainText("Saved");
});

test("30, 31 the privacy tick is above every way in, and says so when it's missed", async ({ page }) => {
  await go(page, "/signin"); const tick = (await page.getByRole("checkbox").boundingBox())!; const google = page.getByRole("button", { name: /Google/ }); if (await google.count()) { expect(tick.y).toBeLessThan((await google.boundingBox())!.y); await google.click(); await expect(page.getByRole("alert")).toHaveText(/Tick the box to go on/); await expect(page).toHaveURL(/signin/); }
  expect(tick.y).toBeLessThan((await page.getByRole("textbox", { name: "Email" }).boundingBox())!.y); await look(page, "home-signin");
});

test("17 to 19 the counts: first open once, a day once, and never who", async ({ page }) => {
  await stand(page); await page.goto("/"); await page.waitForTimeout(800); expect(asks.filter((a) => a.includes("/used"))).toEqual([]); await btn(page, "Pedestrian").click(); await btn(page, "Taxi").click(); const said = () => asks.filter((a) => a.includes("/v1/used")).map((a) => JSON.parse(a.slice(a.indexOf("{")))); await expect.poll(() => said().map((s) => s.what), { timeout: 15_000 }).toEqual(["first_open", "open"]);
  for (const s of said()) { expect(s.way).toBe("foot"); expect(Object.keys(s).filter((k) => !["what", "way", "country"].includes(k))).toEqual([]); } await page.reload(); await page.waitForTimeout(3000); expect(said()).toHaveLength(2);
  const kept = await page.evaluate(() => { const k = JSON.parse(localStorage.getItem("plug-used")!); k.first = new Date(Date.parse(k.first) - 8 * 86_400_000).toISOString().slice(0, 10); localStorage.setItem("plug-used", JSON.stringify(k)); return k; }); expect(kept.told).toHaveLength(2); await page.reload(); await expect.poll(() => said().at(-1), { timeout: 15_000 }).toMatchObject({ what: "back_week_2", way: "foot" });
});

test("32 a part that's paused leaves Home with the rest", async ({ page }) => {
  await page.route("**/explorer/flags", (r) => r.fulfill({ json: { flags: { "plug.go": false, "plug.garage": false, "plug.parts": false, "plug.fuel_log": false } } })); const answered = page.waitForResponse("**/explorer/flags"); await page.goto("/"); await answered; await btn(page, "Driver").click(); await atHome(page); await page.waitForTimeout(900); await expect(dlg(page)).toHaveCount(0); await expect(btn(page, "Log fuel")).toHaveCount(0); await expect(btn(page, "Add your vehicle")).toHaveCount(0); await expect(btn(page, "Vehicle")).toHaveCount(0); await expect(btn(page, "What do you need?")).toBeVisible();
  await btn(page, "Add").click(); await expect(dlg(page).getByRole("switch")).toHaveCount(0); await expect(dBtn(page, "Add Find a part")).toHaveCount(0);
});

test("an old link still works, and a page opened from outside goes back to Home", async ({ page }) => {
  await stand(page); await page.goto("/"); await btn(page, "Pedestrian").click(); await go(page, "/nearby?show=tolls&go=driving"); await expect(page.locator(".rp-services")).toBeVisible(); await expect.poll(() => buttons(page).catch(() => [])).toEqual([]); await page.goto("about:blank"); await page.goto("/#/search"); await btn(page, "Go back").click(); await atHome(page);
});

test("look: dark", async ({ page }) => {
  await page.addInitScript(() => { if (location.origin !== "null") localStorage.setItem("plug-theme", "dark"); }); await page.goto("/"); await btn(page, "Driver").click(); await expect(dlg(page)).toBeVisible(); await look(page, "home-dark-add"); await dBtn(page, "Later").click(); await look(page, "home-dark-drive"); await btn(page, "Add").click(); await look(page, "home-dark-yours"); await dBtn(page, "Start again").click(); await dBtn(page, "Pedestrian").click(); await dBtn(page, "Done").click(); await look(page, "home-dark-foot");
  const p = await withCar({ fills: [[-20, 47_500, 35], [-3, 48_005, 34]] }); await signedIn(page, p, "/home", DRIVE); await expect(btn(page, /^My vehicle/)).toBeVisible(); await look(page, "home-dark-car");
});

test("28 a vehicle just added is never asked for again, even when the next load fails", async ({ page }) => {
  const p = await joined(); await signedIn(page, p, "/home", DRIVE); await expect(btn(page, "Add your vehicle")).toBeVisible(); await page.route("**/explorer/my-vehicle", (r) => r.fulfill({ status: 500, json: { error: "x" } })); await btn(page, "Log fuel").click(); await expect(page.getByText("Couldn't load your vehicle")).toBeVisible(); await expect(page).toHaveURL(/#\/fuel/);
});

test("29 a pedestrian can still find a tow truck in Help", async ({ page }) => {
  await stand(page); await page.goto("/"); await btn(page, "Pedestrian").click(); await atHome(page); await tabs(page).filter({ hasText: "Help" }).click(); await page.getByRole("button", { name: /Tow truck/ }).click(); await expect(page).toHaveURL(/#\/sos\/tow/);
});

test("30 coming back to an app left open counts the new day, once", async ({ page }) => {
  await stand(page); await page.goto("/"); await btn(page, "Pedestrian").click(); const opens = () => asks.filter((a) => a.includes("/used") && a.includes('"open"')).length; await expect.poll(opens, { timeout: 15_000 }).toBe(1);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("plug-used") ?? "")).toContain("open ");
  await page.evaluate(() => { const k = JSON.parse(localStorage.getItem("plug-used")!); k.told = ["first_open", "open 2020-01-01"]; localStorage.setItem("plug-used", JSON.stringify(k)); window.dispatchEvent(new Event("plug-app-back")); });
  await expect.poll(opens).toBe(2); await page.evaluate(() => { window.dispatchEvent(new Event("plug-app-back")); }); await page.waitForTimeout(600); expect(opens()).toBe(2);
});
