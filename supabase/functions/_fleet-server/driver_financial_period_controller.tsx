/**
 * Shared driver financial period API — Expenses / Settlement / Payout / Reconciliation.
 *
 * Routes:
 *   GET  /driver-financial-periods?driverId=
 *   GET  /driver-financial-periods/company-owes
 *   GET  /driver-financial-periods/driver-owes
 *   GET  /driver-financial-periods/cash-held
 *   GET  /driver-financial-periods/settlement-paid
 *   GET  /driver-financial-periods/reconciled
 *   GET  /driver-financial-periods/:anchor?driverId=
 *   POST /driver-financial-periods/rebuild { driverId, periodAnchor? }
 *   POST /driver-financial-periods/repair-orphan-mirrors { periodStart?, periodEnd?, limit? }
 *   POST /driver-financial-periods/process-outbox
 *   POST /driver-financial-periods/backfill { driverId?, dryRun? }
 *   GET  /driver-financial-periods/health
 */
import { Hono, type Context } from "npm:hono@4.3.11";
import * as kv from "./kv_store.tsx";
import { requireAuth, requirePermission, hasPermission, type RbacUser } from "./rbac_middleware.ts";
import { getServiceClient } from "./service_client.ts";
import {
  rebuildOneDriverPeriod,
  rebuildAllPeriodsForDriver,
  DRIVER_HAS_NO_WEEKS,
  rebuildPeriodsForAnchors,
  listDriverFinancialPeriods,
  getDriverFinancialPeriodDetail,
  processFinancialOutbox,
  listCompanyOwesPeriods,
  listDriverOwesPeriods,
  listCashHeldPeriods,
  listRecentlyPaidSettlementPeriods,
  listReconciledSettlementPeriods,
  forceReleaseDriverPeriod,
  type DriverFinancialPeriodRow,
} from "./driver_financial_periods.ts";
import {
  postFinancialEvent,
  periodAnchorFor,
  majorToMinor,
} from "./financial_ledger.ts";
import { getDriverAliasMap } from "./driver_alias_map.ts";
import { driverIdsReferToSamePerson } from "./driver_identity.ts";
import { getOrgId, seesEveryCompany } from "./org_scope.ts";
import { companyDriver, denyOtherCompanyDriver } from "./company_records.ts";
import { requireInternalSecret } from "../_shared/requireInternalSecret.ts";

const app = new Hono();

const auth = requireAuth({ strict: true });
app.use("*", async (c, next) => {
  if (c.req.path.includes("/internal-rebuild")) return next();
  return auth(c, next);
});

import { PAY_HTTP_PREFIX } from "./pay_http_prefix.ts";
import { loadIndexedDocs } from "./kv_doc_index.ts";

const BASE = `${PAY_HTTP_PREFIX}/driver-financial-periods`;

// Wave 5: Use shared service client instead of ad-hoc createClient
const sb = getServiceClient;

async function loadDriverNameMap(): Promise<Map<string, string>> {
  const nameById = new Map<string, string>();
  try {
    const drivers = (await kv.getByPrefix("driver:")) || [];
    for (const d of drivers) {
      if (d?.id && d?.name) nameById.set(String(d.id), String(d.name));
    }
  } catch {
    /* ignore */
  }
  return nameById;
}

function queueListQuery(c: { req: { query: (k: string) => string | undefined } }) {
  const serviceLineRaw = c.req.query("serviceLine");
  const serviceLine =
    serviceLineRaw === "rush_delivery" || serviceLineRaw === "rideshare"
      ? serviceLineRaw
      : undefined;
  return {
    periodAnchor: c.req.query("periodAnchor") || undefined,
    periodStart: c.req.query("periodStart") || undefined,
    periodEnd: c.req.query("periodEnd") || undefined,
    minAmount: c.req.query("minAmount") ? Number(c.req.query("minAmount")) : undefined,
    limit: c.req.query("limit") ? Number(c.req.query("limit")) : undefined,
    organizationId: getOrgId(c as never) || undefined,
    serviceLine,
  };
}

