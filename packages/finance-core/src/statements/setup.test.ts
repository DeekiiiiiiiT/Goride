import { describe, expect, it } from 'vitest';
import { buildSetupView, cleanAsset, cleanBooks, cleanLoan, cleanOwnerMoney, normaliseSetup, setupCostsBetween } from './setup.ts';

const raw = normaliseSetup({
  books: { booksStart: '2026-01-01', cashAtBank: '310000.00', cashWithDrivers: 12000, gasCard: 15000, tollTags: 6000, billsOwed: 0 },
  assets: [
    { id: 'a1', vehicleId: 'v1', label: '5404LK', price: '3600000', boughtOn: '2025-02-03', lifeYears: 5, salvagePercent: '20', paidWith: 'loan' },
  ],
  loans: [{ id: 'l1', lender: 'First Island Credit', vehicleId: 'v1', amount: 1900000, startOn: '2025-02-03', annualRate: 6.75, monthlyPayment: 44000 }],
  ownerMoney: [
    { id: 'o1', direction: 'in', amount: 5000000, onDate: '2026-01-01', how: 'bank' },
    { id: 'o2', direction: 'out', amount: 250000, onDate: '2026-06-01', how: 'bank' },
  ],
  vehicles: [
    { id: 'v1', plate: '5404LK', make: 'Toyota', model: 'C-HR', year: 2019, status: 'Active' },
    { id: 'v2', plate: 'PK1234', make: 'Toyota', model: 'Axio', year: 2016, status: 'Active' },
    { id: 'v3', plate: 'OLD1', make: 'Nissan', model: 'Note', year: 2010, status: 'Inactive' },
  ],
  accounts: [],
});

describe('Set up view', () => {
  it('reads numbers from text and builds the checklist', () => {
    expect(raw.books?.cashAtBank).toBe(310000);
    const v = buildSetupView(raw, '2026-10-31');
    expect(v.checklist).toMatchObject({ books: true, carsPriced: 1, carsTotal: 2, loans: 1, ownerEntries: 2 });
    expect(v.assetRows[0].monthly).toBe(48000);
    expect(v.assetRows[0].car).toBe('Toyota C-HR 2019');
    expect(v.ownerTotals).toEqual({ putIn: 5000000, tookOut: 250000 });
    expect(v.loanRows[0].owedToday).toBeLessThan(1900000);
  });

  it('gives the P&L depreciation and interest, or null when nothing is set up', () => {
    const c = setupCostsBetween(raw, '2026-10-01', '2026-10-31');
    expect(c.depreciation).toBe(48000);
    expect(c.loanInterest).toBeGreaterThan(0);
    expect(setupCostsBetween(normaliseSetup({}), '2026-10-01', '2026-10-31')).toEqual({ depreciation: null, loanInterest: null, insuranceShare: null });
  });
});

describe('Set up checks', () => {
  const today = '2026-12-10';
  it('car price', () => {
    expect(cleanAsset({ label: 'X', price: 'J$2,100,000', boughtOn: '2026-08-01', lifeYears: 5, salvagePercent: 20 }, today)).toMatchObject({
      ok: true,
      data: { price: 2100000 },
    });
    expect(cleanAsset({ label: 'X', price: 0, boughtOn: '2026-08-01' }, today).ok).toBe(false);
    expect(cleanAsset({ label: 'X', price: 1, boughtOn: '2027-01-01' }, today).ok).toBe(false);
    expect(cleanAsset({ label: 'X', price: 1, boughtOn: '2026-01-01', salvagePercent: 95 }, today).ok).toBe(false);
  });

  it('loan payment must be more than the interest', () => {
    expect(cleanLoan({ lender: 'B', amount: 1000000, startOn: '2026-01-01', annualRate: 12, monthlyPayment: 10000 }, today).ok).toBe(false);
    expect(cleanLoan({ lender: 'B', amount: 1000000, startOn: '2026-01-01', annualRate: '12%', monthlyPayment: 20000 }, today).ok).toBe(true);
  });

  it('opening balances and owner money', () => {
    expect(cleanBooks({ booksStart: '2026-01-01', cashAtBank: -500, gasCard: 10 }, today).ok).toBe(true);
    expect(cleanBooks({ booksStart: '2026-01-01', gasCard: -10 }, today).ok).toBe(false);
    expect(cleanOwnerMoney({ direction: 'sideways', amount: 1, onDate: '2026-01-01' }, today).ok).toBe(false);
    expect(cleanOwnerMoney({ direction: 'out', amount: 500, onDate: '2026-01-01', how: 'cash', accountId: 'x' }, today)).toMatchObject({
      ok: true,
      data: { accountId: null, how: 'cash' },
    });
  });
});
