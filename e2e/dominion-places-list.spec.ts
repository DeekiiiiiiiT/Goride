import { existsSync, statSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { signInAs } from "./dominionTestcopySignIn";
import { TESTCOPY_SLOT } from "./testcopySlot";
import loadPlaces from "./dominionPlacesFixture";
import { contrast, healthy, isPhone, setDark, sql } from "./placesChecks";

/** Dominion → Places and Maps → Places. Run: see playwright.places.config.ts */
const LIST = "**/admin/register?*list=places*";
const PIXEL = Buffer.from("R0lGODlhAQABAIAAAN/s6wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==", "base64");
const num = (where: string) => sql(`select count(*) from places.place_list_row where ${where}`);
const list = (page: Page) => page.getByRole("region", { name: "Places list" });
const pop = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
const place = (page: Page, name: string) => list(page).getByRole("button", { name: new RegExp(`^${name}`) });
const param = (page: Page, key: string) => new URL(page.url()).searchParams.get(key);
const told = (page: Page, text: string | RegExp) => expect(page.locator(".pm-float")).toContainText(text);

async function open(page: Page, query = "", dark = false) {
  await setDark(page, dark);
  // The street map and address search are outside services: never called from a check.
  await page.route(/tile|basemaps|cartocdn/, (route) => (route.request().resourceType() === "image" ? route.fulfill({ contentType: "image/gif", body: PIXEL }) : route.fallback()));
  await page.route(/^https:\/\/photon\.komoot\.io\//, (route) => route.fulfill({ json: { features: [] } }));
  await page.route("**/geo/geocode", (route) => {
    const text = String(route.request().postDataJSON()?.address);
    return /nowhere/i.test(text) ? route.fulfill({ status: 404, json: { error: "none" } }) : route.fulfill({ json: /ocho rios/i.test(text) ? { lat: 18.4074, lng: -77.1031 } : { lat: 25.76, lng: -80.19 } });
  });
  await page.goto(`/?page=places-register${query}`);
  await expect(page.locator(".pm-placecards li, .pm-table tbody tr, .pm-places .pm-empty").first()).toBeVisible({ timeout: 30_000 });
}
async function openPlace(page: Page, id: string, dark = false) {
  await open(page, `&place=${id}`, dark);
  await expect(page.getByRole("tablist", { name: "Place" })).toBeVisible({ timeout: 20_000 });
}
async function more(page: Page, item: string) {
  await page.getByRole("dialog").getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: item, exact: true }).click();
}

for (const dark of [false, true]) {
  test(`1. List ${dark ? "dark" : "light"}: real numbers, pictures, readable, nothing cut off`, async ({ page }) => {
    await open(page, "", dark);
    const cards = page.getByRole("group", { name: "Show" });
    await expect(cards.getByRole("button", { name: /All$/ })).toContainText(num("true"));
    await expect(cards.getByRole("button", { name: /On Roam Plug$/ })).toContainText(num("status='verified'"));
    await expect(cards.getByRole("button", { name: /Waiting$/ })).toContainText(num("status='pending'"));
    await expect(cards.getByRole("button", { name: /Unchecked$/ })).toContainText(num("pin_state <> 'confirmed'"));
    await expect(list(page)).toContainText("Cedar Fresh Half Way Tree");
    await expect(list(page)).toContainText("Half Way Tree, Saint Andrew");
    expect(await page.locator(".pm .pm-tile-none").count()).toBe(0);
    await healthy(page);
    await contrast(page);
  });
}

