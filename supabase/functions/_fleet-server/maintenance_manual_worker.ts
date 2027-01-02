/**
 * Step 3 — the manual page worker: one page per job, a few pages per run, inside a time budget well under the
 * edge limit (the saved-page upload once hit a 504, which is why the read runs as a job at all).
 *
 * Honours the shared Gemini guards (kill switch and monthly / daily budget). A paused or out-of-budget run
 * waits: the page goes back to the queue with its attempt given back, and is never marked failed for it.
 */
import { checkProviderGuards, ProviderBlockedError } from "./api_usage_logger.ts";
import { manualPageReadCostUSD } from "./api_pricing.ts";
import { cleanLastError } from "../_shared/vehiclePictures/lastError.ts";

/**
 * A failed try in plain words. A database error from supabase-js is a plain object, not an Error, so its message
 * was lost before (every failure read "The page could not be read"). Known database refusals get plain words.
 */
export function pageErrorText(err: unknown): string {
  const raw = err instanceof Error
    ? err.message
    : err && typeof err === "object" && "message" in err && typeof (err as { message: unknown }).message === "string"
      ? String((err as { message: string }).message)
      : "";
  if (!raw.trim()) return "The page could not be read";
  if (/duplicate key value violates unique constraint/i.test(raw)) {
    return "The rows on this page clash with rules already saved for this car (same rule code). " + raw;
  }
  return raw;
}
import { buildDraftRows } from "./maintenance_manual_draft.ts";
import { scopeLimitOf } from "./maintenance_manual_car_choice.ts";
import type { ManualJobDb, ManualRow, PageJobRow } from "./maintenance_manual_job_db.ts";
import type { CategoryRow } from "./maintenance_manual_match.ts";
import { pdfPageCutter, PdfProblemError, storedPageCutter } from "./maintenance_manual_pdf.ts";
import { BookStorageError } from "./maintenance_manual_pdf_pieces.ts";
import { buildManualPagePrompt, parseManualPage } from "./maintenance_manual_prompt.ts";
import type { ManualReaderName } from "./maintenance_manual_settings.ts";
import {
  buildSpecDraftRows,
  versionsInYears,
  buildSpecsPagePrompt,
  parseSpecsPage,
  type SpecVersion,
} from "./maintenance_manual_specs_prompt.ts";
import { MANUAL_BUCKET, manualPagePdfKey } from "./maintenance_manual_storage.ts";
import { pageHasInterval, readPageText, replacementSentences } from "./maintenance_manual_text.ts";
import { withBeamsFromBulbs } from "./bulb_position.ts";

/** The R2 surface the worker uses (R2Client satisfies it; tests pass a fake). */
export type ManualObjectStore = {
  read(bucket: "private", key: string): Promise<Uint8Array>;
  /**
   * U1: is the file there at all? A completed PUT is the only way an object exists in R2, so a size answers "the
   * browser's upload did reach storage" without downloading the whole book again.
   */
  head?(bucket: "private", key: string): Promise<{ size: number } | null>;
  /** A piece of a stored file (`to` not included). With it, a page is cut without downloading or opening the whole book. */
  readRange?(bucket: "private", key: string, from: number, to: number): Promise<Uint8Array>;
  put(
    bucket: "private",
    key: string,
    bytes: Uint8Array,
    contentType: string,
    cacheControl: string,
  ): Promise<void>;
};

/** What one page read is given. */
export type ManualPageReadInput = {
  model: string;
  prompt: string;
  pdfBytes: Uint8Array;
  pageNo: number;
  /**
   * Step D (D-1 / D-3): read this page as a PICTURE even when its text layer is usable. The third read always does
   * (D-3), and a table page does even on its first read, because only the picture keeps which figure sits in which row.
   */
  picture?: boolean;
};

/** Which reader produced the rows (recorded on the page job), and the model's raw JSON. */
export type ManualPageRead = { raw: unknown; reader: ManualReaderName };

/** One read of one page. Returns the model's raw JSON (parsed by `parseManualPage`) and the reader's name. */
export type ManualPageReader = (input: ManualPageReadInput) => Promise<ManualPageRead>;

export type ManualWorkerDeps = {
  now: () => Date;
  jobDb: ManualJobDb;
  store: ManualObjectStore | null;
  readPage: ManualPageReader;
  /**
   * Step 6 item 4: the same page read by ONE named reader (the reader that did NOT read it the first time). Omitted:
   * the empty-page second read is not attempted.
   */
  readPageAs?: (reader: ManualReaderName) => ManualPageReader;
  /** Which reader the setting names now, so a page with no recorded reader is checked by the other one. */
  readerChoice?: ManualReaderName;
  /**
   * Step 6 item 4: the shared provider guards for a named reader (the same kill switch and daily / monthly cap every
   * other read obeys). A blocked reader stops the pass; it never approves or writes around the cap.
   */
  checkGuardsForReader?: (reader: ManualReaderName) => Promise<void>;
  /** Step 6 items 3-4: what one second-read page cost, added to today's figure for that reader. */
  noteSecondReadSpend?: (reader: ManualReaderName, usd: number) => Promise<void>;
  /** Step 6 item 4: how many empty pages one run may measure (free) and how many it may read again (paid). */
  maxEmptyMeasure?: number;
  maxEmptyRereads?: number;
  /**
   * BU-ENG-58: the text of a one-page PDF, for the page above the one being read. Omitted (tests, older callers): no
   * page-above context is sent. R9-1: the page itself is found by the worker (its cached copy, else the run's one
   * cutter for the whole book) and only the reading of its text is this function's job.
   */
  pageText?: (pageBytes: Uint8Array) => Promise<string>;
  /**
   * R9-1 (tests only): opens a stored book into a page cutter. Defaults to `pdfPageCutter`; a stub counts the parses, so
   * "one open per book per run" is proved without carrying a real 400-page book in the repository.
   */
  openBook?: (bytes: Uint8Array) => Promise<(pageNo: number) => Promise<Uint8Array>>;
  /** Shared Gemini guards: kill switch, monthly / daily budget. */
  checkGuards?: () => Promise<void>;
  model: string;
  budgetMs?: number;
  minPageTimeMs?: number;
  maxPerRound?: number;
  maxAttempts?: number;
  /** True when this worker's computing time is nearly used: no new page is started. */
  computingTimeLow?: () => boolean;
  /** At most this many pages a run. */
  maxPages?: number;
};

