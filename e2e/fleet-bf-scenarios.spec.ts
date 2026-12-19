import { expect, test } from "@playwright/test";
import {
  BF,
  closeTop,
  expectGoodLook,
  expectNoCrash,
  expectOnlyJd,
  isPhone,
  openBf,
  settle,
  strip,
  tab,
  top,
  type BfPage,
} from "./fleetBfCheckHelpers";

/**
 * Business Finance scenarios (Stitch file 13): the six pages on phone and desktop, on the TEST COPY.
 * Open-and-cancel only: nothing is saved. Run: pnpm check:bf
 */
const PAGES = Object.keys(BF) as BfPage[];

for (const p of PAGES) {
  test(`1 ${BF[p].label}: opens from its web address, J$ only, good look`, async ({ page }, ti) => {
    await openBf(page, p);
    await expect(page).toHaveURL(new RegExp(`${BF[p].path}`));
    await expectNoCrash(page);
    await expectOnlyJd(page);
    await expectGoodLook(page, ti, `${BF[p].label} loaded`);
  });

  test(`2 ${BF[p].label}: reload keeps the page`, async ({ page }) => {
    await openBf(page, p);
    await page.reload();
    await settle(page);
    await expect(page).toHaveURL(new RegExp(`${BF[p].path}`));
    await expectNoCrash(page);
  });

  test(`3 ${BF[p].label}: phone page strip marks this page`, async ({ page }) => {
    test.skip(!isPhone(page), "the strip is phone and tablet only");
    await openBf(page, p);
    await expect(strip(page)).toBeVisible();
    await expect(strip(page).locator('[aria-current="page"]')).toHaveText(BF[p].label);
  });

  for (const t of BF[p].tabs) {
    test(`4 ${BF[p].label}: tab ${t} opens`, async ({ page }, ti) => {
      await openBf(page, p);
      const b = tab(page, t);
      await expect(b).toBeVisible();
      await b.click();
      await settle(page);
      await expectNoCrash(page);
      await expectOnlyJd(page);
      await expectGoodLook(page, ti, `${BF[p].label} · ${t}`);
    });
  }
}

test("5 Strip: tap Statements from the Overview, then Back returns", async ({ page }) => {
  test.skip(!isPhone(page), "the strip is phone and tablet only");
  await openBf(page, "overview");
  await strip(page).getByRole("button", { name: "Statements" }).click();
  await settle(page);
  await expect(page).toHaveURL(/\/statements/);
  await page.goBack();
  await settle(page);
  await expect(page).toHaveURL(/\/business-finance/);
  await expect(page.getByTestId("bf-overview")).toBeVisible();
});

/** Open a pop-up by its button, check it, and close it without saving. */
async function openAndClose(page: import("@playwright/test").Page, ti: import("@playwright/test").TestInfo, opener: import("@playwright/test").Locator, what: string) {
  await expect(opener).toBeVisible();
  await opener.scrollIntoViewIfNeeded();
  await opener.click();
  await page.waitForTimeout(900);
  await expect(top(page)).toBeVisible();
  await expectNoCrash(page);
  await expectGoodLook(page, ti, what);
  await closeTop(page);
  if (await top(page).isVisible().catch(() => false)) await closeTop(page);
  await expect(top(page)).toBeHidden();
}

const firstButton = (page: import("@playwright/test").Page, name: RegExp) =>
  page.getByRole("button", { name }).filter({ visible: true }).first();

test("6 Overview: dates picker opens and cancels", async ({ page }, ti) => {
  await openBf(page, "overview");
  // Phone: the date button opens the Dates sheet. Desktop: the bar's Custom button opens the calendar.
  const opener = isPhone(page) ? firstButton(page, /Last week|This week|This month|Mon \d|dates/i) : firstButton(page, /^Custom/i);
  await openAndClose(page, ti, opener, "Overview dates");
});

test("7 Overview: ⋯ more actions sheet (phone)", async ({ page }, ti) => {
  test.skip(!isPhone(page), "phone only");
  await openBf(page, "overview");
  await openAndClose(page, ti, firstButton(page, /More Business Finance actions/i), "Overview more");
});

test("8 Statements: period picker and Export open and close", async ({ page }, ti) => {
  await openBf(page, "statements");
  // Phone: the period button opens the Period sheet. Desktop: the period picker sits on the page.
  if (isPhone(page)) await openAndClose(page, ti, page.getByTestId("statements-period").filter({ visible: true }).first(), "Statements period");
  else await expect(page.getByTestId("statements-period").filter({ visible: true }).first()).toBeVisible();
  await openAndClose(page, ti, page.getByTestId("statements-export").filter({ visible: true }).first(), "Statements export");
});

test("9 Expense Hub: New expense step opens and cancels", async ({ page }, ti) => {
  await openBf(page, "expenses");
  const b = firstButton(page, /New expense/i);
  test.skip(!(await b.isVisible().catch(() => false)), "adding bills is switched off for this company");
  await openAndClose(page, ti, b, "New expense step 1");
});

