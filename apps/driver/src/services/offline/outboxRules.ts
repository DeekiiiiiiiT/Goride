/**
 * Driver offline P0.4 — the rules of the one waiting-to-send list (docs/driver-offline-plan.md 4.4).
 * Pure: no store, no network. The provider runs them.
 */
import { afterFailedTry, isOutboxItemDue } from '@roam/fuel-core/phoneOutbox';
import type { OfflineAction } from '../../types/offline';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Automatic retries are spread by up to 30 s so many phones don't hit the server together. */
export const RETRY_JITTER_MAX_MS = 30_000;

export const NEEDS_LOOK_TEXT = {
  photo_missing: 'The photo is missing from this phone. Take it again.',
  key_reused: 'This saved item changed after it was first sent. It was not sent twice.',
} as const;

/** The item's one key. Items saved before P0.4 have a uuid id already; anything else gets one, once. */
export function sendKeyFor(item: Pick<OfflineAction, 'id' | 'sendKey'>, makeUuid: () => string = () => crypto.randomUUID()): string {
  if (item.sendKey && UUID_RE.test(item.sendKey)) return item.sendKey.toLowerCase();
  if (UUID_RE.test(item.id)) return item.id.toLowerCase();
  return makeUuid();
}

export class PhotoMissingError extends Error {
  constructor() {
    super(NEEDS_LOOK_TEXT.photo_missing);
    this.name = 'PhotoMissingError';
  }
}

/**
 * The server took the item and stored it for Fleet to check (closed week, feature off, a fill it
 * would have refused, no location, a pump photo still to read is NOT one of these — that is Sent).
 * The phone shows "Sent — your fleet will check it"; the driver does nothing.
 */
export function isFleetCheckReply(reply: unknown): boolean {
  const r = (reply ?? {}) as Record<string, unknown>;
  return r.acceptedForReview === true || r.needsLook === true || r.gateHeld === true || r.held === true;
}

export type SendFailure = 'key_reused' | 'photo_missing' | 'sign_in' | 'retry';

/**
 * What a failed try means. Only the two phone-fix cases become Needs a look; a refused sign-in
 * starts the sending lock; everything else (no signal, timeouts, 5xx, an unknown answer) keeps
 * the item waiting.
 */
export function classifySendFailure(e: unknown): SendFailure {
  if (e instanceof PhotoMissingError) return 'photo_missing';
  const err = (e ?? {}) as { status?: number; code?: string; message?: string };
  if (err.status === 409 && err.code === 'KEY_REUSED') return 'key_reused';
  if (err.status === 401 || /\b401\b|JWT expired|invalid JWT|Unauthorized/i.test(String(err.message ?? ''))) {
    return 'sign_in';
  }
  return 'retry';
}

/** After a failed automatic try: the 1/5/15/60-minute steps, plus up to 30 s of spread. */
export function failedTryTiming(
  item: Parameters<typeof afterFailedTry>[0],
  error: string,
  now: number,
  random: () => number = Math.random,
): ReturnType<typeof afterFailedTry> {
  const t = afterFailedTry(item, error, now);
  return { ...t, nextAttemptAt: t.nextAttemptAt + Math.floor(random() * RETRY_JITTER_MAX_MS) };
}

/** `local:trip:<id>` → `<id>`; a bare id is taken as is. */
export function parentIdOf(dependsOn: string | undefined): string | null {
  if (!dependsOn) return null;
  const parts = dependsOn.split(':');
  return parts.length >= 3 && parts[0] === 'local' ? parts.slice(2).join(':') : dependsOn;
}

export function isWaitingWork(item: OfflineAction): boolean {
  const s = item.outboxState ?? 'waiting';
  return s === 'waiting' || s === 'needs_look';
}

/**
 * What to send now, in order: one at a time, a parent before its child, otherwise oldest captured
 * first. Needs a look and held items are never sent automatically, and "Send now" doesn't skip them.
 * A child waits while its parent is still on the phone (waiting / Needs a look). A parent held for
 * Fleet review has reached the fleet, so the child goes too (the server checks it on its own).
 */
export function itemsToSend(
  all: OfflineAction[],
  now: number,
  force: boolean,
  /** Trips still on the screen (running, or finished and waiting for the fare): not saved yet. */
  unsavedParentIds: ReadonlySet<string> = new Set(),
): OfflineAction[] {
  const byId = new Map(all.map((i) => [i.id, i]));
  const ready = all.filter((item) => {
    if (!isWaitingWork(item) || item.needsLook || item.outboxState === 'needs_look') return false;
    if (!isOutboxItemDue(item, now, force)) return false;
    const parentId = parentIdOf(item.dependsOn);
    const parent = parentId ? byId.get(parentId) : undefined;
    // A parent held for Fleet review has reached the fleet: the child goes and is checked on its own.
    if (parentId && !parent && unsavedParentIds.has(parentId)) return false;
    if (parent && isWaitingWork(parent)) return false;
    return true;
  });
  return ready.sort((a, b) => a.timestamp - b.timestamp || a.id.localeCompare(b.id));
}

/** Plain row status for the list (4.4). */
export type RowStatus =
  | { kind: 'sending' }
  | { kind: 'waiting'; line: string }
  | { kind: 'waiting_for_parent'; line: string }
  | { kind: 'needs_look'; reason: 'photo_missing' | 'key_reused'; line: string }
  | { kind: 'sent'; line: string; replaced: boolean }
  | { kind: 'review'; line: string };

export function timeLabel(ms: number): string {
  return new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/Jamaica', hour: 'numeric', minute: '2-digit', hour12: true });
}

export function rowStatus(item: OfflineAction, all: OfflineAction[], sendingId: string | null): RowStatus {
  if (item.outboxState === 'review') {
    return { kind: 'review', line: 'Your fleet will look at it. You don’t need to do anything.' };
  }
  if (item.outboxState === 'sent') {
    return {
      kind: 'sent',
      replaced: Boolean(item.replacedBy),
      line: item.replacedBy ? 'Saved again as a new item' : `Sent at ${timeLabel(item.sentAt ?? Date.now())}`,
    };
  }
  if (item.needsLook) return { kind: 'needs_look', reason: item.needsLook, line: NEEDS_LOOK_TEXT[item.needsLook] };
  if (sendingId === item.id) return { kind: 'sending' };
  const parentId = parentIdOf(item.dependsOn);
  const parent = parentId ? all.find((i) => i.id === parentId) : undefined;
  if (parent && isWaitingWork(parent)) return { kind: 'waiting_for_parent', line: 'Waiting for the item above' };
  if (item.held && item.lastError) return { kind: 'waiting', line: item.lastError };
  if (!item.lastTryAt) return { kind: 'waiting', line: 'Not tried yet' };
  // A temporary failure never shows "failed": only the signal words, else "will try again".
  const why = item.lastError === 'no signal' || item.lastError === 'signal too weak' ? item.lastError : 'will try again';
  return { kind: 'waiting', line: `Last try ${timeLabel(item.lastTryAt)} · ${why}` };
}
