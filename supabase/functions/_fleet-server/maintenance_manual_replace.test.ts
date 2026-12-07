/** 6 Dec 2026 — Batch A step A4: the re-place pass (`runReplacePass`). */
import { assertEquals } from "jsr:@std/assert@1";
import { REPLACE_MIN_BOOK_MS, runReplacePass } from "./maintenance_manual_replace.ts";

type Call = { name: string; args: Record<string, unknown> };

function fakeSupabase(due: Array<Record<string, unknown>>, opts: { bookError?: boolean } = {}) {
  const calls: Call[] = [];
  const supabase = {
    rpc(name: string, args: Record<string, unknown>) {
      calls.push({ name, args });
      if (name === "mm_replace_books_next") return Promise.resolve({ data: due, error: null });
      return Promise.resolve({ data: true, error: null });
    },
    from(_table: string) {
      let id = "";
      const q = {
        select: () => q,
        eq: (_c: string, v: string) => {
          id = v;
          return q;
        },
        maybeSingle: () =>
          Promise.resolve(opts.bookError ? { data: null, error: { message: "db down" } } : { data: { id, title: `book ${id}` }, error: null }),
      };
      return q;
    },
  };
  return { supabase: supabase as never, calls };
}

Deno.test("A4: picks the listed books, places each again and hands changed books to the decide step", async () => {
  const { supabase, calls } = fakeSupabase([
    { manual_id: "b1", tries: 1, books_left: 5 },
    { manual_id: "b2", tries: 1, books_left: 5 },
  ]);
  const placed: string[] = [];
  const res = await runReplacePass(
    { supabase, retick: (book) => Promise.resolve((placed.push(String(book.id)), book.id === "b1" ? 3 : 0)) },
    { deadline: Date.now() + 60_000 },
  );
  assertEquals(placed, ["b1", "b2"]);
  assertEquals(res, { books: 2, changed: 3, failed: 0, booksLeft: 5, stopped: null });
  // The try is counted by the pick itself (first call), before any book is touched.
  assertEquals(calls[0], { name: "mm_replace_books_next", args: { p_limit: 2 } });
  assertEquals(calls.slice(1), [
    { name: "mm_replace_book_done", args: { p_manual_id: "b1", p_changed: 3, p_error: null } },
    { name: "mm_replace_book_done", args: { p_manual_id: "b2", p_changed: 0, p_error: null } },
  ]);
});

Deno.test("A4: a book that fails stays on the list with its error; the next book still runs", async () => {
  const { supabase, calls } = fakeSupabase([{ manual_id: "b1", books_left: 2 }, { manual_id: "b2", books_left: 2 }]);
  const res = await runReplacePass(
    { supabase, retick: (book) => (book.id === "b1" ? Promise.reject(new Error("boom")) : Promise.resolve(1)) },
    { deadline: Date.now() + 60_000 },
  );
  assertEquals(res.failed, 1);
  assertEquals(res.books, 1);
  assertEquals(calls[1], { name: "mm_replace_book_done", args: { p_manual_id: "b1", p_changed: 0, p_error: "boom" } });
});

Deno.test("A4: no time left -> nothing is picked; time running out mid-way stops before the next book", async () => {
  const empty = fakeSupabase([{ manual_id: "b1" }]);
  const none = await runReplacePass({ supabase: empty.supabase, retick: () => Promise.resolve(1) }, { deadline: Date.now() + 1_000 });
  assertEquals(none.stopped, "time");
  assertEquals(empty.calls, []);

  let t = 0;
  const mid = fakeSupabase([{ manual_id: "b1" }, { manual_id: "b2" }]);
  const placed: string[] = [];
  const res = await runReplacePass(
    {
      supabase: mid.supabase,
      retick: (book) => {
        placed.push(String(book.id));
        t += 60_000; // the first book eats the time
        return Promise.resolve(0);
      },
    },
    { deadline: REPLACE_MIN_BOOK_MS + 1_000, now: () => t },
  );
  assertEquals(placed, ["b1"]);
  assertEquals(res.stopped, "time");
});

Deno.test("A4: nothing listed -> nothing happens", async () => {
  const { supabase, calls } = fakeSupabase([]);
  const res = await runReplacePass({ supabase, retick: () => Promise.resolve(1) }, { deadline: Date.now() + 60_000 });
  assertEquals(res, { books: 0, changed: 0, failed: 0, booksLeft: 0, stopped: null });
  assertEquals(calls.length, 1);
});
