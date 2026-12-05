/**
 * Step 6 item 4 (docs/manuals-self-running-audit.md §5): "maybe missed" is only a page that (a) read fine, (b) found
 * nothing, (c) prints a figure in its own text, and (d) was already read once more by the other reader. Everything else
 * is not a line, so a blank page never looks like a miss and a page nobody has re-read yet is not written off.
 */
import { describe, expect, it } from "vitest";
import { maybeMissedPages } from "./ManualDocumentPage";
import type { ManualPage } from "./manualsApi";

const page = (over: Partial<ManualPage>): ManualPage => ({
  pdf_page: 1,
  printed_page: 1,
  status: "done",
  attempts: 1,
  error: null,
  rows_found: 0,
  rows_dropped: null,
  ...over,
});

describe("the pages a book may have missed", () => {
  it("lists only the empty page that prints figures and was read once more", () => {
    const pages = [
      page({ pdf_page: 10, rows_found: 0, figure_words: true, empty_reread_at: "2026-12-04T17:00:00Z" }),
      page({ pdf_page: 11, rows_found: 0, figure_words: true, empty_reread_at: null }),
      page({ pdf_page: 12, rows_found: 0, figure_words: false, empty_reread_at: "2026-12-04T17:00:00Z" }),
      page({ pdf_page: 13, rows_found: 0, figure_words: null, empty_reread_at: null }),
      page({ pdf_page: 14, rows_found: 3, figure_words: true, empty_reread_at: "2026-12-04T17:00:00Z" }),
      page({ pdf_page: 15, rows_found: 0, figure_words: true, empty_reread_at: "2026-12-04T17:00:00Z", status: "failed" }),
    ];
    expect(maybeMissedPages(pages).map((p) => p.pdf_page)).toEqual([10]);
  });

  it("an empty list when nothing qualifies", () => {
    expect(maybeMissedPages([])).toEqual([]);
    // A page read before its row count was kept reads as empty (the same `coalesce(rows_found, 0) = 0` the database
    // uses to count the empty pages), so it can be a miss like any other.
    expect(maybeMissedPages([page({ rows_dropped: null })])).toEqual([]);
    expect(
      maybeMissedPages([page({ rows_found: null, figure_words: true, empty_reread_at: "2026-12-04T17:00:00Z" })]),
    ).toHaveLength(1);
  });
});
