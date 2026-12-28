import { describe, expect, it } from 'vitest';
import { driverNoteOf, isDriverPhoneFill, noStationWords, phoneStationOf } from './fuelReviewPhoneStation';

const phoneFill = {
  category: 'Fuel',
  description: 'Fuel',
  metadata: {
    captureId: 'c1',
    photoFirst: true,
    nearbyStationChip: 'RUBIS Old Harbour Road',
    driverClaim: { stationId: 's1', stationName: 'RUBIS Old Harbour Road', leftStation: false },
  },
};

describe('Review Queue phone fill', () => {
  it("shows the station the phone recorded", () => {
    expect(phoneStationOf(phoneFill)).toEqual({ name: 'RUBIS Old Harbour Road', stationId: 's1' });
  });

  it('no station when the driver said they left the station or the phone sent none', () => {
    expect(phoneStationOf({ metadata: { driverClaim: { stationName: 'X', leftStation: true }, nearbyStationChip: 'X' } })).toBeNull();
    expect(phoneStationOf({ metadata: {} })).toBeNull();
  });

  it("Roam isn't sure: the phone's own guess is not shown", () => {
    const unsure = { ...phoneFill, metadata: { ...phoneFill.metadata, verificationMethod: 'gps_not_sure' } };
    expect(phoneStationOf(unsure)).toBeNull();
    expect(noStationWords(unsure)).toBe('Station not known');
    expect(noStationWords({ metadata: {} })).toBe('Roam will check it');
  });

  it('a fuel fill never shows a driver note (the app has no note box)', () => {
    expect(driverNoteOf(phoneFill)).toBe('');
    expect(driverNoteOf({ category: 'Tolls', description: 'Paid at Spanish Town' })).toBe('Paid at Spanish Town');
  });

  it('phone fills are not editable; Fleet-typed ones are', () => {
    expect(isDriverPhoneFill(phoneFill)).toBe(true);
    expect(isDriverPhoneFill({ metadata: { source: 'Manual', captureId: 'x' } })).toBe(false);
    expect(isDriverPhoneFill({ metadata: {} })).toBe(false);
  });
});
