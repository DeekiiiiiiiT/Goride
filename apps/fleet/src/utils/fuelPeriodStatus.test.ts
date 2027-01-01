import { describe, expect, it } from 'vitest';
import {
  buildFuelPeriodResetInventory,
  classifyFuelReconPeriodStatus,
  deriveFuelReconciliationPeriods,
} from './fuelPeriodStatus';
import type { FuelEntry, FinalizedFuelReport } from '../types/fuel';

describe('classifyFuelReconPeriodStatus', () => {
  it('keeps untouched early-open weeks Outstanding', () => {
    expect(
      classifyFuelReconPeriodStatus({
        locked: false,
        withSpendCount: 1,
        exceptionCount: 2,
        openDisputeCount: 0,
        leakageActionable: 0,
      }),
    ).toBe('outstanding');
  });

  it('moves started weeks to In Progress even with open exceptions', () => {
    expect(
      classifyFuelReconPeriodStatus({
        locked: false,
        withSpendCount: 1,
        exceptionCount: 4,
        openDisputeCount: 0,
        leakageActionable: 1,
        operatorStarted: true,
      }),
    ).toBe('in_progress');
  });
});

describe('fuelPeriodStatus', () => {
  const weekOptions = [
    {
      id: '2026-07-06',
      label: 'Jul 6 – Jul 12, 2026',
      startDate: '2026-07-06',
      endDate: '2026-07-12',
    },
  ];

  it('marks week outstanding when spend not finalized', () => {
    const periods = deriveFuelReconciliationPeriods({
      weekOptions,
      vehicles: [{ id: 'v1', fuelScenarioId: 's1' } as any],
      fuelEntries: [
        {
          id: 'e1',
          vehicleId: 'v1',
          date: '2026-07-07',
          amount: 50,
          reconciliationStatus: 'Pending',
        } as FuelEntry,
      ],
      disputes: [],
      finalizedReports: [],
      scenarios: [],
    });
    // Entry-only fast path: unallocated spend counts as unexplained → Outstanding
    expect(periods[0].status).toBe('outstanding');
    expect(periods[0].counts['leakage-gap'].actionable).toBe(1);
    expect(periods[0].counts.finalize.actionable).toBe(1);
    expect(periods[0].counts['data-quality'].informational).toBeGreaterThan(0);
  });

  it('marks week outstanding when exception-tier fills remain', () => {
    const periods = deriveFuelReconciliationPeriods({
      weekOptions,
      vehicles: [{ id: 'v1', fuelScenarioId: 's1' } as any],
      fuelEntries: [
        {
          id: 'e1',
          vehicleId: 'v1',
          date: '2026-07-07',
          amount: 50,
          reconciliationStatus: 'Pending',
          metadata: { signalTier: 'exception', anomalyReason: 'Extreme Mid-Cycle Drift' },
        } as FuelEntry,
      ],
      disputes: [],
      finalizedReports: [],
      scenarios: [],
    });
    expect(periods[0].status).toBe('outstanding');
    expect(periods[0].exceptionCount).toBe(1);
    expect(periods[0].counts['data-quality'].actionable).toBeGreaterThan(0);
  });

  it('marks week in_progress when data-quality reviews already exist', () => {
    const periods = deriveFuelReconciliationPeriods({
      weekOptions,
      vehicles: [{ id: 'v1', fuelScenarioId: 's1' } as any],
      fuelEntries: [
        {
          id: 'e1',
          vehicleId: 'v1',
          date: '2026-07-07',
          amount: 50,
          reconciliationStatus: 'Pending',
          metadata: { signalTier: 'exception', anomalyReason: 'Extreme Mid-Cycle Drift' },
        } as FuelEntry,
      ],
      disputes: [],
      finalizedReports: [],
      scenarios: [],
      dataQualityReviewedByWeek: new Map([['2026-07-06', new Set(['v1'])]]),
    });
    expect(periods[0].status).toBe('in_progress');
  });

  it('snapshots alone do not mark week completed or locked (SQL lock SoT)', () => {
    const periods = deriveFuelReconciliationPeriods({
      weekOptions,
      vehicles: [{ id: 'v1', fuelScenarioId: 's1' } as any],
      fuelEntries: [
        {
          id: 'e1',
          vehicleId: 'v1',
          date: '2026-07-07',
          amount: 50,
          reconciliationStatus: 'Verified',
        } as FuelEntry,
      ],
      disputes: [],
      finalizedReports: [
        {
          vehicleId: 'v1',
          weekStart: '2026-07-06',
          weekEnd: '2026-07-12',
          status: 'Finalized',
          totalGasCardCost: 50,
        } as FinalizedFuelReport,
      ],
      scenarios: [],
      liveReportsByWeek: new Map([
        [
          '2026-07-06',
          [
            {
              vehicleId: 'v1',
              totalGasCardCost: 50,
              companyShare: 20,
              driverShare: 30,
              miscellaneousCost: 0,
              healthStatus: 'Emerald',
              pendingCount: 0,
            },
          ],
        ],
      ]),
    });
    expect(periods[0].locked).toBe(false);
    expect(periods[0].status).not.toBe('completed');
  });

  it('uses finalized snapshot for Unexplained when live reports are omitted', () => {
    const periods = deriveFuelReconciliationPeriods({
      weekOptions,
      vehicles: [{ id: 'v1', fuelScenarioId: 's1' } as any],
      fuelEntries: [
        {
          id: 'e1',
          vehicleId: 'v1',
          date: '2026-07-07',
          amount: 37425.64,
          reconciliationStatus: 'Verified',
        } as FuelEntry,
      ],
      disputes: [],
      finalizedReports: [
        {
          vehicleId: 'v1',
          weekStart: '2026-07-06',
          weekEnd: '2026-07-12',
          status: 'Finalized',
          totalGasCardCost: 37425.64,
          companyShare: 31239.13,
          driverShare: 6186.51,
          miscellaneousCost: 3275.84,
        } as FinalizedFuelReport,
      ],
      scenarios: [],
    });
    expect(periods).toHaveLength(1);
    expect(periods[0].locked).toBe(false);
    expect(periods[0].status).not.toBe('completed');
    expect(periods[0].netLeakage).toBeCloseTo(3275.84, 1);
    expect(periods[0].totalSpend).toBeCloseTo(37425.64, 1);
    expect(periods[0].companyShare).toBeCloseTo(31239.13, 2);
    expect(periods[0].driverShare).toBeCloseTo(6186.51, 2);
  });

  it('drops empty unlocked weeks so they do not inflate Outstanding / Finalize weeks', () => {
    const periods = deriveFuelReconciliationPeriods({
      weekOptions: [
        {
          id: '2026-08-31',
          label: 'Aug 31 – Sep 6, 2026',
          startDate: '2026-08-31',
          endDate: '2026-09-06',
        },
        {
          id: '2026-07-06',
          label: 'Jul 6 – Jul 12, 2026',
          startDate: '2026-07-06',
          endDate: '2026-07-12',
        },
      ],
      vehicles: [{ id: 'v1', fuelScenarioId: 's1' } as any],
      fuelEntries: [
        {
          id: 'e1',
          vehicleId: 'v1',
          date: '2026-07-07',
          amount: 50,
          reconciliationStatus: 'Pending',
        } as FuelEntry,
      ],
      disputes: [],
      finalizedReports: [],
      scenarios: [],
    });
    expect(periods.map((p) => p.startDate)).toEqual(['2026-07-06']);
    expect(periods.every((p) => p.vehicleCount > 0)).toBe(true);
  });

  it('marks unlocked week outstanding when live misc (unexplained) is open', () => {
    const periods = deriveFuelReconciliationPeriods({
      weekOptions,
      vehicles: [{ id: 'v1', fuelScenarioId: 's1' } as any],
      fuelEntries: [
        {
          id: 'e1',
          vehicleId: 'v1',
          date: '2026-07-07',
          amount: 100,
          reconciliationStatus: 'Pending',
        } as FuelEntry,
      ],
      disputes: [],
      finalizedReports: [],
      scenarios: [],
      liveReportsByWeek: new Map([
        [
          '2026-07-06',
          [
            {
              vehicleId: 'v1',
              totalGasCardCost: 100,
              companyShare: 50,
              driverShare: 20,
              miscellaneousCost: 30,
              healthStatus: 'Amber',
              pendingCount: 1,
            },
          ],
        ],
      ]),
    });
    expect(periods[0].status).toBe('outstanding');
    expect(periods[0].netLeakage).toBeCloseTo(30, 5);
    expect(periods[0].counts['leakage-gap'].actionable).toBe(1);
  });

  it('reset inventory lists snapshots for week', () => {
    const inv = buildFuelPeriodResetInventory(
      '2026-07-06',
      [
        { vehicleId: 'v1', weekStart: '2026-07-06', weekEnd: '2026-07-12' } as FinalizedFuelReport,
        { vehicleId: 'v2', weekStart: '2026-06-29', weekEnd: '2026-07-05' } as FinalizedFuelReport,
      ],
      [
        {
          id: 'e1',
          vehicleId: 'v1',
          date: '2026-07-07',
          amount: 10,
          reconciliationStatus: 'Verified',
        } as FuelEntry,
      ],
    );
    expect(inv.snapshots).toHaveLength(1);
    expect(inv.postedEntryCount).toBe(1);
    expect(inv.canReset).toBe(true);
  });

  it('reset inventory allows reset when posted logs exist without snapshots', () => {
    const inv = buildFuelPeriodResetInventory(
      '2026-06-29',
      [],
      [
        {
          id: 'e1',
          vehicleId: 'v1',
          date: '2026-07-01',
          amount: 10,
          reconciliationStatus: 'Verified',
          metadata: { finalizedByReport: 'v1_2026-06-29' },
        } as FuelEntry,
      ],
    );
    expect(inv.snapshots).toHaveLength(0);
    expect(inv.postedEntryCount).toBe(1);
    expect(inv.weekEntryCount).toBe(1);
    expect(inv.canReset).toBe(true);
    expect(inv.vehicleIds).toEqual(['v1']);
  });

  it('counts shared-car driver-week money once across two vehicles', () => {
    const periods = deriveFuelReconciliationPeriods({
      weekOptions,
      vehicles: [
        { id: 'v1', fuelScenarioId: 's1', currentDriverId: 'd1' } as any,
        { id: 'v2', fuelScenarioId: 's1', currentDriverId: 'd1' } as any,
      ],
      fuelEntries: [
        {
          id: 'e1',
          vehicleId: 'v1',
          driverId: 'd1',
          date: '2026-07-07',
          amount: 60,
          reconciliationStatus: 'Pending',
        } as FuelEntry,
        {
          id: 'e2',
          vehicleId: 'v2',
          driverId: 'd1',
          date: '2026-07-08',
          amount: 40,
          reconciliationStatus: 'Pending',
        } as FuelEntry,
      ],
      disputes: [],
      finalizedReports: [],
      scenarios: [],
      liveReportsByWeek: new Map([
        [
          '2026-07-06',
          [
            // Primary owns full driver-week totals (landing fan-out contract)
            {
              vehicleId: 'v1',
              totalGasCardCost: 100,
              companyShare: 40,
              driverShare: 30,
              miscellaneousCost: 30,
              healthStatus: 'Emerald',
              pendingCount: 2,
            },
            // Secondary presence only
            {
              vehicleId: 'v2',
              totalGasCardCost: 0,
              companyShare: 0,
              driverShare: 0,
              miscellaneousCost: 0,
              pendingCount: 0,
            },
          ],
        ],
      ]),
    });
    expect(periods[0].totalSpend).toBeCloseTo(100, 5);
    expect(periods[0].netLeakage).toBeCloseTo(30, 5);
    expect(periods[0].companyShare).toBeCloseTo(40, 5);
    expect(periods[0].driverShare).toBeCloseTo(30, 5);
    expect(periods[0].counts['leakage-gap'].actionable).toBe(1);
  });
});