test("2. Number cards and type chips filter, stay in the address, and clear", async ({ page }) => {
  await open(page);
  await page.getByRole("group", { name: "Show" }).getByRole("button", { name: /Waiting$/ }).click();
  await expect(list(page)).toContainText(`of ${num("status='pending'")}`);
  expect(param(page, "status")).toBe("pending");
  await page.getByRole("group", { name: "Type" }).getByRole("button", { name: /^Pharmacy/ }).click();
  await expect(list(page)).toContainText("1–1 of 1");
  await page.reload();
  await expect(list(page)).toContainText("Bayview Pharmacy", { timeout: 30_000 });
  await page.getByRole("button", { name: "Remove Waiting" }).click();
  await page.getByRole("group", { name: "Type" }).getByRole("button", { name: "All types" }).click();
  await expect(list(page)).toContainText(`of ${num("true")}`);
  await page.getByRole("group", { name: "Show" }).getByRole("button", { name: /Need attention$/ }).click();
  await expect(list(page)).toContainText(`of ${num("hidden or no_brand or no_phone or parish_text_mismatch or outside_jamaica")}`);
});

test("3. Search by name and by phone; no match offers Clear", async ({ page }) => {
  await open(page);
  if (isPhone(page)) {
    await page.getByRole("button", { name: "Search places" }).click();
    const search = pop(page, "Search places");
    await search.getByRole("textbox").fill("555-0170");
    await expect(search.getByRole("listitem")).toHaveCount(1);
    await healthy(page, ".pm-pop");
    await search.getByRole("textbox").fill("zzz, (nothing)");
    await expect(search).toContainText("No places match");
    await search.getByRole("textbox").fill("cedar");
    await search.getByRole("button", { name: "Show all 2" }).click();
    await expect(list(page).getByRole("listitem")).toHaveCount(2);
    await page.getByRole("button", { name: "Search places" }).click();
    await search.getByRole("button", { name: "Clear search" }).click();
    await search.getByRole("button", { name: "Close" }).click();
    await page.getByRole("button", { name: "Search places" }).click();
    await search.getByRole("button", { name: "Clear search" }).click();
    await search.getByRole("button", { name: "cedar", exact: true }).click();
    await expect(search.getByRole("listitem")).toHaveCount(2);
  } else {
    const box = page.getByRole("textbox", { name: "Search places" });
    await box.fill("555-0170");
    await expect(list(page)).toContainText("1–1 of 1");
    await expect(list(page)).toContainText("Bayview Pharmacy");
    await box.fill("zzz, (nothing)");
    await expect(page.getByRole("heading", { name: "No places match" })).toBeVisible();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(list(page)).toContainText(`of ${num("true")}`);
    await expect(box).toHaveValue("");
  }
});

test("4. Filters: live count, apply, count badge, clear", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: /^Filters/ }).click();
  const panel = pop(page, "Filters");
  await panel.getByRole("button", { name: "Found by apps" }).click();
  await expect(panel.getByRole("button", { name: `Show ${num("status='learnt'")} place` })).toBeVisible();
  await healthy(page, ".pm-pop");
  await contrast(page);
  await panel.getByRole("button", { name: "Unchecked", exact: true }).click();
  await panel.getByLabel("Parish").selectOption("Saint Catherine");
  await panel.getByRole("button", { name: /^Show 1 place/ }).click();
  await expect(list(page)).toContainText("Linstead North Gas");
  await expect(page.getByRole("group", { name: "Filters on" }).getByRole("button")).toHaveCount(3);
  await page.getByRole("button", { name: /^Filters/ }).click();
  await panel.getByRole("button", { name: "Clear" }).click();
  await panel.getByRole("button", { name: /^Show/ }).click();
  await expect(list(page)).toContainText(`of ${num("true")}`);
});

test("5. Table columns sort both ways", async ({ page }) => {
  test.skip(isPhone(page), "The phone shows cards, with no column heads");
  await open(page);
  await list(page).getByRole("button", { name: "Where", exact: true }).click();
  await expect(list(page).locator("tbody tr").first()).toContainText("Hanover");
  await list(page).getByRole("button", { name: "Where", exact: true }).click();
  await expect(list(page).locator("tbody tr").first()).not.toContainText("Hanover");
  expect(param(page, "dir")).toBe("desc");
  await list(page).getByRole("button", { name: "Updated" }).click();
  await expect(list(page).locator("tbody tr").first()).toBeVisible();
});

