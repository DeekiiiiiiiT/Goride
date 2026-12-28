import { expect, test, type Page } from "@playwright/test";
import { isPhone } from "./fleetBfCheckHelpers";
import { D, ORG, WEEK, balance, button, caller, dialog, look, onlyThatWeek, putBack, q, signIn, sql } from "./driverPayCheckHelpers";
import { chooseLane, openSettlements } from "./fleetSettlementsCheckHelpers";
import { openWeek } from "./fleetWeekReconCheckHelpers";

/** F14: the driver's own account on the Pay form (docs/plans/driver-bank-payments.md, rules 32 and 33). Run: pnpm check:driver-pay-account */
const me = { id: D("104"), name: "Tanya Reid" };
const NUMBER = "0012344821";
const started = new Date().toISOString();
let call: ReturnType<typeof caller>;
let owed = 0;
let undoWeeks = "";
const clear = () => sql(`delete from fleet.driver_bank_accounts where organization_id=${q(ORG)} and driver_id=${q(me.id)}`);
const seed = (changed: string | null) => {
  clear();
  sql(`insert into fleet.driver_bank_accounts (organization_id, driver_id, account_name, bank_name, branch, account_number, account_type, details_changed_at) values (${q(ORG)}, ${q(me.id)}, 'Tanya Test', 'Sagicor', 'Half Way Tree', ${q(NUMBER)}, 'savings', ${changed ?? "null"})`);
};
const checked = () => sql(`select checked_at is not null from fleet.driver_bank_accounts where organization_id=${q(ORG)} and driver_id=${q(me.id)}`);
const payTo = (page: Page) => dialog(page).getByTestId("pay-to");

/** As a real week at step 7: fuel locked, who owes whom known. */
const ready = (on: boolean) => sql(`update ledger.driver_financial_periods set settlement_status=${on ? "'company_owes'" : "'pending'"}, fuel_finalized=${on} where organization_id=${q(ORG)} and driver_id=${q(me.id)} and period_anchor=${q(WEEK)}`);

test.beforeEach(() => ready(true));
test.beforeAll(async () => {
  undoWeeks = onlyThatWeek([me.id]);
  call = caller(await signIn("fleetOwner", "testfleet-owner@local.test"));
  owed = balance(me.id);
  expect(owed).toBeGreaterThan(100);
});
test.afterAll(() => { if (undoWeeks) sql(undoWeeks); });
test.afterEach(async () => {
  clear();
  ready(false);
  await putBack(call, [me.id], started);
  await expect.poll(() => balance(me.id), { timeout: 30_000 }).toBeCloseTo(owed, 2);
});

/** Week step 7 → Pay. The fake week's earlier steps are not finished; show step 7 as open. The rest is real. */
async function openPay(page: Page) {
  await page.route(`**/recon/runs/rideshare/${WEEK}*`, async (r) => {
    if (r.request().method() !== "GET") return r.continue();
    const res = await r.fetch();
    const body = await res.json().catch(() => null);
    for (const st of body?.evaluation?.steps ?? []) {
      if (st.id === "settlement_preview") Object.assign(st, { status: "in_progress", lockedBy: null });
      else if (st.id !== "close") Object.assign(st, { status: "complete", lockedBy: null });
    }
    await r.fulfill({ response: res, json: body });
  });
  const pay = page.locator(isPhone(page) ? "li" : "tr").filter({ hasText: me.name }).filter({ visible: true }).first().getByRole("button", { name: "Pay", exact: true });
  // After the test before took its payout back, the week is worked out again first, which also resets it.
  await expect(async () => {
    ready(true);
    await openWeek(page, WEEK, "settlement_preview");
    await expect(pay).toBeVisible({ timeout: 8_000 });
  }).toPass({ timeout: 90_000 });
  await pay.click();
  await expect(dialog(page)).toContainText("Step 1 of 2");
  await page.waitForTimeout(500);
}
async function byBank(page: Page) {
  await dialog(page).getByRole("combobox").first().selectOption("Bank Transfer");
}

