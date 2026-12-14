import { afterEach, describe, expect, it, vi } from 'vitest';
import { weekChoices } from './statementsCustomWeeks';

describe('Statements Custom week list', () => {
  afterEach(() => vi.useRealTimers());

  it('lists Monday–Sunday weeks like the Fuel page, newest first, never past today', () => {
    // Mon 14 Dec 2026, 10:00 in Jamaica.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T15:00:00Z'));
    const weeks = weekChoices('2026-12-14');
    expect(weeks).toHaveLength(12);
    // This week runs Mon 14 Dec but stops at today, not Sun 20 Dec.
    expect(weeks[0]).toMatchObject({ from: '2026-12-14', to: '2026-12-14', toToday: true, label: 'Dec 14 – Dec 14, 2026' });
    // Last full week is a plain Monday–Sunday week.
    expect(weeks[1]).toMatchObject({ from: '2026-12-07', to: '2026-12-13', toToday: false });
    for (const w of weeks) {
      expect(w.to <= '2026-12-14').toBe(true);
      expect(new Date(`${w.from}T12:00:00`).getDay()).toBe(1);
    }
  });
});
