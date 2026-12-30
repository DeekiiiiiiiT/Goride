import { createClient } from '@supabase/supabase-js';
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

/**
 * The sign-in an invite email's link carries (…#access_token=…&type=invite), or null. The apps' own clients only take
 * links asked for in the same browser, and nobody asks for an invite, so the page that opens it has to pick it up.
 */
export function inviteLinkSession(): { access_token: string; refresh_token: string } | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const access_token = params.get('access_token');
  const refresh_token = params.get('refresh_token');
  return params.get('type') === 'invite' && access_token && refresh_token ? { access_token, refresh_token } : null;
}
