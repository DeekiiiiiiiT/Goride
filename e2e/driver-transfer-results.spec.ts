import { createHash, randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { isPhone } from "./fleetBfCheckHelpers";
import { chooseLane, openSettlements, phoneMenu } from "./fleetSettlementsCheckHelpers";
import { D, ORG, WEEK, balance, button, caller, dialog, jd, look, noticeStatus, q, signIn, sql } from "./driverPayCheckHelpers";

/**
 * docs/plans/driver-transfer-results.md F1 to F8 on the TEST COPY: the bank shows another amount, nothing came,
 * or the bank sent it back. Each size has its own driver. Run: pnpm check:driver-transfer-results
 */
const PEOPLE: Record<string, { id: string; name: string }> = {
  phone: { id: D("106"), name: "" },
  tablet: { id: D("103"), name: "" },
  desktop: { id: D("109"), name: "" },
};
const NEXT = "2026-12-21";
const me = () => PEOPLE[test.info().project.name];
const today = new Date(Date.now() - 5 * 36e5).toISOString().slice(0, 10);
const ago = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) - n * 864e5).toISOString().slice(0, 10);
const mine = () => `organization_id=${q(ORG)} and driver_id=${q(me().id)}`;
const kept = () => `ledger.check_weeks_${test.info().project.name}`;
let call: ReturnType<typeof caller>;
let acct = "";
let since = "";
let owed = 0;

/** Removes the money this driver got here and puts the weeks back as they were. */
function clean(open: boolean) {
  sql(`create temp table added as select id from ledger.settlement_movements where ${mine()} and created_at >= ${q(since)};
    delete from fleet.statement_lines where account_id=${q(acct)};
    delete from fleet.driver_payment_notices where ${mine()};
    delete from fleet.driver_payment_parts where movement_id in (select id from added);
    delete from fleet.driver_payments where ${mine()} and created_at >= ${q(since)};
    delete from fleet.transactions where driver_id=${q(me().id)} and created_at >= ${q(since)};
    delete from ledger.driver_settlement_transactions where driver_id=${q(me().id)} and created_at >= ${q(since)};
    delete from ledger.settlement_movements where reverses_movement_id in (select id from added);
    delete from ledger.settlement_movements where id in (select id from added);
    delete from ledger.driver_financial_periods where ${mine()};
    insert into ledger.driver_financial_periods select * from ${kept()};`);
  if (open) sql(`update ledger.driver_financial_periods set status='open', closed_at=null where ${mine()} and period_anchor=${q(WEEK)}`);
}
test.beforeAll(async () => {
  me().name = sql(`select name from fleet.drivers where id=${q(me().id)}`);
  since = sql("select clock_timestamp()");
  sql(`create table ${kept()} as select * from ledger.driver_financial_periods where ${mine()}`);
  call = caller(await signIn("fleetOwner", "testfleet-owner@local.test"));
  acct = (await call("POST", "/fleet-ops/bank-cards/accounts", { kind: "bank", bankName: "Test Bank", nickname: `Results ${test.info().project.name}`, last4: "4821" })).j.id;
  // Statements for the last 60 days, up to today.
  sql(`insert into fleet.statement_uploads (organization_id, account_id, file_name, file_sha256, format, period_from, period_to) values (${q(ORG)}, ${q(acct)}, 'cover.csv', ${q(randomUUID())}, 'csv', ${q(ago(60))}, ${q(today)})`);
});
test.beforeEach(() => {
  clean(true);
  owed = -balance(me().id);
  expect(owed, "this driver owes money").toBeGreaterThan(1500);
});
test.afterAll(async () => {
  clean(false);
  sql(`drop table ${kept()}; delete from fleet.statement_uploads where account_id=${q(acct)}; delete from fleet.money_accounts where id=${q(acct)};`);
});

