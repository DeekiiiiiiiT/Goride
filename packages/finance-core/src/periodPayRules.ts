import { STATUS_CASH_HELD_EPS } from './money.ts';

/**
 * One set of week-status rules for every pay screen (Fleet, Roam Driver, exports).
 * Before this, the driver app called a week final once fuel was locked while
 * Fleet still waited for tolls (acct-payouts PAY-03).
 */

export type PeriodStatusLike = {
  fuelStatus?: string | null;
  fuelFinalized?: boolean | null;
  tollStatus?: string | null;
  tollWorkflowActionable?: number | null;
  tollUnmatchedCount?: number | null;
  payoutStatus?: string | null;
  cashStillHeld?: number | null;
  metadata?: Record<string, unknown> | null;
};

export type PeriodPayStatus = 'Finalized' | 'Awaiting Cash' | 'Awaiting Tolls' | 'Pending';

/** True only when the fuel week is locked (fuelStatus), not when money events were posted. */
export function periodFuelWeekLocked(p: PeriodStatusLike): boolean {
  const fs = String(p.fuelStatus || '').toLowerCase();
  if (fs === 'finalized') return true;
  if (fs === 'n/a' || fs === 'pending' || fs === 'in_progress') return false;
  return !!p.fuelFinalized;
}

/** Tolls are reconciled (or not used) and nothing is left to match. */
export function periodTollsClear(p: PeriodStatusLike): boolean {
  const ts = String(p.tollStatus || '').toLowerCase();
  return (
    (ts === 'reconciled' || ts === 'n/a') &&
    Number(p.tollWorkflowActionable || 0) === 0 &&
    Number(p.tollUnmatchedCount || 0) === 0
  );
}

function forceReleased(p: PeriodStatusLike): boolean {
  const m = (p.metadata || {}) as { forceRelease?: { at?: unknown }; forceReleasedAt?: unknown };
  return !!m.forceRelease?.at || !!m.forceReleasedAt;
}

/** The week's money is final: fuel locked and tolls clear (or the owner force-released it). */
export function periodMoneyUnlocked(p: PeriodStatusLike): boolean {
  return (periodFuelWeekLocked(p) && periodTollsClear(p)) || forceReleased(p);
}

/** Payout status shown on every pay screen. */
export function periodPayStatus(p: PeriodStatusLike, cashHeldEps = STATUS_CASH_HELD_EPS): PeriodPayStatus {
  const s = String(p.payoutStatus || '').toLowerCase();
  if (s === 'finalized') return 'Finalized';
  if (s === 'awaiting_cash') return 'Awaiting Cash';
  if (s === 'awaiting_tolls') return 'Awaiting Tolls';
  const fuelLocked = periodFuelWeekLocked(p);
  const tollsClear = periodTollsClear(p);
  if (fuelLocked && (tollsClear || forceReleased(p))) {
    return Number(p.cashStillHeld) > cashHeldEps ? 'Awaiting Cash' : 'Finalized';
  }
  if (fuelLocked && !tollsClear) return 'Awaiting Tolls';
  return 'Pending';
}
