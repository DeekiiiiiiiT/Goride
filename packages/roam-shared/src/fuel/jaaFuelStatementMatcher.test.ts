import { describe, it, expect } from 'vitest';
import {
  matchJaaStatementToDriverLogs,
  applyFuelMatchLinks,
  isJaaStatementLedgerRow,
  collectJaaStatementReceiptNumbers,
  buildJaaMatchUpdates,
  hydrateStatementsFromCards,
  type FuelEntryLike,
} from './jaaFuelStatementMatcher';

function entry(partial: Partial<FuelEntryLike>): FuelEntryLike {
  return {
    id: partial.id || crypto.randomUUID(),
    date: partial.date || '2025-03-27',
    amount: partial.amount ?? 5642.57,
    liters: partial.liters ?? 36.2,
    pricePerLiter: partial.pricePerLiter,
    location: partial.location,
    vehicleId: partial.vehicleId,
    cardId: partial.cardId,
    type: partial.type || 'Card_Transaction',
    entryMode: partial.entryMode || 'Floating',
    paymentSource: partial.paymentSource || 'Gas_Card',
    entrySource: partial.entrySource,
    metadata: partial.metadata,
    odometer: partial.odometer ?? null,
    time: partial.time,
  };
}

describe('isJaaStatementLedgerRow', () => {
  it('detects jaa_raw import source', () => {
    expect(
      isJaaStatementLedgerRow(entry({ metadata: { importSource: 'jaa_raw' }, entrySource: 'fuel-card' })),
    ).toBe(true);
  });

  it('does not flag driver portal logs', () => {
    expect(
      isJaaStatementLedgerRow(
        entry({ entrySource: 'driver-portal', paymentSource: 'Gas_Card', metadata: {} }),
      ),
    ).toBe(false);
  });
});

describe('collectJaaStatementReceiptNumbers', () => {
  it('includes statement receipts and ignores matched driver logs', () => {
    const statement = entry({
      entrySource: 'fuel-card',
      metadata: { importSource: 'jaa_raw', jaaReceiptNumber: 'ZZ0028966858' },
    });
    const driverMatched = entry({
      entrySource: 'driver-portal',
      paymentSource: 'Gas_Card',
      metadata: {
        jaaReceiptNumber: 'ZZ0028966858',
        jaaMatchedStatementId: 'old-stmt',
        source: 'Fuel Log',
      },
    });
    const otherStatement = entry({
      entrySource: 'fuel-card',
      metadata: { importSource: 'jaa_raw', jaaReceiptNumber: 'ZZOTHER' },
    });

    const set = collectJaaStatementReceiptNumbers([statement, driverMatched, otherStatement]);
    expect(set.has('ZZ0028966858')).toBe(true);
    expect(set.has('ZZOTHER')).toBe(true);
    expect(set.size).toBe(2);
  });

  it('returns empty when only driver logs carry receipts', () => {
    const driverOnly = entry({
      entrySource: 'driver-portal',
      metadata: { jaaReceiptNumber: 'ZZ0028966858' },
    });
    expect(collectJaaStatementReceiptNumbers([driverOnly]).size).toBe(0);
  });
});

