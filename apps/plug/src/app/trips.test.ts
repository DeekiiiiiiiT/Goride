import { describe, expect, it } from 'vitest';
import { byDistance, checkedOn, ends, farOff, lineOf, onlyOne, standLine, stepFor, type Leg, type Stand, type Trip } from './trips';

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
  it('one stand is the stand; with two nobody chooses for the person, the nearest is only listed first', () => {
    const stands: Stand[] = [{ id: 'far', name: 'Far', type: 'taxi_stand', lat: 2, lng: 2 }, { id: 'near', name: 'Near', type: 'taxi_stand', lat: 1, lng: 1 }];
    expect([onlyOne(stands), onlyOne([stands[0]])?.id, onlyOne([])]).toEqual([null, 'far', null]);
    expect(byDistance(stands, { lat: 1, lng: 1 }).map((s) => s.id)).toEqual(['near', 'far']);
    expect([standLine({ how: 'By the tree', park: 'Main' }), standLine({ how: null, park: null })]).toEqual(['By the tree · In Main', null]);
  });
  it('steps fit the money, and a strange amount is asked about', () => {
    expect([stepFor(260), stepFor(25), stepFor(2.5)]).toEqual([10, 1, 0.1]);
    expect([farOff(64, 260), farOff(65, 260), farOff(1040, 260), farOff(1041, 260)]).toEqual([true, false, false, true]);
  });
});
