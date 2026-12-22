import { expect, test, type Page } from "@playwright/test";
import { CUSTOMER_WORDS, checkIdFor, fill, resetStationChecks, runJob, sql } from "./stationChecksTestcopy";

/**
 * Dominion Fuel S1 — Station checks, on the TEST COPY (fake data), phone 393×852 and desktop 1440×900.
 * Every scenario starts from the three fake held fills (Kenny-style outside fence, pending station, no station).
 * Run: pnpm check:station-checks
 */
test.describe.configure({ mode: "serial" });
test.beforeEach(async () => {
  await resetStationChecks();
});

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

async function openChecks(page: Page, query = "") {
  await page.goto(`/?page=fuel-station-checks${query}`);
  await expect(page.getByRole("heading", { name: "Station checks" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel("Loading station checks")).toBeHidden({ timeout: 30_000 });
}

const sheet = (page: Page) => page.getByRole("dialog").last();
const rowFor = (page: Page, text: RegExp) => page.getByRole("list", { name: "Open station checks" }).getByRole("button").filter({ hasText: text });

async function noCustomerData(page: Page) {
  const text = await page.locator("body").innerText();
  for (const w of CUSTOMER_WORDS) expect(text, `Dominion shows customer data ${w}`).not.toMatch(w);
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, "page scrolls sideways").toBeLessThanOrEqual(1);
}

test("1. Menu: Fuel → Station checks opens the inbox with the right counts", async ({ page }) => {
  await page.goto("/?page=fuel-home");
  if (!isPhone(page)) {
    await page.goto("/?page=fuel-station-checks");
  }
  await openChecks(page);
  const board = page.getByLabel("Summary");
  await expect(board.getByText("Open checks").locator("..")).toContainText("3");
  await expect(board.getByText("Fills waiting").locator("..")).toContainText("3");
  await expect(page.getByRole("list", { name: "Open station checks" }).getByRole("button")).toHaveCount(3);
  await noSideScroll(page);
});

test("2. Rows show why, nearest station and distance, never a driver, car or amount", async ({ page }) => {
  await openChecks(page);
  const kenny = rowFor(page, /Outside a station's fence/);
  await expect(kenny).toContainText("TC Buds Old Harbour Road");
  await expect(kenny).toContainText(/2\d\d m/);
  await expect(kenny).toContainText("1 fill");
  await expect(rowFor(page, /At a pending station/)).toContainText("TC Total Spanish Town");
  await expect(rowFor(page, /No station near/)).toContainText("No station within 1 km");
  await noCustomerData(page);
});

test("3. Filter by why (chips on desktop, Filter sheet on phone), then back to all", async ({ page }) => {
  await openChecks(page);
  if (isPhone(page)) {
    await page.getByRole("button", { name: /^Filter/ }).click();
    await sheet(page).locator(".fd-chip", { hasText: /^No station near/ }).filter({ visible: true }).click();
    await sheet(page).getByRole("button", { name: /^Show \d+ checks?$/ }).click();
  } else {
    await page.locator(".fd-chip", { hasText: /^No station near/ }).filter({ visible: true }).click();
  }
  await expect(page.getByRole("list", { name: "Open station checks" }).getByRole("button")).toHaveCount(1);
  await expect(page).toHaveURL(/why=no_station/);
  if (isPhone(page)) await page.getByRole("button", { name: "Clear filter" }).click();
  else await page.getByRole("button", { name: /^All( \d+)?$/ }).click();
  await expect(page.getByRole("list", { name: "Open station checks" }).getByRole("button")).toHaveCount(3);
});

test("4. Sort: oldest first is kept in the address", async ({ page }) => {
  test.skip(isPhone(page), "Phone sorts inside the Filter sheet (scenario 3 covers the sheet)");
  await openChecks(page);
  await page.getByLabel("Sort").filter({ visible: true }).selectOption("oldest");
  await expect(page).toHaveURL(/sort=oldest/);
  await expect(page.getByRole("list", { name: "Open station checks" }).getByRole("button")).toHaveCount(3);
});

test("5. Check sheet: map, stations within 1 km, GPS facts; Escape closes it", async ({ page }) => {
  await openChecks(page);
  await rowFor(page, /Outside a station's fence/).click();
  const s = sheet(page);
  await expect(s.getByRole("heading", { name: "Near TC Buds Old Harbour Road" })).toBeVisible();
  await expect(s.getByRole("img", { name: /Map of the fill spot/ })).toBeVisible();
  await expect(s.getByRole("list", { name: "Nearby stations" }).getByText("TC Buds Old Harbour Road")).toBeVisible();
  await expect(s.getByText("GPS ± 8 m")).toBeVisible();
  await expect(s.getByText("No pump photo with these fills.")).toBeVisible();
  await expect(page).toHaveURL(/check=/);
  await noCustomerData(page);
  await page.keyboard.press("Escape");
  await expect(s.getByRole("heading", { name: "Near TC Buds Old Harbour Road" })).toBeHidden();
});

test("6. It's this station: needs a reason, links the fill, releases it to its company", async ({ page }) => {
  const id = checkIdFor("tc-fuel-held-1");
  await openChecks(page, `&check=${id}`);
  await sheet(page).getByRole("button", { name: "It's this station" }).click();
  const a = sheet(page);
  await expect(a.getByRole("heading", { name: "Link to a station" })).toBeVisible();
  await expect(a.getByRole("radio", { name: /TC Buds Old Harbour Road/ })).toBeChecked();
  const save = a.getByRole("button", { name: /^Link and release/ });
  await expect(save).toBeDisabled();
  await a.getByLabel("Reason").fill("Canopy in the photo matches Buds; driver was at the far pumps");
  await save.click();
  await expect(page.locator(".fd-toast")).toContainText("Check closed. Released 1 fill.");
  await expect(page.getByRole("list", { name: "Open station checks" }).getByRole("button")).toHaveCount(2);
  expect(sql(`select status || '/' || resolution || '/' || resolved_place_id from places.station_check where id = '${id}'`)).toBe("closed/linked/tc-station-buds");
  expect(Number(sql(`select count(*) from places.place_alias where place_id = 'tc-station-buds'`))).toBe(1);

  // The release job hands the fill back: linked, no station line, same amount.
  await runJob("station-check-release");
  const tx = fill("tc-fuel-held-1");
  const m = tx.metadata as Record<string, unknown>;
  expect(m.stationGateHold).toBe(false);
  expect(tx.amount).toBe(-3500);
  expect(String((tx as { matchedStationId?: string }).matchedStationId ?? m.matchedStationId)).toBe("tc-station-buds");
  expect(JSON.stringify((m.autoApproveCheck as Record<string, unknown>)?.problems ?? [])).not.toMatch(/station/i);
});

test("7. Verify this station: blocked until the checklist passes (brand, checked pin)", async ({ page }) => {
  const id = checkIdFor("tc-fuel-held-2");
  await openChecks(page, `&check=${id}`);
  const s = sheet(page);
  await expect(s.getByText(/Before it can be verified: .*Brand.*Pin checked/)).toBeVisible();
  await s.getByRole("button", { name: "Verify this station" }).click();
  const a = sheet(page);
  await expect(a.getByRole("alert")).toContainText("Missing: ");
  await a.getByLabel("Reason").fill("Looked right");
  await expect(a.getByRole("button", { name: "Verify", exact: true })).toBeDisabled();
  expect(sql(`select status from places.place where id = 'tc-station-total'`)).toBe("pending");
});

test("8. Verify this station after the fixes: verified through the one gate, fill released", async ({ page }) => {
  sql(`update places.place set brand_id = (select id from places.brand where name = 'TotalEnergies'), pin_state = 'confirmed' where id = 'tc-station-total'`);
  const id = checkIdFor("tc-fuel-held-2");
  await openChecks(page, `&check=${id}`);
  await sheet(page).getByRole("button", { name: "Verify this station" }).click();
  const a = sheet(page);
  await a.getByLabel("Reason").fill("Visited: canopy and pumps match, brand TotalEnergies");
  await a.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(page.locator(".fd-toast")).toContainText("Released 1 fill");
  expect(sql(`select status from places.place where id = 'tc-station-total'`)).toBe("verified");
});

test("9. Not a fuel station: closes the check; the company sees why", async ({ page }) => {
  const id = checkIdFor("tc-fuel-held-3");
  await openChecks(page, `&check=${id}`);
  if (isPhone(page)) {
    await sheet(page).getByRole("button", { name: "More actions" }).click();
    await sheet(page).getByRole("button", { name: /Not a fuel station/ }).click();
  } else {
    await sheet(page).getByRole("button", { name: /Not a fuel station/ }).click();
  }
  const a = sheet(page);
  await a.getByLabel("Reason").fill("Private yard tank, not a station");
  await a.getByRole("button", { name: "Close check" }).click();
  await expect(page.locator(".fd-toast")).toContainText("Released 1 fill");
  await runJob("station-check-release");
  const m = fill("tc-fuel-held-3").metadata as Record<string, unknown>;
  expect(m.stationGateHold).toBe(false);
  expect(JSON.stringify((m.autoApproveCheck as Record<string, unknown>).problems)).toContain("Roam couldn't match this fill to a station");
});

test("10. Add a new station here: name and brand required; new station is verified", async ({ page }) => {
  test.skip(isPhone(page), "Same sheet on phone; scenario 9 covers the phone ⋯ menu");
  const id = checkIdFor("tc-fuel-held-3");
  await openChecks(page, `&check=${id}`);
  await sheet(page).getByRole("button", { name: /Add a new station here/ }).click();
  const a = sheet(page);
  await a.getByLabel("Reason").fill("New Texaco on the main road");
  const save = a.getByRole("button", { name: "Add and verify" });
  await expect(save).toBeDisabled();
  await a.getByLabel("Name", { exact: true }).fill("TC Added Texaco Bog Walk");
  await a.getByLabel("Brand").selectOption({ label: "Texaco" });
  await save.click();
  await expect(page.locator(".fd-toast")).toContainText("Released 1 fill");
  expect(sql(`select status || '/' || pin_state from places.place where name = 'TC Added Texaco Bog Walk'`)).toBe("verified/confirmed");
});

test("10b. Phone: Add station goes Where → What → Check, then verifies", async ({ page }) => {
  test.skip(!isPhone(page), "Desktop shows the whole ticket at once (scenario 10)");
  const id = checkIdFor("tc-fuel-held-3");
  await openChecks(page, `&check=${id}`);
  await sheet(page).getByRole("button", { name: "More actions" }).click();
  await sheet(page).getByRole("button", { name: /Add a new station here/ }).click();
  const a = sheet(page);
  await expect(a.getByRole("heading", { name: "Add station" })).toBeVisible();
  await expect(a.getByText("No station within 150 m")).toBeVisible();
  await a.getByRole("button", { name: "Next" }).click();
  const next = a.getByRole("button", { name: "Next" });
  await expect(next).toBeDisabled();
  await a.getByLabel("Name", { exact: true }).fill("TC Added Phone Texaco");
  await a.getByLabel("Brand").selectOption({ label: "Texaco" });
  await next.click();
  await expect(a.getByText("Readiness checklist")).toBeVisible();
  await a.getByLabel("Reason").fill("New Texaco on the main road");
  await a.getByRole("button", { name: "Add and verify" }).click();
  await expect(page.locator(".fd-toast")).toContainText("Released 1 fill");
  expect(sql(`select status from places.place where name = 'TC Added Phone Texaco'`)).toBe("verified");
});

test("11. Server error: plain message and Try again", async ({ page }) => {
  await page.route("**/explorer/admin/station-checks*", (r) => r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"Couldn\'t load station checks"}' }));
  await page.goto("/?page=fuel-station-checks");
  await expect(page.getByRole("alert")).toContainText("Couldn't load station checks");
  await page.unroute("**/explorer/admin/station-checks*");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("list", { name: "Open station checks" }).getByRole("button")).toHaveCount(3);
});

test("12. Offline while acting: nothing changes and it says so", async ({ page, context }) => {
  const id = checkIdFor("tc-fuel-held-1");
  await openChecks(page, `&check=${id}`);
  await sheet(page).getByRole("button", { name: "It's this station" }).click();
  await sheet(page).getByLabel("Reason").fill("test");
  await context.setOffline(true);
  await sheet(page).getByRole("button", { name: /^Link and release/ }).click();
  await expect(sheet(page).getByRole("alert")).toContainText("offline");
  await context.setOffline(false);
  expect(sql(`select status from places.station_check where id = '${id}'`)).toBe("open");
});

test("13. Empty: when every check is closed, the inbox says so", async ({ page }) => {
  sql(`update places.station_check set status = 'closed', resolution = 'withdrawn', resolved_at = now(), reason = 'test'
       where status = 'open' and id in (select check_id from places.station_check_item where ref_id like 'tc-fuel-held-%')`);
  const others = Number(sql(`select count(*) from places.station_check where status = 'open'`));
  test.skip(others > 0, "Another open check exists on the test copy");
  await openChecks(page);
  await expect(page.getByText("No stations to check")).toBeVisible();
});

test("14. Old Resolution Queue link opens Station checks; Station database has no queue tab", async ({ page }) => {
  await page.goto("/?page=fuel-stations&tab=resolution-queue");
  await expect(page.getByRole("heading", { name: "Station checks" })).toBeVisible({ timeout: 30_000 });
  await page.goto("/?page=fuel-stations");
  await expect(page.getByRole("heading", { name: "Stations", exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Resolution Queue")).toHaveCount(0);
  await page.getByRole("button", { name: "Station checks", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Station checks" })).toBeVisible();
});

test("15. Coming back: a check link survives a reload", async ({ page }) => {
  const id = checkIdFor("tc-fuel-held-1");
  await openChecks(page, `&check=${id}`);
  await page.reload();
  await expect(sheet(page).getByRole("heading", { name: "Near TC Buds Old Harbour Road" })).toBeVisible({ timeout: 30_000 });
});

test("16. No GPS on the fills: find the station by name and link it (no alias)", async ({ page }) => {
  const id = checkIdFor("tc-fuel-held-3");
  sql(`update places.station_check set lat = null, lng = null, accuracy_m = null, why = 'gps_unclear' where id = '${id}'`);
  await openChecks(page, `&check=${id}`);
  await expect(sheet(page).getByText(/No GPS spot on these fills/)).toBeVisible();
  await sheet(page).getByRole("button", { name: "It's this station" }).click();
  const a = sheet(page);
  await expect(a.getByText("Add this spot as a GPS alias")).toHaveCount(0);
  await a.getByLabel("Find a station by name").fill("Buds Old");
  await a.getByRole("radio", { name: /TC Buds Old Harbour Road/ }).check();
  // New search words: the picked station stays on the list and stays picked (what is saved is on screen).
  await a.getByLabel("Find a station by name").fill("zzzz no such station");
  await expect(a.getByRole("radio", { name: /TC Buds Old Harbour Road/ })).toBeChecked({ timeout: 5_000 });
  await a.getByLabel("Reason").fill("Receipt header says Buds Old Harbour Road");
  await a.getByRole("button", { name: /^Link and release/ }).click();
  await expect(page.locator(".fd-toast")).toContainText("Check closed. Released 1 fill.");
  expect(sql(`select status || '/' || resolution || '/' || resolved_place_id from places.station_check where id = '${id}'`)).toBe("closed/linked/tc-station-buds");
  await runJob("station-check-release");
  expect((fill("tc-fuel-held-3").metadata as Record<string, unknown>).stationGateHold).toBe(false);
});

test("17. A fill that failed to go back 8 times shows a warning; Try again sends it", async ({ page }) => {
  const id = checkIdFor("tc-fuel-held-1");
  sql(`select places.resolve_station_check('${id}', 'linked', 'tc-station-buds', 'Canopy matches', null, '{}')`);
  sql(`update places.station_check_release r set attempts = 8, dead_at = now() from places.station_check_item i where i.id = r.item_id and i.check_id = '${id}'`);
  await openChecks(page);
  const banner = page.getByRole("alert").filter({ hasText: "couldn't go back" });
  await expect(banner).toContainText("1 fill couldn't go back to its company");
  await banner.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator(".fd-toast")).toContainText("Trying again for 1 fill.");
  await runJob("station-check-release");
  expect((fill("tc-fuel-held-1").metadata as Record<string, unknown>).stationGateHold).toBe(false);
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "couldn't go back" })).toHaveCount(0);
});

test("18. A page past the end (old link, or the last check on a page closed) goes back to a real page", async ({ page }) => {
  await openChecks(page, "&p=5");
  await expect(rowFor(page, /TC Buds Old Harbour Road/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("No stations to check")).toHaveCount(0);
  expect(new URL(page.url()).searchParams.get("p")).toBeNull();
});

test("19. The fill's exact spot: Google Maps, Street View and Copy link", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const id = checkIdFor("tc-fuel-held-1");
  const [lat, lng] = sql(`select lat || ',' || lng from places.station_check where id = '${id}'`).split(",").map(Number);
  await openChecks(page, `&check=${id}`);
  const spot = sheet(page).getByRole("group", { name: "Fill spot" });
  await expect(spot).toContainText(`${lat.toFixed(6)}, ${lng.toFixed(6)}`);
  const at = encodeURIComponent(`${lat},${lng}`);
  const map = spot.getByRole("link", { name: "Open in Google Maps" });
  await expect(map).toHaveAttribute("href", `https://www.google.com/maps/search/?api=1&query=${at}`);
  await expect(map).toHaveAttribute("target", "_blank");
  await expect(spot.getByRole("link", { name: "Street View" })).toHaveAttribute("href", new RegExp(`viewpoint=${at}$`));
  for (const b of await spot.locator(".fd-btn").all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(isPhone(page) ? 48 : 44);
  await spot.getByRole("button", { name: "Copy link" }).click();
  await expect(spot.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await map.getAttribute("href"));
  await noSideScroll(page);
});

test("20. No GPS on the fill: no map buttons to a made-up spot", async ({ page }) => {
  const id = checkIdFor("tc-fuel-held-3");
  sql(`update places.station_check set lat = null, lng = null where id = '${id}'`);
  await openChecks(page, `&check=${id}`);
  await expect(sheet(page).getByRole("heading", { name: "Nearby stations" })).toBeVisible();
  await expect(sheet(page).getByRole("group", { name: "Fill spot" })).toHaveCount(0);
});

async function openAdd(page: Page) {
  if (isPhone(page)) await sheet(page).getByRole("button", { name: "More actions" }).click();
  await sheet(page).getByRole("button", { name: /Add a new station here/ }).click();
  return sheet(page);
}

/** Phone: the ticket is three steps; desktop shows it all at once. */
async function finishAdd(page: Page, name: string) {
  const a = sheet(page);
  if (isPhone(page)) await a.getByRole("button", { name: "Next" }).click();
  await a.getByLabel("Name", { exact: true }).fill(name);
  await a.getByLabel("Brand").selectOption({ label: "Texaco" });
  if (isPhone(page)) await a.getByRole("button", { name: "Next" }).click();
  await a.getByLabel("Reason").fill("Sign in the pump photo; spot from Google Maps");
  await a.getByRole("button", { name: "Add and verify" }).click();
}

test("21. The phone was somewhere else: the reason shows, and the station is added where its plus code is", async ({ page }) => {
  const id = checkIdFor("tc-fuel-held-3");
  // Kenny's case, moved to a clear area: the phone said one place, the station is 198 m away.
  sql(`update places.station_check set lat = 17.9451875, lng = -77.0714531, why = 'gps_unclear', gps_doubt = 'apart' where id = '${id}'`);
  sql(`update places.place set lat = 17.9900, lng = -77.1500 where id = 'tc-station-buds'`);
  await openChecks(page, `&check=${id}`);
  await expect(sheet(page).getByText(/odometer and pump photos were taken in different places/)).toBeVisible();
  await noCustomerData(page);
  const a = await openAdd(page);
  await expect(a.getByText("Selected location: the fill spot")).toBeVisible();
  await a.getByLabel("Plus code").fill("not a code");
  await a.getByRole("button", { name: "Move pin" }).click();
  await expect(a.getByRole("alert")).toContainText("isn't a plus code");
  await a.getByLabel("Plus code").fill("WWWG+CQF");
  await a.getByLabel("Plus code").press("Enter");
  await expect(a.getByText("Selected location: your pin")).toBeVisible();
  await expect(a.getByRole("alert")).toHaveCount(0);
  await expect(a.getByText("No station near the pin")).toBeVisible();
  await a.getByRole("button", { name: "Reset" }).click();
  await expect(a.getByText("Selected location: the fill spot")).toBeVisible();
  await a.getByRole("button", { name: "Move pin" }).click();
  await expect(a.getByText("Selected location: your pin")).toBeVisible();
  await noSideScroll(page);
  await finishAdd(page, "TC Added Multipet");
  await expect(page.locator(".fd-toast")).toContainText("Released 1 fill");
  expect(sql(`select status || '/' || round(lat::numeric, 5) || '/' || round(lng::numeric, 5) from places.place where name = 'TC Added Multipet'`)).toBe("verified/17.94606/-77.07308");
  // The wrong spot never becomes the station's.
  expect(sql(`select count(*) from places.place_alias a join places.place p on p.id = a.place_id where p.name = 'TC Added Multipet'`)).toBe("0");
  await runJob("station-check-release");
  expect((fill("tc-fuel-held-3").metadata as Record<string, unknown>).stationGateHold).toBe(false);
});

test("22. A location Roam can't trust offers no alias, fence or pin change when linking", async ({ page }) => {
  const id = checkIdFor("tc-fuel-held-1");
  sql(`update places.station_check set why = 'gps_unclear', gps_doubt = 'moving' where id = '${id}'`);
  await openChecks(page, `&check=${id}`);
  await expect(sheet(page).getByText(/phone was moving/)).toBeVisible();
  await sheet(page).getByRole("button", { name: "It's this station" }).click();
  const a = sheet(page);
  await expect(a.getByRole("radio", { name: /TC Buds Old Harbour Road/ })).toBeVisible();
  await expect(a.getByText("Add this spot as a GPS alias")).toHaveCount(0);
  await a.getByRole("radio", { name: /TC Buds Old Harbour Road/ }).check();
  await a.getByLabel("Reason").fill("Buds canopy in the photo");
  await a.getByRole("button", { name: /^Link and release/ }).click();
  await expect(page.locator(".fd-toast")).toContainText("Released 1 fill");
  expect(sql(`select count(*) from places.place_alias where place_id = 'tc-station-buds'`)).toBe("0");
});

test("23. No location at all: the station can still be added, once the pin is put down", async ({ page }) => {
  const id = checkIdFor("tc-fuel-held-3");
  sql(`update places.station_check set lat = null, lng = null, accuracy_m = null, why = 'gps_unclear' where id = '${id}'`);
  await openChecks(page, `&check=${id}`);
  const a = await openAdd(page);
  await expect(a.getByText("No location yet")).toBeVisible();
  if (isPhone(page)) await expect(a.getByRole("button", { name: "Next" })).toBeDisabled();
  await a.getByLabel("Plus code").fill("7794WWWG+CQF");
  await a.getByRole("button", { name: "Move pin" }).click();
  await expect(a.getByText("Selected location: your pin")).toBeVisible();
  sql(`update places.place set lat = 17.9900, lng = -77.1500 where id = 'tc-station-buds'`);
  await finishAdd(page, "TC Added No GPS");
  await expect(page.locator(".fd-toast")).toContainText("Released 1 fill");
  expect(sql(`select status from places.place where name = 'TC Added No GPS'`)).toBe("verified");
});

test("24. A pin outside Jamaica is refused on the screen, before saving", async ({ page }) => {
  await openChecks(page, `&check=${checkIdFor("tc-fuel-held-3")}`);
  const a = await openAdd(page);
  await a.getByLabel("Plus code").fill("76CXCQ2W+22"); // Miami
  await a.getByRole("button", { name: "Move pin" }).click();
  await expect(a.getByText("The pin is outside Jamaica. Move it to the station.")).toBeVisible();
  if (isPhone(page)) await expect(a.getByRole("button", { name: "Next" })).toBeDisabled();
  else await expect(a.getByRole("button", { name: "Add and verify" })).toBeDisabled();
});