/** Fleet staff OR the driver reading their own periods (alias-aware). */
async function assertCanReadDriverPeriods(
  c: Context,
  user: RbacUser,
  driverId: string,
): Promise<{ ok: true; aliasMap: Map<string, string> } | { ok: false; status: 403; body: Record<string, unknown> }> {
  const aliasMap = await getDriverAliasMap();
  if (hasPermission(user.resolvedRole, "transactions.view")) {
    if (await companyDriver(c, driverId)) return { ok: true, aliasMap };
    return { ok: false, status: 403, body: { error: "Forbidden", message: "That driver isn't in your company." } };
  }
  if (
    driverId === user.userId ||
    driverIdsReferToSamePerson(driverId, user.userId, aliasMap)
  ) {
    return { ok: true, aliasMap };
  }
  return {
    ok: false,
    status: 403,
    body: {
      error: "Forbidden",
      message: "You can only view your own cash settlement periods.",
      required: "transactions.view or self",
      currentRole: user.resolvedRole,
    },
  };
}

/** Merge periods across identity aliases so driver app + fleet share one SSOT. */
async function listPeriodsAcrossAliases(
  driverId: string,
  aliasMap: Map<string, string>,
): Promise<DriverFinancialPeriodRow[]> {
  const canonical = aliasMap.get(driverId) ?? driverId;
  const ids = new Set<string>([driverId, canonical]);
  for (const [alias, canon] of aliasMap.entries()) {
    if (canon === canonical) ids.add(alias);
  }

  const byAnchor = new Map<string, DriverFinancialPeriodRow>();
  for (const id of ids) {
    const rows = await listDriverFinancialPeriods(id);
    for (const row of rows) {
      const key = String(row.periodAnchor).slice(0, 10);
      if (!byAnchor.has(key)) byAnchor.set(key, row);
    }
  }
  return [...byAnchor.values()].sort((a, b) =>
    String(b.periodAnchor).localeCompare(String(a.periodAnchor)),
  );
}

app.get(BASE, async (c) => {
  try {
    const user = c.get("rbacUser") as RbacUser | undefined;
    if (!user) return c.json({ error: "Unauthorized: No user context" }, 401);

    const driverId = c.req.query("driverId");
    if (!driverId) return c.json({ error: "driverId is required" }, 400);

    const access = await assertCanReadDriverPeriods(c, user, driverId);
    if (!access.ok) return c.json(access.body, access.status);

    // List must stay fast for Expenses/Settlement. Do NOT drain outbox here —
    // processFinancialOutbox loads full rebuild context and 546s the worker
    // after large reverse batches, which forces Expenses onto a stale tx-sum
    // fallback that ignores quarantine. Outbox is drained by rebuild/cron paths.
    let periods = await listPeriodsAcrossAliases(driverId, access.aliasMap);
    if (periods.length === 0) {
      // First paint: rebuild once for the requested id (shared context).
      // A driver with no trips, pay or cash yet has no weeks: that is an empty
      // list, not an error (it used to 500 and blank Business Finance).
      try {
        await rebuildAllPeriodsForDriver(driverId);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (message !== DRIVER_HAS_NO_WEEKS) throw err;
        return c.json({ success: true, data: [] });
      }
      periods = await listPeriodsAcrossAliases(driverId, access.aliasMap);
    }
    return c.json({ success: true, data: periods });
  } catch (e: any) {
    console.error("[DFP] list error:", e.message);
    return c.json({ error: e.message }, 500);
  }
});

