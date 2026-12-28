import { execFileSync } from "node:child_process";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { expectGoodLook, expectNoCrash } from "./fleetBfCheckHelpers";
import { TESTCOPY_API, TESTCOPY_DB_CONTAINER, TESTCOPY_LOGINS } from "./testcopySlot";

/** Real calls and data for docs/plans/driver-bank-payments.md slice 2, on the TEST COPY only. */
export const ORG = "a7e50000-0000-4000-8000-000000000001";
/** The Monday `weeks` before this one, in Jamaica. */
export const monday = (weeks: number) => {
  const d = new Date(Date.now() - 5 * 36e5);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) - 7 * weeks);
  return d.toISOString().slice(0, 10);
};
/** The last finished week: the test copy keeps it open and closes the ones before it. */
export const WEEK = monday(1);
export const D = (n: string) => `a7e50001-0000-4000-8000-000000000${n}`;
export const q = (v: string) => `'${v.replace(/'/g, "''")}'`;
export const sql = (query: string) =>
  execFileSync("docker", ["exec", "-i", TESTCOPY_DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-At"], {
    input: query, encoding: "utf8", timeout: 60_000,
  }).trim();
export const jd = (n: number) => `J$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const balance = (driver: string) =>
  Number(sql(`select settlement_amount from ledger.driver_financial_periods where organization_id=${q(ORG)} and driver_id=${q(driver)} and period_anchor=${q(WEEK)}`));
/**
 * Makes a driver owe `owed` for WEEK (below 0 = the company owes them). The fake trips differ from week to week, so who
 * owes whom does too. A week that already fits (same side, over 130) stays as it is.
 */
export function mustOwe(driver: string, owed: number) {
  const where = `organization_id=${q(ORG)} and driver_id=${q(driver)} and period_anchor=${q(WEEK)}`;
  if (sql(`select status from ledger.driver_financial_periods where ${where}`) !== "open") {
    throw new Error(`The test copy has no open week ${WEEK} for this driver. Rebuild it: pnpm testcopy:reset`);
  }
  const now = -balance(driver);
  if (Math.sign(now) === Math.sign(owed) && Math.abs(now) > 130) return;
  sql(`update ledger.driver_financial_periods p set cash_collected=x.held + p.cash_returned, cash_still_held=x.held, cash_still_held_minor=(x.held*100)::bigint,
    settlement_amount=${-owed}, settlement_amount_minor=${Math.round(-owed * 100)}, metadata=p.metadata || '{"cashAppliedToShare":0}'
    from (select id, payout_net - settlement_paid + ${owed} as held from ledger.driver_financial_periods where ${where}) x where p.id=x.id`);
}
export const today = new Date(Date.now() - 5 * 36e5).toISOString().slice(0, 10);

let serverEnv = "";
export function runtime(name: string) {
  serverEnv ||= execFileSync("docker", ["inspect", TESTCOPY_DB_CONTAINER.replace("supabase_db_", "supabase_edge_runtime_"), "--format", "{{range .Config.Env}}{{println .}}{{end}}"], { encoding: "utf8" });
  return (serverEnv.split("\n").find((l) => l.startsWith(`${name}=`)) || "").slice(name.length + 1).trim();
}
export async function signIn(key: string, email: string) {
  const password = JSON.parse(readFileSync(TESTCOPY_LOGINS, "utf8")).accounts[key].password;
  const r = await fetch(`${TESTCOPY_API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: runtime("SUPABASE_ANON_KEY"), "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
  return (await r.json()).access_token as string;
}
export function caller(token: string) {
  return async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`${TESTCOPY_API}/functions/v1${path}`, {
      method,
      headers: { apikey: runtime("SUPABASE_ANON_KEY"), Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    let j: any = {};
    try { j = JSON.parse(text); } catch { j = { raw: text.slice(0, 300) }; }
    if (!r.ok) console.log(method, path, r.status, text.slice(0, 300));
    return { status: r.status, j };
  };
}
/** The link an upload answers with, signed the way the server signs it. */
export function receiptLink(key = `fleet-docs/${ORG}/driver-docs/${randomUUID()}.jpg`) {
  const e = Math.floor(Date.now() / 1000) + 3600;
  const s = createHmac("sha256", runtime("FILE_LINK_SECRET")).update(`file-link|private|${key}|${e}`).digest("hex");
  return `${TESTCOPY_API}/functions/v1/file-link?b=private&k=${encodeURIComponent(key)}&e=${e}&s=${s}`;
}
/** A message from a driver, as the server saves it. `amount` null = another amount, on the receipt. */
export function notice(driver: string, amount: number | null, owed: number, receipt = amount == null) {
  return sql(`insert into fleet.driver_payment_notices (organization_id, driver_id, weeks, amount_minor, sent_on, reference_code, receipt_key, client_key)
    values (${q(ORG)}, ${q(driver)}, ${q(JSON.stringify([{ week: WEEK, owedMinor: Math.round(owed * 100) }]))}::jsonb, ${amount == null ? "null" : Math.round(amount * 100)}, ${q(today)}, 'TEST47',
    ${receipt ? q(`fleet-docs/${ORG}/driver-docs/check.jpg`) : "null"}, ${q(randomUUID())}) returning id`);
}
export const noticeStatus = (id: string) => sql(`select status from fleet.driver_payment_notices where id=${q(id)}`);
/** Takes back every payment these drivers got since `since`, and forgets their messages. */
export async function putBack(call: ReturnType<typeof caller>, drivers: string[], since: string) {
  const ids = drivers.map(q).join(",");
  const list = (query: string) => sql(query).split("\n").filter(Boolean);
  for (const id of list(`select id from fleet.driver_payments where organization_id=${q(ORG)} and driver_id in (${ids}) and status='posted' and created_at > ${q(since)}`)) await call("POST", `/fleet-pay/driver-payments/${id}/reverse`, { reason: "check clean-up" });
  sql(`delete from fleet.driver_payment_notices where organization_id=${q(ORG)} and driver_id in (${ids})`);
  for (const id of list(`select id from ledger.settlement_movements m where organization_id=${q(ORG)} and driver_id in (${ids}) and period_anchor=${q(WEEK)} and kind in ('collect','pay') and status in ('posted','pending','cleared','verified') and reverses_movement_id is null and created_at > ${q(since)} and not exists (select 1 from ledger.settlement_movements x where x.reverses_movement_id=m.id)`)) {
    await call("POST", "/fleet-pay/settlements/reverse", { movementId: id, reason: "check clean-up", idempotencyKey: randomUUID() });
  }
}
export async function statementLine(call: ReturnType<typeof caller>, accountId: string, amount: number, words: string) {
  const description = `${words} ${randomUUID().replace(/[^a-f]/g, "").slice(0, 7)}`.toUpperCase();
  const r = await call("POST", "/fleet-ops/bank-cards/statements", {
    accountId, fileName: "check.csv", fileSha256: createHash("sha256").update(randomUUID()).digest("hex"), format: "csv", lines: [{ postedOn: today, amount, description }],
  });
  expect(r.status, JSON.stringify(r.j)).toBe(200);
  return { id: sql(`select id from fleet.statement_lines where account_id=${q(accountId)} and description=${q(description)}`), description };
}
const SHOTS = process.env.SHOTS_DIR;
export async function look(page: Page, what: string) {
  await page.waitForTimeout(500);
  if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${what}-${test.info().project.name}.png` }); }
  await expectNoCrash(page);
  await expectGoodLook(page, test.info(), what);
}
export const dialog = (page: Page) => page.locator('[role="dialog"]:visible').last();
export const button = (page: Page, name: string | RegExp) => dialog(page).getByRole("button", { name, exact: typeof name === "string" });
