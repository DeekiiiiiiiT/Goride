import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { shouldSkipOauthSurfaceWrite } from '@roam/auth-client';
import { supabase } from '../utils/supabase/client';
import { ensureDriverSurface } from '../utils/ensureDriverSurface';
import { DRIVER_OAUTH_INTENT_KEY } from '../utils/driverAuthSignup';
import { signOutWipe, switchDriverOnPhone } from '../services/offline/signOutWipe';
import { getOfflineOwner } from '../services/offline/offlineOwner';
import {
  isSessionRefusal,
  loadIdentity,
  readStoredAccessToken,
  readStoredAuthUser,
  removeStoredSignIn,
} from '../services/offline/savedIdentity';

interface AuthContextType {
  /** A session the server has accepted in this run. Null while it is not checked yet or refused. */
  session: Session | null;
  /** The driver on screen: from the checked session, or from this phone while it cannot be checked. */
  user: User | null;
  loading: boolean;
  /**
   * P0.3 sending lock: the server really refused the sign-in. Everything still opens and every
   * Save still saves on the phone; nothing is sent until the same driver signs in again.
   */
  sendLocked: boolean;
  /** "Sign in again" was tapped: the sign-in screen is shown over the app (nothing is wiped). */
  signInAgainOpen: boolean;
  openSignInAgain: () => void;
  closeSignInAgain: () => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  session: null,
  user: null,
  loading: true,
  sendLocked: false,
  signInAgainOpen: false,
  openSignInAgain: () => {},
  closeSignInAgain: () => {},
  signOut: async () => {},
});

const storageKey = (): string => (supabase.auth as unknown as { storageKey?: string }).storageKey ?? '';

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [sendLocked, setSendLocked] = useState(false);
  const [signInAgainOpen, setSignInAgainOpen] = useState(false);
  // Id of the driver already on screen: a refresh for the same person (saved name, new token)
  // must not blank the app with the loading screen, or setup restarts at step 1.
  const shownUserId = useRef<string | null>(null);
  // Our own Sign Out (not a server refusal).
  const signingOut = useRef(false);

  const showUser = useCallback((u: User | null) => {
    shownUserId.current = u?.id ?? null;
    setUser(u);
  }, []);

  /** The server refused the sign-in: keep the driver, his copies and his work; stop sending. */
  const lockSending = useCallback(() => {
    setSession(null);
    if (shownUserId.current) setSendLocked(true);
  }, []);

  useEffect(() => {
    let cancelled = false;

    const applySession = async (next: Session) => {
      const previous = shownUserId.current;
      if (previous && previous !== next.user.id) {
        // "Use another account" from Sign in again: the first driver's work stays on the phone,
        // hidden and locked to him; the second driver sees none of it.
        await switchDriverOnPhone(previous);
      }
      setSession(next);
      showUser(next.user);
      setSendLocked(false);
      setSignInAgainOpen(false);
      sessionStorage.removeItem(DRIVER_OAUTH_INTENT_KEY);
      // Only after the server accepted the session, and never in front of the shell (4.2 step 4).
      const patched = await ensureDriverSurface(next.user).catch(() => next.user);
      if (!cancelled && patched !== next.user && shownUserId.current === patched.id) {
        setSession({ ...next, user: patched });
        setUser(patched);
      }
    };

    // 1. Local first: open from what this phone already has. No network wait.
    const openFromPhone = async () => {
      const stored = readStoredAuthUser(storageKey());
      if (stored) {
        showUser(stored as unknown as User);
        return;
      }
      // No sign-in kept, but this driver never signed out on this phone (the hint is only
      // removed by Sign Out): the server refused it earlier. Open his saved copy, sending locked.
      const hint = getOfflineOwner();
      if (hint) {
        const saved = await loadIdentity(hint);
        if (saved && !cancelled) {
          showUser(saved.data.user as unknown as User);
          setSendLocked(true);
        }
      }
    };

    // 2. Background check with the server.
    const checkWithServer = async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (cancelled) return;
        if (data.session) {
          await applySession(data.session);
        } else if (error) {
          if (isSessionRefusal(error)) lockSending();
          // otherwise: cannot check (no signal / timeout). Keep the driver on the phone.
        } else if (shownUserId.current) {
          lockSending();
        }
      } catch (e) {
        // Cannot check is never "signed out" (plan 4.2).
        console.warn('Session check failed; staying on the saved copy', e);
      }
    };

    void (async () => {
      await openFromPhone().catch(() => undefined);
      if (!cancelled) setLoading(false);
      await checkWithServer();
    })();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, next) => {
      if (next?.user && event === 'TOKEN_REFRESHED' && !shownUserId.current) {
        // A refresh that was still running when the driver signed out: never sign him back in.
        removeStoredSignIn(storageKey());
        return;
      }
      if (next?.user) {
        signingOut.current = false;
        const needsSurfacePatch =
          next.user.id !== shownUserId.current && !shouldSkipOauthSurfaceWrite(next.user, 'driver');
        if (needsSurfacePatch && !shownUserId.current) setLoading(true);
        void applySession(next).finally(() => setLoading(false));
        return;
      }
      if (event === 'SIGNED_OUT' && !signingOut.current) {
        // The client drops the session only when the server refused the refresh.
        lockSending();
      }
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [lockSending, showUser]);

  const signOut = async () => {
    signingOut.current = true;
    // 4.10: read copies, drafts, trip and preferences go; waiting work stays locked to this driver.
    const owner = shownUserId.current || user?.id || '';
    await signOutWipe(owner);
    shownUserId.current = null;
    setSession(null);
    setUser(null);
    setSendLocked(false);
    setSignInAgainOpen(false);
    setLoading(false);

    // Sign Out ends the sign-in on this phone at once, signal or not. The client's own signOut
    // waits for its lock, which a stuck offline refresh can hold; its copy would then sign the
    // driver back in on the next open. So: take the token, remove the copy, then tell the server.
    const key = storageKey();
    const token = readStoredAccessToken(key);
    removeStoredSignIn(key);
    if (token) {
      void supabase.auth.admin.signOut(token, 'global').catch(() => undefined);
    }
    void supabase.auth
      .signOut({ scope: 'local' })
      .catch((error) => console.error('Error in supabase signOut:', error))
      .finally(() => {
        removeStoredSignIn(key);
      });
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        loading,
        sendLocked,
        signInAgainOpen,
        openSignInAgain: () => setSignInAgainOpen(true),
        closeSignInAgain: () => setSignInAgainOpen(false),
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
