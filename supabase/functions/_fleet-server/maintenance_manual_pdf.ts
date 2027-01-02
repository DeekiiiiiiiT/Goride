/**
 * Step 3 — one page out of an owner's manual, with pdf-lib (pure JS, no native build).
 *
 * The manual is read once by the "uploaded" route to count its pages, and again by the worker, which cuts the
 * single page it is about to send. Only that page ever leaves the server, so Gemini sees one page at a time
 * and the answer can name the page it came from.
 */
// @cantoo/pdf-lib is a maintained copy of pdf-lib that can unlock a PDF. Many car makers' manuals are "locked"
// (encrypted with an empty open password): the browser opens them, but plain pdf-lib copied their scrambled bytes
// as they were, so every page it cut out came out blank (the 2019 Roomy book, 28 Nov 2026: 0 specs from 8 pages).
import { PDFDocument, PDFName, type PDFPage } from "npm:@cantoo/pdf-lib@2.11.1";
import { bookPageCutter, type BookPieces, BookPiecesError } from "./maintenance_manual_pdf_pieces.ts";

/** Upload limit for a manual (step 3 brief): 100 MB. */
export const MAX_MANUAL_BYTES = 100 * 1024 * 1024;

/** A page count we are willing to queue (an owner's manual is hundreds, not thousands of pages). */
export const MAX_MANUAL_PAGES = 4000;

export class PdfProblemError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PdfProblemError";
  }
}

async function loadPdf(bytes: Uint8Array): Promise<PDFDocument> {
  try {
    // An empty password opens a manual that is locked only against editing; its pages are unlocked as they load.
    return await PDFDocument.load(bytes, { ignoreEncryption: false, password: "", updateMetadata: false } as Parameters<typeof PDFDocument.load>[1]);
  } catch (err) {
    if (/encrypt|password/i.test(err instanceof Error ? err.message : String(err))) {
      throw new PdfProblemError("This PDF is locked with a password. Save an unlocked copy and upload that.");
    }
    throw new PdfProblemError("This file is not a PDF we can read. Upload the manual as a PDF.");
  }
}

/** How many pages the file really has. */
export async function countPdfPages(bytes: Uint8Array): Promise<number> {
  if (!bytes.length) throw new PdfProblemError("The uploaded file is empty.");
  const doc = await loadPdf(bytes);
  const pages = doc.getPageCount();
  if (pages < 1) throw new PdfProblemError("This PDF has no pages.");
  if (pages > MAX_MANUAL_PAGES) {
    throw new PdfProblemError(`This PDF has ${pages} pages, which is more than a manual should.`);
  }
  return pages;
}

/**
 * R8-04: a page that carries an article-thread link (`/B` — every page of a Honda book links to the page before and
 * after it) or a page annotation (`/Annots`, which can link the same way) drags the whole book into any copy of itself:
 * pdf-lib copies every page the link names, and with them the book's shared images. One Honda page cut out of a
 * 459-page book came to 27.9 MB at 297 MB and 10.5 s (docs/manuals-self-running-audit.md §4, R8-04). A page's own
 * figures are its content stream and its own fonts and pictures; the links say nothing about them, and the page is read
 * by a machine, so they are dropped before the page is copied.
 */
function dropPageLinks(page: PDFPage): void {
  page.node.delete(PDFName.of("B"));
  page.node.delete(PDFName.of("Annots"));
}

/**
 * Opens a manual ONCE and returns a cutter for its pages. extractPdfPage opens (and unlocks) the whole book for every
 * page; a pass that cuts many pages from one book uses this instead (Step 6 review R6-03: twenty whole-book opens in
 * one run went past the edge function's memory/CPU limit).
 */
export async function pdfPageCutter(bytes: Uint8Array): Promise<(pageNo: number) => Promise<Uint8Array>> {
  const doc = await loadPdf(bytes);
  const total = doc.getPageCount();
  return async (pageNo: number) => {
    if (!Number.isInteger(pageNo) || pageNo < 1 || pageNo > total) {
      throw new PdfProblemError(`This PDF has ${total} pages, so page ${pageNo} cannot be read.`);
    }
    const out = await PDFDocument.create();
    dropPageLinks(doc.getPage(pageNo - 1));
    const [copied] = await out.copyPages(doc, [pageNo - 1]);
    out.addPage(copied);
    return await out.save();
  };
}

/** One page as its own one-page PDF. `pageNo` is 1-based, as printed in the manual. */
export async function extractPdfPage(bytes: Uint8Array, pageNo: number): Promise<Uint8Array> {
  const doc = await loadPdf(bytes);
  const total = doc.getPageCount();
  if (!Number.isInteger(pageNo) || pageNo < 1 || pageNo > total) {
    throw new PdfProblemError(`This PDF has ${total} pages, so page ${pageNo} cannot be read.`);
  }
  const out = await PDFDocument.create();
  dropPageLinks(doc.getPage(pageNo - 1));
  const [copied] = await out.copyPages(doc, [pageNo - 1]);
  out.addPage(copied);
  return await out.save();
}

/** The biggest book the server may open whole: a bigger one takes more memory than an edge function has. */
export const MAX_WHOLE_OPEN_BYTES = 12 * 1024 * 1024;

/**
 * A cutter for a book in storage. Only the pieces a page needs are read, so the size of the book does not matter. A book
 * that cannot be read that way is opened whole when it is small enough, and refused in plain words when it is not.
 * A `BookStorageError` (storage did not answer) comes through as it is: the book is fine and can be tried again.
 */
export async function storedPageCutter(
  file: BookPieces,
  readWhole: () => Promise<Uint8Array>,
): Promise<(pageNo: number) => Promise<Uint8Array>> {
  let whole: Promise<(pageNo: number) => Promise<Uint8Array>> | null = null;
  const openWhole = async (why: unknown) => {
    if (!(why instanceof BookPiecesError)) throw why;
    console.warn("[maintenance-manuals] book not readable in pieces:", why.message);
    if (file.size > MAX_WHOLE_OPEN_BYTES) {
      throw new PdfProblemError("This PDF is built in a way Roam can't read at this size. Save a fresh copy of it and upload that.");
    }
    whole ??= readWhole().then(pdfPageCutter);
    return await whole;
  };
  let book: Awaited<ReturnType<typeof bookPageCutter>>;
  try {
    book = await bookPageCutter(file);
  } catch (err) {
    return await openWhole(err);
  }
  return async (pageNo) => {
    if (whole) return await (await whole)(pageNo);
    try {
      return await book.cut(pageNo);
    } catch (err) {
      if (err instanceof RangeError) throw new PdfProblemError(err.message);
      return await (await openWhole(err))(pageNo);
    }
  };
}
