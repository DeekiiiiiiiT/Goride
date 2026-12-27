import { FUEL_SPEND_EPS } from './fuelMoneyEpsilon';

export type AutoClosePeriodLike = {
  locked?: boolean;
  actionableTotal?: number;
  netLeakage?: number;
  leakageReviewed?: boolean;
  totalSpend?: number;
  hasSettlementSnapshots?: boolean;
};

export type AutoCloseSkipReason =
  | 'locked'
  | 'actionables'
  | 'leakage'
  | 'missing_snapshots';

export type AutoCloseEvaluation = {
  eligible: boolean;
  reason?: AutoCloseSkipReason;
};

/** Shared eligibility matrix with server auto-close (NEW-9). */
export function evaluateAutoCloseEligibility(period: AutoClosePeriodLike): AutoCloseEvaluation {
  if (period.locked) return { eligible: false, reason: 'locked' };
  if ((period.actionableTotal || 0) > 0) return { eligible: false, reason: 'actionables' };
  if (!period.leakageReviewed && Math.abs(Number(period.netLeakage) || 0) > FUEL_SPEND_EPS) {
    return { eligible: false, reason: 'leakage' };
  }

  return { eligible: true };
}

export function shouldAutoClosePeriod(period: AutoClosePeriodLike): boolean {
  return evaluateAutoCloseEligibility(period).eligible;
}

export function autoCloseStatusBadge(period: AutoClosePeriodLike): {
  label: string;
  tone: 'eligible';
} | null {
  return evaluateAutoCloseEligibility(period).eligible
    ? { label: 'Eligible for auto-close', tone: 'eligible' }
    : null;
}
