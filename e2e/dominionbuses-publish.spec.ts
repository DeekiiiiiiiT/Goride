import type { Page } from "@playwright/test";
import { BUSES, checked, CLEAR, CLEAR_MAP, MAP, worldPage } from "../scripts/lib/busFakeWorld.mjs";
import { readBuses } from "../supabase/functions/explorer/bus_read";
import { contrast, expect, go, healthy, isPhone, json, lit, main, person, pop, setDark, shot, sql, test } from "./roadHelpers";
import { STATE } from "./dominionRoadsSetup";
import { sqlFile } from "./placesChecks";

/** Dominion → Routes → Buses: publishing, one bus, its fares, and what people said (docs/plans/jutc-buses.md §6). TEST COPY only, made-up buses. */
const READING = JSON.stringify(readBuses(worldPage()));
const LOAD = `${CLEAR}
  update places.bus_source set reading = ${lit(READING)}, mark = 'm', routes = ${BUSES.length}, fares = ${BUSES.length}, read_at = now(), seen_at = now() - interval '5 minutes', claim = '00000000-0000-4000-8000-00000000b005', claim_until = now() + interval '1 minute' where id = 'jutc';
  select places.bus_load('jutc', '00000000-0000-4000-8000-00000000b005'); select places.bus_end('jutc', '00000000-0000-4000-8000-00000000b005', null); ${checked()}`;
const bus = (number: string) => json<{ id: string; state: string }>(`select row_to_json(x) from (select id, state from places.bus_route where source = 'jutc' and number = ${lit(number)}) x`);
const out = (...numbers: string[]) => sql(`select places.bus_put_out('jutc', array(select id from places.bus_route where source = 'jutc' and number in (${numbers.map(lit).join(",")})), null)`);
const note = (page: Page, text: string | RegExp) => expect(page.locator(".pm-float-ok")).toContainText(text);
const title = (page: Page, text: string | RegExp) => expect(page.locator(".pr-head h1")).toHaveText(text);
const buses = (page: Page) => page.getByRole("list", { name: "Buses", exact: true }).getByRole("listitem");
const open = (page: Page, number: string) => go(page, `&view=bus&id=${bus(number).id}`);
const ready = () => Number(sql("select count(*) from places.bus_now where source = 'jutc' and state = 'to_check' and missing = '{}'"));
const said = (number: string, what: string, more = "null, null, null") => sql(`insert into explorer.bus_report (id, user_id, route_id, what, stop_name, amount, note) values (gen_random_uuid(), '${person()}', '${bus(number).id}', '${what}', ${more})`);
test.beforeAll(() => { sqlFile(CLEAR + CLEAR_MAP + MAP); });
test.beforeEach(() => { sqlFile(LOAD); });
test.afterAll(() => { sqlFile(CLEAR + CLEAR_MAP); });

