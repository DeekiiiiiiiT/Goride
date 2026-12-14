import { describe, expect, it } from 'vitest';
import { buildBusinessFinanceSummary, type FinanceTotals } from '../businessFinanceSummary.ts';
import { buildProfitLoss, pnlPieces, withSpreadBillCategories, type PnlPeriodInput } from './profitLoss.ts';
import { buildStatementNotes } from './notes.ts';

function totals(over: Partial<FinanceTotals['money']> = {}): FinanceTotals {
  return {
    platforms: [
      { platform: 'uber', explicitFees: 60000, impliedFees: 0, fareGross: 330000, tips: 4000 },
      { platform: 'indrive', explicitFees: 0, impliedFees: 12000, fareGross: 60000, tips: 1000 },
      { platform: 'roam', explicitFees: 0, impliedFees: 0, fareGross: 30000, tips: 0 },
    ],
    money: {
      fuelGross: 90000,
      fuelRecovered: 0,
      fuelReinstated: 0,
      tollPlaza: 6000,
      tollTripWashed: 0,
      tollTripCoverage: 0,
      tollRefund: 0,
      tollOffsetPlatform: 0,
      tollOffsetOther: 0,
      tollReinstated: 0,
      fixed: 10000,
      fixedCoveredLump: 0,
      maintenance: 8000,
      operating: 1000,
      otherIncome: 0,
      rowCount: 10,
      ...over,
    },
    bankWeeks: [],
    drivers: { driverShare: 98000, tipsPaidToDriver: 0, cashWrittenOff: 500, cashStillHeld: 48000, driversHoldingCash: 1, weekCount: 4 },
  };
}

const categories = [
  { kind: 'fixed', category: 'Insurance', amount: 6000 },
  { kind: 'fixed', category: 'Licence and fitness', amount: 2500 },
  { kind: 'fixed', category: 'Security', amount: 1500 },
  { kind: 'operating', category: 'Other', amount: 1000 },
];

function input(t: FinanceTotals, extra: Partial<PnlPeriodInput> = {}): PnlPeriodInput {
  const s = buildBusinessFinanceSummary({ from: '2026-10-01', to: '2026-10-31', totals: t, weekRead: null });
  return { platforms: t.platforms, categories, moneyIn: s.moneyIn, moneyOut: s.moneyOut, profit: s.profit, ...extra };
}

