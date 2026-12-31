// Stitch: Roam Fleet sign-in flow — screens 1–5 and 22 (docs/stitch/fleet-sign-in-flow-prompt.txt)
import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, Lock, MailCheck } from 'lucide-react';
import { supabase } from '../../utils/supabase/client';
import { oldSignInEnded } from '../../utils/fleetSignOut';
import { fleetAuthReturn } from '../../utils/fleetAuthCallback';
import { clearSignupKind } from '../../utils/signupKind';
import { API_ENDPOINTS } from '../../services/apiConfig';
import { IS_ENTERPRISE_PRODUCT, withProductLineHeaders } from '../../config/productLine';
import { supabaseAnonFunctionHeaders } from '@roam/api-client';
import { useForgotPassword } from '@roam/auth-client';
import { isNativeCapacitorPlatform } from '@roam/types';
import { fleetResetAppLink } from '../../utils/fleetPasswordReset';
import { InstallAppButton } from '../pwa/PwaLifecycleHost';
import {
  AppleButton,
  ArrowIcon,
  AuthHeading,
  AuthSplitShell,
  BackButton,
  ErrorBox,
  FieldLabel,
  GoogleButton,
  OrDivider,
  PasswordInput,
  PillButton,
  PrimaryButton,
  SecondaryButton,
  StatusIcon,
  SuccessBox,
  SwitchLine,
  TermsLine,
  TextField,
} from './fleet-auth/AuthKit';
import { oauthErrorMessage, startFleetOAuth, type FleetOAuthProvider } from './fleet-auth/fleetOAuth';

type View = 'signin' | 'forgot' | 'sent';
type SignInError = { title: string; body?: string };

const RESEND_COOLDOWN_SEC = 45;