test("35 F14 a changed account must be checked with the driver, then it can be paid", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  seed("now() - interval '6 days'");
  await openPay(page);
  await expect(payTo(page), "cash needs no account").toHaveCount(0);
  await byBank(page);
  await expect(payTo(page)).toContainText("Tanya Test");
  await expect(payTo(page)).toContainText("Sagicor, Half Way Tree");
  await expect(payTo(page).getByTestId("pay-to-number")).toHaveText(NUMBER);
  await expect(payTo(page).getByTestId("pay-to-changed")).toContainText("Changed");
  await payTo(page).scrollIntoViewIfNeeded();
  await look(page, "f14-changed");
  await payTo(page).getByRole("button", { name: /Copy/ }).click();
  await expect(page.getByText("Account number copied").first()).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(NUMBER);

  await dialog(page).getByLabel(/Reference/).fill("REF 4821");
  await button(page, "Continue").click();
  await expect(page.getByText("Check the new account with the driver, then tick the box").first()).toBeVisible();
  await expect(dialog(page)).toContainText("Step 1 of 2");
  await payTo(page).getByTestId("pay-to-check").check();
  await look(page, "f14-ticked");
  await button(page, "Continue").click();
  await expect(dialog(page)).toContainText("Step 2 of 2");
  await expect(dialog(page)).toContainText("Sagicor ••4821");
  expect(checked()).toBe("t");
  await look(page, "f14-step2");
  await dialog(page).getByRole("button", { name: /^(Confirm|Pay|Yes)/ }).click();
  await expect(page.locator('[role="dialog"]:visible')).toHaveCount(0, { timeout: 60_000 });
  expect(sql(`select count(*) from ledger.settlement_movements where organization_id=${q(ORG)} and driver_id=${q(me.id)} and kind='pay' and method='Bank Transfer' and created_at > ${q(started)}`)).not.toBe("0");
});

test("35 the driver changes it while the form is open: the pay stops and shows the new one", async ({ page }) => {
  seed(null);
  await openPay(page);
  await byBank(page);
  await expect(payTo(page).getByTestId("pay-to-number")).toHaveText(NUMBER);
  await expect(payTo(page).getByTestId("pay-to-check"), "never changed: no tick").toHaveCount(0);
  await dialog(page).getByLabel(/Reference/).fill("REF 1");
  await button(page, "Continue").click();
  await expect(dialog(page)).toContainText("Step 2 of 2");
  sql(`update fleet.driver_bank_accounts set account_number='777788889', details_changed_at=now(), updated_at=now() where driver_id=${q(me.id)}`);
  await dialog(page).getByRole("button", { name: /^(Confirm|Pay|Yes)/ }).click();
  await expect(dialog(page)).toContainText("Step 1 of 2", { timeout: 30_000 });
  await expect(payTo(page).getByTestId("pay-to-number")).toHaveText("777788889");
  await expect(payTo(page).getByTestId("pay-to-check")).toBeVisible();
  expect(balance(me.id)).toBeCloseTo(owed, 2);
});

test("F14 no account on file, and one that could not load", async ({ page }) => {
  clear();
  await openPay(page);
  await byBank(page);
  await expect(dialog(page).getByTestId("pay-to-none")).toContainText("No bank account on file");
  await look(page, "f14-none");
  await button(page, "Close").first().click().catch(() => page.keyboard.press("Escape"));
  let fail = true;
  await page.route("**/bank-account", (r) => (fail ? r.fulfill({ status: 400, headers: { "access-control-allow-origin": "*" }, json: { error: "x" } }) : r.fallback()));
  seed(null);
  await openPay(page);
  await byBank(page);
  await expect(dialog(page).getByTestId("pay-to-failed")).toBeVisible({ timeout: 40_000 });
  await look(page, "f14-failed");
  fail = false;
  await dialog(page).getByRole("button", { name: "Try again" }).click();
  await expect(payTo(page).getByTestId("pay-to-number")).toHaveText(NUMBER);
});

test("35 paying several at once asks for the same check", async ({ page }) => {
  test.skip(isPhone(page), "picking several is covered by the desktop and tablet sizes");
  seed("now()");
  await openSettlements(page, `?direction=pay&driverId=${me.id}&week=${WEEK}`);
  await chooseLane(page, "pay");
  const box = page.getByRole("checkbox", { name: new RegExp(me.name) }).filter({ visible: true });
  if (!(await box.count())) await page.locator("tr").filter({ hasText: me.name }).filter({ visible: true }).first().click();
  await box.first().click();
  await page.getByRole("button", { name: /^Pay \d+ selected/ }).filter({ visible: true }).first().click();
  await dialog(page).locator("#batch-method").click();
  await page.getByRole("option", { name: /Bank transfer/i }).click();
  await expect(dialog(page).getByTestId("batch-pay-to")).toContainText(NUMBER);
  await look(page, "f14-batch");
  await dialog(page).locator("#batch-ref").fill("RUN 1");
  await dialog(page).getByRole("button", { name: /^Record/ }).click();
  await expect(page.getByText("Check each new account with the driver, then tick the box").first()).toBeVisible();
  expect(checked()).toBe("f");
});
