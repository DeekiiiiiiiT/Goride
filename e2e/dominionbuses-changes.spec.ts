import type { Page } from "@playwright/test";
import { BUSES, checked, CLEAR, CLEAR_MAP, LATER, LATER_STOPS, MAP, MOVED, worldPage } from "../scripts/lib/busFakeWorld.mjs";
import { readBuses } from "../supabase/functions/explorer/bus_read";
import { contrast, expect, go, healthy, json, lit, main, person, pop, setDark, shot, sql, test } from "./roadHelpers";
import { STATE } from "./dominionRoadsSetup";
import { sqlFile } from "./placesChecks";

/** Dominion → Routes → Buses → Changes: what the page says now, and the owner's yes or no (docs/plans/jutc-buses.md §6). TEST COPY only, made-up buses. */
const CLAIM = "00000000-0000-4000-8000-00000000b006";
const load = (html: string) => `update places.bus_source set reading = ${lit(JSON.stringify(readBuses(html)))}, mark = 'm', routes = ${BUSES.length}, fares = ${BUSES.length}, read_at = clock_timestamp(), seen_at = now() - interval '5 minutes', next_at = 'infinity', claim = '${CLAIM}', claim_until = now() + interval '1 minute' where id = 'jutc'; select places.bus_load('jutc', '${CLAIM}'); select places.bus_end('jutc', '${CLAIM}', null);`;
const DAY = load(worldPage(LATER, LATER_STOPS));
const LOAD = `${CLEAR} ${load(worldPage())} ${checked()} select places.bus_put_out('jutc', array(select id from places.bus_now where source = 'jutc' and missing = '{}'), null);`;
const bus = (number: string) => json<{ id: string; state: string; cash: number | null }>(`select row_to_json(x) from (select r.id, r.state, (select amount::int from places.bus_fare where route_id = r.id and kind = 'cash' and ended_at is null) as cash from places.bus_route r where source = 'jutc' and number = ${lit(number)}) x`);
const spot = () => json<{ id: string; lat: number }>(`select row_to_json(x) from (select s.id, p.lat from places.bus_stop s join places.place p on p.id = s.place_id where s.key = '${MOVED}') x`);
const note = (page: Page, text: string | RegExp) => expect(page.locator(".pm-float-ok")).toContainText(text);
const title = (page: Page, text: string | RegExp) => expect(page.locator(".pr-head h1")).toHaveText(text);
const cards = (page: Page) => page.getByRole("list", { name: "Changes", exact: true }).locator(":scope > li");
const card = (page: Page, number: string) => cards(page).filter({ has: page.locator(`text=/^(Bus )?${number}$/`) }).first();
const tab = (page: Page, name: string) => page.getByRole("tablist", { name: "What changed" }).getByRole("tab", { name });
const btn = (where: ReturnType<typeof card>, name: string) => where.getByRole("button", { name, exact: true });
const ask = () => sql(`select places.bus_save('jutc', s.id, s.updated_at, jsonb_build_object('lat', p.lat + 0.002, 'lng', p.lng, 'town', p.pcode), '${person()}', false) from places.bus_stop s join places.place p on p.id = s.place_id where s.key = '${MOVED}'`);
test.beforeAll(() => { sqlFile(CLEAR + CLEAR_MAP + MAP); });
test.beforeEach(() => { sqlFile(LOAD + DAY + DAY); });
test.afterAll(() => { sqlFile(CLEAR + CLEAR_MAP); });

