import { describe, expect, it } from 'vitest';
import type { FinancialTransaction } from '../../../types/data';
import { priceLooksWrong, waitingReasons } from './FillNumbersCheck';

const tx = (metadata: Record<string, unknown>) => ({ id: 'zz-1', metadata }) as unknown as FinancialTransaction;

describe('waitingReasons', () => {
  it('lists the failed checks, without the vague ones', () => {
    const t = tx({
      autoApproveCheck: {
        passed: false,
        problems: ['Not ready to approve', 'Odometer not read from its photo', 'Price J$20.99/L is far from the usual J$215.80/L'],
      },
    });
    expect(waitingReasons(t)).toEqual(['Odometer not read from its photo', 'Price J$20.99/L is far from the usual J$215.80/L']);
  });

  it('is empty when the fill passed or was never checked', () => {
    expect(waitingReasons(tx({ autoApproveCheck: { passed: true, problems: [] } }))).toEqual([]);
    expect(waitingReasons(tx({}))).toEqual([]);
  });
});

describe('priceLooksWrong', () => {
  it('flags J$20.99 a litre (J$300 read for a J$3,000 fill), not a normal price', () => {
    expect(priceLooksWrong(300 / 14.293)).toBe(true);
    expect(priceLooksWrong(3000 / 14.293)).toBe(false);
    expect(priceLooksWrong(0)).toBe(false);
  });
});