test("10 Expense Hub: period picker opens and cancels", async ({ page }, ti) => {
  await openBf(page, "expenses");
  if (isPhone(page)) await openAndClose(page, ti, firstButton(page, /^Period: .* Change$/), "Expense Hub period");
  else await expect(page.getByTestId("expense-hub-period").filter({ visible: true }).first()).toBeVisible();
});

test("11 Expense Hub: Renewals → Add a renewal opens and cancels", async ({ page }, ti) => {
  await openBf(page, "expenses");
  await tab(page, "Renewals").click();
  await settle(page);
  const b = firstButton(page, /Add a renewal/i);
  test.skip(!(await b.isVisible().catch(() => false)), "adding renewals is switched off for this company");
  await openAndClose(page, ti, b, "Add a renewal");
});

test("12 Bank & Cards: Upload a statement opens and cancels", async ({ page }, ti) => {
  await openBf(page, "bank");
  if (isPhone(page)) {
    const fab = firstButton(page, /^Upload/i);
    await openAndClose(page, ti, fab, "Upload a statement (phone)");
  } else {
    await openAndClose(page, ti, firstButton(page, /Upload (a )?statement/i), "Upload a statement");
  }
});

test("13 Bank & Cards: phone ⋯ sheet and Filters sheet", async ({ page }, ti) => {
  test.skip(!isPhone(page), "phone only");
  await openBf(page, "bank");
  await openAndClose(page, ti, firstButton(page, /More (Bank|actions)|⋯/i), "Bank & Cards more");
  const filters = firstButton(page, /^Filters?/i);
  // The Filters button sits with the payment list; the test copy may have no payments this week.
  if (await filters.isVisible().catch(() => false)) await openAndClose(page, ti, filters, "Bank & Cards filters");
});

test("14 Bank & Cards: Accounts → Add account opens and cancels", async ({ page }, ti) => {
  await openBf(page, "bank");
  await tab(page, "Accounts").click();
  await settle(page);
  await openAndClose(page, ti, firstButton(page, /Add (an )?account/i), "Add an account");
});

test("15 InDrive Wallet: period picker and Quick top-up open and close", async ({ page }, ti) => {
  await openBf(page, "indrive");
  await openAndClose(page, ti, page.getByTestId("indrive-wallet-week-picker").filter({ visible: true }).first(), "InDrive period");
  const quick = page.getByTestId("indrive-wallet-quick-open").filter({ visible: true }).first();
  test.skip(!(await quick.isVisible().catch(() => false)), "no edit rights or no drivers");
  await openAndClose(page, ti, quick, "InDrive quick top-up");
});

test("16 InDrive Wallet: a driver's actions open and close", async ({ page }, ti) => {
  await openBf(page, "indrive");
  const card = page.getByTestId("indrive-wallet-driver-card").filter({ visible: true }).first();
  test.skip(!(await card.isVisible().catch(() => false)), "no InDrive drivers in this week");
  if (isPhone(page)) {
    await openAndClose(page, ti, card.getByRole("button", { name: /More|⋯|actions/i }).first(), "InDrive driver actions");
  } else {
    await openAndClose(page, ti, card.getByRole("button").first(), "InDrive driver");
  }
});

test("17 Ledgers: ⋯ more sheet and the period picker (phone)", async ({ page }, ti) => {
  test.skip(!isPhone(page), "phone only");
  await openBf(page, "ledgers");
  await openAndClose(page, ti, page.getByTestId("ledger-more").filter({ visible: true }).first(), "Ledgers more");
  const per = page.getByTestId("ledger-phone-period").filter({ visible: true }).first();
  if (await per.isVisible().catch(() => false)) await openAndClose(page, ti, per, "Ledgers period");
});

test("18 Ledgers: a trip opens its detail and closes", async ({ page }, ti) => {
  await openBf(page, "ledgers");
  // Phone: each trip card has a View button. Desktop: the whole row opens the trip.
  const view = isPhone(page) ? firstButton(page, /^View (trip|details)/i) : page.getByTestId("trip-row").filter({ visible: true }).first();
  test.skip(!(await view.isVisible().catch(() => false)), "no trips in this week on the test copy");
  await openAndClose(page, ti, view, "Trip detail");
});

test("19 Ledgers: Log trips step 1 opens and cancels", async ({ page }, ti) => {
  await openBf(page, "ledgers");
  const b = firstButton(page, /Log trips|Log a trip|Add trip/i);
  test.skip(!(await b.isVisible().catch(() => false)), "no permission to log trips");
  await openAndClose(page, ti, b, "Log trips step 1");
});

test("20 No access: a page address the user can't open is never blank", async ({ page }) => {
  await page.goto("/statements?zz=1");
  await settle(page);
  await expect(page.locator("main").first()).not.toBeEmpty();
});
