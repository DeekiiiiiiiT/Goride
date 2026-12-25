import { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../auth';
import { plugSend } from '../api';
import { errText, useSend } from './account';
import { toast } from './parts';
import type { Spot } from './spots';

export function useSavedPlaces() {
  const { signedIn, joined } = useAuth(); const [rows, setRows] = useState<Spot[] | null>(null); const [failed, setFailed] = useState(false); const [turn, setTurn] = useState(0);
  const again = useCallback(() => { setFailed(false); setTurn((n) => n + 1); }, []);
  useEffect(() => { window.addEventListener('plug-things', again); window.addEventListener('online', again); return () => { window.removeEventListener('plug-things', again); window.removeEventListener('online', again); }; }, [again]);
  useEffect(() => {
    if (!signedIn || !joined) { setRows(null); return undefined; }
    let on = true;
    plugSend<{ places: Spot[] }>('/saved', 'GET').then((b) => { if (on) setRows(b.places); }).catch(() => { if (on) setFailed(true); });
    return () => { on = false; };
  }, [signedIn, joined, turn]);
  return { rows, failed, again, setRows };
}
/** The bookmark on a place. */
export function useSaved(spot: Spot | null) {
  const { rows, setRows } = useSavedPlaces(); const send = useSend(); const at = useLocation(); const [busy, setBusy] = useState(false);
  const on = Boolean(spot && rows?.some((r) => r.id === spot.id));
  const flip = async () => {
    if (!spot || busy) return;
    setBusy(true);
    const path = `/saved/place/${encodeURIComponent(spot.id)}`;
    try {
      const did = await send({ title: `Sign in to save ${spot.name}`, icon: 'bookmark', path, method: on ? 'DELETE' : 'PUT', done: on ? 'Removed from Saved' : 'Saved', at: at.pathname + at.search });
      if (did) setRows((was) => (on ? (was || []).filter((r) => r.id !== spot.id) : [spot, ...(was || [])]));
    } catch (err) { toast(errText(err)); } finally { setBusy(false); }
  };
  return { on, flip };
}