for (const dark of [false, true]) test(`look: publishing and one bus, ${dark ? "dark" : "light"}`, async ({ page }, info) => {
  test.slow(); await setDark(page, dark); const see = async (name: string) => { await healthy(page); await contrast(page); await shot(page, `pub-${name}-${dark ? "dark" : "light"}`, info); };
  out("1", "2"); said("1", "fare", "null, 120, 'Two weeks now'"); said("1", "stop", "'Cedarfield Square', null, null"); sql(`update places.bus_fare set ended_at = now() where route_id = '${bus("2").id}'`);
  await go(page, "&view=buses"); await expect(page.getByRole("region", { name: "Needs you" })).toContainText("Ready to publish"); await see("home");
  await go(page, "&view=buslist"); await expect(buses(page).first()).toContainText("1"); await see("list");
  if (isPhone(page)) { await page.getByRole("button", { name: "Filters" }).click(); await expect(pop(page, "Filters")).toBeVisible(); await see("filters"); await page.keyboard.press("Escape"); }
  await go(page, "&view=buslist&state=ready"); await main(page, /^Publish all/).click(); await expect(pop(page, /^Publish \d+ buses\?/)).toBeVisible(); await see("all"); await page.keyboard.press("Escape");
  await open(page, "1"); await expect(page.getByText("Fare is wrong: paid J$120")).toBeVisible(); await see("live"); await open(page, "2"); await expect(page.getByText("Hidden until this is fixed")).toBeVisible(); await see("hidden");
  await page.getByRole("button", { name: "Add a fare" }).click(); await expect(pop(page, "Cash fare, bus 2")).toBeVisible(); await see("fare");
});
test("one bus: published, seen, taken down, put back", async ({ page }) => {
  await go(page, "&view=buses"); await page.getByRole("button", { name: /^Ready to publish/ }).click(); await title(page, "Ready to publish"); await buses(page).filter({ hasText: /^Bus 3(?!\d)/ }).getByRole("button").click();
  await expect(page.locator(".pr-head")).toContainText("Ready"); await main(page, "Publish").click(); await note(page, "Published"); await expect(page.locator(".pr-head")).toContainText("Live"); expect(bus("3").state).toBe("published");
  await main(page, "Take down").click(); await pop(page, "Take down bus 3?").getByRole("button", { name: "Take down" }).click(); await note(page, "Taken down"); expect(bus("3").state).toBe("taken_down");
  await main(page, "Put it back").click(); await note(page, "Put back"); expect(bus("3").state).toBe("to_check"); await page.getByRole("button", { name: "Back", exact: true }).click(); await title(page, "Ready to publish");
});
test("publish all: only the ones on the screen", async ({ page }) => {
  const n = ready(); await go(page, "&view=buslist&state=ready"); await main(page, `Publish all ${n}`).click(); const box = pop(page, `Publish ${n} buses?`); sql(`update places.bus_route set updated_at = clock_timestamp() where id = '${bus("7").id}'`);
  await box.getByRole("button", { name: "Publish" }).click(); await expect(box.getByText("These changed. Look again")).toBeVisible(); expect(ready()).toBe(n); await box.getByRole("button", { name: "Cancel" }).click();
  await main(page, `Publish all ${n}`).click(); await box.getByRole("button", { name: "Publish" }).click(); await note(page, `${n} published`); expect(ready()).toBe(0); await expect(page.getByText("None are ready")).toBeVisible();
});
test("an old screen can't publish, and no signal says so", async ({ page }) => {
  await open(page, "3"); await expect(main(page, "Publish")).toBeEnabled(); sql(`update places.bus_route set updated_at = clock_timestamp() where id = '${bus("3").id}'`); await main(page, "Publish").click(); await expect(page.getByRole("alert")).toContainText("These changed. Look again"); expect(bus("3").state).toBe("to_check");
  await page.context().setOffline(true); await main(page, "Publish").click(); await expect(page.getByRole("alert").first()).toContainText(/signal/i); await page.context().setOffline(false); await page.getByRole("button", { name: "Retry" }).click().catch(() => undefined); await main(page, "Publish").click(); await note(page, "Published");
});
test("an unchecked end: it says which, and goes to that stop", async ({ page }) => {
  const s = json<{ id: string; name: string; place: string }>(`select row_to_json(x) from (select s.id, s.name, s.place_id as place from places.bus_route_stop r join places.bus_stop s on s.id = r.stop_id where r.route_id = '${bus("30").id}' order by r.n limit 1) x`); sql(`update places.place set status = 'closed' where id = ${lit(s.place)}`);
  await open(page, "30"); await expect(page.getByText(`${s.name} isn't checked yet`)).toBeVisible(); await expect(main(page, "Publish")).toBeDisabled(); await page.getByRole("button", { name: "Check it" }).click(); await title(page, s.name); await page.getByRole("button", { name: "Back", exact: true }).click(); await expect(page.getByText(`${s.name} isn't checked yet`)).toBeVisible();
});
test("a blank fare: typed in, with where it came from", async ({ page }) => {
  sql(`update places.bus_fare set ended_at = now() where route_id = '${bus("3").id}'`); await open(page, "3"); await expect(page.getByText("No fare yet")).toBeVisible(); await page.getByRole("button", { name: "Add the cash fare" }).click(); const box = pop(page, "Cash fare, bus 3"), save = box.getByRole("button", { name: "Save" });
  await expect(save).toBeDisabled(); await box.getByRole("textbox", { name: "Fare" }).fill("130"); await expect(save).toBeDisabled(); await box.getByRole("textbox", { name: "Where did it come from?" }).fill("The driver"); await box.getByLabel("When was it right?").fill("2026-12-01"); await save.click(); await note(page, "Saved");
  await expect(page.getByRole("region", { name: "Fares" })).toContainText("J$130"); await expect(page.getByRole("region", { name: "Fares" })).toContainText("Typed in: The driver. Checked 1 Dec"); await expect(main(page, "Publish")).toBeEnabled(); await expect(page.getByRole("button", { name: "Change the cash fare" })).toBeVisible();
  await open(page, "4"); await expect(page.getByRole("region", { name: "Fares" })).toContainText("From JUTC's page"); await expect(page.getByRole("button", { name: /the (cash|card) fare/ })).toHaveCount(0);
});
test("what people said: fixed, or right with a why", async ({ page }) => {
  out("1", "3"); said("1", "not_running"); said("3", "other", "null, null, 'The number is 3A'"); await go(page, "&view=buses"); await page.getByRole("button", { name: /^Something's wrong/ }).click(); await title(page, "Something's wrong"); await expect(buses(page)).toHaveCount(2);
  await buses(page).first().getByRole("button").click(); await expect(page.getByText("It doesn't run")).toBeVisible(); await page.getByRole("button", { name: "I fixed it" }).click(); await note(page, "Thanks sent"); await expect(page.getByRole("region", { name: "What people said" })).toHaveCount(0); await page.getByRole("button", { name: "Back", exact: true }).click(); await expect(buses(page)).toHaveCount(1);
  await buses(page).first().getByRole("button").click(); await expect(page.getByText("The number is 3A")).toBeVisible(); await page.getByRole("button", { name: "It's right" }).click(); const box = pop(page, "Bus 3 is right?"); await expect(box.getByRole("button", { name: "It's right", exact: true }).last()).toBeDisabled(); await box.getByRole("button", { name: "We checked, it's right" }).click(); await box.getByRole("button", { name: "It's right", exact: true }).last().click(); await note(page, "Saved");
  expect(sql("select string_agg(status, ',' order by status) from explorer.bus_report")).toBe("not_used,used");
});
test("search and filters, and back where I was", async ({ page }) => {
  await go(page, "&view=buslist"); await page.getByRole("textbox", { name: "Search a number or a stop" }).fill("15"); await expect(buses(page).first()).toContainText("15"); await expect(buses(page)).toHaveCount(Number(sql("select count(*) from places.bus_route where source = 'jutc' and number like '15%'")));
  await buses(page).first().getByRole("button").click(); await page.getByRole("button", { name: "Back", exact: true }).click(); await expect(page.getByRole("textbox", { name: "Search a number or a stop" })).toHaveValue("15");
  await page.getByRole("textbox", { name: "Search a number or a stop" }).fill("no such thing"); await expect(page.getByText("No buses match")).toBeVisible(); await page.getByRole("button", { name: "Show all buses" }).click(); await expect(buses(page)).toHaveCount(50);
  if (isPhone(page)) await page.getByRole("button", { name: "Filters" }).click(); await page.getByRole("combobox", { name: "Kind" }).last().selectOption("country"); if (isPhone(page)) await pop(page, "Filters").getByRole("button", { name: /^Show/ }).click(); await expect(buses(page)).toHaveCount(6); await expect(buses(page).first()).toContainText("Country");
});
test("a long list keeps loading, and a list that fails can be tried again", async ({ page }) => {
  await go(page, "&view=buslist"); await expect(buses(page)).toHaveCount(50); await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await expect.poll(() => buses(page).count()).toBeGreaterThan(50);
  await page.route(/\/admin\/buses\/list/, (r) => r.fulfill({ status: 500, json: { error: "Couldn't get this. Try again" } })); await go(page, "&view=buslist&state=live"); await expect(page.getByRole("alert")).toContainText("Couldn't get this", { timeout: 20_000 }); await page.unroute(/\/admin\/buses\/list/); await page.getByRole("button", { name: "Try again" }).click(); await expect(page.getByText("No buses match")).toBeVisible();
  await page.goto("/?page=places-routes&view=bus&id=00000000-0000-4000-8000-000000000000"); await expect(page.getByText("That bus is gone")).toBeVisible({ timeout: 20_000 });
});
for (const who of ["analyst", "support"] as const) test.describe(who, () => { test.use({ storageState: STATE[who] }); test("sees a bus, and can't publish it", async ({ page }) => {
  await go(page, "&view=buses"); await expect(page.getByRole("button", { name: /All buses$/ })).toBeVisible(); await expect(page.getByRole("button", { name: /^Ready to publish/ })).toHaveCount(0); await go(page, "&view=buslist&state=ready"); await expect(buses(page).first()).toBeVisible(); await expect(page.getByRole("button", { name: /^Publish/ })).toHaveCount(0);
  await open(page, "3"); await expect(page.getByRole("region", { name: "Fares" })).toContainText("J$100"); await expect(page.getByRole("button", { name: /Publish|Take down|the (cash|card) fare/ })).toHaveCount(0);
}); });

