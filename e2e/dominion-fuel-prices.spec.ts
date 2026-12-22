import { expect, test, type Page } from "@playwright/test";
import { CUSTOMER_WORDS } from "./stationChecksTestcopy";
import { reportStatus, resetPrices, sql } from "./pricesTestcopy";

/**
 * Dominion Fuel S4 — Prices (To review, price report, Waiting on station, Published + price drawer, Reporters, Settings),
 * on the TEST COPY (fake data) only. Every scenario starts from the fake "TC S4" prices.
 * Phone 393×852, tablet 820×1180, desktop 1440×900.  Run: $env:TESTCOPY_SLOT = "b"; pnpm check:fuel-prices
 */
test.describe.configure({ mode: "default" });
test.beforeEach(() => resetPrices());

const width = (page: Page) => page.viewportSize()?.width ?? 1440;
const isPhone = (page: Page) => width(page) < 768;
const dialog = (page: Page) => page.getByRole("dialog").last();
const reviewRow = (page: Page, text: string | RegExp) => page.locator(".pr-row").filter({ hasText: text });
const FAKE_IDS = [/tc-s4-driver/, /tc-s4-org/, /fleet:/];

async function openPrices(page: Page, query = "") {
  await page.goto(`/?page=fuel-price-engine${query}`);
  await expect(page.getByRole("heading", { name: "Prices", exact: true })).toBeVisible({ timeout: 30_000 });
}

async function openTab(page: Page, name: RegExp) {
  await page.getByRole("tab", { name }).click();
  await expect(page.getByRole("tab", { name })).toHaveAttribute("aria-selected", "true");
}

async function reviewLoaded(page: Page) {
  await expect(page.getByLabel("Loading price reports")).toBeHidden({ timeout: 30_000 });
}

async function noCustomerData(page: Page) {
  const text = await page.locator("body").innerText();
  for (const w of [...CUSTOMER_WORDS, ...FAKE_IDS]) expect(text, `Dominion shows customer data ${w}`).not.toMatch(w);
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, "page scrolls sideways").toBeLessThanOrEqual(1);
}

async function filterReview(page: Page, label: "Source" | "Reason" | "Grade" | "Parish", value: string) {
  if (isPhone(page)) {
    await page.getByRole("button", { name: "Filters" }).click();
    const sheet = dialog(page);
    if (label === "Parish") await sheet.getByRole("combobox").selectOption({ label: value });
    else await sheet.getByRole("group", { name: label }).or(sheet.locator("fieldset").filter({ hasText: label })).first().getByRole("button", { name: value, exact: true }).click();
    await sheet.getByRole("button", { name: /^Show/ }).click();
  } else if (label === "Source") {
    await page.getByRole("group", { name: "Source" }).getByRole("button", { name: value, exact: true }).click();
  } else {
    await page.getByLabel(label, { exact: true }).selectOption({ label: `${label}: ${value}` });
  }
  await reviewLoaded(page);
}

async function startSelecting(page: Page) {
  if (isPhone(page)) {
    await page.getByRole("button", { name: "More actions" }).last().click();
    await page.getByRole("menuitem", { name: "Select" }).click();
  } else {
    await page.getByRole("button", { name: "Select", exact: true }).click();
  }
  await expect(page.getByRole("region", { name: "Selected reports" })).toBeVisible();
}

test("1. Prices opens on To review: board shows the average live price per grade, tab counts, no customer data", async ({ page }) => {
  await openPrices(page);
  await reviewLoaded(page);
  await expect(page.getByRole("tab", { name: /To review/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: /To review/ })).toContainText("6");
  await expect(page.getByRole("tab", { name: /Waiting on station/ })).toContainText("3");
  await expect(page.getByRole("tab", { name: "Settings" })).toBeVisible();
  const board = page.getByRole("region", { name: "Summary" });
  for (const g of ["Gasolene 87", "Gasolene 90", "Auto diesel", "ULSD"]) await expect(board.getByText(g)).toBeVisible();
  await expect(board.getByText("J$209.10")).toBeVisible(); // Auto diesel: Fesco's live price
  await noCustomerData(page);
  await noSideScroll(page);
});

