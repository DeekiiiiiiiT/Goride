import { describe, expect, it } from 'vitest';
import { computeWeekResult, type WeekStatementRow } from './weekResult.ts';

const KERON = 'keron';

// Real closed statements, week of 28 Sep 2026 (one driver).
const week28Sep: WeekStatementRow[] = [
  { kind: 'earnings', driverId: KERON, version: 50, amountsMinor: { gross: 9341040, driverShare: 3268025, companyShare: 6073015, passengerCash: 4156030, tipsPaidToDriver: 0 } },
  { kind: 'fuel', driverId: KERON, version: 1, amountsMinor: { totalSpend: 2800000, driverShare: 281540, companyShare: 2518460 } },
  { kind: 'toll', driverId: KERON, version: 1, amountsMinor: { totalSpend: 175500, reimbursed: 175500, chargedToDriver: 0, netLoss: 0 } },
  { kind: 'settlement', driverId: KERON, version: 1, amountsMinor: { settlementPaid: 175393, settlementAmount: 0 } },
];

describe('computeWeekResult', () => {
  it('28 Sep: Revenue 93,410.40 − Expenses 28,000 = Profit 65,410.40; Fleet 35,545.55 + Driver 29,864.85', () => {
    const r = computeWeekResult(week28Sep);
    expect(r.revenueMinor).toBe(9341040);
    expect(r.expensesMinor).toBe(2800000);
    expect(r.tollsMinor).toBe(0);
    expect(r.profitMinor).toBe(6541040);
    expect(r.driverProfitMinor).toBe(2986485);
    expect(r.fleetProfitMinor).toBe(3554555);
    expect(r.marginPercent).toBe(70);
    expect(r.fleetSharePercent).toBe(54);
    expect(r.driverSharePercent).toBe(46);
    expect(r.driverCount).toBe(1);
  });

  it('21 Sep: tips paid to the driver and a toll charged to the driver count in driver profit', () => {
    const r = computeWeekResult([
      { kind: 'earnings', driverId: KERON, version: 61, amountsMinor: { gross: 11467720, driverShare: 3773325, tipsPaidToDriver: 30000 } },
      { kind: 'fuel', driverId: KERON, version: 2, amountsMinor: { totalSpend: 3100000, driverShare: 365445 } },
      { kind: 'toll', driverId: KERON, version: 1, amountsMinor: { totalSpend: 359500, reimbursed: 332000, chargedToDriver: 27500 } },
    ]);
    expect(r.expensesMinor).toBe(3100000 + 27500);
    expect(r.driverProfitMinor).toBe(3773325 + 30000 - 365445 - 27500);
    expect(r.fleetProfitMinor + r.driverProfitMinor).toBe(r.profitMinor);
  });

  it('adds up every driver and uses only the latest statement per driver and kind', () => {
    const r = computeWeekResult([
      ...week28Sep,
      { kind: 'earnings', driverId: KERON, version: 49, amountsMinor: { gross: 1, driverShare: 1 } },
      { kind: 'earnings', driverId: 'b', version: 1, amountsMinor: { gross: 1000000, driverShare: 300000 } },
      { kind: 'fuel', driverId: 'b', version: 1, amountsMinor: { totalSpend: 200000, driverShare: 20000 } },
    ]);
    expect(r.driverCount).toBe(2);
    expect(r.revenueMinor).toBe(9341040 + 1000000);
    expect(r.driverProfitMinor).toBe(2986485 + 280000);
    expect(r.fleetProfitMinor + r.driverProfitMinor).toBe(r.profitMinor);
  });

  it('a loss week has no share percents', () => {
    const r = computeWeekResult([
      { kind: 'earnings', driverId: KERON, version: 1, amountsMinor: { gross: 4000000, driverShare: 1240000 } },
      { kind: 'fuel', driverId: KERON, version: 1, amountsMinor: { totalSpend: 4550000, driverShare: 0 } },
    ]);
    expect(r.profitMinor).toBe(-550000);
    expect(r.driverProfitMinor).toBe(1240000);
    expect(r.fleetProfitMinor).toBe(-1790000);
    expect(r.fleetSharePercent).toBeNull();
    expect(r.driverSharePercent).toBeNull();
  });

  it('an empty week is all zeros with no margin', () => {
    const r = computeWeekResult([]);
    expect(r.revenueMinor).toBe(0);
    expect(r.marginPercent).toBeNull();
    expect(r.driverCount).toBe(0);
  });
});
