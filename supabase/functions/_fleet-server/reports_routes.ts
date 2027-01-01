/**
 * Roam Fleet Reports — fleet-ops /reports/* (docs/reports-dashboard-review.md §2).
 *
 * Every number is added up in the database, always for one company and one date range
 * (CLAUDE.md ledger rule): Business money comes from svc_business_finance_totals through
 * the same builder Business Finance uses, so both pages agree; cars, drivers, fuel, tolls
 * and maintenance come from svc_fleet_report_ops. No raw ledger rows leave the database.
 */
import type { Context, Hono } from "npm:hono@4.3.11";
import { getServiceClient } from "./service_client.ts";
import { planSkips } from "./plan_skips.ts";
import { getOrgId } from "./org_scope.ts";
import { requireAnyPermission, requireAuth, type RbacUser } from "./rbac_middleware.ts";
import { OPS_HTTP_PREFIX } from "./ops_http_prefix.ts";
import {
  loadBusinessFinanceWeekRead,
  loadTollFleetCost,
  loadTollFleetRebatesMinor,
} from "./business_finance_week_read.ts";
import { withSpreadBillCategories } from "../../../packages/finance-core/src/statements/profitLoss.ts";
import { latestStatements, periodSealStatus, type StatementFact } from "../../../packages/finance-core/src/businessWeekFacts.ts";
import {
  buildBusinessFinanceSummary,
  type FinanceTotals,
  type FinanceTotalsPlatform,
} from "../../../packages/finance-core/src/businessFinanceSummary.ts";
import {
  addDays,
  addMonths,
  comparePeriod,
  daysBetween,
  dayLabel,
  jamaicaDay,
  monthsOfYear,
  nextRunAt,
  periodContaining,
  periodFromParams,
  periodTitle,
  scheduleCovers,
  shiftPeriod,
  shortPeriodLabel,
  trendPeriods,
  weekStartsIn,
  YMD_RE,
  type ReportPeriod,
  type ReportPeriodKind,
  type ScheduleFrequency,
  type ScheduleTiming,
} from "../../../packages/finance-core/src/reportPeriods.ts";
import {
  allocateFuel,
  allocatePair,
  normaliseOps,
  type ReportAttention,
  type ReportBusiness,
  type ReportBusinessSlice,
  type ReportOps,
  type ReportOpsPair,
  type ReportTrendPoint,
} from "../../../packages/finance-core/src/reportModel.ts";
import { profitWords } from "../../../packages/finance-core/src/profitWords.ts";
import { planLook } from "./plan_gate.ts";
import { buildReportCsv, buildReportPdf, REPORT_TABS, type ReportTab, type ReportBundle } from "./reports_render.ts";

const PREFIX = `${OPS_HTTP_PREFIX}/reports`;

// ── Small helpers ───────────────────────────────────────────────────────

function ymd(v: unknown): string {
  return String(v || "").slice(0, 10);
}

function todayJamaica(): string {
  return jamaicaDay(new Date().toISOString());
}

function scopeFrom(c: Context): string | null {
  const raw = String(c.req.query("scope") || "");
  return raw === "rideshare" || raw === "rush_delivery" || raw === "rental" ? raw : null;
}

/** ?period=month&from=2026-11-01&to=2026-11-30 → the period, or null when the dates are bad. */
function periodFromQuery(c: Context, today: string): ReportPeriod | null {
  const from = ymd(c.req.query("from"));
  const to = ymd(c.req.query("to"));
  if (!YMD_RE.test(from) || !YMD_RE.test(to) || to < from) return null;
  const p = periodFromParams(String(c.req.query("period") || "custom"), from, to, today);
  if (p.kind === "custom") return daysBetween(from, to) > 400 ? null : { ...p, from, to, fullTo: to };
  return p;
}

export type CompareMode = "before" | "last_year";

function compareModeFrom(c: Context): CompareMode {
  return c.req.query("compare") === "last_year" ? "last_year" : "before";
}

/** The period to compare with: the one before, or the same dates a year earlier. */
export function compareFor(p: ReportPeriod, mode: CompareMode, today: string): ReportPeriod {
  if (mode !== "last_year") return comparePeriod(p, today);
  const from = addMonths(p.from, -12);
  const to = addMonths(p.to, -12);
  return { kind: p.kind, from, to, fullTo: addMonths(p.fullTo, -12) };
}

/** Run jobs a few at a time so one report never floods the database. */
async function inBatches<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  }
  return out;
}

function n(v: unknown): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

function round2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

// ── Money (Business, Year end) ──────────────────────────────────────────

