/**
 * The week of 14 Dec 2026 (car 5179KZ) that could not be locked: the 15 Dec fill was deleted but
 * its odometer reading stayed, so the km chain kept a stop no fill closes.
 */
import { describe, expect, it } from 'vitest';
import { calculateOdometerBuckets, type OdometerBucketAnchor } from './odometerBucketEngine';
import { evaluateStopToStopFromSnapshots } from './stopToStopConservation';
import type { FuelEntry } from './fuelTypes';

const V = '5179KZ';
const fill = (id: string, date: string, odometer: number, liters: number, amount: number) =>
  ({ id, date, odometer, liters, amount, vehicleId: V, driverId: 'd', type: 'Reimbursement', paymentSource: 'RideShare_Cash' }) as unknown as FuelEntry;
const stop = (id: string, date: string, odometer: number): OdometerBucketAnchor =>
  ({ id: `fuel_${id}`, referenceId: id, date, odometer, source: 'fuel' }) as OdometerBucketAnchor;

const base = [
  fill('d13', '2026-12-13', 203052, 14.5, 3000),
  fill('d14a', '2026-12-14T05:46:13', 203246, 14.293, 3000),
  fill('d14b', '2026-12-14T14:38:00', 203451, 14.225, 3000),
  fill('d16', '2026-12-16T07:35:59', 203913, 24.13, 5000),
  fill('d17', '2026-12-17T06:53:00', 204171, 23.708, 5000),
];
const stops = base.map((f) => stop(f.id, String(f.date).slice(0, 10), Number(f.odometer)));
const run = (fills: FuelEntry[], anchors: OdometerBucketAnchor[]) => {
  const buckets = calculateOdometerBuckets({ id: V } as never, fills, [], [], anchors);
  const weekOpsLiters = buckets.reduce((s, b) => s + (b.actualFuelLiters || 0), 0);
  return { buckets, result: evaluateStopToStopFromSnapshots({ snapshots: [{ odometerBuckets: buckets }], weekOpsLiters }) };
};
const windows = (b: ReturnType<typeof run>['buckets']) => b.map((x) => [x.startOdometer, x.endOdometer]);

describe('a deleted fill and the km windows of its week', () => {
  it('its leftover reading makes a window nobody can close (the fault)', () => {
    const { buckets, result } = run(base, [...stops, stop('deleted', '2026-12-15', 203608)]);
    expect(buckets.find((b) => b.endOdometer === 203608)?.confidenceReason).toBe('No fill closed this bucket');
    expect(result.stopToStopChainFailed).toBe(true);
  });

  it('with the reading retired the chain is whole', () => {
    expect(run(base, stops).result.stopToStopChainFailed).toBe(false);
  });

  it('the card charge confirmed as the 15 Dec fill is a stop of its own', () => {
    const adopted = fill('adopted', '2026-12-15', 203608, 22.34, 5000);
    const { buckets, result } = run([...base, adopted], [...stops, stop('adopted', '2026-12-15', 203608)]);
    expect(windows(buckets)).toEqual([[203052, 203246], [203246, 203451], [203451, 203608], [203608, 203913], [203913, 204171]]);
    expect(buckets.find((b) => b.endOdometer === 203608)?.actualFuelLiters).toBeCloseTo(22.34);
    expect(result.stopToStopChainFailed).toBe(false);
    expect(result.stopToStopVolumeFailed).toBe(false);
  });
});
