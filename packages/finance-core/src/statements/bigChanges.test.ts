import { describe, expect, it } from 'vitest';
import { bigChanges, buildStatementNotes } from './notes.ts';

describe('FS-07 big changes', () => {
  it('flags a line that moved more than 15% and J$50,000', () => {
    const r = bigChanges([
      { label: 'Fuel', amount: -400_000, compare: -300_000 },
      { label: 'Tolls', amount: -40_000, compare: -10_000 },
      { label: 'Fares', amount: 1_050_000, compare: 1_000_000 },
      { label: 'Insurance', amount: null, compare: -50_000 },
      { label: 'Parts', amount: -90_000, compare: 0 },
    ]);
    expect(r).toEqual([{ label: 'Fuel', amount: 400_000, compare: 300_000, percent: 33 }]);
  });

  it('adds a Big changes note asking for the reason', () => {
    const notes = buildStatementNotes({
      fleetName: 'Test',
      booksStart: '2026-01-01',
      periodLabel: 'December 2026',
      status: { state: 'checked', openWeeks: [] },
      driverCash: { stillHeld: 0, drivers: 0 },
      asAt: '2026-12-31',
      dayLabel: (d) => d,
      cars: [],
      loans: [],
      lines: [{ label: 'Fuel', amount: -400_000, compare: -300_000 }],
      compareTitle: 'November 2026',
    });
    const last = notes[notes.length - 1];
    expect(last.title).toBe('Big changes');
    expect(last.text).toMatch(/November 2026: Fuel up 33%/);
  });
});
