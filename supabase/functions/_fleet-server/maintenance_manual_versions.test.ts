/**
 * Step E (E-1) — the paced version-page pass, its page finder and its version-only read.
 *
 * The tests prove the three promises the pass makes: it reads ONLY the version page, it saves what the page printed with
 * that page, and it stamps the book so a book that prints no table is never paid for twice. The database half (the rows
 * saved with their page, the stamp, the 4WD car with that row's engine) is proved by supabase/tests/mm_waiting_stepE_CHECK.sql.
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  buildVersionPagePrompt,
  codeTokensIn,
  findVersionPages,
  type HuntNotes,
  VERSION_MIN_NEW_PAGES,
  VERSION_PAGE_PROBES,
  PageNotSavedError,
  pagesAfterEvidence,
  parseVersionPage,
  runVersionPagePass,
  VERSION_PAGES_PER_BOOK,
  versionPageCandidates,
  versionPageScore,
  versionPageWords,
  versionRowPayload,
  type VersionPassDeps,
} from "./maintenance_manual_versions.ts";

const MANUAL = "11111111-1111-4111-8111-111111111111";

const VERSION_PAGE = [
  "主要諸元",
  "型式 NCP58G NCP59G ZZE122",
  "エンジン型式 1NZ-FE 1NZ-FE 1ZZ-FE",
  "排気量 1,496 1,496 1,795",
  "駆動方式 2WD 4WD 2WD",
  "変速機 AT MT AT",
  "燃料 ガソリン ガソリン ガソリン",
].join("\n");

const INTERVAL_PAGE = [
  "メンテナンスデータ",
  "オイル交換 5,000km または 6ヶ月",
  "タイヤローテーション 10,000km",
  "寒冷地仕様の車両はヒーターを確認する。",
].join("\n");

/* ---------------------------------------------------------------------------------------------------------------- */

Deno.test("the version-page words: a 型式 table matches; an interval page and prose never do", () => {
  assertEquals(versionPageWords(VERSION_PAGE), true);
  assertEquals(versionPageWords(INTERVAL_PAGE), false);
  // A page that only MENTIONS specifications (no table, no codes) is not the book's version table.
  assertEquals(versionPageWords("Cold-weather specification vehicles: 1 item"), false);
  assertEquals(versionPageWords(""), false);
  assertEquals(versionPageWords(null), false);
  // "仕様" alone needs three codes; the strong heading needs two.
  assertEquals(versionPageWords("仕様 GK5 GR1"), false);
  assertEquals(versionPageWords("仕様 GK5 GR1 GP5"), true);
  assertEquals(codeTokensIn(VERSION_PAGE) >= 3, true);
});

Deno.test("the candidates: the pages the book marks come first, deduped, inside the book, capped", () => {
  const pages = versionPageCandidates({
    spec_pages: [240, 241],
    book_pages: [240, 5, 6, 7],
    page_from: 5,
    page_count: 300,
  });
  assertEquals(pages.slice(0, 2), [240, 241]);
  assertEquals(pages[2], 5);
  assertEquals(new Set(pages).size, pages.length);
  // Nothing outside the book, and never more than the probe cap.
  const capped = versionPageCandidates({ spec_pages: [500], book_pages: [], page_from: 1, page_count: 300 }, 6);
  assertEquals(capped.length, 6);
  assertEquals(capped.includes(500), false);
});

Deno.test("the finder measures pages for free and answers the ones that print a version table", async () => {
  const asked: number[] = [];
  const found = await findVersionPages({
    candidates: [3, 4, 5, 6],
    textOfPage: async (pageNo) => {
      asked.push(pageNo);
      if (pageNo === 5) return VERSION_PAGE;
      if (pageNo === 6) return INTERVAL_PAGE;
      return "";
    },
  });
  assertEquals(found.pages, [5]);
  assertEquals(found.probed, 4);
  // A book whose pages have no text layer at all is a scanned book: no page is "found" from its text.
  const scanned = await findVersionPages({
    candidates: [3, 4],
    textOfPage: async () => "",
  });
  assertEquals(scanned.pages, []);
  assertEquals(scanned.typed, false);
});

