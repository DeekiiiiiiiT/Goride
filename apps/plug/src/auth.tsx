import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { hasSavedSignIn, openPlugOAuthPage, plugRedirectTo, signInReachable, signOutHere, supabasePlugApp } from './authClient';
import { PLUG_FLAGS, type PlugFlag, sectionEnabled } from '@roam/plug-core';
import { PLUG_FLAGS_OPEN } from './config';
import { forgetAgreement, forgetMine } from './mineCopy';
import { nowAndThen, whoIsIn } from './offline';
import { holdPlugCalls, plugSend, releasePlugCalls } from './api';

/** Signed in, but Plug can't be opened: no signal, or the server is down. Never a reason to sign out. */
export type CutOff = 'offline' | 'server' | 'account';
/** 'account': the server answered, but not for this person. It may never clear, so they can also sign out. */
const whyCut = (err?: unknown): CutOff => {
  const status = (err as { status?: number } | undefined)?.status || 0;
  if (status >= 400 && status < 500 && status !== 429) return 'account';
  return !navigator.onLine || err instanceof TypeError ? 'offline' : 'server';
};

type AuthValue = {
  session: Session | null;
  ready: boolean;
  signedIn: boolean;
  joined: boolean;
  displayName: string | null;
  /** Why Roam stopped this account, in words. They can look, not save or send. */
  suspended: string | null;
  setDisplayName: (name: string) => void;
  joinError: string | null;
  cutOff: CutOff | null;
  retrying: boolean;
  retry: () => void;
  /** Goes up when Plug opens after being cut off, so the pages load afresh. */
  opened: number;
  flags: Record<PlugFlag, boolean>;
  flagsLoaded: boolean;
  flagOn: (flag: PlugFlag) => boolean;
  signOut: () => Promise<void>;
  continueWithGoogle: () => Promise<void>;
  continueWithApple: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string, name: string) => Promise<'session' | 'confirm'>;
  sendPasswordReset: (email: string) => Promise<void>;
  setPassword: (password: string) => Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

