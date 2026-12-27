import { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../auth';
import { plugSend } from '../api';
import { errText, useSend } from './account';
import { toast } from './parts';
import type { Bus } from './buses';
import type { Spot } from './spots';
import type { Trip } from './trips';

type Kept = { places: Spot[]; routes: Trip[]; buses: Bus[] };
const LIST = { place: 'places', route: 'routes', bus: 'buses' } as const;
export type SavedKind = keyof typeof LIST;
export const without = (kept: Kept, kind: SavedKind, id: string) => ({ ...kept, [LIST[kind]]: (kept[LIST[kind]] as { id: string }[]).filter((r) => r.id !== id) }) as Kept;
export function useSavedThings() {
  const { signedIn, joined, cutOff, retry } = useAuth(); const [kept, setKept] = useState<Kept | null>(null); const [failed, setFailed] = useState(false); const [turn, setTurn] = useState(0);
  const again = useCallback(() => { setFailed(false); setTurn((n) => n + 1); }, []);
  useEffect(() => { window.addEventListener('plug-things', again); window.addEventListener('online', again); return () => { window.removeEventListener('plug-things', again); window.removeEventListener('online', again); }; }, [again]);
  useEffect(() => {
    if (!signedIn || !joined) { setKept(null); return undefined; }
    let on = true;
    plugSend<Partial<Kept>>('/saved', 'GET').then((b) => { if (on) setKept({ places: b.places || [], routes: b.routes || [], buses: b.buses || [] }); }).catch(() => { if (on) setFailed(true); });
    return () => { on = false; };
  }, [signedIn, joined, turn]);
  return { kept, failed: failed || Boolean(cutOff && !kept), again: () => { again(); if (cutOff) retry(); }, setKept };
}
/** The bookmark on a place, a route or a bus. */
export function useSaved(kind: SavedKind, item: { id: string; name: string } | null) {
  const { kept, setKept } = useSavedThings(); const send = useSend(); const at = useLocation(); const [busy, setBusy] = useState(false);
  const list = LIST[kind];
  const on = Boolean(item && kept?.[list].some((r) => r.id === item.id));
  const flip = async () => {
    if (!item || busy) return;
    setBusy(true);
    try {
      const did = await send({ title: `Sign in to save ${item.name}`, icon: 'bookmark', path: `/saved/${kind}/${encodeURIComponent(item.id)}`, method: on ? 'DELETE' : 'PUT', done: on ? 'Removed from Saved' : 'Saved', at: at.pathname + at.search });
      // A list opened while this was on its way catches up.
      if (did) window.dispatchEvent(new Event('plug-things'));
      if (did) setKept((was) => { const now = was || { places: [], routes: [], buses: [] }; return on ? without(now, kind, item.id) : ({ ...now, [list]: [item, ...now[list]] } as Kept); });
    } catch (err) { toast(errText(err)); } finally { setBusy(false); }
  };
  return { on, flip };
}
