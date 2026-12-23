import React, { useEffect, useRef, useState } from 'react';
import { Check, Hourglass } from 'lucide-react';
import { isPasswordRecoveryUrl, supabaseRecovery } from '@roam/auth-client';
import { lastResetEmail, sendDriverResetEmail } from '../../utils/driverPasswordReset';
import { isDriverWebsite } from '../../utils/driverWebHost';
import { GetAppButton } from '../opening/GetAppPage';
import { DRIVER_PASSWORD_MIN } from './DriverEmailSignupForm';
import {
  BrandTile,
  EmeraldLoading,
  Field,
  Heading,
  IconTile,
  Notice,
  OpeningPage,
  PasswordInput,
  PrimaryButton,
  SecondaryButton,
  Wordmark,
} from '../opening/OpeningKit';

type Phase = 'loading' | 'form' | 'done' | 'invalid';

function linkHasError(): boolean {
  const query = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  return Boolean(
    query.get('error') || hash.get('error') || query.get('error_code') || hash.get('error_code'),
  );
}

/** Roam Driver's own Set a new password screen (opened from the reset email link). */
export function DriverPasswordRecoveryPage() {
  const [phase, setPhase] = useState<Phase>('loading');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (linkHasError() || !isPasswordRecoveryUrl()) {
      setPhase('invalid');
      return;
    }
    let cancelled = false;
    const { data: listener } = supabaseRecovery.auth.onAuthStateChange((event, session) => {
      if (cancelled) return;
      if (session && (event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN')) setPhase('form');
    });
    void (async () => {
      // A reset sent from the Supabase dashboard (not from this app) carries the session in the
      // link itself (#access_token=…&type=recovery). The app's own links use ?code=…, which the
      // recovery client reads by itself.
      const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const accessToken = hash.get('access_token');
      const refreshToken = hash.get('refresh_token');
      if (accessToken && refreshToken && hash.get('type') === 'recovery') {
        window.history.replaceState({}, '', window.location.pathname);
        const { error: setError } = await supabaseRecovery.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        if (cancelled) return;
        return setPhase(setError ? 'invalid' : 'form');
      }
      const { data, error } = await supabaseRecovery.auth.getSession();
      if (cancelled) return;
      if (error) return setPhase('invalid');
      if (data.session) return setPhase('form');
      await new Promise(r => setTimeout(r, 800));
      const { data: retry } = await supabaseRecovery.auth.getSession();
      if (!cancelled) setPhase(retry.session ? 'form' : 'invalid');
    })();
    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setPasswordError(null);
    setConfirmError(null);
    setGeneralError(null);
    if (password.length < DRIVER_PASSWORD_MIN) {
      setPasswordError(`Use at least ${DRIVER_PASSWORD_MIN} characters.`);
      passwordRef.current?.focus();
      return;
    }
    if (password !== confirm) {
      setConfirmError("The passwords don't match. Type it again.");
      confirmRef.current?.focus();
      return;
    }
    setSubmitting(true);
    try {
      const { error } = await supabaseRecovery.auth.updateUser({ password });
      if (error) throw error;
      window.history.replaceState({}, '', '/reset-password');
      await supabaseRecovery.auth.signOut({ scope: 'local' }).catch(() => undefined);
      setPhase('done');
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : '';
      if (/different from the old|same as/i.test(raw)) {
        setPasswordError('Choose a password you have not used before.');
      } else if (/weak|pwned|leaked/i.test(raw)) {
        setPasswordError('Pick a harder password: mix words, numbers and symbols.');
      } else if (/expired|invalid|session/i.test(raw)) {
        setPhase('invalid');
      } else {
        setGeneralError("We couldn't update your password. Check your connection and try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const goSignIn = () => window.location.replace('/?view=login');

  const sendNewLink = async () => {
    const email = lastResetEmail();
    if (!email) {
      window.location.replace('/?view=forgot');
      return;
    }
    setResending(true);
    setGeneralError(null);
    try {
      await sendDriverResetEmail(email);
      setResent(true);
    } catch {
      window.location.replace('/?view=forgot');
    } finally {
      setResending(false);
    }
  };

  if (phase === 'loading') return <EmeraldLoading text="Checking your link…" />;

  const brandNav = (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
      <BrandTile size={36} />
      <Wordmark />
    </span>
  );

  // On the website there is no driver sign-in any more: the next step is the phone app.
  const website = isDriverWebsite();

  if (phase === 'done') {
    return (
      <OpeningPage nav={brandNav} actions={website ? <GetAppButton /> : <PrimaryButton onClick={goSignIn}>Sign in</PrimaryButton>}>
        <div className="ro-center ro-center--fill" role="status">
          <IconTile circle icon={<Check size={34} strokeWidth={2.5} />} />
          <h1 className="ro-title" style={{ marginTop: 20 }}>
            Password updated
          </h1>
          <p className="ro-body">{website ? 'Open the Roam Driver app and sign in with your new password.' : 'You can now sign in with your new password.'}</p>
        </div>
      </OpeningPage>
    );
  }

  if (phase === 'invalid' && website) {
    return (
      <OpeningPage nav={brandNav} actions={<GetAppButton />}>
        <div className="ro-center ro-center--fill">
          <IconTile warm icon={<Hourglass size={30} />} />
          <h1 className="ro-title" style={{ marginTop: 20 }}>
            This reset link has expired
          </h1>
          <p className="ro-body">Open the Roam Driver app and tap Forgot password to get a new link.</p>
        </div>
      </OpeningPage>
    );
  }

  if (phase === 'invalid') {
    const email = lastResetEmail();
    return (
      <OpeningPage
        nav={brandNav}
        actions={
          <>
            <SecondaryButton onClick={goSignIn}>Back to sign in</SecondaryButton>
            <PrimaryButton onClick={() => void sendNewLink()} loading={resending} loadingText="Sending…" disabled={resent}>
              Send a new link
            </PrimaryButton>
          </>
        }
      >
        <div className="ro-center ro-center--fill">
          <IconTile warm icon={<Hourglass size={30} />} />
          <h1 className="ro-title" style={{ marginTop: 20 }}>
            This reset link has expired
          </h1>
          <p className="ro-body">
            Reset links only work once and expire after a short time. Request a new link and we&apos;ll email you
            straight away.
          </p>
          <div aria-live="polite" style={{ marginTop: 16 }}>
            {resent && <Notice tone="success">We sent a new link to {email}. Open it to choose a new password.</Notice>}
          </div>
        </div>
      </OpeningPage>
    );
  }

  return (
    <OpeningPage
      busy={submitting}
      nav={brandNav}
      actions={
        <PrimaryButton type="submit" form="driver-new-password" loading={submitting} loadingText="Updating…">
          Update password
        </PrimaryButton>
      }
    >
      <Heading title="Set a new password" subtitle="Choose a new password for your Roam Driver account." />
      <form id="driver-new-password" noValidate onSubmit={e => void handleSubmit(e)} className="ro-stack">
        <Field
          id="new-password"
          label="New password"
          error={passwordError}
          helper={`Use at least ${DRIVER_PASSWORD_MIN} characters.`}
        >
          {aria => (
            <PasswordInput
              {...aria}
              ref={passwordRef}
              autoComplete="new-password"
              placeholder={`At least ${DRIVER_PASSWORD_MIN} characters`}
              value={password}
              onChange={e => setPassword(e.target.value)}
              autoFocus
            />
          )}
        </Field>
        <Field id="confirm-new-password" label="Confirm new password" error={confirmError}>
          {aria => (
            <PasswordInput
              {...aria}
              ref={confirmRef}
              autoComplete="new-password"
              placeholder="Type it again"
              value={confirm}
              onChange={e => setConfirm(e.target.value)}
            />
          )}
        </Field>
      </form>
      {generalError && (
        <div style={{ marginTop: 16 }}>
          <Notice tone="error">{generalError}</Notice>
        </div>
      )}
    </OpeningPage>
  );
}
