import { addRoute, contrast, expect, go, healthy, isPhone, json, main, pop, setDark, shot, sql, test } from "./roadHelpers";
import { STATE } from "./dominionRoadsSetup";

/** Dominion → Routes: how the pages look, the lists, and who may do what (docs/plans/roam-plug-revamp.md §23). */
type Home = { total: number; published: number; to_check: number; no_stand: number; no_fare: number; towns: { name: string; total: number; published: number }[] };
const home = () => json<Home>("select places.desk_home('JM')");

for (const dark of [false, true]) {
  test(`look: every page, ${dark ? "dark" : "light"}`, async ({ page, road }, info) => {
    test.slow();
    await setDark(page, dark);
    const a = road.town(), b = road.town(), c = road.town(), live = road.live(a, b, 260), check = road.route(a, c, { fare: 180, sure: false }), t = dark ? "dark" : "light";
    const see = async (name: string) => { await healthy(page); await contrast(page); await shot(page, `${name}-${t}`, info); };
    await go(page);
    await expect(page.getByRole("region", { name: "By town" }).getByRole("button").first()).toBeVisible();
    await see("home");
    await go(page, `&view=list&town=${a.id}`);
    await expect(page.getByRole("list", { name: "Routes" }).getByRole("listitem")).toHaveCount(4);
    await see("list");
    await go(page, `&view=route&id=${live.id}`);
    await expect(page.getByRole("region", { name: `${a.name} → ${b.name}` })).toContainText("J$260");
    await see("route");
    await go(page, `&view=route&id=${check}&way=ab`);
    await expect(pop(page, `${a.name} → ${c.name}`)).toBeVisible();
    await see("check");
    await go(page, `&view=stand&stand=${live.stand.id}`);
    await expect(page.getByRole("region", { name: "Leaves from here" })).toContainText(b.name);
    await see("stand");
    await go(page);
    await addRoute(page);
    await see("add");
    await page.goto("/?page=places-countries");
    await expect(page.getByRole("list", { name: "Countries" })).toContainText("Jamaica");
    await see("countries");
    await page.goto("/?page=places-countries&country=JM");
    await expect(page.locator(".pr-head h1")).toHaveText("Jamaica");
    await see("country");
    if (isPhone(page)) { await page.getByRole("tab", { name: "Details" }).click(); await see("country-details"); }
  });
}

test("1. Home's numbers are the real ones, and each card opens its list", async ({ page }) => {
  await go(page);
  const cards = page.getByRole("group", { name: "Totals" });
  for (const [label, state] of [["Published", "published"], ["To check", "to_check"], ["Missing a stand", "no_stand"], ["Missing a fare", "no_fare"]]) {
    const n = Number((await cards.getByRole("button", { name: new RegExp(`${label}$`) }).locator("strong").innerText()).replace(/,/g, ""));
    await cards.getByRole("button", { name: new RegExp(`${label}$`) }).click();
    await expect(page).toHaveURL(new RegExp(`state=${state}`));
    const pager = page.getByText(/ of [\d,]+$/), empty = page.getByText("No routes match");
    await expect(pager.or(empty)).toBeVisible();
    // Other checks add their own routes meanwhile, so the two may differ by a few.
    const listed = (await empty.isVisible()) ? 0 : Number((await pager.innerText()).split(" of ")[1].replace(/,/g, ""));
    expect(Math.abs(listed - n)).toBeLessThan(25);
    await page.goBack();
    await expect(page.locator(".pr-head h1")).toHaveText("Routes and fares");
  }
  expect(home().total).toBeGreaterThan(0);
});

test("2. The list: search, filters, a town that isn't listed, nothing found, clear, Back", async ({ page, road }) => {
  const a = road.town(), b = road.town(); road.route(a, b, { fare: 150 }); road.route(b, a, { type: "rural_stage" });
  await go(page, "&view=list");
  const rows = page.getByRole("list", { name: "Routes" }).getByRole("listitem");
  await page.getByRole("textbox", { name: "Search a town" }).fill(a.name);
  // Both ways of each route, the ones nobody knows about too.
  await expect(rows).toHaveCount(4);
  const box = (name: string) => (isPhone(page) ? pop(page, "Filters") : page.locator(".pr-tools")).getByRole("combobox", { name });
  const filters = async (work: () => Promise<unknown>) => { if (isPhone(page)) await page.getByRole("button", { name: /^Filters/ }).click(); await work(); if (isPhone(page)) await pop(page, "Filters").getByRole("button", { name: /^Show/ }).click(); };
  await filters(() => box("Type").selectOption("rural_stage"));
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: "No fare" })).toHaveCount(1);
  await filters(() => box("State").selectOption("published"));
  await expect(page.getByText("No routes match")).toBeVisible();
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(rows.nth(3)).toBeVisible();
  await filters(async () => { await box("Town").selectOption("+"); await pop(page, "Choose a town").getByRole("textbox").fill(b.name); await pop(page, "Choose a town").getByRole("button", { name: new RegExp(`^${b.name}`) }).click(); });
  await expect(rows).toHaveCount(4);
  await rows.first().getByRole("button").click();
  await expect(page.locator(".pr-head h1")).toContainText(b.name);
  await page.getByRole("button", { name: "Back" }).click();
  await expect(rows).toHaveCount(4);
});

test("3. Fifty a page", async ({ page, road }) => {
  const a = road.town();
  for (let i = 0; i < 26; i += 1) road.route(a, road.town(`Zz${String(i).padStart(2, "0")}page`));
  await go(page, `&view=list&town=${a.id}`);
  await expect(page.getByText("1–50 of 52")).toBeVisible();
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByText("51–52 of 52")).toBeVisible();
  await expect(page.getByRole("button", { name: "Next page" })).toBeDisabled();
});