/** Money in by platform after platform fees (adds up to fares + tips). */
function platformIncome(rows: FinanceTotalsPlatform[]): Array<{ name: string; amount: number }> {
  const out: Array<{ name: string; amount: number }> = [];
  for (const r of rows || []) {
    const explicit = n(r.explicitFees);
    const fees = explicit > 0 ? explicit : n(r.impliedFees);
    const amount = round2(n(r.fareGross) + n(r.tips) - fees);
    if (Math.abs(amount) < 0.005) continue;
    out.push({ name: String(r.platform || "Other"), amount });
  }
  return out.sort((a, b) => b.amount - a.amount);
}

export type SliceWithCategories = ReportBusinessSlice & {
  platforms: FinanceTotalsPlatform[];
  categories: Array<{ kind: string; category: string; amount: number }>;
};

export async function loadBusinessSlice(
  orgId: string,
  from: string,
  to: string,
  serviceLine: string | null,
): Promise<SliceWithCategories> {
  // The toll cost does not need the week read: start both together (one round trip less per slice,
  // and the Reports screen reads up to 7 slices). Totals still waits for the week read's covered ids.
  const [weekRead, tollFleetCost, tollFleetRebatesMinor] = await Promise.all([
    loadBusinessFinanceWeekRead(orgId, from, to, serviceLine),
    loadTollFleetCost(orgId, from, to, serviceLine),
    loadTollFleetRebatesMinor(orgId, from, to, serviceLine),
  ]);
  const { data, error } = await getServiceClient().rpc("svc_business_finance_totals", {
    p_org: orgId,
    p_from: from,
    p_to: to,
    p_service_line: serviceLine,
    p_covered_ids: weekRead.coveredSourceIds.length ? weekRead.coveredSourceIds : null,
  });
  if (error) throw new Error(`business totals failed: ${error.message}`);
  const totals = data as FinanceTotals & {
    categories?: Array<{ kind: string; category: string; amount: number }>;
    coveredCategories?: Record<string, string>;
  };
  const s = buildBusinessFinanceSummary({
    from, to, totals, weekRead, tollFleetCost, tollFleetRebatesMinor,
  });
  return {
    from,
    to,
    moneyIn: { ...s.moneyIn, byPlatform: platformIncome(totals.platforms || []) },
    moneyOut: s.moneyOut,
    profit: s.profit,
    driverCash: s.driverCash,
    platforms: totals.platforms || [],
    categories: withSpreadBillCategories(
      (totals.categories || []).map((c) => ({
        kind: String(c.kind || ""),
        category: String(c.category || ""),
        amount: round2(n(c.amount)),
      })),
      weekRead.coverageByBill,
      totals.coveredCategories,
    ),
  };
}

function trendPoint(p: ReportPeriod, s: ReportBusinessSlice): ReportTrendPoint {
  return {
    label: shortPeriodLabel(p),
    from: p.from,
    to: p.to,
    moneyIn: s.moneyIn.total,
    moneyOut: s.moneyOut.total,
    profit: s.profit.fleetProfit,
  };
}

// ── Checked weeks ───────────────────────────────────────────────────────

type WeekState = { week: string; closed: boolean; finished: boolean };

/** Which weeks that start inside [from, to] are closed (fuel, tolls and earnings all sealed). */
export async function weekStates(orgId: string, from: string, to: string, today: string): Promise<WeekState[]> {
  const weeks = weekStartsIn(from, to);
  if (!weeks.length) return [];
  // public.week_statements is the readable copy of ledger.week_statements (the ledger schema is not exposed).
  // The server returns at most 1,000 rows a call, so read 4 weeks at a time (org + week range, no OFFSET).
  const data: Array<Record<string, unknown>> = [];
  for (let i = 0; i < weeks.length; i += 4) {
    const chunk = weeks.slice(i, i + 4);
    const { data: rows, error } = await getServiceClient()
      .from("week_statements")
      .select("kind, driver_id, week_key, version, status")
      .eq("organization_id", orgId)
      .gte("week_key", chunk[0])
      .lte("week_key", chunk[chunk.length - 1])
      .limit(1000);
    if (error) throw new Error(`week statements failed: ${error.message}`);
    if ((rows || []).length >= 1000) throw new Error("week statements: too many rows to read safely");
    data.push(...((rows || []) as Array<Record<string, unknown>>));
  }
  const facts: StatementFact[] = (data || []).map((row) => ({
    kind: String((row as { kind?: string }).kind || ""),
    driverId: String((row as { driver_id?: string }).driver_id || ""),
    weekKey: ymd((row as { week_key?: string }).week_key),
    version: Number((row as { version?: number }).version) || 1,
    status: String((row as { status?: string }).status || ""),
    amountsMinor: {},
  }));
  const latest = latestStatements(facts);
  return weeks.map((week) => ({
    week,
    closed: periodSealStatus(latest, [week]) === "Closed",
    finished: addDays(week, 6) < today,
  }));
}

