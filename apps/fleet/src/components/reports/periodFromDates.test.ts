import { describe, expect, it } from 'vitest';
import { listDates, periodFromDates } from './periodFromDates';

describe('Transaction Logs dates ↔ Reports period', () => {
  const today = '2026-12-14';
  it('this whole week (Mon–Sun) is Week, and still lists to Sunday', () => {
    const p = periodFromDates('2026-12-14', '2026-12-20', today);
    expect(p.kind).toBe('week');
    expect(listDates(p)).toEqual({ from: '2026-12-14', to: '2026-12-20' });
  });
  it('a whole month is Month', () => {
    expect(periodFromDates('2026-11-01', '2026-11-30', today).kind).toBe('month');
  });
  it('odd dates stay Custom, as picked', () => {
    const p = periodFromDates('2026-11-03', '2026-11-19', today);
    expect(p.kind).toBe('custom');
    expect(listDates(p)).toEqual({ from: '2026-11-03', to: '2026-11-19' });
  });
});
