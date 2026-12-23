import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { closeTop, expectGoodLook, isPhone, openDialog, openFuel, press } from "./fleetFuelCheckHelpers";

/**
 * Transaction Logs: a gas card charge with no fill (from the card statement) on the TEST COPY.
 * The row shows a small "No fill yet" tag (desktop) instead of three wide buttons, so the table fits the
 * screen; every choice stays in the row's ⋯ menu (desktop) or action sheet (phone); the top chip turns
 * amber while such charges wait, and filters to them.
 * Adds one fake statement line before and removes it after (local test copy only).
 * Run: node node_modules/@playwright/test/cli.js test -c playwright.fleet-fuel-check.config.ts e2e/fleet-fuel-unlinked-charge.spec.ts
 */

const DB = "supabase_db_Goride";
const ROW = "tc-unlinked-charge-check";
const ORG = "a7e50000-0000-4000-8000-000000000001";

function sql(query: string): string {
  return execFileSync("docker", ["exec", "-i", DB, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-At"], {
    input: query,
    encoding: "utf8",
    timeout: 60_000,
  }).trim();
}

/** The Monday of the week the page opens on (today's Jamaica date). */
function thisWeekDay(): string {
  const now = new Date(Date.now() - 5 * 3600_000);
  return now.toISOString().slice(0, 10);
}

test.beforeAll(() => {
  const day = thisWeekDay();
  const payload = {
    id: ROW, date: day, type: "Card_Transaction", amount: 4321, liters: 20.1, source: "testcopy_seed",
    vehicleId: "tc_car_03", driverId: "a7e50001-0000-4000-8000-000000000103", stationName: "Test Fuel Station 1",
    paymentSource: "Gas_Card", organizationId: ORG,
    metadata: { jaaRowKind: "approved_fuel", jaaReceiptNumber: "UNLINKED-CHECK-1", jaaMileage: 87500 },
  };
  sql(`delete from fleet.fuel_entries where id = '${ROW}';
insert into fleet.fuel_entries (id, organization_id, date, vehicle_id, driver_id, amount, liters, type, payment_source, legacy_kv_id, payload_json)
values ('${ROW}', '${ORG}', '${day}', 'tc_car_03', 'a7e50001-0000-4000-8000-000000000103', 4321, 20.1, 'Card_Transaction', 'Gas_Card',
        'fuel_entry:${ROW}', '${JSON.stringify(payload).replace(/'/g, "''")}'::jsonb);`);
});

test.afterAll(() => {
  sql(`delete from fleet.fuel_entries where id = '${ROW}';`);
});

const chip = (page: Page) => page.getByTestId("unlinked-charges-chip");

async function openLogs(page: Page) {
  await openFuel(page, "logs");
  if (isPhone(page)) await press(page, /^Filters/); // the chip sits with the other filters there
  await expect(chip(page)).toBeVisible();
}

test("1. Desktop: the row shows a small tag, no wide buttons; the table fits the screen", async ({ page }, ti) => {
  test.skip(isPhone(page), "Desktop table");
  await openLogs(page);
  const tag = page.getByTestId("unlinked-charge-tag").filter({ visible: true });
  await expect(tag).toHaveCount(1);
  await expect(tag).toHaveText("No fill yet");
  const row = page.locator("tr").filter({ has: tag });
  for (const name of ["Accept as a fill", "Link to a fill", "Dismiss"]) {
    await expect(row.getByRole("button", { name, exact: true })).toHaveCount(0);
  }
  // Nothing in the table sticks out to the side at 1440 wide.
  const overflow = await page.evaluate(() => {
    const table = document.querySelector("table");
    let el: HTMLElement | null = table?.parentElement ?? null;
    while (el && getComputedStyle(el).overflowX === "visible") el = el.parentElement;
    return el ? el.scrollWidth - el.clientWidth : 0;
  });
  expect(overflow, "table scrolls sideways by").toBeLessThanOrEqual(1);
  await expectGoodLook(page, ti, "desktop-row");
});

test("2. Desktop: clicking the tag opens Accept as a fill", async ({ page }, ti) => {
  test.skip(isPhone(page), "Desktop table");
  await openLogs(page);
  await page.getByTestId("unlinked-charge-tag").filter({ visible: true }).click();
  await expect(openDialog(page)).toBeVisible();
  await expect(openDialog(page).getByText(/Accept as a fill/i).first()).toBeVisible();
  await page.waitForTimeout(800); // let the opening animation finish before measuring
  await expectGoodLook(page, ti, "accept-dialog");
  await closeTop(page);
  await expect(openDialog(page)).toHaveCount(0);
});

test("3. Desktop: the ⋯ menu keeps every choice", async ({ page }, ti) => {
  test.skip(isPhone(page), "Desktop table");
  await openLogs(page);
  const row = page.locator("tr").filter({ has: page.getByTestId("unlinked-charge-tag") });
  await row.getByRole("button", { name: "Row actions" }).click();
  for (const name of ["Accept as a fill", "Link to a fill", "Dismiss", "Request driver log"]) {
    await expect(page.getByRole("menuitem", { name, exact: true })).toBeVisible();
  }
  await expectGoodLook(page, ti, "row-menu");
  await page.keyboard.press("Escape");
});

test("4. The top chip is amber while charges wait, and shows only them when pressed", async ({ page }, ti) => {
  await openLogs(page);
  await expect(chip(page)).toContainText(/Card charges with no fill \([1-9]\d*\)/);
  if (!isPhone(page)) await expect(chip(page)).toHaveClass(/fffbeb/);
  await chip(page).click();
  await expect(chip(page)).toHaveAttribute("aria-pressed", "true");
  if (!isPhone(page)) await expect(chip(page)).toHaveClass(/d97706/);
  if (!isPhone(page)) {
    await expect(page.getByTestId("unlinked-charge-tag").filter({ visible: true }).first()).toBeVisible();
  }
  await expectGoodLook(page, ti, "chip-on");
  await chip(page).click();
  await expect(chip(page)).toHaveAttribute("aria-pressed", "false");
});

test("5. Phone: the fill's action sheet keeps every choice", async ({ page }, ti) => {
  test.skip(!isPhone(page), "Phone sheet");
  await openLogs(page);
  await chip(page).click();
  await press(page, "Show results");
  await page.getByRole("button", { name: /^More actions for/ }).filter({ visible: true }).first().click();
  const sheet = openDialog(page);
  for (const name of ["Accept as a fill", "Link to a fill", "Ask the driver to log it", "Dismiss"]) {
    await expect(sheet.getByRole("button", { name, exact: true })).toBeVisible();
  }
  await expectGoodLook(page, ti, "phone-sheet");
  await closeTop(page);
});

