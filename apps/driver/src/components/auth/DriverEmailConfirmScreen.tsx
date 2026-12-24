import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Mail } from 'lucide-react';
import { supabase } from '../../utils/supabase/client';
import { getDriverAuthRedirectUrl } from '../../utils/driverAuthRedirect';
import { BackButton, IconTile, Notice, OpeningPage, SecondaryButton, TextButton } from '../opening/OpeningKit';
import { OpenInboxButton } from '../opening/OpenInboxButton';
import { signUpDriver } from './DriverEmailSignupForm';

export const RESEND_WAIT_SECONDS = 45;

interface DriverEmailConfirmScreenProps {
  email: string;
  password: string;
  onBack: () => void;
  onSignIn: () => void;
}

export function formatCountdown(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function DriverEmailConfirmScreen({ email, password, onBack, onSignIn }: DriverEmailConfirmScreenProps) {
  const [wait, setWait] = useState(RESEND_WAIT_SECONDS);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const t = window.setTimeout(() => setWait(s => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [wait]);

  const resend = async () => {
    if (wait > 0 || sending) return;
    setSending(true);
    setError(null);
    setSent(false);
    try {
      // resend() always gets a link with the session in it. In the phone app ask for sign-up again
      // instead: Supabase sends a new email for a waiting account, and that link has a one-time code.
      const { error: err } = Capacitor.isNativePlatform()
        ? await signUpDriver(email, password)
        : await supabase.auth.resend({
            type: 'signup',
            email,
            options: { emailRedirectTo: getDriverAuthRedirectUrl() },
          });
      if (err) throw err;
      setSent(true);
      setWait(RESEND_WAIT_SECONDS);
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : '';
      setError(
        /too many|rate limit|seconds/i.test(raw)
          ? 'Too many emails in a short time. Wait a minute, then try again.'
          : "We couldn't send another email. Check your connection and try again.",
      );
      setWait(RESEND_WAIT_SECONDS);
    } finally {
      setSending(false);
    }
  };

  const counting = wait > 0;

  return (
    <OpeningPage nav={<BackButton onClick={onBack} />} actions={<OpenInboxButton email={email} />}>
      <div className="ro-center ro-center--fill">
        <IconTile icon={<Mail size={30} />} />
        <h1 className="ro-title" style={{ marginTop: 20 }}>
          Check your email
        </h1>
        <p className="ro-body">
          We sent a link to <span style={{ wordBreak: 'break-all' }}>{email}</span>. Open the email and tap the
          link to confirm your account.
        </p>
        <div style={{ marginTop: 24 }}>
          <SecondaryButton
            onClick={() => void resend()}
            aria-disabled={counting || undefined}
            disabled={sending}
            loading={sending}
            loadingText="Sending…"
            style={{ width: 'auto', paddingInline: 24, ...(counting ? { opacity: 0.55, cursor: 'not-allowed' } : {}) }}
          >
            {counting ? (
              <>
                Resend email · <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatCountdown(wait)}</span>
              </>
            ) : (
              'Resend email'
            )}
          </SecondaryButton>
          <p className="ro-helper" style={{ marginTop: 8 }}>
            {counting
              ? "Didn't get it? Check your spam folder, then resend when the timer ends."
              : "We'll send another confirmation link to the same email address."}
          </p>
        </div>
        <div aria-live="polite" style={{ marginTop: sent || error ? 12 : 0 }}>
          {sent && <Notice tone="success">We sent another email to {email}.</Notice>}
          {error && <Notice tone="error">{error}</Notice>}
        </div>
        <TextButton block onClick={onSignIn} style={{ marginTop: 8 }}>
          <span className="ro-muted">Already confirmed?</span> Sign in
        </TextButton>
      </div>
    </OpeningPage>
  );
}
