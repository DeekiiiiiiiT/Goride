/**
 * Driver offline L1 (docs/driver-offline-plan.md 4.6, 6, 6.1): one read-only block with its own
 * saved copy on this phone.
 *
 * - The saved copy shows at once; the server read runs behind it and replaces the block whole.
 * - A failed read keeps the saved copy and its time; it never becomes a zero or an empty list.
 * - With no signal nothing waits on the network: the block is the saved copy, "too old" or
 *   "no saved copy" straight away, and refreshes by itself when the signal comes back.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getSnapshot, putSnapshot, snapshotKey } from '../services/offline/driverOfflineDb';
import { getOfflineOwner, onOfflineOwnerChange } from '../services/offline/offlineOwner';
import { useSignalStatus } from '../services/offline/signal';
import { useDriver } from '../contexts/DriverContext';

export type SavedBlockState = 'loading' | 'live' | 'saved' | 'too_old' | 'none';

export interface SavedBlock<T> {
  /** Newest whole block: this visit's server answer, else the saved copy. Null when neither. */
  data: T | null;
  state: SavedBlockState;
  /** Last successful server read of this block (saved or live), for "Last updated …". */
  updatedAt: number | null;
  /** A server read is running. */
  refreshing: boolean;
  /** The last server read failed (the saved copy, if any, stays on screen). */
  refreshFailed: boolean;
  refresh: () => Promise<void>;
}

export interface SavedBlockOptions<T> {
  /** Screen/block name in the key (4.1: owner + org + screen + parameters). */
  screen: string;
  params?: Record<string, string>;
  /** Driver's company; `undefined` while the profile is not known yet (nothing loads). */
  org: string | null | undefined;
  maxAgeMs: number;
  fetcher: () => Promise<T>;
  /** Window events that mean "read again" (e.g. a trip finished). */
  refreshEvents?: string[];
  /** Skip the block entirely (e.g. the screen is hidden). */
  enabled?: boolean;
  /** False = show the saved copy only; no server read on open (refresh() still reads). Default true. */
  liveRead?: boolean;
  /** Read again when this changes (e.g. the driver's ids arrived); the saved-copy key stays. */
  readAgainOn?: string;
  /** What goes on the phone (e.g. without photo links); the screen still shows the whole answer. */
  toSave?: (data: T) => T;
}

interface Snap<T> {
  key: string;
  data: T | null;
  updatedAt: number | null;
  tooOld: boolean;
}

function useOwner(): string {
  const [owner, setOwner] = useState(getOfflineOwner);
  useEffect(() => onOfflineOwnerChange(() => setOwner(getOfflineOwner())), []);
  return owner;
}

