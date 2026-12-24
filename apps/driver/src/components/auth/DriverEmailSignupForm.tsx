import React, { useRef, useState } from 'react';
import { ROAM_LEGAL } from '@roam/business-config/legalUrls';
import { supabase } from '../../utils/supabase/client';
import { keepSignInSecret } from '../../utils/driverSignInSecret';
import { getDriverAuthRedirectUrl } from '../../utils/driverAuthRedirect';
import {
  BackButton,
  CheckRow,
  Field,
  FieldError,
  Heading,
  Notice,
  OpeningPage,
  PasswordInput,
  PrimaryButton,
  TextButton,
  TextInput,
} from '../opening/OpeningKit';

/** One rule everywhere in Roam Driver (sign-up and reset). */
export const DRIVER_PASSWORD_MIN = 8;

/** Make the account, or send the confirm email again for one that is still waiting. */
export async function signUpDriver(email: string, password: string) {
  const answer = await supabase.auth.signUp({
    email,
    password,
    options: { data: { role: 'driver' }, emailRedirectTo: getDriverAuthRedirectUrl() },
  });
  if (!answer.error) keepSignInSecret();
  return answer;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface DriverEmailSignupFormProps {
  onBack: () => void;
  onSignIn: () => void;
  /** Called when Supabase requires email confirmation (no session yet). */
  onConfirmationRequired: (email: string, password: string) => void;
  /** Email typed earlier (kept when the driver goes Back and returns). */
  initialEmail?: string;
  onEmailChange?: (email: string) => void;
}

type Errors = Partial<Record<'email' | 'password' | 'confirm' | 'terms' | 'general', string>>;

export function DriverEmailSignupForm({
  onBack,
  onSignIn,
  onConfirmationRequired,
  initialEmail = '',
  onEmailChange,
}: DriverEmailSignupFormProps) {
  const [email, setEmailState] = useState(initialEmail);
  const setEmail = (value: string) => {
    setEmailState(value);
    onEmailChange?.(value);
  };
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const formRef = useRef<HTMLFormElement>(null);

  const focusFirstError = () => {
    window.requestAnimationFrame(() => {
      const el = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
      el?.focus();
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    const next: Errors = {};
    if (!EMAIL_RE.test(email.trim())) next.email = 'Enter a real email address, like name@gmail.com.';
    if (password.length < DRIVER_PASSWORD_MIN) next.password = `Use at least ${DRIVER_PASSWORD_MIN} characters.`;
    else if (password !== confirm) next.confirm = "The passwords don't match. Type it again.";
    if (!termsAccepted) next.terms = 'Tick the box to agree to the Terms and Privacy Policy.';
    setErrors(next);
    if (Object.keys(next).length) {
      focusFirstError();
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await signUpDriver(email.trim(), password);
      if (error) throw error;
      // With a session the app moves on to setup by itself; otherwise the email must be confirmed.
      if (!data.session) onConfirmationRequired(email.trim(), password);
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : '';
      if (/already registered|already been registered|already exists/i.test(raw)) {
        setErrors({ email: 'There is already an account with this email. Sign in instead.' });
        focusFirstError();
      } else if (/password/i.test(raw) && /weak|short|characters|pwned|leaked/i.test(raw)) {
        setErrors({ password: 'Pick a harder password: mix words, numbers and symbols.' });
        focusFirstError();
      } else if (/too many|rate limit|seconds/i.test(raw)) {
        setErrors({ general: 'Too many tries. Wait a minute, then try again.' });
      } else {
        setErrors({ general: "We couldn't create your account. Check your connection and try again." });
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <OpeningPage
      busy={loading}
      nav={<BackButton onClick={onBack} />}
      actions={
        <PrimaryButton type="submit" form="driver-create-account" loading={loading} loadingText="Creating account…">
          Create account
        </PrimaryButton>
      }
    >
      <Heading title="Create your account" subtitle="Use your email to set up Roam Driver." />
      <form ref={formRef} id="driver-create-account" noValidate onSubmit={e => void handleSubmit(e)} className="ro-stack">
        <Field id="signup-email" label="Email" error={errors.email}>
          {aria => (
            <TextInput
              {...aria}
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
          id="signup-password"
          label="Password"
          error={errors.password}
          helper={`Use at least ${DRIVER_PASSWORD_MIN} characters.`}
        >
          {aria => (
            <PasswordInput
              {...aria}
              autoComplete="new-password"
              placeholder={`At least ${DRIVER_PASSWORD_MIN} characters`}
              value={password}
              onChange={e => setPassword(e.target.value)}
            />
          )}
        </Field>
        <Field id="signup-confirm" label="Confirm password" error={errors.confirm}>
          {aria => (
            <PasswordInput
              {...aria}
              autoComplete="new-password"
              placeholder="Type it again"
              value={confirm}
              onChange={e => setConfirm(e.target.value)}
            />
          )}
        </Field>
        <div>
          <CheckRow
            checked={termsAccepted}
            onChange={setTermsAccepted}
            invalid={Boolean(errors.terms)}
            describedBy={errors.terms ? 'signup-terms-error' : undefined}
          >
            I agree to the{' '}
            <a className="ro-outlink" href={ROAM_LEGAL.termsOfServiceUrl} target="_blank" rel="noopener noreferrer">
              Terms
            </a>{' '}
            and{' '}
            <a className="ro-outlink" href={ROAM_LEGAL.privacyPolicyUrl} target="_blank" rel="noopener noreferrer">
              Privacy Policy
            </a>
            .
          </CheckRow>
          {errors.terms && <FieldError id="signup-terms-error">{errors.terms}</FieldError>}
        </div>
      </form>
      {errors.general && (
        <div style={{ marginTop: 16 }}>
          <Notice tone="error">{errors.general}</Notice>
        </div>
      )}
      <TextButton block onClick={onSignIn} style={{ marginTop: 8 }}>
        <span className="ro-muted">Already have an account?</span> Sign in
      </TextButton>
    </OpeningPage>
  );
}
