import { describe, expect, it } from 'vitest';
import { buildPnLFromCanonicalEvents, sumExpenseRowsFromEvents } from './businessFinancePnL';
import type { BusinessFinancePeriod } from './types';

const period: BusinessFinancePeriod = {
  preset: 'custom',
  startYmd: '2026-07-01',
  endYmd: '2026-07-07',
};

function tollCharge(overrides: Record<string, unknown> = {}) {
  return {
    id: overrides.id || 'ev1',
    eventType: 'toll_charge',
    date: '2026-07-02',
    driverId: 'd1',
    sourceType: 'toll_ledger',
    sourceId: 'toll-1',
    netAmount: 100,
    grossAmount: 100,
    direction: 'outflow',
    platform: 'Roam',
    ...overrides,
  };
}

function tollOffset(overrides: Record<string, unknown> = {}) {
  return {
    id: overrides.id || 'ev-offset',
    eventType: 'toll_charge_offset',
    date: '2026-07-02',
    driverId: 'd1',
    sourceType: 'toll_ledger',
    sourceId: 'toll-1',
    netAmount: 100,
    grossAmount: 100,
    direction: 'inflow',
    platform: 'Roam',
    ...overrides,
  };
}

describe('buildPnLFromCanonicalEvents — toll netting', () => {
  it('counts a plain toll_charge with no offset/refund in full', () => {
    const pnl = buildPnLFromCanonicalEvents([tollCharge()], period);
    const tolls = pnl.lines.find((l) => l.id === 'tolls')!;
    expect(tolls.amount).toBe(-100);
    expect(pnl.tollsRecoveredWashed).toBeUndefined();
  });

  it('nets a cash_wash offset to $0', () => {
    const events = [
      tollCharge({ sourceType: 'trip', sourceId: 'trip-1' }),
      tollOffset({ sourceType: 'trip', sourceId: 'trip-1', metadata: { reason: 'cash_wash' } }),
    ];
    const pnl = buildPnLFromCanonicalEvents(events, period);
    const tolls = pnl.lines.find((l) => l.id === 'tolls')!;
    expect(tolls.amount).toBe(-0);
    expect(pnl.tollsRecoveredWashed).toBe(100);
    expect(pnl.lines.find((l) => l.id === 'tolls_memo')).toBeUndefined();
    expect(pnl.tollBreakdown).toEqual({
      grossCharges: 100,
      alreadyCovered: 100,
      chargedToDrivers: 0,
      fleetLoss: 0,
    });
  });

  it('nets a matched plaza platform_reimbursed offset to $0', () => {
    const events = [
      tollCharge({ sourceType: 'transaction', sourceId: 'tag-1', netAmount: 370, grossAmount: 370 }),
      tollOffset({
        sourceType: 'transaction',
        sourceId: 'tag-1',
        netAmount: 370,
        grossAmount: 370,
        metadata: { reason: 'platform_reimbursed' },
      }),
    ];
    const pnl = buildPnLFromCanonicalEvents(events, period);
    expect(pnl.lines.find((l) => l.id === 'tolls')!.amount).toBe(-0);
    expect(pnl.tollBreakdown?.fleetLoss).toBe(0);
    expect(pnl.tollBreakdown?.alreadyCovered).toBe(370);
  });

  it('keeps a write-off plaza charge as fleet cost when there is no offset', () => {
    const pnl = buildPnLFromCanonicalEvents(
      [tollCharge({ sourceType: 'transaction', sourceId: 'wo-1', netAmount: 275, grossAmount: 275 })],
      period,
    );
    expect(pnl.lines.find((l) => l.id === 'tolls')!.amount).toBe(-275);
    expect(pnl.tollBreakdown?.fleetLoss).toBe(275);
  });

  it('nets a phantom offset to $0', () => {
    const events = [
      tollCharge({ sourceType: 'trip', sourceId: 'trip-2' }),
      tollOffset({ sourceType: 'trip', sourceId: 'trip-2', metadata: { reason: 'phantom' } }),
    ];
    const pnl = buildPnLFromCanonicalEvents(events, period);
    const tolls = pnl.lines.find((l) => l.id === 'tolls')!;
    expect(tolls.amount).toBe(-0);
  });

  it('counts an expense_logged toll exactly once when the original trip charge is offset', () => {
    const events = [
      // Original Uber-import trip-level toll_charge.
      tollCharge({ id: 'trip-ev', sourceType: 'trip', sourceId: 'trip-3', netAmount: 80, grossAmount: 80 }),
      // Offset neutralizing that original trip-level event.
      tollOffset({
        id: 'offset-ev',
        sourceType: 'trip',
        sourceId: 'trip-3',
        netAmount: 80,
        grossAmount: 80,
        metadata: { reason: 'superseded_by_expense_logged' },
      }),
      // The real cash toll_ledger row created by expense_logged — the sole survivor.
      tollCharge({ id: 'ledger-ev', sourceType: 'toll_ledger', sourceId: 'toll-9', netAmount: 80, grossAmount: 80 }),
    ];
    const pnl = buildPnLFromCanonicalEvents(events, period);
    const tolls = pnl.lines.find((l) => l.id === 'tolls')!;
    expect(tolls.amount).toBe(-80);
  });

  it('reinstates a previously offset charge (offset + later reinstatement nets back to full)', () => {
    const events = [
      tollCharge({ sourceType: 'trip', sourceId: 'trip-4', netAmount: 60, grossAmount: 60 }),
      tollOffset({ sourceType: 'trip', sourceId: 'trip-4', netAmount: 60, grossAmount: 60, direction: 'inflow' }),
      tollOffset({
        id: 'reinstate-ev',
        sourceType: 'trip',
        sourceId: 'trip-4',
        netAmount: 60,
        grossAmount: 60,
        direction: 'outflow',
      }),
    ];
    const pnl = buildPnLFromCanonicalEvents(events, period);
    const tolls = pnl.lines.find((l) => l.id === 'tolls')!;
    expect(tolls.amount).toBe(-60);
  });

  it('nets a real toll_refund against the gross charge', () => {
    const events = [
      tollCharge({ netAmount: 200, grossAmount: 200 }),
      {
        id: 'refund-ev',
        eventType: 'toll_refund',
        date: '2026-07-03',
        driverId: 'd1',
        sourceType: 'toll_ledger',
        sourceId: 'toll-1',
        netAmount: 50,
        grossAmount: 50,
        direction: 'inflow',
        platform: 'Roam',
      },
    ];
    const pnl = buildPnLFromCanonicalEvents(events, period);
    const tolls = pnl.lines.find((l) => l.id === 'tolls')!;
    expect(tolls.amount).toBe(-150);
  });

  it('floors negative netting at $0 and surfaces a coverage note', () => {
    const events = [
      tollCharge({ netAmount: 50, grossAmount: 50 }),
      tollOffset({ netAmount: 999, grossAmount: 999, direction: 'inflow' }),
    ];
    const pnl = buildPnLFromCanonicalEvents(events, period);
    const tolls = pnl.lines.find((l) => l.id === 'tolls')!;
    expect(tolls.amount).toBe(-0);
    expect(pnl.coverageNote).toMatch(/floored at \$0/);
  });

  it('never counts toll_charged_to_driver / toll_charge_reversed as Tolls (regression lock)', () => {
    const events = [
      tollCharge({ netAmount: 40, grossAmount: 40 }),
      {
        id: 'driver-charge',
        eventType: 'toll_charged_to_driver',
        date: '2026-07-02',
        driverId: 'd1',
        sourceType: 'toll_resolution',
        sourceId: 'toll-1',
        netAmount: -40,
        grossAmount: 40,
        direction: 'outflow',
        platform: 'Roam',
      },
      {
        id: 'driver-reversal',
        eventType: 'toll_charge_reversed',
        date: '2026-07-02',
        driverId: 'd1',
        sourceType: 'toll_resolution',
        sourceId: 'toll-1',
        netAmount: 40,
        grossAmount: 40,
        direction: 'inflow',
        platform: 'Roam',
      },
    ];
    const pnl = buildPnLFromCanonicalEvents(events, period);
    const tolls = pnl.lines.find((l) => l.id === 'tolls')!;
    expect(tolls.amount).toBe(-40);
    expect(pnl.tollBreakdown?.chargedToDrivers).toBe(0);
    expect(pnl.tollBreakdown?.fleetLoss).toBe(40);
  });

  it('shows Charge Driver amounts on the Tolls accordion breakdown only', () => {
    const events = [
      tollCharge({ netAmount: 100, grossAmount: 100 }),
      {
        id: 'driver-charge',
        eventType: 'toll_charged_to_driver',
        date: '2026-07-02',
        driverId: 'd1',
        sourceType: 'toll_resolution',
        sourceId: 'toll-1',
        netAmount: 60,
        grossAmount: 60,
        direction: 'outflow',
        platform: 'Roam',
      },
    ];
    const pnl = buildPnLFromCanonicalEvents(events, period);
    expect(pnl.lines.find((l) => l.id === 'tolls')!.amount).toBe(-100);
    expect(pnl.tollBreakdown).toEqual({
      grossCharges: 100,
      alreadyCovered: 0,
      chargedToDrivers: 60,
      fleetLoss: 100,
    });
  });

  it('flags unmatched Uber trip tolls as reimbursement coverage', () => {
    const events = [tollCharge({ sourceType: 'trip', sourceId: 'trip-5', netAmount: 30, grossAmount: 30 })];
    const pnl = buildPnLFromCanonicalEvents(events, period);
    expect(pnl.lines.find((l) => l.id === 'tolls')!.amount).toBe(-0);
    expect(pnl.coverageNote).toMatch(/counted as reimbursement/);
  });

  it('nets explicit toll_reimbursement against plaza even without sourceType', () => {
    const events = [
      tollCharge({ sourceType: 'toll_ledger', sourceId: 'plaza-1', netAmount: 370, grossAmount: 370 }),
      {
        ...tollCharge({ id: 'reimb', sourceId: 'trip-9', netAmount: 380, grossAmount: 380 }),
        eventType: 'toll_reimbursement',
        sourceType: undefined,
      },
    ];
    const agg = sumExpenseRowsFromEvents(events, period);
    const reimbRow = agg.rows.find((r) => r.id === 'reimb');
    expect(reimbRow?.amount).toBe(-380);
    expect(agg.tollEventCount).toBe(2);
    expect(agg.tolls).toBe(0);
  });
});

