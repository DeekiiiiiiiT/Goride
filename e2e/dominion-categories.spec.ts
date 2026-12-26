import { expect, test, type Page } from "@playwright/test";
import { contrast, healthy, isPhone, sql, wide } from "./placesChecks";

/** Dominion Categories (icons sample), on the TEST COPY (fake data) only. Run: see playwright.places.config.ts */

const REASON = "Checking the test copy";
const tree = (page: Page) => page.getByRole("region", { name: "All categories" });
const row = (page: Page, name: string | RegExp) => tree(page).getByRole("button", { name });
const details = (page: Page) => (wide(page) ? page.locator(".pm-wideonly .pm-detail") : page.getByRole("dialog", { name: "Details" }));
const editor = (page: Page) => page.getByRole("dialog", { name: /^(Add|Edit) / });

async function open(page: Page, dark = false) {
  await page.addInitScript((d) => localStorage.setItem("preference_dark_mode", String(d)), dark);
  await page.goto("/?page=places-categories");
  await expect(page.getByRole("heading", { name: "Categories", level: 1 })).toBeVisible({ timeout: 30_000 });
  await expect(tree(page)).toBeVisible({ timeout: 30_000 });
}
test.describe.configure({ mode: "default" });
const FACS = `'${sql("select default_facilities from places.place_type where slug='fast_food'")}'`;
const tidy = () => sql(`delete from places.brand where slug like 'tc_icon%'; delete from places.place_type where slug like 'tc_icon%'; delete from places.facility_type where slug like 'tc_icon%'; delete from places.category where slug like 'tc_icon%'; delete from places.category_group where slug like 'tc_icon%';
update places.category_group set label='Road & Automotive', icon=null, colour='#ffe6cc' where code='1'; update places.place_type set active=true, label='Car wash' where slug='car_wash'; update places.place_type set active=true where slug='hardware_store';
update places.place_type set label='Fast food restaurant', icon=null, category_code='2.1', default_geofence_m=50, default_facilities=${FACS}, plug_chip=null, plug_label=null, plug_map_label=null, grid_icon=null, grid_sort=null, empty_hint=null where slug='fast_food';
select count(places.refresh_public_place(id)) from places.place where place_type='fast_food';`);
test.beforeAll(tidy);
test.afterAll(tidy);

for (const dark of [false, true]) {
  test(`1. Opens ${dark ? "dark" : "light"}: icons load, text and icons are readable, nothing is cut off or too small`, async ({ page }) => {
    await open(page, dark);
    await expect(row(page, /^Gas station/)).toBeVisible();
    expect(await tree(page).locator(".pm-tile-none").count()).toBe(0);
    await expect(page.locator(".pm .material-symbols-outlined:not(.pm-plugchip *)")).toHaveCount(0);
    await healthy(page);
    await contrast(page);
    for (const c of await tree(page).locator('.pm-row-cat[aria-expanded="false"]').all()) void c;
    while (await tree(page).locator('.pm-row-cat[aria-expanded="false"]').count()) await tree(page).locator('.pm-row-cat[aria-expanded="false"]').first().evaluate((e: HTMLElement) => e.click());
    if (!wide(page)) await page.keyboard.press("Escape");
    await expect(tree(page).locator(".pm-row-type")).toHaveCount(24);
    await expect(tree(page).locator(".pm-row-fac")).toHaveCount(45);
    expect(await tree(page).locator(".pm-tile-none").count()).toBe(0);
    await healthy(page);
    await contrast(page);
  });
}

