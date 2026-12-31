// Stitch: Roam Fleet sign-in flow — screens 6 (Choose a new password) and 7 (Reset link expired)
import React, { useEffect, useState } from 'react';
import { Link2Off, Lock } from 'lucide-react';
import {
  consumeRecoverySignInHref,
  inviteLinkSession,
  isPasswordRecoveryUrl,
  openRecoveryLink,
  recoveryLinkSession,
  supabaseRecovery,
} from '@roam/auth-client';
import { projectId } from '@roam/api-client';
import { supabase } from '../../../utils/supabase/client';
import { acceptAdminInvite, hasWaitingInvite } from '../../../admin/revamp/adminApi';
import { FleetSigningIn } from './FleetSigningIn';
import {
  AuthHeading,
  AuthSplitShell,
  ErrorBox,
  FieldLabel,
  PasswordInput,
  PrimaryButton,
  RuleRow,
  SecondaryButton,
  StatusIcon,
} from './AuthKit';

type Phase = 'loading' | 'form' | 'invalid';

const MIN_LENGTH = 8;

function redirectHasError(): boolean {
  const query = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  return Boolean(
    query.get('error_description') ||
      hash.get('error_description') ||
      (query.get('error_code') ?? hash.get('error_code')) ||
      query.get('error') === 'access_denied' ||
      hash.get('error') === 'access_denied',
  );
}

export function FleetPasswordRecoveryPage({
  signInHref = '/',
  productName = 'Roam Fleet',
}: {
  signInHref?: string;
  productName?: string;
}) {
  const [doneHref] = useState(() => consumeRecoverySignInHref(signInHref));
  const [invite] = useState(inviteLinkSession);
  // A manager, Fleet Admin or Dominion sent it: the sign-in is in the link itself.
  const [sentReset] = useState(recoveryLinkSession);
  const [phase, setPhase] = useState<Phase>('loading');
  const [waiting, setWaiting] = useState(false);
  const [accountEmail, setAccountEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (redirectHasError() || !(invite || isPasswordRecoveryUrl())) {
      setPhase('invalid');
      return;
    }
    let cancelled = false;
    const { data: listener } = supabaseRecovery.auth.onAuthStateChange((event, session) => {
      if (cancelled || !session) return;
      if (event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN') {
        setAccountEmail(session.user.email ?? '');
        setPhase('form');
      }
    });
    void (async () => {
      if (invite) {
        window.history.replaceState(null, '', window.location.pathname);
        await supabaseRecovery.auth.setSession(invite); // a bad link leaves no session: handled just below
      } else if (sentReset) {
        const opened = await openRecoveryLink(sentReset, { stopped: () => cancelled, onWaiting: () => setWaiting(true) });
        if (cancelled) return;
        window.history.replaceState(null, '', '/reset-password'); // keeps this page open, without the sign-in in the address
        if (!opened) {
          setPhase('invalid');
          return;
        }
      }
      const { data: { session }, error: sessionError } = await supabaseRecovery.auth.getSession();
      if (cancelled) return;
      if (sessionError) {
        setPhase('invalid');
        return;
      }
      if (session) {
        setAccountEmail(session.user.email ?? '');
        setPhase('form');
        return;
      }
      await new Promise((r) => setTimeout(r, 800));
      const { data: { session: retry } } = await supabaseRecovery.auth.getSession();
      if (cancelled) return;
      if (retry) {
        setAccountEmail(retry.user.email ?? '');
        setPhase('form');
      } else {
        setPhase('invalid');
      }
    })();
    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
    };
  }, [invite, sentReset]);

  const longEnough = password.length >= MIN_LENGTH;
  const notEmail =
    password.length > 0 && (!accountEmail || password.trim().toLowerCase() !== accountEmail.trim().toLowerCase());
  const matches = confirm.length > 0 && confirm === password;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!longEnough) {
      setError(`Password must be at least ${MIN_LENGTH} characters.`);
      return;
    }
    if (!notEmail) {
      setError("Your password can't be the same as your email.");
      return;
    }
    if (!matches) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const { error: updateError } = await supabaseRecovery.auth.updateUser({ password });
      if (updateError?.code === 'current_password_required') {
        throw new Error('This email already has a password. Go to sign in and tap "Forgot password" to choose a new one.');
      }
      if (updateError) throw updateError;
      // "Save and sign in": hand the recovery session to the app, then forget it here.
      const { data: { session } } = await supabaseRecovery.auth.getSession();
      if (session) {
        // Invited to Fleet Admin: opening this link proved the email is theirs. If it fails, signing in says what to do.
        if (hasWaitingInvite(session.user)) {
          await acceptAdminInvite(session.access_token).catch((err) => console.warn('[recovery] invite not accepted', err));
        }
        await supabase.auth.setSession({
          access_token: session.access_token,
          refresh_token: session.refresh_token,
        });
        // Forget the copy on this device only. signOut() would cancel the session on the
        // server, and the main client is now using that same session.
        try {
          localStorage.removeItem(`sb-${projectId}-auth-recovery`);
        } catch {
          /* private mode: nothing stored */
        }
      }
      window.location.replace(doneHref);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not save your new password.');
      setSubmitting(false);
    }
  };

  if (phase === 'loading') return <FleetSigningIn label={waiting ? 'Waiting for a connection…' : 'Checking your link…'} />;

  if (phase === 'invalid') {
    return (
      <AuthSplitShell productName={productName}>
        <StatusIcon tone="amber">
          <Link2Off className="h-6 w-6" aria-hidden />
        </StatusIcon>
        <AuthHeading
          title="This link has expired"
          subtitle="Reset links work for 1 hour and only once. Ask for a new one below."
        />
        <div className="space-y-3">
          <PrimaryButton type="button" onClick={() => window.location.replace(`${doneHref}?forgot=1`)}>
            Send a new link
          </PrimaryButton>
          <SecondaryButton type="button" onClick={() => window.location.replace(doneHref)}>
            Back to sign in
          </SecondaryButton>
        </div>
      </AuthSplitShell>
    );
  }

  return (
    <AuthSplitShell productName={productName}>
      <StatusIcon tone="indigo">
        <Lock className="h-6 w-6" aria-hidden />
      </StatusIcon>
      <AuthHeading
        title={invite ? 'Choose a password' : 'Choose a new password'}
        subtitle={accountEmail ? `For ${accountEmail}` : undefined}
      />
      {error ? <ErrorBox title={error} /> : null}
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
        <div>
          <FieldLabel htmlFor="new-password">New password</FieldLabel>
          <PasswordInput
            id="new-password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoFocus
          />
          <ul className="mt-3 space-y-1.5">
            <RuleRow ok={longEnough}>At least {MIN_LENGTH} characters</RuleRow>
            <RuleRow ok={notEmail}>Not the same as your email</RuleRow>
          </ul>
        </div>
        <div>
          <FieldLabel htmlFor="confirm-password">Confirm new password</FieldLabel>
          <PasswordInput
            id="confirm-password"
            autoComplete="new-password"
            value={confirm}
            matched={matches}
            invalid={confirm.length > 0 && confirm.length >= password.length && !matches}
            onChange={(e) => setConfirm(e.target.value)}
            required
          />
        </div>
        <PrimaryButton type="submit" loading={submitting}>
          {invite ? 'Save and continue' : 'Save and sign in'}
        </PrimaryButton>
      </form>
    </AuthSplitShell>
  );
}
