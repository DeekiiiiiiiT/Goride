import { Capacitor } from '@capacitor/core';
import { createClient } from '@supabase/supabase-js';
import { projectId, publicAnonKey, supabaseUrl } from '@roam/api-client';
import { createPhoneAuthReturn } from '@roam/auth-client/phoneAuthReturn';

import { backGoes, pageIn } from './links';
import { listenForAlerts, saidBackHere } from './phoneAlerts';

export { appleSignInEnabled, signInOrder, signInProviderLabel, thisSignInDevice } from './signInOrder';
export type { SignInLayout, SignInMethod } from './signInOrder';

const LINK_KEY = 'plug-auth-link';

const PLUG_AUTH_STORAGE_KEY = `sb-${projectId}-auth-plug`;

/** A sign-in is kept on this phone, even if it can't be renewed right now. */
export const hasSavedSignIn = () => Boolean(localStorage.getItem(PLUG_AUTH_STORAGE_KEY));

/** Signs out on this device only: Roam Plug Admin and Partners stay signed in. With no signal the sign-in service can't be told and keeps the sign-in, so it's taken off this device here. False: the pages must load again. */
export async function signOutHere(): Promise<boolean> {
  const { error } = await supabasePlugApp.auth.signOut({ scope: 'local' }).catch((err: unknown) => ({ error: err }));
  if (!error) return true;
  for (const end of ['', '-code-verifier', '-user']) localStorage.removeItem(PLUG_AUTH_STORAGE_KEY + end);
  return false;
}

/** Can the sign-in server be reached? */
export async function signInReachable(): Promise<boolean> {
  try {
    return (await roamFetch(`${supabaseUrl}/auth/v1/health`, { headers: { apikey: publicAnonKey } })).status < 500;
  } catch {
    return false;
  }
}

const roamFetch: typeof fetch = (url, options) => {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), 15000);
  return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(id));
};

/** Plug's only login client. Importing the shared client builds the other apps' clients too, and they steal the return link. */
export const supabasePlugApp = createClient(supabaseUrl, publicAnonKey, {
  auth: {
    storageKey: PLUG_AUTH_STORAGE_KEY,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    flowType: 'pkce',
  },
  global: { fetch: roamFetch },
});

const RECOVERY_KEY = 'plug-set-password';

/** Android app return link. Must be in AndroidManifest and the Supabase redirect allow list. */
export const PLUG_NATIVE_AUTH_CALLBACK = 'co.roam.plug://login';

/** Capacitor serves the app at https://localhost, so the phone app returns through its own link. */
export function plugRedirectTo(): string {
  if (Capacitor.isNativePlatform()) return PLUG_NATIVE_AUTH_CALLBACK;
  return `${window.location.origin}/`;
}

/** Open the Google/Apple page in a browser window over the app (Google blocks sign-in inside the app's own WebView). Web: same tab. */
export async function openPlugOAuthPage(url: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    window.location.assign(url);
    return;
  }
  const { Browser } = await import('@capacitor/browser');
  await Browser.open({ url });
}

export function wantsNewPassword(): boolean {
  return sessionStorage.getItem(RECOVERY_KEY) === '1';
}

export function clearNewPassword(): void {
  sessionStorage.removeItem(RECOVERY_KEY);
}

/** Swap a `?code=` return for a Plug session before the app draws. The hash router never sees that code. */
export async function settlePlugAuth(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    // "Send password email" in Roam Plug Admin. It works in any browser: nothing was kept here before.
    const reset = /^#reset=([\w-]{10,200})$/.exec(window.location.hash)?.[1];
    if (reset) {
      window.history.replaceState({}, '', '/');
      const { error } = await supabasePlugApp.auth.verifyOtp({ type: 'recovery', token_hash: reset });
      if (error) { sessionStorage.setItem(LINK_KEY, 'expired'); window.history.replaceState({}, '', '/#/signin'); } else sessionStorage.setItem(RECOVERY_KEY, '1'); // the sign-in page says it
      return;
    }
    const code = new URLSearchParams(window.location.search).get('code');
    if (!code) {
      await supabasePlugApp.auth.getSession();
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.delete('code');
    const next = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState({}, '', next || '/');
    if (await swapPlugCode(code)) sessionStorage.setItem(LINK_KEY, 'wrong-browser');
  } catch {
    /* Auth warm-up must not block Plug from opening. */
  }
}

/** Gives back the error, or null when signed in. */
async function swapPlugCode(code: string): Promise<unknown> {
  let recovery = false;
  const { data: { subscription } } = supabasePlugApp.auth.onAuthStateChange((event) => {
    if (event === 'PASSWORD_RECOVERY') recovery = true;
  });
  try {
    const { error } = await supabasePlugApp.auth.exchangeCodeForSession(code);
    if (!error && recovery) sessionStorage.setItem(RECOVERY_KEY, '1');
    return error;
  } finally {
    subscription.unsubscribe();
  }
}

/** Google, Apple and email links that come back into the phone app. */
export const plugAuthReturn = createPhoneAuthReturn({ app: 'plug', storageKey: () => PLUG_AUTH_STORAGE_KEY, swap: swapPlugCode });

async function finishNativeAuthLink(link: string, from: 'open' | 'launch'): Promise<void> {
  if (!link.startsWith(PLUG_NATIVE_AUTH_CALLBACK)) return;
  if (!(await plugAuthReturn.finish(link, from))) return;
  try {
    const { Browser } = await import('@capacitor/browser');
    await Browser.close().catch(() => undefined);
  } catch {
    /* The sign-in page may already be closed. */
  }
}

/** A link someone sent: open its page. The phone gives the first link again each time the pages load, so it's followed once. */
const FOLLOWED = 'plug-followed-link';
function followLink(link: string, from: 'open' | 'launch'): void {
  const page = pageIn(link);
  if (!page || (from === 'launch' && sessionStorage.getItem(FOLLOWED) === link)) return;
  sessionStorage.setItem(FOLLOWED, link);
  window.location.hash = page;
}

/** Android app: finish sign-in when Google/Apple/email links come back through co.roam.plug://login. No-op on web. */
export async function initPlugNative(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const { App } = await import('@capacitor/app');
    await App.addListener('appUrlOpen', ({ url }) => {
      followLink(url, 'open');
      void finishNativeAuthLink(url, 'open');
    });
    // The phone's Back: one page back, a page with nothing behind it goes to Home, and Home itself leaves the app.
    await App.addListener('backButton', ({ canGoBack }) => {
      const to = backGoes(window.location.hash, Boolean((window.history.state as { usr?: { sheet?: string } } | null)?.usr?.sheet), canGoBack);
      if (to === 'back') window.history.back(); else if (to === 'home') window.location.hash = '/home'; else void App.minimizeApp();
    });
    await App.addListener('appStateChange', ({ isActive }) => { if (isActive) saidBackHere(); });
    void listenForAlerts().catch(() => undefined);
    const launch = await App.getLaunchUrl();
    if (launch?.url) followLink(launch.url, 'launch');
    if (launch?.url) await finishNativeAuthLink(launch.url, 'launch');
  } catch {
    /* Native warm-up must not block Plug from opening. */
  }
}

export function takeAuthLinkError(): string | null {
  const value = sessionStorage.getItem(LINK_KEY);
  sessionStorage.removeItem(LINK_KEY);
  if (value === 'expired') return 'That link has ended. Ask for a new one';
  if (value) return 'That link opened in a different browser. Sign in here, or ask for a new link';
  return null;
}
