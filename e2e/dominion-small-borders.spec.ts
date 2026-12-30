import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { plainTiles } from "./dominionMapFixture";
import { resetSmall, round, route, shape, VIEWER, world, type World } from "./dominionSmallFixture";
import { contrast, healthy, isPhone, setDark, sql } from "./placesChecks";
import { testcopyUrl } from "./testcopySlot";

/** Borders of small communities: the 21 scenarios of docs/plans/small-community-borders.md. Run: see playwright.small-borders.config.ts */
let w: World;
test.beforeEach(async ({ context }, info) => {
  w = world(info.project.name); resetSmall(w);
  // The server allows 120 reads a minute from one address. Three browsers here share one, so each test gets its own, as separate people would.
  const from = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  await context.route("**/functions/v1/platform-catalog/**", (r) => r.continue({ headers: { ...r.request().headers(), "cf-connecting-ip": from, "x-forwarded-for": from } }));
});

const border = (page: Page) => page.getByRole("region", { name: "Border map" });
const map = (page: Page) => page.getByRole("region", { name: "Map of Jamaica" });
const panel = (page: Page, name: string) => page.getByRole("complementary", { name, exact: true });
const pop = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
const btn = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const told = (page: Page, text: string | RegExp) => expect(page.locator(".pm-float")).toContainText(text);
const corners = async (page: Page) => Number(await border(page).getAttribute("data-corners"));
const states = (code: string) => sql(`select string_agg(version || ' ' || status, ', ' order by version) from geo.small_border where pcode = '${code}'`);
const more = async (page: Page) => { if (isPhone(page)) await btn(page, /^Versions/).click(); };
const shot = (page: Page, name: string, info: TestInfo) => page.screenshot({ path: `test-results/small-look/${name}-${info.project.name}.png` });
const look = async (page: Page, name: string, info: TestInfo, scope?: string) => { await healthy(page, scope); await contrast(page); await shot(page, name, info); };
async function open(page: Page, query = "", dark = false) { await setDark(page, dark); await plainTiles(page); await page.goto(`/?page=world-jamaica${query}`); }
async function edit(page: Page, code: string, dark = false) { await open(page, `&edit=${code}`, dark); await expect(page.locator(".pm-editorside")).toContainText(/No border yet|Live|Draft|Removed|Old/, { timeout: 30_000 }); }
const put = (page: Page, geo: unknown, name = "shape.geojson") => page.getByLabel("Shape file").setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(typeof geo === "string" ? geo : JSON.stringify(geo)) });
/** Taps corners on the map, as shares of the part a person can see. */
async function tap(page: Page, spots: number[][]) {
  const box = (await border(page).boundingBox())!;
  for (const [x, y] of spots) await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
}
const SQUARE = [[0.35, 0.35], [0.6, 0.35], [0.6, 0.6], [0.35, 0.6]];
async function seed(code: string, geo: unknown, live = false) { return sql(live ? `select geo.publish_small_border('${code}', geo.save_small_border('${code}', '${JSON.stringify(geo)}', null, null), true, null)` : `select geo.save_small_border('${code}', '${JSON.stringify(geo)}', null, null)`); }
/** What Roam Plug draws on the route: a circle, or a border with corners. */
async function plug(page: Page) {
  const other = await page.context().browser()!.newContext({ viewport: { width: 393, height: 852 } }), app = await other.newPage();
  try {
    await app.route(/tile|basemaps|cartocdn/, (r) => (r.request().resourceType() === "image" ? r.fulfill({ contentType: "image/gif", body: Buffer.from("R0lGODlhAQABAIAAAN/s6wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==", "base64") }) : r.fallback()));
    await app.goto(`${testcopyUrl("plug")}/#/routes/${route(w)}.ab`);
    const line = app.getByRole("img", { name: `Map of ${w.magil.name}` }).locator("path");
    await expect(line).toHaveCount(1, { timeout: 30_000 });
    return /a/i.test((await line.getAttribute("d"))!) ? "circle" : "border";
  } finally { await other.close(); }
}

