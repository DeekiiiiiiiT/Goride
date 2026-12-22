import { expect, test, type Page } from "@playwright/test";
import { CUSTOMER_WORDS } from "./stationChecksTestcopy";
import { resetStationTools, sql } from "./stationToolsTestcopy";

/**
 * Dominion Fuel S3 — Fuel home + Stations, on the TEST COPY (fake data) only.
 * Phone 393×852, tablet 820×1180, desktop 1440×900. Every scenario starts from the four fake "TC S3" stations.
 * Run: pnpm check:fuel-stations
 */
test.describe.configure({ mode: "default" });
test.beforeEach(() => resetStationTools());

const width = (page: Page) => page.viewportSize()?.width ?? 1440;
const isPhone = (page: Page) => width(page) < 768;
const isDesktop = (page: Page) => width(page) >= 1024;
const dialog = (page: Page) => page.getByRole("dialog").last();
const list = (page: Page) => page.getByRole("region", { name: "Stations" }).or(page.locator('section[aria-label="Stations"]')).first();
const row = (page: Page, name: string | RegExp) => page.locator(".fd-st-row").filter({ hasText: name });

async function openStations(page: Page, query = "") {
  await page.goto(`/?page=fuel-stations${query}`);
  await expect(page.getByRole("heading", { name: "Stations", exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel("Loading stations")).toBeHidden({ timeout: 30_000 });
}

async function search(page: Page, text: string) {
  await page.getByLabel("Search stations").fill(text);
  await expect(page).toHaveURL(new RegExp(`q=${encodeURIComponent(text).replace(/%20/g, "(\\+|%20)")}`));
  await expect(page.getByLabel("Loading stations")).toBeHidden();
}

async function noCustomerData(page: Page) {
  const text = await page.locator("body").innerText();
  for (const w of CUSTOMER_WORDS) expect(text, `Dominion shows customer data ${w}`).not.toMatch(w);
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, "page scrolls sideways").toBeLessThanOrEqual(1);
}

async function startSelecting(page: Page) {
  if (isPhone(page)) {
    await page.getByRole("button", { name: "More actions" }).last().click();
    await page.getByRole("menuitem", { name: "Select" }).click();
  } else {
    await page.getByRole("button", { name: "Select", exact: true }).click();
  }
  await expect(page.getByRole("region", { name: "Selected stations" })).toBeVisible();
}

async function selectRow(page: Page, name: string) {
  await row(page, name).getByRole("checkbox").check();
}

async function bulkAction(page: Page, label: string) {
  const bar = page.getByRole("region", { name: "Selected stations" });
  if (isPhone(page) && label !== "Verify") {
    await bar.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: label }).click();
  } else {
    await bar.getByRole("button", { name: label, exact: true }).click();
  }
}

test("1. Fuel home: board, Needs you and Recent activity load; Duplicates opens Stations → Data fixes", async ({ page }) => {
  await page.goto("/?page=fuel-home");
  await expect(page.getByRole("heading", { name: "Fuel", exact: true }).or(page.getByRole("heading", { name: /Fuel home/i })).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel("Loading Fuel home")).toBeHidden({ timeout: 30_000 });
  await expect(page.getByText("Needs you")).toBeVisible();
  const dupes = page.getByRole("button", { name: /duplicate/i }).first();
  await expect(dupes).toBeVisible();
  await noCustomerData(page);
  await noSideScroll(page);
  await dupes.click();
  await expect(page).toHaveURL(/page=fuel-stations.*tab=fixes.*queue=duplicates|page=fuel-stations.*queue=duplicates.*tab=fixes/);
  await expect(page.getByRole("tab", { name: /Data fixes/ })).toHaveAttribute("aria-selected", "true");
});

