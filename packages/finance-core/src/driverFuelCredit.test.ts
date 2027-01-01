import { describe, expect, it } from 'vitest';
import {
  fuelCreditOverpayment,
  isCompanyFuelShareCreditJump,
  owedWithDriverPaidFuel,
  reviewSettlementPay,
} from './driverFuelCredit.ts';

const oct12 = {
  driverShare: 17770.45,
  fuelDeduction: 1815.40,
  cashCollected: 25742.46,
  cashReturned: 10000,
  driverPaidFuel: 4000,
  companyFuelShare: 17040.60,
  settlementPaid: 17253.19,
};

describe('driver fuel credit', () => {
  it('Oct 12–18 owes 4212.59 when only the driver cash fills are credited', () => {
    expect(owedWithDriverPaidFuel(oct12)).toBeCloseTo(4212.59, 2);
  });

  it('a gas-card-only week does not increase what the company owes', () => {
    const cardOnly = owedWithDriverPaidFuel({
      ...oct12,
      driverPaidFuel: 0,
      companyFuelShare: 15000,
      settlementPaid: 0,
    });
    const noFuel = owedWithDriverPaidFuel({
      ...oct12,
      driverPaidFuel: 0,
      companyFuelShare: 0,
      settlementPaid: 0,
    });
    expect(cardOnly).toBeCloseTo(noFuel, 2);
  });

  it('books 13040.60 still owed by the driver after the cash payout', () => {
    expect(fuelCreditOverpayment(oct12)).toBeCloseTo(13040.60, 2);
  });

  it('recognises the company-share jump on fuel finalize', () => {
    expect(
      isCompanyFuelShareCreditJump({
        owedBeforeFuelFinalize: 2027.99,
        owedAfterFuelFinalize: 17253.19,
        companyFuelShare: 17040.60,
        driverFuelDeduction: 1815.40,
        driverPaidFuel: 4000,
      }),
    ).toBe(true);
    expect(
      isCompanyFuelShareCreditJump({
        owedBeforeFuelFinalize: 100,
        owedAfterFuelFinalize: 100,
        companyFuelShare: 500,
        driverFuelDeduction: 0,
        driverPaidFuel: 0,
      }),
    ).toBe(false);
  });

  it('refuses a draft restatement and a payment that is not the closed amount', () => {
    expect(
      reviewSettlementPay({ amount: 17253.19, closedResidual: 4212.59, hasPendingRestatement: true }),
    ).toMatchObject({ ok: false, code: 'PENDING_RESTATEMENT' });
    expect(
      reviewSettlementPay({ amount: 17253.19, closedResidual: 4212.59, hasPendingRestatement: false }),
    ).toMatchObject({ ok: false, code: 'AMOUNT_MISMATCH' });
    expect(
      reviewSettlementPay({
        amount: 4212.59,
        closedResidual: 4212.59,
        hasPendingRestatement: false,
        threshold: 50_000,
      }),
    ).toEqual({ ok: true, needsApproval: false });
    expect(
      reviewSettlementPay({
        amount: 50000,
        closedResidual: 50000,
        hasPendingRestatement: false,
        threshold: 50_000,
      }),
    ).toEqual({ ok: true, needsApproval: true });
  });
});