app.get(`${BASE}/health`, requirePermission('transactions.view'), async (c) => {
  try {
    const client = sb();
    const [
      { count: pending },
      { count: dead },
      { count: periods },
      { count: events },
      { count: openReopened },
      { data: orphanAlloc },
    ] = await Promise.all([
      client.from("financial_outbox").select("*", { count: "exact", head: true }).eq("status", "pending"),
      client.from("financial_outbox").select("*", { count: "exact", head: true }).eq("status", "dead"),
      client.from("driver_financial_periods").select("*", { count: "exact", head: true }),
      client.from("financial_events").select("*", { count: "exact", head: true }),
      client
        .from("driver_financial_periods")
        .select("*", { count: "exact", head: true })
        .in("status", ["open", "reopened"]),
      client
        .from("financial_allocations")
        .select("id, financial_event_id")
        .is("financial_event_id", null)
        .limit(5),
    ]);
    const checks = {
      pendingOutbox: pending || 0,
      deadLetters: dead || 0,
      periods: periods || 0,
      financialEvents: events || 0,
      openOrReopenedPeriods: openReopened || 0,
      orphanAllocationsSample: (orphanAlloc || []).length,
      // Peer KV sources are read-only compatibility only — SQL periods are SSOT for tabs.
      peerKvRetiredAsMoneySource: true,
    };
    try {
      const { shadowCompareAsync } = await import("../_shared/unifiedLedger/shadowRead.ts");
      shadowCompareAsync({
        island: "financial_event",
        legacyCount: events || 0,
      });
    } catch { /* shadow best-effort */ }
    return c.json({
      success: true,
      health: {
        ...checks,
        ok: (dead || 0) === 0 && checks.orphanAllocationsSample === 0,
      },
    });
  } catch (e: any) {
    return c.json({ error: e.message }, 500);
  }
});

app.get(`${BASE}/company-owes`, requirePermission('transactions.view'), async (c) => {
  try {
    const opts = queueListQuery(c);
    if (!opts.organizationId) {
      return c.json(
        { error: "ORG_REQUIRED", message: "organizationId is required for period list queries" },
        400,
      );
    }
    const rows = await listCompanyOwesPeriods({
      ...opts,
      organizationId: opts.organizationId,
      limit: opts.limit ?? 500,
    });
    const nameById = await loadDriverNameMap();
    const data = rows.map((r) => ({
      ...r,
      driverName: nameById.get(r.driverId) || r.driverId,
    }));
    const totalOwed = data.reduce((s, r) => s + (Number(r.settlementAmount) || 0), 0);
    const driverIds = new Set(data.map((r) => r.driverId));
    return c.json({
      success: true,
      data,
      summary: {
        totalOwed: Math.round(totalOwed * 100) / 100,
        rowCount: data.length,
        driverCount: driverIds.size,
      },
    });
  } catch (e: any) {
    console.error("[DFP] company-owes error:", e.message);
    if (String(e.message || "").startsWith("ORG_REQUIRED")) {
      return c.json({ error: "ORG_REQUIRED", message: e.message }, 400);
    }
    return c.json({ error: e.message }, 500);
  }
});

app.get(`${BASE}/driver-owes`, requirePermission('transactions.view'), async (c) => {
  try {
    const opts = queueListQuery(c);
    if (!opts.organizationId) {
      return c.json(
        { error: "ORG_REQUIRED", message: "organizationId is required for period list queries" },
        400,
      );
    }
    const rows = await listDriverOwesPeriods({
      ...opts,
      organizationId: opts.organizationId,
      limit: opts.limit ?? 500,
    });
    const nameById = await loadDriverNameMap();
    const data = rows.map((r) => ({
      ...r,
      driverName: nameById.get(r.driverId) || r.driverId,
    }));
    const totalOwed = data.reduce((s, r) => s + (Number(r.amountOwed) || 0), 0);
    const driverIds = new Set(data.map((r) => r.driverId));
    return c.json({
      success: true,
      data,
      summary: {
        totalOwed: Math.round(totalOwed * 100) / 100,
        rowCount: data.length,
        driverCount: driverIds.size,
      },
    });
  } catch (e: any) {
    console.error("[DFP] driver-owes error:", e.message);
    if (String(e.message || "").startsWith("ORG_REQUIRED")) {
      return c.json({ error: "ORG_REQUIRED", message: e.message }, 400);
    }
    return c.json({ error: e.message }, 500);
  }
});

