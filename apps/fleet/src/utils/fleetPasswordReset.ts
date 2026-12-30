import { isNativeCapacitorPlatform } from '@roam/types';
import { FLEET_NATIVE_AUTH_CALLBACK } from './fleetAuthSignup';

/** Reset links asked for in the phone app come back into it. Must be on the Supabase redirect list. */
export const FLEET_NATIVE_RESET_LINK = `${FLEET_NATIVE_AUTH_CALLBACK}/reset-password`;

/** The link the reset email opens, in the phone app. Undefined on the website: it uses its own address. */
export function fleetResetAppLink(): string | undefined {
  return isNativeCapacitorPlatform() ? FLEET_NATIVE_RESET_LINK : undefined;
}

export function isFleetResetLink(url: string): boolean {
  return /^co\.roamenterprise\.fleet:\/\/login\/reset-password(?:[?#]|$)/.test(url);
}

const OPENED_KEY = 'roam-fleet-reset-link-opened';
const STARTED_KEY = 'roam-fleet-reset-link-started';

/**
 * Open "Choose a new password" with the link's one-time code. Only a code is taken: another app can send
 * this link too, so a sign-in inside it is refused, like every link into the phone app (phoneAuthReturn).
 */
export function openFleetResetLink(url: string, from: 'open' | 'launch'): void {
  // The phone hands the starting link over again after a reload, and when Android reopens the app later.
  // It keeps handing over that first link even when a newer one was opened since, so each has its own key.
  if (from === 'launch' && [STARTED_KEY, OPENED_KEY].some((key) => localStorage.getItem(key) === url)) return;
  localStorage.setItem(from === 'launch' ? STARTED_KEY : OPENED_KEY, url);
  const code = new URL(url.replace(/^[^:]+:\/\//, 'https://')).searchParams.get('code');
  window.location.replace(`/reset-password?${code ? `code=${encodeURIComponent(code)}` : 'error=access_denied'}`);
}
