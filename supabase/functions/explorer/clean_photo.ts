/** Takes what a phone hides in a photo (where and when it was taken, whose phone) off before anyone else sees it.
 *  Every kind the reader takes. One we can't take apart is refused: it never goes out as it came. */
import { detectFileMagicBytes } from "../_shared/fileMagic.ts";
import { cleanJpeg } from "./plug_things.ts";

const word = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
const big = (b: Uint8Array, at: number, size = 4) => { let n = 0; for (let i = 0; i < size; i++) n = n * 256 + (b[at + i] ?? NaN); return n; };
const small = (b: Uint8Array, at: number) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16)) + b[at + 3] * 0x1000000;
const joined = (parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };

/** Only the parts that draw the picture, up to its end. */
const PNG = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "sBIT", "bKGD", "pHYs", "acTL", "fcTL", "fdAT"]);
export function cleanPng(b: Uint8Array): Uint8Array | null {
  const keep = [b.subarray(0, 8)];
  for (let at = 8; at + 12 <= b.length;) {
    const size = big(b, at), kind = word(b, at + 4), end = at + 12 + size;
    if (end > b.length) return null;
    if (PNG.has(kind)) keep.push(b.subarray(at, end));
    if (kind === "IEND") return joined(keep);
    at = end;
  }
  return null;
}

const WEBP = new Set(["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF", "ICCP"]);
export function cleanWebp(b: Uint8Array): Uint8Array | null {
  const all = small(b, 4) + 8;
  if (all > b.length) return null;
  const keep: Uint8Array[] = [];
  for (let at = 12; at + 8 <= all;) {
    const size = small(b, at + 4), end = at + 8 + size + (size % 2), kind = word(b, at);
    if (at + 8 + size > all) return null;
    if (WEBP.has(kind)) {
      const part = b.slice(at, Math.min(end, all));
      if (kind === "VP8X") part[8] &= ~0x0c; // "has EXIF" and "has XMP"
      keep.push(part);
    }
    at = end;
  }
  if (!keep.length) return null;
  const body = joined(keep), out = joined([b.slice(0, 12), body]), size = body.length + 4;
  for (let i = 0; i < 4; i++) out[4 + i] = (size / 2 ** (8 * i)) & 0xff;
  return out;
}

type Box = { kind: string; from: number; to: number };
function boxes(b: Uint8Array, from: number, to: number): Box[] | null {
  const out: Box[] = [];
  for (let at = from; at < to;) {
    if (at + 8 > to) return null;
    let size = big(b, at), head = 8;
    if (size === 1) { if (at + 16 > to) return null; size = big(b, at + 8, 8); head = 16; } else if (size === 0) size = to - at;
    if (size < head || at + size > to) return null;
    out.push({ kind: word(b, at + 4), from: at + head, to: at + size });
    at += size;
  }
  return out;
}
/** iPhone photos. Its notes sit among the picture's own bytes, so they are blanked where they are. */
export function cleanHeic(sent: Uint8Array): Uint8Array | null {
  const b = sent.slice(), top = boxes(b, 0, b.length), meta = top?.find((x) => x.kind === "meta");
  if (!top || !meta) return null;
  // Anything outside the picture itself (a phone maker's own box, a second file) is blanked too.
  for (const x of top) if (!["ftyp", "meta", "mdat"].includes(x.kind)) b.fill(0, x.from, x.to);
  const inside = boxes(b, meta.from + 4, meta.to), iinf = inside?.find((x) => x.kind === "iinf"), iloc = inside?.find((x) => x.kind === "iloc"), idat = inside?.find((x) => x.kind === "idat");
  if (!inside || !iinf || !iloc) return null;
  const list = boxes(b, iinf.from + (b[iinf.from] === 0 ? 6 : 8), iinf.to);
  if (!list) return null;
  const notes = new Set<number>();
  for (const e of list.filter((x) => x.kind === "infe")) {
    const v = b[e.from];
    if (v < 2) return null; // an old way of listing that phones don't use: we couldn't tell its notes apart
    const wide = v === 2 ? 2 : 4, id = big(b, e.from + 4, wide), kind = word(b, e.from + 4 + wide + 2);
    if (kind === "Exif" || kind === "mime" || kind === "uri ") notes.add(id);
  }
  const v = b[iloc.from]; let at = iloc.from + 4;
  if (v > 2) return null;
  const off = b[at] >> 4, len = b[at] & 15, base = b[at + 1] >> 4, index = v ? b[at + 1] & 15 : 0;
  at += 2;
  const count = big(b, at, v < 2 ? 2 : 4); at += v < 2 ? 2 : 4;
  let blanked = 0;
  for (let i = 0; i < count; i++) {
    if (at >= iloc.to) return null;
    const id = big(b, at, v < 2 ? 2 : 4); at += v < 2 ? 2 : 4;
    const way = v ? big(b, at, 2) & 15 : 0; if (v) at += 2;
    at += 2; // which file: only ever this one
    const start = big(b, at, base); at += base;
    const pieces = big(b, at, 2); at += 2;
    for (let p = 0; p < pieces; p++) {
      at += index;
      const o = big(b, at, off); at += off;
      const n = big(b, at, len); at += len;
      if (at > iloc.to) return null;
      if (!notes.has(id)) continue;
      const from = (way === 0 ? 0 : way === 1 && idat ? idat.from : NaN) + start + o, to = n ? from + n : NaN;
      if (!(from >= 0 && to <= b.length)) return null;
      b.fill(0, from, to);
    }
    if (notes.has(id) && pieces) blanked += 1;
  }
  return blanked === notes.size ? b : null;
}

/** Null when we can't open it. A kind the reader doesn't take comes back as it is: the reader refuses it before it's sent. */
export function cleanPhoto(b: Uint8Array): Uint8Array | null {
  if (b[0] === 0xff && b[1] === 0xd8) return cleanJpeg(b);
  const kind = detectFileMagicBytes(b);
  try { return kind === "image/png" ? cleanPng(b) : kind === "image/webp" ? cleanWebp(b) : kind === "image/heic" ? cleanHeic(b) : b; } catch { return null; }
}
