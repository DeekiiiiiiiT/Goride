import { createClient, type Session } from '@supabase/supabase-js';
import { projectId, publicAnonKey, supabaseUrl } from '@roam/api-client';
import { isOnline } from './link';
import { APP_RETURN, isApp } from './phone';

const LINK_KEY = 'partners-auth-link';
const RECOVERY_KEY = 'partners-set-password';
const NEXT_KEY = 'partners-next';

const timedFetch: typeof fetch = (url, options) => {
  const stop = new AbortController();
  const id = setTimeout(() => stop.abort(), 15000);
  return fetch(url, { ...options, signal: stop.signal }).finally(() => clearTimeout(id));
};

const STORAGE_KEY = `sb-${projectId || 'local'}-auth-partners`;
/** Partners' own sign-in client: its own storage key, so it never mixes with another Roam app. */
export const supabase = createClient(supabaseUrl, publicAnonKey, {
  auth: { storageKey: STORAGE_KEY, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false, flowType: 'pkce' },
  global: { fetch: timedFetch },
});

/** The session as it lies on this device. The library says "nobody" when it can't renew an old one without a connection; the person is still signed in then. A session that has really ended is no longer here. */
export function storedSession(): Session | null {
  try { const s = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Session | null; return s?.access_token && s.user?.id ? s : null; } catch { return null; }
}
const later = (ms: number) => new Promise<null>((r) => { setTimeout(() => r(null), ms); });
/** Who is signed in now. Never waits long for a renewal that can't arrive: `fresh` is false then. */
export async function sessionNow(ms = 4000): Promise<{ session: Session | null; fresh: boolean }> {
  const kept = storedSession(); const old = !!kept && (kept.expires_at ?? 0) * 1000 < Date.now() + 5000;
  if (old && !isOnline()) return { session: kept, fresh: false };
  const got = await (kept ? Promise.race([supabase.auth.getSession(), later(ms)]) : supabase.auth.getSession());
  if (got?.data.session) return { session: got.data.session, fresh: true };
  return { session: storedSession(), fresh: false };
}

/** Signing out without a connection: the library keeps the session then, this device must not. */
export const forgetSession = () => { for (const k of Object.keys(localStorage)) if (k.startsWith(STORAGE_KEY)) localStorage.removeItem(k); };

export const redirectTo = () => (isApp ? APP_RETURN : `${window.location.origin}/`);

export const wantsNewPassword = () => sessionStorage.getItem(RECOVERY_KEY) === '1';
export const clearNewPassword = () => sessionStorage.removeItem(RECOVERY_KEY);

/** Where to go after signing in (an invite, or the page that asked). Kept on the device: an email link opens a new tab. */
export function rememberNext(path: string) { localStorage.setItem(NEXT_KEY, JSON.stringify({ path, at: Date.now() })); }
export function takeNext(): string | null { const next = seeNext(); localStorage.removeItem(NEXT_KEY); return next; }
/** Google came back without working, and it was started at Admin: the message belongs there. */
export const stoppedAtAdmin = () => !!sessionStorage.getItem(LINK_KEY) && !!seeNext()?.startsWith('/admin');
function seeNext(): string | null {
  const raw = localStorage.getItem(NEXT_KEY);
  try {
    const { path, at } = JSON.parse(raw ?? '') as { path: string; at: number };
    return /^\/(?!\/)/.test(path) && Date.now() - at < 60 * 60 * 1000 ? path : null;
  } catch { return null; }
}

/** Swap a `?code=` return (Google, Apple, email link) for a session before the app draws. */
export async function settleAuth(): Promise<void> {
  try {
    const url = new URL(window.location.href);
    if (refused(url)) window.history.replaceState({}, '', '/');
    const code = url.searchParams.get('code');
    if (!code) { await sessionNow(); return; }
    url.searchParams.delete('code');
    window.history.replaceState({}, '', `${url.pathname}${url.search}`);
    await swap(code);
  } catch { /* A bad return link must not stop the app from opening. */ }
}
/** Signing in came back without working. */
function refused(url: URL): boolean {
  if (!url.searchParams.has('error') && !url.searchParams.has('error_code')) return false;
  sessionStorage.setItem(LINK_KEY, url.searchParams.get('error_code') === 'otp_expired' ? 'expired' : 'stopped'); return true;
}
const RETURNED = 'partners-auth-return'; const LAST = 'partners-last-code';
/** The app only: signing in came back while the app may be open already. */
export const onAuthReturn = (f: () => void) => { window.addEventListener(RETURNED, f); return () => window.removeEventListener(RETURNED, f); };
export async function appReturn(url: URL): Promise<void> {
  const code = url.searchParams.get('code');
  // Android can hand over the same link again when it reopens the app; a code works once.
  if (code && localStorage.getItem(LAST) === code) return;
  if (code) localStorage.setItem(LAST, code);
  try { if (!refused(url) && code) await swap(code); } catch { sessionStorage.setItem(LINK_KEY, 'stopped'); }
  if (storedSession()) sessionStorage.removeItem(LINK_KEY); // they're in: nothing to say on a later sign-in page
  window.dispatchEvent(new Event(RETURNED));
}
async function swap(code: string) {
  let recovery = false;
  const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => { if (event === 'PASSWORD_RECOVERY') recovery = true; });
  try {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) sessionStorage.setItem(LINK_KEY, 'browser');
    else if (recovery) sessionStorage.setItem(RECOVERY_KEY, '1');
  } finally { subscription.unsubscribe(); }
}

export function takeLinkError(): string | null {
  const v = sessionStorage.getItem(LINK_KEY);
  sessionStorage.removeItem(LINK_KEY);
  if (v === 'expired') return 'That link has expired. Ask for a new one.';
  if (v === 'browser') return isApp ? 'That link was asked for on another device. Sign in here, or ask for a new link.' : 'That link opened in a different browser. Sign in here, or ask for a new link.';
  return v ? 'That sign-in stopped. Try again.' : null;
}
