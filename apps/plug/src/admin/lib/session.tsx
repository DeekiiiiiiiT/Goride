import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { QueryCache, QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, messageOf, newKey } from './api';
import { forgetSession, sessionNow, storedSession, supabase } from './auth';
import type { Me } from './types';

const REFUSED = 'plug-admin-refused';
const tellRefused = (error: unknown) => { if (error instanceof ApiError && [401, 403].includes(error.status)) window.dispatchEvent(new CustomEvent(REFUSED, { detail: error })); };
const makeQueryClient = () => new QueryClient({
  queryCache: new QueryCache({ onError: (e, q) => { if (q.queryKey[0] !== 'me') tellRefused(e); else if (e instanceof ApiError && e.status === 401) tellRefused(e); } }),
  defaultOptions: { queries: { staleTime: 15000, gcTime: 30 * 60000, retry: (n, e) => n < 1 && (!(e instanceof ApiError) || e.status === 0 || e.status >= 500) } },
});

type SessionValue = { session: Session | null; ready: boolean; /** They chose to sign out: the next person starts at the first page. */ left: boolean; signOut: () => Promise<void> };
const SessionContext = createContext<SessionValue>({ session: null, ready: false, left: false, signOut: async () => undefined });
export const useSession = () => useContext(SessionContext);

function SessionInner({ children }: { children: ReactNode }) {
  const qc = useQueryClient(); const [state, setState] = useState<{ session: Session | null; ready: boolean; left: boolean }>({ session: null, ready: false, left: false });
  const user = useRef<string | null>(null); const leaving = useRef(false);
  const put = useCallback((given: Session | null) => {
    const session = given ?? storedSession(); const id = session?.user.id ?? null;
    if (user.current && user.current !== id) { qc.clear(); for (const k of Object.keys(sessionStorage)) if (k.startsWith('plug-admin-kept')) sessionStorage.removeItem(k); } // the last person's data goes
    user.current = id; setState({ session, ready: true, left: !session && leaving.current });
  }, [qc]);
  useEffect(() => {
    void sessionNow().then(({ session }) => put(session));
    const { data } = supabase.auth.onAuthStateChange((_e, session) => put(session)); return () => data.subscription.unsubscribe();
  }, [put]);
  const end = useCallback(async () => {
    // This browser's Admin only: Roam Plug and other devices stay signed in.
    const { error } = await supabase.auth.signOut({ scope: 'local' }).catch((e: unknown) => ({ error: e }));
    if (error) { forgetSession(); put(null); }
  }, [put]);
  const signOut = useCallback(async () => { leaving.current = true; try { await end(); } finally { leaving.current = false; } }, [end]);
  // The server says this sign-in has ended, or their access changed since this page opened.
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent<ApiError>).detail.status === 401) void end(); else void qc.invalidateQueries({ queryKey: ['me'] }); };
    window.addEventListener(REFUSED, on); return () => window.removeEventListener(REFUSED, on);
  }, [end, qc]);
  const value = useMemo(() => ({ ...state, signOut }), [state, signOut]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
export function SessionProvider({ children }: { children: ReactNode }) {
  const [qc] = useState(makeQueryClient); return <QueryClientProvider client={qc}><SessionInner>{children}</SessionInner></QueryClientProvider>;
}
export function useMeQuery() {
  const { session } = useSession();
  return useQuery({ queryKey: ['me', session?.user.id ?? ''], enabled: !!session, staleTime: 30000, refetchOnWindowFocus: true, networkMode: 'always', queryFn: ({ signal }) => api<Me>('/explorer/plug-admin/me', { signal }) });
}
type Staff = Me & { access: NonNullable<Me['access']> };
const MeContext = createContext<Staff | null>(null);
export const MeProvider = MeContext.Provider;
/** The staff member who is signed in. `canAct`: Viewers look only. */
export function useMe() { const me = useContext(MeContext); if (!me) throw new Error('No staff member'); return { me, canAct: me.access !== 'viewer', isOwner: me.access === 'owner' }; }

/** Someone else decided, or it changed: what's on screen is asked for again. */
const STALE = ['request_changed', 'already_linked', 'changed', 'already_checked', 'place_taken', 'not_open', 'invite_used', 'invite_cancelled', 'invite_expired', 'already_staff', 'already_invited', 'last_owner', 'not_found', 'is_staff', 'already_sent', 'not_sending', 'one_a_day', 'already_closed', 'moved', 'shop_gone', 'nobody', 'test_first'];
/** One save: its key is made when the form opens and kept until it works, so a retry never saves twice. */
export function useSave<A = void, R = unknown>(send: (args: A, key: string) => Promise<R>, done?: (result: R, args: A) => void) {
  const qc = useQueryClient(); const key = useRef(newKey()); const going = useRef(false); const [busy, setBusy] = useState(false); const [error, setError] = useState<ApiError | null>(null);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['admin'] }); };
  const run = async (args: A) => {
    if (going.current) return;
    going.current = true; setBusy(true); setError(null);
    try { const r = await send(args, key.current); key.current = newKey(); refresh(); done?.(r, args); } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(0, 'error', messageOf(e));
      if (err.code === 'request_changed') key.current = newKey();
      if (STALE.includes(err.code)) refresh();
      setError(err); tellRefused(err);
    } finally { going.current = false; setBusy(false); }
  };
  return { run, busy, error, setError };
}
