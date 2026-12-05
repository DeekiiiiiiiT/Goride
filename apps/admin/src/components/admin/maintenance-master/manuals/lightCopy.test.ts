/**
 * R8-04 — the light copy Dominion makes of a locked owner's manual before sending it.
 *
 * The book is built in the test (no manuals in the repo): `pages` pages, each with its own words, optionally every page
 * carrying the article-thread (`/B`) and page-link (`/Annots`) entries a Honda book has, and optionally locked the way a
 * maker's book is locked — it opens with no password but forbids editing.
 */
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { PDFArray, PDFDict, PDFDocument, PDFName, StandardFonts, decodePDFRawStream, type PDFPage } from "@cantoo/pdf-lib";
import { isLockedPdf, makeLightCopy } from "./lightCopy";

const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(Buffer.from(bytes)).digest("hex");

/** A made-up book. Page `i` is `400 + i * 10` points wide, so a page can be told apart. */
async function madeUpBook(opts: { pages?: number; locked?: boolean; links?: boolean } = {}): Promise<Uint8Array> {
  const { pages = 3, locked = false, links = false } = opts;
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const made: PDFPage[] = [];
  for (let i = 1; i <= pages; i++) {
    const page = doc.addPage([400 + i * 10, 595]);
    page.drawText(`Maintenance table page ${i}`, { x: 40, y: 520, size: 14, font });
    made.push(page);
  }
  if (links) {
    // Every page links to the page before and after it, as the owner's Honda books do.
    const beads = made.map(() => doc.context.register(doc.context.obj({})));
    beads.forEach((ref, i) => {
      const bead = doc.context.lookup(ref, PDFDict);
      bead.set(PDFName.of("P"), made[i].ref);
      bead.set(PDFName.of("N"), beads[(i + 1) % beads.length]);
      bead.set(PDFName.of("V"), beads[(i - 1 + beads.length) % beads.length]);
    });
    made.forEach((page, i) => {
      page.node.set(PDFName.of("B"), doc.context.obj([beads[i]]));
      const annot = doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [0, 0, 10, 10] }));
      doc.context.lookup(annot, PDFDict).set(PDFName.of("P"), page.ref);
      page.node.set(PDFName.of("Annots"), doc.context.obj([annot]));
    });
  }
  if (locked) doc.encrypt({ userPassword: "", ownerPassword: "maker-only", permissions: { modifying: false } });
  return await doc.save();
}

/** One page's own drawing instructions, decoded (the words on it). */
function pageContent(doc: PDFDocument, index: number): Uint8Array {
  const contents = doc.getPage(index).node.Contents();
  const stream = contents && "get" in (contents as object) ? (contents as PDFArray).get(0) : contents;
  const raw = doc.context.lookup(stream as never) as never;
  return decodePDFRawStream(raw).decode();
}

describe("isLockedPdf", () => {
  it("reads pdf.js's EncryptFilterName: a locked book says Standard, an unlocked one says nothing", () => {
    expect(isLockedPdf({ EncryptFilterName: "Standard" })).toBe(true);
    expect(isLockedPdf({ EncryptFilterName: "  Standard " })).toBe(true);
    expect(isLockedPdf({})).toBe(false);
    expect(isLockedPdf({ EncryptFilterName: "" })).toBe(false);
    expect(isLockedPdf(null)).toBe(false);
    expect(isLockedPdf(undefined)).toBe(false);
  });
});

describe("makeLightCopy", () => {
  it("keeps every page and every page's own words", async () => {
    const original = await madeUpBook({ pages: 4 });
    const source = await PDFDocument.load(original);
    const copy = await makeLightCopy(original);
    const made = await PDFDocument.load(copy.bytes);

    expect(copy.pageCount).toBe(4);
    expect(made.getPageCount()).toBe(4);
    for (let index = 0; index < 4; index += 1) {
      expect(copy.bytes.length).toBeGreaterThan(0);
      expect(pageContent(made, index)).toEqual(pageContent(source, index));
      expect(made.getPage(index).getSize().width).toBe(410 + index * 10);
    }
  });

  it("carries no /B article threads and no /Annots page links, which is what made one page the whole book", async () => {
    const original = await madeUpBook({ pages: 3, links: true });
    const source = await PDFDocument.load(original);
    // The fixture really has them, so the check below means something.
    expect(source.getPages().every((page) => page.node.has(PDFName.of("B")))).toBe(true);
    expect(source.getPages().every((page) => page.node.has(PDFName.of("Annots")))).toBe(true);

    const copy = await makeLightCopy(original);
    const made = await PDFDocument.load(copy.bytes);
    for (const page of made.getPages()) {
      expect(page.node.has(PDFName.of("B"))).toBe(false);
      expect(page.node.has(PDFName.of("Annots"))).toBe(false);
    }
    expect(made.getPageCount()).toBe(3);
  });

  it("opens a locked book and saves an unlocked copy of it", async () => {
    const original = await madeUpBook({ pages: 2, locked: true });
    const copy = await makeLightCopy(original);

    // No password and no lock: this is the file the server can open in its place.
    const made = await PDFDocument.load(copy.bytes);
    expect(made.isEncrypted).toBe(false);
    expect(made.getPageCount()).toBe(2);
    expect(new TextDecoder("latin1").decode(pageContent(made, 0))).toMatch(/Tj/);
  });

  it("answers the hash of the copy's own file, which is what the server checks", async () => {
    const original = await madeUpBook({ pages: 2 });
    const copy = await makeLightCopy(original);
    expect(copy.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(copy.sha256).toBe(sha256(copy.bytes));
    // The copy is a new file, not the one the owner chose.
    expect(copy.sha256).not.toBe(sha256(original));
  });
});
