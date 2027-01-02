import { expect, test, type Page } from "@playwright/test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { androidPhone } from "./phone-signin/androidApp";
import { signInAs } from "./dominionTestcopySignIn";
import { BANK, bill, HARBOUR, keepPackages, PALM, putOn, putPackagesBack, q, resetPlans, sell, setBank, settle, sql } from "./planHelpers";
import { BASE, desktop, errors, fits, inDays, misfits, open, phone, plain, pop, signInPage, state } from "./planScreens";

/** The owner's bills, Roam's bills and Open for sale (docs/plans/fleet-packages-by-line.md, screens F5, A6, A7). TEST COPY only; all put back. */
const STAFF = "test-results/.fleet-packages-owner.json", LOOK = "test-results/.fleet-packages-look.json";
const top = (page: Page) => page.locator("[data-pk-pop]").last();
const money = (minor: number) => `J$${(minor / 100).toLocaleString("en-US", { minimumFractionDigits: minor % 100 ? 2 : 0 })}`;
const total = (id: string) => Number(sql(`select total_minor from fleet.bills where id=${q(id)}`));
const need = (id: string) => Number(sql(`select fleet.plan_bill_need(b) from fleet.bills b where id=${q(id)}`));
const paying = async () => { putOn(HARBOUR, "starter", "rideshare"); setBank(); };
const pay = (minor: number, reference: string, daysAgo = 0) => sql(`select fleet.plan_do_payment_add(${q(HARBOUR)}, jsonb_build_object('amountMinor', ${minor}, 'receivedOn', fleet.plan_today() - ${daysAgo}, 'reference', ${q(reference)}), null, 'Test staff')`);
const bills = async (page: Page, id = "") => { await open(page, `settings?tab=bills${id && `&bill=${id}`}`); await expect(page.getByTestId(id ? "bill" : "bills")).toBeVisible({ timeout: 30_000 }); };
const AREA = "[data-testid=bills], [data-testid=bill]";

test.beforeAll(async ({}, info) => {
  info.setTimeout(240_000);
  keepPackages(); putPackagesBack();
  await signInPage("fleetOwner"); await signInPage("fleetManager");
  for (const [who, file] of [["dominionOwner", STAFF], ["dominionAnalyst", LOOK]] as const) if (!existsSync(file) || Date.now() - statSync(file).mtimeMs > 30 * 60_000) await signInAs(who, `${BASE}/admin`, file);
});
test.beforeEach(({ page }) => {
  errors.length = 0; misfits.length = 0;
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`browser pop-up: ${d.message()}`); void d.dismiss(); });
  resetPlans(); sell();
});
test.afterEach(() => { expect(errors).toEqual([]); expect(misfits).toEqual([]); });
test.afterAll(() => putPackagesBack(true));

