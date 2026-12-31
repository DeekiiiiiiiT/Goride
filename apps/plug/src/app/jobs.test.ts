import { describe, expect, it } from 'vitest';
import { bookable, clockAt, dayWord, doesIt, dropPick, dueServices, flipJob, flipJobHere, getPick, openWords, partsWords, setPick, shopsPath, sizeOf, sumLine, whenLine, type Offer } from './jobs';
import { JM as testPack } from './testPack';

const JM = 'America/Jamaica', now = Date.parse('2026-12-31T19:00:00Z'); // 2 PM in Jamaica
const oil: Offer = { service: 'oil_filter', name: 'Oil and filter', mode: 'set', car: 8000, suv: null, pickup: 0, parts: 'included', note: '4 litres, 5W-30' };
describe('mechanics', () => {
  it('knows a size from the papers, and says when it does not', () => {
    expect(['Sedan', 'Hatchback', 'Station Wagon', 'Minivan', 'SUV', 'Crossover', 'Double cab pickup', 'Truck', 'Minibus', 'Bus'].map(sizeOf)).toEqual(['car', 'car', 'car', 'suv', 'suv', 'suv', 'pickup', 'pickup', 'pickup', 'pickup']);
    expect([sizeOf(null), sizeOf(''), sizeOf('Hearse')]).toEqual([null, null, null]);
  });
  it('turns the plan into services', () => { expect(dueServices([{ code: 'oil', state: 'late' }, { code: 'oil_filter', state: 'soon' }, { code: 'brakes', state: 'ok' }, { code: 'fuel_filter', state: 'late' }])).toEqual(['oil_filter']); expect(bookable('fuel_filter')).toBeNull(); expect(bookable('tires')).toBe('new_tyres'); });
  it('says a price', () => {
    expect(sumLine(10000, true, testPack)).toEqual({ big: 'J$10,000', small: '+ price after a look' }); expect(sumLine(null, true, testPack)).toEqual({ big: 'Price after a look', small: '' }); expect(sumLine(0, false, testPack).big).toBe('Free');
    expect([doesIt(oil, 'car'), doesIt(oil, 'suv'), doesIt(oil, 'pickup')]).toEqual([true, false, true]); expect(partsWords(oil)).toBe('Parts included. 4 litres, 5W-30');
  });
  it("uses the shop's own clock", () => {
    expect(whenLine('2026-12-31T20:00:00Z', JM, now)).toBe('Today, 3:00 PM'); expect(whenLine('2027-01-01T13:00:00Z', JM, now)).toBe('Tomorrow, 8:00 AM'); expect(whenLine('2027-01-02T14:00:00Z', JM, now)).toBe('Sat 2 Jan, 9:00 AM');
    // Still the 31st there, already the 1st in London.
    expect(whenLine('2027-01-01T03:00:00Z', JM, now)).toBe('Today, 10:00 PM'); expect(clockAt('2026-12-31T17:00:00Z', JM)).toBe('12:00 PM'); expect(dayWord('2027-01-04', JM, now)).toBe('Mon 4 Jan');
    expect(openWords({ open: true, at: '2026-12-31T22:00:00Z' }, JM, now)).toEqual({ open: true, text: 'Open until 5:00 PM' }); expect(openWords({ open: false, at: '2027-01-02T13:00:00Z' }, JM, now)).toEqual({ open: false, text: 'Opens Sat 2 Jan, 8:00 AM' }); expect(openWords({ open: false, at: null }, JM, now)?.text).toBe('Closed'); expect(openWords(null, JM, now)).toBeNull();
  });
  it("five picked before don't block a shop that does none of them", () => {
    setPick({ services: ['a', 'b', 'c', 'd', 'e'] }); expect(flipJobHere('f', ['b'])).toBe(true); expect(getPick().services).toEqual(['b', 'f']);
    setPick({ services: ['a', 'b', 'c', 'd', 'e'] }); expect(flipJobHere('f', ['a', 'b', 'c', 'd', 'e'])).toBe(false); expect(flipJobHere('a', ['a', 'b', 'c', 'd', 'e'])).toBe(true); expect(getPick().services).toEqual(['b', 'c', 'd', 'e']); dropPick();
  });
  it('keeps up to five, and asks for just those', () => {
    dropPick(); for (const s of ['a', 'b', 'c', 'd', 'e']) expect(flipJob(s)).toBe(true); expect(flipJob('f')).toBe(false); expect(flipJob('e')).toBe(true); expect(getPick().services).toEqual(['a', 'b', 'c', 'd']);
    setPick({ services: ['b', 'a'], not: 'p 1' }); expect(shopsPath('JM', getPick(), 'suv', { lat: 18.01234, lng: -76.79999 }, 'price', false)).toBe('/mechanics/shops?country=JM&size=suv&sort=price&services=a%2Cb&not=p+1&lat=18.012&lng=-76.800'); dropPick();
  });
});
