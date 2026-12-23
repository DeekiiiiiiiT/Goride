import { describe, expect, it } from 'vitest';
import { fit, middle, pack, withoutNotes } from './photoFile';
import { photoUrl } from './photoUrl';

const part = (kind: number, words: string) => { const b = [...words].map((c) => c.charCodeAt(0)); return [0xff, kind, 0, b.length + 2, ...b]; };
describe('photos', () => {
  it('fits the longest side and is never made bigger', () => {
    expect([fit(4032, 3024), fit(3024, 4032), fit(800, 600), fit(1600, 1600), fit(20000, 3)]).toEqual([{ width: 1600, height: 1200 }, { width: 1200, height: 1600 }, { width: 800, height: 600 }, { width: 1600, height: 1600 }, { width: 1600, height: 1 }]);
  });
  it('the middle square for lists', () => {
    expect([middle(4000, 3000), middle(100, 201)]).toEqual([{ x: 500, y: 0, side: 3000, to: 320 }, { x: 0, y: 50, side: 100, to: 100 }]);
  });
  it('drops notes from a JPG and keeps the picture and its colours', () => {
    const plain = [0xff, 0xd8, ...part(0xe0, 'JFIF'), ...part(0xe2, 'ICC_PROFILE\0ab'), ...part(0xdb, 'qq'), 0xff, 0xda, 0, 2, 9, 0xff, 0xe1, 9, 0xff, 0xd9];
    const noted = [0xff, 0xd8, ...part(0xe0, 'JFIF'), ...part(0xe1, 'Exif GPS'), ...part(0xe2, 'ICC_PROFILE\0ab'), ...part(0xe2, 'MPF second one'), ...part(0xed, 'x'), ...part(0xfe, 'Kingston'), ...part(0xdb, 'qq'), 0xff, 0xda, 0, 2, 9, 0xff, 0xe1, 9, 0xff, 0xd9];
    expect([...withoutNotes(new Uint8Array(noted))]).toEqual(plain); expect([...withoutNotes(new Uint8Array(plain))]).toEqual(plain);
    const webp = new Uint8Array([82, 73, 70, 70]); expect(withoutNotes(webp)).toBe(webp);
  });
  it('both sizes in one, and the address', () => {
    expect([...pack(new Uint8Array([1, 2, 3]), new Uint8Array([4]))]).toEqual([0, 0, 0, 3, 1, 2, 3, 4]);
    expect(photoUrl('partner-parts/a b/c.webp')).toMatch(/^https?:\/\/.+\/partner-parts\/a%20b\/c\.webp$/);
  });
});
