import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiError, qs } from './api';
import { useOnline } from './device';
import { plural } from './format';
import { asItem, isGood, keptKey, keptNow, loadKept, onKept, SAVED, searchKept, syncKept, tellSaved, type Found } from './kept';
import { useItem, useStockSearch } from './queries';
import { tellRefused, useBusiness, useMaybeBusiness } from './session';
import { onWaiting, parseWaiting, sendWaiting, soldHere, waitingRaw } from './waitingSales';
import type { Item, Me } from './types';
import { useToast } from '../ui/overlay';
import { isOnline } from './link';

/** The list this device keeps for the open business. */
export function useKept() {
  const { me, business } = useBusiness(); const key = keptKey(me.id, business.id);
  const list = useSyncExternalStore(onKept, () => keptNow(key));
  useEffect(() => { void loadKept(key); }, [key]);
  return { list: list ?? null, ready: isGood(list) };
}
/** Sales waiting on this device for the open business, oldest first. */
export function useWaiting() {
  const { me, business } = useBusiness(); const raw = useSyncExternalStore(onWaiting, () => waitingRaw(me.id));
  return useMemo(() => parseWaiting(raw).filter((s) => s.business === business.id).sort((a, b) => a.at - b.at), [raw, business.id]);
}
/** Selling also works without a connection, once the device has its list. */
export function useCanSell() { const { readOnly, sells } = useBusiness(); const online = useOnline(); const { ready } = useKept(); return sells && !readOnly && (online || ready); }

const noAnswer = (e: unknown) => e instanceof ApiError && e.noAnswer;
/** The search box where parts are sold: the server's answer, or the device's own list when there's no connection. */
export function useSellSearch(q: string, shop: string | null, offline: boolean): { data?: Found; isFetching: boolean; isPlaceholderData: boolean; isError: boolean; error: unknown } {
  const online = useOnline(); const { list, ready } = useKept(); const waiting = useWaiting(); const { business } = useBusiness(); const r = useStockSearch(q, shop);
  const here = offline && ready && (!online || (r.isError && noAnswer(r.error)));
  const found = useMemo(() => (here ? searchKept(list!, q, shop, soldHere(waiting, business.id)) : null), [here, list, q, shop, waiting, business.id]);
  return found ? { data: found, isFetching: false, isPlaceholderData: false, isError: false, error: null } : r;
}
/** One code, looked up once. The device's own list when nothing answers. */
export function useFind(offline: boolean) {
  const qc = useQueryClient(); const { me, business, path } = useBusiness();
  return useCallback(async (q: string, shop: string | null): Promise<Found> => {
    const list = offline ? await loadKept(keptKey(me.id, business.id)) : null;
    const here = () => searchKept(list!, q, shop, soldHere(parseWaiting(waitingRaw(me.id)), business.id));
    if (!isOnline() && isGood(list)) return here();
    try { return await qc.fetchQuery({ queryKey: ['b', business.id, 'find', shop, q], staleTime: 0, networkMode: 'always', queryFn: () => api<Found>(path(`/stock${qs({ q, shop, limit: 8 })}`), isGood(list) ? { wait: 8000 } : {}), retry: (n, e) => n < 1 && (!(e instanceof ApiError) || e.status >= 500 || (e.status === 0 && !isGood(list))) }); } catch (e) { if (noAnswer(e) && isGood(list)) return here(); throw e; }
  }, [qc, me.id, business.id, path, offline]);
}
/** The part being sold: from the server, or as this device last knew it. */
export function useSellItem(id: string | undefined) {
  const online = useOnline(); const q = useItem(id); const { list, ready } = useKept(); const waiting = useWaiting(); const { business } = useBusiness();
  const p = id && ready ? list!.parts[id] : undefined; const kept = useMemo<Item | undefined>(() => (p ? asItem(p, soldHere(waiting, business.id)[p.id]) : undefined), [p, waiting, business.id]);
  const data = online ? q.data ?? (noAnswer(q.error) ? kept : undefined) : kept ?? q.data;
  return { data, isError: q.isError && !data, error: q.error, refetch: q.refetch };
}

/** Keeps the list fresh: on opening, when the connection or the person is back, after a save, and every 5 minutes. */
export function KeptSync() {
  const b = useMaybeBusiness(); const online = useOnline(); const user = b?.me.id; const id = b && b.business.status !== 'closed' && b.sells ? b.business.id : null;
  useEffect(() => {
    if (!user || !id || !online) return;
    let soon = 0; const go = () => { void syncKept(user, id).catch((e) => tellRefused(e, id)); };
    const after = () => { clearTimeout(soon); soon = window.setTimeout(go, 2000); };
    const back = () => { if (!document.hidden && Date.now() - (keptNow(keptKey(user, id))?.got ?? 0) > 30000) go(); };
    const first = setTimeout(go, 500); const every = setInterval(() => { if (!document.hidden) go(); }, 300000);
    window.addEventListener(SAVED, after); document.addEventListener('visibilitychange', back);
    return () => { clearTimeout(first); clearTimeout(soon); clearInterval(every); window.removeEventListener(SAVED, after); document.removeEventListener('visibilitychange', back); };
  }, [user, id, online]);
  return null;
}
/** Sends the sales waiting on this device, for every business this person is in: at once, then every 15 seconds while there are any. */
export function SaleSender({ me }: { me: Me }) {
  const online = useOnline(); const toast = useToast(); const nav = useNavigate(); const qc = useQueryClient(); const b = useMaybeBusiness(); const here = useRef(b?.business.id); here.current = b?.business.id;
  const raw = useSyncExternalStore(onWaiting, () => waitingRaw(me.id)); const takes = me.businesses.filter((x) => x.status === 'waiting' || x.status === 'approved').map((x) => x.id).join();
  const ids = parseWaiting(raw).filter((s) => !s.problem && takes.includes(s.business)).map((s) => s.key).join();
  useEffect(() => {
    if (!online || !ids) return;
    const go = async () => {
      const r = await sendWaiting(me.id, takes.split(',')); if (!r) return;
      if (r.refused) tellRefused(r.refused);
      for (const id of r.to) void qc.invalidateQueries({ queryKey: ['b', id] });
      if (r.to.length) tellSaved();
      const look = r.lateIn.includes(here.current ?? '') ? { label: 'Look', icon: 'visibility', onPick: () => nav('/offline-sales') } : undefined;
      if (r.late) toast(`${r.sent ? `${r.sent} sent, ` : ''}${r.late} ${r.late === 1 ? 'needs' : 'need'} attention`, true, look); else if (r.sent) toast(`${plural(r.sent, 'sale')} sent`);
    };
    const first = setTimeout(() => void go(), 1200); const again = setInterval(() => void go(), 15000);
    // `ids` changes as each one leaves; the round that's going finishes by itself.
    return () => { clearTimeout(first); clearInterval(again); };
  }, [ids, takes, online, me.id, qc, nav, toast]);
  return null;
}