test("2. To review rows: station, grade, price, gaps, every reason as a word, reporter code and trust", async ({ page }) => {
  await openPrices(page);
  await reviewLoaded(page);
  const big = reviewRow(page, "TC S4 Rubis Old Harbour Road");
  await expect(big).toContainText("J$219.90");
  await expect(big).toContainText("Big change");
  await expect(big).toContainText("vs benchmark");
  await expect(big).toContainText(/trust \d\.\d\d/);
  await expect(reviewRow(page, "Gasolene 90")).toContainText("Unusual for this station");
  await expect(reviewRow(page, "TC S4 Fesco Mandeville")).toContainText("Below benchmark");
  await expect(reviewRow(page, "TC S4 Blaize Old Harbour")).toContainText("Grade unknown");
  await expect(page.locator(".pr-row").filter({ hasText: "Duplicate" })).toHaveCount(1);
  await expect(page.locator(".pr-row").filter({ hasText: /Plug reporter|Reporter/ }).first()).toBeVisible();
  await expect(page.locator(".pr-row")).toHaveCount(6);
  await noCustomerData(page);
});

test("3. Filters run on the server, stay in the address and survive a reload; no match resets", async ({ page }) => {
  await openPrices(page);
  await reviewLoaded(page);
  await filterReview(page, "Source", "Plug");
  await expect(page.locator(".pr-row")).toHaveCount(1);
  await expect(page).toHaveURL(/source=plug/);
  await page.reload();
  await reviewLoaded(page);
  await expect(page.locator(".pr-row")).toHaveCount(1);
  await openPrices(page);
  await reviewLoaded(page);
  await filterReview(page, "Parish", "Manchester");
  await expect(page.locator(".pr-row")).toHaveCount(1);
  await expect(page.locator(".pr-row")).toContainText("TC S4 Fesco Mandeville");
  await openPrices(page);
  await reviewLoaded(page);
  await filterReview(page, "Reason", "Big change");
  await expect(page.locator(".pr-row")).toHaveCount(2); // Rubis (fleet) and Texaco (plug)
  await page.getByLabel("Search station").fill("nothing like this");
  await expect(page.getByText("No match")).toBeVisible();
  await page.getByRole("button", { name: /Reset|Clear filters|Show all/ }).first().click();
  await reviewLoaded(page);
  await expect(page.locator(".pr-row")).toHaveCount(6);
});

test("4. Approve a report: it leaves the list, the count drops, the database says approved", async ({ page }) => {
  await openPrices(page);
  await reviewLoaded(page);
  await reviewRow(page, "TC S4 Rubis Old Harbour Road").getByRole("button", { name: /^Approve/ }).click();
  await expect(page.getByText("Approved.")).toBeVisible();
  await expect(reviewRow(page, "TC S4 Rubis Old Harbour Road")).toHaveCount(0);
  await expect(page.getByRole("tab", { name: /To review/ })).toContainText("5");
  expect(reportStatus("tc-s4-big")).toBe("approved");
});

test("5. Reject a report: the database says rejected", async ({ page }) => {
  await openPrices(page);
  await reviewLoaded(page);
  await reviewRow(page, "TC S4 Fesco Mandeville").getByRole("button", { name: /^Reject/ }).click();
  await expect(page.getByText("Rejected.")).toBeVisible();
  expect(reportStatus("tc-s4-below")).toBe("rejected");
});

test("6. Grade unknown: only Set grade; setting it checks the report again with the new grade", async ({ page }) => {
  await openPrices(page);
  await reviewLoaded(page);
  const row = reviewRow(page, "TC S4 Blaize Old Harbour");
  await expect(row.getByRole("button", { name: /^Approve/ })).toHaveCount(0);
  await row.getByRole("button", { name: "Set grade" }).click();
  await dialog(page).getByText("Gasolene 87").click();
  await dialog(page).getByRole("button", { name: "Set grade" }).click();
  await expect(page.getByText("Grade set. The report was checked again.")).toBeVisible();
  expect(sql("select grade from places.fleet_price_report where fuel_entry_id = 'tc-s4-unknown'")).toBe("e10_87");
});

