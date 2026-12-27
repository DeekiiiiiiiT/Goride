import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth';
import { plugSend } from '../api';
import { COPY } from '../mineCopy';
import { keep, read } from './store';

type Copy<T> = { who: string; data: T; at: number };
/** Anything that changed what someone has says so, and every open page asks again. */
export const changed = () => window.dispatchEvent(new Event('plug-things'));

export type Mine<T> = { data: T | null; failed: boolean; /** Not signed in. */ out: boolean; saved: number | null; again: () => void; set: (next: T) => void };
/** Something of the signed-in person's own. With `copy`, the last answer opens with no signal. */
export function useMine<T>(path: string | null, copy?: string): Mine<T> {
  const { signedIn, joined, ready, cutOff, retry, session } = useAuth(); const who = session?.user?.id || '';
  const kept = useCallback(() => { const c = copy ? read<Copy<T>>(COPY + copy) : null; return c && (!who || c.who === who) ? c : null; }, [copy, who]);
  const [got, setGot] = useState<{ path: string; data: T | null; saved: number | null } | null>(null); const [turn, setTurn] = useState(0);
  const again = useCallback(() => { setGot((g) => (g?.data ? g : null)); setTurn((n) => n + 1); if (cutOff) retry(); }, [cutOff, retry]);
  useEffect(() => { const back = () => setTurn((n) => n + 1); window.addEventListener('plug-things', back); window.addEventListener('online', back); return () => { window.removeEventListener('plug-things', back); window.removeEventListener('online', back); }; }, []);
  useEffect(() => {
    if (!path) return undefined;
    const old = () => { const c = kept(); setGot((g) => (g?.data && g.path === path ? { ...g, saved: g.saved ?? c?.at ?? null } : { path, data: c?.data ?? null, saved: c?.at ?? null })); };
    if (cutOff) { old(); return undefined; }
    if (!signedIn || !joined) return undefined;
    let on = true;
    // A server that never answers counts as one that couldn't.
    let timer = 0; const slow = new Promise<never>((_, no) => { timer = window.setTimeout(() => no(new Error('slow')), 15_000); });
    void Promise.race([plugSend<T>(path, 'GET'), slow]).then((data) => { if (!on) return; if (copy) keep(COPY + copy, { who, data, at: Date.now() }); setGot({ path, data, saved: null }); }).catch(() => { if (on) old(); }).finally(() => window.clearTimeout(timer));
    return () => { on = false; window.clearTimeout(timer); };
  }, [path, copy, who, signedIn, joined, cutOff, turn, kept]);
  const mine = got?.path === path ? got : null;
  return { data: mine?.data ?? null, failed: Boolean(mine && !mine.data), out: ready && !signedIn && !cutOff, saved: mine?.saved ?? null, again, set: (data) => setGot({ path: path!, data, saved: null }) };
}