function formatClock(totalSec: number): string {
  const s = Math.max(0, Math.ceil(totalSec));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

/* ── Sign-in paused (lockout) ─────────────────────────────────────────── */

function SignInPaused({
  retryAfterSec,
  onExpired,
  onReset,
}: {
  retryAfterSec: number;
  onExpired: () => void;
  onReset: () => void;
}) {
  const [endsAt] = useState(() => Date.now() + retryAfterSec * 1000);
  const [left, setLeft] = useState(retryAfterSec);

  useEffect(() => {
    const t = window.setInterval(() => {
      const next = (endsAt - Date.now()) / 1000;
      if (next <= 0) {
        window.clearInterval(t);
        onExpired();
        return;
      }
      setLeft(next);
    }, 250);
    return () => window.clearInterval(t);
  }, [endsAt, onExpired]);

  const fraction = Math.max(0, Math.min(1, left / retryAfterSec));
  const r = 44;
  const circ = 2 * Math.PI * r;

  return (
    <div className="rounded-[20px] border border-[#e2e8f0]/80 bg-[#ffffff] px-8 py-10 text-center shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_rgba(15,23,42,0.06)] dark:border-[#2a2a35] dark:bg-[#16161f]">
      <div className="relative mx-auto mb-6 h-24 w-24">
        <svg className="h-24 w-24 -rotate-90" viewBox="0 0 100 100" aria-hidden>
          <circle cx="50" cy="50" r={r} fill="#fffbeb" stroke="#fde68a" strokeWidth="4" className="dark:fill-[#451a03]" />
          <circle
            cx="50"
            cy="50"
            r={r}
            fill="none"
            stroke="#d97706"
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={circ * (1 - fraction)}
          />
        </svg>
        <Lock className="absolute left-1/2 top-1/2 h-8 w-8 -translate-x-1/2 -translate-y-1/2 text-[#d97706]" aria-hidden />
      </div>
      <h2 className="text-[28px] font-semibold tracking-tight text-[#0f172a] dark:text-[#f8fafc]">Sign-in paused</h2>
      <p className="mx-auto mt-3 max-w-[320px] text-[15px] leading-relaxed text-[#64748b] dark:text-[#a1a1aa]">
        Too many wrong passwords. For your safety, try again in:
      </p>
      <p className="my-6 text-5xl font-semibold tabular-nums tracking-tight text-[#0f172a] dark:text-[#f8fafc]" aria-live="polite">
        {formatClock(left)}
      </p>
      <PrimaryButton type="button" onClick={onReset}>
        Reset your password
      </PrimaryButton>
      <p className="mt-4 text-[13px] text-[#64748b] dark:text-[#a1a1aa]">Or wait and sign in again when the timer ends.</p>
    </div>
  );
}

/* ── Page ─────────────────────────────────────────────────────────────── */

export function LoginPage() {
  // "Send a new link" on an expired reset link lands here with ?forgot=1.
  const [view, setView] = useState<View>(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('forgot') === '1'
      ? 'forgot'
      : 'signin',
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<SignInError | null>(null);
  const [passwordInvalid, setPasswordInvalid] = useState(false);
  const [lockoutSeconds, setLockoutSeconds] = useState<number | null>(null);
  const [oauthBusy, setOauthBusy] = useState<FleetOAuthProvider | null>(null);
  const [sentTo, setSentTo] = useState('');
  const [resendIn, setResendIn] = useState(0);
  const [resent, setResent] = useState(false);

  const [registrationMode, setRegistrationMode] = useState<'open' | 'invite_only' | 'domain_restricted'>('open');
  const [platformDisplayName, setPlatformDisplayName] = useState(
    IS_ENTERPRISE_PRODUCT ? 'Roam Enterprise' : 'Roam Fleet',
  );
  const recoverySurface = IS_ENTERPRISE_PRODUCT ? 'enterprise' : 'fleet';
  const { forgotLoading, sendResetEmail } = useForgotPassword(recoverySurface, { signInHref: '/', appLink: fleetResetAppLink() });

  useEffect(() => {
    fetch(`${API_ENDPOINTS.admin}/platform-status`, {
      headers: withProductLineHeaders(supabaseAnonFunctionHeaders()),
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.registrationMode) setRegistrationMode(data.registrationMode);
        if (data.platformName) setPlatformDisplayName(data.platformName);
      })
      .catch(() => {});
  }, []);

  // Phone app: Google or Apple came back without signing in.
  useEffect(
    () =>
      fleetAuthReturn.listen((notice) => {
        setView('signin');
        setOauthBusy(null);
        setError({ title: notice.text });
      }),
    [],
  );

  // Resend cool-down on "Check your email".
  useEffect(() => {
    if (resendIn <= 0) return;
    const t = window.setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => window.clearTimeout(t);
  }, [resendIn]);

  const goTo = (next: View) => {
    setError(null);
    setPasswordInvalid(false);
    setView(next);
  };

  const onLockoutExpired = useCallback(() => {
    setLockoutSeconds(null);
    setError(null);
  }, []);

  const handleOAuth = async (provider: FleetOAuthProvider) => {
    setError(null);
    setOauthBusy(provider);
    // Someone new who starts here picked nothing; an earlier pick on this device isn't theirs.
    clearSignupKind();
    try {
      await startFleetOAuth(provider);
      // Phone app: the page is still here behind the browser. Closing it must leave working buttons.
      if (isNativeCapacitorPlatform()) setOauthBusy(null);
    } catch (err) {
      setError({ title: oauthErrorMessage(provider, err) });
      setOauthBusy(null);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);
    setPasswordInvalid(false);

    try {
      await oldSignInEnded();
      // All password sign-in goes through the server route (rate limiting + role gating).
      const res = await fetch(`${API_ENDPOINTS.admin}/fleet-login`, {
        method: 'POST',
        headers: withProductLineHeaders(
          supabaseAnonFunctionHeaders({ 'Content-Type': 'application/json' }),
        ),
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => null);

      if (res.status === 429) {
        if (data?.retryAfterSec) {
          setLockoutSeconds(data.retryAfterSec);
        } else {
          setError({ title: 'Too many tries.', body: data?.error || 'Please wait a few minutes, then try again.' });
        }
        return;
      }

      if (!res.ok) {
        if (res.status === 403 && data?.wrongProductLine) {
          setError({ title: 'Wrong app.', body: data.error || 'Please sign in on the correct Roam app.' });
          return;
        }
        if (data?.retryAfterSec) {
          setLockoutSeconds(data.retryAfterSec);
          return;
        }
        const msg: string = data?.error || 'Login failed';
        if (msg === 'Invalid email or password.' || res.status === 401) {
          setPasswordInvalid(true);
          setPassword('');
          const left = data?.attemptsRemaining;
          setError({
            title: "That password didn't work.",
            body:
              left === 0
                ? 'Sign-in is now paused for a few minutes. Reset your password, or wait and try again.'
                : typeof left === 'number' && left <= 3
                  ? `Check it and try again. ${left} ${left === 1 ? 'try' : 'tries'} left before sign-in pauses.`
                  : 'Check your email and password and try again.',
          });
        } else {
          setError({ title: msg });
        }
        return;
      }

      await supabase.auth.setSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
      });
      // AuthContext picks up the new session and moves on.
    } catch (err: unknown) {
      console.error('Login error:', err);
      const msg = err instanceof Error ? err.message : '';
      if (/failed to fetch|networkerror|load failed|aborted/i.test(msg)) {
        setError({
          title: "Can't reach Roam right now.",
          body: 'Check your internet connection. If you use an ad-blocker, allow roamfleet.co and supabase.co, then try again.',
        });
      } else {
        setError({ title: msg || 'Could not sign in. Try again.' });
      }
    } finally {
      setIsLoading(false);
    }
  };

  const sendReset = async (target: string): Promise<boolean> => {
    setError(null);
    const err = await sendResetEmail(target);
    if (err) {
      setError({ title: err });
      return false;
    }
    setSentTo(target.trim());
    setResendIn(RESEND_COOLDOWN_SEC);
    return true;
  };

  const goCreateFleet = () => {
    window.location.href = '/signup';
  };

  /* ── Views ── */

  if (lockoutSeconds !== null && lockoutSeconds > 0) {
    return (
      <AuthSplitShell productName={platformDisplayName}>
        <SignInPaused
          retryAfterSec={lockoutSeconds}
          onExpired={onLockoutExpired}
          onReset={() => {
            setLockoutSeconds(null);
            goTo('forgot');
          }}
        />
      </AuthSplitShell>
    );
  }

  if (view === 'forgot') {
    return (
      <AuthSplitShell productName={platformDisplayName}>
        <BackButton label="Back to sign in" onClick={() => goTo('signin')} />
        <StatusIcon tone="indigo">
          <KeyRound className="h-6 w-6" aria-hidden />
        </StatusIcon>
        <AuthHeading
          title="Forgot your password?"
          subtitle="Enter your email and we'll send you a link to choose a new one."
        />
        {error ? <ErrorBox title={error.title}>{error.body}</ErrorBox> : null}
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void sendReset(email).then((ok) => {
              if (ok) {
                setResent(false);
                setView('sent');
              }
            });
          }}
        >
          <TextField
            id="forgot-email"
            label="Email"
            type="email"
            autoComplete="email"
            placeholder="you@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoFocus
          />
          <PrimaryButton type="submit" loading={forgotLoading}>
            Send reset link
          </PrimaryButton>
        </form>
        <p className="mt-5 text-center text-[13px] leading-relaxed text-[#64748b] dark:text-[#a1a1aa]">
          Signed up with Google or Apple? Use that button on the sign-in page instead.
        </p>
      </AuthSplitShell>
    );
  }

  if (view === 'sent') {
    return (
      <AuthSplitShell productName={platformDisplayName}>
        <StatusIcon tone="green">
          <MailCheck className="h-6 w-6" aria-hidden />
        </StatusIcon>
        <AuthHeading
          title="Check your email"
          subtitle={
            <>
              We sent a reset link to{' '}
              <span className="font-medium text-[#0f172a] dark:text-[#f8fafc]">{sentTo}</span>. The link works for 1
              hour.
            </>
          }
        />
        {error ? <ErrorBox title={error.title}>{error.body}</ErrorBox> : null}
        {resent && !error ? <SuccessBox>We sent another link. Use the newest email.</SuccessBox> : null}
        <div className="space-y-3">
          <PrimaryButton type="button" onClick={() => { window.location.href = 'mailto:'; }}>
            Open email app
          </PrimaryButton>
          <SecondaryButton
            type="button"
            disabled={resendIn > 0}
            loading={forgotLoading}
            onClick={() => void sendReset(sentTo).then((ok) => setResent(ok))}
          >
            Resend link
          </SecondaryButton>
          <p className="h-5 text-center text-[13px] text-[#64748b] dark:text-[#a1a1aa]">
            {resendIn > 0 ? `You can resend in ${formatClock(resendIn)}.` : ''}
          </p>
        </div>
        <div className="mt-6">
          <SecondaryButton type="button" onClick={() => goTo('signin')}>
            Back to sign in
          </SecondaryButton>
        </div>
      </AuthSplitShell>
    );
  }

  return (
    <AuthSplitShell productName={platformDisplayName}>
      <AuthHeading title="Welcome back" subtitle="Sign in to your fleet." />

      {error ? <ErrorBox title={error.title}>{error.body}</ErrorBox> : null}

      {/* Roam Enterprise shares this page, but its owners can't be made through the Fleet setup steps. */}
      {!IS_ENTERPRISE_PRODUCT ? (
        <>
          <div className="space-y-3">
            <GoogleButton loading={oauthBusy === 'google'} disabled={oauthBusy !== null} onClick={() => void handleOAuth('google')} />
            <AppleButton loading={oauthBusy === 'apple'} disabled={oauthBusy !== null} onClick={() => void handleOAuth('apple')} />
          </div>
          <OrDivider />
        </>
      ) : null}

      <form onSubmit={handleLogin} className="space-y-4">
        <TextField
          id="email"
          label="Email"
          type="email"
          autoComplete="email"
          placeholder="you@company.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <div>
          <FieldLabel
            htmlFor="password"
            right={<PillButton onClick={() => goTo('forgot')}>Forgot password?</PillButton>}
          >
            Password
          </FieldLabel>
          <PasswordInput
            id="password"
            autoComplete="current-password"
            placeholder="••••••••"
            value={password}
            invalid={passwordInvalid}
            onChange={(e) => {
              setPassword(e.target.value);
              if (passwordInvalid) setPasswordInvalid(false);
            }}
            required
          />
        </div>
        <div className="pt-2">
          <PrimaryButton type="submit" loading={isLoading}>
            {isLoading ? 'Signing in…' : 'Sign in'}
            {!isLoading ? <ArrowIcon /> : null}
          </PrimaryButton>
        </div>
      </form>

      {registrationMode === 'invite_only' ? (
        <p className="mt-6 text-center text-sm text-[#64748b] dark:text-[#a1a1aa]">
          Joining a fleet? Ask the owner to invite you.
        </p>
      ) : (
        <SwitchLine prompt={`New to ${platformDisplayName}?`} action="Create your fleet" onClick={goCreateFleet} />
      )}

      <TermsLine />

      <div className="mt-6">
        <InstallAppButton className="inline-flex h-11 w-full items-center justify-center rounded-[12px] border border-[#e2e8f0] text-sm font-medium text-[#334155] hover:bg-[#f8fafc] dark:border-[#2a2a35] dark:text-[#e2e8f0]" />
      </div>
    </AuthSplitShell>
  );
}
