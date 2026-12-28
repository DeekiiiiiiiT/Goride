import { expect, test, type Page } from "@playwright/test";
import { isPhone } from "./fleetBfCheckHelpers";
import { openWeek } from "./fleetWeekReconCheckHelpers";
import { D, ORG, WEEK, balance, button, caller, dialog, jd, look, notice, noticeStatus, onlyThatWeek, putBack, q, signIn, sql } from "./driverPayCheckHelpers";

/** Week step 7 with a driver's message waiting (F11, F11a). One size at a time: money saved in the same week closes an open form. Run: pnpm check:driver-pay-account */
const PEOPLE: Record<string, { id: string; name: string }> = {
  phone: { id: D("102"), name: "Keisha Brown" },
  tablet: { id: D("103"), name: "Devon Williams" },
  desktop: { id: D("105"), name: "Omar Thompson" },
};
const me = () => PEOPLE[test.info().project.name];
let owed = 0;
let undoWeeks = "";
let call: ReturnType<typeof caller>;
const started = new Date().toISOString();

test.beforeAll(async () => {
  undoWeeks = onlyThatWeek([me().id]);
  owed = -balance(me().id);
  expect(owed).toBeGreaterThan(130);
  call = caller(await signIn("fleetOwner", "testfleet-owner@local.test"));
});
test.afterAll(() => { if (undoWeeks) sql(undoWeeks); });
test.afterEach(async () => {
  await putBack(call, [me().id], started);
  expect(balance(me().id), "the week is back as it was").toBeCloseTo(-owed, 2);
});

const check = (page: Page) => page.getByTestId("check-payment").filter({ visible: true });

test("F11 F11a F16 week step 7: says they sent, Check payment; logging something else asks first", async ({ page }) => {
  const p = me();
  const id = notice(p.id, owed, owed);
  const row = () => page.locator(isPhone(page) ? "li" : "tr").filter({ hasText: p.name }).filter({ visible: true }).first();
  const set = (s: string, f: boolean) => sql(`update ledger.driver_financial_periods set settlement_status='${s}', fuel_finalized=${f} where organization_id=${q(ORG)} and driver_id=${q(p.id)} and period_anchor=${q(WEEK)}`);
  const was = sql(`select settlement_status||'|'||fuel_finalized from ledger.driver_financial_periods where organization_id=${q(ORG)} and driver_id=${q(p.id)} and period_anchor=${q(WEEK)}`).split("|");
  set("driver_owes", true);
  try {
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
    await openWeek(page, WEEK, "settlement_preview");
    await expect(row().getByTestId("recon-says-sent")).toContainText(`Says they sent ${jd(owed)} on`);
    await row().getByTestId("recon-check-payment").scrollIntoViewIfNeeded();
    await look(page, "f11-week");
    await row().getByTestId("recon-check-payment").click();
    await expect(check(page)).toBeVisible();
    await button(page, "Close").first().click();
    await page.waitForTimeout(600);

    // Something else: the question comes first; closing it leaves the form as it was.
    const form = async () => {
      await row().getByRole("button", { name: "Log something else" }).click();
      await page.waitForTimeout(600);
    };
    await form();
    const amount = dialog(page).locator('input[inputmode="decimal"], input[type="number"]').first();
    await amount.fill("25");
    const save = dialog(page).getByRole("button", { name: /^(Collect|Log|Save|Confirm|Record)/ }).last();
    await save.click();
    const ask = page.getByTestId("notice-ask");
    await expect(ask).toBeVisible();
    await expect(dialog(page)).toContainText("Is this that money?");
    await look(page, "f11a-ask");
    await button(page, "Close").click();
    await expect(ask).toHaveCount(0);
    expect(balance(p.id)).toBeCloseTo(-owed, 2);
    await expect(amount).toHaveValue(/25/);
    await save.click();
    await button(page, "This is other money").click();
    await expect(page.getByText(/J\$25\.00 collected from/).first()).toBeVisible();
    expect(balance(p.id)).toBeCloseTo(-(owed - 25), 2);
    expect(noticeStatus(id), "still waiting").toBe("sent");
    await page.waitForTimeout(1500);

    // The same money: another amount than the form's opens Check payment, and the form closes after it.
    await form();
    await save.click();
    await button(page, "This is that money").click();
    await expect(check(page)).toBeVisible();
    await button(page, "Money received").click();
    await expect(page.getByText(`received from ${p.name}`).first()).toBeVisible();
    await expect(page.locator('[role="dialog"]:visible')).toHaveCount(0);
    expect(balance(p.id)).toBeCloseTo(0, 2);
    expect(noticeStatus(id)).toBe("received");
  } finally {
    set(was[0], was[1] === "true" || was[1] === "t");
  }
});
