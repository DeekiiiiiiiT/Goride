/**
 * Sending the batch (finding 7, R8; finding 5's last guard).
 *
 * Only `/Ready/` rows are sent, in list order, 2 at a time — and the snapshot is taken when `run()` is called, so a
 * batch can upload the rows that are ready now while other files are still being read. A row that is not ready is
 * skipped, never blocking; a failed row keeps its own reason and `Try again`.
 *
 * `upload` is injected and returns what `uploadManual` returns. If the server answers 409 `FILE_ALREADY_ON_FILE`
 * (two people uploaded the same file at once), the row lands on that library book instead of "Reading now".
 */
import type { OnFileManual } from "../manualsApi";
import {
  applyLibrary,
  markAlreadyOnFile,
  markNotSent,
  markUploaded,
  markUploading,
  uploadableRows,
  type BatchRow,
} from "./rowStatus";

/** What `uploadManual` answers: a new book, or the one already in the library. */
export type UploadResult = { manualId: string | null; alreadyOnFile: boolean; existing: OnFileManual | null };

export type UploadQueueDeps = {
  upload: (row: BatchRow) => Promise<UploadResult>;
};

export type UploadQueue = {
  run: () => Promise<void>;
  /** `Try again` on one row that was not sent. */
  retry: (rowId: string) => Promise<void>;
  /** Rows sending right now (1 at most). */
  active: () => number;
};

// R8-05g: one book at a time. Two 303-page Honda books saved at the same moment ran fleet-ops out of memory
// ("Memory limit exceeded", both /uploaded calls 546, 4 Dec 22:35 UTC).
const DEFAULT_CONCURRENCY = 1;

const plain = (err: unknown): string =>
  err instanceof Error && err.message ? err.message : "The PDF could not be sent. Please try again.";

export function createUploadQueue(
  rows: BatchRow[],
  deps: UploadQueueDeps,
  opts: { concurrency?: number } = {},
): UploadQueue {
  const concurrency = Math.max(1, Math.min(Math.floor(opts.concurrency ?? DEFAULT_CONCURRENCY), 5));
  let inFlight = 0;
  let running: Promise<void> | null = null;

  async function send(row: BatchRow): Promise<void> {
    inFlight += 1;
    markUploading(row);
    try {
      const result = await deps.upload(row);
      if (result.alreadyOnFile) {
        if (result.existing) applyLibrary(row, result.existing);
        else markAlreadyOnFile(row);
        return;
      }
      markUploaded(row);
    } catch (err) {
      markNotSent(row, plain(err));
    } finally {
      inFlight -= 1;
    }
  }

  return {
    run() {
      if (running) return running;
      // The rows that are ready NOW: the rest of the batch (still reading, or needing an answer) is not waited for.
      const queue = uploadableRows(rows);
      let cursor = 0;
      const worker = async () => {
        for (;;) {
          const index = cursor;
          cursor += 1;
          if (index >= queue.length) return;
          await send(queue[index]);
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
      if (!row || row.status !== "not_sent") return;
      await send(row);
    },
    active() {
      return inFlight;
    },
  };
}
