import { describe, expect, it } from 'vitest';
import { cardReadout, longWhen, shortWhen } from './balanceWords';

const now = Date.parse('2026-12-25T15:00:00Z');
describe('balance words', () => {
  it('a time for today, a day for older, in Jamaica', () => {
    expect(shortWhen('2026-12-25T11:00:35Z', now)).toBe('6:00 AM');
    expect(shortWhen('2026-12-24T09:13:00Z', now)).toBe('24 Dec');
    expect(longWhen('2026-12-25T11:00:35Z', now)).toBe('Today, 6:00 AM');
    expect(longWhen('2026-12-24T09:13:00Z', now)).toBe('Thu 24 Dec, 4:13 AM');
    // 1 AM UTC on the 25th is still the 24th in Jamaica.
    expect(shortWhen('2026-12-25T01:00:00Z', now)).toBe('24 Dec');
  });
  it('nothing known is a dash, never a zero', () => {
    const card = { left: null, limit: null, every: null, used: null, updatedAt: null };
    expect(cardReadout({ ...card, state: 'unknown' })).toBe('—');
    expect(cardReadout({ ...card, state: 'off' })).toBe('Off');
    expect(cardReadout({ ...card, state: 'no_limit' })).toBe('No limit');
    expect(cardReadout({ ...card, left: 0, state: 'empty' })).toBe('J$0.00');
    expect(shortWhen(null, now)).toBe('');
    expect(longWhen(null, now)).toBe('Not yet');
  });
});
