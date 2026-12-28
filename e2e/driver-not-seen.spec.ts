import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { expectGoodLook, expectNoCrash, isPhone } from "./fleetBfCheckHelpers";
import { TESTCOPY_DB_CONTAINER } from "./testcopySlot";

/**
 * docs/plans/driver-bank-payments.md F9, "Not seen in the bank", on the TEST COPY. Made-up old payments
 * and bank lines; all removed after each test. Run: pnpm check:driver-not-seen
 */
const ORG = "a7e50000-0000-4000-8000-000000000001";
const D = (n: string) => `a7e50001-0000-4000-8000-000000000${n}`;
const q = (v: string) => `'${v.replace(/'/g, "''")}'`;
const sql = (query: string) =>
  execFileSync("docker", ["exec", "-i", TESTCOPY_DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-At"], {
    input: query, encoding: "utf8", timeout: 60_000,
  }).trim();
const today = new Date(Date.now() - 5 * 36e5).toISOString().slice(0, 10);
const ago = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) - n * 864e5).toISOString().slice(0, 10);
const words = (ymd: string) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace(",", "").replace("Sept", "Sep");

type Ids = { acct: string; upload: string; from: string; to: string; waiting: string; lineIn: string; lineOut: string };
let ids: Ids;
const line = (id: string, on: string, amount: number, text: string, status = "to_review") =>
  `(${q(id)}, ${q(ORG)}, ${q(ids.acct)}, ${q(ids.upload)}, ${q(on)}, ${q(text.toUpperCase())}, ${q(text)}, ${amount}, ${q(id)}, ${amount > 0 ? "'other_in'" : "'spending'"}, ${q(status)})`;
const move = (id: string, driver: string, kind: string, minor: number, day: string, status = "posted") =>
  `(${q(id)}, ${q(ORG)}, ${q(driver)}, '2026-11-16', ${q(kind)}, ${minor}, 'Bank Transfer', ${q(`ns-${id}`)}, ${q(status)}, '{"paidOn":"${day}"}')`;
const ROWS = {
  from: { name: "Andre Campbell", amount: "J$4,200.17", days: 36 },
  to: { name: "Tanya Reid", amount: "J$12,600.23", days: 43 },
  waiting: { name: "Marlon Clarke", amount: "J$9,875.59", days: 92 },
};

function clean() {
  if (!ids) return;
  const moves = [ids.from, ids.to, ids.waiting].map(q).join(",");
  sql(`delete from fleet.statement_lines where upload_id=${q(ids.upload)};
    delete from fleet.driver_payment_parts where movement_id in (${moves});
    delete from fleet.driver_payments where source_id in (${q(ids.lineIn)}, ${q(ids.lineOut)});
    delete from ledger.settlement_movements where id in (${moves});
    delete from fleet.statement_uploads where id=${q(ids.upload)}; delete from fleet.money_accounts where id=${q(ids.acct)};`);
}
test.beforeEach(() => {
  ids = { acct: randomUUID(), upload: randomUUID(), from: randomUUID(), to: randomUUID(), waiting: randomUUID(), lineIn: randomUUID(), lineOut: randomUUID() };
  sql(`insert into fleet.money_accounts (id, organization_id, kind, bank_name, nickname, last4) values (${q(ids.acct)}, ${q(ORG)}, 'bank', 'Test Bank', 'Main account', '4821');
    insert into fleet.statement_uploads (id, organization_id, account_id, file_name, file_sha256, format, period_from, period_to) values (${q(ids.upload)}, ${q(ORG)}, ${q(ids.acct)}, 'ns.csv', ${q(ids.upload)}, 'csv', ${q(ago(150))}, ${q(today)});
    insert into ledger.settlement_movements (id, organization_id, driver_id, period_anchor, kind, amount_minor, method, idempotency_key, status, metadata) values
      ${move(ids.from, D("003"), "collect", 420017, ago(36))}, ${move(ids.to, D("104"), "pay", 1260023, ago(43))}, ${move(ids.waiting, D("107"), "pay", 987559, ago(92), "pending")};
    insert into fleet.statement_lines (id, organization_id, account_id, upload_id, posted_on, description, display_text, amount, fingerprint, kind, status) values
      ${line(ids.lineIn, ago(24), 4200.17, "Transfer in found")}, ${line(ids.lineOut, ago(42), -12600.23, "Transfer out sorted", "not_business")};`);
});
test.afterEach(clean);

