import { describe, expect, it, vi } from 'vitest';
import { createManualTrip, type ManualTripInput } from '../utils/tripFactory';
import { hasRoadGaps, settleRoadGaps } from './tripRoadDistance';

const gaps = [{ from: { lat: 10, lon: 10 }, to: { lat: 10.05, lon: 10 }, seconds: 600, straightKm: 5 }];
const info = { recordedKm: 10, gapKm: 6.5, gapCount: 1, longestGapSec: 600, gapMethod: 'straight_line' as const };
const trip = { id: 'made-up', distance: 16.5, distanceEstimated: true, distanceInfo: info, roadGaps: gaps };

describe('road distance before the first send', () => {
  it('uses the road, keeps the estimated mark, and the places never leave with the trip', async () => {
    const out = await settleRoadGaps(trip, async () => [5.8]);
    expect(out).toMatchObject({ distance: 15.8, distanceEstimated: true, distanceInfo: { gapKm: 5.8, gapMethod: 'road' } });
    expect(hasRoadGaps(out)).toBe(false);
  });
  it('no road found: the estimate stays', async () => {
    expect(await settleRoadGaps(trip, async () => [])).toMatchObject({ distance: 16.5, distanceInfo: { gapMethod: 'straight_line' } });
  });
  it('no signal is passed on, so the trip waits and asks again', async () => {
    await expect(settleRoadGaps(trip, async () => Promise.reject(new TypeError('Failed to fetch')))).rejects.toThrow();
  });
  it('a whole route asks nothing', async () => {
    const ask = vi.fn();
    await settleRoadGaps({ ...trip, roadGaps: [] }, ask);
    expect(ask).not.toHaveBeenCalled();
    expect(hasRoadGaps({ id: 'x' })).toBe(false);
  });
});

describe('the trip that is saved', () => {
  const base: ManualTripInput = { date: '2026-01-05', time: '12:00', amount: 1000, platform: 'Roam', paymentMethod: 'Cash', isLiveRecorded: true };
  it('a live trip with no location has no distance, never 0', () => {
    const t = createManualTrip({ ...base, distanceEstimated: true, distanceInfo: { ...info, recordedKm: 0 } }, 'd1');
    expect(t.distance).toBeUndefined();
    expect(t.distanceEstimated).toBe(true);
  });
  it('a typed trip is as before', () => {
    const t = createManualTrip({ ...base, isLiveRecorded: false }, 'd1');
    expect(t.distance).toBe(0);
    expect(t).not.toHaveProperty('distanceEstimated');
  });
});