describe('matchJaaStatementToDriverLogs', () => {
  it('matches statement to driver log on card+vehicle+date', () => {
    const statement = entry({
      id: 'stmt-1',
      entrySource: 'fuel-card',
      vehicleId: 'veh-a',
      cardId: 'card-1',
      metadata: { importSource: 'jaa_statement_details', jaaReceiptNumber: 'ZZ1' },
    });
    const driver = entry({
      id: 'drv-1',
      entrySource: 'driver-portal',
      paymentSource: 'Gas_Card',
      vehicleId: 'veh-a',
      cardId: 'card-1',
      pricePerLiter: 155.88,
    });
    const pairs = matchJaaStatementToDriverLogs([statement], [driver]);
    const matched = pairs.filter((p) => p.status === 'matched');
    expect(matched.length).toBe(1);
    expect(matched[0].driverEntry?.id).toBe('drv-1');

    const linked = applyFuelMatchLinks(matched[0]);
    expect(linked.driver?.metadata?.jaaMatchedStatementId).toBe('stmt-1');
    expect(linked.statement?.metadata?.jaaMatchedDriverEntryId).toBe('drv-1');
  });

  it('never matches fee or declined rows', () => {
    const fee = entry({
      id: 'fee-1',
      cardId: 'card-1',
      metadata: { importSource: 'jaa_raw', jaaRowKind: 'fee' },
      entrySource: 'fuel-card',
    });
    const driver = entry({
      id: 'drv-1',
      cardId: 'card-1',
      entrySource: 'driver-portal',
      paymentSource: 'Gas_Card',
    });
    const pairs = matchJaaStatementToDriverLogs([fee], [driver]);
    expect(pairs.filter((p) => p.status === 'matched')).toHaveLength(0);
  });

  it('skips ambiguous close scores', () => {
    const statement = entry({
      id: 'stmt-1',
      cardId: 'card-1',
      vehicleId: 'veh-a',
      date: '2025-03-27',
      entrySource: 'fuel-card',
      metadata: { importSource: 'jaa_raw', jaaRowKind: 'approved_fuel' },
    });
    const d1 = entry({
      id: 'drv-1',
      cardId: 'card-1',
      vehicleId: 'veh-a',
      date: '2025-03-27',
      entrySource: 'driver-portal',
      paymentSource: 'Gas_Card',
    });
    const d2 = entry({
      id: 'drv-2',
      cardId: 'card-1',
      vehicleId: 'veh-a',
      date: '2025-03-27',
      entrySource: 'driver-portal',
      paymentSource: 'Gas_Card',
    });
    const pairs = matchJaaStatementToDriverLogs([statement], [d1, d2]);
    expect(pairs.some((p) => p.status === 'ambiguous')).toBe(true);
    expect(buildJaaMatchUpdates([statement], [d1, d2, statement]).updates).toHaveLength(0);
  });

  it('prefer driver station and clears awaitingCardStatement on enrich', () => {
    const statement = entry({
      id: 'stmt-1',
      amount: 100,
      liters: 10,
      location: 'JAA SUPER LUBE',
      cardId: 'card-1',
      vehicleId: 'veh-a',
      entrySource: 'fuel-card',
      metadata: {
        importSource: 'jaa_raw',
        jaaRowKind: 'approved_fuel',
        jaaReceiptNumber: 'R1',
      },
    });
    const driver = entry({
      id: 'drv-1',
      amount: 0,
      liters: null,
      location: 'Roam Verified Station',
      cardId: 'card-1',
      vehicleId: 'veh-a',
      entrySource: 'driver-portal',
      paymentSource: 'Gas_Card',
      entryMode: 'Anchor',
      metadata: { awaitingCardStatement: true },
    });
    const linked = applyFuelMatchLinks({
      status: 'matched',
      statementEntry: statement,
      driverEntry: driver,
      score: 90,
    });
    expect(linked.driver?.location).toBe('Roam Verified Station');
    expect(linked.driver?.amount).toBe(100);
    expect(linked.driver?.liters).toBe(10);
    expect(linked.driver?.metadata?.awaitingCardStatement).toBe(false);
    expect(linked.driver?.metadata?.countsInFuelSpend).toBe(true);
    expect(linked.driver?.metadata?.jaaReceiptNumber).toBe('R1');
  });

  it('matches legacy pump log via card assigned vehicle when driver has no cardId', () => {
    const statement = entry({
      id: 'stmt-1',
      amount: 4500,
      liters: 19.57,
      cardId: 'card-1',
      date: '2026-08-05',
      time: '20:24:00',
      entrySource: 'fuel-card',
      metadata: { importSource: 'jaa_raw', jaaRowKind: 'approved_fuel', jaaReceiptNumber: 'R1' },
    });
    const driver = entry({
      id: 'drv-1',
      amount: 4500,
      liters: 19.56,
      cardId: undefined,
      vehicleId: '5138KT',
      date: '2026-08-05T20:25:00',
      entrySource: 'driver-portal',
      paymentSource: 'Gas_Card',
      location: 'Jampet Service Station',
    });
    const cards = [{ id: 'card-1', assignedVehicleId: '5138KT' }];
    const { updates, summary } = buildJaaMatchUpdates([statement], [driver, statement], cards);
    expect(summary.matched).toBe(1);
    expect(updates.some((u) => u.id === 'drv-1' && u.metadata?.jaaMatchedStatementId === 'stmt-1')).toBe(
      true,
    );
    expect(updates.some((u) => u.id === 'stmt-1' && u.metadata?.jaaMatchedDriverEntryId === 'drv-1')).toBe(
      true,
    );
  });

  it('does not treat statement/declined rows as driver logs (5138KT Aug 11–14)', () => {
    const cardId = '0e012bd9-dffd-4638-82ea-41a2df2f0aad';
    const vehicleId = '5138KT';
    const stmt = (id: string, date: string, time: string, kind: string, amount: number, liters: number | null) =>
      entry({
        id,
        date,
        time,
        amount,
        liters,
        cardId,
        vehicleId,
        entrySource: 'fuel-card',
        paymentSource: 'Gas_Card',
        metadata: { importSource: 'jaa_raw', jaaRowKind: kind },
      });
    const admin = (id: string, date: string, time: string) =>
      entry({
        id,
        date,
        time,
        amount: 0,
        liters: null,
        cardId,
        vehicleId,
        type: 'Manual_Entry',
        entryMode: 'Anchor',
        entrySource: 'admin-manual',
        paymentSource: 'Gas_Card',
        metadata: { awaitingCardStatement: true },
      });

    const statements = [
      stmt('s-14', '2026-08-14', '17:29:49', 'approved_fuel', 2950, 12.89),
      stmt('s-13', '2026-08-13', '17:36:36', 'approved_fuel', 5036.14, 25.22),
      stmt('s-11', '2026-08-11', '10:08:32', 'approved_fuel', 6045, 26.31),
      stmt('d-1105', '2026-08-11', '10:05:48', 'declined', 6045, null),
      stmt('d-1104', '2026-08-11', '10:04:04', 'declined', 6045, null),
    ];
    const logs = [
      admin('a-14', '2026-08-14', '17:29:00'),
      admin('a-13', '2026-08-13', '17:37:00'),
      admin('a-11', '2026-08-11', '10:10:00'),
    ];

    const { updates, summary } = buildJaaMatchUpdates(statements, [...statements, ...logs]);
    expect(summary.ambiguous).toBe(0);
    expect(summary.matched).toBe(3);
    expect(updates.find((u) => u.id === 'a-14')?.amount).toBe(2950);
    expect(updates.find((u) => u.id === 'a-13')?.liters).toBe(25.22);
    expect(updates.find((u) => u.id === 'a-11')?.amount).toBe(6045);
    expect(updates.find((u) => u.id === 'a-14')?.metadata?.awaitingCardStatement).toBe(false);
  });

  // F7: card + loose time without vehicle must not auto-match
  it('rejects card-only match beyond 2h without vehicle agreement', () => {
    const statements = [
      entry({
        id: 'stmt-far',
        date: '2026-09-16T20:00:00',
        cardId: 'card-1',
        vehicleId: 'v-a',
        amount: 4000,
        liters: 17,
        entrySource: 'fuel-card',
        metadata: { importSource: 'jaa_raw', jaaRowKind: 'approved_fuel' },
      }),
    ];
    const logs = [
      entry({
        id: 'log-far',
        date: '2026-09-15T10:00:00', // ~34h earlier
        cardId: 'card-1',
        vehicleId: 'v-b',
        amount: 0,
        entrySource: 'driver-portal',
        paymentSource: 'Gas_Card',
        entryMode: 'Anchor',
        metadata: { awaitingCardStatement: true },
      }),
    ];
    const pairs = matchJaaStatementToDriverLogs(statements, logs);
    expect(pairs[0]?.status).toBe('unmatched_statement');
  });
});

