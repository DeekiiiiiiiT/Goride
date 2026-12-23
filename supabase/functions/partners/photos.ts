/**
 * Photos of parts: reading what the app sent, and where the files go. Plan §16.16.
 *
 * One request holds both sizes: 4 bytes (how long the big one is), the big picture, the small one.
 * The app has already made them small and dropped where they were taken. Nothing here trusts that: a picture is
 * recognised by what's inside it, measured, and refused if it still carries notes (place, time, phone).
 */
import { detectFileMagicBytes } from "../_shared/fileMagic.ts";
import { R2Client, r2ConfigFromEnv } from "../_shared/objectStorage/r2Client.ts";

export const MAX_BIG = 1600;
export const MAX_SMALL = 320;
export const MAX_BYTES = 1.5 * 1024 * 1024;
/** One day: a deleted photo can't stay in caches for long. */
const CACHE = "public, max-age=86400";

export type PhotoFiles = {
  put: (key: string, bytes: Uint8Array, type: string) => Promise<void>;
  remove: (keys: string[]) => Promise<void>;
};
export type Picture = { bytes: Uint8Array; type: string; ext: "webp" | "jpg" | "png"; width: number; height: number };
export type BadPhoto = "not_a_picture" | "photo_too_big" | "photo_has_notes";
export const BAD_PHOTO: Record<BadPhoto, string> = {
  not_a_picture: "This picture can't be opened here. Use a JPG or PNG.",
  photo_too_big: "This picture is too big.",
  photo_has_notes: "This picture still says where it was taken. Pick it again in the app.",
};
class Bad extends Error { constructor(public code: BadPhoto) { super(code); } }

type Measured = { width: number; height: number };
const text = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));

function jpeg(b: Uint8Array, v: DataView): Measured {
  let size: Measured | null = null;
  for (let at = 2; at + 4 <= b.length;) {
    if (b[at] !== 0xff) break;
    const kind = b[at + 1];
    if (kind === 0xff) { at++; continue; }
    const long = v.getUint16(at + 2);
    // APP1 = Exif and XMP, APP13 = IPTC, COM = a comment. Colour (ICC) is the only other thing a picture needs.
    const plain = kind === 0xe0 || kind === 0xee || (kind === 0xe2 && text(b, at + 4, 11) === "ICC_PROFILE");
    if ((kind >= 0xe0 && kind <= 0xef && !plain) || kind === 0xfe) throw new Bad("photo_has_notes");
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) size = { height: v.getUint16(at + 5), width: v.getUint16(at + 7) };
    if (kind === 0xda) break; // the picture itself starts here
    at += 2 + long;
  }
  // Phones can hide a second picture, with its own notes, after the end of the first.
  if (!size || b[b.length - 2] !== 0xff || b[b.length - 1] !== 0xd9) throw new Bad("not_a_picture");
  return size;
}
function png(b: Uint8Array, v: DataView): Measured {
  const size = { width: v.getUint32(16), height: v.getUint32(20) };
  for (let at = 8; at < b.length;) {
    if (at + 12 > b.length) throw new Bad("not_a_picture");
    const kind = text(b, at + 4, 4);
    if (["eXIf", "tEXt", "iTXt", "zTXt", "tIME"].includes(kind)) throw new Bad("photo_has_notes");
    at += 12 + v.getUint32(at);
    if (kind === "IEND") { if (at !== b.length) throw new Bad("photo_has_notes"); return size; }
  }
  throw new Bad("not_a_picture");
}
function webp(b: Uint8Array, v: DataView): Measured {
  let size: Measured | null = null;
  const end = 8 + v.getUint32(4, true);
  if (end > b.length) throw new Bad("not_a_picture");
  if (end < b.length) throw new Bad("photo_has_notes");
  for (let at = 12; at + 8 <= end;) {
    const kind = text(b, at, 4); const long = v.getUint32(at + 4, true); const d = at + 8;
    if (kind === "EXIF" || kind === "XMP ") throw new Bad("photo_has_notes");
    if (d + long > end) throw new Bad("not_a_picture"); // cut short
    if (kind === "VP8X") size = { width: 1 + (b[d + 4] | b[d + 5] << 8 | b[d + 6] << 16), height: 1 + (b[d + 7] | b[d + 8] << 8 | b[d + 9] << 16) };
    else if (kind === "VP8 " && !size) size = { width: v.getUint16(d + 6, true) & 0x3fff, height: v.getUint16(d + 8, true) & 0x3fff };
    else if (kind === "VP8L" && !size) { const n = v.getUint32(d + 1, true); size = { width: 1 + (n & 0x3fff), height: 1 + ((n >>> 14) & 0x3fff) }; }
    at = d + long + (long % 2);
  }
  if (!size) throw new Bad("not_a_picture");
  return size;
}

function picture(bytes: Uint8Array, most: number): Picture {
  const type = detectFileMagicBytes(bytes);
  const read = type === "image/jpeg" ? jpeg : type === "image/png" ? png : type === "image/webp" ? webp : null;
  if (!read || !type) throw new Bad("not_a_picture");
  const { width, height } = read(bytes, new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  if (width < 1 || height < 1) throw new Bad("not_a_picture");
  if (width > most || height > most) throw new Bad("photo_too_big");
  return { bytes, type, ext: type === "image/jpeg" ? "jpg" : type === "image/png" ? "png" : "webp", width, height };
}

/** The two pictures, or why not. */
export function readPhoto(sent: Uint8Array): { big: Picture; small: Picture } | { bad: BadPhoto } {
  try {
    if (sent.length < 8) throw new Bad("not_a_picture");
    const long = new DataView(sent.buffer, sent.byteOffset, 4).getUint32(0);
    if (long < 1 || 4 + long >= sent.length) throw new Bad("not_a_picture");
    if (sent.length - 4 > MAX_BYTES) throw new Bad("photo_too_big");
    return { big: picture(sent.subarray(4, 4 + long), MAX_BIG), small: picture(sent.subarray(4 + long), MAX_SMALL) };
  } catch (e) {
    if (e instanceof Bad) return { bad: e.code };
    if (e instanceof RangeError) return { bad: "not_a_picture" }; // cut short
    throw e;
  }
}

const LOCAL = new Set(["host.docker.internal", "127.0.0.1", "localhost"]);
/**
 * Where the files are kept. Live: Roam's public picture storage.
 * Test copy: `PARTNERS_LOCAL_FILES`, a small file store on the same computer. Only a local address is taken, so this
 * setting can never send live photos somewhere else.
 */
export function photoFiles(env: (name: string) => string | undefined = (n) => Deno.env.get(n)): PhotoFiles {
  const local = env("PARTNERS_LOCAL_FILES")?.trim();
  let r2: R2Client;
  if (local) {
    const to = new URL(local);
    if (to.protocol !== "http:" || !LOCAL.has(to.hostname)) throw new Error("PARTNERS_LOCAL_FILES is for a test copy on this computer only");
    r2 = new R2Client({ accountId: "testcopy", accessKeyId: "testcopy", secretAccessKey: "testcopy", publicBaseUrl: null },
      (url, init) => fetch(new URL(new URL(String(url)).pathname, to), init));
  } else r2 = new R2Client(r2ConfigFromEnv(env));
  return {
    put: (key, bytes, type) => r2.put("public", key, bytes, type, CACHE),
    remove: (keys) => r2.remove("public", keys),
  };
}
