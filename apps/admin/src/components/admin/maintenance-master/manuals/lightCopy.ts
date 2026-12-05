/**
 * R8-04 — a light, unlocked copy of a locked owner's manual, made in the browser before the file is sent.
 *
 * Why this exists (docs/manuals-self-running-audit.md §4, R8-04): Honda's books are locked against editing, and the
 * server cannot afford even one of them. Opening a Honda book there costs ~233 MB and ~9 s; cutting ONE page out of it
 * costs ~297 MB and 10.5 s, and the "one page" that came out was 27.9 MB — the whole book's shared images. The reason is
 * not the pictures or the fonts (a page's own are ~0.5 MB): every page carries an *article thread* link (`/B`) to the
 * page before and after it, and page links (`/Annots`) can do the same, so copying one page followed the chain through
 * the whole book.
 *
 * The copy, measured on the owner's files with the server's own library (`@cantoo/pdf-lib@2.11.1`): the 459-page Fit
 * goes from 233 MB / 9 s to open and 27.9 MB / 10.5 s per page, to 48 MB / 0.9 s to open and 0.5 MB / 0.9 s per page;
 * the copy's text is identical to the original on all 459 pages and it opens with no lock. Making the copy takes ~13 s
 * and ~340 MB — too much for the server, which cannot even open the original — so Dominion makes it and sends that.
 */
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { sha256Hex } from "./pdfTools";

/** The copy that goes to Roam's file store in place of a locked original. */
export type LightCopy = {
  /** The saved file: a plain byte array the browser can send as a request body. */
  bytes: Uint8Array<ArrayBuffer>;
  /** The copy's own SHA-256: the server checks the stored file against this one, never against the original's. */
  sha256: string;
  pageCount: number;
};

/**
 * Whether the browser's pdf.js says the file is locked: its metadata carries an `EncryptFilterName` (`Standard` for a
 * maker's book that opens with no password but forbids editing). Read from `getMetadata().info`, so a file pdf.js cannot
 * describe is simply not locked, and is sent as it is.
 */
export function isLockedPdf(info: Record<string, unknown> | null | undefined): boolean {
  return String(info?.EncryptFilterName ?? "").trim() !== "";
}

/**
 * Every /B and /Annots removed from every page, then every page copied into a new PDF: the page links are what made a
 * copy of one page carry the whole book.
 *
 * The copy keeps every page and every page's own words and figures (measured: 0 lines differ on the 459-page Fit), and
 * it opens with no lock. A file that needs a real password throws, and the caller sends the original as before.
 */
export async function makeLightCopy(source: ArrayBuffer | Uint8Array): Promise<LightCopy> {
  const doc = await PDFDocument.load(source, { password: "", updateMetadata: false });
  for (const page of doc.getPages()) {
    page.node.delete(PDFName.of("B"));
    page.node.delete(PDFName.of("Annots"));
  }
  const out = await PDFDocument.create();
  const pages = await out.copyPages(doc, doc.getPageIndices());
  for (const page of pages) out.addPage(page);
  // A fresh Uint8Array of exactly the saved bytes, so its buffer is the file's own and its hash is that file's hash.
  const bytes = new Uint8Array(await out.save({ useObjectStreams: true }));
  return { bytes, sha256: await sha256Hex(bytes.buffer), pageCount: out.getPageCount() };
}
