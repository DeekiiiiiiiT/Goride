import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GpsReading } from '@roam/fuel-core/fillGps';
import { holdUntil, listenAfterSave } from './fuelGpsAfterSave';
import { newFuelPhotoDraft, type FuelPhotoDraft } from './fuelPhotoFill';

const T = Date.UTC(2026, 11, 28, 12, 0, 0);
const reading = (atMs: number): GpsReading => ({ lat: 18, lng: -77, accuracy: 8, atMs, fixAt: new Date(atMs).toISOString(), speed: 0 });
const draft = (x: Partial<FuelPhotoDraft> = {}): FuelPhotoDraft => ({
  ...newFuelPhotoDraft('0b8f6d2a-3c41-4e7a-9a11-5d2c7e9f0a01', T - 30_000),
  payment: 'rideshare_cash',
  photoTimes: { odometer: { opened: T - 25_000, taken: T - 15_000 }, pump: { opened: T - 13_000, taken: T - 3_000 } },
  readings: [reading(T - 2_000)],
  ...x,
});

describe('how long a saved fill waits', () => {
  it('until 15 s after the last photo that counts', () => {
    expect(holdUntil(draft(), T)).toBe(T + 12_000);
    expect(holdUntil(draft(), T + 12_000)).toBeUndefined();
    // Gas Card: only the odometer photo counts, and its 15 s are over.
    expect(holdUntil(draft({ payment: 'gas_card' }), T)).toBeUndefined();
  });

  it('not at all without readings, without photo times, or with a clock that jumped', () => {
    expect(holdUntil(draft({ readings: [] }), T)).toBeUndefined();
    expect(holdUntil(draft({ readings: undefined }), T)).toBeUndefined();
    expect(holdUntil(draft({ photoTimes: undefined }), T)).toBeUndefined();
    expect(holdUntil(draft(), T - 3_600_000)).toBeUndefined();
  });
});

describe('listening after Save', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(T); });
  afterEach(() => { vi.useRealTimers(); });

  it('keeps each new reading, then stops and sends once; a failed write never blocks the send', async () => {
    let send: (r: GpsReading) => void = () => undefined;
    const stop = vi.fn();
    const done = vi.fn();
    const kept: number[] = [];
    const keep = vi.fn(async (d: FuelPhotoDraft) => {
      kept.push(d.readings!.length);
      if (kept.length === 1) throw new Error('phone store busy');
    });
    listenAfterSave(draft(), T + 12_000, keep, done, (on) => { send = on; return stop; });
    send(reading(T + 1_000));
    send(reading(T + 2_000));
    await vi.advanceTimersByTimeAsync(11_000);
    expect(kept).toEqual([2, 3]);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledTimes(1);
  });
});
