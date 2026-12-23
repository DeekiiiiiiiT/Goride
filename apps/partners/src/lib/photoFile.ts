/** Making a photo ready to send: small, the right way up, and with nothing in it about where it was taken. */
export const BIG = 1600; export const SMALL = 320; export const MOST_BYTES = 1.5 * 1024 * 1024;
export const NOT_A_PICTURE = "This picture can't be opened here. Use a JPG or PNG.";
export const TOO_BIG = 'This picture is too big.';
export class PhotoProblem extends Error {}

/** Fits inside the longest side; never made bigger. */
export function fit(width: number, height: number, most = BIG) {
  const by = Math.min(1, most / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * by)), height: Math.max(1, Math.round(height * by)) };
}
/** The middle of the picture, for lists. */
export function middle(width: number, height: number) {
  const side = Math.min(width, height);
  return { x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), side, to: Math.min(SMALL, side) };
}
/** iPhones put a note block in every JPG they make, even a freshly drawn one. Only what's needed to show the picture stays. */
export function withoutNotes(b: Uint8Array): Uint8Array {
  if (b[0] !== 0xff || b[1] !== 0xd8) return b;
  const keep: Uint8Array[] = [b.subarray(0, 2)]; let at = 2;
  while (at + 4 <= b.length && b[at] === 0xff && b[at + 1] !== 0xda) {
    if (b[at + 1] === 0xff) { at++; continue; }
    const kind = b[at + 1]; const end = at + 2 + (b[at + 2] << 8 | b[at + 3]);
    const colour = kind === 0xe2 && String.fromCharCode(...b.subarray(at + 4, at + 15)) === 'ICC_PROFILE';
    const note = (kind >= 0xe1 && kind <= 0xef && kind !== 0xee && !colour) || kind === 0xfe;
    if (!note) keep.push(b.subarray(at, end));
    at = end;
  }
  keep.push(b.subarray(at));
  const out = new Uint8Array(keep.reduce((n, k) => n + k.length, 0)); let to = 0;
  for (const k of keep) { out.set(k, to); to += k.length; }
  return out;
}
/** Both sizes in one request: 4 bytes (how long the big one is), the big one, the small one. */
export function pack(big: Uint8Array, small: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + big.length + small.length);
  new DataView(out.buffer).setUint32(0, big.length); out.set(big, 4); out.set(small, 4 + big.length);
  return out;
}

async function open(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file); const img = new Image(); img.src = url;
  // Safari can refuse to decode a very big picture that it has loaded and can draw.
  try { await img.decode(); } catch { if (!img.complete || !img.naturalWidth) throw new PhotoProblem(NOT_A_PICTURE); } finally { setTimeout(() => URL.revokeObjectURL(url), 60000); }
  if (!img.naturalWidth || !img.naturalHeight) throw new PhotoProblem(NOT_A_PICTURE);
  return img;
}
async function save(canvas: HTMLCanvasElement, quality: number): Promise<Uint8Array> {
  const as = (type: string) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality));
  let blob = await as('image/webp');
  if (blob?.type !== 'image/webp') blob = await as('image/jpeg'); // iPhones can't make WebP
  if (!blob) throw new PhotoProblem(NOT_A_PICTURE);
  return withoutNotes(new Uint8Array(await blob.arrayBuffer()));
}
function draw(img: HTMLImageElement, from: [number, number, number, number], width: number, height: number) {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const c = canvas.getContext('2d'); if (!c) throw new PhotoProblem(NOT_A_PICTURE);
  c.fillStyle = '#fff'; c.fillRect(0, 0, width, height); c.imageSmoothingQuality = 'high'; c.drawImage(img, ...from, 0, 0, width, height);
  return canvas;
}
/** The picture is always drawn again, even a small one, so the original file never leaves the phone. */
export async function makePhoto(file: Blob): Promise<Uint8Array> {
  if (/svg|pdf|video/.test(file.type)) throw new PhotoProblem(NOT_A_PICTURE);
  const img = await open(file); const [w, h] = [img.naturalWidth, img.naturalHeight];
  const to = fit(w, h); const m = middle(w, h);
  const small = await save(draw(img, [m.x, m.y, m.side, m.side], m.to, m.to), 0.8);
  const canvas = draw(img, [0, 0, w, h], to.width, to.height);
  for (const quality of [0.82, 0.6, 0.4]) {
    const big = await save(canvas, quality);
    if (big.length + small.length <= MOST_BYTES) return pack(big, small);
  }
  throw new PhotoProblem(TOO_BIG);
}
