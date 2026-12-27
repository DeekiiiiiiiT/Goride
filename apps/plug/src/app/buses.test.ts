// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { cheapest, fareWords, firstThree, getOff, inOrder, type BusStop, type BusTrip } from './buses';
import type { Pack } from './country';
import type { Trip } from './trips';

const pack = { money: { sign: 'J$' } } as Pack;
const bus = (id: string, fare: number | null, more: Partial<BusTrip> = {}) => ({ id, number: id, kind: 'city', loop: false, cash: 100, card: 50, fare, on: { id: 'a' }, off: { id: 'b' }, ...more }) as BusTrip;
const taxi = (id: string, total: number, legs = 1) => ({ id, total, legs: Array(legs).fill({}) }) as Trip;
const ids = (list: ReturnType<typeof inOrder>) => list.map((w) => ('bus' in w ? w.bus.id : w.taxi.id)).join();

describe('buses beside taxis', () => {
  it('straight trips cheapest first, then a bus with no fare for the stop, then a change', () => { expect(ids(inOrder([taxi('t1', 80, 2), taxi('t2', 250), taxi('t3', 90)], [bus('b1', 100), bus('b2', null)]))).toBe('t3,b1,t2,b2,t1'); });
  it('three of the same, then a button', () => {
    const { shown, more } = firstThree([bus('1', 100), bus('2', 100), bus('3', 100), bus('4', 100), bus('5', 120), bus('6', 100, { on: { id: 'z' } as BusTrip['on'] })]);
    expect([shown.map((b) => b.id).join(), more]).toEqual(['1,2,3,5,6', 1]);
  });
  it('the cheapest to each town, a known fare before none', () => {
    const got = cheapest([{ id: 'x', fare: 250 }, { id: 'y', fare: 90 }], [{ id: 'x', fare: 100 }, { id: 'z', fare: null }, { id: 'y', fare: null }]);
    expect(got).toEqual([{ id: 'x', fare: 100 }, { id: 'y', fare: 90 }, { id: 'z', fare: null }]); expect(cheapest([], [{ id: 'q', fare: 1 }])).toHaveLength(1);
  });
  it('says the fare: cash first, card only, or the full trip', () => {
    expect(fareWords(bus('1', 100), 100, pack)).toEqual({ big: 'J$100', small: 'Cash. J$50 with a SmartFare card', part: false });
    expect(fareWords(bus('2', 300, { kind: 'premium', cash: null, card: 300 }), 300, pack)).toMatchObject({ big: 'J$300', small: 'SmartFare card only' });
    expect(fareWords(bus('3', null, { kind: 'country', cash: 550, card: 500 }), null, pack)).toMatchObject({ small: 'Full trip J$550. Ask the fare to your stop', part: true });
  });
});

describe('where to get off', () => {
  const [a, b, c, end] = ['a', 'b', 'c', 'a'].map((id) => ({ id }) as BusStop); const loop = [a, b, c, end];
  it('is after getting on, so a loop back to the start is its last stop', () => { expect(getOff(loop, b, 'a')).toBe(end); expect(getOff(loop, a, 'c')).toBe(c); });
  it('carries on past the end of a loop', () => { expect(getOff(loop, c, 'b')).toBe(b); });
  it('is nothing for a stop it doesn\'t have', () => { expect(getOff(loop, a, 'x')).toBeNull(); expect(getOff(loop, a, null)).toBeNull(); });
});
