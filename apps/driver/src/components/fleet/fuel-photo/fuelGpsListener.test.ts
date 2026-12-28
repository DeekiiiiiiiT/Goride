import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listenForReadings, toReading } from './fuelGpsListener';

const fix = (lat: number, x = {}) => ({ lat, lng: -77, accuracy: 9, timestamp: 1_000, error: null, ...x });
const none = (error: string) => ({ lat: null, lng: null, accuracy: null, timestamp: null, error });

/** A phone whose GPS the test drives. */
function phone() {
  const opened: boolean[] = [];
  const closed = vi.fn();
  let send: (f: any) => void = () => undefined;
  const watch = (on: (f: any) => void, sharp = true) => {
    opened.push(sharp);
    send = on;
    return closed;
  };
  return { opened, closed, watch, send: (f: any) => send(f) };
}

describe('fuel location listener', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('passes on every reading from one open request, until it is stopped', () => {
    const p = phone();
    const seen: number[] = [];
    const stop = listenForReadings((r) => seen.push(r.lat), () => undefined, p.watch);
    for (const lat of [18, 19, 20]) {
      p.send(fix(lat));
      vi.advanceTimersByTime(15_000);
    }
    expect(seen).toEqual([18, 19, 20]);
    expect(p.opened).toEqual([true]);
    stop();
    p.send(fix(21));
    vi.advanceTimersByTime(60_000);
    expect(seen).toHaveLength(3);
    expect(p.closed).toHaveBeenCalledTimes(1);
  });

  it('a phone that goes quiet is started again, taking turns with the network', () => {
    const p = phone();
    const why: string[] = [];
    const stop = listenForReadings(() => undefined, (w) => why.push(w), p.watch);
    vi.advanceTimersByTime(20_000);
    expect(p.opened).toEqual([true, false]);
    p.send(fix(18));
    vi.advanceTimersByTime(20_000);
    expect(p.opened).toEqual([true, false, true]);
    expect(why).toEqual(['Location took too long']);
    expect(p.closed).toHaveBeenCalledTimes(2);
    stop();
  });

  it('refused permission: says why once and does not ask over and over', () => {
    const p = phone();
    const why: unknown[] = [];
    listenForReadings(() => undefined, (...w) => why.push(w), p.watch);
    p.send(none('Location permission denied'));
    vi.advanceTimersByTime(60_000);
    expect(why).toEqual([['Location permission denied', true]]);
    expect(p.opened).toHaveLength(1);
    expect(p.closed).toHaveBeenCalled();
  });

  it('refused before the request has even returned: still closed', () => {
    const closed = vi.fn();
    listenForReadings(() => undefined, () => undefined, (on) => {
      on(none('Geolocation not supported') as never);
      return closed;
    });
    expect(closed).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps speed when known; -1 (iPhone: unknown) is dropped', () => {
    expect(toReading(fix(18, { speed: 2 }), 5_000)).toMatchObject({ speed: 2, atMs: 5_000 });
    expect(toReading(fix(18, { speed: -1 }), 5_000)).not.toHaveProperty('speed');
    expect(toReading(none('x'), 5_000)).toBeNull();
  });
});
