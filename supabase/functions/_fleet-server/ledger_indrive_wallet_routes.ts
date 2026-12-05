/**
 * InDrive wallet ledger routes — peeled from index.tsx / behavior unchanged
 */
import type { Hono } from "npm:hono@4.3.11";
import * as kv from "./kv_store.tsx";
import { requireAuth, requirePermission } from "./rbac_middleware.ts";
import { filterByOrg, filterByOrgSafe, getOrgId } from "./org_scope.ts";
import { fromKvStore } from "./fleet_sql_bridge.ts";
import {
  computeIndriveWalletFeesFromLedgerEntries,
  computeIndriveWalletBonusesFromLedgerEntries,
  computeIndriveWalletLoadsFromLedgerEntries,
  buildIndriveWalletFleetFromLedger,
} from "../../../packages/finance-core/src/indriveWalletMetrics.ts";

const PREFIX = "/make-server-37f42386";

/** Minimal shape shared by week_summary and range_summary rows. */
type LedgerSummaryRow = {
  organization_id: string;
  entry_type: string;
  sum_minor: number;
  gross_minor: number | null;
  driver_id: string | null;
  platform: string | null;
  direction: string;
};

/**
 * Expand a ledger summary row into the synthetic canonical row the shared wallet math reads.
 * `date` is that row's own bucket: `week_start` for lifetime rows, the Jamaica `day` for
 * period rows. A Monday-dated week row cannot answer an arbitrary range (21–29 Nov would
 * drop the week starting 16 Nov), so period numbers must come from day rows.
 */
export function summaryToWalletRows<T extends LedgerSummaryRow>(
  rows: T[],
  dateOf: (row: T) => string,
): Record<string, unknown>[] {
  return rows.map((r) => ({
    eventType: r.entry_type,
    date: dateOf(r),
    netAmount: Number(r.sum_minor) / 100,
    grossAmount: Number(r.gross_minor || r.sum_minor) / 100,
    driverId: r.driver_id,
    platform: r.platform,
    direction: r.direction,
    organizationId: r.organization_id,
  }));
}

const WALLET_PRODUCTS = ["roam_driver", "roam_fleet"] as const;

