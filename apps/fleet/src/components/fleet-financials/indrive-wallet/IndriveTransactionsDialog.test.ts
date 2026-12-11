import { describe, expect, it } from 'vitest';
import { tripFeeRows } from './IndriveTransactionsDialog';

const e = (x: Record<string, unknown>) => ({ eventType: 'fare_earning', date: '2026-11-29', ...x }) as never;

describe('tripFeeRows (same rules as the wallet)', () => {
  it('splits a fee between the InDrive balance and the bonus', () => {
    const [r] = tripFeeRows([e({ id: 'a', grossAmount: 2500, netAmount: 2399.01, paymentMethod: 'Cash', metadata: { bonusFee: '203.76', feePaidFrom: 'split' } })]);
    expect(r.main).toBe(-100.99);
    expect(r.bonus).toBe(-203.76);
  });
  it('counts the InDrive balance part when no payment method was saved, but never on Card', () => {
    expect(tripFeeRows([e({ id: 'b', grossAmount: 1000, netAmount: 880 })])[0].main).toBe(-120);
    expect(tripFeeRows([e({ id: 'c', grossAmount: 1000, netAmount: 880, paymentMethod: 'Card' })])).toHaveLength(0);
  });
  it('a removed trip gives its fee back', () => {
    const rows = tripFeeRows([
      e({ id: 'd', grossAmount: 2500, netAmount: 2399.01, paymentMethod: 'Cash', metadata: { bonusFee: 203.76 } }),
      e({ id: 'r', grossAmount: 2500, netAmount: -2399.01, paymentMethod: 'Cash', metadata: { bonusFee: 203.76, reversal: true } }),
    ]);
    expect(rows.reduce((s, x) => s + x.main, 0)).toBeCloseTo(0, 2);
    expect(rows.reduce((s, x) => s + x.bonus, 0)).toBeCloseTo(0, 2);
  });
});
