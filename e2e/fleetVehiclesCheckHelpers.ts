import { expect, type Page } from "@playwright/test";
import { openDialog } from "./fleetMaintenanceCheckHelpers";

export { closeDialog, expectGoodLook, isPhone, lookProblems, openDialog } from "./fleetMaintenanceCheckHelpers";

/** The car with the most to show on the test copy. */
export const CAR = /Toyota Roomy/;

/** Open the Vehicles list and wait until it has loaded. */
export async function openVehicles(page: Page) {
  await page.goto("/vehicles");
  await expect(page.getByText(/Loading/).first()).toBeHidden({ timeout: 30_000 }).catch(() => {});
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  await expect(page.getByRole("button", { name: /More actions for/ }).first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(500);
}

/** Open a car's ⋯ menu on the list (or on its own page): a dropdown on a computer, a sheet on a phone. */
export async function openCarMenu(page: Page, car: RegExp = CAR) {
  const more = page.getByRole("button", { name: new RegExp(`More actions for .*${car.source}`) }).first();
  await more.scrollIntoViewIfNeeded();
  await more.click();
  await page.waitForTimeout(500);
}

/** One item of the open ⋯ menu: a dropdown on a computer, a sheet on a phone. */
export const menuItem = (page: Page, name: string | RegExp) =>
  page.getByRole("menuitem", { name }).or(openDialog(page).getByRole("button", { name })).first();

/** Pick an item from the car's ⋯ menu: View details, Assign driver, Log service, Log fuel, Send alert to driver, Delete vehicle. */
export async function carAction(page: Page, name: string | RegExp, car: RegExp = CAR) {
  await openCarMenu(page, car);
  await menuItem(page, name).click();
  await page.waitForTimeout(900);
}

/** Open the car's own page and wait for its tabs. */
export async function openCarPage(page: Page, car: RegExp = CAR) {
  await openVehicles(page);
  await carAction(page, "View details", car);
  await expect(page.getByRole("tab", { name: "Performance" })).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(600);
}

/** Open one of the car page's tabs (Performance, Where is it now, Odometer, Km tracking, Profile). */
export async function openCarTab(page: Page, tab: string) {
  const t = page.getByRole("tab", { name: tab, exact: true }).first();
  await t.scrollIntoViewIfNeeded();
  await t.click();
  await page.waitForTimeout(1200);
}

/** True when a pop-up or sheet is open. */
export const dialogOpen = async (page: Page) => (await openDialog(page).count()) > 0;
