import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, lit, look, person, PLUG_KEY, sql, test, type Person } from "./partnersCheckHelpers";
import { PHONE, shareShut } from "./plugPhone";

/** Roam Plug: buses beside taxis, a bus's own page, Save, and Something's wrong (docs/plans/jutc-buses.md §5, §6). TEST COPY only: each test has its own towns, stops and bus company. */
test.use({ timezoneId: "America/Jamaica", locale: "en-US" });
type Here = { lat: number; lng: number }; type Town = Here & { id: string; name: string }; type Stop = Here & { id: string; name: string };
let stops: string[] = [], towns: string[] = [], routes: string[] = [], lines: string[] = [];
test.afterEach(() => {
  if (lines.length) sql(`delete from places.bus_route where source in (${lines.map(lit).join(",")}); delete from places.bus_stop where source in (${lines.map(lit).join(",")}); delete from places.bus_source where id in (${lines.map(lit).join(",")})`);
  if (routes.length) sql(`delete from places.route where id in (${routes.map(lit).join(",")})`);
  if (stops.length) sql(`delete from places.place where id in (${stops.map(lit).join(",")})`);
  if (towns.length) sql(`delete from geo.boundaries where pcode in (${towns.map(lit).join(",")})`);
  stops = []; towns = []; routes = []; lines = [];
});
const EAST = 105_900;
/** Its own corner of the sea, so nobody's nearest town is another test's. */
function spot(): Here {
  for (;;) { const at = { lat: Number((17.6203 + Math.floor(Math.random() * 36) * 0.01).toFixed(4)), lng: -78.4497 + Math.floor(Math.random() * 150) * 0.01 }; if (sql(`select exists (select 1 from geo.boundaries where abs(center_lat - ${at.lat}) < 0.03 and abs(center_lng - ${at.lng}) < 0.5)`) === "f") return at; }
}
const letters = () => Array.from({ length: 5 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join("");
function town(at: Here, east: number, name: string): Town {
  const id = `JMA${randomUUID().replace(/-/g, "").slice(0, 9).toUpperCase()}`, lng = at.lng + east / EAST; towns.push(id);
  sql(`insert into geo.boundaries (pcode, admin_level, name, slug, center_lat, center_lng) values (${lit(id)}, 3, ${lit(name)}, ${lit(id.toLowerCase())}, ${at.lat}, ${lng})`); return { id, name, lat: at.lat, lng };
}
function stop(at: Here, east: number, t: Town, name: string, type = "bus_stop"): Stop {
  const id = `e2e-${randomUUID()}`, lng = at.lng + east / EAST; stops.push(id);
  sql(`insert into places.place (id, place_type, name, lat, lng, country, status, pin_state, verified_at, pcode) values (${lit(id)}, ${lit(type)}, ${lit(name)}, ${at.lat}, ${lng}, 'JM', 'verified', 'confirmed', now(), ${lit(t.id)}); select places.refresh_public_place(${lit(id)});`); return { id, name, lat: at.lat, lng };
}
function taxi(a: Town, b: Town, fare: number, from: Stop) {
  const id = randomUUID(); routes.push(id);
  sql(`insert into places.route (id, country, type, town_a, town_b) values ('${id}', 'JM', 'route_taxi', ${lit(a.id)}, ${lit(b.id)}); insert into places.route_way (route_id, way, state, checked_at, published_at) values ('${id}', 'ab', 'published', now(), now()) on conflict (route_id, way) do update set state = 'published', checked_at = now(), published_at = now(); insert into places.route_fare (route_id, way, amount, currency, checked_on) values ('${id}', 'ab', ${fare}, 'JMD', '2026-12-12'); insert into places.route_stand values ('${id}', 'a', ${lit(from.id)});`);
}
function company(name: string) { const id = `e${letters()}${letters()}`; lines.push(id); sql(`insert into places.bus_source (id, country, name, currency, path) values (${lit(id)}, 'JM', ${lit(name)}, 'JMD', '/x')`); return id; }
function bus(source: string, number: string, line: Stop[], o: { kind?: string; cash?: number | null; card?: number | null } = {}) {
  const id = randomUUID(), cash = o.cash === undefined ? 100 : o.cash, card = o.card === undefined ? 50 : o.card;
  sql(`insert into places.bus_stop (source, key, name, lat, lng, place_id) values ${line.map((s) => `(${lit(source)}, ${lit(s.id)}, ${lit(s.name)}, ${s.lat}, ${s.lng}, ${lit(s.id)})`).filter((v, i, a) => a.indexOf(v) === i).join(",")} on conflict do nothing;
    insert into places.bus_route (id, source, number, name, kind, state, published_at) values ('${id}', ${lit(source)}, ${lit(number)}, 'x', ${lit(o.kind || "city")}, 'published', now());
    insert into places.bus_route_stop (route_id, n, stop_id) select '${id}', x.n, b.id from unnest(array[${line.map((s) => lit(s.id)).join(",")}]) with ordinality x (k, n) join places.bus_stop b on b.source = ${lit(source)} and b.key = x.k;
    insert into places.bus_fare (route_id, kind, amount, currency, came_from, checked_on) select '${id}', k, a, 'JMD', 'page', '2026-12-03' from (values ('cash', ${cash ?? "null"}::numeric), ('card', ${card ?? "null"}), ('c1', 11), ('c2', 22)) v (k, a) where a is not null;`);
  return id;
}
/** Home, Mid 12 km east, End 25 km east. Taxis from Home to Mid. Buses all the way, one with the card only, one from the country. */
function world() {
  const at = spot(), w = letters(), home = town(at, 40, `Home ${w}`), mid = town(at, 12_000, `Mid ${w}`), end = town(at, 25_000, `End ${w}`), who = `Buses ${w}`, line = company(who);
  const a = stop(at, 400, home, `Home Square ${w}`), b = stop(at, 12_100, mid, `Mid Gate ${w}`), c = stop(at, 25_100, end, `End Market ${w}`); taxi(home, mid, 80, stop(at, 900, home, `Stand ${w}`, "taxi_stand"));
  return { at, w, home, mid, end, a, b, c, who, line, main: bus(line, "21B", [a, b, c]), card: bus(line, "500", [a, b], { kind: "premium", cash: null, card: 200 }), country: bus(line, "700", [a, b, c], { kind: "country", cash: 550, card: 500 }) };
}
test.beforeEach(async ({ page }) => {
  const ip = `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250)).join(".")}`;
  await page.route("**/functions/v1/**", (r) => r.continue({ headers: { ...r.request().headers(), "cf-connecting-ip": ip, "x-forwarded-for": ip } }).catch(() => undefined));
});
const stand = async (page: Page, at: Here) => { await page.context().grantPermissions(["geolocation"]); await page.context().setGeolocation({ latitude: at.lat, longitude: at.lng, accuracy: 12 }); };
const btn = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const go = async (page: Page, path: string) => { await page.goto(`/#${path}`); };
const ways = (page: Page) => page.locator("[data-live-row=way]");
const said = (page: Page, text: string | RegExp) => expect(page.locator(".rp-toast").filter({ hasText: text })).toBeVisible();
const title = (page: Page, text: string) => expect(page.getByRole("heading", { level: 1 })).toHaveText(text);
const signedIn = async (page: Page, who: Person, path: string) => { await page.goto("/#/welcome"); await page.evaluate(([k, s]) => { localStorage.setItem(k, s); }, [PLUG_KEY, JSON.stringify(who.session)]); await page.goto("about:blank"); await page.goto(`/#${path}`); };

for (const dark of [false, true]) test(`look: buses in Go, ${dark ? "dark" : "light"}`, async ({ page }) => {
  test.slow(); const n = world(), at = dark ? "-dark" : ""; if (dark) await page.addInitScript(() => localStorage.setItem("plug-theme", "dark")); await page.emulateMedia({ colorScheme: dark ? "dark" : "light" }); await stand(page, n.at); await go(page, "/go"); await expect(page.getByRole("heading", { name: `From ${n.home.name}` })).toBeVisible(); await look(page, `b-go${at}`);
  await go(page, `/go/ways?from=${n.home.id}&to=${n.mid.id}`); await expect(ways(page)).toHaveCount(4); await look(page, `b-ways${at}`); await go(page, `/buses/${n.main}`); await expect(page.getByRole("region", { name: "Fare" })).toContainText("J$100"); await look(page, `b-bus${at}`);
  await btn(page, "Something's wrong").click(); await btn(page, "A stop").click(); await look(page, `b-wrong${at}`); await page.goBack(); await go(page, `/buses/${n.card}`); await expect(page.getByText("SmartFare card only")).toBeVisible(); await look(page, `b-card${at}`); await go(page, `/buses/${n.country}`); await expect(page.getByText("Full trip, cash")).toBeVisible(); await look(page, `b-country${at}`); await go(page, "/buses/nothing"); await expect(page.getByText("We couldn't find that bus")).toBeVisible(); await look(page, `b-gone${at}`);
});
test("from Go to the bus: cheapest first, buses and taxis together, then its page", async ({ page }) => {
  const n = world(); await stand(page, n.at); await go(page, "/go"); const tile = (name: string) => page.locator(`[data-live-row=route][data-live-name="${name}"]`);
  await expect(tile(n.mid.name)).toContainText("J$80"); await expect(tile(n.end.name)).toContainText("J$100"); await expect(tile(n.end.name)).toContainText("21B"); await expect(btn(page, `From ${n.home.name}. Change it`)).toBeVisible();
  await tile(n.mid.name).click(); await expect(ways(page)).toHaveCount(4); const text = await ways(page).allTextContents(); expect(text.map((t) => /taxi/i.test(t) ? "taxi" : /500|21B|700/.exec(t)?.[0])).toEqual(["taxi", "21B", "500", "700"]);
  await expect(ways(page).nth(1)).toContainText(`Home Square ${n.w}`); await expect(ways(page).nth(1)).toContainText("400 m away"); await expect(ways(page).nth(1)).toContainText("J$50 with a SmartFare card"); await expect(ways(page).nth(2)).toContainText("SmartFare card only"); await expect(ways(page).nth(3)).toContainText("Full trip J$550. Ask the fare to your stop");
  await btn(page, "See Bus 21B").click(); await title(page, "Bus 21B"); const line = page.getByRole("region", { name: "Main stops" }); await expect(line.getByRole("listitem")).toHaveCount(3); await expect(line.getByRole("listitem").nth(0)).toContainText("Get on here"); await expect(line.getByRole("listitem").nth(1)).toContainText("Get off here"); await expect(page.getByRole("link", { name: "Walk to the stop" })).toHaveAttribute("href", new RegExp(`destination=${n.a.lat}`));
  await expect(page.getByRole("region", { name: "Fare" })).toContainText("Updated 3 Dec 2026"); await expect(page.getByText(`Bus information: ${n.who}`)).toBeVisible(); await expect(page.locator("body")).not.toContainText(/J\$(11|22)\b/); await btn(page, "Go back").click(); await expect(ways(page)).toHaveCount(4);
});
test("All, Taxi, Bus: only when there are both", async ({ page }) => {
  const n = world(); await stand(page, n.at); await go(page, `/go/ways?from=${n.home.id}&to=${n.mid.id}`); await btn(page, "Bus").click(); await expect(ways(page)).toHaveCount(3); await btn(page, "Taxi").click(); await expect(ways(page)).toHaveCount(1); await btn(page, "All").click(); await expect(ways(page)).toHaveCount(4);
  await btn(page, "Swap").click(); await title(page, `To ${n.home.name}`); await expect(ways(page)).toHaveCount(3); await expect(page.getByRole("group", { name: "Show" })).toHaveCount(0);
  await go(page, `/go/ways?from=${n.home.id}&to=${n.end.id}`); await expect(ways(page).first()).toContainText("21B"); await expect(ways(page).last()).toContainText("J$550");
});
test("more than three the same wait behind a button", async ({ page }) => {
  const n = world(); for (const x of ["22", "23", "24", "25"]) bus(n.line, x, [n.a, n.b]); await stand(page, n.at); await go(page, `/go/ways?from=${n.home.id}&to=${n.mid.id}`); await expect(ways(page)).toHaveCount(6); await btn(page, "Show all 7 buses").click(); await expect(ways(page)).toHaveCount(8); await expect(btn(page, /^Show all/)).toHaveCount(0);
});
test("the other way, and a loop has none", async ({ page }) => {
  const n = world(), loop = bus(n.line, "14", [n.a, n.b, n.c, n.a]); await stand(page, n.at); await go(page, `/buses/${n.main}`); const first = page.getByRole("region", { name: /^Main stops/ }).getByRole("listitem").first(); await expect(first).toContainText(n.a.name); await expect(first).toContainText("Nearest to you");
  await expect(page.getByRole("region", { name: "Fare" })).toContainText("Cash"); await btn(page, "Other way").click(); await expect(first).toContainText(n.c.name); await btn(page, "Go back").click(); await title(page, "Go");
  await go(page, `/buses/${loop}`); await expect(page.getByText("At the end it starts again.")).toBeVisible(); await expect(btn(page, "Other way")).toHaveCount(0); await go(page, `/buses/${loop}.ab?on=${n.b.id}&off=${n.a.id}`); await expect(page.getByRole("region", { name: /^Main stops/ }).getByRole("listitem").last()).toContainText("Get off here"); await expect(first).not.toContainText("Get off here"); await go(page, `/go/ways?from=${n.end.id}&to=${n.mid.id}`); await expect(ways(page).filter({ hasText: "14" }).first()).toContainText(n.c.name);
});
test("a town only a bus goes to, found from Where to", async ({ page }) => {
  const n = world(); await stand(page, n.at); await go(page, `/go/find?for=to&from=${n.home.id}`); await page.getByRole("textbox", { name: "Where to?" }).fill(`End ${n.w}`); const row = page.locator(`[data-live-row=town][data-live-name="${n.end.name}"]`); await expect(row).toContainText("J$100"); await row.click(); await expect(ways(page).first()).toContainText("21B");
});
test("standing near a bus stop in a town with no taxis", async ({ page }) => {
  const n = world(); await stand(page, { lat: n.at.lat, lng: n.end.lng }); await go(page, "/go"); await expect(page.getByRole("heading", { name: `From ${n.end.name}` })).toBeVisible(); await expect(page.locator(".rp-town").first()).toContainText("21B");
});
test("saved: on Go and in Saved, and off again", async ({ page }) => {
  const n = world(), who = await person("Sam Saver"); await stand(page, n.at); await signedIn(page, who, `/buses/${n.main}`); await btn(page, "Save").click(); await said(page, "Saved"); await expect(btn(page, "Remove from Saved")).toBeVisible();
  await go(page, "/go"); await btn(page, `Bus 21B, ${n.a.name} – ${n.c.name}`).click(); await title(page, "Bus 21B"); await go(page, "/saved"); await btn(page, "Remove Bus 21B from Saved").click(); await said(page, "Removed from Saved"); await expect(page.getByText("Nothing saved yet")).toBeVisible();
});
test("something's wrong: says who it goes to, needs a choice, and shows in my reports", async ({ page }) => {
  const n = world(), who = await person("Rae Reporter"); await stand(page, n.at); await signedIn(page, who, `/buses/${n.main}`); await btn(page, "Something's wrong").click(); const sheet = page.getByRole("dialog"); await expect(sheet).toContainText(`It isn't a complaint to ${n.who}`);
  await sheet.getByRole("button", { name: "Send" }).click(); await expect(sheet.getByRole("alert")).toContainText("Choose what's wrong"); await sheet.getByRole("button", { name: "A stop" }).click(); await sheet.getByRole("button", { name: "Send" }).click(); await expect(sheet.getByRole("alert")).toContainText("Choose the stop"); await sheet.getByRole("button", { name: n.b.name }).click(); await sheet.getByRole("button", { name: "Send" }).click(); await said(page, "Thank you"); await expect(sheet).toHaveCount(0);
  expect(sql(`select what || ' ' || stop_name from explorer.bus_report where user_id = ${lit(who.id)}`)).toBe(`stop ${n.b.name}`); await btn(page, "Something's wrong").click(); await sheet.getByRole("button", { name: "The fare" }).click(); await sheet.getByRole("textbox", { name: "What did you pay?" }).fill("120"); await sheet.getByRole("button", { name: "Send" }).click(); await said(page, "Thank you"); await expect(sheet).toHaveCount(0);
  await go(page, "/me/reports"); await expect(page.getByRole("article", { name: "Bus 21B has another fare" })).toBeVisible(); await btn(page, "Take back Bus 21B has a stop wrong").click(); await btn(page, "Take back").click(); await said(page, "Taken back"); expect(sql(`select string_agg(what, ',') from explorer.bus_report where user_id = ${lit(who.id)}`)).toBe("fare");
  await expect(page.locator("body")).not.toContainText("undefined"); await go(page, `/buses/${n.main}`); await expect(page.getByRole("region", { name: "Fare" })).toContainText("J$100");
});
test("signed out: asks to sign in first", async ({ page }) => {
  const n = world(); await stand(page, n.at); await go(page, `/buses/${n.main}`); await btn(page, "Something's wrong").click(); await btn(page, "It doesn't run").click(); await btn(page, "Send").click(); await expect(page.getByText("Sign in to tell us about bus 21B")).toBeVisible();
});
test("no signal: the last bus seen is still there, and a report waits", async ({ page }) => {
  const n = world(), who = await person("Nia Nosignal"); await stand(page, n.at); await signedIn(page, who, `/buses/${n.main}`); await expect(page.getByRole("region", { name: "Fare" })).toContainText("J$100"); await page.route("**/functions/v1/**", (r) => r.abort()); await go(page, "/sos"); await title(page, "Help"); await go(page, `/buses/${n.main}`); await expect(page.getByRole("region", { name: "Fare" })).toContainText("J$100"); await btn(page, "No signal").click(); await said(page, /^No signal\. Saved/);
  await go(page, `/buses/${n.card}`); await expect(page.getByText("Couldn't load this bus")).toBeVisible();
});
test("taken down: we couldn't find that bus", async ({ page }) => {
  const n = world(); await stand(page, n.at); sql(`update places.bus_route set state = 'taken_down' where id = '${n.main}'`); await go(page, `/buses/${n.main}.ab`); await expect(page.getByText("We couldn't find that bus")).toBeVisible(); await btn(page, "Find another").click(); await title(page, "Go"); await go(page, `/go/ways?from=${n.home.id}&to=${n.mid.id}`); await expect(ways(page)).toHaveCount(3);
});
test("share gives the bus's own link", async ({ page }) => {
  const n = world(); await stand(page, n.at); if (!PHONE) await page.addInitScript(() => { Object.defineProperty(navigator, "share", { value: (d: unknown) => { (window as unknown as { shared: unknown }).shared = d; return Promise.resolve(); } }); });
  await go(page, `/buses/${n.main}`); await btn(page, "Share").click(); if (PHONE) return shareShut(); expect(await page.evaluate(() => (window as unknown as { shared: { url: string } }).shared.url)).toMatch(new RegExp(`/(#|open)/buses/${n.main}\\.ab$`));
});
