import { describe, expect, it, vi } from 'vitest';
vi.mock('../api', () => ({ publicGet: vi.fn(), plugSend: vi.fn() }));
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
const { filtersOn, fuelSigns, nearbyPath, readFind, seenFrom, writeFind } = await import('./spots');
const { KINDS, TYPE_LOOK, ADD_TYPES, ASK_HERE, HERE_LOOK } = await import('./kinds');
const { JM } = await import('./testPack');

const find = (s: string) => readFind(new URLSearchParams(s));
const spot = (id: string, lat: number, more = {}) => ({ id, name: id, type: 'atm', lat, lng: -76.79, address: null, area: null, country: 'JM', phone: null, shop: false, hours: null, has: [], prices: {}, price_updated_at: null, ...more });

describe('what to look for lives in the address', () => {
  it('reads it, and leaves out what it does not know', () => { expect(find('show=food,nonsense&open=1&far=1000&must=atm,x')).toEqual({ show: ['food'], open: true, far: 1000, must: ['atm'] }); expect(filtersOn(find('show=food&open=1&far=1000&must=atm'))).toBe(3); });
  it('writes it back the same, and drops the picked pin', () => { expect(writeFind(new URLSearchParams('p=1&open=1&x=2'), { show: ['atm'], open: false, far: 0, must: [] }).toString()).toBe('x=2&show=atm'); });
});
describe('the question to the server', () => {
  it('never carries the exact place', () => { const path = nearbyPath('JM', { lat: 18.012377, lng: -76.797713 }, find('show=atm&far=500'), false); expect(path).toBe('/nearby?country=JM&lat=18.01&lng=-76.80&types=atm&metres=1400&has=atm'); });
  it('asks for this way of travelling when nothing is picked', () => { expect(nearbyPath('JM', { lat: 18, lng: -77 }, find(''), true)).toContain('gas_station'); expect(nearbyPath('JM', { lat: 18, lng: -77 }, find(''), false)).toContain('taxi_stand'); });
});
describe('the list', () => {
  it('is nearest first, within reach, and open when asked', () => {
    const rows = [spot('far', 18.05), spot('near', 18.012), spot('shut', 18.011, { hours: { mon: null, tue: ['08:00', '09:00'] } }), spot('always', 18.013, { hours: Object.fromEntries(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((d) => [d, ['00:00', '24:00']])) })];
    const here = { lat: 18.01, lng: -76.79 };
    expect(seenFrom(rows, here, find(''), JM).map((s) => s.id)).toEqual(['shut', 'near', 'always', 'far']);
    expect(seenFrom(rows, here, find('far=1000'), JM).map((s) => s.id)).toEqual(['shut', 'near', 'always']);
    expect(seenFrom(rows, here, find('open=1'), JM).map((s) => s.id)).toEqual(['always']);
  });
  it('shows pump prices with who said so', () => { expect(fuelSigns({ prices: { e10_87: 178.4 }, jaa_prices: { diesel: { price: 182.1, price_date: '2026-12-18' } }, price_updated_at: null })).toEqual([{ grade: 'e10_87', name: '87', price: 178.4, said: 'Community price' }, { grade: 'diesel', name: 'Diesel', price: 182.1, said: 'JAA · 18 Dec' }]); });
});
describe('kinds', () => {
  it('has a picture for every kind, type and thing that can be asked', async () => {
    const { existsSync } = await import('node:fs'); const looks = [...KINDS, ...Object.values(TYPE_LOOK), ...Object.values(HERE_LOOK)];
    expect(looks.filter((l) => !existsSync(new URL(`../../public/icons/places/${l.icon}.svg`, import.meta.url)))).toEqual([]);
    expect([...ADD_TYPES, ...KINDS.flatMap((k) => k.types)].filter((t) => !TYPE_LOOK[t])).toEqual([]); expect(ASK_HERE.filter((h) => !HERE_LOOK[h])).toEqual([]);
  });
});
