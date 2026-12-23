import { api, qs } from './api';
import type { Condition, Item, Me } from './types';

/** The parts list this device keeps, to sell from without a connection (plan §16.20, P1-90 and P1-91). Never a cost, supplier or customer. */
export type KeptPart = { id: string; shopId: string; name: string; brand: string | null; partNumber: string | null; condition: Condition; price: number; sku: string; barcode: string | null; shelfSpot: string | null; onHand: number; held: number };
export type KeptShop = { id: string; name: string; address: string; parish: string; phone: string };
export type KeptList = { rec: string; /** The server's time: what to ask from next. */ at: string; /** This device's time. */ got: number; shops: KeptShop[]; parts: Record<string, KeptPart> };
export type KeptPage = { at: string; parts: (KeptPart | { id: string; gone: true })[]; next: string | null; shops: KeptShop[] };
export type Found = { items: Item[]; exactId: string | null };

export const KEPT_FOR = 7 * 86400000;
export const isGood = (l: Pick<KeptList, 'got'> | null | undefined, now = Date.now()) => !!l && now - l.got < KEPT_FOR;

// ─── Just the list, no storage ───────────────────────────────────────────────
/** What came since the last time, put into the list. A new list object only when something in it changed. */
export function joinPages(old: KeptList | null, pages: KeptPage[], got: number): { list: KeptList; changed: boolean } {
  const last = pages[pages.length - 1]; const shops = last.shops; const open = new Set(shops.map((s) => s.id));
  const rows = pages.flatMap((p) => p.parts); const parts: Record<string, KeptPart> = {}; let changed = !old || JSON.stringify(old.shops) !== JSON.stringify(shops);
  for (const p of Object.values(old?.parts ?? {})) if (open.has(p.shopId)) parts[p.id] = p; else changed = true;
  for (const p of rows) {
    if ('gone' in p) { if (parts[p.id]) { delete parts[p.id]; changed = true; } }
    else if (open.has(p.shopId) && JSON.stringify(parts[p.id]) !== JSON.stringify(p)) { parts[p.id] = p; changed = true; }
  }
  // The first page's time: what changed while the others were on their way is asked for again.
  return { list: { rec: changed ? crypto.randomUUID() : old!.rec, at: pages[0].at, got, shops, parts }, changed };
}
const number = (s: string | null) => (s ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
/** A kept part as the rest of the app knows one. `sold`: sales of it still waiting here. */
export const asItem = (p: KeptPart, sold = 0): Item => ({
  id: p.id, shopId: p.shopId, name: p.name, brand: p.brand, partNumber: p.partNumber, condition: p.condition, partType: null, price: p.price, shelfSpot: p.shelfSpot, sku: p.sku, barcode: p.barcode,
  lowStockAt: null, onHand: Math.max(0, p.onHand - sold), faulty: 0, held: p.held, linked: false, archived: false, updatedAt: '', photo: null,
});
/** Finds what the server's own search finds (`list_stock`). */
export function searchKept(list: Pick<KeptList, 'parts'>, words: string, shop: string | null, sold: Record<string, number> = {}, limit = 8): Found {
  const q = words.trim(); if (!q) return { items: [], exactId: null };
  const low = q.toLowerCase(); const num = number(q); const has = (s: string | null) => !!s && s.toLowerCase().includes(low);
  const all = Object.values(list.parts).filter((p) => !shop || p.shopId === shop);
  const exact = all.filter((p) => p.sku.toUpperCase() === q.toUpperCase() || p.barcode === q); const one = exact.length === 1 ? exact[0] : null;
  const hits = all.filter((p) => has(p.name) || has(p.brand) || has(p.sku) || p.barcode === q || (!!num && number(p.partNumber).startsWith(num)))
    .sort((a, b) => { const x = a.name.toLowerCase(); const y = b.name.toLowerCase(); return x < y ? -1 : x > y ? 1 : a.id < b.id ? -1 : 1; }).slice(0, limit);
  // A short code can match many parts; the one it belongs to is always among them.
  if (one && !hits.includes(one)) hits.splice(0, hits.length, one, ...hits.slice(0, limit - 1));
  return { items: hits.map((p) => asItem(p, sold[p.id])), exactId: one?.id ?? null };
}

// ─── Kept on the device ──────────────────────────────────────────────────────
const META = 'partners-kept:'; const ME = 'partners-me:';
export const keptKey = (user: string, business: string) => `${user}:${business}`;
type Meta = { rec: string; at: string; got: number };
const readJson = <T>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') as T | null; } catch { return null; } };
const writeJson = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full: the list still works until the app closes */ } };

