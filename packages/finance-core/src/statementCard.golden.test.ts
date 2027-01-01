import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { assemblePlatformStatement, type StatementLedgerEvent, type StatementTripRollup } from './statementCard.ts';
import { classifyStatementControl, KNOWN_FARE_DRIFT_WEEKS } from './statementControl.ts';

/** Uber Fleet screenshots. The card must match these lines. */
const OCT_12: StatementTripRollup = {
  driverId: 'keron',
  platform: 'Uber',
  totalEarnings: 58271.37,
  fare: 52809.92,
  cancellation: 52.5,
  timeAtStop: 1889.06,
  priority: 1660.22,
  waitTime: 1159.67,
  tips: 700,
  otherFare: 0,
  tollRefundTrips: 2410,
  cashCollectedTrips: 24250.24,
  completedTrips: 45,
  distanceKm: 568.14,
};

const OCT_5: StatementTripRollup = {
  driverId: 'keron',
  platform: 'Uber',
  totalEarnings: 88725.50,
  fare: 83651.69,
  cancellation: 63,
  timeAtStop: 129.07,
  priority: 1964.47,
  waitTime: 2067.27,
  tips: 850,
  otherFare: 0,
  tollRefundTrips: 4650,
  cashCollectedTrips: 20654.92,
  completedTrips: 61,
  distanceKm: 924.97,
};

function doubledWeek(args: {
  cash: number;
  bank: number;
  tollStatement: number;
  tollTripsWrong?: number;
  extraFareRows?: number;
  fileHash: string;
  periodStart: string;
  periodEnd: string;
  depositDate: string;
  decoyAmount?: number;
  decoyDate?: string;
}): StatementLedgerEvent[] {
  const events: StatementLedgerEvent[] = [
    {
      eventType: 'payout_cash',
      netAmount: args.cash,
      driverId: 'keron',
      metadata: { platform: 'Uber' },
    },
    {
      eventType: 'fare_earning',
      netAmount: args.cash,
      driverId: 'keron',
      paymentMethod: 'Cash',
      metadata: { cashCollected: args.cash, tripId: 'should-not-add' },
    },
    {
      eventType: 'payout_bank',
      netAmount: args.bank,
      driverId: 'org-bank',
      date: args.periodStart,
      periodStart: args.periodStart,
      periodEnd: args.periodEnd,
      metadata: { bankRole: 'statement_net', recipient: 'org', sourceFileHash: args.fileHash },
      sourceFileHash: args.fileHash,
    },
    {
      eventType: 'payout_bank',
      netAmount: args.bank,
      driverId: '00000000-0000-0000-0000-000000000000',
      date: args.depositDate,
      metadata: {},
    },
  ];
  if (args.decoyAmount != null && args.decoyDate) {
    events.push({
      eventType: 'payout_bank',
      netAmount: args.decoyAmount,
      driverId: '00000000-0000-0000-0000-000000000000',
      date: args.decoyDate,
      metadata: {},
    });
  }
  events.push(
    {
      eventType: 'statement_line',
      netAmount: args.tollStatement,
      driverId: 'keron',
      metadata: { lineCode: 'REFUNDS_TOLL' },
    },
    {
      eventType: 'promotion',
      netAmount: 171.34,
      driverId: 'keron',
      metadata: { source: 'payments_driver' },
    },
  );
  for (let i = 0; i < (args.extraFareRows ?? 0); i++) {
    events.push({
      eventType: 'fare_earning',
      netAmount: 1,
      driverId: 'keron',
      metadata: {},
    });
  }
  return events;
}

