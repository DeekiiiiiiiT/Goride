import { describe, expect, it } from 'vitest';
import type { DisputeRefund } from '../types/data';
import type { PaymentLedgerLine } from '@roam/types/paymentLedgerLine';
import { aggregateCanonicalEventsToLedgerDriverOverview } from '@roam/finance-core';
import { buildCanonicalImportEvents } from './buildCanonicalImportEvents';
import { buildPaymentLedgerCanonicalEvents } from './buildPaymentLedgerCanonicalEvents';

const DRIVER = '11111111-1111-4111-8111-111111111111';
const CASE = 'aaaaaaaa-1111-4222-8333-444444444444';
const HASH = 'f'.repeat(64);

function refund(over: Partial<DisputeRefund> = {}): DisputeRefund {
  return {
    id: `dr-${Math.random()}`,
    supportCaseId: CASE,
    amount: 350,
    date: '2026-11-17T03:00:00.000Z',
    driverId: DRIVER,
    driverName: 'Test Driver',
    platform: 'Uber',
    source: 'platform_import',
    status: 'unmatched',
    matchedTollId: null,
    matchedClaimId: null,
    importedAt: '2026-11-17T04:00:00.000Z',
    resolvedAt: null,
    resolvedBy: null,
    rawDescription: '',
    ...over,
  };
}

/** The shape of a real Uber "Support Adjustment" row (two spaces after the colon). */
function line(over: Partial<PaymentLedgerLine> = {}): PaymentLedgerLine {
  return {
    id: 'tx-1',
    platform: 'Uber',
    driverId: DRIVER,
    description: `Support Adjustment:  ${CASE}`,
    reportingAt: '2026-11-17T03:00:00.000Z',
    paidToYou: 350,
    earningsGross: 0,
    cashCollected: 0,
    bankTransferred: 0,
    fareBreakdown: { base: 0, surge: 0, waitPickup: 0, timeAtStop: 0, cancellation: 0, taxes: 0, tip: 0, tollRefund: 350 },
    sourceType: 'uber_import',
    lineKind: 'toll_refund',
    idempotencyKey: 'uber_tx:tx-1',
    externalTransactionId: 'tx-1',
    ...over,
  };
}

/** Every support refund row one upload sends to the ledger, the way both upload screens build it. */
function upload(lines: PaymentLedgerLine[], refunds: DisputeRefund[], batchId = 'batch-1') {
  const paymentLineEvents = buildPaymentLedgerCanonicalEvents(lines, batchId, HASH);
  return [
    ...paymentLineEvents,
    ...buildCanonicalImportEvents({
      batchId,
      sourceFileHash: HASH,
      trips: [],
      organizationMetrics: null,
      uberStatementsByDriverId: {},
      disputeRefunds: refunds,
      paymentLineEvents,
    }),
  ].filter((e) => e.eventType === 'toll_support_adjustment');
}

describe('an Uber support refund is booked once', () => {
  it('keeps only the payment line when both readers saw the row', () => {
    const rows = upload([line()], [refund()]);
    expect(rows.map((r) => r.idempotencyKey)).toEqual(['payment_line:uber_tx:tx-1']);
    expect(rows[0].netAmount).toBe(350);
  });

  it('matches the case number whatever its letter case', () => {
    expect(upload([line()], [refund({ supportCaseId: CASE.toUpperCase() })])).toHaveLength(1);
  });

  it('matches a row without a case number on driver, day and amount', () => {
    const noCase = line({ description: 'Support Adjustment' });
    expect(upload([noCase], [refund({ supportCaseId: 'unknown-1-abc' })])).toHaveLength(1);
    expect(upload([noCase], [refund({ supportCaseId: 'unknown-1-abc', amount: 70 })])).toHaveLength(2);
  });

  it('still books the refund when the payment lines did not', () => {
    expect(upload([], [refund()])).toHaveLength(1);
    // A payment line without a driver is not booked, so it must not hide the refund.
    expect(upload([line({ driverId: '' })], [refund()])).toHaveLength(1);
  });

  it('keeps two different refunds', () => {
    const other = 'bbbbbbbb-1111-4222-8333-444444444444';
    expect(upload([line()], [refund(), refund({ supportCaseId: other })])).toHaveLength(2);
  });

  it('does not let a trip toll refund hide a support refund', () => {
    const trip = line({ id: 'tx-2', idempotencyKey: 'uber_tx:tx-2', description: 'trip completed order' });
    expect(upload([trip], [refund()])).toHaveLength(2);
  });

  it('gives the same file the same key on a second upload', () => {
    const [a] = upload([], [refund()], 'batch-1');
    const [b] = upload([], [refund()], 'batch-2');
    expect(b.idempotencyKey).toBe(a.idempotencyKey);
  });

  it('a cancelled copy is taken off the driver overview, not added', () => {
    const row = { eventType: 'toll_support_adjustment', driverId: DRIVER, date: '2026-11-17', netAmount: 350, platform: 'Uber' };
    const total = (events: unknown[]) =>
      (aggregateCanonicalEventsToLedgerDriverOverview(events as never, [], []) as { period: { disputeRefunds: number } })
        .period.disputeRefunds;
    expect(total([row, row])).toBe(700);
    expect(total([row, row, { ...row, metadata: { reversal: true } }])).toBe(350);
    expect(total([row, row, { ...row, netAmount: -350, metadata: { reversal: true } }])).toBe(350);
    // Uber taking a refund back is stored as money out.
    expect(total([row, { ...row, direction: 'outflow' }])).toBe(0);
  });
});
