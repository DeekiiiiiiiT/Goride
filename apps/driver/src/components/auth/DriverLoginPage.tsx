import React, { useEffect, useRef, useState } from 'react';
import { KeyRound, Mail } from 'lucide-react';
import type { AuthReturnNotice } from '@roam/auth-client/phoneAuthReturn';
import { ROAM_LEGAL } from '@roam/business-config/legalUrls';
import { supabase } from '../../utils/supabase/client';
import { driverAuthReturn } from '../../utils/driverAuthCallback';
import { ENABLE_PHONE_AUTH } from '../../utils/driverAuthSignup';
import {
  DRIVER_HELP_HREF,
  lastResetEmail,
  sendDriverResetEmail,
} from '../../utils/driverPasswordReset';
import { DriverPhoneAuthWizard } from './DriverPhoneAuthWizard';
import { DriverEmailSignupForm } from './DriverEmailSignupForm';
import { DriverEmailConfirmScreen } from './DriverEmailConfirmScreen';
import {
  BackButton,
  Field,
  Heading,
  IconTile,
  Notice,
  OpeningPage,
  PasswordInput,
  PrimaryButton,
  RoamDriverMark,
  SPLASH_PHOTO,
  SecondaryButton,
  TextButton,
  TextInput,
  ThemeIconButton,
  Wordmark,
} from '../opening/OpeningKit';
import { NeedsSignalNote, useNeedsSignal, useQuickSignalRecheck } from '../offline/NeedsSignal';
import { SocialButtons } from '../opening/SocialButtons';
import { OpenInboxButton } from '../opening/OpenInboxButton';

type View = 'welcome' | 'login' | 'forgot' | 'forgot-sent' | 'signup' | 'signup-email' | 'confirm-email';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function LegalLine() {
  return (
    <p className="ro-legal">
      By continuing, you agree to our{' '}
      <a href={ROAM_LEGAL.termsOfServiceUrl} target="_blank" rel="noopener noreferrer">
        Terms
      </a>{' '}
      and{' '}
      <a href={ROAM_LEGAL.privacyPolicyUrl} target="_blank" rel="noopener noreferrer">
        Privacy Policy
      </a>
      .
    </p>
  );
}

/** Plain words for a failed email sign-in. The wrong-password sentence never says which one was wrong. */
export function friendlySignInError(raw: string): { field: 'password' | 'general'; message: string } {
  if (/invalid login credentials|invalid.*password|invalid.*email/i.test(raw)) {
    return { field: 'password', message: "That email and password don't match. Check them and try again." };
  }
  if (/email not confirmed/i.test(raw)) {
    return { field: 'general', message: 'Confirm your email first. Open the link we sent you, then sign in.' };
  }
  if (/too many|rate limit/i.test(raw)) {
    return { field: 'general', message: 'Too many tries. Wait a minute, then try again.' };
  }
  // P1.6: the app refused it because there is no signal (nothing was sent).
  if (/needs signal/i.test(raw)) {
    return { field: 'general', message: 'Needs signal to sign in. Try again when you have signal.' };
  }
  if (/network|fetch|offline/i.test(raw)) {
    return { field: 'general', message: "We couldn't reach Roam. Check your connection and try again." };
  }
  return { field: 'general', message: "We couldn't sign you in. Try again in a moment." };
}

function initialView(): View {
  if (typeof window === 'undefined') return 'welcome';
  const v = new URLSearchParams(window.location.search).get('view');
  if (v === 'login' || v === 'forgot' || v === 'signup') return v;
  return 'welcome';
}

export interface DriverLoginPageProps {
  /**
   * P0.3 "Sign in again" from the sending lock: open on the sign-in form with the driver's email,
   * and Back returns to the app (nothing on the phone is wiped).
   */
  signInAgain?: { email?: string; onBack: () => void };
}

