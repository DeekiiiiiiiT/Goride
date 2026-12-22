import { describe, expect, it } from 'vitest';
import { makeReceipt, receiptText, whatsappLink } from './receipt';
import type { Move, Sale } from './types';

const shop = { name: 'Main shop', address: '22 Hagley Park Road', parish: 'St Andrew', phone: '876-555-0142' };
const line = (id: string, qty: number, price: number, o: Partial<Move> = {}): Move => ({ id, at: '2026-12-22T19:40:00Z', kind: 'sold', bucket: 'for_sale', qty: -qty, price, cost: 77, reason: null, note: 'secret note', shopId: 's', who: 'Kemar Reid', item: { id: `i${id}`, name: `Part ${id}`, sku: 'SKU-9', partNumber: null }, otherShopId: null, saleId: 'x', saleParts: 1, returned: 0, undoneAt: null, undoes: null, ...o });
const sale = (lines: Move[]): Sale => ({ id: 'x', at: '2026-12-22T19:40:00Z', who: 'Kemar Reid', shopId: 's', note: 'secret note', total: 0, lines, undoBlocked: null });

describe('receipt', () => {
  it('adds up with a return (plan done test 7)', () => {
    const r = makeReceipt(sale([line('1', 2, 4500, { returned: 1 }), line('2', 1, 1250.5)]), 'Half Way Tree Auto', shop);
    expect([r.total, r.after, r.undone]).toEqual([10250.5, 5750.5, false]);
    expect(r.returned).toEqual([{ id: '1', name: 'Part 1', detail: '1 × J$4,500', amount: 4500 }]);
    expect(r.at).toBe('Tue 22 Dec 2026, 2:40 pm'); expect(r.shop).toEqual(['Main shop', '22 Hagley Park Road, St Andrew', '876-555-0142']);
    expect(receiptText(r)).toContain('Total: J$10,250.50\n\nReturned:\n\nPart 1\n1 × J$4,500 = −J$4,500\n\nTotal after returns: J$5,750.50');
  });
  it('leaves undone parts off, and knows when all are undone', () => {
    const undoneAt = '2026-12-22T20:00:00Z';
    const r = makeReceipt(sale([line('1', 1, 100, { undoneAt }), line('2', 3, 19.99)]), 'B', shop); expect(r.lines.map((l) => l.id)).toEqual(['2']); expect([r.total, r.after]).toEqual([59.97, null]);
    expect(makeReceipt(sale([line('1', 1, 100, { undoneAt })]), 'B', shop).undone).toBe(true);
  });
  it('never holds cost, staff, note or SKU', () => { const r = makeReceipt(sale([line('1', 1, 100)]), 'B', shop); expect(JSON.stringify(r) + receiptText(r)).not.toMatch(/77|Kemar|secret|SKU/); });
  it('keeps odd names whole in the link, and shortens long lists but not the total', () => {
    const odd = { id: 'i', name: 'Nut & bolt #5\n+ washer', sku: 's', partNumber: 'A&B' }; const r = makeReceipt(sale([line('1', 1, 100, { item: odd })]), 'B', shop);
    expect(new URL(whatsappLink(r)).searchParams.get('text')).toContain('Nut & bolt #5 + washer\nA&B · 1 × J$100 = J$100');
    const long = receiptText(makeReceipt(sale(Array.from({ length: 30 }, (_, i) => line(String(i + 1), 1, 10))), 'B', shop)); expect(long).toContain('and 5 more parts'); expect(long).not.toContain('Part 26'); expect(long).toContain('Total: J$300');
  });
  it('does not repeat the parish or leave gaps', () => { expect(makeReceipt(sale([line('1', 1, 1)]), 'B', { ...shop, address: '1 Road, St Andrew', phone: '' }).shop).toEqual(['Main shop', '1 Road, St Andrew']); expect(makeReceipt(sale([line('1', 1, 1)]), 'B', { ...shop, address: '' }).shop[1]).toBe('St Andrew'); });
});
