import { api, ApiError, newKey, qs } from './api';
import type { Receipt } from './receipt';
import { makeReceipt } from './receipt';
import type { Shop } from './types';
import { isOnline } from './link';
import { safeAll, safePut } from './safeCopy';

/** Sales made without a connection. They leave this device only when the server has them (plan §16.20, P1-89). */
export type WaitingLine = { itemId: string; qty: number; price: number; name: string; partNumber: string | null };
export type WaitingSale = { key: string; business: string; shopId: string; lines: WaitingLine[]; note: string | null; /** When it was sold, by this device's clock. */ at: number; total: number; /** Refused for a reason that waiting won't fix. */ problem?: string };

const PRE = 'partners-sales:'; const CHANGED = 'partners-sales';
const safe = (user: string) => safePut(user, () => localStorage.getItem(PRE + user));
export const waitingRaw = (user: string) => localStorage.getItem(PRE + user) ?? '';
export function parseWaiting(raw: string): WaitingSale[] { try { const v = JSON.parse(raw || '[]') as unknown; return Array.isArray(v) ? (v as WaitingSale[]) : []; } catch { return []; } }
export const readWaiting = (user: string) => parseWaiting(waitingRaw(user));
/** False when the device has no room: what was there before stays. */
function write(user: string, list: WaitingSale[]): boolean {
  const text = JSON.stringify(list);
  try { if (list.length) localStorage.setItem(PRE + user, text); else localStorage.removeItem(PRE + user); } catch { return false; }
  if (list.length && localStorage.getItem(PRE + user) !== text) return false;
  void safe(user); window.dispatchEvent(new CustomEvent(CHANGED)); return true;
}
export function onWaiting(f: () => void) {
  const other = (e: StorageEvent) => { if (!e.key || e.key.startsWith(PRE)) f(); }; // another tab
  window.addEventListener(CHANGED, f); window.addEventListener('storage', other);
  return () => { window.removeEventListener(CHANGED, f); window.removeEventListener('storage', other); };
}
/** The same key is the same sale, so it's only ever here once. */
export async function addWaiting(user: string, s: WaitingSale): Promise<boolean> {
  if (!write(user, [...readWaiting(user).filter((x) => x.key !== s.key), s])) return false;
  await safe(user); return true; // only now may the screen say "Saved"
}
/** Both copies together. One that was sent already may come back: it goes out with the same key, and the server answers with the sale it has. */
export const bothCopies = (here: WaitingSale[], kept: WaitingSale[]) => [...kept, ...here.filter((h) => !kept.some((k) => k.key === h.key))].sort((a, b) => a.at - b.at);
/** On opening: sales this device lost from its first copy. */
export async function bringBack(): Promise<void> {
  for (const [user, text] of await safeAll()) {
    const here = readWaiting(user); const kept = parseWaiting(text);
    if (kept.some((k) => !here.some((h) => h.key === k.key))) write(user, bothCopies(here, kept));
  }
}
const change = (user: string, key: string, f: (s: WaitingSale) => WaitingSale | null) => write(user, readWaiting(user).flatMap((s) => (s.key === key ? f(s) ?? [] : s)));
export const tryAgain = (user: string, key: string) => change(user, key, ({ problem: _gone, ...s }) => s);
/** The person deleted their account: there is nobody left to send them as. */
export const dropWaiting = (user: string) => write(user, []);
/** How many of each part are sold but not sent. */
export function soldHere(list: WaitingSale[], business: string): Record<string, number> {
  const n: Record<string, number> = {}; for (const s of list) if (s.business === business) for (const l of s.lines) n[l.itemId] = (n[l.itemId] ?? 0) + l.qty; return n;
}

export const askedFor = (s: WaitingSale) => ({ shopId: s.shopId, lines: s.lines.map((l) => ({ itemId: l.itemId, qty: l.qty, price: l.price })), note: s.note });
/** A year at most, and never below 0 when this device's clock was set back. */
export const agoOf = (s: Pick<WaitingSale, 'at'>, now = Date.now()) => Math.min(31_536_000, Math.max(0, (now - s.at) / 1000)).toFixed(1);
export type SentNow = { sent: number; late: number; /** Businesses that got one. */ to: string[]; /** Where one needs attention. */ lateIn: string[]; refused: ApiError | null };
/** The real sale each one became, while the app is open: its receipt keeps opening. */
export const became = new Map<string, string>();
let sending = false;
/** Oldest first. Stops when nothing answers; a business that can't take sales now keeps its own waiting. */
export async function sendWaiting(user: string, businesses: string[]): Promise<SentNow | null> {
  if (sending) return null;
  sending = true; const r: SentNow = { sent: 0, late: 0, to: [], lateIn: [], refused: null }; const not = new Set<string>();
  try {
    for (const s of readWaiting(user).sort((a, b) => a.at - b.at)) {
      if (!isOnline()) break;
      if (s.problem || not.has(s.business) || !businesses.includes(s.business)) continue;
      try {
        const a = await api<{ saleId: string | null }>(`/b/${s.business}/sales${qs({ ago: agoOf(s) })}`, { method: 'POST', as: user, key: s.key, body: askedFor(s) });
        if (a.saleId) { became.set(s.key, a.saleId); r.sent++; } else { r.late++; r.lateIn.push(s.business); }
        change(user, s.key, () => null); if (!r.to.includes(s.business)) r.to.push(s.business);
      } catch (e) {
        const err = e instanceof ApiError ? e : new ApiError(0, 'error', '');
        if (err.status === 0 || err.status === 401 || err.status === 429 || err.status >= 500) break;
        if (err.status === 403 || err.status === 423) { not.add(s.business); r.refused = err; continue; }
        // An earlier try with other parts did save: another go is a new sale, as in the Sell sheet.
        change(user, s.key, (x) => ({ ...x, ...(err.code === 'request_changed' ? { key: newKey() } : {}), problem: err.message }));
      }
    }
  } finally { sending = false; }
  return r;
}

export function keptReceipt(s: WaitingSale, business: string, shop: Pick<Shop, 'name' | 'address' | 'parish' | 'phone'>): Receipt {
  const at = new Date(s.at).toISOString();
  return makeReceipt({ id: s.key, at, who: '', shopId: s.shopId, note: s.note, total: s.total, undoBlocked: null, lines: s.lines.map((l) => ({
    id: l.itemId, at, kind: 'sold', bucket: 'for_sale', qty: -l.qty, price: l.price, reason: null, note: null, shopId: s.shopId, who: '', item: { id: l.itemId, name: l.name, sku: '', partNumber: l.partNumber }, otherShopId: null, saleId: null, saleParts: s.lines.length, returned: null, undoneAt: null, undoes: null,
  })) }, business, shop);
}