for (const dark of [false, true]) {
  const at = dark ? "-dark" : "";
  test(`1-3. Find it by name, or in Sydenham's list; no border yet: its circle and Draw the border${at}`, async ({ page }, info) => {
    await open(page, "", dark);
    await expect(page.locator(".pm-areabody")).toBeVisible({ timeout: 30_000 });
    if (isPhone(page)) await page.locator(".pm-findbtn").click();
    await page.getByRole("textbox", { name: "Search the map" }).fill(w.magil.name);
    const hit = page.getByRole("region", { name: "Search results" }).getByRole("button", { name: `${w.magil.name} Small community in ${w.parentName}` });
    await expect(hit).toHaveCount(1); await shot(page, `search${at}`, info); await hit.click();
    const box = panel(page, w.magil.name);
    await expect(box).toContainText(`Small community in ${w.parentName}`); await expect(box).toContainText("No border yet"); await expect(box).not.toContainText("Used by"); await expect(box).not.toContainText("Size");
    await expect(map(page).locator("path.pm-line-circle")).toHaveCount(1); await expect(btn(page, "Draw the border")).toHaveCount(1);
    await look(page, `none${at}`, info);
    // Its parent lists the five; the one beside it has none, and no empty heading.
    await open(page, `&area=${w.parent}`, dark);
    const parent = panel(page, w.parentName);
    await expect(parent.getByRole("heading", { name: "Small communities" })).toBeVisible({ timeout: 30_000 }); await expect(parent.locator(".pm-arearows li, .pm-kids li").or(parent.getByRole("button", { name: /Palms|Park|Meadows|Homestead|Far Edge/ })).first()).toBeVisible();
    await look(page, `parent${at}`, info);
    await parent.getByRole("button", { name: w.horizon.name }).click(); await expect(panel(page, w.horizon.name)).toContainText("Live 1"); await expect(map(page).locator("path.pm-line-circle")).toHaveCount(0); await expect(map(page).locator("path.pm-line-picked")).toHaveCount(1);
    await open(page, `&area=${w.beside}`, dark); await expect(panel(page, w.besideName)).toContainText("Live 1", { timeout: 30_000 }); await expect(panel(page, w.besideName)).not.toContainText("Small communities");
  });
  test(`4. Editor: draws at once, saves a draft, and it is still there after leaving${at}`, async ({ page }, info) => {
    await edit(page, w.magil.code, dark);
    await expect(border(page).locator("path.pm-line-circle")).toHaveCount(1); await expect(btn(page, "Draw the border")).toHaveCount(1); await expect(btn(page, "Upload a shape")).toBeVisible();
    await look(page, `editor-none${at}`, info);
    await open(page, `&area=${w.magil.code}`, dark); await btn(page, "Draw the border").click();
    await expect(panel(page, "Drawing")).toBeVisible({ timeout: 30_000 }); await expect(page.getByText("Tap the map to add corners")).toBeVisible(); await expect(page.getByRole("group", { name: "Detail" })).toHaveCount(0);
    await page.waitForTimeout(500); await tap(page, SQUARE); expect(await corners(page)).toBe(4); await look(page, `drawing${at}`, info);
    await btn(page, "Save draft").click(); await told(page, "Saved as a draft"); await expect(page.locator(".pm-editorside")).toContainText("New border"); await look(page, `draft${at}`, info);
    expect(states(w.magil.code)).toBe("1 draft");
    await btn(page, "Back").click(); await expect(panel(page, w.magil.name)).toContainText("Draft 1 waiting"); await expect(btn(page, "Edit border")).toBeVisible();
    await edit(page, w.magil.code, dark); await expect(border(page).locator("path.pm-line-draft")).toHaveCount(1); await expect(btn(page, "Publish")).toBeEnabled();
  });
  test(`7 and 10. Outside its area, over a neighbour, away from its spot: all three warned, saved anyway, ticked to publish${at}`, async ({ page }, info) => {
    await edit(page, w.magil.code, dark);
    await put(page, shape(w.horizon.lng - 0.001, 17.987, w.horizon.lng + 0.003, 17.999)); await told(page, "Saved as a draft");
    const side = page.locator(".pm-editorside"); await expect(side).toContainText(`Outside ${w.parentName}`); await expect(side).toContainText(`Overlaps ${w.horizon.name}`); await expect(side).toContainText("m away from its spot on the map"); await look(page, `warnings${at}`, info);
    await btn(page, "Publish").click(); const box = pop(page, `Publish ${w.magil.name}?`), go = box.getByRole("button", { name: "Publish", exact: true });
    await expect(box).toContainText("Roam Plug shows this border instead of the circle"); await expect(box.getByRole("textbox")).toHaveCount(0); await expect(box).not.toContainText("What changes"); await expect(box.getByRole("checkbox")).toHaveCount(3);
    await expect(go).toBeDisabled(); await look(page, `publish${at}`, info, ".pm-pop");
    for (const c of await box.getByRole("checkbox").all()) { await expect(go).toBeDisabled(); await c.check(); }
    await go.click(); await told(page, `Roam Plug shows the border of ${w.magil.name}`); expect(states(w.magil.code)).toBe("1 published");
  });
  test(`11. The list: fourth card, No border yet, Has a draft${at}`, async ({ page }, info) => {
    await open(page, `&view=list&level=4&q=${encodeURIComponent(w.magil.name)}`, dark);
    const list = page.locator(".pm-maplist"); await expect(list.getByText(w.magil.name, { exact: true }).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("group", { name: "Kind of area" }).getByRole("button", { name: /Small communities/ })).toContainText(sql("select count(*) from geo.boundaries where admin_level = 4 and status = 'active'"));
    await expect(page.getByRole("group", { name: "Kind of area" }).getByRole("button", { name: /Communities/ })).toContainText(sql("select count(*) from geo.boundaries where admin_level = 3 and status = 'active'"));
    await page.goto("/?page=world-jamaica&view=list&level=4&none=1"); await expect(list.getByText(w.magil.name, { exact: true }).first()).toBeVisible({ timeout: 30_000 }); await expect(list.getByText(w.horizon.name, { exact: true })).toHaveCount(0); await look(page, `list${at}`, info);
    await page.goto("/?page=world-jamaica&view=list&level=4&draft=1"); await expect(list.getByText(w.homestead.name, { exact: true }).first()).toBeVisible({ timeout: 30_000 }); await expect(list.getByText(w.magil.name, { exact: true })).toHaveCount(0);
    await seed(w.magil.code, round(w.magil), true);
    await page.goto("/?page=world-jamaica&view=list&level=4&none=1"); await expect(list.getByText(w.meadows.name, { exact: true }).first()).toBeVisible({ timeout: 30_000 }); await expect(list.getByText(w.magil.name, { exact: true })).toHaveCount(0);
  });
  test(`15. Remove asks first and keeps the border; use it again brings the same shape back${at}`, async ({ page }, info) => {
    await edit(page, w.horizon.code, dark); const before = sql(`select geo.town_border('${w.horizon.code}')`);
    await look(page, `live${at}`, info); await btn(page, "Remove border").click(); const ask = pop(page, `Remove the border of ${w.horizon.name}?`); await look(page, `remove${at}`, info, ".pm-pop");
    await ask.getByRole("button", { name: "Cancel" }).click(); expect(states(w.horizon.code)).toBe("1 published");
    await btn(page, "Remove border").click(); await ask.getByRole("button", { name: "Remove" }).click(); await told(page, "Border removed"); expect(states(w.horizon.code)).toBe("1 removed"); expect(sql(`select geo.town_border('${w.horizon.code}')`)).toBe("");
    await expect(page.locator(".pm-editorside")).toContainText("Removed 1"); await expect(border(page).locator("path.pm-line-circle")).toHaveCount(1); await look(page, `removed${at}`, info);
    await btn(page, "Use this border again").click(); await pop(page, `Publish ${w.horizon.name}?`).getByRole("button", { name: "Publish", exact: true }).click(); await told(page, "Roam Plug shows the border"); expect(sql(`select geo.town_border('${w.horizon.code}')`)).toBe(before);
  });
}

