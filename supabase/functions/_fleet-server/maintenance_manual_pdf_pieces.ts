/**
 * One page out of a big manual WITHOUT opening the whole book.
 *
 * pdf-lib opens every object of a book to hand over one page. An 86 MB Honda book took 544 MB of memory and 6.7 s of
 * processor time that way, and a server function has 256 MB and about 2 s: it was killed before it could say anything,
 * so its page was queued again and again and no other page was read (2 Jan 2027: 348 kills in a day, 11,262 pages waiting).
 *
 * A PDF carries its own list of where every object sits. This reads that list, then only the objects the one page uses,
 * each with a small range read from storage. It never repairs a damaged book: anything unexpected is a `BookPiecesError`
 * and the caller decides what to do.
 *
 * Many makers' books are locked with an empty password. Only words and stream contents are scrambled, never how objects
 * point at each other, so the walk works on the locked objects, and the few a page uses are unlocked together at the end.
 */
import {
  decodePDFRawStream,
  PDFArray,
  PDFContext,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNull,
  PDFNumber,
  type PDFObject,
  PDFObjectParser,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFWriter,
} from "npm:@cantoo/pdf-lib@2.11.1";

/** A stored file that can be read a piece at a time. `to` is exclusive. */
export type BookPieces = { size: number; read(from: number, to: number): Promise<Uint8Array> };

/** This book cannot be read a piece at a time (locked with a real password, damaged, or built in a way we do not know). */
export class BookPiecesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BookPiecesError";
  }
}

/** Storage did not answer: nothing is wrong with the book, so the page is tried again. */
export class BookStorageError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = "BookStorageError";
  }
}

const BLOCK = 256 * 1024;
/** At most this many blocks are kept: 12 MB, whatever the size of the book. */
const BLOCKS_KEPT = 48;
/** More than a page ever needs. Past either, the walk has wandered off the page and into the book. */
const MOST_OBJECTS = 6000;
const MOST_BYTES = 48 * 1024 * 1024;
const AT_ONCE = 6;

/** Where an object sits: at `at` in the file, or inside object stream `inside`. */
type Place = { at: number } | { inside: number };

/** An object as the file holds it: in a locked book its words and contents are still scrambled. */
type Stored = { no: number; gen: number; object: PDFObject };

const ascii = (bytes: Uint8Array) => {
  let out = "";
  for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return out;
};
const name = (text: string) => PDFName.of(text);

/**
 * A stream's contents. pdf-lib inflates it but leaves a "predictor" in place (each row stored as its difference from the
 * row above), and nearly every packed list of objects uses one.
 */
export function unpacked(stream: PDFRawStream): Uint8Array {
  let data: Uint8Array;
  try {
    data = decodePDFRawStream(stream).decode();
  } catch (err) {
    throw new BookPiecesError(`a packed part cannot be opened (${err instanceof Error ? err.message.slice(0, 120) : err})`);
  }
  let parms = stream.dict.get(name("DecodeParms"));
  if (parms instanceof PDFArray) parms = parms.size() === 1 ? parms.get(0) : undefined;
  if (!(parms instanceof PDFDict)) return data;
  const setting = (key: string, usual: number) => {
    const value = (parms as PDFDict).get(name(key));
    return value instanceof PDFNumber ? value.asNumber() : usual;
  };
  const predictor = setting("Predictor", 1);
  if (predictor < 2) return data;
  const pixel = Math.max(1, (setting("Colors", 1) * setting("BitsPerComponent", 8)) >> 3);
  const width = (setting("Columns", 1) * setting("Colors", 1) * setting("BitsPerComponent", 8) + 7) >> 3;
  if (predictor < 10) throw new BookPiecesError("a packed part is stored in a way we do not know");
  const rows = Math.ceil(data.length / (width + 1));
  const out = new Uint8Array(rows * width);
  for (let row = 0; row < rows; row++) {
    const from = row * (width + 1);
    const to = row * width;
    for (let i = 0; i < width && from + 1 + i < data.length; i++) {
      const left = i >= pixel ? out[to + i - pixel] : 0;
      const up = row ? out[to + i - width] : 0;
      const corner = row && i >= pixel ? out[to + i - width - pixel] : 0;
      let add = 0;
      if (data[from] === 1) add = left;
      else if (data[from] === 2) add = up;
      else if (data[from] === 3) add = (left + up) >> 1;
      else if (data[from] === 4) {
        const guess = left + up - corner;
        const [a, b, c] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)];
        add = a <= b && a <= c ? left : b <= c ? up : corner;
      } else if (data[from] !== 0) throw new BookPiecesError("a packed part is damaged");
      out[to + i] = data[from + 1 + i] + add;
    }
  }
  return out;
}