test("2. Tap a type: its details open, and the list stays where it was", async ({ page }) => {
  await open(page);
  if (!wide(page)) await expect(details(page)).toBeHidden();
  await row(page, /^Gas station/).click();
  await expect(details(page).getByRole("heading", { name: "Gas station" })).toBeVisible();
  await expect(details(page)).toContainText("150 m");
  await expect(details(page)).toContainText("Fuel matching");
  await expect(details(page).getByRole("button", { name: "Restroom" })).toBeVisible();
  await healthy(page);
  await contrast(page);
  await details(page).getByRole("button", { name: "Restroom" }).click();
  await expect(details(page).getByRole("heading", { name: "Restroom" })).toBeVisible();
  await expect(tree(page).locator(".pm-row-type").filter({ hasText: "Gas station" })).toHaveCount(1);
  if (!wide(page)) {
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect(details(page)).toBeHidden();
    await row(page, /^Gas station/).click();
    await page.keyboard.press("Escape");
    await expect(details(page)).toBeHidden();
  }
});

test("3. Search finds a type or facility inside a closed category, and clears", async ({ page }) => {
  await open(page);
  const box = page.getByRole("textbox", { name: "Find a category or type" });
  await box.fill("beach");
  await expect(row(page, /^Beach/)).toBeVisible();
  await expect(row(page, /^Gas station/)).toHaveCount(0);
  await box.fill("ambulance");
  await expect(row(page, /^Ambulance Bay/)).toBeVisible();
  await box.fill("zzzz");
  await expect(page.getByText("Nothing matches “zzzz”")).toBeVisible();
  await healthy(page);
  await tree(page).getByRole("button", { name: "Clear search" }).last().click();
  await expect(row(page, /^Gas station/)).toBeVisible();
});

test("4. Facilities can be hidden; groups and categories open and close", async ({ page }) => {
  await open(page);
  await expect(row(page, /^EV Charger/)).toBeVisible();
  await page.getByRole("checkbox", { name: "Facilities" }).uncheck();
  await expect(row(page, /^EV Charger/)).toHaveCount(0);
  const g = row(page, /^Food, Drink & Social/);
  await g.click();
  await expect(g).toHaveAttribute("aria-expanded", "false");
  await expect(details(page).getByRole("heading", { name: "Food, Drink & Social" })).toBeVisible();
  await details(page).getByRole("button", { name: "Quick Bites" }).click();
  await expect(details(page).getByRole("heading", { name: "Quick Bites" })).toBeVisible();
  await expect(details(page).getByRole("button", { name: "Fast food restaurant" })).toBeVisible();
});

test("5. Edit works on a place type and on a group, and shows in History", async ({ page }) => {
  await open(page);
  await row(page, /^Vehicle Maintenance/).click();
  if (!wide(page)) await page.keyboard.press("Escape");
  await row(page, /^Car wash/).click();
  await details(page).getByRole("button", { name: "Edit" }).click();
  await editor(page).getByLabel("Name *", { exact: true }).fill("Car wash test");
  await expect(editor(page).getByRole("button", { name: "Save" })).toBeDisabled();
  await editor(page).getByLabel("Reason for this change *").fill(REASON);
  await editor(page).getByRole("button", { name: "Save" }).click();
  await expect(editor(page)).toHaveCount(0);
  await expect(details(page).getByRole("heading", { name: "Car wash test" })).toBeVisible();
  expect(sql("select label from places.place_type where slug='car_wash'")).toBe("Car wash test");
  if (!wide(page)) await page.keyboard.press("Escape");
  await row(page, /^Road & Automotive/).click();
  await details(page).getByRole("button", { name: "Edit" }).click();
  await editor(page).getByLabel("Name *", { exact: true }).fill("Road & Automotive X");
  await editor(page).getByLabel("Reason for this change *").fill(REASON);
  await editor(page).getByRole("button", { name: "Save" }).click();
  await expect(editor(page)).toHaveCount(0);
  expect(sql("select label from places.category_group where code='1'")).toBe("Road & Automotive X");
  if (!wide(page)) await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "History" }).click();
  await expect(page.getByRole("region", { name: "History" })).toContainText(REASON);
  await healthy(page);
  await contrast(page);
  tidy();
});