/** Logged on the driver's week. This screen always dates money today, so the check sets the day it was paid. */
const collect = async (amount: number, paidOn = ago(1)) => {
  const id = (await call("POST", "/fleet-pay/settlements/collect", { driverId: me().id, weekAnchor: WEEK, amount, method: "Bank Transfer", idempotencyKey: randomUUID() })).j.movement.id as string;
  sql(`update ledger.settlement_movements set metadata = metadata || jsonb_build_object('paidOn', ${q(paidOn)}) where id=${q(id)}`);
  return id;
};
const note = (amount: number, sentOn = ago(1)) =>
  sql(`insert into fleet.driver_payment_notices (organization_id, driver_id, weeks, amount_minor, sent_on, reference_code, client_key) values (${q(ORG)}, ${q(me().id)}, ${q(JSON.stringify([{ week: WEEK, owedMinor: Math.round(owed * 100) }]))}::jsonb, ${Math.round(amount * 100)}, ${q(sentOn)}, 'TEST47', ${q(randomUUID())}) returning id`);
const mark = () => randomUUID().replace(/[^a-f]/g, "").slice(0, 7).toUpperCase();
async function bankLine(amount: number, words: string, on = today) {
  const description = `${words} ${mark()}`.toUpperCase();
  const r = await call("POST", "/fleet-ops/bank-cards/statements", { accountId: acct, fileName: "r.csv", fileSha256: createHash("sha256").update(randomUUID()).digest("hex"), format: "csv", lines: [{ postedOn: on, amount, description }] });
  expect(r.status, JSON.stringify(r.j)).toBe(200);
  return { id: sql(`select id from fleet.statement_lines where account_id=${q(acct)} and description=${q(description)}`), description };
}
const settled = (id: string) => sql(`select status||'|'||coalesce(link_type,'') from fleet.statement_lines where id=${q(id)}`);
const owes = (n: number) => expect.poll(() => balance(me().id), { timeout: 30_000 }).toBeCloseTo(-n, 2);
const keptNow = async () => ((await call("GET", `/fleet-pay/driver-payments/kept?driverId=${me().id}`)).j.items || []).reduce((s: number, k: { kept: number }) => s + k.kept, 0);

async function openLine(page: Page, description: string) {
  const word = description.split(" ").pop() as string;
  await page.goto("/bank-cards");
  if (isPhone(page)) await page.getByRole("button", { name: "Search payments" }).first().click();
  const box = isPhone(page) ? page.getByRole("searchbox").or(page.getByPlaceholder("Search payments")).or(page.getByRole("textbox")).first() : page.locator("#bc-search");
  await box.fill(word);
  await page.waitForTimeout(900);
  if (isPhone(page)) await page.getByRole("button", { name: new RegExp(`Open .*${word}`, "i") }).first().click();
  else await page.locator("li").filter({ hasText: new RegExp(word, "i") }).getByRole("button").last().click();
  await expect(page.locator("#bc-line-title")).toContainText(new RegExp(word, "i"));
}
async function openNotSeen(page: Page) {
  await page.goto("/bank-cards");
  if (isPhone(page)) {
    await page.getByRole("button", { name: "More Bank & Cards actions" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /^Not seen in the bank/ }).click();
  } else await page.getByTestId("bc-not-seen-open").click();
  return page.getByTestId("bc-not-seen-row").filter({ hasText: me().name });
}

