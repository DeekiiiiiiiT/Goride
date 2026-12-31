// Stitch: Roam Fleet sign-in flow — screen 10 (Sign up with email)
import React, { useState } from 'react';
import { API_ENDPOINTS } from '../../../services/apiConfig';
import { withProductLineHeaders } from '../../../config/productLine';
import { supabaseAnonFunctionHeaders } from '@roam/api-client';
import { supabase } from '../../../utils/supabase/client';
import { oldSignInEnded } from '../../../utils/fleetSignOut';
import { clearSignupKind } from '../../../utils/signupKind';
import type { OpenKindId } from '../../../config/transportKinds';
import {
  AuthHeading,
  BackButton,
  ErrorBox,
  FieldLabel,
  PasswordInput,
  PrimaryButton,
  RuleRow,
  SwitchLine,
  TextField,
} from '../fleet-auth/AuthKit';

interface FleetEmailSignupFormProps {
  kind: OpenKindId;
  onBack: () => void;
  onSuccess: () => void;
  onSignIn: () => void;
  allowedDomains?: string[];
  passwordPolicy: {
    minLength: number;
    requireUppercase: boolean;
    requireNumber: boolean;
    requireSpecialChar: boolean;
  } | null;
}

export function FleetEmailSignupForm({
  kind,
  onBack,
  onSuccess,
  onSignIn,
  allowedDomains = [],
  passwordPolicy,
}: FleetEmailSignupFormProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const minLen = passwordPolicy?.minLength ?? 8;
  const longEnough = password.length >= minLen;
  const matches = confirm.length > 0 && confirm === password;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!termsAccepted) {
      setError('Please accept the Terms and Privacy Policy.');
      return;
    }
    if (!longEnough) {
      setError(`Password must be at least ${minLen} characters.`);
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      await oldSignInEnded();
      const res = await fetch(`${API_ENDPOINTS.admin}/signup`, {
        method: 'POST',
        headers: withProductLineHeaders(
          supabaseAnonFunctionHeaders({ 'Content-Type': 'application/json' }),
        ),
        body: JSON.stringify({
          email: email.trim(),
          password,
          name: name.trim() || email.split('@')[0],
          role: 'admin',
          serviceLines: [kind],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Signup failed');
      clearSignupKind();

      if (data.access_token && data.refresh_token) {
        await supabase.auth.setSession({
          access_token: data.access_token,
          refresh_token: data.refresh_token,
        });
        onSuccess();
        return;
      }

      setError('Account created. Please sign in.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      setError(
        /failed to fetch|networkerror|load failed/i.test(msg)
          ? "Can't reach Roam right now. Check your internet connection, then try again."
          : msg || 'Could not create account.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <BackButton onClick={onBack} />
      <AuthHeading title="Sign up with email" subtitle="You'll use this to sign in to Roam Fleet." />
      {error ? <ErrorBox title={error} /> : null}
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <TextField
          id="signup-name"
          label="Full name"
          autoComplete="name"
          placeholder="Your name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
        <div>
          <TextField
            id="signup-email"
            label="Email"
            type="email"
            autoComplete="email"
            placeholder="you@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          {allowedDomains.length > 0 ? (
            <p className="mt-2 text-[13px] text-[#b45309] dark:text-[#fbbf24]">
              Only these emails can sign up: {allowedDomains.map((d) => '@' + d).join(', ')}
            </p>
          ) : null}
        </div>
        <div>
          <FieldLabel htmlFor="signup-password">Password</FieldLabel>
          <PasswordInput
            id="signup-password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <ul className="mt-2.5">
            <RuleRow ok={longEnough}>At least {minLen} characters</RuleRow>
          </ul>
        </div>
        <div>
          <FieldLabel htmlFor="signup-confirm">Confirm password</FieldLabel>
          <PasswordInput
            id="signup-confirm"
            autoComplete="new-password"
            value={confirm}
            matched={matches}
            onChange={(e) => setConfirm(e.target.value)}
            required
          />
        </div>
        <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm text-[#334155] dark:text-[#e2e8f0]">
          <input
            type="checkbox"
            checked={termsAccepted}
            onChange={(e) => setTermsAccepted(e.target.checked)}
            className="h-5 w-5 rounded-md border-[#cbd5e1] accent-[#4f46e5]"
          />
          <span>I accept the Terms and Privacy Policy.</span>
        </label>
        <PrimaryButton type="submit" loading={loading}>
          Create account
        </PrimaryButton>
      </form>
      <SwitchLine prompt="Already have a fleet?" action="Sign in" onClick={onSignIn} />
    </>
  );
}
