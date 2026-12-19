import { describe, expect, it } from 'vitest';
import type { FinancialTransaction } from '../../../types/data';
import { isFillNeedingLook, isPhoneFillBeingRead, isWaitingSplitFill } from './FuelNeedsLookPanel';

// A Gas Card + Cash fill saved on a phone with no signal (driver offline P0.5): the server's
// J$0 cash-part row while the pump photo is read, then Needs a look if it can't be.
const CAP = '0b3c3f8e-5a8a-4d6f-9f43-6b2a1c0de111';
const row = (photoReadStatus: string) =>
  ({
    id: CAP,
    status: 'Pending',
    category: 'Fuel',
    type: 'Expense',
    amount: 0,
    odometer: 201000,
    metadata: { captureId: CAP, fillGroupId: CAP, splitRole: 'cash', splitWaitingForRead: true, awaitingCashStatement: true, photoReadStatus },
  }) as unknown as FinancialTransaction;

describe('waiting Gas Card + Cash fill in the Review Queue', () => {
  it('counts as being read, then as needing a look', () => {
    expect(isWaitingSplitFill(row('waiting'))).toBe(true);
    expect(isPhoneFillBeingRead(row('waiting'))).toBe(true);
    expect(isFillNeedingLook(row('waiting'))).toBe(false);
    expect(isFillNeedingLook(row('needs_look'))).toBe(true);
  });

  it('a finished split cash part is not a waiting split', () => {
    const done = { ...row('read'), metadata: { captureId: CAP, fillGroupId: CAP, splitRole: 'cash', awaitingCashStatement: true } } as unknown as FinancialTransaction;
    expect(isWaitingSplitFill(done)).toBe(false);
  });
});
