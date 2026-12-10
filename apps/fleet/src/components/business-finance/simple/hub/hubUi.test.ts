import { describe, expect, it } from 'vitest';
import {
  docState,
  evenSplit,
  isFuelOrToll,
  newExpenseCategories,
  nextDueDates,
  PARISHES,
  receiptFileProblem,
  receiptsOf,
  RECEIPT_MAX_BYTES,
  STATUS_PARAM,
  weekBars,
} from './hubUi';

const MB = 1024 * 1024;

describe('receipt upload checks (PNG, JPG or PDF up to 10 MB)', () => {
  it('accepts PNG, JPG and PDF up to 10 MB', () => {
    expect(receiptFileProblem({ name: 'a.png', type: 'image/png', size: 2 * MB })).toBeNull();
    expect(receiptFileProblem({ name: 'a.jpg', type: 'image/jpeg', size: 1 })).toBeNull();
    expect(receiptFileProblem({ name: 'a.pdf', type: 'application/pdf', size: RECEIPT_MAX_BYTES })).toBeNull();
    // Some phones send no type: fall back to the file name.
    expect(receiptFileProblem({ name: 'scan.JPEG', type: '', size: 100 })).toBeNull();
  });

  it('refuses other file types with a plain message', () => {
    expect(receiptFileProblem({ name: 'a.heic', type: 'image/heic', size: 100 })).toMatch(/isn't a PNG, JPG or PDF/);
    expect(receiptFileProblem({ name: 'notes.docx', type: 'application/vnd.openxmlformats', size: 100 })).toMatch(/PNG, JPG or PDF/);
    expect(receiptFileProblem({ name: 'x.gif', type: '', size: 100 })).not.toBeNull();
  });

  it('refuses files over 10 MB and empty files', () => {
    expect(receiptFileProblem({ name: 'big.pdf', type: 'application/pdf', size: RECEIPT_MAX_BYTES + 1 })).toMatch(/bigger than 10 MB/);
    expect(receiptFileProblem({ name: 'zero.png', type: 'image/png', size: 0 })).toMatch(/empty/);
  });
});

describe('New expense categories', () => {
  const items = [
    { value: 'Fuel', label: 'Fuel', isActive: true },
    { value: 'Toll', label: 'Tolls', isActive: true },
    { value: 'Tolls', label: 'Tolls & Parking', isActive: true },
    { value: 'Maintenance', label: 'Maintenance Contract', isActive: true },
    { value: 'Insurance', label: 'Insurance', isActive: true },
    { value: 'Parking', label: 'Parking', isActive: true },
    { value: 'Old', label: 'Old', isActive: false },
  ];

  it('never offers Fuel or Tolls (they come from the Fuel and Toll pages)', () => {
    const values = newExpenseCategories(items).map((c) => c.value);
    expect(values).not.toContain('Fuel');
    expect(values).not.toContain('Toll');
    expect(values).not.toContain('Tolls');
    expect(values).toEqual(['Maintenance', 'Insurance', 'Parking']);
  });

  it('keeps categories that only mention fuel later in the name', () => {
    expect(isFuelOrToll({ value: 'Software', label: 'Software Subscription' })).toBe(false);
    expect(isFuelOrToll({ value: 'fuel', label: '' })).toBe(true);
  });
});

describe('hub helpers', () => {
  it('lists all 14 Jamaican parishes', () => {
    expect(PARISHES).toHaveLength(14);
    expect(PARISHES).toContain('St. Elizabeth');
  });

  it('shows waiting, approved, paid and overdue states', () => {
    const today = '2026-12-10';
    expect(docState({ status: 'submitted' }, today)).toBe('waiting');
    expect(docState({ status: 'posted', dueDate: '2026-12-20' }, today)).toBe('approved');
    expect(docState({ status: 'posted', dueDate: '2026-12-03' }, today)).toBe('overdue');
    expect(docState({ status: 'paid', dueDate: '2026-12-03' }, today)).toBe('paid');
    expect(STATUS_PARAM.waiting).toBe('submitted');
    expect(STATUS_PARAM.overdue).toBe('overdue');
  });

  it('splits a bill so it adds up to the cent', () => {
    const s = evenSplit(9500, ['a', 'b', 'c']);
    expect(s).toEqual({ a: 3166.67, b: 3166.67, c: 3166.66 });
    expect(Object.values(s).reduce((x, y) => x + y, 0)).toBeCloseTo(9500, 2);
  });

  it('adds up spending by Monday week', () => {
    const bars = weekBars(
      [
        { dateYmd: '2026-12-01', amount: 100 },
        { dateYmd: '2026-12-06', amount: 50 },
        { dateYmd: '2026-12-08', amount: 25 },
        { dateYmd: '2027-01-02', amount: 999 },
      ],
      '2026-12-01',
      '2026-12-31',
    );
    expect(bars[0]).toEqual({ weekStart: '2026-11-30', amount: 150 });
    expect(bars[1]).toEqual({ weekStart: '2026-12-07', amount: 25 });
    expect(bars).toHaveLength(5);
  });

  it('finds the next dates of a recurring bill', () => {
    expect(nextDueDates('2027-01-01', 'monthly', 3, '2026-12-10')).toEqual(['2027-01-01', '2027-02-01', '2027-03-01']);
    expect(nextDueDates('2026-01-31', 'monthly', 2, '2026-12-10')).toEqual(['2026-12-31', '2027-01-31']);
    expect(nextDueDates('2026-03-01', 'annually', 1, '2026-12-10')).toEqual(['2027-03-01']);
    expect(nextDueDates('2026-01-01', 'monthly', 3, '2026-12-10', '2027-01-15')).toEqual(['2027-01-01']);
  });

  it('reads uploaded receipts first, then old links', () => {
    const r = receiptsOf({
      receipts: [{ url: 'https://r2/x/brakes.jpg', fileName: 'brakes-receipt.jpg', uploadedAt: '2026-12-04T19:00:00Z' }],
      evidenceUrls: ['https://r2/x/brakes.jpg', 'https://old.example/files/island%20auto.pdf'],
    });
    expect(r).toHaveLength(2);
    expect(r[0].fileName).toBe('brakes-receipt.jpg');
    expect(r[1]).toEqual({ url: 'https://old.example/files/island%20auto.pdf', fileName: 'island auto.pdf' });
  });
});
