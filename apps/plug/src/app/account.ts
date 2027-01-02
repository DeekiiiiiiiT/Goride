import { useCallback } from 'react';
import { plainMoney } from './country';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { plugSend } from '../api';
import { enqueue } from '../offline';
import { toast } from './parts';
import { keep, read } from './store';

/** Something a person asked for before signing in. It finishes by itself after, also when signing in left the app and came back. */
export type Wanted = {
  /** "Sign in to save Main Street Taxi Stand". */ title: string; icon: string;
  path?: string; method?: string; body?: unknown; done?: string;
  /** Where to go after. */ at: string;
};
const KEY = 'plug-wanted';
let stayedOpen = false;
export const wanted = (): Wanted | null => { const w = read<Wanted & { made: number }>(KEY); return w && Date.now() - w.made < 3600_000 ? w : null; };
export const forget = () => { keep(KEY, null); stayedOpen = false; };
/** `back`: they asked from the page they go back to, so signing in is just a step they came through. */
export function askFirst(w: Wanted, back = false) { keep(KEY, { ...w, made: Date.now() }); stayedOpen = back; }

export const NO_SIGNAL = 'No signal. Try again when you have it';
export const errText = (err: unknown) => (!navigator.onLine ? NO_SIGNAL : /* Signal, but no answer: ours, not theirs. */ err instanceof TypeError ? "Roam didn't answer. Try again" : err instanceof Error && err.message ? plainMoney(err.message) : "That didn't work. Try again");

let running = false;
/** After signing in: does what was asked, and says where to go. */
export async function finishWanted(): Promise<{ at: string; back: boolean } | null> {
  const w = wanted();
  if (!w || running) return null;
  running = true;
  const next = { at: w.at, back: stayedOpen };
  forget();
  try {
    if (w.path) { await plugSend(w.path, w.method || 'POST', w.body); toast(w.done || 'Done'); window.dispatchEvent(new Event('plug-things')); }
  } catch (err) { toast(errText(err)); } finally { running = false; }
  return next;
}

/** Signed in: does it now and says true. Not signed in: remembers it and opens Sign in. `later` = with no signal it waits on the phone and sends itself. */
export function useSend() {
  const { signedIn, cutOff } = useAuth(); const navigate = useNavigate();
  return useCallback(async (w: Wanted & { path: string }, { later = false, replace = false } = {}): Promise<boolean> => {
    if (!signedIn && !cutOff) { askFirst(w, true); navigate('/signin', { replace }); return false; }
    if (later && (cutOff === 'offline' || !navigator.onLine)) { enqueue(w.path, w.body); toast('No signal. It will send by itself'); return true; }
    if (cutOff) throw new Error(cutOff === 'offline' ? NO_SIGNAL : "That didn't work. Try again");
    await plugSend(w.path, w.method || 'POST', w.body);
    if (w.done) toast(w.done);
    return true;
  }, [signedIn, cutOff, navigate]);
}
/** Opens a page that needs an account, through Sign in when there isn't one. */
export function useOpen() {
  const { signedIn, cutOff } = useAuth(); const navigate = useNavigate();
  return useCallback((at: string, title: string, icon: string, /** In place of a sheet that's open, so Back doesn't return to it. */ replace = false) => { if (signedIn || cutOff) navigate(at, { replace }); else { askFirst({ title, icon, at }); navigate('/signin', { replace }); } }, [signedIn, cutOff, navigate]);
}

/** Where a mechanic button goes: ordering, or the map while Roam has ordering switched off. */
export function useMechanics() {
  const { flagOn } = useAuth(); const on = flagOn('plug.mechanics');
  return { on, at: (pick?: string) => (on ? `/mechanics${pick ? `?pick=${pick}` : ''}` : '/nearby?show=mechanic') };
}
