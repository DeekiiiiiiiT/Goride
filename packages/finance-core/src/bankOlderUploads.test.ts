import { describe, expect, it } from 'vitest';
import { olderUploadsToShow, type OlderUploadRow } from './bankOlderUploads.ts';

const row = (id: string, uploadedAt: string, days: Array<[string, number]>, fileName = `${id}.pdf`): OlderUploadRow => ({
  id,
  fileName,
  uploadedAt,
  payouts: days.map(([dateYmd, amount]) => ({ dateYmd, amount })),
});

describe('olderUploadsToShow', () => {
  it('shows exact copies once (the newest)', () => {
    const out = olderUploadsToShow(
      [row('a', '2026-08-11T10:00:00Z', [['2026-06-02', 100], ['2026-06-09', 200]]), row('b', '2026-09-04T10:00:00Z', [['2026-06-09', 200], ['2026-06-02', 100.0]])],
      [],
    );
    expect(out.map((o) => o.id)).toEqual(['b']);
  });

  it('keeps uploads of the same month that differ', () => {
    const out = olderUploadsToShow(
      [row('m1', '2026-08-11T10:00:00Z', [['2026-03-03', 1]]), row('m2', '2026-08-11T11:00:00Z', [['2026-03-03', 1], ['2026-03-31', 2]])],
      [],
    );
    expect(out).toHaveLength(2);
  });

  it('hides an upload once a statement covers every payout day', () => {
    const out = olderUploadsToShow(
      [row('oct', '2026-12-10T10:00:00Z', [['2026-10-06', 1], ['2026-10-27', 2]]), row('sep', '2026-10-15T10:00:00Z', [['2026-09-01', 1]])],
      [{ from: '2026-10-01', to: '2026-10-31' }],
    );
    expect(out.map((o) => o.id)).toEqual(['sep']);
  });

  it('keeps it when only part of it is covered', () => {
    const out = olderUploadsToShow([row('x', '2026-12-10T10:00:00Z', [['2026-10-30', 1], ['2026-11-02', 2]])], [{ from: '2026-11-01', to: '2026-11-30' }]);
    expect(out).toHaveLength(1);
  });

  it('lists oldest month first with its first and last payout day', () => {
    const out = olderUploadsToShow(
      [row('jan', '2026-08-11T10:00:00Z', [['2026-01-06', 1], ['2026-01-27', 1]]), row('dec', '2026-08-11T09:00:00Z', [['2025-12-16', 1]])],
      [],
    );
    expect(out.map((o) => [o.id, o.firstDay, o.lastDay])).toEqual([['dec', '2025-12-16', '2025-12-16'], ['jan', '2026-01-06', '2026-01-27']]);
  });
});
