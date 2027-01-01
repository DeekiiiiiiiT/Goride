import { describe, expect, it } from 'vitest';
import {
  AUGUST_FUEL_CORRECTIONS,
  FUEL_CORRECTION_NET,
  OCT12_CORRECTION,
  balanceMovedToOpenWeekAmount,
  carriedBalanceCorrectionAmount,
  carriedBalanceSentence,
  correctionPreviewAccepted,
  fuelShareCorrectionDelta,
  fuelShareCorrectionSentence,
  resolveSealedResidualSettlement,
} from './fuelShareCorrection';

const jan19 = {
  driverShare: 25891.37,
  fuelDeduction: 5052.39,
  cashCollected: 38100.21,
  cashReturned: 4988.41,
  tollChargedToDriver: 0,
  tollCashSpend: 1640,
  driverPaidFuel: 24800,
  settlementPaid: 9114.79,
  storedSettlement: 0,
};

describe('fuelShareCorrectionDelta', () => {
  it('matches driver-paid minus company share when the week was not restated', () => {
    expect(fuelShareCorrectionDelta(jan19)).toBeCloseTo(24800 - 19747.61, 2);
  });

  it('uses the week fuel charge, not the later August restatement', () => {
    expect(fuelShareCorrectionDelta({
      driverShare: 20217.56,
      fuelDeduction: 4575.63,
      cashCollected: 53028.89,
      cashReturned: 16000,
      tollChargedToDriver: 595,
      tollCashSpend: 1015,
      driverPaidFuel: 22800,
      settlementPaid: 8873.69,
      storedSettlement: 0,
    })).toBe(AUGUST_FUEL_CORRECTIONS['2026-08-03']);
  });

  it('subtracts the settlement already stored on the week', () => {
    expect(fuelShareCorrectionDelta({
      driverShare: 26643.66,
      fuelDeduction: 11606.31,
      cashCollected: 47854.53,
      cashReturned: 0,
      tollChargedToDriver: 640,
      tollCashSpend: 0,
      driverPaidFuel: 20000,
      cashWrittenOff: 0,
      settlementPaid: 6863.33,
      tipsPaidToDriver: 160,
      storedSettlement: -350,
    })).toBe(AUGUST_FUEL_CORRECTIONS['2026-08-10']);
  });
});

describe('correctionPreviewAccepted', () => {
  it('accepts the audited net, August lines, and the Oct 12 line', () => {
    const lines = [
      ...Object.entries(AUGUST_FUEL_CORRECTIONS).map(([sourceWeek, amount]) => ({ sourceWeek, amount })),
      { sourceWeek: '2026-01-19', amount: roundAway(FUEL_CORRECTION_NET, AUGUST_FUEL_CORRECTIONS) },
    ];
    expect(correctionPreviewAccepted({ lines, oct12Amount: OCT12_CORRECTION }).ok).toBe(true);
  });

  it('refuses a preview that still uses the short August figure', () => {
    const lines = [
      { sourceWeek: '2026-08-03', amount: -246.97 },
      { sourceWeek: '2026-01-19', amount: FUEL_CORRECTION_NET + 246.97 },
    ];
    expect(correctionPreviewAccepted({ lines, oct12Amount: OCT12_CORRECTION }).ok).toBe(false);
  });
});

function roundAway(net: number, august: Record<string, number>): number {
  const augustSum = Object.values(august).reduce((sum, n) => sum + n, 0);
  return Math.round((net - augustSum) * 100) / 100;
}

describe('fuelShareCorrectionSentence', () => {
  it('names a cash week in plain language', () => {
    expect(fuelShareCorrectionSentence({
      week: '2026-01-19',
      delta: 2068.54,
      gasCard: 0,
    })).toContain('taken twice');
  });
});

describe('balanceMovedToOpenWeekAmount', () => {
  it('carries sealed residual plus fuel fix (Keron 2026-02-02)', () => {
    const sealed = -10_425.30;
    const fuelFix = 7_150.40;
    expect(balanceMovedToOpenWeekAmount(sealed, fuelFix)).toBeCloseTo(-3_274.9, 2);
    expect(carriedBalanceCorrectionAmount(sealed, fuelFix, [
      { sourceWeek: '2026-02-02', amount: fuelFix, sentence: '', kind: 'fuel_share' },
    ])).toBeCloseTo(sealed, 2);
    expect(carriedBalanceSentence({ week: '2026-02-02', amount: -3_274.9 })).toContain('3274.90');
  });

  it('settled-at-zero week carries only the fuel fix', () => {
    const fuelFix = -6_880.15;
    expect(balanceMovedToOpenWeekAmount(0, fuelFix)).toBeCloseTo(fuelFix, 2);
    expect(carriedBalanceCorrectionAmount(0, fuelFix, [
      { sourceWeek: '2026-08-03', amount: fuelFix, sentence: '', kind: 'fuel_share' },
    ])).toBeCloseTo(0, 2);
  });
});

describe('resolveSealedResidualSettlement', () => {
  it('prefers signedSnapshot over live settlement when moved', () => {
    expect(
      resolveSealedResidualSettlement({
        metadata: { signedSnapshot: { settlement_amount: -10_425.30 } },
        liveSettlementAmount: 7_150.40,
        balanceMovedTo: '2026-10-19',
      }),
    ).toBeCloseTo(-10_425.30, 2);
  });

  it('refuses live column when moved and no seal', () => {
    expect(
      resolveSealedResidualSettlement({
        liveSettlementAmount: 7_150.40,
        balanceMovedTo: '2026-10-19',
      }),
    ).toBeNaN();
  });

  it('uses live settlement when projected before fuel tool and moved', () => {
    expect(
      resolveSealedResidualSettlement({
        liveSettlementAmount: -10_425.30,
        balanceMovedTo: '2026-10-19',
        projectedAt: '2026-09-10T12:00:00Z',
      }),
    ).toBeCloseTo(-10_425.30, 2);
  });

  it('ignores revision created on or after fuel tool', () => {
    expect(
      resolveSealedResidualSettlement({
        liveSettlementAmount: -10_425.30,
        balanceMovedTo: '2026-10-19',
        earliestRevisionSettlement: 7_150.40,
        revisionCreatedAt: '2026-11-08T00:00:00Z',
        projectedAt: '2026-09-10T12:00:00Z',
      }),
    ).toBeCloseTo(-10_425.30, 2);
  });
});
