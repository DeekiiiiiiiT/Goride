/**
 * Hand over and take back, kept on the device while they are being done. Photos, numbers and signatures are saved
 * here first and sent when there is signal, each change once. Cleared when the job is done, and on sign out.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { doRental, RentalFail, sendRentalFile, type AgreementRead, type Handover, type Mark, type Rental } from '../../services/rentalsService';
import type { Paid } from './RentalMoneySheets';

export const SIDES = ['front', 'back', 'left', 'right', 'inside', 'dashboard'] as const;
export type Side = (typeof SIDES)[number];
export const SIDE_NAME: Record<Side, string> = { front: 'Front', back: 'Back', left: 'Left', right: 'Right', inside: 'Inside', dashboard: 'Dashboard' };
/** A picture on the device (`blob`), on the server (`file`), or both. */
export type Pic = { file?: string; blob?: Blob; url?: string; sent?: boolean };
export type CheckMark = Omit<Mark, 'file' | 'fileUrl'> & { pic?: Pic | null };
export type Damage = { id: string; place: string; note: string; pic: Pic; come: boolean; amount: string; x: number; y: number };
export type Signed = { renterId: string; name: string; pic: Pic; at: string; textMark: string };
export type Draft = {
  rental?: { on: boolean; amount: string; paid: Paid }; deposit?: { on: boolean; amount: string; paid: Paid }; allow?: string;
  at?: string | null; timeReason?: string; changed?: Record<string, { amountMinor: number; reason: string }>; nextUse?: 'ready' | 'clean' | 'shop' | null; kmIsRight?: boolean;
};
export type Check = {
  key: string; id: string; vehicleId: string; kind: 'out' | 'in'; step: number; km: string; fuel: number | null; photos: Partial<Record<Side, Pic>>; marks: CheckMark[]; damage: Damage[]; signed: Signed[]; draft: Draft; agreement?: AgreementRead;
  dirty: boolean; rev: number; /** The one send being tried: the same id until a clear answer. */ sending?: { id: string; rev: number };
};
type State = { check: Check | null; waiting: boolean; problem: RentalFail | null };

const DB = 'roam-rental-checks', STORE = 'checks';
function open(): Promise<IDBDatabase> {
  return new Promise((yes, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'key' });
    r.onsuccess = () => yes(r.result);
    r.onerror = () => no(r.error);
    r.onblocked = () => no(new Error('blocked'));
  });
}
async function onDisk<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  let db: IDBDatabase | undefined;
  try {
    db = await open();
    const tx = db.transaction(STORE, mode), req = f(tx.objectStore(STORE));
    return await new Promise<T>((yes, no) => {
      tx.oncomplete = () => yes(req.result);
      tx.onerror = tx.onabort = () => no(tx.error);
    });
  } catch {
    // Storage off or full: the job still works while this page is open.
    return undefined;
  } finally {
    db?.close();
  }
}

const states = new Map<string, State>();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());
const put = (key: string, next: Partial<State>) => {
  states.set(key, { ...(states.get(key) ?? { check: null, waiting: false, problem: null }), ...next });
  tell();
};
const clean = (p: Pic | undefined | null): Pic | undefined => (p ? { file: p.file, blob: p.blob, sent: p.sent } : undefined);
const view = (p: Pic | undefined | null): Pic | undefined => (p ? { ...p, url: p.blob ? URL.createObjectURL(p.blob) : p.url } : undefined);
/** Links to pictures don't last, so they are made again from the picture itself. */
const kept = (c: Check): Check => ({
  ...c, photos: Object.fromEntries(Object.entries(c.photos).map(([k, p]) => [k, clean(p)])), marks: c.marks.map((m) => ({ ...m, pic: clean(m.pic) })), damage: c.damage.map((d) => ({ ...d, pic: clean(d.pic)! })), signed: c.signed.map((s) => ({ ...s, pic: clean(s.pic)! })),
});
const opened = (c: Check, server?: Check): Check => {
  const link = (p: Pic | undefined | null, alike?: Pic | null) => { const v = view(p); return v && !v.url && alike?.file === v.file ? { ...v, url: alike?.url } : v; };
  return {
    ...c, photos: Object.fromEntries(Object.entries(c.photos).map(([k, p]) => [k, link(p, server?.photos[k as Side])])), marks: c.marks.map((m) => ({ ...m, pic: link(m.pic, server?.marks.find((x) => x.id === m.id)?.pic) })),
    damage: c.damage.map((d) => ({ ...d, pic: link(d.pic, server?.damage.find((x) => x.id === d.id)?.pic)! })), signed: c.signed.map((s) => ({ ...s, pic: link(s.pic, server?.signed.find((x) => x.renterId === s.renterId)?.pic)! })),
  };
};