test("4. Loading, an error and Try again, and no signal", async ({ page }) => {
  let fail = true;
  await page.route("**/admin/routes/home*", async (r) => { if (fail) await r.fulfill({ status: 500, json: { error: "Couldn't load the routes" } }); else await r.continue(); });
  await page.goto("/?page=places-routes");
  await expect(page.getByRole("status", { name: "Loading" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("alert")).toContainText("Couldn't load the routes", { timeout: 20_000 });
  await healthy(page);
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("region", { name: "By town" })).toBeVisible();
  await page.context().setOffline(true);
  await page.getByRole("region", { name: "By town" }).getByRole("button").first().click();
  await expect(page.getByText("No signal").first()).toBeVisible({ timeout: 20_000 });
  await page.context().setOffline(false);
  await page.getByRole("button", { name: "Try again" }).first().click();
  await expect(page.getByRole("list", { name: "Routes" })).toBeVisible();
});

test("5. A route that isn't there says so", async ({ page }) => {
  await go(page, "&view=route&id=00000000-0000-4000-8000-00000000dead");
  await expect(page.getByRole("alert")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.locator(".pr-head h1")).toHaveText("All routes");
});

test.describe("an analyst", () => {
  test.use({ storageState: STATE.analyst });
  test("An analyst sees what the Transport Authority changed, and presses nothing", async ({ page, road }) => {
    const a = road.town(), b = road.town(), id = road.route(a, b, { fare: 140 }), area = `Zz ${a.name}`;
    const put = (kind: string, why: string) => sql(`insert into places.ta_item (key, kind, why, print, route_id, way, type, area, from_name, to_name, was, amount, start) values ('${kind}|' || gen_random_uuid(), '${kind}', ${why}, 'x', '${id}', 'ab', 'route_taxi', '${area}', '${a.name}', '${b.name}', 140, 210, '2026-07-01')`);
    put("price", "null"); put("price", "'odd'");
    try {
      await go(page, `&view=authority&town=${encodeURIComponent(area)}`);
      await page.getByRole("list", { name: "Prices" }).getByRole("button").click();
      await expect(pop(page, `${a.name} → ${b.name}`)).toContainText("J$210");
      for (const name of [/^Use/, "Not now"]) await expect(page.getByRole("button", { name })).toHaveCount(0);
      await page.keyboard.press("Escape");
      await page.getByRole("tab", { name: /^Needs a look/ }).click();
      await expect(page.getByRole("button", { name: "Open route" })).toBeVisible();
      for (const name of [/^Use/, /^Keep/, "Select", "Check now"]) await expect(page.getByRole("button", { name })).toHaveCount(0);
      await page.getByRole("button", { name: "About checks" }).click();
      await expect(pop(page, "About checks")).toBeVisible();
      await expect(page.getByRole("switch")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Check now" })).toHaveCount(0);
    } finally { sql(`delete from places.ta_item where area = '${area}'`); }
  });
  test("6. An analyst looks and changes nothing", async ({ page, road }) => {
    const a = road.town(), b = road.town(), c = road.town(), live = road.live(a, b, 260); road.route(a, c, { fare: 100 });
    await go(page);
    await expect(page.getByText("View only")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add a route" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Taxi stands" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Upload a file" })).toHaveCount(0);
    await go(page, "&view=pin");
    await expect(page.getByText("Your role can't pin stands")).toBeVisible();
    await go(page, `&view=route&id=${live.id}`);
    await expect(page.getByRole("region", { name: `${a.name} → ${b.name}` })).toContainText("J$260");
    for (const name of ["Edit", "Publish", "More", "It goes this way"]) await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
    await go(page, `&view=stand&stand=${live.stand.id}`);
    await expect(page.getByLabel("Name", { exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
    await go(page, "&view=upload");
    await expect(page.getByText("Your role can't upload")).toBeVisible();
    await page.goto("/?page=places-countries&country=JM");
    await expect(page.locator(".pr-head h1")).toHaveText("Jamaica");
    await expect(page.locator(".pm").getByRole("button", { name: /^(Save|Switch)/ })).toHaveCount(0);
  });
});
test.describe("support", () => {
  test.use({ storageState: STATE.support });
  test("7. Support checks a route; only the owner publishes", async ({ page, road }) => {
    const a = road.town(), b = road.town(), s = road.stand(a), id = road.route(a, b, { fare: 180, sure: false });
    await go(page, `&view=route&id=${id}&way=ab`);
    const panel = pop(page, `${a.name} → ${b.name}`), ready = panel.getByRole("button", { name: "Ready to publish" });
    await expect(ready).toBeDisabled();
    await panel.getByRole("button", { name: "Route taxi" }).click();
    await panel.getByRole("button", { name: "Choose a stand" }).click();
    await pop(page, `Stands in ${a.name}`).getByRole("button", { name: new RegExp(s.name) }).click();
    await panel.getByRole("button", { name: "It's right" }).click();
    await ready.click();
    await expect(page.getByText("Ready. The owner can publish it")).toBeVisible();
    await expect(page.getByRole("button", { name: "Publish", exact: true })).toHaveCount(0);
    expect(sql(`select state from places.route_way where route_id = '${id}' and way = 'ab'`)).toBe("ready");
    await page.goto("/?page=places-countries&country=JM");
    await expect(page.locator(".pr-head h1")).toHaveText("Jamaica");
    await expect(page.locator(".pm").getByRole("button", { name: /^(Save|Switch)/ })).toHaveCount(0);
  });
});