describe('sumExpenseRowsFromEvents — Toll rows tie out to the P&L summary', () => {
  it('sums Toll category rows to the same total as buildPnLFromCanonicalEvents', () => {
    const events = [
      tollCharge({ id: 'a', sourceType: 'trip', sourceId: 'trip-6', netAmount: 120, grossAmount: 120 }),
      tollOffset({ id: 'b', sourceType: 'trip', sourceId: 'trip-6', netAmount: 120, grossAmount: 120, direction: 'inflow' }),
      tollCharge({ id: 'c', sourceType: 'toll_ledger', sourceId: 'toll-2', netAmount: 45, grossAmount: 45 }),
    ];
    const pnl = buildPnLFromCanonicalEvents(events, period);
    const agg = sumExpenseRowsFromEvents(events, period);
    const tollRowsTotal = agg.rows.filter((r) => r.category === 'Toll').reduce((s, r) => s + r.amount, 0);

    const summaryTolls = -(pnl.lines.find((l) => l.id === 'tolls')!.amount ?? 0);
    expect(Math.round(tollRowsTotal * 100) / 100).toBe(Math.round(summaryTolls * 100) / 100);
    expect(agg.tolls).toBe(summaryTolls);
  });

  it('renders toll_refund and toll_charge_offset (inflow) rows as negative-amount credits', () => {
    const events = [
      tollCharge({ netAmount: 100, grossAmount: 100 }),
      tollOffset({ id: 'offset-row', netAmount: 100, grossAmount: 100, direction: 'inflow' }),
    ];
    const agg = sumExpenseRowsFromEvents(events, period);
    const offsetRow = agg.rows.find((r) => r.id === 'offset-row')!;
    expect(offsetRow.amount).toBe(-100);
    expect(agg.tolls).toBe(0);
  });
});

