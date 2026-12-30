import { describe, expect, it } from 'vitest';
import { computeWeekCommissionShare } from './periodShareCash.ts';
import { assemblePlatformStatement, emptyTripRollup } from './statementCard.ts';
import { aggregateCanonicalEventsToLedgerDriverOverview } from './ledgerMoneyAggregate.ts';
import { signedAdjustmentAmount, uberCorrectionKind } from './uberCorrections.ts';

const week = { periodAnchor: '2026-12-14', periodEnd: '2026-12-20' };
const tiers = [{ id: 't', name: 'T', minEarnings: 0, maxEarnings: null, sharePercentage: 25 }];
const correction = (netAmount: number, kind = 'fare', extra: Record<string, unknown> = {}) => ({
  eventType: 'prior_period_adjustment',
  driverId: 'd1',
  date: '2026-12-14',
  platform: 'Uber',
  sourceType: 'import_batch',
  netAmount: Math.abs(netAmount),
  direction: netAmount < 0 ? 'outflow' : 'inflow',
  metadata: { uberCorrection: true, correctionKind: kind, ...extra },
});
const fare = { eventType: 'fare_earning', date: '2026-12-15', netAmount: 10000, grossAmount: 10000 };

describe('Uber corrections', () => {
  it('reads money out as a minus whichever sign was stored', () => {
    expect(signedAdjustmentAmount({ netAmount: 1190.15, direction: 'outflow' })).toBe(-1190.15);
    expect(signedAdjustmentAmount({ netAmount: -1190.15, direction: 'outflow' })).toBe(-1190.15);
    expect(signedAdjustmentAmount({ netAmount: 80, direction: 'inflow' })).toBe(80);
    // Cancelling a minus gives it back; cancelling a plus takes it off.
    expect(signedAdjustmentAmount({ netAmount: 1190.15, direction: 'inflow', metadata: { reversal: true } })).toBe(1190.15);
    expect(signedAdjustmentAmount({ netAmount: 80, direction: 'outflow', metadata: { reversal: true } })).toBe(-80);
  });

  it('counts only marked rows', () => {
    expect(uberCorrectionKind({ eventType: 'prior_period_adjustment', metadata: {} })).toBeNull();
    expect(uberCorrectionKind(correction(80, 'tip'))).toBe('tip');
    expect(uberCorrectionKind(correction(80))).toBe('fare');
  });

  it('pay: a fare correction takes the driver share, and is not a trip', () => {
    const s = computeWeekCommissionShare({ fareEntries: [fare, correction(-1190.15)], tiers, ...week });
    expect(s.grossRevenue).toBe(8809.85);
    expect(s.driverShare).toBe(2202.46);
    expect(s.tripCount).toBe(1);
    expect(s.driverShare + s.fleetShare).toBeCloseTo(s.earningsGross, 2);
  });

  it('pay: a late tip follows the tip rule', () => {
    const met = computeWeekCommissionShare({ fareEntries: [fare], tipEntries: [correction(80, 'tip')], tiers, ...week });
    expect(met.tipsPaidToDriver).toBe(80);
    expect(met.driverShare).toBe(2500);
    const missed = computeWeekCommissionShare({
      fareEntries: [fare], tipEntries: [correction(80, 'tip')], tiers, ...week,
      quotaConfig: { weekly: { enabled: true, amount: 50000 } },
    });
    expect(missed.tipsPaidToDriver).toBe(0);
    expect(missed.tipsWithheld).toBe(80);
  });

  it('pay: a tip Uber takes back comes off the driver in full', () => {
    const pay = (tips: unknown[]) =>
      computeWeekCommissionShare({ fareEntries: [fare], tipEntries: tips as (typeof fare)[], tiers, ...week });
    // More taken back than the week's tips: the stored tips stay at zero and the rest leaves the share.
    const alone = pay([correction(-80, 'tip')]);
    expect(alone).toMatchObject({ tipsPaidToDriver: 0, driverShare: 2420, fleetShare: 7500 });
    const mixed = pay([{ ...fare, eventType: 'tip', netAmount: 100, grossAmount: 100 }, correction(-80, 'tip')]);
    expect(mixed).toMatchObject({ tipsPaidToDriver: 20, driverShare: 2500, fleetShare: 7500 });
    for (const s of [alone, mixed]) expect(s.driverShare + s.fleetShare + s.tipsPaidToDriver).toBeCloseTo(s.earningsGross, 2);
  });

  const statement = (adjustment: ReturnType<typeof correction>, bank: number) =>
    assemblePlatformStatement({
      platform: 'Uber',
      periodStart: week.periodAnchor,
      periodEnd: week.periodEnd,
      rollup: { ...emptyTripRollup('Uber'), totalEarnings: 10000, fare: 10000, priority: 0 },
      events: [
        adjustment,
        { eventType: 'payout_bank', netAmount: bank, date: '2026-12-21', periodStart: week.periodAnchor, periodEnd: week.periodEnd, metadata: { bankRole: 'statement_net' } },
      ],
    });

  it('statement: a minus correction comes off and the week ties to the bank', () => {
    const s = statement(correction(-1190.15), 8809.85);
    expect(s.periodAdjustments).toBe(-1190.15);
    expect(s.netEarnings).toBe(8809.85);
    expect(s.tieState).toBe('ties');
  });

  it('statement: a carried correction shows, without upsetting the bank check of this week', () => {
    const s = statement(correction(-1190.15, 'fare', { carriedFromWeek: '2026-12-07' }), 10000);
    expect(s.periodAdjustments).toBe(-1190.15);
    expect(s.carriedFromWeeks).toEqual(['2026-12-07']);
    expect(s.tieState).toBe('ties');
  });

  it('overview: a marked correction counts once', () => {
    const base = { driverId: 'd1', platform: 'Uber', direction: 'inflow', sourceType: 'trip' };
    const earnings = (events: unknown[]) =>
      aggregateCanonicalEventsToLedgerDriverOverview(
        events as Parameters<typeof aggregateCanonicalEventsToLedgerDriverOverview>[0],
        [],
        [],
      ).period.earnings;
    expect(earnings([{ ...fare, ...base }, correction(-1190.15)])).toBe(8809.85);
    // Uber's own week total already has it.
    const total = { ...base, eventType: 'statement_line', netAmount: 8809.85, date: '2026-12-14', metadata: { lineCode: 'NET_FARE' } };
    expect(earnings([total, correction(-1190.15)])).toBe(8809.85);
  });
});
