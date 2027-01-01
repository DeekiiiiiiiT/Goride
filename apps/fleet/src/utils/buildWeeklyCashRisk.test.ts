import { describe, expect, it } from 'vitest';
import { buildWeeklyCashRisk } from './buildWeeklyCashRisk';
import { computeWeeklyCashSettlement } from './cashSettlementCalc';
import type { DriverMetrics, Trip } from '../types/data';

/**
 * Keron-style week: Uber statement cash + InDrive trip cash + bank settled.
 * Cash risk must NOT include bank or inflate to gross trip amounts when statement cash exists.
 */
describe('buildWeeklyCashRisk', () => {
  const weekStart = new Date('2026-06-29T00:00:00');
  const weekEnd = new Date('2026-07-05T23:59:59');

  const metrics: DriverMetrics[] = [
    {
      id: 'dm1',
      driverId: 'keron',
      periodStart: '2026-06-29',
      periodEnd: '2026-07-05',
      cashCollected: 39552.90,
      bankTransferred: 68146.4,
      dataSources: ['payment'],
    } as DriverMetrics,
  ];

  const trips: Trip[] = [
    {
      id: 'u1',
      date: '2026-07-01',
      platform: 'Uber',
      status: 'Completed',
      amount: 500,
      cashCollected: 500,
      paymentMethod: 'Cash',
      driverId: 'keron',
    } as Trip,
    {
      id: 'i1',
      date: '2026-07-02',
      platform: 'InDrive',
      status: 'Completed',
      amount: 15350,
      paymentMethod: 'Cash',
      cashCollected: 15350,
      driverId: 'keron',
    } as Trip,
  ];

  it('uses PERIOD Uber cash + InDrive cash; bank is separate and excluded from cashRisk', () => {
    const r = buildWeeklyCashRisk({
      weekStart,
      weekEnd,
      trips,
      csvMetrics: metrics,
      floatIssued: 0,
      tollCharges: 0,
    });

    expect(r.breakdown.uberFromStatement).toBe(true);
    expect(r.breakdown.uberCash).toBeCloseTo(39552.90, 2);
    expect(r.breakdown.nonUberTripCash).toBeCloseTo(15350, 2);
    expect(r.cashCollected).toBeCloseTo(39552.90 + 15350, 2);
    expect(r.cashRisk).toBeCloseTo(54902.90, 2);
    expect(r.bankSettled).toBeCloseTo(68146.4, 2);
    // Uber trip cash must not stack on top of statement cash
    expect(r.breakdown.uberTripCashFallback).toBe(0);
  });

  it('prefers ledger payout_cash over inflated metrics Uber cash', () => {
    const inflated: DriverMetrics[] = [
      {
        ...metrics[0],
        cashCollected: 57202.68,
        uberPaymentsTransactionCashColumnSum: 57202.68,
      } as DriverMetrics,
    ];
    const r = buildWeeklyCashRisk({
      weekStart,
      weekEnd,
      trips,
      csvMetrics: inflated,
      floatIssued: 0,
      tollCharges: 0,
      ledgerUberCash: 39552.90,
    });
    expect(r.breakdown.uberCash).toBeCloseTo(39552.90, 2);
    expect(r.cashRisk).toBeCloseTo(54902.90, 2);
    expect(r.cashRisk).toBeLessThan(64596);
  });

  it('prefers ledger payout_bank over empty DriverMetrics bank (no re-import)', () => {
    const metricsNoBank: DriverMetrics[] = [
      {
        id: 'dm1',
        driverId: 'keron',
        periodStart: '2026-06-29',
        periodEnd: '2026-07-05',
        cashCollected: 39552.90,
        dataSources: ['payment'],
      } as DriverMetrics,
    ];
    const r = buildWeeklyCashRisk({
      weekStart,
      weekEnd,
      trips,
      csvMetrics: metricsNoBank,
      floatIssued: 0,
      tollCharges: 0,
      ledgerBankSettled: 68146.4,
    });
    expect(r.bankSettled).toBeCloseTo(68146.4, 2);
    expect(r.cashRisk).toBeCloseTo(54902.90, 2);
  });

  it('computeWeeklyCashSettlement amountOwed matches passenger cash collected (not inflated trip sum)', () => {
    const weeks = computeWeeklyCashSettlement({
      trips,
      transactions: [],
      csvMetrics: metrics,
      timezone: 'America/Jamaica',
    });
    const week = weeks.find(
      (w) => w.start.getTime() <= weekStart.getTime() && w.end.getTime() >= weekStart.getTime(),
    );
    expect(week).toBeDefined();
    expect(week!.amountOwed).toBeCloseTo(54902.90, 2);
    expect(week!.bankSettled).toBeCloseTo(68146.4, 2);
    expect(week!.amountOwed).toBeLessThan(64596);
  });
});