function fuelExpense(overrides: Record<string, unknown> = {}) {
  return {
    id: overrides.id || 'fe1',
    eventType: 'fuel_expense',
    date: '2026-07-02',
    driverId: 'd1',
    sourceType: 'transaction',
    sourceId: 'entry-1',
    netAmount: 1000,
    grossAmount: 1000,
    direction: 'outflow',
    platform: 'Roam',
    ...overrides,
  };
}

function fuelOffset(overrides: Record<string, unknown> = {}) {
  return {
    id: overrides.id || 'fe-offset',
    eventType: 'fuel_charge_offset',
    date: '2026-07-02',
    driverId: 'd1',
    sourceType: 'transaction',
    sourceId: 'entry-1',
    netAmount: 300,
    grossAmount: 300,
    direction: 'inflow',
    platform: 'Roam',
    ...overrides,
  };
}

describe('buildPnLFromCanonicalEvents — fuel netting', () => {
  it('counts plain fuel_expense in full before Finalize offsets', () => {
    const pnl = buildPnLFromCanonicalEvents([fuelExpense()], period);
    expect(pnl.lines.find((l) => l.id === 'fuel')!.amount).toBe(-1000);
    expect(pnl.fuelRecoveredWashed).toBeUndefined();
  });

  it('nets driver-share offset off the Fuel line', () => {
    const events = [fuelExpense(), fuelOffset()];
    const pnl = buildPnLFromCanonicalEvents(events, period);
    expect(pnl.lines.find((l) => l.id === 'fuel')!.amount).toBe(-700);
    expect(pnl.fuelRecoveredWashed).toBe(300);
    expect(pnl.fuelBreakdown).toEqual({
      grossSpend: 1000,
      gasCardSpend: 0,
      driverCashSpend: 0,
      companyCashSpend: 0,
      alreadyCovered: 300,
      reimbursedToDrivers: 0,
      fleetLoss: 700,
    });
  });

  it('puts Company paid (petty cash / owner) on its own line, not driver cash', () => {
    const pnl = buildPnLFromCanonicalEvents(
      [
        fuelExpense({ id: 'fe-petty', paymentSource: 'Petty_Cash', netAmount: 2000, grossAmount: 2000 }),
        fuelExpense({ id: 'fe-cash', paymentSource: 'Personal', netAmount: 500, grossAmount: 500 }),
      ],
      period,
    );
    expect(pnl.fuelBreakdown?.companyCashSpend).toBe(2000);
    expect(pnl.fuelBreakdown?.driverCashSpend).toBe(500);
  });

  it('fully offset fuel nets to $0 but keeps event count for fallback', () => {
    const events = [fuelExpense(), fuelOffset({ netAmount: 1000, grossAmount: 1000 })];
    const pnl = buildPnLFromCanonicalEvents(events, period);
    expect(pnl.lines.find((l) => l.id === 'fuel')!.amount).toBe(-0);
    const agg = sumExpenseRowsFromEvents(events, period);
    expect(agg.fuelEventCount).toBeGreaterThan(0);
    expect(agg.fuel).toBe(0);
  });

  it('shows fuel_reimbursement in breakdown but does not net it into fleet loss', () => {
    const events = [
      fuelExpense(),
      {
        id: 'reimb',
        eventType: 'fuel_reimbursement',
        date: '2026-07-02',
        netAmount: 200,
        direction: 'inflow',
        platform: 'Roam',
      },
    ];
    const pnl = buildPnLFromCanonicalEvents(events, period);
    expect(pnl.lines.find((l) => l.id === 'fuel')!.amount).toBe(-1000);
    expect(pnl.fuelBreakdown?.reimbursedToDrivers).toBe(200);
  });

  it('splits fleet card vs driver cash at pump when paymentSource is stamped', () => {
    const events = [
      fuelExpense({
        id: 'card-fill',
        netAmount: 800,
        grossAmount: 800,
        metadata: { paymentSource: 'Gas_Card' },
      }),
      fuelExpense({
        id: 'cash-fill',
        sourceId: 'entry-2',
        netAmount: 200,
        grossAmount: 200,
        metadata: { paymentSource: 'RideShare_Cash' },
      }),
    ];
    const pnl = buildPnLFromCanonicalEvents(events, period);
    expect(pnl.fuelBreakdown?.gasCardSpend).toBe(800);
    expect(pnl.fuelBreakdown?.driverCashSpend).toBe(200);
    expect(pnl.fuelBreakdown?.grossSpend).toBe(1000);
    expect(pnl.lines.find((l) => l.id === 'fuel')!.amount).toBe(-1000);
  });
});

