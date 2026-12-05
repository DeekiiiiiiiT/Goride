/**
 * "Re-check every book's cars" — the walk behind the button (S1-S5, docs/manuals-self-running-audit.md).
 *
 * The server re-places 20 books a call and says how many are left, so the button must call it until 0 and show the
 * count in plain words without a pop-up. These tests hold the loop that to that promise: it adds each call's numbers,
 * moves the cursor, stops when nothing is left, and cannot spin on one book.
 */
import { describe, expect, it } from "vitest";
import { addBatch, doneText, failedText, progressText, replaceEveryBook, type ReplaceBatch, type ReplaceRun } from "./replaceDraftsProgress";

const run = (over: Partial<ReplaceRun> = {}): ReplaceRun => ({ books: 0, changed: 0, left: 0, failures: [], batches: 0, ...over });

describe("addBatch", () => {
  it("adds books and changed values, keeps the server's books_left, and collects failed books", () => {
    const next = addBatch(run({ books: 20, changed: 5, left: 8, batches: 1 }), {
      books_done: 20,
      values_changed: 3,
      books_left: 5,
      failures: [{ book: "b1", title: "Hiace 2017", reason: "the book could not be read" }],
    });
    expect(next.books).toBe(40);
    expect(next.changed).toBe(8);
    expect(next.left).toBe(5);
    expect(next.batches).toBe(2);
    expect(next.failures).toEqual(["Hiace 2017: the book could not be read"]);
  });

  it("an older answer without books_left leaves the count as it was", () => {
    expect(addBatch(run({ left: 12 }), { books_done: 1 }).left).toBe(12);
  });

  it("a failure with no title falls back to its id, and negative numbers never shrink the run", () => {
    const next = addBatch(run(), { books_done: -3, values_changed: -1, failures: [{ book: "book-1", title: "", reason: "boom" }] });
    expect(next.books).toBe(0);
    expect(next.changed).toBe(0);
    expect(next.failures).toEqual(["book-1: boom"]);
  });
});

describe("the words shown on the screen", () => {
  it("progress says what is done and what is left, in books and values", () => {
    const text = progressText(run({ books: 120, changed: 640, left: 428, batches: 6 }));
    expect(text).toContain("120 books done");
    expect(text).toContain("640 values changed");
    expect(text).toContain("428 books still to go");
  });

  it("one book and one value read as singular", () => {
    const text = progressText(run({ books: 1, changed: 1, left: 1, batches: 1 }));
    expect(text).toContain("1 book done");
    expect(text).toContain("1 value changed");
    expect(text).toContain("1 book still to go");
  });

  it("before the first answer it says it is re-checking", () => {
    expect(progressText(run())).toBe("Re-checking the books…");
  });

  it("done says every book is re-checked and names the books that could not be read", () => {
    expect(doneText(run({ books: 548, changed: 1300 }))).toBe("Every book is re-checked. 548 books, 1300 values changed.");
    const withFailures = doneText(run({ books: 548, changed: 1300, failures: ["Hiace 2017: boom"] }));
    expect(withFailures).toContain("1 book could not be read");
    expect(withFailures).toContain("Hiace 2017: boom");
  });

  it("a stop mid-walk keeps what was done and says why it stopped", () => {
    const text = failedText(run({ books: 40, changed: 90 }), new Error("The server said no."));
    expect(text).toContain("40 books re-checked");
    expect(text).toContain("90 values changed");
    expect(text).toContain("The server said no.");
    expect(failedText(run(), new Error("offline"))).toContain("The books could not be re-checked: offline");
  });
});

describe("replaceEveryBook", () => {
  it("calls again with the cursor the last answer returned, until nothing is left", async () => {
    const answers: ReplaceBatch[] = [
      { books_done: 20, values_changed: 5, books_left: 5, next_after: "book-20", done: false },
      { books_done: 5, values_changed: 1, books_left: 0, next_after: "book-25", done: true },
    ];
    const cursors: Array<string | null> = [];
    const seen: ReplaceRun[] = [];
    const result = await replaceEveryBook(
      async (after) => {
        cursors.push(after);
        return answers[cursors.length - 1];
      },
      (r) => seen.push(r),
    );
    expect(cursors).toEqual([null, "book-20"]);
    expect(result.books).toBe(25);
    expect(result.changed).toBe(6);
    expect(result.left).toBe(0);
    // The screen was told after every call, so progress is visible while it runs.
    expect(seen.map((r) => r.books)).toEqual([20, 25]);
  });

  it("stops when the server does not move the cursor on (it can never spin on one book)", async () => {
    let calls = 0;
    const result = await replaceEveryBook(
      async () => {
        calls += 1;
        return { books_done: 20, values_changed: 0, books_left: 100, next_after: "book-20", done: false };
      },
      () => {},
    );
    // First call: null -> book-20 (a real step). Second call repeats book-20, so the walk stops there.
    expect(calls).toBe(2);
    expect(result.books).toBe(40);
    expect(result.left).toBe(100);
  });

  it("stops on an older answer that carries no books_left and no books_done", async () => {
    let calls = 0;
    const result = await replaceEveryBook(async () => {
      calls += 1;
      return {};
    }, () => {});
    expect(calls).toBe(1);
    expect(result.left).toBe(0);
  });

  it("is capped, so a server that always claims more work cannot trap the tab", async () => {
    let calls = 0;
    await replaceEveryBook(
      async () => {
        calls += 1;
        return { books_done: 1, values_changed: 0, books_left: 999, next_after: `book-${calls}`, done: false };
      },
      () => {},
      { maxBatches: 5 },
    );
    expect(calls).toBe(5);
  });

  it("a failed call is thrown to the caller with the run so far intact in its progress", async () => {
    const seen: ReplaceRun[] = [];
    await expect(
      replaceEveryBook(async (after) => {
        if (after) throw new Error("The server said no.");
        return { books_done: 20, values_changed: 2, books_left: 3, next_after: "book-20", done: false };
      }, (r) => seen.push(r)),
    ).rejects.toThrow("The server said no.");
    expect(seen).toHaveLength(1);
    expect(seen[0].books).toBe(20);
  });
});
