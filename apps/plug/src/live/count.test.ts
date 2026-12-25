import { describe, expect, it, vi } from 'vitest';
vi.mock('../api', () => ({ publicPost: vi.fn(), publicGet: vi.fn() }));
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
const { setPack } = await import('../app/store');
const { JM } = await import('../app/testPack');
setPack(JM);
const { weekOf } = await import('./count');

describe('the week a visit belongs to', () => {
  it('starts on Monday in Jamaica, not in London', () => {
    expect(weekOf(Date.parse('2026-12-28T04:59:00Z'))).toBe('2026-12-21'); // Sunday 11:59 pm
    expect(weekOf(Date.parse('2026-12-28T05:01:00Z'))).toBe('2026-12-28'); // Monday 12:01 am
    expect(weekOf(Date.parse('2027-01-03T20:00:00Z'))).toBe('2026-12-28');
  });
});
