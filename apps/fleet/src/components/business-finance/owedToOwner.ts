/**
 * Owed to owner — client helpers for the Business Finance card.
 * Server (fleet-fuel /fuel/owed-to-owner) filters and adds up; these helpers
 * only pick the date window and work out what the owner ticked.
 */
import { api } from '../../services/api';

export type OwedToOwnerRow = {
  id: string;
  date: string;
  vehicleId: string | null;
  plate: string | null;
  amount: number;
  location: string | null;
};

export type OwedToOwnerResponse = {
  from: string;
  to: string;
  rows: OwedToOwnerRow[];
  total: number;
  count: number;
  truncated?: boolean;
};

export type OwedToOwnerRepaidResponse = {
  repaid: string[];
  refused: Array<{ id: string; reason: string }>;
  amount: number;
  repaidAt: string;
};

/** How far back the running total looks (server allows up to 3 years). */
export const OWED_LOOKBACK_DAYS = 730;

function ymdUtc(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Running-total window: the last two years up to today. */
export function owedToOwnerRange(now: Date = new Date()): { from: string; to: string } {
  const from = new Date(now.getTime() - OWED_LOOKBACK_DAYS * 86_400_000);
  return { from: ymdUtc(from), to: ymdUtc(now) };
}

/** Sum of the ticked rows, in cents to avoid float drift. */
export function selectedOwedTotal(rows: OwedToOwnerRow[], selected: ReadonlySet<string>): number {
  const cents = rows.reduce(
    (sum, r) => (selected.has(r.id) ? sum + Math.round((Number(r.amount) || 0) * 100) : sum),
    0,
  );
  return cents / 100;
}

/** Keep only ticks that still point at a listed row (after a refresh). */
export function pruneSelection(rows: OwedToOwnerRow[], selected: ReadonlySet<string>): Set<string> {
  const ids = new Set(rows.map((r) => r.id));
  return new Set([...selected].filter((id) => ids.has(id)));
}

/** Plain message for the result of Mark paid back. */
export function repaidMessage(res: OwedToOwnerRepaidResponse, formatMoney: (n: number) => string): string {
  const done = res.repaid.length;
  const skipped = res.refused.length;
  const head = done
    ? `${done} fill${done === 1 ? '' : 's'} marked paid back (${formatMoney(res.amount)}).`
    : 'Nothing was marked paid back.';
  return skipped ? `${head} ${skipped} could not be changed — refresh and try again.` : head;
}

export function fetchOwedToOwner(now: Date = new Date()): Promise<OwedToOwnerResponse> {
  return api.getFuelOwedToOwner(owedToOwnerRange(now));
}

export function markOwedToOwnerRepaid(entryIds: string[]): Promise<OwedToOwnerRepaidResponse> {
  return api.markFuelOwedToOwnerRepaid(entryIds);
}
