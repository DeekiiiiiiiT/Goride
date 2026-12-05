/**
 * Step 3 — cutting one page out of a manual with pdf-lib, on a made-up PDF built in the test.
 * deno test --no-check supabase/functions/_fleet-server/maintenance_manual_pdf.test.ts
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import { PDFDocument, StandardFonts } from "npm:pdf-lib@1.17.1";
import { countPdfPages, extractPdfPage, pdfPageCutter, PdfProblemError } from "./maintenance_manual_pdf.ts";

/** A made-up 5-page manual. Every page has its own width, so a cut page can be told apart. */
async function madeUpManual(pages = 5): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) {
    const page = doc.addPage([400 + i * 10, 595]);
    page.drawText(`Maintenance table page ${i}`, { x: 40, y: 520, size: 14, font });
  }
  return await doc.save();
}

Deno.test("countPdfPages counts what the file really has", async () => {
  const bytes = await madeUpManual(5);
  assertEquals(await countPdfPages(bytes), 5);
});

Deno.test("a page is cut into its own one-page PDF", async () => {
  const bytes = await madeUpManual(5);
  const page3 = await extractPdfPage(bytes, 3);
  assertEquals(await countPdfPages(page3), 1);

  // The cut file really is page 3, not another page or the whole manual: every page in the
  // fixture has its own width (page 3 is 430 wide).
  const cut = await PDFDocument.load(page3);
  const { width, height } = cut.getPage(0).getSize();
  assertEquals(width, 430);
  assertEquals(height, 595);
});

Deno.test("a page number the file does not have is refused, plainly", async () => {
  const bytes = await madeUpManual(5);
  for (const bad of [0, 6, -1, 2.5]) {
    let threw = false;
    try {
      await extractPdfPage(bytes, bad);
    } catch (err) {
      threw = true;
      if (!(err instanceof PdfProblemError)) throw new Error(`expected PdfProblemError for ${bad}`);
      if (!err.message.includes("5 pages")) throw new Error(`the reason must say how many pages there are: ${err.message}`);
    }
    if (!threw) throw new Error(`page ${bad} should have been refused`);
  }
});

Deno.test("something that is not a PDF is refused with a plain reason", async () => {
  const notPdf = new TextEncoder().encode("this is a text file, not a PDF");
  let message = "";
  try {
    await countPdfPages(notPdf);
  } catch (err) {
    message = err instanceof Error ? err.message : "";
  }
  if (!message.includes("not a PDF")) throw new Error(`expected a plain "not a PDF" reason, got "${message}"`);
});

Deno.test("an empty file is refused", async () => {
  let message = "";
  try {
    await countPdfPages(new Uint8Array());
  } catch (err) {
    message = err instanceof Error ? err.message : "";
  }
  if (!message) throw new Error("an empty file must be refused");
});

Deno.test("a locked manual (opens with no password, like the 2019 Roomy book) is cut with its page content, never blank", async () => {
  const cantoo = await import("npm:@cantoo/pdf-lib@2.11.1");
  const doc = await cantoo.PDFDocument.create();
  const font = await doc.embedFont(cantoo.StandardFonts.Helvetica);
  for (let i = 1; i <= 3; i++) doc.addPage([420, 595]).drawText(`Specifications page ${i}`, { x: 40, y: 520, size: 14, font });
  doc.encrypt({ userPassword: "", ownerPassword: "maker-only", permissions: { modifying: false } });
  const locked = await doc.save();

  // Plain pdf-lib sees it as locked: this is the file kind that used to come out blank.
  const plain = await PDFDocument.load(locked, { ignoreEncryption: true });
  assertEquals(plain.isEncrypted, true);

  const page2 = await extractPdfPage(locked, 2);
  assertEquals(await countPdfPages(page2), 1);
  // The cut page is a normal, unlocked PDF whose drawing instructions can be read again.
  const cut = await cantoo.PDFDocument.load(page2);
  assertEquals(cut.isEncrypted, false);
  const contents = cut.getPage(0).node.Contents();
  const stream = contents && "get" in contents && typeof (contents as { size?: () => number }).size === "function"
    ? (contents as unknown as { get: (i: number) => unknown }).get(0)
    : contents;
  const raw = cut.context.lookup(stream as never) as never;
  const text = new TextDecoder("latin1").decode(cantoo.decodePDFRawStream(raw).decode());
  if (!/T[jJ]/.test(text)) throw new Error("the cut page lost its text drawing: " + text.slice(0, 120));
});

/**
 * R8-04 — the owner's Honda Fit books. Every page carries an article-thread link (`/B`) to the page before and after it,
 * and page links (`/Annots`) link the same way, so copying one page followed the chain through the whole book and dragged
 * its shared pictures with it: one page came out at 27.9 MB, at 297 MB and 10.5 s (docs/manuals-self-running-audit.md §4).
 *
 * The fixture is that book in miniature: `pages` pages, each with its own drawing words, every page's /B and /Annots
 * naming the page next to it. A page whose links are left on it brings the book; a page with them dropped is one page.
 */
