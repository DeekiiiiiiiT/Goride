/**
 * Coming back into a phone app from Google, Apple or an email link (co.roam…://login?code=…).
 *
 * Another app on the phone can claim the same link, so a sign-in must never travel in it: only a
 * one-time code does, and that code is worth nothing without the secret kept on this phone (PKCE).
 * A link that carries a session itself is refused. Whatever goes wrong, the person is told.
 *
 * Import from '@roam/auth-client/phoneAuthReturn': the package's main file builds every app's client.
 */
import { isAuthRetryableFetchError } from '@supabase/supabase-js';

export type AuthReturnNotice = { tone: 'error' | 'success'; text: string };

export const AUTH_RETURN_TEXT = {
  failed: "We couldn't finish signing you in. Try again, or use your email and password.",
  stopped: 'That sign-in stopped. Try again, or use your email and password.',
  expired: 'That link has expired or was already used. Try signing in, or ask for a new link.',
  offline: "We couldn't reach Roam. Check your connection and try again.",
  confirmed: 'Your email is confirmed. Sign in with your email and password.',
} as const;

type Options = {
  /** Short app name for what this keeps on the phone, e.g. "roam-driver". */
  app: string;
  /** Where the app's client keeps its session: someone already signed in is not told about a dead link. */
  storageKey: () => string;
  /** Swap the code for a session. Gives back the error, or null when signed in. */
  swap: (code: string) => Promise<unknown>;
};

export type PhoneAuthReturn = {
  /** Finish the return link. False: nothing to finish here (no sign-in in it, or done before). */
  finish: (link: string, from?: 'open' | 'launch') => Promise<boolean>;
  /** Hear why a return failed. One that came before anyone listened is told first. */
  listen: (hear: (notice: AuthReturnNotice) => void) => () => void;
};

function readLink(link: string): (name: string) => string | null {
  const url = new URL(link.replace(/^[^:]+:\/\//, 'https://return/'));
  const hash = new URLSearchParams(url.hash.slice(1));
  return name => url.searchParams.get(name) ?? hash.get(name);
}

export function createPhoneAuthReturn({ app, storageKey, swap }: Options): PhoneAuthReturn {
  const lastCodeKey = `${app}-last-sign-in-code`;
  const launchKey = `${app}-launch-link-done`;
  const hearers = new Set<(notice: AuthReturnNotice) => void>();
  let waiting: AuthReturnNotice | null = null;

  const tell = (tone: AuthReturnNotice['tone'], text: string) => {
    if (localStorage.getItem(storageKey())) return;
    const notice = { tone, text };
    if (hearers.size) hearers.forEach(hear => hear(notice));
    else waiting = notice;
  };

  return {
    async finish(link, from = 'open') {
      try {
        const get = readLink(link);
        const code = get('code');
        const refused = get('error') ?? get('error_code');
        const token = get('access_token');
        if (!code && !refused && !token) return false;

        // The phone hands the starting link over again after every reload of the page.
        if (from === 'launch') {
          if (sessionStorage.getItem(launchKey) === link) return false;
          sessionStorage.setItem(launchKey, link);
        }

        if (refused) {
          tell('error', get('error_code') === 'otp_expired' ? AUTH_RETURN_TEXT.expired : AUTH_RETURN_TEXT.stopped);
        } else if (code) {
          // …and again when Android reopens the app later. A code works once.
          if (localStorage.getItem(lastCodeKey) === code) return false;
          localStorage.setItem(lastCodeKey, code);
          const error = await swap(code);
          if (error) tell('error', isAuthRetryableFetchError(error) ? AUTH_RETURN_TEXT.offline : AUTH_RETURN_TEXT.failed);
        } else if (get('type') === 'signup') {
          tell('success', AUTH_RETURN_TEXT.confirmed);
        } else {
          tell('error', AUTH_RETURN_TEXT.failed);
        }
      } catch {
        // A bad link must not stop the app from opening.
        tell('error', AUTH_RETURN_TEXT.failed);
      }
      return true;
    },
    listen(hear) {
      hearers.add(hear);
      if (waiting) {
        const notice = waiting;
        waiting = null;
        hear(notice);
      }
      return () => {
        hearers.delete(hear);
      };
    },
  };
}
