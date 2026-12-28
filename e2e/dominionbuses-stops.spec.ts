import type { Page } from "@playwright/test";
import { BUSES, CLEAR, CLEAR_MAP, FIRST, MAP, TOWNS, worldPage } from "../scripts/lib/busFakeWorld.mjs";
import { readBuses } from "../supabase/functions/explorer/bus_read";
import { contrast, expect, go, healthy, isPhone, json, lit, main, pop, setDark, shot, sql, test } from "./roadHelpers";
import { STATE } from "./dominionRoadsSetup";
import { sqlFile } from "./placesChecks";

/** Dominion → Routes → Buses (docs/plans/jutc-buses.md §6). TEST COPY only, made-up buses and towns. Reading a page for real: scripts/bus-api-checks.mjs */
const READING = JSON.stringify(readBuses(worldPage()));
const load = () => sqlFile(`${CLEAR}
  update places.bus_source set reading = ${lit(READING)}, mark = 'm', routes = ${BUSES.length}, fares = ${BUSES.length}, read_at = now(), seen_at = now() - interval '5 minutes', claim = '00000000-0000-4000-8000-00000000b005', claim_until = now() + interval '1 minute' where id = 'jutc';
  select places.bus_load('jutc', '00000000-0000-4000-8000-00000000b005'); select places.bus_end('jutc', '00000000-0000-4000-8000-00000000b005', null);`);
const stop = (key: string) => json<{ id: string; place: string | null; name: string; lat: number; town: string; alone: boolean; live: boolean }>(`select row_to_json(x) from (select s.id, s.place_id as place, s.name, s.alone, p.lat, p.pcode as town, v.id is not null as live from places.bus_stop s left join places.place p on p.id = s.place_id left join places.public_place v on v.id = p.id where s.key = ${lit(key)}) x`);
const check = (key: string, t = TOWNS[0]) => sql(`select places.bus_save('jutc', id, updated_at, '{"lat": ${t.lat}, "lng": ${t.lng}, "town": "${t.id}"}', null, true) from places.bus_stop where key = ${lit(key)}`);
const skip = (...keys: string[]) => sql(`select places.bus_skip('jutc', array(select id from places.bus_stop where key in (${keys.map(lit).join(",")})))`);
const note = (page: Page, text: string | RegExp) => expect(page.locator(".pm-float-ok")).toContainText(text);
const title = (page: Page, text: string) => expect(page.locator(".pr-head h1")).toHaveText(text);
const stops = (page: Page) => page.getByRole("list", { name: "Stops", exact: true });
const HOME = { name: "JUTC", read_at: new Date().toISOString(), error: null, running: false, more: false, held: null, buses: 0, left: 0, done: 0, first_left: 0, first_all: 0, first_name: null, live: 0, hidden: 0, ready: 0, ready_mark: null, reports: 0 };
const home = (page: Page, more: object) => page.route(/\/admin\/buses(\?|$)/, (r) => r.fulfill({ json: { ...HOME, ...more } }));
test.beforeAll(() => { sqlFile(CLEAR + CLEAR_MAP + MAP); });
test.beforeEach(() => { load(); });
test.afterAll(() => { sqlFile(CLEAR + CLEAR_MAP); });

