import { describe, expect, it, vi } from 'vitest';

vi.mock('../lib/driverRoamTagService', () => ({}));
vi.mock('../services/api', () => ({ api: {} }));
vi.mock('../services/ridesDriverEdge', () => ({}));
vi.mock('./useSavedBlock', () => ({ DAYS: 86_400_000, useSavedBlock: vi.fn(), useSavedBlockOrg: vi.fn() }));

import { taxTotals } from './useSavedProfileBits';

describe('Tax Center totals (L5, G2-15)', () => {
  it('adds up this year\'s expenses by category and ignores income and other years', () => {
    const txs = [
      { type: 'expense', category: 'Fuel', amount: -5000, date: '2026-03-01' },
      { type: 'expense', category: 'Toll', amount: -300, date: '2026-04-01' },
      { type: 'expense', category: 'Repair', amount: -2000, date: '2026-05-01' },
      { type: 'expense', category: 'Phone', amount: -100, date: '2026-05-02' },
      { type: 'income', category: 'Trip', amount: 9000, date: '2026-05-03' },
      { type: 'expense', category: 'Fuel', amount: -999, date: '2025-12-31' },
    ];
    expect(taxTotals(txs as never, 2026)).toEqual({ fuel: 5000, tolls: 300, maintenance: 2000, other: 100 });
  });
});
