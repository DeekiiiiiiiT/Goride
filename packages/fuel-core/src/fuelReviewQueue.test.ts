import { describe, expect, it } from 'vitest';
import {
  countFuelReviewQueueWork,
  isAdminManualFuelWithProvidedOdometer,
  isLedgerFuelExpenseRow,
  isLogReviewEligible,
  isPendingFuelQueueRow,
  isPendingReadyForReview,
  isPendingTabRow,
  isStationHeldQueueRow,
  isStationGateHeld,
  isRoamCheckingStation,
  isUnresolvedSplitVariance,
  listAwaitingCashStatement,
  listStaleAwaitingCashStatement,
  listUnapprovedFuelTxInWindow,
  type FuelReviewQueueTx,
} from './fuelReviewQueue';
import {
  resolveSplitCashAcceptDerived,
  resolveSplitCashFromStatement,
  resolveSplitCashVoid,
  acknowledgeSplitVarianceMeta,
} from './index';
function tx(partial: Partial<FuelReviewQueueTx> & { id: string }): FuelReviewQueueTx {
  return {
    status: 'Pending',
    type: 'Expense',
    category: 'Fuel',
    paymentMethod: 'Cash',
    date: '2026-09-15',
    amount: 100,
    ...partial,
  };
}

describe('isPendingFuelQueueRow', () => {
  it('accepts driver cash fuel Pending', () => {
    expect(isPendingFuelQueueRow(tx({ id: '1' }))).toBe(true);
  });

  it('rejects Approved', () => {
    expect(isPendingFuelQueueRow(tx({ id: '1', status: 'Approved' }))).toBe(false);
  });

  it('rejects non-fuel category', () => {
    expect(isPendingFuelQueueRow(tx({ id: '1', category: 'Toll' }))).toBe(false);
  });
});

describe('station hold + log review', () => {
  it('detects station gate hold', () => {
    expect(isStationGateHeld(tx({ id: '1', metadata: { stationGateHold: true } }))).toBe(true);
    expect(isStationGateHeld(tx({ id: '2', metadata: { stationGateHold: 'true' } }))).toBe(true);
  });

  it('Roam is checking only when the hold has a Station check behind it', () => {
    expect(isRoamCheckingStation(tx({ id: '1', metadata: { stationGateHold: true, stationCheckId: 'c1' } }))).toBe(true);
    expect(isRoamCheckingStation(tx({ id: '2', metadata: { stationGateHold: true } }))).toBe(false);
    expect(isRoamCheckingStation(tx({ id: '3', metadata: { stationGateHold: false, stationCheckId: 'c1' } }))).toBe(false);
  });

  it('excludes station holds from log review and ready', () => {
    const held = tx({ id: '1', metadata: { stationGateHold: true, needsLogReview: true } });
    expect(isLogReviewEligible(held)).toBe(false);
    expect(isPendingReadyForReview(held)).toBe(false);
    expect(isPendingFuelQueueRow(held)).toBe(true);
  });

  it('flags needsLogReview or non-ai odometer', () => {
    expect(isLogReviewEligible(tx({ id: '1', metadata: { needsLogReview: true } }))).toBe(true);
    expect(isLogReviewEligible(tx({ id: '2', metadata: { odometerMethod: 'manual' } }))).toBe(true);
    expect(
      isLogReviewEligible(tx({ id: '3', metadata: { odometerMethod: 'ai_verified' } })),
    ).toBe(false);
  });

  it('admin manual with odometer skips log review', () => {
    const admin = tx({
      id: '1',
      odometer: 12000,
      metadata: { entrySource: 'admin-manual', odometerMethod: 'manual' },
    });
    expect(isAdminManualFuelWithProvidedOdometer(admin)).toBe(true);
    expect(isLogReviewEligible(admin)).toBe(false);
    expect(isPendingReadyForReview(admin)).toBe(true);
  });
});

describe('isLedgerFuelExpenseRow', () => {
  it('matches Approved Expense fuel category', () => {
    expect(
      isLedgerFuelExpenseRow(
        tx({ id: '1', status: 'Approved', type: 'Expense', category: 'Fuel' }),
      ),
    ).toBe(true);
  });

  it('rejects non-Expense', () => {
    expect(isLedgerFuelExpenseRow(tx({ id: '1', type: 'Reimbursement' }))).toBe(false);
  });
});