export type ReportStatus = {
  state: "checked" | "draft" | "in_progress" | "empty";
  openWeeks: string[];
  weeks: number;
};

export function statusFromWeeks(p: ReportPeriod, states: WeekState[]): ReportStatus {
  const openWeeks = states.filter((w) => w.finished && !w.closed).map((w) => w.week);
  const running = p.to !== p.fullTo || states.some((w) => !w.finished);
  const state = openWeeks.length ? "draft" : running ? "in_progress" : states.length ? "checked" : "empty";
  return { state, openWeeks, weeks: states.length };
}

function businessAttention(status: ReportStatus, slice: ReportBusinessSlice): ReportAttention[] {
  const out: ReportAttention[] = [];
  if (status.openWeeks.length === 1) {
    out.push({
      key: "open-week",
      tone: "amber",
      icon: "calendar",
      text: `Week of ${dayLabel(status.openWeeks[0])} is not closed yet`,
      button: "Open Week Reconciliation",
      page: "week-reconciliation",
    });
  } else if (status.openWeeks.length > 1) {
    out.push({
      key: "open-week",
      tone: "amber",
      icon: "calendar",
      text: `${status.openWeeks.length} weeks are not closed yet (from ${dayLabel(status.openWeeks[0])})`,
      button: "Open Week Reconciliation",
      page: "week-reconciliation",
    });
  }
  if (slice.driverCash.stillHeld > 0.005) {
    const who = slice.driverCash.drivers === 1 ? "1 driver" : `${slice.driverCash.drivers} drivers`;
    out.push({
      key: "driver-cash",
      tone: "blue",
      icon: "wallet",
      text: `J$${Math.round(slice.driverCash.stillHeld).toLocaleString("en-US")} cash is still with ${who}`,
      button: "Open Driver Settlements",
      page: "driver-settlements",
    });
  }
  return out;
}

/** One period's headline numbers, for the little trend lines on each tab. */
export function opsTotals(o: ReportOps) {
  const sum = <T>(xs: T[], f: (x: T) => number) => round2(xs.reduce((s, x) => s + n(f(x)), 0));
  const km = sum(o.vehicles, (v) => v.km);
  const costs = sum(o.vehicles, (v) => n(v.fuelSpend) + n(v.tollPaid) - n(v.tollRefunded) + n(v.maintenance));
  const moneyIn = sum(o.vehicles, (v) => v.moneyIn);
  const active = o.vehicles.filter((v) => n(v.trips) > 0 || n(v.moneyIn) > 0).length;
  const litres = n(o.fuel.litres);
  return {
    profitPerCar: active ? round2((moneyIn - costs) / active) : 0,
    costPerKm: km > 0 ? round2(costs / km) : 0,
    km,
    offRoadDays: sum(o.vehicles, (v) => v.offRoadDays),
    trips: sum(o.drivers, (d) => d.trips),
    driverMoneyIn: sum(o.drivers, (d) => d.moneyIn),
    driverShare: sum(o.drivers, (d) => d.driverShare),
    stillOwed: sum(o.drivers, (d) => d.stillOwed),
    fuelSpend: round2(n(o.fuel.loggedSpend)),
    litres: round2(litres),
    kmPerLitre: litres > 0 ? Math.round((km / litres) * 10) / 10 : 0,
    tollPasses: n(o.tolls.passes),
    tollPaid: round2(n(o.tolls.paid)),
    tollRefunded: round2(n(o.tolls.refunded)),
    maintenance: round2(n(o.maintenance.spend)),
    jobsDone: n(o.maintenance.jobsDone),
  };
}

// ── Builders (shared by the screen routes, export and emails) ───────────

export async function buildBusiness(
  orgId: string,
  p: ReportPeriod,
  serviceLine: string | null,
  today: string,
  mode: CompareMode = "before",
): Promise<ReportBusiness & { status: ReportStatus }> {
  const cmp = compareFor(p, mode, today);
  const trend = trendPeriods(p, 6, today);
  const [current, compare, states] = await Promise.all([
    loadBusinessSlice(orgId, p.from, p.to, serviceLine),
    loadBusinessSlice(orgId, cmp.from, cmp.to, serviceLine),
    weekStates(orgId, p.from, p.to, today),
  ]);
  const earlier = await inBatches(trend.slice(0, -1), 3, async (tp) => {
    if (tp.from === cmp.from && tp.to === cmp.to) return trendPoint(tp, compare);
    return trendPoint(tp, await loadBusinessSlice(orgId, tp.from, tp.to, serviceLine));
  });
  const status = statusFromWeeks(p, states);
  return {
    current,
    compare,
    trend: [...earlier, trendPoint(p, current)],
    openWeeks: status.openWeeks,
    attention: businessAttention(status, current),
    status,
  };
}