export type ManualWorkerResult = {
  skipped: boolean;
  pagesRead: number;
  pagesFailed: number;
  rowsWritten: number;
  /** Plain reason the run stopped early (paused / budget / time), for the route's answer. */
  stopped: string | null;
  /** This worker has spent its computing time on pages: the caller leaves its other work to the next minute's run. */
  spent: boolean;
};

/** The whole run stays inside this, and the edge call has time left to answer. */
export const MANUAL_RUN_BUDGET_MS = 90_000;
/** A page read can take up to 45 s, so a page is only started with this much of the budget left. */
export const MANUAL_MIN_PAGE_TIME_MS = 50_000;
const WORKER_LEASE_SECONDS = 120;
const PAGE_LEASE_SECONDS = 180;
/** One page at a time: a run that is killed then holds up the page it was on and no other. */
const MAX_PER_ROUND = 1;
/**
 * The worker's 2 seconds of computing time cover its start (about 0.2 s) and everything it does. After this many pages too
 * little is left for the other jobs of a run, so they wait for the next minute's run.
 */
export const PAGES_BEFORE_OTHER_WORK_WAITS = 3;
/** A run stops here even when no warning came. */
export const MAX_PAGES_PER_RUN = 10;
/**
 * While pages wait, every run would be a run of pages only, and the empty pages would never get their second look. In these
 * two minutes of every ten a run reads one page and then looks at the empty ones (after two, some runs were killed).
 */
const isEmptyPagesTurn = (at: Date) => at.getUTCMinutes() % 10 === 4 || at.getUTCMinutes() % 10 === 5;
/** A run that did pages only keeps the reader's lock this long, so that the next minute's run does the other jobs. */
const OTHER_WORK_TURN_SECONDS = 100;
/** A run this long has already had the next minute's run beside it. */
const NEXT_RUN_SECONDS = 62;
const BUDGET_RETRY_MS = 60 * 60 * 1000;
const DEFAULT_MAX_ATTEMPTS = 3;
const PAGE_CACHE_CONTROL = "private, no-store";

/**
 * U1 (CR-07): a book still "reading" with no page job is an upload whose finish call was lost. Fifteen minutes is long
 * enough that a normal upload is never mistaken for one (the call queues its pages at once), and short enough that the
 * owner does not see a book look busy all afternoon.
 */
export const STUCK_UPLOAD_MINUTES = 15;
/** At most this many stuck books are examined per run, so one damaged book cannot eat a run's time. */
export const MAX_STUCK_UPLOADS_PER_RUN = 5;
/** The plain words the screen shows on a book whose upload never finished. */
export const STUCK_UPLOAD_REASON =
  "The upload did not finish: the book's file never arrived. Upload the book again.";

/** `untouched`: the page was put away without opening it, so it cost no computing time. */
type PageOutcome = { read: boolean; failed: boolean; rows: number; stopRun: boolean; stopped?: string; untouched?: boolean };

/**
 * R9-1: the stored book a run opens, at most once. `bytes` is the one download, `cut` the one PDF parse made from it —
 * both serve the page being read and the page above it.
 */
export type ManualBookRun = {
  bytes: Uint8Array | null;
  cut: ((pageNo: number) => Promise<Uint8Array>) | null;
};

/** The run's entry for one book, created empty on first use. */
export function manualBookRunOf(runs: Map<string, ManualBookRun>, manualId: string): ManualBookRun {
  let run = runs.get(manualId);
  if (!run) {
    run = { bytes: null, cut: null };
    runs.set(manualId, run);
  }
  return run;
}

/**
 * R9-1: the one-page copy saved for this page (by the worker itself, or by the screen's page route), or null when it is
 * not there. Reads nothing else: a store without `head` never reports a copy, so the page is cut exactly as it was
 * before this change.
 */
export async function cachedPagePdf(
  store: ManualObjectStore | null,
  manualId: string,
  pageNo: number,
): Promise<Uint8Array | null> {
  if (!store?.head) return null;
  try {
    const key = manualPagePdfKey(manualId, pageNo);
    const head = await store.head(MANUAL_BUCKET, key);
    if (!head || head.size <= 0) return null;
    return await store.read(MANUAL_BUCKET, key);
  } catch {
    return null;
  }
}

/**
 * R9-1: downloads the run's book once. Throws only what the store throws, so the caller can tell "storage is having a
 * moment" (the page waits, its attempt is given back, as before) from "this page cannot be cut" (the page fails).
 */
export async function loadBookRun(
  store: ManualObjectStore,
  run: ManualBookRun,
  fileKey: string,
): Promise<Uint8Array> {
  if (!run.bytes) run.bytes = await store.read(MANUAL_BUCKET, fileKey);
  return run.bytes;
}

/**
 * R9-1: one page cut from the stored book. The book is downloaded on the first cut of the run and opened ONCE (one PDF
 * parse); every later page of the same book — the page above included — reuses that cutter. The caller drops the run's
 * entry once the book's pages in this run are done.
 */