export const checkKey = (id: string, vehicleId: string, kind: 'out' | 'in') => `${id}:${vehicleId}:${kind}`;
const liveHandover = (r: Rental, vehicleId: string, kind: 'out' | 'in') => r.handovers.find((h) => h.kind === kind && h.car.id === vehicleId && !h.undoneAt && !h.doneAt);

function fromServer(r: Rental, vehicleId: string, kind: 'out' | 'in'): Check {
  const h: Handover | undefined = liveHandover(r, vehicleId, kind);
  const { damage, ...draft } = (h?.draft ?? {}) as Draft & { damage?: Array<Omit<Damage, 'pic'> & { file?: string; fileUrl?: string }> };
  const went = r.handovers.find((x) => x.kind === 'out' && x.doneAt && !x.undoneAt && x.car.id === vehicleId);
  const before = kind === 'in' ? went?.marks : vehicleId === r.car.id ? r.lastMarks : [];
  const marks = (h?.marks?.length ? h.marks : (before ?? []).map((m) => ({ ...m, old: true }))).map(({ file, fileUrl, ...m }) => ({ ...m, pic: file ? { file, url: fileUrl, sent: true } : null }));
  return {
    key: checkKey(r.id, vehicleId, kind), id: r.id, vehicleId, kind, step: h?.step ?? 1, km: h?.km == null ? '' : String(h.km), fuel: h?.fuelEighths ?? null,
    photos: Object.fromEntries((h?.photos ?? []).filter((p) => p.side && (SIDES as readonly string[]).includes(p.side)).map((p) => [p.side!, { file: p.file, url: p.fileUrl, sent: true }])),
    marks, damage: (damage ?? []).map(({ file, fileUrl, ...d }) => ({ ...d, pic: { file, url: fileUrl, sent: true } })),
    signed: (h?.signatures ?? []).map((s) => ({ renterId: s.renterId, name: s.name, at: s.at, textMark: s.textMark ?? '', pic: { file: s.file, url: s.fileUrl, sent: true } })), draft, dirty: false, rev: 0,
  };
}