app.get(`${BASE}/cash-held`, requirePermission('transactions.view'), async (c) => {
  try {
    const opts = queueListQuery(c);
    if (!opts.organizationId) {
      return c.json(
        { error: "ORG_REQUIRED", message: "organizationId is required for period list queries" },
        400,
      );
    }
    const rows = await listCashHeldPeriods({
      ...opts,
      organizationId: opts.organizationId,
      limit: opts.limit ?? 500,
    });
    const nameById = await loadDriverNameMap();
    const data = rows.map((r) => ({
      ...r,
      driverName: nameById.get(r.driverId) || r.driverId,
    }));
    const totalHeld = data.reduce((s, r) => s + (Number(r.amountOwed) || 0), 0);
    const driverIds = new Set(data.map((r) => r.driverId));
    return c.json({
      success: true,
      data,
      summary: {
        totalHeld: Math.round(totalHeld * 100) / 100,
        rowCount: data.length,
        driverCount: driverIds.size,
      },
    });
  } catch (e: any) {
    console.error("[DFP] cash-held error:", e.message);
    if (String(e.message || "").startsWith("ORG_REQUIRED")) {
      return c.json({ error: "ORG_REQUIRED", message: e.message }, 400);
    }
    return c.json({ error: e.message }, 500);
  }
});

app.get(`${BASE}/settlement-paid`, requirePermission('transactions.view'), async (c) => {
  try {
    const opts = queueListQuery(c);
    if (!opts.organizationId) {
      return c.json(
        { error: "ORG_REQUIRED", message: "organizationId is required for period list queries" },
        400,
      );
    }
    const rows = await listRecentlyPaidSettlementPeriods({
      ...opts,
      organizationId: opts.organizationId,
      limit: opts.limit ?? 300,
    });
    const nameById = await loadDriverNameMap();
    const data = rows.map((r) => ({
      ...r,
      driverName: nameById.get(r.driverId) || r.driverId,
    }));
    const totalPaid = data.reduce((s, r) => s + (Number(r.settlementPaid) || 0), 0);
    return c.json({
      success: true,
      data,
      summary: {
        totalPaid: Math.round(totalPaid * 100) / 100,
        rowCount: data.length,
      },
    });
  } catch (e: any) {
    console.error("[DFP] settlement-paid error:", e.message);
    if (String(e.message || "").startsWith("ORG_REQUIRED")) {
      return c.json({ error: "ORG_REQUIRED", message: e.message }, 400);
    }
    return c.json({ error: e.message }, 500);
  }
});

app.get(`${BASE}/reconciled`, requirePermission('transactions.view'), async (c) => {
  try {
    const opts = queueListQuery(c);
    if (!opts.organizationId) {
      return c.json(
        { error: "ORG_REQUIRED", message: "organizationId is required for period list queries" },
        400,
      );
    }
    // S1-3: must forward organizationId (and serviceLine) — previously dropped → cross-tenant leak.
    const rows = await listReconciledSettlementPeriods({
      ...opts,
      organizationId: opts.organizationId,
      limit: opts.limit ?? 500,
    });
    const nameById = await loadDriverNameMap();
    const data = rows.map((r) => ({
      ...r,
      driverName: nameById.get(r.driverId) || r.driverId,
    }));
    const totalGross = data.reduce((s, r) => s + (Number(r.earningsGross) || 0), 0);
    const driverIds = new Set(data.map((r) => r.driverId));
    return c.json({
      success: true,
      data,
      summary: {
        totalGross: Math.round(totalGross * 100) / 100,
        rowCount: data.length,
        driverCount: driverIds.size,
      },
    });
  } catch (e: any) {
    console.error("[DFP] reconciled error:", e.message);
    return c.json({ error: e.message }, 500);
  }
});

/**
 * Shadow-compare regression fixtures for the three known Expenses vs Toll Recon bugs.
 * Query: driverId (optional, defaults to Keron screenshot driver).
 */
