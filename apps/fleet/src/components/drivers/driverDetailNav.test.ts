import { describe, expect, it } from 'vitest';
import { invalidDriverTabInPath, stepsBackToDriversList } from './driverDetailNav';
import { tierBadgeClass } from './DriverDetailHeader';

const O = 'http://localhost:3002';
const e = (path: string) => ({ url: `${O}${path}` });

describe('invalidDriverTabInPath (B-27, B-11)', () => {
  it('flags an unknown tab', () => {
    expect(invalidDriverTabInPath('/drivers/abc/bogus', { activityOff: false })).toEqual({
      driverId: 'abc',
      badTab: 'bogus',
    });
  });
  it('accepts real tabs and the bare driver path', () => {
    expect(invalidDriverTabInPath('/drivers/abc/wallet', { activityOff: false })).toBeNull();
    expect(invalidDriverTabInPath('/drivers/abc', { activityOff: false })).toBeNull();
    expect(invalidDriverTabInPath('/drivers', { activityOff: false })).toBeNull();
  });
  it('flags Activity only when it is switched off', () => {
    expect(invalidDriverTabInPath('/drivers/abc/activity', { activityOff: false })).toBeNull();
    expect(invalidDriverTabInPath('/drivers/abc/activity', { activityOff: true })?.badTab).toBe(
      'activity',
    );
  });
});

describe('stepsBackToDriversList (B-09)', () => {
  it('list right before the driver → 1 step', () => {
    expect(stepsBackToDriversList([e('/drivers'), e('/drivers/abc')], 1, 'abc', O)).toBe(1);
  });
  it('skips this driver’s own tab entries', () => {
    const entries = [e('/drivers'), e('/drivers/abc'), e('/drivers/abc/wallet')];
    expect(stepsBackToDriversList(entries, 2, 'abc', O)).toBe(2);
  });
  it('came from another page → null (replace instead)', () => {
    expect(stepsBackToDriversList([e('/dashboard'), e('/drivers/abc')], 1, 'abc', O)).toBeNull();
    expect(stepsBackToDriversList([e('/drivers/abc')], 0, 'abc', O)).toBeNull();
    expect(
      stepsBackToDriversList([e('/drivers/other'), e('/drivers/abc')], 1, 'abc', O),
    ).toBeNull();
  });
});

describe('tierBadgeClass (B-06)', () => {
  it('Diamond is not coloured as Bronze', () => {
    expect(tierBadgeClass('Diamond')).not.toBe(tierBadgeClass('Bronze'));
    expect(tierBadgeClass('DIAMOND')).toContain('cyan');
  });
});
