/**
 * A page cut from a stored book without opening the book (maintenance_manual_pdf_pieces.ts). Every book is made up here:
 * the real ones are the makers' property. They were checked by hand on 2 Jan 2027: first, middle and last page of all
 * 2,476 books in the owner's folder, and 160 pages byte for byte against pdf-lib's own cut.
 */
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { decodePDFRawStream, PDFDocument, PDFName, PDFRawStream, StandardFonts } from "npm:@cantoo/pdf-lib@2.11.1";
import { MAX_WHOLE_OPEN_BYTES, pdfPageCutter, PdfProblemError, storedPageCutter } from "./maintenance_manual_pdf.ts";
import { bookPageCutter, type BookPieces, BookPiecesError, BookStorageError, unpacked } from "./maintenance_manual_pdf_pieces.ts";
import { readPageText } from "./maintenance_manual_text.ts";

async function book(pages: number, opts: { packed?: boolean; locked?: boolean; links?: boolean; heavy?: number } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const made = [];
  for (let i = 1; i <= pages; i++) {
    const page = doc.addPage([400 + i, 595]);
    page.drawText(`Specifications page ${i}`, { x: 40, y: 520, size: 14, font });
    if (opts.heavy) page.node.set(PDFName.of("Extra"), doc.context.register(doc.context.stream(Uint8Array.from({ length: opts.heavy }, () => Math.random() * 256))));
    made.push(page);
  }
  if (opts.links) made.forEach((page, i) => page.node.set(PDFName.of("B"), doc.context.obj([made[(i + 1) % pages].ref])));
  if (opts.locked) doc.encrypt({ userPassword: "", ownerPassword: "maker-only", permissions: { modifying: false } });
  return await doc.save({ useObjectStreams: opts.packed ?? false });
}

function pieces(bytes: Uint8Array): BookPieces & { asked: number } {
  const file = {
    size: bytes.length,
    asked: 0,
    read: (from: number, to: number) => {
      file.asked += to - from;
      return Promise.resolve(bytes.slice(from, to));
    },
  };
  return file;
}

for (const packed of [false, true]) {
  for (const locked of [false, true]) {
    Deno.test(`${locked ? "a locked" : "an open"} book with its objects ${packed ? "packed" : "listed"}: each page is its own page, as pdf-lib cuts it`, async () => {
      const bytes = await book(12, { packed, locked });
      const { pages, cut } = await bookPageCutter(pieces(bytes));
      const old = await pdfPageCutter(bytes);
      assertEquals(pages, 12);
      for (const no of [1, 7, 12]) {
        const page = await cut(no);
        const text = await readPageText(page);
        assert(text.includes(`Specifications page ${no}`), `page ${no} says "${text}"`);
        assertEquals(text, await readPageText(await old(no)));
        const opened = await PDFDocument.load(page);
        assertEquals([opened.getPageCount(), opened.getPage(0).getWidth(), opened.isEncrypted], [1, 400 + no, false]);
      }
    });
  }
}

Deno.test("only what the page needs is read: one page of a 6 MB book is a small part of it", async () => {
  const bytes = await book(40, { heavy: 150_000 });
  const file = pieces(bytes);
  const { cut } = await bookPageCutter(file);
  const page = await cut(20);
  assert(file.asked < bytes.length / 4, `read ${file.asked} of ${bytes.length}`);
  assert(page.length < 200_000, "one page's own parts, nobody else's");
});

Deno.test("a page's links to other pages don't bring those pages along", async () => {
  const { cut } = await bookPageCutter(pieces(await book(6, { links: true, heavy: 50_000 })));
  assert((await cut(2)).length < 80_000);
});

Deno.test("a page saved again after the book was made is the newer page", async () => {
  const doc = await PDFDocument.load(await book(3), { forIncrementalUpdate: true });
  const before = doc.takeSnapshot();
  doc.getPage(1).setWidth(777);
  before.markRefForSave(doc.getPage(1).ref);
  const added = await doc.saveIncremental(before);
  const whole = new Uint8Array([...await book(3), ...added]);
  const first = await PDFDocument.load(whole);
  if (first.getPage(1).getWidth() !== 777) return; // this pdf-lib can't make the case
  const { cut } = await bookPageCutter(pieces(whole));
  assertEquals((await PDFDocument.load(await cut(2))).getPage(0).getWidth(), 777);
});

Deno.test("a packed list stored as differences from the row above is put back", async () => {
  const doc = await PDFDocument.create();
  const stream = doc.context.stream(new Uint8Array([2, 1, 2, 3, 2, 1, 1, 1, 1, 5, 1, 1]), { DecodeParms: { Predictor: 12, Columns: 3 } }) as unknown as PDFRawStream;
  assertEquals([...unpacked(stream)], [1, 2, 3, 2, 3, 4, 5, 6, 7]);
  assertEquals(decodePDFRawStream(stream).decode().length, 12, "pdf-lib itself leaves it as it is");
});

Deno.test("storage not answering is said as that, never as a bad book", async () => {
  const good = pieces(await book(3));
  await assertRejects(() => bookPageCutter({ size: good.size, read: () => Promise.reject(new Error("R2 GET range 503")) }), BookStorageError);
});

Deno.test("one failed read is not remembered: the next page asks storage again", async () => {
  const good = pieces(await book(8, { heavy: 150_000 }));
  let down = false;
  const cut = await storedPageCutter(
    { size: good.size, read: (a, b) => down ? Promise.reject(new Error("503")) : good.read(a, b) },
    () => Promise.reject(new Error("the whole book is not asked for")),
  );
  await cut(1);
  down = true;
  await assertRejects(() => cut(2), BookStorageError);
  down = false;
  assert((await readPageText(await cut(2))).includes("Specifications page 2"));
});

Deno.test("a damaged book is opened whole when small, and refused in plain words when it is too big to open", async () => {
  const bytes = await book(3);
  const text = new TextDecoder("latin1").decode(bytes);
  const at = text.lastIndexOf("startxref") + 10;
  const broken = bytes.slice();
  broken.set(new TextEncoder().encode("7"), at);
  await assertRejects(() => bookPageCutter(pieces(broken)), BookPiecesError);
  const cut = await storedPageCutter(pieces(broken), () => Promise.resolve(broken));
  assert((await readPageText(await cut(3))).includes("Specifications page 3"));

  let whole = 0;
  const big = { size: MAX_WHOLE_OPEN_BYTES + 1, read: (from: number, to: number) => Promise.resolve(new Uint8Array(to - from)) };
  await assertRejects(() => storedPageCutter(big, () => (whole++, Promise.resolve(broken))), PdfProblemError, "Save a fresh copy");
  assertEquals(whole, 0);
});

Deno.test("a page the book doesn't have, and a file that is no PDF, are refused plainly", async () => {
  const cut = await storedPageCutter(pieces(await book(3)), () => Promise.reject(new Error("not asked")));
  await assertRejects(() => cut(4), PdfProblemError, "3 pages");
  const junk = new TextEncoder().encode("this is not a pdf at all");
  await assertRejects(() => storedPageCutter(pieces(junk), () => Promise.resolve(junk)), PdfProblemError, "not a PDF");
});
