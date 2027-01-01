import { useEffect, useRef, useState } from 'react';
import { api, ApiError, newKey } from './api';
import { makePhoto, PhotoProblem } from './photoFile';
import { tellRefused, useBusiness } from './session';

export const MOST_JOB_PHOTOS = 3;
export type Sent = { id: string; thumb: string };
export type Going = { key: string; thumb: string; state: 'sending' | 'failed' };
/** The small one out of what's sent, to show before the server has a link. */
function thumbOf(bytes: Uint8Array): string {
  const small = bytes.subarray(4 + new DataView(bytes.buffer, bytes.byteOffset).getUint32(0)); let text = ''; for (const b of small) text += String.fromCharCode(b);
  return `data:${small[0] === 0xff ? 'image/jpeg' : 'image/webp'};base64,${btoa(text)}`;
}
/** Photos of a job being priced: sent as they're picked. The same one tried again has the same key. */
export function useJobPhotos(order: string, room: number, done: (p: Sent) => void, say: (m: string) => void) {
  const { business, path } = useBusiness(); const [going, setGoing] = useState<Going[]>([]); const bytes = useRef(new Map<string, Uint8Array>()); const here = useRef(true); const got = useRef(done); got.current = done;
  // Counted the moment they're picked: the page only knows about them once they're small.
  const way = useRef(new Set<string>()); const left = useRef(room); left.current = room; const [making, setMaking] = useState(0);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const drop = (key: string) => { way.current.delete(key); bytes.current.delete(key); setGoing((all) => all.filter((g) => g.key !== key)); };
  const send = async (key: string) => {
    const body = bytes.current.get(key); if (!body) return; setGoing((all) => all.map((g) => (g.key === key ? { ...g, state: 'sending' } : g)));
    try { const { photo } = await api<{ photo: { id: string } }>(path(`/orders/${order}/photos`), { method: 'POST', bytes: body, key }); if (!here.current || !bytes.current.has(key)) return; drop(key); left.current -= 1; got.current({ id: photo.id, thumb: thumbOf(body) }); } catch (e) {
      if (!here.current) return; const later = e instanceof ApiError && (e.status === 0 || e.status === 429 || e.status >= 500); say(e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
      if (later) setGoing((all) => all.map((g) => (g.key === key ? { ...g, state: 'failed' } : g))); else { drop(key); tellRefused(e, business.id); }
    }
  };
  const add = async (files: File[]) => {
    const some = files.slice(0, Math.max(0, left.current - way.current.size)).map((file) => ({ file, key: newKey() })); if (files.length > some.length) say(`${MOST_JOB_PHOTOS} photos at most`);
    some.forEach((s) => way.current.add(s.key)); setMaking((n) => n + some.length); let made = false;
    for (const { file, key } of some) try { made = false; const body = await makePhoto(file); if (!here.current) return; made = true; setMaking((n) => n - 1); bytes.current.set(key, body); setGoing((all) => [...all, { key, thumb: thumbOf(body), state: 'sending' }]); await send(key); } catch (e) { way.current.delete(key); if (!made) setMaking((n) => n - 1); say(e instanceof PhotoProblem ? e.message : "This photo didn't open. Try another."); }
  };
  return { going, /** Some aren't ready to send yet. */ making: making > 0, add, retry: (key: string) => void send(key), drop, room: Math.max(0, room - going.length - making) };
}
