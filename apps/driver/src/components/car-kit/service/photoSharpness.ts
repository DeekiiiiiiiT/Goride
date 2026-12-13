/**
 * Blur check for scanned service papers (plan: "This page looks blurry — retake it?").
 * Runs on the phone right after a photo is taken. It only warns; it never blocks sending.
 *
 * Measure (Crété-Roffet "blur effect", 2007): blur the photo a little more and see how much the
 * edges change. A sharp photo loses a lot of edge; an already-blurry one barely changes.
 * 0 = sharp, 1 = very blurry. It doesn't depend on how dark the ink is, and blank paper adds
 * almost nothing either way, so a short bill on a big page is judged on its writing.
 */

export const SAMPLE_WIDTH = 1000;
/** Length of the extra blur (pixels at SAMPLE_WIDTH). */
const BLUR_LEN = 9;
/**
 * At or above this the writing is soft enough that numbers are likely to be misread.
 * Checked on rendered bills (camera noise + JPEG, scored at SAMPLE_WIDTH): sharp 0.12–0.16;
 * small print just readable 0.31; out of focus 0.40–0.77.
 */
export const BLURRY_FROM = 0.3;
/** Less edge than this in the whole picture: nothing to judge (a plain wall, a black photo). */
const MIN_EDGE_PER_PIXEL = 0.05;

export type Sharpness = 'sharp' | 'blurry' | 'unknown';

/** Blur effect of a grey picture (one byte per pixel, row by row): 0 sharp … 1 blurry; null = can't tell. */
export function blurEffect(gray: ArrayLike<number>, width: number, height: number): number | null {
  if (width < BLUR_LEN + 2 || height < BLUR_LEN + 2 || gray.length < width * height) return null;
  const half = BLUR_LEN >> 1;
  let worst = 0;
  let edge = 0;
  for (const vertical of [true, false]) {
    const step = vertical ? width : 1;
    const along = vertical ? height : width;
    const across = vertical ? width : height;
    let sumF = 0;
    let sumV = 0;
    for (let c = 0; c < across; c++) {
      const base = vertical ? c : c * width;
      // running mean of BLUR_LEN pixels along the line (edges clamped)
      const at = (k: number) => gray[base + Math.min(along - 1, Math.max(0, k)) * step];
      let win = 0;
      for (let k = -half; k <= half; k++) win += at(k);
      let prevF = gray[base];
      let prevB = win / BLUR_LEN;
      for (let k = 1; k < along; k++) {
        win += at(k + half) - at(k - 1 - half);
        const f = gray[base + k * step];
        const bl = win / BLUR_LEN;
        const dF = Math.abs(f - prevF);
        const dB = Math.abs(bl - prevB);
        sumF += dF;
        if (dF > dB) sumV += dF - dB;
        prevF = f;
        prevB = bl;
      }
    }
    edge += sumF;
    if (sumF > 0) worst = Math.max(worst, (sumF - sumV) / sumF);
  }
  if (edge / (2 * width * height) < MIN_EDGE_PER_PIXEL) return null;
  return worst;
}

export function sharpnessOf(blur: number | null): Sharpness {
  if (blur == null || !Number.isFinite(blur)) return 'unknown';
  return blur >= BLURRY_FROM ? 'blurry' : 'sharp';
}

/** Grey bytes from RGBA pixel data. */
export function toGray(rgba: ArrayLike<number>, pixels: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixels);
  for (let p = 0, i = 0; p < pixels; p++, i += 4) {
    out[p] = (rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114) / 1000;
  }
  return out;
}

/** Is this photo blurry? 'unknown' whenever the phone can't tell (old browser, odd file): no warning then. */
export async function checkPhotoSharpness(file: Blob): Promise<Sharpness> {
  try {
    if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return 'unknown';
    const bitmap = await createImageBitmap(file);
    try {
      const scale = Math.min(1, SAMPLE_WIDTH / Math.max(bitmap.width, bitmap.height));
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return 'unknown';
      ctx.drawImage(bitmap, 0, 0, w, h);
      const { data } = ctx.getImageData(0, 0, w, h);
      return sharpnessOf(blurEffect(toGray(data, w * h), w, h));
    } finally {
      bitmap.close?.();
    }
  } catch {
    return 'unknown';
  }
}
