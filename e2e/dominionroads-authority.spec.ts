import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { contrast, expect, go, healthy, isPhone, json, lit, main, pop, setDark, shot, sql, test, word, type Road, type Town } from "./roadHelpers";
import { STATE } from "./dominionRoadsSetup";

/**
 * Dominion → Routes → Transport Authority (docs/plans/transport-authority-updates.md §6). TEST COPY only, never the real website.
 * Each test puts its own things to review under a parish of its own, so they run side by side. Reading the website itself: scripts/transport-authority-api-checks.mjs
 */
type Put = { kind: string; route?: string; from?: Town; to?: Town; why?: string; was?: number; amount?: number; start?: string; rows?: number; via?: string; type?: string | null; facts?: Record<string, unknown>; name?: string; source?: string };
const parishes: string[] = [];
function parish() { const area = `Zz ${word()}`; parishes.push(area); return area; }
function put(area: string, i: Put) {
  const key = i.source ? `${i.kind}|${i.source}` : `${i.kind}|${randomUUID()}`, v = (x: unknown) => (x === undefined || x === null ? "null" : typeof x === "number" ? String(x) : lit(String(x)));
  sql(`insert into places.ta_item (key, kind, why, print, route_id, way, source_id, type, area, from_name, to_name, town_a, town_b, via, was, amount, start, rows, facts) values (${lit(key)}, ${lit(i.kind)}, ${v(i.why)}, ${lit(`${i.amount}|${i.start}`)}, ${v(i.route)}, ${i.route ? "'ab'" : "null"}, ${v(i.source)}, ${i.type === null ? "null" : v(i.type || "route_taxi")}, ${lit(area)},
    ${v(i.name ?? i.from?.name)}, ${v(i.to?.name)}, ${v(i.from?.id)}, ${v(i.to?.id)}, ${v(i.via)}, ${v(i.was)}, ${v(i.amount)}, ${v(i.start ?? (i.amount ? "2026-07-01" : null))}, ${v(i.rows)}, ${lit(JSON.stringify(i.facts || {}))})`);
  return key;
}
const state = (key: string) => sql(`select state from places.ta_item where key = ${lit(key)}`);
const way = (id: string) => json<{ next: number | null; live: number | null; source: string | null; stand: number | null }>(`select row_to_json(x) from (select w.fare_next::float as next, f.amount::float as live, f.source, w.stand_fare::float as stand from places.route_way w left join places.route_fare f on f.route_id = w.route_id and f.way = w.way and f.ended_at is null where w.route_id = ${lit(id)} and w.way = 'ab') x`);
const at = (page: Page, area: string, part = "", more = "") => go(page, `&view=authority&town=${encodeURIComponent(area)}${part ? `&state=${part}` : ""}${more}`);
const prices = (page: Page) => page.getByRole("list", { name: "Prices" });
const note = (page: Page, text: string | RegExp) => expect(page.locator(".pm-float-ok")).toContainText(text);
/** Answers for the parts no test can share: when it was checked, and what went wrong. */
const HOME = { on: true, running: false, good_at: new Date().toISOString(), never: false, failing: null, error: null, more: false, prices: 0, routes: 0, later: 0, look: 0, places: 0, areas: [], notices: [] };
const home = (page: Page, more: object) => page.route(/\/admin\/ta(\?|$)/, (r) => r.fulfill({ json: { ...HOME, ...more } }));
const three = (road: Road, area: string) => { const hub = road.town(), t = [1, 2, 3].map(() => road.town()), ids = t.map((x) => road.route(x, hub, { fare: 140 })); return { hub, t, ids, keys: ids.map((route, i) => put(area, { kind: "price", route, from: t[i], to: hub, was: 140, amount: 170 + i * 10 })) }; };
test.afterAll(() => { if (parishes.length) sql(`delete from places.ta_item where area in (${parishes.map(lit).join(",")})`); });

