import { expect, test, type Page } from "@playwright/test";
import { plainTiles, realPublishing, resetMap } from "./dominionMapFixture";
import { contrast, healthy, isPhone, setDark, sql } from "./placesChecks";

/** Dominion → Places and Maps → Pins and Map files. Run: see playwright.places.config.ts */
const told = (page: Page, text: string | RegExp) => expect(page.locator(".pm-float")).toContainText(text);
const param = (page: Page, key: string) => new URL(page.url()).searchParams.get(key);
const pins = (page: Page) => page.locator(".pm-pinlist li");
const pin = (name: string) => sql(`select id from geo.places where name='${name}'`);
const form = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
async function open(page: Page, query = "", dark = false) {
  await setDark(page, dark);
  await plainTiles(page);
  await page.goto(`/?page=world-places${query}`);
  await expect(page.locator(".pm-pins .pm-pinlist, .pm-pins .pm-empty").first()).toBeVisible({ timeout: 30_000 });
}
async function files(page: Page, query = "", dark = false) {
  await setDark(page, dark);
  await page.goto(`/?page=world-imports${query}`);
  await expect(page.getByRole("heading", { name: query ? /./ : "Past files" }).first()).toBeVisible({ timeout: 30_000 });
}
const square = (x: number, y: number) => ({ type: "Polygon", coordinates: [[[x, y], [x + 0.02, y], [x + 0.02, y + 0.02], [x, y + 0.02], [x, y]]] });
const area = (pcode: string, name: string, geometry: object, key = "pcode") => ({ type: "Feature", properties: { [key]: pcode, name }, geometry });
const put = (page: Page, name: string, features: object[] | string) => page.getByLabel("Map file", { exact: true }).setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(typeof features === "string" ? features : JSON.stringify({ type: "FeatureCollection", features })) });

test.beforeAll(() => { if (process.env.PLACES_WRITES === "1") resetMap(); });

for (const dark of [false, true]) {
  test(`1. Pins ${dark ? "dark" : "light"}: list, map, areas in words, readable`, async ({ page }) => {
    await open(page, "", dark);
    await expect(pins(page)).toHaveCount(Number(sql("select count(*) from geo.places")));
    await expect(pins(page).filter({ hasText: "Three Miles" })).toContainText("Three Miles, Saint AndrewRetired");
    await expect(page.locator(".pm-tappin")).toHaveCount(await pins(page).count());
    await healthy(page);
    await contrast(page);
  });
  test(`2. Edit pin ${dark ? "dark" : "light"}: everything filled in, readable`, async ({ page }) => {
    await open(page, `&pin=${pin("Spanish Town")}`, dark);
    const box = form(page, "Edit pin");
    await expect(box.getByRole("textbox", { name: "Name" })).toHaveValue("Spanish Town");
    await expect(box.getByRole("button", { name: "Town centre" })).toHaveAttribute("aria-pressed", "true");
    await expect(box.getByRole("button", { name: "Save" })).toBeDisabled();
    await healthy(page, ".pm-pop");
    await contrast(page);
  });
  test(`3. Map files ${dark ? "dark" : "light"}: upload card and past files, readable`, async ({ page }) => {
    await files(page, "", dark);
    await expect(page.getByRole("region", { name: "Past files" }).getByRole("button", { name: /tc-towns-saint-ann/ })).toContainText("All matched");
    await healthy(page);
    await contrast(page);
    await page.getByRole("button", { name: /tc-towns-saint-ann/ }).click();
    await expect(page.getByRole("dialog")).toContainText("Good11");
    await expect(page.getByRole("dialog")).toContainText("The names were not kept for this file");
    await healthy(page, ".pm-pop");
    await contrast(page);
  });
}

test("4. Pins: search, kinds, retired, nothing found, address keeps it", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: /^Landmark/ }).click();
  await expect(pins(page)).toHaveCount(1);
  await page.reload();
  await expect(pins(page)).toHaveCount(1, { timeout: 30_000 });
  await page.getByRole("button", { name: /^All/ }).click();
  await page.getByRole("button", { name: /^Retired/ }).click();
  await expect(pins(page)).toContainText(["Three Miles"]);
  await page.getByRole("textbox", { name: "Search pins" }).fill("zzz");
  await expect(page.getByText("No pins match")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByRole("textbox", { name: "Search pins" }).fill("saint james");
  await expect(pins(page)).toContainText(["Rose Hall"]);
});

