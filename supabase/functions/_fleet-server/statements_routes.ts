/**
 * Financial statements — fleet-ops /business-finance/statements/* (docs/financial-statements-plan.md).
 *
 * Build step 1: Profit & Loss + Notes. Money comes from the same database answer the
 * Business Finance Overview and Reports use (loadBusinessSlice → svc_business_finance_totals),
 * always one company and one date range; the server lays out the statement lines.
 */
import type { Context, Hono } from "npm:hono@4.3.11";
import { getServiceClient } from "./service_client.ts";
import { getOrgId } from "./org_scope.ts";
import { requireAnyPermission, requireAuth } from "./rbac_middleware.ts";
import { OPS_HTTP_PREFIX } from "./ops_http_prefix.ts";
import { compareFor, loadBusinessSlice, orgName, reportPlan, statusFromWeeks, weekStates, type SliceWithCategories } from "./reports_routes.ts";
import {
  daysBetween,
  dayLabel,
  jamaicaDay,
  periodFromParams,
  periodTitle,
  YMD_RE,
  type ReportPeriod,
} from "../../../packages/finance-core/src/reportPeriods.ts";
import { profitLine } from "../../../packages/finance-core/src/profitWords.ts";
import { buildProfitLoss, type PnlPeriodInput } from "../../../packages/finance-core/src/statements/profitLoss.ts";
import { buildStatementNotes } from "../../../packages/finance-core/src/statements/notes.ts";
import { loanBalance } from "../../../packages/finance-core/src/statements/assets.ts";
import {
  buildSetupView,
  cleanAsset,
  cleanBooks,
  cleanLoan,
  cleanInsuranceShare,
  cleanOwnerMoney,
  normaliseSetup,
  setupCostsBetween,
  type SetupRaw,
} from "../../../packages/finance-core/src/statements/setup.ts";

const PREFIX = `${OPS_HTTP_PREFIX}/business-finance/statements`;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function ymd(v: unknown): string {
  return String(v || "").slice(0, 10);
}

export function periodFromQuery(c: Context, today: string): ReportPeriod | null {
  const from = ymd(c.req.query("from"));
  const to = ymd(c.req.query("to"));
  if (!YMD_RE.test(from) || !YMD_RE.test(to) || to < from) return null;
  const p = periodFromParams(String(c.req.query("period") || "custom"), from, to, today);
  if (p.kind === "custom") return daysBetween(from, to) > 400 ? null : { ...p, from, to, fullTo: to };
  return p;
}

export function toInput(s: SliceWithCategories, setup: SetupRaw): PnlPeriodInput {
  const costs = setupCostsBetween(setup, s.from, s.to);
  return {
    platforms: s.platforms,
    categories: s.categories,
    moneyIn: s.moneyIn,
    moneyOut: s.moneyOut,
    profit: s.profit,
    depreciation: costs.depreciation,
    loanInterest: costs.loanInterest,
    insuranceShare: costs.insuranceShare,
    carSaleGain: costs.carSaleGain,
  };
}

export async function buildProfitLossReport(orgId: string, p: ReportPeriod, today: string, compareMode: "before" | "last_year") {
  const cmp = compareFor(p, compareMode, today);
  const [cur, prev, states, fleetName, setup] = await Promise.all([
    loadBusinessSlice(orgId, p.from, p.to, null),
    loadBusinessSlice(orgId, cmp.from, cmp.to, null),
    weekStates(orgId, p.from, p.to, today),
    orgName(orgId),
    loadSetup(orgId),
  ]);
  const status = statusFromWeeks(p, states);
  const { profit: words } = await reportPlan(orgId);
  const made = buildProfitLoss(toInput(cur, setup), toInput(prev, setup));
  const statement = { ...made, sections: made.sections.map((s) => ({ ...s, total: { ...s.total, label: profitLine(s.total.label, words) } })) };
  const view = buildSetupView(setup, today);
  const notes = buildStatementNotes({
    fleetName,
    booksStart: view.booksStart,
    periodLabel: periodTitle(p),
    status,
    driverCash: cur.driverCash,
    asAt: p.to,
    dayLabel: (d: string) => `${dayLabel(d)} ${d.slice(0, 4)}`,
    cars: setup.assets
      .filter((a) => a.boughtOn <= p.to && !(a.disposedOn && a.disposedOn < p.from))
      .map((a) => ({ plate: a.label, price: a.price, bought: a.boughtOn })),
    loans: setup.loans
      .filter((l) => l.startOn <= p.to)
      .map((l) => ({ lender: l.lender, owed: loanBalance(l, p.to) })),
    lines: statement.sections.flatMap((s) => s.lines.map((l) => ({ label: l.label, amount: l.amount, compare: l.compare }))),
    compareTitle: cmp.kind === "custom" ? `${dayLabel(cmp.from)} ${cmp.from.slice(0, 4)} to ${dayLabel(cmp.to)} ${cmp.to.slice(0, 4)}` : periodTitle(cmp),
  });
  return {
    fleetName,
    words,
    period: p,
    title: periodTitle(p),
    compare: { period: cmp, title: periodTitle(cmp) },
    status,
    statement,
    driverCash: cur.driverCash,
    notes,
  };
}

/** Set up rows for one company: books, car prices, loans, owner money, cars and bank accounts. */
export async function loadSetup(orgId: string): Promise<SetupRaw> {
  if (!UUID_RE.test(orgId)) return normaliseSetup({});
  const { data, error } = await getServiceClient().rpc("svc_fs_setup_get", { p_org: orgId });
  if (error) throw new Error(`statement setup failed: ${error.message}`);
  return normaliseSetup(data);
}