describe('applyFuelMatchLinks split volume owner', () => {
  it('keeps liters at 0 and stamps recon when card is non-volume owner', () => {
    const statement = entry({
      id: 'stmt-split',
      amount: 3500,
      liters: 20,
      entrySource: 'fuel-card',
      metadata: { importSource: 'jaa_raw' },
    });
    const driver = entry({
      id: 'drv-split',
      amount: 0,
      liters: 0,
      entrySource: 'driver-portal',
      paymentSource: 'Gas_Card',
      entryMode: 'Anchor',
      metadata: {
        awaitingCardStatement: true,
        fillGroupId: 'fg-1',
        splitRole: 'card',
        splitPumpTotal: 5000,
        splitExpectedCardAmount: 3500,
        splitVolumeOwner: false,
        countsInFuelSpend: false,
        countsInFuelVolume: false,
      },
    });
    const linked = applyFuelMatchLinks({
      status: 'matched',
      statementEntry: statement,
      driverEntry: driver,
      score: 90,
      notes: 'test',
    });
    expect(linked.driver?.amount).toBe(3500);
    expect(linked.driver?.liters).toBe(0);
    expect(linked.driver?.metadata?.countsInFuelVolume).toBe(false);
    expect(linked.driver?.metadata?.countsInFuelSpend).toBe(true);
    expect(linked.driver?.metadata?.splitStatementLiters).toBe(20);
    expect(linked.driver?.metadata?.splitReconciled).toBe(true);
    expect(linked.driver?.metadata?.splitVariance).toBe(false);
    expect(linked.driver?.metadata?.splitDerivedCashAmount).toBe(1500);
    expect(linked.driver?.metadata?.awaitingCashStatement).toBe(false);
  });

  it('flags pump price outlier when splitPumpLiters imply high $/L vs retail', () => {
    const statement = entry({
      id: 'stmt-out',
      amount: 3000,
      liters: 15,
      entrySource: 'fuel-card',
      metadata: { importSource: 'jaa_raw', retailEstimateJmd: 200 },
    });
    const driver = entry({
      id: 'drv-out',
      amount: 0,
      liters: 0,
      entrySource: 'driver-portal',
      paymentSource: 'Gas_Card',
      metadata: {
        fillGroupId: 'fg-out',
        splitRole: 'card',
        splitPumpTotal: 10000,
        splitPumpLiters: 30,
        splitVolumeOwner: false,
        retailEstimateJmd: 200,
      },
    });
    const linked = applyFuelMatchLinks({
      status: 'matched',
      statementEntry: statement,
      driverEntry: driver,
      score: 90,
      notes: 'test',
    });
    // 10000/30 ≈ 333 vs 200 → outlier; must NOT use statement 15 L
    expect(linked.driver?.metadata?.splitPumpPriceOutlier).toBe(true);
    expect(linked.driver?.metadata?.splitPumpImpliedPerLiter).toBe(333.33);
  });

  it('does not flag price outlier when full pump liters match retail band', () => {
    const statement = entry({
      id: 'stmt-ok',
      amount: 6000,
      liters: 30,
      entrySource: 'fuel-card',
      metadata: { importSource: 'jaa_raw' },
    });
    const driver = entry({
      id: 'drv-ok',
      amount: 0,
      liters: 0,
      entrySource: 'driver-portal',
      paymentSource: 'Gas_Card',
      metadata: {
        fillGroupId: 'fg-ok',
        splitRole: 'card',
        splitPumpTotal: 10000,
        splitPumpLiters: 50,
        splitVolumeOwner: false,
        retailEstimateJmd: 200,
      },
    });
    const linked = applyFuelMatchLinks({
      status: 'matched',
      statementEntry: statement,
      driverEntry: driver,
      score: 90,
      notes: 'test',
    });
    expect(linked.driver?.metadata?.splitPumpPriceOutlier).toBe(false);
    expect(linked.driver?.metadata?.splitPumpImpliedPerLiter).toBe(200);
  });

  it('skips price outlier when splitPumpLiters missing (legacy fail-safe)', () => {
    const statement = entry({
      id: 'stmt-leg',
      amount: 3500,
      liters: 20,
      entrySource: 'fuel-card',
      metadata: { importSource: 'jaa_raw', retailEstimateJmd: 200 },
    });
    const driver = entry({
      id: 'drv-leg',
      amount: 0,
      liters: 0,
      entrySource: 'driver-portal',
      paymentSource: 'Gas_Card',
      metadata: {
        fillGroupId: 'fg-leg',
        splitRole: 'card',
        splitPumpTotal: 10000,
        splitVolumeOwner: false,
        retailEstimateJmd: 200,
      },
    });
    const linked = applyFuelMatchLinks({
      status: 'matched',
      statementEntry: statement,
      driverEntry: driver,
      score: 90,
      notes: 'test',
    });
    expect(linked.driver?.metadata?.splitPumpPriceOutlier).toBe(false);
  });

  it('flags variance when statement exceeds pump (negative cash)', () => {
    const statement = entry({
      id: 'stmt-over',
      amount: 6000,
      liters: 30,
      entrySource: 'fuel-card',
      metadata: { importSource: 'jaa_raw' },
    });
    const driver = entry({
      id: 'drv-over',
      amount: 0,
      liters: 0,
      entrySource: 'driver-portal',
      paymentSource: 'Gas_Card',
      metadata: {
        fillGroupId: 'fg-over',
        splitVolumeOwner: false,
        splitPumpTotal: 5000,
      },
    });
    const linked = applyFuelMatchLinks({
      status: 'matched',
      statementEntry: statement,
      driverEntry: driver,
      score: 90,
      notes: 'test',
    });
    expect(linked.driver?.metadata?.splitVariance).toBe(true);
    expect(linked.driver?.metadata?.splitReconciled).toBe(false);
    expect(linked.driver?.metadata?.awaitingCashStatement).toBe(true);
  });

  it('flags split variance for legacy claim when statement disagrees with typed expected card', () => {
    const statement = entry({
      id: 'stmt-var',
      amount: 4200,
      liters: 22,
      entrySource: 'fuel-card',
      metadata: { importSource: 'jaa_raw' },
    });
    const driver = entry({
      id: 'drv-var',
      amount: 0,
      liters: 0,
      entrySource: 'driver-portal',
      paymentSource: 'Gas_Card',
      metadata: {
        fillGroupId: 'fg-2',
        splitVolumeOwner: false,
        splitPumpTotal: 5000,
        splitExpectedCardAmount: 3500,
      },
    });
    const linked = applyFuelMatchLinks({
      status: 'matched',
      statementEntry: statement,
      driverEntry: driver,
      score: 90,
      notes: 'test',
    });
    expect(linked.driver?.liters).toBe(0);
    expect(linked.driver?.metadata?.splitVariance).toBe(true);
    expect(linked.driver?.metadata?.splitReconciled).toBe(false);
  });
});

