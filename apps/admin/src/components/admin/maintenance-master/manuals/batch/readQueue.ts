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
import type { IdentifyResult, OnFileAnswer } from "../manualsApi";
import type { BatchFile } from "./batchFiles";
import {
  applyIdentify,
  applyLibrary,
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
  /** The page text, the pictures and one identify call — only reached when the file is not already on file. */
  identify: (row: BatchRow, pdf: PdfRead) => Promise<IdentifyResult>;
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
        markDuplicateInBatch(row);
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

      const result = await deps.identify(row, pdf);
      applyIdentify(row, result);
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
