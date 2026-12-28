import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { expectGoodLook, expectNoCrash, isPhone } from "./fleetBfCheckHelpers";
import { onlyThatWeek } from "./driverPayCheckHelpers";
import { openWeek } from "./fleetWeekReconCheckHelpers";
import { chooseLane, openSettlements, phoneMenu } from "./fleetSettlementsCheckHelpers";
import { TESTCOPY_API, TESTCOPY_DB_CONTAINER, TESTCOPY_LOGINS } from "./testcopySlot";

/**
 * docs/plans/driver-bank-payments.md, slice 1 screens (F3 to F8, F10, F11, F13, F15) on the TEST COPY.
 * Real saves; every one is undone at the end. Run: pnpm check:driver-bank
 */
const ORG = "a7e50000-0000-4000-8000-000000000001";
const WEEK = "2026-12-14";
const WEEK_WORDS = "Mon 14 – Sun 20 Dec";
const D = (n: string) => `a7e50001-0000-4000-8000-000000000${n}`;
/** Each screen size has its own drivers, so sizes never meet each other's money. */
type Owed = { id: string; name: string; owed: number; paid: { id: string; name: string; amount: number } | null };
const PEOPLE: Record<string, Owed> = {
  phone: { id: D("102"), name: "Keisha Brown", owed: 0, paid: { id: D("107"), name: "Marlon Clarke", amount: 0 } },
  tablet: { id: D("103"), name: "Devon Williams", owed: 0, paid: null },
  desktop: { id: D("105"), name: "Omar Thompson", owed: 0, paid: { id: D("104"), name: "Tanya Reid", amount: 0 } },
};
const me = () => PEOPLE[test.info().project.name];
const q = (v: string) => `'${v.replace(/'/g, "''")}'`;
const sql = (query: string) =>
  execFileSync("docker", ["exec", "-i", TESTCOPY_DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-At"], {
    input: query, encoding: "utf8", timeout: 60_000,
  }).trim();
const jd = (n: number) => `J$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const balance = (driver: string) =>
  Number(sql(`select settlement_amount from ledger.driver_financial_periods where organization_id=${q(ORG)} and driver_id=${q(driver)} and period_anchor=${q(WEEK)}`));
const today = new Date(Date.now() - 5 * 36e5).toISOString().slice(0, 10);

let token = "";
let anon = "";
let accountId = "";
let run = "";
let undoWeeks = "";
const started = new Date().toISOString();

async function call(method: string, path: string, body?: unknown) {
  const r = await fetch(`${TESTCOPY_API}/functions/v1${path}`, {
    method,
    headers: { apikey: anon, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let j: any = {};
  try { j = JSON.parse(text); } catch { j = { raw: text.slice(0, 300) }; }
  if (!r.ok) console.log(test.info().project.name, method, path, r.status, text.slice(0, 300));
  return { status: r.status, j };
}
/** One line on this size's own bank account. */
async function line(amount: number, words: string) {
  const description = `${words} ${run}${randomUUID().slice(0, 8).replace(/[0-9]/g, (d) => "ghijklmnop"[Number(d)])}`.toUpperCase();
  const r = await call("POST", "/fleet-ops/bank-cards/statements", {
    accountId, fileName: "check.csv", fileSha256: createHash("sha256").update(randomUUID()).digest("hex"), format: "csv",
    lines: [{ postedOn: today, amount, description }],
  });
  expect(r.status, JSON.stringify(r.j)).toBe(200);
  const id = sql(`select id from fleet.statement_lines where account_id=${q(accountId)} and description=${q(description)}`);
  return { id, description };
}
const status = (id: string) => sql(`select status||'|'||coalesce(link_type,'') from fleet.statement_lines where id=${q(id)}`);
const collect = (amount: number) =>
  call("POST", "/fleet-pay/settlements/collect", { driverId: me().id, weekAnchor: WEEK, amount, method: "Bank Transfer", reference: "R1", idempotencyKey: randomUUID() });
/** Takes back everything this size saved, so the next test starts from the same week. */
async function putBack() {
  const p = me();
  const ids = [p.id, p.paid?.id].filter(Boolean).map((x) => q(x as string)).join(",");
  const pays = sql(`select id from fleet.driver_payments where organization_id=${q(ORG)} and driver_id in (${ids}) and status='posted' and created_at > ${q(started)}`).split("\n").filter(Boolean);
  for (const id of pays) await call("POST", `/fleet-pay/driver-payments/${id}/reverse`, { reason: "check clean-up" });
  const moves = sql(`select id from ledger.settlement_movements m where organization_id=${q(ORG)} and driver_id in (${ids}) and period_anchor=${q(WEEK)} and kind in ('collect','pay') and status in ('posted','pending','cleared','verified') and reverses_movement_id is null and created_at > ${q(started)} and not exists (select 1 from ledger.settlement_movements x where x.reverses_movement_id=m.id)`).split("\n").filter(Boolean);
  for (const id of moves) await call("POST", "/fleet-pay/settlements/reverse", { movementId: id, reason: "check clean-up", idempotencyKey: randomUUID() });
  sql(`update fleet.statement_lines set status='not_business', ignore_reason='check', suggestion=null where account_id=${q(accountId)} and status in ('to_review','suggested') and link_id is null`);
}
const SHOTS = process.env.SHOTS_DIR;
async function look(page: Page, what: string) {
  await page.waitForTimeout(500);
  if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${what}-${test.info().project.name}.png` }); }
  await expectNoCrash(page);
  await expectGoodLook(page, test.info(), what);
}
const dialog = (page: Page) => page.locator('[role="dialog"]:visible').last();
const button = (page: Page, name: string | RegExp) => dialog(page).getByRole("button", { name, exact: typeof name === "string" });

