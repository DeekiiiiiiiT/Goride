import { expect, type Page } from "@playwright/test";
import { isPhone } from "./fleetMaintenanceCheckHelpers";

export { expectGoodLook, isPhone, openDialog } from "./fleetMaintenanceCheckHelpers";

export type SettingsTab = "general" | "integrations" | "help";
const ROW: Record<SettingsTab, RegExp> = { general: /^General/, integrations: /^Integrations/, help: /^Help & Training/ };

/** Open Settings (home on phone, General on desktop), optionally one tab the way a person would. */
export async function openSettings(page: Page, tab?: SettingsTab) {
  await page.goto("/settings");
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(1200);
  if (tab) {
    const role = isPhone(page) ? "button" : "tab";
    await page.getByRole(role, { name: ROW[tab] }).filter({ visible: true }).first().click();
    await page.waitForTimeout(1000);
    await expect(page).toHaveURL(new RegExp(`tab=${tab}`));
  }
}

export async function press(page: Page, name: string | RegExp) {
  const b = page.getByRole("button", { name }).filter({ visible: true }).first();
  await b.scrollIntoViewIfNeeded();
  await b.click();
  await page.waitForTimeout(900);
}

/** A part of General: a screen of its own on a phone, a card on the page on desktop. */
export async function openPart(page: Page, name: RegExp) {
  await openSettings(page, "general");
  if (isPhone(page)) await press(page, name);
}

/** Open the account menu (phone: the More menu in the bottom bar; desktop: the account menu). */
export async function openAccountMenu(page: Page) {
  await press(page, isPhone(page) ? "More" : "Account menu");
}

/** Pick an item from the open account menu / sheet. */
export async function pickAccount(page: Page, name: string | RegExp) {
  await page
    .getByRole("menuitem", { name })
    .or(page.locator('[role="dialog"]:visible').last().getByRole("button", { name }))
    .filter({ visible: true })
    .first()
    .click();
  await page.waitForTimeout(1000);
}

export async function closeTop(page: Page) {
  const d = page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible').last();
  const btn = d.getByRole("button", { name: /^(Close|Cancel|Not now|Keep it)$/ }).filter({ visible: true }).last();
  if (await btn.isVisible().catch(() => false)) await btn.click();
  else await page.keyboard.press("Escape");
  await page.waitForTimeout(600);
}
