import { describe, expect, it, vi } from 'vitest';
vi.mock('../api', () => ({ publicGet: vi.fn(), plugSend: vi.fn() }));
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
const { filtersOn, fuelReach, nearbyPath, oldLabel, readFind, rowSigns, seenFrom, showing } = await import('./spots');
const { pumpFor } = await import('./carBook');
const { plainMoney, shownSign } = await import('./country');
const { JM } = await import('./testPack');

const find = (s: string) => readFind(new URLSearchParams(s)), here = { lat: 18, lng: -77 };
const pump = (id: string, km: number, more = {}) => ({ id, name: id, type: 'gas_station', lat: 18 + km / 111.2, lng: -77, address: null, area: null, country: 'JM', phone: null, shop: false, hours: null, has: [], prices: {}, price_updated_at: null, ...more });
const ids = (q: string, rows: ReturnType<typeof pump>[]) => seenFrom(rows, here, find(q), JM).map((s) => s.id);
const rows = [pump('a', 1), pump('b', 3.5), pump('c', 5), pump('d', 6.5)];

describe('how far gas stations go', () => {
  it('starts at 4 km, with 2 and 6 to choose', () => { expect([ids('show=fuel', rows), ids('show=fuel&far=2000', rows), ids('show=fuel&far=6000', rows)]).toEqual([['a', 'b'], ['a'], ['a', 'b', 'c']]); });
  it('with none that close, the nearest one only', () => { expect([ids('show=fuel', [pump('d', 6.5), pump('e', 20)]), ids('show=fuel', [])]).toEqual([['d'], []]); });
  it('a shop with a pump is held to it as well', () => { const shop = (km: number) => pump('shop', km, { type: 'supermarket', has: ['fuel_pump'] }); expect([ids('show=fuel', [pump('c', 5), shop(6.5)]), ids('show=fuel', [pump('c', 5), shop(3)])]).toEqual([['c'], ['shop']]); });
  it('holds among other places too, and a shorter choice is kept to', () => { const all = [...rows, pump('atm', 9, { type: 'atm' })]; expect([ids('', all), ids('show=fuel,atm&far=500', all), ids('show=atm', [pump('atm', 9, { type: 'atm' })])]).toEqual([['a', 'b', 'atm'], [], ['atm']]); });
  it('a distance from before, or from another kind of place, is the start again', () => { expect([find('show=fuel&far=500').far, filtersOn(find('show=fuel&far=10000')), showing(find('show=fuel&far=6000'), ['atm']).far, showing(find('show=atm&far=500'), ['food']).far, fuelReach(find('show=fuel'), 'mi')]).toEqual([0, 0, 0, 500, 3219]); });
  it('asks the server the same thing at 2, 4 and 6 km', () => { const path = (q: string) => nearbyPath('JM', here, find(q)); expect(path('show=fuel')).toContain('metres=6900'); expect(new Set(['show=fuel', 'show=fuel&far=2000', 'show=fuel&far=6000'].map(path)).size).toBe(1); });
});
describe('prices on a row', () => {
  const now = Date.parse('2027-01-01T12:00:00Z'), card = (price: number, observed_at: string) => ({ price, observed_at });
  const s = { prices: { ulsd: card(290, '2026-12-31T12:00:00Z'), e10_90: card(219.4, '2026-12-20T12:00:00Z'), e10_87: card(211.7, '2026-12-25T12:00:00Z') }, jaa_prices: { diesel: { price: 280.5, price_date: '2026-11-01' } }, price_updated_at: null };
  it('87, 90 and diesel, each once; ULSD only for a car that takes it; a week old is not old yet', () => {
    expect(rowSigns(s, null, now).map((f) => [f.name, f.old, f.days])).toEqual([['87', false, 7], ['90', true, 12], ['Diesel', true, 61]]);
    expect(rowSigns(s, 'ulsd', now).map((f) => f.name)).toContain('ULSD'); expect(rowSigns({ ...s, prices: {}, jaa_prices: {} }, null, now)).toEqual([]);
  });
  it('says how old in a few letters', () => { expect([9, 15, 61].map(oldLabel)).toEqual(['9 d', '2 wk', '2 mo']); });
});
describe('their fuel', () => {
  it('is pointed out only for a verified car whose maker is clear', () => { const car = { adding: false, label: 'confirmed', pump: 'e10_87' }; expect([pumpFor(car), pumpFor({ ...car, label: 'waiting' }), pumpFor({ ...car, pump: null }), pumpFor({ ...car, adding: true }), pumpFor(null)]).toEqual(['e10_87', null, null, null, null]); });
});
describe('the money sign', () => {
  it("drops Jamaica's J and nobody else's letters", () => { expect([shownSign('J$'), shownSign('US$'), shownSign('£'), plainMoney('Front pads, J$6,800 each. US$5')]).toEqual(['$', 'US$', '£', 'Front pads, $6,800 each. US$5']); });
});