async function begin(r: Rental, vehicleId: string, kind: 'out' | 'in') {
  const server = fromServer(r, vehicleId, kind), local = await onDisk<Check>('readonly', (s) => s.get(server.key));
  if (states.get(server.key)?.check) return;
  put(server.key, { check: local?.dirty ? opened(local, server) : { ...server, agreement: local?.agreement } });
  if (local?.dirty) void send(server.key);
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();
/** Saves a change on the device and sends it soon after. */
export function changeCheck(key: string, change: Partial<Check> | ((c: Check) => Partial<Check>), quiet = false) {
  const c = states.get(key)?.check;
  if (!c) return;
  const next: Check = { ...c, ...(typeof change === 'function' ? change(c) : change), ...(quiet ? {} : { dirty: true, rev: c.rev + 1 }) };
  put(key, { check: next, ...(quiet ? {} : { problem: null }) });
  void onDisk('readwrite', (s) => s.put(kept(next)));
  if (quiet) return;
  clearTimeout(timers.get(key));
  timers.set(key, setTimeout(() => void send(key), 700));
}
export async function endCheck(key: string) {
  clearTimeout(timers.get(key));
  states.delete(key);
  await onDisk('readwrite', (s) => s.delete(key));
}

async function up(p: Pic | null | undefined): Promise<string | undefined> {
  if (!p) return undefined;
  if (!p.file && p.blob) p.file = (await sendRentalFile(new File([p.blob], 'photo', { type: p.blob.type || 'image/jpeg' }))).file;
  return p.file;
}
const running = new Map<string, Promise<boolean>>();
/** Sends what is waiting. True once the server has all of it. */
export function send(key: string): Promise<boolean> {
  const now = running.get(key);
  if (now) return now;
  const job = sendNow(key).finally(() => running.delete(key));
  running.set(key, job);
  return job;
}
async function sendNow(key: string): Promise<boolean> {
  for (let turn = 0; turn < 6; turn++) {
    const c = states.get(key)?.check;
    if (!c) return false;
    if (!c.dirty) return true;
    try {
      // Each picture goes up once; its name is written on the picture, so a later try skips it.
      for (const p of [...Object.values(c.photos), ...c.marks.map((m) => m.pic), ...c.damage.map((d) => d.pic), ...c.signed.map((s) => s.pic)]) await up(p);
      const latest = states.get(key)?.check;
      if (!latest) return false;
      if (latest.rev !== c.rev) continue;
      const tried = c.sending?.rev === c.rev ? c.sending : { id: crypto.randomUUID(), rev: c.rev };
      changeCheck(key, { sending: tried }, true);
      const fresh = SIDES.filter((s) => c.photos[s]?.file && !c.photos[s]!.sent);
      await doRental('step', tried.id, {
        id: c.id, vehicleId: c.vehicleId, kind: c.kind, step: c.step, fuelEighths: c.fuel, km: c.km ? Number(c.km) : null,
        marks: c.marks.map(({ pic, ...m }) => ({ ...m, ...(pic?.file ? { file: pic.file } : {}) })), signatures: c.signed.map(({ pic, ...s }) => ({ ...s, file: pic.file })), photos: fresh.map((side) => ({ side, file: c.photos[side]!.file })),
        draft: { ...c.draft, damage: c.damage.map(({ pic, ...d }) => ({ ...d, file: pic.file })) },
      });
      for (const s of fresh) if (c.photos[s]) c.photos[s]!.sent = true;
      const after = states.get(key)?.check;
      if (!after) return false;
      const same = after.rev === c.rev;
      changeCheck(key, { sending: undefined, dirty: !same }, true);
      put(key, { waiting: false, problem: null });
      if (same) return true;
    } catch (e) {
      const fail = e instanceof RentalFail ? e : new RentalFail(e instanceof Error ? e.message : 'It did not send.', 'fault');
      const wait = fail.code === 'net' || fail.code === 'fault';
      if (!wait) changeCheck(key, { sending: undefined }, true);
      put(key, { waiting: wait, problem: wait ? null : fail });
      return false;
    }
  }
  return false;
}

/** Sends anything left on this device from before: runs while Rentals is open. */
export function useSendWaiting() {
  useEffect(() => {
    const all = async () => {
      for (const c of (await onDisk<Check[]>('readonly', (s) => s.getAll())) ?? []) {
        if (!states.get(c.key)?.check) {
          if (!c.dirty) continue;
          put(c.key, { check: opened(c) });
        }
        if (states.get(c.key)?.check?.dirty) void send(c.key);
      }
    };
    void all();
    const t = setInterval(() => navigator.onLine !== false && [...states].some(([, s]) => s.waiting) && void all(), 15_000);
    window.addEventListener('online', all);
    return () => { clearInterval(t); window.removeEventListener('online', all); };
  }, []);
}
export function clearChecks() {
  states.clear();
  try { indexedDB.deleteDatabase(DB); } catch { /* No storage on this device: nothing was kept. */ }
}

const watch = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
const none: State = { check: null, waiting: false, problem: null };
export function useCheck(rental: Rental, vehicleId: string | null, kind: 'out' | 'in') {
  const key = vehicleId ? checkKey(rental.id, vehicleId, kind) : '';
  const state = useSyncExternalStore(watch, () => states.get(key) ?? none, () => none);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (vehicleId && !states.get(key)?.check) void begin(rental, vehicleId, kind).then(() => setTick((n) => n + 1));
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps -- starts once for each car; later copies of the rental must not replace what is being typed
  return { ...state, key, change: (c: Partial<Check> | ((x: Check) => Partial<Check>)) => changeCheck(key, c) };
}
export const sixTaken = (c: Check | null) => Boolean(c && SIDES.every((s) => c.photos[s]));
export const unsent = (p?: Pic | null) => Boolean(p && !p.file);
