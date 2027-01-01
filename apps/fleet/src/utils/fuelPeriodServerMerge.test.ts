/**
 * Landing SoT: server rows paint without browser week engines.
 */
import { describe, expect, it } from 'vitest';
import {
  isHollowOpenFuelPeriodRow,
  mergeServerFirstLandingPeriods,
  serverLandingCoveringWeekStarts,
  serverRowsToLandingPeriods,
} from './fuelPeriodServerMerge';
import { emptyFuelStepCounts } from './fuelPeriodGating';
import type { FuelReconciliationPeriod } from './fuelPeriodStatus';

/** Minimal row shape for tests — avoid importing useFuelPeriods (pulls Supabase env). */
type TestFuelPeriodRow = {
  id: string;
  orgId: string;
  weekStart: string;
  weekEnd: string;
  status: 'open' | 'in_review' | 'ready' | 'locked' | 'reopened';
  version: number;
  vehicleCount: number;
  driverCount: number;
  totalSpend: number;
  gasCardSpend: number;
  cashFromEarnings: number;
  companyShare: number;
  driverShare: number;
  unexplained: number;
  counts?: Record<string, { actionable: number; informational: number }>;
  leakageReviewedAt?: string | null;
  lockedAt?: string | null;
  computedAt?: string | null;
};

function row(partial: Partial<TestFuelPeriodRow> & { weekStart: string }): TestFuelPeriodRow {
  return {
    id: partial.id || `org:${partial.weekStart}`,
    orgId: 'org',
    weekStart: partial.weekStart,
    weekEnd: partial.weekEnd || '2026-08-30',
    status: partial.status || 'ready',
    version: 1,
    vehicleCount: partial.vehicleCount ?? 1,
    driverCount: 1,
    totalSpend: partial.totalSpend ?? 28_522.26,
    gasCardSpend: partial.totalSpend ?? 28_522.26,
    cashFromEarnings: 0,
    companyShare: partial.companyShare ?? 0,
    driverShare: partial.driverShare ?? 0,
    unexplained: partial.unexplained ?? 28_522.26,
    computedAt: partial.computedAt ?? '2026-09-01T00:00:00Z',
    ...partial,
  };
}

