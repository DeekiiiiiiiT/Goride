/** What a camera reads, before any screen is involved (plan §16.3, P1-2 and P1-3). */

/** A code as it can be typed or stored: no hidden control characters, no spaces around it. */
// eslint-disable-next-line no-control-regex
export const cleanCode = (text: string) => text.replace(/[\u0000-\u001f\u007f]/g, '').trim();
/** The Barcode box holds 80. */
export const MAX_CODE = 80;

/** The 8 digits printed on a small pack, from the 12-digit code they stand for. Null when that code has no short form. */
function shortUpc(upc: string): string | null {
  const m = /^([01])(\d{5})(\d{5})(\d)$/.exec(upc); if (!m) return null;
  const [, first, maker, part, check] = m; const n = Number(part);
  const six = /[0-2]00$/.test(maker) && n < 1000 ? maker.slice(0, 2) + part.slice(2) + maker[2]
    : maker.endsWith('00') && n < 100 ? `${maker.slice(0, 3)}${part.slice(3)}3`
    : maker.endsWith('0') && n < 10 ? `${maker.slice(0, 4)}${part[4]}4`
    : n >= 5 && n < 10 ? maker + part[4] : null;
  return six && first + six + check;
}
/** The code as scanned, then its other spellings: a 12-digit UPC can be read as 13 digits with a 0 in front, and a small pack prints only 8 of them. */
export function spellings(code: string): string[] {
  const upc = /^0\d{12}$/.test(code) ? code.slice(1) : /^\d{12}$/.test(code) ? code : null; if (!upc) return [code];
  const short = shortUpc(upc); return [code, code === upc ? `0${upc}` : upc, ...(short ? [short] : [])];
}

/** One look, one count: a code is new again only after it was out of view for `gap`. */
export function makeSightings(gap = 2000) {
  const last = new Map<string, number>();
  return {
    /** Still in view. A code that was away longer stays "away" until it's counted. */
    touch(code: string, now: number) { const was = last.get(code); if (was !== undefined && now - was <= gap) last.set(code, now); },
    isNew(code: string, now: number) { const was = last.get(code); last.set(code, now); return was === undefined || now - was > gap; },
    clear() { last.clear(); },
  };
}

type Point = { x: number; y: number };
export type Seen = { text: string; position: { topLeft: Point; topRight: Point; bottomLeft: Point; bottomRight: Point } };
/** Every code in view, the one nearest the middle first. */
export function nearestFirst(found: Seen[], width: number, height: number): string[] {
  const away = ({ position: p }: Seen) => {
    const c = [p.topLeft, p.topRight, p.bottomLeft, p.bottomRight];
    return Math.hypot(c.reduce((s, q) => s + q.x, 0) / 4 - width / 2, c.reduce((s, q) => s + q.y, 0) / 4 - height / 2);
  };
  return [...found].sort((a, b) => away(a) - away(b)).map((f) => cleanCode(f.text)).filter(Boolean);
}

export type Reader = (picture: ImageData) => Promise<string[]>;
let reader: Promise<Reader> | null = null; let ready = false;
/** Loaded already, so it also works without a connection. */
export const readerReady = () => ready;
/** The code reader, fetched the first time a camera opens. Its file comes from our own site, never the package's outside address. */
export function loadReader(): Promise<Reader> {
  reader ??= start().catch((e) => { reader = null; throw e; });
  return reader;
}
async function start(): Promise<Reader> {
  const [zxing, { default: url }] = await Promise.all([import('zxing-wasm/reader'), import('zxing-wasm/reader/zxing_reader.wasm?url')]);
  const res = await fetch(url); const wasmBinary = await res.arrayBuffer();
  // A missing file is answered with the app's own page, so look at the file itself.
  if (!res.ok || new DataView(wasmBinary).getUint32(0) !== 0x0061736d) throw new Error('The reader file did not load');
  await zxing.prepareZXingModule({ overrides: { wasmBinary }, fireImmediately: true });
  ready = true;
  return async (picture) => nearestFirst(
    (await zxing.readBarcodes(picture, { formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'Code128', 'Code39', 'ITF', 'QRCode', 'DataMatrix'], tryHarder: true, maxNumberOfSymbols: 6, textMode: 'Plain' /* as a USB scanner types it: no added brackets */ })).filter((r) => r.isValid),
    picture.width, picture.height);
}