test("F1 F2 the upload result: exact, short, not in the bank; Accept takes the bank's amount", async ({ page }, ti) => {
  const p = me();
  // Two drivers with the same amount are never linked by themselves, so each size logs its own.
  const exact = 700 + ["phone", "tablet", "desktop"].indexOf(ti.project.name);
  await collect(exact);
  await collect(500);
  await collect(301.11, ago(20));
  const csv = ti.outputPath("statement.csv");
  const word = mark();
  writeFileSync(csv, `Date,Description,Amount\n${ago(1)},TRF ${p.name.toUpperCase()} ${word}A,${exact}.00\n${today},TRF ${p.name.toUpperCase()} ${word}B,450.00\n`);
  await page.goto("/bank-cards");
  await page.getByRole("button", { name: /Upload statement|^Upload$/ }).filter({ visible: true }).first().click();
  await dialog(page).getByText(`Results ${ti.project.name}`).first().click();
  await dialog(page).locator('input[type="file"]').setInputFiles(csv);
  await button(page, "Continue").click();
  await expect(dialog(page)).toContainText("Step 2 of 3");
  await button(page, "Continue").click();
  await expect(dialog(page)).toContainText("What Roam found");
  await button(page, "Save statement").click();
  const results = page.getByTestId("bc-driver-results");
  await expect(results.getByTestId("bc-results-done").getByTestId("bc-result-row").filter({ hasText: jd(exact) })).toContainText("Exact");
  const short = results.getByTestId("bc-results-check").getByTestId("bc-result-row").filter({ hasText: p.name });
  await expect(short).toContainText("J$450.00");
  await expect(short.getByTestId("bc-gap")).toHaveText("J$50 short");
  await expect(short).toContainText("said J$500.00");
  await expect(results.getByTestId("bc-results-missing").getByTestId("bc-result-row").filter({ hasText: p.name })).toContainText("Not in the bank");
  await look(page, "f1-results");

  await short.getByRole("button", { name: /^Check/ }).click();
  await expect(page.locator("#bc-line-title")).toContainText(new RegExp(`${word}B`, "i"));
  const card = page.getByTestId("bc-driver-choice");
  await expect(card).toHaveAttribute("data-kind", "differs");
  await expect(card).toContainText("J$500.00");
  await expect(card).toContainText("J$450.00");
  await look(page, "f2-differs");
  await owes(owed - exact - 801.11);
  await button(page, "Accept J$450.00").click();
  await expect(page.getByText(`${p.name}'s payment is now J$450.00`).first()).toBeVisible();
  await owes(owed - exact - 751.11);

  // The same list later, from Statements.
  await page.goto("/bank-cards");
  await page.getByRole("tab", { name: "Statements" }).or(page.getByRole("button", { name: "Statements", exact: true })).filter({ visible: true }).last().click();
  if (isPhone(page)) await page.getByRole("button", { name: new RegExp(`Open driver payments.*Results ${ti.project.name}`) }).first().click();
  else await page.getByRole("button", { name: new RegExp(`^Driver payments: Results ${ti.project.name}`) }).first().click();
  await expect(page.getByTestId("bc-results-done").getByTestId("bc-gap")).toHaveText("J$50 short");
  await look(page, "f1-later");
  await page.getByTestId("bc-results-done").getByTestId("bc-result-row").filter({ hasText: "J$450.00" }).getByRole("button", { name: /^Open/ }).click();
  await expect(page.getByTestId("bank-line-driver").getByTestId("bc-gap")).toHaveText("J$50 short");
  await look(page, "f1-settled");
});

test("F2 more came than was logged: the extra is kept, the week stays", async ({ page }) => {
  await collect(500);
  const l = await bankLine(620.5, `TRF ${me().name}`);
  await openLine(page, l.description);
  await expect(page.getByTestId("bc-driver-choice").getByTestId("bc-gap")).toHaveText("J$120.50 extra");
  await expect(page.getByTestId("bc-kept")).toContainText("J$120.50");
  await look(page, "f2-over");
  await button(page, "Accept J$620.50").click();
  await expect.poll(() => settled(l.id)).toBe("linked|driver_transfer");
  await owes(owed - 500);
  expect(await keptNow()).toBeCloseTo(120.5, 2);
});

