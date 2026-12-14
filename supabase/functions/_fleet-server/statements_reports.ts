/**
 * Financial statements — Balance Sheet, Cash Flow, Projection and the PDF/CSV export
 * (docs/financial-statements-plan.md build steps 3–6).
 *
 * Bank numbers come from the statements the owner uploads in Bank & Cards (one company, a
 * bounded date window, named columns only). Profit comes from the same database answer the
 * Profit & Loss uses, so every statement agrees with the Overview.
 */
import type { Context, Hono } from "npm:hono@4.3.11";
import { getServiceClient } from "./service_client.ts";
import { getOrgId } from "./org_scope.ts";
import { requireAnyPermission, requireAuth } from "./rbac_middleware.ts";
import { OPS_HTTP_PREFIX } from "./ops_http_prefix.ts";
import { loadBusinessSlice, orgName } from "./reports_routes.ts";
import { buildOwedToOwner } from "./fuel_owed_to_owner.ts";
import { C, Doc, money } from "./reports_render.ts";
import { buildProfitLossReport, loadSetup, periodFromQuery, toInput } from "./statements_routes.ts";
import { dayLabel, jamaicaDay, periodTitle, rangeLabel, YMD_RE, type ReportPeriod } from "../../../packages/finance-core/src/reportPeriods.ts";
import { buildProfitLoss } from "../../../packages/finance-core/src/statements/profitLoss.ts";
import { buildOwnerMoneyElsewhere, buildSetupView, type OwnerMoneyElsewhere } from "../../../packages/finance-core/src/statements/setup.ts";
import {
  buildCashFlow,
  keptCashOn,
  SORTED_BANK_STATUSES,
  type BankLineLike,
  type BankStatementLike,
  type CashFlowStatement,
} from "../../../packages/finance-core/src/statements/cashFlow.ts";
import { buildBalanceSheet, cardBalanceOnDay, type BalanceSheet } from "../../../packages/finance-core/src/statements/balanceSheet.ts";
import { buildProjection, monthlyFromWeeks, type Projection, type ScheduledBill } from "../../../packages/finance-core/src/statements/projection.ts";
import { loadFleetCardAccount } from "./fuel_jaa_account_routes.ts";

const PREFIX = `${OPS_HTTP_PREFIX}/business-finance/statements`;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LINE_LIMIT = 10000;

type Row = Record<string, unknown>;

function n(v: unknown): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

function r2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const longDay = (d: string) => `${dayLabel(d)} ${d.slice(0, 4)}`;

type BankRead = {
  statements: BankStatementLike[];
  lines: BankLineLike[];
  /** Lines marked Not business between from and to, one by one (owner money matching). */
  notBusiness: Array<{ postedOn: string; amount: number }>;
  truncated: boolean;
};

function toStatement(u: Row): BankStatementLike {
  return {
    id: String(u.id),
    accountId: String(u.account_id || ""),
    periodFrom: String(u.period_from).slice(0, 10),
    periodTo: String(u.period_to).slice(0, 10),
    openingBalance: n(u.opening_balance),
    closingBalance: n(u.closing_balance),
    linesTotal: u.lines_total == null ? null : n(u.lines_total),
  };
}

/**
 * Bank statements up to `to`, and the bank lines those statements and the window hold, added
 * up by the database (svc_fs_bank_summary: one row per statement, sort, kind and before /
 * inside / after the window). Until that function is on the database, the lines are read one
 * by one, bounded by company and dates.
 */
export async function loadBank(orgId: string, from: string, to: string): Promise<BankRead> {
  const { data, error } = await getServiceClient().rpc("svc_fs_bank_summary", { p_org: orgId, p_from: from, p_to: to });
  if (!error && data) {
    const d = data as { statements?: Row[]; lines?: Row[]; notBusiness?: Row[] };
    const nb = d.notBusiness || [];
    return {
      statements: (d.statements || []).filter((u) => u.period_from && u.period_to).map(toStatement),
      lines: (d.lines || []).map((l) => ({
        uploadId: l.upload_id ? String(l.upload_id) : null,
        accountId: String(l.account_id || ""),
        postedOn: String(l.posted_on).slice(0, 10),
        amount: n(l.amount),
        kind: String(l.kind || ""),
        status: String(l.status || ""),
        linkType: l.link_type ? String(l.link_type) : null,
        category: l.category ? String(l.category) : null,
        count: n(l.n) || 1,
      })),
      notBusiness: nb.map((l) => ({ postedOn: String(l.posted_on).slice(0, 10), amount: n(l.amount) })),
      truncated: nb.length >= 2000,
    };
  }
  if (error && !/svc_fs_bank_summary|PGRST202|does not exist/i.test(`${error.code ?? ""} ${error.message}`)) {
    throw new Error(`bank summary: ${error.message}`);
  }
  return loadBankLines(orgId, from, to);
}