async function openBank(page: Page, search = "") {
  await page.goto("/bank-cards");
  if (search) {
    if (isPhone(page)) await page.getByRole("button", { name: "Search payments" }).first().click();
    const box = isPhone(page) ? page.getByRole("searchbox").or(page.getByPlaceholder("Search payments")).or(page.getByRole("textbox")).first() : page.locator("#bc-search");
    await box.fill(search);
    await page.waitForTimeout(900);
  }
}
async function openLine(page: Page, description: string) {
  const mark = description.split(" ").pop() as string;
  await openBank(page, mark);
  const re = new RegExp(mark, "i");
  if (isPhone(page)) await page.getByRole("button", { name: new RegExp(`Open .*${mark}`, "i") }).first().click();
  else await page.locator("li").filter({ hasText: re }).getByRole("button").last().click();
  await expect(page.locator("#bc-line-title")).toContainText(re);
}

test.describe.configure({ mode: "default" });
test.beforeAll(async () => {
  // What each one owes comes from the copy itself: the week calculator may have run since the seed.
  const p = me();
  undoWeeks = onlyThatWeek([p.id, p.paid?.id].filter(Boolean) as string[]);
  p.owed = -balance(p.id);
  if (p.paid) p.paid.amount = balance(p.paid.id);
  expect(p.owed, "this driver owes money").toBeGreaterThan(130);
  const env = execFileSync("docker", ["inspect", TESTCOPY_DB_CONTAINER.replace("supabase_db_", "supabase_edge_runtime_"), "--format", "{{range .Config.Env}}{{println .}}{{end}}"], { encoding: "utf8" });
  anon = (env.split("\n").find((l) => l.startsWith("SUPABASE_ANON_KEY=")) || "").slice(18).trim();
  const password = JSON.parse(readFileSync(TESTCOPY_LOGINS, "utf8")).accounts.fleetOwner.password;
  const r = await fetch(`${TESTCOPY_API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: anon, "Content-Type": "application/json" }, body: JSON.stringify({ email: "testfleet-owner@local.test", password }) });
  token = (await r.json()).access_token;
  run = randomUUID().replace(/[^a-f]/g, "").slice(0, 4);
  accountId = (await call("POST", "/fleet-ops/bank-cards/accounts", { kind: "bank", bankName: "Test Bank", nickname: `Screens ${test.info().project.name}`, last4: "4821" })).j.id;
});
test.afterEach(async () => {
  await putBack();
  const p = me();
  await expect.poll(() => balance(p.id), { message: "the week is back as it was", timeout: 30_000 }).toBeCloseTo(-p.owed, 2);
  if (p.paid) await expect.poll(() => balance(p.paid.id), { timeout: 30_000 }).toBeCloseTo(p.paid.amount, 2);
});
test.afterAll(async () => {
  if (undoWeeks) sql(undoWeeks);
  if (accountId) await call("PATCH", `/fleet-ops/bank-cards/accounts/${accountId}`, { isActive: false });
});

test("F3 F7 a named transfer: suggested with the week, confirmed, opened again, unlinked", async ({ page }) => {
  const p = me();
  const l = await line(p.owed + 100.11, `TRF ${p.name}`);
  await openBank(page, l.description.split(" ").pop());
  await expect(page.getByText(`Payment from ${p.name}`).first()).toBeVisible();
  await openLine(page, l.description);
  const card = page.getByTestId("bc-driver-choice");
  await expect(card).toContainText(`Payment from ${p.name}`);
  await expect(card).toContainText(WEEK_WORDS);
  await expect(card).toContainText("Paid off");
  await expect(card.getByTestId("bc-kept")).toContainText("J$100.11");
  await expect(card).toContainText(jd(p.owed + 100.11));
  await look(page, "f3-log");
  await button(page, "Confirm").click();
  await expect(page.getByText("Logged and linked").first()).toBeVisible();
  await expect.poll(() => balance(p.id), { timeout: 30_000 }).toBeCloseTo(0, 2);
  expect(status(l.id)).toBe("linked|driver_transfer");

  await openLine(page, l.description);
  const done = page.getByTestId("bank-line-driver");
  await expect(dialog(page)).toContainText("Driver payment");
  await expect(done).toContainText(p.name);
  await expect(done).toContainText(jd(p.owed));
  await expect(done.getByTestId("bc-kept")).toContainText("J$100.11");
  await expect(dialog(page)).toContainText("The logged payment stays; reverse it in Driver Settlements if it was wrong.");
  await look(page, "f7-settled");
  await button(page, "Unlink").click();
  await expect(page.getByText("Moved back to To review").first()).toBeVisible();
  expect(status(l.id)).toMatch(/^(to_review|suggested)\|$/);
  await expect.poll(() => balance(p.id), { message: "the logged payment stays", timeout: 30_000 }).toBeCloseTo(0, 2);
});

test("F7 Open week goes to the week's driver step", async ({ page }) => {
  const p = me();
  const l = await line(40.25, `TRF ${p.name}`);
  await openLine(page, l.description);
  await expect(page.getByTestId("bc-driver-choice")).toContainText("left");
  await button(page, "Confirm").click();
  await expect(page.getByText("Logged and linked").first()).toBeVisible();
  await expect.poll(() => balance(p.id), { timeout: 30_000 }).toBeCloseTo(-(p.owed - 40.25), 2);
  await openLine(page, l.description);
  await dialog(page).getByRole("button", { name: /^Open week/ }).click();
  await expect(page).toHaveURL(new RegExp(`week-reconciliation.*${WEEK}`));
});

test("F5 Change weeks: too much, too little, then right; Cancel saves nothing", async ({ page }) => {
  const p = me();
  const l = await line(200, `TRF ${p.name}`);
  await openLine(page, l.description);
  await button(page, "Change weeks").click();
  const box = page.locator(`#bc-dp-w-${WEEK}`);
  await expect(box).toHaveValue("200.00");
  await expect(page.locator("#bc-dp-driver")).toHaveValue(p.id);
  await look(page, "f5-change-weeks");
  await box.fill("150");
  await expect(page.locator("#bc-dp-left")).toContainText("J$50.00 is not on a week yet.");
  await expect(button(page, "Log it and link")).toBeDisabled();
  await box.fill(String(p.owed + 1));
  await expect(page.locator("#bc-dp-left")).toContainText("Put that or less");
  await box.fill("12.345");
  await expect(page.locator("#bc-dp-left")).toContainText("Type each amount");
  await expect(button(page, "Log it and link")).toBeDisabled();
  await box.fill("200");
  await expect(button(page, "Log it and link")).toBeEnabled();
  await button(page, "Cancel").click();
  await expect.poll(() => balance(p.id), { timeout: 30_000 }).toBeCloseTo(-p.owed, 2);
  expect(status(l.id)).toBe("suggested|");
  await button(page, "Not this one").click();
  await expect(page.getByText("Moved to To review").first()).toBeVisible();
  await expect(button(page, "A driver paid me")).toBeVisible();
});

test("F4 F5 no name on the line: pick the driver, log it and link", async ({ page }) => {
  const p = me();
  const l = await line(77.31, "CREDIT");
  await openLine(page, l.description);
  await button(page, "A driver paid me").click();
  await expect(page.locator("#bc-dp-driver")).toHaveValue("");
  await expect(page.locator("#bc-dp-left")).toContainText("Pick the driver.");
  await expect(button(page, "Log it and link")).toBeDisabled();
  await look(page, "f5-empty");
  await page.locator("#bc-dp-driver").selectOption(p.id);
  await expect(page.locator(`#bc-dp-w-${WEEK}`)).toHaveValue("77.31");
  await button(page, "Log it and link").click();
  await expect(page.getByText(`Logged and linked: ${p.name}`).first()).toBeVisible();
  await expect.poll(() => balance(p.id), { timeout: 30_000 }).toBeCloseTo(-(p.owed - 77.31), 2);
  expect(status(l.id)).toBe("linked|driver_transfer");
});

test("F5 two logged payments make the amount: Link these, and Log it now is not offered", async ({ page }) => {
  const p = me();
  await collect(30.15);
  await collect(21.4);
  const l = await line(51.55, `TRF ${p.name}`);
  await openLine(page, l.description);
  await expect(page.getByTestId("bc-driver-choice")).toContainText("Already logged");
  await button(page, "Not this one").click();
  await button(page, "A driver paid me").click();
  await expect(page.getByTestId("bc-dp-logged")).toContainText(p.name);
  await page.locator("#bc-dp-driver").selectOption(p.id);
  await expect(page.getByTestId("bc-dp-already")).toBeVisible();
  await expect(button(page, "Log it and link")).toHaveCount(0);
  await look(page, "f5-logged");
  await page.getByTestId("bc-dp-logged").getByRole("listitem").filter({ hasText: p.name }).getByRole("button", { name: "Link these" }).click();
  await expect(page.getByText(`Linked to ${p.name}'s payment`).first()).toBeVisible();
  await expect.poll(() => balance(p.id), { message: "counted once", timeout: 30_000 }).toBeCloseTo(-(p.owed - 51.55), 2);
});

test("F5 F6 could not load: Try again works; the server's refusal is shown", async ({ page }) => {
  const p = me();
  const l = await line(33.33, "CREDIT");
  let fail = true;
  await page.route("**/driver-options", (r) => (fail ? r.fulfill({ status: 500, json: { error: "Down for a minute" } }) : r.continue()));
  await openLine(page, l.description);
  await button(page, "A driver paid me").click();
  await expect(button(page, "Try again")).toBeVisible();
  await look(page, "f5-failed");
  fail = false;
  await button(page, "Try again").click();
  await page.locator("#bc-dp-driver").selectOption(p.id);
  await page.route("**/driver-transfer", (r) => r.fulfill({ status: 409, json: { error: "What this driver owes just changed. Check it and try again.", code: "STALE_RESIDUAL" } }));
  await button(page, "Log it and link").click();
  await expect(dialog(page).getByRole("alert")).toContainText("just changed");
  await expect.poll(() => balance(p.id), { timeout: 30_000 }).toBeCloseTo(-p.owed, 2);
});

test("F4 F6 I paid a driver: nothing near, Open Driver Settlements", async ({ page }) => {
  // Bigger than any kept money or payout in the fake data, so nothing can be near it.
  const l = await line(-98761.07, "TRF OUT");
  await openLine(page, l.description);
  await look(page, "f4-money-out");
  await button(page, "I paid a driver").click();
  await expect(page.getByTestId("bc-payout-none")).toContainText("No payout is logged near");
  await look(page, "f6-none");
  await button(page, "Open Driver Settlements").click();
  await expect(page.getByTestId("driver-settlements-page")).toBeVisible();
});

test("F3 F6 a waiting payout: suggested, linked and cleared; a J$10 gap needs a reason", async ({ page }) => {
  const paid = me().paid;
  test.skip(!paid, "Only two fake drivers are owed money; phone and desktop use them.");
  if (!paid) return;
  test.skip(paid.amount < 100, "The week calculator left this driver owing money, so there is nothing to pay out.");
  const pay = async () => {
    const r = await call("POST", "/fleet-pay/settlements/pay", { driverId: paid.id, weekAnchor: WEEK, amount: paid.amount, method: "Bank Transfer", reference: "TRF 20418", expectedOutstanding: paid.amount, idempotencyKey: randomUUID() });
    expect(r.status, JSON.stringify(r.j)).toBe(200);
    return String(r.j.movement?.id);
  };
  const first = await pay();
  const l = await line(-paid.amount, `TRANSFER TO ${paid.name}`);
  await openLine(page, l.description);
  const card = page.getByTestId("bc-driver-choice");
  await expect(card).toContainText(`Payout to ${paid.name}`);
  await expect(card).toContainText("Waiting for the bank");
  await expect(dialog(page)).toContainText("Confirming also marks this payout cleared.");
  await look(page, "f3-payout");
  await button(page, "Link and mark cleared").click();
  await expect(page.getByText("Linked and marked cleared").first()).toBeVisible();
  expect(status(l.id)).toBe("linked|driver_payout");
  expect(sql(`select status from ledger.settlement_movements where id=${q(first)}`)).not.toBe("pending");
  await openLine(page, l.description);
  await expect(dialog(page)).toContainText("Driver payout");
  await putBack();

  await pay();
  const gap = await line(-(paid.amount - 10), "TRANSFER OUT");
  await openLine(page, gap.description);
  await button(page, "I paid a driver").click();
  const row = page.getByTestId("bc-payout-row").filter({ hasText: paid.name });
  await expect(row).toContainText("The bank shows J$10.00 less");
  await look(page, "f6-gap");
  await row.getByRole("button").click();
  await expect(button(page, "Link with this reason")).toBeDisabled();
  await dialog(page).getByRole("radio", { name: "Correction" }).click();
  await page.locator("#bc-diff-note").fill("Bank fee taken off");
  await look(page, "f6-reason");
  await button(page, "Link with this reason").click();
  await expect(page.getByText(`Linked to ${paid.name}'s payout and marked cleared`).first()).toBeVisible();
  expect(status(gap.id)).toBe("linked|driver_payout");
});

/** 25.50 stays on the week, 100.00 is kept. */
async function keepSome() {
  const p = me();
  const l = await line(125.5, `TRF ${p.name}`);
  const r = await call("POST", `/fleet-ops/bank-cards/lines/${l.id}/driver-transfer`, { driverId: p.id, weeks: [{ week: WEEK, amount: 25.5, owed: p.owed }], kept: 100 });
  expect(r.status, JSON.stringify(r.j)).toBe(200);
  return l;
}
async function openKept(page: Page) {
  await openSettlements(page);
  await chooseLane(page, "collect");
  if (isPhone(page)) await phoneMenu(page, /Kept for drivers/);
  return (isPhone(page) ? dialog(page) : page.getByTestId("kept-money")).getByTestId("kept-row").filter({ hasText: me().name });
}

test("F13 money kept: given back in cash needs a reason; the rest is used on the week", async ({ page }) => {
  const p = me();
  await keepSome();
  let row = await openKept(page);
  await expect(row).toContainText("J$100.00");
  await look(page, "f13-kept");
  await row.getByRole("button", { name: "Given back in cash" }).click();
  await expect(button(page, "Save")).toBeDisabled();
  await page.locator("#kept-amount").fill("500");
  await page.locator("#kept-reason").fill("Asked for it");
  await expect(button(page, "Save")).toBeDisabled();
  await page.locator("#kept-amount").fill("40");
  await look(page, "f13-give-back");
  await button(page, "Save").click();
  await expect(page.getByText(`J$40.00 given back to ${p.name}`).first()).toBeVisible();
  row = await openKept(page);
  await expect(row).toContainText("J$60.00");
  await row.getByRole("button", { name: "Use it" }).click();
  await look(page, "f13-use");
  await button(page, "Use J$60.00").click();
  await expect(page.getByText(`J$60.00 put on ${p.name}'s week`).first()).toBeVisible();
  await expect.poll(() => balance(p.id), { timeout: 30_000 }).toBeCloseTo(-(p.owed - 85.5), 2);
});

test("F13 undoing one week of a transfer asks for the whole transfer", async ({ page }) => {
  const p = me();
  const l = await keepSome();
  await openSettlements(page);
  await chooseLane(page, "collect");
  if (isPhone(page)) await page.getByRole("tab", { name: /Cash logged|Logged/ }).or(page.getByRole("button", { name: /Cash logged|^Logged/ })).first().click();
  else await page.getByRole("tab", { name: /Cash logged/ }).or(page.getByRole("button", { name: /Cash logged/ })).first().click();
  await page.waitForTimeout(1200);
  const openUndo = async () => {
    if (isPhone(page)) {
      await page.getByRole("button", { name: `More actions for ${p.name}, J$25.50` }).filter({ visible: true }).first().click();
      await page.waitForTimeout(500);
      return page.getByRole("button", { name: /^Undo/ }).filter({ visible: true }).last();
    }
    await page.locator("tr").filter({ hasText: "Dec 14 – Dec 20, 2026" }).filter({ visible: true }).first().click();
    await page.waitForTimeout(700);
    return page.locator("tr").filter({ hasText: p.name }).filter({ hasText: "J$25.50" }).getByRole("button", { name: /^Undo/ }).first();
  };
  await (await openUndo()).click();
  await page.locator("#reverse-reason").fill("Wrong driver");
  await button(page, "Undo cash receipt").click();
  await expect(dialog(page)).toContainText("Undo the whole transfer");
  await expect(dialog(page)).toContainText("Kept for the next week");
  await expect(dialog(page)).toContainText("J$125.50");
  await look(page, "f13-undo-whole");
  await button(page, "Undo whole transfer").click();
  await expect(page.getByText("Whole transfer reversed").first()).toBeVisible();
  await expect.poll(() => balance(p.id), { timeout: 30_000 }).toBeCloseTo(-p.owed, 2);
  expect(status(l.id)).toMatch(/^(to_review|suggested)\|$/);
});

test("F11 week step 7 offers the money already received", async ({ page }) => {
  const p = me();
  await keepSome();
  const set = (s: string, f: boolean) => sql(`update ledger.driver_financial_periods set settlement_status='${s}', fuel_finalized=${f} where organization_id=${q(ORG)} and driver_id=${q(p.id)} and period_anchor=${q(WEEK)}`);
  const was = sql(`select settlement_status||'|'||fuel_finalized from ledger.driver_financial_periods where organization_id=${q(ORG)} and driver_id=${q(p.id)} and period_anchor=${q(WEEK)}`).split("|");
  set("driver_owes", true);
  try {
    // The fake week's earlier steps are not finished: show step 7 as open. The rest is the real answer.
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
    const row = page.locator(isPhone(page) ? "li" : "tr").filter({ hasText: p.name }).filter({ visible: true }).first();
    const use = row.getByRole("button", { name: "Use J$100.00 already received" });
    await use.scrollIntoViewIfNeeded();
    await look(page, "f11-use");
    await use.click();
    await button(page, "Use J$100.00").click();
    // The three sizes save in the same week at once: the server lets one through at a time, Try again is the way on.
    const again = button(page, "Try again");
    const saved = page.getByText(`J$100.00 put on ${p.name}'s week`).first();
    for (let i = 0; i < 4; i++) {
      await expect(saved.or(again).first()).toBeVisible();
      if (await saved.isVisible()) break;
      await page.waitForTimeout(2500);
      await again.click();
      await page.waitForTimeout(800);
    }
    await expect(page.getByText(`J$100.00 put on ${p.name}'s week`).first()).toBeVisible();
    await expect(use).toHaveCount(0);
    await expect.poll(() => balance(p.id), { timeout: 30_000 }).toBeCloseTo(-(p.owed - 125.5), 2);
  } finally {
    set(was[0], was[1] === "true" || was[1] === "t");
  }
});

test("F8 Accept all and Accept picked leave driver payments to be opened one by one", async ({ page }) => {
  const p = me();
  const l = await line(19.19, `TRF ${p.name}`);
  await openBank(page, l.description.split(" ").pop());
  await expect(page.getByText(`Payment from ${p.name}`).first()).toBeVisible();
  let all = page.getByRole("button", { name: /^Accept all/ }).filter({ visible: true }).first();
  if (!(await all.count())) {
    await page.getByRole("button", { name: /^More/ }).filter({ visible: true }).first().click();
    all = page.getByRole("button", { name: /^Accept all/ }).filter({ visible: true }).first();
  }
  await all.click();
  await expect(dialog(page)).toContainText("Open these one by one: they log a driver payment");
  await look(page, "f8-accept-all");
  await expect.poll(() => balance(p.id), { timeout: 30_000 }).toBeCloseTo(-p.owed, 2);
  const r = await call("POST", "/fleet-ops/bank-cards/lines/accept-suggested", { ids: [l.id] });
  expect(r.j.failed?.length, JSON.stringify([r.status, r.j])).toBe(1);
});

test("F10 the upload result counts driver payments", async ({ page }, ti) => {
  const p = me();
  const csv = ti.outputPath("statement.csv");
  writeFileSync(csv, `Date,Description,Amount\n${today},TRF ${p.name.toUpperCase()} ${run}UP,22.22\n${today},CREDIT ${run}UQ,1.07\n`);
  await openBank(page);
  await page.getByRole("button", { name: /Upload statement|^Upload$/ }).filter({ visible: true }).first().click();
  await dialog(page).getByText(`Screens ${ti.project.name}`).first().click();
  await dialog(page).locator('input[type="file"]').setInputFiles(csv);
  for (let i = 0; i < 4 && !(await dialog(page).getByText("What Roam found").count()); i++) {
    const next = dialog(page).getByRole("button", { name: /^(Next|Continue|Check|Check statement|Use this|Looks right)/ }).filter({ visible: true }).first();
    if ((await next.count()) && (await next.isEnabled())) await next.click();
    await page.waitForTimeout(2500);
  }
  await expect(dialog(page)).toContainText("Driver payments");
  await expect(dialog(page)).toContainText("0 linked, 1 to confirm");
  await look(page, "f10-upload");
});

test("F15 the driver's bank account: on file, none, and could not load", async ({ page }) => {
  const p = me();
  const open = async () => {
    await page.goto(`/drivers/${p.id}/profile`);
    await page.getByRole("tab", { name: "Personal information" }).filter({ visible: true }).first().click();
    if (isPhone(page)) await page.getByRole("button", { name: /Bank account/ }).filter({ visible: true }).first().click();
  };
  sql(`insert into fleet.driver_bank_accounts (organization_id, driver_id, account_name, bank_name, branch, account_number, account_type, details_changed_at) values (${q(ORG)}, ${q(p.id)}, ${q(p.name)}, 'Test Bank', 'Half Way Tree', '0099887766', 'savings', '2026-12-20T12:00:00Z') on conflict (organization_id, driver_id) do nothing`);
  try {
    await open();
    await expect(page.getByTestId("profile-bank").filter({ visible: true })).toContainText("0099887766");
    await expect(page.getByText("Changed on Sun 20 Dec 2026").filter({ visible: true }).first()).toBeVisible();
    await page.getByTestId("profile-bank").filter({ visible: true }).scrollIntoViewIfNeeded();
    await look(page, "f15-bank");
  } finally {
    sql(`delete from fleet.driver_bank_accounts where organization_id=${q(ORG)} and driver_id=${q(p.id)}`);
  }
  await open();
  await expect(page.getByTestId("profile-bank-none").filter({ visible: true })).toBeVisible();
  await page.route("**/bank-account", (r) => r.fulfill({ status: 500, json: { error: "x" } }));
  await open();
  await expect(page.getByRole("button", { name: "Try again" }).filter({ visible: true }).first()).toBeVisible({ timeout: 40_000 });
});
