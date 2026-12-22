import { describe, expect, it } from 'vitest';
import { cleanCode, makeSightings, nearestFirst, spellings } from './scan';

const at = (text: string, x: number, y: number) => ({ text, position: { topLeft: { x: x - 5, y: y - 5 }, topRight: { x: x + 5, y: y - 5 }, bottomLeft: { x: x - 5, y: y + 5 }, bottomRight: { x: x + 5, y: y + 5 } } });
describe('scan', () => {
  it('tries a UPC both ways, as scanned first', () => {
    expect(spellings('0012345678905')).toEqual(['0012345678905', '012345678905']);
    expect(spellings('012345678905')).toEqual(['012345678905', '0012345678905']);
    expect(spellings('4900000009991')).toEqual(['4900000009991']); expect(spellings('PAD-1')).toEqual(['PAD-1']); expect(spellings('00123456')).toEqual(['00123456']);
  });
  it('also tries the 8 digits a small pack prints', () => {
    const short = (long: string) => spellings(long)[2];
    // One for each way a short code is made.
    expect(short('0012345000065')).toBe('01234565'); expect(short('012345000065')).toBe('01234565');
    expect(short('012000003455')).toBe('01234505'); expect(short('012200003455')).toBe('01234525'); expect(short('012300000451')).toBe('01234531'); expect(short('012340000053')).toBe('01234543');
    expect(short('036000291452')).toBeUndefined(); expect(short('212345000069')).toBeUndefined();
  });
  it('counts one look once, and again after 2 seconds away', () => {
    const s = makeSightings();
    expect(s.isNew('a', 0)).toBe(true); for (let t = 100; t <= 5000; t += 100) expect(s.isNew('a', t)).toBe(false);
    expect(s.isNew('b', 5100)).toBe(true); expect(s.isNew('a', 5200)).toBe(false); // another part in between is not "away"
    expect(s.isNew('a', 7201)).toBe(true);
    s.touch('a', 9000); expect(s.isNew('a', 10900)).toBe(false); s.touch('a', 13000); expect(s.isNew('a', 13100)).toBe(true); s.touch('c', 9000); expect(s.isNew('c', 9001)).toBe(true);
  });
  it('puts the code nearest the middle first and drops hidden characters', () => {
    expect(nearestFirst([at('far', 10, 10), at('near', 52, 48), at('edge', 95, 50)], 100, 100)).toEqual(['near', 'edge', 'far']);
    expect(nearestFirst([at(' ', 50, 50)], 100, 100)).toEqual([]); expect(cleanCode('\u001d0112\u0000 ')).toBe('0112');
  });
});