test("7. Price report view: photo area, price/benchmark/last, reason tip, reporter; Esc closes; address keeps it", async ({ page }) => {
  await openPrices(page);
  await reviewLoaded(page);
  await reviewRow(page, "TC S4 Rubis Old Harbour Road").getByText("TC S4 Rubis Old Harbour Road").locator("visible=true").first().click();
  const d = dialog(page);
  await expect(d.getByRole("heading", { name: "TC S4 Rubis Old Harbour Road" })).toBeVisible();
  await expect(page).toHaveURL(/report=fleet%3A|report=fleet:/);
  await expect(d.getByText("No pump photo")).toBeVisible();
  await expect(d.getByText("Price per litre").first()).toBeVisible();
  await expect(d.getByText("J$188.57")).toBeVisible(); // benchmark on the report day (J$219.90 − J$31.33)
  await expect(d.getByText(/Fleet reporter/)).toBeVisible();
  await d.getByRole("button", { name: /Big change/ }).first().click();
  await expect(d.getByRole("note")).toContainText("last published price");
  if (isPhone(page)) {
    await expect(d.getByRole("button", { name: "Back" })).toBeVisible();
    const box = await d.getByRole("button", { name: "Approve", exact: true }).boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(48);
  }
  await noCustomerData(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).not.toHaveURL(/report=/);
});

test("8. Fix and approve: a new price per litre is saved; the fill itself is never changed", async ({ page }) => {
  await openPrices(page);
  await reviewLoaded(page);
  await reviewRow(page, "TC S4 Rubis Old Harbour Road").getByText("TC S4 Rubis Old Harbour Road").locator("visible=true").first().click();
  const d = dialog(page);
  await expect(d.getByRole("button", { name: "Fix and approve" })).toBeDisabled();
  await d.getByRole("spinbutton").fill("209.90");
  await expect(d.getByRole("button", { name: "Approve", exact: true })).toBeDisabled();
  await d.getByRole("button", { name: "Fix and approve" }).click();
  await expect(page.getByText("Price fixed and approved.")).toBeVisible();
  expect(reportStatus("tc-s4-big")).toBe("approved");
  expect(sql("select amount::text || '|' || litres::text from places.fleet_price_report where fuel_entry_id = 'tc-s4-big'")).toBe("2199.00|10");
});

test("9. Keys act on the focused row only: A on the second row approves that row, not the first", async ({ page }) => {
  await openPrices(page);
  await reviewLoaded(page);
  const rows = page.locator(".pr-row");
  const first = (await rows.nth(0).getAttribute("aria-label")) ?? "";
  const second = (await rows.nth(1).getAttribute("aria-label")) ?? "";
  expect(second).not.toBe(first);
  await rows.nth(1).focus();
  await page.keyboard.press("a");
  await expect(page.getByText("Approved.")).toBeVisible();
  await expect(rows).toHaveCount(5);
  await expect(page.locator(`.pr-row[aria-label="${first}"]`), "the first row must not change").toHaveCount(1);
  await expect(page.locator(`.pr-row[aria-label="${second}"]`)).toHaveCount(0);
  // A key typed inside a control on the row (not the row itself) does nothing.
  await rows.nth(0).getByRole("button", { name: /^Reject/ }).focus();
  await page.keyboard.press("a");
  await expect(rows).toHaveCount(5);
});

