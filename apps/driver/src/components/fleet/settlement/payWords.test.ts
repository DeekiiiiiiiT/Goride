import { describe, expect, it } from 'vitest';
import { groupDigits, jamaicaDay, shortDay, shortWeek } from './payWords';

describe('pay your fleet words', () => {
  it('weeks and days', () => {
    expect(shortWeek('2026-12-14')).toBe('14 – 20 Dec');
    expect(shortWeek('2026-12-28')).toBe('28 Dec – 3 Jan');
    expect(shortDay('2026-12-21')).toBe('Mon 21 Dec');
  });
  it('the day is the day in Jamaica', () => {
    const late = Date.parse('2026-12-22T03:00:00Z'); // 10 pm on the 21st in Kingston
    expect(jamaicaDay(0, late)).toBe('2026-12-21');
    expect(jamaicaDay(1, late)).toBe('2026-12-20');
  });
  it('groups the account number', () => {
    expect(groupDigits('0012344821')).toBe('0012 3448 21');
    expect(groupDigits('12345678')).toBe('1234 5678');
  });
});
