import { count, money, plural } from './format';
import type { ReorderItem, Reorder } from './types';

/** The number a WhatsApp link needs. The same rule as the server's (supabase/functions/partners/input.ts). */
export function phoneNumber(raw: string | null): string | null {
  const v = (raw ?? '').trim();
  if (!/^\+?[\d\s().-]+$/.test(v)) return null;
  const d = v.replace(/\D/g, '');
  const full = v.startsWith('+') ? d : d.length === 7 ? `1876${d}` : d.length === 10 ? `1${d}` : d.length === 11 && d.startsWith('1') ? d : '';
  if (full.startsWith('1')) return /^1[2-9]\d{9}$/.test(full) ? full : null;
  return /^[2-9]\d{7,14}$/.test(full) ? full : null;
}

export type Amounts = Record<string, number>;
export const amountOf = (i: ReorderItem, a: Amounts) => a[i.itemId] ?? i.suggest;
export type Group = { id: string | null; name: string; phone: string | null; items: ReorderItem[] };
/** One group for each supplier by name, then the parts without one. The server's order holds inside each. */
export function groupsOf(r: Reorder): Group[] {
  const groups: Group[] = r.suppliers.map((s) => ({ id: s.id, name: s.name, phone: s.phone, items: r.items.filter((i) => i.supplierId === s.id) }));
  const rest = r.items.filter((i) => !r.suppliers.some((s) => s.id === i.supplierId));
  return [...groups, { id: null, name: 'No supplier yet', phone: null, items: rest }].filter((g) => g.items.length);
}
/** "5 parts · about J$194,800 · 2 with no cost". A missing cost is never 0 (P1-28). */
export function totalLine(items: ReorderItem[], a: Amounts, about = false): string {
  const on = items.filter((i) => amountOf(i, a) > 0); const known = on.filter((i) => i.cost !== null); const missing = on.length - known.length;
  const sum = known.reduce((s, i) => s + Math.round(i.cost! * 100) * amountOf(i, a), 0) / 100;
  return [plural(on.length, 'part'), known.length ? `${about ? 'about ' : ''}${money(sum)}` : null, missing ? `${count(missing)} with no cost` : null].filter(Boolean).join(' · ');
}

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
/** The message a supplier gets. Never a cost (plan §16.8, O2). Two shops: one list for each. */
export function orderText(supplier: string, business: string, items: { name: string; brand: string | null; partNumber: string | null; shopId: string; qty: number }[], shopName: (id: string) => string): string {
  const shops = [...new Set(items.map((i) => i.shopId))].sort((a, b) => shopName(a).localeCompare(shopName(b)));
  const lists = shops.map((s) => [...items.filter((i) => i.shopId === s).map((i) => `${i.qty} × ${[i.name, i.brand, i.partNumber].filter(Boolean).map((v) => oneLine(v!)).join(', ')}`), `Deliver to: ${oneLine(shopName(s))}`].join('\n'));
  return `Hi ${oneLine(supplier)}, ${oneLine(business)} would like to order:\n${lists.join('\n\n')}`;
}
/** WhatsApp links stop working when they're very long. */
export const tooLong = (text: string, parts: number) => parts > 40 || text.length > 3000;
export const orderLink = (text: string, phone: string | null) => `https://wa.me/${phoneNumber(phone) ?? ''}?text=${encodeURIComponent(text)}`;