app.get(`${BASE}/verify-parity`, requirePermission('transactions.view'), async (c) => {
  try {
    const driverId =
      c.req.query("driverId") || "73e5b1dc-01b4-45ee-a34a-25a3256b9841";
    const denied = await denyOtherCompanyDriver(c, driverId);
    if (denied) return denied;
    await processFinancialOutbox(20);
    // Only the three regression anchors — avoid full-driver rebuild CPU 546.
    await rebuildPeriodsForAnchors(driverId, [
      "2026-06-29",
      "2025-12-08",
      "2025-11-10",
    ]);
    const periods = await listDriverFinancialPeriods(driverId);
    const byAnchor = new Map(
      periods.map((p) => [String(p.periodAnchor).slice(0, 10), p]),
    );

    // Jun 29 – Jul 5: late receipts must leave unmatched > 0 (reopened / not stuck reconciled).
    const jun = byAnchor.get("2026-06-29");
    // Dec 8 – 14: completed with zero unmatched (top-ups excluded).
    const dec = byAnchor.get("2025-12-08");
    // Nov 10 – 16: phantom week from top-up must not appear as a toll period.
    const nov = byAnchor.get("2025-11-10");

    const fixtures = [
      {
        id: "jun29_late_receipt_reopen",
        periodAnchor: "2026-06-29",
        present: !!jun,
        tollUnmatchedCount: jun?.tollUnmatchedCount ?? null,
        status: jun?.status ?? null,
        tollStatus: jun?.tollStatus ?? null,
        tollWorkflowActionable: jun?.tollWorkflowActionable ?? null,
        driverShare: jun?.driverShare ?? null,
        // Invariant: unmatched → "unmatched"; handled-but-open-claims → "in_progress";
        // fully done → "reconciled". Never closed while any work remains.
        pass: !!jun && jun.status !== "closed" && (
          (Number(jun.tollUnmatchedCount) || 0) > 0
            ? jun.tollStatus === "unmatched"
            : (Number(jun.tollWorkflowActionable) || 0) > 0
              ? jun.tollStatus === "in_progress"
              : jun.tollStatus === "reconciled"
        ),
        note: "Week must not claim Reconciled while unmatched tolls or open claims remain",
      },
      {
        id: "jun29_share_cash_present",
        periodAnchor: "2026-06-29",
        present: !!jun,
        driverShare: jun?.driverShare ?? null,
        cashCollected: jun?.cashCollected ?? null,
        payoutNet: jun?.payoutNet ?? null,
        settlementAmount: jun?.settlementAmount ?? null,
        pass: !!jun && (
          Number(jun.driverShare) > 0 ||
          Number(jun.cashCollected) > 0 ||
          Number(jun.tollSpend) > 0
        ),
        note: "Phase 2: share/cash fields populated on active settlement weeks",
      },
      {
        id: "dec8_completed_no_topup_unmatched",
        periodAnchor: "2025-12-08",
        present: !!dec,
        tollUnmatchedCount: dec?.tollUnmatchedCount ?? null,
        status: dec?.status ?? null,
        tollStatus: dec?.tollStatus ?? null,
        pass: !!dec && (Number(dec.tollUnmatchedCount) || 0) === 0 && Number(dec.tollSpend) > 0,
        note: "Top-ups excluded — zero unmatched when workflow complete",
      },
      {
        id: "nov10_no_phantom_topup_week",
        periodAnchor: "2025-11-10",
        present: !!nov,
        tollSpend: nov?.tollSpend ?? 0,
        tollUnmatchedCount: nov?.tollUnmatchedCount ?? 0,
        pass: !nov,
        note: "Tag top-up alone must not create a toll expense week",
      },
    ];

    const allPass = fixtures.every((f) => f.pass);
    return c.json({
      success: true,
      driverId,
      allPass,
      fixtures,
      periodCount: periods.length,
    });
  } catch (e: any) {
    console.error("[DFP] verify-parity error:", e.message);
    return c.json({ error: e.message }, 500);
  }
});

app.get(`${BASE}/:anchor`, requirePermission('transactions.view'), async (c) => {
  try {
    const driverId = c.req.query("driverId");
    const anchor = c.req.param("anchor");
    if (!driverId) return c.json({ error: "driverId is required" }, 400);
    const denied = await denyOtherCompanyDriver(c, driverId);
    if (denied) return denied;
    let detail = await getDriverFinancialPeriodDetail(driverId, anchor);
    if (!detail) {
      detail = await rebuildOneDriverPeriod(driverId, anchor);
    }
    return c.json({ success: true, data: detail });
  } catch (e: any) {
    return c.json({ error: e.message }, 500);
  }
});

