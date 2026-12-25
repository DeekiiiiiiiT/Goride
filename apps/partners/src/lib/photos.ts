import { useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiError, newKey } from './api';
import { plural } from './format';
import { makePhoto, PhotoProblem } from './photoFile';
import { tellRefused, useBusiness } from './session';
import type { Item, Photo, Shop } from './types';
import { useToast } from '../ui/overlay';

export const MOST_PHOTOS = 4;

/** A photo on its way. Kept while the part's page is open. */
export type Sending = { id: string; item: string; url: string; state: 'sending' | 'failed'; message?: string };
type Job = Sending & { file: Blob; body?: Uint8Array; send: (body: Uint8Array, key: string) => Promise<Photo[]>; done: (photos: Photo[]) => void; gone: (message: string, e?: unknown) => void; failed: (message: string) => void };
let jobs: Job[] = []; let shown: Sending[] = []; let running = false; const watchers = new Set<() => void>();
const tell = () => { shown = [...jobs]; watchers.forEach((w) => w()); };
const watch = (w: () => void) => { watchers.add(w); return () => { watchers.delete(w); }; };
const change = (id: string, next: Partial<Job>) => { jobs = jobs.map((j) => (j.id === id ? { ...j, ...next } : j)); tell(); };
const remove = (id: string) => { const j = jobs.find((x) => x.id === id); if (j) URL.revokeObjectURL(j.url); jobs = jobs.filter((x) => x.id !== id); tell(); };
/** One after the other, so a slow connection finishes one before it starts the next. */
async function run() {
  if (running) return;
  running = true;
  for (let j = jobs.find((x) => x.state === 'sending'); j; j = jobs.find((x) => x.state === 'sending')) {
    try {
      const body = j.body ?? await makePhoto(j.file);
      if (!jobs.some((x) => x.id === j!.id)) continue; // taken away while it was being made
      change(j.id, { body });
      const photos = await j.send(body, j.id);
      remove(j.id); j.done(photos);
    } catch (e) {
      const later = e instanceof ApiError && (e.status === 0 || e.status === 429 || e.status >= 500);
      if (later) { change(j.id, { state: 'failed', message: e.message }); j.failed(e.message); } else { remove(j.id); j.gone(e instanceof PhotoProblem || e instanceof ApiError ? e.message : 'Something went wrong. Try again.', e); }
    }
  }
  running = false;
}
/** The shop front's one photo. A new one takes the old one's place. */
export function useShopFront(shop: Shop | undefined) {
  const qc = useQueryClient(); const { business, path } = useBusiness(); const toast = useToast(); const name = `shop:${shop?.id}`;
  const sending = useSyncExternalStore(watch, () => shown).filter((s) => s.item === name)[0];
  const refresh = () => void qc.invalidateQueries({ queryKey: ['b', business.id] });
  const put = (id: string, front: Photo | null) => { qc.setQueryData<{ shops: Shop[] }>(['b', business.id, 'shops'], (was) => (was ? { shops: was.shops.map((s) => (s.id === id ? { ...s, front } : s)) } : was)); refresh(); };
  const add = (files: Iterable<File>) => {
    const file = [...files][0]; if (!shop || !file) return; const id = shop.id;
    jobs.filter((j) => j.item === name).forEach((j) => remove(j.id)); // the last pick counts
    jobs = [...jobs, { id: newKey(), item: name, url: URL.createObjectURL(file), state: 'sending', file,
      send: async (bytes, key) => [(await api<{ photo: Photo }>(path(`/shops/${id}/photo`), { method: 'POST', bytes, key })).photo],
      done: (next) => { put(id, next[0]); toast('Customers see it after Roam checks it'); }, failed: (m) => { toast(`Photo not sent. ${m}`, true); refresh(); }, gone: (m, e) => { toast(m, true); tellRefused(e, business.id); refresh(); } }];
    tell(); void run();
  };
  return { sending, add, put, retry: (id: string) => { change(id, { state: 'sending', message: undefined }); void run(); }, drop: remove };
}
/** The page closed: what wasn't sent is let go. What's on its way still arrives. */
export function letGoPhotos(item: string) { for (const j of jobs.filter((x) => x.item === item)) remove(j.id); }

export function usePhotos(i: Item | undefined) {
  const qc = useQueryClient(); const { business, path } = useBusiness(); const toast = useToast();
  const all = useSyncExternalStore(watch, () => shown);
  const sending = all.filter((s) => s.item === i?.id); const photos = i?.photos ?? []; const room = Math.max(0, MOST_PHOTOS - photos.length - sending.length);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['b', business.id] });
  const put = (id: string, next: Photo[]) => { qc.setQueryData<Item>(['b', business.id, 'item', id], (was) => (was ? { ...was, photos: next, photo: next[0] ? { key: next[0].small, example: false } : was.photo?.example ? was.photo : null } : was)); refresh(); };
  const add = (files: Iterable<File>) => {
    const list = [...files]; if (!i || !list.length) return;
    if (list.length > room) toast(room ? `Only ${plural(room, 'more photo')} ${room === 1 ? 'fits' : 'fit'}. ${MOST_PHOTOS} at most.` : `${MOST_PHOTOS} photos at most`, true);
    const item = i.id;
    jobs = [...jobs, ...list.slice(0, room).map((file): Job => ({ id: newKey(), item, url: URL.createObjectURL(file), state: 'sending', file,
      send: async (bytes, key) => (await api<{ photos: Photo[] }>(path(`/stock/${item}/photos`), { method: 'POST', bytes, key })).photos,
      done: (next) => put(item, next), failed: (m) => { toast(`Photo not sent. ${m}`, true); refresh(); /* it may have arrived, only the answer was lost */ }, gone: (m, e) => { toast(m, true); tellRefused(e, business.id); refresh(); } }))];
    tell(); void run();
  };
  return { photos, sending, room, add, put, refresh, retry: (id: string) => { change(id, { state: 'sending', message: undefined }); void run(); }, drop: remove };
}
