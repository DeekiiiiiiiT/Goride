import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FinancialTransaction } from '../types/data';
import type { DriverFinancialPeriodClient } from '../types/driverPayoutPeriod';
import { buildEarningsWeeksFromPeriods } from './fleetExpenseItems';
import { parseSafeDate } from './timeUtils';

// Jamaica is behind London, where a plain date read with new Date() lands on the day before.
const before = process.env.TZ;
beforeAll(() => {
  process.env.TZ = 'America/Jamaica';
});
afterAll(() => {
  process.env.TZ = before;
});

describe('a plain date is the day it names', () => {
  it('22 December stays 22 December', () => {
    const d = parseSafeDate('2026-12-22');
    expect([d.getMonth() + 1, d.getDate()]).toEqual([12, 22]);
  });

  it("a Monday expense counts in that Monday's week, not the week before", () => {
    const weeks = buildEarningsWeeksFromPeriods({
      periods: ['2026-12-21', '2026-12-14'].map((periodAnchor) => ({ periodAnchor })) as unknown as DriverFinancialPeriodClient[],
      transactions: [{ id: 't1', type: 'Expense', category: 'Maintenance', date: '2026-12-21', amount: -500 }] as unknown as FinancialTransaction[],
    });
    const cost = (key: string) => JSON.stringify(weeks.find((w) => JSON.stringify(w).includes(key)));
    expect(cost('2026-12-21')).toContain('500');
    expect(cost('2026-12-14')).not.toContain('500');
  });
});