for (const dark of [false, true]) test(`look: every part, ${dark ? "dark" : "light"}`, async ({ page, road }, info) => {
  test.slow(); await setDark(page, dark);
  const area = parish(), d = three(road, area), live = road.live(road.town(), road.town(), 140), a = road.town("Zzlongname Housing Scheme"), t = dark ? "dark" : "light", see = async (name: string) => { await healthy(page); await contrast(page); await shot(page, `ta-${name}-${t}`, info); };
  put(area, { kind: "price", route: live.id, from: a, to: d.hub, was: 140, amount: 170, via: "South Camp Road" }); put(area, { kind: "new_route", from: a, to: d.hub, amount: 190 }); put(area, { kind: "new_route", from: a, to: d.t[0], type: null, facts: { old: 290 } });
  put(area, { kind: "price", why: "odd", route: d.ids[0], from: d.t[0], to: d.hub, was: 140, amount: 210 }); put(area, { kind: "price", why: "stand", route: d.ids[1], from: d.t[1], to: d.hub, was: 180, amount: 170, facts: { stand: 180 } }); put(area, { kind: "unsure", route: d.ids[2], from: d.t[2], to: d.hub, was: 140, amount: 180, facts: { should: 200 } });
  put(area, { kind: "gone", route: live.id, from: a, to: d.hub }); put(area, { kind: "place", name: "Zed City", rows: 3, facts: { area: "zz", name: "zedcity", maybe: [] } }); put(area, { kind: "later", route: d.ids[0], from: d.t[0], to: d.hub, was: 140, amount: 190, start: "2099-01-01" });
  await at(page, area); await expect(prices(page).getByRole("listitem")).toHaveCount(4); await see("prices");
  if (isPhone(page)) { const box = (await prices(page).getByRole("listitem").first().boundingBox())!; expect(box.y, "the first one is in the first view").toBeLessThan(420); }
  await page.getByRole("button", { name: "Select" }).click(); await prices(page).getByRole("checkbox").first().click(); await see("select"); await page.getByRole("button", { name: "Done" }).click();
  await prices(page).getByRole("button").first().click(); await see("one"); await page.keyboard.press("Escape");
  await main(page, /^Use all/).click(); await see("useall"); await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: /^New routes/ }).click(); await expect(page.getByRole("list", { name: "New routes" }).getByRole("listitem")).toHaveCount(2); await see("routes");
  await page.getByRole("tab", { name: /^Needs a look/ }).click(); await expect(page.getByRole("list", { name: "Needs a look" }).getByRole("listitem")).toHaveCount(4); await expect(page.getByRole("list", { name: "Places to add" }).getByRole("listitem")).toHaveCount(1); await see("look");
  await page.getByRole("button", { name: "Search", exact: true }).click(); await see("search");
  await page.getByRole("button", { name: "About checks" }).click(); await see("about"); await page.getByRole("button", { name: /^Prices starting later/ }).click(); await expect(page.locator(".pr-head h1")).toHaveText("Prices starting later"); await see("later");
  await at(page, area, "", "&q=nothinglikeit"); await expect(page.getByText("Nothing matches")).toBeVisible(); await see("nomatch");
});
test("look: when it was checked, and what is wrong with it", async ({ page }) => {
  await home(page, { never: true, good_at: null }); await go(page, "&view=authority&q="); await expect(page.locator(".pr-checked")).toHaveText("Not checked yet"); await page.unroute(/\/admin\/ta(\?|$)/);
  await home(page, { good_at: new Date(Date.now() - 3 * 86_400_000).toISOString(), failing: new Date().toISOString(), error: "The website didn't answer" }); await page.reload(); await expect(page.locator(".pr-checked[data-bad]")).toContainText("The website didn't answer"); await healthy(page); await contrast(page);
  await go(page); await expect(page.getByRole("button", { name: /^Transport Authority/ })).toContainText("The website didn't answer"); await healthy(page);
});
test("look: the size it really is, hundreds in every part", async ({ page }) => {
  await home(page, { prices: 999, routes: 999, look: 999, places: 558 }); await go(page, "&view=authority"); await expect(page.getByRole("tab", { name: /^Needs a look/ })).toContainText("999"); await healthy(page);
  const over = await page.locator(".pr-tabar .pm-tabs").evaluate((e) => e.scrollWidth - e.clientWidth); expect(over).toBeLessThanOrEqual(1);
});
test("nothing waiting, no signal, and trying again", async ({ page }) => {
  await home(page, {}); await page.route(/\/admin\/ta\/prices/, (r) => r.fulfill({ json: { total: 0, live: 0, seen: "", rows: [] } })); await go(page, "&view=authority"); await expect(page.getByText("Everything matches the Transport Authority")).toBeVisible(); await expect(page.getByRole("button", { name: /^Use all/ })).toHaveCount(0);
  await page.unrouteAll(); await page.route(/\/admin\/ta/, (r) => r.abort()); await page.reload(); await expect(page.getByRole("button", { name: "Try again" })).toBeVisible({ timeout: 20_000 }); await healthy(page);
  await page.unrouteAll(); await page.getByRole("button", { name: "Try again" }).click(); await expect(page.getByRole("tab", { name: /^Prices/ })).toBeVisible();
});
test("from Routes' first page, and back", async ({ page }) => {
  await page.route(/\/admin\/ta(\?|$)/, async (r) => { await r.fulfill({ json: { ...HOME, prices: 12 } }); }); await go(page);
  await page.getByRole("region", { name: "Needs you" }).getByRole("button", { name: /^Transport Authority/ }).click(); await expect(page.locator(".pr-head h1")).toHaveText("Transport Authority"); await page.getByRole("button", { name: "Back" }).click(); await expect(page.locator(".pr-head h1")).toHaveText("Routes and fares");
});
test("use one, not now, and use all", async ({ page, road }) => {
  const area = parish(), d = three(road, area); await at(page, area); await prices(page).getByRole("button", { name: new RegExp(d.t[0].name) }).click();
  await expect(pop(page, new RegExp(d.t[0].name))).toContainText("From 1 Jul 2026"); await pop(page, new RegExp(d.t[0].name)).getByRole("button", { name: "Use J$170" }).click(); await note(page, "1 changed"); expect([way(d.ids[0]).next, state(d.keys[0])]).toEqual([170, "used"]);
  await prices(page).getByRole("button", { name: new RegExp(d.t[1].name) }).click(); await pop(page, new RegExp(d.t[1].name)).getByRole("button", { name: "Not now" }).click(); await note(page, "Put away"); expect(state(d.keys[1])).toBe("not_now");
  await main(page, "Use all 1").click(); const ask = pop(page, "Change 1 price?"); await expect(ask).toContainText("None are live now"); await ask.getByRole("button", { name: "Cancel" }).click(); expect(way(d.ids[2]).next).toBe(140);
  await main(page, "Use all 1").click(); await ask.getByRole("button", { name: "Use all" }).click(); await note(page, "1 changed"); expect([way(d.ids[2]).next, way(d.ids[1]).next]).toEqual([190, 140]); await expect(prices(page)).toHaveCount(0);
});
test("pick some", async ({ page, road }) => {
  const area = parish(), d = three(road, area); await at(page, area); await page.getByRole("button", { name: "Select" }).click(); await expect(main(page, "Use")).toBeDisabled();
  for (const i of [0, 2]) await prices(page).getByRole("checkbox", { name: new RegExp(d.t[i].name) }).click(); await main(page, "Use 2").click(); await note(page, "2 changed"); expect(d.ids.map((id) => way(id).next)).toEqual([170, 140, 190]);
  await page.getByRole("button", { name: "Select" }).click(); await prices(page).getByRole("checkbox").click(); await main(page, "Not now").click(); await note(page, "Put away"); expect(state(d.keys[1])).toBe("not_now");
});
test("a fare people see: said first, then live at once with where it came from", async ({ page, road }) => {
  const area = parish(), a = road.town(), b = road.town(), live = road.live(a, b, 140); put(area, { kind: "price", route: live.id, from: a, to: b, was: 140, amount: 170 }); await at(page, area); await expect(prices(page)).toContainText("Live now");
  await main(page, "Use all 1").click(); await expect(pop(page, "Change 1 price?")).toContainText("1 is live now. People see the new price at once."); await pop(page, "Change 1 price?").getByRole("button", { name: "Use all" }).click(); await note(page, "1 live now"); expect(way(live.id)).toMatchObject({ live: 170, source: "official" });
  await go(page, `&view=route&id=${live.id}`); if (isPhone(page)) await page.getByRole("button", { name: "History" }).click(); await expect(page.getByText("Transport Authority fare J$140 → J$170").filter({ visible: true }).last()).toBeVisible();
});
test.describe("staff who aren't the owner", () => {
  test.use({ storageState: STATE.support });
  test("their yes waits for the owner", async ({ page, road }) => {
    const area = parish(), a = road.town(), b = road.town(), live = road.live(a, b, 140); put(area, { kind: "price", route: live.id, from: a, to: b, was: 140, amount: 170 }); await at(page, area);
    await main(page, "Use all 1").click(); await expect(pop(page, "Change 1 price?")).toContainText("The owner still has to publish it"); await pop(page, "Change 1 price?").getByRole("button", { name: "Use all" }).click(); await note(page, "1 for the owner to publish"); expect(way(live.id)).toMatchObject({ live: 140, next: 170 });
  });
});
test("someone else was faster", async ({ page, road }) => {
  const area = parish(), d = three(road, area); await at(page, area); await main(page, "Use all 3").click(); sql(`update places.ta_item set state = 'used' where key = ${lit(d.keys[0])}`); await pop(page, "Change 3 prices?").getByRole("button", { name: "Use all" }).click();
  await expect(pop(page, "Change 3 prices?")).toContainText("These changed. Look again"); expect(d.ids.map((id) => way(id).next)).toEqual([140, 140, 140]); await page.keyboard.press("Escape"); await expect(main(page, "Use all 2")).toBeVisible();
});
test("new routes: added to check, never the way back", async ({ page, road }) => {
  const area = parish(), a = road.town(), b = road.town(), c = road.town(); put(area, { kind: "new_route", from: a, to: b, amount: 190 }); put(area, { kind: "new_route", from: a, to: c, type: null, facts: { old: 290 } }); await at(page, area, "routes");
  await page.getByRole("list", { name: "New routes" }).getByRole("button", { name: new RegExp(c.name) }).click(); await expect(pop(page, new RegExp(c.name))).toContainText("Their older page says J$290. Not confirmed"); await page.keyboard.press("Escape");
  await main(page, "Add all 2").click(); await pop(page, "Add 2 new routes?").getByRole("button", { name: "Add all" }).click(); await note(page, "2 added");
  expect(sql(`select string_agg(w.way || w.state || coalesce(w.fare_next::integer::text, '-') || r.type_sure, ' ' order by r.type_sure, w.way) from places.route r join places.route_way w on w.route_id = r.id where r.town_a = ${lit(a.id)}`)).toBe("abto_check-false baunknown-false abto_check190true baunknown-true");
});
test("needs a look: use it, keep ours, open the route", async ({ page, road }) => {
  const area = parish(), d = three(road, area); sql(`delete from places.ta_item where area = ${lit(area)}`); put(area, { kind: "price", why: "odd", route: d.ids[0], from: d.t[0], to: d.hub, was: 140, amount: 210 }); const stand = put(area, { kind: "price", why: "stand", route: d.ids[1], from: d.t[1], to: d.hub, was: 180, amount: 170, facts: { stand: 180 } });
  const card = (i: number) => page.getByRole("list", { name: "Needs a look" }).getByRole("listitem").filter({ hasText: d.t[i].name });
  await at(page, area, "look"); await expect(card(0)).toContainText("J$140 to J$210 is a much bigger change than the others"); await card(0).getByRole("button", { name: "Use J$210" }).click(); await note(page, "1 changed"); expect(way(d.ids[0]).next).toBe(210);
  await expect(card(1)).toContainText("You were told J$180 at the stand. The Authority says J$170"); await card(1).getByRole("button", { name: "Keep J$180" }).click(); await note(page, "Put away"); expect(state(stand)).toBe("not_now");
  await at(page, area); await expect(page.getByText("Nothing matches")).toBeVisible();
});
test("a place: choose its town once", async ({ page, road }) => {
  const area = parish(), t = road.town(), key = put(area, { kind: "place", name: "Zed City", rows: 1, facts: { area: "zz", name: word(), maybe: [] } }); await at(page, area, "look"); await expect(page.getByText("Where is Zed City?")).toBeVisible(); await page.getByRole("button", { name: "Choose the town" }).click();
  const list = pop(page, "Where is Zed City?"); await list.getByRole("textbox").fill(t.name.slice(0, 6)); await list.getByRole("button", { name: new RegExp(`^${t.name}`) }).click(); await note(page, "Remembered"); expect([state(key), sql(`select spelling from geo.town_name where pcode = ${lit(t.id)}`)]).toEqual(["used", "Zed City"]);
});
test("a notice kept aside: use it, or throw it away", async ({ page }) => {
  for (const [button, said, after] of [["Use it anyway", "It counts from the next check", "read used"], ["Throw away", "Thrown away", "held not_now"]]) {
    const area = parish(), id = randomUUID(); sql(`insert into places.ta_source (id, what, path, title, state, why, mark, listed) values ('${id}', 'notice', '/media/zz-${id}.pdf', 'Zz notice', 'held', 'It has 9 rows. It had 20 before, so we changed nothing', 'm', false)`);
    try { put(area, { kind: "held", source: id, facts: { title: "Zz notice", why: "It has 9 rows. It had 20 before, so we changed nothing" } }); await at(page, area, "look"); await expect(page.getByText("It had 20 before")).toBeVisible(); await page.getByRole("button", { name: button }).click(); await note(page, said); expect(sql(`select s.state || ' ' || i.state from places.ta_source s join places.ta_item i on i.source_id = s.id where s.id = '${id}'`)).toBe(after); }
    finally { sql(`delete from places.ta_source where id = '${id}'`); }
  }
});
test("search, and all of a long list", async ({ page, road }) => {
  const area = parish(), hub = road.town(), t = road.town(), route = road.route(t, hub, { fare: 140 });
  sql(`insert into places.ta_item (key, kind, print, route_id, way, type, area, from_name, to_name, was, amount, start) select 'price|' || gen_random_uuid(), 'price', 'x', ${lit(route)}, 'ab', 'route_taxi', ${lit(area)}, 'Zzrow ' || lpad(n::text, 3, '0'), ${lit(hub.name)}, 140, 170, '2026-07-01' from generate_series(1, 130) n`);
  // The counts come after the list here: the rest must still load.
  await page.route(/\/admin\/ta(\?|$)/, async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.continue(); });
  await at(page, area); const rows = prices(page).getByRole("listitem"); await expect(rows).toHaveCount(50); for (let i = 0; i < 12 && (await rows.count()) < 130; i++) { await rows.last().scrollIntoViewIfNeeded(); await page.mouse.wheel(0, 3000); await page.waitForTimeout(250); }
  await expect(rows).toHaveCount(130); await expect(rows.last()).toContainText("Zzrow 130"); expect(new Set(await rows.allTextContents()).size).toBe(130); await expect(main(page, "Use all 130")).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0)); await page.getByRole("button", { name: "Search", exact: true }).click(); await page.getByRole("textbox", { name: "Search a town" }).fill("Zzrow 07"); await expect(rows).toHaveCount(10); await expect(main(page, "Use all 10")).toBeVisible(); await page.getByRole("button", { name: "Search", exact: true }).click(); await expect(rows).toHaveCount(130);
});
test("check now: the pages, then each notice, and what went wrong", async ({ page }) => {
  await home(page, {}); const sent: unknown[] = []; let n = 0; await page.route(/\/admin\/ta\/check/, async (r) => { sent.push(r.request().postDataJSON()); n += 1; await new Promise((ok) => setTimeout(ok, 500)); await r.fulfill(n < 4 ? { json: { outcome: "same", why: n === 3 ? "The website stopped half-way" : null, more: n < 3 } } : { status: 409, json: { error: "It was checked a moment ago" } }); });
  await go(page, "&view=authority"); const press = async () => { if (isPhone(page)) { await page.getByRole("button", { name: "About checks" }).click(); await pop(page, "About checks").getByRole("button", { name: "Check now" }).click(); } else await page.getByRole("button", { name: "Check now" }).click(); };
  await press(); await expect(page.getByRole("status").filter({ hasText: "Reading the notices" })).toBeVisible(); await note(page, "Checked"); await expect(page.getByRole("alert")).toHaveText("The website stopped half-way"); expect(sent).toEqual([{ more: false }, { more: true }, { more: true }]);
  await press(); await expect(page.getByRole("alert")).toHaveText("It was checked a moment ago");
});
test("the daily check, off and on", async ({ page }) => {
  let on = true; await page.route(/\/admin\/ta(\?|$)/, (r) => r.fulfill({ json: { ...HOME, on, notices: [{ id: "1", title: "Zz notice", day: "2026-07-01", state: "read", rows: 44, read_at: null }, { id: "2", title: "Zz no file", day: null, state: "no_file", rows: 0, read_at: null }] } })); await page.route(/\/admin\/ta\/setting/, (r) => { on = r.request().postDataJSON().on; return r.fulfill({ json: { ok: true } }); });
  await go(page, "&view=authority"); await page.getByRole("button", { name: "About checks" }).click(); const p = pop(page, "About checks"), flip = p.getByRole("switch", { name: /^Check every day/ }); await expect(p).toContainText("1 Jul 2026 · 44 prices"); await expect(p).toContainText("No file"); await healthy(page);
  await flip.click(); await expect(flip).toHaveAttribute("aria-checked", "false"); await page.keyboard.press("Escape"); await expect(page.locator(".pr-checked")).toContainText("The daily check is off");
});
test("the route page: their fare, and what you were told at the stand", async ({ page, road }) => {
  const a = road.town(), b = road.town(), id = road.route(a, b, { fare: 140, sure: true }); sql(`update places.route_way set official_fare = 170, official_start = '2026-07-01' where route_id = '${id}' and way = 'ab'`); await go(page, `&view=route&id=${id}`); const card = page.getByRole("region", { name: `${a.name} → ${b.name}` });
  await expect(card).toContainText("Transport Authority: J$170 from 1 Jul 2026"); await card.getByRole("button", { name: "Edit" }).click(); const p = pop(page, `${a.name} → ${b.name}`);
  await p.getByRole("textbox", { name: "Usual fare" }).fill("150"); await p.getByRole("button", { name: "Save", exact: true }).click(); await note(page, "Saved"); expect(way(id)).toMatchObject({ next: 150, stand: null });
  await card.getByRole("button", { name: "Edit" }).click(); await p.getByRole("button", { name: "I asked at the stand" }).click(); await healthy(page); await p.getByRole("button", { name: "Save", exact: true }).click(); await expect(card).toContainText("Asked at the stand: J$150"); expect(way(id)).toMatchObject({ next: 150, stand: 150 });
});