export function useSavedBlock<T>(opts: SavedBlockOptions<T>): SavedBlock<T> {
  const { screen, org, maxAgeMs, enabled = true } = opts;
  const owner = useOwner();
  const signal = useSignalStatus();
  const key =
    enabled && owner && org !== undefined ? snapshotKey(owner, org, screen, opts.params ?? {}) : null;

  const fetcherRef = useRef(opts.fetcher);
  fetcherRef.current = opts.fetcher;
  const toSaveRef = useRef(opts.toSave);
  toSaveRef.current = opts.toSave;

  const [snap, setSnap] = useState<Snap<T> | null>(null);
  const [live, setLive] = useState<{ key: string; data: T; at: number } | null>(null);
  const [fetchingKey, setFetchingKey] = useState<string | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const seq = useRef(0);

  // 1. The saved copy for this key, straight from the phone.
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    getSnapshot<T>(owner, key)
      .then((rec) => {
        if (cancelled) return;
        if (!rec) setSnap({ key, data: null, updatedAt: null, tooOld: false });
        else if (Date.now() > rec.expiresAt) setSnap({ key, data: null, updatedAt: rec.updatedAt, tooOld: true });
        else setSnap({ key, data: rec.data, updatedAt: rec.updatedAt, tooOld: false });
      })
      .catch(() => {
        if (!cancelled) setSnap({ key, data: null, updatedAt: null, tooOld: false });
      });
    return () => {
      cancelled = true;
    };
  }, [key, owner]);

  // 2. The server read; a success replaces the block whole and is saved.
  const refresh = useCallback(async () => {
    if (!key) return;
    const mine = ++seq.current;
    setFetchingKey(key);
    try {
      const data = await fetcherRef.current();
      if (mine !== seq.current) return;
      const at = Date.now();
      setLive({ key, data, at });
      setFailedKey(null);
      // Signed out (or another driver) while this read ran: nothing goes back on the phone (4.10).
      if (getOfflineOwner() !== owner) return;
      const saved = toSaveRef.current ? toSaveRef.current(data) : data;
      await putSnapshot({ owner, org: org ?? null, key, data: saved, maxAgeMs, now: at }).catch(() => undefined);
    } catch {
      if (mine === seq.current) setFailedKey(key);
    } finally {
      if (mine === seq.current) setFetchingKey(null);
    }
  }, [key, owner, org, maxAgeMs]);

  // Read on open, on a new key, and again whenever the signal comes back.
  const offline = signal === 'offline';
  const readAgainOn = opts.readAgainOn ?? '';
  const liveRead = opts.liveRead !== false;
  useEffect(() => {
    if (!key || offline || !liveRead) return;
    void refresh();
  }, [key, offline, refresh, readAgainOn, liveRead]);

  // Plan 4.3: with no signal, a read that is still hanging is abandoned (its answer is ignored).
  useEffect(() => {
    if (offline && fetchingKey) {
      seq.current += 1;
      setFetchingKey(null);
      setFailedKey(fetchingKey);
    }
  }, [offline, fetchingKey]);

  useEffect(() => {
    const events = opts.refreshEvents ?? [];
    if (!events.length) return;
    const on = () => void refresh();
    events.forEach((e) => window.addEventListener(e, on));
    return () => events.forEach((e) => window.removeEventListener(e, on));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh, (opts.refreshEvents ?? []).join('|')]);

  const liveHere = live && live.key === key ? live : null;
  const snapHere = snap && snap.key === key ? snap : null;
  const refreshing = fetchingKey !== null && fetchingKey === key;
  const refreshFailed = failedKey !== null && failedKey === key;

  let state: SavedBlockState;
  let data: T | null = null;
  let updatedAt: number | null = null;
  if (liveHere) {
    state = 'live';
    data = liveHere.data;
    updatedAt = liveHere.at;
  } else if (snapHere?.data != null) {
    state = 'saved';
    data = snapHere.data;
    updatedAt = snapHere.updatedAt;
  } else if (!snapHere || (refreshing && !offline)) {
    state = 'loading';
  } else if (snapHere.tooOld) {
    state = 'too_old';
    updatedAt = snapHere.updatedAt;
  } else {
    state = 'none';
  }

  return { data, state, updatedAt, refreshing, refreshFailed, refresh };
}

// -------------------------------------------------------------------------------------------
// Key parameters that keep "today" and "this week" honest: yesterday's copy is not today's.
// -------------------------------------------------------------------------------------------

const JAMAICA = 'America/Jamaica';

/** YYYY-MM-DD in Jamaica. */
export function jamaicaDay(now = Date.now()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: JAMAICA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** The Monday (YYYY-MM-DD, Jamaica) of the work week that holds `now`. */
export function jamaicaWeekMonday(now = Date.now()): string {
  const [y, m, d] = jamaicaDay(now).split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const back = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - back);
  return date.toISOString().slice(0, 10);
}

export const HOURS = 60 * 60 * 1000;
export const DAYS = 24 * HOURS;

/** The driver's company for saved-copy keys; `undefined` until the profile (saved or live) is known. */
export function useSavedBlockOrg(): string | null | undefined {
  const { profile, loading } = useDriver();
  if (loading && !profile) return undefined;
  return profile?.fleetId ?? null;
}
