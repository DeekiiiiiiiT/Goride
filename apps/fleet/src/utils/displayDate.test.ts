import { describe, expect, it } from 'vitest';
import { parseDisplayDate } from './displayDate';

describe('parseDisplayDate', () => {
  it('reads a plain date as that calendar day', () => {
    const d = parseDisplayDate('2026-12-07');
    expect(d?.getFullYear()).toBe(2026);
    expect(d?.getMonth()).toBe(11);
    expect(d?.getDate()).toBe(7);
  });

  it('reads full timestamps as given', () => {
    expect(parseDisplayDate('2026-12-07T15:00:00.000Z')?.toISOString()).toBe('2026-12-07T15:00:00.000Z');
  });

  it('returns null for empty or bad input', () => {
    expect(parseDisplayDate(undefined)).toBeNull();
    expect(parseDisplayDate('')).toBeNull();
    expect(parseDisplayDate('not a date')).toBeNull();
    expect(parseDisplayDate(new Date('bad'))).toBeNull();
  });
});
