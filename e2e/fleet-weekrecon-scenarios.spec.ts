import { expect, test } from "@playwright/test";
import {
  closeTop,
  expectGoodLook,
  expectNoCrash,
  expectOnlyJd,
  goToStep,
  isPhone,
  openWeek,
  openWeekList,
  pickWeek,
  STEPS,
  top,
} from "./fleetWeekReconCheckHelpers";
import { openScreenName, searchBox, topBarBack } from "./fleetPhoneFrame";

/**
 * Week Reconciliation scenarios on the TEST COPY, phone (393×852) and desktop (1440×900).
 * Nothing is saved: no upload, assign, seal, finalize, close or approval is confirmed. Forms are opened and closed only.
 * Run: pnpm check:weekrecon
 */

test.describe("Week list", () => {
  test("1. Week list shows the three numbers, the tabs and week cards", async ({ page }, ti) => {
    await openWeekList(page);
    await expect((isPhone(page) ? page : page.getByTestId("recon-week-list")).getByRole("heading", { name: "Week Reconciliation", level: 1 })).toBeVisible();
    for (const k of ["recon-kpi-open", "recon-kpi-missing", "recon-kpi-oldest"]) await expect(page.getByTestId(k)).toBeVisible();
    await expect(page.getByTestId("recon-tab-outstanding")).toHaveAttribute("aria-selected", "true");
    if (isPhone(page)) {
      await expect((await openScreenName(page)).getByRole("button", { name: "Week Reconciliation", exact: true })).toHaveAttribute("aria-current", "page");
      await closeTop(page);
      await searchBox(page, "Search week");
      await expect(page.getByTestId("recon-filters")).toBeVisible();
    } else {
      await expect(page.getByTestId("recon-year-picker")).toBeVisible();
    }
    const cards = page.locator('[data-testid^="recon-open-"]');
    if (await cards.count()) await expect(cards.first()).toHaveText(/Open week|View week/);
    else await expect(page.getByText("Every ended week is closed.")).toBeVisible();
    await expectOnlyJd(page);
    await expectGoodLook(page, ti, "week-list");
  });

  test("2. Reconciled tab lists closed weeks with View week", async ({ page }, ti) => {
    await openWeekList(page);
    await page.getByTestId("recon-tab-completed").click();
    await page.waitForTimeout(1500);
    await expect(page.getByTestId("recon-tab-completed")).toHaveAttribute("aria-selected", "true");
    const cards = page.locator('[data-testid^="recon-open-"]');
    if (await cards.count()) await expect(cards.first()).toHaveText(/View week/);
    else await expect(page.getByText("No closed weeks yet.")).toBeVisible();
    await expectGoodLook(page, ti, "reconciled");
  });

  test("3. Year filter: phone sheet opens and closes, desktop picker changes", async ({ page }, ti) => {
    await openWeekList(page);
    if (isPhone(page)) {
      await page.getByTestId("recon-filters").click();
      await page.waitForTimeout(600);
      await expect(top(page).getByTestId("recon-year-picker")).toBeVisible();
      await expectGoodLook(page, ti, "filter-sheet");
      await top(page).getByTestId("recon-year-picker").selectOption({ label: "All years" });
      await top(page).getByRole("button", { name: "Show weeks" }).click();
      await page.waitForTimeout(600);
      await expect(page.locator('[role="dialog"]:visible')).toHaveCount(0);
    } else {
      const y = String(new Date().getFullYear());
      await page.getByTestId("recon-year-picker").selectOption(y);
      await page.waitForTimeout(1500);
      await expect(page.getByTestId("recon-year-picker")).toHaveValue(y);
      await page.getByTestId("recon-year-picker").selectOption("all");
      await page.waitForTimeout(1000);
    }
  });

  test("4. Phone search narrows the list and says when nothing matches", async ({ page }) => {
    test.skip(!isPhone(page), "phone-only search box");
    await openWeekList(page);
    await (await searchBox(page, "Search week")).fill("zzzz no such week");
    await expect(page.getByText("No week matches that search.")).toBeVisible();
    await (await searchBox(page, "Search week")).fill("");
  });
});

