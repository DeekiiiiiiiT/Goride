/**
 * One read for a Business Finance period: sealed statements, real payouts,
 * courier money, and tag top-ups. Rideshare profit is not mixed with courier.
 */
import type { Context } from "npm:hono@4.3.11";
import { getServiceClient } from "./service_client.ts";
import { getOrgId } from "./org_scope.ts";
import { requireAnyPermission, requireAuth } from "./rbac_middleware.ts";
import { OPS_HTTP_PREFIX } from "./ops_http_prefix.ts";
import {
  latestStatements,
  periodSealStatus,
} from "../../../packages/finance-core/src/businessWeekFacts.ts";
import { periodKeyFor, nextPeriodAnchor } from "../../../packages/finance-core/src/periodKey.ts";
import { uberWeekNeedsStatement } from "../../../packages/finance-core/src/businessStatement.ts";
import {
  buildBusinessFinanceSummary,
  type BusinessFinanceSummary,
  type FinanceTotals,
} from "../../../packages/finance-core/src/businessFinanceSummary.ts";

const PREFIX = `${OPS_HTTP_PREFIX}/business-finance`;

function ymd(value: unknown): string {
  return String(value || "").slice(0, 10);
}

export function weekKeysBetween(startYmd: string, endYmd: string): string[] {
  const start = periodKeyFor(startYmd);
  if (!start) return [];
  const keys: string[] = [];
  let cursor: string = start;
  for (let i = 0; i < 60 && cursor <= endYmd; i++) {
    keys.push(cursor);
    cursor = nextPeriodAnchor(cursor);
  }
  return keys;
}

type WeekRead = {
  weekStatus: "Closed" | "Open";
  earningsHeld: boolean;
  companyFuelSealed: boolean;
  sealedCompanyShare: number;
  engineCompanyShare: number;
  sealedFuelSpend: number;
  sealedEarningsGross: number;
  sealedTollNet: number;
  movementPays: number;
  movementCollects: number;
  tagTopUps: number;
  courierIn: number;
  courierOut: number;
  coverageRecognised: number;
  /** This range's share of each spread bill, by bill (contract) id. */
  coverageByBill: Record<string, number>;
  coveredSourceIds: string[];
  /** Closed Driver Settlements amount the company owes. */
  closedAmountOwed: number;
  bankDeposits: number;
  /** False when nobody has confirmed what landed in the bank. */
  bankConfirmed: boolean;
};

function emptyRead(): WeekRead {
  return {
    weekStatus: "Open",
    earningsHeld: false,
    companyFuelSealed: false,
    sealedCompanyShare: 0,
    engineCompanyShare: 0,
    sealedFuelSpend: 0,
    sealedEarningsGross: 0,
    sealedTollNet: 0,
    movementPays: 0,
    movementCollects: 0,
    tagTopUps: 0,
    courierIn: 0,
    courierOut: 0,
    coverageRecognised: 0,
    coverageByBill: {},
    coveredSourceIds: [],
    closedAmountOwed: 0,
    bankDeposits: 0,
    bankConfirmed: false,
  };
}

function minor(n: unknown): number {
  return Math.round(Number(n) || 0) / 100;
}

