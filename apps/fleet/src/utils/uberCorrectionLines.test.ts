import { describe, expect, it } from 'vitest';
import { buildPaymentLedgerCanonicalEvents } from './buildPaymentLedgerCanonicalEvents';
import { DEFAULT_FIELDS, mergeAndProcessData, type FileData } from './csvHelpers';
import { uberReportingDay } from './extractPaymentLedgerLines';
import { correctionsForWeek, withoutCorrectionOnlyTrips } from './uberCorrectionLines';

const DRIVER = '11111111-1111-4111-8111-111111111111';
const OLD = '22222222-2222-4222-8222-222222222222';
const NOW = '33333333-3333-4333-8333-333333333333';

const file = (type: FileData['type'], rows: Record<string, unknown>[]): FileData =>
  ({ id: type, name: `${type}.csv`, type, rows, headers: Object.keys(rows[0] ?? {}) }) as unknown as FileData;

const tripRow = (id: string, day: string) => ({
  'Trip UUID': id,
  'Driver UUID': DRIVER,
  'Trip request time': `${day} 10:00:00`,
  'Trip drop off time': `${day} 10:30:00`,
  'Trip distance': '12.5',
  'Trip status': 'completed',
});
const payRow = (tx: string, id: string, description: string, earned: string, extra: Record<string, string> = {}) => ({
  'transaction UUID': tx,
  'Trip UUID': id,
  'Driver UUID': DRIVER,
  Description: description,
  'Paid to you': earned,
  'Paid to you : Your earnings': earned,
  'Paid to you:Your earnings:Fare:Fare': earned,
  'vs reporting': '2026-12-16 10:40:00.000 -0500 EST',
  ...extra,
});
const process = (trips: Record<string, unknown>[], pays: Record<string, unknown>[]) =>
  mergeAndProcessData([file('uber_trip', trips), file('uber_payment', pays)], DEFAULT_FIELDS, undefined, [], 'America/Jamaica');

const own = payRow('tx-1', NOW, 'trip completed order', '2000.00');

describe('Uber corrections in an upload', () => {
  it('a correction to an older trip is marked, shown, and never saved as a trip', () => {
    const r = process([tripRow(NOW, '2026-12-16')], [own, payRow('tx-2', OLD, 'trip fare adjust order', '-1190.15')]);
    const old = r.trips.find((t) => t.id === OLD);
    expect(old?.correctionOnly).toBe(true);
    expect(old?.uberPriorPeriodAdjustment).toBe(-1190.15);
    expect(withoutCorrectionOnlyTrips(r.trips).map((t) => t.id)).toEqual([NOW]);

    const line = r.paymentLedgerLines!.find((l) => l.tripId === OLD)!;
    expect(line.tripInUpload).toBe(false);
    const event = buildPaymentLedgerCanonicalEvents([line], 'b')[0];
    expect(event).toMatchObject({ date: '2026-12-16', netAmount: -1190.15, direction: 'outflow' });
    expect(event.metadata).toMatchObject({ tripInUpload: false, earningsGross: -1190.15 });
  });

  it('a correction to a trip of this upload stays in the trip', () => {
    const r = process([tripRow(NOW, '2026-12-16')], [own, payRow('tx-2', NOW, 'trip fare adjust order', '-500.00')]);
    const trip = r.trips.find((t) => t.id === NOW)!;
    expect(trip.amount).toBe(1500);
    expect(trip.correctionOnly).toBeUndefined();
    expect(trip.foldedCorrections).toMatchObject([{ key: 'uber_tx:tx-2', earningsGross: -500 }]);
    const line = r.paymentLedgerLines!.find((l) => l.externalTransactionId === 'tx-2')!;
    expect(line).toMatchObject({ tripInUpload: true, tripDay: '2026-12-16' });
    // Ordinary rows carry no mark, so the server leaves them alone.
    expect(r.paymentLedgerLines!.find((l) => l.externalTransactionId === 'tx-1')!.tripInUpload).toBeUndefined();
  });

  it('a trip known only from its own payment still counts as in the upload', () => {
    const r = process([], [own, payRow('tx-2', NOW, 'trip fare adjust order', '100.00')]);
    expect(r.trips.find((t) => t.id === NOW)?.correctionOnly).toBeUndefined();
    expect(r.trips.find((t) => t.id === NOW)?.uberPriorPeriodAdjustment ?? 0).toBe(0);
  });

  it('an unreadable date falls on the upload week, never on today', () => {
    const r = process(
      [tripRow(NOW, '2026-12-16')],
      [own, payRow('tx-2', OLD, 'trip fare adjust order', '80.00', { 'vs reporting': 'something new' })],
    );
    const line = r.paymentLedgerLines!.find((l) => l.tripId === OLD)!;
    expect(line.reportingDay).toBe('2026-12-16');
  });

  it('Week Reconciliation: a listed trip from an earlier week is not saved, so its correction stands alone', () => {
    const r = process(
      [tripRow(NOW, '2026-12-16'), tripRow(OLD, '2026-12-11')],
      [own, payRow('tx-2', OLD, 'trip fare adjust order', '-300.00')],
    );
    const flag = (wk: string, saved: string) =>
      correctionsForWeek(r.paymentLedgerLines!, wk, [{ id: saved }]).find((l) => l.tripId === OLD)!.tripInUpload;
    expect(flag('2026-12-14', NOW)).toBe(false);
    expect(flag('2026-12-07', OLD)).toBe(true);
    // Saved with this week after all: the correction is inside it, so it must not be booked as well.
    expect(flag('2026-12-14', OLD)).toBe(true);
  });

  it('a Sunday evening trip belongs to the week that ends that day', () => {
    const r = process(
      [{ ...tripRow(NOW, '2026-12-20'), 'Trip request time': '2026-12-20 20:00:00', 'Trip drop off time': '2026-12-20 20:30:00' }],
      [own, payRow('tx-2', NOW, 'trip fare adjust order', '-500.00')],
    );
    expect(r.paymentLedgerLines!.find((l) => l.externalTransactionId === 'tx-2')!.tripDay).toBe('2026-12-20');
  });

  it('a correction without an Uber id keeps the same key on every upload', () => {
    const key = (earned: string) => {
      const r = process([tripRow(NOW, '2026-12-16')], [own, payRow('', OLD, 'trip fare adjust order', earned)]);
      return r.paymentLedgerLines!.find((l) => l.tripId === OLD)!.idempotencyKey;
    };
    expect(key('-300.00')).toBe(key('-300.00'));
    expect(key('-300.00')).not.toBe(key('-301.00'));
  });

  it('reads every date style Uber has used', () => {
    expect(uberReportingDay('2026-12-16 23:40:00.000 -0500 EST')).toBe('2026-12-16');
    expect(uberReportingDay('16/12/2026 23:40')).toBe('2026-12-16');
    expect(uberReportingDay('5-12-26')).toBe('2026-12-05');
    expect(uberReportingDay('12/16/2026')).toBe('2026-12-16');
    expect(uberReportingDay('Dec 20, 2026 8:15 PM')).toBe('2026-12-20');
    expect(uberReportingDay('')).toBeNull();
    expect(uberReportingDay('something new')).toBeNull();
  });
});
