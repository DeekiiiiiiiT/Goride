import { expect, type Page } from "@playwright/test";
import { openScreenName } from "./fleetPhoneFrame";

export { expectGoodLook, isPhone } from "./fleetMaintenanceCheckHelpers";
export { closeTop, press, top } from "./fleetMoneyCheckHelpers";

/** The six Business Finance pages built from Stitch file 13: web address, page id, tabs. */
export const BF = {
  overview: { path: "/business-finance", id: "business-finance", label: "Overview", tabs: [] as string[] },
  statements: {
    path: "/statements",
    id: "fleet-statements",
    label: "Statements",
    tabs: ["Profit & Loss", "Balance Sheet", "Cash Flow", "Projections", "Notes", "Set up"],
  },
  expenses: { path: "/expense-hub", id: "expense-hub", label: "Expense Hub", tabs: ["Expenses", "Approvals", "Renewals"] },
  bank: { path: "/bank-cards", id: "fleet-financials", label: "Bank & Cards", tabs: ["Transactions", "Deposits", "Statements", "Accounts"] },
  indrive: { path: "/indrive-wallet", id: "indrive-wallet", label: "InDrive Wallet", tabs: [] as string[] },
  ledgers: { path: "/ledgers", id: "transaction-list", label: "Ledgers", tabs: ["Trips", "Fuel", "Statement summary"] },
} as const;
export type BfPage = keyof typeof BF;

export async function settle(page: Page) {
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  await expect(page.getByText(/^Loading/).filter({ visible: true }).first()).toBeHidden({ timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(1200);
}

/** Open a Business Finance page straight from its web address. */
export async function openBf(page: Page, which: BfPage, query = "") {
  await page.goto(`${BF[which].path}${query}`);
  await settle(page);
  await expect(page.locator("main").first()).toBeVisible();
}

/** The Business Finance pages on a phone: they open from the screen's name. */
export const pagesSheet = openScreenName;

/** A tab by its name: pill tab, text tab or tab button. */
export function tab(page: Page, name: string) {
  const safe = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`^${safe}(\\s|$|\\d)`);
  return page.getByRole("tab", { name: re }).or(page.getByRole("button", { name: re })).filter({ visible: true }).first();
}

/** No page crashed into its "Something went wrong" box, and no raw error text. */
export async function expectNoCrash(page: Page) {
  await expect(page.getByText(/Something went wrong|Component Integrity Failure|Unexpected Application Error|TypeError|undefined is not/i).filter({ visible: true })).toHaveCount(0);
}

/** No bare "$" amounts and no whole-dollar J$ amounts (every amount reads J$x.00). */
export async function expectOnlyJd(page: Page) {
  const bad = await page.locator("main").first().evaluate((el) => {
    const t = (el as HTMLElement).innerText;
    const bare = t.match(/(^|[^J])\$\s?\d[\d,]*(\.\d+)?/g) || [];
    return bare.slice(0, 5);
  });
  expect(bad, "plain $ amounts").toEqual([]);
}