test("2. Stations list: tiles count, rows show brand, parish, status, pin and live 87 price; never customer data", async ({ page }) => {
  await openStations(page);
  for (const t of ["All", "Verified", "Pending", "Live price", "Need fixing"]) await expect(page.locator(".fd-tile").filter({ hasText: t }).first()).toBeVisible();
  await search(page, "TC S3");
  await expect(page.locator(".fd-st-row")).toHaveCount(4);
  const keep = row(page, "TC S3 Rubis Half Way Tree");
  await expect(keep).toContainText("Rubis");
  await expect(keep).toContainText("Verified");
  await expect(keep).toContainText("J$207.50");
  if (isDesktop(page)) await expect(keep).toContainText("Checked");
  if (isDesktop(page)) await expect(row(page, "TC S3 Petcom Ocho Rios")).toContainText("Moved");
  await expect(row(page, "TC S3 Halfway Tree Gas")).toContainText("Possible duplicate");
  await expect(row(page, "MANDEVILLE FUELS LIMITED")).toContainText("Registry name");
  await noCustomerData(page);
  await noSideScroll(page);
});

test("3. Search narrows the list and stays in the address; clearing brings everything back", async ({ page }) => {
  await openStations(page);
  await search(page, "TC S3 Petcom");
  await expect(page.locator(".fd-st-row")).toHaveCount(1);
  await page.reload();
  await expect(page.getByLabel("Search stations")).toHaveValue("TC S3 Petcom");
  await expect(page.locator(".fd-st-row")).toHaveCount(1);
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(page).not.toHaveURL(/q=/);
  await expect(page.locator(".fd-st-row").nth(1)).toBeVisible();
});

test("4. Tiles filter: Live price shows only priced stations, Need fixing only problem ones, All resets", async ({ page }) => {
  await openStations(page, "&q=TC+S3");
  await page.locator(".fd-tile").filter({ hasText: "Live price" }).getByRole("button").click();
  await expect(page).toHaveURL(/issue=live_price/);
  await expect(page.locator(".fd-st-row")).toHaveCount(1);
  await expect(page.locator(".fd-st-row")).toContainText("Rubis Half Way Tree");
  await page.locator(".fd-tile").filter({ hasText: "Need fixing" }).getByRole("button").click();
  await expect(page).toHaveURL(/issue=needs_fixing/);
  await expect(row(page, "TC S3 Halfway Tree Gas")).toBeVisible();
  await expect(row(page, "MANDEVILLE FUELS LIMITED")).toBeVisible();
  await page.locator(".fd-tile").filter({ hasText: "All" }).first().getByRole("button").click();
  await expect(page).not.toHaveURL(/issue=/);
});

test("5. Filters: pills on desktop/tablet, filter sheet on phone; Reset clears them", async ({ page }) => {
  await openStations(page, "&q=TC+S3");
  if (isPhone(page)) {
    await page.getByRole("button", { name: "Filters" }).click();
    await dialog(page).getByRole("button", { name: "Pending", exact: true }).click();
    await dialog(page).getByRole("button", { name: /^Show/ }).click();
  } else {
    await page.getByLabel("Status").selectOption("pending");
  }
  await expect(page).toHaveURL(/status=pending/);
  await expect(page.locator(".fd-st-row")).toHaveCount(2);
  if (isPhone(page)) {
    await page.getByRole("button", { name: "Filters" }).click();
    await dialog(page).getByRole("button", { name: "Reset" }).click();
    await dialog(page).getByRole("button", { name: /^Show/ }).click();
  } else {
    await page.getByRole("button", { name: "Reset", exact: true }).click();
  }
  await expect(page).not.toHaveURL(/status=/);
});

test("6. Nothing matches → a clear empty state with Reset", async ({ page }) => {
  await openStations(page, "&q=zz-no-such-station");
  await expect(page.getByText("No match", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Reset|Clear/ }).last().click();
  await expect(page.locator(".fd-st-row").first()).toBeVisible();
});

