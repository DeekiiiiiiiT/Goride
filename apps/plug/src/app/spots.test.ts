import { describe, expect, it, vi } from 'vitest';
vi.mock('../api', () => ({ publicGet: vi.fn(), plugSend: vi.fn() }));
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
const { filtersOn, fuelSigns, nearbyPath, readFind, seenFrom, writeFind } = await import('./spots');
const { asksBrand, brandsOf, learnKinds, KINDS, TYPE_LOOK, ADD_TYPES, ASK_HERE, HERE_LOOK } = await import('./kinds');
const { JM } = await import('./testPack');

const find = (s: string) => readFind(new URLSearchParams(s));
const spot = (id: string, lat: number, more = {}) => ({ id, name: id, type: 'atm', lat, lng: -76.79, address: null, area: null, country: 'JM', phone: null, shop: false, hours: null, has: [], prices: {}, price_updated_at: null, ...more });

describe('what to look for lives in the address', () => {
  it('reads it, and leaves out what it does not know', () => { expect(find('show=food,nonsense&open=1&far=2000&must=atm,x')).toEqual({ show: ['food'], open: true, far: 2000, must: ['atm'] }); expect(filtersOn(find('show=food&open=1&far=2000&must=atm'))).toBe(2); });
  it('writes it back the same, and drops the picked pin', () => { expect(writeFind(new URLSearchParams('p=1&open=1&x=2'), { show: ['atm'], open: false, far: 0, must: [] }).toString()).toBe('x=2&show=atm'); });
});
describe('the question to the server', () => {
  it('never carries the exact place', () => { const path = nearbyPath('JM', { lat: 18.012377, lng: -76.797713 }, find('show=atm&far=500')); expect(path).toBe('/nearby?country=JM&lat=18.01&lng=-76.80&types=atm&metres=10900&has=atm'); });
  it('asks for the everyday things when nothing is picked', () => { const path = nearbyPath('JM', { lat: 18, lng: -77 }, find('')); expect(path).toContain('gas_station'); expect(path).toContain('taxi_stand'); expect(nearbyPath('JM', { lat: 18, lng: -77 }, find('show=nothing'))).toBe(path); });
});
describe('the list', () => {
  it('is nearest first, within reach, and open when asked', () => {
    const rows = [spot('far', 18.05), spot('near', 18.012), spot('shut', 18.011, { hours: { mon: null, tue: ['08:00', '09:00'] } }), spot('always', 18.013, { hours: Object.fromEntries(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((d) => [d, ['00:00', '24:00']])) })];
    const here = { lat: 18.01, lng: -76.79 };
    expect(seenFrom(rows, here, find(''), JM).map((s) => s.id)).toEqual(['shut', 'near', 'always']);
    expect(seenFrom(rows, here, find('far=6000'), JM).map((s) => s.id)).toEqual(['shut', 'near', 'always', 'far']);
    expect(seenFrom(rows, here, find('open=1'), JM).map((s) => s.id)).toEqual(['always']);
  });
  it('shows pump prices with who said so', () => { expect(fuelSigns({ prices: { e10_87: 178.4 }, jaa_prices: { diesel: { price: 182.1, price_date: '2026-12-18' } }, price_updated_at: null })).toMatchObject([{ grade: 'e10_87', name: '87', price: 178.4, said: 'Community price' }, { grade: 'diesel', name: 'Diesel', price: 182.1, said: 'JAA · 18 Dec' }]); });
});
describe('kinds from Dominion', () => {
  it('a new kind, its filter and its bank show up; what the app knows is not changed', () => {
    const [first, ...rest] = [...ADD_TYPES]; const atm = { ...TYPE_LOOK.atm };
    learnKinds({ placeTypes: [...[first, ...rest].map((slug, sort) => ({ slug, label: 'x', icon: null, category_code: '1', sort, plug_add: slug !== 'parking', needs_brand: slug === 'atm', brand_label: 'Bank' })), { slug: 'ice_rink', label: 'Ice rink', icon: 'soap', category_code: '1.4', sort: 1, plug_add: true }], categories: [{ code: '1.4', group_code: '1' }], groups: [{ code: '1', slug: 'road_auto' }], brands: [{ name: 'NCB', logo_url: null, place_types: ['atm'] }], plugChips: [{ chip: "ice", placeType: 'ice_rink', label: 'Ice rinks' }] });
    expect(TYPE_LOOK.ice_rink).toEqual({ label: 'Ice rink', icon: 'soap', tint: 'orange' }); expect(TYPE_LOOK.atm).toEqual(atm); expect(KINDS.find((k) => k.id === 'ice_rink')).toMatchObject({ label: 'Ice rinks', types: ['ice_rink'] });
    expect(ADD_TYPES.slice(-2)).toEqual(['ice_rink', 'other_place']); expect(ADD_TYPES).not.toContain('parking'); expect([asksBrand('atm'), asksBrand('shop'), brandsOf('atm')]).toEqual(['Bank', '', [{ name: 'NCB', logo: null }]]);
    const n = KINDS.length; learnKinds(null); learnKinds({}); expect(KINDS.length).toBe(n);
    const all = [first, ...rest, 'gas_station', 'toll_plaza'].map((slug, sort) => ({ slug, label: 'x', icon: null, category_code: '1', sort }));
    learnKinds({ placeTypes: all.map((t) => (t.slug === 'atm' ? { ...t, active: false } : t)) }); expect(KINDS.some((k) => k.id === 'atm')).toBe(false); expect(KINDS.some((k) => k.id === 'fuel')).toBe(true);
    learnKinds({ placeTypes: all.filter((t) => t.slug !== 'tyre_shop') }); expect(KINDS.some((k) => k.id === 'air')).toBe(true);
    learnKinds({ placeTypes: all }); expect(KINDS.some((k) => k.id === 'atm')).toBe(true);
    learnKinds({ placeTypes: Object.keys(TYPE_LOOK).filter((t) => t !== 'ice_rink').map((slug, sort) => ({ slug, label: 'x', icon: null, category_code: '1', sort })) }); delete TYPE_LOOK.ice_rink; ADD_TYPES.splice(0, ADD_TYPES.length, first, ...rest);
  });
});
describe('kinds', () => {
  it('has a picture for every kind, type and thing that can be asked', async () => {
    const { existsSync } = await import('node:fs'); const looks = [...KINDS, ...Object.values(TYPE_LOOK), ...Object.values(HERE_LOOK)];
    expect(looks.filter((l) => !existsSync(new URL(`../../public/icons/places/${l.icon}.svg`, import.meta.url)))).toEqual([]);
    expect([...ADD_TYPES, ...KINDS.flatMap((k) => k.types)].filter((t) => !TYPE_LOOK[t])).toEqual([]); expect(ASK_HERE.filter((h) => !HERE_LOOK[h])).toEqual([]);
  });
});
