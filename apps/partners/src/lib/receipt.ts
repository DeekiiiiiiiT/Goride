import { count, day, money, time } from './format';
import type { Sale, Shop } from './types';

export type ReceiptLine = { id: string; name: string; detail: string; amount: number };
export type Receipt = {
  business: string; shop: string[]; at: string; lines: ReceiptLine[]; returned: ReceiptLine[];
  total: number; /** Only when something came back. */ after: number | null; /** Every part was undone: there is nothing to give a receipt for. */ undone: boolean;
};
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
const times = (qty: number, price: number) => Math.round(qty * Math.round(price * 100)) / 100;
const sum = (l: ReceiptLine[]) => Math.round(l.reduce((s, x) => s + x.amount * 100, 0)) / 100;

/** What the customer kept (plan §16.3, P1-6). Never cost, staff, note, SKU or shelf spot (P1-7). */
export function makeReceipt(sale: Sale, business: string, shop: Pick<Shop, 'name' | 'address' | 'parish' | 'phone'>): Receipt {
  const kept = sale.lines.filter((m) => !m.undoneAt);
  const line = (m: Sale['lines'][number], qty: number): ReceiptLine => {
    const price = m.price ?? 0;
    return { id: m.id, name: oneLine(m.item.name), detail: [m.item.partNumber && oneLine(m.item.partNumber), `${count(qty)} × ${money(price)}`].filter(Boolean).join(' · '), amount: times(qty, price) };
  };
  const lines = kept.map((m) => line(m, -m.qty));
  const returned = kept.filter((m) => Number(m.returned ?? 0) > 0).map((m) => line(m, Number(m.returned)));
  const address = oneLine(shop.address ?? '');
  const where = [address, address.toLowerCase().includes(shop.parish.toLowerCase()) ? '' : shop.parish].filter(Boolean).join(', ');
  const total = sum(lines);
  return {
    business: oneLine(business), shop: [oneLine(shop.name), where, oneLine(shop.phone ?? '')].filter(Boolean), at: `${day(sale.at)}, ${time(sale.at)}`,
    lines, returned, total, after: returned.length ? Math.round((total - sum(returned)) * 100) / 100 : null, undone: !kept.length,
  };
}

const MOST = 25;
/** The same receipt as a message. Long ones list the first 25 parts; the total is always for all of them. */
export function receiptText(r: Receipt): string {
  const list = (l: ReceiptLine[], sign = '') => [
    ...l.slice(0, MOST).map((x) => `${x.name}\n${x.detail} = ${sign}${money(x.amount)}`),
    ...(l.length > MOST ? [`and ${count(l.length - MOST)} more ${l.length - MOST === 1 ? 'part' : 'parts'}`] : []),
  ];
  return [
    [r.business, ...r.shop].join('\n'), r.at, ...list(r.lines), `Total: ${money(r.total)}`,
    ...(r.after === null ? [] : ['Returned:', ...list(r.returned, '−'), `Total after returns: ${money(r.after)}`]), 'Not a tax invoice',
  ].join('\n\n');
}
export const whatsappLink = (r: Receipt) => `https://wa.me/?text=${encodeURIComponent(receiptText(r))}`;