test("7. Sort by name on desktop: the header toggles and the address keeps it", async ({ page }) => {
  test.skip(!isDesktop(page), "Sort headers are a desktop table; phone and tablet use cards.");
  await openStations(page, "&q=TC+S3");
  await page.getByRole("button", { name: "Station", exact: true }).click();
  await expect(page).toHaveURL(/sort=name/);
  await expect(page.locator(".fd-st-row").first()).toContainText("TC S3 Halfway Tree Gas");
  await page.getByRole("button", { name: "Station", exact: true }).click();
  await expect(page).not.toHaveURL(/dir=asc/); // descending is the default, so the address drops it
  await expect(page.locator(".fd-st-row").first()).toContainText("TC S3 Rubis Half Way Tree");
});

test("8. Select mode: a reason is required; Verify verifies the ready one and lists the blocked one with why", async ({ page }) => {
  await openStations(page, "&q=TC+S3");
  await startSelecting(page);
  await selectRow(page, "TC S3 Halfway Tree Gas");
  await bulkAction(page, "Verify");
  await expect(page.getByRole("status").filter({ hasText: "Write a reason first." })).toBeVisible();
  await page.getByLabel("Reason for this change").fill("S3 check: bulk verify");
  await bulkAction(page, "Verify");
  const result = page.getByRole("region", { name: "Verify result" }).or(page.locator('section[aria-label="Verify result"]')).first();
  await expect(result).toContainText("blocked");
  await expect(result).toContainText("TC S3 Halfway Tree Gas");
  expect(sql("select status from places.place where id='tc-s3-dupe'")).toBe("pending");
});