test.describe("A week", () => {
  test("5. Open week shows the frame; All weeks goes back to the list", async ({ page }, ti) => {
    const week = await pickWeek(page, "open");
    test.skip(!week, "no open week on the test copy");
    await page.getByTestId(`recon-open-${week}`).click();
    await expect(page.getByTestId("recon-week-desk")).toBeVisible({ timeout: 45_000 });
    await page.waitForTimeout(1500);
    await expect(page).toHaveURL(new RegExp(`week=${week}`));
    if (isPhone(page)) await expect(page.getByTestId("recon-step-picker")).toContainText(/Step \d of \d/);
    else {
      await expect(page.getByTestId("recon-step-sources")).toBeVisible();
      await expect(page.getByText("Week steps")).toBeVisible();
      await expect(page.getByTestId("recon-telematics-tile").filter({ visible: true })).toBeVisible();
    }
    await expect(page.getByTestId("recon-summary-sources")).toBeAttached();
    await expectNoCrash(page);
    await expectGoodLook(page, ti, "week-frame");
    await (isPhone(page) ? topBarBack(page) : page.locator('[data-testid^="recon-all-weeks"]').filter({ visible: true }).first()).click();
    await expect(page.getByTestId("recon-week-list")).toBeVisible({ timeout: 20_000 });
  });

  test("6. Step picker moves between steps and the web address follows", async ({ page }, ti) => {
    const week = await pickWeek(page, "open");
    test.skip(!week, "no open week on the test copy");
    await openWeek(page, week!, "sources");
    if (isPhone(page)) {
      await page.getByTestId("recon-step-picker").click();
      await page.waitForTimeout(600);
      await expect(top(page).getByText("Week steps").first()).toBeVisible();
      await expectGoodLook(page, ti, "step-sheet");
      await closeTop(page);
    }
    await goToStep(page, "tolls");
    await expect(page).toHaveURL(/step=tolls/);
    await page.reload();
    await expect(page.getByTestId("recon-week-desk")).toBeVisible({ timeout: 45_000 });
    await expect(page).toHaveURL(/step=tolls/);
  });

  for (const step of STEPS) {
    test(`7. Step ${STEPS.indexOf(step) + 1} (${step}) opens without errors`, async ({ page }, ti) => {
      const week = await pickWeek(page, "open");
      test.skip(!week, "no open week on the test copy");
      await openWeek(page, week!, step);
      await expectNoCrash(page);
      await expect(page.getByTestId("recon-week-desk").locator("section").filter({ visible: true }).first()).toBeVisible();
      await expectOnlyJd(page);
      await expectGoodLook(page, ti, `step-${step}`);
    });
  }

  for (const step of STEPS) {
    test(`7b. Closed week · step ${STEPS.indexOf(step) + 1} (${step}) shows its saved numbers`, async ({ page }, ti) => {
      const week = await pickWeek(page, "closed");
      test.skip(!week, "no closed week on the test copy");
      await openWeek(page, week!, step);
      await expectNoCrash(page);
      await expectOnlyJd(page);
      await expectGoodLook(page, ti, `closed-${step}`);
    });
  }

  test("8. A closed week opens its Week result", async ({ page }, ti) => {
    const week = await pickWeek(page, "closed");
    test.skip(!week, "no closed week on the test copy");
    await page.getByTestId(`recon-open-${week}`).click();
    await expect(page.getByTestId("recon-week-desk")).toBeVisible({ timeout: 45_000 });
    await page.waitForTimeout(2000);
    await goToStep(page, "close");
    await expectNoCrash(page);
    await expect(page.getByText(/Week result|This week is closed/).filter({ visible: true }).first()).toBeVisible();
    await expectGoodLook(page, ti, "week-result");
  });

  test("9. Phone: See all numbers opens the week's numbers, and Back returns to the step", async ({ page }) => {
    test.skip(!isPhone(page), "phone-only button");
    const week = await pickWeek(page, "open");
    test.skip(!week, "no open week on the test copy");
    await openWeek(page, week!, "sources");
    await page.getByRole("button", { name: "See all numbers" }).click();
    await page.waitForTimeout(900);
    await expect(page.getByTestId("recon-summary-sources")).toBeInViewport();
    await topBarBack(page).click();
    await expect(page.getByTestId("recon-summary-sources")).toBeHidden();
    await expect(page.getByTestId("recon-week-desk")).toBeVisible();
  });

  test("10. A week that is not on the list still opens from its address", async ({ page }) => {
    await page.goto("/week-reconciliation?line=rideshare&week=2025-01-06&step=sources");
    await expect(page.getByTestId("recon-week-desk").or(page.getByTestId("recon-week-preparing"))).toBeVisible({ timeout: 45_000 });
    await expectNoCrash(page);
  });
});
