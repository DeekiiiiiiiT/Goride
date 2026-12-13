import { describe, expect, it } from 'vitest';
import { BLURRY_FROM, blurEffect, sharpnessOf, toGray } from './photoSharpness';

const W = 480;
const H = 640;

/** A white page with rows of dark "letters" in the top part, the rest blank (like a short bill). */
function page(): Uint8ClampedArray {
  const g = new Uint8ClampedArray(W * H).fill(235);
  for (let line = 0; line < 10; line++) {
    const y0 = 40 + line * 22;
    for (let letter = 0; letter < 40; letter++) {
      const x0 = 30 + letter * 10;
      for (let y = y0; y < y0 + 9; y++) {
        for (let x = x0; x < x0 + 6; x++) {
          // strokes: an outline with a gap, so each letter has edges inside it
          const edge = y === y0 || y === y0 + 8 || x === x0 || (x === x0 + 5 && (letter + line) % 3 !== 0);
          if (edge) g[y * W + x] = 30;
        }
      }
    }
  }
  return g;
}

function boxBlur(src: Uint8ClampedArray, r: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let s = 0;
      let n = 0;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const yy = y + dy;
          const xx = x + dx;
          if (yy < 0 || yy >= H || xx < 0 || xx >= W) continue;
          s += src[yy * W + xx];
          n++;
        }
      }
      out[y * W + x] = s / n;
    }
  }
  return out;
}

describe('photo blur check', () => {
  it('a sharp page passes; the same page out of focus is blurry', () => {
    const sharp = blurEffect(page(), W, H)!;
    expect(sharp).toBeLessThan(BLURRY_FROM);
    expect(sharpnessOf(sharp)).toBe('sharp');
    // slightly soft still passes; clearly out of focus warns
    expect(sharpnessOf(blurEffect(boxBlur(page(), 1), W, H))).toBe('sharp');
    expect(sharpnessOf(blurEffect(boxBlur(page(), 3), W, H))).toBe('blurry');
  });

  it('dark or faint ink is judged the same way', () => {
    const faint = page().map((v) => (v === 30 ? 170 : v)) as Uint8ClampedArray;
    expect(sharpnessOf(blurEffect(faint, W, H))).toBe('sharp');
    expect(sharpnessOf(blurEffect(boxBlur(faint, 3), W, H))).toBe('blurry');
  });

  it('a plain or tiny picture is "can\'t tell", never a warning', () => {
    expect(blurEffect(new Uint8ClampedArray(W * H).fill(200), W, H)).toBeNull();
    expect(blurEffect(new Uint8ClampedArray(4), 2, 2)).toBeNull();
    expect(sharpnessOf(null)).toBe('unknown');
    expect(sharpnessOf(Number.NaN)).toBe('unknown');
  });

  it('turns colour pixels grey', () => {
    expect(Array.from(toGray([255, 255, 255, 255, 0, 0, 0, 255], 2))).toEqual([255, 0]);
  });
});
