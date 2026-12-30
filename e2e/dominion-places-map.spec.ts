import { expect, test, type Page } from "@playwright/test";
import { signInAs } from "./dominionTestcopySignIn";
import { TESTCOPY_SLOT } from "./testcopySlot";
import { fakeGoogle, pieces, plainTiles, realPublishing, resetMap } from "./dominionMapFixture";
import { contrast, healthy, isPhone, setDark, sql, wide } from "./placesChecks";

/** Dominion → Places and Maps → Map (map, list, checks) and the border editor. Run: see playwright.places.config.ts */
const param = (page: Page, key: string) => new URL(page.url()).searchParams.get(key);
const map = (page: Page) => page.getByRole("region", { name: "Map of Jamaica" });
const border = (page: Page) => page.getByRole("region", { name: "Border map" });
const panel = (page: Page, name: string) => page.getByRole("complementary", { name, exact: true });
const told = (page: Page, text: string | RegExp) => expect(page.locator(".pm-float")).toContainText(text);
const pop = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
const corners = async (page: Page) => Number(await border(page).getAttribute("data-corners"));
const live = (code: string) => sql(`select v.version from geo.boundaries b join geo.boundary_versions v on v.id=b.current_version_id where b.pcode='${code}'`);

async function open(page: Page, query = "", dark = false) {
  await setDark(page, dark);
  await plainTiles(page);
  await page.goto(`/?page=world-jamaica${query}`);
}
async function openMap(page: Page, query = "", dark = false) {
  await open(page, query, dark);
  await expect(page.locator(".pm-areabody")).toBeVisible({ timeout: 30_000 });
}
async function edit(page: Page, code: string, dark = false) {
  await open(page, `&edit=${code}`, dark);
  await expect(page.locator(".pm-version[aria-pressed=true], .pm-editornow h2").first()).toBeVisible({ timeout: 30_000 });
  await expect(border(page).locator("path.pm-line-live")).not.toHaveCount(0);
}
/** On a phone, versions and the two ways to make a shape sit one tap away. */
const more = async (page: Page) => { if (isPhone(page)) await page.getByRole("button", { name: /^Versions/ }).click(); };
async function draw(page: Page) {
  await more(page);
  await page.getByRole("button", { name: "Draw again" }).click();
  await expect(page.getByRole("complementary", { name: "Drawing" })).toBeVisible();
}
const search = async (page: Page, text: string) => {
  if (isPhone(page)) await page.locator(".pm-findbtn").click();
  await page.getByRole("textbox", { name: "Search the map" }).fill(text);
};

test.beforeAll(() => { if (process.env.PLACES_WRITES === "1") resetMap(); });

for (const dark of [false, true]) {
  test(`1. Map ${dark ? "dark" : "light"}: real counts, 14 parishes, drafts first, readable`, async ({ page }) => {
    await openMap(page, "", dark);
    await expect(map(page).locator("path.pm-area")).not.toHaveCount(0);
    const box = panel(page, "Jamaica");
    await expect(box.locator(".pm-minis")).toContainText("14parishes");
    await expect(box.locator(".pm-minis")).toContainText("15towns");
    await expect(box.locator(".pm-arearows li")).toHaveCount(14);
    await expect(box.locator(".pm-arearows li", { hasText: "Saint Andrew" })).toContainText("15 towns · 3 communities");
    await expect(page.getByRole("region", { name: "Latest border changes" }).getByRole("listitem").first()).toContainText("Half Way TreeDraft 2");
    await healthy(page);
    await contrast(page);
  });
  test(`2. One area ${dark ? "dark" : "light"}: facts, used by, children, readable`, async ({ page }) => {
    await openMap(page, "&area=JM0605", dark);
    const box = panel(page, "Half Way Tree");
    await expect(box).toContainText("Town in Saint Andrew");
    await expect(box).toContainText("Live 1");
    await expect(box).toContainText("Draft 2 waiting");
    await expect(box).toContainText("JM0605");
    await expect(box.getByRole("button", { name: /Eastwood Park|Hagley Park|Maxfield Park/ })).toHaveCount(3);
    await expect(map(page).locator(".pm-areapill")).toHaveText("Half Way Tree");
    await healthy(page);
    await contrast(page);
  });
  test(`3. List ${dark ? "dark" : "light"}: towns, chips, readable`, async ({ page }) => {
    await open(page, "&view=list", dark);
    await expect(page.locator(".pm-maplist .pm-chip-used").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("15 towns").first()).toBeVisible();
    await healthy(page);
    await contrast(page);
  });
  test(`4. Checks ${dark ? "dark" : "light"}: honest numbers, readable`, async ({ page }) => {
    await open(page, "&view=checks", dark);
    const cards = page.getByRole("group", { name: "Checks" });
    await expect(cards.getByRole("button")).toHaveCount(6, { timeout: 30_000 });
    await expect(cards.getByRole("button", { name: /Overlaps a neighbour/ })).toContainText(sql("select count(*) from geo.quality_issues_mv where issue='sibling_overlap'"));
    await expect(cards.getByRole("button", { name: /Broken shape/ })).toContainText("0");
    const wrong = Number(sql("select count(distinct pcode) from geo.quality_issues_mv where issue<>'same_name'"));
    await expect(page.locator(".pm-cleancard")).toContainText(`${wrong} areas to look at`);
    await healthy(page);
    await contrast(page);
  });
  test(`5. Border editor ${dark ? "dark" : "light"}: draft over live, checks, readable`, async ({ page }) => {
    await edit(page, "JM0605", dark);
    await expect(page.locator(".pm-nav")).toBeHidden();
    await expect(border(page).locator("path.pm-line-draft")).not.toHaveCount(0);
    await expect(page.getByRole("button", { name: "Publish" })).toBeEnabled();
    await healthy(page);
    await contrast(page);
    await draw(page);
    await expect(border(page).locator(".pm-corner").first()).toBeVisible();
    await healthy(page);
    await contrast(page);
  });
}

