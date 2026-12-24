import React, { useEffect, useState } from 'react';
import type { AuthReturnNotice } from '@roam/auth-client/phoneAuthReturn';
import {
  isSocialProviderEnabled,
  socialSignInErrorMessage,
  startDriverSocialSignIn,
  type DriverSocialProvider,
} from '../../utils/driverSocialAuth';
import { AppleButton, GoogleButton, Notice, OrDivider } from './OpeningKit';

/**
 * Apple above Google, same size, then the "or use email" line. Both show on every device (Android,
 * iPhone, web) so drivers can use whichever they like. Apple shows once it is switched on in Supabase.
 */
export function SocialButtons({
  disabled,
  returned,
  onStart,
}: {
  disabled?: boolean;
  /** How the last trip to Google, Apple or an email link ended, when it did not sign the driver in. */
  returned?: AuthReturnNotice | null;
  onStart?: () => void;
}) {
  const [busy, setBusy] = useState<DriverSocialProvider | null>(null);
  const [error, setError] = useState<string | null>(null);
  const showGoogle = true;
  const [showApple, setShowApple] = useState(false);

  useEffect(() => {
    let live = true;
    void isSocialProviderEnabled('apple').then(on => {
      if (live) setShowApple(on);
    });
    return () => {
      live = false;
    };
  }, []);

  const start = async (provider: DriverSocialProvider) => {
    setError(null);
    onStart?.();
    setBusy(provider);
    try {
      await startDriverSocialSignIn(provider);
    } catch (err) {
      setError(socialSignInErrorMessage(provider, err));
    } finally {
      setBusy(null);
    }
  };

  if (!showApple && !showGoogle) return null;

  return (
    <>
      <div className="ro-stack" style={{ gap: 12 }}>
        {showApple && (
          <AppleButton
            onClick={() => void start('apple')}
            disabled={disabled || busy !== null}
            loading={busy === 'apple'}
            loadingText="Opening Apple…"
          />
        )}
        {showGoogle && (
          <GoogleButton
            onClick={() => void start('google')}
            disabled={disabled || busy !== null}
            loading={busy === 'google'}
            loadingText="Opening Google…"
          />
        )}
        {error ? (
          <Notice tone="error">{error}</Notice>
        ) : returned ? (
          <Notice tone={returned.tone} live>
            {returned.text}
          </Notice>
        ) : null}
      </div>
      <OrDivider />
    </>
  );
}
