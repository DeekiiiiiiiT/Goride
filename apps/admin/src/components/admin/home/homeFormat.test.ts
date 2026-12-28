import { describe, expect, it } from 'vitest';
import { changeDetail, changeTitle, datasetLabel, doorRows, lastScored, when } from './homeFormat';

const now = new Date(2026, 11, 27, 15, 0);

describe('when', () => {
  it('says today, yesterday, the day, and the year only when it differs', () => {
    expect(when(new Date(2026, 11, 27, 14, 14).toISOString(), now)).toBe('Today, 2:14 pm');
    expect(when(new Date(2026, 11, 26, 23, 59).toISOString(), now)).toBe('Yesterday, 11:59 pm');
    expect(when(new Date(2026, 11, 25, 9, 20).toISOString(), now)).toBe('Fri 25 Dec, 9:20 am');
    expect(when(new Date(2025, 11, 25, 9, 20).toISOString(), now)).toContain('2025');
  });
  it('never shows a broken date', () => {
    for (const bad of [null, undefined, '', 'nonsense']) expect(when(bad, now)).toBe('Not yet');
  });
});

describe('doorRows', () => {
  it('always gives the four main doors in order, unscored when the server has nothing', () => {
    expect(doorRows([]).map((r) => [r.dataset, r.score])).toEqual([['stations', null], ['tolls', null], ['maps', null], ['vehicles', null]]);
  });
  it('adds other scored datasets, but not tax rates or the old vendor list', () => {
    const rows = doorRows([{ dataset: 'places', score: 69 }, { dataset: 'gct_rates', score: 9 }, { dataset: 'vendors', score: 9 }, { dataset: 'tolls', score: 96 }]);
    expect(rows.map((r) => r.dataset)).toEqual(['stations', 'tolls', 'maps', 'vehicles', 'places']);
    expect(rows[1].score).toBe(96);
  });
});

describe('changes', () => {
  it('uses the reason, then the action, in plain words', () => {
    expect(changeTitle({ id: '1', reason: ' price checked ' })).toBe('Price checked');
    expect(changeTitle({ id: '1', action: 'bulk_update' })).toBe('Bulk update');
    expect(changeTitle({ id: '1' })).toBe('Changed');
  });
  it('names the person, never an account number', () => {
    expect(changeDetail({ id: '1', dataset: 'maps', actor: 'A. Person' })).toBe('Places · A. Person');
    expect(changeDetail({ id: '1', dataset: 'tolls', actor: '9b2f0c1e-aaaa-4bbb-8ccc-1234567890ab' })).toBe('Toll plazas');
  });
  it('labels unknown datasets in plain words', () => expect(datasetLabel('jaa_sites')).toBe('Jaa sites'));
  it('finds the latest score time', () => {
    expect(lastScored([{ score: 1, checked_at: '2026-12-01T00:00:00Z' }, { score: 0, checked_at: '2026-12-09T00:00:00Z' }, { score: null, checked_at: '2026-12-20T00:00:00Z' }])).toBe('2026-12-09T00:00:00Z');
    expect(lastScored([])).toBeNull();
  });
});
