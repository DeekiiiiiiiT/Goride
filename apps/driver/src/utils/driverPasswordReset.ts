import { Capacitor } from '@capacitor/core';
import { ROAM_LEGAL } from '@roam/business-config/legalUrls';
import { rememberRecoverySignInHref, supabaseRecovery } from '@roam/auth-client';
import { DRIVER_NATIVE_AUTH_CALLBACK, DRIVER_PRODUCTION_ORIGIN } from './driverAuthRedirect';

/**
 * Roam Driver help. The old link went to the courier (Rush) inbox; this is the monitored Roam
 * support inbox that the Play listing already uses.
 */
export const DRIVER_HELP_EMAIL = ROAM_LEGAL.privacyContactEmail;
export const DRIVER_HELP_HREF = `mailto:${DRIVER_HELP_EMAIL}?subject=${encodeURIComponent('Roam Driver help')}`;

/** Reset links on the phone app come back into the app (never to https://localhost). */
export const DRIVER_NATIVE_RESET_CALLBACK = `${DRIVER_NATIVE_AUTH_CALLBACK}/reset-password`;

export function isDriverNativeResetUrl(url: string): boolean {
  return url.startsWith(DRIVER_NATIVE_RESET_CALLBACK);
}

/** Where the reset email link sends the driver. */
export function driverResetRedirectUrl(): string {
  if (Capacitor.isNativePlatform()) return DRIVER_NATIVE_RESET_CALLBACK;
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/reset-password`;
  }
  return `${DRIVER_PRODUCTION_ORIGIN}/reset-password`;
}

const LAST_RESET_EMAIL_KEY = 'roam-driver-last-reset-email';

export function rememberResetEmail(email: string): void {
  try {
    localStorage.setItem(LAST_RESET_EMAIL_KEY, email);
  } catch {
    /* ignore */
  }
}

export function lastResetEmail(): string {
  try {
    return localStorage.getItem(LAST_RESET_EMAIL_KEY) ?? '';
  } catch {
    return '';
  }
}

/**
 * Send the reset email. Uses the recovery auth client so the link's code is exchanged by the same
 * client that asked for it. Never tells the driver whether the email has an account.
 */
export async function sendDriverResetEmail(email: string): Promise<void> {
  const trimmed = email.trim();
  const { error } = await supabaseRecovery.auth.resetPasswordForEmail(trimmed, {
    redirectTo: driverResetRedirectUrl(),
  });
  if (error) throw new Error(error.message);
  rememberRecoverySignInHref('/?view=login');
  rememberResetEmail(trimmed);
}

/**
 * The phone app got `co.roamenterprise.driver://login/reset-password?code=…`: open the app's own
 * Set a new password screen with the same code.
 */
export function openNativeResetUrl(url: string): void {
  // After the reload the launch URL is still the same link: open it only once.
  const handledKey = 'roam-driver-reset-link-opened';
  try {
    if (sessionStorage.getItem(handledKey) === url) return;
    sessionStorage.setItem(handledKey, url);
  } catch {
    /* ignore */
  }
  const rest = url.slice(DRIVER_NATIVE_RESET_CALLBACK.length);
  const suffix = rest.startsWith('?') || rest.startsWith('#') ? rest : '';
  window.location.replace(`/reset-password${suffix}`);
}