for (const dark of [false, true]) {
  test(`6. Place sheet ${dark ? "dark" : "light"}: every tab, map, facts; Back closes it`, async ({ page }) => {
    await open(page, "", dark);
    await place(page, "Cedar Fresh Half Way Tree").click();
    const sheet = pop(page, "Cedar Fresh Half Way Tree");
    await expect(sheet).toContainText("876-555-0161");
    await expect(sheet).toContainText("Pin checked");
    await expect(sheet).toContainText("Jamaica › Saint Andrew › Half Way Tree");
    await healthy(page, ".pm-pop");
    await contrast(page);
    await sheet.getByRole("tab", { name: /^Facilities/ }).click();
    await expect(sheet).toContainText("No facilities yet");
    await healthy(page, ".pm-pop");
    await sheet.getByRole("tab", { name: "History" }).click();
    await expect(sheet.getByRole("listitem").first()).toBeVisible();
    await healthy(page, ".pm-pop");
    await contrast(page);
    await expect(sheet.getByRole("tab", { name: "Prices" })).toHaveCount(0);
    await page.goBack();
    await expect(sheet).toHaveCount(0);
    await expect(list(page)).toBeVisible();
    await page.goForward();
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
  });
}

test("7. A gas station opens the same sheet, with prices and Open in Fuel", async ({ page }) => {
  await openPlace(page, "tcp-hill");
  const sheet = pop(page, "Hill Road Gas");
  await expect(sheet).toContainText("No brand");
  await sheet.getByRole("tab", { name: "Prices" }).click();
  await expect(sheet).toContainText("No prices yet");
  await healthy(page, ".pm-pop");
  await sheet.getByRole("button", { name: "Open in Fuel" }).click();
  await expect(page).toHaveURL(/page=fuel-stations.*station=tcp-hill/);
  await page.goBack();
  await expect(sheet).toBeVisible({ timeout: 20_000 });
});

test("8. Open on the map goes to that area", async ({ page }) => {
  await openPlace(page, "tcp-cedar");
  await more(page, "Open on the map");
  await expect(page).toHaveURL(/page=world-jamaica.*area=JM0605/);
});

test("9. Loading, failing, trying again; a failed place says so", async ({ page }) => {
  let mode: "fail" | "slow" | "ok" = "fail";
  await page.route(LIST, (route) => (mode === "ok" ? route.fallback() : mode === "fail" ? route.fulfill({ status: 500, json: { error: "x" } }) : undefined));
  await setDark(page, false);
  await page.goto("/?page=places-register");
  await expect(page.getByRole("alert")).toContainText("Couldn't load places", { timeout: 40_000 });
  await healthy(page);
  mode = "ok";
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(list(page)).toBeVisible();
  mode = "slow";
  await page.reload();
  await expect(page.getByRole("status", { name: "Loading" })).toBeVisible({ timeout: 30_000 });
  mode = "ok";
  await page.route("**/admin/register/tcp-palm", (route) => route.fulfill({ status: 500, json: { error: "x" } }));
  await page.goto("/?page=places-register&place=tcp-palm");
  await expect(page.getByRole("dialog")).toContainText("Couldn't load this place", { timeout: 40_000 });
});

