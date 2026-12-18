import { expect, type Page } from "@playwright/test";
import { isPhone } from "./fleetMaintenanceCheckHelpers";

export { expectGoodLook, isPhone, openDialog } from "./fleetMaintenanceCheckHelpers";

export const TOLLS = { tags: "/toll-management/tag-inventory", health: "/toll-management/tolls" } as const;

export async function openTolls(page: Page, which: keyof typeof TOLLS) {
  await page.goto(TOLLS[which]);
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(1200);
}

export async function press(page: Page, name: string | RegExp, role: "button" | "option" | "tab" = "button") {
  const b = page.getByRole(role, { name }).filter({ visible: true }).first();
  await b.scrollIntoViewIfNeeded();
  await b.click();
  await page.waitForTimeout(700);
}

/** Topmost open pop-up (dialog, sheet or alert). */
export const top = (page: Page) => page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible').last();

export async function closeTop(page: Page) {
  const btn = top(page).getByRole("button", { name: /^(Close|Cancel|Keep it)$/ }).filter({ visible: true }).last();
  if (await btn.isVisible().catch(() => false)) await btn.click();
  else await page.keyboard.press("Escape");
  await page.waitForTimeout(600);
}

/** Run one action on a tag: desktop row button, phone ⋯ sheet. */
export async function tagAction(page: Page, last4: string, action: "history" | "assign" | "unassign" | "edit" | "retire") {
  if (isPhone(page)) {
    await press(page, `More actions for tag ending ${last4}`);
    const label = { history: "View history", assign: "Assign to a car", unassign: "Unassign from car", edit: "Edit tag", retire: "Retire tag" }[action];
    await top(page).getByRole("button", { name: label }).click();
  } else {
    const label = { history: "View history for", assign: "Assign", unassign: "Unassign", edit: "Edit", retire: "Retire" }[action];
    await press(page, `${label} tag ending ${last4}`);
  }
  await page.waitForTimeout(800);
}

/** Add a test tag through the app (the test copy starts with none). Returns its last 4 digits. */
export async function addTestTag(page: Page): Promise<string> {
  const last4 = String(1000 + Math.floor(Math.random() * 9000));
  await openTolls(page, "tags");
  await press(page, /^Add tag$/);
  const d = top(page);
  await d.getByLabel("Tag number").fill(`ZZTEST99${last4}`);
  await d.getByRole("button", { name: /^Add tag$/ }).click();
  await expect(page.getByText(/Toll tag added/i).first()).toBeVisible();
  await expect(top(page)).toHaveCount(0);
  return last4;
}