async function loadBankLines(orgId: string, from: string, to: string): Promise<BankRead> {
  const sb = getServiceClient();
  const { data: ups, error } = await sb
    .from("fleet_statement_uploads")
    .select("id, account_id, period_from, period_to, opening_balance, closing_balance")
    .eq("organization_id", orgId)
    .lte("period_from", to)
    .order("period_from", { ascending: true })
    .limit(500);
  if (error) throw new Error(`bank statements: ${error.message}`);
  const statements: BankStatementLike[] = (ups || []).filter((u: Row) => u.period_from && u.period_to).map(toStatement);
  const touching = statements.filter((s) => s.periodTo >= from);
  const lo = touching.reduce((m, s) => (s.periodFrom < m ? s.periodFrom : m), from);
  const hi = touching.reduce((m, s) => (s.periodTo > m ? s.periodTo : m), to);
  const { data: rows, error: lineErr } = await sb
    .from("fleet_statement_lines")
    .select("upload_id, account_id, posted_on, amount, kind, status, link_type")
    .eq("organization_id", orgId)
    .gte("posted_on", lo)
    .lte("posted_on", hi)
    .order("posted_on", { ascending: true })
    .limit(LINE_LIMIT);
  if (lineErr) throw new Error(`bank lines: ${lineErr.message}`);
  const lines: BankLineLike[] = (rows || []).map((l: Row) => ({
    uploadId: l.upload_id ? String(l.upload_id) : null,
    accountId: String(l.account_id || ""),
    postedOn: String(l.posted_on).slice(0, 10),
    amount: n(l.amount),
    kind: String(l.kind || ""),
    status: String(l.status || ""),
    linkType: l.link_type ? String(l.link_type) : null,
  }));
  const notBusiness = lines
    .filter((l) => l.status === "not_business" && l.postedOn >= from && l.postedOn <= to)
    .map((l) => ({ postedOn: l.postedOn, amount: l.amount }));
  return { statements, lines, notBusiness, truncated: (rows || []).length >= LINE_LIMIT };
}

/** Latest balance on each toll tag; null when no tag has one. */
async function tollTagBalances(orgId: string): Promise<number | null> {
  const { data, error } = await getServiceClient()
    .from("fleet_toll_tags")
    .select("payload_json")
    .eq("organization_id", orgId)
    .limit(500);
  if (error) throw new Error(`toll tags: ${error.message}`);
  let total: number | null = null;
  for (const t of data || []) {
    const p = (t as Row).payload_json as Row | null;
    if (!p || String(p.status || "").toLowerCase() === "inactive") continue;
    const b = Number(p.lastCalculatedBalance);
    if (Number.isFinite(b)) total = r2((total ?? 0) + b);
  }
  return total;
}

type BalanceExtras = {
  owedToDrivers: number;
  /** What drivers owe the fleet on the day (cash they hold, less pay they are owed); null = older database. */
  owedByDrivers: number | null;
  /** Toll tag money after the day (top-ups less crossings); taken off today's tag balances. */
  tagChangeAfter: number;
  unpaidBills: number;
  payoutsOnTheWay: number;
  billsPaidAhead: number;
  parts: number | null;
};

/** Owed to drivers, bills not paid, payouts on the way and parts in store, added up by the database. */
async function balanceExtras(orgId: string, asAt: string): Promise<BalanceExtras> {
  const { data, error } = await getServiceClient().rpc("svc_fs_balance_extras", { p_org: orgId, p_as_at: asAt });
  if (error) {
    // Not on the database yet: leave these lines out rather than fail the whole sheet.
    console.warn(`[statements] balance extras: ${error.message}`);
    return { owedToDrivers: 0, owedByDrivers: null, tagChangeAfter: 0, unpaidBills: 0, payoutsOnTheWay: 0, billsPaidAhead: 0, parts: null };
  }
  const d = (data || {}) as Row;
  return {
    owedToDrivers: r2(n(d.owedToDrivers)),
    owedByDrivers: d.owedByDrivers == null ? null : r2(n(d.owedByDrivers)),
    tagChangeAfter: r2(n(d.tagChangeAfter)),
    unpaidBills: r2(n(d.unpaidBills)),
    payoutsOnTheWay: r2(n(d.payoutsOnTheWay)),
    billsPaidAhead: r2(n(d.billsPaidAhead)),
    parts: d.parts == null ? null : r2(n(d.parts)),
  };
}

