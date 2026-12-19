import { describe, expect, it } from 'vitest';
import { jamaicaDay, jamaicaWeekMonday } from './useSavedBlock';

// Jamaica is UTC-5 all year (no daylight saving).
const at = (iso: string) => Date.parse(iso);

describe('saved-copy keys for "today" and "this week" (driver offline L1)', () => {
  it('uses the Jamaica day, not the UTC day', () => {
    expect(jamaicaDay(at('2026-12-18T03:00:00Z'))).toBe('2026-12-17'); // 10 PM Thu in Jamaica
    expect(jamaicaDay(at('2026-12-18T05:00:00Z'))).toBe('2026-12-18'); // midnight Fri
  });

  it('a new Jamaica day is a new key, so yesterday is never shown as today', () => {
    expect(jamaicaDay(at('2026-12-18T04:59:00Z'))).not.toBe(jamaicaDay(at('2026-12-18T05:00:00Z')));
  });

  it('work week starts on Monday in Jamaica', () => {
    expect(jamaicaWeekMonday(at('2026-12-14T15:00:00Z'))).toBe('2026-12-14'); // Mon
    expect(jamaicaWeekMonday(at('2026-12-20T15:00:00Z'))).toBe('2026-12-14'); // Sun
    expect(jamaicaWeekMonday(at('2026-12-21T04:00:00Z'))).toBe('2026-12-14'); // Sun 11 PM Jamaica
    expect(jamaicaWeekMonday(at('2026-12-21T05:00:00Z'))).toBe('2026-12-21'); // Mon midnight
  });
});
