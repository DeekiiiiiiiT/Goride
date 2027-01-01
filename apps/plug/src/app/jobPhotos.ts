import { makePhoto, PhotoProblem } from '@roam/ui/photo-file.ts';
import { FORGOT } from '../mineCopy';
import { plugSendBytes } from '../api';

/** Photos of what's wrong with a car. They stay on this phone until the order is sent. Plan: docs/plans/plug-mechanics.md §9.1, M2. */
export type JobPhoto = { /** On this phone. */ id: string; /** A small one, for the page. */ thumb: string; /** One request, one photo. */ key: string; /** Once Roam has it. */ sent?: string };
export const MOST_PHOTOS = 4;

const held = new Map<string, Uint8Array>();
/** The phone's own store. Without one (private browsing) they last as long as the app is open. */
const box = (): Promise<IDBDatabase | null> => new Promise((ok) => {
  try { const r = indexedDB.open('plug-job-photos', 1); r.onupgradeneeded = () => { r.result.createObjectStore('p'); }; r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); r.onblocked = () => ok(null); } catch { ok(null); }
});
async function inBox<T>(mode: IDBTransactionMode, what: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const db = await box(); if (!db) return null;
  return new Promise((ok) => {
    try { const r = what(db.transaction('p', mode).objectStore('p')); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); } catch { ok(null); }
  }).then((v) => { db.close(); return v as T | null; });
}
export async function keepPhoto(file: File): Promise<JobPhoto> {
  const bytes = await makePhoto(file), id = crypto.randomUUID(), small = bytes.subarray(4 + bigLength(bytes));
  held.set(id, bytes); await inBox('readwrite', (s) => s.put(bytes, id));
  let text = ''; for (const b of small) text += String.fromCharCode(b);
  return { id, key: crypto.randomUUID(), thumb: `data:${small[0] === 0xff ? 'image/jpeg' : 'image/webp'};base64,${btoa(text)}` };
}
const bigLength = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset).getUint32(0);
const bytesOf = async (id: string) => held.get(id) || await inBox<Uint8Array>('readonly', (s) => s.get(id));
/** The full picture, to look at. */
export async function pictureOf(id: string): Promise<string | null> {
  const bytes = await bytesOf(id); if (!bytes) return null;
  const big = bytes.slice(4, 4 + bigLength(bytes)); return URL.createObjectURL(new Blob([big], { type: big[0] === 0xff ? 'image/jpeg' : 'image/webp' }));
}
/** Anything not in `keep` goes. */
export async function onlyPhotos(keep: string[]) {
  for (const id of [...held.keys()]) if (!keep.includes(id)) held.delete(id);
  const all = await inBox('readonly', (s) => s.getAllKeys());
  for (const id of all || []) if (!keep.includes(String(id))) await inBox('readwrite', (s) => s.delete(id));
}
/** Sends the ones Roam doesn't have yet. `gone`: this phone doesn't have them any more, so they're left out. */
export async function sendPhotos(photos: JobPhoto[]): Promise<{ photos: JobPhoto[]; gone: number }> {
  const all = await Promise.all(photos.map(async (p) => {
    if (p.sent) return p;
    const bytes = await bytesOf(p.id); if (!bytes) return null;
    const { photo } = await plugSendBytes<{ photo: { id: string } }>('/order-photos', bytes, p.key); return { ...p, sent: photo.id };
  }));
  const here = all.filter((p): p is JobPhoto => Boolean(p)); return { photos: here, gone: photos.length - here.length };
}
export { PhotoProblem };
if (typeof window !== 'undefined') window.addEventListener(FORGOT, () => { void onlyPhotos([]); });
