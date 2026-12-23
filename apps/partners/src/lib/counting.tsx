import { useCallback, useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, messageOf, newKey, qs } from './api';
import { useOnline } from './device';
import { COUNTING, draftKey, readDraft, writeDraft } from './drafts';
import { plural } from './format';
import { fresh } from './queries';
import { useBusiness } from './session';
import { useToast } from '../ui/overlay';
import type { CheckShow, CountCheck, CountParts, CountsPage, StockCount } from './types';

/** While a count runs, others are counting too: ask again every 20 seconds. */
const LIVE = 20000;
/** '' = no shelf spot; null = the whole shop. Capitals and extra spaces don't make another shelf. */
export const shelfKey = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

export function useCounts(shop: string | null) {
  const { business, path } = useBusiness();
  return fresh(useInfiniteQuery({
    queryKey: ['b', business.id, 'counts', 'list', shop], enabled: !!shop, refetchInterval: LIVE, initialPageParam: null as CountsPage['next'],
    queryFn: ({ signal, pageParam }) => api<CountsPage>(path(`/counts${qs({ shop, ...(pageParam ?? {}) })}`), { signal }), getNextPageParam: (p) => p.next, placeholderData: keepPreviousData,
  }));
}
export function useCount(id: string | undefined) {
  const { business, path } = useBusiness();
  return useQuery({ queryKey: ['b', business.id, 'counts', 'one', id], enabled: !!id, refetchInterval: (q: { state: { data?: StockCount } }) => (q.state.data && q.state.data.status !== 'counting' ? false : LIVE), queryFn: ({ signal }) => api<StockCount>(path(`/counts/${encodeURIComponent(id!)}`), { signal }) });
}
export function useCountParts(id: string, shelf: string | null) {
  const { business, path } = useBusiness();
  return useInfiniteQuery({
    queryKey: ['b', business.id, 'counts', 'parts', id, shelf === null ? null : shelfKey(shelf)], refetchInterval: LIVE, initialPageParam: 0,
    queryFn: ({ signal, pageParam }) => api<CountParts>(path(`/counts/${encodeURIComponent(id)}/parts${qs({ shelf: shelf || null, noShelf: shelf === '', after: pageParam || null })}`), { signal }), getNextPageParam: (p) => p.next,
  });
}
/** One part of a count, always asked for again: someone may have counted it a moment ago. */
export function useCountPart(id: string, item: string | null) {
  const { business, path } = useBusiness();
  return useQuery({ queryKey: ['b', business.id, 'counts', 'part', id, item], enabled: !!item, staleTime: 0, queryFn: ({ signal }) => api<CountParts>(path(`/counts/${id}/parts${qs({ item })}`), { signal }) });
}
export function useCountCheck(id: string | undefined, show: CheckShow) {
  const { business, path } = useBusiness();
  return fresh(useInfiniteQuery({
    queryKey: ['b', business.id, 'counts', 'check', id, show], enabled: !!id, refetchInterval: (q: { state: { data?: { pages: CountCheck[] } } }) => (q.state.data?.pages[0]?.status === 'finished' ? false : LIVE), initialPageParam: 0,
    queryFn: ({ signal, pageParam }) => api<CountCheck>(path(`/counts/${encodeURIComponent(id!)}/check${qs({ show, after: pageParam || null })}`), { signal }), getNextPageParam: (p) => p.next, placeholderData: keepPreviousData,
  }));
}

/** A number on its way to the server. It stays on this device until the server has it. */
export type Waiting = { count: string; item: string; name: string; set?: number; add?: number; was: number | null; key: string; /** When it was counted. */ at: number; problem?: { code: string; message: string; qty: number | null } };
export type Sent = 'saved' | 'waiting' | NonNullable<Waiting['problem']>;
type Box = Record<string, Waiting>;
const at = (count: string, item: string) => `${count}:${item}`;
/** What the shelf will say once it's saved. */
export const numberOf = (w: Waiting) => w.set ?? (w.was ?? 0) + (w.add ?? 0);
const going = new Set<string>();
/** A year at most, and never below 0 when this device's clock was set back. */
const ago = (w: Waiting) => Math.min(31_536_000, Math.max(0, (Date.now() - w.at) / 1000)).toFixed(1);