/** The last answer, so a part that's paused never flashes up while we ask again. */
const FLAGS = 'plug-flags';
function lastFlags(): Record<PlugFlag, boolean> { try { return { ...FLAGS_ON, ...JSON.parse(localStorage.getItem(FLAGS) || '{}') }; } catch { return FLAGS_ON; } }
const FLAGS_ON = Object.fromEntries(PLUG_FLAGS.map((flag) => [flag, true])) as Record<PlugFlag, boolean>;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [joined, setJoined] = useState(false);
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [suspended, setSuspended] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [cutOff, setCutOff] = useState<CutOff | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [turn, setTurn] = useState(0);
  const [opened, setOpened] = useState(0);
  const wasCut = useRef(false);
  const [flags, setFlags] = useState<Record<PlugFlag, boolean>>(lastFlags);
  const [flagsLoaded, setFlagsLoaded] = useState(PLUG_FLAGS_OPEN);

  useEffect(() => {
    const cut = () => {
      wasCut.current = true;
      setCutOff(whyCut());
    };
    // An old sign-in has to be renewed first. With no signal that takes long, then gives no session: still signed in.
    const slow = window.setTimeout(() => { if (hasSavedSignIn()) cut(); }, navigator.onLine ? 8000 : 500);
    const settle = (next: Session | null) => {
      window.clearTimeout(slow);
      if (!next && hasSavedSignIn()) {
        cut();
        return;
      }
      // Joining, below, takes the "No connection" page away.
      setSession(next);
      setReady(true);
    };
    void supabasePlugApp.auth.getSession().then(({ data }) => settle(data.session)).catch(() => settle(null));
    const { data } = supabasePlugApp.auth.onAuthStateChange((event, next) => {
      if (event === 'PASSWORD_RECOVERY') sessionStorage.setItem('plug-set-password', '1');
      if (event === 'SIGNED_OUT') forgetAgreement();
      if (next || event === 'SIGNED_OUT') settle(next);
    });
    return () => {
      window.clearTimeout(slow);
      data.subscription.unsubscribe();
    };
  }, []);

  const userId = session?.user?.id || '';
  if (!ready || (userId && !joined && !joinError)) holdPlugCalls();
  useEffect(() => {
    if (!ready) return;
    whoIsIn(userId);
    if (!userId) {
      wasCut.current = false;
      setCutOff(null);
      setRetrying(false);
      setJoined(false);
      setDisplayName(null);
      setSuspended(null);
      setJoinError(null);
      releasePlugCalls();
      return;
    }
    let cancelled = false;
    setJoined(false);
    setDisplayName(null);
    setJoinError(null);
    holdPlugCalls();
    const cut = (why: CutOff) => {
      wasCut.current = true;
      setCutOff(why);
      setRetrying(false);
    };
    const open = () => {
      window.clearTimeout(slow);
      if (wasCut.current) setOpened((n) => n + 1);
      wasCut.current = false;
      setCutOff(null);
      setRetrying(false);
      releasePlugCalls();
    };
    const slow = window.setTimeout(() => cut(whyCut()), 15_000);
    void plugSend<{ displayName?: string | null; suspended?: string | null }>('/join', 'POST', {}, false)
      .then((body) => {
        if (cancelled) return;
        const name = typeof body.displayName === 'string' ? body.displayName.trim() : '';
        setDisplayName(name || null);
        setSuspended(body.suspended || null);
        setJoined(true);
        open();
      })
      .catch(async (err: Error & { status?: number }) => {
        // A sign-in waiting to be renewed isn't sent, so "Sign in required" is only a refusal when one was.
        const sent = Boolean(err.status) && Boolean((await supabasePlugApp.auth.getSession()).data.session);
        if (cancelled) return;
        // Only a real refusal ends here. Anything else can be tried again.
        if (err.status === 403 || (sent && (err.status === 401 || err.message === 'Sign in required'))) {
          setJoinError(err.message || "This account can't use Plug yet");
          open();
          return;
        }
        window.clearTimeout(slow);
        cut(whyCut(sent || !err.status ? err : undefined));
      });
    return () => {
      cancelled = true;
      window.clearTimeout(slow);
    };
  }, [userId, ready, turn]);

  const retry = useCallback(() => {
    setRetrying(true);
    void (async () => {
      const live = userId && (await supabasePlugApp.auth.getSession()).data.session;
      // After a failed renewal the sign-in library waits a minute before it asks again. Starting afresh doesn't.
      if (live) setTurn((n) => n + 1);
      else if (await signInReachable()) window.location.reload();
      else setRetrying(false);
    })();
  }, [userId]);
  useEffect(() => {
    if (!cutOff) return undefined;
    window.addEventListener('online', retry);
    // Asked quietly first, so nothing on the page moves until there is an answer. Never under someone filling a form or using the camera: this may load the pages again.
    const busy = () => Boolean(document.querySelector('.rp-body input, .rp-body textarea, [role="dialog"]'));
    let gone = false, asking = false;
    const stop = nowAndThen(() => {
      if (asking || cutOff === 'account' || busy()) return;
      asking = true;
      void signInReachable().then((yes) => { if (yes && !gone && !busy()) retry(); }).finally(() => { asking = false; });
    }, cutOff === 'offline' ? 20_000 : 60_000);
    return () => { gone = true; stop(); window.removeEventListener('online', retry); };
  }, [cutOff, retry]);

  useEffect(() => {
    if (PLUG_FLAGS_OPEN) return;
    if (session && !joined) return;
    void plugSend<{ flags: Record<PlugFlag, boolean> }>('/flags', 'GET', undefined, false)
      .then((body) => { if (body.flags) { setFlags(body.flags); try { localStorage.setItem(FLAGS, JSON.stringify(body.flags)); } catch { /* private mode */ } } })
      .catch(() => undefined)
      .finally(() => setFlagsLoaded(true));
  }, [session, joined]);

  const value = useMemo<AuthValue>(() => ({
    session,
    ready,
    signedIn: Boolean(session),
    joined,
    displayName,
    suspended,
    setDisplayName,
    joinError,
    cutOff,
    retrying,
    retry,
    opened,
    flags,
    flagsLoaded,
    flagOn: (flag) => sectionEnabled(flag, flags[flag] !== false, false) || PLUG_FLAGS_OPEN,
    signOut: async () => {
      const done = await signOutHere();
      forgetMine();
      if (!done) { forgetAgreement(); window.location.reload(); }
    },
    continueWithGoogle: async () => {
      const { data, error } = await supabasePlugApp.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: plugRedirectTo(),
          queryParams: { prompt: 'select_account' },
          skipBrowserRedirect: true,
        },
      });
      if (error) throw error;
      if (data.url) await openPlugOAuthPage(data.url);
    },
    continueWithApple: async () => {
      const { data, error } = await supabasePlugApp.auth.signInWithOAuth({
        provider: 'apple',
        options: { redirectTo: plugRedirectTo(), skipBrowserRedirect: true },
      });
      if (error) throw error;
      if (data.url) await openPlugOAuthPage(data.url);
    },
    signInWithEmail: async (email, password) => {
      const { error } = await supabasePlugApp.auth.signInWithPassword({ email, password });
      if (error) throw error;
    },
    signUpWithEmail: async (email, password, name) => {
      const { data, error } = await supabasePlugApp.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: plugRedirectTo(), data: { app: 'plug', display_name: name } },
      });
      if (error) throw error;
      return data.session ? 'session' : 'confirm';
    },
    sendPasswordReset: async (email) => {
      const { error } = await supabasePlugApp.auth.resetPasswordForEmail(email, { redirectTo: plugRedirectTo() });
      if (error) throw error;
    },
    setPassword: async (password) => {
      const { error } = await supabasePlugApp.auth.updateUser({ password });
      if (error) throw error;
    },
  }), [flags, flagsLoaded, session, ready, joined, displayName, suspended, joinError, cutOff, retrying, retry, opened]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('Auth is missing');
  return value;
}
