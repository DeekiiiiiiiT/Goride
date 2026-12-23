import { describe, expect, it, vi } from 'vitest';
import { isGood, joinPages, KEPT_FOR, searchKept, type KeptList, type KeptPage, type KeptPart } from './kept';
import { problemOf, recordDoes, saleName } from './lateSales';
import { agoOf, askedFor, bothCopies, keptReceipt, parseWaiting, soldHere, type WaitingSale } from './waitingSales';
import type { LateLine } from './types';

// Only the plain parts are tested here: no server, no storage.
vi.mock('./api', () => ({ api: vi.fn(), ApiError: class extends Error {}, qs: () => '' })); vi.mock('./link', () => ({ isOnline: () => true }));

const part = (id: string, o: Partial<KeptPart> = {}): KeptPart => ({ id, shopId: 'm', name: `Part ${id}`, brand: null, partNumber: null, condition: 'new', price: 100, sku: `S-${id}`, barcode: null, shelfSpot: null, onHand: 5, held: 0, ...o });
const shop = (id: string) => ({ id, name: `Shop ${id}`, address: '1 Road', parish: 'Kingston', phone: '876' });
const page = (parts: KeptPage['parts'], o: Partial<KeptPage> = {}): KeptPage => ({ at: 't1', parts, next: null, shops: [shop('m')], ...o });
const list = (...p: KeptPart[]): KeptList => joinPages(null, [page(p)], 1).list;

describe('the list a device keeps', () => {
  it('joins pages, takes changes in and lets go of what is gone', () => {
    const a = joinPages(null, [page([part('1')], { at: 'first', next: '1' }), page([part('2')], { at: 'second' })], 10).list;
    expect(Object.keys(a.parts)).toEqual(['1', '2']); expect(a.at).toBe('first');
    const b = joinPages(a, [page([part('1', { onHand: 2 }), { id: '2', gone: true }], { at: 'third' })], 20);
    expect(b.changed).toBe(true); expect(b.list.parts).toEqual({ 1: part('1', { onHand: 2 }) }); expect(b.list.rec).not.toBe(a.rec);
    const c = joinPages(b.list, [page([part('1', { onHand: 2 }), { id: '9', gone: true }], { at: 'fourth' })], 30); expect(c.changed).toBe(false); expect(c.list).toMatchObject({ rec: b.list.rec, at: 'fourth', got: 30 });
  });
  it('drops the parts of a shop that closed', () => {
    const a = joinPages(null, [page([part('1'), part('2', { shopId: 'x' })], { shops: [shop('m'), shop('x')] })], 1).list;
    expect(Object.keys(joinPages(a, [page([])], 2).list.parts)).toEqual(['1']);
  });
  it('is good for 7 days', () => { expect(isGood({ got: 0 }, KEPT_FOR - 1)).toBe(true); expect(isGood({ got: 0 }, KEPT_FOR)).toBe(false); expect(isGood(null)).toBe(false); expect(isGood({ got: 500 }, 0)).toBe(true); });
  it('finds what the server finds', () => {
    const l = list(part('1', { name: 'Oil filter', brand: 'Denso', partNumber: '150-2009', barcode: '555' }), part('2', { name: 'Air filter', sku: 'AIR%1' }), part('3', { name: 'Belt', shopId: 'x' }));
    const ids = (q: string, s: string | null = 'm') => searchKept(l, q, s).items.map((i) => i.id);
    expect(ids('FILTER')).toEqual(['2', '1']); expect(ids('dens')).toEqual(['1']); expect(ids('1502')).toEqual(['1']); expect(ids('150 20')).toEqual(['1']); expect(ids('02009')).toEqual([]); expect(ids('55')).toEqual([]); expect(ids('555')).toEqual(['1']); expect(ids('%')).toEqual(['2']); expect(ids('...')).toEqual([]); expect(ids(' ')).toEqual([]); expect(ids('belt')).toEqual([]);
    expect(searchKept(l, 'air%1', 'm').exactId).toBe('2'); expect(searchKept(l, '555', 'm').exactId).toBe('1'); expect(searchKept(l, 'filter', 'm').exactId).toBeNull();
  });
  it('the exact one is among the 8, and two with one code open neither', () => {
    const many = Array.from({ length: 12 }, (_, i) => part(`a${i}`, { name: `A${i} fits HX7` })); const l = list(...many, part('z', { name: 'Zinc', sku: 'hx7' }));
    const r = searchKept(l, 'HX7', 'm'); expect(r.items).toHaveLength(8); expect(r.items[0].id).toBe('z'); expect(r.exactId).toBe('z');
    expect(searchKept(list(part('1', { barcode: '9' }), part('2', { barcode: '9' })), '9', 'm')).toMatchObject({ exactId: null, items: [{ id: '1' }, { id: '2' }] });
  });
  it('takes off what is sold and still waiting here, never below 0', () => { const l = list(part('1'), part('2')); expect(searchKept(l, 'part', 'm', { 1: 2, 2: 9 }).items.map((i) => i.onHand)).toEqual([3, 0]); });
});

