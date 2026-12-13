import { describe, expect, it } from 'vitest';
import { answerRow, asMyPaper, paidProblem, paybackLine, readPaidAmount, sentSummary, statusRow } from './servicePapersModel';

describe('Scan service papers (driver)', () => {
  it('who paid: an amount only when the driver paid', () => {
    expect(paidProblem('fleet', '')).toBeNull();
    expect(paidProblem('unsure', '')).toBeNull();
    expect(paidProblem('part', '')).toBe('Type how much you paid.');
    expect(paidProblem('all', '0')).toBe('Type how much you paid.');
    expect(paidProblem('part', '5,000.00')).toBeNull();
    expect(readPaidAmount('J$ 5,000.50')).toBe(5000.5);
  });

  it('words on the scan, sent and card screens', () => {
    expect(answerRow('part', 5000)).toBe('I paid part of it · J$5,000.00');
    expect(answerRow('fleet', null)).toBe('The fleet paid the shop');
    expect(sentSummary(3, 'part')).toBe('3 pages · I paid part of it');
    expect(sentSummary(1, 'fleet')).toBe('1 page · The fleet paid the shop');
    expect(statusRow({ sentAt: '2026-12-03T15:00:00Z', chip: 'checking' })).toBe('Sent 3 Dec · Fleet is checking');
  });

  it('the pay-back line shows only once logged', () => {
    const base = asMyPaper({ id: 'p', chip: 'logged', answer: 'part', paidAmount: 5000, paybackAmount: 5000 });
    expect(paybackLine(base)).toBe('You paid J$5,000 — it goes into your settlement.');
    expect(paybackLine({ ...base, chip: 'checking' })).toBeNull();
    expect(paybackLine({ ...base, answer: 'fleet', paidAmount: null, paybackAmount: null })).toBeNull();
  });

  it('reads the server row safely', () => {
    const p = asMyPaper({ id: 'p', chip: 'weird', answer: 'x', pages: '2', jobs: ['Oil change'], total: '8000' });
    expect(p.chip).toBe('sent');
    expect(p.answer).toBe('fleet');
    expect(p.pages).toBe(2);
    expect(p.jobs).toEqual(['Oil change']);
    expect(p.total).toBe(8000);
  });
});
