import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, lit, look, person, PLUG_KEY, sql, test, type Person } from "./partnersCheckHelpers";

/** Roam Plug's new pages: opening, Nearby, search, a place, Add a place (docs/plans/roam-plug-revamp.md §8, §10). */
test.use({ timezoneId: "America/Jamaica", locale: "en-US" });
const always = Object.fromEntries(["sun", "mon", "tue", "wed", "thu", "fri", "sat"].map((d) => [d, ["00:00", "24:00"]])), never = { mon: null };
type Here = { lat: number; lng: number };
/** Each test looks from its own spot off the coast, so tests don't see each other's places. */
const spot = (): Here => ({ lat: 17.62 + Math.random() * 0.02, lng: -78.5 + Math.random() * 2.4 });
let mine: string[] = [], towns: string[] = [];
test.afterEach(() => {
  if (mine.length) sql(`delete from places.place where id in (${mine.map(lit).join(",")})`);
  if (towns.length) sql(`delete from geo.boundaries where pcode in (${towns.map(lit).join(",")})`);
  mine = []; towns = [];
});
function place(at: Here, north: number, type: string, name: string, o: { has?: string[]; opening?: unknown; prices?: unknown; phone?: string; address?: string } = {}) {
  const id = `e2e-${randomUUID()}`; mine.push(id);
  sql(`insert into places.place (id, place_type, name, lat, lng, brand_id, country, status, address, phone, parish) values (${lit(id)}, ${lit(type)}, ${lit(name)}, ${at.lat + north / 111_195}, ${at.lng}, ${type === "atm" ? "(select id from places.brand where slug = 'ncb')" : "null"}, 'JM', 'verified', ${o.address ? lit(o.address) : "null"}, ${o.phone ? lit(o.phone) : "null"}, 'Kingston');
    insert into places.public_place (id, name, place_type, lat, lng, address) select id, name, place_type, lat, lng, address from places.place where id = ${lit(id)} on conflict (id) do nothing;
    update places.public_place set facility_types = ${lit(`{${(o.has ?? []).join(",")}}`)}, details = details || ${lit(JSON.stringify(o.opening ? { opening: o.opening } : {}))}::jsonb, prices = ${lit(JSON.stringify(o.prices ?? {}))}, price_updated_at = ${o.prices ? "now()" : "null"} where id = ${lit(id)}`);
  return id;
}
function town(at: Here, name: string) {
  const n = String(Math.floor(Math.random() * 8e5) + 1e5), codes = [`JM${n}`, `JM${n}01`, `JM${n}0101`]; towns.push(codes[2], codes[1], codes[0]);
  sql(`insert into geo.boundaries (pcode, admin_level, parent_pcode, name, slug, center_lat, center_lng) values (${lit(codes[0])}, 1, null, 'Manchester', ${lit(`m-${n}`)}, null, null), (${lit(codes[1])}, 2, ${lit(codes[0])}, 'Middle', ${lit(`d-${n}`)}, null, null), (${lit(codes[2])}, 3, ${lit(codes[1])}, ${lit(name)}, ${lit(`t-${n}`)}, ${at.lat}, ${at.lng})`);
}
/** Every page asks from its own address, so the per-minute limits never mix tests up. */
const asks: string[] = [];
test.beforeEach(async ({ page }) => {
  const ip = `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250)).join(".")}`; asks.length = 0;
  await page.route("**/functions/v1/**", async (r) => { const url = r.request().url(), headers = { ...r.request().headers(), "cf-connecting-ip": ip, "x-forwarded-for": ip }; asks.push(`${r.request().method()} ${url}`);
    if (!url.includes("/v1/nearby")) return void await r.continue({ headers }).catch(() => undefined);
    // Other tests put places down at the same time: this one sees its own.
    try { const answer = await r.fetch({ headers }), body = await answer.json(); if (body.rows) body.rows = body.rows.filter((x: { id: string }) => mine.includes(x.id)); await r.fulfill({ response: answer, json: body }); } catch { await r.abort().catch(() => undefined); }
  });
});
const stand = async (page: Page, at: Here, accuracy = 12) => { await page.context().grantPermissions(["geolocation"]); await page.context().setGeolocation({ latitude: at.lat, longitude: at.lng, accuracy }); };
const btn = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const rows = (page: Page) => page.locator("[data-live-row=place]").evaluateAll((els) => els.map((e) => e.getAttribute("data-live-name")));
const row = (page: Page, name: string) => page.locator(`[data-live-row=place][data-live-name="${name}"]`);
const go = async (page: Page, path: string) => { await page.goto(`/#${path}`); };
/** Home first, then the map: Nearby is one tap further now. */
const near = async (page: Page) => { await expect(page).toHaveURL(/#\/home/); await go(page, "/nearby"); };
const said = (page: Page, text: string | RegExp) => expect(page.locator(".rp-toast").filter({ hasText: text })).toBeVisible();
async function signIn(page: Page, who: Person) {
  await page.getByRole("textbox", { name: "Email" }).fill(who.email); await page.getByLabel("Password", { exact: true }).fill(who.password);
  const tick = page.getByRole("checkbox"); if (await tick.count() && await tick.getAttribute("aria-checked") === "false") await tick.click();
  await page.locator("form").getByRole("button", { name: "Sign in", exact: true }).click();
}
async function signedIn(page: Page, who: Person, path: string) {
  await page.goto("/#/welcome"); await page.evaluate(([k, s]) => { localStorage.setItem(k, s); }, [PLUG_KEY, JSON.stringify(who.session)]); await page.goto("about:blank"); await page.goto(`/#${path}`);
}

test("look: first time in: welcome, driver or pedestrian, what's near, one place and back", async ({ page }) => {
  const at = spot(), w = randomUUID().slice(0, 4); await stand(page, at);
  place(at, 180, "taxi_stand", `Stand ${w}`, { opening: always, has: ["shelter", "restroom"], address: "2 Main Street" }); place(at, 420, "pharmacy", `Shut Pharmacy ${w}`, { opening: never }); place(at, 1300, "atm", `Cash ${w}`);
  place(at, 700, "gas_station", `Fuel ${w}`, { has: ["fuel_pump", "restroom", "air_water"], prices: { e10_87: 178.4, e10_90: 185.2, diesel: 182.1 }, opening: always });
  await page.goto("/"); await expect(btn(page, "Pedestrian")).toBeVisible(); await look(page, "r-welcome"); await btn(page, "Pedestrian").click(); await near(page);
  // The gas station has a restroom, so it's for people on foot too.
  await expect.poll(() => rows(page)).toEqual([`Stand ${w}`, `Shut Pharmacy ${w}`, `Fuel ${w}`, `Cash ${w}`]); await expect(row(page, `Stand ${w}`)).toContainText(/Open.*180 m/s); await expect(row(page, `Cash ${w}`)).toContainText("1.3 km"); await expect(row(page, `Fuel ${w}`)).toContainText("$178.40"); await look(page, "r-nearby");
  await go(page, "/nearby?show=fuel"); await expect.poll(() => rows(page)).toEqual([`Fuel ${w}`]); await look(page, "r-driving"); await go(page, "/nearby");
  await row(page, `Stand ${w}`).click(); await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Stand ${w}`); await expect(page.getByText("2 Main Street")).toBeVisible(); await expect(page.getByRole("region", { name: "Also here" })).toContainText("Shelter"); await expect(page.getByRole("link", { name: "Walk to the stand" })).toHaveAttribute("href", /travelmode=walking/); await look(page, "r-place");
  await btn(page, "Go back").click(); await expect(row(page, `Cash ${w}`)).toBeVisible();
  // Coming back later: straight to Home, and the exact place never left the phone.
  await page.goto("/"); await expect(page).toHaveURL(/home/); expect(asks.filter((x) => x.includes(String(at.lat).slice(0, 7)))).toEqual([]); expect(asks.some((x) => /lat=17\.\d\d&lng=-7\d\.\d\d&/.test(x))).toBe(true);
});

test("look: filter: what, open now, how far, must have; Back closes it; the address keeps it", async ({ page }) => {
  const at = spot(), w = randomUUID().slice(0, 4); await stand(page, at);
  place(at, 200, "restaurant", `Open Food ${w}`, { opening: always, has: ["restroom"] }); place(at, 300, "restaurant", `Shut Food ${w}`, { opening: never }); place(at, 2500, "restaurant", `Far Food ${w}`, { opening: always, has: ["restroom"] }); place(at, 100, "atm", `Cash ${w}`);
  await go(page, "/nearby"); await expect.poll(() => rows(page)).toHaveLength(4); await go(page, "/nearby?show=food"); await expect.poll(() => rows(page)).toEqual([`Open Food ${w}`, `Shut Food ${w}`, `Far Food ${w}`]);
  await btn(page, "More").click(); const sheet = page.getByRole("dialog", { name: "Filter" }); await expect(sheet.getByRole("button", { name: "Show 3 places" })).toBeVisible(); await look(page, "r-filter");
  await sheet.getByRole("switch", { name: "Open now" }).click(); await expect(sheet.getByRole("button", { name: "Show 2 places" })).toBeVisible(); await sheet.getByRole("button", { name: "1 km" }).click(); await expect(sheet.getByRole("button", { name: "Show 1 place" })).toBeVisible();
  await sheet.getByRole("group", { name: "It must have" }).getByRole("button", { name: "Restroom" }).click(); await sheet.getByRole("button", { name: "Show 1 place" }).click(); await expect(sheet).toHaveCount(0); await expect.poll(() => rows(page)).toEqual([`Open Food ${w}`]); await page.reload(); await expect.poll(() => rows(page)).toEqual([`Open Food ${w}`]);
  await btn(page, /^More/).click(); await expect(sheet).toBeVisible(); await page.goBack(); await expect(sheet).toHaveCount(0); await expect(page).toHaveURL(/open=1/);
  await btn(page, /^More/).click(); await sheet.getByRole("group", { name: "It must have" }).getByRole("button", { name: "Parking" }).click(); await sheet.getByRole("button", { name: "Show 0 places" }).click(); await expect(page.getByText("Nothing matches")).toBeVisible(); await look(page, "r-nothing"); await btn(page, "Clear filters").click(); await expect.poll(() => rows(page)).toHaveLength(3);
  // The whole list, then the map again.
  await btn(page, "Show the full list").press("Enter"); await expect(btn(page, "Show the map")).toBeVisible(); await look(page, "r-full-list"); await btn(page, "Show the map").press("Enter"); await expect(btn(page, "Add a place").first()).toBeVisible();
});

test("the map: a pin picks one place, Show all brings the rest back", async ({ page }) => {
  const at = spot(), w = randomUUID().slice(0, 4); await stand(page, at); place(at, 150, "atm", `<b>Cash</b> ${w}`); place(at, -350, "atm", `Other ${w}`);
  await go(page, "/nearby"); await expect.poll(() => rows(page)).toHaveLength(2); await page.locator(".rp-pin").and(page.getByRole("button", { name: `<b>Cash</b> ${w}` })).click(); await expect.poll(() => rows(page)).toEqual([`<b>Cash</b> ${w}`]); await look(page, "r-picked"); await btn(page, "Show all").click(); await expect.poll(() => rows(page)).toHaveLength(2);
});

test("look: location off: a town instead, then changed back", async ({ page }) => {
  const at = spot(), w = `Zed${randomUUID().slice(0, 4)}`; town(at, `${w} Town`); place(at, 300, "taxi_stand", `Stand ${w}`);
  await page.goto("/"); await btn(page, "Pedestrian").click(); await near(page); await expect(page.getByText("Where are you?")).toBeVisible(); await look(page, "r-no-location"); await btn(page, "Use my location").click(); await said(page, "Location is off");
  await btn(page, "Choose a town").click(); await page.getByRole("textbox", { name: "Choose a town" }).fill("qqqq"); await expect(page.getByText("No town by that name")).toBeVisible(); await page.getByRole("textbox", { name: "Choose a town" }).fill(w); await expect(page.locator("[data-live-row=town]")).toContainText("Manchester"); await look(page, "r-town"); await page.locator("[data-live-row=town]").click();
  await expect.poll(() => rows(page)).toEqual([`Stand ${w}`]); await expect(page.getByText(`${w} Town`)).toBeVisible(); await expect(row(page, `Stand ${w}`)).toContainText("300 m"); await look(page, "r-in-town"); await page.reload(); await expect.poll(() => rows(page)).toEqual([`Stand ${w}`]);
  await btn(page, "Change").click(); await expect(page).toHaveURL(/town/); await btn(page, "Go back").click(); await stand(page, at); await btn(page, "My location").click(); await expect(page.getByText(`${w} Town`)).toHaveCount(0); await expect.poll(() => rows(page)).toEqual([`Stand ${w}`]);
});

test.describe("abroad", () => {
  test.use({ timezoneId: "America/Barbados" });
  test("look: a country that isn't live: told when it is, or look around Jamaica", async ({ page }) => {
    const who = await person("Bajan Test"); await stand(page, { lat: 13.1, lng: -59.6 });
    await page.goto("/"); await btn(page, "Pedestrian").click(); await near(page); await expect(page.getByText("Roam Plug isn't in Barbados yet")).toBeVisible(); await look(page, "r-not-yet"); await btn(page, "Tell me when it is").click();
    await expect(page.getByText("Sign in and we'll tell you when Roam Plug is in Barbados")).toBeVisible(); await signIn(page, who); await expect.poll(() => sql(`select country from explorer.country_interest where user_id = ${lit(who.id)}`)).toBe("BB"); await expect(page).toHaveURL(/country/);
    await btn(page, /Look around Jamaica/).click(); await expect(page).toHaveURL(/nearby|home/); await go(page, "/nearby"); await expect(page.getByText("Where in Jamaica?")).toBeVisible(); await btn(page, "Choose a town").click(); await expect(page).toHaveURL(/town/);
  });
  test("location off and the phone's clock is abroad: asked which country", async ({ page }) => {
    await page.goto("/"); await btn(page, "Pedestrian").click(); await near(page); await expect(page.getByRole("heading", { level: 1 })).toHaveText("Where are you?"); await look(page, "r-country"); await btn(page, /Jamaica/).click(); await expect(page).toHaveURL(/nearby/); await expect(btn(page, "Choose a town")).toBeVisible();
  });
});

test("abroad with the clock still on Jamaica: never says Jamaica isn't here", async ({ page }) => {
  await stand(page, { lat: 25.76, lng: -80.19 }); await page.goto("/"); await btn(page, "Pedestrian").click(); await near(page); await expect(page.getByText("Roam Plug isn't in this country yet")).toBeVisible(); await expect(btn(page, "Tell me when it is")).toHaveCount(0); await expect(btn(page, "Look around Jamaica")).toBeVisible();
});

test("the list follows a finger up and down, and stays there", async ({ page }) => {
  const at = spot(); await stand(page, at); place(at, 180, "taxi_stand", "Drag Stand"); await go(page, "/nearby"); await expect(row(page, "Drag Stand")).toBeVisible();
  const pull = async (name: string, by: number) => { const b = (await btn(page, name).boundingBox())!; const x = b.x + b.width / 2, y = b.y + b.height / 2; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + by / 2, { steps: 4 }); await page.mouse.move(x, y + by, { steps: 4 }); await page.mouse.up(); };
  await pull("Show the full list", -180); await page.waitForTimeout(500); await expect(btn(page, "Show the map")).toBeVisible();
  await pull("Show the map", 180); await page.waitForTimeout(500); await expect(btn(page, "Show the full list")).toBeVisible();
  await btn(page, "Show the full list").click(); await page.waitForTimeout(400); await expect(btn(page, "Show the map")).toBeVisible();
});

test("add a place: backed out of signing in: nothing goes until Send is tapped again", async ({ page }) => {
  const at = spot(); await stand(page, at); const who = await person("Dana Test");
  await go(page, "/add"); await page.getByRole("radio", { name: "ATM" }).click(); await btn(page, "Next").click(); await expect(page.getByText("Move the map to place the pin")).toBeVisible(); await btn(page, "Next").click();
  await page.getByRole("textbox", { name: "Name" }).fill("Held ATM"); await btn(page, "Send").click(); await expect(page).toHaveURL(/signin/); await btn(page, "Go back").click(); await expect(btn(page, "Send")).toBeVisible();
  await signedIn(page, who, "/add?step=3"); await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("Held ATM"); await page.waitForTimeout(1500);
  await expect(btn(page, "Send")).toBeVisible(); expect(asks.filter((a) => a.startsWith("POST") && a.includes("/pins"))).toEqual([]);
});

test("look: fuel and toll prices, and who said so", async ({ page }) => {
  const at = spot(), w = randomUUID().slice(0, 4); await stand(page, at); const id = place(at, 900, "gas_station", `A Very Long Gas Station Name Half Way Tree ${w}`, { prices: { e10_87: 178.4, e10_90: 185.2, diesel: 182.1 }, opening: always, has: ["restroom", "atm", "air_water", "convenience_store", "fuel_pump"], phone: "876-555-0101", address: "12 Hagley Park Road" });
  await go(page, `/places/${id}`); const prices = page.getByRole("region", { name: "Fuel prices" }); await expect(prices).toContainText(/87.*\$178\.40.*90.*\$185\.20.*Diesel.*\$182\.10.*Community price/s); await expect(page.getByRole("link", { name: /^Call/ })).toHaveAttribute("href", "tel:+18765550101"); await expect(page.getByRole("link", { name: "Directions" })).toHaveAttribute("href", /travelmode=driving/); await expect(page.getByText("900 m")).toBeVisible(); await look(page, "r-fuel");
  await go(page, `/stations/${id}/directions`); await expect(page).toHaveURL(new RegExp(`places/${id}`)); await go(page, "/places/never-was"); await expect(page.getByText("This place isn't on Roam Plug")).toBeVisible(); await look(page, "r-gone"); await btn(page, "See what's near").click(); await expect(page).toHaveURL(/nearby/);
});

test("look: save while signed out: sign in, saved by itself, back on the same page", async ({ page }) => {
  const at = spot(), w = randomUUID().slice(0, 4), who = await person("Sam Saver"); await stand(page, at); const id = place(at, 200, "pharmacy", `Keep ${w}`);
  await go(page, "/nearby"); await row(page, `Keep ${w}`).click(); await btn(page, "Save").click(); await expect(page.getByText(`Sign in to save Keep ${w}`)).toBeVisible(); await look(page, "r-signin");
  // Nothing goes on without the tick, and a wrong password says so.
  await page.getByRole("textbox", { name: "Email" }).fill(who.email); await page.getByLabel("Password", { exact: true }).fill("wrong-password"); await page.locator("form").getByRole("button", { name: "Sign in", exact: true }).click(); await expect(page.getByRole("alert")).toHaveText(/Tick the box to go on/); await page.getByRole("checkbox").click(); await page.locator("form").getByRole("button", { name: "Sign in", exact: true }).click(); await expect(page.getByRole("alert")).toContainText("Wrong email or password"); await look(page, "r-signin-wrong");
  await signIn(page, who); await expect(page).toHaveURL(new RegExp(`places/${id}`)); await expect(btn(page, "Remove from Saved")).toBeVisible(); expect(sql(`select item_id from explorer.saved_item where user_id = ${lit(who.id)}`)).toBe(id);
  await expect.poll(() => sql(`select consent_at is not null from explorer.profile where user_id = ${lit(who.id)}`)).toBe("t");
  await btn(page, "Go back").click(); await expect(page).toHaveURL(/nearby/); await btn(page, "Me").click(); await expect(page.getByText(who.email)).toBeVisible(); await look(page, "r-me"); await btn(page, /^bookmark|Saved/).click(); await expect(row(page, `Keep ${w}`)).toBeVisible(); await look(page, "r-saved");
  await row(page, `Keep ${w}`).click(); await btn(page, "Remove from Saved").click(); await said(page, "Removed from Saved"); await btn(page, "Go back").click(); await expect(page.getByText("Nothing saved yet")).toBeVisible(); await look(page, "r-saved-none");
  await page.goBack(); await btn(page, "Sign out").click(); await expect(btn(page, "Sign in")).toBeVisible(); await go(page, "/saved"); await expect(page.getByText("Sign in to keep things here")).toBeVisible();
});

test("a new account by email, and the way back from each step", async ({ page }) => {
  const email = `ui-${randomUUID().slice(0, 8)}@local.test`; await stand(page, spot()); await go(page, "/signin"); await btn(page, "Create account").click(); await expect(page.getByRole("heading", { level: 1 })).toHaveText("Create account"); await look(page, "r-create"); await page.locator("form").getByRole("button", { name: "Create account" }).click(); await expect(page.getByRole("alert")).toContainText("Type your name");
  await page.getByRole("textbox", { name: "Name" }).fill("Nia New"); await page.getByRole("textbox", { name: "Email" }).fill(email); await page.getByLabel("Password", { exact: true }).fill("short"); await page.locator("form").getByRole("button", { name: "Create account" }).click(); await expect(page.getByRole("alert")).toContainText("at least 8"); await page.getByLabel("Password", { exact: true }).fill(`Aa1${randomUUID()}`); await page.getByRole("checkbox").click(); await page.locator("form").getByRole("button", { name: "Create account" }).click();
  await expect.poll(() => sql(`select coalesce(max(p.display_name), '') from explorer.profile p join auth.users u on u.id = p.user_id where u.email = ${lit(email)}`)).toBe("Nia New"); await btn(page, "Pedestrian").click(); await expect(page).toHaveURL(/home/);
  await page.goto("/#/me"); await btn(page, "Sign out").click(); await btn(page, "Sign in").click(); await btn(page, "Forgot password").click(); await expect(page.getByRole("heading", { level: 1 })).toHaveText("Forgot password"); await look(page, "r-forgot"); await page.getByRole("textbox", { name: "Email" }).fill(email); await page.route("**/auth/v1/recover**", (r) => r.fulfill({ json: {} })); /* the test copy has no email */ await btn(page, "Send the link").click(); await expect(page.getByText("Check your email")).toBeVisible(); await btn(page, "Go back").click(); await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sign in");
});

test("look: Something's wrong: a price, sent once; with no signal it sends itself", async ({ page }) => {
  const at = spot(), w = randomUUID().slice(0, 4), who = await person("Rita Report"); await stand(page, at); const id = place(at, 200, "gas_station", `Pump ${w}`, { prices: { e10_87: 170 } }); const sent = () => sql(`select string_agg(concat_ws(' ', what, grade, price, note), ', ' order by created_at) from explorer.place_report where user_id = ${lit(who.id)}`);
  await signedIn(page, who, `/places/${id}`); await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Pump ${w}`); const open = async () => { await btn(page, "More").click(); await btn(page, "Something's wrong").click(); };
  await open(); const sheet = page.getByRole("dialog"); await sheet.getByRole("button", { name: "Send" }).click(); await expect(sheet.getByRole("alert")).toHaveText(/Choose what's wrong/); await sheet.getByRole("button", { name: "Wrong price" }).click(); await sheet.getByRole("textbox").fill("abc"); await sheet.getByRole("button", { name: "Send" }).click(); await expect(sheet.getByRole("alert")).toHaveText(/Check the price/); await sheet.getByRole("textbox").fill("179.90"); await look(page, "r-wrong"); await sheet.getByRole("button", { name: "Send" }).click(); await said(page, "Thank you"); await expect(sheet).toHaveCount(0); expect(sent()).toBe("price e10_87 179.90");
  await page.context().setOffline(true); await open(); await sheet.getByRole("button", { name: "It's closed" }).click(); await sheet.getByRole("button", { name: "Send" }).click(); await said(page, "It will send by itself"); await page.context().setOffline(false); await expect.poll(sent).toBe("price e10_87 179.90, closed"); await page.waitForTimeout(800); expect(sent()).toBe("price e10_87 179.90, closed");
});

test("look: add a place: kept when closed, sent after signing in, waits for a check", async ({ page }) => {
  const at = spot(), w = randomUUID().slice(0, 4), who = await person("Ada Adder"); await stand(page, at); await go(page, "/nearby"); await btn(page, "Add a place").first().click(); await expect(page.getByText("What is it?")).toBeVisible(); await btn(page, "Next").click(); await said(page, "Choose what it is"); await page.getByRole("radio", { name: "Taxi stand" }).click(); await look(page, "r-add-1"); await btn(page, "Next").click();
  await expect(page.getByText("Move the map to place the pin")).toBeVisible(); await look(page, "r-add-2"); await page.getByLabel("Add photo").setInputFiles({ name: "p.jpg", mimeType: "image/jpeg", buffer: await page.screenshot({ type: "jpeg" }) }); await expect(page.getByRole("img", { name: "The place" })).toBeVisible(); await look(page, "r-add-photo"); await btn(page, "Next").click();
  await btn(page, "Send").click(); await expect(page.getByRole("alert")).toContainText("Give it a name"); await page.getByRole("textbox", { name: "Name" }).fill(`New Stand ${w}`); await btn(page, "Set hours").click(); await btn(page, "Sat").click(); await btn(page, "Shelter").click(); await page.getByRole("textbox", { name: "Anything else?" }).fill("By the clock"); await look(page, "r-add-3");
  await btn(page, "Close").click(); await said(page, "Kept for later"); await go(page, "/nearby"); await btn(page, "Add a place").first().click(); await expect(page.getByRole("radio", { name: "Taxi stand" })).toHaveAttribute("aria-checked", "true"); await btn(page, "Next").click(); await expect(page.getByText("Move the map to place the pin")).toBeVisible(); await btn(page, "Next").click(); await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue(`New Stand ${w}`);
  await btn(page, "Go back").click(); await expect(page.getByText("Where is it?")).toBeVisible(); await btn(page, "Next").click(); await btn(page, "Send").click(); await expect(page.getByText(`Sign in to send New Stand ${w}`)).toBeVisible(); await signIn(page, who);
  await expect(page.getByRole("heading", { name: "Thank you" })).toBeVisible(); await expect(page.locator(".rp-chip.wait", { hasText: "Sent" })).toBeVisible(); await look(page, "r-sent"); const got = sql(`select concat_ws('|', place_type, status, country, attributes::text) from places.place where name = ${lit(`New Stand ${w}`)}`); expect(got).toMatch(/^taxi_stand\|pending\|JM\|/); expect(got).toContain('"sat": null'); mine.push(sql(`select id from places.place where name = ${lit(`New Stand ${w}`)}`)); expect(sql(`select payload ->> 'note' from places.place_change_proposal where place_id = ${lit(mine.at(-1))}`)).toBe("By the clock"); expect(sql(`select string_agg(facility_type, ',') from places.place_facility where place_id = ${lit(mine.at(-1))}`)).toBe("shelter");
  await btn(page, "Done").click(); await expect(page).toHaveURL(/nearby/); await go(page, "/add"); await expect(page.getByRole("radio", { name: "Taxi stand" })).toHaveAttribute("aria-checked", "false"); await go(page, "/contributions"); await expect(page.getByText(`New Stand ${w}`).first()).toBeVisible();
});
test("add a place: too unsure where the phone is, and location off", async ({ page }) => {
  await stand(page, spot(), 600); await go(page, "/add"); await page.getByRole("radio", { name: "ATM" }).click(); await btn(page, "Next").click(); await expect(page.getByText("Move outside for a better pin")).toBeVisible(); await btn(page, "Next").click(); await expect(page.getByText("Where is it?")).toBeVisible(); await look(page, "r-add-weak");
  const q = await page.context().browser()!.newContext({ viewport: { width: 393, height: 852 }, baseURL: new URL(page.url()).origin, serviceWorkers: "block" }); const p = await q.newPage(); await p.goto("/#/add"); await p.getByRole("radio", { name: "ATM" }).click(); await p.getByRole("button", { name: "Next" }).click(); await expect(p.getByRole("button", { name: "Use my location" })).toBeVisible(); await expect(p.getByRole("button", { name: "Next" })).toHaveCount(0); await q.close();
});

test("look: one search: kinds, towns, places, parts, nothing", async ({ page }) => {
  const at = spot(), w = `Qz${randomUUID().slice(0, 5)}`; await stand(page, at); town(at, `${w}ville`); place(at, 500, "supermarket", `${w} Market 100%`); await go(page, "/nearby"); await btn(page, "Search").click(); await expect(btn(page, "Beach")).toBeVisible(); await look(page, "r-search"); const box = page.getByRole("textbox", { name: "Search" });
  await box.fill(w.toLowerCase()); await expect(row(page, `${w} Market 100%`)).toContainText("500 m"); await expect(page.locator("[data-live-row=town]")).toContainText(`${w}ville`); await look(page, "r-search-found"); await row(page, `${w} Market 100%`).click(); await btn(page, "Go back").click(); await expect(box).toHaveValue(w.toLowerCase());
  await box.fill("100%"); await expect(row(page, `${w} Market 100%`)).toBeVisible(); await box.fill("toil"); await page.locator(".rp-row", { hasText: "Restroom" }).first().click(); await expect(page).toHaveURL(/show=restroom/); await page.goBack(); await box.fill("zzqqxx"); await expect(page.getByText("Nothing found")).toBeVisible(); await look(page, "r-search-none"); await page.getByText("Search parts for").click(); await expect(page.getByRole("textbox", { name: "Part name or number" })).toHaveValue("zzqqxx");
});

test("no signal, server down, too many: says so, keeps the last list, loads again by itself", async ({ page }) => {
  const at = spot(), w = randomUUID().slice(0, 4); await stand(page, at); const id = place(at, 200, "atm", `Kept ${w}`); await go(page, "/nearby"); await expect.poll(() => rows(page)).toEqual([`Kept ${w}`]); let mode = "down"; await page.route("**/v1/{nearby,place-page}**", (r) => (mode === "down" ? r.abort() : mode === "many" ? r.fulfill({ status: 429, json: { error: "Wait a minute, then try again" } }) : r.fallback())); await page.route("**/v1/place-page/**", (r) => (mode === "ok" ? r.fallback() : r.abort()));
  await page.reload(); await expect.poll(() => rows(page)).toEqual([`Kept ${w}`]); await btn(page, "No signal").click(); await said(page, "No signal. Saved"); await row(page, `Kept ${w}`).click(); await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Kept ${w}`); await btn(page, "Go back").click();
  await go(page, "/nearby?show=food"); await expect(page.getByText("Couldn't load places")).toBeVisible(); await look(page, "r-failed"); mode = "ok"; await btn(page, "Try again").click(); await expect(page.getByText("Know a good one?")).toBeVisible(); await look(page, "r-none-here"); await go(page, "/nearby"); await expect.poll(() => rows(page)).toEqual([`Kept ${w}`]); await expect(btn(page, "No signal")).toHaveCount(0); expect(id).toBeTruthy();
});

test("old links still open the right page, and the bar goes everywhere", async ({ page }) => {
  await stand(page, spot()); for (const [from, to] of [["/explore", /nearby/], ["/explore/list", /nearby/], ["/gps", /home|welcome/], ["/signup", /signin/], ["/otp", /signin/], ["/map/pin", /add/], ["/tolls", /show=tolls/], ["/account", /\/me/], ["/parts/results", /#\/parts$/], ["/nothing-here", /home|welcome/]] as const) { await go(page, from); await expect(page, from).toHaveURL(to); }
  await go(page, "/nearby"); await expect(page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Me", exact: true })).toBeVisible(); await btn(page, "Help").last().click(); await expect(page.getByRole("link", { name: "Call Police, 119" })).toBeVisible(); await btn(page, "Go").click(); await expect(btn(page, "Where to?")).toBeVisible(); await go(page, "/settings"); await expect(page.locator("[data-plug-screen]")).toBeVisible();
});

test("look: dark", async ({ page }) => {
  const at = spot(), w = randomUUID().slice(0, 4); await page.addInitScript(() => localStorage.setItem("plug-theme", "dark")); await stand(page, at); const id = place(at, 200, "gas_station", `Night ${w}`, { prices: { e10_87: 178.4, e10_90: 185.2 }, opening: always, has: ["restroom", "atm"] });
  await page.goto("/"); await expect(btn(page, "Pedestrian")).toBeVisible(); await expect(page.locator("html")).toHaveClass(/dark/); await look(page, "d-welcome"); await btn(page, "Pedestrian").click(); await near(page); await expect(row(page, `Night ${w}`)).toBeVisible(); await look(page, "d-nearby"); await btn(page, "More").click(); await look(page, "d-filter"); await page.goBack(); await go(page, `/places/${id}`); await expect(page.getByText("$178.40")).toBeVisible(); await look(page, "d-place"); await go(page, "/signin"); await expect(page.getByRole("checkbox")).toBeVisible(); await look(page, "d-signin"); await go(page, "/me"); await look(page, "d-me"); await go(page, "/add"); await look(page, "d-add");
});
test("abroad and only looking around: opened again, it doesn't ask again", async ({ page }) => {
  await stand(page, { lat: 25.76, lng: -80.19 }); await page.goto("/"); await btn(page, "Pedestrian").click(); await near(page); await btn(page, "Look around Jamaica").click(); await expect(page.getByText("Where in Jamaica?")).toBeVisible();
  await page.goto("about:blank"); await page.goto("/"); await near(page); await expect(page.getByText("Where in Jamaica?")).toBeVisible(); await page.waitForTimeout(1500); await expect(page).toHaveURL(/nearby/);
});
test("one person's tick isn't the next one's: signed out, the box is asked again", async ({ page }) => {
  const who = await person("First Test"); await page.goto("/#/signin"); await signIn(page, who); await expect.poll(() => sql(`select (consent_at is not null)::text from explorer.profile where user_id = ${lit(who.id)}`)).toBe("true");
  await page.goto("/#/me"); await btn(page, "Sign out").click(); await expect(btn(page, "Sign in")).toBeVisible(); await page.goto("/#/signin"); await expect(page.getByRole("checkbox")).toHaveAttribute("aria-checked", "false");
});
test("look: driver or pedestrian: neither is chosen, a driver gets the driver's Home, and it's asked once", async ({ page }) => {
  const at = spot(), w = randomUUID().slice(0, 4); await stand(page, at); place(at, 180, "taxi_stand", `Stand ${w}`, { opening: always }); place(at, 700, "gas_station", `Fuel ${w}`, { has: ["fuel_pump"], opening: always });
  await page.goto("/"); await expect(page.getByRole("heading", { name: "Are you a driver or a pedestrian?" })).toBeVisible(); for (const b of ["Driver", "Pedestrian"]) await expect(btn(page, b)).toBeVisible();
  const [a, b] = await Promise.all(["Driver", "Pedestrian"].map((n) => btn(page, n).boundingBox())); expect([a!.width, a!.height, a!.y]).toEqual([b!.width, b!.height, b!.y]); await look(page, "r-who");
  await btn(page, "Driver").click(); await page.getByRole("dialog").getByRole("button", { name: "Later" }).click(); await btn(page, "Fuel").click(); await expect(page).toHaveURL(/nearby\?show=fuel/); await expect.poll(() => rows(page)).toEqual([`Fuel ${w}`]);
  await page.goto("about:blank"); await page.goto("/"); await expect(page).toHaveURL(/home/); await expect(btn(page, "Mechanic")).toBeVisible(); await expect(page.getByRole("dialog")).toHaveCount(0);
});
test("signed in from the first page: still asked, with no Sign in button; opened before the question existed: asked once", async ({ page }) => {
  const who = await person("New Test"); await page.goto("/"); await btn(page, "Sign in").click(); await signIn(page, who); await expect(btn(page, "Driver")).toBeVisible(); await expect(btn(page, "Sign in")).toHaveCount(0); await btn(page, "Driver").click(); await expect(page).toHaveURL(/home/);
  // Saved to the account first: an answer that lands later writes it back here.
  await expect.poll(() => page.evaluate(() => { const h = JSON.parse(localStorage.getItem("plug-mine-home") || "{}"); return Boolean(h.who) && !h.unsent; })).toBe(true);
  await page.evaluate((k) => { for (const x of [k, "plug-mine-home"]) localStorage.removeItem(x); }, PLUG_KEY); await page.goto("about:blank"); await page.goto("/"); await expect(btn(page, "Pedestrian")).toBeVisible(); await btn(page, "Pedestrian").click(); await expect(page).toHaveURL(/home/);
});
