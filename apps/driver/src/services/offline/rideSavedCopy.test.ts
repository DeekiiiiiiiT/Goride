import { describe, expect, it } from 'vitest';
import type { RideRequestRow } from '@roam/types/rides';
import { rideForSaving } from './rideSavedCopy';
import { trimDriverRecord } from './fuelSavedCopies';

describe('L5 saved copies keep only what the plan allows', () => {
  it('a saved ride has no PIN, route line, live position or chat', () => {
    const ride = {
      id: 'r1',
      status: 'on_trip',
      pickup_address: 'Half Way Tree',
      dropoff_address: 'Liguanea',
      fare_minor: 120000,
      verification_pin: '4821',
      route_polyline_encoded: 'abc',
      last_driver_lat: 18,
      last_driver_lng: -76,
      last_driver_heading: 90,
      chat_unread: 2,
    } as unknown as RideRequestRow;
    const saved = rideForSaving(ride) as unknown as Record<string, unknown>;
    expect(saved).toMatchObject({ id: 'r1', status: 'on_trip', pickup_address: 'Half Way Tree', fare_minor: 120000 });
    for (const k of ['verification_pin', 'route_polyline_encoded', 'last_driver_lat', 'last_driver_lng', 'last_driver_heading', 'chat_unread']) {
      expect(saved).not.toHaveProperty(k);
    }
  });

  it('the saved driver record keeps profile basics but never bank, birth date or licence number', () => {
    const rec = trimDriverRecord({
      id: 'd1',
      name: 'Test Driver',
      status: 'active',
      email: 'd@local.test',
      phone: '876-555-0000',
      rating: 4.9,
      insuranceExpiry: '2027-03-01',
      insuranceProvider: 'GK',
      bankInfo: { accountNumber: '123456789' },
      dateOfBirth: '1990-01-01',
      licenseNumber: 'L-1',
    })!;
    expect(rec).toMatchObject({ status: 'active', email: 'd@local.test', phone: '876-555-0000', rating: 4.9, insuranceProvider: 'GK' });
    const text = JSON.stringify(rec);
    expect(text).not.toContain('123456789');
    expect(text).not.toContain('1990-01-01');
    expect(text).not.toContain('L-1');
  });
});