test("5. Pins: tapping one on the map opens it, Back closes it", async ({ page }) => {
  await open(page);
  await page.locator(".leaflet-marker-icon[title='Rose Hall']").click();
  await expect(form(page, "Edit pin").getByRole("textbox", { name: "Name" })).toHaveValue("Rose Hall");
  expect(param(page, "pin")).toBe(pin("Rose Hall"));
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("6. Pins: loading failed, none yet, a pin that is gone", async ({ page }) => {
  await page.route("**/geo/places", (route) => route.fulfill({ status: 500, json: { error: "x" } }));
  await open(page);
  await expect(page.getByText("Couldn't load the pins")).toBeVisible();
  await page.unroute("**/geo/places");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(pins(page).first()).toBeVisible();
  await page.route("**/geo/places", (route) => route.fulfill({ json: { places: [] } }));
  await open(page);
  await expect(page.getByText("No pins yet")).toBeVisible();
  await page.unroute("**/geo/places");
  await open(page, "&pin=gone");
  await expect(page.getByRole("dialog", { name: "This pin isn't here any more" })).toBeVisible();
});

test("7. Pin form: outside Jamaica can't be saved, leaving asks first", async ({ page }) => {
  await open(page, `&pin=${pin("Spanish Town")}`);
  const box = form(page, "Edit pin");
  await box.getByRole("textbox", { name: "Reason for this change" }).fill("Moved");
  await expect(box.getByRole("button", { name: "Save" })).toBeDisabled(); // a reason alone changes nothing
  await box.getByRole("textbox", { name: "Latitude" }).fill("0");
  await expect(box.getByText("Outside Jamaica")).toBeVisible();
  await expect(box.getByRole("button", { name: "Save" })).toBeDisabled();
  await box.getByRole("button", { name: "Close" }).click();
  await form(page, "Leave without saving?").getByRole("button", { name: "Cancel" }).click();
  await expect(box.getByRole("textbox", { name: "Latitude" })).toHaveValue("0");
  await page.keyboard.press("Escape");
  await form(page, "Leave without saving?").getByRole("button", { name: "Leave" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("8. Map files: failed load, none yet, wrong files say why", async ({ page }) => {
  await page.route("**/geo/imports", (route) => route.fulfill({ status: 500, json: { error: "x" } }));
  await files(page);
  await expect(page.getByText("Couldn't load past files")).toBeVisible();
  await page.unroute("**/geo/imports");
  await page.route("**/geo/imports", (route) => route.fulfill({ json: { runs: [] } }));
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("No files yet")).toBeVisible();
  await put(page, "x.geojson", "hello");
  await expect(page.getByRole("alert")).toHaveText("That isn't a map file");
  await put(page, "x.geojson", []);
  await expect(page.getByRole("alert")).toHaveText("This file has no areas");
});

test("9. @writes Add a pin, change it, retire it, show it again", async ({ page }) => {
  resetMap();
  await open(page);
  await page.getByRole("button", { name: "Add a pin" }).click();
  let box = form(page, "Add a pin");
  await expect(box.getByText("Tap the map to drop the pin")).toBeVisible();
  await healthy(page, ".pm-pop");
  await box.locator(".pm-mapbox").click();
  await expect(box.getByText("Inside Jamaica")).toBeVisible();
  await box.getByRole("button", { name: "Landmark" }).click();
  await box.getByRole("textbox", { name: "Name" }).fill("E2E Clock");
  await box.getByRole("textbox", { name: "Reason for adding it" }).fill("New clock");
  await page.route("**/geo/places", (route) => (route.request().method() === "POST" ? route.fulfill({ status: 500, json: { error: "x", message: "Server is busy" } }) : route.fallback()));
  await box.getByRole("button", { name: "Save" }).click();
  await expect(box.getByRole("alert")).toHaveText("Server is busy");
  await page.unroute("**/geo/places");
  await box.getByRole("button", { name: "Save" }).click();
  await told(page, "E2E Clock added");
  expect(sql("select kind || pcode from geo.places where name='E2E Clock'")).toContain("landmarkJM");
  await pins(page).filter({ hasText: "E2E Clock" }).getByRole("button").click();
  box = form(page, "Edit pin");
  await box.getByRole("switch", { name: "Show this pin" }).click();
  await box.getByRole("textbox", { name: "Reason for this change" }).fill("Taken down");
  await box.getByRole("button", { name: "Save" }).click();
  await told(page, "E2E Clock saved");
  await expect(pins(page).filter({ hasText: "E2E Clock" })).toContainText("Retired");
  expect(sql("select reason from geo.pin_change where pin_id=(select id from geo.places where name='E2E Clock') order by at desc limit 1")).toBe("Taken down");
  resetMap();
});

test("10. @writes A file with a broken and an unknown area can't be saved", async ({ page }) => {
  resetMap();
  await files(page);
  await put(page, "e2e-mixed.geojson", [area("JM0602", "Cross Roads", square(-76.79, 17.985)), area("JM0610", "May Pen", { type: "Polygon", coordinates: [[[-76.8, 18], [-76.79, 18.01], [-76.8, 18], [-76.8, 18]]] }), area("XX99", "Nowhere", square(-76.8, 18))]);
  await expect(page.getByRole("heading", { name: "Check the file" })).toBeVisible();
  await expect(page.getByText("Shape is broken")).toBeVisible();
  await expect(page.getByText("Not on our map")).toBeVisible();
  await expect(page.getByText("Fix the broken area, then choose the file again")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Save/ })).toBeDisabled();
  await healthy(page);
  await contrast(page);
  await page.getByRole("button", { name: /1\s*Unknown/ }).click();
  await expect(page.getByText("Shape is broken")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Check the file" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByRole("button", { name: /e2e-mixed/ })).toContainText("1 broken");
});

test("11. @writes A good file: drafts, come back later, publish all; a stop says where", async ({ page }) => {
  resetMap();
  await realPublishing(page);
  await files(page);
  await put(page, "e2e-good.geojson", [area("JM0602", "Cross Roads", square(-76.79, 17.985)), area("JM0610", "Wrong name", square(-76.805, 18.002), "PCODE")]);
  await page.getByRole("button", { name: "Save 2 drafts" }).click({ timeout: 30_000 });
  await told(page, "2 drafts saved");
  expect(sql("select count(*) from geo.boundary_versions where status='draft' and notes like 'Draft from import%'")).toBe("2");
  await page.goto("/?page=world-imports"); // later, a fresh visit
  await page.getByRole("button", { name: /e2e-good/ }).click({ timeout: 30_000 });
  const box = page.getByRole("dialog");
  await expect(box).toContainText("2 drafts waiting");
  await healthy(page, ".pm-pop");
  await contrast(page);
  const go = box.getByRole("button", { name: /^Publish 2 drafts/ });
  await expect(go).toBeDisabled();
  await box.getByRole("textbox", { name: "Type PUBLISH" }).fill("PUBLISH");
  let calls = 0;
  await page.route("**/publish", (route) => (++calls === 2 ? route.fulfill({ status: 500, json: { error: "x", message: "Server is busy" } }) : route.fallback()));
  await go.click();
  await expect(box.getByRole("alert")).toContainText("1 border went live. Stopped at May Pen. Server is busy", { timeout: 60_000 });
  await expect(box).toContainText("1 draft waiting");
  await page.unroute("**/publish");
  await box.getByRole("button", { name: /^Publish 1 draft/ }).click();
  await told(page, "1 border went live");
  expect(sql("select string_agg(v.version::text, ',') from geo.boundaries b join geo.boundary_versions v on v.id=b.current_version_id where b.pcode in ('JM0602','JM0610')")).toBe("2,2");
  resetMap();
});

test("12. Phone: main buttons stay at the bottom", async ({ page }) => {
  test.skip(!isPhone(page), "phone only");
  await files(page);
  await expect.poll(async () => { const at = (await page.locator(".pm-stick").boundingBox())!; return Math.round(at.y + at.height); }).toBe(852);
});
