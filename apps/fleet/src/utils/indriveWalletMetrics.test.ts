import { describe, it, expect } from 'vitest';
import {
  computeIndriveWalletFeesFromLedgerEntries,
  computeIndriveWalletLoadsFromLedgerEntries,
  computeIndriveWalletBonusesFromLedgerEntries,
  buildIndriveWalletFleetFromLedger,
  isIndriveWalletShort,
} from '@roam/finance-core';

describe('computeIndriveWalletFeesFromLedgerEntries', () => {
  const range = { start: '2025-01-01', end: '2025-01-31' };

  it('uses platform_fee InDrive in period', () => {
    const entries = [
      {
        platform: 'InDrive',
        eventType: 'platform_fee',
        netAmount: -10,
        grossAmount: 0,
        date: '2025-01-15',
      },
      {
        platform: 'InDrive',
        eventType: 'platform_fee',
        netAmount: -5,
        grossAmount: 0,
        date: '2024-12-01',
      },
    ];
    const r = computeIndriveWalletFeesFromLedgerEntries(entries, range.start, range.end);
    expect(r.periodFees).toBe(10);
    expect(r.lifetimeInDriveFees).toBe(15);
  });

  it('falls back to fare_earning gross−net when no platform_fee', () => {
    const entries = [
      {
        platform: 'InDrive',
        eventType: 'fare_earning',
        netAmount: 80,
        grossAmount: 100,
        date: '2025-01-10',
      },
    ];
    const r = computeIndriveWalletFeesFromLedgerEntries(entries, range.start, range.end);
    expect(r.periodFees).toBe(20);
    expect(r.lifetimeInDriveFees).toBe(20);
  });

  it('ignores non-InDrive platforms', () => {
    const entries = [
      {
        platform: 'Uber',
        eventType: 'platform_fee',
        netAmount: -99,
        grossAmount: 0,
        date: '2025-01-10',
      },
    ];
    const r = computeIndriveWalletFeesFromLedgerEntries(entries, range.start, range.end);
    expect(r.periodFees).toBe(0);
    expect(r.lifetimeInDriveFees).toBe(0);
  });
});

describe('computeIndriveWalletLoadsFromLedgerEntries', () => {
  const range = { start: '2025-01-01', end: '2025-01-31' };

  it('sums wallet_credit in period and lifetime', () => {
    const entries = [
      { eventType: 'wallet_credit', netAmount: 1000, date: '2025-01-10', driverId: 'd1' },
      { eventType: 'wallet_credit', netAmount: 500, date: '2024-12-01', driverId: 'd1' },
      { eventType: 'platform_fee', netAmount: -50, date: '2025-01-10', platform: 'InDrive' },
    ];
    const r = computeIndriveWalletLoadsFromLedgerEntries(entries, range.start, range.end);
    expect(r.periodLoads).toBe(1000);
    expect(r.lifetimeLoads).toBe(1500);
  });

  it('ignores non-wallet_credit event types', () => {
    const entries = [
      { eventType: 'fuel_expense', netAmount: 200, date: '2025-01-10' },
      { eventType: 'fare_earning', netAmount: 80, grossAmount: 100, date: '2025-01-10' },
    ];
    const r = computeIndriveWalletLoadsFromLedgerEntries(entries, range.start, range.end);
    expect(r.periodLoads).toBe(0);
    expect(r.lifetimeLoads).toBe(0);
  });
});

describe('computeIndriveWalletBonusesFromLedgerEntries', () => {
  const range = { start: '2025-01-01', end: '2025-01-31' };

  it('sums wallet_bonus in period and lifetime', () => {
    const entries = [
      { eventType: 'wallet_bonus', netAmount: 1000, date: '2025-01-10', driverId: 'd1' },
      { eventType: 'wallet_bonus', netAmount: 250, date: '2024-12-20', driverId: 'd1' },
    ];
    const r = computeIndriveWalletBonusesFromLedgerEntries(entries, range.start, range.end);
    expect(r.periodBonuses).toBe(1000);
    expect(r.lifetimeBonuses).toBe(1250);
  });

  it('a wallet_credit is not counted as a bonus', () => {
    const entries = [
      { eventType: 'wallet_credit', netAmount: 5000, date: '2025-01-10', driverId: 'd1' },
    ];
    const r = computeIndriveWalletBonusesFromLedgerEntries(entries, range.start, range.end);
    expect(r.periodBonuses).toBe(0);
    expect(r.lifetimeBonuses).toBe(0);
  });
});