export async function cutPageFromBook(args: {
  store: ManualObjectStore;
  run: ManualBookRun;
  fileKey: string;
  pageNo: number;
  openBook?: (bytes: Uint8Array) => Promise<(pageNo: number) => Promise<Uint8Array>>;
}): Promise<Uint8Array> {
  const { store, run, fileKey, pageNo } = args;
  if (!run.cut) run.cut = await openBookRun(store, run, fileKey, args.openBook);
  return await run.cut(pageNo);
}

/**
 * The run's cutter for one book. A whole book is never opened when its pieces can be read: the biggest ones take twice
 * the memory an edge function has, and a killed run says nothing and tries the same page again.
 */
async function openBookRun(
  store: ManualObjectStore,
  run: ManualBookRun,
  fileKey: string,
  openBook?: (bytes: Uint8Array) => Promise<(pageNo: number) => Promise<Uint8Array>>,
): Promise<(pageNo: number) => Promise<Uint8Array>> {
  const { head, readRange } = store;
  if (openBook || !head || !readRange) return await (openBook ?? pdfPageCutter)(await wholeBook(store, run, fileKey));
  let file: { size: number } | null;
  try {
    file = await head.call(store, MANUAL_BUCKET, fileKey);
  } catch (err) {
    throw new BookStorageError(err);
  }
  // Storage answered, and the file is not there: asking again can't help.
  if (!file) throw new PdfProblemError("This book's file is no longer in storage. Upload the book again.");
  const { size } = file;
  if (!size) throw new BookStorageError("storage gave no size for the book's file");
  return await storedPageCutter(
    { size, read: (from, to) => readRange.call(store, MANUAL_BUCKET, fileKey, from, to) },
    () => wholeBook(store, run, fileKey),
  );
}

/** The whole file, with a storage problem told apart from a book that cannot be opened. */
async function wholeBook(store: ManualObjectStore, run: ManualBookRun, fileKey: string): Promise<Uint8Array> {
  try {
    return await loadBookRun(store, run, fileKey);
  } catch (err) {
    throw new BookStorageError(err);
  }
}

/** What one run remembers: each book once, its part types once, its cars once. */
type WorkerCache = {
  manuals: Map<string, ManualRow | null>;
  /** R9-1: one stored book (`ManualBookRun`) per book, opened only when a page has no cached copy. */
  books: Map<string, ManualBookRun>;
  categories: { rows: CategoryRow[] };
  versions: Map<string, SpecVersion[]>;
  /** The page read last. It is often the page above the next one, and its text is then already known. */
  last?: { manualId: string; pageNo: number; pdf: Uint8Array };
};

/**
 * R9-1 / BU-ENG-58: the page above's own text. Its saved one-page copy is used when there is one; otherwise it is cut
 * from the run's one cutter for the whole book, so a page and the page above it cost one download and one PDF parse.
 * Only reading the text is `deps.pageText`'s job.
 */
async function pageAboveText(
  store: ManualObjectStore,
  deps: ManualWorkerDeps,
  cache: WorkerCache,
  manual: ManualRow,
  pageNo: number,
): Promise<string> {
  const read = deps.pageText;
  if (!read) return "";
  if (cache.last?.manualId === manual.id && cache.last.pageNo === pageNo) return await read(cache.last.pdf);
  const copy = await cachedPagePdf(store, manual.id, pageNo);
  if (copy) return await read(copy);
  const pagePdf = await cutPageFromBook({
    store,
    run: manualBookRunOf(cache.books, manual.id),
    fileKey: manual.file_key,
    pageNo,
    openBook: deps.openBook,
  });
  // Kept like any other cut page: the next run reads this copy.
  await store.put(MANUAL_BUCKET, manualPagePdfKey(manual.id, pageNo), pagePdf, "application/pdf", PAGE_CACHE_CONTROL)
    .catch((err) => console.error("[maintenance-manual-worker] page cache failed", err));
  return await read(pagePdf);
}

/* ----------------------------------------------------------------------------------------------------------------
 * Step 6 item 4: pages read with nothing found — measure them, then read the plausible ones once more
 * -------------------------------------------------------------------------------------------------------------- */

/** How many empty pages one run may measure (the page's own text: no model call, no spend). */
export const EMPTY_MEASURE_PER_RUN = 20;
/** After a page was read only this many: one page and 20 measured ones are more than a run's computing time. */
export const EMPTY_MEASURE_AFTER_A_PAGE = 5;
/** How many of them one run may read again (a paid model call; the run's own time budget gates it too). */
export const EMPTY_REREADS_PER_RUN = 2;

/**
 * The words a page prints when it prints a FIGURE: a number with a unit (5.2 L, 32 kPa, 21 W, 12V, 91H, SAE 0W-20) or
 * the plain word a spec table uses. A page with none of these is a drawing, a blank page or a list of headings: an
 * empty read of it is not a miss. Keep in step with the words in §5 Step 6 item 4 of docs/manuals-self-running-audit.md.
 */
const FIGURE_WORD = new RegExp(
  [
    // A number with a unit, with or without a space ("5.2 L", "5.2L", "12V", "21 W", "91H" is not a unit on its own).
    String.raw`\b\d[\d.,]*\s*(?:l|ℓ|ml|cc|kpa|mpa|psi|bar|w|kw|v|ah|a|nm|kg|mm|cm|in|sae|h)\b`,
    // The plain words a spec table prints, in English and in Japanese.
    String.raw`capacity|capacities|litre|liter|watt|volt|ampere|bulb|fuse|tyre|tire|engine oil|coolant|fluid|fuel tank|specification|quantity|recommended`,
    String.raw`容量|使用量|オイル|冷却水|タイヤ|バッテリー|バルブ|ヒューズ|燃料|電球|定格|規格|数量|指定`,
  ].join("|"),
  "i",
);

