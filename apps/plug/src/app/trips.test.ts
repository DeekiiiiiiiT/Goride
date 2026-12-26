import { describe, expect, it } from 'vitest';
import { checkedOn, ends, farOff, lineOf, nearest, stepFor, type Leg, type Stand, type Trip } from './trips';

const town = (name: string) => ({ id: name, name, area: null, lat: 1, lng: 1 });
const leg = (from: string, to: string, checked: string): Leg => ({ route: `r-${from}`, way: 'ab', type: 'Bus', icon: 'bus', via: null, fare: 5, checked, from: town(from), to: town(to), stands: [], arrives: [] });
const trip: Trip = { id: 'x', country: 'XX', total: 10, currency: 'XXX', back: null, legs: [leg('A', 'B', '2026-12-12'), leg('B', 'C', '2026-03-01')] };

describe('trips', () => {
  it('a route keeps one colour, and different routes spread over all six', () => {
    expect(lineOf('abc')).toBe(lineOf('abc'));
    expect(new Set(Array.from({ length: 60 }, (_, n) => lineOf(`route-${n}`))).size).toBe(6);
  });
  it('two taxis: the first town, the last town, and the oldest check', () => {
    expect([ends(trip).from.name, ends(trip).to.name, checkedOn(trip)]).toEqual(['A', 'C', '1 Mar 2026']);
  });
  it('the nearest stand from the phone, or the first when it is not known', () => {
    const stands: Stand[] = [{ id: 'far', name: 'Far', type: 'taxi_stand', lat: 2, lng: 2 }, { id: 'near', name: 'Near', type: 'taxi_stand', lat: 1, lng: 1 }];
    expect([nearest(stands, { lat: 1, lng: 1 })?.id, nearest(stands, null)?.id, nearest([], null)]).toEqual(['near', 'far', null]);
  });
  it('steps fit the money, and a strange amount is asked about', () => {
    expect([stepFor(260), stepFor(25), stepFor(2.5)]).toEqual([10, 1, 0.1]);
    expect([farOff(64, 260), farOff(65, 260), farOff(1040, 260), farOff(1041, 260)]).toEqual([true, false, false, true]);
  });
});
