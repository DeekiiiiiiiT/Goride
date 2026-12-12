/**
 * Enterprise fuel wallet settlement for period finalize jobs (C4).
 * Ports client settlementService commit/reverse onto KV transaction:* + fuel_entry:*.
 */
import * as kv from "./kv_store.tsx";
import { fuelWeekEnd } from "./fuel_week_end.ts";
import { blendedDriverShareRatioFromReport } from "./fuel_blended_ratio.ts";
import { isJaaStatementLedgerRow } from "./fuel_jaa_ledger.ts";
import {
  fuelPaymentSourceToMeta,
  isCashStyleFuelPaymentSource,
  isCompanyCashFuelPaymentSource,
  normalizeFuelPaymentSourceEnum,
} from "./fuel_payment_source.ts";

const EPS = 0.02;

function ymd(v: unknown): string {
  return String(v || "").split("T")[0];
}

function enterpriseFuelSyncIdempotencyKey(
  reportId: string,
  entryId: string,
  kind: "credit" | "deduction",
): string {
  return `enterprise_fuel_sync:${reportId}:${entryId}:${kind}:v1`;
}
// Mirror of packages/fuel-core/src/settlementShared.ts (edge cannot import @roam/fuel-core).

/**
 * The key to use for one settlement money row. A row whose charge was reversed
 * (week reopened) no longer counts: re-closing must post a fresh row under the next
 * key (:v2, :v3 …), not skip it (16 Nov / 24 Aug: driver share never charged).
 * Returns the live row when one already stands, so re-runs stay no-ops.
 */
export function pickLiveSettlementKey<T extends { id?: unknown }>(
  baseKey: string,
  byKey: Map<string, T>,
  reversedIds: Set<string>,
): { key: string; existing: T | null } {
  const stem = baseKey.replace(/:v\d+$/, "");
  for (let n = 1; n < 100; n++) {
    const key = `${stem}:v${n}`;
    const tx = byKey.get(key);
    if (!tx) return { key, existing: null };
    if (!reversedIds.has(String(tx.id))) return { key, existing: tx };
  }
  throw new Error(`settlement key overflow for ${stem}`);
}

/** Ids of money rows that a later reversal row cancels. */
export function reversedTransactionIds(txs: Array<{ metadata?: any } | null | undefined>): Set<string> {
  const out = new Set<string>();
  for (const tx of txs) {
    const r = tx?.metadata?.reversesTransactionId;
    if (r) out.add(String(r));
  }
  return out;
}

function isGasCardEntry(entry: Record<string, any>): boolean {
  const ps = entry.paymentSource;
  if (ps === "Gas_Card") return true;
  if (ps === "RideShare_Cash" || ps === "Personal" || ps === "Petty_Cash") return false;
  return entry.type === "Card_Transaction";
}

function countsInGasCardSpend(entry: Record<string, any>): boolean {
  if (!isGasCardEntry(entry)) return false;
  const meta = entry.metadata || {};
  if (meta.jaaRowKind === "fee" || meta.jaaRowKind === "declined") return false;
  if (meta.countsInFuelSpend === false) return false;
  if (meta.awaitingCardStatement) return false;
  return (Number(entry.amount) || 0) > 0;
}

type FuelWalletMove = Record<string, any>;

/**
 * Who gets money for one settled fill (pure — no KV):
 * - Gas card: driver pays their share only.
 * - Company paid (petty cash / owner's own money): same as gas card — the driver
 *   spent nothing, so never a credit back.
 * - Driver cash / RideShare cash: driver is paid back the full fill, then pays their share.
 * Returns null when the fill moves no driver money (fees, declines, awaiting statement).
 */
export function planEnterpriseFuelMoves(
  entry: Record<string, any>,
  driverShareAmount: number,
): { walletPayment: FuelWalletMove | null; payoutDeduction: FuelWalletMove | null } | null {
  const amount = Number(entry.amount) || 0;
  const paymentSource = normalizeFuelPaymentSourceEnum(entry.paymentSource);
  const location = entry.location || "Fuel";
  const shareDeduction: FuelWalletMove | null = driverShareAmount > EPS
    ? {
      type: "Expense",
      category: "Fuel Deduction",
      description: `Fuel Deduction: Driver Share of ${location}`,
      amount: -Math.abs(driverShareAmount),
      paymentMethod: "Cash",
    }
    : null;

  if (isGasCardEntry(entry)) {
    if (!countsInGasCardSpend(entry)) return null;
    return { walletPayment: null, payoutDeduction: shareDeduction };
  }
  if (isCompanyCashFuelPaymentSource(paymentSource)) {
    return { walletPayment: null, payoutDeduction: shareDeduction };
  }
  if (isCashStyleFuelPaymentSource(paymentSource)) {
    return {
      walletPayment: {
        type: "Payment_Received",
        category: "Fuel Reimbursement",
        description: `Fuel Credit: Spent cash on ${location}`,
        amount: Math.abs(amount),
        paymentMethod: "Cash",
        metadata: { isFuelCredit: true },
      },
      payoutDeduction: shareDeduction,
    };
  }
  return null;
}