let base: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  base ??= new Promise<IDBDatabase>((done, no) => {
    const r = indexedDB.open('partners-kept', 1); r.onupgradeneeded = () => r.result.createObjectStore('lists');
    r.onsuccess = () => { r.result.onclose = () => { base = null; }; r.result.onversionchange = () => { r.result.close(); base = null; }; done(r.result); }; r.onerror = () => no(r.error); r.onblocked = () => no(new Error('blocked'));
  }).catch((e) => { base = null; throw e; });
  return base;
}
async function store<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((done, no) => { const t = db.transaction('lists', mode); const r = f(t.objectStore('lists')); t.oncomplete = () => done(r.result); t.onerror = () => no(t.error); t.onabort = () => no(t.error); });
}

/** `null` = looked, and there is none. */
const lists = new Map<string, KeptList | null>(); const told = new Set<() => void>(); let wiped = 0;
const tell = () => { for (const f of told) f(); };
export const onKept = (f: () => void) => { told.add(f); return () => { told.delete(f); }; };
export const keptNow = (key: string) => lists.get(key);
const loading = new Map<string, Promise<KeptList | null>>();
export function loadKept(key: string): Promise<KeptList | null> {
  if (lists.has(key)) return Promise.resolve(lists.get(key)!);
  const going = loading.get(key); if (going) return going;
  const was = wiped;
  const p = (async () => {
    const l = await store<KeptList | undefined>('readonly', (s) => s.get(key)).catch(() => undefined); const m = readJson<Meta>(META + key);
    if (was === wiped && !lists.has(key)) { lists.set(key, l ? { ...l, ...(m?.rec === l.rec ? { at: m.at, got: m.got } : {}) } : null); tell(); }
    return lists.get(key) ?? null;
  })().finally(() => loading.delete(key));
  loading.set(key, p); return p;
}

/** Something changed on the server: the device's list asks for it. */
export const SAVED = 'partners-saved';
export const tellSaved = () => window.dispatchEvent(new CustomEvent(SAVED));

const syncing = new Map<string, Promise<void>>();
/** Asks for what changed, or for everything when there's no list or it's too old. One at a time. */
export function syncKept(user: string, business: string): Promise<void> {
  const key = keptKey(user, business); const going = syncing.get(key); if (going) return going;
  const p: Promise<void> = (async () => {
    const was = wiped; const old = await loadKept(key);
    const get = async (since: string | null) => {
      const pages: KeptPage[] = []; let after: string | null = null;
      do { const page: KeptPage = await api<KeptPage>(`/b/${business}/kept-parts${qs({ since, after })}`, { as: user }); pages.push(page); after = page.next; } while (after);
      return pages;
    };
    let from = isGood(old) ? old : null; let pages = await get(from?.at ?? null);
    // A shop opened again: its parts didn't change, so they wouldn't come by themselves.
    if (from && pages[pages.length - 1].shops.some((s) => !from!.shops.some((o) => o.id === s.id))) { from = null; pages = await get(null); }
    if (was !== wiped) return; // signed out meanwhile
    const { list, changed } = joinPages(from, pages, Date.now()); lists.set(key, list); tell();
    if (changed) await store('readwrite', (s) => s.put(list, key));
    if (was !== wiped) { await store('readwrite', (s) => s.delete(key)); return; }
    writeJson(META + key, { rec: list.rec, at: list.at, got: list.got } satisfies Meta);
  })().finally(() => { if (syncing.get(key) === p) syncing.delete(key); });
  syncing.set(key, p); return p;
}
/** Signed out, or no longer in a business: the parts go. `keep` = the businesses this person is still in. */
export function wipeKept(user?: string, keep: string[] = []) {
  const pre = user ? `${user}:` : ''; const goes = (k: string) => k.startsWith(pre) && !keep.includes(k.slice(pre.length));
  const mine = [...lists.keys(), ...syncing.keys()].filter(goes); if (mine.length || !keep.length) wiped++;
  for (const k of mine) { lists.delete(k); syncing.delete(k); }
  for (const k of Object.keys(localStorage)) if ((k.startsWith(META) && goes(k.slice(META.length))) || (!keep.length && k.startsWith(ME + (user ?? '')))) localStorage.removeItem(k);
  if (mine.length) tell();
  void (async () => { for (const k of await store<IDBValidKey[]>('readonly', (s) => s.getAllKeys())) if (goes(String(k))) await store('readwrite', (s) => s.delete(k)); })().catch(() => undefined);
}

// ─── Who this is, to open without a connection ───────────────────────────────
type KeptMe = { me: Me; got: number };
export function keepMe(me: Me) {
  wipeKept(me.id, me.businesses.map((b) => b.id));
  // A Roam role is never taken from the device.
  if (me.businesses.length) writeJson(ME + me.id, { me: { ...me, roamRole: null }, got: Date.now() } satisfies KeptMe); else localStorage.removeItem(ME + me.id);
}
export function keptMe(user: string): Me | null { const k = readJson<KeptMe>(ME + user); return k && isGood(k) ? k.me : null; }
