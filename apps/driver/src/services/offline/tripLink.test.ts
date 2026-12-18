import { afterEach, describe, expect, it } from 'vitest';

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
};
import { tollDependsOn } from './tripLink';
import type { OfflineAction } from '../../types/offline';

const trip = (id: string, timestamp: number, outboxState?: OfflineAction['outboxState']) =>
  ({ id, type: 'SUBMIT_MANUAL_TRIP', payload: { trip: {} }, timestamp, retryCount: 0, outboxState }) as OfflineAction;

describe('toll names its trip', () => {
  afterEach(() => localStorage.clear());

  it('a running trip', () => {
    localStorage.setItem('current_trip_session', JSON.stringify({ isActive: true, tripId: 't-run' }));
    expect(tollDependsOn([])).toBe('local:trip:t-run');
  });

  it('a finished trip waiting for its fare', () => {
    localStorage.setItem('pending_fare_trip', JSON.stringify({ tripId: 't-fare' }));
    expect(tollDependsOn([])).toBe('local:trip:t-fare');
  });

  it('the latest unsent trip from the last 3 hours; sent or old trips are not named', () => {
    const now = 10 * 60 * 60 * 1000;
    expect(tollDependsOn([trip('a', now - 60_000), trip('b', now - 30_000)], now)).toBe('local:trip:b');
    expect(tollDependsOn([trip('a', now - 60_000, 'sent')], now)).toBeUndefined();
    expect(tollDependsOn([trip('a', now - 4 * 60 * 60 * 1000)], now)).toBeUndefined();
    expect(tollDependsOn([], now)).toBeUndefined();
  });
});
