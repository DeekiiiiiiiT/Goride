import { expect, type Page } from "@playwright/test";
import { openDialog } from "./fleetMaintenanceCheckHelpers";

export { closeDialog, expectGoodLook, isPhone, lookProblems, openDialog } from "./fleetMaintenanceCheckHelpers";

const BASE = "/vehicle-operations/inventory";

/** Open Inventory (optionally a ?tab=) and wait until it has loaded. */
export async function openInventory(page: Page, tab?: string) {
  await page.goto(tab ? `${BASE}?tab=${tab}` : BASE);
  await expect(page.getByText(/Loading/).first()).toBeHidden({ timeout: 30_000 }).catch(() => {});
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(900);
}

/** Click a button by its visible name or label (first visible match). */
export async function press(page: Page, name: string | RegExp) {
  const b = page.getByRole("button", { name }).filter({ visible: true }).first();
  await b.scrollIntoViewIfNeeded();
  await b.click();
  await page.waitForTimeout(900);
}

/** Pick a row from the open ⋯ menu or action sheet. */
export async function pickMenu(page: Page, name: string | RegExp) {
  const item = page
    .getByRole("menuitem", { name })
    .or(openDialog(page).getByRole("button", { name }))
    .filter({ visible: true })
    .first();
  await item.click();
  await page.waitForTimeout(900);
}

/** Open the Inventory header ⋯ menu (desktop "More options", phone "More actions"). */
export async function openMoreMenu(page: Page) {
  await press(page, /^(More options|More actions)$/);
}

/** Open one of the overview ⋯ pop-ups: Settings, Locations, Setup guide. */
export async function openFromMenu(page: Page, name: string) {
  await openInventory(page);
  await openMoreMenu(page);
  await pickMenu(page, name);
  await expect(openDialog(page)).toBeVisible();
}

/** The topmost pop-up's own close (X / Close / Cancel), else Escape. */
export async function closeTop(page: Page) {
  const d = openDialog(page);
  const btn = d.getByRole("button", { name: /^(Cancel|Close|Close dialog|Close drawer|Keep it|Back)$/ }).filter({ visible: true }).last();
  if (await btn.isVisible().catch(() => false)) await btn.click();
  else await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
}
