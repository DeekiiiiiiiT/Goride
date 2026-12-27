import { expect, test } from "@playwright/test";
import {
  chooseLane,
  closeTop,
  expectGoodLook,
  expectOnlyJd,
  isPhone,
  openFirstGroup,
  openSettlements,
  reconciledRow,
  phoneMenu,
  top,
} from "./fleetSettlementsCheckHelpers";
import { openScreenName, searchBox, topBarBack } from "./fleetPhoneFrame";

/**
 * Driver Settlements scenarios on the TEST COPY, phone (393×852) and desktop (1440×900).
 * Nothing is saved: every Collect / Pay / Write off / Undo / batch form is opened and closed only.
 * Run: pnpm check:settlements
 */

const moneyText = /J\$[\d,]+\.\d{2}/;

test.describe("Cash desk", () => {
  test("1. Page shows the desk with J$ money cards and the right controls", async ({ page }, ti) => {
    await openSettlements(page);
    if (isPhone(page)) {
      const pages = await openScreenName(page);
      await expect(pages.getByRole("button", { name: "Driver Settlements", exact: true })).toHaveAttribute("aria-current", "page");
      await closeTop(page);
      await expect(page.getByTestId("direction-collect")).toHaveAttribute("aria-selected", "true");
      await expect((await searchBox(page, "Search driver"))).toBeVisible();
      await expect(page.getByTestId("phone-stats")).toContainText(moneyText);
    } else {
      await expect(page.getByRole("heading", { name: "Driver Settlements", level: 1 })).toBeVisible();
      await expect(page.getByRole("tab", { name: /^Cash desk/ })).toHaveAttribute("aria-selected", "true");
      await expect(page.getByRole("tab", { name: /^Close Week/ })).toHaveCount(0);
      await expect(page.getByTestId("close-a-week")).toBeVisible();
      for (const k of ["kpi-driver-owes", "kpi-cash-held", "kpi-fleet-owes", "kpi-awaiting", "kpi-cleared"]) {
        await expect(page.getByTestId(k)).toContainText(moneyText);
      }
      await expect(page.getByTestId("log-cash-open")).toBeVisible();
      await expect(page.getByTestId("period-button")).toBeVisible();
    }
    await expect(page.getByTestId("status-outstanding")).toHaveAttribute("aria-selected", "true");
    await expectOnlyJd(page);
    await expectGoodLook(page, ti, "cash-desk");
  });

  test("2. Pay lane shows Fleet owes and Paid out; the lane stays after a reload", async ({ page }, ti) => {
    await openSettlements(page);
    await chooseLane(page, "pay");
    await expect(page).toHaveURL(/desk=pay/);
    await expect(page.getByTestId("status-done")).toHaveText("Paid out");
    if (isPhone(page)) await expect(page.getByTestId("phone-stats")).toContainText("Fleet owes");
    await expectGoodLook(page, ti, "pay-lane");
    await page.reload();
    await page.waitForTimeout(2000);
    if (isPhone(page)) await expect(page.getByTestId("direction-pay")).toHaveAttribute("aria-selected", "true");
    else await expect(page.getByTestId("desk-mode-pay")).toHaveAttribute("aria-selected", "true");
  });

  test("3. Awaiting clear and Cash logged lists open and stay after a reload", async ({ page }, ti) => {
    await openSettlements(page);
    await page.getByTestId("status-awaiting").click();
    await page.waitForTimeout(900);
    await expect(page).toHaveURL(/status=awaiting/);
    // On a computer the list itself: its explaining sentence is gone.
    await expect(isPhone(page) ? page.getByText(/waiting for the bank/).filter({ visible: true }).first() : page.locator("main table tbody tr").or(page.locator("main").getByText(/^(Nothing|No )/)).filter({ visible: true }).first()).toBeVisible();
    await expectGoodLook(page, ti, "awaiting");
    await page.getByTestId("status-done").click();
    await page.waitForTimeout(900);
    await expect(page).toHaveURL(/status=done/);
    await expect(isPhone(page) ? page.getByText(/\d+ receipts? · J\$|Nothing|No cash/).filter({ visible: true }).first() : page.locator("main table tbody tr").or(page.locator("main").getByText(/^(Nothing|No )/)).filter({ visible: true }).first()).toBeVisible();
    await expectOnlyJd(page);
    await expectGoodLook(page, ti, "cash-logged");
    await page.reload();
    await page.waitForTimeout(2000);
    await expect(page.getByTestId("status-done")).toHaveAttribute("aria-selected", "true");
  });

  test("4. Reconciled weeks open and you can go back to the desk", async ({ page }, ti) => {
    await openSettlements(page);
    await chooseLane(page, "reconciled");
    await expect(page).toHaveURL(/desk=reconciled/);
    await expect(isPhone(page) ? page.getByText(/Fleet vs Driver/).filter({ visible: true }).first() : page.locator("main table tbody tr").or(page.locator("main").getByText(/^(Nothing|No )/)).filter({ visible: true }).first()).toBeVisible();
    await expectOnlyJd(page);
    await expectGoodLook(page, ti, "reconciled");
    if (isPhone(page)) await topBarBack(page).click();
    else await page.getByTestId("desk-mode-collect").click();
    await page.waitForTimeout(800);
    await expect(page).not.toHaveURL(/desk=reconciled/);
  });

  test("5. Period picker lists settlement weeks; picking one turns All open off", async ({ page }, ti) => {
    await openSettlements(page);
    if (isPhone(page)) {
      await page.getByTestId("settlements-more").click();
      await top(page).getByRole("button", { name: /^Filters/ }).click();
      await page.waitForTimeout(600);
      const sheet = top(page);
      await expect(sheet.getByText("Settlement week").first()).toBeVisible();
      await sheet.getByRole("switch").click();
      await expect(sheet.getByRole("switch")).toHaveAttribute("aria-checked", "true");
      await expectGoodLook(page, ti, "filter-sheet");
      await sheet.getByTestId("period-picker").getByRole("button").filter({ hasText: /\d{4}/ }).nth(1).click();
      await page.waitForTimeout(900);
      await page.getByTestId("settlements-more").click();
      await top(page).getByRole("button", { name: /^Filters/ }).click();
      await page.waitForTimeout(600);
      await expect(top(page).getByRole("switch")).toHaveAttribute("aria-checked", "false");
      await closeTop(page);
    } else {
      await page.locator("#settlements-all-open").click();
      await expect(page.locator("#settlements-all-open")).toHaveAttribute("aria-checked", "true");
      await expect(page.getByText("Every open week, dates ignored")).toBeVisible();
      await page.getByTestId("period-button").click();
      await page.waitForTimeout(600);
      const picker = page.getByTestId("period-picker").filter({ visible: true }).first();
      await expect(picker.getByRole("tab", { name: "Settlement window" })).toBeVisible();
      await expectGoodLook(page, ti, "period-picker");
      await picker.locator("ul button").nth(1).click();
      await page.waitForTimeout(900);
      await expect(page.locator("#settlements-all-open")).toHaveAttribute("aria-checked", "false");
    }
  });

  test("6. The (i) on a money card explains it", async ({ page }) => {
    await openSettlements(page);
    const info = page.getByRole("button", { name: "About Driver owes" }).filter({ visible: true }).first();
    if (isPhone(page)) {
      // Phone: the explanations sit behind the screen's name.
      await expect(await openScreenName(page)).toContainText("still need to pay the fleet");
      await closeTop(page);
    } else {
      await info.hover();
      await expect(page.getByRole("tooltip").first()).toContainText("still need to pay the fleet");
    }
  });

  test("7. Log cash: pick a driver from a searchable list, then the Log cash form opens", async ({ page }, ti) => {
    await openSettlements(page);
    if (isPhone(page)) await phoneMenu(page, "Log cash");
    else await page.getByTestId("log-cash-open").click();
    await page.waitForTimeout(700);
    const picker = top(page);
    await expect(picker.getByTestId("log-cash-picker")).toBeVisible();
    await expect(picker.getByTestId("log-cash-continue")).toBeDisabled();
    await expectGoodLook(page, ti, "log-cash-picker");
    await picker.getByPlaceholder("Search driver…").fill("zz-no-such-driver");
    await expect(picker.getByText("No driver matches that name.")).toBeVisible();
    await picker.getByPlaceholder("Search driver…").fill("");
    const first = picker.getByRole("option").first();
    test.skip(!(await first.count()), "The test copy has no drivers.");
    await first.click();
    await picker.getByTestId("log-cash-continue").click();
    await page.waitForTimeout(1200);
    await expect(top(page)).toContainText(/Log cash/i);
    await expectGoodLook(page, ti, "log-cash-form");
    await closeTop(page);
  });

  test("8. Collect on a week opens the Log cash form (or says the week is still open)", async ({ page }) => {
    await openSettlements(page);
    const collect = page.getByRole("button", { name: /^Collect/ }).filter({ visible: true }).filter({ hasNotText: /selected/ });
    test.skip(!(await collect.count()), "Nothing to collect on the test copy.");
    await collect.first().click();
    await page.waitForTimeout(1200);
    const opened = await top(page).isVisible().catch(() => false);
    if (opened) {
      await expect(top(page)).toContainText(/Log cash|This week is closed/i);
      await closeTop(page);
    } else {
      await expect(page.getByText(/still open|ends/i).first()).toBeVisible();
    }
  });

  test("9. Pay on a week opens Pay driver step 1 of 2", async ({ page }, ti) => {
    await openSettlements(page);
    await chooseLane(page, "pay");
    if (!isPhone(page)) await openFirstGroup(page, /^Pay\b/);
    const pay = page.getByRole("button", { name: /^Pay\b/ }).filter({ visible: true }).filter({ hasNotText: /selected|Money out/ });
    test.skip(!(await pay.count()), "Every week the fleet owes on the test copy is closed (shows Week closed).");
    await pay.first().click();
    await page.waitForTimeout(1200);
    if (await top(page).isVisible().catch(() => false)) {
      await expect(top(page)).toContainText(/Step 1 of 2|This week is closed/);
      await expectGoodLook(page, ti, "pay-driver");
      await closeTop(page);
    }
  });

  test("10b. Phone: opening Approvals drops the picked weeks and their button", async ({ page }) => {
    test.skip(!isPhone(page), "phone only");
    const row = { id: "zz-mv", kind: "collect", driverId: "zz", driverName: "Andre Campbell", amount: 1000, status: "pending", approvalState: "pending", method: "Cash", date: "2026-12-14", periodAnchor: "2026-12-14" };
    await page.route(/approvalState=pending/, (r) =>
      r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: JSON.stringify({ success: true, rows: [row], total: 1 }) }));
    await openSettlements(page);
    const menu = page.getByTestId("settlements-more").filter({ visible: true }).first();
    const select = page.getByRole("button", { name: "Select", exact: true });
    await menu.click();
    await select.first().click();
    await page.waitForTimeout(600);
    await page.getByRole("checkbox").filter({ visible: true }).first().click();
    await expect(page.getByTestId("select-bar")).toBeVisible();
    await page.getByTestId("status-approvals").click();
    await expect(page.getByTestId("select-bar")).toHaveCount(0);
    await menu.click();
    await page.waitForTimeout(600);
    await expect(select).toHaveCount(0);
    await closeTop(page);
    await page.getByTestId("status-outstanding").click();
    await expect(page.getByTestId("select-bar")).toHaveCount(0);
  });

  test("10. Selecting weeks opens the batch sheet with each week listed", async ({ page }, ti) => {
    await openSettlements(page);
    if (isPhone(page)) {
      await page.getByTestId("settlements-more").filter({ visible: true }).first().click();
      const sel = page.getByRole("button", { name: "Select", exact: true });
      test.skip(!(await sel.count()), "Nothing to select on the test copy.");
      await sel.first().click();
      await page.waitForTimeout(600);
      await expect(page.getByTestId("select-bar")).toBeVisible();
    }
    const box = page.getByRole("checkbox").filter({ visible: true });
    test.skip((await box.count()) < 2, "Nothing to select on the test copy.");
    await box.nth(isPhone(page) ? 0 : 1).click();
    await page.waitForTimeout(600);
    const open = isPhone(page) ? page.getByTestId("select-bar").getByRole("button").last() : page.getByTestId("batch-open-desktop");
    test.skip(!(await open.isEnabled().catch(() => false)), "That week is still open, so it can't be picked.");
    await open.click();
    await page.waitForTimeout(800);
    await expect(top(page).getByTestId("batch-sheet")).toBeVisible();
    await expect(top(page)).toContainText(moneyText);
    await expectGoodLook(page, ti, "batch-sheet");
    await closeTop(page);
  });

  test("11. Undo asks for a reason first", async ({ page }) => {
    await openSettlements(page, "?status=done");
    if (!isPhone(page)) await openFirstGroup(page, /^Undo/);
    else {
      // Phone: Undo on a finished payment sits behind the row's ⋯.
      const more = page.getByRole("button", { name: /^More actions for/ }).filter({ visible: true });
      if (await more.count()) await more.first().click();
      await page.waitForTimeout(600);
    }
    let undo = page.getByRole("button", { name: /^Undo/ }).filter({ visible: true });
    if (!(await undo.count())) {
      await page.getByTestId("status-awaiting").click();
      await page.waitForTimeout(900);
      undo = page.getByRole("button", { name: /^Undo/ }).filter({ visible: true });
    }
    test.skip(!(await undo.count()), "No logged cash to undo on the test copy.");
    await undo.first().click();
    await page.waitForTimeout(700);
    const d = page.getByTestId("undo-confirm");
    await expect(d).toBeVisible();
    await expect(d.getByTestId("undo-confirm-confirm")).toBeDisabled();
    await d.locator("#reverse-reason").fill("Check only");
    await expect(d.getByTestId("undo-confirm-confirm")).toBeEnabled();
    await closeTop(page);
    await expect(d).toBeHidden();
  });

  test("12. A reconciled week opens Fleet vs Driver", async ({ page }, ti) => {
    await openSettlements(page, "?desk=reconciled");
    const row = reconciledRow(page);
    test.skip(!(await row.count()), "No closed weeks on the test copy.");
    await row.first().click();
    await page.waitForTimeout(1500);
    await expect(top(page)).toContainText("Fleet vs Driver");
    await expect(top(page)).toContainText(moneyText);
    await expectGoodLook(page, ti, "fleet-vs-driver");
    await closeTop(page);
  });

  test("13. Search with no match says so", async ({ page }) => {
    test.skip(!isPhone(page), "Search sits on the phone desk.");
    await openSettlements(page);
    await (await searchBox(page, "Search driver")).fill("zz-no-such-driver");
    await page.waitForTimeout(1200);
    await expect(page.getByText(/No|Nothing/).filter({ visible: true }).first()).toBeVisible();
  });
});