app.post(`${BASE}/rebuild`, requirePermission('transactions.edit'), async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    const driverId = body.driverId;
    if (!driverId) return c.json({ error: "driverId is required" }, 400);
    const denied = await denyOtherCompanyDriver(c, driverId);
    if (denied) return denied;
    if (body.periodAnchor) {
      const row = await rebuildOneDriverPeriod(driverId, body.periodAnchor);
      return c.json({ success: true, data: row });
    }
    const n = await rebuildAllPeriodsForDriver(driverId, { force: !!body.force });
    const periods = await listDriverFinancialPeriods(driverId);
    return c.json({ success: true, rebuilt: n.rebuilt, skippedSigned: n.skippedSigned, data: periods });
  } catch (e: any) {
    return c.json({ error: e.message }, 500);
  }
});

/**
 * Heal Fleet owes after Undo: settlement mirror rows were left behind when txs deleted,
 * so settlement_paid stayed high. Purge orphans in range and re-sync those weeks.
 * Also re-sync drivers that still have live/mirrored payouts but settlement_paid stuck at 0
 * (mirror table permission failures used to wipe paid to zero).
 */
app.post(`${BASE}/repair-orphan-mirrors`, requirePermission('transactions.edit'), async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    const {
      purgeOrphanSettlementMirrorsForDriver,
    } = await import("./settlement_transactions.ts");
    const { syncPeriodCashFromTransactions } = await import("./driver_financial_periods.ts");
    const limit = Math.min(Math.max(Number(body.limit) || 200, 1), 500);
    const periodStart =
      typeof body.periodStart === "string" ? body.periodStart.slice(0, 10) : undefined;
    const periodEnd =
      typeof body.periodEnd === "string" ? body.periodEnd.slice(0, 10) : undefined;

    const sb = getServiceClient();
    const driverIds = new Set<string>();

    // 1) Drivers with settlement_paid > 0 (classic orphan case)
    {
      let q = sb
        .from("driver_financial_periods")
        .select("driver_id")
        .gt("settlement_paid", 0.005)
        .limit(limit * 4);
      if (periodStart && /^\d{4}-\d{2}-\d{2}$/.test(periodStart)) {
        q = q.gte("period_anchor", periodStart);
      }
      if (periodEnd && /^\d{4}-\d{2}-\d{2}$/.test(periodEnd)) {
        q = q.lte("period_anchor", periodEnd);
      }
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      for (const r of data || []) {
        const id = String((r as { driver_id: string }).driver_id || "");
        if (id) driverIds.add(id);
      }
    }

    // 2) Drivers with mirrored settlement txs in range (covers settlement_paid stuck at 0)
    {
      let q = sb
        .from("driver_settlement_transactions")
        .select("driver_id, period_anchor")
        .limit(limit * 20);
      if (periodStart && /^\d{4}-\d{2}-\d{2}$/.test(periodStart)) {
        q = q.gte("period_anchor", periodStart);
      }
      if (periodEnd && /^\d{4}-\d{2}-\d{2}$/.test(periodEnd)) {
        q = q.lte("period_anchor", periodEnd);
      }
      const { data, error } = await q;
      if (error) {
        console.warn("[DFP] repair mirror driver list failed:", error.message);
      } else {
        for (const r of data || []) {
          const id = String((r as { driver_id: string }).driver_id || "");
          if (id) driverIds.add(id);
        }
      }
    }

    // Only this company's drivers are repaired.
    const limitedDrivers: string[] = [];
    for (const id of driverIds) {
      if (limitedDrivers.length >= limit) break;
      if (await companyDriver(c, id)) limitedDrivers.push(id);
    }
    let purged = 0;
    let weeksSynced = 0;
    for (const driverId of limitedDrivers) {
      const result = await purgeOrphanSettlementMirrorsForDriver(driverId);
      purged += result.purgedCount;
      const anchors = new Set<string>(result.periodAnchors);

      // Re-sync every mirrored week in range for this driver (heal zeroed settlement_paid)
      {
        let q = sb
          .from("driver_settlement_transactions")
          .select("period_anchor")
          .eq("driver_id", driverId)
          .limit(500);
        if (periodStart && /^\d{4}-\d{2}-\d{2}$/.test(periodStart)) {
          q = q.gte("period_anchor", periodStart);
        }
        if (periodEnd && /^\d{4}-\d{2}-\d{2}$/.test(periodEnd)) {
          q = q.lte("period_anchor", periodEnd);
        }
        const { data } = await q;
        for (const r of data || []) {
          const a = String((r as { period_anchor: string }).period_anchor || "").slice(0, 10);
          if (/^\d{4}-\d{2}-\d{2}$/.test(a)) anchors.add(a);
        }
      }

      for (const anchor of anchors) {
        await syncPeriodCashFromTransactions(driverId, anchor);
        weeksSynced += 1;
      }
    }
    return c.json({
      success: true,
      drivers: limitedDrivers.length,
      purged,
      weeksSynced,
    });
  } catch (e: any) {
    return c.json({ error: e.message }, 500);
  }
});

