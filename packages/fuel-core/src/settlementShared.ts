/**
 * Shared settlement helpers — single source for finalize/sync idempotency keys.
 * App settlementService wrappers may differ; this formula must not.
 */

// One-week rule (ADR 0007): settlement entry day must be tz-explicit so a UTC
// timestamp near midnight never buckets into the wrong fleet week.
import { fleetCalendarDay, DEFAULT_FLEET_TZ } from '../../finance-core/src/periodKey.ts';

export function enterpriseFuelSyncIdempotencyKey(
  reportId: string,
  entryId: string,
  kind: 'credit' | 'deduction',
): string {
  return `enterprise_fuel_sync:${reportId}:${entryId}:${kind}:v1`;
}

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

/**
 * Fleet-calendar day (YYYY-MM-DD, America/Jamaica) from stored date/datetime.
 * A bare YMD passes through; a UTC timestamp is projected into the fleet tz so
 * an 11:30pm-UTC entry stays on the correct Jamaica day / settlement week.
 */
export function fuelSettlementEntryYmd(
  d: string | undefined | null,
  fleetTz: string = DEFAULT_FLEET_TZ,
): string {
  if (!d || typeof d !== 'string') return '';
  const bare = d.split(' ')[0] || '';
  if (!bare) return '';
  return fleetCalendarDay(bare, fleetTz);
}
