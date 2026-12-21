import { describe, expect, it } from 'vitest';
import {
  activityCsv, customRangeProblem, filterTx, groupByDay, jmdMinor, linkRebates, mergeActivity, rangeDates, rangeLabel,
  whoPaysChip, whoPaysCounts, type TagActivity,
} from './tagActivityModel';

const toll = (id: string, at: string, amount: number, whoPays = 'open', extra: Record<string, unknown> = {}) => ({
  id, occurredAt: at, amountMinor: amount, plazaName: 'Portmore West', lane: 'R10', driverName: 'Kenny Rattray', whoPays, ...extra,
});

const sample: TagActivity = {
  tagKey: '212100286450',
  from: '2026-12-14',
  to: '2026-12-20',
  totals: { tollsMinor: 117000, tollsCount: 3, rebatesMinor: 42900, rebatesCount: 2, topupsMinor: 500000, topupsCount: 1 },
  tolls: [
    toll('t1', '2026-12-18T18:30:00Z', 39000, 'driver'),
    toll('t2', '2026-12-16T00:47:00Z', 39000, 'platform', { platform: 'uber' }),
    toll('t3', '2026-12-14T11:28:00Z', 39000),
  ],
  rebates: [
    { id: 'r1', rebatedAt: '2026-12-18T18:45:00Z', amountMinor: 3900, plazaName: 'Portmore West' },
    { id: 'r2', rebatedAt: '2026-12-16T01:45:00Z', amountMinor: 39000, plazaName: 'Portmore West' },
  ],
  topups: [{ id: 'u1', toppedUpOn: '2026-12-14', amountMinor: 500000, reference: 'B6A0FC79F7' }],
};

describe('tag money model', () => {
  it('works out the week, last week and this month in Jamaica time', () => {
    const now = new Date('2026-12-21T03:00:00Z'); // Sun 20 Dec, 10 PM in Jamaica
    expect(rangeDates('this_week', now)).toEqual({ from: '2026-12-14', to: '2026-12-20' });
    expect(rangeDates('last_week', now)).toEqual({ from: '2026-12-07', to: '2026-12-13' });
    expect(rangeDates('this_month', now)).toEqual({ from: '2026-12-01', to: '2026-12-20' });
    expect(rangeDates('custom', now, { from: '2026-11-01', to: '2026-11-30' })).toEqual({ from: '2026-11-01', to: '2026-11-30' });
  });

  it('refuses bad picked dates', () => {
    const now = new Date('2026-12-21T15:00:00Z');
    expect(customRangeProblem('2026-12-10', '2026-12-01', now)).toMatch(/before/);
    expect(customRangeProblem('2026-01-01', '2026-12-01', now)).toMatch(/93/);
    expect(customRangeProblem('2027-01-01', '2027-01-02', now)).toMatch(/future/);
    expect(customRangeProblem('', '2026-12-01', now)).toMatch(/both/);
    expect(customRangeProblem('2026-12-01', '2026-12-21', now)).toBeNull();
  });

  it('labels a range the way the drawing does', () => {
    expect(rangeLabel('2025-12-15', '2025-12-21')).toBe('Mon 15 – Sun 21 Dec 2025');
    expect(rangeLabel('2026-11-30', '2026-12-06')).toBe('Mon 30 Nov – Sun 6 Dec 2026');
    expect(rangeLabel('2026-12-21', '2026-12-21')).toBe('Mon 21 Dec 2026');
  });

  it('writes money with a sign and no cents when whole', () => {
    expect(jmdMinor(229000, '-')).toBe('−J$2,290');
    expect(jmdMinor(3900, '+')).toBe('+J$39');
    expect(jmdMinor(182250)).toBe('J$1,822.50');
    expect(jmdMinor(0)).toBe('J$0');
  });

  it('pairs each rebate with the toll just before it', () => {
    const link = linkRebates(sample.tolls, sample.rebates);
    expect(link.get('r1')).toBe('t1');
    expect(link.get('r2')).toBe('t2');
  });

  it('never pairs a rebate with a toll after it or hours earlier', () => {
    const link = linkRebates([toll('a', '2026-12-18T10:00:00Z', 39000), toll('b', '2026-12-18T19:00:00Z', 39000)], [
      { id: 'r', rebatedAt: '2026-12-18T18:45:00Z', amountMinor: 3900 },
    ]);
    expect(link.size).toBe(0);
  });

  it('merges one list, newest day first, top-up at the end of its day', () => {
    const list = mergeActivity(sample);
    expect(list.map((t) => t.id)).toEqual(['r1', 't1', 'r2', 't2', 't3', 'u1']);
    expect(groupByDay(list).map((g) => g.day)).toEqual(['2026-12-18', '2026-12-15', '2026-12-14']);
    const t2 = list.find((t) => t.id === 't2');
    expect(t2?.kind === 'toll' && t2.rebate?.id).toBe('r2');
  });

  it('filters by kind, who pays and search', () => {
    const list = mergeActivity(sample);
    expect(filterTx(list, 'rebate', [], '').length).toBe(2);
    expect(filterTx(list, 'topup', [], '').length).toBe(1);
    expect(filterTx(list, 'all', ['driver'], '').map((t) => t.id)).toEqual(['t1']);
    expect(filterTx(list, 'all', ['open'], '').map((t) => t.id)).toEqual(['t3']);
    expect(filterTx(list, 'all', [], 'kenny').length).toBe(3);
    expect(filterTx(list, 'all', [], 'nowhere').length).toBe(0);
    expect(whoPaysCounts(list)).toEqual({ driver: 1, fleet: 0, platform: 1, open: 1, split: 0 });
  });

  it('names who pays in plain words', () => {
    expect(whoPaysChip(sample.tolls[1]).label).toBe('Uber pays back');
    expect(whoPaysChip(sample.tolls[0]).label).toBe('Driver pays');
    expect(whoPaysChip(sample.tolls[2]).label).toBe('Not checked yet');
  });

  it('exports tolls as money out and rebates and top-ups as money in', () => {
    const csv = activityCsv(mergeActivity(sample), '212100286450').split('\n');
    expect(csv[0]).toContain('"Amount (J$)"');
    expect(csv.find((l) => l.includes('"Toll"') && l.includes('Driver pays'))).toContain('"-390.00"');
    expect(csv.find((l) => l.includes('"Top-up"'))).toContain('"5000.00"');
    expect(csv.length).toBe(7);
  });
});
