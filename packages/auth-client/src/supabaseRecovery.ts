import { createClient, isAuthRetryableFetchError } from '@supabase/supabase-js';
import { projectId, publicAnonKey, supabaseUrl } from '@roam/api-client';

/** Isolated client for email recovery links (Site URL redirects). */
export const supabaseRecovery = createClient(
  supabaseUrl,
  publicAnonKey,
  {
    auth: {
      storageKey: `sb-${projectId}-auth-recovery`,
      detectSessionInUrl: true,
      flowType: 'pkce',
      persistSession: true,
      autoRefreshToken: true,
    },
  },
);

/** True when the current URL is a Supabase password-recovery redirect. */
export function isPasswordRecoveryUrl(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.location.pathname === '/reset-password') return true;

  const hash = window.location.hash.replace(/^#/, '');
  if (!hash) return false;

  const params = new URLSearchParams(hash);
  return params.get('type') === 'recovery';
}

type LinkSession = { access_token: string; refresh_token: string };

/**
 * The sign-in an invite email's link carries (…#access_token=…&type=invite), or null. The apps' own clients only take
 * links asked for in the same browser, and nobody asks for an invite, so the page that opens it has to pick it up.
 */
export function inviteLinkSession(): LinkSession | null {
  return linkSession('invite');
}

/** The same for a reset someone else asked for: a manager, Fleet Admin or Dominion (…#access_token=…&type=recovery). */
export function recoveryLinkSession(): LinkSession | null {
  return linkSession('recovery');
}

/**
 * Sign in with what a sent reset link carries. False: the link is no good. The email's link works once, so no
 * connection is not a bad link: it waits and tries again until it gets an answer or the page is closed.
 */
export async function openRecoveryLink(link: LinkSession, opts: { stopped: () => boolean; onWaiting?: () => void }): Promise<boolean> {
  while (!opts.stopped()) {
    try {
      const { error } = await supabaseRecovery.auth.setSession(link);
      if (!isAuthRetryableFetchError(error)) return !error;
    } catch {
      return false; // a damaged link: it can't even be read
    }
    opts.onWaiting?.();
    await new Promise((r) => setTimeout(r, 2000));
  }
  return false;
}

function linkSession(type: 'invite' | 'recovery'): LinkSession | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const access_token = params.get('access_token');
  const refresh_token = params.get('refresh_token');
  return params.get('type') === type && access_token && refresh_token ? { access_token, refresh_token } : null;
}
