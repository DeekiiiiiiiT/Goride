import { isNativeCapacitorPlatform } from '@roam/types';
import { publicAnonKey, supabaseUrl } from '@roam/api-client';
import { supabase } from '../../../utils/supabase/client';
import {
  FLEET_OAUTH_INTENT_KEY,
  FLEET_OAUTH_INTENT_VALUE,
  fleetSignupRedirectUrl,
} from '../../../utils/fleetAuthSignup';

export type FleetOAuthProvider = 'google' | 'apple';

/**
 * Google / Apple sign-in for Roam Fleet.
 *
 * Both buttons come back to /signup: a person who already has a fleet is sent on to the
 * dashboard from there, a new person lands on the fleet setup steps, and an invited staff
 * member sees their invite. `createFleet` (the "Create your fleet" page) also sets the
 * intent flag AuthContext uses to make the new account a fleet owner.
 */
/**
 * A switched-off provider makes Supabase show a raw error page after the redirect, so ask
 * first and keep the person on our page with a plain message. If the check itself fails,
 * carry on and let the redirect try.
 */
async function assertProviderEnabled(provider: FleetOAuthProvider): Promise<void> {
  let enabled: boolean | undefined;
  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/settings`, { headers: { apikey: publicAnonKey } });
    if (res.ok) {
      const data = (await res.json()) as { external?: Record<string, boolean> };
      enabled = data.external?.[provider];
    }
  } catch {
    /* network hiccup: let the redirect decide */
  }
  if (enabled === false) throw new Error('provider is not enabled');
}

export async function startFleetOAuth(
  provider: FleetOAuthProvider,
  opts: { createFleet?: boolean } = {},
): Promise<void> {
  await assertProviderEnabled(provider);
  if (opts.createFleet) {
    sessionStorage.setItem(FLEET_OAUTH_INTENT_KEY, FLEET_OAUTH_INTENT_VALUE);
  }
  try {
    const native = isNativeCapacitorPlatform();
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: fleetSignupRedirectUrl(),
        skipBrowserRedirect: native,
        ...(provider === 'google' ? { queryParams: { prompt: 'select_account' } } : {}),
      },
    });
    if (error) throw error;
    if (native && data?.url) {
      const { Browser } = await import('@capacitor/browser');
      await Browser.open({ url: data.url });
    }
  } catch (err) {
    if (opts.createFleet) sessionStorage.removeItem(FLEET_OAUTH_INTENT_KEY);
    throw err;
  }
}

/** Plain words for a failed Google / Apple start. */
export function oauthErrorMessage(provider: FleetOAuthProvider, err: unknown): string {
  const raw = err instanceof Error ? err.message : '';
  const name = provider === 'google' ? 'Google' : 'Apple';
  if (/provider is not enabled|unsupported provider/i.test(raw)) {
    return `${name} sign-in isn't switched on yet. Use your email and password for now.`;
  }
  return raw || `Could not open ${name} sign-in. Try again.`;
}
