import { useSyncExternalStore } from 'react';
import { onlineManager } from '@tanstack/react-query';
import { publicAnonKey, supabaseUrl } from '@roam/api-client';

/** A phone can be on Wi-Fi with no internet behind it, and still say it's online. So when a request gets no answer, a small one asks if anything answers at all. */
let dead = false; let asking: Promise<void> | null = null; let again = 0; let round = 0; const told = new Set<() => void>();
export const isOnline = () => navigator.onLine && !dead;
const tell = () => { for (const f of told) f(); };
function put(v: boolean) {
  clearInterval(again); if (v) again = window.setInterval(() => void checkLink(), 5000);
  if (v !== dead) { dead = v; tell(); }
}
/** Something answered. */
export const linkWorks = () => { if (dead) put(false); };
export function checkLink(): Promise<void> {
  if (asking) return asking;
  const mine = round;
  const a = (async () => {
    if (!navigator.onLine) return;
    const stop = new AbortController(); const id = setTimeout(() => stop.abort(), 5000);
    try { await fetch(`${supabaseUrl}/auth/v1/health`, { headers: { apikey: publicAnonKey }, cache: 'no-store', signal: stop.signal }); if (mine === round) put(false); } catch { if (mine === round) put(navigator.onLine); } finally { clearTimeout(id); }
  })().finally(() => { if (asking === a) asking = null; });
  asking = a; return a;
}
const watch = (cb: () => void) => { told.add(cb); return () => { told.delete(cb); }; };
// The connection changed: what an older question finds out no longer counts.
const changed = () => { round++; asking = null; put(false); tell(); };
window.addEventListener('online', () => { changed(); void checkLink(); }); window.addEventListener('offline', changed);
onlineManager.setEventListener((set) => watch(() => set(isOnline()))); onlineManager.setOnline(isOnline());
export const useOnline = () => useSyncExternalStore(watch, isOnline);