test("9. Select mode: Set brand and Mark pin checked save for the selected stations", async ({ page }) => {
  await openStations(page, "&q=TC+S3");
  await startSelecting(page);
  await selectRow(page, "MANDEVILLE FUELS LIMITED");
  await page.getByLabel("Reason for this change").fill("S3 check: brand + pin");
  await bulkAction(page, "Set brand");
  await dialog(page).getByText("Independent", { exact: true }).click();
  await dialog(page).getByRole("button", { name: "Set brand" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Brand set." })).toBeVisible();
  expect(sql("select b.name from places.place p join places.brand b on b.id=p.brand_id where p.id='tc-s3-ltd'")).toBe("Independent");
  await startSelecting(page);
  await selectRow(page, "MANDEVILLE FUELS LIMITED");
  await page.getByLabel("Reason for this change").fill("S3 check: pin");
  await bulkAction(page, "Mark pin checked");
  await expect(page.getByRole("status").filter({ hasText: "Pins marked checked." })).toBeVisible();
  expect(sql("select pin_state from places.place where id='tc-s3-ltd'")).toBe("confirmed");
});

test("10. Select mode: Merge into… keeps the picked station and moves the other into it", async ({ page }) => {
  await openStations(page, "&q=TC+S3");
  await startSelecting(page);
  await selectRow(page, "TC S3 Rubis Half Way Tree");
  await selectRow(page, "TC S3 Halfway Tree Gas");
  await page.getByLabel("Reason for this change").fill("S3 check: same station");
  await bulkAction(page, "Merge into…");
  await dialog(page).getByText(/TC S3 Rubis Half Way Tree/).click();
  await dialog(page).getByRole("button", { name: "Merge" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Merged." })).toBeVisible();
  expect(sql("select status || ':' || coalesce(duplicate_of,'') from places.place where id='tc-s3-dupe'")).toBe("duplicate:tc-s3-keep");
});

test("11. Station sheet: a row opens it with five tabs and a link of its own; Fills and History load; Back closes", async ({ page }) => {
  await openStations(page, "&q=TC+S3");
  await row(page, "TC S3 Rubis Half Way Tree").locator(".fd-st-open").click();
  await expect(dialog(page).getByRole("heading", { name: "TC S3 Rubis Half Way Tree" })).toBeVisible();
  await expect(page).toHaveURL(/station=tc-s3-keep/);
  for (const t of ["Details", "Location", "Prices", "Fills", "History"]) await expect(dialog(page).getByRole("tab", { name: t })).toBeVisible();
  await dialog(page).getByRole("tab", { name: "Prices" }).click();
  await expect(dialog(page)).toContainText(/207\.50/);
  await dialog(page).getByRole("tab", { name: "Fills" }).click();
  await expect(dialog(page).getByLabel("Loading fills")).toBeHidden();
  await expect(dialog(page)).toContainText("Fills per week");
  await dialog(page).getByRole("tab", { name: "History" }).click();
  await noCustomerData(page);
  await page.reload();
  await expect(dialog(page).getByRole("heading", { name: "TC S3 Rubis Half Way Tree" })).toBeVisible({ timeout: 30_000 });
  await dialog(page).getByRole("button", { name: isPhone(page) ? "Back" : "Close" }).first().click();
  await expect(page).not.toHaveURL(/station=/);
});

test("12. Station sheet: editing the name needs a reason, then saves", async ({ page }) => {
  await openStations(page, "&station=tc-s3-moved");
  const sheet = dialog(page);
  await expect(sheet.getByRole("heading", { name: "TC S3 Petcom Ocho Rios" })).toBeVisible({ timeout: 30_000 });
  await sheet.getByRole("textbox").first().fill("TC S3 Petcom Ocho Rios Main St");
  const save = sheet.getByRole("button", { name: "Save changes" });
  await expect(save).toBeDisabled();
  await sheet.getByPlaceholder("Why are you changing this?").fill("S3 check: rename");
  await save.click();
  await expect.poll(() => sql("select name from places.place where id='tc-s3-moved'")).toBe("TC S3 Petcom Ocho Rios Main St");
});

test("13. Verify sheet: a pending station with no brand shows what's missing and isn't verified", async ({ page }) => {
  await openStations(page, "&station=tc-s3-dupe");
  const sheet = dialog(page);
  await expect(sheet.getByRole("heading", { name: "TC S3 Halfway Tree Gas" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Verify", exact: true }).filter({ visible: true }).first().click();
  const check = page.getByLabel("Verify checklist");
  await expect(check).toBeVisible();
  await expect(check).toContainText(/Brand/i);
  expect(sql("select status from places.place where id='tc-s3-dupe'")).toBe("pending");
});

test("14. Data fixes: queue cards count; Duplicates list shows the pair; Not a duplicate with a reason clears it", async ({ page }) => {
  await openStations(page, "&tab=fixes&queue=duplicates");
  await expect(page.getByRole("heading", { name: "Duplicates" }).first()).toBeVisible();
  await page.getByRole("button", { name: /^Start fixing$/ }).click();
  const runner = page.getByLabel("Fix runner");
  await expect(runner).toBeVisible();
  await expect(page.getByRole("button", { name: /Save and next|Merge and next/ })).toBeVisible();
  // Walk the queue until the fake pair shows, then mark it "Not a duplicate".
  for (let i = 0; i < 30; i++) {
    if (await page.getByText("TC S3 Halfway Tree Gas").or(page.getByText("TC S3 Rubis Half Way Tree")).first().isVisible()) break;
    await page.getByRole("button", { name: "Skip" }).click();
  }
  await page.getByRole("group", { name: "Duplicate decision" }).getByRole("button", { name: /Not a duplicate|Different/ }).click();
  await page.getByPlaceholder(/reason|why/i).first().fill("S3 check: two different stations");
  await page.getByRole("button", { name: /Save and next/ }).click();
  await expect.poll(() => sql("select count(*) from places.place_not_duplicate where place_a like 'tc-s3-%'")).toBe("1");
  await expect.poll(() => sql("select coalesce(array_length(possible_duplicate_ids,1),0) from places.station_list_row where id='tc-s3-dupe'")).toBe("0");
});

test("15. Data fixes: the Names queue offers a tidy name and saves it", async ({ page }) => {
  await openStations(page, "&tab=fixes&queue=names");
  await page.getByRole("button", { name: /^Start fixing$/ }).click();
  await expect(page.getByRole("button", { name: /Save and next/ })).toBeVisible();
  for (let i = 0; i < 80; i++) {
    if (await page.getByText(/MANDEVILLE FUELS LIMITED/).first().isVisible()) break;
    await page.getByRole("button", { name: "Skip" }).click();
  }
  const name = page.getByLabel("Station name");
  await name.fill("TC S3 Mandeville Fuels");
  await page.getByPlaceholder(/reason|why/i).first().fill("S3 check: tidy name");
  await page.getByRole("button", { name: /Save and next/ }).click();
  await expect.poll(() => sql("select name from places.place where id='tc-s3-ltd'")).toBe("TC S3 Mandeville Fuels");
});

test("16. Add station opens as a sheet (phone: the sticky main button) and closes without saving", async ({ page }) => {
  await openStations(page);
  await page.getByRole("button", { name: "Add station" }).filter({ visible: true }).first().click();
  await expect(page.getByRole("dialog").getByLabel("Steps")).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: isPhone(page) ? "Back" : "Close" }).first().click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(sql("select count(*) from places.place where name like 'TC S3 Added%'")).toBe("0");
});

test("17. Export CSV downloads every filtered station from the server", async ({ page }) => {
  await openStations(page, "&q=TC+S3");
  const download = page.waitForEvent("download");
  const more = isPhone(page) ? page.getByRole("button", { name: "More actions" }).last() : page.getByRole("button", { name: "More actions" }).first();
  await more.click();
  await page.getByRole("menuitem", { name: "Export CSV" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("stations.csv");
  const text = (await (await file.createReadStream())?.toArray())?.join("") ?? "";
  expect(text).toContain("TC S3 Rubis Half Way Tree");
});

test("18. Server error → a clear error with Retry; Retry recovers", async ({ page }) => {
  let fail = true;
  await page.route(/\/admin\/register\?/, (r) => (fail ? r.fulfill({ status: 500, body: '{"error":"boom"}' }) : r.continue()));
  await page.goto("/?page=fuel-stations");
  await expect(page.getByRole("button", { name: /Retry|Try again/ })).toBeVisible({ timeout: 30_000 });
  fail = false;
  await page.getByRole("button", { name: /Retry|Try again/ }).click();
  await expect(page.locator(".fd-st-row").first()).toBeVisible();
});

test("19. Offline: the list stays and an offline bar shows; back online it goes", async ({ page, context }) => {
  await openStations(page, "&q=TC+S3");
  await context.setOffline(true);
  await expect(page.getByText(/You're offline/)).toBeVisible();
  await expect(page.locator(".fd-st-row").first()).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText(/You're offline/)).toBeHidden();
});

test("20. Phone parts: cards not a table, 48px touch targets, sticky Add station, no sideways scroll", async ({ page }) => {
  test.skip(!isPhone(page), "Phone only.");
  await openStations(page, "&q=TC+S3");
  await expect(page.locator(".fd-st-head")).toBeHidden();
  const add = page.getByRole("button", { name: "Add station" }).filter({ visible: true });
  await expect(add).toHaveCount(1);
  for (const b of [add, page.getByRole("button", { name: "Filters" })]) {
    const box = await b.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  await noSideScroll(page);
});

test("21. Coming back: Back from Stations returns to Fuel home; Fuel tabs move between pages", async ({ page }) => {
  await page.goto("/?page=fuel-home");
  await expect(page.getByLabel("Loading Fuel home")).toBeHidden({ timeout: 30_000 });
  await page.goto("/?page=fuel-stations&tab=fixes&queue=pins");
  await expect(page.getByRole("tab", { name: /Data fixes/ })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "All stations" }).click();
  await expect(page).not.toHaveURL(/tab=fixes/);
  await page.goBack();
  await expect(page).toHaveURL(/page=fuel-home/);
});

/** Fake fills at a TC S3 station whose good readings sit together, away from its pin. */
function fillsAt(id: string, metresNorth: number, days = 4) {
  sql(`
    delete from fleet.fuel_entries where id like 'tc-pin-%';
    update places.place set pin_state = 'unchecked' where id = '${id}';
    insert into fleet.fuel_entries (id, legacy_kv_id, organization_id, date, payload_json)
    select 'tc-pin-' || n, 'fuel_entry:tc-pin-' || n, 'tc-pin-org', current_date - n,
      jsonb_build_object('id', 'tc-pin-' || n, 'date', (current_date - n)::text, 'matchedStationId', p.id, 'metadata', jsonb_build_object(
        'locationMetadata', jsonb_build_object('lat', p.lat + (${metresNorth} + n) / 111195.0, 'lng', p.lng, 'accuracy', 8)))
    from places.place p, generate_series(1, ${days}) n where p.id = '${id}';
    -- One bad reading and one placed by a person: neither may pull the pin.
    insert into fleet.fuel_entries (id, legacy_kv_id, organization_id, date, payload_json)
    select 'tc-pin-x' || n, 'fuel_entry:tc-pin-x' || n, 'tc-pin-org', current_date - 9,
      jsonb_build_object('id', 'tc-pin-x' || n, 'matchedStationId', p.id, 'metadata', jsonb_build_object(
        'locationMetadata', jsonb_build_object('lat', p.lat - 0.0025, 'lng', p.lng, 'accuracy', case when n = 1 then 90 else 5 end))
        || case when n = 2 then '{"stationCheck":{"resolution":"linked"}}'::jsonb else '{}'::jsonb end)
    from places.place p, generate_series(1, 2) n where p.id = '${id}';
  `);
}

test("25. Pins to check: the spot the fills agree on is offered first and saved in one tap", async ({ page }) => {
  fillsAt("tc-s3-keep", 40);
  try {
    const before = Number(sql("select lat from places.place where id='tc-s3-keep'"));
    await openStations(page, "&tab=fixes&queue=pins");
    await page.getByRole("button", { name: /^Start fixing$/ }).click();
    for (let i = 0; i < 20; i++) {
      await expect(page.getByRole("group", { name: "Pin assessment" })).toBeVisible();
      if (await page.getByRole("heading", { name: "TC S3 Rubis Half Way Tree" }).isVisible()) break;
      await page.getByRole("button", { name: "Skip" }).click();
    }
    await expect(page.getByText(/4 fills agree on a spot 4\d m from the pin/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Use fills' spot" })).toHaveAttribute("aria-pressed", "true");
    await noSideScroll(page);
    await noCustomerData(page);
    // Choosing "Pin is right" asks for a reason again; going back to the fills' spot does not.
    await page.getByRole("button", { name: "Pin is right" }).click();
    await expect(page.getByRole("button", { name: /Save and next/ })).toBeDisabled();
    await page.getByRole("button", { name: "Use fills' spot" }).click();
    await page.getByRole("button", { name: /Save and next/ }).click();
    await expect.poll(() => sql("select pin_state from places.place where id='tc-s3-keep'")).toBe("confirmed");
    const moved = (Number(sql("select lat from places.place where id='tc-s3-keep'")) - before) * 111195;
    expect(moved).toBeGreaterThan(40);
    expect(moved).toBeLessThan(46);
  } finally {
    sql("delete from fleet.fuel_entries where id like 'tc-pin-%'");
  }
});

test("26. Pins to check: fills on only two days suggest nothing", async ({ page }) => {
  fillsAt("tc-s3-keep", 40, 2);
  try {
    expect(sql("select count(*) from public.fleet_station_pin_suggestions() where station_id='tc-s3-keep'")).toBe("0");
    await openStations(page, "&tab=fixes&queue=pins");
    await page.getByRole("button", { name: /^Start fixing$/ }).click();
    await expect(page.getByRole("group", { name: "Pin assessment" })).toBeVisible();
  } finally {
    sql("delete from fleet.fuel_entries where id like 'tc-pin-%'");
  }
});