export async function loadBusinessFinanceWeekRead(
  orgId: string,
  startYmd: string,
  endYmd: string,
  serviceLine: string | null = null,
): Promise<WeekRead> {
  const out = emptyRead();
  const weeks = weekKeysBetween(startYmd, endYmd);
  out.earningsHeld = weeks.some((week) => uberWeekNeedsStatement(week));
  const sb = getServiceClient();

  // The database adds up the sealed statements, settlement movements, fuel engine and tag
  // top-ups (CLAUDE.md ledger rule; LEDGER-06). A week that crosses the range edge counts only
  // its days inside the range, weighted by fares (LEDGER-02 / FS-01).
  const { data: sums, error: sumsError } = await sb.rpc("svc_business_finance_week_sums", {
    p_org: orgId,
    p_from: startYmd,
    p_to: endYmd,
    p_service_line: serviceLine,
  });
  if (sumsError) throw new Error(`week sums failed: ${sumsError.message}`);
  const w = (sums || {}) as Record<string, unknown>;
  const num = (v: unknown) => Math.round((Number(v) || 0) * 100) / 100;
  out.weekStatus = w.weekStatus === "Closed" ? "Closed" : "Open";
  out.companyFuelSealed = w.companyFuelSealed === true;
  out.sealedCompanyShare = num(w.sealedCompanyShare);
  out.sealedFuelSpend = num(w.sealedFuelSpend);
  out.sealedEarningsGross = num(w.sealedEarningsGross);
  out.sealedTollNet = num(w.sealedTollNet);
  out.movementPays = num(w.movementPays);
  out.movementCollects = num(w.movementCollects);
  out.engineCompanyShare = num(w.engineCompanyShare);
  out.tagTopUps = num(w.tagTopUps);

  try {
    const { data: rush, error: rushError } = await sb.rpc("svc_rush_fleet_week_money", {
      p_org: orgId,
      p_start: startYmd,
      p_end: endYmd,
    });
    if (rushError) throw rushError;
    const row = (rush || {}) as { courier_in?: number; courier_out?: number };
    out.courierIn = minor(row.courier_in);
    out.courierOut = minor(row.courier_out);
  } catch (err) {
    console.warn("[business-finance] rush read skipped", err);
  }

  try {
    const { data: sides, error: sidesError } = await sb.rpc("svc_finance_week_sides", {
      p_org: orgId,
      p_start: startYmd,
      p_end: endYmd,
    });
    if (sidesError) throw sidesError;
    const row = (sides || {}) as { closed_owed?: number; bank_deposits?: number; bank_confirmed?: boolean };
    out.closedAmountOwed = Math.round((Number(row.closed_owed) || 0) * 100) / 100;
    out.bankDeposits = Math.round((Number(row.bank_deposits) || 0) * 100) / 100;
    out.bankConfirmed = Boolean(row.bank_confirmed);
  } catch (err) {
    console.warn("[business-finance] week sides skipped", err);
  }

  try {
    const { data: coverage, error: lineError } = await sb.rpc("svc_finance_coverage_lines", {
      p_org: orgId,
      p_start: startYmd,
      p_end: endYmd,
    });
    if (lineError) throw lineError;
    const ids = new Set<string>();
    const byCover = new Map<string, number>();
    let recognised = 0;
    for (const row of coverage || []) {
      const amount = Number((row as { amount?: number }).amount) || 0;
      recognised += amount;
      const code = String((row as { line_code?: string }).line_code || "");
      if (code.startsWith("prepaid:")) {
        const coverId = code.slice("prepaid:".length);
        ids.add(coverId);
        byCover.set(coverId, (byCover.get(coverId) || 0) + amount);
      }
    }
    out.coverageRecognised = Math.round(recognised * 100) / 100;
    const { data: covers, error: coverError } = ids.size
      ? await sb.rpc("svc_coverage_contracts", { p_ids: [...ids] })
      : { data: [], error: null };
    if (coverError) throw coverError;
    out.coveredSourceIds = (covers || []).map((row) => String((row as { contract_id?: string }).contract_id || "")).filter(Boolean);
    for (const row of (covers || []) as Array<{ id?: string; contract_id?: string }>) {
      const bill = String(row.contract_id || "");
      const amount = byCover.get(String(row.id || "")) || 0;
      if (bill && amount) out.coverageByBill[bill] = Math.round(((out.coverageByBill[bill] || 0) + amount) * 100) / 100;
    }
  } catch (err) {
    console.warn("[business-finance] coverage read skipped", err);
  }

  return out;
}

/** Write a period lock once fuel, tolls, and earnings for that week are sealed. */
export async function lockSealedFinanceWeeks(orgId: string, weekKeys: string[]): Promise<number> {
  const weeks = [...new Set(weekKeys.map((week) => week.slice(0, 10)).filter(Boolean))];
  if (!orgId || !weeks.length) return 0;
  const sb = getServiceClient();
  const { data: statementRows, error } = await sb.schema("ledger")
    .from("week_statements")
    .select("kind, driver_id, week_key, version, status, amounts_minor")
    .eq("organization_id", orgId)
    .in("week_key", weeks)
    .limit(5000);
  if (error || !statementRows?.length) return 0;
  const latest = latestStatements((statementRows || []).map((row) => ({
    kind: String((row as { kind?: string }).kind || ""),
    driverId: String((row as { driver_id?: string }).driver_id || ""),
    weekKey: ymd((row as { week_key?: string }).week_key),
    version: Number((row as { version?: number }).version) || 1,
    status: String((row as { status?: string }).status || ""),
    amountsMinor: {},
  })));
  let locked = 0;
  for (const week of weeks) {
    if (periodSealStatus(latest, [week]) !== "Closed") continue;
    const { error: lockError } = await sb.rpc("svc_lock_finance_week", {
      p_org: orgId,
      p_week: week,
    });
    if (!lockError) locked += 1;
  }
  return locked;
}