export async function loadOps(
  orgId: string,
  from: string,
  to: string,
  serviceLine: string | null,
): Promise<ReportOps> {
  const { data, error } = await getServiceClient().rpc("svc_fleet_report_ops", {
    p_org: orgId,
    p_from: from,
    p_to: to,
    p_service_line: serviceLine,
  });
  if (error) throw new Error(`report totals failed: ${error.message}`);
  return normaliseOps(data);
}

export async function buildOps(
  orgId: string,
  p: ReportPeriod,
  serviceLine: string | null,
  today: string,
  mode: CompareMode = "before",
) {
  const cmp = compareFor(p, mode, today);
  const [current, compare] = await Promise.all([
    loadOps(orgId, p.from, p.to, serviceLine),
    loadOps(orgId, cmp.from, cmp.to, serviceLine),
  ]);
  return { current, compare };
}

export async function buildYear(orgId: string, year: string, serviceLine: string | null, today: string) {
  const months = monthsOfYear(year, today);
  if (!months.length) throw new Error("That year has not started yet.");
  const yearPeriod = periodContaining("year", `${year}-01-01`, today);
  const [total, states] = await Promise.all([
    loadBusinessSlice(orgId, yearPeriod.from, yearPeriod.to, serviceLine),
    weekStates(orgId, yearPeriod.from, yearPeriod.to, today),
  ]);
  const monthSlices = await inBatches(months, 3, (m) => loadBusinessSlice(orgId, m.from, m.to, serviceLine));
  return {
    year,
    from: yearPeriod.from,
    to: yearPeriod.to,
    running: yearPeriod.to !== yearPeriod.fullTo,
    total,
    months: months.map((m, i) => ({ ...trendPoint(m, monthSlices[i]), running: m.to !== m.fullTo })),
    status: statusFromWeeks(yearPeriod, states),
  };
}

export async function orgName(orgId: string): Promise<string> {
  const { data } = await getServiceClient().from("organizations").select("name").eq("id", orgId).maybeSingle();
  return String((data as { name?: string } | null)?.name || "Your fleet");
}

/** How this company's plan names profit, and what its reports leave out. */
export async function reportPlan(orgId: string): Promise<NonNullable<ReportBundle["plan"]>> {
  const look = await planLook(orgId);
  if (look.on("driver_pay")) return { profit: profitWords(look.on), has: look.has };
  const { data, error } = await getServiceClient().from("organizations").select("service_lines").eq("id", orgId).maybeSingle();
  if (error) throw new Error(error.message);
  const lines = (data as { service_lines?: string[] } | null)?.service_lines ?? [];
  return { profit: profitWords(look.on, lines.length === 1 && lines[0] === "rental"), has: look.has };
}

export async function buildBundle(
  orgId: string,
  p: ReportPeriod,
  asked: ReportTab[],
  serviceLine: string | null,
  today: string,
): Promise<ReportBundle> {
  const plan = await reportPlan(orgId);
  const inPlan = asked.filter((t) => !["fuel", "tolls", "maintenance"].includes(t) || plan.has(t));
  const tabs: ReportTab[] = inPlan.length ? inPlan : ["business"];
  const wantsOps = tabs.some((t) => t !== "business" && t !== "year");
  const [business, ops, year, fleet] = await Promise.all([
    tabs.includes("business") ? buildBusiness(orgId, p, serviceLine, today) : Promise.resolve(null),
    wantsOps ? buildOps(orgId, p, serviceLine, today) : Promise.resolve(null),
    tabs.includes("year") ? buildYear(orgId, p.to.slice(0, 4), serviceLine, today) : Promise.resolve(null),
    orgName(orgId),
  ]);
  let carOps: ReportOpsPair | null = null;
  if (ops && tabs.includes("cars")) {
    const cmp = comparePeriod(p, today);
    const [now, before] = business
      ? [business.current.moneyOut.fuel, business.compare.moneyOut.fuel]
      : await Promise.all([
        loadBusinessSlice(orgId, p.from, p.to, serviceLine).then((s) => s.moneyOut.fuel),
        loadBusinessSlice(orgId, cmp.from, cmp.to, serviceLine).then((s) => s.moneyOut.fuel),
      ]);
    carOps = allocatePair(ops, now, before);
  }
  let status = business?.status ?? null;
  if (!status) status = statusFromWeeks(p, await weekStates(orgId, p.from, p.to, today));
  return {
    fleetName: fleet,
    period: p,
    title: periodTitle(p),
    compareTitle: periodTitle(comparePeriod(p, today)),
    madeOn: today,
    status,
    tabs,
    business,
    ops,
    carOps,
    year,
    plan,
  };
}

function parseTabs(raw: string): ReportTab[] {
  const wanted = String(raw || "business").split(",").map((t) => t.trim()).filter(Boolean);
  const tabs = REPORT_TABS.filter((t) => wanted.includes(t));
  return tabs.length ? tabs : ["business"];
}

