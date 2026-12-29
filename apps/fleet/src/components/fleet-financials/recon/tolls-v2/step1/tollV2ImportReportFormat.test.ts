import { describe, expect, it } from 'vitest';
import { closedWeekNote, closedWeekRows, countProblems, importRowStatusLabel, resultLineForKind, tollFilesSummary, ttagPullLine, ttagPullProblems } from './tollV2ImportReportFormat';
import type { TollV2ImportReport } from './tollV2ImportTypes';

const rep = (r: Partial<TollV2ImportReport>): TollV2ImportReport => r as TollV2ImportReport;

describe('normal read outcomes are not problems', () => {
  it('duplicate / after_seal / corrected / correction_pending need no fix; a copy is not counted twice', () => {
    const r = rep({
      rows: 5,
      counts: { new: 1 },
      report: [
        { row: 1, status: 'new', amount_minor: 10000 },
        { row: 2, status: 'duplicate', amount_minor: 10000 },
        { row: 3, status: 'after_seal', amount_minor: 20000 },
        { row: 4, status: 'corrected', amount_minor: 30000 },
        { row: 5, status: 'correction_pending', amount_minor: 40000 },
      ],
    });
    expect(countProblems(r)).toBe(0);
    for (const row of r.report ?? []) expect(importRowStatusLabel(row)).not.toMatch(/^Problem:/);
    expect(resultLineForKind('tag_statement', r)).toBe('1 tolls read · J$100.00 · 0 problems');
  });
});

describe('a top-up from a closed week', () => {
  const row = { row: 8, status: 'refused_sealed_week', week_key: '2026-10-19', amount_minor: 500000, ref: 'X' };
  const r = rep({ rows: 2, counts: { unchanged: 1, refused_sealed_week: 1 }, report: [{ row: 1, status: 'unchanged', amount_minor: 300000 }, row] });

  it('says plainly why it was left out, and is not a row to fix', () => {
    expect(countProblems(r)).toBe(0);
    expect(closedWeekRows(r)).toEqual([row]);
    expect(closedWeekNote(row)).toBe('J$5,000.00 top-up not added: the week of 19 Oct is already closed.');
    expect(importRowStatusLabel(row)).toBe('Not added: the week of 19 Oct is already closed');
    expect(closedWeekNote({ status: 'refused_sealed_week' })).toBe('1 top-up not added: its week is already closed.');
  });

  it('is left out of the amount read', () => {
    expect(resultLineForKind('topups', r)).toBe('1 top-up read · J$3,000.00');
  });
});

describe('resultLineForKind', () => {
  it('sums the used tag rows, not the rejected ones', () => {
    const line = resultLineForKind('tag_statement', rep({
      rows: 3,
      counts: { new: 2, rejected: 1 },
      report: [
        { row: 1, status: 'new', amount_minor: 37000 },
        { row: 2, status: 'new', amount_minor: 27500 },
        { row: 3, status: 'rejected', reason: 'bad row', amount_minor: 99900 },
      ],
    }));
    expect(line).toBe('2 tolls read · J$645.00 · 1 problems');
  });

  it('leaves the amount out for a report saved without amounts', () => {
    const line = resultLineForKind('tag_statement', rep({
      rows: 2, counts: { new: 2 }, report: [{ row: 1, status: 'new' }, { row: 2, status: 'new' }],
    }));
    expect(line).toBe('2 tolls read · 0 problems');
    expect(line).not.toContain('J$0.00');
  });

  it('one top-up reads in the singular', () => {
    const line = resultLineForKind('topups', rep({
      rows: 1, counts: { new: 1 }, report: [{ row: 1, status: 'new', amount_minor: 500000 }],
    }));
    expect(line).toBe('1 top-up read · J$5,000.00');
  });

  it('Uber: trips read and only paid-back trips as paybacks', () => {
    const line = resultLineForKind('uber', rep({
      rows: 3,
      counts: { new: 2, trip_only: 1 },
      report: [
        { row: 1, status: 'trip_only', amount_minor: 0 },
        { row: 2, status: 'new', amount_minor: 37000 },
        { row: 3, status: 'new', amount_minor: 27500 },
      ],
    }));
    expect(line).toBe('3 trips read · 2 toll paybacks · J$645.00');
  });
});

describe('ttagPullLine', () => {
  it('shows the week totals only for a pulled week', () => {
    expect(ttagPullLine('toll_usage', { fromTtagPull: true, rowCount: 15, amountMinor: 597000 })).toBe('15 tolls · J$5,970.00');
    expect(ttagPullLine('toll_topup', { fromTtagPull: true, rowCount: 1, amountMinor: 500000 })).toBe('1 top-up · J$5,000.00');
    expect(ttagPullLine('toll_topup', { fromTtagPull: true, rowCount: 0, amountMinor: 0 })).toBe('No top-ups this week');
    expect(ttagPullLine('toll_usage', { rowCount: 9 })).toBeNull();
    expect(ttagPullLine('toll_usage', null)).toBeNull();
  });
});

describe('ttagPullProblems', () => {
  it('counts tolls the pull could not save, on the card and in the strip', () => {
    const pulled = { fromTtagPull: true, problemCount: 2 };
    expect(ttagPullProblems(pulled)).toBe(2);
    expect(ttagPullProblems({ problemCount: 2 })).toBe(0);
    expect(ttagPullProblems(null)).toBe(0);
    const source = { id: 'toll_usage', status: 'received', requirement: 'required', lastUpload: pulled };
    expect(tollFilesSummary([source], [])).toEqual({ received: 1, total: 1, problems: 2 });
  });
});
