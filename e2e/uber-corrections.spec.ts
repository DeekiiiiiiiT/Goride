import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { caller, D, ORG, q, signIn, sql } from "./driverPayCheckHelpers";
import { TESTCOPY_LOGINS, testcopyUrl } from "./testcopySlot";

/**
 * Uber corrections to older trips on the TEST COPY (fake people): uploaded through the real Import page, then
 * read back from the pay week, the week's statement, the earnings page's figures and the company totals.
 * One driver, two open weeks and one closed week; every id is new, so it can run again.
 */
const DRIVER = D("102");
const UBER_ID = "a7e5ab00-0000-4000-8000-000000000002";
const OPEN = "2026-12-21", OPEN_END = "2026-12-27", CLOSED = "2026-12-14";
const own = randomUUID(), older = randomUUID(), tipped = randomUUID();
const ownTx = randomUUID(), minusTx = randomUUID(), tipTx = randomUUID(), cashTx = randomUUID();

const csv = (rows: Record<string, string>[]) => {
  const heads = Object.keys(rows[0]);
  return [heads, ...rows.map((r) => heads.map((h) => r[h] ?? ""))].map((l) => l.map((v) => `"${v}"`).join(",")).join("\n");
};
const tripRow = (id: string, day: string) => ({
  "Trip UUID": id, "Driver UUID": UBER_ID, "Driver first name": "Keisha", "Driver surname": "Brown",
  "Trip request time": `${day} 10:00:00`, "Trip drop off time": `${day} 10:30:00`,
  "Pickup address": "Half Way Tree", "Drop off address": "New Kingston", "Trip distance": "12.5", "Trip status": "completed",
});
const payRow = (tx: string, trip: string, description: string, earned: string, day: string, part: "fare" | "tip" | "cash" = "fare") => ({
  "transaction UUID": tx, "Driver UUID": UBER_ID, "Driver first name": "Keisha", "Driver surname": "Brown", "Trip UUID": trip,
  Description: description, "vs reporting": `${day} 12:00:00.000 -0500 EST`,
  "Paid to you": earned, "Paid to you : Your earnings": part === "cash" ? "0.00" : earned,
  "Paid to you:Your earnings:Fare:Fare": part === "fare" ? earned : "",
  "Paid to you:Your earnings:Tip": part === "tip" ? earned : "",
  "Paid to you : Trip balance : Payouts : Cash Collected": part === "cash" ? earned : "",
});

const period = (week: string) =>
  JSON.parse(sql(`select json_build_object('gross', earnings_gross, 'share', driver_share, 'fleet', fleet_share, 'tips', tips_paid_to_driver, 'withheld', tips_withheld, 'status', status)
    from ledger.driver_financial_periods where organization_id=${q(ORG)} and driver_id=${q(DRIVER)} and period_anchor=${q(week)}`));
const ledgerRow = (tx: string) => {
  const raw = sql(`select json_build_object('type', entry_type, 'day', (effective_at at time zone 'America/Jamaica')::date, 'minor', amount_minor, 'meta', metadata)
    from ledger.entries where organization_id=${q(ORG)} and idempotency_key = ${q(`kv_ledger_event:payment_line:uber_tx:${tx}`)}`);
  return raw ? JSON.parse(raw) : null;
};
const company = () =>
  Number(sql(`select sum((p->>'fareGross')::numeric + (p->>'tips')::numeric)
    from jsonb_array_elements(ledger.business_finance_totals(${q(ORG)}, ${q(OPEN)}, ${q(OPEN_END)}, null, null)->'platforms') p`));

async function upload(page: Page, trips: Record<string, string>[], pays: Record<string, string>[]) {
  // The reading of the files is done by the page; the AI only writes notes, so it is answered here.
  await page.route("**/analyze-fleet", (r) => r.fulfill({ json: { success: true, data: { insights: { alerts: [], trends: [], recommendations: [] } } } }));
  await page.goto("/imports");
  await page.getByText("Platform Imports").first().click();
  await page.getByText("Upload Uber Trip Activity and Payment Orders").first().click();
  await page.locator('input[type="file"]').first().setInputFiles([
    { name: "20261221-20261227-trip_activity.csv", mimeType: "text/csv", buffer: Buffer.from(csv(trips)) },
    { name: "20261221-20261227-payments_order.csv", mimeType: "text/csv", buffer: Buffer.from(csv(pays)) },
  ]);
  await page.getByRole("button", { name: /Analyze Fleet with AI/ }).click();
  await page.getByRole("button", { name: /Confirm Import|Force Import/ }).click();
  await expect(page.getByText("Fleet Sync Complete!")).toBeVisible({ timeout: 60_000 });
}