// ── Scheduled emails ────────────────────────────────────────────────────

type ScheduleRow = {
  id: string;
  organization_id: string;
  name: string;
  frequency: ScheduleFrequency;
  send_day: number | null;
  send_date: string | null;
  send_time: string;
  covers: "previous" | "year_to_date";
  tabs: string[];
  recipients: string[];
  paused: boolean;
  last_sent_at: string | null;
  last_status: string | null;
  last_error: string | null;
  next_run_at: string | null;
};

const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

function timingOf(row: Pick<ScheduleRow, "frequency" | "send_day" | "send_date" | "send_time" | "covers">): ScheduleTiming {
  return {
    frequency: row.frequency,
    sendDay: row.send_day,
    sendDate: row.send_date ? String(row.send_date).slice(0, 10) : null,
    sendTime: String(row.send_time || "07:00").slice(0, 5),
    covers: row.covers === "year_to_date" ? "year_to_date" : "previous",
  };
}

function scheduleOut(row: ScheduleRow) {
  return {
    id: row.id,
    name: row.name,
    frequency: row.frequency,
    sendDay: row.send_day,
    sendDate: row.send_date ? String(row.send_date).slice(0, 10) : null,
    sendTime: String(row.send_time || "07:00").slice(0, 5),
    covers: row.covers,
    tabs: parseTabs((row.tabs || []).join(",")),
    recipients: row.recipients || [],
    paused: row.paused,
    lastSentAt: row.last_sent_at,
    lastStatus: row.last_status,
    lastError: row.last_error,
    nextRunAt: row.paused ? null : row.next_run_at,
  };
}

/** Check and clean a schedule from the screen. Returns an error sentence or the row fields. */
export function cleanSchedule(body: Record<string, unknown>):
  | { error: string }
  | { row: Omit<ScheduleRow, "id" | "organization_id" | "last_sent_at" | "last_status" | "last_error" | "next_run_at"> } {
  const name = String(body.name || "").trim().slice(0, 80);
  if (!name) return { error: "Give the schedule a name." };
  const frequency = String(body.frequency || "") as ScheduleFrequency;
  if (!["weekly", "monthly", "quarterly", "once"].includes(frequency)) return { error: "Pick how often to send it." };
  const sendTime = String(body.sendTime || "07:00").slice(0, 5);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(sendTime)) return { error: "Pick a time to send it." };
  let sendDay: number | null = null;
  let sendDate: string | null = null;
  if (frequency === "weekly") {
    sendDay = Number(body.sendDay);
    if (!Number.isInteger(sendDay) || sendDay < 1 || sendDay > 7) return { error: "Pick the day of the week." };
  } else if (frequency === "once") {
    sendDate = ymd(body.sendDate);
    if (!YMD_RE.test(sendDate)) return { error: "Pick the day to send it." };
  } else {
    sendDay = Number(body.sendDay);
    if (!Number.isInteger(sendDay) || sendDay < 1 || sendDay > 28) return { error: "Pick a day of the month from 1 to 28." };
  }
  const covers = body.covers === "year_to_date" ? "year_to_date" : "previous";
  const tabs = parseTabs(Array.isArray(body.tabs) ? body.tabs.join(",") : String(body.tabs || ""));
  const recipients = [...new Set((Array.isArray(body.recipients) ? body.recipients : [])
    .map((e) => String(e || "").trim().toLowerCase())
    .filter(Boolean))];
  if (!recipients.length) return { error: "Add at least one email address." };
  if (recipients.length > 10) return { error: "Send to 10 email addresses at most." };
  const bad = recipients.find((e) => !EMAIL_RE.test(e));
  if (bad) return { error: `"${bad}" is not an email address.` };
  if (frequency === "once" && body.paused !== true) {
    const when = nextRunAt({ frequency, sendDay, sendDate, sendTime, covers }, new Date().toISOString());
    if (!when) return { error: "That day has already passed. Pick a later day." };
  }
  return {
    row: {
      name,
      frequency,
      send_day: sendDay,
      send_date: sendDate,
      send_time: sendTime,
      covers,
      tabs,
      recipients,
      paused: body.paused === true,
    },
  };
}

function emailFrom(): string {
  const raw = (Deno.env.get("REPORTS_EMAIL_FROM") || Deno.env.get("RESEND_FROM") || Deno.env.get("SMTP_FROM") || "").trim();
  return raw || "Roam Fleet <noreply@roam-s.co>";
}

function resendKey(): string {
  const direct = (Deno.env.get("RESEND_API_KEY") || "").trim();
  if (direct) return direct;
  const host = Deno.env.get("SMTP_HOST") || "";
  const pass = (Deno.env.get("SMTP_PASS") || "").trim();
  return host.includes("resend.com") && pass.startsWith("re_") ? pass : "";
}

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