for (const dark of [false, true]) test(`look: every part, ${dark ? "dark" : "light"}`, async ({ page }, info) => {
  test.slow(); await setDark(page, dark); const see = async (name: string) => { await healthy(page); await contrast(page); await shot(page, `bus-${name}-${dark ? "dark" : "light"}`, info); };
  await go(page); await expect(page.getByRole("tab", { name: /^Buses/ })).toContainText("53"); await page.getByRole("tab", { name: /^Buses/ }).click();
  await expect(page.getByRole("list", { name: "Stops to check" }).getByRole("listitem").first()).toContainText("Cedarfield Square"); await see("home");
  await page.getByRole("button", { name: "Search", exact: true }).click(); await page.getByRole("textbox", { name: "Search a stop" }).fill("nothing like it"); await expect(page.getByText("No stop by that name")).toBeVisible(); await see("nomatch");
  await go(page, "&view=busstops"); await title(page, "Cedarfield Square"); await see("one");
  if (isPhone(page)) expect((await page.locator(".pm-map").boundingBox())!.y, "the map is in the first view").toBeLessThan(560);
  if (isPhone(page)) { const t = (await page.getByRole("button", { name: /^Town/ }).boundingBox())!; expect(t.y + t.height, "and so is the town").toBeLessThan(785); }
  await page.getByRole("button", { name: "Same as another stop" }).click(); await expect(page.getByText("No checked stops yet")).toBeVisible(); await see("same"); await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Town/ }).click(); await expect(pop(page, "Which town is it in?")).toBeVisible(); await see("town"); await page.keyboard.press("Escape");
  await main(page, "Skip").click(); await expect(stops(page)).toBeVisible(); await stops(page).getByRole("checkbox").nth(1).click(); await see("group");
  check("stop_twin", TOWNS[1]); await go(page, `&view=busstops&id=${stop("stop_twin_gate").id}`); await expect(page.getByRole("heading", { name: "Already on our map" })).toBeVisible(); await see("ours");
  await home(page, { held: "It has 120 buses. It had 156 before, so we changed nothing", buses: 156, left: 3, done: 50, first_left: 1, first_all: 40, first_name: "Cedarfield Square", error: "The website said 503" }); await go(page, "&view=buses"); await expect(page.getByText("Their page looked wrong")).toBeVisible(); await see("held");
});
test("look: nothing yet, all done, couldn't load", async ({ page }) => {
  await home(page, { read_at: null }); await go(page, "&view=buses"); await expect(page.getByText("No buses yet")).toBeVisible(); await expect(page.getByRole("button", { name: "Load JUTC's buses" })).toBeVisible(); await healthy(page); await contrast(page);
  await page.unroute(/\/admin\/buses(\?|$)/); await page.route(/\/admin\/buses\/next/, (r) => r.fulfill({ json: { left: 0 } })); await go(page, "&view=busstops"); await expect(page.getByText("Every stop is checked")).toBeVisible(); await healthy(page);
  await page.getByRole("button", { name: "Back to buses" }).click(); await title(page, "Routes and fares");
  await page.route(/\/admin\/buses\/next/, (r) => r.fulfill({ status: 500, json: { error: "Couldn't get this. Try again" } })); await go(page, "&view=busstops"); await expect(page.getByRole("button", { name: "Try again" })).toBeVisible(); await healthy(page);
});
test("a pin in the wrong town: go to the right one, save, and the next comes up", async ({ page }) => {
  await go(page, "&view=buses"); await main(page, "Check stops").click(); await title(page, "Cedarfield Square");
  await expect(page.getByText("The pin is far from Cedarfield")).toBeVisible(); await expect(page.getByRole("button", { name: /^Town/ })).toContainText("Coralpark"); await expect(page.locator(".pr-sign")).toHaveCount(12);
  await page.getByRole("button", { name: "Move the pin to Cedarfield" }).click(); await expect(page.getByRole("button", { name: /^Town/ })).toContainText("Cedarfield"); await main(page, "Save").click();
  await note(page, "Cedarfield Square saved"); await title(page, "Check stops"); await expect(stops(page)).toBeVisible();
  const s = stop(FIRST); expect([s.live, s.town, s.lat]).toEqual([true, TOWNS[0].id, TOWNS[0].lat]);
});
test("move the pin by hand: the town follows, and can be changed", async ({ page }) => {
  await go(page, "&view=busstops"); await title(page, "Cedarfield Square"); const map = page.locator(".pm-mapbox"), box = (await map.boundingBox())!;
  await map.click({ position: { x: box.width / 2 + 60, y: box.height / 2 + 60 } }); await expect(page.getByRole("button", { name: /^Town/ })).toContainText("Coralpark");
  await page.getByRole("button", { name: /^Town/ }).click(); const list = pop(page, "Which town is it in?"); await list.getByRole("textbox", { name: "Search a town" }).fill("Limeg"); await list.getByRole("button", { name: /^Limegate/ }).click();
  await expect(page.getByRole("button", { name: /^Town/ })).toContainText("Limegate"); await main(page, "Save").click(); await note(page, "saved");
  const s = stop(FIRST); expect(s.town).toBe(TOWNS[5].id); expect(s.lat).not.toBe(TOWNS[8].lat + 0.001);
});
test("several at once: tap one on the list and one on the map, the rest are right", async ({ page }) => {
  skip(FIRST); await go(page, "&view=busstops"); const rows = stops(page).getByRole("checkbox"); await expect(rows.first()).toBeVisible(); const n = await rows.count(); expect(n).toBeGreaterThan(3); expect(n).toBeLessThanOrEqual(10);
  await expect(main(page, `All ${n} are right`)).toBeVisible(); const a = (await rows.nth(0).locator("strong").innerText()), b = (await rows.nth(2).locator("strong").innerText());
  await rows.nth(0).click(); await expect(rows.nth(0)).toHaveAttribute("aria-checked", "true"); await page.locator(".pm-mappin", { hasText: /^3$/ }).click(); await expect(rows.nth(2)).toHaveAttribute("aria-checked", "true");
  await main(page, `The other ${n - 2} are right`).click(); await note(page, `${n - 2} stops checked`);
  expect(sql("select count(*) from places.public_place v join places.place p on p.id = v.id where p.operator = 'JUTC'")).toBe(String(n - 2));
  expect(sql("select string_agg(name, ',' order by name) from places.bus_stop where alone")).toBe([a, b].sort().join(","));
  await go(page, `&view=busstops&id=${json<string>(`select to_jsonb(id) from places.bus_stop where name = ${lit(a)}`)}`); await expect(page.getByText("Someone said this pin looks wrong")).toBeVisible();
});
test("changed by somebody else: it says so, and shows what is there now", async ({ page }) => {
  await go(page, "&view=busstops"); await title(page, "Cedarfield Square"); await page.getByRole("button", { name: "Move the pin to Cedarfield" }).click(); check(FIRST, TOWNS[3]); await expect(main(page, "Save")).toBeEnabled(); await main(page, "Save").click();
  await expect(page.getByText("These changed. Look again")).toBeVisible(); await expect(stops(page)).toBeVisible(); expect(stop(FIRST).town).toBe(TOWNS[3].id);
});
test("no signal: nothing is lost, and saving again works", async ({ page }) => {
  await go(page, "&view=busstops"); await page.getByRole("button", { name: "Move the pin to Cedarfield" }).click(); await expect(main(page, "Save")).toBeEnabled(); await page.route(/\/admin\/buses\/stops\//, (r) => r.abort());
  await main(page, "Save").click(); await expect(page.getByText("No signal. Nothing was changed")).toBeVisible(); await expect(page.getByRole("button", { name: /^Town/ })).toContainText("Cedarfield"); await page.unroute(/\/admin\/buses\/stops\//); await main(page, "Save").click(); await note(page, "saved");
});
test("leaving with a moved pin asks first", async ({ page }) => {
  await go(page, "&view=buses"); await main(page, "Check stops").click(); await page.getByRole("button", { name: "Move the pin to Cedarfield" }).click(); await page.getByRole("button", { name: "Back", exact: true }).click(); await expect(page.getByRole("dialog")).toBeVisible(); await page.getByRole("button", { name: "Leave" }).click(); await title(page, "Routes and fares");
});
test("use a place we have, join two stops, and open a checked one again", async ({ page }) => {
  check("stop_twin", TOWNS[1]); await go(page, "&view=buses"); await page.getByRole("button", { name: "Search", exact: true }).click(); await page.getByRole("textbox", { name: "Search a stop" }).fill("College"); await expect(page.getByRole("list", { name: "Stops to check" }).getByRole("listitem")).toHaveCount(1); await page.getByRole("list", { name: "Stops to check" }).getByRole("button", { name: /^College Front Gate/ }).click();
  await expect(page.getByText("We may already have this stop")).toBeVisible(); await expect(page.getByRole("button", { name: "Use this one" })).toHaveCount(1); await page.locator(".pr-stand").getByRole("button", { name: "Use this one" }).click(); await note(page, "College Front Gate saved"); expect(stop("stop_twin_gate").place).toBe(stop("stop_twin").place);
  // Back on the list it came from. Then the other way to do it.
  await expect(page.getByRole("textbox", { name: "Search a stop" })).toHaveValue("College"); await go(page, `&view=busstops&id=${stop("stop_broken").id}`); await expect(page.getByText("JUTC has no good pin for it")).toBeVisible(); await expect(main(page, "Save")).toBeDisabled();
  await page.getByRole("button", { name: "Same as another stop" }).click(); await pop(page, "Same as which stop?").getByRole("button", { name: /^College Front Gate/ }).click(); await note(page, "Same place as College Front Gate"); expect(stop("stop_broken").place).toBe(stop("stop_twin").place);
  await go(page, "&view=buses&state=done"); await page.getByRole("list", { name: "Checked stops" }).getByRole("button", { name: /^College Front ·|^College Front(?! Gate)/ }).first().click(); await expect(page.getByText("Checked", { exact: true })).toBeVisible(); await expect(page.getByText(/^Same place as College Front Gate, Harbour Mall/)).toBeVisible();
});
test("Street View opens at the pin in a new tab, and follows the pin", async ({ page, context }) => {
  await context.route(/^https:\/\/www\.google\.com\//, (r) => r.fulfill({ contentType: "text/html", body: "Street View" }));
  const view = page.locator("a.pm-mapstreet"), at = async (link = view) => new URL((await link.getAttribute("href"))!).searchParams.get("viewpoint");
  const opens = async (link = view) => { const [tab] = await Promise.all([context.waitForEvent("page"), link.click()]), url = new URL(tab.url()); await tab.close(); return [url.origin + url.pathname, url.searchParams.get("map_action"), url.searchParams.get("viewpoint")]; };
  await go(page, "&view=busstops"); await title(page, "Cedarfield Square"); const was = await at(); expect(await opens()).toEqual(["https://www.google.com/maps/@", "pano", was]);
  await page.getByRole("button", { name: "Move the pin to Cedarfield" }).click(); await expect.poll(() => at()).toBe(`${TOWNS[0].lat},${TOWNS[0].lng}`);
  // Several at once: each row has its own, and looking doesn't mark the stop as wrong.
  skip(FIRST); await page.reload(); await expect(stops(page)).toBeVisible(); const row = stops(page).getByRole("listitem").first(), name = (await row.locator("strong").innerText()).trim(), look = row.getByRole("link", { name: `Street View at ${name}` });
  const here = sql(`select lat || ',' || lng from places.bus_stop where name = ${lit(name)} limit 1`);
  expect((await opens(look))[2]!.split(",").map(Number)).toEqual(here.split(",").map(Number)); await expect(row.getByRole("checkbox")).not.toBeChecked();
});
test("skip puts it last", async ({ page }) => { await go(page, "&view=busstops"); await main(page, "Skip").click(); await note(page, "Skipped"); await title(page, "Check stops"); await go(page, "&view=buses"); await expect(page.getByRole("list", { name: "Stops to check" }).getByRole("listitem").first()).not.toContainText("Cedarfield Square"); });
test("reading their page: what went wrong is said, and nothing changes", async ({ page }) => {
  let n = 0; await page.route(/\/admin\/buses\/check/, (r) => r.fulfill({ json: n++ ? { more: false, why: null, held: false } : { more: true, why: null, held: false } })); await go(page, "&view=buses"); await page.getByRole("button", { name: "Check now" }).click(); await note(page, "Checked"); expect(n, "read, then loaded").toBe(2);
  await page.unroute(/\/admin\/buses\/check/); await page.route(/\/admin\/buses\/check/, (r) => r.fulfill({ json: { more: false, why: "The page was cut off", held: false } })); await page.getByRole("button", { name: "Check now" }).click(); await expect(page.getByText("The page was cut off")).toBeVisible();
});
test.describe("someone who can only look", () => { test.use({ storageState: STATE.analyst }); test("no buttons that change anything", async ({ page }) => {
  await go(page, "&view=buses"); await expect(page.getByRole("list", { name: "Stops to check" })).toBeVisible(); for (const name of ["Check stops", "Check now"]) await expect(page.getByRole("button", { name })).toHaveCount(0);
  await go(page, "&view=busstops"); await title(page, "Cedarfield Square"); for (const name of ["Save", "Skip", "Same as another stop", "Move the pin to Cedarfield"]) await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0); await healthy(page);
}); });
test.describe("staff who aren't the owner", () => { test.use({ storageState: STATE.support }); test("can check a stop, and ask to move one people already use", async ({ page }) => {
  await go(page, "&view=busstops"); await expect(main(page, "Save")).toBeVisible(); check(FIRST); sql("update places.bus_route set state = 'published' where number = '1'"); await go(page, `&view=busstops&id=${stop(FIRST).id}`); await expect(page.getByText("The owner says yes to a move first")).toBeVisible(); await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0); await main(page, "Ask the owner").click(); await note(page, "Sent to the owner"); await go(page, `&view=busstops&id=${stop(FIRST).id}`); await expect(page.getByText("A move is waiting for the owner")).toBeVisible();
}); });
test("loading that was cut off half-way carries on from there", async ({ page }) => {
  sql("update places.bus_source set loaded_at = null, seen_at = now() where id = 'jutc'"); await go(page, "&view=buses"); await page.getByRole("button", { name: "Check now" }).click(); await note(page, "Checked"); expect(sql("select loaded_at = read_at from places.bus_source where id = 'jutc'")).toBe("t");
});
