import { describe, expect, it } from 'vitest';
import { groupsOf, orderLink, orderText, phoneNumber, tooLong, totalLine } from './reorder';
import type { Reorder, ReorderItem } from './types';

const item = (itemId: string, o: Partial<ReorderItem> = {}): ReorderItem => ({ itemId, name: itemId, brand: null, partNumber: null, shopId: 'h', supplierId: null, onHand: 0, lowStockAt: null, state: 'out', daysLeft: null, sold: 0, suggest: 1, cost: null, ...o });
const shop = (id: string) => ({ h: 'Half Way Tree', s: 'Spanish Town' })[id]!;

describe('Reorder', () => {
  it('the worked example adds up, and a missing cost is never 0', () => {
    const five = [[17, 3000], [34, 550], [5, 13600], [11, 4700], [6, 900]].map(([suggest, cost], n) => item(String(n), { suggest, cost }));
    expect(totalLine(five, {}, true)).toBe('5 parts · about J$194,800');
    expect(totalLine(five, { 0: 0, 1: 1 })).toBe('4 parts · J$125,650');
    expect(totalLine([...five, item('x'), item('y')], {}, true)).toBe('7 parts · about J$194,800 · 2 with no cost');
    expect(totalLine([item('x')], {})).toBe('1 part · 1 with no cost');
    expect(totalLine([item('x')], { x: 0 })).toBe('0 parts');
  });
  it('groups by supplier, the ones without last', () => {
    const r = { items: [item('a'), item('b', { supplierId: '2' }), item('c', { supplierId: '1' }), item('d', { supplierId: '2' })], suppliers: [{ id: '1', name: 'A', phone: null }, { id: '2', name: 'B', phone: null }], total: 4, ordered: 0, started: true } as Reorder;
    expect(groupsOf(r).map((g) => [g.name, g.items.map((i) => i.itemId).join()])).toEqual([['A', 'c'], ['B', 'b,d'], ['No supplier yet', 'a']]);
  });
  it('the message: one shop, two shops, symbols, no line breaks from names', () => {
    const pads = { name: 'Front brake pads', brand: 'Toyota', partNumber: '04465-52260', shopId: 'h', qty: 17 }; const plug = { name: 'Spark plug', brand: 'NGK', partNumber: 'BKR6E', shopId: 'h', qty: 34 };
    expect(orderText('Kingston Auto Imports', 'Half Way Tree Auto Supplies', [pads, plug], shop)).toBe('Hi Kingston Auto Imports, Half Way Tree Auto Supplies would like to order:\n17 × Front brake pads, Toyota, 04465-52260\n34 × Spark plug, NGK, BKR6E\nDeliver to: Half Way Tree');
    expect(orderText('K', 'B', [{ ...pads, shopId: 's' }, plug], shop)).toBe('Hi K, B would like to order:\n34 × Spark plug, NGK, BKR6E\nDeliver to: Half Way Tree\n\n17 × Front brake pads, Toyota, 04465-52260\nDeliver to: Spanish Town');
    const odd = orderText('A & B #1\n100%', 'B 🔧', [{ ...plug, brand: null }], shop);
    expect(odd.split('\n')).toHaveLength(3);
    expect(new URL(orderLink(odd, '876-555-0142')).searchParams.get('text')).toBe(odd);
  });
  it('the same chat however the phone is typed', () => {
    for (const v of ['876-555-0142', '(876) 555 0142', '+1 876 555 0142', '555 0142']) expect(orderLink('x', v)).toBe('https://wa.me/18765550142?text=x');
    for (const v of [null, '', '12345', 'call me']) { expect(phoneNumber(v)).toBeNull(); expect(orderLink('x', v)).toBe('https://wa.me/?text=x'); }
  });
  it('a long list is too much for a link', () => { expect([tooLong('x', 40), tooLong('x', 41), tooLong('x'.repeat(3000), 1), tooLong('x'.repeat(3001), 1)]).toEqual([false, true, false, true]); });
});