export function DriverLoginPage({ signInAgain }: DriverLoginPageProps = {}) {
  const [view, setView] = useState<View>(() => (signInAgain ? 'login' : initialView()));
  // G3-01/02: signing in and reset links need signal; what was typed stays on screen.
  const needsSignal = useNeedsSignal();
  useQuickSignalRecheck(needsSignal);
  const [email, setEmail] = useState(() =>
    signInAgain?.email ?? (initialView() === 'forgot' ? lastResetEmail() : ''),
  );
  const [password, setPassword] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // The password stays in memory only while "Check your email" is open (needed to send another link).
  const [pendingConfirm, setPendingConfirm] = useState({ email: '', password: '' });
  const [returned, setReturned] = useState<AuthReturnNotice | null>(null);
  const [usePhone, setUsePhone] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  // Drop ?view=… once read so a reload starts at Welcome.
  useEffect(() => {
    if (window.location.search.includes('view=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  // Google, Apple or an email link came back without signing in: say so next to those buttons.
  useEffect(
    () =>
      driverAuthReturn.listen(notice => {
        setReturned(notice);
        setGeneralError(null);
        setPendingConfirm({ email: '', password: '' });
        setView(v => (v === 'signup' ? v : 'login'));
        window.scrollTo(0, 0);
      }),
    [],
  );

  const go = (next: View) => {
    setReturned(null);
    if (next !== 'confirm-email') setPendingConfirm({ email: '', password: '' });
    setGeneralError(null);
    setEmailError(null);
    setPasswordError(null);
    setView(next);
    window.scrollTo(0, 0);
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (signingIn) return;
    setReturned(null);
    setGeneralError(null);
    setEmailError(null);
    setPasswordError(null);
    if (!EMAIL_RE.test(email.trim())) {
      setEmailError('Enter the email you signed up with.');
      emailRef.current?.focus();
      return;
    }
    if (!password) {
      setPasswordError('Enter your password.');
      passwordRef.current?.focus();
      return;
    }
    setSigningIn(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw error;
    } catch (err: unknown) {
      const friendly = friendlySignInError(err instanceof Error ? err.message : '');
      if (friendly.field === 'password') {
        setPasswordError(friendly.message);
        passwordRef.current?.focus();
      } else {
        setGeneralError(friendly.message);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSendReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    setEmailError(null);
    setGeneralError(null);
    if (!EMAIL_RE.test(email.trim())) {
      setEmailError(email.trim() ? 'Check your email address and try again.' : 'Enter your email first.');
      emailRef.current?.focus();
      return;
    }
    setSending(true);
    try {
      await sendDriverResetEmail(email);
      go('forgot-sent');
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : '';
      setGeneralError(
        /too many|rate limit|seconds/i.test(raw)
          ? 'Too many tries. Wait a minute, then try again.'
          : "We couldn't send the link. Check your connection and try again.",
      );
    } finally {
      setSending(false);
    }
  };

  if (view === 'welcome') {
    return (
      <OpeningPage
        hidePhoneTopbar
        flush
        phoneHero={
          <div className="ro-welcome__hero">
            <img className="ro-brand__photo" src={SPLASH_PHOTO} alt="" fetchPriority="high" decoding="async" />
            <div className="ro-brand__overlay" />
            <div className="ro-welcome__hero-bar">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                <RoamDriverMark size={36} />
                <Wordmark />
              </span>
              <ThemeIconButton glass />
            </div>
          </div>
        }
      >
        <div className="ro-welcome__card">
          <Heading
            title="Welcome to Roam Driver"
            subtitle="Sign in to see your trips and earnings, or become a driver to get started."
          />
          <div className="ro-stack" style={{ gap: 12 }}>
            <PrimaryButton onClick={() => go('login')}>Sign in</PrimaryButton>
            <SecondaryButton onClick={() => go('signup')}>Become a driver</SecondaryButton>
          </div>
          <nav className="ro-footlinks" aria-label="Help and legal">
            <a className="ro-outlink" href={DRIVER_HELP_HREF}>
              Help
            </a>
            <a className="ro-outlink" href={ROAM_LEGAL.privacyPolicyUrl} target="_blank" rel="noopener noreferrer">
              Privacy
            </a>
            <a className="ro-outlink" href={ROAM_LEGAL.termsOfServiceUrl} target="_blank" rel="noopener noreferrer">
              Terms
            </a>
          </nav>
        </div>
      </OpeningPage>
    );
  }

  if (view === 'login') {
    return (
      <OpeningPage
        busy={signingIn}
        nav={<BackButton onClick={() => (signInAgain ? signInAgain.onBack() : go('welcome'))} />}
        actions={
          <>
            {needsSignal ? <NeedsSignalNote className="mb-2 flex justify-center" text="Needs signal to sign in" /> : null}
            <PrimaryButton type="submit" form="driver-signin" loading={signingIn} loadingText="Signing in…" disabled={needsSignal}>
              Sign in
            </PrimaryButton>
          </>
        }
      >
        <Heading title="Welcome back" subtitle="Sign in to see your trips and earnings." />
        {ENABLE_PHONE_AUTH && usePhone ? (
          <DriverPhoneAuthWizard
            shouldCreateUser={false}
            requireTerms={false}
            onVerified={() => setGeneralError(null)}
            onCancel={() => setUsePhone(false)}
          />
        ) : (
          <fieldset
            disabled={signingIn}
            style={{ border: 0, margin: 0, padding: 0, minWidth: 0, opacity: signingIn ? 0.55 : 1 }}
          >
            <SocialButtons disabled={signingIn} returned={returned} onStart={() => setReturned(null)} />
            <form id="driver-signin" noValidate onSubmit={e => void handleSignIn(e)} className="ro-stack">
              <Field id="driver-email" label="Email" error={emailError}>
                {aria => (
                  <TextInput
                    {...aria}
                    ref={emailRef}
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    autoCapitalize="none"
                    placeholder="you@example.com"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                  />
                )}
              </Field>
              <Field
                id="driver-password"
                label="Password"
                error={passwordError}
                labelAction={<TextButton onClick={() => go('forgot')}>Forgot password?</TextButton>}
              >
                {aria => (
                  <PasswordInput
                    {...aria}
                    ref={passwordRef}
                    autoComplete="current-password"
                    placeholder="Your password"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                  />
                )}
              </Field>
            </form>
            {ENABLE_PHONE_AUTH && (
              <TextButton block onClick={() => setUsePhone(true)}>
                Sign in with phone instead
              </TextButton>
            )}
            <TextButton block onClick={() => go('signup')} style={{ marginTop: 8 }}>
              <span className="ro-muted">New to Roam Driver?</span> Become a driver
            </TextButton>
            <LegalLine />
          </fieldset>
        )}
        {generalError && (
          <div style={{ marginTop: 16 }}>
            <Notice tone="error">{generalError}</Notice>
          </div>
        )}
      </OpeningPage>
    );
  }

  if (view === 'forgot') {
    return (
      <OpeningPage
        busy={sending}
        nav={<BackButton onClick={() => go('login')} />}
        actions={
          <>
            {needsSignal ? <NeedsSignalNote className="mb-2 flex justify-center" text="Needs signal to send a reset link" /> : null}
            <PrimaryButton type="submit" form="driver-forgot" loading={sending} loadingText="Sending…" disabled={needsSignal}>
              Send reset link
            </PrimaryButton>
          </>
        }
      >
        <div style={{ marginBottom: 20 }}>
          <IconTile size={48} icon={<KeyRound size={24} />} />
        </div>
        <Heading
          title="Forgot password?"
          subtitle="Enter your email and we'll send you a link to choose a new password."
        />
        <form id="driver-forgot" noValidate onSubmit={e => void handleSendReset(e)}>
          <Field id="driver-forgot-email" label="Email" error={emailError} helper="Use the email you signed up with.">
            {aria => (
              <TextInput
                {...aria}
                ref={emailRef}
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                placeholder="you@example.com"
                value={email}
                onChange={e => setEmail(e.target.value)}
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

  if (view === 'forgot-sent') {
    return (
      <OpeningPage nav={<BackButton onClick={() => go('login')} />} actions={<OpenInboxButton email={email.trim()} />}>
        <div className="ro-center ro-center--fill" role="status">
          <IconTile icon={<Mail size={30} />} />
          <h1 className="ro-title" style={{ marginTop: 20 }}>
            Check your email
          </h1>
          <p className="ro-body">
            If <span style={{ wordBreak: 'break-all' }}>{email.trim()}</span> has a Roam Driver account, we sent a
            link to choose a new password.
          </p>
          <p className="ro-helper" style={{ marginTop: 12 }}>
            The link works once and expires after a short time. Check your spam folder if you can&apos;t find it.
          </p>
          <TextButton block onClick={() => go('forgot')} style={{ marginTop: 16 }}>
            Use a different email
          </TextButton>
        </div>
      </OpeningPage>
    );
  }

  if (view === 'signup-email') {
    return (
      <DriverEmailSignupForm
        onBack={() => go('signup')}
        onSignIn={() => go('login')}
        initialEmail={email}
        onEmailChange={setEmail}
        onConfirmationRequired={(confirmedEmail, confirmedPassword) => {
          setPendingConfirm({ email: confirmedEmail, password: confirmedPassword });
          setEmail(confirmedEmail);
          go('confirm-email');
        }}
      />
    );
  }

  if (view === 'confirm-email') {
    return (
      <DriverEmailConfirmScreen
        email={pendingConfirm.email}
        password={pendingConfirm.password}
        onBack={() => go('signup-email')}
        onSignIn={() => go('login')}
      />
    );
  }

  // Become a driver
  return (
    <OpeningPage
      nav={<BackButton onClick={() => go('welcome')} />}
      actions={<SecondaryButton onClick={() => go('signup-email')}>Continue with email</SecondaryButton>}
    >
      <Heading title="Become a driver" subtitle="Create your Roam Driver account. It only takes a few minutes." />
      <SocialButtons returned={returned} onStart={() => setReturned(null)} />
      <LegalLine />
      {ENABLE_PHONE_AUTH && (
        <div style={{ marginTop: 16 }}>
          <DriverPhoneAuthWizard shouldCreateUser requireTerms onVerified={() => undefined} onCancel={() => go('welcome')} />
        </div>
      )}
      <TextButton block onClick={() => go('login')} style={{ marginTop: 8 }}>
        <span className="ro-muted">Already have an account?</span> Sign in
      </TextButton>
    </OpeningPage>
  );
}