export function useCounting() {
  const { me, business, path } = useBusiness(); const qc = useQueryClient(); const store = draftKey(me.id, business.id, COUNTING);
  const read = useCallback(() => readDraft<Box>(store) ?? {}, [store]);
  const change = useCallback((f: (b: Box) => void) => { const b = read(); f(b); writeDraft(store, Object.keys(b).length ? b : null); }, [read, store]);
  const [box, setBox] = useState<Box>(read);
  useEffect(() => { setBox(read()); const on = (e: Event) => { if ((e as CustomEvent).detail === store) setBox(read()); }; window.addEventListener('partners-draft', on); return () => window.removeEventListener('partners-draft', on); }, [read, store]);

  const send = useCallback(async (id: string): Promise<Sent> => {
    const w = read()[id]; if (!w) return 'saved'; if (w.problem) return w.problem; if (going.has(id)) return 'waiting';
    going.add(id);
    const mine = (b: Box) => b[id]?.key === w.key; // changed meanwhile: the newer number is sent next
    try {
      await api(path(`/counts/${w.count}/parts/${w.item}${qs({ ago: ago(w) })}`), { method: 'PUT', key: w.key, body: { ...(w.set === undefined ? { add: w.add } : { set: w.set }), was: w.was } });
      change((b) => { if (mine(b)) delete b[id]; else if (b[id]) b[id].was = numberOf(w); });
      void qc.invalidateQueries({ queryKey: ['b', business.id, 'counts'] }); void qc.invalidateQueries({ queryKey: ['b', business.id, 'home'] });
      return 'saved';
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(0, 'error', messageOf(e));
      if (err.status === 0 || err.status === 429 || err.status >= 500 || err.status === 401) {
        // Changed while this one was on its way: join them, held against the number the server had before both.
        change((b) => { const n = b[id]; if (!n || n.key === w.key) return; if (n.add !== undefined) { if (w.set !== undefined) { n.set = w.set + n.add; delete n.add; } else n.add += w.add ?? 0; n.at = Math.min(n.at, w.at); } n.was = w.was; });
        return 'waiting';
      }
      void qc.invalidateQueries({ queryKey: ['b', business.id, 'counts'] });
      if ([403, 423].includes(err.status)) void qc.invalidateQueries({ queryKey: ['me'] });
      const problem = { code: err.code, message: err.message, qty: typeof err.body.qty === 'number' ? err.body.qty : null };
      if (err.code === 'count_ended') {
        let lost = 0; change((b) => { for (const [k, x] of Object.entries(b)) if (x.count === w.count) { delete b[k]; lost++; } });
        return lost ? { ...problem, message: `${err.message} ${plural(lost, 'number')} you counted ${lost === 1 ? "wasn't" : "weren't"} saved.` } : problem;
      }
      change((b) => { if (mine(b)) b[id].problem = problem; });
      return problem;
    } finally { going.delete(id); }
  }, [read, change, path, qc, business.id]);

  /** Keep the number here, then send it. The same number the server has already is nothing to send. */
  const save = useCallback(async (n: Omit<Waiting, 'key' | 'problem' | 'at'> & { at?: number }): Promise<Sent> => {
    const w = { ...n, at: n.at ?? Date.now() }; const id = at(w.count, w.item); const old = read()[id];
    // Not sent yet: the new number takes its place, so nothing is added twice.
    const next = old && !old.problem && !going.has(id) && w.add !== undefined ? { ...w, was: old.was, at: Math.min(old.at, w.at), ...(old.set !== undefined ? { set: old.set + w.add, add: undefined } : { add: (old.add ?? 0) + w.add }) } : old && !old.problem && !going.has(id) ? { ...w, was: old.was } : w;
    change((b) => { b[id] = { ...next, key: newKey() }; });
    for (let i = 0; going.has(id) && i < 100; i++) await new Promise((r) => setTimeout(r, 100));
    return send(id);
  }, [read, change, send]);
  const drop = useCallback((count: string, item: string) => change((b) => { delete b[at(count, item)]; }), [change]);
  const dropCount = useCallback((count: string) => change((b) => { for (const [k, w] of Object.entries(b)) if (w.count === count) delete b[k]; }), [change]);
  const list = useMemo(() => Object.values(box), [box]);
  return { list, of: (count: string, item: string) => box[at(count, item)] as Waiting | undefined, save, send, drop, dropCount, inCount: (count: string) => list.filter((w) => w.count === count) };
}

/** Sends what's still on this device: on opening, when the connection is back, and every 15 seconds while there is any. */
export function CountSender() {
  const { list, send } = useCounting(); const toast = useToast(); const online = useOnline(); const { readOnly } = useBusiness();
  const ids = list.filter((w) => !w.problem).map((w) => at(w.count, w.item)).join();
  useEffect(() => {
    if (!online || readOnly || !ids) return;
    const all = async () => { for (const id of ids.split(',')) { const r = await send(id); if (typeof r !== 'string' && r.code === 'count_ended') toast(r.message, true); } };
    const first = setTimeout(() => void all(), 1500); const again = setInterval(() => void all(), 15000);
    return () => { clearTimeout(first); clearInterval(again); };
  }, [ids, online, readOnly, send, toast]);
  return null;
}