describe('hydrateStatementsFromCards', () => {
  it('attributes blank driver from card history at statement time after handoff', () => {
    const statements = [
      entry({
        id: 's-mon',
        date: '2026-07-02',
        time: '12:00:00',
        cardId: 'card-1',
        driverId: undefined,
        entrySource: 'fuel-card',
        metadata: { importSource: 'jaa_raw' },
      }),
      entry({
        id: 's-fri',
        date: '2026-07-05',
        time: '12:00:00',
        cardId: 'card-1',
        driverId: undefined,
        entrySource: 'fuel-card',
        metadata: { importSource: 'jaa_raw' },
      }),
    ];
    const cards = [
      {
        id: 'card-1',
        assignedDriverId: 'b',
        assignedVehicleId: 'v1',
        assignmentHistory: [
          {
            driverId: 'a',
            assignedAt: '2026-07-01T00:00:00.000Z',
            unassignedAt: '2026-07-04T00:00:00.000Z',
          },
          { driverId: 'b', assignedAt: '2026-07-04T00:00:00.000Z' },
        ],
      },
    ];
    const hydrated = hydrateStatementsFromCards(statements, cards);
    expect(hydrated.find((s) => s.id === 's-mon')?.driverId).toBe('a');
    expect(hydrated.find((s) => s.id === 's-fri')?.driverId).toBe('b');
  });
});