test("10. Select mode: approve two at once; set the grade for a selection", async ({ page }) => {
  await openPrices(page);
  await reviewLoaded(page);
  await startSelecting(page);
  await reviewRow(page, "TC S4 Rubis Old Harbour Road").getByRole("checkbox").check();
  await reviewRow(page, "TC S4 Fesco Mandeville").getByRole("checkbox").check();
  const bar = page.getByRole("region", { name: "Selected reports" });
  await expect(bar).toContainText("2 selected");
  await bar.getByRole("button", { name: /Approve/ }).click();
  await expect(page.getByText("2 approved.")).toBeVisible();
  expect(reportStatus("tc-s4-big")).toBe("approved");
  expect(reportStatus("tc-s4-below")).toBe("approved");
  await startSelecting(page);
  await reviewRow(page, "TC S4 Blaize Old Harbour").getByRole("checkbox").check();
  await page.getByRole("region", { name: "Selected reports" }).getByRole("button", { name: "Set grade" }).click();
  await dialog(page).getByText("Auto diesel").click();
  await dialog(page).getByRole("button", { name: "Set grade" }).click();
  await expect(page.getByText("1 set to the new grade.")).toBeVisible();
  expect(sql("select grade from places.fleet_price_report where fuel_entry_id = 'tc-s4-unknown'")).toBe("diesel");
});

test("11. Waiting on station: reports grouped by their check; Open check opens that Station check", async ({ page }) => {
  await openPrices(page);
  await openTab(page, /Waiting on station/);
  const pending = page.getByRole("region", { name: "TC S4 Total Old Harbour" });
  await expect(pending).toContainText("Pending");
  await expect(pending).toContainText("J$208.90");
  await expect(pending).toContainText("J$222.00");
  const far = page.getByRole("region", { name: "Near TC S4 Texaco Portmore Mall" });
  await expect(far).toContainText("Outside the fence");
  await noCustomerData(page);
  await noSideScroll(page);
  const checkId = sql("select id from places.station_check where place_id = 'tc-s4-pending' and status = 'open'");
  await pending.getByRole("button", { name: "Open check" }).click();
  await expect(page).toHaveURL(new RegExp(`page=fuel-station-checks.*check=${checkId}`));
});

test("12. Published: grade, confidence, show outdated and search all filter; parish is real", async ({ page }) => {
  await openPrices(page, "&tab=published");
  const list = page.getByRole("region", { name: "Published prices" }).or(page.locator('[aria-label="Published prices"]')).first();
  await expect(list).toContainText("TC S4 Texaco Portmore Mall", { timeout: 30_000 });
  await expect(list).toContainText("Saint Catherine");
  await page.getByRole("group", { name: "Grade" }).getByRole("button", { name: "Auto diesel" }).click();
  await expect(list).toContainText("TC S4 Fesco Mandeville");
  await expect(list).not.toContainText("TC S4 Texaco Portmore Mall");
  await page.getByRole("group", { name: "Grade" }).getByRole("button", { name: "All", exact: true }).click();
  await page.getByLabel("Search published prices").fill("Old Harbour");
  await expect(list).toContainText("TC S4 Blaize Old Harbour");
  await expect(list).toContainText("Outdated");
  if (isPhone(page)) {
    await page.getByRole("button", { name: "Filters" }).click();
    await dialog(page).getByRole("switch").click();
    await dialog(page).getByRole("button", { name: /^Show|Apply|Done/ }).first().click();
  } else {
    await page.getByRole("switch").click();
  }
  await expect(list.or(page.getByText("No match")).first()).toBeVisible();
  await expect(page.locator("body")).not.toContainText("TC S4 Blaize Old Harbour");
  await expect(page).toHaveURL(/outdated=0/);
  await noSideScroll(page);
});

test("13. Published Export CSV: a file with the right columns and no customer data", async ({ page }) => {
  await openPrices(page, "&tab=published");
  await expect(page.getByRole("button", { name: /^TC S4 Texaco Portmore Mall,/ })).toBeVisible({ timeout: 30_000 });
  const wait = page.waitForEvent("download");
  if (isPhone(page)) {
    await page.getByRole("button", { name: "More actions" }).last().click();
    await page.getByRole("menuitem", { name: "Export CSV" }).click();
  } else {
    await page.getByRole("button", { name: "Export CSV" }).click();
  }
  const file = await wait;
  const text = await (await file.createReadStream()).toArray().then((c) => Buffer.concat(c).toString("utf8"));
  expect(text.split("\n")[0]).toBe("station,brand,parish,grade,price per litre,confidence,reports,valid until,state");
  expect(text).toContain("TC S4 Texaco Portmore Mall");
  for (const w of FAKE_IDS) expect(text).not.toMatch(w);
});