const sale = (o: Partial<WaitingSale> = {}): WaitingSale => ({ key: 'k', business: 'b', shopId: 'm', lines: [{ itemId: '1', qty: 2, price: 10.1, name: 'Belt', partNumber: 'B-1' }], note: null, at: 1000, total: 20.2, ...o });
describe('sales waiting on the device', () => {
  it('says how long ago, whatever the clock did', () => { expect(agoOf({ at: 0 }, 61500)).toBe('61.5'); expect(agoOf({ at: 5000 }, 0)).toBe('0.0'); expect(Number(agoOf({ at: 0 }, 9e13))).toBe(31_536_000); });
  it('sends only what the server knows', () => expect(askedFor(sale({ problem: 'x' }))).toEqual({ shopId: 'm', lines: [{ itemId: '1', qty: 2, price: 10.1 }], note: null }));
  it('counts per part, in this business only', () => expect(soldHere([sale(), sale(), sale({ business: 'c' })], 'b')).toEqual({ 1: 4 }));
  it('reads nonsense as nothing', () => { expect(parseWaiting('{')).toEqual([]); expect(parseWaiting('{}')).toEqual([]); expect(parseWaiting('')).toEqual([]); });
  it('makes a receipt', () => expect(keptReceipt(sale(), 'Biz', shop('m'))).toMatchObject({ business: 'Biz', total: 20.2, after: null, undone: false, lines: [{ name: 'Belt', detail: 'B-1 · 2 × J$10.10', amount: 20.2 }] }));
});

const line = (o: Partial<LateLine> = {}): LateLine => ({ itemId: '1', name: 'Belt', brand: null, partNumber: null, qty: 1, price: 1, onHand: 0, held: 0, archived: false, missing: 1, ...o });
describe('sales that need attention', () => {
  it('names the worst problem and what recording does', () => {
    const at = (shopClosed: boolean, ...lines: LateLine[]) => { const s = { shopClosed, lines }; return [problemOf(s).text, recordDoes(s)]; };
    expect(at(false, line())).toEqual(['1 sold · 0 in stock', 'Recording it adds the 1 missing part to the count first.']);
    const held = line({ onHand: 2, held: 2, missing: 0 }); expect(at(false, held)[0]).toBe('Held for a customer'); expect(at(false, held)[1]).toMatch(/hold will show as missing/);
    expect(at(false, held, line({ qty: 3, onHand: 1, missing: 2 }))).toEqual(['3 sold · 1 in stock', 'Recording it adds the 2 missing parts to the count first.']);
    expect(at(false, line({ archived: true }))[0]).toBe('Archived'); expect(at(false, line({ onHand: 5, missing: 0 }))).toEqual(['Fits now', "There's enough in stock now. Recording it takes the parts off the count."]); expect(at(true, line())[0]).toBe('Shop closed');
  });
  it('names a sale by its first part', () => { expect(saleName([line()])).toBe('Belt'); expect(saleName([line(), line(), line()])).toBe('Belt and 2 more'); });
});

it('both copies: nothing lost, nothing twice, oldest first, the safe one wins', () => {
  const s = (key: string, at: number, total = 1) => ({ key, at, total }) as WaitingSale;
  expect(bothCopies([s('b', 2), s('c', 3)], [s('a', 1), s('b', 2, 9)]).map((x) => [x.key, x.total])).toEqual([['a', 1], ['b', 9], ['c', 1]]);
  expect(bothCopies([], [])).toEqual([]);
});