test("5. Discarding a draft asks first, then No border yet", async ({ page }) => {
  await edit(page, w.homestead.code); await more(page); await btn(page, "Discard draft 1").click(); const ask = pop(page, "Discard draft 1?"); await expect(ask).toContainText("Roam Plug keeps showing the circle"); await healthy(page, ".pm-pop");
  await ask.getByRole("button", { name: "Cancel" }).click(); expect(states(w.homestead.code)).toBe("1 draft");
  await btn(page, "Discard draft 1").click(); await ask.getByRole("button", { name: "Discard" }).click(); await told(page, "Draft discarded"); expect(states(w.homestead.code)).toBe("1 discarded");
  await edit(page, w.homestead.code); await expect(page.locator(".pm-editorside")).toContainText("No border yet"); await expect(btn(page, "Draw the border")).toBeEnabled();
});

test("6. Too few corners can't be saved; lines that cross are stopped and the drawing stays", async ({ page }) => {
  await edit(page, w.magil.code); await btn(page, "Draw the border").click(); await page.waitForTimeout(400);
  await tap(page, SQUARE.slice(0, 2)); await expect(btn(page, "Save draft")).toBeDisabled(); await tap(page, [SQUARE[3], SQUARE[2]]);
  await btn(page, "Save draft").click(); await expect(page.getByRole("alert")).toHaveText("That shape doesn't work. Check that its lines don't cross."); expect(await corners(page)).toBe(4); expect(states(w.magil.code)).toBe("");
});

