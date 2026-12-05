/**
 * Reading the batch (finding 2, R2, R3).
 *
 * Each file goes through one fixed order: open the PDF and hash it → in-batch duplicate check → on-file → only then
 * the page text, pictures and the AI read (`identify`). A duplicate stops before the AI read, so it costs nothing.
 * A file counts as "already in this list" only while the row that claimed it is still in the list (BU-ENG-14).
 * Three files read at once, never more; one failure is one row and never stops the others.
 *
 * The expensive parts are injected (`readPdf`, `onFile`, `identify`) so the queue is pure in a test: no browser, no
 * network. The screen passes the real pdfTools + manualsApi calls.
 */
import type { OnFileAnswer } from "../manualsApi";
import type { ReadOutcome } from "../identifyFile";
import type { VehicleCatalogRecord } from "../../../../../types/vehicleCatalog";
import type { BatchFile } from "./batchFiles";
import {
  applyIdentify,
  applyLibrary,
  applyNavigation,
  applyNotAManual,
  markCouldNotRead,
  markDuplicateInBatch,
  markReading,
  type BatchRow,
} from "./rowStatus";

export type PdfRead = {
  pageCount: number;
  sha256: string;
  /** Close the browser's PDF handle as soon as this row's own check is done. */
  close?: () => void;
};

export type ReadQueueDeps = {
  readPdf: (file: BatchFile) => Promise<PdfRead>;
  /** `POST /maintenance-manuals/on-file`, for one file's hash. */
  onFile: (hashes: string[]) => Promise<OnFileAnswer[]>;
  /** The page text, the pictures and one identify call — only reached when the file is not already on file. A
   * navigation book comes back with `navigation: true` and no reader answer (BU-ENG-23). */
  identify: (row: BatchRow, pdf: PdfRead) => Promise<ReadOutcome>;
  /**
   * The catalogue rows the screen already holds. BU-ENG-51: a row's "Built …" line is the run of the catalogue car its
   * first 型式 code names, so the read needs them; an empty list simply keeps the book's own first edition.
   */
  catalog?: () => VehicleCatalogRecord[];
  /**
   * R9-3: the cars this book can fill, asked of the server as soon as the read gives an answer. Optional: a caller that
   * passes none (an older screen, or a test) leaves the row exactly as it was. A failure here never fails the read —
   * the preview is information, never the book.
   */
  scope?: (row: BatchRow) => Promise<void>;
  onChange?: (row: BatchRow) => void;
};

export type ReadQueue = {
  run: () => Promise<void>;
  /** `Try again` on one failed row: re-reads that row only. */
  retry: (rowId: string) => Promise<void>;
  /** Rows in the queue right now (3 at most). */
  active: () => number;
};

const DEFAULT_CONCURRENCY = 3;