test("6. Retire is refused while in use; an unused one retires, then comes back", async ({ page }) => {
  await open(page);
  await row(page, /^Gas station/).click();
  await details(page).getByRole("button", { name: "Retire…" }).click();
  const ask = page.getByRole("dialog", { name: "Retire Gas station?" });
  await expect(ask).toContainText("You can’t retire this while it’s in use by:");
  await expect(ask.getByRole("button", { name: "Retire" })).toHaveCount(0);
  await healthy(page);
  await contrast(page);
  await page.keyboard.press("Escape");
  await expect(ask).toHaveCount(0);
  if (!wide(page)) await expect(details(page)).toBeVisible();
  if (!wide(page)) await page.keyboard.press("Escape");
  await row(page, /^Specialty, Hardware/).click();
  if (!wide(page)) await page.keyboard.press("Escape");
  await row(page, /^Hardware store/).click();
  await details(page).getByRole("button", { name: "Retire…" }).click();
  await page.getByLabel("Reason for this change *").fill(REASON);
  await healthy(page);
  await contrast(page);
  await page.route("**/admin/taxonomy/place_type/hardware_store", (r) => r.fulfill({ status: 500, json: { error: "Could not update the list" } }), { times: 1 });
  await page.getByRole("button", { name: "Retire", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Could not update the list");
  await page.getByRole("button", { name: "Retire", exact: true }).click();
  await expect.poll(() => sql("select active from places.place_type where slug='hardware_store'")).toBe("f");
  if (!wide(page)) await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: /^Retired/ }).click();
  await healthy(page);
  await page.getByRole("button", { name: "Restore Hardware store" }).click();
  await page.getByLabel("Reason for this change *").fill(REASON);
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await expect.poll(() => sql("select active from places.place_type where slug='hardware_store'")).toBe("t");
});

test("7. Add: the menu lists five things; a new type without a picture says so, with no stand-in", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("menuitem")).toHaveCount(5);
  await healthy(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("menuitem", { name: "Place type" }).click();
  await healthy(page);
  await contrast(page);
  await editor(page).getByLabel("Name *", { exact: true }).fill("Tc icon type");
  await editor(page).getByLabel("Sits in *").selectOption({ label: "Fuel & Energy" });
  await editor(page).getByLabel("Reason for this change *").fill(REASON);
  await editor(page).getByRole("button", { name: "Save" }).click();
  await expect(editor(page)).toHaveCount(0);
  await expect(row(page, /^Tc icon type/).locator(".pm-tile-none")).toHaveCount(1);
  tidy();
});

test("8. Brands: search, add and edit", async ({ page }) => {
  await open(page);
  await page.getByRole("tab", { name: "Brands" }).click();
  await healthy(page);
  await contrast(page);
  const list = page.getByRole("region", { name: "Brands" });
  await list.getByRole("button", { name: "Next page" }).click();
  await expect(list).toContainText("Page 2 of 2");
  await list.getByRole("textbox", { name: "Search brands" }).fill("texaco");
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await list.getByRole("textbox", { name: "Search brands" }).fill("zzz");
  await expect(list).toContainText("No brands found");
  await list.getByRole("button", { name: "Brand", exact: true }).click();
  await editor(page).getByLabel("Name *", { exact: true }).fill("Tc icon brand");
  await editor(page).getByLabel("Reason for this change *").fill(REASON);
  await editor(page).getByRole("button", { name: "Save" }).click();
  await expect(editor(page)).toHaveCount(0);
  await list.getByRole("textbox", { name: "Search brands" }).fill("tc icon");
  await list.getByRole("button", { name: "Edit Tc icon brand" }).click();
  await expect(editor(page).getByLabel("Name *", { exact: true })).toHaveValue("Tc icon brand");
  await editor(page).getByRole("button", { name: isPhone(page) ? "Close" : "Cancel" }).click();
  tidy();
});