/** Does this page's own text print a figure? (Empty text — no text layer — answers false.) */
export function pageHasFigureWords(text: string): boolean {
  const t = String(text ?? "");
  if (!t.trim()) return false;
  return FIGURE_WORD.test(t);
}

/**
 * Step 6 item 4: the reader that did NOT read this page. A page read before its reader was recorded has none, so the
 * configured reader is avoided instead: either way the page is checked by the other pair of eyes on it.
 */
export function otherReaderName(
  pageReader: string | null | undefined,
  configured: ManualReaderName,
): ManualReaderName {
  const first = String(pageReader ?? "").toLowerCase();
  if (first === "deepseek") return "gemini";
  if (first === "gemini") return "deepseek";
  return configured === "gemini" ? "deepseek" : "gemini";
}

export type EmptyPagesResult = {
  /** Pages whose own text was read and measured (free). */
  measured: number;
  /** Pages the other reader read once more (paid). */
  rereads: number;
  /** Values those reads wrote. */
  rows: number;
  /** "budget" when the shared guards stopped the pass, "storage"/"time" from a page read. */
  stopped: string | null;
};

/**
 * The job store a second read works with: one try, and a try that goes wrong leaves the page as it was (done, empty,
 * second read recorded), so it is on the book screen's "maybe missed" list with its Read again button.
 *
 * It must never queue the page. The book may have left "reading" by now: the reader claims only pages of a reading
 * book, and the final checker takes no book with a queued page, so a queued page freezes the book for good (Toyota
 * Tank/Roomy, 31 Dec 2026).
 */
function secondReadJobDb(jobDb: ManualJobDb): ManualJobDb {
  const leave = (jobId: string, reason: string | null | undefined) =>
    console.error(`[maintenance-manual-worker] second read of an empty page failed: ${jobId}`, reason ?? "given back");
  const own: Pick<ManualJobDb, "requeue" | "requeueGiveBack" | "finishPage"> = {
    async requeue(jobId, _nextAttemptIso, reason) {
      leave(jobId, reason);
    },
    async requeueGiveBack(jobId) {
      leave(jobId, null);
    },
    async finishPage(jobId, status, rowsFound, error, reader, rowsDropped) {
      if (status === "failed") leave(jobId, error);
      else await jobDb.finishPage(jobId, status, rowsFound, error, reader, rowsDropped);
    },
  };
  return Object.assign(Object.create(jobDb) as ManualJobDb, own);
}

/**
 * Step 6 item 4: a page read fine with 0 values is not always a miss — a specs page whose table was not recognised is
 * the expensive case. This pass (a) reads the page's own text and records whether it prints a figure at all (free),
 * then (b) reads the plausible ones ONCE more with the other reader. A page that is still empty after that is the
 * book screen's "maybe missed" list, with a Read again button — never silently gone.
 *
 * Bounded on purpose: the measuring shares the run's own 90 s budget, and a paid second read starts only with a whole
 * page's worth of time left, exactly like a first read. The second read obeys the SAME provider guards (kill switch,
 * daily / monthly budget) as every other read: when they say stop, the pass stops and the page keeps its
 * "not tried yet" state for the next run.
 */
