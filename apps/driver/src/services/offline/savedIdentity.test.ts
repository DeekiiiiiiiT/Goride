import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { closeOfflineDbForTests, getMeta, listOutbox, saveOutboxItem } from './driverOfflineDb';
import {
  isSessionRefusal,
  lastUpdatedLabel,
  loadIdentity,
  readStoredAccessToken,
  readStoredAuthUser,
  removeStoredSignIn,
  saveIdentity,
} from './savedIdentity';
import { switchDriverOnPhone } from './signOutWipe';

class MemoryStorage implements Storage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  clear() {
    this.m.clear();
  }
  getItem(k: string) {
    return this.m.has(k) ? (this.m.get(k) as string) : null;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
}

const A = 'driver-a';
const B = 'driver-b';

beforeEach(async () => {
  await closeOfflineDbForTests();
  (globalThis as any).indexedDB = new IDBFactory();
  (globalThis as any).localStorage = new MemoryStorage();
  (globalThis as any).sessionStorage = new MemoryStorage();
});

describe('saved identity (plan 4.2)', () => {
  it('opens from the phone: profile + fleet come back for the same driver only', async () => {
    await saveIdentity(A, { user: { id: A, email: 'a@x' }, profile: { name: 'Ann' }, fleet: { id: 'f', name: 'Fleet' } }, 1000);
    const got = await loadIdentity<{ name: string }, { name: string }>(A);
    expect(got?.data.profile.name).toBe('Ann');
    expect(got?.data.fleet?.name).toBe('Fleet');
    expect(got?.updatedAt).toBe(1000);
    expect(await loadIdentity(B)).toBeNull();
  });

  it('keeps only the few user fields, never a token', async () => {
    const user = { id: A, email: 'a@x', access_token: 'secret', user_metadata: { surface: 'driver' } } as any;
    await saveIdentity(A, { user, profile: {}, fleet: null });
    const got = await loadIdentity(A);
    expect(JSON.stringify(got)).not.toContain('secret');
    expect(got?.data.user.user_metadata).toEqual({ surface: 'driver' });
  });

  it('reads the kept sign-in without the network, in both client formats', () => {
    const s = new MemoryStorage();
    s.setItem('k1', JSON.stringify({ access_token: 't', user: { id: A } }));
    s.setItem('k2', JSON.stringify({ currentSession: { user: { id: B } } }));
    s.setItem('k3', 'not json');
    expect(readStoredAuthUser('k1', s)?.id).toBe(A);
    expect(readStoredAuthUser('k2', s)?.id).toBe(B);
    expect(readStoredAuthUser('k3', s)).toBeNull();
    expect(readStoredAuthUser('missing', s)).toBeNull();
  });
});

describe('Sign Out without signal', () => {
  it('takes the token, then removes every copy of the sign-in from the phone', () => {
    const s = new MemoryStorage();
    s.setItem('sb-x', JSON.stringify({ access_token: 'tok', user: { id: A } }));
    s.setItem('sb-x-code-verifier', 'v');
    s.setItem('sb-x-user', '{}');
    s.setItem('roam:driver:device-id', 'dev');
    expect(readStoredAccessToken('sb-x', s)).toBe('tok');
    removeStoredSignIn('sb-x', s);
    expect(readStoredAuthUser('sb-x', s)).toBeNull();
    expect(s.getItem('sb-x-code-verifier')).toBeNull();
    expect(s.getItem('sb-x-user')).toBeNull();
    expect(s.getItem('roam:driver:device-id')).toBe('dev');
  });
});

describe('cannot check vs really refused', () => {
  it('no signal, timeouts and server errors are never a refusal', () => {
    expect(isSessionRefusal({ name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' })).toBe(false);
    expect(isSessionRefusal({ name: 'AbortError', message: 'aborted' })).toBe(false);
    expect(isSessionRefusal({ status: 503, message: 'down' })).toBe(false);
    expect(isSessionRefusal({ status: 408 })).toBe(false);
    expect(isSessionRefusal({ status: 429 })).toBe(false);
    expect(isSessionRefusal(new TypeError('Failed to fetch'))).toBe(false);
    expect(isSessionRefusal(null)).toBe(false);
  });

  it('a real answer refusing the refresh token is a refusal', () => {
    expect(isSessionRefusal({ name: 'AuthApiError', status: 400, message: 'Invalid Refresh Token: Already Used' })).toBe(true);
    expect(isSessionRefusal({ status: 401, message: 'JWT expired' })).toBe(true);
    expect(isSessionRefusal({ message: 'Refresh Token Not Found' })).toBe(true);
  });
});

describe('Last updated words (plan 4.6, Jamaica time)', () => {
  it('says Today on the same Jamaica day, a date otherwise', () => {
    const now = Date.UTC(2026, 11, 17, 20, 0); // 17 Dec 15:00 Jamaica
    expect(lastUpdatedLabel(Date.UTC(2026, 11, 17, 19, 5), now)).toBe('Last updated Today, 2:05 PM');
    expect(lastUpdatedLabel(Date.UTC(2026, 11, 12, 19, 5), now)).toBe('Last updated 12 Dec, 2:05 PM');
    // 03:00 UTC on 18 Dec is still 17 Dec in Jamaica
    expect(lastUpdatedLabel(Date.UTC(2026, 11, 18, 3, 0), Date.UTC(2026, 11, 18, 4, 0))).toBe('Last updated Today, 10:00 PM');
  });
});

describe('another driver signs in without Sign Out', () => {
  it('deletes nothing of the first driver and locks his waiting work', async () => {
    await saveOutboxItem({ id: 'w1', owner: A, org: null, item: {}, capturedAt: 1 });
    await saveIdentity(A, { user: { id: A }, profile: { name: 'Ann' }, fleet: null });
    localStorage.setItem('current_trip_session', '{"trip":1}');
    localStorage.setItem('roam:driver:device-id', 'dev');
    await switchDriverOnPhone(A);
    expect((await listOutbox(A)).map((r) => r.id)).toEqual(['w1']);
    expect(await loadIdentity(A)).not.toBeNull();
    expect(await getMeta<string[]>('lockedOwners')).toEqual([A]);
    // what is not owner-scoped goes, the device id stays
    expect(localStorage.getItem('current_trip_session')).toBeNull();
    expect(localStorage.getItem('roam:driver:device-id')).toBe('dev');
    // the second driver sees none of it
    expect(await listOutbox(B)).toEqual([]);
    expect(await loadIdentity(B)).toBeNull();
  });
});