async function listDriverTransactions(driverId: string): Promise<any[]> {
  const all = ((await kv.getByPrefix("transaction:")) || []) as any[];
  return all.filter((t) => t && String(t.driverId || "") === String(driverId));
}

/** Reverse Enterprise_Fuel_Sync wallet rows + reset Verified entries for this driver-week. */
export async function reverseEnterpriseFuelSyncForSnapshot(
  report: Record<string, any>,
  /** F-32b: told about each fill returned to Pending (reopen reinstates its P&L offset). */
  onEntryUnmarked?: (entry: Record<string, any>) => void,
): Promise<number> {
  const driverId = String(report.driverId || "").trim();
  if (!driverId) return 0;
  const weekKey = ymd(report.weekStart);
  const weekEnd = fuelWeekEnd(weekKey, report.weekEnd);
  const reportId = String(report.id || `${driverId}_${weekKey}`);
  const reportIdCandidates = new Set<string>([
    reportId,
    `${driverId}_${weekKey}`,
    ...(report.vehicleId ? [`${String(report.vehicleId)}_${weekKey}`] : []),
  ]);

  const txs = await listDriverTransactions(driverId);

  // H-3: money rows are append-only. Instead of kv.del (which destroys audit
  // trail and cannot be replayed), post an offsetting reversal transaction that
  // negates the original amount and links back via metadata.reversesTransactionId.
  const alreadyReversed = new Set<string>();
  for (const tx of txs) {
    const r = tx?.metadata?.reversesTransactionId
      ? String(tx.metadata.reversesTransactionId)
      : "";
    if (r) alreadyReversed.add(r);
  }

  const toReverse: any[] = [];
  for (const tx of txs) {
    if (!tx?.id) continue;
    if (tx.metadata?.reversesTransactionId) continue; // never reverse a reversal
    const rid = tx.metadata?.reportId ? String(tx.metadata.reportId) : "";
    let match = rid ? reportIdCandidates.has(rid) : false;
    if (!match && tx.metadata?.settlementType === "Enterprise_Fuel_Sync") {
      match = ymd(tx.metadata?.workPeriodStart) === weekKey;
    }
    if (match) toReverse.push(tx);
  }

  let reversed = 0;
  for (const orig of toReverse) {
    if (alreadyReversed.has(String(orig.id))) continue; // idempotent re-runs
    const id = crypto.randomUUID();
    const reversal = {
      ...orig,
      id,
      amount: -(Number(orig.amount) || 0),
      status: "Approved",
      isReconciled: true,
      metadata: {
        ...(orig.metadata || {}),
        reversesTransactionId: String(orig.id),
        reversalReason: "enterprise_fuel_snapshot_reset",
        reversedAt: new Date().toISOString(),
        idempotencyKey: `reversal:${orig.id}`,
      },
    };
    await kv.set(`transaction:${id}`, reversal);
    reversed += 1;
  }

  const entries = ((await kv.getByPrefix("fuel_entry:")) || []) as any[];
  for (const entry of entries) {
    if (!entry?.id) continue;
    const entryDate = ymd(entry.date);
    if (entryDate < weekKey || entryDate > weekEnd) continue;
    const fbr = entry.metadata?.finalizedByReport
      ? String(entry.metadata.finalizedByReport)
      : "";
    // H-3: only reset entries this report actually finalized. The old broad
    // "any Verified entry for this driver" fallback clobbered entries owned by
    // other reports/weeks, corrupting their reconciliation state.
    const match = !!fbr && reportIdCandidates.has(fbr);
    if (!match) continue;
    const meta = { ...(entry.metadata || {}) };
    delete meta.finalizedAt;
    delete meta.finalizedByReport;
    delete meta.splitApplied;
    const updated = {
      ...entry,
      reconciliationStatus: "Pending",
      metadata: meta,
    };
    delete (updated as { transactionId?: string }).transactionId;
    await kv.set(`fuel_entry:${entry.id}`, updated);
    onEntryUnmarked?.(entry);
  }

  return reversed;
}

