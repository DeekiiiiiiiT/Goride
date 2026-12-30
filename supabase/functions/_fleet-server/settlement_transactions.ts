/**
 * A-11: Indexed mirror for driver settlement transactions.
 * Dual-write on KV persist; read path switches via SETTLEMENT_TX_TABLE_READ=true.
 * PostgREST does not expose ledger — use public.driver_settlement_transactions view.
 */
import { getServiceClient } from "./service_client.ts";
import { periodKeyFor, DEFAULT_FLEET_TZ } from "../../../packages/finance-core/src/periodKey.ts";
import { isSettlementParticipantTransaction } from "../../../packages/finance-core/src/driverCashPayment.ts";
import { getFleetTimezone } from "./timezone_helper.tsx";

/** Tests swap the database here. */
export const settlementTransactionsTestHooks = {
  client: undefined as (() => ReturnType<typeof getServiceClient>) | undefined,
  readMappedKvKeysStrict: undefined as ((keys: string[]) => Promise<Map<string, unknown>>) | undefined,
};

function ledgerSb() {
  return settlementTransactionsTestHooks.client?.() ?? getServiceClient();
}

/** @deprecated use isSettlementParticipantTransaction — kept as alias for call sites */
export function isSettlementMirrorTransaction(tx: Record<string, unknown>): boolean {
  return isSettlementParticipantTransaction(tx as Parameters<typeof isSettlementParticipantTransaction>[0]);
}

export function resolveTransactionPeriodAnchor(
  tx: Record<string, unknown>,
  timezone = DEFAULT_FLEET_TZ,
): string | null {
  const meta = (tx.metadata || {}) as Record<string, unknown>;
  const start = meta.workPeriodStart || meta.periodAnchor || meta.settlementWeek;
  if (start) return String(start).slice(0, 10);
  const date = tx.date;
  if (!date) return null;
  return periodKeyFor(String(date), timezone);
}

/**
 * Upsert settlement-participant transaction into indexed table (idempotent). Throws when it could
 * not be saved: the pay week adds up this copy, so a payment without it must stay unfinished.
 */
export async function mirrorSettlementTransaction(
  tx: Record<string, unknown>,
  timezone?: string,
): Promise<void> {
  if (!tx?.id || !tx?.driverId) return;
  if (!isSettlementParticipantTransaction(tx as Parameters<typeof isSettlementParticipantTransaction>[0])) {
    return;
  }
  const tz = timezone || (await getFleetTimezone());
  const periodAnchor = resolveTransactionPeriodAnchor(tx, tz);
  if (!periodAnchor) return;

  const { error } = await ledgerSb()
    .from("driver_settlement_transactions")
    .upsert(
      {
        driver_id: String(tx.driverId),
        period_anchor: periodAnchor,
        transaction_id: String(tx.id),
        payload: tx,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "driver_id,transaction_id" },
    );
  if (error) {
    console.error("[settlement_transactions] mirror failed:", error.message);
    throw new Error(`settlement mirror save failed: ${error.message}`);
  }
}

/** The database returns at most this many rows at a time. */
const PAGE = 1000;

/** Load all mirrored txs for a driver (bounded vs global KV scan). */
export async function loadMirroredDriverTransactions(
  driverId: string,
): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await ledgerSb()
      .from("driver_settlement_transactions")
      .select("payload")
      .eq("driver_id", driverId)
      .order("transaction_id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) {
      // Throw so callers can fall back to KV — returning [] silently zeros settlement_paid.
      console.error("[settlement_transactions] load failed:", error.message);
      throw new Error(`settlement mirror load failed: ${error.message}`);
    }
    const rows = (data || []) as { payload: Record<string, unknown> }[];
    for (const r of rows) if (r.payload) out.push(r.payload);
    if (rows.length < PAGE) return out;
  }
}