export async function emptyPagesPass(
  deps: ManualWorkerDeps,
  opts: { started: number; budget: number; minPageTime: number },
): Promise<EmptyPagesResult> {
  const result: EmptyPagesResult = { measured: 0, rereads: 0, rows: 0, stopped: null };
  const cache: WorkerCache = {
    manuals: new Map<string, ManualRow | null>(),
    books: new Map<string, ManualBookRun>(),
    categories: { rows: [] as CategoryRow[] },
    versions: new Map<string, SpecVersion[]>(),
  };
  const manualOf = async (manualId: string): Promise<ManualRow | null> => {
    if (!cache.manuals.has(manualId)) cache.manuals.set(manualId, await deps.jobDb.loadManual(manualId));
    return cache.manuals.get(manualId) ?? null;
  };
  // (a) The free half: does this empty page's own text print a figure?
  // Claude review R6-03: a page with no saved one-page copy is cut from the whole book. A run opens at most ONE whole
  // book, once (pdfPageCutter), and keeps none of it afterwards; a page of a second such book waits for the next run.
  // Before this, every such page opened its book again and two runs in four minutes died on the memory/CPU limit.
  let wholeBook: { manualId: string; cut: ((pageNo: number) => Promise<Uint8Array>) | null } | null = null;
  const toMeasure = await deps.jobDb.listEmptyPagesToMeasure(deps.maxEmptyMeasure ?? EMPTY_MEASURE_PER_RUN);
  for (const page of toMeasure) {
    if (deps.now().getTime() - opts.started >= opts.budget - 10_000 || deps.computingTimeLow?.()) break;
    let words = false;
    let later = false;
    try {
      // Claude review (Step 6): the first read saved this page as its own one-page PDF. Use that copy; only cut the
      // page out of the whole book (a download of up to ~500 pages, 20 times a run) when the copy is missing.
      let pagePdf: Uint8Array | null = null;
      if (deps.store) {
        try {
          const key = manualPagePdfKey(page.manual_id, page.page_no);
          const head = deps.store.head ? await deps.store.head(MANUAL_BUCKET, key) : { size: 1 };
          if (head && head.size > 0) pagePdf = await deps.store.read(MANUAL_BUCKET, key);
        } catch {
          pagePdf = null;
        }
      }
      if (!pagePdf) {
        if (wholeBook && wholeBook.manualId !== page.manual_id) {
          later = true;
        } else {
          if (!wholeBook) {
            wholeBook = { manualId: page.manual_id, cut: null };
            const manual = await manualOf(page.manual_id);
            if (manual && deps.store) wholeBook.cut = await openBookRun(deps.store, { bytes: null, cut: null }, manual.file_key);
          }
          if (wholeBook.cut) pagePdf = await wholeBook.cut(page.page_no);
        }
      }
      if (pagePdf) {
        const text = await readPageText(pagePdf);
        words = pageHasFigureWords(text);
        // A maintenance sheet is read for its intervals, so one printed in a plain sentence counts as a figure too.
        if (!words && pageHasInterval(text)) {
          try {
            words = (await manualOf(page.manual_id))?.doc_type === "schedule";
          } catch (err) {
            // The database did not answer: no fact about the page. A page is measured once, so it waits for the next run.
            console.error("[maintenance-manual-worker] book of an empty page unreadable", err);
            later = true;
          }
        }
      }
    } catch (err) {
      // Storage did not answer: no fact about the page, so it waits for the next run.
      if (err instanceof BookStorageError) {
        console.error("[maintenance-manual-worker] book of an empty page unreadable", err);
        continue;
      }
      // The page cannot be cut or has no text layer: that is an answer ("it prints no figure"), not a reason to ask
      // again every minute.
      console.error("[maintenance-manual-worker] empty page not measurable", err);
      words = false;
    }
    if (later) continue;
    try {
      await deps.jobDb.savePageFigureWords(page.id, words);
      result.measured += 1;
    } catch (err) {
      console.error("[maintenance-manual-worker] empty page not recorded", err);
    }
  }

  wholeBook = null; // let the book go before any paid read loads another

  // (b) The paid half: one more read by the other reader, with the page's time left and the shared guards.
  // Without file storage no page can be read, so no page's one second look is used up.
  if (!deps.readPageAs || !deps.store) return result;
  const toRead = await deps.jobDb.listEmptyPagesToReread(deps.maxEmptyRereads ?? EMPTY_REREADS_PER_RUN);
  for (const page of toRead) {
    const left = opts.budget - (deps.now().getTime() - opts.started);
    if (left < opts.minPageTime || deps.computingTimeLow?.()) break;
    const reader = otherReaderName(page.reader, deps.readerChoice ?? "deepseek");
    if (deps.checkGuardsForReader) {
      try {
        await deps.checkGuardsForReader(reader);
      } catch (err) {
        if (err instanceof ProviderBlockedError) {
          result.stopped = "budget";
          break;
        }
        throw err;
      }
    }
    // Recorded BEFORE the read: one attempt per page, so a read that fails is never paid for again and again.
    try {
      const marked = await deps.jobDb.markPageReread(page.id, reader);
      if (!marked) continue;
    } catch (err) {
      console.error("[maintenance-manual-worker] empty page reread not recorded", err);
      continue;
    }
    const outcome = await processPage(
      { ...deps, jobDb: secondReadJobDb(deps.jobDb), readPage: deps.readPageAs(reader) },
      page,
      cache,
    );
    if (outcome.read) {
      result.rereads += 1;
      if (deps.noteSecondReadSpend) {
        await deps.noteSecondReadSpend(reader, manualPageReadCostUSD(1, reader))
          .catch((err) => console.error("[maintenance-manual-worker] second-read spend not saved", err));
      }
    }
    result.rows += outcome.rows;
    if (outcome.stopRun) {
      result.stopped = outcome.stopped ?? result.stopped;
      break;
    }
  }
  return result;
}

/**
 * U1 (CR-07): a book left "reading" with no page job at all is an upload whose finish call was lost. There is exactly
 * one safe question to ask, and storage answers it: is the file in R2? A completed object only exists there once the
 * browser's PUT finished, so the book gets the pages it listed and is read as normal. If no object exists, the file
 * never arrived and the book is stopped with a plain reason instead of looking busy forever. It never queues anything
 * from a guess: the pages are the book's own list, and every value a recovered read produces is still a draft until a
 * person approves it, so a wrong file cannot reach a car by itself.
 *
 * A failed storage check (a network error, not a missing object) stops nothing: the next run asks again.
 */
async function recoverStuckUploads(deps: ManualWorkerDeps): Promise<void> {
  if (!deps.store) return;
  const stuck = await deps.jobDb.sweepStuckUploads(STUCK_UPLOAD_MINUTES, MAX_STUCK_UPLOADS_PER_RUN);
  for (const book of stuck) {
    let present: boolean;
    try {
      const head = deps.store.head ? await deps.store.head(MANUAL_BUCKET, book.file_key) : null;
      present = head != null && head.size > 0;
    } catch (err) {
      console.error("[maintenance-manual-worker] stuck upload not checkable", err);
      continue;
    }
    try {
      if (present) {
        const queued = await deps.jobDb.queuePages(book.manual_id, book.pages);
        console.log(`[maintenance-manual-worker] stuck upload given its pages: ${book.manual_id} (${queued})`);
      } else {
        const stopped = await deps.jobDb.stopStuckUpload(book.manual_id, STUCK_UPLOAD_REASON);
        console.log(`[maintenance-manual-worker] stuck upload stopped: ${book.manual_id} (${stopped})`);
      }
    } catch (err) {
      console.error("[maintenance-manual-worker] stuck upload not handled", err);
    }
  }
}