test("8. Uploading: wrong file, empty, two areas, no area, another country, then a good one", async ({ page }) => {
  await edit(page, w.magil.code); const says = (text: string) => expect(page.getByRole("alert")).toHaveText(text);
  await put(page, "hello"); await says("That isn't a map file"); await put(page, ""); await says("That isn't a map file");
  await put(page, { type: "FeatureCollection", features: [] }); await says("This file has no area shape.");
  await put(page, { type: "FeatureCollection", features: [{ type: "Feature", geometry: round(w.magil) }, { type: "Feature", geometry: round(w.horizon) }] }); await expect(page.getByRole("alert")).toContainText("This file has 2 areas");
  await put(page, { type: "Point", coordinates: [0, 0] }); await says("This file has no area shape."); await put(page, shape(-3, 51, -2.9, 51.1)); await says("That shape isn't in Jamaica."); expect(states(w.magil.code)).toBe("");
  await put(page, { type: "FeatureCollection", features: [{ type: "Feature", geometry: round(w.magil) }] }); await told(page, "Saved as a draft"); expect(states(w.magil.code)).toBe("1 draft"); await more(page); await expect(page.getByText(/Uploaded file/).first()).toBeVisible();
});

test("9. Map files: a small community is left out in plain words, the other area still saves", async ({ page }) => {
  await plainTiles(page); await page.goto("/?page=world-imports"); const name = `e2e-small-${w.n}.geojson`;
  const feature = (code: string, geometry: unknown) => ({ type: "Feature", properties: { pcode: code }, geometry });
  await page.locator('input[type="file"]').setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ type: "FeatureCollection", features: [feature(w.magil.code, round(w.magil)), feature(w.parent, shape(w.lng(-77), 17.974, w.lng(-76.975), 17.9949))] })) });
  await expect(page.getByText("Small communities are left out. Open each one on the map to add its border.").first()).toBeVisible({ timeout: 30_000 }); await healthy(page);
  await expect(page.getByText("Add it on the map").first()).toBeVisible();
  // Even if a file with one gets through to saving, only the other area is saved.
  const run = sql(`select id from geo.import_runs where file_name = '${name}' order by created_at desc limit 1`);
  expect(JSON.parse(sql(`begin; update geo.import_runs set counts = counts || '{"broken": 0, "unknown": 0}' where id = '${run}'; select geo.save_import_drafts('${run}', null); rollback`).split("\n").find((l) => l.startsWith("["))!).map((r: { pcode: string }) => r.pcode)).toEqual([w.parent]);
  expect(sql(`select count(*) from geo.boundary_versions where pcode like 'JM08P%'`)).toBe("0"); expect(states(w.magil.code)).toBe("");
});

