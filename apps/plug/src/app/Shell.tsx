import { useEffect, useRef } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { isLocalSupabaseUrl } from '@roam/auth-client/components/TestCopyBar.tsx';
import { useAuth } from '../auth';
import { wantsNewPassword } from '../authClient';
import { finishWanted } from './account';
import { useKeyboardInset } from './keyboard';
import { Btn, Say, Toasts } from './parts';
import { plugSend } from '../api';
import { keep, read, saidHow, useRoad } from './store';
import './tokens.css';
import './look.css';

if (isLocalSupabaseUrl(import.meta.env.VITE_SUPABASE_URL as string | undefined)) document.documentElement.dataset.testcopy = '1';
/** Which switch in Roam Plug Admin a page is behind. Nearby and Help have none. */
function switchFor(path: string): string | null {
  if (path === '/garage/papers') return 'plug.documents';
  if (path.startsWith('/garage')) return 'plug.garage';
  if (path.startsWith('/fuel')) return 'plug.fuel_log';
  if (path.startsWith('/parts')) return 'plug.parts';
  if (path.startsWith('/add')) return 'plug.map_it';
  return path === '/go' || path.startsWith('/go/') || path.startsWith('/routes/') || path.startsWith('/buses/') ? 'plug.go' : null;
}
/** The pages someone passes through to sign in. */
const DOORS = ['/', '/welcome', '/signin'];

/** What happens once a person is signed in, on any page: a new password, what they asked for before, or in they go. */
export function AfterSignIn() {
  const auth = useAuth(); const navigate = useNavigate(); const { pathname } = useLocation(); const here = useRef(pathname); here.current = pathname;
  useEffect(() => {
    if (!auth.session || !auth.joined) return;
    keep('plug-started', true);
    if (wantsNewPassword()) { if (here.current !== '/reset') navigate('/reset'); return; }
    void finishWanted().then((next) => {
      if (!next) { if (DOORS.includes(here.current)) navigate(saidHow() ? '/nearby' : '/welcome', { replace: true }); return; }
      if (here.current !== '/signin') { if (DOORS.includes(here.current)) navigate(next.at, { replace: true }); return; }
      if (next.back && Number(window.history.state?.idx) > 0) navigate(-1); else navigate(next.at, { replace: true });
    });
  }, [auth.joined, auth.session, navigate]);
  // Which country they look at, so news about it reaches them. Said once, and again when they change it.
  const { code } = useRoad(); const me = auth.session?.user.id;
  useEffect(() => {
    if (!auth.joined || !me || !code) return;
    const now = `${me}:${code}`; if (read<string>('plug-country-told') === now) return;
    void plugSend('/me/country', 'PUT', { code }).then(() => keep('plug-country-told', now)).catch(() => undefined);
  }, [auth.joined, me, code]);
  return null;
}

export function AppShell() {
  const auth = useAuth(); const navigate = useNavigate(); const { pathname } = useLocation(); const keyboard = useKeyboardInset();
  const flag = switchFor(pathname);
  const off = Boolean(auth.flagsLoaded && flag && !auth.flagOn(flag as never));
  useEffect(() => { if (off) navigate('/paused', { replace: true }); }, [off, navigate]);
  const refused = auth.joinError || (auth.cutOff === 'account' ? "Couldn't open Roam Plug" : null);
  return (
    <div className="rp" style={keyboard ? { bottom: keyboard } : undefined}>
      {refused ? (
        <div className="rp-screen" data-plug-screen="refused"><main className="rp-body plain" style={{ justifyContent: 'center' }}>
          <Say alert icon="error" title={refused}>
            {auth.joinError ? null : <Btn icon="refresh" busy={auth.retrying} onClick={auth.retry}>Try again</Btn>}
            <Btn kind="second" icon="logout" onClick={() => { void auth.signOut(); }}>Sign out</Btn>
          </Say></main></div>
      ) : off ? null : <Outlet key={auth.opened} />}
      <Toasts />
    </div>
  );
}
