import { describe, expect, it } from 'vitest';
import { isDriverCashPaymentTransaction } from './driverCashPayment.ts';

describe('isDriverCashPaymentTransaction (PAY-02: logged cash is the full record)', () => {
  const collect = { amount: 5000, category: 'Cash Collection', type: 'Payment_Received', paymentMethod: 'Cash' };

  it('counts a desk cash collection', () => {
    expect(isDriverCashPaymentTransaction(collect)).toBe(true);
  });

  it('still counts it when the typed note mentions fuel or a top-up', () => {
    expect(isDriverCashPaymentTransaction({ ...collect, description: 'Cash for fuel week' })).toBe(true);
    expect(isDriverCashPaymentTransaction({ ...collect, description: 'after wallet top-up' })).toBe(true);
  });

  it('never counts fuel credits, fuel categories, tolls, tag balance or write-offs', () => {
    expect(isDriverCashPaymentTransaction({ amount: 900, type: 'Payment_Received', category: 'Fuel Reimbursement', description: 'Fuel Credit: Spent cash on X' })).toBe(false);
    expect(isDriverCashPaymentTransaction({ ...collect, metadata: { isFuelCredit: true } } as typeof collect)).toBe(false);
    expect(isDriverCashPaymentTransaction({ amount: 300, category: 'Tolls', type: 'Payment_Received' })).toBe(false);
    expect(isDriverCashPaymentTransaction({ ...collect, paymentMethod: 'Tag Balance' })).toBe(false);
    expect(isDriverCashPaymentTransaction({ amount: 100, category: 'Cash Write Off', type: 'Cash_Write_Off' })).toBe(false);
  });

  it('keeps ignoring other rows whose note is about fuel or a top-up', () => {
    expect(isDriverCashPaymentTransaction({ amount: 100, type: 'Revenue', category: 'Cash', description: 'tag top-up' })).toBe(false);
    expect(isDriverCashPaymentTransaction({ amount: 100, type: 'Revenue', category: 'Cash', description: 'fuel money' })).toBe(false);
  });
});
