import { describe, expect, it } from 'vitest';
import { buildCanonicalImportEvents, earningWeekForOrgStatement, pickPrimaryUberDriverId } from './buildCanonicalImportEvents';
import type { Trip, OrganizationMetrics, DisputeRefund } from '../types/data';
import type { UberSsotTotals } from './uberSsot';

const baseTrip = (over: Partial<Trip>): Trip =>
  ({
    id: 't1',
    date: '2026-03-01',
    amount: 10,
    driverId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
    platform: 'Uber',
    status: 'Completed',
    ...over,
  }) as Trip;

describe('pickPrimaryUberDriverId', () => {
  it('returns driver with most completed Uber trips', () => {
    const trips = [
      baseTrip({ driverId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1' }),
      baseTrip({ driverId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1' }),
      baseTrip({ driverId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2' }),
    ];
    expect(pickPrimaryUberDriverId(trips)).toBe('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1');
  });
});

describe('buildCanonicalImportEvents', () => {
  /**
   * NOTE: As of the "Uber Computed Statement Summary" update, buildCanonicalImportEvents
   * NO LONGER emits fare-related statement_line events (TOTAL_EARNINGS, NET_FARE, PROMOTIONS, TIPS, etc.).
   * Fare data now comes from trip-level fare_earning/tip/promotion events via buildCanonicalTripFareEventsFromTrip.
   * 
   * This test verifies the events that ARE still emitted:
   * - payout_cash / payout_bank (org-level cash/bank totals)
   * - REFUNDS_TOLL statement_line (org-level toll refunds)
   * - toll_support_adjustment / dispute_refund (support case refunds)
   */
  it('emits payouts, toll_support_adjustment, and org toll line with stable keys (no fare statement lines)', () => {
    const batchId = 'batch-11111111-1111-1111-1111-111111111111';
    const driverId = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
    const ssot: Record<string, UberSsotTotals> = {
      [driverId]: {
        periodEarningsGross: 100,
        fareComponents: 60,
        statementNetFare: 50,
        promotions: 5,
        tips: 10,
        refundsAndExpenses: 3,
      },
    };
    const org: OrganizationMetrics = {
      periodStart: '2026-03-01T00:00:00.000Z',
      periodEnd: '2026-03-07T00:00:00.000Z',
      totalEarnings: 100,
      netFare: 50,
      balanceStart: 0,
      balanceEnd: 0,
      periodChange: 0,
      fleetProfitMargin: 0,
      cashPosition: 0,
      totalCashExposure: 20,
      bankTransfer: 15,
      refundsToll: 4,
    };
    const dispute: DisputeRefund = {
      id: 'refund-uuid-1',
      supportCaseId: 'case-uuid-1',
      amount: 12.5,
      date: '2026-03-05T12:00:00.000Z',
      driverId,
      driverName: 'Test',
      platform: 'Uber',
      source: 'platform_import',
      status: 'unmatched',
      matchedTollId: null,
      matchedClaimId: null,
      importedAt: '2026-03-08T00:00:00.000Z',
      resolvedAt: null,
      resolvedBy: null,
      rawDescription: '',
    };
    const trips = [baseTrip({ driverId })];

    const events = buildCanonicalImportEvents({
      batchId,
      sourceFileHash: 'abc123',
      trips,
      organizationMetrics: org,
      uberStatementsByDriverId: ssot,
      disputeRefunds: [dispute],
      paymentLineEvents: [],
    });

    const keys = events.map((e) => e.idempotencyKey);
    
    // Fare-related statement lines are NO LONGER emitted (fares come from trip events now)
    expect(keys).not.toContain(`${batchId}|stmt|${driverId}|TOTAL_EARNINGS`);
    expect(keys).not.toContain(`${batchId}|stmt|${driverId}|NET_FARE`);
    expect(keys).not.toContain(`${batchId}|stmt|${driverId}|FARE_COMPONENTS`);
    expect(keys).not.toContain(`${batchId}|stmt|${driverId}|PROMOTIONS`);
    expect(keys).not.toContain(`${batchId}|stmt|${driverId}|TIPS`);
    expect(keys).not.toContain(`${batchId}|stmt|${driverId}|REFUNDS_EXPENSES`);
    
    // Org bank deposit — no unallocated org-cash dump onto a driver
    expect(keys).not.toContain(`${batchId}|payout|CASH`);
    expect(keys.some((k) => k.startsWith(`${batchId}|payout|bank|org|`))).toBe(true);
    expect(keys).not.toContain(`${batchId}|payout|BANK`);
    
    // Toll support adjustment IS still emitted
    expect(keys).toContain(`${batchId}|toll_support|${dispute.supportCaseId}`);
    
    // Org-level toll refund line IS still emitted
    expect(keys).toContain(`${batchId}|stmt|${driverId}|REFUNDS_TOLL`);

    // Verify toll refund line details
    const tollLine = events.find(
      (e) => e.eventType === 'statement_line' && e.metadata?.lineCode === 'REFUNDS_TOLL',
    );
    expect(tollLine?.direction).toBe('inflow');
    expect(tollLine?.netAmount).toBe(4);

    // Verify toll support adjustment details
    const tollSupport = events.find((e) => e.eventType === 'toll_support_adjustment');
    expect(tollSupport?.idempotencyKey).toBe(`${batchId}|toll_support|${dispute.supportCaseId}`);

    // Verify common event properties
    expect(events[0].sourceType).toBe('import_batch');
    expect(events.every((e) => e.sourceId === batchId)).toBe(true);
    
    expect(events.some((e) => e.eventType === 'promotion')).toBe(false);
    expect(events.length).toBe(3);
  });

  it('emits org bank deposit + per-driver bank share; never dumps org bank onto a primary driver', () => {
    const batchId = 'batch-33333333-3333-3333-3333-333333333333';
    const driverId = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
    const orgUuid = '73dfc14d-3798-4a00-8d86-b2a3eb632f54';
    const ssot: Record<string, UberSsotTotals> = {
      [driverId]: {
        periodEarningsGross: 100,
        fareComponents: 90,
        statementNetFare: 90,
        promotions: 0,
        tips: 0,
        refundsAndExpenses: 0,
        cashCollected: 36210.68,
        bankTransferred: 62388.04,
      },
    };
    const org: OrganizationMetrics = {
      periodStart: '2026-06-29T00:00:00.000Z',
      periodEnd: '2026-07-05T23:59:59.999Z',
      totalEarnings: 100,
      netFare: 90,
      balanceStart: 0,
      balanceEnd: 0,
      periodChange: 0,
      fleetProfitMargin: 0,
      cashPosition: 0,
      totalCashExposure: 99999,
      bankTransfer: 88888,
      organizationUuid: orgUuid,
      organizationName: 'SHAMAR ANTHONY THOMAS',
    };
    const events = buildCanonicalImportEvents({
      batchId,
      trips: [baseTrip({ driverId, date: '2026-07-01' })],
      organizationMetrics: org,
      uberStatementsByDriverId: ssot,
      disputeRefunds: [],
      paymentLineEvents: [],
    });
    expect(events.some((e) => e.idempotencyKey === `${batchId}|payout|CASH`)).toBe(false);
    expect(events.some((e) => e.idempotencyKey === `${batchId}|payout|BANK`)).toBe(false);
    const cash = events.find((e) => e.eventType === 'payout_cash');
    const orgBank = events.find(
      (e) => e.eventType === 'payout_bank' && e.metadata?.recipient === 'org',
    );
    const shareBank = events.find(
      (e) => e.eventType === 'payout_bank' && e.metadata?.bankRole === 'driver_share',
    );
    expect(cash?.driverId).toBe(driverId);
    expect(cash?.netAmount).toBeCloseTo(36210.68, 2);
    expect(orgBank?.netAmount).toBeCloseTo(88888, 2);
    expect(orgBank?.driverId).toBe('org-bank');
    expect(orgBank?.metadata?.organizationUuid).toBe(orgUuid);
    expect(orgBank?.metadata?.bankRole).toBe('statement_net');
    expect(shareBank?.driverId).toBe(driverId);
    expect(shareBank?.netAmount).toBeCloseTo(62388.04, 2);
    expect(cash?.idempotencyKey).toBe(`${batchId}|payout|cash|${driverId}`);
  });

  it('does not post payments-driver promotions that are already inside trip fare', () => {
    const batchId = 'batch-22222222-2222-2222-2222-222222222222';
    const driverId = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
    const ssot: Record<string, UberSsotTotals> = {
      [driverId]: {
        periodEarningsGross: 0,
        fareComponents: 0,
        statementNetFare: 0,
        promotions: 209.74,
        tips: 0,
        refundsAndExpenses: 0,
      },
    };
    const org: OrganizationMetrics = {
      periodStart: '2026-03-17T00:00:00.000Z',
      periodEnd: '2026-03-23T23:59:59.999Z',
      totalEarnings: 0,
      netFare: 0,
      balanceStart: 0,
      balanceEnd: 0,
      periodChange: 0,
      fleetProfitMargin: 0,
      cashPosition: 0,
    };
    const trips = [baseTrip({ driverId, date: '2026-03-23' })];
    const events = buildCanonicalImportEvents({
      batchId,
      trips,
      organizationMetrics: org,
      uberStatementsByDriverId: ssot,
      disputeRefunds: [],
      paymentLineEvents: [],
    });
    expect(events.some((e) => e.eventType === 'promotion')).toBe(false);
  });

  it('splits cash across fleet weeks when trips span two Mondays', () => {
    const batchId = 'batch-22222222-2222-2222-2222-222222222222';
    const driverId = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
    const ssot: Record<string, UberSsotTotals> = {
      [driverId]: {
        periodEarningsGross: 200,
        fareComponents: 200,
        statementNetFare: 200,
        promotions: 0,
        tips: 0,
        refundsAndExpenses: 0,
        cashCollected: 100,
        bankTransferred: 0,
      },
    };
    const events = buildCanonicalImportEvents({
      batchId,
      sourceFileHash: 'abcdef0123456789',
      trips: [
        baseTrip({ driverId, date: '2026-08-09', amount: 50 }),
        baseTrip({ driverId, date: '2026-08-10', amount: 50 }),
      ],
      organizationMetrics: null,
      uberStatementsByDriverId: ssot,
      disputeRefunds: [],
      paymentLineEvents: [],
    });
    const cash = events.filter((e) => e.eventType === 'payout_cash');
    expect(cash).toHaveLength(2);
    expect(cash.map((e) => e.date).sort()).toEqual(['2026-08-09', '2026-08-10']);
    expect(cash.reduce((s, e) => s + Number(e.netAmount), 0)).toBe(100);
  });

  it('splits two-week Uber totals by each week\'s trips, each slice dated to its own week', () => {
    const batchId = 'batch-33333333-3333-3333-3333-333333333333';
    const driverId = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
    const ssot: Record<string, UberSsotTotals> = {
      [driverId]: {
        periodEarningsGross: 400,
        fareComponents: 400,
        statementNetFare: 400,
        promotions: 0,
        tips: 0,
        refundsAndExpenses: 0,
        cashCollected: 300,
        bankTransferred: 0,
      },
    };
    const org = {
      periodStart: '2026-12-14T00:00:00.000Z',
      periodEnd: '2026-12-14T00:00:00.000Z',
      refundsToll: 400,
    } as unknown as OrganizationMetrics;
    const events = buildCanonicalImportEvents({
      batchId,
      sourceFileHash: 'fedcba9876543210',
      trips: [
        baseTrip({ id: 'a', driverId, date: '2026-11-30', amount: 100 }),
        baseTrip({ id: 'b', driverId, date: '2026-12-07', amount: 150 }),
        baseTrip({ id: 'c', driverId, date: '2026-12-08', amount: 150 }),
      ],
      organizationMetrics: org,
      uberStatementsByDriverId: ssot,
      disputeRefunds: [],
      paymentLineEvents: [],
    });
    const toll = events
      .filter((e) => e.eventType === 'statement_line' && e.metadata?.lineCode === 'REFUNDS_TOLL')
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
    expect(toll.map((e) => [e.date, e.periodStart, e.periodEnd, Number(e.netAmount)])).toEqual([
      ['2026-11-30', '2026-11-30', '2026-12-06', 100],
      ['2026-12-07', '2026-12-07', '2026-12-13', 300],
    ]);
    expect(new Set(toll.map((e) => e.idempotencyKey)).size).toBe(2);
    const cash = events
      .filter((e) => e.eventType === 'payout_cash')
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
    expect(cash.map((e) => [e.periodStart, Number(e.netAmount)])).toEqual([
      ['2026-11-30', 75],
      ['2026-12-07', 225],
    ]);
  });

  it('keeps one toll refund line with the old key when all trips are in one week', () => {
    const batchId = 'batch-44444444-4444-4444-4444-444444444444';
    const driverId = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
    const events = buildCanonicalImportEvents({
      batchId,
      trips: [
        baseTrip({ id: 'a', driverId, date: '2026-12-07' }),
        baseTrip({ id: 'b', driverId, date: '2026-12-13' }),
      ],
      organizationMetrics: { periodStart: '2026-12-14', periodEnd: '2026-12-14', refundsToll: 3140 } as unknown as OrganizationMetrics,
      uberStatementsByDriverId: null,
      disputeRefunds: [],
      paymentLineEvents: [],
    });
    const toll = events.filter((e) => e.metadata?.lineCode === 'REFUNDS_TOLL');
    expect(toll).toHaveLength(1);
    expect(toll[0].idempotencyKey).toBe(`${batchId}|stmt|${driverId}|REFUNDS_TOLL`);
    expect([toll[0].date, toll[0].periodStart, toll[0].periodEnd]).toEqual(['2026-12-07', '2026-12-07', '2026-12-13']);
  });

  it('puts an organization file that ends on the next Monday onto the trip week', () => {
    expect(earningWeekForOrgStatement('2026-08-10', '2026-08-10', '2026-08-04')).toEqual({
      periodStart: '2026-08-03',
      periodEnd: '2026-08-09',
    });
    const batchId = 'batch-44444444-4444-4444-4444-444444444444';
    const driverId = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
    const events = buildCanonicalImportEvents({
      batchId,
      trips: [baseTrip({ driverId, date: '2026-08-04' })],
      organizationMetrics: {
        periodStart: '2026-08-10',
        periodEnd: '2026-08-16',
        totalEarnings: 68222.54,
        netFare: 67503.96,
        balanceStart: 0,
        balanceEnd: 0,
        periodChange: 0,
        fleetProfitMargin: 0,
        cashPosition: 0,
        bankTransfer: 40237.88,
        refundsToll: 3660,
      },
      uberStatementsByDriverId: {},
      disputeRefunds: [],
      paymentLineEvents: [],
    });
    const orgBank = events.find((e) => e.eventType === 'payout_bank' && e.metadata?.recipient === 'org');
    expect(orgBank?.periodStart).toBe('2026-08-03');
    expect(orgBank?.periodEnd).toBe('2026-08-09');
    expect(orgBank?.metadata?.weekKey).toBe('2026-08-03');
  });
});