async function sendReportEmail(opts: {
  to: string[];
  subject: string;
  html: string;
  text: string;
  filename: string;
  pdf: Uint8Array;
}): Promise<{ sent: boolean; reason?: string }> {
  const key = resendKey();
  if (!key) return { sent: false, reason: "Email is not set up on the server yet." };
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: emailFrom(),
      to: opts.to,
      subject: opts.subject,
      html: opts.html,
      text: opts.text,
      attachments: [{ filename: opts.filename, content: toBase64(opts.pdf) }],
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    let reason = body || res.statusText;
    try {
      const parsed = JSON.parse(body) as { message?: string };
      if (parsed.message) reason = parsed.message;
    } catch {
      // keep raw text
    }
    return { sent: false, reason: reason.slice(0, 300) };
  }
  return { sent: true };
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]!));
}

export async function runSchedule(row: ScheduleRow, nowIso: string): Promise<{ sent: boolean; reason?: string }> {
  const timing = timingOf(row);
  const period = scheduleCovers(timing, nowIso);
  const today = jamaicaDay(nowIso);
  const bundle = await buildBundle(row.organization_id, period, parseTabs((row.tabs || []).join(",")), null, today);
  const pdf = await buildReportPdf(bundle);
  const draft = bundle.status.state === "draft";
  const subject = `${row.name}: ${bundle.title}${draft ? " (draft)" : ""}`;
  const line = draft
    ? `${bundle.status.openWeeks.length} week(s) in this period are not closed yet, so the report is marked DRAFT.`
    : "All weeks in this period are checked.";
  return sendReportEmail({
    to: row.recipients,
    subject,
    filename: `Roam Fleet report ${bundle.period.from} to ${bundle.period.to}.pdf`,
    pdf,
    text: `${bundle.fleetName}\n${bundle.title}\n${line}\nThe report is attached as a PDF.`,
    html: `<p><strong>${escapeHtml(bundle.fleetName)}</strong></p><p>${escapeHtml(bundle.title)}</p><p>${escapeHtml(line)}</p><p>The report is attached as a PDF.</p>`,
  });
}

function cronAuthorized(c: Context): boolean {
  const secret = Deno.env.get("FLEET_CRON_SECRET") || Deno.env.get("CRON_SECRET") || "";
  if (!secret) return false;
  return (c.req.header("X-Fleet-Cron-Secret") || c.req.header("x-fleet-cron-secret") || "") === secret;
}

// ── Routes ──────────────────────────────────────────────────────────────