test("6. Picking: from the list, up the path, Back button, refresh keeps the place", async ({ page }) => {
  await openMap(page);
  await panel(page, "Jamaica").getByRole("button", { name: /Saint Andrew/ }).click();
  await expect(panel(page, "Saint Andrew")).toBeVisible();
  expect(param(page, "area")).toBe("JM06");
  await panel(page, "Saint Andrew").getByRole("button", { name: "Show all 15" }).click();
  await panel(page, "Saint Andrew").getByRole("button", { name: "Three Miles" }).click();
  await expect(panel(page, "Three Miles")).toBeVisible();
  await page.reload();
  await expect(panel(page, "Three Miles")).toBeVisible({ timeout: 30_000 });
  await panel(page, "Three Miles").getByRole("button", { name: "Saint Andrew" }).click();
  await expect(panel(page, "Saint Andrew")).toBeVisible();
  await page.goBack();
  await expect(panel(page, "Three Miles")).toBeVisible();
  await panel(page, "Three Miles").getByRole("button", { name: "Jamaica" }).click();
  await expect(panel(page, "Jamaica")).toBeVisible();
  expect(param(page, "area")).toBeNull();
});

test("7. Tapping the map picks the area under the finger", async ({ page }) => {
  await openMap(page);
  const shapes = map(page).locator("path.pm-area");
  await expect(shapes).toHaveCount(14);
  // The door Dominion opens with covers the map for a moment.
  await expect(page.locator(".dv-stage.is-opening")).toHaveCount(0);
  const box = (await map(page).locator(".pm-mapbox").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator(".pm-areapanel .pm-path")).toHaveText("Parish in Jamaica");
});

test("8. Search: match, Enter, nothing found, failing", async ({ page }) => {
  await openMap(page);
  await search(page, "half");
  await expect(page.getByRole("region", { name: "Search results" })).toContainText("Half Way TreeTown in Saint Andrew");
  await page.keyboard.press("Enter");
  await expect(panel(page, "Half Way Tree")).toBeVisible();
  await search(page, "zzzz");
  await expect(page.getByText("Nothing called “zzzz”")).toBeVisible();
  await page.route("**/geo/search**", (route) => route.fulfill({ status: 500, json: { error: "x" } }));
  await page.getByRole("textbox", { name: "Search the map" }).fill("port");
  await expect(page.getByText("Couldn't search. Try again.")).toBeVisible();
});