describe('buildIndriveWalletFleetFromLedger', () => {
  it('aggregates per driver with alias ids and short count', () => {
    const drivers = [
      { id: 'roam-1', inDriveDriverId: 'indrive-alias' },
      { id: 'roam-2' },
    ];
    const entries = [
      {
        eventType: 'wallet_credit',
        netAmount: 100,
        date: '2025-01-05',
        driverId: 'indrive-alias',
      },
      {
        eventType: 'platform_fee',
        platform: 'InDrive',
        netAmount: -250,
        date: '2025-01-06',
        driverId: 'roam-1',
      },
      {
        eventType: 'wallet_credit',
        netAmount: 500,
        date: '2025-01-08',
        driverId: 'roam-2',
      },
    ];
    const { drivers: rows, totals } = buildIndriveWalletFleetFromLedger(
      drivers,
      entries,
      '2025-01-01',
      '2025-01-31',
    );
    expect(rows).toHaveLength(2);
    const d1 = rows.find((r) => r.driverId === 'roam-1')!;
    expect(d1.lifetimeLoads).toBe(100);
    expect(d1.lifetimeInDriveFees).toBe(250);
    expect(d1.estimatedBalance).toBe(-150);
    expect(isIndriveWalletShort(d1.estimatedBalance)).toBe(true);
    expect(totals.shortDriverCount).toBe(1);
    expect(totals.periodLoads).toBe(600);
    expect(totals.periodBonuses).toBe(0);
  });

  it('a bonus raises estimatedBalance but is not a load', () => {
    const drivers = [{ id: 'kenny' }];
    const entries = [
      { eventType: 'wallet_bonus', netAmount: 1000, date: '2025-01-05', driverId: 'kenny' },
    ];
    const { drivers: rows, totals } = buildIndriveWalletFleetFromLedger(
      drivers,
      entries,
      '2025-01-01',
      '2025-01-31',
    );
    const row = rows[0];
    expect(row.periodBonuses).toBe(1000);
    expect(row.lifetimeBonuses).toBe(1000);
    expect(row.estimatedBalance).toBe(1000);
    // Same period: Period top-ups stays 0.00, Period bonuses is 1,000.
    expect(row.periodLoads).toBe(0);
    expect(row.lifetimeLoads).toBe(0);
    expect(totals.periodBonuses).toBe(1000);
    expect(totals.periodLoads).toBe(0);
  });

  it('a bonus is never counted as a bank → wallet transfer (periodLoads/lifetimeLoads)', () => {
    const drivers = [{ id: 'd1' }];
    const entries = [
      { eventType: 'wallet_credit', netAmount: 800, date: '2025-01-06', driverId: 'd1' },
      { eventType: 'wallet_bonus', netAmount: 200, date: '2025-01-06', driverId: 'd1' },
    ];
    const { drivers: rows, totals } = buildIndriveWalletFleetFromLedger(
      drivers,
      entries,
      '2025-01-01',
      '2025-01-31',
    );
    expect(totals.periodLoads).toBe(800);
    expect(totals.periodBonuses).toBe(200);
    expect(rows[0].lifetimeLoads).toBe(800);
    expect(rows[0].lifetimeBonuses).toBe(200);
    expect(rows[0].estimatedBalance).toBe(1000);
  });
});

/**
 * A ledger week row is dated by its Monday `week_start`. Any range that does not start on
 * that Monday would drop the whole week from the period totals, so the routes read period
 * numbers from day rows (`range_summary`, dated by the Jamaica `day`) and keep the week rows
 * for the lifetime numbers only.
 */
describe('buildIndriveWalletFleetFromLedger — non-Monday ranges (day rows for period)', () => {
  // Kenny: bonus, top-up and InDrive fee all dated Sunday 22 Nov 2026.
  // Week rows (week_summary) put them under Monday 16 Nov; day rows (range_summary) under 22 Nov.
  const lifetimeRows = [
    { eventType: 'wallet_bonus', netAmount: 1000, date: '2026-11-16', driverId: 'kenny' },
    { eventType: 'wallet_credit', netAmount: 500, date: '2026-11-16', driverId: 'kenny' },
    {
      eventType: 'platform_fee',
      platform: 'InDrive',
      netAmount: -50,
      date: '2026-11-16',
      driverId: 'kenny',
    },
  ];
  const periodRows = [
    { eventType: 'wallet_bonus', netAmount: 1000, date: '2026-11-22', driverId: 'kenny' },
    { eventType: 'wallet_credit', netAmount: 500, date: '2026-11-22', driverId: 'kenny' },
    {
      eventType: 'platform_fee',
      platform: 'InDrive',
      netAmount: -50,
      date: '2026-11-22',
      driverId: 'kenny',
    },
  ];

  const summaryFor = (startDate: string, endDate: string) =>
    buildIndriveWalletFleetFromLedger([{ id: 'kenny' }], lifetimeRows, startDate, endDate, {
      periodEntries: periodRows,
    });

  it('counts the Sunday 22 Nov bonus in 21–29 Nov (period bonuses + row column)', () => {
    const { drivers: rows, totals } = summaryFor('2026-11-21', '2026-11-29');
    expect(totals.periodBonuses).toBe(1000);
    expect(rows[0].periodBonuses).toBe(1000);
  });

  it('counts the Sunday 22 Nov top-up and InDrive fee in 21–29 Nov', () => {
    const { drivers: rows, totals } = summaryFor('2026-11-21', '2026-11-29');
    expect(totals.periodLoads).toBe(500);
    expect(rows[0].periodLoads).toBe(500);
    expect(totals.periodFees).toBe(50);
    expect(rows[0].periodFees).toBe(50);
  });

  it('drops all three in 23–29 Nov (the week starting 16 Nov is outside)', () => {
    const { drivers: rows, totals } = summaryFor('2026-11-23', '2026-11-29');
    expect(totals.periodBonuses).toBe(0);
    expect(totals.periodLoads).toBe(0);
    expect(totals.periodFees).toBe(0);
    expect(rows[0].periodBonuses).toBe(0);
    expect(rows[0].periodLoads).toBe(0);
    expect(rows[0].periodFees).toBe(0);
  });

  it('leaves lifetime numbers and Est. balance identical in both ranges', () => {
    const wide = summaryFor('2026-11-21', '2026-11-29');
    const narrow = summaryFor('2026-11-23', '2026-11-29');
    expect(wide.totals.periodBonuses).not.toBe(narrow.totals.periodBonuses);
    // 500 top-up + 1000 bonus − 50 fee
    for (const summary of [wide, narrow]) {
      expect(summary.drivers[0].lifetimeLoads).toBe(500);
      expect(summary.drivers[0].lifetimeBonuses).toBe(1000);
      expect(summary.drivers[0].lifetimeInDriveFees).toBe(50);
      expect(summary.drivers[0].estimatedBalance).toBe(1450);
    }
  });

  it('without day rows a Monday-dated week row is dropped (why the routes pass them)', () => {
    // Old behaviour: only week rows → the 16 Nov week cannot answer 21–29 Nov.
    const { totals } = buildIndriveWalletFleetFromLedger(
      [{ id: 'kenny' }],
      lifetimeRows,
      '2026-11-21',
      '2026-11-29',
    );
    expect(totals.periodBonuses).toBe(0);
    expect(totals.periodLoads).toBe(0);
    expect(totals.periodFees).toBe(0);
  });
});