describe('Profit & Loss statement', () => {
  it('adds profit on selling cars after depreciation and interest, only when there is one', () => {
    const plain = buildProfitLoss(input(totals()), null);
    expect(plain.sections.flatMap((s) => s.lines).some((l) => l.key === 'carSale')).toBe(false);
    const sold = buildProfitLoss({ ...input(totals()), depreciation: 15600, carSaleGain: 842400 }, null);
    const line = sold.sections.flatMap((s) => s.lines).find((l) => l.key === 'carSale');
    expect(line?.amount).toBe(842400);
    expect(sold.beforeDepreciation).toBe(plain.beforeDepreciation);
    expect(sold.profitBeforeTax).toBe(Math.round((plain.beforeDepreciation - 15600 + 842400) * 100) / 100);
  });

  it('profit before depreciation equals the Overview profit (done-test 1)', () => {
    const cur = input(totals());
    const pl = buildProfitLoss(cur, null);
    expect(pl.beforeDepreciation).toBe(cur.profit.fleetProfit);
    expect(pl.revenue).toBe(cur.moneyIn.total);
  });

  it('shows fares in full with platform fees as their own line (FS-05)', () => {
    const x = pnlPieces(input(totals()));
    expect(x.fares).toBe(420000);
    expect(x.platformFees).toBe(72000);
    expect(x.tips).toBe(5000);
    expect(x.faresNote).toBe('Uber J$330,000 · InDrive J$60,000 · Roam J$30,000');
    const pl = buildProfitLoss(input(totals()), null);
    expect(pl.revenue).toBe(353000);
  });

  it('splits bills into insurance, licences and other costs that add up to the Overview', () => {
    const cur = input(totals());
    const x = pnlPieces(cur);
    expect(x.insurance).toBe(6000);
    expect(x.licences).toBe(2500);
    // Security bill + operating + cash written off.
    expect(x.otherCosts).toBe(1500 + 1000 + 500);
    expect(x.insurance + x.licences + x.otherCosts).toBe(cur.moneyOut.fixed + cur.moneyOut.other);
  });

  it('reads insurance from its own category; anything unexplained goes to other costs (LEDGER-04)', () => {
    const cur = input(totals({ fixed: 10500 }));
    const x = pnlPieces(cur);
    expect(x.insurance).toBe(6000);
    expect(x.licences).toBe(2500);
    expect(x.insurance + x.licences + (x.otherCosts - cur.moneyOut.other)).toBe(10500);
  });

  it('adds a spread bill back under its own category (FS-06)', () => {
    const cats = withSpreadBillCategories(
      [{ kind: 'fixed', category: 'Insurance', amount: 1000 }, { kind: 'operating', category: 'Other', amount: 50 }],
      { billA: 2000, billB: 300 },
      { billA: 'Insurance', billB: 'Licence' },
    );
    expect(cats).toContainEqual({ kind: 'fixed', category: 'Insurance', amount: 3000 });
    expect(cats).toContainEqual({ kind: 'fixed', category: 'Licence', amount: 300 });
    expect(cats).toContainEqual({ kind: 'operating', category: 'Other', amount: 50 });
  });

  it('works out gross profit and profit before tax with depreciation and interest', () => {
    const pl = buildProfitLoss(input(totals(), { depreciation: 100000, loanInterest: 9000 }), null);
    expect(pl.grossProfit).toBe(353000 - 98000 - 90000 - 6000);
    expect(pl.profitBeforeTax).toBe(pl.beforeDepreciation - 109000);
    expect(pl.carsSetUp).toBe(true);
    expect(pl.marginPercent).toBe(Math.round((pl.profitBeforeTax / 353000) * 100));
  });

  it('leaves depreciation and interest empty until cars and loans are set up', () => {
    const pl = buildProfitLoss(input(totals()), null);
    const cars = pl.sections.find((s) => s.key === 'carsLoans')!;
    expect(cars.lines.map((l) => l.amount)).toEqual([null, null]);
    expect(cars.lines[0].note).toBe('Add your car prices in Set up');
    expect(pl.profitBeforeTax).toBe(pl.beforeDepreciation);
    expect(pl.carsSetUp).toBe(false);
  });

  it('fills the compare column and the revenue change', () => {
    const prev = input(totals({ fuelGross: 80000 }));
    const pl = buildProfitLoss(input(totals()), prev);
    const fuel = pl.sections[1].lines.find((l) => l.key === 'fuel')!;
    expect(fuel.amount).toBe(-90000);
    expect(fuel.compare).toBe(-80000);
    expect(pl.sections[1].total.compare).toBe(353000 - 98000 - 80000 - 6000);
    expect(pl.revenueChangePercent).toBe(0);
  });

  it('every section total equals the one before plus its lines', () => {
    const pl = buildProfitLoss(input(totals(), { depreciation: 1000, loanInterest: 200 }), null);
    let running = 0;
    for (const s of pl.sections) {
      running += s.lines.reduce((sum, l) => sum + (l.amount ?? 0), 0);
      expect(Math.round(running * 100) / 100).toBe(s.total.amount);
    }
  });
});

describe('Statement notes', () => {
  const base = {
    fleetName: 'Test Fleet',
    booksStart: '2026-01-01',
    periodLabel: 'October 2026',
    driverCash: { stillHeld: 48000, drivers: 1 },
    asAt: '2026-10-31',
    dayLabel: (d: string) => d,
    cars: [],
    loans: [],
  };

  it('says final when every week is closed', () => {
    const notes = buildStatementNotes({ ...base, status: { state: 'checked', openWeeks: [] } });
    expect(notes.map((x) => x.n)).toEqual(notes.map((_, i) => i + 1));
    expect(notes.at(-1)!.text).toBe('Every week in October 2026 is closed. These statements are final.');
    expect(notes.find((x) => x.title === 'Cash with drivers')!.text).toContain('J$48,000');
    expect(notes.find((x) => x.title === 'Cars')!.text).toContain('Set up');
  });

  it('says draft when weeks are open', () => {
    const notes = buildStatementNotes({ ...base, status: { state: 'draft', openWeeks: ['2026-11-23', '2026-11-30'] } });
    expect(notes.at(-1)!.text).toBe('2 weeks are not closed yet (from 2026-11-23). These statements are a draft and can still change.');
  });
});