describe('WRA-41: a week opened from Week Reconciliation', () => {
  const week = [{ id: '2026-03-23', label: '', startDate: '2026-03-23', endDate: '2026-03-23' }];
  const base = {
    weekOptions: week,
    vehicles: [{ id: 'v1', fuelScenarioId: 's1' } as any],
    fuelEntries: [] as FuelEntry[],
    disputes: [],
    finalizedReports: [],
    scenarios: [],
  };

  it('drops an empty week from the normal list', () => {
    expect(deriveFuelReconciliationPeriods(base)).toHaveLength(0);
  });

  it('keeps the empty week when asked, with its real Monday–Sunday bounds', () => {
    const periods = deriveFuelReconciliationPeriods({ ...base, keepWeekStarts: new Set(['2026-03-23']) });
    expect(periods).toHaveLength(1);
    expect(periods[0].startDate).toBe('2026-03-23');
    expect(periods[0].endDate).toBe('2026-03-29');
    expect(periods[0].locked).toBe(false);
  });

  it('keeps only the asked week, and takes its lock from the server list', () => {
    const twoWeeks = [...week, { id: '2026-03-30', label: '', startDate: '2026-03-30', endDate: '2026-03-30' }];
    const periods = deriveFuelReconciliationPeriods({
      ...base,
      weekOptions: twoWeeks,
      keepWeekStarts: new Set(['2026-03-23']),
      lockedWeekStarts: new Set(['2026-03-23']),
    });
    expect(periods.map((p) => p.startDate)).toEqual(['2026-03-23']);
    expect(periods[0].locked).toBe(true);
  });
});