/** Same composition the per-driver route (GET /ledger/driver-indrive-wallet) uses. */
describe('per-driver summary — period from day rows, lifetime from week rows', () => {
  const lifetimeVals = [
    { eventType: 'wallet_bonus', netAmount: 1000, date: '2026-11-16', driverId: 'kenny' },
    { eventType: 'wallet_credit', netAmount: 500, date: '2026-11-16', driverId: 'kenny' },
    {
      eventType: 'platform_fee',
      platform: 'InDrive',
      netAmount: -50,
      date: '2026-11-16',
      driverId: 'kenny',
    },
  ];
  const periodVals = [
    { eventType: 'wallet_bonus', netAmount: 1000, date: '2026-11-22', driverId: 'kenny' },
    { eventType: 'wallet_credit', netAmount: 500, date: '2026-11-22', driverId: 'kenny' },
    {
      eventType: 'platform_fee',
      platform: 'InDrive',
      netAmount: -50,
      date: '2026-11-22',
      driverId: 'kenny',
    },
  ];

  function driverSummary(startDate: string, endDate: string) {
    const periodLoads = computeIndriveWalletLoadsFromLedgerEntries(periodVals, startDate, endDate).periodLoads;
    const lifetimeLoads = computeIndriveWalletLoadsFromLedgerEntries(lifetimeVals, startDate, endDate).lifetimeLoads;
    const periodBonuses = computeIndriveWalletBonusesFromLedgerEntries(periodVals, startDate, endDate).periodBonuses;
    const lifetimeBonuses = computeIndriveWalletBonusesFromLedgerEntries(lifetimeVals, startDate, endDate).lifetimeBonuses;
    const periodFees = computeIndriveWalletFeesFromLedgerEntries(periodVals, startDate, endDate).periodFees;
    const lifetimeInDriveFees = computeIndriveWalletFeesFromLedgerEntries(
      lifetimeVals,
      startDate,
      endDate,
    ).lifetimeInDriveFees;
    return {
      periodLoads,
      periodBonuses,
      periodFees,
      lifetimeLoads,
      lifetimeBonuses,
      lifetimeInDriveFees,
      estimatedBalance: Number((lifetimeLoads + lifetimeBonuses - lifetimeInDriveFees).toFixed(2)),
    };
  }

  it('21–29 Nov includes the Sunday 22 Nov bonus, top-up and fee', () => {
    expect(driverSummary('2026-11-21', '2026-11-29')).toEqual({
      periodLoads: 500,
      periodBonuses: 1000,
      periodFees: 50,
      lifetimeLoads: 500,
      lifetimeBonuses: 1000,
      lifetimeInDriveFees: 50,
      estimatedBalance: 1450,
    });
  });

  it('23–29 Nov excludes them but keeps the same Est. balance', () => {
    const narrow = driverSummary('2026-11-23', '2026-11-29');
    expect(narrow.periodLoads).toBe(0);
    expect(narrow.periodBonuses).toBe(0);
    expect(narrow.periodFees).toBe(0);
    expect(narrow.estimatedBalance).toBe(1450);
  });
});
