import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { closeOfflineDbForTests, getBlob, putBlob } from '../../../services/offline/driverOfflineDb';
import { setOfflineOwner } from '../../../services/offline/offlineOwner';
import {
  cancelFuelPhotoDraft,
  flushFuelPhotoDraft,
  loadFuelPhotoDraft,
  saveFuelPhotoDraft,
} from './fuelPhotoDraftStore';
import { newFuelPhotoDraft, odometerBlobKey } from './fuelPhotoFill';
import {
  loadGasCardId,
  loadLastOdometer,
  loadSplitAllowed,
  loadStations,
  saveGasCardId,
  saveLastOdometer,
  saveSplitAllowed,
  saveStations,
} from '../../../services/offline/fuelSavedCopies';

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

const CAP = '0b8f6d2a-3c41-4e7a-9a11-5d2c7e9f0a01';
const photo = () => new Blob(['jpeg'], { type: 'image/jpeg' });

beforeEach(async () => {
  await closeOfflineDbForTests();
  (globalThis as any).indexedDB = new IDBFactory();
  (globalThis as any).localStorage = new MemoryStorage();
  setOfflineOwner(null);
  setOfflineOwner('driver-a');
});

describe('the open fuel fill on the phone', () => {
  it('is kept for this driver only and comes back after the app closes', async () => {
    saveFuelPhotoDraft({ ...newFuelPhotoDraft(CAP, Date.now()), hasOdometerPhoto: true, step: 'pay' });
    await flushFuelPhotoDraft();
    expect((await loadFuelPhotoDraft())?.step).toBe('pay');
    setOfflineOwner('driver-b');
    expect(await loadFuelPhotoDraft()).toBeNull();
  });

  it('a draft with no photo yet is not offered', async () => {
    saveFuelPhotoDraft(newFuelPhotoDraft(CAP, Date.now()));
    await flushFuelPhotoDraft();
    expect(await loadFuelPhotoDraft()).toBeNull();
  });

  it('the last change wins (writes go in order)', async () => {
    const d = { ...newFuelPhotoDraft(CAP, Date.now()), hasOdometerPhoto: true };
    saveFuelPhotoDraft({ ...d, step: 'odometer' });
    saveFuelPhotoDraft({ ...d, step: 'pay' });
    saveFuelPhotoDraft({ ...d, step: 'pump', payment: 'rideshare_cash' });
    await flushFuelPhotoDraft();
    expect((await loadFuelPhotoDraft())?.step).toBe('pump');
  });

  it('moves an old draft from shared browser storage in once, then removes it', async () => {
    const old = { ...newFuelPhotoDraft(CAP, Date.now()), hasOdometerPhoto: true, step: 'pay' };
    localStorage.setItem('roam:driver:fuel-photo-draft', JSON.stringify(old));
    expect((await loadFuelPhotoDraft())?.captureId).toBe(CAP);
    expect(localStorage.getItem('roam:driver:fuel-photo-draft')).toBeNull();
    expect((await loadFuelPhotoDraft())?.captureId).toBe(CAP);
  });

  it('Cancel this fill removes the draft and its photos', async () => {
    await putBlob('driver-a', odometerBlobKey(CAP), photo());
    saveFuelPhotoDraft({ ...newFuelPhotoDraft(CAP, Date.now()), hasOdometerPhoto: true });
    await cancelFuelPhotoDraft(CAP);
    expect(await loadFuelPhotoDraft()).toBeNull();
    expect(await getBlob('driver-a', odometerBlobKey(CAP))).toBeNull();
  });
});

describe('what the pump needs with no signal', () => {
  it('split answer, stations, last odometer and gas card are saved per driver', async () => {
    expect(await loadSplitAllowed()).toBeUndefined();
    await saveSplitAllowed(true);
    await saveStations([
      { id: 's1', name: 'Blaize', status: 'verified', location: { lat: 18, lng: -77 }, address: 'not kept', phone: '1' },
      { id: 's2', name: 'Learnt', status: 'learnt', location: { lat: 18, lng: -77 } },
      { id: 's3', name: 'No place' },
    ]);
    await saveLastOdometer('car-1', 200412);
    await saveGasCardId('card-9');

    expect(await loadSplitAllowed()).toBe(true);
    expect(await loadStations()).toEqual([{ id: 's1', name: 'Blaize', status: 'verified', location: { lat: 18, lng: -77 } }]);
    expect(await loadLastOdometer('car-1')).toBe(200412);
    expect(await loadLastOdometer('car-2')).toBeUndefined();
    expect(await loadGasCardId()).toBe('card-9');

    setOfflineOwner('driver-b');
    expect(await loadSplitAllowed()).toBeUndefined();
    expect(await loadStations()).toEqual([]);
    expect(await loadGasCardId()).toBeUndefined();
  });
});