/** Unlock Pay before tolls clear — requires reason (audited in metadata). */
app.post(`${BASE}/force-release`, requirePermission('transactions.edit'), async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    const driverId = String(body.driverId || "").trim();
    const periodAnchor = String(body.periodAnchor || "").trim();
    const reason = String(body.reason || "").trim();
    if (!driverId || !periodAnchor) {
      return c.json({ error: "driverId and periodAnchor are required" }, 400);
    }
    if (!reason) return c.json({ error: "reason is required" }, 400);
    const denied = await denyOtherCompanyDriver(c, driverId);
    if (denied) return denied;
    const user = c.get("rbacUser") as RbacUser | undefined;
    const row = await forceReleaseDriverPeriod({
      driverId,
      periodAnchor,
      reason,
      releasedBy: user?.userId || null,
    });
    return c.json({ success: true, data: row });
  } catch (e: any) {
    return c.json({ error: e.message }, 500);
  }
});

app.post(`${BASE}/internal-rebuild`, async (c) => {
  const denied = requireInternalSecret(c.req.raw, {
    envKeys: ["FLEET_CRON_SECRET", "RIDES_CRON_SECRET"],
    headerNames: ["X-Fleet-Cron-Secret", "X-Rides-Cron-Secret"],
  });
  if (denied) {
    const body = await denied.text();
    return new Response(body, {
      status: denied.status,
      headers: { "Content-Type": "application/json" },
    });
  }
  try {
    const body = await c.req.json().catch(() => ({}));
    const driverId = String(body.driverId || "").trim();
    if (!driverId) return c.json({ error: "driverId is required" }, 400);
    const anchors = Array.isArray(body.periodAnchors)
      ? body.periodAnchors.map((a: unknown) => String(a || "").slice(0, 10)).filter((a: string) => /^\d{4}-\d{2}-\d{2}$/.test(a))
      : [];
    if (anchors.length > 0) {
      const { rebuildPeriodsForAnchors } = await import("./driver_financial_periods.ts");
      const rebuilt = await rebuildPeriodsForAnchors(driverId, anchors);
      return c.json({ success: true, rebuilt, anchors });
    }
    const n = await rebuildAllPeriodsForDriver(driverId, { force: !!body.force });
    return c.json({ success: true, rebuilt: n.rebuilt, skippedSigned: n.skippedSigned });
  } catch (e: any) {
    return c.json({ error: e.message }, 500);
  }
});

app.post(`${BASE}/process-outbox`, requirePermission('transactions.edit'), async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    // Keep batches small — each driver still loads toll ledger once.
    const result = await processFinancialOutbox(Math.min(Number(body.limit) || 20, 40));
    if (result.errors.length) console.error("[process-outbox]", result.errors.join("; "));
    // The queue is shared by every company: say how many failed, never whose.
    return c.json({ success: true, processed: result.processed, errors: result.errors.map(() => "Not refreshed yet") });
  } catch (e: any) {
    return c.json({ error: e.message }, 500);
  }
});

/**
 * Backfill financial_events from finalized fuel, then rebuild the period projections for those drivers.
 * (Old toll usage / Toll Charge rows are never re-posted: toll money comes only from the new toll system.)
 */
