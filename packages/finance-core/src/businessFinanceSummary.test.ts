import { describe, expect, it } from 'vitest';
import {
  buildBusinessFinanceSummary,
  fuelNetFromTotals,
  recognizeFromPlatformTotals,
  tollNetFromTotals,
  type FinanceTotals,
  type FinanceTotalsMoney,
} from './businessFinanceSummary';

const zeroMoney: FinanceTotalsMoney = {
  fuelGross: 0,
  fuelRecovered: 0,
  fuelReinstated: 0,
  tollPlaza: 0,
  tollTripWashed: 0,
  tollTripCoverage: 0,
  tollRefund: 0,
  tollOffsetPlatform: 0,
  tollOffsetOther: 0,
  tollReinstated: 0,
  fixed: 0,
  fixedCoveredLump: 0,
  maintenance: 0,
  operating: 0,
  otherIncome: 0,
  rowCount: 0,
};

const round2 = (x: number) => Math.round(x * 100) / 100;

function totals(over: Partial<FinanceTotals> & { money?: Partial<FinanceTotalsMoney> } = {}): FinanceTotals {
  return {
    platforms: over.platforms ?? [],
    money: { ...zeroMoney, ...(over.money || {}) },
    bankWeeks: over.bankWeeks ?? [],
    drivers: over.drivers ?? {
      driverShare: 0,
      cashWrittenOff: 0,
      cashStillHeld: 0,
      driversHoldingCash: 0,
      weekCount: 0,
    },
  };
}

describe('recognizeFromPlatformTotals', () => {
  it('uses explicit fees when present, else implied', () => {
    const r = recognizeFromPlatformTotals([
      { platform: 'Uber', explicitFees: 100, impliedFees: 999, fareGross: 1000, tips: 50 },
      { platform: 'InDrive', explicitFees: 0, impliedFees: 30, fareGross: 300, tips: 0 },
    ]);
    expect(r).toEqual({ gross: 1350, fees: 130, tips: 50 });
  });

  it('skips platforms with nothing in them', () => {
    expect(recognizeFromPlatformTotals([{ platform: 'Other', explicitFees: 0, impliedFees: 0, fareGross: 0, tips: 0 }]))
      .toEqual({ gross: 0, fees: 0, tips: 0 });
  });
});

describe('netting on totals', () => {
  it('fuel: gross − recovered + reinstated, floored at 0', () => {
    expect(fuelNetFromTotals({ ...zeroMoney, fuelGross: 100, fuelRecovered: 30, fuelReinstated: 5 })).toEqual({ net: 75, clipped: false });
    expect(fuelNetFromTotals({ ...zeroMoney, fuelGross: 10, fuelRecovered: 30 })).toEqual({ net: 0, clipped: true });
  });

  it('tolls: unmatched trip tolls are coverage, leftover platform offsets still recover', () => {
    // plaza 500 + washed trip 40; recovered = refund 10 + other offset 20 + coverage 100 + max(0, 130 − 100)
    const m = {
      ...zeroMoney,
      tollPlaza: 500,
      tollTripWashed: 40,
      tollTripCoverage: 100,
      tollRefund: 10,
      tollOffsetOther: 20,
      tollOffsetPlatform: 130,
      tollReinstated: 7,
    };
    expect(tollNetFromTotals(m)).toEqual({ net: 540 - 160 + 7, clipped: false });
  });
});