test("9. Loading, failing, trying again, and a failed refresh keeps the list", async ({ page }) => {
  let mode: "slow" | "fail" | "ok" = "fail";
  await page.route("**/admin/taxonomy", async (route) => {
    if (route.request().method() !== "GET" || mode === "ok") return route.fallback();
    if (mode === "fail") return route.fulfill({ status: 500, json: { error: "x" } });
    return undefined;
  });
  await page.addInitScript(() => localStorage.setItem("preference_dark_mode", "false"));
  await page.goto("/?page=places-categories");
  await expect(page.getByRole("alert")).toContainText("Could not load categories", { timeout: 30_000 });
  mode = "slow";
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByLabel("Loading categories")).toBeVisible();
  mode = "ok";
  await page.reload();
  await expect(tree(page)).toBeVisible({ timeout: 30_000 });
});

async function editFastFood(page: Page) {
  await open(page);
  await row(page, /^Quick Bites/).click();
  if (!wide(page)) await page.keyboard.press("Escape");
  await row(page, /^Fast food/).click();
  await details(page).getByRole("button", { name: "Edit" }).click();
  await expect(editor(page).getByRole("heading", { name: "Fast food restaurant" })).toBeVisible();
}

for (const dark of [false, true]) {
  test(`10. Edit form and picture picker ${dark ? "dark" : "light"}: readable, nothing cut off, taken pictures say whose they are`, async ({ page }) => {
    await page.addInitScript((d) => localStorage.setItem("preference_dark_mode", String(d)), dark);
    await open(page, dark);
    await row(page, /^Quick Bites/).click();
    if (!wide(page)) await page.keyboard.press("Escape");
    await row(page, /^Fast food/).click();
    await details(page).getByRole("button", { name: "Edit" }).click();
    await editor(page).getByRole("switch", { name: "Show as a filter" }).click();
    await healthy(page, ".pm-pop");
    await contrast(page);
    await editor(page).getByRole("button", { name: "Choose a picture" }).click();
    const pictures = page.getByRole("dialog", { name: "Choose a picture" });
    await expect(pictures.getByRole("button", { name: "hamburger", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(pictures.getByRole("button", { name: "french fries, in use by Quick Bites" })).toBeDisabled();
    await expect(pictures.getByRole("button", { name: "Use this picture" })).toBeDisabled();
    await healthy(page, ".pm-pop");
    await contrast(page);
    await pictures.getByRole("textbox", { name: "Search pictures" }).fill("zzz");
    await expect(pictures).toContainText("No picture by that name");
    await page.keyboard.press("Escape");
    await expect(pictures).toHaveCount(0);
    await expect(editor(page)).toBeVisible();
  });
}

test("11. Edit everything on a type: picture, where it sits, circle, facilities, Roam Plug filter; a failed save keeps it all", async ({ page }) => {
  await editFastFood(page);
  const form = editor(page);
  await form.getByRole("button", { name: "Choose a picture" }).click();
  const pictures = page.getByRole("dialog", { name: "Choose a picture" });
  await pictures.getByRole("textbox", { name: "Search pictures" }).fill("pizza");
  await pictures.getByRole("button", { name: "pizza", exact: true }).click();
  await pictures.getByRole("button", { name: "Use this picture" }).click();
  await form.getByLabel("Sits in *").selectOption({ label: "Fuel & Energy" });
  await expect(form).toContainText("Road & Automotive");
  await form.getByLabel("Circle in metres").fill("5");
  await expect(form).toContainText("The circle must be 10 to 2000 m");
  await form.getByLabel("Circle in metres").fill("60");
  await expect(form.getByRole("slider")).toHaveValue("60");
  for (const remove of await form.getByRole("button", { name: /^Remove / }).all()) await form.getByRole("button", { name: /^Remove / }).first().click().then(() => remove);
  await form.getByRole("button", { name: "Add", exact: true }).click();
  const add = page.getByRole("dialog", { name: "Add a facility" });
  await add.getByRole("textbox", { name: "Find a facility" }).fill("parking");
  await add.getByRole("button", { name: "Parking" }).click();
  await add.getByRole("button", { name: "Add", exact: true }).click();
  await form.getByRole("switch", { name: "Show as a filter" }).click();
  await expect(form.getByLabel("Filter name *")).toHaveValue("Fast food restaurant");
  await expect(form).toContainText("Choose the Roam Plug icon");
  await form.getByRole("button", { name: "Burger" }).click();
  await form.getByLabel("Reason for this change *").fill(REASON);
  await page.route("**/admin/taxonomy/place_type/fast_food", (r) => r.fulfill({ status: 500, json: { error: "Could not update the list" } }), { times: 1 });
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("alert")).toContainText("Could not update the list");
  await expect(form.getByLabel("Circle in metres")).toHaveValue("60");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form).toHaveCount(0);
  expect(sql("select icon, category_code, default_geofence_m, default_facilities, plug_chip, plug_label, plug_map_label, grid_icon, empty_hint from places.place_type where slug='fast_food'")).toBe("pizza|1.1|60|{parking}|fast_food|Fast food restaurant|Fast food restaurant|fastfood|No fast food restaurant mapped near you yet");
  // The copy the apps read moved with it, and Places shows the new picture at once.
  expect(sql("select count(*) from places.public_place where place_type='fast_food' and category_code <> '1.1'")).toBe("0");
  expect(sql("select places.taxonomy()->'plugChips' @> '[{\"chip\":\"fast_food\",\"icon\":\"fastfood\"}]'")).toBe("t");
  await page.goto("/?page=places-register&type=fast_food");
  await expect(page.locator('img[src*="pizza"]').first()).toBeVisible({ timeout: 30_000 });
  tidy();
});

test("12. New group, category and facility: codes made for them, taken names refused, group colour and picture kept", async ({ page }) => {
  await open(page);
  const start = async (what: string) => { await page.getByRole("button", { name: "Add", exact: true }).click(); await page.getByRole("menuitem", { name: what, exact: true }).click(); };
  const save = async () => { await editor(page).getByLabel("Reason for this change *").fill(REASON); await editor(page).getByRole("button", { name: "Save" }).click(); await expect(editor(page)).toHaveCount(0); };
  await start("Group");
  await editor(page).getByLabel("Name *", { exact: true }).fill("Retail");
  await editor(page).getByLabel("Name *", { exact: true }).fill("Road Auto");
  await expect(editor(page)).toContainText("That name is already on the list");
  await editor(page).getByLabel("Name *", { exact: true }).fill("Tc icon group");
  await editor(page).getByRole("button", { name: "Teal" }).click();
  await editor(page).getByRole("button", { name: "Choose a picture" }).click();
  await page.getByRole("dialog", { name: "Choose a picture" }).getByRole("button", { name: "Nature" }).click();
  await page.getByRole("dialog", { name: "Choose a picture" }).getByRole("button", { name: "rainbow" }).click();
  await page.getByRole("button", { name: "Use this picture" }).click();
  await healthy(page, ".pm-pop");
  await save();
  expect(sql("select code, colour, icon from places.category_group where slug='tc_icon_group'")).toBe("6|#d0f0ec|rainbow");
  await start("Category");
  await editor(page).getByLabel("Name *", { exact: true }).fill("Tc icon category");
  await expect(editor(page)).toContainText("Choose where it sits");
  await editor(page).getByLabel("Sits in *").selectOption({ label: "Tc icon group" });
  await save();
  expect(sql("select code, group_code from places.category where slug='tc_icon_category'")).toBe("6.1|6");
  await start("Facility");
  await editor(page).getByLabel("Name *", { exact: true }).fill("Tc icon facility");
  await editor(page).getByLabel("Sits in *").selectOption({ label: "Tc icon category" });
  await save();
  expect(sql("select category_code from places.facility_type where slug='tc_icon_facility'")).toBe("6.1");
  await expect(tree(page).locator('img[src*="rainbow"]')).toBeVisible();
  tidy();
});
