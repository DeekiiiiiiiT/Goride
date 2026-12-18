import { expect, type Page } from "@playwright/test";
import { openDialog } from "./fleetMaintenanceCheckHelpers";

export { closeDialog, expectGoodLook, isPhone, lookProblems, openDialog } from "./fleetMaintenanceCheckHelpers";

/** The five Fuel pages and their web addresses. */
export const FUEL = {
  queue: "/fuel-reimbursements",
  cards: "/fuel-cards",
  logs: "/fuel-logs",
  integrity: "/fuel-integrity",
  config: "/fuel-configuration",
} as const;

/** Open a Fuel page and wait until it has loaded. */
export async function openFuel(page: Page, which: keyof typeof FUEL) {
  await page.goto(FUEL[which]);
  await expect(page.getByText(/^Loading/).first()).toBeHidden({ timeout: 30_000 }).catch(() => {});
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(1200);
}

/** Click a button (or tab / menu row) by its visible name, first visible match. */
export async function press(page: Page, name: string | RegExp, role: "button" | "tab" | "menuitem" = "button") {
  const b = page.getByRole(role, { name }).filter({ visible: true }).first();
  await b.scrollIntoViewIfNeeded();
  await b.click();
  await page.waitForTimeout(900);
}

/** Pick a row from an open ⋯ menu (desktop) or action sheet (phone). */
export async function pickMenu(page: Page, name: string | RegExp) {
  await page
    .getByRole("menuitem", { name })
    .or(openDialog(page).getByRole("button", { name }))
    .filter({ visible: true })
    .first()
    .click();
  await page.waitForTimeout(900);
}

/** The topmost pop-up's own close (Cancel / Close / Keep …), else Escape. */
export async function closeTop(page: Page) {
  const d = page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible').last();
  const btn = d.getByRole("button", { name: /^(Cancel|Close|Keep card|Keep it|Back)$/ }).filter({ visible: true }).last();
  if (await btn.isVisible().catch(() => false)) await btn.click();
  else await page.keyboard.press("Escape");
  await page.waitForTimeout(600);
}

/** Fuel Cards: open the first card's ⋯ (phone sheet "More actions for card …", desktop "Open menu"). */
export async function openCardMenu(page: Page) {
  await press(page, /^(More actions for card|Open menu)/);
}

/** Transaction Logs: open the first fill's ⋯ (phone "More actions for …", desktop "Row actions"). */
export async function openFillMenu(page: Page) {
  await press(page, /^(More actions for|Row actions)/);
}
