import { describe, expect, it } from 'vitest';
import { weekEndNote, type TtagWeekEndBalance } from './useTtagWeekEndBalance';

const W = '2026-12-21';
const monday: TtagWeekEndBalance = { balanceMinor: 243900, readAt: '2026-12-29T03:52:00Z', complete: false, missingFrom: '2026-12-28', weekEndMinor: 243900 };

describe('T-Tag balance beside the week', () => {
  it('a Monday-night balance is never put forward as Sunday’s', () => {
    const n = weekEndNote(monday, W, 416900, '2026-12-29')!;
    expect(n.tone).toBe('info');
    expect(n.pullHelps).toBe(true);
    expect(n.text).toBe('T-Tag showed J$2,439 (Mon 28 Dec, 10:52 PM). Tolls after Sun 27 Dec are already taken off that. Pull again to compare the two.');
  });
  it('never says it matches before the later days are in, even when the numbers agree', () => {
    expect(weekEndNote(monday, W, 243900, '2026-12-29')!.tone).toBe('info');
  });
  it('says tomorrow while the missing day is still today', () => {
    const n = weekEndNote(monday, W, 416900, '2026-12-28')!;
    expect(n.pullHelps).toBe(false);
    expect(n.text).toContain('Pull again tomorrow');
  });
  it('matches once Monday is in', () => {
    const n = weekEndNote({ ...monday, complete: true, missingFrom: null, weekEndMinor: 416900 }, W, 416900, '2026-12-29')!;
    expect(n).toEqual({ tone: 'match', text: 'T-Tag matches: J$4,169 at the end of Sun 27 Dec', pullHelps: false });
  });
  it('says how far off it is, either way', () => {
    const b = { ...monday, complete: true, missingFrom: null, weekEndMinor: 321900 };
    expect(weekEndNote(b, W, 416900, '2026-12-29')!.text).toBe("T-Tag had J$3,219 at the end of Sun 27 Dec. That's J$950 less than Roam worked out.");
    expect(weekEndNote(b, W, 300000, '2026-12-29')!.text).toContain('J$219 more');
  });
  it('first week has nothing to compare with; no reading says nothing', () => {
    expect(weekEndNote({ ...monday, complete: true, missingFrom: null, weekEndMinor: 0 }, W, null, '2026-12-29')!.text).toBe('T-Tag had J$0 at the end of Sun 27 Dec');
    expect(weekEndNote(null, W, 416900, '2026-12-29')).toBeNull();
  });
});
