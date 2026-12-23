import { expect, type Page } from "@playwright/test";
import { isPhone } from "./fleetMaintenanceCheckHelpers";

export { expectGoodLook, isPhone } from "./fleetMaintenanceCheckHelpers";

export const MONEY = {
  earnings: "/earnings",
  policy: "/earnings-policy",
  schedule: "/earnings-policy?tab=schedule",
  wallet: "/wallet",
  cards: "/wallet?tab=payment-methods",
  payout: "/wallet?tab=payout",
  owed: "/owed-to-drivers",
} as const;

/** Name every check-made item starts with, so they are easy to spot and clean up. */
export const TEST_TAG = "ZZ Check";

export async function openMoney(page: Page, which: keyof typeof MONEY) {
  await page.goto(MONEY[which]);
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  await expect(page.getByText(/^Loading/).first()).toBeHidden({ timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(1000);
}

export async function press(page: Page, name: string | RegExp, role: "button" | "tab" | "radio" = "button") {
  const b = page.getByRole(role, { name }).filter({ visible: true }).first();
  await b.scrollIntoViewIfNeeded();
  await b.click();
  await page.waitForTimeout(700);
}

/** Topmost open pop-up (dialog, sheet or alert). */
export const top = (page: Page) => page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible').last();

export async function closeTop(page: Page) {
  const btn = top(page).getByRole("button", { name: /^(Close|Cancel|Keep editing)$/ }).filter({ visible: true }).last();
  if (await btn.isVisible().catch(() => false)) await btn.click();
  else await page.keyboard.press("Escape");
  await page.waitForTimeout(600);
}

/** The policy card for a name (Rules tab). */
export const policyCard = (page: Page, name: string) => page.getByTestId("policy-card").filter({ hasText: name });

/** Run a policy card action: desktop buttons, phone ⋯ sheet (tapping the card edits it). */
export async function policyAction(page: Page, name: string, action: "Edit" | "Schedule" | "Clone" | "Make default" | "Delete") {
  const card = policyCard(page, name).first();
  await card.scrollIntoViewIfNeeded();
  if (action === "Edit") {
    await card.getByRole("button", { name: `Edit ${name}`, exact: true }).click();
  } else if (isPhone(page)) {
    await card.getByRole("button", { name: `More actions for ${name}` }).click();
    await page.waitForTimeout(600);
    await top(page).getByRole("button", { name: action === "Delete" ? "Delete policy" : action }).click();
  } else {
    await card.getByRole("button", { name: action === "Delete" ? `Delete ${name}` : action, exact: action !== "Delete" }).click();
  }
  await page.waitForTimeout(900);
}

/**
 * A new company has no earnings policy yet (the test copy starts that way). Press
 * "Create default policy" on the empty page, as an owner would, so the policy checks have one.
 */
export async function ensureAPolicy(page: Page) {
  await openMoney(page, "policy");
  await page.waitForTimeout(800);
  if (await page.getByTestId("policy-card").count()) return;
  await page.getByRole("button", { name: "Create default policy" }).click();
  await expect(page.getByTestId("policy-card").first()).toBeVisible({ timeout: 15_000 });
}

/** Make a test policy by cloning the first policy and renaming it. Returns its name. */
export async function addTestPolicy(page: Page): Promise<string> {
  const name = `${TEST_TAG} policy ${Math.floor(1000 + Math.random() * 9000)}`;
  await ensureAPolicy(page);
  const first = page.getByTestId("policy-card").first();
  await expect(first).toBeVisible();
  const firstName = (await first.locator('h3, [data-testid="policy-name"]').first().innerText()).trim();
  await policyAction(page, firstName, "Clone");
  const d = top(page);
  await d.getByLabel("Policy name").fill(name);
  for (let i = 0; i < 4; i++) {
    await d.getByTestId("policy-next").click();
    await page.waitForTimeout(500);
    // A confirm box may be needed on a step (e.g. quota or allowance checks).
    const confirm = d.getByRole("checkbox").filter({ visible: true });
    if ((await d.getByRole("alert").count()) && (await confirm.count())) {
      await confirm.first().check().catch(() => confirm.first().click());
      await d.getByTestId("policy-next").click();
      await page.waitForTimeout(500);
    }
  }
  await d.getByTestId("policy-save").click();
  await expect(page.getByText("Policy saved").first()).toBeVisible();
  await expect(policyCard(page, name)).toBeVisible();
  return name;
}

export async function deleteTestPolicy(page: Page, name: string) {
  await openMoney(page, "policy");
  if (!(await policyCard(page, name).count())) return;
  await policyAction(page, name, "Delete");
  const d = top(page);
  const del = d.getByRole("button", { name: "Delete policy" });
  if (await del.isVisible().catch(() => false)) {
    await del.click();
    await expect(page.getByText("Policy deleted").first()).toBeVisible();
  } else {
    await closeTop(page);
  }
}
