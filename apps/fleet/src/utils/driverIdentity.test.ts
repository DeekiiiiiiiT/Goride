import { describe, expect, it } from 'vitest';
import {
  buildDriverAliasMap,
  driverIdsReferToSamePerson,
  driverNamesReferToSamePerson,
  getCanonicalDriverName,
  resolveCanonicalDriverIdentity,
  resolveTollDisplayDriverName,
} from '@roam/types/driverIdentity';

const keron = {
  id: '73e5b1dc-01b4-45ee-a34a-25a3256b9841',
  name: 'Keron Gabriel Rowland',
  driverName: 'keron Rowland',
  uberDriverId: '52ff47da-ef48-41b8-93d5-80a09b85ce5b',
};

describe('driverIdentity', () => {
  it('prefers the fullest canonical driver name', () => {
    expect(getCanonicalDriverName(keron)).toBe('Keron Gabriel Rowland');
  });

  it('treats partial names as the same person', () => {
    expect(driverNamesReferToSamePerson('keron Rowland', 'KERON GABRIEL ROWLAND')).toBe(true);
  });

  it('links Roam and Uber ids via alias map', () => {
    const map = buildDriverAliasMap([keron]);
    expect(
      driverIdsReferToSamePerson(
        '73e5b1dc-01b4-45ee-a34a-25a3256b9841',
        '52ff47da-ef48-41b8-93d5-80a09b85ce5b',
        map,
      ),
    ).toBe(true);
  });

  it('resolves submit identity from fleet profile', () => {
    expect(resolveCanonicalDriverIdentity(keron)).toEqual({
      driverId: '73e5b1dc-01b4-45ee-a34a-25a3256b9841',
      driverName: 'Keron Gabriel Rowland',
    });
  });

  it('upgrades toll display name from fleet profile', () => {
    expect(
      resolveTollDisplayDriverName(
        { driverId: keron.id, driverName: 'keron Rowland' },
        [keron],
      ),
    ).toBe('Keron Gabriel Rowland');
  });
});
