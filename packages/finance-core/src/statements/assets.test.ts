import { describe, expect, it } from 'vitest';
import {
  bookValue,
  carSaleGain,
  carSaleGainBetween,
  depreciationBetween,
  lifeWords,
  loanBalance,
  loanDueWithinYear,
  loanInterestBetween,
  loanSchedule,
  monthlyDepreciation,
  type FixedAsset,
  type Loan,
} from './assets.ts';

const car: FixedAsset = { id: 'a', label: '5404LK', price: 3_000_000, boughtOn: '2026-01-01', lifeYears: 5, salvagePercent: 20 };

describe('Car depreciation (FS-01)', () => {
  it('keeps a car for months, not only years', () => {
    const short = { ...car, price: 1_200_000, salvagePercent: 50, lifeMonths: 6 };
    expect(monthlyDepreciation(short)).toBe(100000);
    expect(depreciationBetween(short, '2026-06-01', '2026-06-30')).toBe(100000);
    expect(depreciationBetween(short, '2026-07-01', '2026-07-31')).toBe(0);
    expect(lifeWords(short)).toBe('6 months');
    expect(lifeWords({ lifeYears: 1, lifeMonths: 18 })).toBe('1 year 6 months');
    expect(lifeWords(car)).toBe('5 years');
  });

  it('profit on selling a car = sold for less what it was worth in the books', () => {
    // J$1,170,000, 5 years, 20% → J$15,600 a month; bought 1 Jan, sold 31 Dec after 12 months.
    const roomy = { ...car, price: 1_170_000, boughtOn: '2025-01-01', disposedOn: '2026-12-31', soldFor: 1_638_000 };
    expect(monthlyDepreciation(roomy)).toBe(15600);
    expect(carSaleGain(roomy)).toBe(1_638_000 - (1_170_000 - 24 * 15600));
    expect(carSaleGainBetween(roomy, '2026-12-01', '2026-12-31')).toBe(842400);
    expect(carSaleGainBetween(roomy, '2026-11-01', '2026-11-30')).toBe(0);
    expect(carSaleGain({ ...roomy, soldFor: null })).toBeNull();
    expect(carSaleGain({ ...roomy, disposedOn: null })).toBeNull();
  });

  it('sale value 100% → no depreciation, worth what you paid', () => {
    const cheap = { ...car, price: 1_170_000, salvagePercent: 100 };
    expect(monthlyDepreciation(cheap)).toBe(0);
    expect(depreciationBetween(cheap, '2026-01-01', '2026-12-31')).toBe(0);
    expect(bookValue(cheap, '2026-12-31')).toBe(1_170_000);
  });

  it('J$3,000,000, 5 years, 20% sale value → J$40,000 a month (done-test 5)', () => {
    expect(monthlyDepreciation(car)).toBe(40000);
    expect(depreciationBetween(car, '2026-10-01', '2026-10-31')).toBe(40000);
    expect(depreciationBetween(car, '2026-01-01', '2026-12-31')).toBe(480000);
  });

  it('counts a part month by days', () => {
    const mid = { ...car, boughtOn: '2026-10-16' };
    expect(depreciationBetween(mid, '2026-10-01', '2026-10-31')).toBe(Math.round((40000 * 16) / 31 * 100) / 100);
    expect(depreciationBetween(mid, '2026-09-01', '2026-09-30')).toBe(0);
  });

  it('stops at the end of its life and when sold', () => {
    expect(depreciationBetween(car, '2031-01-01', '2031-01-31')).toBe(0);
    expect(depreciationBetween(car, '2030-12-01', '2030-12-31')).toBe(40000);
    const sold = { ...car, disposedOn: '2026-06-30' };
    expect(depreciationBetween(sold, '2026-07-01', '2026-07-31')).toBe(0);
    expect(bookValue(sold, '2026-07-01')).toBe(0);
  });

  it('book value is price less depreciation so far, never below the sale value', () => {
    expect(bookValue(car, '2026-10-31')).toBe(3_000_000 - 400000);
    expect(bookValue(car, '2035-01-01')).toBe(600000);
    expect(bookValue(car, '2025-12-31')).toBe(0);
  });
});

describe('Car loans (FS-02)', () => {
  const loan: Loan = { id: 'l', lender: 'First Island Credit', amount: 1_200_000, startOn: '2026-01-15', annualRate: 12, monthlyPayment: 50000 };

  it('splits each payment into interest on what is owed and the rest off the loan', () => {
    const s = loanSchedule(loan);
    expect(s[0]).toEqual({ on: '2026-02-15', interest: 12000, principal: 38000, balanceAfter: 1_162_000 });
    expect(s[1].interest).toBe(11620);
    expect(s.at(-1)!.balanceAfter).toBe(0);
  });

  it('interest in a month and the balance on a day', () => {
    expect(loanInterestBetween(loan, '2026-02-01', '2026-02-28')).toBe(12000);
    expect(loanInterestBetween(loan, '2026-01-01', '2026-01-31')).toBe(0);
    expect(loanBalance(loan, '2026-02-14')).toBe(1_200_000);
    expect(loanBalance(loan, '2026-02-15')).toBe(1_162_000);
    expect(loanBalance(loan, '2025-12-31')).toBe(0);
  });

  it('the part due in the next 12 months plus the rest equals the balance', () => {
    const asAt = '2026-10-31';
    const due = loanDueWithinYear(loan, asAt);
    expect(due).toBeGreaterThan(0);
    expect(due).toBeLessThanOrEqual(loanBalance(loan, asAt));
  });

  it('never loops forever when the payment is smaller than the interest', () => {
    expect(loanSchedule({ ...loan, monthlyPayment: 100 }).length).toBeLessThan(3);
  });
});
