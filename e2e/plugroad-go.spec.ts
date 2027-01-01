import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, lit, look, person, PLUG_KEY, sql, test, type Person } from "./partnersCheckHelpers";
import { PHONE, shareShut } from "./plugPhone";

/** Roam Plug's Go and Help: taxi routes, fares, emergency numbers, the nearest help (docs/plans/roam-plug-revamp.md §4, §7, §14). */
test.use({ timezoneId: "America/Jamaica", locale: "en-US" });
const always = Object.fromEntries(["sun", "mon", "tue", "wed", "thu", "fri", "sat"].map((d) => [d, ["00:00", "24:00"]]));
/** Shut now, open again in two days. */
const closedDays = [2, 3].map((n) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-US", { weekday: "short", timeZone: "America/Jamaica" }).toLowerCase()), never = Object.fromEntries(closedDays.map((d) => [d, ["08:00", "09:00"]]));
type Here = { lat: number; lng: number };
type Town = Here & { id: string; name: string };
let mine: string[] = [], towns: string[] = [], routes: string[] = [];
test.afterEach(() => {
  if (routes.length) sql(`delete from places.route where id in (${routes.map(lit).join(",")})`);
  if (mine.length) sql(`delete from places.place where id in (${mine.map(lit).join(",")})`);
  if (towns.length) sql(`delete from geo.boundaries where pcode in (${towns.map(lit).join(",")})`);
  mine = []; towns = []; routes = [];
});
/** Its own corner, a few metres from where the rounded position lands, so nobody's nearest town is another test's. */
function spot(): Here {
  for (;;) {
    const at = { lat: Number((17.6203 + Math.floor(Math.random() * 36) * 0.01).toFixed(4)), lng: -78.4497 + Math.floor(Math.random() * 150) * 0.01 };
    if (sql(`select exists (select 1 from geo.boundaries where abs(center_lat - ${at.lat}) < 0.03 and abs(center_lng - ${at.lng}) < 0.03)`) === "f") return at;
  }
}
const letters = () => Array.from({ length: 5 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join("");
function town(at: Here, east: number, name: string): Town {
  const id = `JMA${randomUUID().replace(/-/g, "").slice(0, 9).toUpperCase()}`; towns.push(id); const lng = at.lng + east / 105_900;
  sql(`insert into geo.boundaries (pcode, admin_level, name, slug, center_lat, center_lng) values (${lit(id)}, 3, ${lit(name)}, ${lit(id.toLowerCase())}, ${at.lat}, ${lng})`);
  return { id, name, lat: at.lat, lng };
}
function place(at: Here, east: number, type: string, name: string, o: { opening?: unknown; phone?: string } = {}) {
  const id = `e2e-${randomUUID()}`; mine.push(id);
  sql(`insert into places.place (id, place_type, name, lat, lng, country, status, phone, parish) values (${lit(id)}, ${lit(type)}, ${lit(name)}, ${at.lat}, ${at.lng + east / 105_900}, 'JM', 'verified', ${o.phone ? lit(o.phone) : "null"}, 'Kingston');
    insert into places.public_place (id, name, place_type, lat, lng) select id, name, place_type, lat, lng from places.place where id = ${lit(id)} on conflict (id) do nothing;
    update places.public_place set details = details || ${lit(JSON.stringify(o.opening ? { opening: o.opening } : {}))}::jsonb where id = ${lit(id)};`);
  return id;
}
/** One published way, and the way back when it has a fare. */
function route(a: Town, b: Town, fare: number, o: { type?: string; via?: string; stand?: string; back?: number; backStand?: string } = {}) {
  const id = randomUUID(); routes.push(id); const way = (w: string, n: number) => `insert into places.route_way (route_id, way, state, checked_at, published_at) values (${lit(id)}, '${w}', 'published', now(), now()); insert into places.route_fare (route_id, way, amount, currency, checked_on) values (${lit(id)}, '${w}', ${n}, 'JMD', '2026-12-12');`;
  sql(`insert into places.route (id, country, type, town_a, town_b, via) values (${lit(id)}, 'JM', ${lit(o.type || "route_taxi")}, ${lit(a.id)}, ${lit(b.id)}, ${o.via ? lit(o.via) : "null"}); ${way("ab", fare)} ${o.back ? way("ba", o.back) : ""}
    ${o.stand ? `insert into places.route_stand values (${lit(id)}, 'a', ${lit(o.stand)});` : ""} ${o.backStand ? `insert into places.route_stand values (${lit(id)}, 'b', ${lit(o.backStand)});` : ""}`);
  return id;
}
const asks: string[] = [];
test.beforeEach(async ({ page }) => {
  const ip = `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250)).join(".")}`; asks.length = 0;
  await page.route("**/functions/v1/**", async (r) => { const url = r.request().url(), headers = { ...r.request().headers(), "cf-connecting-ip": ip, "x-forwarded-for": ip }; asks.push(`${r.request().method()} ${url}`);
    if (!url.includes("/v1/help?")) return void await r.continue({ headers }).catch(() => undefined);
    // Other tests put places down at the same time: this one sees its own.
    try { const answer = await r.fetch({ headers }), body = await answer.json(); for (const k in body.help) body.help[k] = body.help[k].filter((x: { id: string }) => mine.includes(x.id)); await r.fulfill({ response: answer, json: body }); } catch { await r.abort().catch(() => undefined); }
  });
});
const stand = async (page: Page, at: Here, accuracy = 12) => { await page.context().grantPermissions(["geolocation"]); await page.context().setGeolocation({ latitude: at.lat, longitude: at.lng, accuracy }); };
/** The Home they have: with the vehicle on it, Help is a driver's. */
const travels = async (page: Page, how: "foot" | "drive") => { await page.goto("/#/me"); await page.evaluate((h) => localStorage.setItem("plug-mine-home", JSON.stringify({ started: h, ids: ["atm"], trip: true, car: h === "drive", changed: true, at: 1 })), how); await page.goto("about:blank"); };
const btn = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const row = (page: Page, kind: string, name: string) => page.locator(`[data-live-row=${kind}][data-live-name="${name}"]`);
const go = async (page: Page, path: string) => { await page.goto(`/#${path}`); };
const said = (page: Page, text: string | RegExp) => expect(page.locator(".rp-toast").filter({ hasText: text })).toBeVisible();
const title = (page: Page, text: string) => expect(page.getByRole("heading", { level: 1 })).toHaveText(text);
async function signIn(page: Page, who: Person) {
  await page.getByRole("textbox", { name: "Email" }).fill(who.email); await page.getByLabel("Password", { exact: true }).fill(who.password);
  const tick = page.getByRole("checkbox"); if (await tick.count() && await tick.getAttribute("aria-checked") === "false") await tick.click();
  await page.locator("form").getByRole("button", { name: "Sign in", exact: true }).click();
}
async function signedIn(page: Page, who: Person, path: string) {
  await page.goto("/#/welcome"); await page.evaluate(([k, s]) => { localStorage.setItem(k, s); }, [PLUG_KEY, JSON.stringify(who.session)]); await page.goto("about:blank"); await page.goto(`/#${path}`);
}
/** Home with a stand, Christy straight there and back, Faraway only by changing in Christy, Hamlet with no taxi of its own beside Christy. */
function network() {
  const at = spot(), w = letters(), home = town(at, 40, `Home ${w}`), christy = town(at, 20_000, `Christy ${w}`), far = town(at, 38_000, `Faraway ${w}`), hamlet = town(at, 23_000, `Hamlet ${w}`);
  const s1 = place(at, 700, "taxi_stand", `Main Stand ${w}`), s2 = place(at, 20_200, "taxi_stand", `Christy Stand ${w}`);
  const r1 = route(home, christy, 260, { type: "rural_stage", via: "Kendal", stand: s1, back: 270, backStand: s2 }), r2 = route(christy, far, 230, { stand: s2 });
  return { at, w, home, christy, far, hamlet, s1, s2, r1, r2 };
}

test("look: no account, no car: Go, where to, the taxi, its stand and its fare; the other way; share", async ({ page }) => {
  const n = network(); await page.context().grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => undefined); await stand(page, n.at); await go(page, "/go");
  await expect(btn(page, `From ${n.home.name}. Change it`)).toContainText("My location"); await expect(row(page, "route", n.christy.name)).toContainText("$260"); await look(page, "g-go");
  await btn(page, "Where to?").click(); await page.getByRole("textbox", { name: "Where to?" }).fill(`christy ${n.w}`); await expect(row(page, "town", n.christy.name)).toContainText("$260"); await look(page, "g-find");
  // Three taps after opening Go: Where to, the town, the taxi.
  await row(page, "town", n.christy.name).click(); await title(page, `To ${n.christy.name}`); const way = page.locator("[data-live-row=way]"); await expect(way).toHaveCount(1); await expect(way).toContainText("Rural taxi"); await expect(way).toContainText(`Main Stand ${n.w}`); await expect(way).toContainText("700 m"); await expect(way).toContainText("$260"); await expect(page.getByRole("link", { name: `Directions to ${n.christy.name}` })).toHaveAttribute("href", /destination=17\./); await look(page, "g-ways");
  await page.locator("[data-live-row=way]").first().click(); await expect(page.getByRole("region", { name: "Fare" })).toContainText("$260"); await expect(page.getByRole("region", { name: "Fare" })).toContainText("Updated 12 Dec 2026"); const line = page.getByRole("region", { name: "The route" }); await expect(line).toContainText("Via Kendal"); await expect(line).toContainText(`Christy Stand ${n.w}`); await expect(page.getByRole("link", { name: "Walk to the stand" })).toHaveAttribute("href", /travelmode=walking/); await look(page, "g-route"); await expect(page.locator("body")).not.toContainText(/\bmin walk/);
  await btn(page, "Other way").click(); await title(page, `To ${n.home.name}`); await expect(page.getByRole("region", { name: "Fare" })).toContainText("$270"); await expect(page.getByRole("link", { name: "Directions to the stand" })).not.toHaveAttribute("href", /walking/); await btn(page, "Other way").click(); await title(page, `To ${n.christy.name}`);
  await btn(page, "Go back").click(); await expect(way).toBeVisible(); await btn(page, "Go back").click(); await title(page, "Go"); await btn(page, "Where to?").click(); await expect(page.getByText("Recent")).toBeVisible(); await expect(page.locator(".rp-row", { hasText: n.christy.name }).first()).toBeVisible(); await look(page, "g-recent");
  // Where they are leaves the phone rounded to about a kilometre, never closer.
  expect(asks.some((x) => /[?&]lat=/.test(x))).toBe(true); expect(asks.filter((x) => /[?&](lat|lng)=-?\d+\.\d{3,}/.test(x))).toEqual([]);
});

test("Directions start from the town they picked when the phone is far from it", async ({ page }) => {
  const n = network(); await stand(page, n.at); const link = page.getByRole("link", { name: /^Directions to/ }); await go(page, `/go/ways?from=${n.home.id}&to=${n.christy.id}`); await expect(link).not.toHaveAttribute("href", /origin=/); await go(page, `/go/ways?from=${n.christy.id}&to=${n.far.id}`); await expect(link).toHaveAttribute("href", new RegExp(`origin=${String(n.christy.lat).replace(".", "\\.")}`));
});

test("look: one change: both fares and the right total, and the route page for both", async ({ page }) => {
  const n = network(); await stand(page, n.at); await go(page, `/go/ways?from=${n.home.id}&to=${n.far.id}`); const way = page.locator("[data-live-row=way]"); await expect(way).toHaveCount(1); for (const t of ["2 taxis", "$490", `Change in ${n.christy.name}`]) await expect(way).toContainText(t); await look(page, "g-change");
  await page.locator("[data-live-row=way]").first().click(); for (const t of ["$490", "$260", "$230"]) await expect(page.locator("main")).toContainText(t); await expect(btn(page, "Other way")).toHaveCount(0); await look(page, "g-route-change");
  await btn(page, "Fare is wrong").click(); const sheet = page.getByRole("dialog"); await expect(sheet.getByRole("button", { name: `To ${n.far.name}` })).toBeVisible(); await sheet.getByRole("button", { name: `To ${n.far.name}` }).click(); await expect(sheet.getByRole("textbox")).toHaveValue("230"); await look(page, "g-fare-two"); await page.goBack(); await expect(sheet).toHaveCount(0); await title(page, `To ${n.far.name}`);
});

test("look: the official fare under the usual one, once when they're the same, and only when every taxi has one", async ({ page }) => {
  const n = network(), says = (route: string, fare: number | null) => sql(`update places.route_way set official_fare = ${fare ?? "null"}, official_start = '2026-07-01' where route_id = ${lit(route)} and way = 'ab'`), fare = page.getByRole("region", { name: "Fare" }), way = page.locator("[data-live-row=way]");
  await stand(page, n.at); await go(page, `/routes/${n.r1}.ab`); await expect(fare).toContainText("$260"); await expect(fare).toContainText("Usual fare"); await expect(fare).not.toContainText("Official");
  says(n.r1, 180); await page.reload(); await expect(fare).toContainText("Official fare: $180"); await expect(fare).toContainText("$260Usual fare"); await expect(page.getByText(/Transport Authority/)).toHaveCount(0); await look(page, "g-official");
  await go(page, `/go/ways?from=${n.home.id}&to=${n.christy.id}`); await expect(way.first()).toContainText("Official fare $180"); await expect(way.first()).toContainText("$260"); await look(page, "g-official-ways");
  says(n.r1, 260); await go(page, `/routes/${n.r1}.ab`); await page.reload(); await expect(fare).toContainText("$260Official fare"); await expect(fare).not.toContainText("Usual fare"); await look(page, "g-official-same");
  await go(page, `/go/ways?from=${n.home.id}&to=${n.far.id}`); await expect(way).toContainText("$490"); await expect(way).not.toContainText("Official"); says(n.r1, 180); says(n.r2, 200);
  await page.locator("[data-live-row=way]").first().click(); await expect(fare).toContainText("$490"); await expect(fare).toContainText("Official fare: $380"); await look(page, "g-official-two");
});

for (const dark of [false, true]) test(`look: a community with no stand: its name and its area, never a pin, ${dark ? "dark" : "light"}`, async ({ page }) => {
  const n = network(), palms = town(n.at, 6000, `Palms ${n.w}`), stop = place(n.at, 0, "taxi_stand", `Palms taxis ${n.w}`), id = route(palms, n.home, 250, { back: 250, backStand: stop }), at = dark ? "-dark" : ""; if (dark) await page.addInitScript(() => { if (location.origin !== "null") localStorage.setItem("plug-theme", "dark"); });
  sql(`update places.route set anywhere_a = true where id = ${lit(id)}`); await stand(page, n.at); const way = page.locator("[data-live-row=way]"), stops = page.getByRole("region", { name: "The route" }), map = page.getByRole("img", { name: `Map of ${palms.name}` });
  await go(page, `/go/ways?from=${palms.id}&to=${n.home.id}`); await expect(way).toContainText(palms.name); await look(page, `g-any-ways${at}`);
  await page.locator("[data-live-row=way]").first().click(); await expect(stops.locator("li").first()).toHaveText(palms.name); await expect(map.locator("path")).toHaveCount(1); await expect(map.locator(".leaflet-marker-icon")).toHaveCount(0); await expect(page.getByText(/stand/i)).toHaveCount(0); await look(page, `g-any-circle${at}`);
  // Where the community has a border, that is what shows.
  const lng = n.at.lng + 6000 / 105_900; sql(`insert into geo.boundary_versions (pcode, version, geom, source, status) values (${lit(palms.id)}, 1, public.st_multi(public.st_buffer(public.st_setsrid(public.st_makepoint(${lng}, ${n.at.lat}), 4326), 0.01, 2)), 'test', 'published'); update geo.boundaries set current_version_id = (select id from geo.boundary_versions where pcode = ${lit(palms.id)}) where pcode = ${lit(palms.id)}`);
  await page.reload(); await expect(map.locator("path")).toHaveCount(1); await look(page, `g-any-border${at}`);
  // The other way leaves from a real stand and ends in the community.
  await btn(page, "Other way").click(); await expect(page.getByRole("link", { name: /to the stand/ })).toBeVisible(); await expect(stops.locator("li").last()).toHaveText(palms.name);
  // Two taxis, the first from the community.
  await go(page, `/go/ways?from=${palms.id}&to=${n.christy.id}`); await expect(way).toContainText(palms.name); await expect(way).not.toContainText("being checked"); await look(page, `g-any-two${at}`);
  sql(`update geo.boundaries set current_version_id = null where pcode = ${lit(palms.id)}; delete from geo.boundary_versions where pcode = ${lit(palms.id)}`);
});

test("only what a person ticked: no way back, no fare, no stand or taken down never shows", async ({ page }) => {
  const n = network(), other = town(n.at, 9000, `Quiet ${n.w}`), quiet = route(n.home, other, 150); await stand(page, n.at);
  await go(page, `/go/ways?from=${n.far.id}&to=${n.christy.id}`); await expect(page.getByText("No taxi or bus found for that trip")).toBeVisible();
  await go(page, "/go"); await expect(row(page, "route", n.christy.name)).toBeVisible(); await expect(row(page, "route", other.name)).toHaveCount(0); // no stand
  await go(page, `/routes/${quiet}.ab`); await expect(page.getByText("We couldn't find that route")).toBeVisible(); await look(page, "g-gone"); await btn(page, "Find another").click(); await title(page, "Go");
  sql(`delete from places.public_place where id = ${lit(n.s1)}`); await go(page, `/routes/${n.r1}.ab`); await expect(page.getByText("Stand coming soon")).toBeVisible(); await expect(page.getByRole("link", { name: /stand/ })).toHaveCount(0); await look(page, "g-stand-checked");
  await go(page, "/go/ways?from=JM9999999999&to=JM9999999998"); await title(page, "Go"); await go(page, "/go/ways"); await title(page, "Go");
});

test("look: no taxi: towns beside it, and a route suggested after signing in", async ({ page }) => {
  const n = network(), who = await person("Sue Suggest"); await stand(page, n.at); await go(page, `/go/ways?from=${n.home.id}&to=${n.hamlet.id}`); await expect(page.getByText("No taxi or bus found for that trip")).toBeVisible(); await expect(page.getByText(`Near ${n.hamlet.name}`)).toBeVisible(); await expect(row(page, "town", n.christy.name)).toContainText("$260"); await look(page, "g-none");
  await btn(page, "Suggest a route").click(); const sheet = page.getByRole("dialog", { name: "Suggest a route" }); await expect(sheet.getByRole("textbox", { name: "From" })).toHaveValue(n.home.name); await expect(sheet.getByRole("textbox", { name: "To", exact: true })).toHaveValue(n.hamlet.name); await look(page, "g-suggest");
  await sheet.getByRole("textbox", { name: "To", exact: true }).fill(""); await sheet.getByRole("button", { name: "Send" }).click(); await expect(sheet.getByRole("alert")).toHaveText(/Say where it goes/); await sheet.getByRole("textbox", { name: "To", exact: true }).fill(n.hamlet.name); await sheet.getByRole("textbox", { name: "Usual fare" }).fill("abc"); await sheet.getByRole("button", { name: "Send" }).click(); await expect(sheet.getByRole("alert")).toHaveText(/Check the fare/);
  await sheet.getByRole("textbox", { name: "Usual fare" }).fill("1,250"); await sheet.getByRole("button", { name: "Rural taxi" }).click(); await sheet.getByRole("textbox", { name: "Where do you get it?" }).fill("By the market gate"); await sheet.getByRole("button", { name: "Send" }).click(); await expect(page.getByText(`Sign in to suggest ${n.home.name} – ${n.hamlet.name}`)).toBeVisible(); await signIn(page, who); await said(page, "Thank you"); await title(page, `To ${n.hamlet.name}`);
  expect(sql(`select concat_ws('|', country, from_name, to_name, type, fare, stand_note, status) from explorer.route_suggestion where user_id = ${lit(who.id)}`)).toBe(`JM|${n.home.name}|${n.hamlet.name}|rural_stage|1250.00|By the market gate|pending`);
  await row(page, "town", n.christy.name).click(); await expect(page.locator("[data-live-row=way]").first()).toBeVisible();
});

test("look: Fare is wrong: checks the amount, counts once, never changes the fare; with no signal it sends itself", async ({ page }) => {
  const n = network(), who = await person("Fay Fare"); await stand(page, n.at); await signedIn(page, who, `/routes/${n.r1}.ab`); await btn(page, "Fare is wrong").click(); const sheet = page.getByRole("dialog"), box = sheet.getByRole("textbox"), send = sheet.getByRole("button", { name: /send/i }); const sent = () => sql(`select string_agg(concat_ws(' ', way, amount, usual, paid, far_off), ',') from explorer.fare_report where user_id = ${lit(who.id)}`);
  await send.click(); await expect(sheet.getByRole("alert")).toHaveText(/That's the usual fare/); await sheet.getByRole("button", { name: "More" }).click(); await sheet.getByRole("button", { name: "More" }).click(); await expect(box).toHaveValue("280"); await sheet.getByRole("button", { name: "Less" }).click(); await expect(box).toHaveValue("270"); await look(page, "g-fare");
  await box.fill("0"); await send.click(); await expect(sheet.getByRole("alert")).toHaveText(/Check the amount/); await sheet.getByRole("button", { name: "This week" }).click(); await box.fill("280"); await send.click(); await said(page, "Thank you"); await expect(sheet).toHaveCount(0); expect(sent()).toBe("ab 280.00 260.00 week f");
  await page.context().setOffline(true); await btn(page, "Fare is wrong").click(); await box.fill("2800"); await send.click(); await expect(sheet.getByRole("alert")).toHaveText(/far from \$260. Are you sure/); await sheet.getByRole("button", { name: "Yes, send it" }).click(); await said(page, "It will send by itself"); await page.context().setOffline(false); await expect.poll(sent).toBe("ab 2800.00 260.00 today t"); await page.reload(); await expect(page.getByRole("region", { name: "Fare" })).toContainText("$260");
});

test("look: save a route while signed out: saved by itself, on Go and in Saved, then removed", async ({ page }) => {
  const n = network(), who = await person("Sam Saver"), name = `${n.home.name} – ${n.christy.name}`; await stand(page, n.at); await go(page, `/routes/${n.r1}.ab`); await btn(page, "Save").click(); await expect(page.getByText(`Sign in to save ${name}`)).toBeVisible(); await signIn(page, who); await said(page, "Saved"); await expect(btn(page, "Remove from Saved")).toBeVisible();
  await go(page, "/go"); await expect(row(page, "route", name)).toContainText("$260"); await look(page, "g-go-saved"); await go(page, `/places/${n.s1}`); await btn(page, "Save").click(); await said(page, "Saved"); await go(page, "/saved"); await expect(row(page, "route", name)).toBeVisible(); await expect(row(page, "place", `Main Stand ${n.w}`)).toBeVisible(); await look(page, "g-saved");
  await btn(page, "Places").click(); await expect(row(page, "route", name)).toHaveCount(0); await btn(page, "Routes").click(); await expect(row(page, "place", `Main Stand ${n.w}`)).toHaveCount(0); await row(page, "route", name).click(); await btn(page, "Remove from Saved").click(); await said(page, "Removed from Saved"); await go(page, "/go"); await expect(row(page, "route", n.christy.name)).toBeVisible(); await expect(page.getByRole("heading", { name: "Saved" })).toHaveCount(0);
});

const facts = (id: string, how: string, more: Record<string, unknown>) => sql(`update places.public_place set address = ${lit(how)}, details = details || ${lit(JSON.stringify(more))}::jsonb where id = ${lit(id)}`);
test("look: one stand: what it looks like, how to find it and the way there; so does its own page", async ({ page }) => {
  const n = network(); await page.route("**/plug/stands/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#7a9"/></svg>' }));
  facts(n.s1, "By the big tree", { park: "Main Taxi Park", photo_key: "plug/stands/a.jpg", photo2_key: "plug/stands/b.jpg" }); await stand(page, n.at); await go(page, `/routes/${n.r1}.ab`);
  const card = page.getByRole("region", { name: "The stand" }); await expect(card).toContainText("By the big tree · In Main Taxi Park"); await expect(card.getByRole("img")).toHaveCount(2); await expect(page.getByRole("link", { name: "Walk to the stand" })).toHaveAttribute("href", new RegExp(`destination=${n.at.lat}`)); await look(page, "g-stand-one");
  await go(page, `/places/${n.s1}`); await expect(page.getByRole("region", { name: "The stand" })).toContainText("By the big tree · In Main Taxi Park"); await expect(page.getByRole("region", { name: "The stand" }).getByRole("img")).toHaveCount(2); await look(page, "g-stand-page");
});
test("look: two stands: nobody chooses for the person; the one they pick gets the directions", async ({ page }) => {
  const n = network(), second = place(n.at, 100, "taxi_stand", `Side Stand ${n.w}`); sql(`insert into places.route_stand values (${lit(n.r1)}, 'a', ${lit(second)})`); facts(second, "Behind the bank", { park: "Main Taxi Park" });
  await stand(page, n.at); await go(page, `/go/ways?from=${n.home.id}&to=${n.christy.id}`); await expect(page.locator("[data-live-row=way]").first()).toContainText("2 stands");
  await go(page, `/routes/${n.r1}.ab`); const which = page.getByRole("radiogroup", { name: "Which stand" }); await expect(which.getByRole("radio")).toHaveCount(2); await expect(which.getByRole("radio", { checked: true })).toHaveCount(0); await expect(page.getByRole("link", { name: /to the stand$/ })).toHaveCount(0); await look(page, "g-stands-two");
  await expect(which.getByRole("radio").first()).toContainText("Side Stand"); await which.getByRole("radio", { name: /Main Stand/ }).click(); const href = await page.getByRole("link", { name: /to the stand$/ }).getAttribute("href"); expect(Math.abs(Number(/destination=[-\d.]+,([-\d.]+)/.exec(href!)![1]) - (n.at.lng + 700 / 105_900))).toBeLessThan(0.0001); await expect(page.getByRole("region", { name: "The stand" })).toHaveCount(0);
  await which.getByRole("radio", { name: /Side Stand/ }).click(); await expect(page.getByRole("region", { name: "The stand" })).toContainText("Behind the bank · In Main Taxi Park");
});
test("look: a stand's page lists its taxis, and Search finds one", async ({ page }) => {
  const n = network(); await stand(page, n.at); await go(page, `/places/${n.s1}`); await expect(page.getByRole("tab", { name: "Routes" })).toHaveAttribute("aria-selected", "true"); await expect(page.locator("[data-live-row=route]")).toHaveCount(1); await expect(page.locator("[data-live-row=route]")).toContainText("$260"); await look(page, "g-stand"); await page.getByRole("tab", { name: "About" }).click(); await expect(page.getByRole("region", { name: "About" })).toBeVisible(); await btn(page, "Suggest a route").count().then((c) => expect(c).toBe(0));
  await go(page, `/search?q=${encodeURIComponent(`christy ${n.w}`)}`); await expect(row(page, "route", `${n.home.name} – ${n.christy.name}`)).toBeVisible(); await look(page, "g-search"); await row(page, "route", `${n.home.name} – ${n.christy.name}`).click(); await title(page, `To ${n.christy.name}`);
});

test("location off: Go and Help still work from a town that's picked; swap and change either end", async ({ page, browser }) => {
  const n = network(); await go(page, "/go"); const q = await (PHONE ? page.context().browser()! : browser).newContext({ viewport: { width: 393, height: 852 }, baseURL: new URL(page.url()).origin, serviceWorkers: "block", timezoneId: "America/Jamaica" }); const p = await q.newPage();
  await p.goto("/#/go"); await expect(btn(p, "Where from?")).toBeVisible(); await expect(btn(p, "Find a taxi stand")).toBeVisible(); await look(p, "g-off"); await btn(p, "Where to?").click(); await p.getByRole("textbox", { name: "Where to?" }).fill(`christy ${n.w}`); await row(p, "town", n.christy.name).click(); await expect(p.getByRole("textbox", { name: "Where from?" })).toBeVisible(); await p.getByRole("textbox", { name: "Where from?" }).fill(`home ${n.w}`); await row(p, "town", n.home.name).click(); await expect(p.locator("[data-live-row=way]")).toBeVisible();
  await btn(p, "Swap").click(); await title(p, `To ${n.home.name}`); await expect(p.locator("[data-live-row=way]")).toContainText("$270"); await btn(p, `From ${n.christy.name}. Change it`).click(); await p.getByRole("textbox", { name: "Where from?" }).fill(`far`); await p.getByRole("textbox", { name: "Where from?" }).fill(`faraway ${n.w}`); await row(p, "town", n.far.name).click(); await expect(p.getByText("No taxi or bus found for that trip")).toBeVisible();
  await p.goto("/#/sos"); await expect(p.getByRole("link", { name: "Call Police, 119" })).toBeVisible(); await expect(p.getByText("Where are you?")).toBeVisible(); await look(p, "h-off"); await btn(p, "Share where I am").click(); await expect(p.getByRole("dialog").getByRole("button", { name: "Use my location" })).toBeVisible(); await expect(p.getByRole("dialog").getByRole("button", { name: "Share" })).toHaveCount(0); await q.close();
});

test("look: Help on foot and driving: the right numbers, the nearest open one, a list with closed ones last", async ({ page }) => {
  const at = spot(), w = letters(); await stand(page, at); place(at, 850, "hospital", `Town Hospital ${w}`, { opening: always, phone: "876-555-0101" }); place(at, 200, "hospital", `Shut Clinic ${w}`, { opening: never, phone: "876-555-0102" }); place(at, 600, "police_station", `Police ${w}`, { opening: always }); place(at, 400, "pharmacy", `Pharmacy ${w}`, { phone: "876-555-0103" });
  place(at, 3400, "tyre_shop", `Junction Tyres ${w}`, { phone: "876-555-0104" }); place(at, 700, "tyre_shop", `Shut Tyres ${w}`, { opening: never, phone: "876-555-0105" }); place(at, 4000, "tyre_shop", `Open Tyres ${w}`, { opening: always });
  await travels(page, "foot"); await go(page, "/sos"); for (const [name, tel] of [["Call Police, 119", "tel:119"], ["Call Ambulance, 110", "tel:110"], ["Call Fire, 110", "tel:110"]]) await expect(page.getByRole("link", { name })).toHaveAttribute("href", tel);
  await expect(row(page, "help", `Town Hospital ${w}`)).toContainText("850 m"); await expect(row(page, "help", `Shut Clinic ${w}`)).toHaveCount(0); await expect(page.getByRole("link", { name: `Call Town Hospital ${w}` })).toHaveAttribute("href", "tel:+18765550101"); await expect(page.getByRole("link", { name: `Directions to Police ${w}` })).toHaveAttribute("href", /walking/); await expect(row(page, "help", `Pharmacy ${w}`)).toBeVisible(); await look(page, "h-foot");
  await travels(page, "drive"); await go(page, "/sos"); await expect(btn(page, /^Tyre repair/)).toContainText("3.4 km"); await look(page, "h-driving"); await btn(page, /^Tyre repair/).click(); await title(page, "Tyre repair"); await expect.poll(() => page.locator("[data-live-row=help]").evaluateAll((e) => e.map((x) => x.getAttribute("data-live-name")))).toEqual([`Open Tyres ${w}`, `Junction Tyres ${w}`, `Shut Tyres ${w}`]);
  await expect(row(page, "help", `Junction Tyres ${w}`)).toContainText("Call to check"); await expect(page.getByRole("link", { name: `Call Shut Tyres ${w}` })).toHaveClass(/second/); await look(page, "h-near"); await btn(page, "Go back").click(); await btn(page, /^Tow truck/).click(); await expect(page.getByRole("link", { name: "Find a tow truck on the map" })).toHaveAttribute("href", /google\.com\/maps\/search\/tow%20truck/); await look(page, "h-near-none"); await go(page, "/sos/nothing"); await title(page, "Help");
});

test("look: share where I am: in words, on a map, copied, never sent to Roam", async ({ page }) => {
  const at = spot(), w = letters(); town(at, 40, `Nearby ${w}`); await page.addInitScript(() => { (window as any).__sent = []; Object.defineProperty(navigator, "share", { configurable: true, value: async (d: unknown) => { (window as any).__sent.push(d); } }); }); await page.context().grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => undefined); await stand(page, at); await go(page, "/sos"); await btn(page, "Share where I am").click(); const sheet = page.getByRole("dialog", { name: "Where I am" });
  await expect(sheet.getByText(`Near Nearby ${w}`)).toBeVisible(); await expect(sheet.getByText("Within 10 m")).toBeVisible(); const spotText = `${at.lat.toFixed(5)}, ${at.lng.toFixed(5)}`; await expect(sheet.getByText(spotText)).toBeVisible(); await look(page, "h-where"); await sheet.getByRole("button", { name: "Copy" }).click(); await said(page, "Copied"); await sheet.getByRole("button", { name: "Share" }).click(); if (PHONE) await shareShut(); const sent = PHONE ? [{ url: `${at.lat.toFixed(5)},${at.lng.toFixed(5)}`, text: `Nearby ${w}` }] : await page.evaluate(() => (window as any).__sent); expect(sent).toHaveLength(1); expect(sent[0].url).toContain(`${at.lat.toFixed(5)},${at.lng.toFixed(5)}`); expect(sent[0].text).toContain(`Nearby ${w}`);
  await page.goBack(); await expect(sheet).toHaveCount(0); expect(asks.filter((x) => x.includes(at.lat.toFixed(4)))).toEqual([]);
  // The phone can't find itself any more: the old place is never offered as where they are now.
  await page.evaluate(() => { navigator.geolocation.getCurrentPosition = (_ok, no) => { setTimeout(() => no?.({ code: 2, message: "" } as GeolocationPositionError), 50); }; }); await btn(page, "Share where I am").click(); await expect(sheet.getByText("Couldn't find where you are")).toBeVisible(); await expect(sheet.getByRole("button", { name: "Share", exact: true })).toHaveCount(0); await expect(sheet.getByText(spotText)).toHaveCount(0); await look(page, "h-where-lost");
});

test("no signal: the emergency numbers, the last help list and the last route still open; server down says so", async ({ page }) => {
  const n = network(); place(n.at, 300, "hospital", `Kept Hospital ${n.w}`, { phone: "876-555-0101" }); await stand(page, n.at); await go(page, "/sos"); await expect(row(page, "help", `Kept Hospital ${n.w}`)).toBeVisible(); await go(page, "/go"); await expect(row(page, "route", n.christy.name)).toBeVisible(); await go(page, `/routes/${n.r1}.ab`); await expect(page.getByRole("region", { name: "Fare" })).toBeVisible();
  let down = true; await page.route("**/functions/v1/**", (r) => (down ? r.abort() : r.fallback())); await page.reload(); await expect(page.getByRole("region", { name: "Fare" })).toContainText("$260");
  // A kilometre further on: another question, the same list, the right distance.
  await stand(page, { lat: n.at.lat, lng: n.at.lng - 0.02 }); await go(page, "/sos"); await page.reload(); await expect(page.getByRole("link", { name: "Call Ambulance, 110" })).toBeVisible(); await expect(row(page, "help", `Kept Hospital ${n.w}`)).toContainText("2.4 km"); await look(page, "h-offline");
  await stand(page, n.at); await go(page, "/go"); await page.reload(); await expect(row(page, "route", n.christy.name)).toBeVisible(); await btn(page, "No signal").click(); await said(page, "No signal. Saved"); await btn(page, "Where to?").click(); await expect(page.getByText("Couldn't load towns")).toBeVisible(); down = false; await btn(page, "Try again").click(); await expect(row(page, "town", n.christy.name)).toBeVisible();
});

test("a phone in another country: whose numbers they are is said", async ({ page }) => {
  await stand(page, { lat: 13.1, lng: -59.6 }); await go(page, "/country?change=1"); await btn(page, /Jamaica/).click(); await go(page, "/sos"); await expect(page.getByText("Numbers for Jamaica")).toBeVisible(); await expect(page.getByText("Where in Jamaica?")).toBeVisible(); await look(page, "h-abroad"); await go(page, "/go"); await expect(btn(page, "Where from?")).toBeVisible();
});

test("look: dark", async ({ page }) => {
  const n = network(); place(n.at, 850, "hospital", `Town Hospital ${n.w}`, { opening: always, phone: "876-555-0101" }); await page.addInitScript(() => { if (location.origin !== "null") localStorage.setItem("plug-theme", "dark"); }); await stand(page, n.at); await go(page, "/go"); await expect(row(page, "route", n.christy.name)).toBeVisible(); await expect(page.locator("html")).toHaveClass(/dark/); await look(page, "gd-go"); await go(page, `/go/ways?from=${n.home.id}&to=${n.far.id}`); await expect(page.locator("[data-live-row=way]")).toBeVisible(); await look(page, "gd-change"); await go(page, `/routes/${n.r1}.ab`); await expect(btn(page, "Other way")).toBeVisible(); await look(page, "gd-route"); await btn(page, "Fare is wrong").click(); await look(page, "gd-fare"); await page.goBack(); await go(page, "/sos"); await expect(row(page, "help", `Town Hospital ${n.w}`)).toBeVisible(); await look(page, "hd-foot"); await travels(page, "drive"); await go(page, "/sos"); await look(page, "hd-driving");
});