describe('Uber statement golden weeks', () => {
  it('Oct 12–18 matches the Uber app, including single cash and a zero tie-out', () => {
    const card = assemblePlatformStatement({
      platform: 'Uber',
      periodStart: '2026-10-12',
      periodEnd: '2026-10-18',
      rollup: OCT_12,
      scope: 'fleet',
      events: doubledWeek({
        cash: 24250.24,
        bank: 36431.13,
        tollStatement: 2410,
        fileHash: 'e041e5abc',
        periodStart: '2026-10-12',
        periodEnd: '2026-10-18',
        depositDate: '2026-10-19',
        decoyAmount: 72720.58,
        decoyDate: '2026-10-12',
      }),
    });
    expect(card.totalEarnings).toBe(58271.37);
    expect(card.fare).toBe(52809.92);
    expect(card.cancellation).toBe(52.5);
    expect(card.timeAtStop).toBe(1889.06);
    expect(card.priority).toBe(1660.22);
    expect(card.waitTime).toBe(1159.67);
    expect(card.tips).toBe(700);
    expect(card.tollRefund).toBe(2410);
    expect(card.cashCollected).toBe(24250.24);
    expect(card.cashSource).toBe('payout_cash');
    expect(card.totalPayout).toBe(60681.37);
    expect(card.netEarnings).toBe(36431.13);
    expect(card.tieOutDifference).toBe(0);
    expect(card.ties).toBe(true);
    expect(card.tripCount).toBe(45);
    expect(card.promotions).toBe(0);
    expect(card.importFileHash).toBe('e041e5abc');
    expect(card.actualDeposit).toBe(36431.13);
    expect(card.actualDepositDate).toBe('2026-10-19');
    expect(card.tieState).toBe('ties');
  });

  it('Oct 5–11 uses the statement toll, not the inflated trip sum, and ignores the extra fare row', () => {
    const card = assemblePlatformStatement({
      platform: 'Uber',
      periodStart: '2026-10-05',
      periodEnd: '2026-10-11',
      rollup: { ...OCT_5, tollRefundTrips: 4720 },
      scope: 'fleet',
      events: doubledWeek({
        cash: 20654.92,
        bank: 72720.58,
        tollStatement: 4650,
        extraFareRows: 1,
        fileHash: 'oct5',
        periodStart: '2026-10-05',
        periodEnd: '2026-10-11',
        depositDate: '2026-10-12',
      }),
    });
    expect(card.totalEarnings).toBe(88725.50);
    expect(card.fare).toBe(83651.69);
    expect(card.cancellation).toBe(63);
    expect(card.timeAtStop).toBe(129.07);
    expect(card.priority).toBe(1964.47);
    expect(card.waitTime).toBe(2067.27);
    expect(card.tips).toBe(850);
    expect(card.tollRefund).toBe(4650);
    expect(card.tollRefundDifference).toBe(70);
    expect(card.cashCollected).toBe(20654.92);
    expect(card.netEarnings).toBe(72720.58);
    expect(card.ties).toBe(true);
    expect(card.tripCount).toBe(61);
    expect(card.payoutReconciliationGap).toBe(0);
  });

  it('does not add next week’s bank row to this week’s tie', () => {
    const events = doubledWeek({
      cash: 20654.92,
      bank: 72720.58,
      tollStatement: 4650,
      fileHash: 'oct5',
      periodStart: '2026-10-05',
      periodEnd: '2026-10-11',
      depositDate: '2026-10-12',
    });
    events.push({
      eventType: 'payout_bank',
      netAmount: 36431.13,
      driverId: 'org-bank',
      date: '2026-10-13',
      periodStart: '2026-10-12',
      periodEnd: '2026-10-18',
      metadata: { bankRole: 'statement_net', recipient: 'org' },
    });
    const card = assemblePlatformStatement({
      platform: 'Uber',
      periodStart: '2026-10-05',
      periodEnd: '2026-10-11',
      rollup: OCT_5,
      scope: 'fleet',
      events,
    });
    expect(card.netEarnings).toBe(72720.58);
    expect(card.tieState).toBe('ties');
    expect(card.tieOutDifference).toBe(0);
    expect(card.actualDeposit).toBe(72720.58);
    expect(card.actualDepositDate).toBe('2026-10-12');
  });

  it('uses the residual for UberX Priority until the column is parsed', () => {
    const card = assemblePlatformStatement({
      platform: 'Uber',
      periodStart: '2026-10-12',
      periodEnd: '2026-10-18',
      rollup: { ...OCT_12, priority: null },
      events: doubledWeek({
        cash: 24250.24,
        bank: 36431.13,
        tollStatement: 2410,
        fileHash: 'e041e5abc',
        periodStart: '2026-10-12',
        periodEnd: '2026-10-18',
        depositDate: '2026-10-19',
      }),
    });
    expect(card.prioritySource).toBe('residual');
    expect(card.priority).toBe(1660.22);
  });

  it('keeps the two weeks with a toll slice lost to an Uber correction as history, and still flags any other week', () => {
    for (const week of ['2026-11-16', '2026-12-07']) {
      expect(classifyStatementControl({ week, kind: 'toll', difference: 9.02 })).toBe('historical');
      expect(classifyStatementControl({ week, kind: 'fare', difference: 9.02 })).toBe('unexplained');
    }
    expect(classifyStatementControl({ week: '2026-12-14', kind: 'toll', difference: 9.02 })).toBe('unexplained');
  });

  it('driver settlements do not read the statement builder', () => {
    const src = readFileSync(new URL('./driverPeriodSettlement.ts', import.meta.url), 'utf8');
    expect(src.includes('buildOrgStatementSummaries')).toBe(false);
    expect(src.includes('statementEarningDelta')).toBe(false);
    expect(KNOWN_FARE_DRIFT_WEEKS).toContain('2026-10-12');
    expect(classifyStatementControl({
      week: '2026-10-12',
      kind: 'fare',
      difference: -52.5,
    })).toBe('historical');
    expect(classifyStatementControl({
      week: '2026-10-19',
      kind: 'fare',
      difference: 10,
    })).toBe('unexplained');
  });

  it('does not call a missing bank row a tie', () => {
    const card = assemblePlatformStatement({
      platform: 'Uber',
      periodStart: '2026-10-12',
      periodEnd: '2026-10-18',
      rollup: OCT_12,
      scope: 'fleet',
      events: [],
    });
    expect(card.tieState).toBe('not_checked');
    expect(card.ties).toBe(false);
    expect(card.tieOutDifference).toBeNull();
    expect(card.bankSource).toBe('computed');
  });

  it('keeps a driver payout when the trip id and the bank id are aliases', () => {
    const card = assemblePlatformStatement({
      platform: 'Uber',
      periodStart: '2026-10-12',
      periodEnd: '2026-10-18',
      scope: 'driver',
      driverIds: ['73e5b1dc-roam', '52ff47da-uber'],
      driverName: 'Keron',
      rollup: { ...OCT_12, driverId: '73e5b1dc-roam' },
      events: [
        {
          eventType: 'payout_cash',
          netAmount: 24250.24,
          driverId: '52ff47da-uber',
          metadata: { platform: 'Uber' },
        },
        {
          eventType: 'payout_bank',
          netAmount: 36431.13,
          driverId: '52ff47da-uber',
          metadata: { bankRole: 'driver_share' },
        },
      ],
    });
    expect(card.cashCollected).toBe(24250.24);
    expect(card.cashSource).toBe('payout_cash');
    expect(card.tieState).toBe('ties');
    expect(card.driverName).toBe('Keron');
  });

  it('ignores an organisation id that has no bank role', () => {
    const card = assemblePlatformStatement({
      platform: 'Uber',
      periodStart: '2026-10-12',
      periodEnd: '2026-10-18',
      rollup: OCT_12,
      scope: 'fleet',
      events: [{
        eventType: 'payout_bank',
        netAmount: 36431.13,
        driverId: '73dfc14d-3798-4a00-8d86-b2a3eb632f54',
        date: '2026-10-12',
        metadata: {},
      }],
    });
    expect(card.tieState).toBe('not_checked');
    expect(card.actualDeposit).toBeNull();
  });
});