/**
 * Post wallet credit/deduction txs for settled fill stubs, mark entries Verified,
 * then sync P&L offsets (parity with POST /finalized-reports).
 */
export async function settleEnterpriseFuelFromSnapshot(
  report: Record<string, any>,
  orgId: string,
): Promise<{ posted: number }> {
  const driverId = String(report.driverId || "").trim();
  const weekKey = ymd(report.weekStart);
  const reportId = String(report.id || `${driverId}_${weekKey}`);
  if (!driverId || !weekKey) throw new Error("snapshot missing driverId/weekStart");

  const stubs = Array.isArray(report?.metadata?.settledEntries)
    ? (report.metadata.settledEntries as Array<Record<string, unknown>>)
    : [];
  if (stubs.length === 0) return { posted: 0 };

  const ratio = blendedDriverShareRatioFromReport(report);
  const existing = await listDriverTransactions(driverId);
  const byKey = new Map<string, any>();
  const reversedIds = reversedTransactionIds(existing);
  for (const tx of existing) {
    const k = tx?.metadata?.idempotencyKey ? String(tx.metadata.idempotencyKey) : "";
    if (k) byKey.set(k, tx);
  }

  let posted = 0;

  for (const stub of stubs) {
    const entryId = String(stub.id || "");
    if (!entryId) continue;
    const live = ((await kv.get(`fuel_entry:${entryId}`)) || stub) as Record<string, any>;
    // A statement row never moves driver money — its matched ops row does (Aug-2026 double deduction).
    if (isJaaStatementLedgerRow(live)) continue;
    const amount = Number(live.amount ?? stub.amount) || 0;
    if (amount <= 0) continue;

    const paymentSource = normalizeFuelPaymentSourceEnum(
      live.paymentSource || live.metadata?.paymentSource || stub.paymentSource,
    );
    const entryForSettle = { ...live, paymentSource, amount, id: entryId };
    const driverAmount = amount * ratio;
    const split = { company: amount - driverAmount, driver: driverAmount };

    const moves = planEnterpriseFuelMoves(entryForSettle, split.driver);
    if (!moves) continue;
    const walletPayment = moves.walletPayment;
    const payoutDeduction = moves.payoutDeduction;

    const writeTx = async (
      partial: Record<string, any>,
      kind: "credit" | "deduction",
    ) => {
      const { key: idempotencyKey, existing: existingTx } = pickLiveSettlementKey(
        enterpriseFuelSyncIdempotencyKey(reportId, entryId, kind),
        byKey,
        reversedIds,
      );
      if (existingTx) return existingTx;
      const id = crypto.randomUUID();
      const full = {
        ...partial,
        id,
        date: ymd(live.date || stub.date) || weekKey,
        time: live.time || null,
        driverId: String(live.driverId || stub.driverId || driverId),
        vehicleId: live.vehicleId || stub.vehicleId || report.vehicleId || null,
        status: "Approved",
        isReconciled: true,
        orgId,
        org_id: orgId,
        metadata: {
          ...(partial.metadata || {}),
          sourceId: entryId,
          settlementType: "Enterprise_Fuel_Sync",
          totalCost: amount,
          companyShare: split.company,
          driverShare: split.driver,
          reportId,
          workPeriodStart: weekKey,
          workPeriodEnd: fuelWeekEnd(weekKey, report.weekEnd),
          idempotencyKey,
        },
      };
      await kv.set(`transaction:${id}`, full);
      byKey.set(idempotencyKey, full);
      posted += 1;
      return full;
    };

    let savedTxId: string | undefined;
    if (walletPayment) {
      const saved = await writeTx(walletPayment, "credit");
      savedTxId = saved.id;
    }
    if (payoutDeduction) {
      await writeTx(payoutDeduction, "deduction");
    }

    const updatedEntry = {
      ...live,
      paymentSource,
      reconciliationStatus: "Verified",
      transactionId: savedTxId || live.transactionId,
      orgId: live.orgId || orgId,
      org_id: live.org_id || orgId,
      metadata: {
        ...(live.metadata || {}),
        paymentSource: fuelPaymentSourceToMeta(paymentSource),
        finalizedAt: new Date().toISOString(),
        finalizedByReport: reportId,
        splitApplied: split,
      },
    };
    await kv.set(`fuel_entry:${entryId}`, updatedEntry);
  }

  return { posted };
}