describe('buildPnLFromCanonicalEvents — platform fee recognition', () => {
  const period = { preset: 'custom' as const, startYmd: '2026-02-01', endYmd: '2026-02-28' };

  it('InDrive fare gap → fees and pre-commission gross; net trip = net fare', () => {
    const pnl = buildPnLFromCanonicalEvents(
      [
        {
          eventType: 'fare_earning',
          platform: 'InDrive',
          date: '2026-02-10',
          grossAmount: 100,
          netAmount: 80,
        },
      ],
      period,
    );
    expect(pnl.lines.find((l) => l.id === 'gross')!.amount).toBe(100);
    expect(pnl.lines.find((l) => l.id === 'platform_fees')!.amount).toBe(-20);
    expect(pnl.lines.find((l) => l.id === 'net_trip')!.amount).toBe(80);
    expect(pnl.platformSplit.find((r) => r.platform === 'InDrive')).toEqual({
      platform: 'InDrive',
      gross: 100,
      fees: 20,
      net: 80,
    });
    expect(pnl.lines.find((l) => l.id === 'wallet_loads')).toBeUndefined();
  });

  it('explicit platform_fee wins over fare gap (no double count)', () => {
    const pnl = buildPnLFromCanonicalEvents(
      [
        {
          eventType: 'fare_earning',
          platform: 'InDrive',
          date: '2026-02-10',
          grossAmount: 100,
          netAmount: 80,
        },
        {
          eventType: 'platform_fee',
          platform: 'InDrive',
          date: '2026-02-10',
          netAmount: -15,
        },
      ],
      period,
    );
    expect(pnl.lines.find((l) => l.id === 'platform_fees')!.amount).toBe(-15);
    expect(pnl.lines.find((l) => l.id === 'gross')!.amount).toBe(100);
    expect(pnl.lines.find((l) => l.id === 'net_trip')!.amount).toBe(85);
  });

  it('Uber gross=net → fees 0', () => {
    const pnl = buildPnLFromCanonicalEvents(
      [
        {
          eventType: 'fare_earning',
          platform: 'Uber',
          date: '2026-02-10',
          grossAmount: 50,
          netAmount: 50,
        },
      ],
      period,
    );
    expect(pnl.lines.find((l) => l.id === 'gross')!.amount).toBe(50);
    expect(pnl.lines.find((l) => l.id === 'platform_fees')!.amount).toBe(-0);
  });
});