describe('a card charge only pairs with the same stop (5138KT 15-16 Dec)', () => {
  const card = { cardId: 'card-1', vehicleId: '5138KT' };
  const charge = (id: string, date: string, time: string | undefined) =>
    entry({ id, date, time, amount: 5000, liters: 22, ...card, entrySource: 'fuel-card', paymentSource: 'Gas_Card', metadata: { importSource: 'jaa_raw', jaaRowKind: 'approved_fuel' } });
  const photo = (id: string, date: string, time: string | undefined) =>
    entry({ id, date, time, amount: 0, ...card, type: 'Manual_Entry', entrySource: 'driver-portal', paymentSource: 'Gas_Card', metadata: { awaitingCardStatement: true } });
  const c15 = charge('c15', '2026-12-15', '08:55:58');
  const c16 = charge('c16', '2026-12-16', '07:35:03');
  const p16 = photo('p16', '2026-12-16', '07:35:59');
  const result = (stmts: FuelEntryLike[], logs: FuelEntryLike[], id: string) => {
    const p = matchJaaStatementToDriverLogs(stmts, logs).find((x) => x.statementEntry?.id === id);
    return p?.status === 'matched' ? p.driverEntry?.id : p?.status;
  };

  it('the photo goes to its own charge, whichever charge is read first', () => {
    for (const stmts of [[c15, c16], [c16, c15]]) {
      expect(result(stmts, [p16], 'c16')).toBe('p16');
      expect(result(stmts, [p16], 'c15')).toBe('unmatched_statement');
    }
  });

  it('the day-before charge arriving alone does not take the photo', () => {
    expect(result([c15], [p16], 'c15')).toBe('unmatched_statement');
  });

  it('two charges minutes apart: the closer one gets the photo', () => {
    const near = charge('near', '2026-12-16', '07:30:00');
    for (const stmts of [[near, c16], [c16, near]]) expect(result(stmts, [p16], 'c16')).toBe('p16');
  });

  it('without a clock time only the same day pairs', () => {
    const noTime = photo('x', '2026-12-16', undefined);
    expect(result([c16], [noTime], 'c16')).toBe('x');
    expect(result([c15], [noTime], 'c15')).toBe('unmatched_statement');
  });
});
