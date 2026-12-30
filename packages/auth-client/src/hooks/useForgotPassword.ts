import { useCallback, useState } from 'react';
import { type AuthRecoverySurface } from '../authRecoveryRedirects';
import { requestPasswordReset } from '../requestPasswordReset';
import { rememberRecoverySignInHref } from '../recoverySignInStorage';

export type UseForgotPasswordOptions = {
  /** Stored for PasswordRecoveryPage after the user follows the email link. */
  signInHref?: string;
  /** Phone apps: the app link the email opens. Leave out on the website. */
  appLink?: string;
};

export function useForgotPassword(
  surface: AuthRecoverySurface,
  options?: UseForgotPasswordOptions,
) {
  const [forgotMode, setForgotMode] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [forgotLoading, setForgotLoading] = useState(false);

  const sendResetEmail = useCallback(
    async (email: string): Promise<string | null> => {
      const trimmed = email.trim();
      if (!trimmed) {
        return 'Enter your email first.';
      }
      setForgotLoading(true);
      setNotice(null);
      try {
        const { error } = await requestPasswordReset(trimmed, surface, options?.appLink);
        if (error) throw error;
        if (options?.signInHref) {
          rememberRecoverySignInHref(options.signInHref);
        }
        const host =
          typeof window !== 'undefined' ? window.location.hostname : 'this site';
        setNotice(`Password reset email sent. ${options?.appLink ? 'Open the link on this phone.' : `The link opens on ${host}.`}`);
        setForgotMode(false);
        return null;
      } catch (err: unknown) {
        return err instanceof Error ? err.message : 'Could not send reset email';
      } finally {
        setForgotLoading(false);
      }
    },
    [surface, options?.signInHref, options?.appLink],
  );

  return {
    forgotMode,
    setForgotMode,
    notice,
    setNotice,
    forgotLoading,
    sendResetEmail,
  };
}