export async function runMaintenanceManualWorker(deps: ManualWorkerDeps): Promise<ManualWorkerResult> {
  const runId = crypto.randomUUID();
  const started = deps.now().getTime();
  const budget = deps.budgetMs ?? MANUAL_RUN_BUDGET_MS;
  const minPageTime = deps.minPageTimeMs ?? MANUAL_MIN_PAGE_TIME_MS;
  const maxPerRound = deps.maxPerRound ?? MAX_PER_ROUND;
  const checkGuards = deps.checkGuards ?? (() => checkProviderGuards("gemini"));

  const heldUntil = new Date(started + WORKER_LEASE_SECONDS * 1000).toISOString();
  const got = await deps.jobDb.tryAcquireWorkerLease(runId, heldUntil);
  if (!got) {
    return { skipped: true, pagesRead: 0, pagesFailed: 0, rowsWritten: 0, stopped: null, spent: false };
  }

  let pagesRead = 0;
  let pagesFailed = 0;
  let rowsWritten = 0;
  let stopped: string | null = null;
  const maxPages = deps.maxPages ?? (isEmptyPagesTurn(deps.now()) ? 1 : MAX_PAGES_PER_RUN);
  let pagesStarted = 0;
  let lookedAtEmpty = false;
  const spent = () =>
    pagesStarted >= PAGES_BEFORE_OTHER_WORK_WAITS || (pagesStarted > 0 && lookedAtEmpty) || deps.computingTimeLow?.() === true;

  try {
    await deps.jobDb.sweepStuck();

    // U1: before asking for any AI budget, clean up a book whose upload call was lost. It uses no model, and a
    // database error here must never stop a normal run from reading pages.
    try {
      await recoverStuckUploads(deps);
    } catch (err) {
      console.error("[maintenance-manual-worker] stuck-upload sweep failed", err);
    }

    try {
      await checkGuards();
    } catch (err) {
      if (err instanceof ProviderBlockedError) {
        // Step 6 item 3: the run still says it happened, and why: a paused or over-budget reader must not look like a
        // worker that stopped running.
        await deps.jobDb.saveBeat("budget", 0, 0).catch(() => {});
        return { skipped: false, pagesRead: 0, pagesFailed: 0, rowsWritten: 0, stopped: "budget", spent: false };
      }
      throw err;
    }

    const books = new Map<string, ManualBookRun>();
    const cache: WorkerCache = {
      manuals: new Map<string, ManualRow | null>(),
      books,
      categories: { rows: [] },
      versions: new Map<string, SpecVersion[]>(),
    };

    while (deps.now().getTime() - started < budget) {
      if (pagesStarted >= maxPages || deps.computingTimeLow?.()) {
        stopped = "time";
        break;
      }
      const pages = await deps.jobDb.claimPages(maxPerRound, PAGE_LEASE_SECONDS);
      if (!pages.length) break;

      let stop = false;
      let outOfTime = false;

      for (const page of pages) {
        const left = budget - (deps.now().getTime() - started);
        if (stop || outOfTime || left < minPageTime) {
          if (left < minPageTime) outOfTime = true;
          // Nothing was sent to the model, so the attempt is given straight back.
          await deps.jobDb.requeue(page.id, deps.now().toISOString());
          continue;
        }

        const outcome = await processPage(deps, page, cache);
        if (!outcome.untouched) pagesStarted += 1;
        if (outcome.read) pagesRead += 1;
        if (outcome.failed) pagesFailed += 1;
        rowsWritten += outcome.rows;
        if (outcome.stopRun) {
          stop = true;
          stopped = outcome.stopped ?? stopped;
        }
      }

      // R9-1: a claim shorter than the cap means nothing else is waiting right now, so the run's page reading is done
      // and every book it opened is let go. A full batch keeps them: the next round may hold more of the same book.
      if (pages.length < maxPerRound) books.clear();

      if (outOfTime && !stopped) stopped = "time";
      if (stop || outOfTime) break;
      if (deps.now().getTime() - started >= budget) break;
    }

    // R9-1: page reading is over; the empty-page pass below opens its own book, so this run's books are released first.
    books.clear();

    // Step 6 item 4: after the pages it read, the worker asks whether a page it found nothing on might be a miss: it
    // measures them (free, the page's own text) and reads the plausible ones once more with the other reader. It shares
    // this run's budget, so the edge call never grows past the 90 s it already had.
    try {
      const empty = spent()
        ? { measured: 0, rereads: 0, rows: 0, stopped: null }
        : await emptyPagesPass(
          pagesStarted ? { ...deps, maxEmptyMeasure: Math.min(deps.maxEmptyMeasure ?? EMPTY_MEASURE_PER_RUN, EMPTY_MEASURE_AFTER_A_PAGE) } : deps,
          { started, budget, minPageTime },
        );
      lookedAtEmpty = empty.measured + empty.rereads > 0;
      pagesRead += empty.rereads;
      rowsWritten += empty.rows;
      if (empty.stopped && !stopped) stopped = empty.stopped;
      if (empty.measured || empty.rereads) {
        console.log("[maintenance-manual-worker] empty pages " + JSON.stringify(empty));
      }
    } catch (err) {
      console.error("[maintenance-manual-worker] empty-page pass failed", err);
    }

    const result = { skipped: false, pagesRead, pagesFailed, rowsWritten, stopped, spent: spent() };
    // Step 6 item 3: the health card needs to know when the worker last finished, and in what state.
    await deps.jobDb.saveBeat(result.stopped, pagesRead, pagesFailed).catch((err) =>
      console.error("[maintenance-manual-worker] heartbeat not saved", err));
    return result;
  } finally {
    await deps.jobDb.releaseWorkerLease(runId).catch(() => {});
    const ran = deps.now().getTime() - started;
    if (spent() && ran < NEXT_RUN_SECONDS * 1000) {
      const turn = new Date(started + OTHER_WORK_TURN_SECONDS * 1000).toISOString();
      await deps.jobDb.tryAcquireWorkerLease(runId, turn).catch(() => false);
    }
  }
}