describe('buildPnLFromCanonicalEvents — business overhead', () => {
  const overhead = [
    {
      id: 'fixed-1',
      eventType: 'fixed_expense',
      date: '2026-07-02',
      netAmount: 500,
      direction: 'outflow',
      category: 'Insurance',
      sourceType: 'financial_event',
      sourceId: 'cfg-1',
    },
    {
      id: 'maintenance-1',
      eventType: 'maintenance',
      date: '2026-07-03',
      netAmount: 200,
      direction: 'outflow',
      category: 'Maintenance',
      sourceType: 'transaction',
      sourceId: 'tx-1',
    },
    {
      id: 'office-1',
      eventType: 'operating_expense',
      date: '2026-07-04',
      netAmount: 100,
      direction: 'outflow',
      category: 'Office Expenses',
      sourceType: 'transaction',
      sourceId: 'tx-2',
    },
    {
      id: 'income-1',
      eventType: 'other_income',
      date: '2026-07-05',
      netAmount: 50,
      direction: 'inflow',
      category: 'Other Income',
      sourceType: 'transaction',
      sourceId: 'tx-3',
    },
  ];

  it('includes fixed, maintenance and generic expenses in operating profit', () => {
    const pnl = buildPnLFromCanonicalEvents(overhead, period);
    expect(pnl.lines.find((l) => l.id === 'fixed_overhead')?.amount).toBe(-500);
    expect(pnl.lines.find((l) => l.id === 'maintenance')?.amount).toBe(-200);
    expect(pnl.lines.find((l) => l.id === 'operating_expenses')?.amount).toBe(-100);
    expect(pnl.lines.find((l) => l.id === 'other_income')?.amount).toBe(50);
    expect(pnl.lines.find((l) => l.id === 'operating_profit')?.amount).toBe(-750);
  });

  it('exposes overhead rows and category control totals', () => {
    const agg = sumExpenseRowsFromEvents(overhead, period);
    expect(agg.fixed).toBe(500);
    expect(agg.maintenance).toBe(200);
    expect(agg.operating).toBe(100);
    expect(agg.byCategory).toMatchObject({
      Insurance: 500,
      Maintenance: 200,
      'Office Expenses': 100,
    });
    expect(agg.rows).toHaveLength(3);
  });
});

