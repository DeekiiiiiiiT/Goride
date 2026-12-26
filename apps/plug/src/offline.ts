const KEY = 'roam-plug-offline';
const STATIONS = 'roam-plug-stations';

export type CachedStation = {
  id: string;
  name: string;
  brand?: string | null;
  address?: string | null;
  lat?: number;
  lng?: number;
  pcode?: string | null;
  prices?: Record<string, unknown>;
  jaa_prices?: Record<string, { price?: unknown; price_date?: unknown } | undefined> | null;
};

export function writeStationCache(stations: CachedStation[]) {
  localStorage.setItem(STATIONS, JSON.stringify(stations));
}

export function readStationCache(): CachedStation[] {
  try {
    const rows = JSON.parse(localStorage.getItem(STATIONS) || '[]') as CachedStation[];
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

/** Weak signal never tells the page it went or came back. So: try now and then while the app is open, and when someone returns to it. */
export function nowAndThen(go: () => void, every: number) {
  const look = () => { if (document.visibilityState === 'visible' && navigator.onLine) go(); };
  const timer = window.setInterval(look, every); document.addEventListener('visibilitychange', look);
  return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', look); };
}

export type OfflineJob = { id: string; path: string; body: unknown; at: string; /** Whose it is: it's never sent for someone else who signs in on this phone. */ who?: string; /** Why the server said no. It waits for the person to put it right. */ refused?: string };
/** Kept on the phone, so a fill saved after the app opens with no signal still has its owner. Empty only once someone has signed out. */
const WHO = 'roam-plug-who';
let who = ''; try { who = localStorage.getItem(WHO) || ''; } catch { /* private mode */ }
export const whoIsIn = (userId: string) => { if (who === userId) return; who = userId; try { if (userId) localStorage.setItem(WHO, userId); else localStorage.removeItem(WHO); } catch { /* private mode */ } window.dispatchEvent(new Event('plug-waiting')); };
export const isMine = (job: OfflineJob) => !job.who || job.who === who;
const put = (jobs: OfflineJob[]) => { localStorage.setItem(KEY, JSON.stringify(jobs)); window.dispatchEvent(new Event('plug-waiting')); };

export function readQueue(): OfflineJob[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '[]') as OfflineJob[];
  } catch {
    return [];
  }
}

export function enqueue(path: string, body: unknown): OfflineJob {
  const job = { id: crypto.randomUUID(), path, body, at: new Date().toISOString(), ...(who ? { who } : {}) };
  put([...readQueue(), job]);
  return job;
}

/** What became of each fill sent since the app opened: the server's own number for it, or null when it didn't get there. */
const sent = new Map<string, Promise<string | null>>();
export function noteSent(id: string, answer: Promise<unknown>) {
  sent.set(id, answer.then((row) => (row as { id?: string } | null)?.id || null, () => null));
}
export const sentAs = (id: string): Promise<string | null> => sent.get(id) || Promise.resolve(null);

export function removeJob(id: string) {
  put(readQueue().filter((job) => job.id !== id));
}
export function refuseJob(id: string, refused: string) {
  put(readQueue().map((job) => (job.id === id ? { ...job, refused } : job)));
}
