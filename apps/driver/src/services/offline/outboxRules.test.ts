import { describe, expect, it } from 'vitest';
import type { OfflineAction } from '../../types/offline';
import {
  isFleetCheckReply,
  classifySendFailure,
  failedTryTiming,
  itemsToSend,
  parentIdOf,
  PhotoMissingError,
  RETRY_JITTER_MAX_MS,
  rowStatus,
  sendKeyFor,
} from './outboxRules';

const U1 = '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b';

function item(over: Partial<OfflineAction> & { id: string; timestamp: number }): OfflineAction {
  return { type: 'SUBMIT_FUEL_EXPENSE', payload: { transaction: {} }, retryCount: 0, ...over } as OfflineAction;
}

describe('Sent — your fleet will check it', () => {
  it('is the answer for review, a kept Needs a look fill, or a hold; a fill waiting for its photo read is plain Sent', () => {
    expect(isFleetCheckReply({ success: true, acceptedForReview: true, reviewReason: 'CLOSED_WEEK' })).toBe(true);
    expect(isFleetCheckReply({ success: true, needsLook: true })).toBe(true);
    expect(isFleetCheckReply({ success: true, gateHeld: true })).toBe(true);
    expect(isFleetCheckReply({ success: true, held: true })).toBe(true);
    expect(isFleetCheckReply({ success: true, waitingForPhotoRead: true })).toBe(false);
    expect(isFleetCheckReply({ success: true, data: {} })).toBe(false);
    expect(isFleetCheckReply(undefined)).toBe(false);
  });
});

describe('the one key', () => {
  it('keeps a stored key, uses a uuid id, otherwise makes one', () => {
    expect(sendKeyFor({ id: 'x', sendKey: U1 })).toBe(U1);
    expect(sendKeyFor({ id: U1.toUpperCase() })).toBe(U1);
    expect(sendKeyFor({ id: 'offline-17' }, () => 'made')).toBe('made');
  });
});

describe('what a failed try means', () => {
  it('only the two phone-fix cases are Needs a look', () => {
    expect(classifySendFailure(new PhotoMissingError())).toBe('photo_missing');
    expect(classifySendFailure({ status: 409, code: 'KEY_REUSED' })).toBe('key_reused');
    expect(classifySendFailure({ status: 401 })).toBe('sign_in');
    expect(classifySendFailure(new Error('JWT expired'))).toBe('sign_in');
    for (const e of [new TypeError('Failed to fetch'), { status: 500 }, { status: 503 }, { status: 409, code: 'OTHER' }, { status: 400, code: 'VALIDATION_FAILED' }]) {
      expect(classifySendFailure(e)).toBe('retry');
    }
  });

  it('retries 1, 5, 15, 60 minutes then hourly, spread by at most 30 s', () => {
    const now = 1_000_000;
    const steps = [0, 1, 2, 3, 4, 9].map((retryCount) => failedTryTiming({ timestamp: 0, retryCount }, 'no signal', now, () => 0).nextAttemptAt - now);
    expect(steps).toEqual([60_000, 300_000, 900_000, 3_600_000, 3_600_000, 3_600_000]);
    const spread = failedTryTiming({ timestamp: 0, retryCount: 0 }, 'x', now, () => 0.999).nextAttemptAt - now;
    expect(spread).toBeGreaterThan(60_000);
    expect(spread).toBeLessThan(60_000 + RETRY_JITTER_MAX_MS);
  });
});

describe('what to send, in which order', () => {
  const now = 10_000_000;

  it('oldest captured first; Needs a look, held, sent and not-yet-due are skipped', () => {
    const all = [
      item({ id: 'c', timestamp: 3 }),
      item({ id: 'a', timestamp: 1 }),
      item({ id: 'look', timestamp: 0, needsLook: 'photo_missing', outboxState: 'needs_look' }),
      item({ id: 'held', timestamp: 0, held: true }),
      item({ id: 'sent', timestamp: 0, outboxState: 'sent' }),
      item({ id: 'later', timestamp: 2, nextAttemptAt: now + 1 }),
    ];
    expect(itemsToSend(all, now, false).map((i) => i.id)).toEqual(['a', 'c']);
    // Send now skips the wait but never a phone-fix item or a hold.
    expect(itemsToSend(all, now, true).map((i) => i.id)).toEqual(['a', 'later', 'c']);
  });

  it('a child waits for its parent, then goes', () => {
    const parent = item({ id: 'trip1', timestamp: 5 });
    const child = item({ id: 'toll1', timestamp: 1, dependsOn: 'local:trip:trip1' });
    expect(parentIdOf(child.dependsOn)).toBe('trip1');
    expect(itemsToSend([parent, child], now, false).map((i) => i.id)).toEqual(['trip1']);
    expect(rowStatus(child, [parent, child], null).kind).toBe('waiting_for_parent');
    const sentParent = { ...parent, outboxState: 'sent' as const };
    expect(itemsToSend([sentParent, child], now, false).map((i) => i.id)).toEqual(['toll1']);
    const reviewParent = { ...parent, outboxState: 'review' as const };
    expect(itemsToSend([reviewParent, child], now, false).map((i) => i.id)).toEqual(['toll1']);
    // The trip is still running (not saved yet): the toll waits; a discarded trip frees it.
    expect(itemsToSend([child], now, false, new Set(['trip1']))).toEqual([]);
    expect(itemsToSend([child], now, false).map((i) => i.id)).toEqual(['toll1']);
  });
});

describe('row words', () => {
  it('never says failed; sent, review and Needs a look have their own words', () => {
    const w = rowStatus(item({ id: 'w', timestamp: 1, lastTryAt: Date.UTC(2026, 11, 17, 19, 8), lastError: 'Internal error 500' }), [], null);
    expect(w).toEqual({ kind: 'waiting', line: 'Last try 2:08 PM · will try again' });
    expect(rowStatus(item({ id: 'n', timestamp: 1, lastTryAt: Date.UTC(2026, 11, 17, 19, 8), lastError: 'no signal' }), [], null)).toMatchObject({ line: 'Last try 2:08 PM · no signal' });
    expect(rowStatus(item({ id: 's', timestamp: 1 }), [], 's')).toEqual({ kind: 'sending' });
    expect(rowStatus(item({ id: 'x', timestamp: 1, outboxState: 'sent', sentAt: Date.UTC(2026, 11, 17, 19, 6) }), [], null)).toMatchObject({ kind: 'sent', line: 'Sent at 2:06 PM' });
    expect(rowStatus(item({ id: 'r', timestamp: 1, outboxState: 'review' }), [], null).kind).toBe('review');
    expect(rowStatus(item({ id: 'k', timestamp: 1, needsLook: 'key_reused' }), [], null)).toMatchObject({
      kind: 'needs_look',
      line: 'This saved item changed after it was first sent. It was not sent twice.',
    });
  });
});
