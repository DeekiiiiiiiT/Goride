import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { contrast, expect, go, healthy, json, lit, main, plug, pop, setDark, shot, sql, test, word, type Town } from "./roadHelpers";

/** Dominion → Routes → Taxi stands: the transport centre first, then the stands inside it (docs/plans/plug-transport-centres.md). The numbers are the plan's scenarios. */
const h1 = (page: Page) => page.locator(".pr-head h1");
const centres = (page: Page) => page.getByRole("list", { name: "Transport centres" });
const mine = (page: Page) => page.getByRole("list", { name: "Stands on this phone" });
const kept = (page: Page) => page.getByRole("list", { name: "Saved stands" });
const next = (page: Page) => main(page, "Next").click();
const tap = (page: Page, x = 150, y = 160) => page.locator(".pr-pin .pm-mapbox").click({ position: { x, y } });
const park = (name: string) => sql(`select coalesce(attributes ->> 'park', '-') from places.place where name = ${lit(name)}`);
const at = (page: Page, t: Town) => page.route(/^https:\/\/photon\.komoot\.io\//, (r) => r.fulfill({ json: { features: [{ geometry: { coordinates: [t.lng, t.lat] }, properties: { countrycode: "JM", name: "Zz Found Terminus", street: "Zz Road", city: "Zz", county: "Saint Catherine" } }] } }));

/** The pop-up filled in: found by search, its town, its name. */
async function fill(page: Page, t: Town, name: string) {
  const box = pop(page, "New transport centre"); await at(page, t);
  await box.getByRole("combobox", { name: "Search a place" }).fill("zz found terminus"); await box.getByRole("button", { name: "Find", exact: true }).click();
  await expect(box.locator(".pm-mappin")).toHaveCount(1);
  await box.getByRole("button", { name: /^Town/ }).click(); const list = pop(page, "Town"); await list.getByRole("textbox", { name: "Search a town" }).fill(t.name); await list.getByRole("button", { name: new RegExp(`^${t.name}`) }).click();
  await box.getByLabel("Name", { exact: true }).fill(name); return box;
}
async function centre(page: Page, t: Town, name: string) {
  await main(page, "New transport centre").click(); const box = await fill(page, t, name); await box.getByRole("button", { name: "Save", exact: true }).click(); await expect(h1(page)).toHaveText(name);
}
async function goes(page: Page, name: string, fare: string) {
  await page.getByRole("button", { name: "Add a place" }).click(); const list = pop(page, "Where do they go?"); await list.getByRole("textbox", { name: "Search a place" }).fill(name); await list.getByRole("button", { name: new RegExp(`^${name}`) }).first().click();
  const one = pop(page, name), kind = one.getByRole("button", { name: "Route taxi" }); if (await kind.count()) await kind.click(); await one.getByRole("textbox", { name: "Usual fare" }).fill(fare); await one.getByRole("button", { name: "Add", exact: true }).click(); await expect(one).toHaveCount(0);
}
/** A centre already in Dominion, and a stand in it when it is named. */
function ready(t: Town, name: string, stand?: string) {
  const key = randomUUID(), id = `e2eroad-${key}`, sid = `e2eroad-${randomUUID()}`;
  sql(`insert into places.place (id, place_type, name, lat, lng, country, status, pin_state) values (${lit(id)}, 'transport_centre', ${lit(name)}, ${t.lat}, ${t.lng}, 'JM', 'verified', 'confirmed'); insert into places.centre (place_id, key, town) values (${lit(id)}, '${key}', ${lit(t.id)});
    ${stand ? `insert into places.place (id, place_type, name, lat, lng, country, status, pin_state) values (${lit(sid)}, 'taxi_stand', ${lit(stand)}, ${t.lat + 0.001}, ${t.lng}, 'JM', 'verified', 'confirmed'); insert into places.stand_centre values (${lit(sid)}, ${lit(id)});` : ""}`);
  return { key, id, sid };
}
/** The centres go before their towns do. */
test.beforeEach(({ road }) => { const done = road.done.bind(road); road.done = () => { const ids = json<string[]>(`select coalesce(jsonb_agg(pcode), '[]'::jsonb) from geo.boundaries where pcode in (${road.ids().map(lit).join(",") || "''"})`); if (ids.length) sql(`delete from places.place where id in (select stand_id from places.stand_centre s join places.centre c on c.place_id = s.centre_id where c.town in (${ids.map(lit).join(",")})); delete from places.place where id in (select place_id from places.centre where town in (${ids.map(lit).join(",")}));`); done(); }; });

test("1. The centre, then a stand inside it, then where it goes: saved in that order", async ({ page, road }, info) => {
  const a = road.town(), b = road.town(), c = road.town(), name = `Zz${word()} Terminus`; road.route(b, a, { fare: 150, sure: false });
  await go(page); await main(page, "Taxi stands").click(); await expect(h1(page)).toHaveText("Taxi stands"); await main(page, "New transport centre").click();
  const box = await fill(page, a, name); await shot(page, "centre-new", info); await box.getByRole("button", { name: "Save", exact: true }).click();
  await expect(h1(page)).toHaveText(name); await expect(page.locator(".pr-head")).toContainText(a.name); await expect(page.getByText("No taxi stands yet")).toBeVisible(); await shot(page, "centre-empty", info);
  await main(page, "Add a taxi stand").click();
  // The town is the centre's: not asked again, and the phone's location is never used by itself.
  await expect(h1(page)).toHaveText("Where it is"); await expect(page.locator(".pr-in")).toHaveText(`In ${name}`); await expect(page.getByRole("button", { name: /^Town it leaves from/ })).toHaveCount(0); await expect(page.getByText("Tap the map where the taxis wait")).toBeVisible();
  await tap(page); await expect(page.getByText("Pin placed by hand")).toBeVisible(); await shot(page, "centre-step1", info); await next(page);
  await expect(h1(page)).toHaveText("Where they go"); await page.getByRole("button", { name: "Add a place" }).click(); await expect(pop(page, "Where do they go?").getByRole("list", { name: "Routes from here" })).toContainText(b.name); await pop(page, "Where do they go?").getByRole("button", { name: "Close" }).click();
  await goes(page, b.name, "170"); await goes(page, c.name, "200"); await shot(page, "centre-step2", info); await next(page);
  await expect(h1(page)).toHaveText("The stand"); const stand = `${b.name} taxis`, other = `${c.name} taxis`; await expect(page.getByRole("list", { name: "Stands to save" }).getByRole("listitem")).toHaveText([stand, other]); await page.getByLabel("How to find it").fill("By the gate"); await shot(page, "centre-step3", info); await main(page, "Save 2 stands").click();
  await expect(h1(page)).toHaveText(name); await expect(mine(page).getByText("Saved", { exact: true })).toHaveCount(2, { timeout: 25_000 }); await shot(page, "centre-full", info);
  expect([park(stand), park(other)]).toEqual([name, name]); expect(sql(`select count(*) from places.route where town_a = '${a.id}' or town_b = '${a.id}'`)).toBe("2"); expect(sql("select count(*) from places.route_way w join places.route r on r.id = w.route_id where w.state = 'published' and '" + a.id + "' in (r.town_a, r.town_b)")).toBe("0");
  const id = sql(`select id from places.place where name = ${lit(stand)}`); expect(JSON.stringify(await plug(`/v1/place-page/${id}`))).toContain(name);
  await page.getByRole("button", { name: "Back", exact: true }).click(); await expect(centres(page).getByRole("button", { name: new RegExp(name) })).toContainText(`${a.name} · 2 stands`); await shot(page, "centre-list", info);
});

test("2. What's missing is said; the found name is offered; the same name in the same town is the one already there", async ({ page, road }) => {
  const a = road.town(), name = `Zz${word()} Terminus`; ready(a, name, `Zz${word()} Inside`); await go(page, "&view=pin"); await main(page, "New transport centre").click(); const box = pop(page, "New transport centre"), save = box.getByRole("button", { name: "Save", exact: true });
  await save.click(); await expect(box.getByRole("alert")).toHaveText("Put the pin on the map"); await box.locator(".pm-mapbox").click({ position: { x: 100, y: 100 } }); await save.click(); await expect(box.getByRole("alert")).toHaveText("Choose the town");
  await fill(page, a, ""); await save.click(); await expect(box.getByRole("alert")).toHaveText("Give it a name");
  await box.getByRole("button", { name: "Clear search" }).click(); await box.getByRole("combobox").fill("zz found terminus"); await box.getByRole("button", { name: "Find", exact: true }).click(); await expect(box.getByLabel("Name", { exact: true })).toHaveValue(/Zz Found Terminus/);
  await box.getByLabel("Name", { exact: true }).fill(name.toLowerCase()); await save.click(); await expect(page.getByText("That one was already here")).toBeVisible(); await expect(h1(page)).toHaveText(name); await expect(kept(page)).toContainText("Inside");
  expect(sql(`select count(*) from places.centre where town = '${a.id}'`)).toBe("1");
});

test("3. The bin on the list: asks, then the unfinished stand is gone, in a centre and on the roadside", async ({ page, road }, info) => {
  const a = road.town(), name = `Zz${word()} Terminus`; ready(a, name); await page.context().clearPermissions(); await go(page, "&view=pin");
  for (let n = 0; n < 2; n++) { await main(page, "Roadside stand").click(); await expect(h1(page)).toHaveText("Where it is"); await page.getByRole("button", { name: "Back", exact: true }).click(); await expect(h1(page)).toHaveText("Taxi stands"); }
  await expect(mine(page).getByText("Not finished")).toHaveCount(2); await shot(page, "centre-bins", info); const bin = mine(page).getByRole("button", { name: "Delete this stand" }); const size = (await bin.first().boundingBox())!; expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(44);
  await bin.first().click(); await pop(page, "Delete this stand?").getByRole("button", { name: "Cancel" }).click(); await expect(bin).toHaveCount(2); await expect(h1(page)).toHaveText("Taxi stands");
  await bin.first().click(); await pop(page, "Delete this stand?").getByRole("button", { name: "Delete" }).click(); await expect(bin).toHaveCount(1); await bin.click(); await pop(page, "Delete this stand?").getByRole("button", { name: "Delete" }).click(); await expect(mine(page)).toHaveCount(0);
  await centres(page).getByRole("button", { name: new RegExp(name) }).click(); await main(page, "Add a taxi stand").click(); await tap(page); await page.getByRole("button", { name: "Back", exact: true }).click(); await expect(h1(page)).toHaveText(name); await bin.click(); await pop(page, "Delete this stand?").getByRole("button", { name: "Delete" }).click(); await expect(page.getByText("No taxi stands yet")).toBeVisible();
  await page.reload(); await expect(page.getByText("No taxi stands yet")).toBeVisible({ timeout: 30_000 });
});

test("4. Change a centre: its stands follow the new name, its town stays; a taken name is refused", async ({ page, road }) => {
  const a = road.town(), name = `Zz${word()} Old`, other = `Zz${word()} Other`, stand = `Zz${word()} Stand`, now = `Zz${word()} New`, { key } = ready(a, name, stand); ready(a, other);
  await go(page, `&view=centre&id=${key}`); await expect(page.getByRole("button", { name: "Delete this transport centre" })).toHaveCount(0); await page.getByRole("button", { name: "Change this transport centre" }).click(); const box = pop(page, "Change transport centre");
  await expect(box.getByRole("button", { name: /^Town/ })).toBeDisabled(); await box.getByLabel("Name", { exact: true }).fill(other); await box.getByRole("button", { name: "Save", exact: true }).click(); await expect(box.getByRole("alert")).toHaveText("There is already a transport centre with that name in this town");
  await box.getByLabel("Name", { exact: true }).fill(now); await box.getByRole("button", { name: "Save", exact: true }).click(); await expect(h1(page)).toHaveText(now); expect(sql(`select attributes ->> 'park' from places.place where name = ${lit(stand)}`)).toBe(now);
});

test("5. An empty centre is deleted after a question", async ({ page, road }) => {
  const a = road.town(), name = `Zz${word()} Empty`, { key, id } = ready(a, name); await go(page, `&view=centre&id=${key}`); await page.getByRole("button", { name: "Delete this transport centre" }).click(); await pop(page, `Delete ${name}?`).getByRole("button", { name: "Cancel" }).click(); await expect(h1(page)).toHaveText(name);
  await page.getByRole("button", { name: "Delete this transport centre" }).click(); await pop(page, `Delete ${name}?`).getByRole("button", { name: "Delete" }).click(); await expect(h1(page)).toHaveText("Taxi stands"); await expect(page.getByText(name)).toHaveCount(0);
  expect(sql(`select count(*) from places.public_place where id = ${lit(id)}`)).toBe("0"); sql(`delete from places.place where id = ${lit(id)}`);
});

test("6. No signal: the centre and its stand are kept, and both send themselves, once", async ({ page, road }) => {
  const a = road.town(), b = road.town(), name = `Zz${word()} Offline`, stand = `Zz${word()} Kept`; await go(page, "&view=pin"); await expect(page.getByRole("button", { name: "Send now" })).toHaveCount(0); await page.waitForLoadState("networkidle"); await page.context().setOffline(true);
  await centre(page, a, name); await expect(page.getByText("1 waiting for signal. Keep Dominion open")).toBeVisible(); await main(page, "Add a taxi stand").click(); await tap(page); await next(page); await goes(page, b.name, "120"); await next(page); await page.getByLabel("Name", { exact: true }).fill(stand); await main(page, "Save stand").click();
  await expect(mine(page)).toContainText("Waiting to send"); await page.getByRole("button", { name: "Back", exact: true }).click(); await expect(centres(page).getByRole("button", { name: new RegExp(name) })).toContainText("Waiting to send"); expect(sql(`select count(*) from places.place where name in (${lit(name)}, ${lit(stand)})`)).toBe("0");
  await page.context().setOffline(false); await expect.poll(() => park(stand), { timeout: 40_000 }).toBe(name); await expect(centres(page).getByRole("button", { name: new RegExp(name) })).toContainText("1 stand", { timeout: 20_000 }); await expect(centres(page).getByText("Waiting to send")).toHaveCount(0); expect(sql(`select count(*) from places.place where name in (${lit(name)}, ${lit(stand)})`)).toBe("2");
});

test("7. A saved stand is put in a centre, taken out, and can't go where its routes don't leave from", async ({ page, road }) => {
  const a = road.town(), b = road.town(), name = `Zz${word()} Centre`, far = `Zz${word()} Far`; ready(a, name); ready(b, far); const { stand } = road.live(a, b, 150); await go(page, `&view=stand&stand=${stand.id}`);
  const row = page.getByRole("button", { name: /^Transport centre/ }), pick = async (n: string) => { await row.click(); await pop(page, "Transport centre").getByRole("button", { name: new RegExp(`^${n}`) }).click(); await main(page, "Save").click(); };
  await expect(row).toContainText("None. On the roadside"); await pick(far); await expect(page.getByText("This stand's routes leave from another town than that transport centre")).toBeVisible(); await pick(name); await expect(page.getByText("Saved", { exact: true })).toBeVisible(); expect(park(stand.name)).toBe(name);
  await expect(row).toContainText(name); await pick("None"); await expect.poll(() => park(stand.name)).toBe("-");
});

test("8. Nearby stands show on the map, Google opens at this one, and a wrong address says so", async ({ page, road }) => {
  const a = road.town(), name = `Zz${word()} Terminus`, { key } = ready(a, name, `Zz${word()} First`); await go(page, `&view=centre&id=${key}`); await expect(page.locator(".pm-mappin")).toHaveCount(2); await main(page, "Add a taxi stand").click();
  const query = async () => new URL((await page.locator("a.pm-mapgoogle").getAttribute("href"))!).searchParams.get("query")!.split(",").map(Number);
  await expect(page.locator(".pm-mappin-other")).toHaveCount(1); let [lat] = await query(); expect(lat).toBeCloseTo(a.lat, 5); await tap(page); await expect(page.locator(".pm-mappin")).toHaveCount(2); [lat] = await query(); expect(lat).not.toBeCloseTo(a.lat, 5);
  await page.context().grantPermissions(["geolocation"]); await page.context().setGeolocation({ latitude: a.lat + 0.002, longitude: a.lng + 0.002, accuracy: 6 }); await page.getByRole("button", { name: "I'm at the stand" }).click(); await expect(page.getByText("Good to 6 m")).toBeVisible(); expect((await query())[0]).toBeCloseTo(a.lat + 0.002, 5);
  const m = (await page.locator(".pm-map").boundingBox())!; await expect.poll(async () => { const p = (await page.locator(".pm-mappin:not(.pm-mappin-other)").boundingBox())!; return Math.hypot(p.x + p.width / 2 - m.x - m.width / 2, p.y + p.height / 2 - m.y - m.height / 2) < 4; }).toBe(true);
  await go(page, `&view=centre&id=${randomUUID()}`); await expect(page.getByText("That transport centre isn't here")).toBeVisible(); await page.getByRole("button", { name: "All transport centres" }).click(); await expect(h1(page)).toHaveText("Taxi stands");
});

test("9. The server says no, or can't be reached for the list: said, and nothing is lost", async ({ page, road }) => {
  const a = road.town(), name = `Zz${word()} Refused`; let broken = true; await page.route("**/admin/centres", (r) => (broken ? r.fulfill({ status: 500, json: { error: "Couldn't save the transport centre" } }) : r.continue())); await go(page, "&view=pin"); await main(page, "New transport centre").click(); const box = await fill(page, a, name);
  await box.getByRole("button", { name: "Save", exact: true }).click(); await expect(box.getByRole("alert")).toHaveText("Couldn't save the transport centre"); await expect(box.getByLabel("Name", { exact: true })).toHaveValue(name); broken = false; await box.getByRole("button", { name: "Save", exact: true }).click(); await expect(h1(page)).toHaveText(name);
});

for (const dark of [false, true]) test(`10. look: every page fits, ${dark ? "dark" : "light"}`, async ({ page, road }, info) => {
  const a = road.town(), b = road.town(), name = `Zz${word()} Terminus`, { key } = ready(a, name, `Zz${word()} Stand with quite a long name`); road.route(a, b, { fare: 150 }); await setDark(page, dark); const see = async (n: string, box?: string) => { await healthy(page, box); await contrast(page); await shot(page, `${dark ? "dark-" : ""}look-${n}`, info); };
  await go(page, "&view=pin"); await expect(centres(page)).toContainText(name); await see("list"); await main(page, "New transport centre").click(); await see("new", ".pm-pop"); await pop(page, "New transport centre").getByRole("button", { name: "Cancel" }).click();
  await go(page, `&view=centre&id=${key}`); await expect(kept(page)).toBeVisible(); await see("page"); await main(page, "Add a taxi stand").click(); await tap(page); await see("where"); await next(page); await see("goes"); await next(page); await see("stand"); await page.goBack(); await page.goBack(); await page.goBack(); await expect(h1(page)).toHaveText(name); await expect(mine(page)).toContainText("Not finished"); await see("unfinished");
});

test("11. From the route: the centre made there, the name filled in, and the next route's stand on the same spot kept apart", async ({ page, road }, info) => {
  const a = road.town(), b = road.town(), c = road.town(), name = `Zz${word()} Terminus`, first = road.route(b, a, { fare: 180 }), second = road.route(c, a, { fare: 200 }), box = pop(page, "New stand"), save = box.getByRole("button", { name: "Save stand" });
  const start = async (id: string) => { await go(page, `&view=route&id=${id}`); await page.getByRole("button", { name: "It goes this way" }).click(); await page.getByRole("button", { name: "Choose a stand" }).last().click(); await page.getByRole("button", { name: "New stand" }).click(); };
  await start(first); await expect(box.getByLabel("Name", { exact: true })).toHaveValue(`${b.name} taxis`); await save.click(); await expect(box.getByRole("alert")).toHaveText("Choose the transport centre");
  await box.getByRole("button", { name: /^Transport centre/ }).click(); await pop(page, "Transport centre").getByRole("button", { name: "New transport centre" }).click(); const made = pop(page, "New transport centre"); await expect(made.getByRole("button", { name: /^Town/ })).toContainText(a.name); await expect(made.getByRole("button", { name: /^Town/ })).toBeDisabled(); await at(page, a);
  await made.getByRole("combobox", { name: "Search a place" }).fill("zz found terminus"); await made.getByRole("button", { name: "Find", exact: true }).click(); await expect(made.getByLabel("Name", { exact: true })).toHaveValue(/Zz Found/); await made.getByLabel("Name", { exact: true }).fill(name); await made.getByRole("button", { name: "Save", exact: true }).click();
  await expect(box.getByRole("button", { name: /^Transport centre/ })).toContainText(name); await save.click(); await expect(box.getByRole("alert")).toHaveText("Tap the map where the taxis wait"); await box.locator(".pm-mapbox").click({ position: { x: 150, y: 110 } }); await healthy(page, ".pm-pop"); await shot(page, "route-stand", info);
  // The first try to put it in its centre fails: trying again doesn't make a second stand.
  let broken = true; await page.route("**/admin/stands/*/centre", (r) => (broken ? r.fulfill({ status: 500, json: { error: "Couldn't move the stand" } }) : r.continue())); await save.click(); await expect(box.getByRole("alert")).toHaveText("Couldn't move the stand"); broken = false; await save.click(); await expect(box).toHaveCount(0);
  await expect(page.getByRole("button", { name: new RegExp(`^${b.name} taxis`) })).toBeVisible(); expect(park(`${b.name} taxis`)).toBe(name); await page.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click(); await expect(page.getByRole("dialog")).toHaveCount(0);
  await start(second); await expect(box.getByLabel("Name", { exact: true })).toHaveValue(`${c.name} taxis`); await box.getByRole("button", { name: /^Transport centre/ }).click(); await pop(page, "Transport centre").getByRole("button", { name: new RegExp(`^${name}`) }).click(); await box.getByRole("button", { name: "Same spot as another stand" }).click(); await pop(page, "Same spot as").getByRole("button", { name: `${b.name} taxis` }).click(); await save.click(); await expect(box).toHaveCount(0);
  await page.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click(); await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(sql(`select count(distinct (lat, lng)) || ' ' || count(*) from places.place where name in (${lit(`${b.name} taxis`)}, ${lit(`${c.name} taxis`)})`)).toBe("1 2"); expect(sql(`select count(*) from places.route_stand where route_id in ('${first}', '${second}')`)).toBe("2");
});

test("12. The name follows the place until somebody types one", async ({ page, road }) => {
  const a = road.town(), b = road.town(), c = road.town(), { key } = ready(a, `Zz${word()} Terminus`), box = page.getByLabel("Name", { exact: true }), back = page.getByRole("button", { name: "Back", exact: true }), list = page.getByRole("list", { name: "Stands to save" }).getByRole("listitem");
  await go(page, `&view=centre&id=${key}`); await main(page, "Add a taxi stand").click(); await tap(page); await next(page); await goes(page, b.name, "120"); await next(page); await expect(box).toHaveValue(`${b.name} taxis`);
  await back.click(); await page.getByRole("list", { name: "Places" }).getByRole("button").click(); await pop(page, b.name).getByRole("button", { name: "Remove" }).click(); await goes(page, c.name, "120"); await next(page); await expect(box).toHaveValue(`${c.name} taxis`);
  await box.fill("Zz By The Gate"); await back.click(); await goes(page, b.name, "120"); await next(page); await expect(list).toHaveText(["Zz By The Gate", `${b.name} taxis`]);
});

test("13. From the route with no signal: the new centre waits on the phone, and the stand isn't saved into one that isn't there", async ({ page, road }) => {
  const a = road.town(), b = road.town(), id = road.route(b, a, { fare: 180 }), box = pop(page, "New stand"), made = pop(page, "New transport centre");
  await go(page, `&view=route&id=${id}`); await page.getByRole("button", { name: "It goes this way" }).click(); await page.getByRole("button", { name: "Choose a stand" }).last().click(); await page.getByRole("button", { name: "New stand" }).click();
  await box.getByRole("button", { name: /^Transport centre/ }).click(); await pop(page, "Transport centre").getByRole("button", { name: "New transport centre" }).click(); await at(page, a);
  await page.route("**/admin/centres", (r) => r.abort()); await made.locator(".pm-mapbox").click({ position: { x: 150, y: 110 } }); await made.getByLabel("Name", { exact: true }).fill(`Zz${word()} Terminus`); await made.getByRole("button", { name: "Save", exact: true }).click(); await expect(made).toHaveCount(0);
  await box.locator(".pm-mapbox").click({ position: { x: 150, y: 110 } }); await box.getByRole("button", { name: "Save stand" }).click(); await expect(box.getByRole("alert")).toHaveText("Choose the transport centre"); expect(sql(`select count(*) from places.place where name = ${lit(`${b.name} taxis`)}`)).toBe("0");
});
