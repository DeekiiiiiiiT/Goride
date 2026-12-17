/**
 * P0.3 — the driver's own identity saved on the phone (plan 4.2), so a returning driver opens
 * from the phone without waiting on the server. It is data about the driver, never a credential:
 * nothing here authorises a server write.
 */
import { getSnapshot, putSnapshot, snapshotKey } from './driverOfflineDb';

/** Profile / fleet block age (plan 4.6: Profile 30 days). */
export const IDENTITY_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** The few user fields the app reads before the session is checked. */
export interface SavedAuthUser {
  id: string;
  email?: string;
  user_metadata?: Record<string, unknown>;
  app_metadata?: Record<string, unknown>;
  aud?: string;
  created_at?: string;
}

export interface SavedIdentity<P = unknown, F = unknown> {
  user: SavedAuthUser;
  profile: P;
  fleet: F | null;
}

const identityKey = (owner: string) => snapshotKey(owner, null, 'identity');

export async function saveIdentity<P, F>(owner: string, data: SavedIdentity<P, F>, now = Date.now()): Promise<void> {
  const user: SavedAuthUser = {
    id: data.user.id,
    email: data.user.email,
    user_metadata: data.user.user_metadata,
    app_metadata: data.user.app_metadata,
    aud: data.user.aud,
    created_at: data.user.created_at,
  };
  await putSnapshot({ owner, org: null, key: identityKey(owner), data: { ...data, user }, maxAgeMs: IDENTITY_MAX_AGE_MS, now });
}

/** The saved identity and when it was last refreshed from the server, or null. */
export async function loadIdentity<P, F>(
  owner: string,
): Promise<{ data: SavedIdentity<P, F>; updatedAt: number; tooOld: boolean } | null> {
  try {
    const rec = await getSnapshot<SavedIdentity<P, F>>(owner, identityKey(owner));
    if (!rec || rec.data?.user?.id !== owner) return null;
    return { data: rec.data, updatedAt: rec.updatedAt, tooOld: Date.now() > rec.expiresAt };
  } catch {
    return null;
  }
}

/** The signed-in user the database client kept on this phone (read without any network call). */
export function readStoredAuthUser(storageKey: string, storage: Storage = localStorage): SavedAuthUser | null {
  try {
    const raw = storage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { user?: SavedAuthUser; currentSession?: { user?: SavedAuthUser } };
    const user = parsed?.user ?? parsed?.currentSession?.user;
    return user && typeof user.id === 'string' ? user : null;
  } catch {
    return null;
  }
}

/** The kept access token, read without the client's lock (used only to tell the server on Sign Out). */
export function readStoredAccessToken(storageKey: string, storage: Storage = localStorage): string | null {
  try {
    const raw = storage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { access_token?: string; currentSession?: { access_token?: string } };
    return parsed?.access_token ?? parsed?.currentSession?.access_token ?? null;
  } catch {
    return null;
  }
}

/** Sign Out ends the sign-in on this phone at once, with or without signal. */
export function removeStoredSignIn(storageKey: string, storage: Storage = localStorage): void {
  for (const k of [storageKey, `${storageKey}-code-verifier`, `${storageKey}-user`]) {
    try {
      storage.removeItem(k);
    } catch {
      /* ignore */
    }
  }
}

/**
 * "Cannot check" vs "really refused" (plan 4.2). A timeout, no connection or a server error means
 * cannot check: keep the driver signed in on the phone. Only a real answer refusing the session
 * (bad or expired refresh token) starts the sign-in-again lock.
 */
export function isSessionRefusal(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { name?: string; status?: number; message?: string };
  if (e.name === 'AuthRetryableFetchError' || e.name === 'AbortError') return false;
  if (typeof e.status === 'number') return e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429;
  return /invalid refresh token|refresh token not found|refresh_token_not_found|session.*(expired|not found)/i.test(
    e.message ?? '',
  );
}

const JAMAICA = 'America/Jamaica';

/** "Last updated Today, 2:05 PM" / "Last updated 12 Dec, 2:05 PM" (plan 4.6), Jamaica time. */
export function lastUpdatedLabel(updatedAt: number, now = Date.now()): string {
  const day = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: JAMAICA, dateStyle: 'short' }).format(t);
  const time = new Intl.DateTimeFormat('en-US', { timeZone: JAMAICA, hour: 'numeric', minute: '2-digit' }).format(updatedAt);
  if (day(updatedAt) === day(now)) return `Last updated Today, ${time}`;
  const date = new Intl.DateTimeFormat('en-GB', { timeZone: JAMAICA, day: 'numeric', month: 'short' }).format(updatedAt);
  return `Last updated ${date}, ${time}`;
}