describe('listUnapprovedFuelTxInWindow', () => {
  it('includes Pending in window and excludes out-of-window', () => {
    const rows = [
      tx({ id: 'in', date: '2026-09-16' }),
      tx({ id: 'out', date: '2026-09-01' }),
      tx({ id: 'approved', date: '2026-09-16', status: 'Approved' }),
    ];
    const blockers = listUnapprovedFuelTxInWindow(rows, '2026-09-14', '2026-09-20');
    expect(blockers.map((b) => b.id)).toEqual(['in']);
    expect(blockers[0].holdReason).toBe('log_review');
  });

  it('labels station_hold vs pending_review', () => {
    const held = tx({
      id: 'h',
      date: '2026-09-15',
      metadata: { stationGateHold: true, odometerMethod: 'ai_verified' },
    });
    const ready = tx({
      id: 'r',
      date: '2026-09-15',
      odometer: 5000,
      metadata: { entrySource: 'admin-manual', odometerMethod: 'manual' },
    });
    const blockers = listUnapprovedFuelTxInWindow([held, ready], '2026-09-14', '2026-09-20');
    expect(blockers.find((b) => b.id === 'h')?.holdReason).toBe('station_hold');
    expect(blockers.find((b) => b.id === 'r')?.holdReason).toBe('pending_review');
  });
});

describe('countFuelReviewQueueWork', () => {
  it('counts unique work without double-counting log review in pendingReady', () => {
    const rows = [
      tx({ id: 'lr', metadata: { needsLogReview: true } }),
      tx({
        id: 'ready',
        odometer: 100,
        metadata: { entrySource: 'admin-manual', odometerMethod: 'ai_verified' },
      }),
      tx({ id: 'hold', metadata: { stationGateHold: true } }),
    ];
    const c = countFuelReviewQueueWork(rows);
    expect(c.logReview).toBe(1);
    expect(c.pendingReady).toBe(1);
    expect(c.splitVariance).toBe(0);
    expect(c.total).toBe(2);
  });

  it('counts unresolved split variance', () => {
    const rows = [
      tx({
        id: 'split',
        metadata: {
          fillGroupId: 'fg-1',
          splitVariance: true,
          splitReconciled: false,
        },
      }),
    ];
    const c = countFuelReviewQueueWork(rows);
    expect(c.splitVariance).toBe(1);
    expect(c.total).toBeGreaterThanOrEqual(1);
  });

  it('does not queue statement-settled split cash for another approval', () => {
    const money = resolveSplitCashFromStatement(
      {
        fillGroupId: 'fg-1',
        splitRole: 'cash',
        awaitingCashStatement: true,
        splitPumpTotal: 6000,
      },
      1000,
    );
    const settled = tx({
      id: 'cash',
      amount: money.amount,
      status: money.status,
      odometer: 187719,
      metadata: {
        ...money.metadata,
        needsLogReview: true,
        odometerMethod: 'photo_review',
      },
    });
    expect(settled.status).toBe('Approved');
    expect(isLogReviewEligible(settled)).toBe(false);
    expect(isPendingReadyForReview(settled)).toBe(false);

    const stillPending = { ...settled, status: 'Pending' as const };
    expect(isLogReviewEligible(stillPending)).toBe(false);
    expect(isPendingReadyForReview(stillPending)).toBe(false);
  });

  it('excludes awaiting-cash statement from pending ready and finalize blockers', () => {
    const awaiting = tx({
      id: 'await',
      amount: 0,
      metadata: {
        fillGroupId: 'fg-1',
        splitRole: 'cash',
        awaitingCashStatement: true,
      },
    });
    expect(isPendingReadyForReview(awaiting)).toBe(false);
    expect(listUnapprovedFuelTxInWindow([awaiting], '2026-09-01', '2026-09-30')).toHaveLength(0);
  });

  it('counts awaiting cash and drops variance after money resolve', () => {
    const awaiting = tx({
      id: 'await',
      amount: 0,
      date: '2026-09-01',
      metadata: {
        fillGroupId: 'fg-1',
        splitRole: 'cash',
        awaitingCashStatement: true,
      },
    });
    const open = tx({
      id: 'split',
      metadata: {
        fillGroupId: 'fg-2',
        splitVariance: true,
        awaitingCashStatement: true,
        splitRole: 'cash',
        splitDerivedCashAmount: 1000,
      },
    });
    const c = countFuelReviewQueueWork([awaiting, open], new Date('2026-09-20T12:00:00Z'));
    expect(c.awaitingCash).toBe(2);
    expect(c.staleAwaitingCash).toBeGreaterThanOrEqual(1);
    expect(c.splitVariance).toBe(1);

    const resolved = {
      ...open,
      ...resolveSplitCashAcceptDerived(open.metadata, 1000),
      odometer: 100,
      metadata: {
        ...resolveSplitCashAcceptDerived(open.metadata, 1000).metadata,
        entrySource: 'admin-manual',
        odometerMethod: 'manual',
      },
    };
    expect(isUnresolvedSplitVariance(resolved)).toBe(false);
    expect(isPendingReadyForReview(resolved)).toBe(false);
    expect(listAwaitingCashStatement([resolved])).toHaveLength(0);
  });

  it('void resolve leaves no awaiting and no pending-ready', () => {
    const open = tx({
      id: 'split',
      metadata: {
        fillGroupId: 'fg-1',
        splitVariance: true,
        awaitingCashStatement: true,
        splitRole: 'cash',
      },
    });
    const voided = {
      ...open,
      ...resolveSplitCashVoid(open.metadata, { reason: 'Never swiped card after all' }),
    };
    expect(voided.metadata.awaitingCashStatement).toBe(false);
    expect(isPendingReadyForReview(voided)).toBe(false);
  });

  it('deprecated acknowledge throws instead of hiding money', () => {
    expect(() => acknowledgeSplitVarianceMeta({ fillGroupId: 'x' })).toThrow(
      /acknowledgeSplitVarianceMeta_removed/,
    );
  });

  it('lists stale awaiting at 14d', () => {
    const stale = tx({
      id: 's',
      date: '2026-09-01',
      amount: 0,
      metadata: {
        fillGroupId: 'fg-1',
        splitRole: 'cash',
        awaitingCashStatement: true,
      },
    });
    const now = new Date('2026-09-20T12:00:00Z');
    expect(listStaleAwaitingCashStatement([stale], now)).toHaveLength(1);
  });
});