function fail(c: Context, err: unknown, where: string) {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[reports] ${where} failed`, message);
  return c.json({ error: message }, 500);
}

export function registerReportsRoutes(app: Hono) {
  const view = [requireAuth(), requireAnyPermission("reports.view", "reports.export")] as const;
  const manage = [requireAuth(), requireAnyPermission("reports.export")] as const;

  // Business tab: this period, the one before, 6-period profit trend, checked weeks.
  app.get(`${PREFIX}/business`, ...view, async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId) return c.json({ error: "ORG_REQUIRED" }, 400);
    const today = todayJamaica();
    const p = periodFromQuery(c, today);
    if (!p) return c.json({ error: "Pick a start and end day, no more than 400 days apart." }, 400);
    try {
      return c.json({ success: true, data: await buildBusiness(orgId, p, scopeFrom(c), today, compareModeFrom(c)) });
    } catch (err) {
      return fail(c, err, "business");
    }
  });

  // Cars, Drivers, Fuel, Tolls, Maintenance: one database answer for the period and the one before.
  app.get(`${PREFIX}/ops`, ...view, async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId) return c.json({ error: "ORG_REQUIRED" }, 400);
    const today = todayJamaica();
    const p = periodFromQuery(c, today);
    if (!p) return c.json({ error: "Pick a start and end day, no more than 400 days apart." }, 400);
    try {
      const [pair, states] = await Promise.all([
        buildOps(orgId, p, scopeFrom(c), today, compareModeFrom(c)),
        weekStates(orgId, p.from, p.to, today),
      ]);
      return c.json({ success: true, data: { ...pair, status: statusFromWeeks(p, states) } });
    } catch (err) {
      return fail(c, err, "ops");
    }
  });

  // Cars tab trend: cost per km for each car over the last 6 periods.
  app.get(`${PREFIX}/ops-trend`, ...view, async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId) return c.json({ error: "ORG_REQUIRED" }, 400);
    const today = todayJamaica();
    const p = periodFromQuery(c, today);
    if (!p) return c.json({ error: "Pick a start and end day, no more than 400 days apart." }, 400);
    try {
      const periods = trendPeriods(p, 6, today);
      const raw = await inBatches(periods, 3, (tp) => loadOps(orgId, tp.from, tp.to, scopeFrom(c)));
      // Car costs use the fuel the business paid, shared by each car's logged fuel.
      const fuel = await inBatches(periods, 3, async (tp) =>
        (await loadBusinessSlice(orgId, tp.from, tp.to, scopeFrom(c))).moneyOut.fuel);
      const rows = raw.map((o, i) => allocateFuel(o, fuel[i]));
      const points = periods.map((tp, i) => ({
        label: shortPeriodLabel(tp),
        from: tp.from,
        to: tp.to,
        totals: opsTotals(rows[i]),
        cars: rows[i].vehicles.map((v) => {
          const costs = n(v.fuelSpend) + n(v.tollPaid) - n(v.tollRefunded) + n(v.maintenance);
          return {
            id: v.id,
            plate: v.plate,
            profit: round2(n(v.moneyIn) - costs),
            costPerKm: n(v.km) > 0 ? round2(costs / n(v.km)) : null,
          };
        }),
      }));
      return c.json({ success: true, data: { points } });
    } catch (err) {
      return fail(c, err, "ops-trend");
    }
  });

  // Year end tab: the year so far, month by month, plus the statement lines.
  app.get(`${PREFIX}/year`, ...view, async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId) return c.json({ error: "ORG_REQUIRED" }, 400);
    const year = String(c.req.query("year") || "").slice(0, 4);
    if (!/^\d{4}$/.test(year)) return c.json({ error: "year is required" }, 400);
    try {
      return c.json({ success: true, data: await buildYear(orgId, year, scopeFrom(c), todayJamaica()) });
    } catch (err) {
      return fail(c, err, "year");
    }
  });

  // Period picker: the last 12 periods of a kind, each with its checked state.
  app.get(`${PREFIX}/periods`, ...view, async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId) return c.json({ error: "ORG_REQUIRED" }, 400);
    const kind = String(c.req.query("kind") || "month") as ReportPeriodKind;
    if (!["week", "month", "quarter", "year"].includes(kind)) return c.json({ error: "kind is required" }, 400);
    const today = todayJamaica();
    const count = kind === "year" ? 3 : kind === "quarter" ? 6 : 12;
    try {
      let p = periodContaining(kind as Exclude<ReportPeriodKind, "custom">, today, today);
      const periods: ReportPeriod[] = [];
      for (let i = 0; i < count; i++) {
        periods.push(p);
        p = shiftPeriod(p, -1, today);
      }
      const oldest = periods[periods.length - 1];
      const states = await weekStates(orgId, oldest.from, today, today);
      const items = periods.map((pp) => {
        const inside = states.filter((w) => w.week >= pp.from && w.week <= pp.to);
        return { kind: pp.kind, from: pp.from, to: pp.to, fullTo: pp.fullTo, title: periodTitle(pp), status: statusFromWeeks(pp, inside) };
      });
      return c.json({ success: true, data: { items } });
    } catch (err) {
      return fail(c, err, "periods");
    }
  });

  // Export: a real PDF or CSV file of the tabs asked for.
  app.get(`${PREFIX}/export`, ...manage, async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId) return c.json({ error: "ORG_REQUIRED" }, 400);
    const today = todayJamaica();
    const p = periodFromQuery(c, today);
    if (!p) return c.json({ error: "Pick a start and end day, no more than 400 days apart." }, 400);
    const format = String(c.req.query("format") || "pdf");
    try {
      const bundle = await buildBundle(orgId, p, parseTabs(String(c.req.query("tabs") || "")), scopeFrom(c), today);
      const base = `Roam Fleet report ${p.from} to ${p.to}`;
      if (format === "csv") {
        return new Response(buildReportCsv(bundle), {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="${base}.csv"`,
          },
        });
      }
      const pdf = await buildReportPdf(bundle);
      return new Response(pdf as unknown as BodyInit, {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${base}.pdf"`,
        },
      });
    } catch (err) {
      return fail(c, err, "export");
    }
  });

  // Scheduled emails.
  app.get(`${PREFIX}/schedules`, ...view, async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId) return c.json({ error: "ORG_REQUIRED" }, 400);
    const { data, error } = await getServiceClient()
      .from("fleet_report_schedules")
      .select("*")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: true })
      .limit(50);
    if (error) return fail(c, error.message, "schedules list");
    return c.json({ success: true, items: (data || []).map((r) => scheduleOut(r as ScheduleRow)) });
  });

  app.post(`${PREFIX}/schedules`, ...manage, async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId) return c.json({ error: "ORG_REQUIRED" }, 400);
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const clean = cleanSchedule(body);
    if ("error" in clean) return c.json({ error: clean.error }, 400);
    const user = c.get("rbacUser") as RbacUser | undefined;
    const nowIso = new Date().toISOString();
    const { data, error } = await getServiceClient()
      .from("fleet_report_schedules")
      .insert({
        ...clean.row,
        organization_id: orgId,
        created_by: user?.userId ?? null,
        next_run_at: clean.row.paused ? null : nextRunAt(timingOf(clean.row), nowIso),
      })
      .select("*")
      .single();
    if (error) return fail(c, error.message, "schedule create");
    return c.json({ success: true, item: scheduleOut(data as ScheduleRow) });
  });

  app.patch(`${PREFIX}/schedules/:id`, ...manage, async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId) return c.json({ error: "ORG_REQUIRED" }, 400);
    const id = c.req.param("id");
    const sb = getServiceClient();
    const { data: existing } = await sb
      .from("fleet_report_schedules")
      .select("*")
      .eq("organization_id", orgId)
      .eq("id", id)
      .maybeSingle();
    if (!existing) return c.json({ error: "That schedule no longer exists." }, 404);
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const merged = { ...scheduleOut(existing as ScheduleRow), ...body };
    const clean = cleanSchedule(merged as Record<string, unknown>);
    if ("error" in clean) return c.json({ error: clean.error }, 400);
    const nowIso = new Date().toISOString();
    const { data, error } = await sb
      .from("fleet_report_schedules")
      .update({
        ...clean.row,
        next_run_at: clean.row.paused ? null : nextRunAt(timingOf(clean.row), nowIso),
        updated_at: nowIso,
      })
      .eq("organization_id", orgId)
      .eq("id", id)
      .select("*")
      .single();
    if (error) return fail(c, error.message, "schedule update");
    return c.json({ success: true, item: scheduleOut(data as ScheduleRow) });
  });

  app.delete(`${PREFIX}/schedules/:id`, ...manage, async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId) return c.json({ error: "ORG_REQUIRED" }, 400);
    const { error } = await getServiceClient()
      .from("fleet_report_schedules")
      .delete()
      .eq("organization_id", orgId)
      .eq("id", c.req.param("id"));
    if (error) return fail(c, error.message, "schedule delete");
    return c.json({ success: true });
  });

  // Cron (every 15 minutes): send what is due. No login; the shared secret instead.
  app.post(`${PREFIX}/schedules/run`, async (c: Context) => {
    if (!cronAuthorized(c)) return c.json({ error: "Unauthorized" }, 401);
    const nowIso = new Date().toISOString();
    const sb = getServiceClient();
    const notTheirs = [...await planSkips("emailed_reports", true)];
    let due = sb
      .from("fleet_report_schedules")
      .select("*")
      .eq("paused", false)
      .not("next_run_at", "is", null)
      .lte("next_run_at", nowIso);
    if (notTheirs.length) due = due.not("organization_id", "in", `(${notTheirs.join(",")})`);
    const { data, error } = await due
      .order("next_run_at", { ascending: true })
      // Few per run: a run cut off by the time limit must not lose emails (cron runs every 15 min).
      .limit(2);
    if (error) return fail(c, error.message, "schedules run");
    const results: Array<{ id: string; sent: boolean; reason?: string }> = [];
    for (const raw of data || []) {
      const row = raw as ScheduleRow;
      // Move next_run_at first so a slow or failed send is never sent twice.
      const next = nextRunAt(timingOf(row), nowIso);
      const { data: claimed } = await sb
        .from("fleet_report_schedules")
        .update({ next_run_at: next, updated_at: nowIso })
        .eq("id", row.id)
        .eq("next_run_at", row.next_run_at)
        .select("id");
      if (!claimed?.length) continue;
      let result: { sent: boolean; reason?: string };
      try {
        result = await runSchedule(row, nowIso);
      } catch (err) {
        result = { sent: false, reason: err instanceof Error ? err.message : String(err) };
      }
      // A failed send tries again an hour later, up to 3 times, then waits for the next period.
      const tries = Number(/^retry:(\d+)$/.exec(String(row.last_status || ""))?.[1] || 0) + 1;
      const retry = !result.sent && tries <= 3 ? new Date(Date.now() + 3600_000).toISOString() : null;
      await sb
        .from("fleet_report_schedules")
        .update({
          ...(retry ? { next_run_at: retry } : {}),
          last_sent_at: result.sent ? nowIso : row.last_sent_at,
          last_status: result.sent ? "sent" : retry ? `retry:${tries}` : "failed",
          last_error: result.sent ? null : (result.reason || "Not sent").slice(0, 300),
          paused: row.frequency === "once" && result.sent ? true : row.paused,
          updated_at: new Date().toISOString(),
        })
        .eq("id", row.id);
      results.push({ id: row.id, ...result });
    }
    return c.json({ success: true, ran: results.length, results });
  });
}