function fail(c: Context, err: unknown, where: string) {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[statements] ${where} failed`, message);
  return c.json({ error: message }, 500);
}

export function registerStatementsRoutes(app: Hono) {
  const view = [requireAuth(), requireAnyPermission("expenses.view", "transactions.view")] as const;
  const edit = [requireAuth(), requireAnyPermission("transactions.edit")] as const;

  // Profit & Loss for a period, the period before (or a year earlier), week status and notes.
  app.get(`${PREFIX}/profit-loss`, ...view, async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId) return c.json({ error: "ORG_REQUIRED" }, 400);
    const today = jamaicaDay(new Date().toISOString());
    const p = periodFromQuery(c, today);
    if (!p) return c.json({ error: "Pick a start and end day, no more than 400 days apart." }, 400);
    const mode = c.req.query("compare") === "last_year" ? "last_year" : "before";
    try {
      return c.json({ success: true, data: await buildProfitLossReport(orgId, p, today, mode) });
    } catch (err) {
      return fail(c, err, "profit-loss");
    }
  });

  // The owner's own note for one statement period.
  app.get(`${PREFIX}/note`, ...view, async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId || !UUID_RE.test(orgId)) return c.json({ error: "ORG_REQUIRED" }, 400);
    const from = ymd(c.req.query("from"));
    const to = ymd(c.req.query("to"));
    if (!YMD_RE.test(from) || !YMD_RE.test(to) || to < from) return c.json({ error: "from and to are required" }, 400);
    const { data, error } = await getServiceClient().rpc("svc_fs_note_get", { p_org: orgId, p_from: from, p_to: to });
    if (error) return fail(c, error, "note read");
    return c.json({ success: true, data });
  });

  app.post(`${PREFIX}/note`, ...edit, async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId || !UUID_RE.test(orgId)) return c.json({ error: "ORG_REQUIRED" }, 400);
    const body = (await c.req.json().catch(() => ({}))) as { from?: string; to?: string; body?: string };
    const from = ymd(body.from);
    const to = ymd(body.to);
    if (!YMD_RE.test(from) || !YMD_RE.test(to) || to < from) return c.json({ error: "from and to are required" }, 400);
    const text = String(body.body ?? "");
    if (text.length > 4000) return c.json({ error: "Keep the note under 4,000 characters." }, 400);
    const userId = (c.get("user") as { id?: string } | undefined)?.id;
    const { data, error } = await getServiceClient().rpc("svc_fs_note_save", {
      p_org: orgId,
      p_from: from,
      p_to: to,
      p_body: text,
      p_user: userId && UUID_RE.test(userId) ? userId : null,
    });
    if (error) return fail(c, error, "note save");
    return c.json({ success: true, data });
  });

  // ── Set up (FS-01..FS-04) ──
  app.get(`${PREFIX}/setup`, ...view, async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId || !UUID_RE.test(orgId)) return c.json({ error: "ORG_REQUIRED" }, 400);
    try {
      const today = jamaicaDay(new Date().toISOString());
      return c.json({ success: true, data: { today, ...buildSetupView(await loadSetup(orgId), today) } });
    } catch (err) {
      return fail(c, err, "setup");
    }
  });

  type Kind = "books" | "asset" | "loan" | "owner_money" | "insurance_share";
  const cleaners: Record<Kind, (b: Record<string, unknown>, today: string) => { ok: true; data: unknown } | { ok: false; error: string }> = {
    books: cleanBooks,
    asset: cleanAsset,
    loan: cleanLoan,
    owner_money: cleanOwnerMoney,
    insurance_share: cleanInsuranceShare,
  };
  const paths: Record<string, Kind> = { books: "books", car: "asset", loan: "loan", "owner-money": "owner_money", "insurance-share": "insurance_share" };

  const write = async (c: Context, kind: Kind, id: string | null, data: unknown) => {
    const orgId = getOrgId(c);
    if (!orgId || !UUID_RE.test(orgId)) return c.json({ error: "ORG_REQUIRED" }, 400);
    if (id && !UUID_RE.test(id)) return c.json({ error: "Unknown item" }, 400);
    const userId = (c.get("user") as { id?: string } | undefined)?.id;
    const { data: out, error } = await getServiceClient().rpc("svc_fs_setup_write", {
      p_org: orgId,
      p_kind: kind,
      p_id: id,
      p_data: data,
      p_user: userId && UUID_RE.test(userId) ? userId : null,
    });
    if (error) return fail(c, error, `setup ${kind}`);
    return c.json({ success: true, data: out });
  };

  // Save: POST /setup/books, /setup/car, /setup/loan, /setup/owner-money, /setup/insurance-share (body.id = edit).
  app.post(`${PREFIX}/setup/:what`, ...edit, async (c: Context) => {
    const kind = paths[c.req.param("what")];
    if (!kind) return c.json({ error: "Unknown setup item" }, 404);
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const today = jamaicaDay(new Date().toISOString());
    const clean = cleaners[kind](body, today);
    if (!clean.ok) return c.json({ error: clean.error }, 400);
    return write(c, kind, kind === "books" ? null : body.id ? String(body.id) : null, clean.data);
  });

  // Remove a car price, loan or owner-money entry.
  app.delete(`${PREFIX}/setup/:what/:id`, ...edit, async (c: Context) => {
    const kind = paths[c.req.param("what")];
    if (!kind || kind === "books") return c.json({ error: "Unknown setup item" }, 404);
    return write(c, kind, c.req.param("id"), null);
  });
}
