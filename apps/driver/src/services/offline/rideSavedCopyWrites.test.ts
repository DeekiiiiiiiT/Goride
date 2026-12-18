import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RideRequestRow } from '@roam/types/rides';
import * as db from './driverOfflineDb';
import { saveActiveRide, UNCHANGED_RIDE_REWRITE_MS } from './rideSavedCopy';
import { setOfflineOwner } from './offlineOwner';

beforeEach(async () => {
  await db.closeOfflineDbForTests();
  (globalThis as any).indexedDB = new IDBFactory();
  setOfflineOwner(null);
  setOfflineOwner('driver-a');
});

describe('active ride copy (review fix)', () => {
  it('an unchanged ride is not written again on every update; a change or a minute later is', async () => {
    const put = vi.spyOn(db, 'putSnapshot');
    const ride = { id: 'r1', status: 'on_trip', last_driver_lat: 18 } as unknown as RideRequestRow;
    await saveActiveRide(ride, 1_000);
    await saveActiveRide({ ...ride, last_driver_lat: 19 } as RideRequestRow, 2_000);
    expect(put).toHaveBeenCalledTimes(1);
    await saveActiveRide({ ...ride, status: 'arrived' } as RideRequestRow, 3_000);
    expect(put).toHaveBeenCalledTimes(2);
    await saveActiveRide({ ...ride, status: 'arrived' } as RideRequestRow, 3_000 + UNCHANGED_RIDE_REWRITE_MS);
    expect(put).toHaveBeenCalledTimes(3);
    // signing out and in again writes it again even when unchanged
    setOfflineOwner(null);
    setOfflineOwner('driver-a');
    await saveActiveRide({ ...ride, status: 'arrived' } as RideRequestRow, 3_001 + UNCHANGED_RIDE_REWRITE_MS);
    expect(put).toHaveBeenCalledTimes(4);
    put.mockRestore();
  });
});