test("F3 no name on the line: pick the driver, logging it asks about the payment not seen yet", async ({ page }) => {
  const id = await collect(500);
  const l = await bankLine(430, "ONLINE CREDIT");
  await openLine(page, l.description);
  await button(page, "A driver paid me").click();
  await expect(page.getByTestId("bc-dp-unseen")).toHaveCount(0);
  await page.locator("#bc-dp-driver").selectOption(me().id);
  await expect(page.getByTestId("bc-dp-unseen").getByTestId("bc-gap")).toHaveText("J$70 short");
  await look(page, "f3-unseen");
  await button(page, "Log it and link").click();
  const ask = page.getByTestId("notice-ask");
  await expect(ask).toContainText("J$500.00");
  await look(page, "f3-ask");
  await button(page, "Yes, same money").click();
  await expect.poll(() => settled(l.id)).toBe("linked|driver_transfer");
  await owes(owed - 430);
  expect(sql(`select status from ledger.settlement_movements where id=${q(id)}`), "the first one was replaced, not added to").toBe("void");
});

test("F3 it is other money: both count", async ({ page }) => {
  await collect(500);
  const l = await bankLine(430, "ONLINE CREDIT");
  await openLine(page, l.description);
  await button(page, "A driver paid me").click();
  await page.locator("#bc-dp-driver").selectOption(me().id);
  await button(page, "Log it and link").click();
  await expect(page.getByTestId("notice-ask")).toBeVisible();
  await button(page, "This is other money").click();
  await expect(page.getByText(`Logged and linked: ${me().name}`).first()).toBeVisible();
  await owes(owed - 930);
});

test("F4 Find it lists other amounts about that day, and takes the bank's", async ({ page }) => {
  await collect(500, ago(20));
  const l = await bankLine(480, "ONLINE CREDIT", ago(18));
  const row = await openNotSeen(page);
  await expect(row).toContainText("Not in the bank");
  await expect(row).toContainText("20 days");
  await look(page, "f4-list");
  await row.getByRole("button", { name: /^Find it/ }).click();
  await expect(page.getByTestId("bc-find-others")).toContainText("No J$500.00, but these came in");
  const other = page.getByTestId("bc-find-other").filter({ hasText: new RegExp(l.description.split(" ").pop()!, "i") });
  await expect(other.getByTestId("bc-gap")).toHaveText("J$20 short");
  await look(page, "f4-others");
  await other.getByRole("button", { name: "This is that money" }).click();
  await expect.poll(() => settled(l.id)).toBe("linked|driver_transfer");
  await owes(owed - 480);
});

test("F4 F5 a message not in the bank yet: found, or the driver is told", async ({ page }) => {
  const id = note(owed, ago(5));
  let row = await openNotSeen(page);
  await expect(row).toContainText("Says they sent it");
  await expect(row).toContainText("Not in the bank yet");
  await row.getByRole("button", { name: /^Tell driver/ }).click();
  const tell = page.getByTestId("bc-tell-driver");
  await expect(tell.getByTestId("bc-tell-owes")).toHaveCount(0);
  await tell.getByRole("textbox").fill("no");
  await expect(tell.getByRole("button", { name: "Tell driver" })).toBeDisabled();
  await tell.getByRole("button", { name: "It went to another account" }).click();
  await look(page, "f5-tell");
  await tell.getByRole("button", { name: "Tell driver" }).click();
  await expect(page.getByText(`${me().name} was told`).first()).toBeVisible();
  expect(noticeStatus(id)).toBe("not_received");
  await owes(owed);

  const again = note(1000, ago(5));
  const l = await bankLine(1000, "ONLINE CREDIT", ago(4));
  row = await openNotSeen(page);
  await row.getByRole("button", { name: /^Find it/ }).click();
  await page.getByTestId("bc-find-line").filter({ hasText: new RegExp(l.description.split(" ").pop()!, "i") }).getByRole("button", { name: "Link", exact: true }).click();
  await expect.poll(() => noticeStatus(again)).toBe("received");
  await owes(owed - 1000);
});