test("14. Published price drawer: price, Live, confidence, a real 12-week chart, recent reports, Open station", async ({ page }) => {
  await openPrices(page, "&tab=published&q=Portmore");
  await page.getByRole("button", { name: /TC S4 Texaco Portmore Mall, Gasolene 87/ }).click();
  const d = dialog(page);
  await expect(d.getByText("J$208.20").first()).toBeVisible({ timeout: 30_000 });
  await expect(d.getByText("Live").first()).toBeVisible();
  await expect(d.getByText(/High confidence/)).toBeVisible();
  await expect(d.getByText("Last 12 weeks")).toBeVisible();
  const chart = d.getByRole("img").first();
  await expect(chart).toBeVisible();
  expect(await d.locator("svg path, svg polyline").count()).toBeGreaterThan(1);
  await expect(d.getByText("Recent reports")).toBeVisible();
  await noCustomerData(page);
  await d.getByRole("button", { name: /Open station/ }).click();
  await expect(page).toHaveURL(/page=fuel-stations.*station=tc-s4-texaco/);
});

test("15. Reporters: short codes only, source and trust filters, search", async ({ page }) => {
  await openPrices(page, "&tab=reporters");
  const list = page.locator('[aria-label="Reporters"]').first();
  await expect(list).toContainText("Fleet", { timeout: 30_000 });
  await expect(list).toContainText("0.55");
  await noCustomerData(page);
  await page.getByRole("group", { name: "Source" }).getByRole("button", { name: "Plug" }).click();
  await expect(list).not.toContainText("0.55");
  await expect(list).toContainText("Plug");
  await noSideScroll(page);
});

test("16. Reset trust: needs a reason, puts trust back to the start, logs who and why", async ({ page }) => {
  await openPrices(page, "&tab=reporters");
  const low = page.locator('[aria-label="Reporters"]').first().locator("li, [role=row], .pt-rep-row, .pt-rep-card").filter({ hasText: "0.55" }).first();
  await expect(low).toBeVisible({ timeout: 30_000 });
  await low.getByRole("button", { name: /More for reporter/ }).click();
  await page.getByRole("menuitem", { name: "Reset trust" }).click();
  const d = dialog(page);
  const go = d.getByRole("button", { name: "Reset trust" });
  await expect(go).toBeDisabled();
  await d.getByRole("textbox").fill("Test copy: new phone");
  await go.click();
  await expect(page.getByText("Trust reset.")).toBeVisible();
  expect(sql("select trust_weight::text from places.price_reporter where reporter_key = 'fleet:tc-s4-driver-b'")).toBe("2.0");
  expect(sql("select reason from places.price_reporter_reset where reporter_key = 'fleet:tc-s4-driver-b'")).toBe("Test copy: new phone");
});