test("10. View only staff: no Add, Edit, Verify, Import or select @writes", async ({ browser, baseURL, viewport }) => {
  const state = `test-results/.dominion-testcopy-analyst-${TESTCOPY_SLOT}.json`;
  if (!existsSync(state) || Date.now() - statSync(state).mtimeMs > 30 * 60_000) await signInAs("dominionAnalyst", String(baseURL), state);
  // Support is the view-only role that may read Dominion. The analyst role is refused by the server everywhere (known, older).
  const role = (name: string) => sql(`update platform.user_roles set role_id = (select id from platform.roles where name = '${name}') where scope_type = 'global' and user_id = (select id from auth.users where email = 'testdominion-analyst@local.test')`);
  role("platform_support");
  const context = await browser.newContext({ storageState: state, baseURL, viewport });
  try {
  const page = await context.newPage();
  await open(page);
  await expect(list(page)).toBeVisible();
  await expect(page.locator(".pm-places")).toContainText("View only");
  await expect(page.getByRole("button", { name: "Add a place" })).toHaveCount(0);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await healthy(page);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByRole("button", { name: "Export" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add a list to visit" })).toHaveCount(0);
  await openPlace(page, "tcp-bayview");
  const sheet = pop(page, "Bayview Pharmacy");
  for (const name of ["Verify", "Edit"]) await expect(sheet.getByRole("button", { name, exact: true })).toHaveCount(0);
  await sheet.getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByRole("button", { name: "Open on the map" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark as checked" })).toHaveCount(0);
  } finally {
    role("platform_analyst");
    await context.close();
  }
});

test("11. Add: pictures to pick, address search, outside Jamaica, a copy nearby", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Add a place" }).click();
  const form = pop(page, "Add a place");
  const phone = isPhone(page);
  await form.getByRole("group", { name: "Type" }).getByRole("button", { name: "More types" }).click();
  expect(await form.getByRole("group", { name: "Type" }).getByRole("button").count()).toBeGreaterThan(12);
  await form.getByRole("button", { name: "Supermarket" }).click();
  await healthy(page, ".pm-pop");
  if (phone) await form.getByRole("button", { name: "Next" }).click();
  const find = form.getByRole("combobox", { name: "Search a place" });
  await find.fill("nowhere");
  await form.getByRole("button", { name: "Find" }).click();
  await expect(form.getByRole("alert")).toContainText("Couldn't find");
  await find.fill("Miami");
  await find.press("Enter");
  await expect(form.getByRole("alert")).toContainText("outside Jamaica");
  await find.fill("18.0190, -76.8130");
  await form.getByRole("button", { name: "Find" }).click();
  await expect(form).toContainText("Cedar Fresh Half Way Tree is already here");
  await healthy(page, ".pm-pop");
  await contrast(page);
  await expect(form.getByRole("button", { name: phone ? "Pin is here" : "Save and show" })).toBeDisabled();
  await form.getByRole("button", { name: "Open", exact: true }).click();
  await expect(pop(page, "Cedar Fresh Half Way Tree")).toBeVisible();
});

test("12. Add and verify a place, then see it @writes", async ({ page }) => {
  sql("delete from places.place where name='TCP Ocho Pharmacy'");
  await open(page);
  await page.getByRole("button", { name: "Add a place" }).click();
  const form = pop(page, "Add a place");
  const phone = isPhone(page);
  await form.getByRole("button", { name: "Pharmacy" }).click();
  if (phone) await form.getByRole("button", { name: "Next" }).click();
  await form.getByRole("combobox", { name: "Search a place" }).fill("Ocho Rios");
  await form.getByRole("button", { name: "Find" }).click();
  await expect(form).toContainText("Saint Ann");
  if (phone) await form.getByRole("button", { name: "Pin is here" }).click();
  await healthy(page, ".pm-pop");
  await form.getByLabel("Name *").fill("TCP Ocho Pharmacy");
  await form.getByLabel("Phone").fill("876-555-0111");
  await form.getByRole("group", { name: "Facilities" }).getByRole("button", { name: "Prescription" }).click();
  if (phone) await form.getByRole("button", { name: "More ways to save" }).click();
  await form.getByRole("button", { name: "Save as checked" }).click();
  await told(page, "Saved as checked");
  await expect(pop(page, "TCP Ocho Pharmacy")).toContainText("Verified");
  expect(sql("select status||pin_state||(select count(*) from places.place_facility f where f.place_id=p.id) from places.place p where name='TCP Ocho Pharmacy'")).toBe("verifiedconfirmed1");
  sql("delete from places.place where name='TCP Ocho Pharmacy'");
});

test("13. Edit: type, phone, pin and facilities save; a reason is needed; a failed save says so @writes", async ({ page }) => {
  loadPlaces();
  await openPlace(page, "tcp-palm");
  await pop(page, "Palm Cove Beach").getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).last().click();
  const form = pop(page, "Edit place");
  const save = form.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeDisabled();
  await form.getByLabel("Phone").fill("876-555-0188");
  await form.getByLabel("Circle around the pin (m)").fill("250");
  await form.getByRole("group", { name: "Facilities" }).getByRole("button", { name: "Parking" }).click();
  await expect(save).toBeDisabled();
  await form.getByLabel(/Reason/).fill("New number");
  await healthy(page, ".pm-popwrap:last-of-type .pm-pop");
  await contrast(page);
  await page.route("**/admin/register/tcp-palm", (route) => (route.request().method() === "PATCH" ? route.fulfill({ status: 500, json: { error: "Couldn't save" } }) : route.fallback()));
  await save.click();
  await expect(form.getByRole("alert")).toContainText("Couldn't save");
  await page.unroute("**/admin/register/tcp-palm");
  await save.click();
  await told(page, "Saved");
  expect(sql("select phone||geofence_m||(select count(*) from places.place_facility f where f.place_id=p.id) from places.place p where id='tcp-palm'")).toBe("876-555-01882501");
  const sheet = pop(page, "Palm Cove Beach");
  await expect(sheet).toContainText("Circle around the pin: 250 m");
  await sheet.getByRole("tab", { name: "History" }).click();
  await expect(sheet).toContainText("New number");
});

test("14. Verify says what is missing; each Fix button fixes it, then it verifies @writes", async ({ page }) => {
  loadPlaces();
  // Another set of checks keeps a station next to it.
  sql("insert into places.place_not_duplicate (place_a, place_b, reason) select least(id, 'tcp-hill'), greatest(id, 'tcp-hill'), 'test' from places.place where place_type = 'gas_station' and id <> 'tcp-hill' and public.st_dwithin(geog, (select geog from places.place where id = 'tcp-hill'), 200) on conflict do nothing");
  await openPlace(page, "tcp-hill");
  await pop(page, "Hill Road Gas").getByRole("button", { name: "Verify" }).click();
  const box = pop(page, "Not ready to verify");
  await expect(box).toContainText("Brand missing");
  await expect(box).toContainText("Pin not checked");
  await healthy(page, ".pm-popwrap:last-of-type .pm-pop");
  await contrast(page);
  await expect(box.getByRole("button", { name: "Verify" })).toBeDisabled();
  await box.getByRole("button", { name: "Pick brand" }).click();
  await pop(page, "Pick a brand").getByRole("textbox").fill("texa");
  await pop(page, "Pick a brand").getByRole("button", { name: /Texaco/ }).click();
  await healthy(page, ".pm-popwrap:last-of-type .pm-pop");
  await pop(page, "Pick a brand").getByRole("button", { name: "Save", exact: true }).click();
  await expect(box).not.toContainText("Brand missing");
  await box.getByRole("button", { name: "Check pin" }).click();
  await pop(page, "Is the pin right?").getByRole("button", { name: "Pin is here" }).click();
  await pop(page, "Ready to verify").getByRole("button", { name: "Verify" }).click();
  await told(page, "Verified");
  expect(sql("select status from places.place where id='tcp-hill'")).toBe("verified");
});

test("15. Mark as checked @writes", async ({ page }) => {
  loadPlaces();
  await openPlace(page, "tcp-bayview");
  await more(page, "Mark as checked");
  await told(page, "Marked as checked");
  expect(sql("select pin_state from places.place where id='tcp-bayview'")).toBe("confirmed");
});

test("16. Join: pick from places close by, swap, join; history moves over @writes", async ({ page }) => {
  loadPlaces();
  await openPlace(page, "tcp-cedar2");
  await more(page, "Join with another place");
  const pick = pop(page, /^Which place/);
  await expect(pick).toContainText("15 m");
  await healthy(page, ".pm-popwrap:last-of-type .pm-pop");
  await pick.getByRole("button", { name: /Cedar Fresh Half Way Tree/ }).click();
  const join = pop(page, "Same place twice?");
  await expect(join.locator('[aria-pressed="true"]')).toContainText("Cedar Fresh Supermarket");
  await healthy(page, ".pm-popwrap:last-of-type .pm-pop");
  await contrast(page);
  await join.getByRole("button", { name: "Swap which one stays" }).click();
  await expect(join.locator('[aria-pressed="true"]')).toContainText("Cedar Fresh Half Way Tree");
  await expect(join.getByRole("button", { name: "Join them" })).toBeDisabled();
  await join.getByLabel(/Reason/).fill("Same shop");
  await join.getByRole("button", { name: "Join them" }).click();
  await told(page, "Joined into Cedar Fresh Half Way Tree");
  await expect(pop(page, "Cedar Fresh Half Way Tree")).toBeVisible();
  expect(sql("select status from places.place where id='tcp-cedar2'")).toBe("duplicate");
});

test("17. Not the same place: both stay and the warning stops @writes", async ({ page }) => {
  loadPlaces();
  await openPlace(page, "tcp-cedar2");
  await more(page, "Join with another place");
  await pop(page, /^Which place/).getByRole("button", { name: /Cedar Fresh Half Way Tree/ }).click();
  const join = pop(page, "Same place twice?");
  await join.getByLabel(/Reason/).fill("Two shops in one plaza");
  await join.getByRole("button", { name: "Not the same place" }).click();
  await told(page, "Kept as two places");
  expect(sql("select count(*) from places.place_not_duplicate where place_a='tcp-cedar' and place_b='tcp-cedar2'")).toBe("1");
  await pop(page, "Cedar Fresh Supermarket").getByRole("button", { name: "Show on Roam Plug" }).click();
  await told(page, "It's on Roam Plug");
});

test("18. Pick several: brand, pins right, verify with some not ready, cancel @writes", async ({ page }) => {
  loadPlaces();
  await open(page, "&status=pending");
  const pick = async (name: string) => {
    if (isPhone(page)) await page.getByRole("checkbox", { name: new RegExp(name) }).click(); else await page.getByRole("checkbox", { name: `Pick ${name}` }).check();
  };
  if (isPhone(page)) { await page.getByRole("button", { name: "More", exact: true }).click(); await page.getByRole("button", { name: "Select" }).click(); }
  await pick("Bayview Pharmacy");
  await pick("Hill Road Gas");
  const bar = page.getByRole("group", { name: "Change picked places" });
  await healthy(page);
  await contrast(page);
  await bar.getByRole("button", { name: isPhone(page) ? "Pins right" : "Pins are right" }).click();
  await pop(page, "Pins are right on 2 places").getByLabel(/Reason/).fill("Checked");
  await healthy(page, ".pm-pop");
  await pop(page, "Pins are right on 2 places").getByRole("button", { name: "Confirm 2 places" }).click();
  await told(page, "2 places changed");
  expect(sql("select count(*) from places.place where id in ('tcp-hill','tcp-bayview') and pin_state='confirmed'")).toBe("2");
  if (isPhone(page)) { await page.getByRole("button", { name: "More", exact: true }).click(); await page.getByRole("button", { name: "Select" }).click(); }
  await pick("Bayview Pharmacy");
  await pick("Hill Road Gas");
  await bar.getByRole("button", { name: "Verify" }).click();
  await pop(page, "Verify 2 places").getByLabel(/Reason/).fill("Checked");
  await pop(page, "Verify 2 places").getByRole("button", { name: "Verify 2 places" }).click();
  const some = pop(page, "1 verified, 1 not ready");
  await expect(some).toContainText("Brand missing");
  await some.getByRole("button", { name: "Done" }).click();
  expect(sql("select string_agg(status,',' order by id) from places.place where id in ('tcp-hill','tcp-bayview')")).toBe("verified,pending");
});

test("19. More bulk changes open: type, add and remove a facility, join @writes", async ({ page }) => {
  loadPlaces();
  await open(page, "&q=cedar");
  if (isPhone(page)) { await page.getByRole("button", { name: "More", exact: true }).click(); await page.getByRole("button", { name: "Select" }).click(); await page.getByRole("button", { name: "All", exact: true }).click(); } else await page.getByRole("checkbox", { name: "Pick every place on this page" }).check();
  const bar = page.getByRole("group", { name: "Change picked places" });
  for (const [item, title] of [["Change type", "Change type on 2 places"], ["Remove a facility", "Remove a facility from 2 places"], ["Join", "Join 2 places"]]) {
    await bar.getByRole("button", { name: "More" }).click();
    await page.getByRole("button", { name: item, exact: true }).click();
    await healthy(page, ".pm-pop");
    await pop(page, title).getByRole("button", { name: "Close" }).click();
  }
  await bar.getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Add a facility", exact: true }).click();
  const add = pop(page, "Add a facility to 2 places");
  await add.getByRole("textbox", { name: "Find a facility" }).fill("restroom");
  await add.getByRole("button", { name: /restroom/i }).first().click();
  await add.getByLabel(/Reason/).fill("Seen on a visit");
  await add.getByRole("button", { name: "Add to 2 places" }).click();
  await told(page, "2 places changed");
  expect(sql("select count(*) from places.place_facility where place_id in ('tcp-cedar','tcp-cedar2') and facility_type='restroom'")).toBe("2");
});

test("20. A list to visit: a bad row stops it, and nothing becomes a place @writes", async ({ page }) => {
  loadPlaces();
  const wipe = () => sql("delete from places.lead where source_id in (select id from places.source where name = 'TCP List'); delete from places.source where name = 'TCP List'");
  wipe();
  await open(page);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: "Add a list to visit" }).click();
  const box = pop(page, "Add a list to visit");
  await healthy(page, ".pm-pop");
  const file = (name: string, rows: string[]) => ({ name, mimeType: "text/csv", buffer: Buffer.from(["place type,name,lat,lng,address,phone", ...rows].join("\n")) });
  const good = ['pharmacy,TCP Import One,18.2010,-77.4010,"1 Main St, Mandeville",876-555-0101', "supermarket,TCP Import Copy,18.0190,-76.8130,,"];
  await box.locator('input[type="file"]').setInputFiles(file("bad.csv", [...good, "spaceship,TCP Import Bad,18.2,-77.5,,"]));
  await expect(box).toContainText("1 to fix");
  await expect(box.getByRole("button", { name: "Save list" })).toBeDisabled();
  await healthy(page, ".pm-pop");
  await contrast(page);
  await box.locator('input[type="file"]').setInputFiles(file("good.csv", good));
  await expect(box).toContainText("2 ready");
  await box.getByLabel("Its name *").fill("TCP List");
  await box.getByLabel(/Who said/).fill("Email, 3 Jan");
  await box.getByRole("button", { name: "Save 2 places" }).click();
  await expect(box).toContainText("2 places to visit");
  await healthy(page, ".pm-pop");
  await box.getByRole("button", { name: "Show To visit" }).click();
  await expect(page.locator(".pm-visit")).toContainText("TCP Import One");
  expect(sql("select count(*) from places.place where name like 'TCP Import%'")).toBe("0");
  wipe();
});