test("F5 a logged payment never came: taken back, and the driver owes it again", async ({ page }) => {
  await collect(500, ago(20));
  await owes(owed - 500);
  const row = await openNotSeen(page);
  await row.getByRole("button", { name: /^Tell driver/ }).click();
  await expect(page.getByTestId("bc-tell-owes")).toContainText(`${me().name} owes J$500.00 again`);
  await look(page, "f5-owes");
  await page.getByTestId("bc-tell-driver").getByRole("button", { name: "Tell driver" }).click();
  await expect(page.getByText(`${me().name} was told`).first()).toBeVisible();
  await owes(owed);
});

test("F6 Check payment: a different amount came", async ({ page }) => {
  const id = note(1000);
  await openSettlements(page);
  await chooseLane(page, "collect");
  if (isPhone(page)) await phoneMenu(page, /Drivers say they sent/);
  await (isPhone(page) ? dialog(page) : page.getByTestId("driver-notices")).getByTestId("notice-row").filter({ hasText: me().name }).getByRole("button", { name: /^Check payment/ }).click();
  const check = page.getByTestId("check-payment").filter({ visible: true });
  await check.getByRole("button", { name: "A different amount came" }).click();
  await expect(button(page, "Money received")).toBeDisabled();
  await page.locator("#notice-amount").fill("900");
  await expect(check.getByTestId("bc-gap")).toHaveText("J$100 short");
  await look(page, "f6-different");
  await button(page, "Money received").click();
  await expect(page.getByText(`J$900.00 received from ${me().name}`).first()).toBeVisible();
  expect(noticeStatus(id)).toBe("received");
  await owes(owed - 900);
});

test("F7 the bank sent a payment back: the driver owes it again", async ({ page }) => {
  await collect(500, ago(3));
  const l = await bankLine(-500, "RETURNED ITEM");
  await openLine(page, l.description);
  await button(page, /I paid a driver/).click();
  const back = page.getByTestId("bc-sent-back").getByRole("listitem").filter({ hasText: me().name });
  await expect(back).toContainText("Paid you J$500.00");
  await look(page, "f7-list");
  await back.getByRole("button", { name: "The bank sent this back" }).click();
  await expect(page.getByTestId("bc-sent-back-check")).toContainText(`${me().name} owes J$500.00 again`);
  await look(page, "f7-check");
  await button(page, "Take it back").click();
  await expect(page.getByText(`Taken back. ${me().name} was told`).first()).toBeVisible();
  expect(settled(l.id)).toContain("driver_sent_back");
  await owes(owed);
  await openLine(page, l.description);
  await expect(dialog(page)).toContainText("Payment the bank sent back");
  await look(page, "f7-settled");
});

test("F8 results could not load: Try again works; dark; none", async ({ page }) => {
  await bankLine(12.34, "ONLINE CREDIT");
  let broken = true;
  await page.route(/\/driver-results$/, (r) => (broken ? r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"Something broke"}' }) : r.continue()));
  await page.route(/\/bank-cards\/not-seen$/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"data":{"count":0,"fromDrivers":0,"toDrivers":0,"items":[]}}' }));
  await page.goto("/bank-cards");
  if (!isPhone(page)) await page.evaluate(() => document.documentElement.classList.add("dark"));
  await page.getByRole("tab", { name: "Statements" }).or(page.getByRole("button", { name: "Statements", exact: true })).filter({ visible: true }).last().click();
  const name = `Results ${test.info().project.name}`;
  if (isPhone(page)) await page.getByRole("button", { name: new RegExp(`Open driver payments.*${name}`) }).first().click();
  else await page.getByRole("button", { name: new RegExp(`^Driver payments: ${name}`) }).first().click();
  await expect(dialog(page).getByRole("alert")).toContainText("Something broke");
  await look(page, "f8-error");
  broken = false;
  await button(page, "Try again").click();
  await expect(dialog(page)).toContainText("No driver payments in this statement.");
  await look(page, "f8-none");
  await button(page, "Close").last().click();
  await expect(page.getByTestId("bc-driver-results")).toHaveCount(0);
});
