/**
 * PAY-06: odd results to look at before a week closes. Warnings only: they never block the
 * close and never change any number.
 */

export type OddPayWeek = {
  driverId: string;
  weekKey: string;
  driverShare: number;
  driverSharePercent: number | null;
  tripCount: number;
  settlementAmount: number;
  cashCollected: number;
  earningsGross: number;
};

export type OddPayKind = 'unusual_pay' | 'no_trips_money_owed' | 'share_changed' | 'cash_above_fares';

export type OddPayResult = {
  driverId: string;
  kind: OddPayKind;
  message: string;
};

/** Pay more than 50 % away from the driver's usual, and at least this much (J$). */
export const ODD_PAY_MIN_GAP = 10_000;
export const ODD_PAY_RATIO = 0.5;

const r0 = (n: number) => Math.round(n).toLocaleString('en-US');

/**
 * @param week   every driver's row for the week being closed
 * @param before the same drivers' earlier weeks (any order); the last 4 per driver are used
 */
export function payOddResults(week: OddPayWeek[], before: OddPayWeek[]): OddPayResult[] {
  const out: OddPayResult[] = [];
  const history = new Map<string, OddPayWeek[]>();
  for (const b of before) {
    const list = history.get(b.driverId) || [];
    list.push(b);
    history.set(b.driverId, list);
  }
  for (const w of week) {
    const past = (history.get(w.driverId) || [])
      .filter((p) => p.weekKey < w.weekKey)
      .sort((a, b) => b.weekKey.localeCompare(a.weekKey))
      .slice(0, 4);

    const worked = past.filter((p) => p.tripCount > 0);
    if (worked.length >= 2 && w.tripCount > 0) {
      const usual = worked.reduce((s, p) => s + p.driverShare, 0) / worked.length;
      const gap = w.driverShare - usual;
      if (Math.abs(gap) >= ODD_PAY_MIN_GAP && usual > 0 && Math.abs(gap) / usual > ODD_PAY_RATIO) {
        out.push({
          driverId: w.driverId,
          kind: 'unusual_pay',
          message: `Pay J$${r0(w.driverShare)} is ${gap > 0 ? 'much higher' : 'much lower'} than usual (about J$${r0(usual)}).`,
        });
      }
    }

    // settlement_amount < 0: the driver owes the fleet (holds more cash than earned).
    if (w.tripCount === 0 && Math.abs(w.settlementAmount) > 0.01) {
      out.push({
        driverId: w.driverId,
        kind: 'no_trips_money_owed',
        message: `No trips this week, but J$${r0(Math.abs(w.settlementAmount))} is ${w.settlementAmount < 0 ? 'owed by' : 'owed to'} the driver.`,
      });
    }

    const last = past[0];
    if (
      last &&
      w.driverSharePercent != null &&
      last.driverSharePercent != null &&
      Math.abs(w.driverSharePercent - last.driverSharePercent) > 0.5
    ) {
      out.push({
        driverId: w.driverId,
        kind: 'share_changed',
        message: `Driver share changed from ${last.driverSharePercent}% to ${w.driverSharePercent}%.`,
      });
    }

    if (w.cashCollected > w.earningsGross + 0.01) {
      out.push({
        driverId: w.driverId,
        kind: 'cash_above_fares',
        message: `Cash collected J$${r0(w.cashCollected)} is more than all fares J$${r0(w.earningsGross)}.`,
      });
    }
  }
  return out;
}
