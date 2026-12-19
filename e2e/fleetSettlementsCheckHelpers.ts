import { expect, type Page } from "@playwright/test";
import { isPhone } from "./fleetMaintenanceCheckHelpers";

export { expectGoodLook, isPhone } from "./fleetMaintenanceCheckHelpers";
export { closeTop, press, top } from "./fleetMoneyCheckHelpers";

/** Open Driver Settlements (optionally with web-address values) and wait until it has loaded. */
export async function openSettlements(page: Page, query = "") {
  await page.goto(`/driver-settlements${query}`);
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  await expect(page.getByTestId("driver-settlements-page")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/^Loading/).first()).toBeHidden({ timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(1200);
}

/** Collect / Pay / Reconciled: desktop switch, phone switch or ⋯ sheet. */
export async function chooseLane(page: Page, lane: "collect" | "pay" | "reconciled") {
  if (!isPhone(page)) {
    await page.getByTestId(`desk-mode-${lane}`).click();
  } else if (lane === "reconciled") {
    await page.getByTestId("settlements-more").click();
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: "Reconciled weeks" }).click();
  } else {
    await page.getByTestId(`direction-${lane}`).click();
  }
  await page.waitForTimeout(900);
}

/** Open a phone ⋯ sheet item. */
export async function phoneMenu(page: Page, item: string | RegExp) {
  await page.getByTestId("settlements-more").click();
  await page.waitForTimeout(500);
  await page.locator('[role="dialog"]:visible').last().getByRole("button", { name: item }).click();
  await page.waitForTimeout(900);
}

/** No bare "$" amounts (every amount reads J$x.00). */
export async function expectOnlyJd(page: Page) {
  const bad = await page.getByTestId("driver-settlements-page").evaluate((el) => {
    const t = (el as HTMLElement).innerText;
    return (t.match(/(^|[^J])\$\s?\d[\d,]*(\.\d+)?/g) || []).slice(0, 5);
  });
  expect(bad, "plain $ amounts").toEqual([]);
}

/** Desktop lists group rows by driver or week; open the first group so its row buttons show. */
export async function openFirstGroup(page: Page, until?: RegExp) {
  for (let i = 0; i < 6; i++) {
    if (until && (await page.getByRole("button", { name: until }).filter({ visible: true }).count())) return;
    const g = page.locator('[data-testid="cash-desk"] tr[aria-expanded="false"]').filter({ visible: true });
    if (!(await g.count())) return;
    await g.first().click();
    await page.waitForTimeout(700);
    if (!until) return;
  }
}

/** A reconciled week: phone card or desktop table row. */
export function reconciledRow(page: Page) {
  return isPhone(page)
    ? page.getByRole("button", { name: /Settled|Overpaid/ }).filter({ visible: true })
    : page.locator("tbody tr").filter({ visible: true });
}
