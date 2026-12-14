import React, { useState } from 'react';
import { shouldShowNativeGoogleAuth } from '../../utils/openNativeOAuthUrl';
import {
  socialSignInErrorMessage,
  startDriverSocialSignIn,
  type DriverSocialProvider,
} from '../../utils/driverSocialAuth';
import { AppleButton, GoogleButton, Notice } from './OpeningKit';

/**
 * Apple above Google, same size. Google stays hidden on the Android app (Play review: in-app
 * Google sign-in failed there); Apple shows everywhere.
 */
export function SocialButtons({ disabled }: { disabled?: boolean }) {
  const [busy, setBusy] = useState<DriverSocialProvider | null>(null);
  const [error, setError] = useState<string | null>(null);
  const showGoogle = shouldShowNativeGoogleAuth();

  const start = async (provider: DriverSocialProvider) => {
    setError(null);
    setBusy(provider);
    try {
      await startDriverSocialSignIn(provider);
    } catch (err) {
      setError(socialSignInErrorMessage(provider, err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="ro-stack" style={{ gap: 12 }}>
      <AppleButton
        onClick={() => void start('apple')}
        disabled={disabled || busy !== null}
        loading={busy === 'apple'}
        loadingText="Opening Apple…"
      />
      {showGoogle && (
        <GoogleButton
          onClick={() => void start('google')}
          disabled={disabled || busy !== null}
          loading={busy === 'google'}
          loadingText="Opening Google…"
        />
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
