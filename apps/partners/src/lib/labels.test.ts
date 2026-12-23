import { describe, expect, it } from 'vitest';
import { code128, symbols } from './code128';
import { addRows, markOf, pagesFor, pagesOf, prints, spot, type LabelRow } from './labels';

const row = (o: Partial<LabelRow> = {}): LabelRow => ({ itemId: 'a', name: 'A', brand: null, partNumber: null, price: 1, onHand: 1, code: 'P-1', n: 1, ...o });
describe('Code 128', () => {
  it('knows the check digit', () => { expect(symbols('PJJ123C')).toEqual([104, 48, 42, 42, 17, 18, 19, 35, 55]); }); // 54 with start A, one more with start B
  it('takes digits two at a time', () => {
    expect(symbols('123456')!.slice(0, 4)).toEqual([105, 12, 34, 56]);
    expect(symbols('4006381333931')!.slice(0, 9)).toEqual([104, 20, 99, 0, 63, 81, 33, 39, 31]);
    expect(symbols('P-204118')!.slice(0, 7)).toEqual([104, 48, 13, 99, 20, 41, 18]);
  });
  it('turns back to letters after digits', () => { expect(symbols('1234AB')!.slice(0, 6)).toEqual([105, 12, 34, 100, 33, 34]); });
  it('every symbol is 11 wide, the end 13', () => { for (const t of ['A', '1', '12', '123', '1234', 'a~ !', 'AB12345C']) { const s = symbols(t)!; const c = code128(t)!; expect(c.width).toBe(s.length * 11 + 13); expect(c.bars.length).toBe(s.length * 3 + 4); } });
  it('has no bars for an accent or an empty code', () => { expect(code128('Café')).toBeNull(); expect(code128('')).toBeNull(); });
});
describe('labels', () => {
  it('bars when they fit, else a square', () => {
    for (const size of ['sheet', 'roll'] as const) for (const c of ['P-204118', '4006381333931', '012345678905']) { const m = markOf(c, size); expect(m.is).toBe('bars'); if (m.is === 'bars') { expect(m.unit).toBeGreaterThanOrEqual(size === 'roll' ? 0.25 : 0.19); expect((m.bars.width + 20) * m.unit).toBeLessThanOrEqual((size === 'roll' ? 50.8 : 66.675) - 4 + 1e-9); } }
    expect(markOf('BRAKEPADFRONT-1234X', 'sheet').is).toBe('bars'); expect(markOf('BRAKEPADFRONT-1234X', 'roll').is).toBe('square'); expect(markOf('x'.repeat(60), 'sheet').is).toBe('square'); expect(markOf('É1', 'sheet').is).toBe('square');
  });
  it('fills sheets of 30 from the start label', () => {
    expect([1, 30, 31].map((n) => pagesFor(n, 'sheet', 1))).toEqual([1, 1, 2]); expect(pagesFor(24, 'sheet', 7)).toBe(1); expect(pagesFor(25, 'sheet', 7)).toBe(2); expect(pagesFor(0, 'sheet', 7)).toBe(0); expect(pagesFor(5, 'roll', 7)).toBe(5);
    const p = pagesOf([row({ n: 25 })], 'sheet', 7); expect(p.map((x) => x.length)).toEqual([30, 1]); expect(p[0].slice(0, 6)).toEqual(Array(6).fill(null));
    expect(pagesOf([row({ n: 60 })], 'sheet', 1).length).toBe(2); expect(pagesOf([row({ n: 3 })], 'roll', 9).length).toBe(3); expect(pagesOf([row({ n: 500 })], 'sheet', 1, 1).length).toBe(1);
  });
  it('leaves out 0 and a part with no code', () => { const r = [row({ n: 0 }), row({ itemId: 'b', code: null, n: 4 }), row({ itemId: 'c', n: 2 })]; expect(prints(r)).toBe(2); expect(pagesOf(r, 'sheet', 1)[0].length).toBe(2); expect(pagesOf([row({ n: 0 })], 'sheet', 5)).toEqual([]); });
  it('the last label ends inside the paper', () => { const s = spot(29); expect(s.left + 66.675).toBeCloseTo(215.9 - 4.7625, 3); expect(s.top + 25.4).toBeCloseTo(279.4 - 12.7, 3); });
  it('the same part again is one more, from a list it stays', () => { expect(addRows([row({ n: 3 })], [row()], true)[0].n).toBe(4); expect(addRows([row({ n: 3 })], [row()], false)[0].n).toBe(3); });
});