export function registerBusinessFinanceRoutes(app: {
  get: (path: string, ...handlers: unknown[]) => void;
}) {
  app.get(
    `${PREFIX}/week-read`,
    requireAuth(),
    requireAnyPermission("expenses.view", "transactions.view"),
    async (c: Context) => {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "ORG_REQUIRED" }, 400);
      const startYmd = ymd(c.req.query("startYmd"));
      const endYmd = ymd(c.req.query("endYmd"));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(startYmd) || !/^\d{4}-\d{2}-\d{2}$/.test(endYmd)) {
        return c.json({ error: "startYmd and endYmd are required" }, 400);
      }
      const data = await loadBusinessFinanceWeekRead(orgId, startYmd, endYmd);
      return c.json({ success: true, data });
    },
  );

  // Overview: one answer, added up in the database (review BF-01/02).
  app.get(
    `${PREFIX}/summary`,
    requireAuth(),
    requireAnyPermission("expenses.view", "transactions.view"),
    async (c: Context) => {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "ORG_REQUIRED" }, 400);
      const from = ymd(c.req.query("from"));
      const to = ymd(c.req.query("to"));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) {
        return c.json({ error: "from and to are required" }, 400);
      }
      const scopeRaw = String(c.req.query("scope") || "");
      const serviceLine = scopeRaw === "rideshare" || scopeRaw === "rush_delivery" ? scopeRaw : null;
      try {
        const data = await loadBusinessFinanceSummary(orgId, from, to, serviceLine);
        return c.json({ success: true, data });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error("[business-finance] summary failed", message);
        return c.json({ error: message }, 500);
      }
    },
  );
}

/**
 * What tolls really cost the company in the dates (ledger.toll_fleet_cost_by_day: each toll
 * counted once; the old toll system wrote every payback twice, so row sums over-recovered).
 * Tolls are rideshare-only: a delivery-only view returns null and keeps the row sum (zero).
 */
export async function loadTollFleetCost(
  orgId: string,
  from: string,
  to: string,
  serviceLine: string | null,
): Promise<number | null> {
  if (serviceLine && serviceLine !== "all" && serviceLine !== "rideshare") return null;
  const { data, error } = await getServiceClient().rpc("ledger_toll_fleet_cost_by_day", {
    p_org: orgId,
    p_from: from,
    p_to: to,
  });
  if (error) throw new Error(`toll cost failed: ${error.message}`);
  let minor = 0;
  for (const r of (data || []) as Array<{ cost_minor: number | string }>) minor += Number(r.cost_minor) || 0;
  return Math.round(minor) / 100;
}

/** Fleet tag rebates in the dates, added up by the database, returned in minor units. */
export async function loadTollFleetRebatesMinor(
  orgId: string,
  from: string,
  to: string,
  serviceLine: string | null,
): Promise<number> {
  if (serviceLine && serviceLine !== "all" && serviceLine !== "rideshare") return 0;
  const { data, error } = await getServiceClient().rpc("ledger_toll_fleet_rebates_by_day", {
    p_org: orgId,
    p_from: from,
    p_to: to,
  });
  if (error) {
    // Rebates only lower the toll line: never let a failed rebate read break the money screens.
    console.error("[business-finance] toll rebates read failed", error.message);
    return 0;
  }
  let minor = 0;
  for (const r of (data || []) as Array<{ rebates_minor: number | string }>) {
    minor += Number(r.rebates_minor) || 0;
  }
  return Math.round(minor);
}

export async function loadBusinessFinanceSummary(
  orgId: string,
  from: string,
  to: string,
  serviceLine: string | null,
): Promise<BusinessFinanceSummary> {
  const weekRead = await loadBusinessFinanceWeekRead(orgId, from, to, serviceLine);
  const sb = getServiceClient();
  const { data, error } = await sb.rpc("svc_business_finance_totals", {
    p_org: orgId,
    p_from: from,
    p_to: to,
    p_service_line: serviceLine,
    p_covered_ids: weekRead.coveredSourceIds.length ? weekRead.coveredSourceIds : null,
  });
  if (error) throw new Error(`business finance totals failed: ${error.message}`);
  const [tollFleetCost, tollFleetRebatesMinor] = await Promise.all([
    loadTollFleetCost(orgId, from, to, serviceLine),
    loadTollFleetRebatesMinor(orgId, from, to, serviceLine),
  ]);
  return buildBusinessFinanceSummary({
    from, to, totals: data as FinanceTotals, weekRead, tollFleetCost, tollFleetRebatesMinor,
  });
}
