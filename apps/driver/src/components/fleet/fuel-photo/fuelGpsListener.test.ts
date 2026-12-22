import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listenForReadings, toReading } from './fuelGpsListener';

const fix = (lat: number, x = {}) => ({ lat, lng: -77, accuracy: 9, timestamp: 1_000, error: null, ...x });

describe('fuel location listener', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('keeps reading until it is stopped', async () => {
    const seen: number[] = [];
    let n = 0;
    const stop = listenForReadings((r) => seen.push(r.lat), () => undefined, async () => fix(18 + n++));
    await vi.advanceTimersByTimeAsync(3_100);
    expect(seen).toEqual([18, 19, 20]);
    stop();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(seen).toHaveLength(3);
  });

  it('a phone that never answers is given up on and asked again', async () => {
    const why: string[] = [];
    const read = vi.fn(() => new Promise<never>(() => undefined));
    const stop = listenForReadings(() => undefined, (w) => why.push(w), read);
    await vi.advanceTimersByTimeAsync(24_000);
    expect(why).toEqual(['Location took too long']);
    expect(read).toHaveBeenCalledTimes(2);
    stop();
  });

  it('refused permission: says why once and does not ask over and over', async () => {
    const why: unknown[] = [];
    const read = vi.fn(async () => ({ lat: null, lng: null, accuracy: null, timestamp: null, error: 'Location permission denied' }));
    listenForReadings(() => undefined, (...w) => why.push(w), read as never);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(why).toEqual([['Location permission denied', true]]);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('keeps speed when known; -1 (iPhone: unknown) is dropped', () => {
    expect(toReading(fix(18, { speed: 2 }), 5_000)).toMatchObject({ speed: 2, atMs: 5_000 });
    expect(toReading(fix(18, { speed: -1 }), 5_000)).not.toHaveProperty('speed');
    expect(toReading({ lat: null, lng: null, accuracy: null, timestamp: null, error: 'x' }, 5_000)).toBeNull();
  });
});