test("12, 13, 14. Publish, see it in Roam Plug, bring the old one back, remove it: Roam Plug follows each time", async ({ page }) => {
  test.setTimeout(150_000);
  expect(await plug(page)).toBe("circle"); await seed(w.magil.code, round(w.magil)); expect(await plug(page)).toBe("circle");
  await edit(page, w.magil.code); await btn(page, "Publish").click();
  // Two quick taps publish once.
  await pop(page, /^Publish/).getByRole("button", { name: "Publish", exact: true }).dblclick(); await told(page, "Roam Plug shows the border"); expect(sql(`select count(*) from geo.small_border_log where pcode = '${w.magil.code}'`)).toBe("1");
  expect(await plug(page)).toBe("border"); const first = sql(`select geo.town_border('${w.magil.code}')`);
  await put(page, round(w.magil, 0.003)); await told(page, "Saved as a draft"); await btn(page, "Publish").click(); await expect(pop(page, /^Publish/)).toContainText("instead of the live one"); await pop(page, /^Publish/).getByRole("button", { name: "Publish", exact: true }).click(); await expect(pop(page, /^Publish/)).toHaveCount(0); expect(states(w.magil.code)).toBe("1 retired, 2 published");
  await more(page); await btn(page, /^Old 1/).click(); await btn(page, "Use this border again").click(); await pop(page, /^Publish/).getByRole("button", { name: "Publish", exact: true }).click(); await expect(pop(page, /^Publish/)).toHaveCount(0); await expect.poll(() => states(w.magil.code)).toBe("1 published, 2 retired"); expect(sql(`select geo.town_border('${w.magil.code}')`)).toBe(first);
  expect(await plug(page)).toBe("border"); await btn(page, "Remove border").click(); await pop(page, /^Remove/).getByRole("button", { name: "Remove" }).click(); await told(page, "Border removed"); expect(await plug(page)).toBe("circle");
});

/** Everything a small border must never change. The rows the Map files check makes for itself are left out. */
const everything = () => sql(`select md5(concat_ws('|', (select string_agg(md5(b::text), '' order by pcode) from geo.boundaries b), (select string_agg(md5(v::text), '' order by id) from geo.boundary_versions v), (select string_agg(md5(r::text), '' order by id) from geo.import_runs r where file_name not like 'e2e-small-%'), (select string_agg(md5(l::text), '' order by id) from geo.publish_log l),
  (select string_agg(id || coalesce(pcode, ''), '' order by id) from places.place), (select string_agg(id || coalesce(pcode, ''), '' order by id) from geo.places), (select string_agg(md5(x::text), '' order by route_id, way) from places.route_way x), (select string_agg(md5(p::text), '' order by id) from delivery.service_parishes p), (select string_agg(md5(z::text), '' order by id) from delivery.service_zone_polygons z), (select count(*) from delivery.coverage_cells), (select string_agg(md5(m::text), '' order by id) from delivery.merchants m), (geo.map_summary())::text, (select count(*) from geo.quality_issues_mv)))`);
test("16. Publishing and removing change nothing else, and Home counts communities only", async ({ page }) => {
  const before = everything(); await seed(w.magil.code, round(w.magil)); await edit(page, w.magil.code); await btn(page, "Publish").click(); await pop(page, /^Publish/).getByRole("button", { name: "Publish", exact: true }).click(); await told(page, "Roam Plug shows the border");
  expect(everything()).toBe(before); await btn(page, "Remove border").click(); await pop(page, /^Remove/).getByRole("button", { name: "Remove" }).click(); await told(page, "Border removed"); expect(everything()).toBe(before);
  const [parishes, towns, communities] = sql("select string_agg(n::text, ' ' order by admin_level) from (select admin_level, count(*) n from geo.boundaries where admin_level between 1 and 3 group by 1) x").split(" ");
  await page.goto("/?page=world-maps"); const answer = JSON.parse(sql("select places.places_overview() -> 'map' -> 'areas'")); expect([answer.parish, answer.town, answer.community].map(String)).toEqual([parishes, towns, communities]);
});

test("17. A community whose spot is outside its parent opens and can be drawn", async ({ page }, info) => {
  await open(page, `&area=${w.edge.code}`); await expect(map(page).locator("path.pm-line-circle")).toHaveCount(1, { timeout: 30_000 }); await btn(page, "Draw the border").click(); await expect(panel(page, "Drawing")).toBeVisible({ timeout: 30_000 }); await page.waitForTimeout(500);
  await tap(page, SQUARE); await btn(page, "Save draft").click(); await told(page, "Saved as a draft"); await expect(page.locator(".pm-editorside")).toContainText(`Outside ${w.parentName}`); await shot(page, "edge", info);
});

