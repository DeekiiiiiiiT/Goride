import { useEffect, useRef } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { isLocalSupabaseUrl } from '@roam/auth-client/components/TestCopyBar.tsx';
import { useAuth } from '../auth';
import { wantsNewPassword } from '../authClient';
import { sectionFlag, setPlugRuntime } from '../shell/click';
import { useKeyboardInset } from '../shell/viewport';
import { askFirst, finishWanted } from './account';
import { Btn, Say, toast, Toasts } from './parts';
import { keep } from './store';
import './tokens.css';
import './look.css';

if (isLocalSupabaseUrl(import.meta.env.VITE_SUPABASE_URL as string | undefined)) document.documentElement.dataset.testcopy = '1';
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
      if (!next) { if (DOORS.includes(here.current)) navigate('/nearby', { replace: true }); return; }
      if (here.current !== '/signin') { if (DOORS.includes(here.current)) navigate(next.at, { replace: true }); return; }
      if (next.back && Number(window.history.state?.idx) > 0) navigate(-1); else navigate(next.at, { replace: true });
    });
  }, [auth.joined, auth.session, navigate]);
  return null;
}

export function AppShell() {
  const auth = useAuth(); const navigate = useNavigate(); const { pathname } = useLocation(); const keyboard = useKeyboardInset();
  const flag = pathname === '/nearby' ? 'plug.explore' : pathname.startsWith('/add') ? 'plug.map_it' : sectionFlag(pathname);
  const off = Boolean(auth.flagsLoaded && flag && !auth.flagOn(flag as never));
  useEffect(() => { if (off) navigate('/paused', { replace: true }); }, [off, navigate]);
  // The shops' working parts, shared with the pages that aren't redone yet, ask these of whichever shell is open.
  useEffect(() => {
    const go = (path: string) => navigate(path); const swap = (path: string) => navigate(path, { replace: true });
    const back = () => { if (Number(window.history.state?.idx) > 0) navigate(-1); else swap('/nearby'); };
    setPlugRuntime({ go, finish: swap, back, leave: back, tab: go, toast, confirm: async () => false, signIn: (at) => { askFirst({ title: 'Sign in to go on', icon: 'lock', at }); navigate('/signin'); }, openSheet: () => undefined, closeSheet: () => undefined, signedIn: () => auth.signedIn, flagOn: (name) => auth.flagOn(name as never), signOut: auth.signOut, continueWithGoogle: auth.continueWithGoogle });
    return () => setPlugRuntime(null);
  }, [auth, navigate]);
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