describe('P&L golden month — payout_cash is not an expense', () => {
  const month: BusinessFinancePeriod = {
    preset: 'this_month',
    startYmd: '2026-07-01',
    endYmd: '2026-07-31',
  };

  it('foots accrual profit without treating passenger cash as a payout', () => {
    const events = [
      {
        eventType: 'fare_earning',
        date: '2026-07-02',
        netAmount: 100000,
        grossAmount: 100000,
        platform: 'Uber',
        direction: 'inflow',
      },
      {
        eventType: 'platform_fee',
        date: '2026-07-02',
        netAmount: 5000,
        platform: 'Uber',
        direction: 'outflow',
      },
      {
        eventType: 'payout_cash',
        date: '2026-07-02',
        netAmount: 30000,
        platform: 'Uber',
        direction: 'inflow',
      },
      {
        eventType: 'driver_payout',
        date: '2026-07-03',
        netAmount: 1000,
        direction: 'outflow',
      },
    ];
    const pnl = buildPnLFromCanonicalEvents(events, month, {
      driverCommission: 25000,
      cashWriteOffs: 100,
      basis: 'accrual',
    });
    expect(pnl.lines.find((l) => l.id === 'driver_payouts')?.kind).toBe('memo');
    expect(pnl.lines.find((l) => l.id === 'driver_payouts')?.amount).toBe(-1000);
    expect(pnl.lines.find((l) => l.id === 'driver_commission')?.amount).toBe(-25000);
  });
});

describe('P&L — InDrive bonus credits', () => {
  const week: BusinessFinancePeriod = {
    preset: 'custom',
    startYmd: '2026-11-23',
    endYmd: '2026-11-29',
  };

  const bonus = {
    eventType: 'wallet_bonus',
    date: '2026-11-24',
    netAmount: 1000,
    grossAmount: 1000,
    direction: 'inflow',
    platform: 'InDrive',
    sourceType: 'transaction',
    sourceId: 'tx-1',
  };

  it('shows the period sum on its own income line', () => {
    const pnl = buildPnLFromCanonicalEvents([bonus], week);
    const line = pnl.lines.find((l) => l.id === 'indrive_bonus_credits');
    expect(line?.label).toBe('InDrive bonus credits');
    expect(line?.amount).toBe(1000);
  });

  it('is not fleet income: operating profit ignores it', () => {
    const pnl = buildPnLFromCanonicalEvents([bonus], week);
    expect(pnl.lines.find((l) => l.id === 'operating_profit')?.amount).toBe(0);
  });

  it('does not count a wallet_credit load as a bonus', () => {
    const pnl = buildPnLFromCanonicalEvents(
      [{ ...bonus, eventType: 'wallet_credit', netAmount: 5000, grossAmount: 5000 }],
      week,
    );
    expect(pnl.lines.find((l) => l.id === 'indrive_bonus_credits')?.amount).toBe(0);
  });

  it('excludes bonuses outside the period', () => {
    const pnl = buildPnLFromCanonicalEvents(
      [{ ...bonus, date: '2026-11-02' }],
      week,
    );
    expect(pnl.lines.find((l) => l.id === 'indrive_bonus_credits')?.amount).toBe(0);
  });
});