async function threadedManual(pages = 6): Promise<Uint8Array> {
  const cantoo = await import("npm:@cantoo/pdf-lib@2.11.1");
  const doc = await cantoo.PDFDocument.create();
  const font = await doc.embedFont(cantoo.StandardFonts.Helvetica);
  const made = [];
  for (let i = 1; i <= pages; i++) {
    // Widths differ per page, so a cut page can be told apart from another.
    const page = doc.addPage([400 + i * 10, 595]);
    page.drawText(`Maintenance table page ${i}`, { x: 40, y: 560, size: 14, font });
    // Words of its own, so the page weighs something: a page carried in by a link is the size that shows.
    for (let k = 0; k < 2000; k++) {
      page.drawText(`w${Math.random().toString(36).slice(2, 10)}`, { x: 10 + (k % 500), y: 20 + (k % 500), size: 4, font });
    }
    made.push(page);
  }
  // /B: one thread bead per page, each bead naming its own page and the page before and after it.
  const beads = made.map(() => doc.context.register(doc.context.obj({})));
  beads.forEach((ref: unknown, i: number) => {
    const bead = doc.context.lookup(ref as never, cantoo.PDFDict);
    bead.set(cantoo.PDFName.of("P"), made[i].ref);
    bead.set(cantoo.PDFName.of("N"), beads[(i + 1) % beads.length]);
    bead.set(cantoo.PDFName.of("V"), beads[(i - 1 + beads.length) % beads.length]);
  });
  made.forEach((page, i) => {
    page.node.set(cantoo.PDFName.of("B"), doc.context.obj([beads[i]]));
    // /Annots: a page link, which can drag another page in the same way.
    const annot = doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [0, 0, 10, 10] }));
    doc.context.lookup(annot, cantoo.PDFDict).set(cantoo.PDFName.of("P"), page.ref);
    page.node.set(cantoo.PDFName.of("Annots"), doc.context.obj([annot]));
  });
  return await doc.save({ useObjectStreams: true });
}

/** The page's own drawing words, decoded — what the reader must still find on a cut page. */
async function pageWords(cantoo: typeof import("npm:@cantoo/pdf-lib@2.11.1"), bytes: Uint8Array, index: number): Promise<string> {
  const doc = await cantoo.PDFDocument.load(bytes);
  const contents = doc.getPage(index).node.Contents() as unknown as { get?: (i: number) => unknown };
  const stream = typeof contents?.get === "function" ? contents.get(0) : contents;
  const raw = doc.context.lookup(stream as never) as never;
  return new TextDecoder("latin1").decode(cantoo.decodePDFRawStream(raw).decode());
}

Deno.test("R8-04: a cut page keeps no /B or /Annots, so it is one page, not the whole book", async () => {
  const cantoo = await import("npm:@cantoo/pdf-lib@2.11.1");
  const bytes = await threadedManual();
  assert(bytes.length > 300_000, `the fixture must weigh enough to weigh a page: ${bytes.length} bytes`);

  // What the cutter did before R8-04: one page copied while its own links were still on it.
  const before = await cantoo.PDFDocument.load(bytes);
  const linked = await cantoo.PDFDocument.create();
  const [linkedPage] = await linked.copyPages(before, [0]);
  linked.addPage(linkedPage);
  const linkedBytes = await linked.save();
  assert(
    linkedBytes.length > bytes.length * 0.9,
    `the links alone carry the whole book (${linkedBytes.length} of ${bytes.length} bytes) — the fixture must show it`,
  );

  // The cutter now: the page alone, with its own words.
  const page1 = await extractPdfPage(bytes, 1);
  const cut = await cantoo.PDFDocument.load(page1);
  assertEquals(cut.getPageCount(), 1);
  assertEquals(cut.getPage(0).node.has(cantoo.PDFName.of("B")), false, "no article threads on the cut page");
  assertEquals(cut.getPage(0).node.has(cantoo.PDFName.of("Annots")), false, "no page links on the cut page");
  assertEquals(cut.getPage(0).getSize().width, 410, "it is page 1, not another page");
  assert(page1.length < bytes.length / 2, `one page is far smaller than the book: ${page1.length} of ${bytes.length}`);
  assert(page1.length < 250_000, `one page stays small enough to send to the reader: ${page1.length} bytes`);
  assert(/Tj/.test(await pageWords(cantoo, page1, 0)), "the page's own drawing words survive");
});

Deno.test("R8-04: the worker's page cutter drops the links too", async () => {
  const cantoo = await import("npm:@cantoo/pdf-lib@2.11.1");
  const bytes = await threadedManual();
  const cut = await pdfPageCutter(bytes);
  const page3 = await cut(3);
  const one = await cantoo.PDFDocument.load(page3);
  assertEquals(one.getPageCount(), 1);
  assertEquals(one.getPage(0).node.has(cantoo.PDFName.of("B")), false);
  assertEquals(one.getPage(0).node.has(cantoo.PDFName.of("Annots")), false);
  assertEquals(one.getPage(0).getSize().width, 430, "it is page 3");
  assert(page3.length < bytes.length / 2, `one page is far smaller than the book: ${page3.length} of ${bytes.length}`);
});