describe('fuelPeriodServerMerge landing SoT', () => {
  it('serverRowsToLandingPeriods paints money weeks without derive', () => {
    const cards = serverRowsToLandingPeriods([
      row({ weekStart: '2026-08-24', weekEnd: '2026-08-30' }),
    ]);
    expect(cards).toHaveLength(1);
    expect(cards[0].totalSpend).toBeCloseTo(28_522.26, 1);
    expect(cards[0].netLeakage).toBeCloseTo(28_522.26, 1);
    expect(cards[0].counts['leakage-gap'].actionable).toBeGreaterThan(0);
  });

  it('mergeServerFirstLandingPeriods prefers server money over empty derive', () => {
    const derived: FuelReconciliationPeriod[] = [];
    const merged = mergeServerFirstLandingPeriods(
      [row({ weekStart: '2026-08-24', totalSpend: 4_000, unexplained: 4_000 })],
      derived,
    );
    expect(merged).toHaveLength(1);
    expect(merged[0].totalSpend).toBe(4_000);
  });

  it('merge keeps derived-only weeks when SQL has no row yet', () => {
    const derived: FuelReconciliationPeriod[] = [
      {
        id: '2026-08-31',
        startDate: '2026-08-31',
        endDate: '2026-09-06',
        label: 'Aug 31 – Sep 6',
        status: 'outstanding',
        locked: false,
        vehicleCount: 1,
        totalSpend: 4_000,
        netLeakage: 4_000,
        companyShare: 0,
        driverShare: 0,
        actionableTotal: 2,
        exceptionCount: 0,
        openFlaggedFillCount: 0,
        dataQualityVehicleActionable: 0,
        counts: emptyFuelStepCounts(),
      },
    ];
    const merged = mergeServerFirstLandingPeriods([], derived);
    expect(merged).toHaveLength(1);
    expect(merged[0].startDate).toBe('2026-08-31');
  });

  it('merge does not Complete from derived lock when SQL is ready/reopened', () => {
    const derived: FuelReconciliationPeriod[] = [
      {
        id: '2026-08-17',
        startDate: '2026-08-17',
        endDate: '2026-08-23',
        label: 'Aug 17 – Aug 23',
        status: 'completed',
        locked: true,
        vehicleCount: 1,
        totalSpend: 36_500,
        netLeakage: 2_055,
        companyShare: 0,
        driverShare: 0,
        actionableTotal: 0,
        exceptionCount: 0,
        openFlaggedFillCount: 0,
        dataQualityVehicleActionable: 0,
        counts: emptyFuelStepCounts(),
      },
    ];
    const ready = mergeServerFirstLandingPeriods(
      [row({ weekStart: '2026-08-17', weekEnd: '2026-08-23', status: 'ready', lockedAt: null })],
      derived,
    );
    expect(ready[0].locked).toBe(false);
    expect(ready[0].status).not.toBe('completed');

    const reopened = mergeServerFirstLandingPeriods(
      [
        row({
          weekStart: '2026-08-17',
          weekEnd: '2026-08-23',
          status: 'reopened',
          lockedAt: null,
        }),
      ],
      derived,
    );
    expect(reopened[0].locked).toBe(false);
    expect(reopened[0].status).not.toBe('completed');
  });

  it('SQL locked week is Completed regardless of derive', () => {
    const derived: FuelReconciliationPeriod[] = [
      {
        id: '2026-08-17',
        startDate: '2026-08-17',
        endDate: '2026-08-23',
        label: 'Aug 17 – Aug 23',
        status: 'outstanding',
        locked: false,
        vehicleCount: 1,
        totalSpend: 36_500,
        netLeakage: 2_055,
        companyShare: 0,
        driverShare: 0,
        actionableTotal: 2,
        exceptionCount: 0,
        openFlaggedFillCount: 0,
        dataQualityVehicleActionable: 0,
        counts: emptyFuelStepCounts(),
      },
    ];
    const merged = mergeServerFirstLandingPeriods(
      [
        row({
          weekStart: '2026-08-17',
          weekEnd: '2026-08-23',
          status: 'locked',
          lockedAt: '2026-08-24T00:00:00Z',
          unexplained: 0,
        }),
      ],
      derived,
    );
    expect(merged[0].locked).toBe(true);
    expect(merged[0].status).toBe('completed');
  });

  it('marks leakageReviewed when leakageReviewedAt set or week locked', () => {
    const open = serverRowsToLandingPeriods([
      row({
        weekStart: '2026-08-24',
        weekEnd: '2026-08-30',
        status: 'ready',
        unexplained: 2_055,
        leakageReviewedAt: '2026-08-30T12:00:00Z',
      }),
    ]);
    expect(open[0].leakageReviewed).toBe(true);
    expect(open[0].locked).toBe(false);

    const locked = serverRowsToLandingPeriods([
      row({
        weekStart: '2026-08-17',
        weekEnd: '2026-08-23',
        status: 'locked',
        lockedAt: '2026-08-24T00:00:00Z',
        unexplained: 2_055,
        leakageReviewedAt: null,
      }),
    ]);
    expect(locked[0].locked).toBe(true);
    expect(locked[0].leakageReviewed).toBe(true);
  });

  it('reopened week with SQL period lands In Progress (operator already engaged)', () => {
    const cards = serverRowsToLandingPeriods([
      row({
        weekStart: '2026-01-19',
        weekEnd: '2026-01-25',
        status: 'reopened',
        lockedAt: null,
        leakageReviewedAt: null,
        unexplained: 1688.46,
        totalSpend: 74500,
        counts: {},
      }),
    ]);
    expect(cards).toHaveLength(1);
    expect(cards[0].locked).toBe(false);
    expect(cards[0].status).toBe('in_progress');
    expect(cards[0].counts['leakage-gap'].actionable).toBeGreaterThan(0);
  });

  it('locked week with persisted clear counts (informational:1) shows Done not Not evaluated', () => {
    const clearTouched = {
      'data-quality': { actionable: 0, informational: 1 },
      'adjustments-disputes': { actionable: 0, informational: 1 },
      'policy-check': { actionable: 0, informational: 1 },
      'leakage-gap': { actionable: 0, informational: 1 },
      'settlement-preview': { actionable: 0, informational: 1 },
      finalize: { actionable: 0, informational: 1 },
    };
    const cards = serverRowsToLandingPeriods([
      row({
        weekStart: '2026-09-07',
        weekEnd: '2026-09-13',
        status: 'locked',
        lockedAt: '2026-09-20T19:01:56Z',
        unexplained: 0,
        totalSpend: 30_300,
        counts: clearTouched,
      }),
    ]);
    expect(cards[0].status).toBe('completed');
    for (const step of Object.keys(cards[0].counts) as Array<keyof typeof cards[0]['counts']>) {
      expect(cards[0].counts[step]).toEqual({ actionable: 0, informational: 0 });
    }
  });

  it('open week with empty counts fabricates Not evaluated (informational:1)', () => {
    const cards = serverRowsToLandingPeriods([
      row({
        weekStart: '2026-09-14',
        weekEnd: '2026-09-20',
        status: 'ready',
        lockedAt: null,
        unexplained: 0,
        totalSpend: 1_000,
        counts: {},
      }),
    ]);
    expect(cards[0].locked).toBe(false);
    expect(cards[0].counts['data-quality']).toEqual({ actionable: 0, informational: 1 });
  });

  it('locked week with leakage accepted stays Completed', () => {
    const cards = serverRowsToLandingPeriods([
      row({
        weekStart: '2026-01-19',
        weekEnd: '2026-01-25',
        status: 'locked',
        lockedAt: '2026-02-01T00:00:00Z',
        leakageReviewedAt: '2026-02-01T00:00:00Z',
        unexplained: 1688.46,
        totalSpend: 74500,
      }),
    ]);
    expect(cards[0].status).toBe('completed');
    expect(cards[0].locked).toBe(true);
  });

  it('hollow open ensure shell is not a landing card and does not block derive gap-fill', () => {
    const hollow = row({
      weekStart: '2026-09-14',
      weekEnd: '2026-09-20',
      status: 'open',
      lockedAt: null,
      totalSpend: 0,
      vehicleCount: 0,
      unexplained: 0,
      computedAt: null,
    });
    expect(isHollowOpenFuelPeriodRow(hollow)).toBe(true);
    expect(serverRowsToLandingPeriods([hollow])).toHaveLength(0);
    expect(serverLandingCoveringWeekStarts([hollow]).has('2026-09-14')).toBe(false);

    const derived: FuelReconciliationPeriod[] = [
      {
        id: '2026-09-14',
        startDate: '2026-09-14',
        endDate: '2026-09-20',
        label: 'Sep 14 – Sep 20',
        status: 'outstanding',
        locked: false,
        vehicleCount: 1,
        totalSpend: 40_498.06,
        netLeakage: 40_498.06,
        companyShare: 0,
        driverShare: 0,
        actionableTotal: 2,
        exceptionCount: 0,
        openFlaggedFillCount: 0,
        dataQualityVehicleActionable: 0,
        counts: emptyFuelStepCounts(),
      },
    ];
    const merged = mergeServerFirstLandingPeriods([hollow], derived);
    expect(merged).toHaveLength(1);
    expect(merged[0].startDate).toBe('2026-09-14');
    expect(merged[0].totalSpend).toBeCloseTo(40_498.06, 1);
  });

  it('prepared open week with $0 spend stays on the landing list', () => {
    const prepared = row({
      weekStart: '2026-09-14',
      weekEnd: '2026-09-20',
      status: 'open',
      lockedAt: null,
      totalSpend: 0,
      vehicleCount: 0,
      unexplained: 0,
      computedAt: '2026-10-27T12:00:45Z',
      leakageReviewedAt: '2026-10-27T12:01:00Z',
    });
    expect(isHollowOpenFuelPeriodRow(prepared)).toBe(false);
    const cards = serverRowsToLandingPeriods([prepared]);
    expect(cards).toHaveLength(1);
    expect(cards[0].startDate).toBe('2026-09-14');
    expect(cards[0].status).toBe('in_progress');
    expect(serverLandingCoveringWeekStarts([prepared]).has('2026-09-14')).toBe(true);
  });
});
