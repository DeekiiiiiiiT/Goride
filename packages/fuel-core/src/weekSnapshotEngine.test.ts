import { describe, expect, it } from 'vitest';
import {
  assembleWeekSnapshotsFromCalcInput,
  assembleWeekSnapshotsFromRawEntries,
  driverShareRatioFromFuelRule,
  partitionWeekSnapSpend,
  weekSnapshotMoneyDelta,
} from './weekSnapshotEngine';
import { getCategoryCoverageSplit } from './fuelCoverageSplit.ts';

describe('weekSnapshotEngine', () => {
  it('Percentage 70% company → 30% driver ratio', () => {
    expect(
      driverShareRatioFromFuelRule({
        coverageType: 'Percentage',
        rideShareCoverage: 70,
      }),
    ).toBeCloseTo(0.3, 5);
  });

  it('assembles settledEntries + shares matching rule', () => {
    const entriesByDriver = new Map([
      [
        'd1',
        [
          {
            id: 'e1',
            amount: 1000,
            date: '2026-08-25',
            driverId: 'd1',
            vehicleId: 'v1',
          },
        ],
      ],
    ]);
    const driverContexts = new Map([
      [
        'd1',
        {
          driverId: 'd1',
          vehicleId: 'v1',
          fuelRule: { coverageType: 'Percentage', rideShareCoverage: 60 },
        },
      ],
    ]);
    const snaps = assembleWeekSnapshotsFromCalcInput({
      weekStart: '2026-08-25',
      weekEnd: '2026-08-31',
      orgId: 'org1',
      entriesByDriver,
      driverContexts,
    });
    expect(snaps).toHaveLength(1);
    expect(snaps[0].totalGasCardCost).toBe(1000);
    expect(snaps[0].driverShare).toBeCloseTo(400, 5);
    expect(snaps[0].companyShare).toBeCloseTo(600, 5);
    expect(snaps[0].metadata.settledEntries.map((e) => e.id)).toEqual(['e1']);
  });

  it('golden parity helper stays within EPS for identical money', () => {
    const delta = weekSnapshotMoneyDelta(
      { totalGasCardCost: 100, driverShare: 40, companyShare: 60, miscellaneousCost: 0 },
      { totalGasCardCost: 100.005, driverShare: 40.004, companyShare: 59.996, miscellaneousCost: 0 },
    );
    expect(delta.spend).toBeLessThan(0.01);
    expect(delta.driver).toBeLessThan(0.01);
    expect(delta.misc).toBeLessThan(0.01);
  });

  it('assembleWeekSnapshotsFromRawEntries matches calc-input path', () => {
    const raw = assembleWeekSnapshotsFromRawEntries({
      weekStart: '2026-08-25',
      weekEnd: '2026-08-31',
      orgId: 'org1',
      entries: [
        {
          id: 'e1',
          amount: 1000,
          date: '2026-08-25',
          driverId: 'd1',
          vehicleId: 'v1',
          reconciliationStatus: 'Pending',
        },
      ],
      fuelRuleByDriver: new Map([
        ['d1', { coverageType: 'Percentage', rideShareCoverage: 60 }],
      ]),
    });
    expect(raw[0].driverShare).toBeCloseTo(400, 5);
  });

  it('Fixed_Amount routes through getCategoryCoverageSplit (H-5, not flat 50%)', () => {
    // $1000 spend, $600 weekly allowance → company covers 600, driver bears 400.
    const rule = { coverageType: 'Fixed_Amount', coverageValue: 600 };
    const expected = getCategoryCoverageSplit('rideShare', 1000, rule);

    const snaps = assembleWeekSnapshotsFromRawEntries({
      weekStart: '2026-08-25',
      weekEnd: '2026-08-31',
      orgId: 'org1',
      entries: [
        { id: 'e1', amount: 400, date: '2026-08-25', driverId: 'd1', vehicleId: 'v1' },
        { id: 'e2', amount: 600, date: '2026-08-26', driverId: 'd1', vehicleId: 'v1' },
      ],
      fuelRuleByDriver: new Map([['d1', rule]]),
    });

    expect(snaps[0].totalGasCardCost).toBe(1000);
    // Parity: assembler driver/company shares equal the category-split result…
    expect(snaps[0].driverShare).toBeCloseTo(expected.driver, 5); // 400
    expect(snaps[0].companyShare).toBeCloseTo(expected.company, 5); // 600
    // …and are NOT the old broken flat 50% split.
    expect(snaps[0].driverShare).not.toBeCloseTo(500, 5);
  });

  it('Fixed_Amount honours per-entry stamped ratios over the allowance', () => {
    const rule = { coverageType: 'Fixed_Amount', coverageValue: 600 };
    const snaps = assembleWeekSnapshotsFromRawEntries({
      weekStart: '2026-08-25',
      weekEnd: '2026-08-31',
      orgId: 'org1',
      entries: [
        // stamped 100% driver → contributes full 200 to driverShare
        {
          id: 'e1',
          amount: 200,
          date: '2026-08-25',
          driverId: 'd1',
          vehicleId: 'v1',
          driverShareRatio: 1,
        },
        // unstamped 800 → allowance 600 covers company, driver bears 200
        { id: 'e2', amount: 800, date: '2026-08-26', driverId: 'd1', vehicleId: 'v1' },
      ],
      fuelRuleByDriver: new Map([['d1', rule]]),
    });
    expect(snaps[0].driverShare).toBeCloseTo(200 + 200, 5); // 400
    expect(snaps[0].companyShare).toBeCloseTo(600, 5);
  });

  it('F-10: partitions gas vs cash from paymentSource on entries', () => {
    const snaps = assembleWeekSnapshotsFromRawEntries({
      weekStart: '2026-08-17',
      weekEnd: '2026-08-23',
      orgId: 'org1',
      entries: [
        {
          id: 'e1',
          amount: 6500,
          date: '2026-08-18',
          driverId: 'd1',
          vehicleId: 'v1',
          paymentSource: 'Gas_Card',
          type: 'Card_Transaction',
        },
        {
          id: 'e2',
          amount: 23800,
          date: '2026-08-19',
          driverId: 'd1',
          vehicleId: 'v1',
          paymentSource: 'Cash',
          type: 'Manual_Entry',
        },
      ],
      fuelRuleByDriver: new Map([['d1', { coverageType: 'Full' }]]),
    });
    expect(snaps[0].gasCardSpend).toBe(6500);
    expect(snaps[0].driverSpend).toBe(23800);
    expect(snaps[0].netPay).toBe(23800 - snaps[0].driverShare);
  });

  it('Company paid (petty / owner) is never driver spend and never gas card', () => {
    const entries = [
      { id: 'g', amount: 1000, paymentSource: 'Gas_Card', type: 'Card_Transaction' },
      { id: 'c', amount: 500, paymentSource: 'Personal', type: 'Fuel_Manual_Entry' },
      {
        id: 'p',
        amount: 2000,
        paymentSource: 'Petty_Cash',
        type: 'Fuel_Manual_Entry',
        metadata: { paymentSource: 'petty_cash', companyPaidFrom: 'owner' },
      },
    ].map((e) => ({ ...e, date: '2026-08-18', driverId: 'd1', vehicleId: 'v1' }));
    const part = partitionWeekSnapSpend(entries);
    expect(part).toEqual({ gasCardSpend: 1000, driverSpend: 500, companyCashSpend: 2000 });

    const snaps = assembleWeekSnapshotsFromRawEntries({
      weekStart: '2026-08-17',
      weekEnd: '2026-08-23',
      orgId: 'org1',
      entries,
      fuelRuleByDriver: new Map([['d1', { coverageType: 'Full' }]]),
    });
    expect(snaps[0].driverSpend).toBe(500);
    expect(snaps[0].totalGasCardCost).toBe(3500);
    expect(snaps[0].netPay).toBe(500 - snaps[0].driverShare);
  });

  // F2: matched statement + ops log must not double gasCardSpend / totalGasCardCost
  it('F2: matched statement+log pair counts gas-card amount once', () => {
    const snaps = assembleWeekSnapshotsFromRawEntries({
      weekStart: '2026-09-14',
      weekEnd: '2026-09-20',
      orgId: 'org1',
      entries: [
        {
          id: 'stmt-1',
          amount: 4906.46,
          date: '2026-09-15',
          driverId: 'd1',
          vehicleId: 'v1',
          paymentSource: 'Gas_Card',
          type: 'Card_Transaction',
          entrySource: 'fuel-card',
          reconciliationStatus: 'Verified',
          metadata: {
            importSource: 'jaa_raw',
            jaaRowKind: 'approved_fuel',
            countsInFuelSpend: true,
            jaaMatchedDriverEntryId: 'log-1',
          },
        },
        {
          id: 'log-1',
          amount: 4906.46,
          date: '2026-09-15',
          driverId: 'd1',
          vehicleId: 'v1',
          paymentSource: 'Gas_Card',
          type: 'Manual_Entry',
          entrySource: 'driver-portal',
          reconciliationStatus: 'Verified',
          metadata: {
            countsInFuelSpend: true,
            jaaMatchedStatementId: 'stmt-1',
          },
        },
      ],
      fuelRuleByDriver: new Map([['d1', { coverageType: 'Full' }]]),
    });
    expect(snaps[0].gasCardSpend).toBe(4906.46);
    expect(snaps[0].totalGasCardCost).toBe(4906.46);
  });

  it('F2: unmatched approved_fuel statement contributes zero to week snapshot', () => {
    const snaps = assembleWeekSnapshotsFromRawEntries({
      weekStart: '2026-09-14',
      weekEnd: '2026-09-20',
      orgId: 'org1',
      entries: [
        {
          id: 'stmt-unmatched',
          amount: 4000,
          date: '2026-09-16',
          driverId: 'd1',
          vehicleId: 'v1',
          paymentSource: 'Gas_Card',
          type: 'Card_Transaction',
          entrySource: 'fuel-card',
          reconciliationStatus: 'Pending',
          metadata: {
            importSource: 'jaa_raw',
            jaaRowKind: 'approved_fuel',
            countsInFuelSpend: true,
          },
        },
      ],
      fuelRuleByDriver: new Map([['d1', { coverageType: 'Full' }]]),
    });
    expect(snaps).toHaveLength(0);
  });

  it('F2: fee and declined statement rows stay at zero spend', () => {
    const snaps = assembleWeekSnapshotsFromRawEntries({
      weekStart: '2026-09-14',
      weekEnd: '2026-09-20',
      orgId: 'org1',
      entries: [
        {
          id: 'fee-1',
          amount: 50,
          date: '2026-09-16',
          driverId: 'd1',
          vehicleId: 'v1',
          paymentSource: 'Gas_Card',
          entrySource: 'fuel-card',
          metadata: { importSource: 'jaa_raw', jaaRowKind: 'fee', countsInFuelSpend: false },
        },
        {
          id: 'decl-1',
          amount: 6428.78,
          date: '2026-09-16',
          driverId: 'd1',
          vehicleId: 'v1',
          paymentSource: 'Gas_Card',
          entrySource: 'fuel-card',
          metadata: { importSource: 'jaa_raw', jaaRowKind: 'declined', countsInFuelSpend: false },
        },
        {
          id: 'cash-1',
          amount: 3000,
          date: '2026-09-16',
          driverId: 'd1',
          vehicleId: 'v1',
          paymentSource: 'Cash',
          type: 'Manual_Entry',
        },
      ],
      fuelRuleByDriver: new Map([['d1', { coverageType: 'Full' }]]),
    });
    expect(snaps[0].gasCardSpend).toBe(0);
    expect(snaps[0].driverSpend).toBe(3000);
    expect(snaps[0].totalGasCardCost).toBe(3000);
  });
});