const panel = (page: Page) => page.getByRole("dialog", { name: /Not seen in the bank|Find it/ });
const row = (page: Page, name: string) => page.getByTestId("bc-not-seen-row").filter({ hasText: name });
const SHOTS = process.env.SHOTS_DIR;
async function look(page: Page, what: string) {
  await page.waitForTimeout(400);
  if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${what}-${test.info().project.name}.png` }); }
  await expectNoCrash(page);
  await expectGoodLook(page, test.info(), what);
}
async function openList(page: Page) {
  await page.goto("/bank-cards");
  if (isPhone(page)) {
    await page.getByRole("button", { name: "More Bank & Cards actions" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /^Not seen in the bank/ }).click();
  } else await page.getByTestId("bc-not-seen-open").click();
  await expect(panel(page)).toBeVisible();
}
async function findIt(page: Page, name: string) {
  await openList(page);
  await row(page, name).getByRole("button", { name: /^Find it/ }).click();
  await expect(page.getByTestId("bc-find-it")).toContainText(name);
}

test("nothing missing, or not known yet: no button anywhere", async ({ page }) => {
  sql(`update fleet.statement_uploads set period_to=${q(ago(34))}, period_from=${q(ago(37))} where id=${q(ids.upload)}`); // day 2 of the newest one: said from day 3
  await page.goto("/bank-cards");
  await expect(page.getByText(/Loading/).first()).toBeHidden();
  await page.waitForTimeout(1500);
  if (isPhone(page)) {
    await page.getByRole("button", { name: "More Bank & Cards actions" }).click();
    await expect(page.getByTestId("bc-more-sheet")).toBeVisible();
  }
  await expect(page.getByText(/not seen in the bank/i)).toHaveCount(0);
});

test("the list: count, who, how much, how long, oldest first, filters, the note", async ({ page }) => {
  await page.goto("/bank-cards");
  if (isPhone(page)) {
    await page.getByRole("button", { name: /^Alerts/ }).click();
    await expect(page.getByTestId("alerts-list")).toContainText("3 driver payments not seen in the bank");
    await page.getByRole("button", { name: "Show them" }).click();
  } else {
    await expect(page.getByTestId("bc-not-seen-open")).toHaveText(/Not seen in the bank\s*3/);
    await look(page, "f9-button");
    await page.getByTestId("bc-not-seen-open").click();
  }
  const rows = page.getByTestId("bc-not-seen-row");
  await expect(rows).toHaveCount(3);
  for (const [i, r] of [ROWS.waiting, ROWS.to, ROWS.from].entries()) {
    await expect(rows.nth(i)).toContainText(r.name);
    await expect(rows.nth(i)).toContainText(r.amount);
    await expect(rows.nth(i)).toContainText(`${r.days} days`);
    await expect(rows.nth(i)).toContainText(words(ago(r.days)));
    await expect(rows.nth(i).getByText("week Mon 16 – Sun 22 Nov").filter({ visible: true })).toHaveCount(1);
  }
  await expect(rows.nth(0)).toContainText("Waiting for the bank");
  await look(page, "f9-list");
  await panel(page).getByRole("button", { name: "From drivers 1" }).click();
  await expect(rows).toHaveCount(1);
  await panel(page).getByRole("button", { name: "To drivers 2" }).click();
  await expect(rows).toHaveCount(2);
  if (!isPhone(page)) {
    await panel(page).getByRole("button", { name: "Waiting 90 days or more" }).click();
    await expect(rows).toHaveCount(1);
    await panel(page).getByRole("button", { name: "From drivers 1" }).click();
    await expect(panel(page)).toContainText("None of these.");
    await panel(page).getByRole("button", { name: "Show all" }).click();
    await expect(rows).toHaveCount(3);
  }
  await panel(page).getByRole("button", { name: "What this list means" }).click();
  await expect(page.getByText(/after 3 days of statements/)).toBeVisible();
  await page.waitForTimeout(400); // the note is still sliding in
  await page.keyboard.press("Escape");
  await expect(page.getByText(/after 3 days of statements/)).toBeHidden();
  await expect(panel(page), "Escape closed only the note").toBeVisible();
  await panel(page).getByRole("button", { name: isPhone(page) ? "Back" : "Close", exact: true }).click();
  await expect(panel(page)).toBeHidden();
});

test("find it and link: off the list, no balance moved, the line shows the driver", async ({ page }) => {
  const balances = () => sql(`select coalesce(string_agg(driver_id||settlement_amount, ',' order by driver_id, period_anchor),'') from ledger.driver_financial_periods where organization_id=${q(ORG)} and period_anchor='2026-11-16'`);
  const before = balances();
  await findIt(page, ROWS.from.name);
  const found = page.getByTestId("bc-find-line");
  await expect(found).toHaveCount(1);
  await expect(found).toContainText("Transfer in found");
  await expect(found).toContainText("4821");
  await look(page, "f9-find");
  await found.getByRole("button", { name: "Link", exact: true }).click();
  await expect(page.getByText("Linked", { exact: true }).first()).toBeVisible();
  await expect(page.getByTestId("bc-not-seen-row")).toHaveCount(2);
  await expect(row(page, ROWS.from.name)).toHaveCount(0);
  expect(sql(`select status||'|'||link_type from fleet.statement_lines where id=${q(ids.lineIn)}`)).toBe("linked|driver_transfer");
  expect(balances()).toBe(before);
});

test("the line was sorted as something else: Open shows it", async ({ page }) => {
  await findIt(page, ROWS.to.name);
  const found = page.getByTestId("bc-find-line");
  await expect(found).toContainText("Not business");
  await expect(found.getByRole("button", { name: "Link", exact: true })).toHaveCount(0);
  await found.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.locator("#bc-line-title")).toContainText("Transfer out sorted");
  await expect(panel(page)).toHaveCount(0);
});

test("nothing found: says so, back to the list; then Open week", async ({ page }) => {
  await findIt(page, ROWS.waiting.name);
  await expect(page.getByTestId("bc-find-none")).toContainText("No bank payment of J$9,875.59");
  await look(page, "f9-none-found");
  await panel(page).getByRole("button", { name: "Back to the list" }).click();
  await row(page, ROWS.from.name).getByRole("button", { name: /^Open week/ }).click();
  await expect(page).toHaveURL(/week-reconciliation.*2026-11-16|2026-11-16.*week-reconciliation/);
  await expectNoCrash(page);
});

test("someone else handled the line first: says why, nothing linked", async ({ page }) => {
  await findIt(page, ROWS.from.name);
  await expect(page.getByTestId("bc-find-line")).toHaveCount(1);
  sql(`update fleet.statement_lines set status='not_business' where id=${q(ids.lineIn)}`);
  await page.getByTestId("bc-find-line").getByRole("button", { name: "Link", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "already handled" }).first()).toBeVisible();
  await expect(page.getByTestId("bc-find-line").getByRole("button", { name: "Open", exact: true })).toBeVisible();
});

test("the last one is found: everything was seen", async ({ page }) => {
  sql(`delete from ledger.settlement_movements where id in (${q(ids.to)}, ${q(ids.waiting)})`);
  await findIt(page, ROWS.from.name);
  await page.getByTestId("bc-find-line").getByRole("button", { name: "Link", exact: true }).click();
  await expect(page.getByTestId("bc-not-seen-none")).toBeVisible();
  await look(page, "f9-all-seen");
});

test("could not load, then no signal: Try again works both times", async ({ page, context }) => {
  let broken = true;
  await page.route(/\/bank-cards\/not-seen$/, (r) => (broken ? r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"Something broke"}' }) : r.continue()));
  await openList(page);
  await expect(panel(page).getByRole("alert")).toContainText("Something broke");
  await look(page, "f9-error");
  broken = false;
  await panel(page).getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("bc-not-seen-row")).toHaveCount(3);
  await context.setOffline(true);
  await row(page, ROWS.from.name).getByRole("button", { name: /^Find it/ }).click();
  await expect(panel(page).getByRole("button", { name: "Try again" })).toBeVisible();
  await context.setOffline(false);
  await panel(page).getByRole("button", { name: "Try again" }).click().catch(() => {}); // it may already be loading by itself
  await expect(page.getByTestId("bc-find-line")).toHaveCount(1);
});
