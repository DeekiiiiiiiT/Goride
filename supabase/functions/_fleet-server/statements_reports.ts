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
import { buildSetupView } from "../../../packages/finance-core/src/statements/setup.ts";
import {
  bankBalanceOn,
  buildCashFlow,
  SORTED_BANK_STATUSES,
  type BankLineLike,
  type BankStatementLike,
  type CashFlowStatement,
} from "../../../packages/finance-core/src/statements/cashFlow.ts";
import { buildBalanceSheet, type BalanceSheet } from "../../../packages/finance-core/src/statements/balanceSheet.ts";
import { monthlyFromWeeks } from "../../../packages/finance-core/src/statements/projection.ts";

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

/** Bank statements up to `to`, and every bank line those statements and the window hold. */
export async function loadBank(orgId: string, from: string, to: string) {
  const sb = getServiceClient();
  const { data: ups, error } = await sb
    .from("fleet_statement_uploads")
    .select("id, account_id, period_from, period_to, opening_balance, closing_balance")
    .eq("organization_id", orgId)
    .lte("period_from", to)
    .order("period_from", { ascending: true })
    .limit(500);
  if (error) throw new Error(`bank statements: ${error.message}`);
  const statements: BankStatementLike[] = (ups || [])
    .filter((u: Row) => u.period_from && u.period_to)
    .map((u: Row) => ({
      id: String(u.id),
      accountId: String(u.account_id || ""),
      periodFrom: String(u.period_from).slice(0, 10),
      periodTo: String(u.period_to).slice(0, 10),
      openingBalance: n(u.opening_balance),
      closingBalance: n(u.closing_balance),
    }));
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
  return { statements, lines, truncated: (rows || []).length >= LINE_LIMIT };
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

export async function buildBalanceSheetReport(orgId: string, asAt: string, today: string): Promise<{ fleetName: string; asAt: string; booksStart: string; sheet: BalanceSheet; truncated: boolean }> {
  const setup = await loadSetup(orgId);
  const booksStart = buildSetupView(setup, today).booksStart;
  const start = booksStart <= asAt ? booksStart : asAt;
  // Cash with drivers is what is still held now: the month up to asAt, not every week since the start.
  const monthStart = `${asAt.slice(0, 8)}01` < start ? start : `${asAt.slice(0, 8)}01`;
  const [slice, recent, bank, tags, owed, fleetName] = await Promise.all([
    loadBusinessSlice(orgId, start, asAt, null),
    loadBusinessSlice(orgId, monthStart, asAt, null),
    loadBank(orgId, start, asAt),
    tollTagBalances(orgId),
    owedToOwner(orgId, start, asAt),
    orgName(orgId),
  ]);
  const pnl = buildProfitLoss(toInput(slice, setup), null);
  const since = bank.lines.filter((l) => l.postedOn >= start && l.postedOn <= asAt);
  const notBusiness = since.filter((l) => l.status === "not_business");
  const balance = bankBalanceOn(bank.statements, bank.lines, asAt);
  const sheet = buildBalanceSheet({
    asAt,
    booksStart,
    setup,
    cashAtBank: balance.amount,
    bankCoveredTo: balance.coveredTo,
    cashWithDrivers: recent.driverCash.stillHeld,
    tollTagBalances: tags,
    owedToOwner: owed,
    profitSinceStart: booksStart <= asAt ? pnl.profitBeforeTax : 0,
    notBusinessIn: r2(notBusiness.filter((l) => l.amount > 0).reduce((s, l) => s + l.amount, 0)),
    notBusinessOut: r2(-notBusiness.filter((l) => l.amount < 0).reduce((s, l) => s + l.amount, 0)),
    unsortedLines: since.filter((l) => !SORTED_BANK_STATUSES.has(l.status)).length,
    activeVehicleIds: setup.vehicles.filter((v) => String(v.status || "").toLowerCase() !== "inactive").map((v) => String(v.id)),
    notBusinessLines: notBusiness.map((l) => ({ postedOn: l.postedOn, amount: l.amount })),
    dayLabel: longDay,
  });
  return { fleetName, asAt, booksStart, sheet, truncated: bank.truncated };
}

export async function buildCashFlowReport(orgId: string, p: ReportPeriod, today: string): Promise<{ title: string; period: ReportPeriod; cashFlow: CashFlowStatement; truncated: boolean }> {
  const bank = await loadBank(orgId, p.from, p.to);
  return { title: periodTitle(p), period: p, cashFlow: buildCashFlow({ from: p.from, to: p.to, today, ...bank }), truncated: bank.truncated };
}

/** The last 12 whole weeks (Mon–Sun) before today. */
export function last12Weeks(today: string): { from: string; to: string } {
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
  const to = addDays(today, -(dow === 0 ? 7 : dow));
  return { from: addDays(to, -83), to };
}

export async function buildProjectionBase(orgId: string, today: string) {
  const weeks = last12Weeks(today);
  const [setup, slice, bank] = await Promise.all([
    loadSetup(orgId),
    loadBusinessSlice(orgId, weeks.from, weeks.to, null),
    loadBank(orgId, today, today),
  ]);
  const cash = bankBalanceOn(bank.statements, bank.lines, today);
  const moneyIn = slice.moneyIn.total;
  const moneyOut = r2(moneyIn - slice.profit.fleetProfit);
  return {
    today,
    weeks,
    startMonth: today.slice(0, 7),
    startCash: cash.amount ?? 0,
    startCashKnown: cash.amount != null,
    cashCoveredTo: cash.coveredTo,
    moneyInMonth: monthlyFromWeeks(moneyIn, 12),
    moneyOutMonth: monthlyFromWeeks(moneyOut, 12),
    carsNow: setup.vehicles.filter((v) => String(v.status || "").toLowerCase() !== "inactive").length,
    loans: setup.loans,
  };
}

// ── Export ──────────────────────────────────────────────────────────────

type Bundle = {
  pl: Awaited<ReturnType<typeof buildProfitLossReport>>;
  bs: Awaited<ReturnType<typeof buildBalanceSheetReport>>;
  cf: Awaited<ReturnType<typeof buildCashFlowReport>>;
  today: string;
};

function csvCell(v: string | number | null): string {
  if (v == null) return "";
  let s = String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function buildStatementsCsv(b: Bundle): string {
  const rows: Array<Array<string | number | null>> = [["Statement", "Section", "Line", b.pl.title, b.pl.compare.title]];
  for (const s of b.pl.statement.sections) {
    for (const l of s.lines) rows.push(["Profit & Loss", s.title, l.label, l.amount, l.compare]);
    rows.push(["Profit & Loss", s.title, s.total.label, s.total.amount, s.total.compare]);
  }
  const asAt = `As at ${longDay(b.bs.asAt)}`;
  rows.push([]);
  rows.push(["Statement", "Section", "Line", asAt, ""]);
  for (const s of b.bs.sheet.owns) {
    for (const l of s.lines) rows.push(["Balance Sheet", `What the business owns · ${s.title}`, l.label, l.amount, null]);
  }
  rows.push(["Balance Sheet", "", "Total owns", b.bs.sheet.totalOwns, null]);
  for (const l of b.bs.sheet.owes.lines) rows.push(["Balance Sheet", b.bs.sheet.owes.title, l.label, l.amount, null]);
  rows.push(["Balance Sheet", "", "Total owed", b.bs.sheet.totalOwes, null]);
  for (const l of b.bs.sheet.share.lines) rows.push(["Balance Sheet", b.bs.sheet.share.title, l.label, l.amount, null]);
  rows.push(["Balance Sheet", "", "Your share", b.bs.sheet.totalShare, null]);
  if (!b.bs.sheet.balanced) rows.push(["Balance Sheet", "", "Not yet explained", b.bs.sheet.gap, null]);
  rows.push([]);
  rows.push(["Statement", "Section", "Line", b.cf.title, ""]);
  const cf = b.cf.cashFlow;
  rows.push(["Cash Flow", "", "Cash at the start", cf.openingCash, null]);
  for (const g of cf.groups) {
    for (const l of g.lines) rows.push(["Cash Flow", g.title, l.label, l.amount, null]);
    rows.push(["Cash Flow", g.title, `Total ${g.title.toLowerCase()}`, g.total, null]);
  }
  rows.push(["Cash Flow", "", "Cash at the end (bank statement)", cf.closingCash, null]);
  rows.push([]);
  rows.push(["Notes", "", "", "", ""]);
  for (const note of b.pl.notes) rows.push(["Notes", String(note.n), note.title, note.text, null]);
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

const amt = (v: number | null) => (v == null ? "-" : money(v));

export async function buildStatementsPdf(b: Bundle): Promise<Uint8Array> {
  const d = new Doc({ fleetName: b.pl.fleetName, period: b.pl.period, title: b.pl.title, status: b.pl.status, madeOn: b.today, heading: "Statements" });
  await d.init();
  const st = b.pl.statement;
  d.title("Profit & Loss", `${rangeLabel(b.pl.period.from, b.pl.period.to)} · compared with ${b.pl.compare.title}`);
  d.kpis([
    { label: "Revenue", value: money(st.revenue) },
    { label: "Gross profit", value: money(st.grossProfit) },
    { label: "Profit before depreciation", value: money(st.beforeDepreciation) },
    { label: "Profit before tax", value: money(st.profitBeforeTax), color: st.profitBeforeTax >= 0 ? C.green : C.red },
  ]);
  const pnlRows: string[][] = [];
  for (const s of st.sections) {
    pnlRows.push([s.title.toUpperCase(), "", ""]);
    for (const l of s.lines) pnlRows.push([`   ${l.label}`, amt(l.amount), amt(l.compare)]);
    pnlRows.push([s.total.label, money(s.total.amount), amt(s.total.compare)]);
  }
  d.table(
    [{ label: "Line", width: 3 }, { label: b.pl.title, width: 1.4, align: "right" }, { label: b.pl.compare.title, width: 1.4, align: "right" }],
    pnlRows,
    true,
  );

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

  d.title("Notes");
  d.table([{ label: "", width: 0.3 }, { label: "Note", width: 4.6 }], b.pl.notes.map((x) => [String(x.n), `${x.title}. ${x.text}`]));
  return await d.finish();
}

function fail(c: Context, err: unknown, where: string) {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[statements] ${where} failed`, message);
  return c.json({ error: message }, 500);
}

export function registerStatementsReportRoutes(app: Hono) {
  const view = [requireAuth(), requireAnyPermission("expenses.view", "transactions.view")] as const;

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
    try {
      const asAt = p.to > today ? today : p.to;
      const [pl, bs, cf] = await Promise.all([
        buildProfitLossReport(orgId, p, today, "before"),
        buildBalanceSheetReport(orgId, asAt, today),
        buildCashFlowReport(orgId, p, today),
      ]);
      const bundle: Bundle = { pl, bs, cf, today };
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
