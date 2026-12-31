import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { QueryCache, QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, messageOf, newKey, qs } from './api';
import { forgetSession, sessionNow, storedSession, supabase } from './auth';
import { clearDrafts } from './drafts';
import { setPlace } from './format';
import { keepMe, keptMe, tellSaved, wipeKept } from './kept';
import { does } from './sections';
import type { Me, Membership, Role, ShopRef } from './types';
import { useToast } from '../ui/overlay';
import { useOnline } from './device';
import { isOnline } from './link';
import { appVersion } from './phone';

const REFUSED = 'partners-refused';
export const tellRefused = (error: unknown, businessId?: string) => {
  if (error instanceof ApiError && [401, 403, 423].includes(error.status)) window.dispatchEvent(new CustomEvent(REFUSED, { detail: { error, businessId } }));
};
export const makeQueryClient = () => new QueryClient({
  queryCache: new QueryCache({ onError: (e, q) => tellRefused(e, q.queryKey[0] === 'b' ? String(q.queryKey[1]) : undefined) }),
  defaultOptions: { queries: { staleTime: 15000, gcTime: 30 * 60000, networkMode: 'online', refetchOnReconnect: true, retry: (n, e) => n < 1 && (!(e instanceof ApiError) || e.status === 0 || e.status >= 500) } },
});

type SessionValue = { session: Session | null; ready: boolean; /** They chose to sign out: the next person starts at Home. */ left: boolean; signOut: () => Promise<void> };
const SessionContext = createContext<SessionValue>({ session: null, ready: false, left: false, signOut: async () => undefined });
export const useSession = () => useContext(SessionContext);

