import { describe, expect, it } from 'vitest';
import { rollUpSavedWeeksIntoMonths } from './rollUpSavedWeeks';
import type { PayoutPeriodRow } from '../types/driverPayoutPeriod';

const row = (start: string, end: string, extra: Partial<PayoutPeriodRow> = {}) =>
  ({
    periodStart: new Date(`${start}T00:00:00`),
    periodEnd: new Date(`${end}T00:00:00`),
    isFinalized: true,
    ...extra,
  }) as PayoutPeriodRow;

describe('rollUpSavedWeeksIntoMonths (PAY-07)', () => {
  const month = row('2026-11-01', '2026-11-30');

  it('adds the saved settlement of weeks whose Monday is in the month', () => {
    const weeks = [
      row('2026-10-26', '2026-11-01', { settlementAmount: 999 }), // October week
      row('2026-11-02', '2026-11-08', { settlementAmount: -1500 }),
      row('2026-11-30', '2026-12-06', { settlementAmount: 700 }), // Monday 30 Nov → November
    ];
    const [m] = rollUpSavedWeeksIntoMonths([month], weeks);
    expect(m.settlementFromWeeks).toEqual({ settlement: -800, weeks: 2, openWeeks: 0 });
  });

  it('skips carried weeks and counts open weeks', () => {
    const weeks = [
      row('2026-11-02', '2026-11-08', { settlementAmount: -1500, custodyTransferredTo: '2026-11-09' }),
      row('2026-11-09', '2026-11-15', { settlementAmount: -2000 }),
      row('2026-11-16', '2026-11-22', { isFinalized: false, settlementAmount: 50 }),
    ];
    const [m] = rollUpSavedWeeksIntoMonths([month], weeks);
    expect(m.settlementFromWeeks).toEqual({ settlement: -2000, weeks: 1, openWeeks: 1 });
  });

  it('leaves a month with no saved week alone', () => {
    const [m] = rollUpSavedWeeksIntoMonths([month], [row('2026-11-02', '2026-11-08', { isFinalized: false })]);
    expect(m.settlementFromWeeks).toBeUndefined();
  });
});
