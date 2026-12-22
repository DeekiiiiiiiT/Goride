import { expect, test, type Page } from "@playwright/test";
import { CUSTOMER_WORDS } from "./stationChecksTestcopy";
import { resetFuelS5, sql } from "./fuelS5Testcopy";
import { resetPrices } from "./pricesTestcopy";
import { TESTCOPY_API } from "./testcopySlot";

/**
 * Dominion Fuel S5 — Refineries, Analytics, Gas-card programs, on the TEST COPY (fake data) only.
 * Every scenario starts from the fake "TC S5" rows. Phone 393×852, tablet 820×1180, desktop 1440×900.
 * Run: $env:TESTCOPY_SLOT = "b"; pnpm check:fuel-s5
 */
test.describe.configure({ mode: "default" });
test.beforeEach(() => {
  resetPrices();
  resetFuelS5();
});

const width = (page: Page) => page.viewportSize()?.width ?? 1440;
const isPhone = (page: Page) => width(page) < 768;
const dialog = (page: Page) => page.getByRole("dialog").last();

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, "page scrolls sideways").toBeLessThanOrEqual(1);
}

async function noCustomerData(page: Page) {
  const text = await page.locator("body").innerText();
  for (const w of CUSTOMER_WORDS) expect(text, `Dominion shows customer data ${w}`).not.toMatch(w);
}

async function smallTargets(page: Page, scope: string) {
  const min = isPhone(page) ? 47.5 : 43.5;
  const bad = await page.locator(`${scope} button:visible`).evaluateAll(
    (els, m) =>
      els
        .map((e) => ({ t: (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 30), r: e.getBoundingClientRect() }))
        .filter((x) => x.r.width > 0 && x.r.height < m)
        .map((x) => `${x.t} ${Math.round(x.r.height)}px`),
    min,
  );
  expect(bad, "buttons smaller than the touch size").toEqual([]);
}

// ------------------------------------------------------------------------------------------------ Refineries