async function processPage(
  deps: ManualWorkerDeps,
  page: PageJobRow,
  cache: WorkerCache,
): Promise<PageOutcome> {
  const now = deps.now();

  if (!cache.manuals.has(page.manual_id)) {
    cache.manuals.set(page.manual_id, await deps.jobDb.loadManual(page.manual_id));
  }
  const manual = cache.manuals.get(page.manual_id) ?? null;
  if (!manual) {
    await deps.jobDb.finishPage(page.id, "failed", null, "This manual is no longer on file.");
    return { read: false, failed: true, rows: 0, stopRun: false };
  }
  if (manual.status === "stopped" || manual.status === "rejected") {
    await deps.jobDb.finishPage(page.id, "skipped", null, null);
    return { read: false, failed: false, rows: 0, stopRun: false, untouched: true };
  }
  // A navigation / multimedia book holds no maintenance values: its pages are skipped without a reader call, so no AI
  // page is ever spent on one and nothing can be written from it to a car (BU-ENG-23).
  if (manual.doc_type === "navigation") {
    await deps.jobDb.finishPage(page.id, "skipped", null, null);
    return { read: false, failed: false, rows: 0, stopRun: false, untouched: true };
  }
  if (!deps.store) {
    await deps.jobDb.requeueGiveBack(page.id, new Date(now.getTime() + BUDGET_RETRY_MS).toISOString());
    return { read: false, failed: false, rows: 0, stopRun: true, stopped: "storage" };
  }

  const store = deps.store;

  // Counted before anything heavy. A run the server kills cannot report itself; the sweep finds its page still marked
  // "reading" and fails it once this count is used up, so one page can never hold up every other book again.
  const attemptsAfter = await deps.jobDb.incrementAttempts(page.id);

  // R9-1: the page's own one-page copy first — the same copy the decide step and the screen read. Only a page with no
  // copy opens the stored book, once per run, and that one cutter also serves the page above below.
  let pagePdf: Uint8Array | null = await cachedPagePdf(store, manual.id, page.page_no);
  const wasCut = pagePdf == null;
  if (!pagePdf) {
    // R9-1 review (Claude): one open book at a time. A batch can hold pages of two 479-page books; keeping both parsed
    // for the whole run is the memory R9-1 removes, so another book's download and parse are let go first.
    for (const id of [...cache.books.keys()]) if (id !== manual.id) cache.books.delete(id);
    const run = manualBookRunOf(cache.books, manual.id);
    try {
      pagePdf = await cutPageFromBook({
        store,
        run,
        fileKey: manual.file_key,
        pageNo: page.page_no,
        openBook: deps.openBook,
      });
    } catch (err) {
      // A storage hiccup gives the page back (it is tried again).
      if (err instanceof BookStorageError) {
        console.error("[maintenance-manual-worker] manual unreadable", err);
        await deps.jobDb.requeueGiveBack(page.id, new Date(now.getTime() + BUDGET_RETRY_MS).toISOString());
        return { read: false, failed: false, rows: 0, stopRun: false };
      }
      // The page cannot be cut out, so reading it again will not help.
      const reason = err instanceof PdfProblemError
        ? err.message
        : "This page could not be taken out of the PDF.";
      await deps.jobDb.finishPage(page.id, "failed", null, reason);
      return { read: false, failed: true, rows: 0, stopRun: false };
    }
  }

  // Cache the one-page PDF the screen draws, after a cut only: a page read from its copy is already stored.
  if (wasCut) {
    try {
      await store.put(
        MANUAL_BUCKET,
        manualPagePdfKey(manual.id, page.page_no),
        pagePdf,
        "application/pdf",
        PAGE_CACHE_CONTROL,
      );
    } catch (err) {
      console.error("[maintenance-manual-worker] page cache failed", err);
    }
  }

  if (!cache.categories.rows.length) {
    try {
      cache.categories.rows = await deps.jobDb.loadCategories();
    } catch (err) {
      console.error("[maintenance-manual-worker] part types unreadable", err);
      await deps.jobDb.requeueGiveBack(page.id, new Date(now.getTime() + BUDGET_RETRY_MS).toISOString());
      return { read: false, failed: false, rows: 0, stopRun: false };
    }
  }

  // An owner's manual is read for the car's values; a maintenance sheet for its intervals.
  const isOwnersManual = manual.doc_type === "owners_manual";
  // BU-ENG-58: the page above's own text, so a chart that continues a heading printed there keeps it. Best effort:
  // a page with no text layer, or one that cannot be cut, sends no context and the page is read as before.
  // R9-1: that page comes from its own cached copy, else from the same one cutter as this page — never a second parse.
  const pageAbove = isOwnersManual && page.page_no > 1 && deps.pageText
    ? await pageAboveText(store, deps, cache, manual, page.page_no - 1).catch(() => "")
    : "";
  cache.last = { manualId: manual.id, pageNo: page.page_no, pdf: pagePdf };
  const prompt = isOwnersManual
    ? buildSpecsPagePrompt({
      pageNo: page.page_no,
      manualTitle: manual.title,
      market: manual.market,
      pageAbove,
    })
    : buildManualPagePrompt({
      pageNo: page.page_no,
      manualTitle: manual.title,
      market: manual.market,
      // Best effort: a page with no text layer hands over no sentences and is read as before.
      sentences: deps.pageText ? replacementSentences(await deps.pageText(pagePdf).catch(() => "")) : [],
    });

  try {
    // `readPage` answers with the model's raw JSON and the name of the reader that produced it.
    const read = await deps.readPage({
      model: deps.model,
      prompt,
      pdfBytes: pagePdf,
      pageNo: page.page_no,
    });

    if (isOwnersManual) {
      const parsed = parseSpecsPage(read.raw);

      // Step 5a item 2: keep the 型式 rows this page printed on the book BEFORE this page's values are placed — a book
      // whose cover printed no model code (the Dyna) uses them from this page on. Best effort: a problem on the book
      // row never loses a page that has already been read.
      if (parsed.typeCodes.length && deps.jobDb.saveTypeCodes) {
        try {
          const added = await deps.jobDb.saveTypeCodes(manual.id, page.page_no, parsed.typeCodes);
          if (added > 0 && !(manual.model_codes ?? []).length) {
            const refreshed = await deps.jobDb.loadManual(manual.id);
            if (refreshed) {
              manual.model_codes = refreshed.model_codes;
              cache.manuals.set(manual.id, refreshed);
            }
          }
        } catch (err) {
          console.error("[maintenance-manual-worker] 型式 rows not saved", err);
        }
      }

      // An owner's manual page may also print an interval (tyre rotation, cabin filter): those are the same
      // draft rules a maintenance sheet produces, read by the same parser.
      const built = buildDraftRows({
        manualId: manual.id,
        pageNo: page.page_no,
        parsed: parsed.intervals,
        categories: cache.categories.rows,
      });
      const writtenRules = await deps.jobDb.replacePageDrafts(manual.id, page.page_no, built.rows);

      // One book, one check: the cars of every family the book covers, so "4WD" ticks the 4WD cars directly.
      const families = [manual.platform_id, ...(manual.extra_platform_ids ?? [])];
      // Only the book's own make and model(s): never a badge twin in the same family. A book printed for two badges
      // (BU-ENG-32) reads both of them; a one-badge book asks exactly as it always has.
      const models = Array.isArray(manual.models) ? manual.models : [];
      const limit = scopeLimitOf(manual);
      const versionKey = [families.join(","), manual.make ?? "", manual.model ?? "", models.join(","), limit.leftOut.join(","), limit.onlyCars?.join(",") ?? "any"].join("|");
      if (!cache.versions.has(versionKey)) {
        cache.versions.set(versionKey, await deps.jobDb.loadVersions(families, {
          make: manual.make ?? null,
          model: manual.model ?? null,
          ...(models.length ? { models } : {}),
          ...(limit.leftOut.length || limit.onlyCars ? limit : {}),
        }));
      }
      const specRows = buildSpecDraftRows({
        // Batch C4: a page that prints an H11 and an HB3 for one headlamp prints its low and its high beam.
        parsed: withBeamsFromBulbs(parsed.rows),
        // R8-05b: the page these rows were read from. With the book's own page → engine-size map (`仕様：13G` prints
        // 1,317) a page's figure is ticked on that engine's car only, tyres and bulbs included.
        evidencePage: page.page_no,
        // Only the versions the document's years cover are pre-ticked; the owner can tick more.
        // 6 Dec: strict — a book whose years reach none of the cars pre-ticks none (never "every car").
        versions: versionsInYears(cache.versions.get(versionKey) ?? [], manual.year_from, manual.year_to, manual.month_from ?? null, manual.month_to ?? null, { strict: true }),
        // The engine the owner confirmed for this book; until then Roam ticks only what the page itself proves.
        // BU-ENG-41: and the powertrain the book proves from its own words, and the 型式 codes it prints.
        book: {
          engineCodes: manual.engine_codes ?? null,
          market: manual.market,
          marketGate: true,
          powertrain: manual.powertrain ?? null,
          modelCodes: manual.model_codes ?? null,
          pageEngineCc: manual.page_engine_cc ?? null,
          families,
        },
        // BU-ENG-52 / 56: the book's other rows, so a no-remark row whose key the book prints again under another
        // heading waits instead of ticking every car.
        bookRows: await deps.jobDb.loadSpecRows(manual.id),
      });
      const writtenSpecs = await deps.jobDb.replacePageSpecs(manual.id, page.page_no, specRows);

      const total = writtenRules + writtenSpecs;
      // L1 (CR-03): the values this page threw away because Roam has no home for them are kept on the page job.
      await deps.jobDb.finishPage(page.id, "done", total, null, read.reader, parsed.dropped);
      return { read: true, failed: false, rows: total, stopRun: false };
    }

    const parsed = parseManualPage(read.raw);
    const built = buildDraftRows({
      manualId: manual.id,
      pageNo: page.page_no,
      parsed: parsed.rows,
      categories: cache.categories.rows,
    });

    const written = await deps.jobDb.replacePageDrafts(manual.id, page.page_no, built.rows);
    await deps.jobDb.finishPage(page.id, "done", written, null, read.reader, parsed.dropped);
    return { read: true, failed: false, rows: written, stopRun: false };
  } catch (err) {
    if (err instanceof ProviderBlockedError) {
      await deps.jobDb.requeueGiveBack(page.id, new Date(deps.now().getTime() + BUDGET_RETRY_MS).toISOString());
      return { read: false, failed: false, rows: 0, stopRun: true, stopped: "budget" };
    }

    const max = deps.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    const message = cleanLastError(pageErrorText(err));
    if (attemptsAfter >= max) {
      await deps.jobDb.finishPage(page.id, "failed", null, message);
      return { read: false, failed: true, rows: 0, stopRun: false };
    }
    const backoffMs = Math.pow(2, attemptsAfter) * 60_000;
    // The reason stays on the page while it waits, so the screen can say why it is being tried again.
    await deps.jobDb.requeue(page.id, new Date(deps.now().getTime() + backoffMs).toISOString(), message);
    return { read: false, failed: false, rows: 0, stopRun: false };
  }
}
