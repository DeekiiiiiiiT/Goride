// Design: docs/stitch/dominion-vault/sample
import React, { useState } from 'react';
import { ArrowLeft, LockOpen, Mail, Shield, Smartphone } from 'lucide-react';
import { supabase } from '../../utils/supabase/client';
import { API_ENDPOINTS } from '../../services/apiConfig';
import { supabaseAnonFunctionHeaders } from '@roam/api-client';
import {
  requestPasswordReset,
  rememberRecoverySignInHref,
  consumeAdminLoginErrorFlash,
  ADMIN_INCORRECT_CREDENTIALS,
  adminPasswordFailureMessage,
  clearDominionAccessDenied,
  dominionAccessDeniedMessage,
  recordDominionAccessDenied,
} from '@roam/auth-client';
import { LockoutCountdown } from '../auth/LockoutCountdown';
import { VaultEmail, VaultGate, VaultGo, VaultHead, VaultNoSignal, VaultNote, VaultPassword } from '../vault/VaultGate';
import { CANNOT_REACH, isNoAnswer, useOnline } from '../vault/useOnline';

const looksLikeEmail = (value: string) => /^\S+@\S+\.\S+$/.test(value.trim());

/**
 * Dominion sign-in. Email, password, then the authenticator code.
 */
export function AdminLoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(() => consumeAdminLoginErrorFlash());
  const [success, setSuccess] = useState<string | null>(null);
  const [lockoutSeconds, setLockoutSeconds] = useState<number | null>(null);
  const [forgotMode, setForgotMode] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [badField, setBadField] = useState<'email' | 'password' | null>(null);
  const mood = useOnline() ? 'locked' : 'offline';

  /** Says what is missing and puts the cursor there. Nothing is sent. */
  const ask = (field: 'email' | 'password', message: string) => {
    setBadField(field);
    setError(message);
    document.getElementById(field)?.focus();
  };

  const switchTo = (forgot: boolean) => {
    setForgotMode(forgot);
    setError(null);
    setSuccess(null);
    setBadField(null);
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return ask('email', 'Enter your email first.');
    if (!looksLikeEmail(email)) return ask('email', 'That email doesn’t look right.');
    setBadField(null);
    setIsLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const { error: resetError } = await requestPasswordReset(email.trim(), 'dominion');
      if (resetError) throw resetError;
      rememberRecoverySignInHref('/');
      setSuccess('If that email has an account, a reset link is on its way.');
      setForgotMode(false);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '';
      setError(isNoAnswer(message) ? CANNOT_REACH : message || 'Could not send reset email');
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return ask('email', 'Enter your email.');
    if (!looksLikeEmail(email)) return ask('email', 'That email doesn’t look right.');
    if (!password) return ask('password', 'Enter your password.');
    setBadField(null);
    setIsLoading(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await fetch(`${API_ENDPOINTS.admin}/admin-login`, {
        method: 'POST',
        headers: supabaseAnonFunctionHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => {
        throw new Error('Dominion didn’t answer. Try again in a minute.');
      });

      if (res.status === 429 || data?.retryAfterSec) {
        if (data?.retryAfterSec) {
          setLockoutSeconds(data.retryAfterSec);
          setError(null);
        } else {
          setError(data?.error || 'Too many login attempts. Please try again later.');
        }
        return;
      }

      if (!res.ok) {
        const count = recordDominionAccessDenied();
        throw new Error(
          count >= 2
            ? dominionAccessDeniedMessage(count)
            : res.status === 401 || res.status === 403
              ? adminPasswordFailureMessage(data?.attemptsRemaining)
              : data.error || ADMIN_INCORRECT_CREDENTIALS,
        );
      }

      clearDominionAccessDenied();
      const { error: sessionError } = await supabase.auth.setSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
      });
      if (sessionError) throw sessionError;
    } catch (err: unknown) {
      console.error('Admin login error:', err);
      const message = err instanceof Error ? err.message : ADMIN_INCORRECT_CREDENTIALS;
      setError(isNoAnswer(message) ? CANNOT_REACH : message);
    } finally {
      setIsLoading(false);
    }
  };

  if (lockoutSeconds !== null && lockoutSeconds > 0) {
    return (
      <LockoutCountdown
        retryAfterSec={lockoutSeconds}
        onExpired={() => {
          setLockoutSeconds(null);
          setError(null);
        }}
      />
    );
  }

  if (helpOpen) {
    return (
      <VaultGate mood={mood}>
        <VaultHead title="Need access?" />
        <div className="dv-help">
          <div style={{ '--c': 'var(--dv-vehicles)' } as React.CSSProperties}>
            <span className="dv-tile" aria-hidden><Shield size={22} /></span>
            <span><strong>No account yet</strong><small>Ask the owner to add you under Staff and roles.</small></span>
          </div>
          <div style={{ '--c': 'var(--dv-stations)' } as React.CSSProperties}>
            <span className="dv-tile" aria-hidden><Smartphone size={22} /></span>
            <span><strong>Lost your authenticator</strong><small>Tell the owner. It can’t be reset from this screen.</small></span>
          </div>
        </div>
        <button type="button" className="dv-btn" onClick={() => setHelpOpen(false)}><ArrowLeft size={18} aria-hidden />Back</button>
      </VaultGate>
    );
  }

  return (
    <VaultGate
      key={forgotMode ? 'forgot' : 'sign-in'}
      mood={mood}
      busy={isLoading}
      error={error}
      onSubmit={(e) => void (forgotMode ? handleForgotPassword(e) : handleLogin(e))}
    >
      <VaultHead title={forgotMode ? 'Reset password' : 'Sign in'} step={forgotMode ? undefined : 1} />
      <VaultNoSignal />
      {error ? <VaultNote kind="bad">{error}</VaultNote> : null}
      {success ? <VaultNote kind="good">{success}</VaultNote> : null}
      <VaultEmail value={email} onChange={setEmail} invalid={badField === 'email'} />
      {forgotMode ? (
        <>
          <VaultGo busy={isLoading} busyText="Sending" icon={<Mail size={19} aria-hidden />}>Email me a link</VaultGo>
          <div className="dv-pair is-one">
            <button type="button" className="dv-btn" disabled={isLoading} onClick={() => switchTo(false)}><ArrowLeft size={18} aria-hidden />Back</button>
          </div>
        </>
      ) : (
        <>
          <VaultPassword id="password" label="Password" autoComplete="current-password" value={password} onChange={setPassword} invalid={badField === 'password'} />
          <VaultGo busy={isLoading} icon={<LockOpen size={19} aria-hidden />}>Unlock</VaultGo>
          <div className="dv-pair">
            <button type="button" className="dv-btn" disabled={isLoading} onClick={() => switchTo(true)}>Forgot password</button>
            <button type="button" className="dv-btn" disabled={isLoading} onClick={() => setHelpOpen(true)}>Need access?</button>
          </div>
        </>
      )}
    </VaultGate>
  );
}
