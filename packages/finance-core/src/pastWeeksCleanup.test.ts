import { describe, expect, it } from 'vitest';
import { AUGUST_FUEL_CORRECTIONS } from './fuelShareCorrection.ts';
import { round2 } from './money.ts';
import {
  fuelCorrectionBuckets,
  legacyChoiceTotals,
  openWeekMove,
  resolvePastWeeksStep,
  legacyKeptHalf,
  splitLegacyWriteOff,
  legacyBalanceSentence,
} from './pastWeeksCleanup.ts';

describe('past weeks cleanup math', () => {
  it('names the driver on a half-week balance', () => {
    expect(legacyBalanceSentence('2025-12-29', -11430.19, 'Keron')).toBe(
      'Week of 2025-12-29: older balance Keron still owes $11430.19.',
    );
    expect(legacyBalanceSentence('2026-01-12', 2538.73, 'Keron')).toBe(
      'Week of 2026-01-12: older balance the company still owes Keron $2538.73.',
    );
    expect(legacyBalanceSentence('2025-12-29', -10, '  ')).toBe(
      'Week of 2025-12-29: older balance the driver still owes $10.00.',
    );
    expect(legacyBalanceSentence('2025-12-29', -10, 'Keron')).not.toMatch(/\bhe\b/i);
  });

  const early = [
    ...Array.from({ length: 24 }, (_, index) => {
      const day = new Date(Date.UTC(2026, 0, 19) + index * 7 * 86400000);
      return { sourceWeek: day.toISOString().slice(0, 10), amount: 5000 };
    }),
    { sourceWeek: '2026-07-27', amount: 27049.42 },
  ];

  const listedAugust = round2(
    Object.entries(AUGUST_FUEL_CORRECTIONS).reduce((sum, [, amount]) => sum + amount, 0),
  );
  const august = [
    ...Object.entries(AUGUST_FUEL_CORRECTIONS).map(([sourceWeek, amount]) => ({ sourceWeek, amount })),
    { sourceWeek: '2026-08-31', amount: round2(-73723.42 - listedAugust) },
  ];

  it('groups the audited fuel correction totals', () => {
    const buckets = fuelCorrectionBuckets([...early, ...august], -12950.60);
    expect(buckets.earlyCount).toBe(25);
    expect(buckets.augustCount).toBe(5);
    expect(buckets.early).toBe(147049.42);
    expect(buckets.august).toBe(-73723.42);
    expect(buckets.oct12).toBe(-12950.60);
    expect(buckets.historyTotal).toBe(73326.00);
    expect(buckets.net).toBe(60375.40);
  });

  it('moves the open week by the kept older weeks plus the correction history', () => {
    expect(openWeekMove(73326.00, -72912.59)).toBe(413.41);
    const mixed = legacyChoiceTotals(
      [{ amount: -100 }, { amount: -50 }],
      ['carry', 'write_off'],
    );
    expect(mixed).toEqual({ keep: -100, writeOff: 50, allKept: false });
    expect(openWeekMove(73326.00, mixed.keep)).toBe(73226.00);
    expect(splitLegacyWriteOff(-14673.26, 5000)).toEqual({ writeOff: 5000, keep: -9673.26 });
    expect(splitLegacyWriteOff(6266.82, 6266.82)).toEqual({ writeOff: 6266.82, keep: 0 });
    expect(legacyKeptHalf(-22860.37)).toBe(-11430.19);
    expect(legacyKeptHalf(5077.46)).toBe(2538.73);
    expect(round2(legacyKeptHalf(-22860.37) + legacyKeptHalf(5077.46))).toBe(-8891.46);
    const partial = legacyChoiceTotals(
      [{ amount: -14673.26 }],
      ['write_off'],
      [5000],
    );
    expect(partial).toEqual({ keep: -9673.26, writeOff: 5000, allKept: false });
  });

  it('keeps the four steps in order', () => {
    expect(resolvePastWeeksStep({
      legacyRemaining: 6,
      closeWeeksOpen: 5,
      correctionsPending: true,
      payoutsPosted: false,
    })).toBe(1);
    expect(resolvePastWeeksStep({
      legacyRemaining: 0,
      closeWeeksOpen: 2,
      correctionsPending: true,
      payoutsPosted: false,
    })).toBe(2);
    expect(resolvePastWeeksStep({
      legacyRemaining: 0,
      closeWeeksOpen: 0,
      correctionsPending: true,
      payoutsPosted: false,
    })).toBe(3);
    expect(resolvePastWeeksStep({
      legacyRemaining: 0,
      closeWeeksOpen: 0,
      correctionsPending: false,
      payoutsPosted: false,
    })).toBe(4);
    expect(resolvePastWeeksStep({
      legacyRemaining: 0,
      closeWeeksOpen: 0,
      correctionsPending: false,
      payoutsPosted: true,
    })).toBe('done');
  });
});