app.post(`${BASE}/backfill`, requirePermission('transactions.edit'), async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    const dryRun = body.dryRun !== false;
    const onlyDriver = body.driverId ? String(body.driverId) : null;
    if (onlyDriver) {
      const denied = await denyOtherCompanyDriver(c, onlyDriver);
      if (denied) return denied;
    }
    const requestOrgId = String(getOrgId(c as never) || body.organizationId || "").trim();
    if (!requestOrgId && !dryRun) {
      return c.json({ error: "ORG_REQUIRED", message: "organizationId is required for backfill posts" }, 400);
    }

    const report = {
      dryRun,
      fuelPosted: 0,
      periodsRebuilt: 0,
      errors: [] as string[],
    };

    const driverIds = new Set<string>();

    // Finalized fuel
    const reports = (await loadIndexedDocs({
      kind: "finalized_report",
      driverIds: onlyDriver ? [onlyDriver] : undefined,
    })).filter(
      (r: any) =>
        r?.status === "Finalized" && (!onlyDriver || String(r.driverId) === onlyDriver) &&
        // A report with no company on it is left alone: guessing would post money to the wrong one.
        (seesEveryCompany(c) || String(r.organizationId || r.organization_id || "") === requestOrgId),
    );
    for (const fr of reports) {
      if (!fr?.driverId) continue;
      driverIds.add(String(fr.driverId));
      if (dryRun) continue;
      const start = String(fr.weekStart || fr.periodStart || fr.startDate || "").slice(0, 10);
      if (!start) continue;
      const deduction = Math.abs(Number(fr.driverShare) || 0);
      const fleetShare = Math.abs(Number(fr.companyShare) || 0);
      const keyBase = `backfill:fuel_finalized:${fr.id || fr.driverId}:${start}`;
      const fuelOrg = String(fr.organizationId || fr.organization_id || requestOrgId);
      await postFinancialEvent({
        idempotencyKey: `${keyBase}:finalized`,
        organizationId: fuelOrg,
        domain: "fuel",
        eventType: "fuel_finalized",
        sourceSystem: "backfill",
        sourceId: String(fr.id || keyBase),
        driverId: String(fr.driverId),
        occurredAt: start,
        amountMajor: 0,
        direction: "neutral",
        payload: { reportId: fr.id },
      });
      if (deduction > 0) {
        await postFinancialEvent({
          idempotencyKey: `${keyBase}:deduction`,
          organizationId: fuelOrg,
          domain: "fuel",
          eventType: "fuel_deduction",
          sourceSystem: "backfill",
          sourceId: String(fr.id || keyBase),
          driverId: String(fr.driverId),
          occurredAt: start,
          amountMajor: -deduction,
          direction: "outflow",
          debitAccountKey: "platform:driver_receivable",
          creditAccountKey: "platform:fleet_fuel_expense",
        });
      }
      if (fleetShare > 0) {
        await postFinancialEvent({
          idempotencyKey: `${keyBase}:fleet_share`,
          organizationId: fuelOrg,
          domain: "fuel",
          eventType: "fuel_fleet_share",
          sourceSystem: "backfill",
          sourceId: String(fr.id || keyBase),
          driverId: String(fr.driverId),
          occurredAt: start,
          amountMajor: -fleetShare,
          direction: "outflow",
        });
      }
      report.fuelPosted++;
    }

    if (!dryRun) {
      // Rebuild from usage anchors only (shared context) — skip full trip fan-out in same request.
      for (const id of driverIds) {
        try {
          report.periodsRebuilt += (await rebuildAllPeriodsForDriver(id)).rebuilt;
        } catch (e: any) {
          report.errors.push(`rebuild ${id}: ${e?.message || e}`);
        }
      }
    } else {
      report.periodsRebuilt = driverIds.size;
    }

    return c.json({
      success: true,
      report,
      message: dryRun
        ? "Dry run complete. Re-run with dryRun=false to post events and rebuild periods."
        : "Backfill complete.",
    });
  } catch (e: any) {
    console.error("[DFP] backfill error:", e.message);
    return c.json({ error: e.message }, 500);
  }
});

export default app;
