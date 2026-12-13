import { describe, expect, it } from 'vitest';
import { format } from 'date-fns';
import { cashWeeksFromPeriods, type DriverFinancialPeriodClient } from './useDriverFinancialPeriods';

function period(anchor: string, cashCollected: number, cashReturned: number, tripCount = 3) {
  return {
    driverId: 'd1',
    periodAnchor: anchor,
    periodEnd: anchor,
    cashCollected,
    cashReturned,
    tripCount,
  } as unknown as DriverFinancialPeriodClient;
}

describe('cashWeeksFromPeriods (direct wallet link, no trips loaded)', () => {
  it('returns [] when there are no periods', () => {
    expect(cashWeeksFromPeriods(undefined)).toEqual([]);
    expect(cashWeeksFromPeriods([])).toEqual([]);
  });

  it('builds one Monday–Sunday week per period, most recent first', () => {
    const weeks = cashWeeksFromPeriods([
      period('2026-11-30', 12000, 0),
      period('2026-12-07', 8000, 8000),
      period('2026-11-23', 5000, 2000),
    ]);
    expect(weeks.map((w) => format(w.start, 'yyyy-MM-dd'))).toEqual([
      '2026-12-07',
      '2026-11-30',
      '2026-11-23',
    ]);
    expect(format(weeks[0].end, 'yyyy-MM-dd')).toBe('2026-12-13');
    expect(weeks.map((w) => w.status)).toEqual(['Paid', 'Unpaid', 'Partial']);
    expect(weeks[2]).toMatchObject({ amountOwed: 5000, amountPaid: 2000, balance: 3000, tripCount: 3 });
    expect(weeks[2].breakdown.cashCollected).toBe(5000);
  });

  it('marks empty and over-collected weeks, skips bad or repeated anchors', () => {
    const weeks = cashWeeksFromPeriods([
      period('2026-12-07', 0, 0),
      period('2026-11-30', 1000, 1500),
      period('2026-11-30', 999, 0),
      period('', 50, 0),
    ]);
    expect(weeks).toHaveLength(2);
    expect(weeks[0].status).toBe('No Activity');
    expect(weeks[1].status).toBe('Over-collected');
    expect(weeks[1].balance).toBe(-500);
  });
});
