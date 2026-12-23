import { expect, type Page } from "@playwright/test";
import { isPhone } from "./fleetMaintenanceCheckHelpers";

export { expectGoodLook, isPhone } from "./fleetMaintenanceCheckHelpers";
export { closeTop, press, top } from "./fleetMoneyCheckHelpers";

/** The eight week steps, in order (ids from @roam/finance-core). */
export const STEPS = ["sources", "attribution", "tolls", "tag_account", "fuel", "trips_earnings", "settlement_preview", "close"] as const;
export type Step = (typeof STEPS)[number];

async function settle(page: Page) {
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  await expect(page.getByText(/^Loading/).first()).toBeHidden({ timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(1200);
}

/** Open the Week Reconciliation week list and wait until it has loaded. */
export async function openWeekList(page: Page, query = "") {
  await page.goto(`/week-reconciliation${query}`);
  await expect(page.getByTestId("recon-week-list")).toBeVisible({ timeout: 30_000 });
  await settle(page);
}

/** Week keys on the list's current tab. */
export async function weekKeys(page: Page): Promise<string[]> {
  const ids = await page.locator('[data-testid^="recon-open-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid") || ""));
  return ids.map((id) => id.replace("recon-open-", "")).filter(Boolean);
}

/** The oldest open week (Outstanding tab) or the newest closed week (Reconciled tab), or null when the tab is empty. */
export async function pickWeek(page: Page, kind: "open" | "closed"): Promise<string | null> {
  await openWeekList(page);
  if (kind === "closed") {
    await page.getByTestId("recon-tab-completed").click();
    await settle(page);
  }
  return (await weekKeys(page))[0] ?? null;
}

/** Open one week on one step straight from the web address. */
export async function openWeek(page: Page, week: string, step?: Step) {
  await page.goto(`/week-reconciliation?line=rideshare&week=${week}${step ? `&step=${step}` : ""}`);
  await expect(page.getByTestId("recon-week-desk").or(page.getByTestId("recon-week-desk-loading"))).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("recon-week-desk")).toBeVisible({ timeout: 45_000 });
  await settle(page);
}

/** No step crashed into its "Something went wrong" box. */
export async function expectNoCrash(page: Page) {
  await expect(page.getByText(/Something went wrong|Component Integrity Failure|could not show this step/i).filter({ visible: true })).toHaveCount(0);
}

/** No bare "$" amounts (every amount reads J$x.00). */
export async function expectOnlyJd(page: Page) {
  const bad = await page.locator("main, body").first().evaluate((el) => {
    const t = (el as HTMLElement).innerText;
    return (t.match(/(^|[^J])\$\s?\d[\d,]*(\.\d+)?/g) || []).slice(0, 5);
  });
  expect(bad, "plain $ amounts").toEqual([]);
}

/** Desktop rail button or phone step sheet. */
export async function goToStep(page: Page, step: Step) {
  if (isPhone(page)) {
    await page.getByTestId("recon-step-picker").click();
    await page.waitForTimeout(600);
    await page.getByTestId(`recon-step-phone-${step}`).click();
  } else {
    await page.getByTestId(`recon-step-${step}`).click();
  }
  await settle(page);
}