async function inTurns<T>(items: T[], work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, async () => {
    while (next < items.length) await work(items[next++]);
  }));
}

class Book {
  readonly ctx = PDFContext.create();
  readonly #blocks = new Map<number, Promise<Uint8Array>>();
  readonly #places = new Map<number, Place | null>();
  readonly #opened = new Map<number, Promise<Map<number, PDFObject>>>();
  #starts: number[] = [];
  root: PDFRef | null = null;
  /** The book's lock, as its trailer names it, and the book's own ID (part of the key). */
  #lock: { encrypt: PDFObject; id: PDFObject | undefined; stored: Stored | null } | null = null;

  constructor(readonly file: BookPieces) {}

  async #fetch(from: number, to: number): Promise<Uint8Array> {
    let bytes: Uint8Array;
    try {
      bytes = await this.file.read(from, to);
    } catch (err) {
      throw new BookStorageError(err);
    }
    if (bytes.length !== to - from) throw new BookStorageError(`asked for ${to - from} bytes, got ${bytes.length}`);
    return bytes;
  }

  #block(no: number): Promise<Uint8Array> {
    const kept = this.#blocks.get(no);
    if (kept) {
      this.#blocks.delete(no);
      this.#blocks.set(no, kept);
      return kept;
    }
    const block = this.#fetch(no * BLOCK, Math.min((no + 1) * BLOCK, this.file.size));
    this.#blocks.set(no, block);
    // A failed read is not kept: the next page asks storage again.
    block.catch(() => this.#blocks.delete(no));
    if (this.#blocks.size > BLOCKS_KEPT) this.#blocks.delete(this.#blocks.keys().next().value!);
    return block;
  }

  async bytes(from: number, to: number): Promise<Uint8Array> {
    if (!(from >= 0 && from < to && to <= this.file.size)) throw new BookPiecesError("an address points outside the file");
    const first = Math.floor(from / BLOCK);
    const last = Math.floor((to - 1) / BLOCK);
    if (first === last) return (await this.#block(first)).slice(from - first * BLOCK, to - first * BLOCK);
    // A long piece (a picture, a font) is one read of its own, never a row of blocks.
    if (to - from > BLOCK) return await this.#fetch(from, to);
    const [a, b] = await Promise.all([this.#block(first), this.#block(last)]);
    const out = new Uint8Array(to - from);
    const head = a.subarray(from - first * BLOCK);
    out.set(head);
    out.set(b.subarray(0, to - last * BLOCK), head.length);
    return out;
  }

  /** Reads the book's own list of objects, newest part first. */
  async open(): Promise<void> {
    const tail = ascii(await this.bytes(Math.max(0, this.file.size - 2048), this.file.size));
    const start = [...tail.matchAll(/startxref\s+(\d+)/g)].pop();
    if (!start) throw new BookPiecesError("no list of objects at the end of the file");
    const sections: number[] = [];
    const queue = [Number(start[1])];
    let encrypt: PDFObject | undefined;
    let id: PDFObject | undefined;
    while (queue.length) {
      const at = queue.shift()!;
      if (sections.includes(at)) continue;
      if (sections.length > 200) throw new BookPiecesError("the list of objects never ends");
      sections.push(at);
      const trailer = await this.#section(at);
      encrypt ??= trailer.get(name("Encrypt"));
      id ??= trailer.get(name("ID"));
      const root = trailer.get(name("Root"));
      if (!this.root && root instanceof PDFRef) this.root = root;
      const older = trailer.get(name("Prev"));
      if (older instanceof PDFNumber) queue.push(older.asNumber());
    }
    if (!this.root) throw new BookPiecesError("no first object named");
    const starts = new Set([...sections, this.file.size]);
    for (const place of this.#places.values()) if (place && "at" in place) starts.add(place.at);
    this.#starts = [...starts].sort((a, b) => a - b);
    if (encrypt) this.#lock = { encrypt, id, stored: encrypt instanceof PDFRef ? await this.#stored(encrypt.objectNumber) : null };
  }

  #place(no: number, place: Place | null): void {
    if (!this.#places.has(no)) this.#places.set(no, place);
  }

  async #section(at: number): Promise<PDFDict> {
    const head = ascii(await this.bytes(at, Math.min(at + 32, this.file.size)));
    if (/^\s*xref/.test(head)) return await this.#table(at);
    if (/^\s*\d+\s+\d+\s+obj/.test(head)) return await this.#stream(at);
    throw new BookPiecesError("the list of objects is not where the file says");
  }

  /** The older form: one printed line for each object, then `trailer << … >>`. */
  async #table(at: number): Promise<PDFDict> {
    let text = "";
    let end = at;
    let trailer = -1;
    while (trailer < 0 || !/startxref|%%EOF/.test(text.slice(trailer))) {
      if (end >= this.file.size) {
        if (trailer < 0) throw new BookPiecesError("the list of objects has no end");
        break;
      }
      const to = Math.min(end + BLOCK, this.file.size);
      const from = text.length;
      text += ascii(await this.bytes(end, to));
      end = to;
      if (trailer < 0) trailer = text.indexOf("trailer", Math.max(0, from - 8));
    }
    const words = /(\d+)\s+(\d+)(?:\s+([nf])\b)?/g;
    words.lastIndex = text.indexOf("xref") + 4;
    const listed: Array<[number, Place | null]> = [];
    let no = 0;
    let left = 0;
    for (let m = words.exec(text); m && m.index < trailer; m = words.exec(text)) {
      if (!m[3]) {
        if (left) throw new BookPiecesError("the list of objects is damaged");
        no = Number(m[1]);
        left = Number(m[2]);
        continue;
      }
      if (left-- <= 0) throw new BookPiecesError("the list of objects is damaged");
      // Offset 0 is the file's own first line, so some writers use it for an object that does not exist.
      listed.push([no++, m[3] === "n" && Number(m[1]) > 0 ? { at: Number(m[1]) } : null]);
    }
    if (left) throw new BookPiecesError("the list of objects is damaged");
    const dict = this.#parse(new TextEncoder().encode(text.slice(trailer + 7)));
    if (!(dict instanceof PDFDict)) throw new BookPiecesError("the list of objects is damaged");
    // A file written for old and new readers lists its packed objects in a second list, and calls them "free" here.
    const packed = dict.get(name("XRefStm"));
    if (packed instanceof PDFNumber) await this.#stream(packed.asNumber());
    for (const [id, place] of listed) this.#place(id, place);
    return dict;
  }

  /** The newer form: the same list packed in a stream of its own. */
  async #stream(at: number): Promise<PDFDict> {
    let size = BLOCK;
    let object: PDFObject | null = null;
    while (!object) {
      const to = Math.min(at + size, this.file.size);
      const bytes = await this.bytes(at, to);
      const seen = ascii(bytes.subarray(0, 4096)).match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/);
      const needs = seen ? Number(seen[1]) + 4096 : 0;
      if (needs > size && to < this.file.size) {
        if (needs > MOST_BYTES) throw new BookPiecesError("the list of objects is too long");
        size = needs;
        continue;
      }
      object = this.#parse(bytes.subarray(this.#bodyOf(bytes, null)));
    }
    if (!(object instanceof PDFRawStream)) throw new BookPiecesError("the list of objects is damaged");
    const numbers = (key: string) => {
      const list = object.dict.get(name(key));
      return list instanceof PDFArray ? list.asArray().map((n) => n instanceof PDFNumber ? n.asNumber() : NaN) : null;
    };
    const widths = numbers("W");
    const total = object.dict.get(name("Size"));
    const ranges = numbers("Index") ?? [0, total instanceof PDFNumber ? total.asNumber() : NaN];
    if (widths?.length !== 3 || [...widths, ...ranges].some((n) => !(n >= 0))) {
      throw new BookPiecesError("the list of objects is damaged");
    }
    const data = unpacked(object);
    let pos = 0;
    const field = (width: number, missing: number) => {
      if (!width) return missing;
      let value = 0;
      for (let i = 0; i < width; i++) value = value * 256 + data[pos++];
      return value;
    };
    for (let i = 0; i + 1 < ranges.length; i += 2) {
      for (let n = 0; n < ranges[i + 1]; n++) {
        if (pos >= data.length) throw new BookPiecesError("the list of objects is damaged");
        const kind = field(widths[0], 1);
        const where = field(widths[1], 0);
        field(widths[2], 0);
        this.#place(ranges[i] + n, kind === 1 ? { at: where } : kind === 2 ? { inside: where } : null);
      }
    }
    return object.dict;
  }

  #parse(bytes: Uint8Array): PDFObject {
    try {
      return PDFObjectParser.forBytes(bytes, this.ctx).parseObject();
    } catch (err) {
      throw new BookPiecesError(`an object cannot be read (${err instanceof Error ? err.message.slice(0, 120) : err})`);
    }
  }

  /** Where the object itself starts, after its `12 0 obj`. `no` null: any number. */
  #bodyOf(bytes: Uint8Array, no: number | null): number {
    const head = ascii(bytes.subarray(0, 64)).match(/^\s*(\d+)\s+\d+\s+obj/);
    if (!head || (no != null && Number(head[1]) !== no)) throw new BookPiecesError("an object is not where the file says");
    return head[0].length;
  }

  /** One object as stored, or null when it is packed inside another one or not in the book. */
  async #stored(no: number): Promise<Stored | null> {
    const place = this.#places.get(no);
    if (!place || !("at" in place)) return null;
    const bytes = await this.bytes(place.at, this.#endOf(place.at));
    const start = this.#bodyOf(bytes, no);
    const body = bytes.subarray(start);
    const own = ascii(body.subarray(0, 4096)).match(/\/Length\s+(\d+)\s+(\d+)\s+R/);
    const gen = Number(ascii(bytes.subarray(0, start)).trim().split(/\s+/)[1]);
    return { no, gen, object: this.#parse(own ? await this.#withLength(body, own) : body) };
  }

  /**
   * One object, or null when the book does not have it (a PDF reads that as "nothing here"). `scrambled`: it came out
   * of a locked book as it is, so it goes through `unlock` before anyone reads its words or contents.
   */
  async find(ref: PDFRef): Promise<{ object: PDFObject; scrambled: Stored | null } | null> {
    const place = this.#places.get(ref.objectNumber);
    if (!place) return null;
    if ("inside" in place) {
      const object = (await this.#insideOf(place.inside)).get(ref.objectNumber);
      return object ? { object, scrambled: null } : null;
    }
    const stored = (await this.#stored(ref.objectNumber))!;
    return { object: stored.object, scrambled: this.#lock ? stored : null };
  }

  async object(ref: PDFRef): Promise<PDFObject | null> {
    return (await this.find(ref))?.object ?? null;
  }

  /**
   * These objects, unlocked. pdf-lib only unlocks while it opens a file, so they are handed to it as a small locked file
   * of their own, with the book's lock and ID. What comes back is every object in it, by number.
   */
  async unlock(items: Stored[]): Promise<Map<number, PDFObject>> {
    const { encrypt, id, stored } = this.#lock!;
    const parts: Uint8Array[] = [];
    const words = (text: string) => parts.push(new TextEncoder().encode(text));
    const value = (object: PDFObject) => {
      const bytes = new Uint8Array(object.sizeInBytes());
      object.copyBytesInto(bytes, 0);
      parts.push(bytes);
    };
    const all = stored ? [stored, ...items.filter((item) => item.no !== stored.no)] : items;
    const spare = Math.max(0, ...this.#places.keys()) + 1;
    words("%PDF-1.7\n");
    for (const item of all) {
      words(`${item.no} ${item.gen} obj\n`);
      value(item.object);
      words("\nendobj\n");
    }
    words(`${spare} 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n${spare + 1} 0 obj\n<< /Type /Catalog /Pages ${spare} 0 R >>\nendobj\n`);
    words(`trailer\n<< /Size ${spare + 2} /Root ${spare + 1} 0 R /Encrypt `);
    value(encrypt);
    if (id) {
      words(" /ID ");
      value(id);
    }
    words(" >>\nstartxref\n0\n%%EOF\n");
    const file = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    for (const part of parts) {
      file.set(part, at);
      at += part.length;
    }
    let opened: PDFDocument;
    try {
      opened = await PDFDocument.load(file, { ignoreEncryption: false, password: "", updateMetadata: false } as Parameters<typeof PDFDocument.load>[1]);
    } catch (err) {
      throw new BookPiecesError(`the book is locked (${err instanceof Error ? err.message.slice(0, 120) : err})`);
    }
    return new Map(opened.context.enumerateIndirectObjects().map(([ref, object]) => [ref.objectNumber, object]));
  }

  /** The object ends before the next one starts. */
  #endOf(at: number): number {
    let low = 0;
    let high = this.#starts.length - 1;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (this.#starts[mid] > at) high = mid;
      else low = mid + 1;
    }
    const end = this.#starts[low];
    if (!(end > at)) throw new BookPiecesError("an address points outside the file");
    if (end - at > MOST_BYTES) throw new BookPiecesError("one object is too big");
    return end;
  }

  /**
   * A stream may keep its length in another object. Written in place (same width), the parser takes the stream in one
   * step instead of looking at every byte for its end.
   */
  async #withLength(body: Uint8Array, own: RegExpMatchArray): Promise<Uint8Array> {
    const length = await this.object(PDFRef.of(Number(own[1]), Number(own[2])));
    if (!(length instanceof PDFNumber)) return body;
    const text = `/Length ${length.asNumber()}`.padEnd(own[0].length);
    if (text.length !== own[0].length) return body;
    const out = body.slice();
    out.set(new TextEncoder().encode(text), own.index!);
    return out;
  }

  /** Every object packed in one object stream, opened once. */
  #insideOf(no: number): Promise<Map<number, PDFObject>> {
    let opened = this.#opened.get(no);
    if (!opened) {
      opened = (async () => {
        const place = this.#places.get(no);
        if (!place || !("at" in place)) throw new BookPiecesError("a pack of objects is missing");
        const belongs = (id: number) => {
          // Only an object the book's list still places here counts: an older copy is not this object.
          const where = this.#places.get(id);
          return !!where && "inside" in where && where.inside === no;
        };
        const found = await this.#stored(no);
        if (found && this.#lock) return new Map([...await this.unlock([found])].filter(([id]) => belongs(id)));
        const stream = found?.object;
        if (!(stream instanceof PDFRawStream)) throw new BookPiecesError("a pack of objects is damaged");
        const first = stream.dict.get(name("First"));
        const count = stream.dict.get(name("N"));
        if (!(first instanceof PDFNumber) || !(count instanceof PDFNumber)) throw new BookPiecesError("a pack of objects is damaged");
        const data = unpacked(stream);
        const list = ascii(data.subarray(0, first.asNumber())).trim().split(/\s+/).map(Number);
        const out = new Map<number, PDFObject>();
        for (let i = 0; i < count.asNumber(); i++) {
          const [id, at] = [list[i * 2], list[i * 2 + 1]];
          if (!(id >= 0) || !(at >= 0)) throw new BookPiecesError("a pack of objects is damaged");
          if (belongs(id)) out.set(id, this.#parse(data.subarray(first.asNumber() + at)));
        }
        return out;
      })();
      this.#opened.set(no, opened);
      opened.catch(() => this.#opened.delete(no));
    }
    return opened;
  }

  async dict(value: PDFObject | undefined): Promise<PDFDict> {
    const found = value instanceof PDFRef ? await this.object(value) : value;
    if (!(found instanceof PDFDict)) throw new BookPiecesError("the list of pages is damaged");
    return found;
  }

  async array(value: PDFObject | undefined): Promise<PDFArray> {
    const found = value instanceof PDFRef ? await this.object(value) : value;
    if (!(found instanceof PDFArray)) throw new BookPiecesError("the list of pages is damaged");
    return found;
  }

  async count(node: PDFDict): Promise<number> {
    const kids = node.get(name("Kids"));
    if (!kids) return 1;
    const count = node.get(name("Count"));
    const found = count instanceof PDFRef ? await this.object(count) : count;
    if (!(found instanceof PDFNumber)) throw new BookPiecesError("the list of pages is damaged");
    return found.asNumber();
  }
}

const PASSED_DOWN = ["Resources", "MediaBox", "CropBox", "Rotate"];
/**
 * What a page carries that is not its picture: its parent and its links to other pages (they drag the whole book along,
 * see `dropPageLinks`), and the drawing program's own notes.
 */
const LEFT_OUT = ["Parent", "B", "Annots", "PieceInfo", "LastModified", "ID"];

/**
 * Opens a stored book a piece at a time and returns a cutter for its pages (1-based, as `pdfPageCutter`).
 * The cutter answers with a one-page PDF. Page numbers outside the book are a RangeError.
 */
export async function bookPageCutter(file: BookPieces): Promise<{ pages: number; cut: (pageNo: number) => Promise<Uint8Array> }> {
  const book = new Book(file);
  await book.open();
  const top = await book.dict((await book.dict(book.root!)).get(name("Pages")));
  const pages = await book.count(top);

  const find = async (pageNo: number): Promise<PDFDict> => {
    const inherited = new Map<string, PDFObject>();
    let node = top;
    let left = pageNo - 1;
    for (let depth = 0; depth < 50; depth++) {
      for (const key of PASSED_DOWN) {
        const value = node.get(name(key));
        if (value) inherited.set(key, value);
      }
      if (!node.get(name("Kids"))) {
        if (left !== 0) break;
        const page = PDFDict.withContext(book.ctx);
        for (const [key, value] of node.entries()) page.set(key, value);
        for (const [key, value] of inherited) page.set(name(key), value);
        for (const key of LEFT_OUT) page.delete(name(key));
        return page;
      }
      const kids = (await book.array(node.get(name("Kids")))).asArray();
      // As many children as pages: every child is a page, so the right one is taken straight away.
      let next: PDFDict | null = null;
      if (kids.length === await book.count(node)) {
        next = await book.dict(kids[left]);
        if (next.get(name("Kids"))) next = null;
        else left = 0;
      }
      for (let i = 0; !next && i < kids.length; i += AT_ONCE) {
        const some = await Promise.all(kids.slice(i, i + AT_ONCE).map(async (kid) => {
          const child = await book.dict(kid);
          return { child, count: await book.count(child) };
        }));
        for (const { child, count } of some) {
          if (left < count) {
            next = child;
            break;
          }
          left -= count;
        }
      }
      if (!next) break;
      node = next;
    }
    throw new BookPiecesError("the list of pages is damaged");
  };

  const cut = async (pageNo: number): Promise<Uint8Array> => {
    if (!Number.isInteger(pageNo) || pageNo < 1 || pageNo > pages) throw new RangeError(`This PDF has ${pages} pages, so page ${pageNo} cannot be read.`);
    const page = await find(pageNo);
    const out = PDFContext.create();
    let bytes = 0;
    const scrambled: Stored[] = [];
    const seen = new Set<PDFRef>();
    let wave: PDFRef[] = [];
    const follow = (value: PDFObject): void => {
      if (value instanceof PDFRef) {
        if (!seen.has(value)) {
          seen.add(value);
          wave.push(value);
        }
      } else if (value instanceof PDFArray) value.asArray().forEach(follow);
      else if (value instanceof PDFDict) value.values().forEach(follow);
      else if (value instanceof PDFStream) follow(value.dict);
    };
    follow(page);
    while (wave.length) {
      const now = wave;
      wave = [];
      if (seen.size > MOST_OBJECTS) throw new BookPiecesError("the page pulls in too much of the book");
      await inTurns(now, async (ref) => {
        const got = await book.find(ref);
        const found = got?.object ?? PDFNull;
        // A link to another page is not part of this page's picture.
        const kind = found instanceof PDFDict ? found.get(name("Type")) : null;
        const other = kind === name("Page") || kind === name("Pages") || kind === name("Catalog");
        const kept = other ? PDFNull : found;
        if (kept instanceof PDFRawStream) bytes += kept.contents.length;
        if (bytes > MOST_BYTES) throw new BookPiecesError("the page is too big");
        if (got?.scrambled && !other) scrambled.push(got.scrambled);
        out.assign(ref, kept);
        follow(kept);
      });
    }
    if (scrambled.length) {
      const clear = await book.unlock(scrambled);
      const refs = new Map([...seen].map((ref) => [ref.objectNumber, ref]));
      for (const { no } of scrambled) {
        const object = clear.get(no);
        if (!object) throw new BookPiecesError("an object cannot be unlocked");
        out.assign(refs.get(no)!, object);
      }
    }
    const tree = out.nextRef();
    page.set(name("Type"), name("Page"));
    page.set(name("Parent"), tree);
    out.assign(tree, out.obj({ Type: "Pages", Kids: [out.register(page)], Count: 1 }));
    out.trailerInfo.Root = out.register(out.obj({ Type: "Catalog", Pages: tree }));
    return await PDFWriter.forContext(out, Infinity).serializeToBuffer();
  };
  return { pages, cut };
}
