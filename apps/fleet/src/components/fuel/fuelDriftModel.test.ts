import { describe, expect, it } from 'vitest';
import { bannerState, findingLine, isStale, monthLabel, shortDate } from './fuelDriftModel';

const NOW = new Date('2026-12-12T12:00:00Z');

describe('fuelDriftModel', () => {
  it('formats dates', () => {
    expect(shortDate('2026-11-16')).toBe('16 Nov');
    expect(monthLabel('2026-10')).toBe('Oct 2026');
  });

  it('describes each finding kind', () => {
    const w = findingLine({ kind: 'week_mismatch', weekStart: '2026-11-16', weekEnd: '2026-11-22', report: 3598.99, books: 3573.99, wallet: 3573.99 });
    expect(w.title).toBe('Week of 16 Nov – 22 Nov');
    expect(w.detail).toContain('3,598.99');
    const e = findingLine({ kind: 'week_end', weekStart: '2026-04-27', weekEnd: '2026-04-27' });
    expect(e.detail).toContain('7 days');
    const m = findingLine({ kind: 'month_mismatch', month: '2026-10', booked: 118000, countable: 118100 });
    expect(m.title).toBe('Oct 2026');
    expect(m.detail).toContain('100.00');
  });

  it('hides when the latest run is clean and recent', () => {
    expect(bannerState(undefined, NOW)).toBe('hidden');
    expect(bannerState({ checkedAt: null }, NOW)).toBe('hidden');
    expect(bannerState({ checkedAt: '2026-12-12T05:35:00Z', findings: [] }, NOW)).toBe('hidden');
  });

  it('shows mismatches, failures and a stopped job', () => {
    expect(bannerState({ checkedAt: '2026-12-12T05:35:00Z', findings: [{ kind: 'week_end', weekStart: '2026-04-27', weekEnd: null }] }, NOW)).toBe('mismatch');
    expect(bannerState({ checkedAt: '2026-12-12T05:35:00Z', error: 'boom', findings: [] }, NOW)).toBe('error');
    expect(bannerState({ checkedAt: '2026-12-09T05:35:00Z', findings: [] }, NOW)).toBe('stale');
    expect(isStale('2026-12-11T05:35:00Z', NOW)).toBe(false);
  });
});
