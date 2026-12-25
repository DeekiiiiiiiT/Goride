import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api', () => ({ plugSend: vi.fn(), publicGet: vi.fn() }));
vi.mock('../authClient', () => ({ supabasePlugApp: { auth: { getSession: async () => ({ data: { session: null } }) } } }));
const kept = new Map<string, string>();
vi.stubGlobal('sessionStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
const { setPack } = await import('../app/store');
const { JM } = await import('../app/testPack');
setPack(JM);
const { changedLabel, enough, kmTo, makerLine, money, myPin, nearestFirst, openCar, telLink, whatsappLink, whereLabel } = await import('./stock');

beforeEach(() => kept.clear());

describe('how fresh', () => {
  it('asks people to call first after 14 days', () => {
    expect([0, 1, 13, 14, 15, 60, null].map(changedLabel)).toEqual(['Updated today', 'Updated yesterday', 'Updated 13 days ago', 'Updated 14 days ago', 'Call first', 'Call first', 'Call first']);
  });
});

describe('where the phone is', () => {
  const pin = (lat: string, lng: string, accuracy: string) => { kept.set('plug-lat', lat); kept.set('plug-lng', lng); kept.set('plug-accuracy', accuracy); return myPin(); };
  it('counts only a place in this country that is close enough to trust', () => {
    expect(myPin()).toBeNull();
    expect(pin('18.01', '-76.79', '20')).toEqual({ lat: 18.01, lng: -76.79 });
    expect(pin('18.01', '-76.79', '999')).toBeNull();
    expect(pin('25.76', '-80.19', '20')).toBeNull();
  });
  it('sorts nearest first, or leaves the server order', () => {
    const row = (id: string, lat: number) => ({ id, shop: { lat, lng: -76.79 } }) as never;
    const rows = [row('far', 18.4), row('near', 18.02)];
    expect(nearestFirst(rows, { lat: 18.01, lng: -76.79 }).map((r) => r.id)).toEqual(['near', 'far']);
    expect(nearestFirst(rows, null)).toBe(rows);
  });
  it('shows the parish when not known', () => {
    const shop = { lat: 18.02, lng: -76.79, parish: 'St Andrew' };
    expect(whereLabel(shop, null)).toBe('St Andrew');
    expect(whereLabel(shop, { lat: 18.01, lng: -76.79 })).toBe('1.1 km');
    expect(whereLabel({ ...shop, lat: 18.4 }, { lat: 18.01, lng: -76.79 })).toBe('43 km');
    expect(kmTo(shop, shop)).toBe(0);
  });
});

describe('numbers and words', () => {
  it('rings the right number', () => {
    expect(['876-555-0101', '(658) 555 0101', '1 876 555 0101', '555-0101', '', null, 'none'].map(telLink)).toEqual(['tel:+18765550101', 'tel:+16585550101', 'tel:+18765550101', 'tel:+18765550101', null, null, null]);
    expect(whatsappLink('6585550100')).toBe('https://wa.me/16585550100');
  });
  it('never shows J$0 for no price', () => { expect([money(null), money(4500), money(12.5)]).toEqual(['Ask for the price', 'J$4,500', 'J$12.50']); });
  it('names the maker', () => { expect([makerLine({ brand: 'NiBK', number: 'PN1' }), makerLine({ brand: null, number: 'PN1' }), makerLine({ brand: null, number: null })]).toEqual(['NiBK · PN1', 'PN1', 'No brand']); });
  it('needs 3 letters', () => { expect(['ab', 'a-b.', 'abc', '04-4'].map(enough)).toEqual([false, false, true, true]); });
  it('uses the car a signed-out person picked', async () => {
    expect(await openCar()).toBeNull();
    kept.set('plug-catalog', 'v1'); kept.set('plug-year', '2018'); kept.set('plug-make', 'Toyota'); kept.set('plug-model', 'Roomy');
    expect(await openCar()).toEqual({ variant: 'v1', year: 2018, label: '2018 Toyota Roomy' });
  });
});