test.describe("Roam Fleet", () => {
  test.use({ storageState: async ({}, use) => use(existsSync(state("fleetOwner")) ? state("fleetOwner") : undefined) });

  test("1. No bills yet, from Your plan and back", async ({ page }) => {
    await paying(); await settle();
    await open(page, "settings?tab=plan");
    await expect(page.getByTestId("your-plan")).toContainText("Next bill 1 ", { timeout: 30_000 });
    await fits(page, "bills plan none");
    await page.getByTestId("your-plan").getByRole("button", { name: "Bills", exact: true }).click();
    await expect(page.getByText("No bills yet")).toBeVisible();
    await expect(page.getByRole("region", { name: "Coming" })).toContainText("Next bill, 1 ");
    await fits(page, "bills none", AREA);
    await page.goBack();
    await expect(page.getByTestId("plan-where")).toBeVisible();
  });

  test("2. The list: waiting, part paid, late, paid, cancelled; open one, its sum, how to pay, and back", async ({ page, context }) => {
    await paying();
    const old = bill(HARBOUR, 60, 2); pay(total(old), "PAID-1", 50);
    const gone = bill(HARBOUR, 40, 3); sql(`select fleet.plan_bill_cancel(b, 'Wrong', 'Test staff') from fleet.bills b where id=${q(gone)}`);
    const late = bill(HARBOUR, 16, 1), now = bill(HARBOUR, 3);
    pay(Math.floor(total(late) / 200) * 100, "PART-1", 2); await settle();
    await bills(page);
    const rows = page.getByRole("list", { name: "Bills" }).getByRole("listitem");
    await expect(rows).toHaveCount(4);
    await expect(rows.filter({ hasText: "RF-000001" })).toContainText("Paid");
    await expect(rows.filter({ hasText: "RF-000002" })).toContainText("Cancelled");
    await expect(rows.filter({ hasText: "RF-000003" })).toContainText("Late");
    await expect(rows.filter({ hasText: "RF-000004" })).toContainText(`Due ${plain(inDays(11))}`);
    await fits(page, "bills list", AREA);
    await page.getByRole("button", { name: "Open RF-000003" }).click();
    const one = page.getByTestId("bill");
    await expect(one).toContainText("Pay by bank transfer");
    await expect(one).toContainText(money(need(late)));
    await expect(one).toContainText("PART-1");
    await expect(one).toContainText("Still to pay");
    await expect(one).toContainText(BANK.number);
    await expect(page).toHaveURL(new RegExp(`bill=${late}`));
    await fits(page, "bill late part", AREA);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await one.getByRole("button", { name: "Copy reference" }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("RF-000003");
    await page.reload(); // the same bill after opening it again
    await expect(page.getByTestId("bill")).toContainText("RF-000003", { timeout: 30_000 });
    await page.goBack();
    await expect(page.getByTestId("bills")).toBeVisible();
    await page.getByRole("button", { name: "Open RF-000001" }).click();
    await expect(one).toContainText("PAID-1");
    await expect(one).not.toContainText("Pay by bank transfer");
    await fits(page, "bill paid", AREA);
    await bills(page, now);
    await expect(one).toContainText(`By ${plain(inDays(11))}`);
    await fits(page, "bill waiting", AREA);
  });

  test("3. Download gives a real PDF; when it can't, it says so", async ({ page }) => {
    await paying(); const id = bill(HARBOUR, 3); await settle();
    await bills(page, id);
    const button = page.getByRole("button", { name: "Download" });
    const [d] = await Promise.all([page.waitForEvent("download"), button.click()]);
    expect(d.suggestedFilename()).toBe("Roam Fleet bill RF-000001.pdf");
    expect(readFileSync(await d.path()).subarray(0, 5).toString()).toBe("%PDF-");
    await page.route("**/bill-file/**", (r) => r.abort());
    await button.click();
    await expect(page.getByText("No signal. Check your internet and try again.")).toBeVisible();
    await expect(button).toBeEnabled();
  });

  test("4. Loading, no signal and try again, a bill that isn't there", async ({ page }) => {
    await paying(); bill(HARBOUR, 3); await settle();
    await page.route("**/your-plan/bills**", (r) => r.abort());
    await open(page, "settings?tab=bills");
    const again = page.getByRole("button", { name: /try again/i });
    await expect(again).toBeVisible({ timeout: 30_000 });
    await fits(page, "bills no signal", AREA);
    await page.unroute("**/your-plan/bills**");
    await again.click();
    await expect(page.getByRole("button", { name: "Open RF-000001" })).toBeVisible();
    await bills(page, "00000000-0000-4000-8000-000000000000");
    await expect(page.getByTestId("bill")).toContainText(/couldn.t find/i);
    await fits(page, "bill not there", AREA);
  });

  test("5. Told on the page: due, then late; the chip opens it, and the bill is one press away", async ({ page }) => {
    for (const [days, word, says] of [[14, "Bill due", `is due ${plain(inDays(0))}`], [22, "Bill late", `is late. Pay by ${plain(inDays(6))}`]] as const) {
      resetPlans(); sell(); await paying(); const id = bill(HARBOUR, days); await settle();
      await open(page, "drivers");
      await expect(page.getByRole("navigation").filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
      if (desktop(page)) {
        await page.getByTestId("free-days").filter({ hasText: word }).click({ timeout: 30_000 });
        await expect(pop(page)).toContainText(says);
      } else {
        await page.waitForTimeout(2500);
        await page.getByRole("button", { name: /alert|notification/i }).first().click();
        await expect(page.getByTestId("alerts-list")).toContainText(says);
      }
      await fits(page, `told ${word}`);
      await page.getByRole("button", { name: "See the bill" }).filter({ visible: true }).click();
      await expect(page.getByTestId("bill")).toContainText("Pay by bank transfer", { timeout: 30_000 });
      await expect(page).toHaveURL(new RegExp(`bill=${id}`));
    }
  });

  test("6. Look only for a late bill: why, the bill, and paying opens everything", async ({ page }) => {
    await paying(); const id = bill(HARBOUR, 29); await settle();
    await open(page, "settings?tab=plan");
    await expect(page.getByTestId("plan-where")).toContainText("Look only. A bill is late", { timeout: 30_000 });
    await expect(page.getByTestId("plan-where").getByRole("button", { name: "See the bill" })).toBeVisible();
    await fits(page, "plan look only late");
    await page.getByTestId("plan-where").getByRole("button", { name: "Change package" }).click();
    await expect(page.getByTestId("choose-plan")).toContainText("Your package", { timeout: 30_000 });
    await open(page, "settings?tab=plan");
    await expect(page.getByTestId("plan-where")).toContainText("Look only. A bill is late", { timeout: 30_000 });
    const chip = page.getByTestId("look-only").filter({ visible: true });
    await chip.click();
    await expect(pop(page)).toContainText("A bill is late. Pay it to carry on.");
    await fits(page, "look only late why");
    await pop(page).getByRole("button", { name: "See the bill" }).click();
    await expect(page.getByTestId("bill")).toContainText("It was due");
    await expect(page).toHaveURL(new RegExp(`bill=${id}`));
    pay(total(id), "ALL-1"); sql(`select fleet.plan_hourly_one(${q(HARBOUR)}, fleet.plan_today())`); await settle();
    await page.reload();
    await expect(page.getByTestId("bill")).toContainText("Paid", { timeout: 30_000 });
    await expect(chip).toHaveCount(0);
  });

  test("7. Two late: all of them, and a stopped plan as well", async ({ page }) => {
    await paying(); bill(HARBOUR, 60, 2); bill(HARBOUR, 30, 1); await settle();
    await open(page, "settings?tab=plan");
    await expect(page.getByTestId("plan-where")).toContainText("2 bills are late", { timeout: 30_000 });
    await page.getByTestId("look-only").filter({ visible: true }).click();
    await expect(pop(page)).toContainText("2 bills are late. Pay them all to carry on.");
    await pop(page).getByRole("button", { name: "See the bills" }).click();
    await expect(page.getByRole("list", { name: "Bills" }).getByRole("listitem")).toHaveCount(2);
  });

  test("7b. One late and one not due yet: only the late money is called late", async ({ page }) => {
    await paying(); const late = bill(HARBOUR, 16, 1), now = bill(HARBOUR, 3); await settle();
    await open(page, "settings?tab=plan");
    await expect(page.getByTestId("your-plan")).toContainText(`${money(need(late))} to pay. It is late`, { timeout: 30_000 });
    expect(need(now)).toBeGreaterThan(0);
  });

  test("7c. More time on the older of two late bills: told the day of the other one", async ({ page }) => {
    await paying(); const first = bill(HARBOUR, 26, 2), second = bill(HARBOUR, 22, 1);
    sql(`insert into fleet.more_time (bill_id, until, why, made_by) values (${q(first)}, fleet.plan_today() + 30, 'Check', 'Test staff')`);
    sql(`select fleet.plan_hourly_one(${q(HARBOUR)}, fleet.plan_today())`); await settle();
    await open(page, "drivers");
    await expect(page.getByRole("navigation").filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
    if (desktop(page)) await page.getByTestId("free-days").filter({ hasText: "Bill late" }).click({ timeout: 30_000 });
    else { await page.waitForTimeout(2500); await page.getByRole("button", { name: /alert|notification/i }).first().click(); }
    await expect(page.getByText(`${money(need(first) + need(second))} is late. Pay by ${plain(inDays(6))}`).filter({ visible: true }).first()).toBeVisible();
    await page.getByRole("button", { name: "See the bills" }).filter({ visible: true }).click();
    await expect(page.getByRole("list", { name: "Bills" }).getByRole("listitem")).toHaveCount(2, { timeout: 30_000 });
  });

  test("7d. On a package of their own, a late bill still has its button", async ({ page }) => {
    await paying(); bill(HARBOUR, 29); await settle();
    await page.route("**/your-plan/choices", async (r) => { const a = await r.fetch(), j = await a.json(); await r.fulfill({ response: a, json: { ...j, level: "custom", custom: true, canChoose: false, levels: [], canAdd: [] } }); });
    await open(page, "settings?tab=plan");
    await expect(page.getByTestId("plan-where").getByRole("button")).toHaveText(["See the bill"], { timeout: 30_000 });
    await page.getByTestId("plan-where").getByRole("button").click();
    await expect(page.getByRole("list", { name: "Bills" })).toBeVisible({ timeout: 30_000 });
  });

  test("8. Money paid ahead shows, and a paid year says when it ends", async ({ page }) => {
    await paying(); pay(500000, "AHEAD-1");
    sql(`update fleet.company_plans set paid_by='year', year_from=(fleet.plan_month(fleet.plan_today()) - interval '11 months')::date, year_to=(fleet.plan_month(fleet.plan_today()) + interval '1 month')::date - 1, year_paid_minor=100000 where organization_id=${q(HARBOUR)} and state='current'`);
    sql(`insert into fleet.bill_additions (organization_id, plan_id, why, what, month, from_on, to_on, old_minor, new_minor, months, amount_minor, made_on, made_by) select organization_id, id, 'up', 'Starter to Standard', fleet.plan_month(fleet.plan_today()), fleet.plan_today(), fleet.plan_next_first(fleet.plan_today()) - 1, 100000, 200000, 10, 50000, fleet.plan_today(), 'Check' from fleet.company_plans where organization_id=${q(HARBOUR)} and state='current'`);
    await settle();
    await bills(page);
    await expect(page.getByRole("region", { name: "Coming" })).toContainText("J$5,000");
    await fits(page, "bills paid ahead", AREA);
    await open(page, "drivers");
    await expect(page.getByRole("navigation").filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
    if (desktop(page)) await page.getByTestId("free-days").filter({ hasText: "Year ends" }).click({ timeout: 30_000 });
    else { await page.waitForTimeout(2500); await page.getByRole("button", { name: /alert|notification/i }).first().click(); }
    const a = JSON.parse(sql(`select fleet.plan_bills_of(${q(HARBOUR)})`)) as { waitingMinor: number; next: { minor: number } };
    expect(a.waitingMinor).toBe(50000);
    await expect(page.getByText(`Then ${money(a.next.minor - a.waitingMinor)} a month`).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText(/Your year ends on .* Then J\$/).filter({ visible: true }).first()).toBeVisible();
    await page.getByRole("button", { name: "Pay for another year" }).filter({ visible: true }).click();
    await expect(page.getByTestId("choose-plan")).toBeVisible({ timeout: 30_000 });
  });

  test("9. A manager sees no bills; the installed app says nothing about money", async ({ page, browser }) => {
    test.setTimeout(150_000);
    await paying(); const id = bill(HARBOUR, 29); await settle();
    const ctx = await browser.newContext({ storageState: state("fleetManager"), viewport: page.viewportSize()!, reducedMotion: "reduce" }), m = await ctx.newPage();
    await open(m, `settings?tab=bills&bill=${id}`);
    const chip = m.getByTestId("look-only").filter({ visible: true });
    await expect(chip).toBeVisible({ timeout: 40_000 });
    await expect(m.getByTestId("bill")).toHaveCount(0);
    await chip.click();
    await expect(pop(m)).toContainText("Ask your owner");
    await expect(pop(m).getByRole("button", { name: /bill/i })).toHaveCount(0);
    await ctx.close();
    if (!phone(page)) return;
    await androidPhone(page);
    await open(page, `settings?tab=bills&bill=${id}`);
    await expect(page.getByTestId("your-plan")).toBeVisible({ timeout: 45_000 });
    await expect(page.getByTestId("bill")).toHaveCount(0);
    await expect(page.getByTestId("your-plan")).not.toContainText("J$");
    await expect(page.getByRole("button", { name: /^Bills$|See the bill/ })).toHaveCount(0);
    await page.getByTestId("look-only").filter({ visible: true }).click();
    await expect(pop(page).getByRole("button", { name: /bill|package/i })).toHaveCount(0);
    await fits(page, "app late");
  });

  test("10. Dark: the list and a bill", async ({ page }) => {
    await paying(); const id = bill(HARBOUR, 16, 1); bill(HARBOUR, 3); await settle();
    await bills(page);
    await expect(page.getByRole("button", { name: "Open RF-000001" })).toBeVisible();
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await fits(page, "bills dark", AREA);
    await bills(page, id);
    await expect(page.getByTestId("bill")).toContainText("Pay by bank transfer");
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await fits(page, "bill dark", AREA);
  });
});

test.describe("Roam Fleet Admin", () => {
  test.use({ storageState: async ({}, use) => use(existsSync(STAFF) ? STAFF : undefined) });
  const list = async (page: Page) => { await open(page, "admin/packages/bills"); await expect(page.getByRole("region", { name: "Totals" })).toBeVisible({ timeout: 40_000 }); };
  const one = async (page: Page, id: string) => { await open(page, `admin/packages/bills/${id}`); await expect(page.getByRole("region", { name: "The bill" })).toBeVisible({ timeout: 40_000 }); };
  /** On a phone most of it is behind More. */
  const BEHIND = /^(Give more time|Back to monthly|Download|Cancel this bill|Make bills now)$/;
  const act = async (page: Page, name: string | RegExp) => {
    if (!phone(page) || typeof name !== "string" || !BEHIND.test(name)) return page.getByRole("button", { name }).filter({ visible: true }).first().click();
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitem", { name }).click();
  };
  const behind = async (page: Page) => { await page.getByRole("button", { name: "More", exact: true }).click(); await expect(page.getByRole("menuitem", { name: "Download" })).toBeVisible(); await fits(page, "admin bill more", "[data-pk-pop]"); return page.getByRole("menuitem"); };

  test("18. A deleted company's bill: never paid, not late, and nothing to press that does nothing", async ({ page }) => {
    await paying(); const id = bill(HARBOUR, 29);
    sql(`begin; set local session_replication_role = replica; update fleet.bills set organization_id = null where id=${q(id)}; commit;`);
    await list(page);
    await expect(page.getByRole("region", { name: "Totals" })).toContainText("Late nowJ$0");
    await expect(page.getByText("Never paid").filter({ visible: true }).first()).toBeVisible();
    await one(page, id);
    await fits(page, "admin bill gone", "main");
    for (const name of ["Give more time", "Cancel this bill", "Record a payment"]) await expect(page.getByRole("button", { name })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Download" })).toBeVisible();
    await open(page, "admin/packages/bills/00000000-0000-4000-8000-00000000dead");
    await expect(page.getByText("We couldn't find that")).toBeVisible({ timeout: 40_000 });
  });

  test("11. The list: totals, filters, search, empty, and one opens", async ({ page }) => {
    await list(page);
    await expect(page.getByText("No bills yet")).toBeVisible();
    await fits(page, "admin bills none", "main");
    await paying(); putOn(PALM, "starter", "rental");
    bill(HARBOUR, 16, 1); const now = bill(HARBOUR, 0); bill(PALM, 0);
    await list(page);
    await expect(page.getByRole("button", { name: /^Open RF-/ })).toHaveCount(3);
    await fits(page, "admin bills", "main");
    await page.getByRole("button", { name: /^Late/ }).click();
    await expect(page.getByRole("button", { name: /^Open RF-/ })).toHaveCount(1);
    await page.getByRole("button", { name: /^Paid/ }).click();
    await expect(page.getByText("No bills here")).toBeVisible();
    await page.getByRole("button", { name: /^All/ }).click();
    if (phone(page)) { await page.getByRole("button", { name: "Search", exact: true }).click(); await expect(page.getByPlaceholder("Company or number")).toBeFocused(); }
    await page.getByPlaceholder("Company or number").fill("Palm");
    await expect(page.getByRole("button", { name: /^Open RF-/ })).toHaveCount(1);
    await page.getByPlaceholder("Company or number").fill("RF-000002");
    await expect(page.getByRole("button", { name: "Open RF-000002" })).toBeVisible();
    await page.getByRole("button", { name: "Open RF-000002" }).click();
    await expect(page.getByRole("region", { name: "The bill" })).toContainText(money(total(now)));
    await fits(page, "admin bill", "main");
    if (phone(page)) { await expect(await behind(page)).toHaveText([/Give more time/, /Download/, /Cancel this bill/]); await page.keyboard.press("Escape"); await expect(page.getByRole("menuitem")).toHaveCount(0); }
  });

  test("12. Record a payment: wrong things said, which bills it pays, credit, the same reference, then cancel it", async ({ page }) => {
    test.setTimeout(150_000);
    await paying(); const late = bill(HARBOUR, 16, 1), now = bill(HARBOUR, 3);
    await one(page, late);
    await act(page, "Record a payment");
    await top(page).getByRole("button", { name: "Record", exact: true }).click();
    await expect(top(page)).toContainText("Type the reference.");
    await fits(page, "admin pay wrong", "[data-pk-pop]");
    const extra = 100000;
    await top(page).getByLabel("Amount").fill(String((total(late) + total(now) + extra) / 100));
    await expect(top(page).getByRole("region", { name: "What it pays" })).toContainText("RF-000002");
    await expect(top(page).getByRole("region", { name: "What it pays" })).toContainText(money(extra));
    await top(page).getByLabel("Bank reference").fill("TR 99");
    await fits(page, "admin pay", "[data-pk-pop]");
    await page.mouse.click(8, 30); // a tap outside keeps what is typed
    await expect(top(page).getByLabel("Bank reference")).toHaveValue("TR 99");
    await top(page).getByRole("button", { name: /^Record J\$/ }).click();
    await expect(page.getByText("The payment is recorded")).toBeVisible();
    await expect(page.locator("[data-pk-pop]")).toHaveCount(0);
    expect([need(late), need(now)]).toEqual([0, 0]);
    await expect(page.getByRole("region", { name: "Where it stands" })).toContainText(money(extra));
    await expect(page.getByRole("list", { name: "What happened" })).toContainText(`${money(total(late))} of ${money(total(late) + total(now) + extra)}, TR 99`);
    await fits(page, "admin bill paid", "main");
    await act(page, "Record a payment");
    await top(page).getByLabel("Amount").fill("50");
    await top(page).getByLabel("Bank reference").fill("tr-99");
    await top(page).getByRole("button", { name: /^Record J\$/ }).click();
    await expect(top(page)).toContainText("already recorded");
    await top(page).getByRole("button", { name: "Not now" }).click();
    await act(page, /^Cancel payment/);
    await top(page).getByRole("button", { name: "Cancel the payment" }).click();
    await expect(top(page)).toContainText("Say why.");
    await top(page).getByLabel("Why?").fill("It bounced");
    await fits(page, "admin pay cancel", "[data-pk-pop]");
    await top(page).getByRole("button", { name: "Cancel the payment" }).click();
    await expect.poll(() => need(late)).toBe(total(late));
    await expect(page.getByRole("list", { name: "What happened" })).toContainText("is owed again");
  });

  test("13. Cancel a bill, make it again, more time", async ({ page }) => {
    test.setTimeout(150_000);
    await paying(); const id = bill(HARBOUR, 16);
    await one(page, id);
    await act(page, "Give more time");
    await top(page).getByLabel("Until").fill(inDays(40));
    await top(page).getByLabel("Why?").fill("Paying next month");
    await fits(page, "admin bill time", "[data-pk-pop]");
    await top(page).getByRole("button", { name: "Give more time" }).click();
    await expect(page.getByRole("region", { name: "Where it stands" })).toContainText(`Look only after ${plain(inDays(40))}`);
    await act(page, "Cancel this bill");
    await top(page).getByLabel("Why?").fill("Wrong price");
    await fits(page, "admin bill cancel", "[data-pk-pop]");
    await top(page).getByRole("button", { name: "Cancel this bill" }).click();
    await expect(page.getByRole("region", { name: "The bill" })).toContainText("Wrong price");
    await fits(page, "admin bill cancelled", "main");
    await act(page, "Make it again");
    await top(page).getByRole("button", { name: "Make it again" }).click();
    await expect(page.getByText("RF-000002").filter({ visible: true }).first()).toBeVisible();
    await one(page, id);
    await act(page, "Made again: RF-000002");
    if (phone(page)) await expect((await behind(page)).filter({ hasText: "Give more time" })).toBeVisible(); else await expect(page.getByRole("button", { name: "Give more time" })).toBeVisible();
  });

  test("14. A year goes back to monthly; Roam downloads a bill", async ({ page }) => {
    await paying();
    sql(`update fleet.company_plans set paid_by='year', year_from=fleet.plan_month(fleet.plan_today()), year_to=fleet.plan_year_end(fleet.plan_month(fleet.plan_today())), bills_done=null where organization_id=${q(HARBOUR)} and state='current'; select fleet.plan_hourly_one(${q(HARBOUR)}, fleet.plan_today())`);
    const id = sql("select id from fleet.bills where kind='year'");
    await one(page, id);
    await fits(page, "admin bill year", "main");
    const [d] = await Promise.all([page.waitForEvent("download"), act(page, "Download")]);
    expect(readFileSync(await d.path()).subarray(0, 5).toString()).toBe("%PDF-");
    await act(page, "Back to monthly");
    await top(page).getByLabel("Why?").fill("They asked");
    await fits(page, "admin back to monthly", "[data-pk-pop]");
    await top(page).getByRole("button", { name: "Back to monthly" }).click();
    await expect.poll(() => sql("select string_agg(kind || case when cancelled_at is null then '' else ' off' end, ',' order by number) from fleet.bills")).toBe("year off,month");
  });

  test("15. Make bills now, and a company's own page: owed, paid, late", async ({ page }) => {
    await paying(); sql(`update fleet.company_plans set bills_done=null where organization_id=${q(HARBOUR)}`);
    await list(page);
    await act(page, "Make bills now");
    await fits(page, "admin make bills", "[data-pk-pop]");
    await top(page).getByRole("button", { name: "Make bills" }).click();
    await expect(page.getByText("1 bill made")).toBeVisible();
    await expect(page.getByRole("button", { name: "Open RF-000001" })).toBeVisible();
    bill(HARBOUR, 30, 1); pay(100000, "OWN-1"); await settle();
    await open(page, `admin/companies/${HARBOUR}/plan`);
    const own = page.getByRole("region", { name: "Bills", exact: true });
    await expect(own).toContainText("OWN-1", { timeout: 40_000 });
    await expect(page.getByText(/Look only: a bill is late/).first()).toBeVisible();
    await fits(page, "admin company bills", "main");
    await own.getByRole("button", { name: "Open RF-000002" }).click();
    await expect(page.getByRole("region", { name: "The bill" })).toBeVisible();
  });

  test("16. Open for sale: what is missing, the bank details, the days, who starts, on and off", async ({ page }) => {
    test.setTimeout(150_000);
    sql("update fleet.plan_settings set selling=false, sold_on=null, mode='watch'");
    await open(page, "admin/packages");
    const card = page.getByRole("region", { name: "Open for sale" });
    await expect(card).toContainText("2 things to do first", { timeout: 40_000 });
    await fits(page, "sale card", "main");
    await card.getByRole("button", { name: "Get ready" }).click();
    await expect(top(page).getByRole("button", { name: "Open for sale" })).toBeDisabled();
    await fits(page, "sale missing", "[data-pk-pop]");
    await top(page).getByRole("button", { name: "Add them" }).click();
    await top(page).getByRole("button", { name: "Save" }).click();
    await expect(top(page)).toContainText("Bank is needed.");
    for (const [label, value] of [["Bank", BANK.bank], ["Branch", BANK.branch], ["Name on the account", BANK.name], ["Account number", BANK.number]]) await top(page).getByLabel(label, { exact: true }).fill(value);
    await fits(page, "sale bank", "[data-pk-pop]");
    await top(page).getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("The bank details are saved")).toBeVisible();
    await top(page).getByRole("button", { name: "Switch on" }).click();
    await top(page).getByRole("button", { name: "Switch on" }).click();
    await expect(page.getByText("Packages are on", { exact: true })).toBeVisible();
    await top(page).getByRole("button", { name: "Change the free days" }).click();
    await top(page).getByLabel("Free days for a new company").fill("200");
    await top(page).getByRole("button", { name: "Save" }).click();
    await expect(top(page)).toContainText("From 1 to 90.");
    await top(page).getByLabel("Free days for a new company").fill("20");
    await top(page).getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("The free days are saved")).toBeVisible();
    await top(page).getByRole("switch", { name: "Start Harbour Test Fleet" }).click();
    await expect(top(page)).toContainText("Starts 20 free days");
    await fits(page, "sale ready", "[data-pk-pop]");
    await top(page).getByRole("button", { name: "Open for sale" }).click();
    await expect(top(page)).toContainText("1 company starts now. 3 stay free.");
    await fits(page, "sale sure", "[data-pk-pop]");
    await top(page).getByRole("button", { name: "Open for sale" }).click();
    await expect(page.getByText("Packages are open for sale")).toBeVisible();
    await expect(top(page)).toContainText("1 company in free days, 0 paying");
    await fits(page, "sale on", "[data-pk-pop]");
    expect(sql(`select ends_on - started_on + 1 from fleet.company_trials where organization_id=${q(HARBOUR)}`)).toBe("20");
    await top(page).getByRole("button", { name: "Stop selling" }).click();
    await top(page).getByRole("button", { name: "Stop selling" }).click();
    await expect(page.getByText("Packages aren’t for sale now")).toBeVisible();
    await top(page).getByRole("button", { name: "Close" }).last().click();
    await expect(card).toContainText("Off");
  });

  test("17. Staff who can only look see it all and change nothing", async ({ browser, page: sized }) => {
    await paying(); const id = bill(HARBOUR, 16);
    const ctx = await browser.newContext({ storageState: LOOK, viewport: sized.viewportSize()!, reducedMotion: "reduce" }), page = await ctx.newPage();
    await one(page, id);
    await expect(page.getByRole("button", { name: /Record a payment|Give more time|Cancel/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Download" })).toBeVisible();
    await list(page);
    await expect(page.getByRole("button", { name: "Make bills now" })).toHaveCount(0);
    await open(page, "admin/packages");
    await page.getByRole("region", { name: "Open for sale" }).getByRole("button", { name: "See or change" }).click({ timeout: 40_000 });
    await expect(top(page).getByRole("button", { name: /Stop selling|Change/ })).toHaveCount(0);
    await ctx.close();
  });
});
