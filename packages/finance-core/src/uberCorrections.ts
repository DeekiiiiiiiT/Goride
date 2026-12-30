/**
 * Uber corrections to an older trip ("trip fare adjust order" rows whose trip is not in the upload).
 * They are booked on their own as `prior_period_adjustment` with metadata.uberCorrection = true, in the
 * week Uber sends them, or in the next open week when that one is closed (late_rows_forward.ts).
 * Older adjustments without the mark stay out of pay: their money is already inside a trip.
 */
export type UberCorrectionKind = 'fare' | 'tip';

type AdjustmentLike = {
  eventType?: string | null;
  netAmount?: number | null;
  direction?: string | null;
  metadata?: Record<string, unknown> | null;
};

/**
 * The books keep the size and the direction apart, so the direction decides the sign. A row that cancels
 * another has the opposite direction, so cancelling a minus gives the money back.
 */
export function signedAdjustmentAmount(e: AdjustmentLike): number {
  const n = Number(e.netAmount) || 0;
  const reversal = e.metadata?.reversal === true || e.metadata?.reversal === 'true';
  if (e.direction === 'outflow') return -Math.abs(n);
  if (e.direction === 'inflow') return reversal ? Math.abs(n) : n;
  return reversal ? -Math.abs(n) : n;
}

/** 'fare' or 'tip' for a correction that counts on its own, otherwise null. */
export function uberCorrectionKind(e: AdjustmentLike): UberCorrectionKind | null {
  if (String(e.eventType || '') !== 'prior_period_adjustment') return null;
  const m = e.metadata ?? {};
  if (m.uberCorrection !== true && m.uberCorrection !== 'true') return null;
  return m.correctionKind === 'tip' ? 'tip' : 'fare';
}
