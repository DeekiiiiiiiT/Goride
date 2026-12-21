import { describe, expect, it } from 'vitest';
import { jmd, pct, rangeLabel, dayMonth } from './bfUi';
import { pnlLines } from './pnlLines';
import type { BusinessFinanceSummary } from '@roam/finance-core';

describe('bfUi', () => {
  it('formats Jamaican dollars like the Stitch screens', () => {
    expect(jmd(96400)).toBe('J$96,400.00');
    expect(jmd(0.004)).toBe('J$0.00');
    expect(jmd(95900, true)).toBe('J$95,900.00');
    expect(jmd(-120)).toBe('\u2212J$120.00');
    expect(jmd(-120, true)).toBe('−J$120.00');
    expect(jmd(Number.NaN)).toBe('—');
  });

  it('labels a date range', () => {
    expect(rangeLabel('2026-11-30', '2026-12-06')).toBe('Mon 30 Nov – Sun 6 Dec 2026');
    expect(rangeLabel('2025-12-29', '2026-01-04')).toBe('Mon 29 Dec 2025 – Sun 4 Jan 2026');
    expect(dayMonth('2026-11-23')).toBe('23 Nov');
  });

  it('shares stay between 0 and 100', () => {
    expect(pct(26800, 41250)).toBe(65);
    expect(pct(5, 0)).toBe(0);
  });
});

describe('pnlLines', () => {
  const s: BusinessFinanceSummary = {
    from: '2026-11-30',
    to: '2026-12-06',
    weekStatus: 'Open',
    moneyIn: { fares: 95900, tips: 500, otherIncome: 0, total: 96400 },
    moneyOut: { fuel: 26800, tolls: 2150, rebatesMinor: 0, maintenance: 8500, fixed: 3000, other: 800, driverPay: 25050, total: 66300 },
    profit: { beforeDriverPay: 55150, marginPercent: 31, driverPay: 25050, fleetProfit: 30100 },
    driverCash: { stillHeld: 12300, drivers: 2 },
    bankWeeks: [],
    notes: [],
  };

  it('follows the statement on Screen 3 and hides empty other income', () => {
    expect(pnlLines(s).map(([, label]) => label)).toEqual([
      'Fares', 'Tips', 'Total money in', 'Driver pay', 'Fuel', 'Tolls', 'Maintenance', 'Fixed costs', 'Other',
      'Total money out', 'Profit',
    ]);
  });

  it('profit is after driver pay', () => {
    expect(pnlLines(s).find(([, l]) => l === 'Profit')?.[2]).toBe(30100);
  });

  it('shows other income when there is some', () => {
    const lines = pnlLines({ ...s, moneyIn: { ...s.moneyIn, otherIncome: 40, total: 96440 } });
    expect(lines.find(([, l]) => l === 'Other income')?.[2]).toBe(40);
  });
});
