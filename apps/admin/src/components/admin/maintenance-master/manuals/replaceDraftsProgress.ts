/**
 * "Re-check every book's cars" — the walk behind the button (S1-S5, docs/manuals-self-running-audit.md).
 *
 * The server re-places 20 books a call (`POST /maintenance-manuals/replace-all-drafts` returns how many are left), so
 * the button calls it until nothing is left. This module holds the loop and the plain words it shows, apart from the
 * screen, so both can be tested without a browser or a server.
 */

/** One call's answer. Every field is optional: an older server answers with fewer of them. */
export type ReplaceBatch = {
  books_done?: number;
  values_changed?: number;
  books_left?: number;
  next_after?: string | null;
  done?: boolean;
  failures?: Array<{ book: string; title: string; reason: string }>;
  message?: string;
};

/** What the run has done so far, and what is still to go. */
export type ReplaceRun = {
  books: number;
  changed: number;
  left: number;
  failures: string[];
  batches: number;
};

export const EMPTY_RUN: ReplaceRun = { books: 0, changed: 0, left: 0, failures: [], batches: 0 };

/** Add one call's numbers to the run. Pure. */
export function addBatch(run: ReplaceRun, batch: ReplaceBatch): ReplaceRun {
  const books = Math.max(0, Number(batch.books_done ?? 0));
  const changed = Math.max(0, Number(batch.values_changed ?? 0));
  const failures = (batch.failures ?? []).map((f) => `${f.title || f.book}: ${f.reason}`.trim());
  return {
    books: run.books + books,
    changed: run.changed + changed,
    // The server's own count is the truth for "left"; when it says nothing, keep what we had.
    left: batch.books_left == null ? run.left : Math.max(0, Number(batch.books_left)),
    failures: [...run.failures, ...failures],
    batches: run.batches + 1,
  };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Progress in plain words, while it is running. */
export function progressText(run: ReplaceRun): string {
  if (!run.batches) return "Re-checking the books…";
  if (run.left <= 0) return doneText(run);
  return `Re-checking: ${plural(run.books, "book")} done, ${plural(run.changed, "value")} changed. ${plural(run.left, "book")} still to go.`;
}

/** The result in plain words, when nothing is left. */
export function doneText(run: ReplaceRun): string {
  const head = `Every book is re-checked. ${plural(run.books, "book")}, ${plural(run.changed, "value")} changed.`;
  if (!run.failures.length) return head;
  return `${head} ${plural(run.failures.length, "book")} could not be read: ${run.failures.join("; ")}.`;
}

/** What went wrong, in plain words (the screen shows this instead of a pop-up). */
export function failedText(run: ReplaceRun, error: unknown): string {
  const reason = error instanceof Error && error.message ? error.message : "That did not work. Please try again.";
  return run.books
    ? `${plural(run.books, "book")} re-checked, ${plural(run.changed, "value")} changed, then it stopped: ${reason}`
    : `The books could not be re-checked: ${reason}`;
}

/**
 * Call the server until nothing is left. `call` is injected so the loop is testable; the screen passes the real API
 * call and shows each step with `onProgress`. Never loops on the same cursor, and stops after `maxBatches` as a
 * last-resort guard (a server that keeps claiming work without moving on cannot trap the tab).
 */
export async function replaceEveryBook(
  call: (after: string | null) => Promise<ReplaceBatch>,
  onProgress: (run: ReplaceRun) => void,
  opts?: { maxBatches?: number },
): Promise<ReplaceRun> {
  const maxBatches = Math.max(1, opts?.maxBatches ?? 200);
  let run: ReplaceRun = { books: 0, changed: 0, left: 0, failures: [], batches: 0 };
  let after: string | null = null;
  for (let i = 0; i < maxBatches; i += 1) {
    const batch = await call(after);
    run = addBatch(run, batch);
    onProgress(run);
    // Nothing left, or the server did not move the cursor on: either way this is the end of the walk.
    if (batch.done || (batch.books_left ?? 0) <= 0) break;
    if (!batch.next_after || batch.next_after === after) break;
    after = batch.next_after;
  }
  return run;
}