test("18. Loading, server error, offline and signed out: says so, the drawing stays, and it can be saved after", async ({ page, context }) => {
  await page.route(`**/geo/boundaries/${w.magil.code}/versions`, (r) => (r.request().method() === "GET" ? r.fulfill({ status: 500, json: { error: "x" } }) : r.fallback())); await open(page, `&edit=${w.magil.code}`);
  await expect(page.getByText("Couldn't load this border")).toBeVisible({ timeout: 30_000 }); await page.unroute(`**/geo/boundaries/${w.magil.code}/versions`); await btn(page, "Try again").click(); await btn(page, "Draw the border").click(); await page.waitForTimeout(400); await tap(page, SQUARE);
  await context.setOffline(true); await btn(page, "Save draft").click(); await expect(page.getByRole("alert").first()).toBeVisible(); expect(await corners(page)).toBe(4); await context.setOffline(false);
  await page.route("**/versions", (r) => (r.request().method() === "POST" ? r.fulfill({ status: 401, json: { error: "unauthorized", message: "Sign in again" } }) : r.fallback())); await btn(page, "Save draft").click(); await expect(page.getByRole("alert").first()).toContainText("Sign in again"); expect(await corners(page)).toBe(4);
  await page.unroute("**/versions"); await btn(page, "Save draft").click(); await told(page, "Saved as a draft"); expect(states(w.magil.code)).toBe("1 draft");
  // Somebody else removed it a moment ago.
  await edit(page, w.horizon.code); sql(`select geo.remove_small_border('${w.horizon.code}', (geo.small_live('${w.horizon.code}') ->> 'id')::uuid, null)`); await btn(page, "Remove border").click(); await pop(page, /^Remove/).getByRole("button", { name: "Remove" }).click(); await expect(pop(page, /^Remove/).getByRole("alert")).toContainText("isn't live any more");
  await pop(page, /^Remove/).getByRole("button", { name: "Cancel" }).click(); await expect(page.locator(".pm-editorside")).toContainText("Removed 1"); await expect(btn(page, "Remove border")).toHaveCount(0);
  // Leaving with the browser's Back and opening it again doesn't start a drawing by itself.
  await open(page, `&area=${w.meadows.code}`); await btn(page, "Draw the border").click(); await expect(panel(page, "Drawing")).toBeVisible(); await page.goBack(); await expect(panel(page, w.meadows.name)).toBeVisible();
  await page.evaluate((code) => { const url = new URL(location.href); url.searchParams.set("edit", code); history.pushState(history.state, "", url); window.dispatchEvent(new PopStateEvent("popstate", { state: history.state })); }, w.meadows.code); await expect(panel(page, "Border")).toContainText("No border yet");
});

test("12 and 21. View-only people see it all, get no buttons, and the server refuses them", async ({ browser, baseURL }, info) => {
  const context = await browser.newContext({ baseURL, storageState: VIEWER, viewport: info.project.use.viewport }), page = await context.newPage(); let auth = "", base = "";
  page.on("request", (r) => { if (/\/geo\/boundaries\//.test(r.url()) && r.headers().authorization) { auth = r.headers().authorization; base = r.url().split("/geo/")[0]; } });
  await open(page, `&area=${w.magil.code}`); await expect(panel(page, w.magil.name)).toContainText("No border yet", { timeout: 30_000 }); await expect(page.getByText("View only").first()).toBeVisible(); await expect(btn(page, /Draw the border|Edit border|See border/)).toHaveCount(0);
  for (const p of [w.horizon, w.homestead]) { await edit(page, p.code); for (const name of [/Publish/, /Remove/, /Draw (the|again)/, /Upload/, /Discard/]) await expect(btn(page, name)).toHaveCount(0); }
  const live = sql(`select geo.small_live('${w.horizon.code}') ->> 'id'`), draft = sql(`select id from geo.small_border where pcode = '${w.homestead.code}'`), before = states(w.horizon.code) + states(w.homestead.code);
  for (const [path, body] of [[`${w.magil.code}/versions`, { geojson: round(w.magil) }], [`${w.homestead.code}/versions/${draft}/publish`, { accepted: true }], [`${w.homestead.code}/versions/${draft}/discard`, {}], [`${w.horizon.code}/versions/${live}/remove`, {}]] as const) expect((await (path.endsWith("/discard") ? context.request.delete(`${base}/geo/boundaries/${path.replace("/discard", "")}`, { headers: { Authorization: auth } }) : context.request.post(`${base}/geo/boundaries/${path}`, { headers: { Authorization: auth }, data: body }))).status(), path).toBe(403);
  expect(states(w.horizon.code) + states(w.homestead.code)).toBe(before); expect(states(w.magil.code)).toBe(""); await context.close();
});
