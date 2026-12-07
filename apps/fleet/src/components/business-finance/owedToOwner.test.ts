import { beforeEach, describe, expect, it, vi } from 'vitest';

const getFuelOwedToOwner = vi.fn();
const markFuelOwedToOwnerRepaid = vi.fn();
vi.mock('../../services/api', () => ({
  api: {
    getFuelOwedToOwner: (...a: unknown[]) => getFuelOwedToOwner(...a),
    markFuelOwedToOwnerRepaid: (...a: unknown[]) => markFuelOwedToOwnerRepaid(...a),
  },
}));

import {
  fetchOwedToOwner,
  markOwedToOwnerRepaid,
  owedToOwnerRange,
  pruneSelection,
  repaidMessage,
  selectedOwedTotal,
  type OwedToOwnerRow,
} from './owedToOwner';

const row = (id: string, amount: number): OwedToOwnerRow => ({
  id,
  date: '2026-11-20',
  vehicleId: 'v1',
  plate: 'PK 1234',
  amount,
  location: 'Texaco',
});

const money = (n: number) => `$${n.toFixed(2)}`;

describe('owedToOwner helpers', () => {
  beforeEach(() => {
    getFuelOwedToOwner.mockReset();
    markFuelOwedToOwnerRepaid.mockReset();
  });

  it('range is the last two years up to today', () => {
    expect(owedToOwnerRange(new Date('2026-12-06T15:00:00Z'))).toEqual({
      from: '2024-12-06',
      to: '2026-12-06',
    });
  });

  it('adds up only ticked rows, without float drift', () => {
    const rows = [row('a', 0.1), row('b', 0.2), row('c', 1000)];
    expect(selectedOwedTotal(rows, new Set(['a', 'b']))).toBe(0.3);
    expect(selectedOwedTotal(rows, new Set())).toBe(0);
  });

  it('drops ticks for rows that are gone after refresh', () => {
    const next = pruneSelection([row('a', 1)], new Set(['a', 'gone']));
    expect([...next]).toEqual(['a']);
  });

  it('repaid message covers done and refused', () => {
    expect(repaidMessage({ repaid: ['a'], refused: [], amount: 2000, repaidAt: '' }, money)).toBe(
      '1 fill marked paid back ($2000.00).',
    );
    expect(
      repaidMessage(
        { repaid: ['a', 'b'], refused: [{ id: 'x', reason: 'already_paid_back' }], amount: 5, repaidAt: '' },
        money,
      ),
    ).toBe('2 fills marked paid back ($5.00). 1 could not be changed — refresh and try again.');
    expect(repaidMessage({ repaid: [], refused: [{ id: 'x', reason: 'not_found' }], amount: 0, repaidAt: '' }, money)).toBe(
      'Nothing was marked paid back. 1 could not be changed — refresh and try again.',
    );
  });

  it('fetch always sends both dates; mark sends the ids', async () => {
    getFuelOwedToOwner.mockResolvedValue({ rows: [], total: 0, count: 0, from: '', to: '' });
    markFuelOwedToOwnerRepaid.mockResolvedValue({ repaid: ['a'], refused: [], amount: 1, repaidAt: 'x' });
    await fetchOwedToOwner(new Date('2026-12-06T00:00:00Z'));
    expect(getFuelOwedToOwner).toHaveBeenCalledWith({ from: '2024-12-06', to: '2026-12-06' });
    await markOwedToOwnerRepaid(['a']);
    expect(markFuelOwedToOwnerRepaid).toHaveBeenCalledWith(['a']);
  });
});
