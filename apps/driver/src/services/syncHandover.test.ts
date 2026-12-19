import { describe, expect, it, vi } from 'vitest';
import { handoverBody, sendHandover, sendKitCheck } from './syncHandover';
import { PhotoMissingError } from './offline/outboxRules';
import type { OfflineAction, SubmitHandoverPayload } from '../types/offline';

const ID = '7d1f3c2a-1111-4222-8333-944455556666';
const base: SubmitHandoverPayload = {
  checkInId: ID,
  driverId: 'd1',
  vehicleId: 'v1',
  capturedAt: '2026-12-17T10:00:00.000Z',
  weekStart: '2026-12-14',
  odometerBlobKey: `handover:${ID}:odometer`,
};
const action = (p: Partial<SubmitHandoverPayload> = {}) =>
  ({ id: ID, type: 'SUBMIT_HANDOVER', payload: { ...base, ...p }, timestamp: 1, retryCount: 0 }) as Extract<
    OfflineAction,
    { type: 'SUBMIT_HANDOVER' }
  >;

function deps(over: Partial<Record<keyof Parameters<typeof sendHandover>[2], ReturnType<typeof vi.fn>>> = {}) {
  return {
    getBlob: vi.fn(async () => new Blob(['x'], { type: 'image/jpeg' })),
    upload: vi.fn(async () => 'https://files/photo.jpg'),
    readOdometer: vi.fn(async () => null as number | null),
    postCheckIn: vi.fn(async () => ({})),
    ...over,
  };
}

describe('P1.2 hand-over send', () => {
  it('no number and the photo cannot be read: sent as "number to follow", never a typed number', async () => {
    const d = deps();
    expect(await sendHandover(action(), ID, d)).toBe('sent');
    const [body, key] = d.postCheckIn.mock.calls[0] as [Record<string, unknown>, string];
    expect(key).toBe(ID);
    expect(body.id).toBe(ID);
    expect(body.odometer).toBeNull();
    expect(body.odometerPending).toBe(true);
    expect(body.capturedAt).toBe(base.capturedAt);
    expect(body.photoUrl).toBe('https://files/photo.jpg');
  });

  it('read at send time: the number goes for the fleet to check (not auto approved)', async () => {
    const d = deps({ readOdometer: vi.fn(async () => 45200) });
    await sendHandover(action(), ID, d);
    const body = d.postCheckIn.mock.calls[0][0] as Record<string, unknown>;
    expect(body.odometer).toBe(45200);
    expect(body.reviewStatus).toBe('pending_review');
    expect(body.odometerPending).toBeUndefined();
  });

  it('confirmed online: keeps the confirmed number and does not read again', async () => {
    const d = deps();
    await sendHandover(action({ odometer: 50000, method: 'ai_verified', reviewStatus: 'auto_approved' }), ID, d);
    expect(d.readOdometer).not.toHaveBeenCalled();
    const body = d.postCheckIn.mock.calls[0][0] as Record<string, unknown>;
    expect(body.odometer).toBe(50000);
    expect(body.verified).toBe(true);
  });

  it('photo gone from the phone → Needs a look', async () => {
    await expect(sendHandover(action(), ID, deps({ getBlob: vi.fn(async () => null) }))).rejects.toBeInstanceOf(PhotoMissingError);
  });

  it('the kit answer rides inside the hand-over with its own key', () => {
    const body = handoverBody(
      { ...base, kit: { clientKey: 'k1', allPresent: false, missingItemIds: ['l1'], note: 'broken', missingLabels: ['Vest'] } },
      'u',
      null,
    );
    expect(body.kit).toEqual({ clientKey: 'k1', allPresent: false, missingItemIds: ['l1'], note: 'broken' });
  });

  it('held by the server → "Sent — your fleet will check it"', async () => {
    const d = deps({ postCheckIn: vi.fn(async () => ({ acceptedForReview: true })) });
    expect(await sendHandover(action(), ID, d)).toBe('review');
  });
});

describe('P1.2 kit check send', () => {
  const kit = (p: Partial<Extract<OfflineAction, { type: 'SUBMIT_KIT_CHECK' }>['payload']> = {}) =>
    ({
      id: ID,
      type: 'SUBMIT_KIT_CHECK',
      payload: { vehicleId: 'v1', capturedAt: base.capturedAt, allPresent: true, missingItemIds: [], note: null, ...p },
      timestamp: 1,
      retryCount: 0,
    }) as Extract<OfflineAction, { type: 'SUBMIT_KIT_CHECK' }>;

  it('sends the check time and the item key', async () => {
    const post = vi.fn(async () => ({}));
    await sendKitCheck(kit(), ID, { postKitCheck: post });
    expect(post).toHaveBeenCalledWith(
      { vehicleId: 'v1', allPresent: true, missingItemIds: [], note: null, checkedAt: base.capturedAt },
      ID,
    );
  });

  it('kit list removed since → nothing to record, not stuck', async () => {
    const post = vi.fn(async () => {
      throw Object.assign(new Error('no kit'), { code: 'NO_KIT' });
    });
    expect(await sendKitCheck(kit(), ID, { postKitCheck: post })).toBe('sent');
  });
});