Deno.test("the prompt asks for version rows ONLY, and names the page", () => {
  const prompt = buildVersionPagePrompt({ pageNo: 12, manualTitle: "Honda Fit", market: "JP" });
  assertEquals(prompt.includes("VERSION ROWS ONLY"), true);
  assertEquals(prompt.includes("Do not return capacities"), true);
  assertEquals(prompt.includes("page 12 of Honda Fit"), true);
  assertEquals(prompt.includes('"type_codes"'), true);
  assertEquals(prompt.includes("never 1.5"), true);
});

Deno.test("the answer is read as version rows: real codes only, its own page, a cap", () => {
  const rows = parseVersionPage(
    {
      type_codes: [
        { code: "NCP58G", engine: "1NZ-FE", engine_cc: 1496, drive: "2WD", gearbox: "AT", fuel: "ガソリン" },
        { code: "ZZE122", engine: "1ZZ-FE", engine_cc: "1.8", drive: "4WD", gearbox: "MT" },
        // A bare word is never a 型式 code, and a grade is never one either.
        { code: "G", engine: "1NZ-FE" },
        { code: "Grade", engine: "1NZ-FE" },
      ],
    },
    40,
  );
  assertEquals(rows.length, 2);
  assertEquals(rows[0].code, "NCP58G");
  assertEquals(rows[0].page, 40);
  // "1.8" printed as litres is 1800 cc, never 1.8.
  assertEquals(rows[1].engineCc, 1800);
  assertEquals(rows[1].drive, "4WD");
  assertEquals(rows[1].gearbox, "mt");

  // No table printed: an empty answer, never a guessed row.
  assertEquals(parseVersionPage({ type_codes: [] }, 7), []);
});

Deno.test("a parsed row reaches the database saver in the shape it keeps (kind-sized, page included)", () => {
  const payload = versionRowPayload(parseVersionPage(
    { type_codes: [{ code: "GK5", engine: "L15Z", engine_cc: 1496, drive: "4WD", gearbox: "MT", fuel: "ガソリン", page: 21 }] },
    21,
  ));
  assertEquals(payload, [{
    code: "GK5",
    engine: "L15Z",
    engine_cc: 1496,
    drive: "4WD",
    gearbox: "mt",
    fuel: "ガソリン",
    page: 21,
    body: [],
    grade: null,
  }]);
});

/* ----------------------------------------------------------------------------------------------------------------
 * The paced pass
 * -------------------------------------------------------------------------------------------------------------- */

type Call = { name: string; args: Record<string, unknown> };

