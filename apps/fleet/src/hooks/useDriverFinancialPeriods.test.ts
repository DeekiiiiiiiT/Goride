import { describe, expect, it } from 'vitest';
import { format } from 'date-fns';
import {
  cashWeekStatus,
  cashWeeksFromPeriods,
  overlayCashWeeksFromPeriods,
  type DriverFinancialPeriodClient,
} from './useDriverFinancialPeriods';

function period(anchor: string, cashCollected: number, cashReturned: number, tripCount = 3, cashWrittenOff = 0) {
  return {
    driverId: 'd1',
    periodAnchor: anchor,
    periodEnd: anchor,
    cashCollected,
    cashReturned,
    cashWrittenOff,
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

describe('written-off cash settles a Cash Wallet week', () => {
  it('cashWeekStatus counts write-offs as settled but never as returned cash', () => {
    expect(cashWeekStatus(5000, 0, 5000)).toBe('Paid');
    expect(cashWeekStatus(5000, 2000, 3000)).toBe('Paid');
    expect(cashWeekStatus(5000, 0, 1000)).toBe('Partial');
    expect(cashWeekStatus(5000, 0, 0)).toBe('Unpaid');
    expect(cashWeekStatus(5000, 6000, 0)).toBe('Over-collected');
    expect(cashWeekStatus(5000, 0, 9000)).toBe('Paid');
    expect(cashWeekStatus(0, 0, 0)).toBe('No Activity');
  });

  it('period-built week: fully written off → Paid, nothing still held, cash returned unchanged', () => {
    const [w] = cashWeeksFromPeriods([period('2026-11-30', 5000, 1000, 3, 4000)]);
    expect(w).toMatchObject({ status: 'Paid', amountPaid: 1000, balance: 0 });
  });

  it('overlay: status and balance follow the server numbers incl. write-offs', () => {
    const start = new Date(2026, 10, 30);
    const tripWeek = {
      start,
      amountOwed: 0,
      amountPaid: 0,
      balance: 0,
      status: 'No Activity' as const,
      breakdown: { cashCollected: 0 },
    };
    const [w] = overlayCashWeeksFromPeriods([tripWeek], [period('2026-11-30', 5000, 0, 3, 5000)]);
    expect(w).toMatchObject({ amountOwed: 5000, amountPaid: 0, balance: 0, status: 'Paid' });
    const [p] = overlayCashWeeksFromPeriods([tripWeek], [period('2026-11-30', 5000, 1000, 3, 0)]);
    expect(p).toMatchObject({ balance: 4000, status: 'Partial' });
  });
});
