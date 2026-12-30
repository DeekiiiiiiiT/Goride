/**
 * Payment ledger line controller — transaction-grain Uber payments_transaction.csv storage.
 * Falls back to Postgres rides.ledger_lines for Roam platform trips.
 *
 * KV keys:
 *   payment_ledger_line:{id}
 *   payment_ledger_line-dedup:{idempotencyKey}
 *   driver_period_snapshot:{driverId}:{batchId}
 */
import { Hono, type Context } from "npm:hono@4.3.11";
import * as kv from "./kv_store.tsx";
import { requireAuth, requirePermission, type RbacUser } from "./rbac_middleware.ts";
import { getServiceClientWithSchema } from "./service_client.ts";
import { safeErrorResponse } from "./safe_error.ts";
import { PAY_HTTP_PREFIX } from "./pay_http_prefix.ts";
import { filterByOrg, getOrgId, seesEveryCompany, stampOrg } from "./org_scope.ts";
import { companyDriver } from "./company_records.ts";

const app = new Hono();

// Auth gate: every route in this controller requires a valid user JWT (Wave 1B).
app.use("*", requireAuth({ strict: true }));

const BASE = `${PAY_HTTP_PREFIX}/payment-ledger-lines`;

// Wave 5: Use shared service client factory for rides schema
function ridesDb() {
  return getServiceClientWithSchema("rides");
}

function minorToMajor(minor: number): number {
  return minor / 100;
}

function mapPgLineToPaymentLine(row: Record<string, unknown>): Record<string, unknown> {
  const fb = (row.fare_breakdown ?? {}) as Record<string, number>;
  const pm = row.payment_method === "card" ? "Card"
    : row.payment_method === "cash" ? "Cash"
    : undefined;
  return {
    id: row.id,
    platform: "Roam",
    tripId: row.ride_request_id,
    driverId: row.driver_user_id,
    riderUserId: row.rider_user_id,
    description: row.description,
    reportingAt: row.reporting_at,
    paidToYou: minorToMajor(Number(row.paid_to_you_minor) || 0),
    earningsGross: minorToMajor(Number(row.earnings_gross_minor) || 0),
    cashCollected: minorToMajor(Number(row.cash_collected_minor) || 0),
    bankTransferred: minorToMajor(Number(row.bank_transferred_minor) || 0),
    fareBreakdown: {
      base: minorToMajor(Number(fb.base_minor ?? fb.after_surge_minor ?? 0)),
      surge: minorToMajor(Number(fb.surge_minor ?? 0)),
      waitPickup: minorToMajor(Number(fb.wait_pickup_minor ?? 0)),
      timeAtStop: minorToMajor(Number(fb.time_component_minor ?? 0)),
      cancellation: minorToMajor(Number(fb.cancellation_minor ?? 0)),
      taxes: minorToMajor(Number(fb.taxes_minor ?? 0)),
      tip: minorToMajor(Number(fb.tip_minor ?? 0)),
      tollRefund: minorToMajor(Number(fb.toll_refund_minor ?? 0)),
    },
    sourceType: "roam_completion",
    lineKind: row.line_kind,
    idempotencyKey: row.idempotency_key,
    externalTransactionId: row.idempotency_key,
    paymentMethod: pm,
    currency: "JMD",
  };
}

async function loadRoamLinesByTripId(tripId: string): Promise<Record<string, unknown>[]> {
  const db = ridesDb();
  const { data, error } = await db.from("ledger_lines").select("*").eq(
    "ride_request_id",
    tripId,
  );
  if (error) {
    console.warn("[PaymentLedgerLine] roam lines load failed:", error.message);
    return [];
  }
  return (data ?? []).map((row) => mapPgLineToPaymentLine(row as Record<string, unknown>));
}

app.post(`${BASE}/import`, requirePermission('transactions.edit'), async (c) => {
  try {
    const body = await c.req.json();
    const lines: unknown[] = body.lines || [];
    if (!Array.isArray(lines) || lines.length === 0) {
      return c.json({ imported: 0, skipped: 0, total: 0, message: "No lines provided" });
    }

    let imported = 0;
    let skipped = 0;

    for (const raw of lines) {
      const line = raw as Record<string, unknown>;
      const idempotencyKey = String(line.idempotencyKey || "").trim();
      const id = String(line.id || idempotencyKey || "").trim();
      if (!id || !idempotencyKey) {
        skipped++;
        continue;
      }

      const dedupKey = `payment_ledger_line-dedup:${idempotencyKey}`;
      const existing = await kv.get(dedupKey);
      if (existing) {
        skipped++;
        continue;
      }

      // Rev 25: every row carries the company (since 21 Oct an unstamped row 500s, which
      // stopped every Uber upload at the payment lines step).
      const record = stampOrg({
        ...line,
        id,
        importedAt: new Date().toISOString(),
      }, c);

      await kv.set(`payment_ledger_line:${id}`, record);
      await kv.set(dedupKey, id);
      imported++;
    }

    return c.json({
      imported,
      skipped,
      total: lines.length,
      message: `Imported ${imported} payment ledger line(s), skipped ${skipped}`,
    });
  } catch (e) {
    return safeErrorResponse(c, e, "PaymentLedgerLine.import");
  }
});

