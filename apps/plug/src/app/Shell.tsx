import { useEffect, useRef } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { isLocalSupabaseUrl } from '@roam/auth-client/components/TestCopyBar.tsx';
import { useAuth } from '../auth';
import { wantsNewPassword } from '../authClient';
import { finishWanted } from './account';
import { AppUpdateGate } from './AppUpdateGate';
import { useKeyboardInset } from './keyboard';
import { Btn, Say, Toasts } from './parts';
import { plugSend } from '../api';
import { FORGOT } from '../mineCopy';
import { leaveHome, meetHome, saidHow, useHome } from './homeStore';
import { sayUsed } from './used';
import { keep, read, useRoad } from './store';
import './tokens.css';
import './look.css';

if (isLocalSupabaseUrl(import.meta.env.VITE_SUPABASE_URL as string | undefined)) document.documentElement.dataset.testcopy = '1';
/** Which switch in Roam Plug Admin a page is behind. Home, Nearby and Help have none. */
function switchFor(path: string): string | null {
  if (path === '/garage/papers') return 'plug.documents';
  if (path.startsWith('/garage')) return 'plug.garage';
  if (path.startsWith('/fuel')) return 'plug.fuel_log';
  if (path.startsWith('/parts')) return 'plug.parts';
  if (path.startsWith('/mechanics')) return 'plug.mechanics';
  if (path.startsWith('/add')) return 'plug.map_it';
  return path === '/go' || path.startsWith('/go/') || path.startsWith('/routes/') || path.startsWith('/buses/') ? 'plug.go' : null;
}
/** The pages someone passes through to sign in. */
const DOORS = ['/', '/welcome', '/signin'];

/** What happens once a person is signed in, on any page: a new password, what they asked for before, or in they go. */
export function AfterSignIn() {
  const auth = useAuth(); const navigate = useNavigate(); const { pathname } = useLocation(); const here = useRef(pathname); here.current = pathname; const { code } = useRoad(); const me = auth.session?.user.id; const home = useHome();
  useEffect(() => {
    if (!auth.session || !auth.joined) return;
    keep('plug-started', true);
    // The account's own Home first, so nobody is asked again or sees another one flash by. Not waited for longer than this.
    const met = Promise.race([meetHome(auth.session.user.id).catch(() => undefined), new Promise<void>((go) => { window.setTimeout(go, 4000); })]);
    if (wantsNewPassword()) { if (here.current !== '/reset') navigate('/reset'); return; }
    void met.then(finishWanted).then((next) => {
      if (!next) { if (DOORS.includes(here.current)) navigate(saidHow() ? '/home' : '/welcome', { replace: true }); return; }
      if (here.current !== '/signin') { if (DOORS.includes(here.current)) navigate(next.at, { replace: true }); return; }
      if (next.back && Number(window.history.state?.idx) > 0) navigate(-1); else navigate(next.at, { replace: true });
    });
  }, [auth.joined, auth.session, navigate]);
  // Signed out: the next person starts at Welcome, with nothing of theirs.
  useEffect(() => { const gone = () => navigate('/welcome', { replace: true }); window.addEventListener(FORGOT, gone); return () => window.removeEventListener(FORGOT, gone); }, [navigate]);
  useEffect(() => { if (auth.ready && !auth.session && !auth.cutOff) leaveHome(); }, [auth.ready, auth.session, auth.cutOff]);
  // A Home changed with no signal goes when it's back.
  useEffect(() => { if (!auth.joined || !me) return undefined; const back = () => { void meetHome(me).catch(() => undefined); }; window.addEventListener('online', back); return () => window.removeEventListener('online', back); });
  // Which country they look at, so news about it reaches them. Said once, and again when they change it.
  useEffect(() => {
    if (!auth.joined || !me || !code) return;
    const now = `${me}:${code}`; if (read<string>('plug-country-told') === now) return;
    void plugSend('/me/country', 'PUT', { code }).then(() => keep('plug-country-told', now)).catch(() => undefined);
  }, [auth.joined, me, code]);
  // Said a moment after the page is up, once the country is known or can't be.
  const started = home?.started;
  useEffect(() => { if (!started) return undefined; const t = window.setTimeout(() => { void sayUsed(); }, code ? 1500 : 8000); return () => window.clearTimeout(t); }, [started, code]);
  // An app left open in the background is opened again by coming back to it.
  useEffect(() => {
    if (!started) return undefined;
    const back = () => { if (document.visibilityState === 'visible') void sayUsed(); };
    window.addEventListener('plug-app-back', back); document.addEventListener('visibilitychange', back);
    return () => { window.removeEventListener('plug-app-back', back); document.removeEventListener('visibilitychange', back); };
  }, [started]);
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
      {refused ? null : <AppUpdateGate />}
      <Toasts />
    </div>
  );
}