describe('buildBusinessFinanceSummary', () => {
  it('uses the company toll cost when given, instead of the double-counted row sum', () => {
    // Row sum: 27,255 paid, but 18,635 offsets + 9,415 Uber lines say the same paybacks twice.
    const t = totals({ money: { tollPlaza: 27255, tollTripCoverage: 9415, tollOffsetPlatform: 18635, tollOffsetOther: 0 } });
    const fromRows = buildBusinessFinanceSummary({ from: '2026-08-01', to: '2026-08-31', totals: t, weekRead: null });
    const fromCost = buildBusinessFinanceSummary({ from: '2026-08-01', to: '2026-08-31', totals: t, weekRead: null, tollFleetCost: 2025 });
    expect(fromCost.moneyOut.tolls).toBe(2025);
    expect(fromCost.moneyOut.total).toBe(round2(fromRows.moneyOut.total - fromRows.moneyOut.tolls + 2025));
    expect(buildBusinessFinanceSummary({ from: 'a', to: 'b', totals: t, weekRead: null, tollFleetCost: -5 }).moneyOut.tolls).toBe(0);
  });

  it('counts tips passed on to drivers as driver pay', () => {
    const s = buildBusinessFinanceSummary({
      from: '2026-11-30',
      to: '2026-12-06',
      totals: totals({
        platforms: [{ platform: 'Uber', explicitFees: 0, impliedFees: 0, fareGross: 10000, tips: 400 }],
        money: { fuelGross: 1000 },
        drivers: { driverShare: 3000, tipsPaidToDriver: 400, cashWrittenOff: 0, cashStillHeld: 0, driversHoldingCash: 0, weekCount: 1 },
      }),
      weekRead: null,
    });
    expect(s.moneyIn.total).toBe(10400);
    expect(s.moneyOut.driverPay).toBe(3400);
    expect(s.moneyOut.total).toBe(4400);
    expect(s.profit).toEqual({ beforeDriverPay: 9400, marginPercent: 58, driverPay: 3400, fleetProfit: 6000 });
  });

  it('puts driver pay in money out and profit after it', () => {
    const s = buildBusinessFinanceSummary({
      from: '2026-11-30',
      to: '2026-12-06',
      totals: totals({
        platforms: [{ platform: 'Uber', explicitFees: 0, impliedFees: 0, fareGross: 95900, tips: 500 }],
        money: { fuelGross: 26800, tollPlaza: 2150, maintenance: 8500, fixed: 3000, operating: 800 },
        drivers: { driverShare: 25050, cashWrittenOff: 0, cashStillHeld: 12300, driversHoldingCash: 2, weekCount: 3 },
        bankWeeks: [{ weekStartYmd: '2026-11-23', allSum: 900, orgSum: 0, platform: 'Uber' }],
      }),
      weekRead: null,
    });
    expect(s.moneyIn).toEqual({ fares: 95900, tips: 500, otherIncome: 0, rentalIncome: 0, total: 96400 });
    expect(s.moneyOut).toEqual({
      fuel: 26800, tolls: 2150, rebatesMinor: 0, maintenance: 8500, fixed: 3000, other: 800,
      driverPay: 25050, total: 66300,
    });
    expect(s.profit).toEqual({ beforeDriverPay: 55150, marginPercent: 31, driverPay: 25050, fleetProfit: 30100 });
    expect(s.moneyIn.total - s.moneyOut.total).toBe(s.profit.fleetProfit);
    expect(s.driverCash).toEqual({ stillHeld: 12300, drivers: 2 });
    expect(s.bankWeeks).toEqual([{ weekStartYmd: '2026-11-23', expected: 900, platform: 'uber' }]);
  });

  it('uses sealed company fuel and coverage like the old bundle', () => {
    const s = buildBusinessFinanceSummary({
      from: '2026-11-30',
      to: '2026-12-06',
      totals: totals({ money: { fuelGross: 30000, fixed: 12000, fixedCoveredLump: 10000 } }),
      weekRead: {
        weekStatus: 'Closed',
        companyFuelSealed: true,
        sealedCompanyShare: 18000,
        engineCompanyShare: 17000,
        coverageRecognised: 2500,
        coveredSourceIds: ['c1'],
      },
    });
    expect(s.moneyOut.fuel).toBe(18000);
    expect(s.moneyOut.fixed).toBe(4500);
    expect(s.weekStatus).toBe('Closed');
  });

  it('falls back to the fuel engine share, then the ledger net', () => {
    const base = { weekStatus: 'Open' as const, companyFuelSealed: false, sealedCompanyShare: 0, coverageRecognised: 0, coveredSourceIds: [] };
    const t = totals({ money: { fuelGross: 30000 } });
    expect(buildBusinessFinanceSummary({ from: 'a', to: 'b', totals: t, weekRead: { ...base, engineCompanyShare: 17000 } }).moneyOut.fuel).toBe(17000);
    expect(buildBusinessFinanceSummary({ from: 'a', to: 'b', totals: t, weekRead: { ...base, engineCompanyShare: 0 } }).moneyOut.fuel).toBe(30000);
  });

  it('fleet toll cost is tolls minus fleet rebates, without touching driver pay', () => {
    const t = totals({ money: { tollPlaza: 1000 } });
    const s = buildBusinessFinanceSummary({
      from: '2026-12-14',
      to: '2026-12-20',
      totals: t,
      weekRead: null,
      tollFleetCost: 1000,
      tollFleetRebatesMinor: 3900,
    });
    expect(s.moneyOut.tolls).toBe(961);
    expect(s.moneyOut.rebatesMinor).toBe(3900);
    expect(s.moneyOut.driverPay).toBe(0);
  });

  it('puts cash written off under Other and other income under money in', () => {
    const s = buildBusinessFinanceSummary({
      from: 'a',
      to: 'b',
      totals: totals({
        money: { operating: 100, otherIncome: 40 },
        drivers: { driverShare: 0, cashWrittenOff: 60, cashStillHeld: 0, driversHoldingCash: 0, weekCount: 0 },
      }),
      weekRead: null,
    });
    expect(s.moneyOut.other).toBe(160);
    expect(s.moneyIn.otherIncome).toBe(40);
    expect(s.profit.beforeDriverPay).toBe(-120);
    expect(s.profit.marginPercent).toBe(-300);
  });
});