/** Prepaid fuel left on the company's Roam gas cards on a day; null = no Roam gas cards. */
async function gasCardBalanceOn(orgId: string, asAt: string, today: string): Promise<number | null> {
  try {
    const acct = await loadFleetCardAccount(orgId);
    if (!acct.hasRoamCards && !acct.statements.length) return null;
    if (asAt >= today) return r2(acct.balance);
    const month = asAt.slice(0, 7);
    const row = acct.statements.find((s) => s.month === month);
    const codes = new Set([
      ...acct.cards.map((c) => c.cardCode),
      ...acct.statements.flatMap((s) => s.cards.map((c) => c.cardCode)),
    ].map((c) => String(c || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase()).filter(Boolean));
    const fills = row && codes.size ? await cardFuelBetween(orgId, `${month}-01`, asAt, codes) : 0;
    // A finished month whose day-by-day fills were never imported: spread its fuel over the days.
    const fuel = row && row.final && fills < 0.005 && row.fuel > 0.005 ? null : fills;
    return cardBalanceOnDay(acct.statements, acct.topups, asAt, fuel);
  } catch (e) {
    console.warn(`[statements] gas card balance: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

/** Gas card fuel the company bought between two days (JAA statement fills on its Roam cards). */
async function cardFuelBetween(orgId: string, from: string, to: string, codes: Set<string>): Promise<number> {
  const { queryFleet } = await import("./repos/baseRepo.ts");
  const res = await queryFleet("fuel_entries", {
    legacyPrefix: "fuel_entry:",
    org: orgId,
    filters: [{ op: "eq", col: "value->metadata->>jaaRowKind", value: "approved_fuel" }],
    dateFrom: from,
    dateTo: to,
    order: { col: "date", ascending: true },
    limit: 1000,
  });
  if (res.error) throw res.error;
  let total = 0;
  for (const e of (res.data || []) as Row[]) {
    if (e.organizationId !== orgId) continue;
    const m = (e.metadata || {}) as Row;
    if (String(m.importSource || "") !== "jaa_raw") continue;
    const code = String(m.jaaCardCode || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    if (!code || ![...codes].some((c) => c === code || code.startsWith(c) || c.startsWith(code))) continue;
    total += Math.abs(n(e.amount));
  }
  return r2(total);
}

/** Company fuel the owner paid with their own money and has not been paid back. */
async function owedToOwner(orgId: string, from: string, to: string): Promise<number> {
  const { queryFleet } = await import("./repos/baseRepo.ts");
  const res = await queryFleet("fuel_entries", {
    legacyPrefix: "fuel_entry:",
    org: orgId,
    filters: [{ op: "eq", col: "value->metadata->>companyPaidFrom", value: "owner" }],
    dateFrom: from,
    dateTo: to,
    order: { col: "date", ascending: true },
    limit: 1000,
  });
  if (res.error) throw res.error;
  const rows = ((res.data || []) as Row[]).filter((e) => e.organizationId === orgId);
  return buildOwedToOwner(rows).total;
}

/** Expense Hub payments made with "My own money" in [from, to]. */
async function expensesPaidByYou(orgId: string, from: string, to: string): Promise<{ total: number; count: number }> {
  const { data, error } = await getServiceClient().rpc("svc_fs_owner_paid_expenses", { p_org: orgId, p_from: from, p_to: to });
  if (error) throw new Error(`expenses paid by you: ${error.message}`);
  const d = (data || {}) as { total?: unknown; count?: unknown };
  return { total: r2(n(d.total)), count: Math.round(n(d.count)) };
}

/** Money between you and the business that Roam already knows, from the books' start to today. */
export async function buildOwnerElsewhere(orgId: string, today: string): Promise<OwnerMoneyElsewhere> {
  const setup = await loadSetup(orgId);
  const from = buildSetupView(setup, today).booksStart;
  const to = from <= today ? today : from;
  const [expenses, fuel] = await Promise.all([
    expensesPaidByYou(orgId, from, to),
    owedToOwner(orgId, from, to),
  ]);
  return buildOwnerMoneyElsewhere({ setup, from, to, expenses, fuelOwedToYou: fuel });
}

/** Latest day the uploaded statements reach (null = none). */
function coveredToOf(statements: BankStatementLike[]): string | null {
  return statements.reduce<string | null>((m, s) => (!m || s.periodTo > m ? s.periodTo : m), null);
}

/** Ranges of at most 366 days covering from..to (the totals read refuses more than 400 days). */
export function yearChunks(from: string, to: string): Array<{ from: string; to: string }> {
  const out: Array<{ from: string; to: string }> = [];
  let cursor = from;
  for (let i = 0; i < 100 && cursor <= to; i++) {
    const end = new Date(Date.parse(`${cursor}T00:00:00Z`) + 365 * 86400000).toISOString().slice(0, 10);
    const chunkTo = end < to ? end : to;
    out.push({ from: cursor, to: chunkTo });
    cursor = new Date(Date.parse(`${chunkTo}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  }
  return out;
}

export async function buildBalanceSheetReport(orgId: string, asAt: string, today: string): Promise<{ fleetName: string; asAt: string; booksStart: string; sheet: BalanceSheet; truncated: boolean }> {
  const setup = await loadSetup(orgId);
  const booksStart = buildSetupView(setup, today).booksStart;
  const start = booksStart <= asAt ? booksStart : asAt;
  // Cash with drivers is what is still held now: the month up to asAt, not every week since the start.
  const monthStart = `${asAt.slice(0, 8)}01` < start ? start : `${asAt.slice(0, 8)}01`;
  const dayBeforeStart = new Date(Date.parse(`${booksStart}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
  // Profit since the books started, added up a year at a time so old books never hit the
  // 400-day limit of the totals read (FS-05).
  const [slices, recent, bank, tags, owed, fleetName, extras, gas, startExtras, ownExpenses] = await Promise.all([
    Promise.all(yearChunks(start, asAt).map((ch) => loadBusinessSlice(orgId, ch.from, ch.to, null))),
    loadBusinessSlice(orgId, monthStart, asAt, null),
    loadBank(orgId, start, asAt),
    tollTagBalances(orgId),
    owedToOwner(orgId, start, asAt),
    orgName(orgId),
    balanceExtras(orgId, asAt),
    gasCardBalanceOn(orgId, asAt, today),
    setup.books ? balanceExtras(orgId, dayBeforeStart) : Promise.resolve(null),
    expensesPaidByYou(orgId, start, asAt),
  ]);
  const profitSinceStartSum = slices.reduce(
    (s, sl) => s + buildProfitLoss(toInput(sl, setup), null).profitBeforeTax,
    0,
  );
  const since = bank.lines.filter((l) => l.postedOn >= start && l.postedOn <= asAt);
  const lineCount = (l: BankLineLike) => Math.max(1, Math.round(n(l.count ?? 1)));
  // Only the lines you kept count: your opening cash at bank + kept lines since the books' start.
  // The statement's own balances are never used (the account can hold money that is not the fleet's).
  const balance = {
    amount: keptCashOn(bank.lines, booksStart, n(setup.books?.cashAtBank), asAt),
    coveredTo: coveredToOf(bank.statements),
  };
  const sheet = buildBalanceSheet({
    asAt,
    booksStart,
    setup,
    cashAtBank: balance.amount,
    bankCoveredTo: balance.coveredTo,
    cashWithDrivers: recent.driverCash.stillHeld,
    owedByDrivers: extras.owedByDrivers,
    // Today's tag balances taken back to the day (FS-04).
    tollTagBalances: tags == null ? null : asAt >= today ? tags : r2(tags - extras.tagChangeAfter),
    owedToOwner: owed,
    gasCardBalance: gas,
    partsInStore: extras.parts,
    payoutsOnTheWay: extras.payoutsOnTheWay,
    owedToDrivers: extras.owedToDrivers,
    unpaidBills: extras.unpaidBills,
    billsPaidAhead: extras.billsPaidAhead,
    billsPaidAheadAtStart: startExtras ? startExtras.billsPaidAhead : 0,
    profitSinceStart: booksStart <= asAt ? Math.round(profitSinceStartSum * 100) / 100 : 0,
    expensesPaidByYou: ownExpenses.total,
    unsortedLines: since.filter((l) => !SORTED_BANK_STATUSES.has(l.status)).reduce((s, l) => s + lineCount(l), 0),
    activeVehicleIds: setup.vehicles.filter((v) => String(v.status || "").toLowerCase() !== "inactive").map((v) => String(v.id)),
    dayLabel: longDay,
  });
  return { fleetName, asAt, booksStart, sheet, truncated: bank.truncated };
}

export async function buildCashFlowReport(orgId: string, p: ReportPeriod, today: string): Promise<{ title: string; period: ReportPeriod; cashFlow: CashFlowStatement; truncated: boolean }> {
  const setup = await loadSetup(orgId);
  const booksStart = buildSetupView(setup, today).booksStart;
  // Load from the books' start: opening cash = your opening + the lines you kept before the period.
  const bank = await loadBank(orgId, booksStart < p.from ? booksStart : p.from, p.to);
  return {
    title: periodTitle(p),
    period: p,
    cashFlow: buildCashFlow({ from: p.from, to: p.to, today, booksStart, openingAtStart: n(setup.books?.cashAtBank), statements: bank.statements, lines: bank.lines }),
    truncated: bank.truncated,
  };
}

const UNSORTED_LIMIT = 50;

/** Bank lines in a period that are not sorted yet (to review or suggested), oldest first. */
export async function unsortedBankLines(orgId: string, from: string, to: string) {
  const { data, error } = await getServiceClient()
    .from("fleet_statement_lines")
    .select("id, posted_on, description, display_text, amount, status")
    .eq("organization_id", orgId)
    .in("status", ["to_review", "suggested"])
    .gte("posted_on", from)
    .lte("posted_on", to)
    .order("posted_on", { ascending: true })
    .limit(UNSORTED_LIMIT + 1);
  if (error) throw new Error(`unsorted bank lines: ${error.message}`);
  const rows = (data || []) as Row[];
  return {
    lines: rows.slice(0, UNSORTED_LIMIT).map((l) => ({
      id: String(l.id),
      postedOn: String(l.posted_on).slice(0, 10),
      text: String(l.display_text || l.description || "Bank line"),
      amount: n(l.amount),
      suggested: l.status === "suggested",
    })),
    more: rows.length > UNSORTED_LIMIT,
  };
}

/** The last 12 whole weeks (Mon–Sun) before today. */
export function last12Weeks(today: string): { from: string; to: string } {
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
  const to = addDays(today, -(dow === 0 ? 7 : dow));
  return { from: addDays(to, -83), to };
}

export async function buildProjectionBase(orgId: string, today: string) {
  const weeks = last12Weeks(today);
  const [setup, slice, bank, bills] = await Promise.all([
    loadSetup(orgId),
    loadBusinessSlice(orgId, weeks.from, weeks.to, null),
    loadBank(orgId, today, today),
    loadBills(orgId),
  ]);
  const booksStart = buildSetupView(setup, today).booksStart;
  const fullBank = booksStart < today ? await loadBank(orgId, booksStart, today) : bank;
  const working = new Set(
    setup.vehicles.filter((v) => String(v.status || "").toLowerCase() !== "inactive").flatMap((v) => [String(v.id), String(v.plate || "")]).filter(Boolean),
  );
  const cash = { amount: keptCashOn(fullBank.lines, booksStart, n(setup.books?.cashAtBank), today), coveredTo: coveredToOf(fullBank.statements) };
  const moneyIn = slice.moneyIn.total;
  const moneyOut = r2(moneyIn - slice.profit.fleetProfit);
  // What drivers pay toward insurance today, a month (Set up, FS-06): not in the Overview, so added here.
  const shareMonth = r2((setup.insuranceShares || [])
    .filter((x) => x.fromOn <= today && (!x.toOn || x.toOn >= today))
    .reduce((s, x) => s + (x.per === "month" ? n(x.amount) : (n(x.amount) * 52) / 12), 0));
  return {
    today,
    weeks,
    startMonth: today.slice(0, 7),
    startCash: cash.amount ?? 0,
    startCashKnown: cash.amount != null,
    cashCoveredTo: cash.coveredTo,
    moneyInMonth: r2(monthlyFromWeeks(moneyIn, 12) + shareMonth),
    moneyOutMonth: monthlyFromWeeks(moneyOut, 12),
    carsNow: setup.vehicles.filter((v) => String(v.status || "").toLowerCase() !== "inactive").length,
    loans: setup.loans,
    fixedMonth: monthlyFromWeeks(n(slice.moneyOut.fixed), 12),
    bills: bills.filter((b) => !b.vehicleId || working.has(b.vehicleId)),
  };
}

/** Active recurring bills (insurance, registration, fitness…), to put renewals on their months. */
async function loadBills(orgId: string): Promise<ScheduledBill[]> {
  const { data, error } = await getServiceClient()
    .from("fleet_fixed_expenses")
    .select("payload_json")
    .eq("organization_id", orgId)
    .limit(500);
  if (error) {
    console.warn(`[statements] bills: ${error.message}`);
    return [];
  }
  const out: ScheduledBill[] = [];
  for (const r of data || []) {
    const p = ((r as Row).payload_json || {}) as Row;
    if (p.isActive === false) continue;
    const amount = n(p.amount);
    const startDate = String(p.startDate || "").slice(0, 10);
    if (amount <= 0 || !YMD_RE.test(startDate)) continue;
    out.push({
      label: String(p.name || p.category || "Bill"),
      amount,
      startDate,
      frequency: String(p.frequency || "monthly"),
      endDate: YMD_RE.test(String(p.endDate || "").slice(0, 10)) ? String(p.endDate).slice(0, 10) : null,
      vehicleId: p.vehicleId ? String(p.vehicleId) : null,
    });
  }
  return out;
}

// ── Export ──────────────────────────────────────────────────────────────

export type ExportPart = "pl" | "bs" | "cf" | "notes" | "proj" | "acct";
export const EXPORT_PARTS: ExportPart[] = ["pl", "bs", "cf", "notes", "proj", "acct"];

/** TAX-03 / TAX-05: what an accountant asks for (svc_fs_accountant_pack). */
export type AccountantPack = {
  driverPay: Array<{ driverId: string; name: string; pay: number; weeks: number }>;
  costs: Array<{ category: string; count: number; missingReceipt: number; amount: number }>;
  cars: Array<{
    plate: string | null;
    make: string | null;
    model: string | null;
    year: number | null;
    vin: string | null;
    status: string | null;
    addedOn: string | null;
    purchasePrice: string | null;
    purchaseDate: string | null;
    purchasePapers: boolean;
  }>;
  notBusiness: Array<{ postedOn: string; text: string; amount: number; reason: string | null }>;
  notBusinessTotal: number;
};

export async function loadAccountantPack(orgId: string, from: string, to: string): Promise<AccountantPack> {
  const { data, error } = await getServiceClient().rpc("svc_fs_accountant_pack", { p_org: orgId, p_from: from, p_to: to });
  if (error) throw new Error(`accountant pack: ${error.message}`);
  const j = (data || {}) as Partial<AccountantPack>;
  return {
    driverPay: (j.driverPay || []).map((d) => ({ ...d, pay: Number(d.pay) || 0, weeks: Number(d.weeks) || 0 })),
    costs: (j.costs || []).map((x) => ({ ...x, count: Number(x.count) || 0, missingReceipt: Number(x.missingReceipt) || 0, amount: Number(x.amount) || 0 })),
    cars: j.cars || [],
    notBusiness: (j.notBusiness || []).map((x) => ({ ...x, amount: Number(x.amount) || 0 })),
    notBusinessTotal: Number(j.notBusinessTotal) || 0,
  };
}

/** TAX-06: the first line of every file says whether the numbers are final. */
export function draftFinalMark(status: { state: string; openWeeks: string[] }): string {
  if (status.state === "draft" || status.state === "in_progress") {
    const n = status.openWeeks.length;
    return `DRAFT: ${n} week${n === 1 ? "" : "s"} not closed yet (${status.openWeeks.join(", ")}). Numbers can still change.`;
  }
  if (status.state === "empty") return "No data for this period.";
  return "FINAL: every week in this period is closed.";
}

/** "pl,bs" → the parts asked for, in the fixed order; nothing valid → the four statements. */
export function exportParts(raw: string | undefined): ExportPart[] {
  const want = new Set(String(raw || "").split(",").map((x) => x.trim()));
  const parts = EXPORT_PARTS.filter((k) => want.has(k));
  return parts.length ? parts : ["pl", "bs", "cf", "notes"];
}

type Bundle = {
  /** The P&L report is always built: its title, fleet name, status and notes head the file. */
  pl: Awaited<ReturnType<typeof buildProfitLossReport>>;
  bs: Awaited<ReturnType<typeof buildBalanceSheetReport>> | null;
  cf: Awaited<ReturnType<typeof buildCashFlowReport>> | null;
  proj: Projection | null;
  acct?: AccountantPack | null;
  parts: ExportPart[];
  /** false = no compare column. */
  compare: boolean;
  today: string;
};

function csvCell(v: string | number | null): string {
  if (v == null) return "";
  let s = String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const has = (b: Bundle, k: ExportPart) => b.parts.includes(k);

export function buildStatementsCsv(b: Bundle): string {
  const rows: Array<Array<string | number | null>> = [];
  // TAX-06: draft or final, always the first row.
  rows.push(["Status", draftFinalMark(b.pl.status), `${b.pl.period.from} to ${b.pl.period.to}`, b.pl.fleetName, `Made ${b.today}`]);
  rows.push([]);
  if (has(b, "pl")) {
    rows.push(["Statement", "Section", "Line", b.pl.title, b.compare ? b.pl.compare.title : ""]);
    for (const s of b.pl.statement.sections) {
      for (const l of s.lines) rows.push(["Profit & Loss", s.title, l.label, l.amount, b.compare ? l.compare : null]);
      rows.push(["Profit & Loss", s.title, s.total.label, s.total.amount, b.compare ? s.total.compare : null]);
    }
  }
  if (b.bs && has(b, "bs")) {
    if (rows.length) rows.push([]);
    rows.push(["Statement", "Section", "Line", `As at ${longDay(b.bs.asAt)}`, ""]);
    for (const s of b.bs.sheet.owns) {
      for (const l of s.lines) rows.push(["Balance Sheet", `What the business owns · ${s.title}`, l.label, l.amount, null]);
    }
    rows.push(["Balance Sheet", "", "Total owns", b.bs.sheet.totalOwns, null]);
    for (const l of b.bs.sheet.owes.lines) rows.push(["Balance Sheet", b.bs.sheet.owes.title, l.label, l.amount, null]);
    rows.push(["Balance Sheet", "", "Total owed", b.bs.sheet.totalOwes, null]);
    for (const l of b.bs.sheet.share.lines) rows.push(["Balance Sheet", b.bs.sheet.share.title, l.label, l.amount, null]);
    rows.push(["Balance Sheet", "", "Your share", b.bs.sheet.totalShare, null]);
    if (!b.bs.sheet.balanced) rows.push(["Balance Sheet", "", "Not yet explained", b.bs.sheet.gap, null]);
  }
  if (b.cf && has(b, "cf")) {
    if (rows.length) rows.push([]);
    rows.push(["Statement", "Section", "Line", b.cf.title, ""]);
    const cf = b.cf.cashFlow;
    rows.push(["Cash Flow", "", "Cash at the start", cf.openingCash, null]);
    for (const g of cf.groups) {
      for (const l of g.lines) rows.push(["Cash Flow", g.title, l.label, l.amount, null]);
      rows.push(["Cash Flow", g.title, `Total ${g.title.toLowerCase()}`, g.total, null]);
    }
    rows.push(["Cash Flow", "", "Cash at the end (bank statement)", cf.closingCash, null]);
  }
  if (b.proj && has(b, "proj")) {
    if (rows.length) rows.push([]);
    rows.push(["Projection", "Month", "Money in", "Money out", "Cash at the end"]);
    for (const m of b.proj.months) rows.push(["Projection", m.month, m.moneyIn, m.moneyOut, m.endCash]);
  }
  if (has(b, "notes")) {
    if (rows.length) rows.push([]);
    rows.push(["Notes", "", "", "", ""]);
    for (const note of b.pl.notes) rows.push(["Notes", String(note.n), note.title, note.text, null]);
  }
  if (b.acct && has(b, "acct")) {
    const a = b.acct;
    rows.push([]);
    rows.push(["Accountant's pack", "Costs by bill date (bills over several months are not spread)", "Category", "Amount", "Count", "Missing a receipt"]);
    for (const x of a.costs) rows.push(["Accountant's pack", "Costs by bill date (bills over several months are not spread)", x.category, x.amount, x.count, x.missingReceipt]);
    rows.push([]);
    rows.push(["Accountant's pack", "Pay per driver (contractors)", "Driver", "Pay in this period", "Weeks"]);
    for (const d of a.driverPay) rows.push(["Accountant's pack", "Pay per driver (contractors)", d.name, d.pay, d.weeks]);
    rows.push(["Accountant's pack", "Pay per driver (contractors)", "Total", a.driverPay.reduce((s, d) => s + d.pay, 0), null]);
    rows.push([]);
    rows.push(["Accountant's pack", "Cars", "Plate", "Make / model / year", "VIN", "Added on", "Purchase price", "Purchase date", "Purchase papers"]);
    for (const c of a.cars) {
      rows.push([
        "Accountant's pack", "Cars", c.plate || "", [c.make, c.model, c.year].filter(Boolean).join(" "), c.vin || "",
        c.addedOn || "", c.purchasePrice || "", c.purchaseDate || "", c.purchasePapers ? "Yes" : "Not uploaded",
      ]);
    }
    rows.push([]);
    rows.push(["Accountant's pack", "Not business (left out of the books)", "Day", "Bank line", "Amount", "Why"]);
    for (const n of a.notBusiness) rows.push(["Accountant's pack", "Not business (left out of the books)", n.postedOn, n.text, n.amount, n.reason || ""]);
    rows.push(["Accountant's pack", "Not business (left out of the books)", "Total", "", a.notBusinessTotal, ""]);
  }
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

const amt = (v: number | null) => (v == null ? "-" : money(v));

function monthName(ym: string): string {
  return new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
}

export async function buildStatementsPdf(b: Bundle): Promise<Uint8Array> {
  const d = new Doc({ fleetName: b.pl.fleetName, period: b.pl.period, title: b.pl.title, status: b.pl.status, madeOn: b.today, heading: "Statements" });
  await d.init();
  if (has(b, "pl")) {
    const st = b.pl.statement;
    d.title("Profit & Loss", `${rangeLabel(b.pl.period.from, b.pl.period.to)}${b.compare ? ` · compared with ${b.pl.compare.title}` : ""}`);
    d.kpis([
      { label: "Revenue", value: money(st.revenue) },
      { label: "Gross profit", value: money(st.grossProfit) },
      { label: "Profit before depreciation", value: money(st.beforeDepreciation) },
      { label: "Profit before tax", value: money(st.profitBeforeTax), color: st.profitBeforeTax >= 0 ? C.green : C.red },
    ]);
    const pnlRows: string[][] = [];
    for (const s of st.sections) {
      pnlRows.push(b.compare ? [s.title.toUpperCase(), "", ""] : [s.title.toUpperCase(), ""]);
      for (const l of s.lines) pnlRows.push(b.compare ? [`   ${l.label}`, amt(l.amount), amt(l.compare)] : [`   ${l.label}`, amt(l.amount)]);
      pnlRows.push(b.compare ? [s.total.label, money(s.total.amount), amt(s.total.compare)] : [s.total.label, money(s.total.amount)]);
    }
    d.table(
      [
        { label: "Line", width: 3 },
        { label: b.pl.title, width: 1.4, align: "right" },
        ...(b.compare ? [{ label: b.pl.compare.title, width: 1.4, align: "right" as const }] : []),
      ],
      pnlRows,
      true,
    );
  }

  if (b.bs && has(b, "bs")) {
    const bs = b.bs.sheet;
    d.title("Balance Sheet", `As at ${longDay(b.bs.asAt)}`);
    const bsRows: string[][] = [];
    bsRows.push(["WHAT THE BUSINESS OWNS", ""]);
    for (const s of bs.owns) for (const l of s.lines) bsRows.push([`   ${l.label}`, money(l.amount)]);
    bsRows.push(["Total owns", money(bs.totalOwns)]);
    bsRows.push(["WHAT THE BUSINESS OWES", ""]);
    for (const l of bs.owes.lines) bsRows.push([`   ${l.label}`, money(l.amount)]);
    bsRows.push(["Total owed", money(bs.totalOwes)]);
    bsRows.push(["YOUR SHARE", ""]);
    for (const l of bs.share.lines) bsRows.push([`   ${l.label}`, money(l.amount)]);
    bsRows.push(["Your share", money(bs.totalShare)]);
    if (!bs.balanced) bsRows.push(["Not yet explained", money(bs.gap)]);
    d.table([{ label: "Line", width: 3 }, { label: "Amount", width: 1.4, align: "right" }], bsRows, !bs.balanced);
  }

  if (b.cf && has(b, "cf")) {
    const cf = b.cf.cashFlow;
    d.title("Cash Flow", `${rangeLabel(b.cf.period.from, b.cf.period.to)} · from your bank statements`);
    const cfRows: string[][] = [["Cash at the start", amt(cf.openingCash)]];
    for (const g of cf.groups) {
      cfRows.push([g.title.toUpperCase(), ""]);
      for (const l of g.lines) cfRows.push([`   ${l.label}`, money(l.amount)]);
      cfRows.push([`Total ${g.title.toLowerCase()}`, money(g.total)]);
    }
    cfRows.push(["Cash at the end (bank statement)", amt(cf.closingCash)]);
    d.table([{ label: "Line", width: 3 }, { label: "Amount", width: 1.4, align: "right" }], cfRows, true);
    if (cf.missing.length) {
      d.title("Bank statements missing", cf.missing.map((m) => rangeLabel(m.from, m.to)).join(" · "));
    }
  }

  if (b.proj && has(b, "proj")) {
    const pr = b.proj;
    d.title("Projection · next 12 months", "If the next 12 months are like the last 12 weeks");
    d.table(
      [
        { label: "Month", width: 1.4 },
        { label: "Money in", width: 1.2, align: "right" },
        { label: "Money out", width: 1.2, align: "right" },
        { label: "Cash at the end", width: 1.3, align: "right" },
        { label: "Notes", width: 2 },
      ],
      pr.months.map((m) => [monthName(m.month), money(m.moneyIn), money(m.moneyOut), money(m.endCash), m.notes.join("; ")]),
      true,
    );
  }

  if (has(b, "notes")) {
    d.title("Notes");
    d.table([{ label: "", width: 0.3 }, { label: "Note", width: 4.6 }], b.pl.notes.map((x) => [String(x.n), `${x.title}. ${x.text}`]));
  }
  if (b.acct && has(b, "acct")) {
    const a = b.acct;
    d.title("Accountant's pack", `${draftFinalMark(b.pl.status)} Costs are by bill date: a bill that covers several months shows in full here, while the Profit & Loss spreads it.`);
    d.table(
      [{ label: "Cost category", width: 2.2 }, { label: "Amount", width: 1, align: "right" }, { label: "Count", width: 0.7, align: "right" }, { label: "No receipt", width: 0.9, align: "right" }],
      [
        ...a.costs.map((x) => [x.category, money(x.amount), String(x.count), String(x.missingReceipt)]),
        ["Total", money(a.costs.reduce((s, x) => s + x.amount, 0)), String(a.costs.reduce((s, x) => s + x.count, 0)), String(a.costs.reduce((s, x) => s + x.missingReceipt, 0))],
      ],
      true,
    );
    d.title("Pay per driver", "Drivers are contractors. Pay is the driver's share for the days in this period.");
    d.table(
      [{ label: "Driver", width: 2.8 }, { label: "Weeks", width: 0.8, align: "right" }, { label: "Pay", width: 1.2, align: "right" }],
      [...a.driverPay.map((x) => [x.name, String(x.weeks), money(x.pay)]), ["Total", "", money(a.driverPay.reduce((s, x) => s + x.pay, 0))]],
      true,
    );
    d.title("Cars");
    d.table(
      [{ label: "Plate", width: 0.9 }, { label: "Car", width: 1.8 }, { label: "Added", width: 0.9 }, { label: "Price", width: 0.8, align: "right" }, { label: "Papers", width: 0.8 }],
      a.cars.map((c) => [c.plate || "", [c.make, c.model, c.year].filter(Boolean).join(" "), c.addedOn || "", c.purchasePrice || "-", c.purchasePapers ? "Yes" : "Missing"]),
    );
    d.title("Not business", "Bank lines left out of the books, with the reason given.");
    d.table(
      [{ label: "Day", width: 0.8 }, { label: "Bank line", width: 2.2 }, { label: "Why", width: 1.2 }, { label: "Amount", width: 0.9, align: "right" }],
      [...a.notBusiness.map((n) => [n.postedOn, n.text, n.reason || "", money(n.amount)]), ["Total", "", "", money(a.notBusinessTotal)]],
      true,
    );
  }
  return await d.finish();
}

function fail(c: Context, err: unknown, where: string) {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[statements] ${where} failed`, message);
  return c.json({ error: message }, 500);
}

export function registerStatementsReportRoutes(app: Hono) {
  const view = [requireAuth(), requireAnyPermission("expenses.view", "transactions.view")] as const;

  app.get(`${PREFIX}/setup/elsewhere`, ...view, async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId || !UUID_RE.test(orgId)) return c.json({ error: "ORG_REQUIRED" }, 400);
    try {
      return c.json({ success: true, data: await buildOwnerElsewhere(orgId, jamaicaDay(new Date().toISOString())) });
    } catch (err) {
      return fail(c, err, "setup-elsewhere");
    }
  });

  app.get(`${PREFIX}/balance-sheet`, ...view, async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId || !UUID_RE.test(orgId)) return c.json({ error: "ORG_REQUIRED" }, 400);
    const today = jamaicaDay(new Date().toISOString());
    const asked = String(c.req.query("asAt") || today).slice(0, 10);
    if (!YMD_RE.test(asked)) return c.json({ error: "Pick a day" }, 400);
    try {
      return c.json({ success: true, data: await buildBalanceSheetReport(orgId, asked > today ? today : asked, today) });
    } catch (err) {
      return fail(c, err, "balance-sheet");
    }
  });

  app.get(`${PREFIX}/cash-flow`, ...view, async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId || !UUID_RE.test(orgId)) return c.json({ error: "ORG_REQUIRED" }, 400);
    const today = jamaicaDay(new Date().toISOString());
    const p = periodFromQuery(c, today);
    if (!p) return c.json({ error: "Pick a start and end day, no more than 400 days apart." }, 400);
    try {
      return c.json({ success: true, data: await buildCashFlowReport(orgId, p, today) });
    } catch (err) {
      return fail(c, err, "cash-flow");
    }
  });

  // Cash Flow "not matched to the bank" panel: the bank lines in the period not sorted yet (first 50).
  app.get(`${PREFIX}/cash-flow/unsorted`, ...view, async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId || !UUID_RE.test(orgId)) return c.json({ error: "ORG_REQUIRED" }, 400);
    const today = jamaicaDay(new Date().toISOString());
    const p = periodFromQuery(c, today);
    if (!p) return c.json({ error: "Pick a start and end day, no more than 400 days apart." }, 400);
    try {
      return c.json({ success: true, data: await unsortedBankLines(orgId, p.from, p.to) });
    } catch (err) {
      return fail(c, err, "cash-flow-unsorted");
    }
  });

  app.get(`${PREFIX}/projection`, ...view, async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId || !UUID_RE.test(orgId)) return c.json({ error: "ORG_REQUIRED" }, 400);
    try {
      return c.json({ success: true, data: await buildProjectionBase(orgId, jamaicaDay(new Date().toISOString())) });
    } catch (err) {
      return fail(c, err, "projection");
    }
  });

  // One file with the Profit & Loss, Balance Sheet (at the period's last day), Cash Flow and Notes.
  app.get(`${PREFIX}/export`, ...view, async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId || !UUID_RE.test(orgId)) return c.json({ error: "ORG_REQUIRED" }, 400);
    const today = jamaicaDay(new Date().toISOString());
    const p = periodFromQuery(c, today);
    if (!p) return c.json({ error: "Pick a start and end day, no more than 400 days apart." }, 400);
    const format = c.req.query("format") === "csv" ? "csv" : "pdf";
    const cmpRaw = c.req.query("compare");
    const compare = cmpRaw !== "none";
    const parts = exportParts(c.req.query("parts"));
    try {
      const asAt = p.to > today ? today : p.to;
      const [pl, bs, cf, base0, acct] = await Promise.all([
        buildProfitLossReport(orgId, p, today, cmpRaw === "last_year" ? "last_year" : "before"),
        parts.includes("bs") ? buildBalanceSheetReport(orgId, asAt, today) : Promise.resolve(null),
        parts.includes("cf") ? buildCashFlowReport(orgId, p, today) : Promise.resolve(null),
        parts.includes("proj") ? buildProjectionBase(orgId, today) : Promise.resolve(null),
        parts.includes("acct") ? loadAccountantPack(orgId, p.from, p.to) : Promise.resolve(null),
      ]);
      const proj = base0 ? buildProjection(base0, { cars: base0.carsNow, tripsPercent: 0, purchase: null }) : null;
      const bundle: Bundle = { pl, bs, cf, proj, acct, parts, compare, today };
      const base = `Roam Fleet statements ${p.from} to ${p.to}`;
      if (format === "csv") {
        return new Response(buildStatementsCsv(bundle), {
          headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${base}.csv"` },
        });
      }
      const pdf = await buildStatementsPdf(bundle);
      return new Response(pdf as unknown as BodyInit, {
        headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${base}.pdf"` },
      });
    } catch (err) {
      return fail(c, err, "export");
    }
  });
}
