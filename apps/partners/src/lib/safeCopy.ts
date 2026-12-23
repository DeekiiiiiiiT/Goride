/**
 * A second copy of what may never be lost. A phone writes localStorage to its disk about a second late, so a sale could vanish
 * when the phone died right after "Saved" (seen on a real one, plan §16.24). This store answers only once it's on the disk.
 * Every step here may fail: the first copy then counts alone, as before.
 */
const DB = 'partners-safe'; const BOX = 'lists';
const within = <T,>(ms: number, p: Promise<T>, or: T) => Promise.race([p.catch(() => or), new Promise<T>((r) => { setTimeout(() => r(or), ms); })]);
const db = () => new Promise<IDBDatabase>((done, no) => {
  const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(BOX); r.onsuccess = () => done(r.result); r.onerror = r.onblocked = () => no(r.error);
});
/** Writes what `now` says at that moment, so the last of two quick ones is right. Null removes it. */
export const safePut = (name: string, now: () => string | null) => within(3000, (async () => {
  const d = await db();
  try {
    return await new Promise<boolean>((done, no) => {
      const t = d.transaction(BOX, 'readwrite', { durability: 'strict' }); const v = now();
      if (v === null) t.objectStore(BOX).delete(name); else t.objectStore(BOX).put(v, name);
      t.oncomplete = () => done(true); t.onerror = t.onabort = () => no(t.error);
    });
  } finally { d.close(); }
})(), false);
export const safeAll = () => within(2000, (async () => {
  const d = await db();
  try {
    return await new Promise<[string, string][]>((done, no) => {
      const box = d.transaction(BOX).objectStore(BOX); const names = box.getAllKeys(); const texts = box.getAll();
      texts.onsuccess = () => done(names.result.map((n, i) => [String(n), String(texts.result[i])])); texts.onerror = () => no(texts.error);
    });
  } finally { d.close(); }
})(), []);
