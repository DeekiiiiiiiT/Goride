/**
 * 6 Dec 2026 — Batch A step A4: the re-place pass.
 *
 * A couple of books a minute, the worker places a book's WAITING values again with today's rules and today's car list
 * (`retickDrafts`: draft rows only, the owner's own ticks frozen, no page read, no model call). The list is
 * `mm_replace_book_todo`; `mm_replace_books_next` counts the try BEFORE the work, so a run that dies still counts and a
 * book can never block the line. A book whose values changed is handed to the decide step, which puts values live only
 * through its usual tests.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

/** Books placed again per worker run: a few a minute, never a walk of the library. */
export const REPLACE_BOOKS_PER_RUN = 2;
/** A book is only started with this much time left (one book is a few seconds: no PDF, no model). */
export const REPLACE_MIN_BOOK_MS = 8_000;

export type ReplaceDeps = {
  supabase: SupabaseClient;
  /** Places one book's waiting values again; returns how many rows changed. */
  retick: (book: Record<string, unknown>) => Promise<number>;
};

export type ReplaceResult = { books: number; changed: number; failed: number; booksLeft: number; stopped: string | null };

export async function runReplacePass(
  deps: ReplaceDeps,
  opts: { deadline: number; books?: number; now?: () => number },
): Promise<ReplaceResult> {
  const now = opts.now ?? (() => Date.now());
  const result: ReplaceResult = { books: 0, changed: 0, failed: 0, booksLeft: 0, stopped: null };
  if (opts.deadline - now() < REPLACE_MIN_BOOK_MS) {
    result.stopped = "time";
    return result;
  }

  const { data: due, error } = await deps.supabase.rpc("mm_replace_books_next", {
    p_limit: Math.max(1, Math.min(opts.books ?? REPLACE_BOOKS_PER_RUN, 10)),
  });
  if (error) throw new Error(`mm_replace_books_next: ${error.message ?? String(error)}`);
  const ids = (Array.isArray(due) ? due : []).map((r: Record<string, unknown>) => String(r.manual_id ?? "")).filter(Boolean);
  result.booksLeft = Array.isArray(due) && due.length ? Number((due[0] as Record<string, unknown>).books_left ?? 0) : 0;

  for (const id of ids) {
    if (opts.deadline - now() < REPLACE_MIN_BOOK_MS) {
      // The try is counted; the book comes round again next minute.
      result.stopped = "time";
      break;
    }
    try {
      const { data: book, error: bookError } = await deps.supabase.from("maintenance_manual").select("*").eq("id", id).maybeSingle();
      if (bookError) throw bookError;
      const changed = book ? await deps.retick(book as Record<string, unknown>) : 0;
      const { error: doneError } = await deps.supabase.rpc("mm_replace_book_done", { p_manual_id: id, p_changed: changed, p_error: null });
      if (doneError) throw doneError;
      result.books += 1;
      result.changed += changed;
    } catch (err) {
      result.failed += 1;
      const message = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err);
      console.error("[maintenance-manual-replace] book not placed", id, message);
      await deps.supabase.rpc("mm_replace_book_done", { p_manual_id: id, p_changed: 0, p_error: message })
        .then(() => undefined, () => undefined);
    }
  }
  return result;
}