export function createReadQueue(
  rows: BatchRow[],
  deps: ReadQueueDeps,
  opts: { concurrency?: number } = {},
): ReadQueue {
  const concurrency = Math.max(1, Math.min(Math.floor(opts.concurrency ?? DEFAULT_CONCURRENCY), 10));
  /** Hash → the row that first claimed it in this batch (the in-batch duplicate check); stale once that row is gone. */
  const seen = new Map<string, string>();
  let inFlight = 0;
  let running: Promise<void> | null = null;

  const notify = (row: BatchRow) => deps.onChange?.(row);

  /**
   * The row that holds this file, when it is still in the list. A row that left the list holds nothing any more, so
   * its file is free to be read again (BU-ENG-14). Checked against the shared `rows` array, so every way a row leaves
   * the list (Remove, or anything else that drops rows) frees its file at the root.
   */
  function holderOf(hash: string): string | null {
    const holder = seen.get(hash) ?? null;
    if (!holder) return null;
    if (rows.some((one) => one.id === holder)) return holder;
    seen.delete(hash);
    return null;
  }

  async function process(row: BatchRow): Promise<void> {
    inFlight += 1;
    markReading(row, { step: "opening" });
    notify(row);
    let pdf: PdfRead | null = null;
    try {
      pdf = await deps.readPdf(row.file);
      row.sha256 = pdf.sha256;
      row.pageCount = pdf.pageCount;
      markReading(row, { step: "finding" });
      notify(row);

      // Only a copy whose first row is still in the list is "already in this list"; a removed row's file reads again.
      const claimedBy = holderOf(pdf.sha256);
      if (claimedBy && claimedBy !== row.id) {
        // BU-ENG-47: the copy names the row it is the same file as, so the screen never says "already in library" for a
        // file the library has never seen.
        markDuplicateInBatch(row, rows.find((one) => one.id === claimedBy) ?? null);
        notify(row);
        return;
      }
      seen.set(pdf.sha256, row.id);

      const answer = (await deps.onFile([pdf.sha256])).find(
        (item) => String(item.file_sha256 ?? "").toLowerCase() === pdf?.sha256.toLowerCase(),
      );
      // A book whose earlier upload never finished sending its file (row "reading", no page job) is not a library
      // book: `upload-url` reuses that row, so this file is read and can be uploaded normally (P-1).
      if (answer?.manual && !answer.manual.unfinished) {
        applyLibrary(row, answer.manual);
        notify(row);
        return;
      }
      // BU-ENG-66: the library has this file as a row that never finished its upload (no page job). It is read again
      // and uploaded normally; the row says why, so a second read is never a silent surprise. `upload-url` reuses it.
      if (answer?.manual?.unfinished) row.restart = true;

      const outcome = await deps.identify(row, pdf);
      // A file that is not a car manual at all keeps its own kind in the list: never read for values, never sent, never
      // placed. It is not an error and has no override (owner, 4 Dec).
      if (outcome.notManual) {
        applyNotAManual(row, pdf.pageCount, outcome.notManual);
      } else if (outcome.navigation) {
        // A navigation / multimedia book is not an owner's manual and holds no maintenance values: it keeps its own
        // status in the list, and nothing is sent or placed (BU-ENG-23).
        applyNavigation(row, pdf.pageCount);
      } else if (outcome.result) {
        // R9-2: the facts the read found travel with the answer, so the upload sends the same record.
        applyIdentify(row, outcome.result, outcome.specifications, deps.catalog?.() ?? [], outcome.facts);
        notify(row);
        // R9-3: "Cars this book can fill", shown under the row before it is sent.
        await deps.scope?.(row);
      }
      notify(row);
    } catch (err) {
      // A hash that never became a book must not make this row's own retry look like a duplicate of itself.
      if (row.sha256 && seen.get(row.sha256) === row.id && !row.book) seen.delete(row.sha256);
      const message = err instanceof Error && err.message ? err.message : "This file could not be read.";
      // A file the PDF reader refuses (not really a PDF, damaged, locked) fails the same way again: no retry
      // (finding 14). Anything else (the network, the reader) is worth trying again.
      const refusal = Boolean((err as { refusal?: boolean } | null)?.refusal);
      markCouldNotRead(row, message, !refusal);
      notify(row);
    } finally {
      try {
        pdf?.close?.();
      } catch {
        // The handle was already closed; nothing to do.
      }
      inFlight -= 1;
    }
  }

  return {
    run() {
      if (running) return running;
      const queue = rows.filter((row) => row.status === "waiting");
      let cursor = 0;
      const worker = async () => {
        for (;;) {
          const index = cursor;
          cursor += 1;
          if (index >= queue.length) return;
          await process(queue[index]);
        }
      };
      const workers = Array.from({ length: Math.min(concurrency, queue.length) }, () => worker());
      running = Promise.all(workers).then(() => {
        running = null;
      });
      return running;
    },
    async retry(rowId: string) {
      const row = rows.find((one) => one.id === rowId);
      if (!row) return;
      row.canRetry = false;
      row.reason = "";
      await process(row);
    },
    active() {
      return inFlight;
    },
  };
}