describe('RQ-04 / RQ-05 Pending tab rows', () => {
  it('a fill waiting for an odometer check is not on the Pending tab', () => {
    const odo = tx({ id: '1', metadata: { needsLogReview: true } });
    expect(isLogReviewEligible(odo)).toBe(true);
    expect(isPendingTabRow(odo)).toBe(false);
  });

  it('a fill with a phone-read odometer is on the Pending tab', () => {
    expect(isPendingTabRow(tx({ id: '2', metadata: { odometerMethod: 'ai_verified' } }))).toBe(true);
  });

  it('a fill whose odometer the server photo reader read is on the Pending tab', () => {
    const read = tx({ id: '3', metadata: { odometerMethod: 'photo_read' } });
    expect(isLogReviewEligible(read)).toBe(false);
    expect(isPendingTabRow(read)).toBe(true);
  });

  it('Pending tab count equals the badge Pending part', () => {
    const rows = [
      tx({ id: 'a', metadata: { needsLogReview: true } }),
      tx({ id: 'b', metadata: { odometerMethod: 'ai_verified' } }),
      tx({ id: 'c', metadata: { odometerMethod: 'ai_verified', stationGateHold: true } }),
    ];
    expect(rows.filter(isPendingTabRow).length).toBe(countFuelReviewQueueWork(rows).pendingReady);
  });

  it('station-held fills are listed for viewing, not as ready', () => {
    const held = tx({ id: 'h', metadata: { stationGateHold: true } });
    expect(isStationHeldQueueRow(held)).toBe(true);
    expect(isPendingTabRow(held)).toBe(false);
    expect(isStationHeldQueueRow(tx({ id: 'n' }))).toBe(false);
  });
});
