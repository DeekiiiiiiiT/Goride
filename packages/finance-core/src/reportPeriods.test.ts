import { describe, expect, it } from 'vitest';
import {
  comparePeriod,
  monthsOfYear,
  nextRunAt,
  periodContaining,
  periodFromParams,
  periodTitle,
  rangeLabel,
  scheduleCovers,
  shiftPeriod,
  trendPeriods,
  weekStartsIn,
} from './reportPeriods.ts';

const TODAY = '2026-12-10'; // Thu

describe('report periods', () => {
  it('builds a month, a Monday week, a quarter and a year', () => {
    expect(periodContaining('month', '2026-11-15', TODAY)).toEqual({ kind: 'month', from: '2026-11-01', to: '2026-11-30', fullTo: '2026-11-30' });
    expect(periodContaining('week', '2026-11-29', TODAY)).toMatchObject({ from: '2026-11-23', to: '2026-11-29' });
    expect(periodContaining('quarter', '2026-11-15', TODAY)).toMatchObject({ from: '2026-10-01', to: '2026-12-10', fullTo: '2026-12-31' });
    expect(periodContaining('year', '2026-03-01', TODAY)).toMatchObject({ from: '2026-01-01', to: '2026-12-10' });
  });

  it('cuts a running period at today and compares with the same days before', () => {
    const dec = periodContaining('month', TODAY, TODAY);
    expect(dec.to).toBe('2026-12-10');
    expect(comparePeriod(dec, TODAY)).toMatchObject({ from: '2026-11-01', to: '2026-11-10' });
    const nov = periodContaining('month', '2026-11-01', TODAY);
    expect(comparePeriod(nov, TODAY)).toMatchObject({ from: '2026-10-01', to: '2026-10-31' });
  });

  it('steps months across a year end and keeps custom ranges the same length', () => {
    const jan = periodContaining('month', '2027-01-05', '2027-02-01');
    expect(shiftPeriod(jan, -1, '2027-02-01')).toMatchObject({ from: '2026-12-01', to: '2026-12-31' });
    const custom = periodFromParams('custom', '2026-11-10', '2026-11-19', TODAY);
    expect(shiftPeriod(custom, -1, TODAY)).toMatchObject({ from: '2026-10-31', to: '2026-11-09' });
  });

  it('gives 6 trend periods oldest first', () => {
    const nov = periodContaining('month', '2026-11-01', TODAY);
    expect(trendPeriods(nov, 6, TODAY).map((p) => p.from)).toEqual([
      '2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01',
    ]);
  });

  it('lists the Mondays of weeks that start inside a month', () => {
    expect(weekStartsIn('2026-11-01', '2026-11-30')).toEqual(['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);
  });

  it('writes plain-word titles and ranges', () => {
    expect(periodTitle(periodContaining('month', '2026-11-01', TODAY))).toBe('November 2026');
    expect(periodTitle(periodContaining('year', TODAY, TODAY))).toBe('2026 so far');
    expect(periodTitle(periodContaining('week', '2026-11-25', TODAY))).toBe('Week of Mon 23 Nov');
    expect(rangeLabel('2026-11-01', '2026-11-30')).toBe('Sun 1 Nov – Mon 30 Nov 2026');
  });

  it('lists the months of the year up to today', () => {
    expect(monthsOfYear('2026', TODAY)).toHaveLength(12);
    expect(monthsOfYear('2026', TODAY)[11]).toMatchObject({ from: '2026-12-01', to: '2026-12-10' });
  });
});

describe('scheduled email times (Jamaica, UTC-5)', () => {
  it('monthly on the 1st at 7:00 AM', () => {
    const t = { frequency: 'monthly' as const, sendDay: 1, sendDate: null, sendTime: '07:00', covers: 'previous' as const };
    expect(nextRunAt(t, '2026-12-10T16:00:00.000Z')).toBe('2027-01-01T12:00:00.000Z');
  });

  it('weekly on Monday, later the same day is next week', () => {
    const t = { frequency: 'weekly' as const, sendDay: 1, sendDate: null, sendTime: '08:00', covers: 'previous' as const };
    expect(nextRunAt(t, '2026-12-10T16:00:00.000Z')).toBe('2026-12-14T13:00:00.000Z');
    expect(nextRunAt(t, '2026-12-14T13:00:00.000Z')).toBe('2026-12-21T13:00:00.000Z');
  });

  it('quarterly only in Jan, Apr, Jul, Oct', () => {
    const t = { frequency: 'quarterly' as const, sendDay: 2, sendDate: null, sendTime: '07:00', covers: 'previous' as const };
    expect(nextRunAt(t, '2026-12-10T16:00:00.000Z')).toBe('2027-01-02T12:00:00.000Z');
  });

  it('once: a past date never runs again', () => {
    const t = { frequency: 'once' as const, sendDay: null, sendDate: '2027-01-08', sendTime: '09:00', covers: 'year_to_date' as const };
    expect(nextRunAt(t, '2026-12-10T16:00:00.000Z')).toBe('2027-01-08T14:00:00.000Z');
    expect(nextRunAt(t, '2027-01-08T14:00:00.000Z')).toBeNull();
  });

  it('covers the period before the send day', () => {
    const monthly = { frequency: 'monthly' as const, sendDay: 1, sendDate: null, sendTime: '07:00', covers: 'previous' as const };
    expect(scheduleCovers(monthly, '2027-01-01T12:00:00.000Z')).toMatchObject({ from: '2026-12-01', to: '2026-12-31' });
    const weekly = { ...monthly, frequency: 'weekly' as const };
    expect(scheduleCovers(weekly, '2026-12-14T13:00:00.000Z')).toMatchObject({ from: '2026-12-07', to: '2026-12-13' });
    const ytd = { ...monthly, frequency: 'once' as const, covers: 'year_to_date' as const };
    expect(scheduleCovers(ytd, '2027-01-08T14:00:00.000Z')).toMatchObject({ from: '2027-01-01', to: '2027-01-07' });
  });
});
