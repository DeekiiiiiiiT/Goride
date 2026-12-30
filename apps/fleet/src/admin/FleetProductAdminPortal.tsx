import React, { useEffect, useState } from 'react';
import { supabaseFleetAdmin as supabase } from '@roam/auth-client';
import {
  hasProductAdminRole,
  jwtPrimaryRole,
  useForgotPassword,
  ADMIN_INCORRECT_CREDENTIALS,
  consumeAdminLoginErrorFlash,
  flashAdminLoginError,
} from '@roam/auth-client';
import type { Session } from '@supabase/supabase-js';
import { Loader2 } from 'lucide-react';
import { PlatformStaffMfaStep, usePlatformStaffMfa } from '@roam/admin-core';
import { Button } from '../components/ui/button';
import { STAFF_ROLE_LABEL, acceptAdminInvite, hasWaitingInvite, isViewOnlyLogin, staffRoleKind } from './revamp/adminApi';
import { FleetAdminApp } from './revamp/FleetAdminApp';

/** Owner / staff label for the menu footer, e.g. "Owner" or "Support". */
function staffRoleLabel(role: string | null): string {
  return STAFF_ROLE_LABEL[staffRoleKind(role)];
}

const MIN_PASSWORD = 12;
/** Someone signed up with this email before the invite was opened. The reset link proves who they are. */
const PASSWORD_EXISTS_MESSAGE = 'This email already has a password. Go to sign in and tap "Forgot password?" to choose a new one.';

/** Opened from the invite email: they choose their password, which also ends any other sign-in on this address. */
export function AcceptInvite({ session, onSession, onCancel }: { session: Session; onSession: (s: Session) => void; onCancel: () => void }) {
  const [password, setPassword] = useState('');
  const [savedPassword, setSavedPassword] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // Trying a second time with the same password: it is saved already.
      if (password !== savedPassword) {
        const { error: saveErr } = await supabase.auth.updateUser(
          savedPassword ? { password, current_password: savedPassword } : { password },
        );
        if (saveErr?.code === 'current_password_required') throw new Error(PASSWORD_EXISTS_MESSAGE);
        if (saveErr && !/different from the old/i.test(saveErr.message)) throw saveErr;
        setSavedPassword(password);
      }
      await acceptAdminInvite(session.access_token);
      const { data, error: freshErr } = await supabase.auth.refreshSession();
      if (freshErr || !data.session) throw freshErr ?? new Error('Sign in with your new password.');
      onSession(data.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not finish. Try again.');
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 px-6">
      <form onSubmit={save} className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-8">
        <h1 className="text-lg font-semibold text-white">Join Roam Fleet Admin</h1>
        <p className="text-sm text-slate-400">Choose a password for {session.user.email}.</p>
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <input
          type="password"
          aria-label="New password"
          placeholder={`At least ${MIN_PASSWORD} characters`}
          autoComplete="new-password"
          minLength={MIN_PASSWORD}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="min-h-12 w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-base text-white"
          required
        />
        <Button type="submit" className="min-h-12 w-full" disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Saving" /> : 'Save and continue'}
        </Button>
        <Button type="button" variant="outline" className="min-h-12 w-full" disabled={busy} onClick={onCancel}>
          Use a different account
        </Button>
      </form>
    </div>
  );
}

function FleetAdminLogin({ onSession }: { onSession: (s: Session) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(() => consumeAdminLoginErrorFlash());
  const [loading, setLoading] = useState(false);
  const {
    forgotMode,
    setForgotMode,
    notice,
    setNotice,
    forgotLoading,
    sendResetEmail,
  } = useForgotPassword('fleet', { signInHref: '/admin' });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (forgotMode) {
      setError(null);
      const err = await sendResetEmail(email);
      if (err) setError(err);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { data, error: signErr } = await supabase.auth.signInWithPassword({ email, password });
      if (signErr || !data.session) {
        setError(ADMIN_INCORRECT_CREDENTIALS);
        return;
      }
      if (!hasProductAdminRole(data.session.user, 'fleet')) {
        await supabase.auth.signOut();
        setError(hasWaitingInvite(data.session.user) ? 'Use "Forgot password" and open the link we email you to finish joining.' : ADMIN_INCORRECT_CREDENTIALS);
        return;
      }
      onSession(data.session);
    } catch {
      setError(ADMIN_INCORRECT_CREDENTIALS);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 px-6">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-8"
      >
        <h1 className="text-lg font-semibold text-white">Roam Fleet Admin</h1>
        <p className="text-sm text-slate-400">Manage rideshare fleet manager accounts.</p>
        {notice && <p className="text-sm text-emerald-400">{notice}</p>}
        {error && <p className="text-sm text-red-400">{error}</p>}
        <input
          type="email"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white"
          required
        />
        {!forgotMode && (
        <input
          type="password"
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white"
          required
        />
        )}
        {!forgotMode && (
          <button
            type="button"
            onClick={() => { setForgotMode(true); setError(null); setNotice(null); }}
            className="text-sm text-amber-400 hover:text-amber-300 text-left"
          >
            Forgot password?
          </button>
        )}
        {forgotMode && (
          <button
            type="button"
            onClick={() => { setForgotMode(false); setError(null); }}
            className="text-sm text-slate-400 hover:text-slate-300 text-left"
          >
            Back to sign in
          </button>
        )}
        <Button type="submit" className="w-full" disabled={loading || forgotLoading}>
          {loading || forgotLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : forgotMode ? 'Send reset email' : 'Sign in'}
        </Button>
      </form>
    </div>
  );
}

export function FleetProductAdminPortal() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [invited, setInvited] = useState<Session | null>(null);

  useEffect(() => {
    void supabase.auth.getSession().then(async ({ data: { session: s } }) => {
      if (s && hasProductAdminRole(s.user, 'fleet')) {
        setSession(s);
      } else if (s && hasWaitingInvite(s.user)) {
        setInvited(s);
      } else if (s) {
        flashAdminLoginError();
        await supabase.auth.signOut();
      }
      setLoading(false);
    });
    // Keep the token current: two-step login and hourly refresh both issue a new one.
    // Without this, screens keep sending the pre-two-step token and the server answers 403.
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'SIGNED_OUT' || !s) return;
      if (!hasProductAdminRole(s.user, 'fleet')) return;
      setSession((prev) => (prev && prev.access_token !== s.access_token ? s : prev));
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const mfa = usePlatformStaffMfa(supabase, session?.user);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-400">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  if (!session && invited) {
    return (
      <AcceptInvite
        session={invited}
        onSession={setSession}
        onCancel={() => void supabase.auth.signOut().then(() => setInvited(null))}
      />
    );
  }

  if (!session) {
    return <FleetAdminLogin onSession={setSession} />;
  }

  if (mfa.status !== 'ready') {
    if (mfa.status === 'required') {
      return (
        <PlatformStaffMfaStep
          client={supabase}
          issuer="Roam Fleet"
          onCancel={() => void supabase.auth.signOut().then(() => setSession(null))}
          onVerified={mfa.confirm}
        />
      );
    }
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-400">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  const role = jwtPrimaryRole(session.user);
  const meta = (session.user.user_metadata ?? {}) as { name?: string; full_name?: string };
  const staffName = (meta.name || meta.full_name || session.user.email || 'Staff').trim();

  return (
    <FleetAdminApp
      token={session.access_token}
      staffEmail={session.user.email ?? ''}
      staffName={staffName}
      staffRole={staffRoleLabel(role)}
      userRole={role}
      viewOnly={isViewOnlyLogin(session.user)}
      onSignOut={() => void supabase.auth.signOut().then(() => setSession(null))}
    />
  );
}
