import { describe, expect, it } from 'vitest';
import { buildBusinessFinanceSummary, type FinanceTotals } from '../businessFinanceSummary.ts';
import { moneyInParts, type ReportBusinessSlice } from '../reportModel.ts';
import { buildBalanceSheet } from './balanceSheet.ts';
import { buildCashFlow } from './cashFlow.ts';
import { buildProfitLoss, type PnlPeriodInput } from './profitLoss.ts';
import { normaliseSetup } from './setup.ts';

/** docs/plans/fleet-rental.md 7.7: rental on its own line in every statement, and nothing changes for a company without it. */
const totals = (money: Partial<FinanceTotals['money']>, drives = true): FinanceTotals => ({
  platforms: drives ? [{ platform: 'uber', explicitFees: 1000, impliedFees: 0, fareGross: 10000, tips: 0 }] : [],
  money: {
    fuelGross: 0, fuelRecovered: 0, fuelReinstated: 0, tollPlaza: 0, tollTripWashed: 0, tollTripCoverage: 0, tollRefund: 0, tollOffsetPlatform: 0, tollOffsetOther: 0,
    tollReinstated: 0, fixed: 0, fixedCoveredLump: 0, maintenance: 0, operating: 0, otherIncome: 0, rowCount: 1, ...money,
  },
  bankWeeks: [],
  drivers: { driverShare: drives ? 4000 : 0, tipsPaidToDriver: 0, cashWrittenOff: 0, cashStillHeld: 0, driversHoldingCash: 0, weekCount: drives ? 1 : 0 },
});
const summary = (t: FinanceTotals, weekRead: Parameters<typeof buildBusinessFinanceSummary>[0]['weekRead'] = null) => buildBusinessFinanceSummary({ from: '2027-01-04', to: '2027-01-10', totals: t, weekRead });
const statement = (t: FinanceTotals) => {
  const s = summary(t);
  return buildProfitLoss({ platforms: t.platforms, categories: [], moneyIn: s.moneyIn, moneyOut: s.moneyOut, profit: s.profit } as PnlPeriodInput, null);
};
const keys = (p: ReturnType<typeof buildProfitLoss>) => p.sections.flatMap((s) => s.lines).map((l) => l.key);

describe('rental in Business Finance', () => {
  it('is added to money in and to profit once', () => {
    const none = summary(totals({})), some = summary(totals({ rentalIncome: 18000 }));
    expect(some.moneyIn.rentalIncome).toBe(18000);
    expect(some.moneyIn.total - none.moneyIn.total).toBe(18000);
    expect(some.profit.fleetProfit - none.profit.fleetProfit).toBe(18000);
  });

  it('an undone charge bigger than the week shows as less, never as zero', () => {
    expect(summary(totals({ rentalIncome: -500 })).moneyIn.rentalIncome).toBe(-500);
  });

  it("fuel for a rented car is added beside the drivers' week figure, and not counted twice without one", () => {
    const t = totals({ fuelGross: 9000, rentalFuel: 2000 });
    expect(summary(t).moneyOut.fuel).toBe(9000);
    const week = { weekStatus: 'Closed', companyFuelSealed: true, sealedCompanyShare: 5000, engineCompanyShare: 5000, coverageRecognised: 0, coveredSourceIds: [] };
    expect(summary(t, week as never).moneyOut.fuel).toBe(7000);
  });

  it('has its own line in the statement, which still ends on the same profit', () => {
    const t = totals({ rentalIncome: 18000 }), p = statement(t);
    expect(keys(p)).toContain('rentalIncome');
    expect(p.beforeDepreciation).toBe(summary(t).profit.fleetProfit);
  });

  it('a company without rental sees no new line', () => {
    expect(keys(statement(totals({})))).not.toContain('rentalIncome');
  });

  it('a company that only rents cars sees no fares and no driver pay', () => {
    const p = statement(totals({ rentalIncome: 18000 }, false));
    expect(keys(p)).toContain('rentalIncome');
    expect(keys(p)).not.toContain('driverPay');
    expect(keys(p).some((k) => /fare|fee|tips/i.test(k))).toBe(false);
    expect(p.beforeDepreciation).toBe(18000);
  });

  it('is its own part of money in on the reports', () => {
    const s = { moneyIn: { total: 28000, fares: 9000, tips: 0, otherIncome: 1000, rentalIncome: 18000, byPlatform: [{ platform: 'uber', amount: 9000 }] } } as unknown as ReportBusinessSlice;
    expect(moneyInParts(s).find((x) => x.name === 'Rental')?.amount).toBe(18000);
  });
});

describe('rental on the Balance Sheet and Cash Flow', () => {
  const setup = normaliseSetup({ books: { booksStart: '2027-01-01', cashAtBank: 0, cashWithDrivers: 0, gasCard: 0, tollTags: 0, billsOwed: 0 }, assets: [], loans: [], ownerMoney: [], vehicles: [], accounts: [] });
  const base = { asAt: '2027-01-31', booksStart: '2027-01-01', setup, cashAtBank: 0, bankCoveredTo: '2027-01-31', cashWithDrivers: 0, tollTagBalances: null, owedToOwner: 0, unsortedLines: 0, activeVehicleIds: [], dayLabel: (d: string) => d };

  it('money not banked + owed by renters = deposits + paid ahead + profit', () => {
    // J$45,000 taken in (J$25,000 deposit), J$22,000 of days used, one renter owes J$5,000 and one paid J$3,000 ahead.
    const b = buildBalanceSheet({ ...base, profitSinceStart: 22000, rental: { notBanked: 45000, owedByRenters: 5000, deposits: 25000, paidAhead: 3000 } });
    expect(b.totalOwns).toBe(50000);
    expect(b.gap).toBe(0);
  });

  it('none of it shows for a company without rental', () => {
    const text = JSON.stringify(buildBalanceSheet({ ...base, profitSinceStart: 0 }));
    expect(text).not.toMatch(/rental|renter/i);
  });

  it('a bank line matched to rental money has its own name in Cash Flow', () => {
    const cf = buildCashFlow({ from: '2027-01-01', to: '2027-01-31', booksStart: '2027-01-01', openingAtStart: 0, statements: [{ accountId: 'a', periodFrom: '2027-01-01', periodTo: '2027-01-31' }], lines: [{ accountId: 'a', postedOn: '2027-01-12', amount: 45000, kind: 'other_in', status: 'linked', linkType: 'rental_money' }] });
    expect(JSON.stringify(cf)).toContain('Rental money, deposits included');
    expect(cf.change).toBe(45000);
  });
});