function fakeClient(opts: {
  books: Array<Record<string, unknown>>;
  onAnswer?: (name: string, args: Record<string, unknown>) => unknown;
}): { client: SupabaseClient; calls: Call[] } {
  const calls: Call[] = [];
  const client = {
    rpc(name: string, args: Record<string, unknown>) {
      calls.push({ name, args });
      const answer = opts.onAnswer?.(name, args);
      if (answer !== undefined) return Promise.resolve({ data: answer, error: null });
      if (name === "mm_version_books_to_check") return Promise.resolve({ data: opts.books, error: null });
      if (name === "mm_version_rows_save") return Promise.resolve({ data: [{ rows_added: 3, rows_kept: 3 }], error: null });
      if (name === "mm_add_missing_cars_from_book") {
        return Promise.resolve({ data: [{ cars_added: 1, versions_seen: 1, stopped: null }], error: null });
      }
      if (name === "mm_version_rows_checked") return Promise.resolve({ data: [{ checked_at: "now", rows_kept: 3 }], error: null });
      return Promise.resolve({ data: null, error: null });
    },
    from() {
      const api = {
        select: () => api,
        eq: () => api,
        maybeSingle: () => Promise.resolve({ data: { id: MANUAL, platform_id: "p" }, error: null }),
      };
      return api;
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

const BOOK = {
  manual_id: MANUAL,
  title: "Honda Fit 2013-2020",
  make: "Honda",
  model: "Fit",
  market: "JP",
  doc_type: "owners_manual",
  file_key: "books/fit.pdf",
  page_count: 300,
  page_from: 10,
  page_offset: 2,
  book_pages: [10, 11, 12],
  spec_pages: [280],
  books_left: 4,
};

/** A one-page PDF that names its own page, so a fake can answer "what this page prints" per page. */
function pageBytes(pageNo: number): Uint8Array {
  return new Uint8Array([pageNo % 256, 0]);
}

function deps(client: SupabaseClient, overrides: Partial<VersionPassDeps> = {}): VersionPassDeps {
  return {
    supabase: client,
    model: "deepseek-flash",
    readPage: async () => ({ type_codes: [{ code: "GK5", engine: "L15Z", engine_cc: 1496, drive: "4WD", gearbox: "MT" }] }),
    pagePdf: async (_manual, pageNo) => pageBytes(pageNo),
    // Only page 10 of the fixture book prints the version table (the Honda book's 主要諸元 page).
    pageText: async (bytes) => (bytes[0] === 10 ? VERSION_PAGE : INTERVAL_PAGE),
    checkGuardsFor: async () => {},
    retick: async () => 5,
    now: () => new Date("2026-12-05T18:00:00Z"),
    ...overrides,
  };
}

Deno.test("the pass reads the version page, saves the rows with it, adds the cars, places the drafts, stamps", async () => {
  const { client, calls } = fakeClient({ books: [BOOK] });
  const read: Array<{ pageNo: number; picture?: boolean }> = [];
  const pass = await runVersionPagePass(deps(client, {
    readPage: async (_reader, input) => {
      read.push({ pageNo: input.pageNo, picture: input.picture });
      return { type_codes: [{ code: "GK5", engine: "L15Z", engine_cc: 1496, drive: "4WD", gearbox: "MT" }] };
    },
  }), { books: 1 });

  assertEquals(pass.stopped, null);
  assertEquals(pass.books_left, 3);
  assertEquals(pass.books[0].pages_read, [10]);
  assertEquals(pass.books[0].version_rows, 3);
  assertEquals(pass.books[0].cars_added, 1);
  assertEquals(pass.books[0].drafts_placed, 5);
  assertEquals(pass.books[0].found, true);
  assertEquals(pass.books[0].stamp, "stamped");
  // The version table is read from the page's PICTURE: only the picture keeps which figure is in which row.
  assertEquals(read, [{ pageNo: 10, picture: true }]);

  const save = calls.find((c) => c.name === "mm_version_rows_save");
  assertEquals(save?.args.p_page, 10);
  assertEquals((save?.args.p_rows as unknown[]).length, 1);
  assertEquals(calls.some((c) => c.name === "mm_add_missing_cars_from_book"), true);
  // The stamp records what the read found, and it is written LAST (after the rows and the cars).
  const stamp = calls.findIndex((c) => c.name === "mm_version_rows_checked");
  assertEquals(stamp > calls.findIndex((c) => c.name === "mm_add_missing_cars_from_book"), true);
  assertEquals(calls[stamp].args.p_found, 3);
});

Deno.test("a book that prints no version table is stamped with 0 and adds nothing — never read again", async () => {
  const { client, calls } = fakeClient({ books: [{ ...BOOK, spec_pages: [], book_pages: [10], page_count: 12 }] });
  let reads = 0;
  const pass = await runVersionPagePass(deps(client, {
    // Every page's text is an interval sheet: no version table anywhere in this book.
    pageText: async () => INTERVAL_PAGE,
    readPage: async () => {
      reads += 1;
      return { type_codes: [] };
    },
  }), { books: 1 });

  assertEquals(reads, 0, "no page is paid for when the book prints no version table");
  assertEquals(pass.books[0].found, false);
  assertEquals(pass.books[0].version_rows, 0);
  assertEquals(pass.books[0].stamp, "stamped");
  assertEquals(calls.some((c) => c.name === "mm_add_missing_cars_from_book"), false);
  assertEquals(calls.find((c) => c.name === "mm_version_rows_checked")?.args.p_found, 0);
});

Deno.test("a scanned book reads the page it already marks as a specification page", async () => {
  const { client } = fakeClient({ books: [{ ...BOOK, spec_pages: [280], book_pages: [] }] });
  const read: number[] = [];
  const pass = await runVersionPagePass(deps(client, {
    // No text layer at all: the page finder can prove nothing, so the book's own marked page is read.
    pageText: async () => "",
    readPage: async (_reader, input) => {
      read.push(input.pageNo);
      return { type_codes: [{ code: "GK5", engine: "L15Z", engine_cc: 1496, drive: "4WD", gearbox: "MT" }] };
    },
  }), { books: 1 });

  assertEquals(read, [280]);
  assertEquals(pass.books[0].found, true);
  assertEquals(pass.books[0].pages_read, [280]);
});

Deno.test("a read that failed is NOT stamped: the next call tries the book again", async () => {
  const { client, calls } = fakeClient({ books: [BOOK] });
  const pass = await runVersionPagePass(deps(client, {
    readPage: async () => {
      throw new Error("the reader timed out");
    },
  }), { books: 1 });

  assertEquals(pass.books[0].stamp, "not_stamped");
  assertEquals(pass.books[0].found, false);
  assertEquals(pass.books[0].note, "the reader timed out");
  assertEquals(calls.some((c) => c.name === "mm_version_rows_checked"), false);
});

Deno.test("the pass is paced: a few books a call, and it stops when the time is gone", async () => {
  const books = [BOOK, { ...BOOK, manual_id: "22222222-2222-4222-8222-222222222222" }, { ...BOOK, manual_id: "33333333-3333-4333-8333-333333333333" }];
  const { client, calls } = fakeClient({ books });
  // Every page read costs the run 12 s of its own clock, as a real read does.
  let clock = 0;
  const tick = () => {
    clock += 12_000;
    return new Date(clock);
  };

  // A budget under VERSION_MIN_BOOK_MS: not one book is started.
  const none = await runVersionPagePass(deps(client, { now: () => new Date(clock) }), {
    books: 3,
    budgetMs: 10_000,
  });
  assertEquals(none.books.length, 0);
  assertEquals(none.stopped, "time");
  assertEquals(calls.some((c) => c.name === "mm_version_rows_checked"), false);

  // A budget for exactly one book: the second is left for the next call.
  clock = 0;
  const one = await runVersionPagePass(deps(client, {
    now: () => new Date(clock),
    readPage: async () => {
      tick();
      return { type_codes: [{ code: "GK5", engine: "L15Z" }] };
    },
  }), { books: 3, budgetMs: 30_000, startedAt: 0 });
  assertEquals(one.books.length, 1);
  // Four books were left before this call; one of them is done now.
  assertEquals(one.books_left, 3);

  // Never more than 3 books in one call, whatever the caller asks for.
  clock = 0;
  const many = await runVersionPagePass(deps(client, {
    now: () => new Date(clock),
    readPage: async () => {
      tick();
      return { type_codes: [{ code: "GK5", engine: "L15Z" }] };
    },
  }), { books: 99, budgetMs: 600_000, startedAt: 0 });
  assertEquals(calls.filter((c) => c.name === "mm_version_books_to_check").pop()?.args.p_limit, 3);
  assertEquals(many.books.length, 3);
});

Deno.test("the pass hands the book's own pages to the finder and the reader, never the whole library", async () => {
  const { client, calls } = fakeClient({ books: [{ ...BOOK, spec_pages: [280], book_pages: [10] }] });
  const asked: number[] = [];
  await runVersionPagePass(deps(client, {
    pageText: async () => INTERVAL_PAGE,
    readPage: async (_reader, input) => {
      asked.push(input.pageNo);
      return { type_codes: [] };
    },
  }), { books: 1 });
  // The book's marked specification page is the only page read (its text printed no table).
  assertEquals(asked, [280]);
  const first = calls.find((c) => c.name === "mm_version_books_to_check");
  assertEquals(first?.args.p_limit, 1);
});
Deno.test("Claude review R-E4: the pages beside the book's own capacity figures come first (the 主要諸元 is at the back)", () => {
  const pages = versionPageCandidates({
    spec_pages: [],
    evidence_pages: [512, 514],
    book_pages: [10, 11],
    page_from: 1,
    page_count: 600,
  });
  // The figures' own pages, then their neighbours, before the front of the book.
  assertEquals(pages.slice(0, 6), [512, 514, 513, 515, 511, 516]);
  assert(pages.indexOf(512) < pages.indexOf(1));
  // Never outside the book.
  assertEquals(versionPageCandidates({ evidence_pages: [600], page_count: 600 }).includes(601), false);
});

/* ----------------------------------------------------------------------------------------------------------------
 * Claude go-live review (5 Dec): the page finder, typed books, failed tries
 * -------------------------------------------------------------------------------------------------------------- */

/** A capacity / tyre page: it names the engine's 型式 and prints oil grades and tyre sizes, but no version table. */
const CAPACITY_PAGE = [
  "仕様",
  "エンジン型式 L15B",
  "エンジンオイル 0W-20 3.4 L",
  "タイヤサイズ 185/60R15 84H 185/55R16 83V",
  "冷却水 4.4 L",
].join("\n");

Deno.test("go-live review: tyre sizes and oil grades are not codes, and the real table outranks a capacity page", async () => {
  assertEquals(codeTokensIn("0W-20 185/60R15 84H 185/55R16 83V"), 0);
  assertEquals(versionPageScore(CAPACITY_PAGE), 0);
  assertEquals(versionPageScore(VERSION_PAGE), 2);
  // The engine's 型式 alone is a weak hint (1); a page that names the car's own 型式 is the table (2).
  assertEquals(versionPageScore("エンジン型式 L15B L13B LEB"), 1);

  // Three weak pages come first in the candidates, the table is fourth: the table is still read first.
  const found = await findVersionPages({
    candidates: [440, 441, 442, 444],
    textOfPage: async (pageNo) => (pageNo === 444 ? VERSION_PAGE : "エンジン型式 L15B L13B LEB"),
  });
  assertEquals(found.pages[0], 444);
});

Deno.test("go-live review: a typed book with no version table never pays for its spec pages", async () => {
  const { client, calls } = fakeClient({ books: [{ ...BOOK, spec_pages: [280], book_pages: [10] }] });
  let reads = 0;
  const pass = await runVersionPagePass(deps(client, {
    // A real text layer on every page, and none prints the table.
    pageText: async () => INTERVAL_PAGE.repeat(10),
    readPage: async () => {
      reads += 1;
      return { type_codes: [] };
    },
  }), { books: 1 });
  assertEquals(reads, 0);
  assertEquals(pass.books[0].stamp, "stamped");
  assertEquals(calls.find((c) => c.name === "mm_version_rows_checked")?.args.p_found, 0);
});

Deno.test("go-live review: a failed read counts a try, saves nothing and leaves the book unstamped", async () => {
  const { client, calls } = fakeClient({ books: [{ ...BOOK, spec_pages: [], book_pages: [10, 11] }] });
  const pass = await runVersionPagePass(deps(client, {
    pageText: async (bytes) => (bytes[0] === 10 || bytes[0] === 11 ? VERSION_PAGE : ""),
    readPage: async (_reader, input) => {
      if (input.pageNo === 11) throw new Error("the reader timed out");
      return { type_codes: [{ code: "GK5", engine: "L15Z", engine_cc: 1496, drive: "4WD", gearbox: "MT" }] };
    },
  }), { books: 1 });
  assertEquals(pass.books[0].stamp, "not_stamped");
  assertEquals(calls.some((c) => c.name === "mm_version_rows_save"), false, "a half-read table is not saved");
  assertEquals(calls.some((c) => c.name === "mm_version_rows_checked"), false);
  assertEquals(calls.filter((c) => c.name === "mm_version_rows_try_failed").length, 1);
});

Deno.test("live 3-book check: when the text finds nothing, every page the book's figures came from is read (one per grade)", async () => {
  // A Honda Fit JP book: its Japanese has no readable text, its index pages look "typed", and each grade's 型式 sits on
  // its own 仕様 page (280 13G, 282 15X, 284 RS) — the pages its capacity / tyre figures came from.
  const { client, calls } = fakeClient({
    books: [{ ...BOOK, spec_pages: [], book_pages: [280, 281, 282, 283, 284, 285], evidence_pages: [284, 280, 281, 282, 283, 285, 280], page_count: 295 }],
  });
  const read: number[] = [];
  const grade: Record<number, string> = { 280: "GK3", 282: "GK5", 284: "GK5" };
  const pass = await runVersionPagePass(deps(client, {
    pageText: async () => "284 ........................ 177 ....... 158 ........ 67 ....... 133, 225 ...... 180".repeat(4),
    readPage: async (_reader, input) => {
      read.push(input.pageNo);
      const code = grade[input.pageNo];
      return code ? { type_codes: [{ code, engine: "L13B", engine_cc: 1317, drive: "2WD", gearbox: "CVT" }] } : { type_codes: [] };
    },
  }), { books: 1 });
  assertEquals([...read].sort((x, y) => x - y), [280, 281, 282, 283, 284, 285], "every grade's page is read, at most 6");
  assertEquals(pass.books[0].found, true);
  assertEquals(calls.filter((c) => c.name === "mm_version_rows_save").map((c) => c.args.p_page), [280, 282, 284]);
  assertEquals(pass.books[0].stamp, "stamped");
});

Deno.test("6 Dec fix: the try is counted before any page of the book is touched", async () => {
  // A run that dies inside the book (out of memory) never reaches a "failed" line, so the try must already be counted.
  const order: string[] = [];
  const { client } = fakeClient({
    books: [BOOK],
    onAnswer: (name) => {
      if (name === "mm_version_rows_try_failed") order.push("try");
      return undefined;
    },
  });
  await runVersionPagePass(deps(client, {
    pagePdf: async (_manual, pageNo) => {
      order.push("page");
      return pageBytes(pageNo);
    },
  }), { books: 1 });
  assertEquals(order[0], "try");
  assertEquals(order.filter((o) => o === "try").length, 1, "one try per book, never a second on a failure");
});

Deno.test("6 Dec fix: pages with no saved copy are skipped; the book takes what it got and is stamped", async () => {
  const { client, calls } = fakeClient({ books: [{ ...BOOK, spec_pages: [], book_pages: [10, 11] }] });
  const read: number[] = [];
  const pass = await runVersionPagePass(deps(client, {
    // Only page 10 was saved when the book was first read.
    pagePdf: async (_manual, pageNo) => {
      if (pageNo !== 10) throw new PageNotSavedError(pageNo);
      return pageBytes(pageNo);
    },
    readPage: async (_reader, input) => {
      read.push(input.pageNo);
      return { type_codes: [{ code: "GK5", engine: "L15Z", engine_cc: 1496, drive: "4WD", gearbox: "MT" }] };
    },
  }), { books: 1 });
  assertEquals(read, [10]);
  assertEquals(pass.books[0].stamp, "stamped");
  assertEquals(calls.some((c) => c.name === "mm_version_rows_save"), true);
});

Deno.test("Batch C: a book whose pages have no saved copy is NOT stamped (no copy is not no table)", async () => {
  const { client, calls } = fakeClient({ books: [{ ...BOOK, spec_pages: [280], book_pages: [10, 11], evidence_pages: [280] }] });
  let reads = 0;
  const pass = await runVersionPagePass(deps(client, {
    pagePdf: async (_manual, pageNo) => {
      throw new PageNotSavedError(pageNo);
    },
    readPage: async () => {
      reads += 1;
      return { type_codes: [] };
    },
  }), { books: 1 });
  assertEquals(reads, 0);
  assertEquals(pass.books[0].stamp, "not_stamped");
  assertEquals(pass.books[0].pages_not_saved, [280]);
  assertEquals(pass.books[0].note, "pages not saved: 280");
  assertEquals(calls.some((c) => c.name === "mm_version_rows_checked"), false);
  // The try is still counted, so a book whose pages are never saved leaves the paced list after 3 tries.
  assertEquals(calls.filter((c) => c.name === "mm_version_rows_try_failed").length, 1);
});

Deno.test("Batch C: Toyota's 型式 table sits a few pages AFTER the capacity pages, and is read when they print none", async () => {
  // Coaster 2026: figures on 376-381, the 型式 table on p.384 (a scanned page: no text layer).
  const { client, calls } = fakeClient({
    books: [{ ...BOOK, spec_pages: [], book_pages: [], evidence_pages: [376, 378, 381], page_count: 420 }],
  });
  const read: number[] = [];
  const pass = await runVersionPagePass(deps(client, {
    pageText: async () => "",
    readPage: async (_reader, input) => {
      read.push(input.pageNo);
      return input.pageNo === 384
        ? { type_codes: [{ code: "GDB120", engine: "3GD-FTV", drive: "FR", gearbox: "AT", body_en: "bus, super long frame" }] }
        : { type_codes: [] };
    },
  }), { books: 1 });
  const sorted = [...read].sort((x, y) => x - y);
  assertEquals(sorted, [376, 378, 381, 382, 383, 384, 385, 386, 387]);
  assertEquals(pass.books[0].found, true);
  const save = calls.find((c) => c.name === "mm_version_rows_save");
  assertEquals(save?.args.p_page, 384);
  const row = (save?.args.p_rows as Array<Record<string, unknown>>)[0];
  assertEquals(row.drive, "2WD", "FR is a two-wheel drive, kept as 2WD");
  assertEquals(row.body, ["bus", "super long frame"]);
  // The new cars get the book's words too.
  assertEquals(calls.some((c) => c.name === "mm_book_details_write"), true);
});

Deno.test("Batch C: the pages after the spec pages stay inside the book and skip pages already read", () => {
  assertEquals(pagesAfterEvidence([376, 381], 420), [382, 383, 384, 385, 386, 387]);
  assertEquals(pagesAfterEvidence([418], 420), [419, 420]);
  assertEquals(pagesAfterEvidence([], 420), []);
});

Deno.test("Batch C: the prompt asks for each row's body / frame words and grade", () => {
  const prompt = buildVersionPagePrompt({ pageNo: 384, manualTitle: "Coaster", market: "JP" });
  assert(prompt.includes('"body_en"'));
  assert(prompt.includes('"grade"'));
  assert(prompt.includes("super long frame"));
});

/** One book whose pages take `ms` each to get the words of; what is kept between runs is answered by `notes()`. */
function heavyBook(ms: number, opts: { dieAfter?: number; missing?: number[]; lowAfter?: number } = {}) {
  const book = { ...BOOK, spec_pages: [], book_pages: [], evidence_pages: [292, 293, 294, 295], page_count: 309 };
  const { client, calls } = fakeClient({ books: [book] });
  let kept = JSON.stringify({ pages: [], began: null });
  const notes = (): HuntNotes => ({ ...JSON.parse(kept), pages: new Map(JSON.parse(kept).pages) });
  const measured: number[] = [];
  const read: number[] = [];
  const run = () => {
    let time = 0;
    let words = 0;
    return runVersionPagePass(deps(client, {
      clock: () => time,
      loadHunt: async () => notes(),
      saveHunt: async (_id, now) => {
        kept = JSON.stringify({ ...now, pages: [...now.pages] });
      },
      computingTimeLow: () => words >= (opts.lowAfter ?? Infinity),
      pagePdf: async (_manual, pageNo) => {
        if (opts.missing?.includes(pageNo)) throw new PageNotSavedError(pageNo);
        return new Uint8Array([pageNo >> 8, pageNo & 255]);
      },
      pageText: async (bytes) => {
        // A killed worker never comes back from its page.
        if (opts.dieAfter !== undefined && words >= opts.dieAfter) return await new Promise<string>(() => {});
        words += 1;
        time += ms;
        measured.push(bytes[0] * 256 + bytes[1]);
        return INTERVAL_PAGE;
      },
      readPage: async (_reader, input) => {
        read.push(input.pageNo);
        return { type_codes: [] };
      },
    }), { books: 1 });
  };
  const stamped = () => calls.filter((c) => c.name === "mm_version_rows_checked").length;
  const tries = () => calls.filter((c) => c.name === "mm_version_rows_try_failed").length;
  return { run, notes, measured, read, stamped, tries };
}

Deno.test("computing time: a heavy book's hunt is shared over its runs, no page twice", async () => {
  const heavy = heavyBook(300);
  const first = await heavy.run();
  assertEquals([first.spent, first.stopped, first.books[0].stamp], [true, "computing time", "not_stamped"]);
  assertEquals([heavy.measured.length, heavy.read.length], [VERSION_MIN_NEW_PAGES, 0], "nothing is paid for before the hunt is done");
  assertEquals((await heavy.run()).spent, true);
  const last = await heavy.run();
  assertEquals([last.spent, last.books[0].stamp, heavy.stamped()], [undefined, "stamped", 1]);
  assertEquals([heavy.measured.length, new Set(heavy.measured).size], [VERSION_PAGE_PROBES, VERSION_PAGE_PROBES]);
});

Deno.test("computing time: a light book is done in one run, as before", async () => {
  const light = heavyBook(40);
  const pass = await light.run();
  assertEquals([pass.spent, pass.books[0].stamp, pass.books[0].pages_probed], [undefined, "stamped", VERSION_PAGE_PROBES]);
});

Deno.test("computing time: a killed run keeps every page it measured", async () => {
  const heavy = heavyBook(10, { dieAfter: 5 });
  void heavy.run();
  await new Promise((done) => setTimeout(done, 20));
  assertEquals([heavy.notes().pages.size, heavy.measured.length], [5, 5]);
});

Deno.test("computing time: a page with no saved copy is not remembered, so it is looked at once its copy is there", async () => {
  const book = heavyBook(10, { missing: [293] });
  await book.run();
  assertEquals([book.notes().pages.has(292), book.notes().pages.has(293)], [true, false]);
});

Deno.test("computing time: a hunt that gets further each run never uses up the book's tries, however short the runs", async () => {
  const slow = heavyBook(300, { lowAfter: 2 });
  let runs = 0;
  while (!slow.stamped() && runs < 20) {
    await slow.run();
    runs += 1;
  }
  assertEquals([runs, slow.measured.length], [VERSION_PAGE_PROBES / 2, VERSION_PAGE_PROBES]);
  assertEquals(slow.tries(), 2, "one for the first run, one for the paid reading");
});

Deno.test("computing time: a page that kills every run uses a try each time, so the book cannot block the line", async () => {
  const stuck = heavyBook(10, { dieAfter: 0 });
  for (let i = 0; i < 3; i += 1) {
    void stuck.run();
    await new Promise((done) => setTimeout(done, 20));
  }
  assertEquals(stuck.tries(), 3);
});
