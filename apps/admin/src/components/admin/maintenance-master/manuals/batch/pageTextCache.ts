/**
 * BU-ENG-74 (2 Dec, owner: "this whole thing will take about 4 hours") — the text of a stored book page, kept in this
 * browser (IndexedDB) once read. Fetching each one-page PDF is the slow part of "Check every model"; a page's text
 * never changes (the stored PDF is fixed), so a second check of a model — after a reader fix, or after a reload —
 * reads its pages from here. Nothing is sent anywhere; a browser without IndexedDB just reads from the server.
 */
const DB = "roam-manual-pages";
const STORE = "text";

let opening: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  if (opening) return opening;
  opening = new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return opening;
}

const keyOf = (manualId: string, page: number) => `${manualId}:${page}`;

export async function cachedPageText(manualId: string, page: number): Promise<string | null> {
  const db = await open();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const req = db.transaction(STORE, "readonly").objectStore(STORE).get(keyOf(manualId, page));
      req.onsuccess = () => resolve(typeof req.result === "string" ? req.result : null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function savePageText(manualId: string, page: number, text: string): Promise<void> {
  const db = await open();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(text, keyOf(manualId, page));
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