test("9. Layers: pins on, communities say zoom in, towns appear when closer", async ({ page }) => {
  await openMap(page);
  await page.getByRole("button", { name: "Layers", exact: true }).click();
  const box = isPhone(page) ? pop(page, "Layers") : page.getByRole("group", { name: "Layers" });
  const flip = (name: string) => box.getByRole(isPhone(page) ? "switch" : "checkbox", { name: new RegExp(`^${name}`) }).click();
  await flip("Pins");
  await expect(map(page).locator(".pm-smallpin")).toHaveCount(Number(sql("select count(*) from geo.places")));
  await flip("Communities");
  await expect(box.getByText("Zoom in more")).toBeVisible();
  await flip("Parishes");
  await expect(map(page).locator("path.pm-area")).toHaveCount(0);
  await flip("Parishes");
  if (isPhone(page)) await healthy(page, ".pm-pop");
  await box.getByRole("button", { name: /Close/ }).click();
  await page.goto("/?page=world-jamaica&area=JM06");
  await expect(panel(page, "Saint Andrew")).toBeVisible({ timeout: 30_000 });
  await expect(map(page).locator('path.pm-area[stroke-dasharray="5 5"]')).not.toHaveCount(0);
});

test("10. Satellite: shows the picture and follows the map; says so when it can't", async ({ page }) => {
  await openMap(page);
  const turnOn = async () => {
    if (isPhone(page)) await page.getByRole("button", { name: "Layers", exact: true }).click();
    await page.getByRole("button", { name: "Satellite" }).click();
  };
  await turnOn();
  await told(page, "Satellite isn't available right now");
  await page.addInitScript(fakeGoogle);
  await page.route("**/maps-config**", (route) => route.fulfill({ json: { apiKey: "fake", key: "fake", mapsApiKey: "fake" } }));
  await page.route("**/maps.googleapis.com/**", (route) => route.fulfill({ contentType: "text/javascript", body: "window.google && Object.keys(window).filter(k => /map.*(ready|init|callback)|__.*maps/i.test(k)).forEach(k => typeof window[k] === 'function' && window[k]());" }));
  await page.reload();
  await expect(page.locator(".pm-areabody")).toBeVisible({ timeout: 30_000 });
  await turnOn();
  await expect(page.locator(".pm-satellite[data-sat]")).toBeAttached();
  await expect(page.locator(".leaflet-tile-pane canvas")).toHaveCount(0);
  if (isPhone(page)) await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(() => page.evaluate(() => (window as never as { __sat: { last?: { zoom: number } } }).__sat.last?.zoom)).toBeGreaterThan(8);
  if (isPhone(page)) await page.getByRole("button", { name: "Layers", exact: true }).click();
  await page.getByRole("button", { name: "Map", exact: true }).last().click();
  await expect(page.locator(".pm-satellite")).toHaveCount(0);
  await expect(page.locator(".leaflet-tile-pane canvas").first()).toBeAttached();
});