/** Drop mirror row(s) when the source transaction is deleted (Undo Pay / Collect). */
export async function unmirrorSettlementTransactions(
  transactionIds: string[],
): Promise<void> {
  const ids = [
    ...new Set(
      transactionIds.map((x) => String(x || "").trim()).filter(Boolean),
    ),
  ];
  if (ids.length === 0) return;
  const { error } = await ledgerSb()
    .from("driver_settlement_transactions")
    .delete()
    .in("transaction_id", ids);
  if (error) {
    console.error("[settlement_transactions] unmirror failed:", error.message);
    throw new Error(`settlement mirror delete failed: ${error.message}`);
  }
}

export async function unmirrorSettlementTransaction(
  transactionId: string,
): Promise<void> {
  await unmirrorSettlementTransactions([transactionId]);
}

/**
 * Presence check for source txs without importing kv_store (CI deno-check graph).
 * Fleet table first, then legacy KV keys. A failed read throws: "could not look" must never be
 * taken for "the record is gone", because the caller deletes what is gone.
 */
async function loadLiveTransactionKeys(txIds: string[]): Promise<Set<string>> {
  const keys = txIds.map((txId) => `transaction:${txId}`);
  const live = new Set<string>();
  const readStrict = settlementTransactionsTestHooks.readMappedKvKeysStrict ??
    (await import("./fleet_table_read_thru.ts")).readMappedKvKeysStrict;
  const CHUNK = 200;
  for (let i = 0; i < keys.length; i += CHUNK) {
    const chunk = keys.slice(i, i + CHUNK);
    const mapped = await readStrict(chunk);
    for (const [key, value] of mapped.entries()) {
      if (value != null) live.add(key);
    }
    const missing = chunk.filter((k) => !live.has(k));
    if (missing.length === 0) continue;
    const { data, error } = await ledgerSb()
      .from("kv_store_37f42386")
      .select("key")
      .in("key", missing);
    if (error) throw new Error(`settlement record check failed: ${error.message}`);
    for (const row of data || []) {
      if (row?.key) live.add(String(row.key));
    }
  }
  return live;
}

/**
 * Mirror rows whose KV/fleet source is gone keep settlement_paid inflated after Undo.
 * Purge those orphans and return Settlement Week anchors that need a cash re-sync.
 */
export async function purgeOrphanSettlementMirrorsForDriver(
  driverId: string,
): Promise<{ purgedCount: number; periodAnchors: string[] }> {
  const id = String(driverId || "").trim();
  if (!id) return { purgedCount: 0, periodAnchors: [] };

  const mirrored = await loadMirroredDriverTransactions(id);
  if (mirrored.length === 0) return { purgedCount: 0, periodAnchors: [] };

  const rows = mirrored
    .map((tx) => ({ tx, txId: String(tx.id || "").trim() }))
    .filter((r) => r.txId);
  const txIds = rows.map((r) => r.txId);
  if (txIds.length === 0) return { purgedCount: 0, periodAnchors: [] };

  // Do NOT import kv_store here — that pulls the full fleet graph into
  // `deno check` via rush_settlement_routes and fails CI (circular dual-write).
  const liveByKey = await loadLiveTransactionKeys(txIds);

  const orphanIds: string[] = [];
  const anchors = new Set<string>();
  for (const { tx, txId } of rows) {
    if (liveByKey.has(`transaction:${txId}`)) continue;
    orphanIds.push(txId);
    const anchor = resolveTransactionPeriodAnchor(tx);
    if (anchor && /^\d{4}-\d{2}-\d{2}$/.test(anchor)) anchors.add(anchor);
  }

  if (orphanIds.length > 0) {
    await unmirrorSettlementTransactions(orphanIds);
    console.warn(
      `[settlement_transactions] purged ${orphanIds.length} orphan mirror(s) driver=${id}`,
    );
  }
  return { purgedCount: orphanIds.length, periodAnchors: [...anchors] };
}

export function settlementTxTableReadEnabled(): boolean {
  // Default ON after A-11 backfill+parity. Set SETTLEMENT_TX_TABLE_READ=false to roll back to fleet scan.
  const raw = Deno.env.get("SETTLEMENT_TX_TABLE_READ");
  if (raw === "false" || raw === "0") return false;
  return true;
}