test("17. Settings: real values, worked example from today's benchmark, a bad value blocks Save, Save stores it", async ({ page }) => {
  await openPrices(page, "&tab=settings");
  const big = page.getByLabel("Big change", { exact: true });
  await expect(big).toHaveValue("12", { timeout: 30_000 });
  await expect(page.getByText(/With today's benchmark J\$189\.47, Gasolene 87 prices between J\$151\.58 and J\$284\.2\d are accepted\./)).toBeVisible();
  await page.getByRole("button", { name: "About Big change" }).click();
  await expect(page.getByText(/last published price/)).toBeVisible();
  await page.getByLabel("Highest allowed", { exact: true }).fill("0.5");
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await page.getByLabel("Highest allowed", { exact: true }).fill("1.5");
  await big.fill("15");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
  expect(sql("select change_pct::text from places.price_engine_settings where id = 1")).toBe("0.15");
});

test("18. Reset to defaults asks first, then saves the starting values", async ({ page }) => {
  sql("update places.price_engine_settings set change_pct = 0.2, window_days = 9 where id = 1");
  await openPrices(page, "&tab=settings");
  await expect(page.getByLabel("Window", { exact: true })).toHaveValue("9", { timeout: 30_000 });
  await page.getByRole("button", { name: "Reset to defaults" }).click();
  await dialog(page).getByRole("button", { name: "Reset and save" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
  expect(sql("select change_pct::text || '|' || window_days from places.price_engine_settings where id = 1")).toBe("0.12|7");
});

test("19. Recalculate all (board ⋯) asks first, then reports how many prices", async ({ page }) => {
  await openPrices(page);
  await page.getByRole("region", { name: "Summary" }).getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Recalculate all" }).click();
  await dialog(page).getByRole("button", { name: "Recalculate all" }).click();
  await expect(page.getByText(/prices? worked out again\./)).toBeVisible({ timeout: 30_000 });
});

test("20. Board ⋯ Export CSV downloads every published price", async ({ page }) => {
  await openPrices(page);
  const wait = page.waitForEvent("download");
  await page.getByRole("region", { name: "Summary" }).getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Export CSV" }).click();
  expect((await wait).suggestedFilename()).toBe("published-prices.csv");
});

test("21. Empty and error: All caught up when nothing waits; a failed load offers Retry", async ({ page }) => {
  sql("update places.price_report_check set status = 'accepted' where status = 'review'");
  await openPrices(page);
  await expect(page.getByText("All caught up")).toBeVisible({ timeout: 30_000 });
  await page.route("**/admin/prices/review**", (r) => r.abort());
  await page.reload();
  await expect(page.getByRole("button", { name: /Retry|Try again/ })).toBeVisible({ timeout: 30_000 });
  await page.unroute("**/admin/prices/review**");
  await page.getByRole("button", { name: /Retry|Try again/ }).click();
  await expect(page.getByText("All caught up")).toBeVisible();
});

test("22. Offline: the page says so and keeps what it showed", async ({ page, context }) => {
  await openPrices(page);
  await reviewLoaded(page);
  await context.setOffline(true);
  await expect(page.getByText(/You're offline/)).toBeVisible();
  await expect(page.locator(".pr-row").first()).toBeVisible();
  await context.setOffline(false);
});

test("23. Old and direct links: tab=overview opens To review; tab=published opens Published", async ({ page }) => {
  await openPrices(page, "&tab=overview");
  await expect(page.getByRole("tab", { name: /To review/ })).toHaveAttribute("aria-selected", "true");
  await openPrices(page, "&tab=published");
  await expect(page.getByRole("tab", { name: "Published" })).toHaveAttribute("aria-selected", "true");
});

test("24. Coming back: tab and filters survive a reload; switching tabs starts the next one clean", async ({ page }) => {
  await openPrices(page, "&tab=published&grade=diesel");
  await expect(page.getByRole("button", { name: /^TC S4 Fesco Mandeville,/ })).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expect(page.getByRole("group", { name: "Grade" }).getByRole("button", { name: "Auto diesel" })).toHaveAttribute("aria-pressed", "true");
  await openTab(page, /To review/);
  await reviewLoaded(page);
  await expect(page).not.toHaveURL(/grade=/);
  await expect(page.locator(".pr-row")).toHaveCount(6);
});

test("25. Analytics' price drawer is the same shared drawer", async ({ page }) => {
  await page.goto("/?page=fuel-analytics");
  const row = page.locator("tbody tr.cursor-pointer").filter({ hasText: /Verified|Pending/ }).first();
  await expect(row).toBeVisible({ timeout: 30_000 });
  await row.click();
  await expect(dialog(page).getByText("Last 12 weeks").first()).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
