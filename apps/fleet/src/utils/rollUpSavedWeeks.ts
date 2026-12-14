import type { PayoutPeriodRow } from '../types/driverPayoutPeriod';

const round2 = (n: number) => Math.round(n * 100) / 100;
const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Monthly view: "who owes whom" comes from the saved weekly settlements, never a fresh
 * month-long sum (acct-payouts PAY-07). A week belongs to the month its Monday is in.
 * A week whose balance was carried to a later week counts in that later week only.
 * Fares, trips and cash stay as the month's own figures.
 */
export function rollUpSavedWeeksIntoMonths(
  monthRows: PayoutPeriodRow[],
  weekRows: PayoutPeriodRow[],
): PayoutPeriodRow[] {
  if (!weekRows.length) return monthRows;
  return monthRows.map((m) => {
    const from = dayKey(m.periodStart);
    const to = dayKey(m.periodEnd);
    const weeks = weekRows.filter((w) => {
      const k = dayKey(w.periodStart);
      return k >= from && k <= to;
    });
    const saved = weeks.filter((w) => w.isFinalized && w.settlementAmount != null && !w.custodyTransferredTo);
    if (!saved.length) return m;
    return {
      ...m,
      settlementFromWeeks: {
        settlement: round2(saved.reduce((s, w) => s + (Number(w.settlementAmount) || 0), 0)),
        weeks: saved.length,
        openWeeks: weeks.filter((w) => !w.isFinalized).length,
      },
    };
  });
}