test.describe.configure({ mode: "serial" });
let page: Page;
let call: ReturnType<typeof caller>;
let before: { open: ReturnType<typeof period>; closed: ReturnType<typeof period>; company: number; card: number; history: number };

const card = async () => {
  const { j } = await call("GET", `/fleet-core/make-server-37f42386/ledger/statement-summary?platform=Uber&startDate=${OPEN}&endDate=${OPEN_END}&driverId=${DRIVER}`);
  return j.summaries[0];
};
const history = async () => {
  const { j } = await call("GET", `/fleet-core/make-server-37f42386/ledger/driver-earnings-history?driverId=${DRIVER}&periodType=weekly&startDate=${OPEN}&endDate=${OPEN_END}`);
  return Number(j.data?.[0]?.grossRevenue ?? j.periods?.[0]?.grossRevenue);
};

test.beforeAll(async ({ browser }) => {
  call = caller(await signIn("fleetOwner", "testfleet-owner@local.test"));
  before = { open: period(OPEN), closed: period(CLOSED), company: company(), card: Number((await card())?.periodAdjustments || 0), history: await history() };
  expect(before.open.status).toBe("open");
  expect(before.closed.status).toBe("closed");
  page = await browser.newPage({ baseURL: testcopyUrl("fleet") });
  await page.goto("/");
  await page.getByLabel(/email/i).first().fill("testfleet-owner@local.test");
  await page.getByLabel(/^password/i).first().fill(JSON.parse(readFileSync(TESTCOPY_LOGINS, "utf8")).accounts.fleetOwner.password);
  await page.getByRole("button", { name: /^(Sign in|Log in)/i }).first().click();
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeHidden({ timeout: 40_000 });
});
test.afterAll(() => page?.close());

const trips = [tripRow(own, "2026-12-22")];
const pays = [
  payRow(ownTx, own, "trip completed order", "2000.00", "2026-12-22"),
  payRow(minusTx, older, "trip fare adjust order", "-1303.86", "2026-12-23"),
  payRow(tipTx, tipped, "trip fare adjust order", "80.00", "2026-12-16", "tip"),
  payRow(cashTx, older, "trip fare adjust order", "-300.00", "2026-12-23", "cash"),
];

test("1. the corrections are booked once each, never as trips", async () => {
  await upload(page, trips, pays);
  await expect.poll(() => ledgerRow(tipTx)?.type).toBe("prior_period_adjustment");
  expect(ledgerRow(minusTx)).toMatchObject({ type: "prior_period_adjustment", day: "2026-12-23", meta: { direction: "outflow", uberCorrection: true, correctionKind: "fare" } });
  expect(ledgerRow(tipTx)).toMatchObject({ day: OPEN, meta: { direction: "inflow", correctionKind: "tip", carriedFromWeek: CLOSED } });
  expect(ledgerRow(cashTx).type).toBe("payment_line");
  expect(ledgerRow(ownTx).type).toBe("payment_line");
  expect(sql(`select count(*) from fleet.trips where id in (${q(older)}, ${q(tipped)}) or legacy_kv_id in (${q(older)}, ${q(tipped)})`)).toBe("0");
});

test("2. driver pay: the open week takes them, the closed week does not move", async () => {
  await expect.poll(() => period(OPEN).gross - before.open.gross).toBeCloseTo(2000 - 1303.86 + (period(OPEN).tips > before.open.tips ? 80 : 0), 2);
  const now = period(OPEN);
  expect(now.share + now.fleet + now.tips).toBeCloseTo(now.gross, 1);
  expect(period(CLOSED)).toEqual(before.closed);
});

test("3. the statement, the earnings page and the company totals agree", async () => {
  const c = await card();
  expect(Number(c.periodAdjustments) - before.card).toBeCloseTo(-1303.86 + 80, 2);
  expect(c.carriedFromWeeks).toContain(CLOSED);
  expect(await history() - before.history).toBeCloseTo(2000 - 1303.86, 2);
  expect(company() - before.company).toBeCloseTo(2000 - 1303.86 + 80, 2);
});

test("4. the same files again change nothing", async () => {
  const pay = period(OPEN), total = company();
  await upload(page, trips, pays);
  await page.waitForTimeout(3000);
  expect(period(OPEN)).toEqual(pay);
  expect(company()).toBeCloseTo(total, 2);
});

test("5. a later file with the older trip and its correction together counts the correction once", async () => {
  const pay = period(OPEN), total = company();
  await upload(page, [...trips, tripRow(older, "2026-12-24")], [
    ...pays, payRow(randomUUID(), older, "trip completed order", "5000.00", "2026-12-24"),
  ]);
  await expect.poll(() => period(OPEN).gross - pay.gross).toBeCloseTo(5000, 2);
  expect(company() - total).toBeCloseTo(5000, 2);
});
