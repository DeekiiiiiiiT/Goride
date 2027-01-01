import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { jwtPrimaryRole } from '@roam/auth-client';
import { supabase } from '../../utils/supabase/client';
import { endFleetSignIn } from '../../utils/fleetSignOut';
import { resolveRole, Role } from '../../utils/permissions';
import { clearSignupKind } from '../../utils/signupKind';
import { clearRentalDrafts } from '../../utils/rentalDrafts';
import { clearChecks } from '../rentals/checkStore';
import { needsFleetOwnerProvision } from '../../utils/fleetOwnerUser';
import { fetchTeamAccess, type TeamAccess } from '../../services/teamAccess';
import { toast } from 'sonner';
import { SIGN_IN_REJECTED_EVENT } from '../../services/signInRejected';

type UserRole = 'admin' | 'manager' | 'viewer' | 'driver' | 'superadmin';

interface AuthContextType {
  session: Session | null;
  user: User | null;
  role: UserRole | null;
  resolvedRole: Role | null;
  organizationId: string | null;
  loading: boolean;
  needsProvision: boolean;
  teamAccess: TeamAccess | null;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  session: null,
  user: null,
  role: null,
  resolvedRole: null,
  organizationId: null,
  loading: true,
  needsProvision: false,
  teamAccess: null,
  signOut: async () => {},
  refreshSession: async () => {},
});

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  // Derive organizationId from app_metadata (authz source). Fleet owners default to self-id.
  const deriveOrgId = (u: User): string | null => {
    const appMeta = u.app_metadata || {};
    const explicit = appMeta.organizationId as string | undefined;
    if (explicit) return explicit;
    const r = jwtPrimaryRole(u);
    if (r === 'admin' || r === 'fleet_owner') return u.id;
    return null;
  };

  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<UserRole | null>(null);
  const [resolvedRole, setResolvedRole] = useState<Role | null>(null);
  const [organizationId, setOrganizationId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsProvision, setNeedsProvision] = useState(false);
  const [teamAccess, setTeamAccess] = useState<TeamAccess | null>(null);

  // The last company answer, and whose it is: a check that fails later (no signal) must not undo it.
  const lastAccess = useRef<{ userId: string; access: TeamAccess } | null>(null);

  const applyAccess = useCallback((access: TeamAccess | null) => {
    setTeamAccess(access);
    if (!access) return;
    if (access.portal) {
      setResolvedRole(resolveRole(access.role));
      if (access.organizationId) setOrganizationId(access.organizationId);
      // Has a company, so it is never asked to start one (an owner it was handed to has no owner role on the login).
      if (access.organizationId || access.role !== 'fleet_owner') setNeedsProvision(false);
    } else if (access.pendingInvite) {
      setNeedsProvision(false);
    }
  }, []);

  const hydrate = useCallback(async (next: Session | null) => {
    setSession(next);
    setUser(next?.user ?? null);
    if (next?.user) {
      const userRole = (jwtPrimaryRole(next.user) || null) as UserRole | null;
      setRole(userRole);
      setResolvedRole(resolveRole(userRole));
      setOrganizationId(deriveOrgId(next.user));
      setNeedsProvision(needsFleetOwnerProvision(next.user));
      if (next.access_token) {
        const userId = next.user.id;
        const access = await fetchTeamAccess(next.access_token);
        if (access) lastAccess.current = { userId, access };
        applyAccess(access ?? (lastAccess.current?.userId === userId ? lastAccess.current.access : null));
      }
    } else {
      setRole(null);
      setResolvedRole(null);
      setOrganizationId(null);
      setNeedsProvision(false);
      setTeamAccess(null);
    }
  }, [applyAccess]);

  const refreshSession = useCallback(async () => {
    const { data: { session: next } } = await supabase.auth.refreshSession();
    const session = next ?? (await supabase.auth.getSession()).data.session;
    await hydrate(session);
  }, [hydrate]);

  useEffect(() => {
    const initSession = async () => {
      try {
        const { data: { session: next }, error } = await supabase.auth.getSession();
        if (error) {
          console.warn('Session init error (clearing stale tokens):', error.message);
          await supabase.auth.signOut({ scope: 'local' });
          setSession(null);
          setUser(null);
          setRole(null);
          setResolvedRole(null);
          setTeamAccess(null);
          setLoading(false);
          return;
        }
        await hydrate(next);
      } catch (error: unknown) {
        console.error('Error fetching session:', error);
        try { await supabase.auth.signOut({ scope: 'local' }); } catch { /* already signed out */ }
      } finally {
        setLoading(false);
      }
    };

    void initSession();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => {
      void hydrate(next).finally(() => setLoading(false));
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [hydrate]);

  /**
   * The server can end a sign-in this tab still holds (e.g. signing in to Fleet Admin on the
   * same address). Check once when the server refuses a request or the tab comes back into view:
   * a dead sign-in goes to the sign-in screen; a newer one from another tab is picked up.
   */
  useEffect(() => {
    let checking = false;
    const checkSignIn = async () => {
      if (checking) return;
      checking = true;
      try {
        const { data: { session: stored } } = await supabase.auth.getSession();
        if (!stored) {
          if (session) await hydrate(null);
          return;
        }
        const { error } = await supabase.auth.getUser(stored.access_token);
        if (!error) {
          if (stored.access_token !== session?.access_token) await hydrate(stored);
          return;
        }
        const status = (error as { status?: number }).status;
        if (status === 401 || status === 403) {
          await supabase.auth.signOut({ scope: 'local' });
          await hydrate(null);
          toast.error('You were signed out. Please sign in again.');
        }
      } catch {
        /* offline or network blip: leave the session alone */
      } finally {
        checking = false;
      }
    };
    const onRejected = () => void checkSignIn();
    const onVisible = () => {
      if (document.visibilityState === 'visible' && session) void checkSignIn();
    };
    window.addEventListener(SIGN_IN_REJECTED_EVENT, onRejected);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener(SIGN_IN_REJECTED_EVENT, onRejected);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [session, hydrate]);

  const signOut = async () => {
    // 1. Clear local state immediately to update UI
    setSession(null);
    setUser(null);
    setRole(null);
    setResolvedRole(null);
    setOrganizationId(null);
    setTeamAccess(null);
    setLoading(false);

    // The next person on this device picks for themself.
    clearSignupKind();
    clearRentalDrafts();
    clearChecks();

    // 2. Supabase sign out; a new sign-in waits for it (see fleetSignOut)
    await endFleetSignIn();
  };

  return (
    <AuthContext.Provider value={{ session, user, role, resolvedRole, organizationId, loading, needsProvision, teamAccess, signOut, refreshSession }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);