test("11. List: level, search, parish, draft, sort, open, Back keeps the filters", async ({ page }) => {
  await open(page, "&view=list");
  await page.getByRole("group", { name: "Kind of area" }).getByRole("button", { name: /Communities/ }).click();
  await expect(page.getByText("3 communities").first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole("group", { name: "Kind of area" }).getByRole("button", { name: /Towns/ }).click();
  await page.getByRole("textbox", { name: "Search the list" }).fill("half");
  await expect(page.getByText("1 town", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Clear search" }).click();
  if (isPhone(page)) {
    await page.getByRole("button", { name: "Filters" }).click();
    await healthy(page, ".pm-pop");
  }
  await page.getByRole("combobox", { name: "Parish" }).selectOption({ label: "Hanover" });
  await expect(page.getByText("No towns match")).toBeAttached();
  await page.getByRole("combobox", { name: "Parish" }).selectOption({ label: "Saint Andrew" });
  await page.getByRole("button", { name: "Has a draft" }).click();
  if (isPhone(page)) { await page.getByRole("button", { name: "Show 1 town" }).click(); await expect(page.getByRole("button", { name: "Remove Has a draft" })).toBeVisible(); }
  const row = page.locator(isPhone(page) ? ".pm-placecards li" : ".pm-table tbody tr");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Draft 2");
  await row.getByRole("button").first().click();
  await expect(panel(page, "Half Way Tree")).toBeVisible();
  await page.goBack();
  await expect(row).toHaveCount(1);
  expect(param(page, "parish")).toBe("JM06");
  if (!isPhone(page)) {
    await page.getByRole("button", { name: "Has a draft" }).click();
    await page.getByRole("columnheader", { name: "Size" }).getByRole("button").click();
    await expect(page.getByRole("columnheader", { name: "Size" })).toHaveAttribute("aria-sort", "ascending");
    await expect(row.first()).toContainText("May Pen");
  }
});

test("12. Checks: pick one, open the area in the editor, Back returns", async ({ page }) => {
  await open(page, "&view=checks");
  await page.getByRole("button", { name: /Outside its parent/ }).click({ timeout: 30_000 });
  const list = page.getByRole("region", { name: "Outside its parent" });
  await list.getByRole("button", { name: /^Open / }).first().click();
  await expect(page.locator(".pm-editor")).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(list).toBeVisible();
  await page.getByRole("button", { name: /Broken shape/ }).click();
  await expect(page.getByText("Nothing to fix")).toBeVisible();
});

test("13. Checks: all clean, and shared names open the list", async ({ page }) => {
  await page.route("**/geo/quality", (route) => route.fulfill({ json: { issues: [] } }));
  await page.route("**/geo/boundaries?**", async (route) => {
    const answer = await route.fetch(); const body = await answer.json();
    for (const area of body.boundaries || body.rows || []) if (["JM0604", "JM0610"].includes(area.pcode)) { area.name = "Retreat"; area.same_name_count = 2; }
    await route.fulfill({ response: answer, json: body });
  });
  await open(page, "&view=checks");
  await expect(page.locator(".pm-cleancard")).toContainText("Borders are clean", { timeout: 30_000 });
  await expect(page.locator(".pm-cleancard")).toContainText("100%");
  await expect(page.getByRole("region", { name: "Shared name" })).toContainText("2 times in Saint Andrew");
  await page.getByRole("button", { name: "Open Retreat" }).click();
  await expect(page.getByText("2 towns").first()).toBeVisible();
});

test("14. Loading and failing: every view says so and Try again works", async ({ page }) => {
  let fail = true;
  await page.route("**/geo/**", (route) => (fail ? route.fulfill({ status: 500, json: { error: "x" } }) : route.fallback()));
  const again = async (title: string) => { await expect(page.getByText(title)).toBeVisible({ timeout: 30_000 }); await healthy(page); fail = false; await page.getByRole("button", { name: "Try again" }).first().click(); await expect(page.getByText(title)).toHaveCount(0); fail = true; };
  await open(page, "&view=checks"); await again("Couldn't load the map");
  await open(page, "&edit=JM0605"); await again("Couldn't load this border");
  await open(page); await again("Couldn't load the map");
});

test("15. An area that isn't there says so", async ({ page }) => {
  await open(page, "&area=NOPE");
  await expect(page.getByText("Couldn't open this area")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Show Jamaica" }).click();
  await expect(panel(page, "Jamaica")).toBeVisible();
});

test("16. Old map addresses open the new page", async ({ page }) => {
  await plainTiles(page);
  await page.goto("/?page=world-towns&area=JM0605");
  await expect(page.locator(".pm-editor")).toBeVisible({ timeout: 30_000 });
  await page.goto("/?page=world-communities");
  await expect(page.getByText("3 communities").first()).toBeVisible({ timeout: 30_000 });
  await page.goto("/?page=world-quality");
  await expect(page.locator(".pm-mapchecks")).toBeVisible({ timeout: 30_000 });
});

test("17. Editor: switch versions and Live, Draft, Both", async ({ page }) => {
  await edit(page, "JM0605");
  const lines = border(page);
  await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Live" }).click();
  await expect(lines.locator("path.pm-line-draft")).toHaveCount(0);
  await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Draft" }).click();
  await expect(lines.locator("path.pm-line-live")).toHaveCount(0);
  await more(page);
  await page.getByRole("button", { name: /^Live 1/ }).click();
  await expect(page.getByRole("button", { name: "Publish" })).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Show" })).toHaveCount(0);
});

test("18. Drawing: move, add, delete, undo, start over, leave asks first", async ({ page }) => {
  await edit(page, "JM0602");
  await draw(page);
  await page.waitForTimeout(500);
  const first = await corners(page);
  expect(first).toBeGreaterThan(3);
  const undo = page.getByRole("button", { name: "Undo" });
  await expect(undo).toBeDisabled();
  await border(page).locator(".pm-corner-add").first().click();
  expect(await corners(page)).toBe(first + 1);
  await page.getByRole("button", { name: "Delete corner" }).click();
  expect(await corners(page)).toBe(first);
  // Move a corner that nothing covers.
  const spot = await border(page).locator(".pm-corner:not(.pm-corner-add)").evaluateAll((all) => { for (const e of all) { const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; if (document.elementFromPoint(x, y)?.closest(".leaflet-marker-icon")?.contains(e)) return { x, y }; } return null; });
  await page.mouse.move(spot!.x, spot!.y); await page.mouse.down(); await page.mouse.move(spot!.x + 20, spot!.y + 12, { steps: 5 }); await page.mouse.up();
  expect(await corners(page)).toBe(first);
  await expect(border(page).locator(".pm-corner-on")).toHaveCount(1);
  for (let i = 0; i < 3; i++) await undo.click();
  await expect(undo).toBeDisabled();
  expect(await corners(page)).toBe(first);
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.getByText("Tap the map to add corners")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save draft" })).toBeDisabled();
  const box = (await border(page).boundingBox())!;
  for (const [x, y] of [[0.35, 0.35], [0.6, 0.35], [0.5, 0.55]]) await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
  expect(await corners(page)).toBe(3);
  await expect(page.getByRole("button", { name: "Save draft" })).toBeEnabled();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(pop(page, "Leave without saving?")).toBeVisible();
  await healthy(page, ".pm-pop");
  await pop(page, "Leave without saving?").getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await pop(page, "Leave without saving?").getByRole("button", { name: "Leave" }).click();
  await expect(page.getByRole("complementary", { name: "Border" })).toBeVisible();
});

test("19. Uploading a wrong file says why", async ({ page }) => {
  await edit(page, "JM0605");
  const put = (text: string) => page.getByLabel("Shape file").setInputFiles({ name: "x.geojson", mimeType: "application/json", buffer: Buffer.from(text) });
  await put("hello");
  await expect(page.getByRole("alert")).toHaveText("That isn't a map file");
  await put('{"type":"FeatureCollection","features":[{},{}]}');
  await expect(page.getByRole("alert")).toHaveText("This file has 2 areas. Use Map files for more than one.");
  await put('{"type":"Feature","geometry":{"type":"Point","coordinates":[0,0]}}');
  await expect(page.getByRole("alert")).toHaveText("This file has no area shape.");
});

test("20. Copy the area code, and full screen", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openMap(page, "&area=JM0605");
  await page.getByRole("button", { name: "Copy area code" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("JM0605");
  if (!wide(page)) return;
  await page.getByRole("button", { name: "Full screen" }).click();
  await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
});

test("21. @writes An area with two pieces keeps both when it is drawn again", async ({ page }) => {
  resetMap();
  await edit(page, "JM0603");
  await draw(page);
  await expect(page.getByText("This area has 2 pieces")).toBeVisible();
  await page.waitForTimeout(500);
  await border(page).locator(".pm-corner-add").first().click();
  await page.getByRole("button", { name: "Save draft" }).click();
  await told(page, "Saved as a draft");
  expect(pieces("JM0603", 2)).toBe("2");
  expect(live("JM0603")).toBe("1");
  // Discard asks inside the app.
  await more(page);
  await page.getByRole("button", { name: "Discard draft 2" }).click();
  await pop(page, "Discard draft 2?").getByRole("button", { name: "Discard" }).click();
  await told(page, "Draft discarded");
  await expect(page.getByRole("button", { name: "Publish" })).toHaveCount(0);
});

test("22. @writes Upload a shape: saved as a draft; a shape with no size and a failed save say so", async ({ page }) => {
  resetMap();
  await edit(page, "JM0602");
  const put = (ring: number[][]) => page.getByLabel("Shape file").setInputFiles({ name: "cross.geojson", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ type: "Polygon", coordinates: [ring] })) });
  await put([[-76.80, 17.98], [-76.77, 18.01], [-76.80, 17.98], [-76.80, 17.98]]);
  await expect(page.getByRole("alert")).toHaveText("That shape doesn't work. Check that its lines don't cross.");
  await page.route("**/versions", (route) => (route.request().method() === "POST" ? route.fulfill({ status: 500, json: { error: "x", message: "Server is busy" } }) : route.fallback()));
  const good = [[-76.80, 17.98], [-76.77, 17.98], [-76.77, 18.01], [-76.80, 18.01], [-76.80, 17.98]];
  await put(good);
  await expect(page.getByRole("alert")).toHaveText("Server is busy");
  await page.unroute("**/versions");
  await put(good);
  await told(page, "Saved as a draft");
  await expect(page.getByText(/Uploaded file/).first()).toBeVisible();
});

test("23. @writes Publish: what changes, ticks and name needed, failure stays open, then live everywhere", async ({ page }) => {
  resetMap();
  await realPublishing(page);
  await edit(page, "JM0605");
  await page.getByRole("button", { name: "Publish" }).click();
  const box = pop(page, "Publish Half Way Tree?");
  await expect(box.getByRole("region", { name: "What changes" })).toContainText("Places that move", { timeout: 40_000 });
  await healthy(page, ".pm-pop");
  await contrast(page);
  const go = box.getByRole("button", { name: "Publish", exact: true });
  await expect(go).toBeDisabled();
  await box.getByRole("textbox", { name: /Type Half Way Tree/ }).fill("half way tree");
  await expect(go).toBeDisabled();
  await box.getByRole("checkbox", { name: "Overlaps Cross Roads by 1.6%" }).check();
  await page.route("**/publish", (route) => route.fulfill({ status: 409, json: { error: "publish_in_progress", message: "Someone else is publishing. Try again in a minute." } }));
  await go.click();
  await expect(box.getByRole("alert")).toContainText("Someone else is publishing");
  await page.unroute("**/publish");
  await go.click();
  await told(page, "Half Way Tree is live");
  expect(live("JM0605")).toBe("2");
  await expect(page.getByRole("button", { name: "Publish" })).toHaveCount(0);
  // The old one can come back.
  await more(page);
  await page.getByRole("button", { name: /^Old 1/ }).click();
  await expect(page.getByRole("button", { name: "Use this border again" })).toBeEnabled();
  resetMap();
});

test("24. @writes Publishing a parish says how many places move, by name", async ({ page }) => {
  resetMap();
  sql("insert into geo.boundary_versions (pcode, version, geom, geom_display, area_sqkm, source, status, notes) select pcode, 2, g, g, 1, 'manual', 'draft', 'e2e' from (select pcode, st_multi(st_buffer(geom, -0.03)) g from geo.boundary_versions where pcode = 'JM08' and version = 1) d");
  const moving = JSON.parse(sql("select geo.preview_places_moving('JM08', (select id from geo.boundary_versions where pcode='JM08' and version=2))")) as { count: number; sample: string[] };
  expect(moving.count).toBeGreaterThan(0);
  await realPublishing(page);
  await edit(page, "JM08");
  await page.getByRole("button", { name: "Publish" }).click();
  const row = pop(page, "Publish Saint Catherine?").locator(".pm-whatchanges li", { hasText: "Places that move" });
  await expect(row.locator("b")).toHaveText(String(moving.count), { timeout: 40_000 });
  await expect(row).toContainText(moving.sample[0]);
  resetMap();
});

test("25. @writes View-only people see everything and can change nothing", async ({ browser, baseURL }) => {
  const state = `test-results/.dominion-testcopy-analyst-${TESTCOPY_SLOT}.json`;
  const role = (name: string) => sql(`update platform.user_roles set role_id = (select id from platform.roles where name = '${name}') where scope_type = 'global' and user_id = (select id from auth.users where email = 'testdominion-analyst@local.test')`);
  try {
    role("platform_support");
    await signInAs("dominionAnalyst", baseURL!, state);
    const page = await (await browser.newContext({ baseURL, storageState: state, viewport: test.info().project.use.viewport })).newPage();
    await openMap(page, "&area=JM0605");
    await expect(page.getByText("View only").first()).toBeVisible();
    await page.getByRole("button", { name: "See border" }).click();
    await expect(page.locator(".pm-editor")).toContainText("Draft 2", { timeout: 30_000 });
    for (const name of ["Publish", "Draw again", "Upload a shape", "Discard draft 2"]) await expect(page.getByRole("button", { name })).toHaveCount(0);
    await page.goto("/?page=world-places");
    await expect(page.locator(".pm-pinlist li").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: "Add a pin" })).toHaveCount(0);
    await page.locator(".pm-pinlist button").first().click();
    await expect(page.getByRole("dialog")).toContainText("View only");
    await expect(page.getByRole("dialog").getByRole("button", { name: "Save" })).toHaveCount(0);
    await page.goto("/?page=world-imports");
    await expect(page.locator(".pm-files .pm-row").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: "Choose file" })).toHaveCount(0);
  } finally { role("platform_analyst"); }
});

test("26. Draw again waits until the draft on screen has loaded", async ({ page }) => {
  const draft = sql("select id from geo.boundary_versions where pcode='JM0605' and version=2");
  let let_go = () => {};
  const held = new Promise<void>((done) => { let_go = done; });
  await page.route(`**/versions/${draft}/shape`, async (route) => { await held; await route.fallback(); });
  await edit(page, "JM0605");
  await more(page);
  await expect(page.getByRole("button", { name: "Draw again" })).toBeDisabled();
  let_go();
  await expect(page.getByRole("button", { name: "Draw again" })).toBeEnabled();
  await page.getByRole("button", { name: "Draw again" }).click();
  await expect.poll(() => corners(page)).toBeGreaterThan(3);
});
