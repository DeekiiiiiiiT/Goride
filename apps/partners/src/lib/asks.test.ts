import { describe, expect, it } from 'vitest';
import { askForm, askProblems, groupAsks } from './asks';
import type { Ask } from './types';

const ask = (state: Ask['state'], name = 'Pads'): Ask => ({ itemId: name + state, shopId: 's', name, maker: 'Akebono', partNumber: 'AN-733WK', car: null, at: '2026-12-22T10:00:00Z', state, reason: null, part: null });
describe('asking Roam', () => {
  it('ready to link comes first, empty groups are left out', () => {
    expect(groupAsks([ask('no'), ask('added'), ask('added', 'Belt')]).map((g) => [g.name, g.asks.length])).toEqual([['Ready to link', 2], ["Can't be added", 1]]);
    expect(groupAsks([])).toEqual([]);
  });
  it('fills in what the part already says, or what was asked before', () => {
    expect(askForm({ name: 'Oil filter', brand: null, partNumber: '150-2009' })).toEqual({ name: 'Oil filter', maker: '', partNumber: '150-2009', car: '' });
    expect(askForm({ name: 'Oil filter', brand: 'X', partNumber: '1', ask: { ...ask('no'), car: 'Axio' } })).toEqual({ name: 'Pads', maker: 'Akebono', partNumber: 'AN-733WK', car: 'Axio' });
  });
  it('asks for the part, the maker and a real number', () => {
    expect(Object.keys(askProblems({ name: ' ', maker: '', partNumber: 'none', car: '' }))).toEqual(['name', 'maker', 'partNumber']);
    expect(askProblems({ name: 'Belt', maker: 'Bando', partNumber: '4-', car: '' })).toHaveProperty('partNumber');
    expect(askProblems({ name: 'Belt', maker: 'Bando', partNumber: '4PK890', car: '' })).toEqual({});
  });
});