test.describe("Other tabs", () => {
  test("14. Phone ⋯ sheet lists the desk actions", async ({ page }, ti) => {
    test.skip(!isPhone(page), "Phone only.");
    await openSettlements(page);
    await page.getByTestId("settlements-more").click();
    await page.waitForTimeout(500);
    for (const n of ["Reconciled weeks", "Log cash", /Close a week|Close Week/, /^Restatements/]) {
      await expect(top(page).getByRole("button", { name: n })).toBeVisible();
    }
    await expectGoodLook(page, ti, "more-sheet");
    await page.keyboard.press("Escape");
  });

  test("15. Close a week opens Week Reconciliation", async ({ page }) => {
    await openSettlements(page);
    if (isPhone(page)) await phoneMenu(page, /Close a week|Close Week/);
    else await page.getByTestId("close-a-week").click();
    await page.waitForTimeout(2000);
    await expect(page).toHaveURL(/week-reconciliation|close-week/);
  });

  test("16. Restatements opens, stays after a reload, and goes back to the desk", async ({ page }, ti) => {
    await openSettlements(page);
    if (isPhone(page)) await phoneMenu(page, /^Restatements/);
    else await page.getByRole("tab", { name: /^Restatements/ }).click();
    await page.waitForTimeout(1500);
    await expect(page).toHaveURL(/tab=restatements/);
    await expectGoodLook(page, ti, "restatements");
    await page.reload();
    await page.waitForTimeout(2500);
    await expect(page).toHaveURL(/tab=restatements/);
    if (isPhone(page)) await topBarBack(page).click();
    else await page.getByRole("tab", { name: /^Cash desk/ }).click();
    await page.waitForTimeout(800);
    await expect(page).not.toHaveURL(/tab=restatements/);
    await expect(page.getByTestId("cash-desk")).toBeVisible();
  });

  test("17. Disputes tab (when the company has toll disputes on)", async ({ page }, ti) => {
    await openSettlements(page);
    const has = isPhone(page)
      ? await (async () => {
          await page.getByTestId("settlements-more").click();
          await page.waitForTimeout(500);
          const b = top(page).getByRole("button", { name: /^Disputes/ });
          const n = await b.count();
          if (n) await b.click();
          else await page.keyboard.press("Escape");
          return n > 0;
        })()
      : (await page.getByTestId("settlements-tab-disputes").count()) > 0;
    test.skip(!has, "Toll disputes are off for the test company.");
    if (!isPhone(page)) await page.getByTestId("settlements-tab-disputes").click();
    await page.waitForTimeout(1500);
    await expect(page).toHaveURL(/tab=disputes/);
    await expectOnlyJd(page);
    await expectGoodLook(page, ti, "disputes");
  });

  test("18. Coming back: the page opens on the desk after leaving and returning", async ({ page }) => {
    await openSettlements(page, "?desk=pay&status=awaiting");
    await page.goto("/dashboard");
    await page.waitForTimeout(1500);
    await page.goBack();
    await page.waitForTimeout(2500);
    await expect(page.getByTestId("driver-settlements-page")).toBeVisible();
    await expect(page.getByTestId("status-awaiting")).toHaveAttribute("aria-selected", "true");
  });
});
