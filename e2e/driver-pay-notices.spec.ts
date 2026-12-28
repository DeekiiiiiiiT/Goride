import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { isPhone } from "./fleetBfCheckHelpers";
import { chooseLane, openSettlements, phoneMenu } from "./fleetSettlementsCheckHelpers";
import { D, WEEK, balance, button, caller, dialog, jd, look, notice, noticeStatus, onlyThatWeek, putBack, q, signIn, sql, statementLine } from "./driverPayCheckHelpers";

/** docs/plans/driver-bank-payments.md slice 2: F3, F5, F11, F11a, F12, F13, F16. Run: pnpm check:driver-bank */
const PEOPLE: Record<string, { id: string; name: string }> = {
  phone: { id: D("102"), name: "Keisha Brown" },
  tablet: { id: D("103"), name: "Devon Williams" },
  desktop: { id: D("105"), name: "Omar Thompson" },
};
const me = () => PEOPLE[test.info().project.name];
let owed = 0;
let call: ReturnType<typeof caller>;
let accountId = "";
let undoWeeks = "";
const started = new Date().toISOString();

test.beforeAll(async () => {
  undoWeeks = onlyThatWeek([me().id]);
  owed = -balance(me().id);
  expect(owed).toBeGreaterThan(130);
  call = caller(await signIn("fleetOwner", "testfleet-owner@local.test"));
  accountId = (await call("POST", "/fleet-ops/bank-cards/accounts", { kind: "bank", bankName: "Test Bank", nickname: `Notes ${test.info().project.name}`, last4: "4821" })).j.id;
});
test.afterEach(async () => {
  await putBack(call, [me().id], started);
  sql(`update fleet.statement_lines set status='not_business', ignore_reason='check', suggestion=null where account_id=${q(accountId)} and status in ('to_review','suggested') and link_id is null`);
  await expect.poll(() => balance(me().id), { message: "the week is back as it was", timeout: 30_000 }).toBeCloseTo(-owed, 2);
});
test.afterAll(async () => {
  if (undoWeeks) sql(undoWeeks);
  if (accountId) await call("PATCH", `/fleet-ops/bank-cards/accounts/${accountId}`, { isActive: false });
});

async function openGroup(page: Page) {
  await openSettlements(page);
  await chooseLane(page, "collect");
  if (isPhone(page)) await phoneMenu(page, /Drivers say they sent/);
  return (isPhone(page) ? dialog(page) : page.getByTestId("driver-notices")).getByTestId("notice-row").filter({ hasText: me().name });
}
const check = (page: Page) => page.getByTestId("check-payment").filter({ visible: true });

test("F13 F12 money received: the week drops, the message is answered", async ({ page }) => {
  const id = notice(me().id, owed, owed);
  const row = await openGroup(page);
  await expect(row).toContainText(jd(owed));
  await look(page, "f13-notices");
  await row.getByRole("button", { name: /^Check payment/ }).click();
  await expect(check(page).getByTestId("notice-amount")).toHaveText(jd(owed));
  await expect(check(page).getByTestId("notice-owes")).toContainText(jd(owed));
  await expect(check(page)).toContainText("Look in your bank app first.");
  await expect(check(page)).toContainText("TEST47");
  await look(page, "f12-check");
  await button(page, "Money received").click();
  await expect(page.getByText(`${jd(owed)} received from ${me().name}`).first()).toBeVisible();
  await expect.poll(() => balance(me().id), { timeout: 30_000 }).toBeCloseTo(0, 2);
  expect(noticeStatus(id)).toBe("received");
});

test("F12 not received: a reason is needed, the driver gets it, nothing moves", async ({ page }) => {
  const id = notice(me().id, owed, owed);
  await (await openGroup(page)).getByRole("button", { name: /^Check payment/ }).click();
  await button(page, "Not received").click();
  await expect(button(page, "Tell the driver")).toBeDisabled();
  await button(page, "It's not in the bank yet").click();
  await look(page, "f12-not-received");
  await button(page, "Tell the driver").click();
  await expect(page.getByText(`${me().name} was told`).first()).toBeVisible();
  expect(noticeStatus(id)).toBe("not_received");
  await expect.poll(() => balance(me().id), { timeout: 30_000 }).toBeCloseTo(-owed, 2);
});

test("F12 another amount: typed from the receipt, the rest is kept; the photo opens and says when it can't", async ({ page }) => {
  const id = notice(me().id, null, owed);
  await (await openGroup(page)).getByRole("button", { name: /^Check payment/ }).click();
  await expect(button(page, "Money received")).toBeDisabled();
  await button(page, "Open photo").click();
  await expect(dialog(page)).toContainText("The photo didn't load.");
  await button(page, "Close").click();
  await page.waitForTimeout(500);
  await page.locator("#notice-amount").fill(String(owed + 50.5));
  await expect(check(page).getByTestId("bc-kept")).toContainText("J$50.50");
  await look(page, "f12-different");
  await button(page, "Money received").click();
  await expect(page.getByText(`${jd(owed + 50.5)} received from`).first()).toBeVisible();
  await expect.poll(() => balance(me().id), { timeout: 30_000 }).toBeCloseTo(0, 2);
  expect(noticeStatus(id)).toBe("received");
});