async function openRefineries(page: Page, query = "") {
  await page.goto(`/?page=fuel-prices${query}`);
  await expect(page.getByRole("heading", { name: "Refineries", exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("region", { name: "Price board" })).toBeVisible({ timeout: 30_000 });
}

async function moreRefinery(page: Page, item: string) {
  await page.getByRole("button", { name: "More refinery actions" }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

async function enterPricesButton(page: Page) {
  return isPhone(page) ? page.locator(".rf-sticky").getByRole("button", { name: "Enter week's prices" }) : page.getByRole("region", { name: "Summary" }).getByRole("button", { name: /Enter week's prices/ });
}

test("R1. Refineries opens: Petrojam card (benchmark), price board, trend, products, sync health, history; no demo panel", async ({ page }) => {
  await openRefineries(page);
  const board = page.getByRole("region", { name: "Summary" });
  const card = board.getByRole("button", { name: /Petrojam/ });
  await expect(card).toHaveAttribute("aria-pressed", "true");
  await expect(card).toContainText("Benchmark");
  await expect(card).toContainText(/Week of/);
  const prices = page.getByRole("region", { name: "Price board" });
  for (const p of ["Gasolene 87", "Gasolene 90", "Auto diesel", "ULSD"]) await expect(prices.getByText(p, { exact: true })).toBeVisible();
  await expect(prices.getByText(/J\$\d/).filter({ visible: true }).first()).toBeVisible();
  for (const r of ["Trend", "Products and units", "Sync health", "Weekly history"]) await expect(page.getByRole("region", { name: r })).toBeVisible();
  await expect(page.getByText(/Console States|Skeleton Shimmer|Role Permissions|Engine Verification/)).toHaveCount(0);
  await expect(page.locator("nav.fd-tabs").getByRole("button", { name: "Refineries" })).toHaveAttribute("aria-current", "page");
  await expect(await enterPricesButton(page)).toBeVisible();
  await noSideScroll(page);
  await noCustomerData(page);
});

test("R2. Price board pages week by week and the week stays in the address", async ({ page }) => {
  await openRefineries(page);
  const prices = page.getByRole("region", { name: "Price board" });
  const select = prices.getByRole("combobox");
  const before = await select.inputValue();
  await expect(prices.getByRole("button", { name: "Later week" })).toBeDisabled();
  await prices.getByRole("button", { name: "Earlier week" }).click();
  await expect(select).not.toHaveValue(before);
  const after = await select.inputValue();
  await expect(page).toHaveURL(new RegExp(`week=${after}`));
  await page.reload();
  await expect(page.getByRole("region", { name: "Price board" }).getByRole("combobox")).toHaveValue(after, { timeout: 30_000 });
  await expect(page.getByRole("region", { name: "Price board" }).getByRole("button", { name: "Later week" })).toBeEnabled();
});

test("R3. Trend: range buttons and product chips (at least one product stays on)", async ({ page }) => {
  await openRefineries(page);
  const trend = page.getByRole("region", { name: "Trend" });
  await trend.getByRole("button", { name: "26 weeks" }).click();
  await expect(trend.getByRole("button", { name: "26 weeks" })).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/range=26w/);
  const g90 = trend.getByRole("group", { name: /Products/ }).getByRole("button", { name: "Gasolene 90" });
  await expect(g90).toHaveAttribute("aria-pressed", "true");
  await g90.click();
  await expect(g90).toHaveAttribute("aria-pressed", "false");
  await expect(trend.locator(".recharts-line")).toHaveCount(3);
  await expect(trend.getByRole("button", { name: "Compare refineries" })).toHaveCount(0); // one refinery only
  await smallTargets(page, "section[aria-label='Trend']");
});

test("R4. ⋯ holds Edit and the syncs; full-archive sync asks first and Cancel changes nothing", async ({ page }) => {
  await openRefineries(page);
  await page.getByRole("button", { name: "More refinery actions" }).click();
  for (const item of ["Edit refinery", "Sync now", "Sync a year…", "Sync a month…", "Sync full archive…"]) await expect(page.getByRole("menuitem", { name: item })).toBeVisible();
  await page.getByRole("menuitem", { name: "Sync full archive…" }).click();
  const ask = dialog(page);
  await expect(ask.getByRole("heading", { name: "Sync full archive?" })).toBeVisible();
  await expect(ask).toContainText("every week Petrojam has ever published");
  const runs = sql("select count(*) from fuel.refinery_sync_run");
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(sql("select count(*) from fuel.refinery_sync_run")).toBe(runs);
  await moreRefinery(page, "Sync a month…");
  await expect(dialog(page).getByLabel("Month")).toBeVisible();
  await dialog(page).getByLabel("Year").fill("1999");
  await expect(dialog(page).getByText(/Enter a year from 2000/)).toBeVisible();
  await expect(dialog(page).getByRole("button", { name: "Sync", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("R5. Add refinery: name required, then a hand-entered refinery shows 'No prices yet' and takes its first week in 2 steps", async ({ page }) => {
  await openRefineries(page);
  await page.getByRole("region", { name: "Summary" }).getByRole("button", { name: "Add refinery" }).click();
  let sheet = dialog(page);
  await expect(sheet.getByRole("heading", { name: "Add refinery" })).toBeVisible();
  await expect(sheet.getByText(/Location|Country/)).toHaveCount(0);
  await sheet.getByRole("button", { name: "Save refinery" }).click();
  await expect(sheet.getByText("Give the refinery a name.")).toBeVisible();
  await sheet.getByLabel("Name").fill("TC S5 Refinery");
  await sheet.getByLabel("Operator").fill("TC S5 Operator Ltd");
  await sheet.getByText("Entered by hand", { exact: true }).click();
  await sheet.getByRole("button", { name: "Save refinery" }).click();
  await expect(page.getByText("Refinery added.")).toBeVisible();
  const card = page.getByRole("region", { name: "Summary" }).getByRole("button", { name: /TC S5 Refinery/ });
  await expect(card).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("No prices yet", { exact: true }).last()).toBeVisible();
  expect(sql("select source_kind || ':' || is_benchmark from fuel.refinery where slug = 'tc-s5-refinery'")).toBe("manual:false");

  await page.getByRole("button", { name: "Enter week's prices" }).last().click();
  sheet = dialog(page);
  await expect(sheet.getByRole("listitem").filter({ hasText: "Prices" }).first()).toHaveAttribute("aria-current", "step");
  await sheet.getByRole("button", { name: "Next" }).click();
  await expect(sheet.getByText("Enter at least one price.")).toBeVisible();
  await sheet.getByLabel("Week starting").fill("2026-12-17");
  await sheet.getByLabel(/^Gasolene 87/).fill("189.90");
  await sheet.getByLabel(/^Gasolene 90/).fill("197.60");
  await sheet.getByRole("button", { name: "Next" }).click();
  await expect(sheet.getByText("2 prices · week of 17 Dec 2026")).toBeVisible();
  await sheet.getByRole("button", { name: "Save prices" }).click();
  await expect(sheet.getByText(/Paste the link/)).toBeVisible();
  await expect(sheet.getByText("Say where these prices come from.")).toBeVisible();
  await sheet.getByLabel("Link to the price sheet").fill("https://example.test/tc-s5-sheet");
  await sheet.getByLabel("Reason").fill("TC S5 weekly sheet");
  await sheet.getByRole("button", { name: "Back" }).click();
  await expect(sheet.getByLabel(/^Gasolene 87/)).toHaveValue("189.90");
  await sheet.getByRole("button", { name: "Next" }).click();
  await sheet.getByRole("button", { name: "Save prices" }).click();
  await expect(page.getByText("Prices saved for the week of 17 Dec 2026.")).toBeVisible();
  const prices = page.getByRole("region", { name: "Price board" });
  await expect(prices).toContainText("J$189.90");
  expect(sql("select count(*) from fuel.refinery_price p join fuel.refinery r on r.id = p.refinery_id where r.slug = 'tc-s5-refinery' and p.source = 'manual'")).toBe("2");
});

test("R6. Enter week's prices on a week already on file warns that the old prices are kept; Cancel saves nothing", async ({ page }) => {
  await openRefineries(page);
  const week = await page.getByRole("region", { name: "Price board" }).getByRole("combobox").inputValue();
  await (await enterPricesButton(page)).click();
  const sheet = dialog(page);
  await expect(sheet.getByRole("heading", { name: /Enter week's prices · Petrojam/ })).toBeVisible();
  await expect(sheet.getByText(/already has prices/)).toHaveCount(0);
  await sheet.getByLabel("Week starting").fill(week);
  await expect(sheet.getByText(/already has prices\. Saving adds a revision/)).toBeVisible();
  await sheet.getByLabel(/^Gasolene 87/).fill("1");
  await expect(sheet.locator(".rf-delta").first()).toHaveAttribute("data-dir", "down");
  await sheet.getByLabel(/^Gasolene 87/).fill("0");
  await expect(sheet.getByText("Each price must be more than 0.")).toBeVisible();
  const n = sql("select count(*) from fuel.refinery_price");
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(sql("select count(*) from fuel.refinery_price")).toBe(n);
});

test("R7. Edit refinery: the benchmark can't be switched off here; rename saves and shows on the card", async ({ page }) => {
  await openRefineries(page);
  await moreRefinery(page, "Edit refinery");
  const sheet = dialog(page);
  await expect(sheet.getByRole("heading", { name: "Edit refinery" })).toBeVisible();
  await expect(sheet.getByText(/This is the benchmark/)).toBeVisible();
  await expect(sheet.getByLabel("Name")).toHaveValue("Petrojam");
  await sheet.getByLabel("Name").fill("Petrojam TC");
  await sheet.getByRole("button", { name: "Save refinery" }).click();
  await expect(page.getByText("Refinery saved.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Summary" }).getByRole("button", { name: /Petrojam TC/ })).toBeVisible();
});

test("R8. Products and units: the owner edits a product's unit", async ({ page }) => {
  await openRefineries(page);
  const panel = page.getByRole("region", { name: "Products and units" });
  await expect(panel).toContainText("Kerosene · unit not set");
  await panel.getByRole("button", { name: "Edit Kerosene" }).click();
  const sheet = dialog(page);
  await expect(sheet.getByRole("button", { name: "Save" })).toBeDisabled();
  await sheet.getByLabel("Unit").fill("per litre");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Product saved.")).toBeVisible();
  await expect(panel).toContainText("Kerosene · per litre");
});

test("R9. Sync health shows real runs; weekly history opens a price's versions and filters by year", async ({ page }) => {
  await openRefineries(page);
  const health = page.getByRole("region", { name: "Sync health" });
  await expect(health.getByText("Recent runs")).toBeVisible();
  await expect(health.getByText("Failed")).toHaveCount(0); // the failed run is the 4th, behind "Show all"
  await health.getByRole("button", { name: /Show all 4 runs/ }).click();
  await expect(health.getByText("Failed")).toBeVisible();

  const history = page.getByRole("region", { name: "Weekly history" });
  if (isPhone(page)) {
    await history.locator(".rf-list .rf-row-btn").first().click();
    await expect(dialog(page).getByRole("heading", { name: /Week of/ })).toBeVisible();
    await dialog(page).getByRole("button", { name: /Gasolene 87/ }).click();
  } else {
    await history.getByRole("button", { name: /^Gasolene 87, week of/ }).first().click();
  }
  const sheet = dialog(page);
  await expect(sheet.getByRole("heading", { name: "Gasolene 87" })).toBeVisible();
  await expect(sheet.getByRole("list", { name: "Versions" })).toContainText("Current");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await history.getByLabel("Year").selectOption("2026");
  await expect(page).toHaveURL(/year=2026/);
  await expect(history).toContainText(/of \d+ weeks/);
});

test("R10. Weekly history Export CSV downloads every week with units", async ({ page }) => {
  await openRefineries(page);
  const history = page.getByRole("region", { name: "Weekly history" });
  const [file] = await Promise.all([page.waitForEvent("download"), history.getByRole("button", { name: "Export CSV" }).filter({ visible: true }).click()]);
  expect(file.suggestedFilename()).toBe("petrojam-prices.csv");
  const text = await (await file.createReadStream()).toArray().then((c) => Buffer.concat(c as Buffer[]).toString("utf8"));
  const lines = text.trim().split("\n");
  expect(lines[0]).toMatch(/^Week,Gasolene 87,/);
  expect(lines[1]).toContain("per litre");
  expect(lines.length).toBeGreaterThan(5);
});

test("R11. Refineries: couldn't load shows Try again; offline shows the banner", async ({ page, context }) => {
  let fail = true;
  await page.route(/petrojam-prices\/admin\/refineries(\?|$)/, (r) => (fail ? r.fulfill({ status: 500, body: "{}" }) : r.continue()));
  await page.goto("/?page=fuel-prices");
  await expect(page.getByText("Couldn't load refineries")).toBeVisible({ timeout: 60_000 });
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("region", { name: "Price board" })).toBeVisible({ timeout: 30_000 });
  await context.setOffline(true);
  await expect(page.getByText(/You're offline/)).toBeVisible();
  await context.setOffline(false);
});

// ------------------------------------------------------------------------------------------------ Gas-card programs

async function openPrograms(page: Page) {
  await page.goto("/?page=fuel-jaa-cards");
  await expect(page.getByRole("heading", { name: "Gas-card programs", exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("region", { name: "Gas-card programs" })).toBeVisible({ timeout: 30_000 });
}
const programRow = (page: Page, name: string) => page.getByRole("region", { name: "Gas-card programs" }).locator("li").filter({ hasText: name });

async function programAction(page: Page, name: string, action: RegExp) {
  await programRow(page, name).getByRole("button", { name: `More for ${name}` }).click();
  await page.getByRole("menuitem", { name: action }).click();
}

test("G1. Programs list: mode, real status, company count only; board counts", async ({ page }) => {
  await openPrograms(page);
  const summary = page.getByLabel("Programs summary");
  await expect(summary).toContainText("3");
  await expect(summary).toContainText("2");
  await expect(programRow(page, "DIGITAL GOODYS")).toContainText("1 company");
  await expect(programRow(page, "DIGITAL GOODYS")).toContainText("Roam managed");
  await expect(programRow(page, "TC S5 Paused Card")).toContainText("Paused");
  await expect(programRow(page, "TC S5 Spare Card")).toContainText("Active");
  await expect(programRow(page, "TC S5 Spare Card")).toContainText(/0 companies|No companies/);
  await expect(page.locator("nav.fd-tabs").getByRole("button", { name: "Gas-card programs" })).toHaveAttribute("aria-current", "page");
  await noSideScroll(page);
  await noCustomerData(page);
  await expect(page.getByText(/tc-org|organization/i)).toHaveCount(0);
});

test("G2. Add program: code must be digits, then it shows in the list", async ({ page }) => {
  await openPrograms(page);
  await page.getByRole("button", { name: "Add program" }).first().click();
  const sheet = dialog(page);
  await expect(sheet.getByRole("heading", { name: "Add program" })).toBeVisible();
  await sheet.getByLabel(/^Code/).fill("00009933");
  await sheet.getByLabel(/^Name/).fill("TC S5 New Card");
  await sheet.getByRole("button", { name: "Save program" }).click();
  await expect(programRow(page, "TC S5 New Card")).toContainText("00009933", { timeout: 15_000 });
  expect(sql("select count(*) from public.kv_store_37f42386 where key like 'jaa_program:%' and value->>'companyCode' = '00009933'")).toBe("1");
});

test("G3. Edit program needs a reason; the new name saves", async ({ page }) => {
  await openPrograms(page);
  await programAction(page, "TC S5 Spare Card", /^Edit/);
  const sheet = dialog(page);
  await expect(sheet.getByRole("heading", { name: "Edit program" })).toBeVisible();
  await sheet.getByLabel(/^Name/).fill("TC S5 Spare Card Two");
  await sheet.getByRole("button", { name: "Save program" }).click();
  await expect(sheet.getByText(/reason/i).last()).toBeVisible();
  await expect(dialog(page)).toBeVisible();
  await sheet.getByLabel(/^Reason/).fill("TC S5 rename");
  await sheet.getByRole("button", { name: "Save program" }).click();
  await expect(programRow(page, "TC S5 Spare Card Two")).toBeVisible({ timeout: 15_000 });
  expect(sql("select reason from places.gas_card_program_change where program_id = 'tc-s5-unused' order by created_at desc limit 1")).toBe("TC S5 rename");
});

test("G4. Pause then Resume a program, each with a reason", async ({ page }) => {
  await openPrograms(page);
  await programAction(page, "TC S5 Spare Card", /^Pause/);
  let ask = dialog(page);
  await expect(ask.getByRole("heading", { name: "Pause program?" })).toBeVisible();
  await expect(ask.getByRole("button", { name: "Pause program" })).toBeDisabled();
  await ask.getByRole("textbox").fill("TC S5 pause");
  await ask.getByRole("button", { name: "Pause program" }).click();
  await expect(programRow(page, "TC S5 Spare Card")).toContainText("Paused", { timeout: 15_000 });
  await programAction(page, "TC S5 Spare Card", /^Resume/);
  ask = dialog(page);
  await ask.getByRole("textbox").fill("TC S5 resume");
  await ask.getByRole("button", { name: "Resume program" }).click();
  await expect(programRow(page, "TC S5 Spare Card")).toContainText("Active", { timeout: 15_000 });
});

test("G5. Delete: refused while a company uses the program; an unused one is deleted after confirming", async ({ page }) => {
  await openPrograms(page);
  await programRow(page, "DIGITAL GOODYS").getByRole("button", { name: "More for DIGITAL GOODYS" }).click();
  const del = page.getByRole("menuitem", { name: /^Delete/ });
  await expect(del).toHaveAttribute("aria-disabled", "true");
  await expect(del).toContainText("In use by 1 company. Pause it instead.");
  await del.click({ force: true });
  await expect(page.getByRole("heading", { name: "Delete program?" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  if (await page.getByRole("dialog").count()) await page.locator(".fd-overlay").last().click({ position: { x: 10, y: 10 } });
  await programAction(page, "TC S5 Spare Card", /^Delete/);
  const ask = dialog(page);
  await expect(ask.getByRole("heading", { name: "Delete program?" })).toBeVisible();
  await ask.getByRole("textbox").fill("TC S5 delete");
  await ask.getByRole("button", { name: "Delete program" }).click();
  await expect(programRow(page, "TC S5 Spare Card")).toHaveCount(0, { timeout: 15_000 });
});

test("G6. Gas-card programs: couldn't load shows Try again", async ({ page }) => {
  let fail = true;
  await page.route(/admin\/fuel\/gas-card-programs/, (r) => (fail ? r.fulfill({ status: 500, body: "{}" }) : r.continue()));
  await page.goto("/?page=fuel-jaa-cards");
  await expect(page.getByText("Couldn't load gas-card programs")).toBeVisible({ timeout: 60_000 });
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(programRow(page, "DIGITAL GOODYS")).toBeVisible({ timeout: 30_000 });
});

async function ownerToken(page: Page): Promise<string> {
  await page.goto("/?page=fuel-jaa-cards");
  await expect(page.getByRole("heading", { name: "Gas-card programs", exact: true })).toBeVisible({ timeout: 30_000 });
  return page.evaluate(() => {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || "";
      if (k.startsWith("sb-") && k.endsWith("-auth-token")) return JSON.parse(localStorage.getItem(k) || "{}").access_token || "";
    }
    return "";
  });
}

async function fleetFuel(page: Page, token: string, path: string, body: unknown) {
  const res = await page.request.post(`${TESTCOPY_API}/functions/v1/fleet-fuel${path}`, {
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    data: body,
  });
  return { status: res.status(), body: (await res.json().catch(() => ({}))) as { error?: string } };
}

const kvStatus = (key: string) => sql(`select coalesce(value->>'status', 'active') from public.kv_store_37f42386 where key = '${key}';`).trim();
const cardSaved = (id: string) =>
  sql(`select count(*) from public.kv_store_37f42386 where key = 'fuel_card:${id}';`).trim() !== "0" ||
  sql(`select count(*) from fleet.fuel_cards where legacy_kv_id = '${id}' or payload_json->>'id' = '${id}';`).trim() !== "0";

test("G7. Roam Fleet: saving a paused program with a new code keeps it Paused", async ({ page }) => {
  test.skip(width(page) !== 1440, "server rule: once is enough");
  const token = await ownerToken(page);
  const res = await fleetFuel(page, token, "/jaa-programs", { id: "tc-s5-paused", companyCode: "00007799", displayName: "TC S5 Paused Card", mode: "roam_managed" });
  expect(res.status, res.body.error).toBe(200);
  expect(kvStatus("jaa_program:tc-s5-paused")).toBe("paused");
});

test("G8. Roam Fleet: a new card on a program paused a moment ago is refused and not kept", async ({ page }) => {
  test.skip(width(page) !== 1440, "server rule: once is enough");
  const token = await ownerToken(page);
  const card = (id: string) => ({ id, provider: "JAA", cardNumber: `7000${id.slice(-4)}`, jaaCompanyCode: "00008822", organizationId: "tc-org-s5", status: "active" });
  // First card on the active program fills Fleet's 60-second program list.
  const first = await fleetFuel(page, token, "/fuel-cards", card("tc-s5-card-0001"));
  expect(first.status, first.body.error).toBe(200);
  // Dominion pauses it; the next card must be refused even while Fleet's list still says active.
  sql(`update public.kv_store_37f42386 set value = value || '{"status":"paused"}'::jsonb where key = 'jaa_program:tc-s5-unused';`);
  const second = await fleetFuel(page, token, "/fuel-cards", card("tc-s5-card-0002"));
  expect(second.status).toBe(400);
  expect(second.body.error).toMatch(/paused/);
  expect(cardSaved("tc-s5-card-0002"), "the refused card is not kept").toBe(false);
});

// ------------------------------------------------------------------------------------------------ Analytics

async function openAnalytics(page: Page, query = "") {
  await page.goto(`/?page=fuel-analytics${query}`);
  await expect(page.getByRole("heading", { name: "Analytics", exact: true })).toBeVisible({ timeout: 30_000 });
}

test("A1. Analytics opens in the Fuel look: KPI tiles, Reasons (30 days), Data to fix; no side scroll", async ({ page }) => {
  await openAnalytics(page);
  await expect(page.locator(".fd-board")).toBeVisible();
  for (const k of [/^Median/, /^Lowest/, /^Highest/, /^Coverage/]) await expect(page.locator(".fd-board").getByText(k).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Reasons (30 days)")).toBeVisible();
  await expect(page.getByText("Data to fix").first()).toBeVisible();
  await expect(page.locator("nav.fd-tabs").getByRole("button", { name: "Analytics" })).toHaveAttribute("aria-current", "page");
  await noSideScroll(page);
  await noCustomerData(page);
});

test("A2. Analytics: a Data-to-fix Open goes to Stations › Data fixes", async ({ page }) => {
  await openAnalytics(page);
  const open = page.locator("a, button").filter({ hasText: /^Open$/ });
  await expect(open.first()).toBeVisible({ timeout: 30_000 });
  const fixes = page.getByRole("region").filter({ hasText: "Data to fix" }).getByRole("button", { name: /Open/ });
  const target = (await fixes.count()) ? fixes.first() : open.first();
  await target.click();
  await expect(page).toHaveURL(/page=(fuel-stations|fuel-price-engine)/);
  if (/fuel-stations/.test(page.url())) await expect(page).toHaveURL(/tab=fixes/);
});

test("A3. Analytics filters: grade changes the address (phone through the filter sheet)", async ({ page }) => {
  await openAnalytics(page);
  if (isPhone(page)) {
    await page.getByRole("button", { name: "Filters" }).first().click();
    const sheet = dialog(page);
    await sheet.locator("select").first().selectOption("e10_90");
    await sheet.getByRole("button", { name: /^Show/ }).click();
  } else {
    await page.locator(".fd-board select").first().selectOption("e10_90");
  }
  await expect(page).toHaveURL(/grade=e10_90/);
});

test("A4. Analytics: a station price opens the shared price drawer", async ({ page }) => {
  await openAnalytics(page);
  const row = page.locator(".an-st-row").filter({ hasText: /J\$/ }).first();
  await expect(row).toBeVisible({ timeout: 30_000 });
  await row.click();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page)).toContainText(/J\$/);
  await page.keyboard.press("Escape");
});

test("A5. Analytics: couldn't load shows Try again", async ({ page }) => {
  let fail = true;
  await page.route(/admin\/analytics\/stations/, (r) => (fail && r.request().resourceType() === "fetch" ? r.fulfill({ status: 500, body: "{}" }) : r.continue()));
  await page.goto("/?page=fuel-analytics");
  await expect(page.getByText(/Couldn't load/).first()).toBeVisible({ timeout: 60_000 });
  fail = false;
  await page.getByRole("button", { name: "Try again" }).first().click();
  await expect(page.getByText(/Couldn't load/)).toHaveCount(0, { timeout: 30_000 });
});
