import { Capacitor } from '@capacitor/core';
import { GOOGLE_OAUTH_EMAIL_ONLY_SCOPES } from '@roam/auth-client';
import { publicAnonKey, supabaseUrl } from '@roam/api-client';
import { supabase } from './supabase/client';
import { getDriverAuthRedirectUrl } from './driverAuthRedirect';
import { DRIVER_OAUTH_INTENT_KEY, DRIVER_OAUTH_INTENT_VALUE } from './driverAuthSignup';
import { keepSignInSecret } from './driverSignInSecret';
import { openNativeOAuthUrl } from './openNativeOAuthUrl';

export type DriverSocialProvider = 'apple' | 'google';

/** iPhone app uses Apple's own sheet; Android and web use the browser flow through Supabase. */
export function usesNativeAppleSheet(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios';
}

let providerSettings: Promise<Record<string, boolean> | null> | null = null;

/** Which sign-in providers are switched on in Supabase (asked once per app open). null = could not tell. */
function loadProviderSettings(): Promise<Record<string, boolean> | null> {
  providerSettings ??= fetch(`${supabaseUrl}/auth/v1/settings`, {
    headers: { apikey: publicAnonKey },
  })
    .then(async res =>
      res.ok ? (((await res.json()) as { external?: Record<string, boolean> }).external ?? null) : null,
    )
    .catch(() => null)
    .then(external => {
      // Could not tell (offline): ask again next time instead of hiding Apple for the whole visit.
      if (!external) providerSettings = null;
      return external;
    });
  return providerSettings;
}

/** True only when Supabase says the provider is switched on (Apple stays hidden until the owner turns it on). */
export async function isSocialProviderEnabled(provider: DriverSocialProvider): Promise<boolean> {
  const external = await loadProviderSettings();
  return external?.[provider] === true;
}

/**
 * A switched-off provider makes Supabase show a raw error page after the redirect, so ask
 * first and keep the driver on our page with a plain message. If the check fails, carry on.
 */
async function assertProviderEnabled(provider: DriverSocialProvider): Promise<void> {
  const external = await loadProviderSettings();
  if (external && external[provider] === false) throw new Error('provider is not enabled');
}

function randomNonce(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

/** Apple sends the name only on the very first sign-in: keep it so About you can prefill it. */
async function keepAppleName(givenName: string | null, familyName: string | null): Promise<void> {
  const first = givenName?.trim() ?? '';
  const last = familyName?.trim() ?? '';
  if (!first && !last) return;
  const { error } = await supabase.auth.updateUser({
    data: { first_name: first || undefined, last_name: last || undefined },
  });
  if (error) console.warn('[apple] could not keep name:', error.message);
}

async function signInWithAppleSheet(): Promise<void> {
  const { SignInWithApple } = await import('@capacitor-community/apple-sign-in');
  const rawNonce = randomNonce();
  const hashedNonce = await sha256Hex(rawNonce);
  const result = await SignInWithApple.authorize({
    clientId: 'co.roamenterprise.driver',
    redirectURI: getDriverAuthRedirectUrl(),
    scopes: 'email name',
    nonce: hashedNonce,
  });
  const { identityToken, givenName, familyName } = result.response;
  if (!identityToken) throw new Error('Apple did not return a sign-in token.');
  const { error } = await supabase.auth.signInWithIdToken({
    provider: 'apple',
    token: identityToken,
    nonce: rawNonce,
  });
  if (error) throw error;
  await keepAppleName(givenName, familyName);
}

/**
 * Start Apple or Google sign-in. The same call signs in a returning driver or makes a new account;
 * the driver role is attached by AuthContext (see DRIVER_OAUTH_INTENT_KEY).
 */
export async function startDriverSocialSignIn(provider: DriverSocialProvider): Promise<void> {
  sessionStorage.setItem(DRIVER_OAUTH_INTENT_KEY, DRIVER_OAUTH_INTENT_VALUE);
  try {
    if (provider === 'apple') {
      await assertProviderEnabled('apple');
      if (usesNativeAppleSheet()) {
        await signInWithAppleSheet();
        return;
      }
    }
    const native = Capacitor.isNativePlatform();
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: getDriverAuthRedirectUrl(),
        skipBrowserRedirect: native,
        ...(provider === 'google'
          ? {
              scopes: GOOGLE_OAUTH_EMAIL_ONLY_SCOPES,
              queryParams: { prompt: 'select_account' },
            }
          : { scopes: 'name email' }),
      },
    });
    if (error) throw error;
    if (native && data?.url) {
      keepSignInSecret();
      await openNativeOAuthUrl(data.url);
    }
  } catch (err) {
    sessionStorage.removeItem(DRIVER_OAUTH_INTENT_KEY);
    throw err;
  }
}

/** Plain words for a failed Apple / Google start. Returns null when the driver closed the sheet. */
export function socialSignInErrorMessage(provider: DriverSocialProvider, err: unknown): string | null {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const name = provider === 'apple' ? 'Apple' : 'Google';
  if (/cancel|1001|popup_closed/i.test(raw)) return null;
  if (/provider is not enabled|unsupported provider/i.test(raw)) {
    return `${name} sign-in isn't switched on yet. Use your email and password for now.`;
  }
  if (/network|fetch|offline/i.test(raw)) {
    return `We couldn't reach ${name}. Check your connection and try again.`;
  }
  return `We couldn't sign you in with ${name}. Try again, or use your email.`;
}

/**
 * Delete my account (Apple 5.1.1(v)): on iPhone, ask Apple for a fresh one-time code so the server
 * can cancel Apple's link to Roam. docs/account-deletion-plan.md §4. null = not available here.
 */
export async function appleCodeForAccountDeletion(): Promise<{ code: string; clientId: string } | null> {
  if (!usesNativeAppleSheet()) return null;
  const { SignInWithApple } = await import('@capacitor-community/apple-sign-in');
  const result = await SignInWithApple.authorize({
    clientId: 'co.roamenterprise.driver',
    redirectURI: getDriverAuthRedirectUrl(),
    scopes: '',
  });
  const code = result.response.authorizationCode;
  return code ? { code, clientId: 'co.roamenterprise.driver' } : null;
}
