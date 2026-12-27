import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { isPhone } from "./fleetBfCheckHelpers";
import { TESTCOPY_DB_CONTAINER } from "./testcopySlot";

/** Bank & Cards keeps only the fleet's payments and never the file. TEST COPY only; everything made here is removed. */
const ORG = "a7e50000-0000-4000-8000-000000000001";
const q = (v: string) => `'${v.replace(/'/g, "''")}'`;
const sql = (query: string) =>
  execFileSync("docker", ["exec", "-i", TESTCOPY_DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-At"], { input: query, encoding: "utf8", timeout: 60_000 }).trim();
const today = new Date(Date.now() - 5 * 36e5).toISOString().slice(0, 10);

let acct = "";
let tag = "";
let csv = "";
const clean = () => acct && sql(`delete from fleet.statement_uploads where account_id=${q(acct)}; delete from fleet.money_accounts where id=${q(acct)};`);
test.beforeEach(() => {
  acct = randomUUID();
  tag = randomUUID().slice(0, 6).replace(/\d/g, "x").toUpperCase();
  csv = `Date,Description,Amount\n${today},Zz plumber ${tag},-4100.11\n${today},Zz gift ${tag},9900.22\n${today},Zz brakes ${tag},-7300.33\n`;
  sql(`insert into fleet.money_accounts (id, organization_id, kind, bank_name, nickname, last4) values (${q(acct)}, ${q(ORG)}, 'bank', 'Test Bank', ${q(`Keep ${tag}`)}, '4821');`);
});
test.afterEach(clean);

const shot = async (page: Page, what: string) => {
  if (!process.env.SHOTS) return;
  mkdirSync(process.env.SHOTS, { recursive: true });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-keep-${what}.png` });
};
const wizard = (page: Page) => page.getByTestId("bc-upload-wizard");
const vis = (page: Page, role: "button" | "tab", name: string | RegExp) => page.getByRole(role, { name }).filter({ visible: true }).first();
async function toCheck(page: Page) {
  await vis(page, "button", /^Upload/).click();
  await wizard(page).getByRole("button", { name: new RegExp(`Keep ${tag}`) }).click();
  await wizard(page).locator("input[type=file]").setInputFiles({ name: "keep.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await wizard(page).getByRole("button", { name: "Continue" }).click();
  await expect(wizard(page).getByText("Tell Roam how to read this file")).toBeVisible();
  await wizard(page).getByRole("button", { name: /^(Next|Continue|Check)/ }).click();
  await expect(wizard(page).getByText("What Roam found")).toBeVisible();
}

test("upload keeps no file; a removed payment is gone; the same file brings it back", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (r) => r.method() !== "GET" && sent.push(r.url()));
  await page.goto("/bank-cards");
  await expect(page.getByRole("heading", { name: "Bank & Cards" }).filter({ visible: true }).first()).toBeVisible();

  // The account card is not on Transactions any more; its account is on the Accounts tab.
  await expect(page.locator("main").getByText(/Statement up to|No statement yet/).filter({ visible: true })).toHaveCount(0);
  await expect(page.locator("main").getByRole("button", { name: /^Not business/ })).toHaveCount(0);

  await toCheck(page);
  await shot(page, "check");
  await wizard(page).getByRole("button", { name: /^Save/ }).click();
  await expect(wizard(page)).toHaveCount(0);
  expect(sent.filter((u) => /upload|storage|\/files?(\/|$|\?)/i.test(u))).toEqual([]);
  expect(sql(`select count(*) from fleet.statement_uploads where account_id=${q(acct)} and file_key is null and money_in=0`)).toBe("1");

  // Remove one: no reason asked, and it leaves the list and the database.
  const row = page.getByText(new RegExp(`Zz plumber ${tag}`, "i")).filter({ visible: true }).first();
  await expect(row).toBeVisible();
  if (isPhone(page)) await vis(page, "button", new RegExp(`Open Zz plumber ${tag}`, "i")).click();
  else await page.locator("li").filter({ hasText: new RegExp(`plumber ${tag}`, "i") }).getByRole("button", { name: "Review" }).click();
  await vis(page, "button", "Not business").click();
  await expect(page.getByText(/is removed from Roam/)).toBeVisible();
  await shot(page, "remove");
  await page.getByRole("button", { name: "Cancel" }).filter({ visible: true }).last().click();
  expect(sql(`select count(*) from fleet.statement_lines where account_id=${q(acct)}`)).toBe("3");
  await vis(page, "button", "Not business").click();
  await page.getByRole("button", { name: "Remove payment" }).click();
  await expect(page.getByText(new RegExp(`Zz plumber ${tag}`, "i")).filter({ visible: true })).toHaveCount(0);
  await expect(page.getByText(new RegExp(`Zz brakes ${tag}`, "i")).filter({ visible: true }).first()).toBeVisible();
  expect(sql(`select count(*) from fleet.statement_lines where account_id=${q(acct)}`)).toBe("2");
  await page.waitForTimeout(600);
  await shot(page, "list");

  // Statements: what is kept, and no file to open.
  if (isPhone(page)) await page.goto("/bank-cards?tab=statements");
  else await page.getByRole("button", { name: "Statements", exact: true }).or(page.getByRole("tab", { name: "Statements" })).filter({ visible: true }).last().click();
  if (isPhone(page) && !(await page.getByText("2 payments kept").filter({ visible: true }).first().isVisible().catch(() => false))) {
    await page.getByRole("button", { name: /^Statements/ }).or(page.getByRole("tab", { name: "Statements" })).filter({ visible: true }).last().click();
  }
  await expect(page.getByText(/2 payments kept/).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /View file/ })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  await shot(page, "statements");

  // Removed by mistake: the same file offers it back.
  await toCheck(page);
  await expect(wizard(page).getByText("Nothing new to add from this file.")).toBeVisible();
  await expect(wizard(page).getByRole("button", { name: /^Save/ })).toHaveCount(0);
  await wizard(page).getByRole("button", { name: "Bring back" }).click();
  await expect(wizard(page).getByText(/will come back to To review/)).toBeVisible();
  await shot(page, "bring-back");
  await wizard(page).getByRole("button", { name: /^Save/ }).click();
  await expect(wizard(page)).toHaveCount(0);
  expect(sql(`select count(*) from fleet.statement_lines where account_id=${q(acct)}`)).toBe("3");
});

test("old Not business payments never show, before they are cleaned up", async ({ page }) => {
  const up = randomUUID();
  sql(`insert into fleet.statement_uploads (id, organization_id, account_id, file_name, file_sha256, format, period_from, period_to) values (${q(up)}, ${q(ORG)}, ${q(acct)}, 'k.csv', ${q(up)}, 'csv', ${q(today)}, ${q(today)});
    insert into fleet.statement_lines (organization_id, account_id, upload_id, posted_on, description, display_text, amount, fingerprint, kind, status, ignore_reason) values
    (${q(ORG)}, ${q(acct)}, ${q(up)}, ${q(today)}, 'OLD ${tag}', 'Old private ${tag}', -544766.02, ${q(up)}, 'spending', 'not_business', 'private'),
    (${q(ORG)}, ${q(acct)}, ${q(up)}, ${q(today)}, 'FLEET ${tag}', 'Fleet part ${tag}', -20.5, ${q(up + "b")}, 'spending', 'to_review', null);`);
  await page.goto("/bank-cards");
  await expect(page.getByText(`Fleet part ${tag}`).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText(`Old private ${tag}`)).toHaveCount(0);
  if (!isPhone(page)) {
    const all = Number((await vis(page, "button", /^All \d+|^All\d+/).innerText()).replace(/\D/g, ""));
    const showing = await page.getByText(/^Showing 1–/).innerText();
    expect(showing).toContain(`of ${all}`);
  }
});