test("F12 someone else answered first, and what they owe changed since", async ({ page }) => {
  const id = notice(me().id, owed, owed);
  await (await openGroup(page)).getByRole("button", { name: /^Check payment/ }).click();
  await expect(check(page)).toBeVisible();
  // The driver's week changes under the open screen.
  const m = await call("POST", "/fleet-pay/settlements/collect", { driverId: me().id, weekAnchor: WEEK, amount: 20, method: "Cash", idempotencyKey: randomUUID(), otherMoney: [id] });
  expect(m.status).toBe(200);
  await button(page, "Money received").click();
  await expect(check(page).getByRole("alert")).toContainText("What they owe changed");
  await expect(check(page).getByTestId("notice-owes")).toContainText(jd(owed - 20));
  await expect(check(page).getByTestId("bc-kept")).toContainText("J$20.00");
  await look(page, "f12-changed");
  expect((await call("POST", `/fleet-pay/driver-payment-notices/${id}/not-received`, { reason: "Not in the bank" })).status).toBe(200);
  await button(page, "Money received").click();
  await expect(page.getByTestId("notice-answered")).toContainText("already answered this: not received");
  await expect(button(page, "Money received")).toHaveCount(0);
  await look(page, "f12-answered");
});


test("F16 the bell: who sent money, opened from there", async ({ page }) => {
  notice(me().id, owed, owed);
  await page.goto("/bank-cards");
  await page.getByTestId("recon-bell").or(page.getByTestId("alerts-bell")).filter({ visible: true }).first().click();
  const row = page.getByTestId("recon-bell-notice").filter({ hasText: me().name });
  await expect(row).toContainText(`says they sent ${jd(owed)}`);
  await look(page, "f16-bell");
  await row.getByRole("button", { name: "Check payment" }).click();
  await expect(check(page)).toBeVisible();
});

async function openLine(page: Page, description: string) {
  const mark = description.split(" ").pop() as string;
  await page.goto("/bank-cards");
  if (isPhone(page)) await page.getByRole("button", { name: "Search payments" }).first().click();
  const box = isPhone(page) ? page.getByRole("searchbox").or(page.getByPlaceholder("Search payments")).or(page.getByRole("textbox")).first() : page.locator("#bc-search");
  await box.fill(mark);
  await page.waitForTimeout(900);
  if (isPhone(page)) await page.getByRole("button", { name: new RegExp(`Open .*${mark}`, "i") }).first().click();
  else await page.locator("li").filter({ hasText: new RegExp(mark, "i") }).getByRole("button").last().click();
  await expect(page.locator("#bc-line-title")).toContainText(new RegExp(mark, "i"));
}
const line = (id: string) => sql(`select status||'|'||coalesce(link_type,'') from fleet.statement_lines where id=${q(id)}`);

test("F3 the bank line is what the driver said they sent: one tap logs, links and answers", async ({ page }) => {
  const id = notice(me().id, owed, owed);
  const l = await statementLine(call, accountId, owed, `TRF ${me().name}`);
  await openLine(page, l.description);
  const card = page.getByTestId("bc-driver-choice");
  await expect(card).toContainText("Driver sent this");
  await look(page, "f3-notice");
  await button(page, "Confirm").click();
  await expect(page.getByText("Logged and linked").first()).toBeVisible();
  expect(line(l.id)).toBe("linked|driver_transfer");
  expect(noticeStatus(id)).toBe("received");
  await expect.poll(() => balance(me().id), { timeout: 30_000 }).toBeCloseTo(0, 2);
});

test("F5 A driver paid me lists it first; logging it as other money asks", async ({ page }) => {
  const id = notice(me().id, owed, owed);
  const l = await statementLine(call, accountId, 60.6, "CREDIT");
  await openLine(page, l.description);
  await button(page, "A driver paid me").click();
  await page.locator("#bc-dp-driver").selectOption(me().id);
  await look(page, "f5-with-notice");
  await button(page, "Log it and link").click();
  await expect(page.getByTestId("notice-ask")).toBeVisible();
  await button(page, "This is other money").click();
  await expect(page.getByText(`Logged and linked: ${me().name}`).first()).toBeVisible();
  expect(noticeStatus(id)).toBe("sent");
  await expect.poll(() => balance(me().id), { timeout: 30_000 }).toBeCloseTo(-(owed - 60.6), 2);
});

test("F5 another amount is offered on any money in", async ({ page }) => {
  const id = notice(me().id, null, owed);
  const l = await statementLine(call, accountId, 44.4, "CREDIT");
  await openLine(page, l.description);
  await button(page, "A driver paid me").click();
  const told = page.getByTestId("bc-dp-told");
  await expect(told).toContainText(me().name);
  await look(page, "f5-told");
  await told.getByRole("listitem").filter({ hasText: me().name }).getByRole("button", { name: "This is that money" }).click();
  await expect(page.getByText(`Received and linked: ${me().name}`).first()).toBeVisible();
  expect(noticeStatus(id)).toBe("received");
  await expect.poll(() => balance(me().id), { timeout: 30_000 }).toBeCloseTo(-(owed - 44.4), 2);
});

test("F13 the list could not load: says so, Try again works", async ({ page }) => {
  test.skip(isPhone(page), "On a phone the list is behind ⋯ and shows once it has loaded.");
  notice(me().id, owed, owed);
  let fail = true;
  await page.route("**/driver-payment-notices", (r) => (fail ? r.fulfill({ status: 400, json: { error: "x" } }) : r.continue()));
  await openSettlements(page);
  await expect(page.getByText("Couldn't load what drivers say they sent.")).toBeVisible({ timeout: 30_000 });
  await look(page, "f13-failed");
  fail = false;
  await page.getByRole("button", { name: /Try again|Retry/ }).filter({ visible: true }).first().click();
  await expect(page.getByTestId("driver-notices")).toContainText(me().name);
});
