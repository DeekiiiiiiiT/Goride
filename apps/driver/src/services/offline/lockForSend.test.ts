import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./offlineOwner', () => ({ getOfflineOwner: () => 'zz-owner', getOfflineOrg: () => 'zz-org' }));
import { offlineStorage } from '../offlineStorage';

const ID = '0b8f6d2a-3c41-4e7a-9a11-5d2c7e9f0a02';
const stored = async () => (await offlineStorage.getQueue()).find((i) => i.id === ID)!;
const readings = (n: number) => ({ readings: n }) as never;

describe('a saved fill before and after its first send', () => {
  it('takes more readings while it waits, sends the newest copy, then never changes', async () => {
    const until = Date.now() + 12_000;
    await offlineStorage.addToQueue({ type: 'SUBMIT_FUEL_EXPENSE', payload: readings(4), nextAttemptAt: until } as never, { id: ID });
    expect((await stored()).nextAttemptAt).toBe(until);

    await offlineStorage.updateBeforeFirstSend(ID, readings(9));
    const locked = await offlineStorage.lockForSend(ID, ID);
    expect(locked?.payload).toEqual({ readings: 9 });

    await offlineStorage.updateBeforeFirstSend(ID, readings(12));
    expect((await stored()).payload).toEqual({ readings: 9 });
    expect(await offlineStorage.lockForSend('gone', ID)).toBeNull();
  });
});
