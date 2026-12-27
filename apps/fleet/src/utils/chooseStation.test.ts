import { describe, expect, it } from 'vitest';
import type { FuelEntry } from '../types/fuel';
import type { StationProfile } from '../types/station';
import { findStations, stationChoice } from './chooseStation';

const fill = (metadata: object, more: object = {}) => ({ id: 'f', ...more, metadata: { jaaMatchedStatementId: 's', ...metadata } }) as unknown as FuelEntry;
const st = (id: string, name: string, address: string, brand = name) => ({ id, name, brand, address, status: 'verified' }) as unknown as StationProfile;

describe('stationChoice', () => {
  it('asks only for card fills with no station', () => {
    expect(stationChoice(fill({ locationStatus: 'unknown' }))).toBe('choose');
    expect(stationChoice(fill({ locationStatus: 'verified', verificationMethod: 'operator_confirm', matchedStationId: 'a' }))).toBe('change');
    expect(stationChoice(fill({ locationStatus: 'verified', verificationMethod: 'gps_smart_matching' }))).toBeNull();
    expect(stationChoice(fill({ locationStatus: 'unknown' }, { transactionId: 't' }))).toBeNull();
    expect(stationChoice(fill({ locationStatus: 'review_required', stationResolution: { reason: 'STATEMENT_MISMATCH' } }))).toBeNull();
    expect(stationChoice({ id: 'f', metadata: { locationStatus: 'unknown' } } as unknown as FuelEntry)).toBeNull();
  });
});

describe('findStations', () => {
  const list = [st('a', 'Unipet Gas Station', '5 Little Kew Ave'), st('b', "Johnson's Petroleum", '182 Spanish Town Road'), st('c', 'Rubis', '34 Old Harbour Rd')];
  it('puts the closest name to the card first', () => {
    expect(findStations(list, '', "JOHNSON'S PETROLEUM COMPANY LTD -LYNDHURST ROAD")[0].id).toBe('b');
  });
  it('finds by any part of the name or address', () => {
    expect(findStations(list, 'kew', '').map((s) => s.id)).toEqual(['a']);
    expect(findStations(list, 'johnsons', '').map((s) => s.id)).toEqual(['b']);
    expect(findStations(list, "johnson's spanish", '').map((s) => s.id)).toEqual(['b']);
  });
});