test("21. More than one page: next, page number, back to first on a new filter; export downloads @writes", async ({ page }) => {
  sql("insert into places.place (id,place_type,name,lat,lng,status,pin_state,origin_app,pcode) select 'tcpage-'||g,'beach','TCP Page '||g,18.2+g*0.001,-77.2,'pending','unchecked','manual','JM07' from generate_series(1,60) g on conflict (id) do nothing");
  try {
    await open(page);
    await page.getByRole("button", { name: "Next page" }).click();
    await expect(list(page)).toContainText(/^.*51–/s);
    await healthy(page);
    expect(param(page, "p")).toBe("2");
    await page.getByRole("group", { name: "Type" }).getByRole("button", { name: /^Beach/ }).click();
    await expect(list(page)).toContainText("1–50 of");
    const file = page.waitForEvent("download");
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("button", { name: "Export" }).click();
    expect((await file).suggestedFilename()).toMatch(/\.csv$/);
  } finally {
    sql("delete from places.place where id like 'tcpage-%'");
  }
});

test("22. Search: a pause after a word keeps the space", async ({ page }) => {
  test.skip(isPhone(page), "On a phone search is its own screen");
  await open(page);
  const box = page.getByRole("textbox", { name: "Search places" });
  await box.pressSequentially("cedar ");
  await expect.poll(() => param(page, "q")).toBe("cedar");
  await page.waitForTimeout(500);
  await expect(box).toHaveValue("cedar ");
  await box.pressSequentially("fresh");
  await expect.poll(() => param(page, "q")).toBe("cedar fresh");
  await expect(list(page)).toContainText("1–2 of 2");
});

