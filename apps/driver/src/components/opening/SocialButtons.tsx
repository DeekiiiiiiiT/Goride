import React, { useEffect, useState } from 'react';
import { shouldShowNativeGoogleAuth } from '../../utils/openNativeOAuthUrl';
import {
  isSocialProviderEnabled,
  socialSignInErrorMessage,
  startDriverSocialSignIn,
  type DriverSocialProvider,
} from '../../utils/driverSocialAuth';
import { AppleButton, GoogleButton, Notice, OrDivider } from './OpeningKit';

/**
 * Apple above Google, same size, then the "or use email" line. Apple shows only once it is switched on
 * in Supabase. Google stays hidden on the Android app (Play review: in-app Google sign-in failed there).
 * With no button to show, nothing is drawn (not even the divider).
 */
export function SocialButtons({ disabled }: { disabled?: boolean }) {
  const [busy, setBusy] = useState<DriverSocialProvider | null>(null);
  const [error, setError] = useState<string | null>(null);
  const showGoogle = shouldShowNativeGoogleAuth();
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
        {error && <Notice tone="error">{error}</Notice>}
      </div>
      <OrDivider />
    </>
  );
}