for (const dark of [false, true]) test(`look: changes, ${dark ? "dark" : "light"}`, async ({ page }, info) => {
  test.slow(); await setDark(page, dark); const see = async (name: string) => { await healthy(page); await contrast(page); await shot(page, `chg-${name}-${dark ? "dark" : "light"}`, info); };
  await go(page, "&view=buses"); await expect(page.getByRole("region", { name: "Needs you" })).toContainText("Changes"); await see("home"); await page.getByRole("button", { name: "About checks" }).click(); await expect(pop(page, "About checks")).toBeVisible(); await see("about"); await page.keyboard.press("Escape");
  await go(page, "&view=buschanges"); await expect(cards(page)).toHaveCount(5); await see("fares"); await main(page, "Use all 4").click(); await expect(pop(page, "Use all 4 fares?")).toBeVisible(); await see("all"); await page.keyboard.press("Escape");
  await tab(page, "Buses").click(); await expect(cards(page)).toHaveCount(6); await see("buses"); ask(); await tab(page, "Stops").click(); await expect(cards(page).first()).toBeVisible(); await page.reload(); await expect(cards(page)).toHaveCount(2, { timeout: 20_000 }); await see("stops");
  await btn(cards(page).first(), "See the map").click(); await expect(page.locator(".leaflet-container")).toBeVisible(); await see("map");
});
test("from the Buses page: a fare, seen side by side and used", async ({ page }) => {
  await go(page, "&view=buses"); await page.getByRole("button", { name: /^Changes/ }).click(); await title(page, "Changes"); await expect(tab(page, "Fares")).toHaveAttribute("aria-selected", "true"); await expect(card(page, "1")).toContainText("J$100"); await expect(card(page, "1")).toContainText("J$120"); expect(bus("1").cash).toBe(100);
  await btn(card(page, "1"), "Use it").click(); await note(page, "Fare changed"); await expect(cards(page)).toHaveCount(4); expect(bus("1").cash).toBe(120); await expect(card(page, "10")).toContainText("people stop seeing this bus");
  await btn(card(page, "2"), "Open bus").click(); await expect(page.getByRole("region", { name: "Fares" })).toContainText("J$100"); await page.getByRole("button", { name: "Back", exact: true }).click(); await title(page, "Changes"); await page.getByRole("button", { name: "Back", exact: true }).click(); await title(page, "Routes and fares");
});
test("all the fares: only the ones on the screen, never the blank one", async ({ page }) => {
  await go(page, "&view=buschanges"); await main(page, "Use all 4").click(); const box = pop(page, "Use all 4 fares?"); sqlFile(load(worldPage(LATER.map((b: { id: string }) => (b.id === "3" ? { ...b, cash: 140 } : b)), LATER_STOPS))); await box.getByRole("button", { name: "Use all" }).click(); await expect(box.getByText("These changed. Look again")).toBeVisible(); expect(bus("1").cash).toBe(100);
  await box.getByRole("button", { name: "Cancel" }).click(); await expect(card(page, "3")).toContainText("J$140"); await main(page, "Use all 4").click(); await box.getByRole("button", { name: "Use all" }).click(); await note(page, "4 fares changed"); await expect(cards(page)).toHaveCount(1); expect([bus("3").cash, bus("10").cash]).toEqual([140, 100]);
});
test("not now, and brought back", async ({ page }) => {
  await go(page, "&view=buschanges"); await btn(card(page, "2"), "Not now").click(); await note(page, "Put away"); await expect(cards(page)).toHaveCount(4); await page.getByRole("button", { name: "Put away (1)" }).click(); await title(page, "Put away"); const away = page.getByRole("list", { name: "Put away" }).getByRole("listitem"); await expect(away).toHaveCount(1);
  await away.getByRole("button", { name: "Bring back" }).click(); await note(page, "Back in Changes"); await expect(page.getByText("Nothing put away")).toBeVisible(); await page.getByRole("button", { name: "Back", exact: true }).click(); await expect(cards(page)).toHaveCount(5); expect(bus("2").cash).toBe(100);
});
test("an old screen can't say yes, and no signal says so", async ({ page }) => {
  await go(page, "&view=buschanges"); await expect(cards(page)).toHaveCount(5); sqlFile(load(worldPage(LATER.map((b: { id: string }) => (b.id === "1" ? { ...b, cash: 150 } : b)), LATER_STOPS))); await btn(card(page, "1"), "Use it").click(); await expect(page.getByRole("alert")).toContainText("These changed. Look again"); await expect(card(page, "1")).toContainText("J$150"); expect(bus("1").cash).toBe(100);
  await page.context().setOffline(true); await btn(card(page, "1"), "Use it").click(); await expect(page.getByRole("alert").first()).toContainText(/signal/i); await page.context().setOffline(false); await page.getByRole("button", { name: "Retry" }).click().catch(() => undefined); await btn(card(page, "1"), "Use it").click(); await note(page, "Fare changed"); expect(bus("1").cash).toBe(150);
});
test("buses: missing, a new number, other stops, another kind, new", async ({ page }) => {
  const twelve = bus("12").id; await go(page, "&view=buschanges&state=buses"); await expect(cards(page)).toHaveCount(6); await btn(card(page, "11"), "Take down").click(); const box = pop(page, "Take down bus 11?"); await expect(box).toContainText("People won't see it"); await box.getByRole("button", { name: "Take down" }).click(); await note(page, "Taken down"); expect(bus("11").state).toBe("taken_down");
  await expect(card(page, "12")).toContainText("12R"); await btn(card(page, "12"), "Use it").click(); await note(page, "Number changed"); expect(bus("12R").id).toBe(twelve); await expect(card(page, "15")).toContainText("Added:"); await btn(card(page, "15"), "Use it").click(); await note(page, "Stops changed"); await btn(card(page, "18"), "Use it").click(); await note(page, "Changed");
  await btn(card(page, "200"), "Add it").click(); await note(page, "Added"); expect(bus("200").state).toBe("to_check"); await expect(cards(page)).toHaveCount(1);
  // The last one: its new end has to be checked first.
  await expect(btn(card(page, "16"), "Use it")).toBeDisabled(); await card(page, "16").getByRole("button", { name: "Check it" }).click(); await title(page, "Pinewood"); await main(page, "Save").click(); await note(page, "Pinewood saved"); await title(page, "Changes"); await btn(card(page, "16"), "Use it").click(); await note(page, "Stops changed"); await expect(page.getByText("Nothing here").or(cards(page).first())).toBeVisible(); expect(bus("16").state).toBe("published");
});
test("stops: their new spot, and what staff asked", async ({ page }) => {
  const was = spot(); await go(page, "&view=buschanges&state=stops"); await btn(cards(page).first(), "See the map").click(); const box = page.getByRole("dialog"); await expect(box).toContainText("Where JUTC has it"); await expect(box).toContainText("450 m away"); await box.getByRole("button", { name: "Use it" }).click(); await note(page, "Moved"); expect(spot().lat).toBe(LATER_STOPS[MOVED].lat); await expect(page.getByText("Nothing here")).toBeVisible();
  ask(); await go(page, "&view=buschanges&state=stops"); await expect(cards(page).first()).toContainText("Staff want to move it. Town: Cedarfield"); await btn(cards(page).first(), "No").click(); await note(page, "Left as it is"); expect(spot().lat).toBe(LATER_STOPS[MOVED].lat); ask(); await go(page, "&view=buschanges&state=stops"); await btn(cards(page).first(), "Say yes").click(); await note(page, "Changed"); expect(spot().lat).toBeCloseTo(LATER_STOPS[MOVED].lat + 0.002, 6); expect(spot().id).toBe(was.id);
});
test("nothing waiting, a list that fails, and the daily check off", async ({ page }) => {
  await page.route(/\/admin\/buses\/changes/, (r) => r.fulfill({ status: 500, json: { error: "Couldn't get this. Try again" } })); await go(page, "&view=buschanges&state=buses"); await expect(page.getByRole("alert")).toContainText("Couldn't get this", { timeout: 20_000 }); await page.unroute(/\/admin\/buses\/changes/); await page.getByRole("button", { name: "Try again" }).click(); await expect(cards(page)).toHaveCount(6);
  await page.route(/\/admin\/buses\/changes/, (r) => r.abort()); await go(page, "&view=buschanges"); await expect(page.getByRole("button", { name: "Try again" })).toBeVisible({ timeout: 20_000 }); await page.unroute(/\/admin\/buses\/changes/); await page.getByRole("button", { name: "Try again" }).click(); await expect(cards(page)).toHaveCount(5);
  sql("delete from places.bus_item where source = 'jutc'"); await go(page, "&view=buschanges"); await expect(page.getByText("Everything is up to date")).toBeVisible(); await expect(page.getByRole("tablist", { name: "What changed" })).toHaveCount(0); await page.getByRole("button", { name: "Back", exact: true }).click(); await title(page, "Routes and fares"); await expect(page.getByRole("button", { name: /^Changes/ })).toHaveCount(0);
  await page.getByRole("button", { name: "About checks" }).click(); await page.getByRole("switch", { name: /Check every day/ }).click(); await expect(page.getByRole("switch", { name: /Check every day/ })).toHaveAttribute("aria-checked", "false"); await page.keyboard.press("Escape"); await expect(page.getByText("The daily check is off")).toBeVisible();
});
for (const who of ["analyst", "support"] as const) test.describe(who, () => { test.use({ storageState: STATE[who] }); test("sees what changed, and can't answer for the owner", async ({ page }) => {
  await go(page, "&view=buschanges"); await expect(card(page, "1")).toContainText("J$120"); await expect(page.getByRole("button", { name: /^(Use it|Not now|Use all.*)$/ })).toHaveCount(0); await tab(page, "Stops").click(); await btn(cards(page).first(), "See the map").click(); await expect(page.getByRole("dialog").getByRole("button", { name: "Use it" })).toHaveCount(0); await healthy(page);
}); });
