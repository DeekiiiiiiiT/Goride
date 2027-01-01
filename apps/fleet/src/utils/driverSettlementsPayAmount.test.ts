import { describe, expect, it } from 'vitest';
import { payOutstandingAmount, resolvePayQueueOwed } from './driverSettlementsPayAmount';

describe('payOutstandingAmount', () => {
  it('uses stored residual and does not subtract settlementPaid again', () => {
    // Aug 10 pattern: residual 4069.80 already after 5555.20 paid
    expect(payOutstandingAmount({ settlementAmount: 4069.80 })).toBe(4069.80);
    expect(payOutstandingAmount({ settlementAmount: 6119.96 })).toBe(6119.96);
  });

  it('floors non-positive residuals at 0', () => {
    expect(payOutstandingAmount({ settlementAmount: 0 })).toBe(0);
    expect(payOutstandingAmount({ settlementAmount: -10 })).toBe(0);
    expect(payOutstandingAmount({})).toBe(0);
  });
});

describe('resolvePayQueueOwed', () => {
  it('Keron-shaped: ignores amountOwed that double-subtracted settlementPaid', () => {
    const row = {
      settlementAmount: 9537.70,
      settlementPaid: 2799.98,
      amountOwed: 6737.72, // wrong: 9537.70 - 2799.98
      amountOwedMinor: 673772,
    };
    expect(resolvePayQueueOwed(row)).toBe(9537.70);
    expect(resolvePayQueueOwed(row)).not.toBe(row.amountOwed);
  });
});
