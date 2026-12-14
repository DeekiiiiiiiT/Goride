import { describe, expect, it, vi } from 'vitest';

vi.mock('../services/api', () => ({ api: {}, fetchFleetTimezone: async () => 'America/Jamaica' }));
vi.mock('./supabase/client', () => ({ supabase: { auth: { getSession: async () => ({ data: {} }) } } }));

const { movedForwardMessage, shortDay, summariseMovedForward } = await import('./commitUberImportFromFiles');

const KENNY = 'd-kenny';
const lines = [{ driverId: KENNY, driverFirstName: 'Kenny', driverLastName: 'Brown' }];

describe('Uber money from a closed week', () => {
  it('names the driver and the weeks in plain words', () => {
    const [m] = summariseMovedForward(
      [{ driverId: KENNY, fromWeek: '2026-11-30', toWeek: '2026-12-07', rows: 1, amount: -1190.15 }],
      lines,
    );
    expect(movedForwardMessage(m)).toBe(
      '1 Uber adjustment from the closed week of 30 Nov was added to the week of 7 Dec: −J$1,190.15 (Kenny Brown).',
    );
  });

  it('adds up the same driver and week across upload chunks, exact to the cent', () => {
    const out = summariseMovedForward(
      [
        { driverId: KENNY, fromWeek: '2026-11-30', toWeek: '2026-12-07', rows: 1, amount: 0.1 },
        { driverId: KENNY, fromWeek: '2026-11-30', toWeek: '2026-12-07', rows: 2, amount: 0.2 },
      ],
      lines,
    );
    expect(out).toHaveLength(1);
    expect(out[0].rows).toBe(3);
    expect(out[0].amount).toBe(0.3);
    expect(movedForwardMessage(out[0])).toBe(
      '3 Uber adjustments from the closed week of 30 Nov were added to the week of 7 Dec: J$0.30 (Kenny Brown).',
    );
  });

  it('nothing moved gives no lines', () => {
    expect(summariseMovedForward([], lines)).toEqual([]);
  });

  it('a driver missing from the file is called Driver', () => {
    const [m] = summariseMovedForward(
      [{ driverId: 'x', fromWeek: '2026-11-30', toWeek: '2026-12-07', rows: 1, amount: 5 }],
      lines,
    );
    expect(m.driverName).toBe('Driver');
  });

  it.each([
    ['2026-11-30', '30 Nov'],
    ['2026-01-05', '5 Jan'],
    ['bad', 'bad'],
  ])('shortDay(%s) is %s', (ymd, want) => {
    expect(shortDay(ymd)).toBe(want);
  });
});