test("23. Add: when the spot can't be checked it says so, and Try again works", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Add a place" }).click();
  const form = pop(page, "Add a place");
  await form.getByRole("button", { name: "Pharmacy" }).click();
  if (isPhone(page)) await form.getByRole("button", { name: "Next" }).click();
  await page.route("**/admin/register/spot?*", (route) => route.fulfill({ status: 500, json: { error: "x" } }));
  await form.getByRole("combobox", { name: "Search a place" }).fill("Ocho Rios");
  await form.getByRole("button", { name: "Find" }).click();
  await expect(form.getByRole("alert")).toContainText("Couldn't check this spot");
  await healthy(page, ".pm-pop");
  await contrast(page);
  await page.unroute("**/admin/register/spot?*");
  await form.getByRole("button", { name: "Try again" }).click();
  await expect(form).toContainText("Saint Ann");
  await expect(form.getByRole("alert")).toHaveCount(0);
  if (isPhone(page)) await expect(form.getByRole("button", { name: "Pin is here" })).toBeEnabled();
});

test("24. Closing twice quickly stays on Places", async ({ page }) => {
  await page.goto("/?page=places-home");
  await expect(page.locator(".pm-numbers")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("navigation", { name: "Places and Maps" }).getByRole("button", { name: "Places", exact: true }).click();
  await place(page, "Cedar Fresh Half Way Tree").click();
  await expect(page.getByRole("tablist", { name: "Place" })).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => { const close = document.querySelector<HTMLElement>(".pm-pop [aria-label=Close]")!; close.click(); close.click(); });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(param(page, "page")).toBe("places-register");
  expect(param(page, "place")).toBeNull();
  await expect(list(page)).toBeVisible();
});

test("25. A shop kept in Roam Plug Partners can be read but not changed here", async ({ page }) => {
  await page.route("**/admin/register/tcp-palm", async (route) => {
    const answer = await route.fetch();
    const body = await answer.json();
    body.place.origin_app = "plug_partners";
    body.place.status = "pending";
    await route.fulfill({ response: answer, json: body });
  });
  await page.goto("/?page=places-register&place=tcp-palm");
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByText("Kept in Roam Plug Partners. Change it there.")).toBeVisible({ timeout: 30_000 });
  await expect(sheet.getByText("Added from: Roam Plug Partners")).toBeVisible();
  for (const name of ["Edit", "Verify"]) await expect(sheet.getByRole("button", { name, exact: true })).toHaveCount(0);
  const more = sheet.getByRole("button", { name: "More", exact: true });
  if (await more.count()) {
    await more.click();
    for (const name of ["Edit", "Mark as checked", "Join with another place"]) await expect(sheet.getByRole("button", { name, exact: true })).toHaveCount(0);
    await page.locator(".pm-add > .pm-scrim").dispatchEvent("click");
  }
  await healthy(page, ".pm-pop");
});
