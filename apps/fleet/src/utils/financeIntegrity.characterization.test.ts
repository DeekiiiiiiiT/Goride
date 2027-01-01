import { describe, expect, it } from 'vitest';
import { computePeriodSettlement } from './driverPeriodSettlement';
import { aggregateCanonicalEventsToLedgerDriverOverview } from './ledgerMoneyAggregate';
import { computeWeeklyCashSettlement } from './cashSettlementCalc';

/**
 * Phase 0 characterization — pins what the engines said on 2026-08-18.
 * Policy expected values live in docs/finance-recon/keron-aug-3-worksheet.md
 * and finance-core tests.
 */

describe('Engine A characterization — Keron live snapshots via shared formula', () => {
  it('Aug 3–9 2026 matches persisted projection (double-counted cash as stored)', () => {
    const r = computePeriodSettlement({
      driverShare: 25357.83,
      fuelDeduction: 1510.56,
      baseCashOwed: 88848.39,
      baseCashPaid: 16000,
      tollCashWash: 1720,
      tollPersonal: 595,
      fuelCredits: 27693.29,
    });
    expect(r.netPayout).toBeCloseTo(23847.27, 2);
    expect(r.adjCashBalance).toBeCloseTo(44030.10, 2);
    expect(r.settlement).toBeCloseTo(-20182.83, 2);
  });

  it('Jun 29–Jul 5 2026 Engine A snapshot (settled)', () => {
    const r = computePeriodSettlement({
      driverShare: 37182.17,
      fuelDeduction: 6273.03,
      baseCashOwed: 66647.47,
      baseCashPaid: 12468.77,
      tollCashWash: 5005,
      tollPersonal: 2015,
      fuelCredits: 22075.06,
    });
    expect(r.adjCashBalance).toBeCloseTo(29113.64, 2);
  });

  it('Apr 6–12 2026 quiet week Engine A snapshot', () => {
    const r = computePeriodSettlement({
      driverShare: 9112.08,
      fuelDeduction: 4866.86,
      baseCashOwed: 36857.01,
      baseCashPaid: 6299.15,
      tollCashWash: 0,
      tollPersonal: 950,
      fuelCredits: 8645.45,
    });
    expect(r.netPayout).toBeCloseTo(4245.22, 2);
    expect(r.adjCashBalance).toBeCloseTo(22862.41, 2);
    expect(r.settlement).toBeCloseTo(-18617.19, 2);
  });
});

describe('Engine C characterization — statement cash vs trip fallback', () => {
  const driver = '73e5b1dc-01b4-45ee-a34a-25a3256b9841';
  it('payout_cash fills Uber cash; InDrive trip cash adds', () => {
    const data = aggregateCanonicalEventsToLedgerDriverOverview(
      [
        {
          eventType: 'payout_cash',
          driverId: driver,
          netAmount: 28480.35,
          date: '2026-08-04',
          platform: 'Uber',
          direction: 'inflow',
        },
        {
          eventType: 'fare_earning',
          driverId: driver,
          netAmount: 14210,
          date: '2026-08-04',
          platform: 'InDrive',
          paymentMethod: 'Cash',
          metadata: { cashCollected: 14210 },
        },
      ],
      [],
      [],
    ) as { period: { cashCollected: number } };
    expect(data.period.cashCollected).toBeCloseTo(42700, -2);
  });
});

describe('Engine D characterization — fleet cash calc is passenger-only', () => {
  it('does not add float into amountOwed', () => {
    const weeks = computeWeeklyCashSettlement({
      timezone: 'America/Jamaica',
      trips: [
        {
          id: 't1',
          date: '2026-08-04T12:00:00',
          platform: 'InDrive',
          amount: 1000,
          cashCollected: 1000,
          paymentMethod: 'Cash',
          status: 'Completed',
          driverId: 'd1',
        } as any,
      ],
      transactions: [
        {
          id: 'f1',
          date: '2026-08-04',
          category: 'Float Issue',
          amount: 500,
          type: 'Expense',
          status: 'Completed',
          driverId: 'd1',
        } as any,
      ],
      csvMetrics: [],
    });
    const week = weeks.find((w) => w.start.toISOString().slice(0, 10) <= '2026-08-04');
    expect(week).toBeTruthy();
    expect(week!.breakdown.floatIssued).toBeGreaterThanOrEqual(0);
    expect(week!.amountOwed).toBeCloseTo(1000, 0);
  });
});
