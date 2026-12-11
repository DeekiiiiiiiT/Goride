import { describe, expect, it } from 'vitest';
import { buildBusinessFinanceSummary, type FinanceTotals } from '../businessFinanceSummary.ts';
import { buildProfitLoss, type PnlPeriodInput } from './profitLoss.ts';
import { buildBalanceSheet } from './balanceSheet.ts';
import { cleanInsuranceShare, insuranceShareBetween, normaliseSetup, setupCostsBetween } from './setup.ts';

function input(extra: Partial<PnlPeriodInput> = {}): PnlPeriodInput {
  const t: FinanceTotals = {
    platforms: [{ platform: 'uber', explicitFees: 0, impliedFees: 0, fareGross: 100000, tips: 0 }],
    money: {
      fuelGross: 0, fuelRecovered: 0, fuelReinstated: 0, tollPlaza: 0, tollTripWashed: 0, tollTripCoverage: 0, tollRefund: 0,
      tollOffsetPlatform: 0, tollOffsetOther: 0, tollReinstated: 0, fixed: 12000, fixedCoveredLump: 0, maintenance: 0,
      operating: 0, otherIncome: 0, rowCount: 1,
    },
    bankWeeks: [],
    drivers: { driverShare: 0, tipsPaidToDriver: 0, cashWrittenOff: 0, cashStillHeld: 0, driversHoldingCash: 0, weekCount: 1 },
  };
  const s = buildBusinessFinanceSummary({ from: '2026-11-01', to: '2026-11-30', totals: t, weekRead: null });
  return {
    platforms: t.platforms,
    categories: [{ kind: 'fixed', category: 'Insurance', amount: 12000 }],
    moneyIn: s.moneyIn,
    moneyOut: s.moneyOut,
    profit: s.profit,
    ...extra,
  };
}

const share = { id: 'a', vehicleId: null, amount: 1400, per: 'week' as const, fromOn: '2026-11-01', toOn: null, note: null };

describe('FS-06 drivers\' share of insurance', () => {
  it('a weekly amount counts 1/7 a day over the days it runs; a monthly one 12/365 a day', () => {
    expect(insuranceShareBetween(share, '2026-11-01', '2026-11-30')).toBe(6000);
    expect(insuranceShareBetween({ ...share, toOn: '2026-11-14' }, '2026-11-01', '2026-11-30')).toBe(2800);
    expect(insuranceShareBetween({ ...share, fromOn: '2026-12-01' }, '2026-11-01', '2026-11-30')).toBe(0);
    expect(insuranceShareBetween({ ...share, per: 'month', amount: 3650 }, '2026-11-01', '2026-11-10')).toBe(1200);
  });

  it('the P&L shows the full insurance and the drivers\' share as its own line', () => {
    const setup = normaliseSetup({ insuranceShares: [share] });
    const costs = setupCostsBetween(setup, '2026-11-01', '2026-11-30');
    const without = buildProfitLoss(input(), null);
    const pl = buildProfitLoss(input({ insuranceShare: costs.insuranceShare }), null);
    const running = pl.sections.find((s) => s.key === 'running')!;
    expect(running.lines.find((l) => l.key === 'insurance')!.amount).toBe(-12000);
    expect(running.lines.find((l) => l.key === 'insuranceShare')!.amount).toBe(6000);
    expect(pl.beforeDepreciation).toBe(without.beforeDepreciation + 6000);
    expect(without.sections.find((s) => s.key === 'running')!.lines.some((l) => l.key === 'insuranceShare')).toBe(false);
  });

  it('every save is checked', () => {
    expect(cleanInsuranceShare({ amount: 1400, per: 'week', fromOn: '2026-11-01' }, '2026-12-11').ok).toBe(true);
    expect(cleanInsuranceShare({ amount: 0, per: 'week', fromOn: '2026-11-01' }, '2026-12-11').ok).toBe(false);
    expect(cleanInsuranceShare({ amount: 5, per: 'day', fromOn: '2026-11-01' }, '2026-12-11').ok).toBe(false);
    expect(cleanInsuranceShare({ amount: 5, per: 'week', fromOn: '2027-01-01' }, '2026-12-11').ok).toBe(false);
    expect(cleanInsuranceShare({ amount: 5, per: 'week', fromOn: '2026-11-01', toOn: '2026-10-01' }, '2026-12-11').ok).toBe(false);
  });
});

describe('FS-07 bills paid ahead', () => {
  it('shows as something the business owns, and the part paid before the books start is in the opening share', () => {
    const setup = normaliseSetup({
      books: { booksStart: '2026-01-01', cashAtBank: 0, cashWithDrivers: 0, gasCard: 0, tollTags: 0, billsOwed: 0 },
    });
    // Paid J$36,500 for a year before the books start; by asAt J$10,000 of it is used (a cost in the P&L).
    const bs = buildBalanceSheet({
      asAt: '2026-06-30', booksStart: '2026-01-01', setup, cashAtBank: 0, bankCoveredTo: '2026-06-30', cashWithDrivers: 0,
      tollTagBalances: null, owedToOwner: 0, billsPaidAhead: 26500, billsPaidAheadAtStart: 36500, profitSinceStart: -10000,
      notBusinessIn: 0, notBusinessOut: 0, unsortedLines: 0, activeVehicleIds: [], dayLabel: (x: string) => x,
    });
    const short = bs.owns.find((s) => s.key === 'short')!;
    expect(short.lines.find((l) => l.key === 'prepaid')!.amount).toBe(26500);
    expect(bs.gap).toBe(0);
  });
});