app.post(`${BASE}/driver-quality-snapshots/import`, requirePermission('transactions.edit'), async (c) => {
  try {
    const body = await c.req.json();
    const snapshots: unknown[] = body.snapshots || [];
    const batchId = String(body.batchId || "").trim();
    if (!batchId || !Array.isArray(snapshots)) {
      return c.json({ error: "batchId and snapshots required" }, 400);
    }
    let imported = 0;
    for (const raw of snapshots) {
      const snap = raw as Record<string, unknown>;
      const driverId = String(snap.driverId || "").trim().toLowerCase();
      if (!driverId) continue;
      const key = `driver_period_snapshot:${driverId}:${batchId}`;
      // Every row carries the company (an unstamped row 500s since 21 Oct, same as payment lines).
      await kv.set(key, stampOrg({ ...snap, batchId, importedAt: new Date().toISOString() }, c));
      imported++;
    }
    return c.json({ imported, batchId });
  } catch (e) {
    return safeErrorResponse(c, e, "PaymentLedgerLine.driverQualitySnapshotImport");
  }
});

/** Roam trip lines carry the driver, not the company: keep the ones whose driver works here. */
async function companyRoamLines(c: Context, tripId: string): Promise<Record<string, unknown>[]> {
  const lines = await loadRoamLinesByTripId(tripId);
  if (seesEveryCompany(c)) return lines;
  const mine: Record<string, unknown>[] = [];
  for (const line of lines) if (await companyDriver(c, String(line.driverId || ""))) mine.push(line);
  return mine;
}

app.get(`${BASE}/driver-quality-snapshots`, requirePermission('transactions.view'), async (c) => {
  try {
    const batchId = c.req.query("batchId")?.trim();
    const driverId = c.req.query("driverId")?.trim().toLowerCase();
    const rows = await kv.getByPrefix("driver_period_snapshot:");
    const all = filterByOrg(Array.isArray(rows) ? rows : [], c);
    const filtered = all.filter((s: Record<string, unknown>) => {
      if (batchId && String(s.batchId || "") !== batchId) return false;
      if (driverId && String(s.driverId || "").toLowerCase() !== driverId) return false;
      return true;
    });
    return c.json({ data: filtered, total: filtered.length });
  } catch (e) {
    return safeErrorResponse(c, e, "PaymentLedgerLine.driverQualitySnapshots");
  }
});

app.get(`${BASE}`, requirePermission('transactions.view'), async (c) => {
  try {
    const { queryFleet } = await import("./repos/baseRepo.ts");
    const tripId = c.req.query("tripId")?.trim().toLowerCase();
    const batchId = c.req.query("batchId")?.trim();
    const driverId = c.req.query("driverId")?.trim().toLowerCase();
    const from = c.req.query("from")?.trim();
    const to = c.req.query("to")?.trim();
    const platform = c.req.query("platform")?.trim().toLowerCase();

    if (platform === "roam" && tripId) {
      const roamLines = await companyRoamLines(c, tripId);
      return c.json({ data: roamLines, total: roamLines.length, source: "postgres" });
    }

    const filters: import("./repos/baseRepo.ts").FleetQueryFilter[] = [];
    if (tripId) filters.push({ op: "eq", col: "trip_id", value: tripId });
    if (batchId) filters.push({ op: "eq", col: "batch_id", value: batchId });
    if (driverId) filters.push({ op: "eq", col: "driver_id", value: driverId });
    if (from) filters.push({ op: "gte", col: "reporting_at", value: from });
    if (to) filters.push({ op: "lte", col: "reporting_at", value: to });

    const res = await queryFleet("payment_ledger_lines", {
      org: getOrgId(c) || undefined,
      filters,
      order: { col: "reporting_at", ascending: false },
      limit: 5000,
    });
    if (res.error) throw res.error;
    const filtered = filterByOrg(res.data as Record<string, unknown>[], c);

    if (tripId && filtered.length === 0) {
      const roamLines = await companyRoamLines(c, tripId);
      if (roamLines.length > 0) {
        return c.json({ data: roamLines, total: roamLines.length, source: "postgres" });
      }
    }

    return c.json({ data: filtered, total: filtered.length, source: "fleet" });
  } catch (e) {
    return safeErrorResponse(c, e, "PaymentLedgerLine.list");
  }
});

export default app;