function SessionInner({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [state, setState] = useState<{ session: Session | null; ready: boolean; left: boolean }>({ session: null, ready: false, left: false });
  const user = useRef<string | null>(null); const leaving = useRef(false);
  const put = useCallback((given: Session | null) => {
    const session = given ?? storedSession(); // "nobody" can also mean: not renewed, no connection
    const id = session?.user.id ?? null;
    // Someone else signed in, or nobody is: the last person's data goes.
    if (user.current && user.current !== id) { qc.clear(); clearDrafts(user.current); wipeKept(user.current); }
    else if (!id) wipeKept(); // it ended while the app was closed
    user.current = id; setState({ session, ready: true, left: !session && leaving.current });
  }, [qc]);
  useEffect(() => {
    void sessionNow().then(({ session }) => put(session));
    const { data } = supabase.auth.onAuthStateChange((_e, session) => put(session));
    return () => data.subscription.unsubscribe();
  }, [put]);
  const end = useCallback(async () => {
    // This device only: the shop's other phones and computers stay signed in.
    const { error } = await supabase.auth.signOut({ scope: 'local' }).catch((error: unknown) => ({ error }));
    // No connection: this device still forgets the person.
    if (error) { forgetSession(); put(null); }
  }, [put]);
  const signOut = useCallback(async () => { leaving.current = true; try { await end(); } finally { leaving.current = false; } }, [end]);
  // The server says this sign-in has ended (another device, a new password): back to the sign-in page.
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent<{ error: ApiError }>).detail.error.status === 401) void end(); };
    window.addEventListener(REFUSED, on);
    return () => window.removeEventListener(REFUSED, on);
  }, [end]);
  const value = useMemo(() => ({ ...state, signOut }), [state, signOut]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
export function SessionProvider({ children }: { children: ReactNode }) {
  const [qc] = useState(makeQueryClient);
  return <QueryClientProvider client={qc}><SessionInner>{children}</SessionInner></QueryClientProvider>;
}

export function useMe() {
  const { session } = useSession(); const qc = useQueryClient(); const user = session?.user.id ?? ''; const key = ['me', user]; const stale = useRef(false);
  return useQuery({ queryKey: key, enabled: !!session, staleTime: 30000, refetchOnWindowFocus: true, networkMode: 'always', refetchInterval: () => (stale.current ? 15000 : false), queryFn: async ({ signal }) => {
    const now = qc.getQueryData<Me>(key); const kept = now ? null : keptMe(user);
    // Opened without a connection, or nothing answers: as this device last knew them, until the server says.
    if (!isOnline() && (now ?? kept)) { stale.current = true; return (now ?? kept)!; }
    try { const me = await api<Me>(`/me${qs({ app: appVersion?.build })}`, { signal, wait: kept ? 4000 : undefined }); stale.current = false; keepMe({ ...me, update: undefined }); return me; } catch (e) {
      if (kept && e instanceof ApiError && (e.noAnswer || e.status >= 500)) { stale.current = true; return kept; } throw e;
    }
  } });
}

type BusinessValue = {
  me: Me; business: Membership; shop: ShopRef | null; openShops: ShopRef[]; role: Role; isManager: boolean; isOwner: boolean; /** Auto parts is on. */ sells: boolean; /** Mechanics is on. */ fixes: boolean;
  /** Suspended: look, don't touch. */
  readOnly: boolean; canSave: boolean; pickBusiness: (id: string) => void; pickShop: (id: string) => void; shopName: (id: string | null) => string; path: (p: string) => string;
};
const BusinessContext = createContext<BusinessValue | null>(null);
export function useBusiness() { const v = useContext(BusinessContext); if (!v) throw new Error('No business'); return v; }
export const useMaybeBusiness = () => useContext(BusinessContext);

const pick = (user: string) => `partners-business:${user}`;
const pickS = (user: string, b: string) => `partners-shop:${user}:${b}`;

export function BusinessProvider({ me, children }: { me: Me; children: ReactNode }) {
  const qc = useQueryClient(); const toast = useToast(); const online = useOnline();
  const [chosen, setChosen] = useState(() => localStorage.getItem(pick(me.id)));
  const [, again] = useState(0);
  const business = me.businesses.find((b) => b.id === chosen) ?? me.businesses.find((b) => b.status !== 'closed') ?? me.businesses[0] ?? null;
  const latest = useRef({ me, business }); latest.current = { me, business };

  const pickBusiness = useCallback((id: string) => {
    const old = latest.current.business?.id;
    if (old && old !== id) { qc.removeQueries({ queryKey: ['b', old] }); clearDrafts(me.id, old); }
    localStorage.setItem(pick(me.id), id); setChosen(id);
  }, [me.id, qc]);
  // Joined or accepted an invite: that business opens.
  useEffect(() => { const on = (e: Event) => pickBusiness((e as CustomEvent<string>).detail); window.addEventListener('partners-open', on); return () => window.removeEventListener('partners-open', on); }, [pickBusiness]);
  const pickShop = useCallback((id: string) => { if (latest.current.business) { localStorage.setItem(pickS(me.id, latest.current.business.id), id); again((n) => n + 1); } }, [me.id]);

  // Losing a business, or a lower role: what was saved for it on this device goes.
  const seen = useRef<Record<string, { role: Role; name: string }>>({});
  useEffect(() => {
    const now = Object.fromEntries(me.businesses.map((b) => [b.id, { role: b.role, name: b.name }]));
    for (const [id, was] of Object.entries(seen.current)) {
      if (now[id]?.role === was.role) continue;
      qc.removeQueries({ queryKey: ['b', id] });
      if (!now[id]) { clearDrafts(me.id, id, true); wipeKept(me.id, Object.keys(now)); toast(`You no longer have access to ${was.name}.`, true); }
    }
    seen.current = now;
  }, [me, qc, toast]);
  useEffect(() => {
    const on = (e: Event) => {
      const { error } = (e as CustomEvent<{ error: ApiError }>).detail;
      if (error.status === 401) return;
      // Access, role or status changed since this page opened.
      void qc.invalidateQueries({ queryKey: ['me'] });
    };
    window.addEventListener(REFUSED, on);
    return () => window.removeEventListener(REFUSED, on);
  }, [qc]);

  // Before anything below it is drawn: money and times are this business's own.
  setPlace(business?.place);
  const value = useMemo<BusinessValue | null>(() => {
    if (!business) return null;
    const openShops = business.shops.filter((s) => s.status === 'open');
    const saved = localStorage.getItem(pickS(me.id, business.id));
    const readOnly = business.status === 'suspended' || business.status === 'closed';
    return {
      me, business, openShops, shop: openShops.find((s) => s.id === saved) ?? openShops[0] ?? null, role: business.role, isOwner: business.role === 'owner', isManager: business.role !== 'staff', sells: does(business, 'auto_parts'), fixes: does(business, 'mechanics'),
      readOnly, canSave: online && !readOnly, pickBusiness, pickShop, shopName: (id) => business.shops.find((s) => s.id === id)?.name ?? 'another shop', path: (p) => `/b/${business.id}${p}`,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, business, online, pickBusiness, pickShop, again, business && localStorage.getItem(pickS(me.id, business.id))]);
  return <BusinessContext.Provider value={value}>{children}</BusinessContext.Provider>;
}

/** Someone else got there first: what's on screen is asked for again. */
const MOVED_ON = new Set(['hold_ended', 'already_linked', 'late_done', 'changed', 'already_checked', 'place_taken', 'not_open', 'answered', 'cancelled', 'ask_ended', 'price_changed', 'not_free', 'moved', 'jobs_changed', 'time_gone', 'hour_full', 'offer_open', 'nothing_agreed', 'too_soon', 'list_open', 'list_changed']);
/**
 * One save: a request key made when the form opens and kept until it succeeds, so a retry never saves twice.
 * If the first try did save and the form was changed since, the server says so (`request_changed`) and the next tap is a new save.
 * After it, everything on screen for this business is asked for again.
 */
export function useSave<A = void, R = unknown>(send: (args: A, key: string) => Promise<R>, done?: (result: R, args: A) => void, opts: { me?: boolean; /** Forms that outlive a closed page: the key is kept on the device too. */ keep?: string } = {}) {
  const qc = useQueryClient(); const b = useMaybeBusiness();
  const key = useRef<string>(newKey()); const going = useRef(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState<ApiError | null>(null);
  /** The next save is a new one (the list was cleared, or the last one is done). */
  const forget = () => { key.current = newKey(); if (opts.keep) localStorage.removeItem(`partners-key:${opts.keep}`); };
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: b ? ['b', b.business.id] : ['b'] });
    if (opts.me) void qc.invalidateQueries({ queryKey: ['me'] });
    tellSaved();
  };
  const run = async (args: A) => {
    if (going.current) return;
    going.current = true; setBusy(true); setError(null);
    const kept = opts.keep ? `partners-key:${opts.keep}` : null;
    if (kept) { const last = localStorage.getItem(kept); if (last && /^[\w-]{8,100}$/.test(last)) key.current = last; else localStorage.setItem(kept, key.current); }
    try {
      const r = await send(args, key.current);
      forget(); refresh();
      done?.(r, args);
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(0, 'error', messageOf(e));
      if (err.code === 'request_changed') { forget(); refresh(); }
      if (MOVED_ON.has(err.code)) refresh(); // someone else sold it, let it go or sorted it out
      setError(err); tellRefused(err, b?.business.id);
    } finally { going.current = false; setBusy(false); }
  };
  return { run, busy, error, setError, forget };
}