export function registerLedgerIndriveWalletRoutes(app: Hono) {
  // ─── GET /ledger/driver-indrive-wallet — Period loads/bonuses, fees, lifetime totals ──
  // Query: driverId, startDate, endDate (YYYY-MM-DD). Same multi-ID driver resolution as driver-overview.
  // Loads (`wallet_credit`) + bonuses (`wallet_bonus`) + fees from unified ledger.entries.
  // estimatedBalance = lifetimeLoads + lifetimeBonuses − lifetimeInDriveFees (fleet estimate only).
  // Read access: transactions.view. transaction:* "InDrive Wallet Credit"/"Bonus" is write-path only.
  app.get(
    `${PREFIX}/ledger/driver-indrive-wallet`,
    requireAuth(),
    requirePermission("transactions.view"),
    async (c) => {
    const t0 = Date.now();
    try {
      const driverId = c.req.query("driverId");
      const startDate = c.req.query("startDate");
      const endDate = c.req.query("endDate");

      if (!driverId || !startDate || !endDate) {
        return c.json({ error: "Missing required params: driverId, startDate, endDate" }, 400);
      }

      const allDriverIds: string[] = [driverId];
      try {
        const driverRecord = await kv.get(`driver:${driverId}`);
        if (driverRecord) {
          if (driverRecord.uberDriverId) allDriverIds.push(driverRecord.uberDriverId);
          if (driverRecord.inDriveDriverId) allDriverIds.push(driverRecord.inDriveDriverId);
        }
      } catch (lookupErr) {
        console.warn(`[IndriveWallet] Could not look up driver ${driverId}:`, lookupErr);
      }

      let periodVals: Record<string, unknown>[] = [];
      let lifetimeVals: Record<string, unknown>[] = [];
      let source: "ledger.entries" = "ledger.entries";

      {
        const orgId = getOrgId(c);
        if (!orgId) return c.json({ error: "Organization required", code: "ORG_REQUIRED" }, 403);
        const { weekSummary, rangeSummary } = await import("../_shared/unifiedLedger/readApi.ts");
        const { lastNWeeksRange } = await import("../_shared/unifiedLedger/dateRange.ts");
        // Lifetime ≈ last 52 weeks, week-grain (never unbounded) — drives estimatedBalance only.
        const life = lastNWeeksRange(52);
        const weeks = await weekSummary({
          organizationId: orgId,
          from: `${life.from}T00:00:00.000Z`,
          to: `${life.to}T23:59:59.999Z`,
          driverIds: allDriverIds,
          products: [...WALLET_PRODUCTS],
        });
        filterByOrg(
          weeks.map((r) => ({ organizationId: r.organization_id })),
          c,
        );
        lifetimeVals = summaryToWalletRows(weeks, (r) => String(r.week_start ?? "").slice(0, 10));

        // Period = the caller's exact range, day-grain, so a non-Monday start cannot drop a week.
        const days = await rangeSummary({
          organizationId: orgId,
          from: `${startDate}T00:00:00.000-05:00`, // Jamaica day bounds (no DST) — range_summary days are Jamaica days
          to: `${endDate}T23:59:59.999-05:00`,
          driverIds: allDriverIds,
          products: [...WALLET_PRODUCTS],
        });
        filterByOrg(
          days.map((r) => ({ organizationId: r.organization_id })),
          c,
        );
        periodVals = summaryToWalletRows(days, (r) => String(r.day ?? "").slice(0, 10));
      }

      // Period from day rows, lifetime from week rows. Same helpers, no new math.
      const periodLoads = computeIndriveWalletLoadsFromLedgerEntries(
        periodVals,
        startDate,
        endDate,
      ).periodLoads;
      const lifetimeLoads = computeIndriveWalletLoadsFromLedgerEntries(
        lifetimeVals,
        startDate,
        endDate,
      ).lifetimeLoads;
      const periodBonuses = computeIndriveWalletBonusesFromLedgerEntries(
        periodVals,
        startDate,
        endDate,
      ).periodBonuses;
      const lifetimeBonuses = computeIndriveWalletBonusesFromLedgerEntries(
        lifetimeVals,
        startDate,
        endDate,
      ).lifetimeBonuses;
      const periodFees = computeIndriveWalletFeesFromLedgerEntries(
        periodVals,
        startDate,
        endDate,
      ).periodFees;
      const lifetimeInDriveFees = computeIndriveWalletFeesFromLedgerEntries(
        lifetimeVals,
        startDate,
        endDate,
      ).lifetimeInDriveFees;
      const estimatedBalance = Number(
        (lifetimeLoads + lifetimeBonuses - lifetimeInDriveFees).toFixed(2),
      );
      const data = {
        periodLoads,
        periodBonuses,
        periodFees,
        lifetimeLoads,
        lifetimeBonuses,
        estimatedBalance,
      };

      console.log(
        `[IndriveWallet] source=${source} driverId=${driverId} range=${startDate}..${endDate} periodLoads=${data.periodLoads} periodBonuses=${data.periodBonuses} periodFees=${data.periodFees} lifetimeLoads=${data.lifetimeLoads} lifetimeBonuses=${data.lifetimeBonuses} estimatedBalance=${data.estimatedBalance} periodRows=${periodVals.length} lifetimeRows=${lifetimeVals.length} ${Date.now() - t0}ms`,
      );

      return c.json({
        success: true,
        meta: { source, durationMs: Date.now() - t0 },
        data,
      });
    } catch (e: any) {
      console.error("[IndriveWallet] Error:", e);
      return c.json({ error: `InDrive wallet summary failed: ${e.message}` }, 500);
    }
  });

  // ─── GET /ledger/indrive-wallet/fleet — Fleet-wide wallet summaries (replaces Wallet Center N+1) ──
  // Query: startDate, endDate (YYYY-MM-DD). Unified wallet_credit + wallet_bonus + InDrive fees.
  app.get(
    `${PREFIX}/ledger/indrive-wallet/fleet`,
    requireAuth(),
    requirePermission("transactions.view"),
    async (c) => {
    const t0 = Date.now();
    try {
      const startDate = c.req.query("startDate");
      const endDate = c.req.query("endDate");
      if (!startDate || !endDate) {
        return c.json({ error: "Missing required params: startDate, endDate" }, 400);
      }

      const orgId = getOrgId(c);
      const PAGE = 1000;
      const MAX_ROWS = 100000;
      const paginatedFetch = async (buildQuery: () => any): Promise<any[]> => {
        let all: any[] = [];
        let offset = 0;
        while (offset < MAX_ROWS) {
          const { data, error } = await buildQuery().range(offset, offset + PAGE - 1);
          if (error) throw error;
          const page = data || [];
          all = all.concat(page);
          if (page.length < PAGE) break;
          offset += PAGE;
        }
        return all;
      };

      const driverRows = await paginatedFetch(() => {
        let q = fromKvStore().select("value").like("key", "driver:%");
        if (orgId) q = q.eq("value->>organizationId", orgId);
        return q;
      });
      const driversRaw = (driverRows || []).map((r: any) => r.value).filter(Boolean);
      const drivers = await filterByOrgSafe(driversRaw, c, { endpoint: "/ledger/indrive-wallet/fleet" });

      // Lifetime from week rows (52-week window, drives estimatedBalance);
      // period from day rows over exactly startDate..endDate (a non-Monday start must not drop a week).
      let periodVals: Record<string, unknown>[] = [];
      let lifetimeVals: Record<string, unknown>[] = [];
      let source: "ledger.entries" = "ledger.entries";

      {
        if (!orgId) return c.json({ error: "Organization required", code: "ORG_REQUIRED" }, 403);
        const { weekSummary, rangeSummary } = await import("../_shared/unifiedLedger/readApi.ts");
        const { lastNWeeksRange } = await import("../_shared/unifiedLedger/dateRange.ts");
        const life = lastNWeeksRange(52);
        const weeks = await weekSummary({
          organizationId: orgId,
          from: `${life.from}T00:00:00.000Z`,
          to: `${life.to}T23:59:59.999Z`,
          products: [...WALLET_PRODUCTS],
        });
        filterByOrg(
          weeks.map((r) => ({ organizationId: r.organization_id })),
          c,
        );
        lifetimeVals = summaryToWalletRows(weeks, (r) => String(r.week_start ?? "").slice(0, 10));

        const days = await rangeSummary({
          organizationId: orgId,
          from: `${startDate}T00:00:00.000-05:00`, // Jamaica day bounds (no DST) — range_summary days are Jamaica days
          to: `${endDate}T23:59:59.999-05:00`,
          products: [...WALLET_PRODUCTS],
        });
        filterByOrg(
          days.map((r) => ({ organizationId: r.organization_id })),
          c,
        );
        periodVals = summaryToWalletRows(days, (r) => String(r.day ?? "").slice(0, 10));
      }

      const driverIdRecords = (drivers || [])
        .map((d: any) => ({
          id: String(d?.id || d?.roamId || "").trim(),
          uberDriverId: d?.uberDriverId ?? null,
          inDriveDriverId: d?.inDriveDriverId ?? null,
        }))
        .filter((d: { id: string }) => !!d.id);

      const { drivers: driverSummaries, totals } = buildIndriveWalletFleetFromLedger(
        driverIdRecords,
        lifetimeVals,
        startDate,
        endDate,
        { periodEntries: periodVals },
      );

      console.log(
        `[IndriveWalletFleet] source=${source} range=${startDate}..${endDate} drivers=${driverSummaries.length} short=${totals.shortDriverCount} periodLoads=${totals.periodLoads} periodBonuses=${totals.periodBonuses} periodFees=${totals.periodFees} periodRows=${periodVals.length} lifetimeRows=${lifetimeVals.length} ${Date.now() - t0}ms`,
      );

      return c.json({
        success: true,
        meta: { source, durationMs: Date.now() - t0 },
        totals,
        drivers: driverSummaries,
      });
    } catch (e: any) {
      console.error("[IndriveWalletFleet] Error:", e);
      return c.json({ error: `InDrive wallet fleet summary failed: ${e.message}` }, 500);
    }
  });
}
