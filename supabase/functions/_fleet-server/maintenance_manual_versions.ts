/**
 * Step E (docs/manuals-waiting-to-zero-plan.md §2 E-1): each book's version page is read ONCE.
 *
 * Why: Step D's car adder (D-5) adds a 4WD / manual / turbo version from the book's OWN version row (型式 / chassis
 * type + engine + size + drive + gearbox + fuel). It reads those rows from `maintenance_manual.type_codes`, and on live
 * only ONE of 582 books holds any, because most books were read before Step D asked for them. With no rows, hundreds of
 * Fit 4WD / manual figures keep waiting. This pass finds each book's version / specifications page, reads it for
 * version rows only, saves them with their page, and — in the same book's turn — runs the Step B / D car adder and
 * places the book's waiting drafts again.
 *
 * The rules it keeps:
 *   - The book is the only truth. It reads what the page prints; a row with no printed code is never invented, and a
 *     figure is never taken from the row above or below.
 *   - Only the book's version page is read, and only for version rows: no spec value is written from this read.
 *   - A book is stamped once (`version_rows_checked_at` + `version_rows_found`), so a book that prints no version table
 *     is never paid for twice and the walk resumes where it stopped.
 *   - Paced: a few books a call, one at a time, inside the caller's time budget, behind the same provider guards
 *     (kill switch, daily / monthly cap) and the same spend note as every other paid page read.
 *   - Nothing is approved here: every car still goes through the adder that stamps `added_from_manual_id` +
 *     `added_from_page` ("added from book, page N").
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { ProviderBlockedError } from "./api_usage_logger.ts";
import { manualPageReadCostUSD } from "./api_pricing.ts";
import type { DecideManual } from "./maintenance_manual_decide.ts";
import type { ManualReaderName } from "./maintenance_manual_settings.ts";
import {
  MAX_TYPE_CODES_PER_PAGE,
  parseTypeCodes,
  type ParsedTypeCode,
} from "./maintenance_manual_specs_prompt.ts";

/**
 * 6 Dec fix: the version pass reads ONLY the one-page copies saved when the book was first read. A page with no saved
 * copy is skipped; the pass never downloads and opens the whole book (a 533-page book ran the worker out of memory
 * every minute for 4 hours). Whatever the saved pages give is what the book gets.
 */
export class PageNotSavedError extends Error {
  constructor(pageNo: number) {
    super(`page ${pageNo} has no saved copy`);
    this.name = "PageNotSavedError";
  }
}

/** One book a run in the minute worker: a few books a minute, never a walk of the library in one call. */
export const VERSION_BOOKS_PER_RUN = 1;
/** "Measure it on 3 books first": the most one admin call may take. */
export const VERSION_BOOKS_MAX = 3;
/** A version table is one page of a book; a second and third page are only read when the table continues. */
export const VERSION_PAGES_PER_BOOK = 3;
/** Live 3-book check: the most spec pages read as pictures when the text finds no version table (one per grade). */
export const VERSION_EVIDENCE_PAGES_MAX = 6;
/** Batch C: Toyota prints its 型式 table a few pages AFTER the capacity pages (Coaster p.384, HiAce p.521). */
export const VERSION_AFTER_EVIDENCE_PAGES = 6;
/** Pages whose own text is measured per book (free, no model call) before any page is read. */
export const VERSION_PAGE_PROBES = 18;
/**
 * Working out a page's words is nearly all of a hunt's computing time, and a worker has 2 seconds in all. After this much
 * of it the hunt goes on in the next run (2 Jan 2027: the 18 heavy pages of an NV350 Caravan book were too much for one
 * run; it was killed three times on each of three books, and they were then left out for good).
 */
export const VERSION_WORDS_MS = 900;
/** A slow moment never cuts a hunt shorter than this many new pages; only the runtime's own warning does. */
export const VERSION_MIN_NEW_PAGES = 6;
/** A run's own budget: the edge call has 150 s, and this pass is never the only thing in it. */
export const VERSION_RUN_BUDGET_MS = 45_000;
/** A book is only started with this much of the budget left (one page read plus the adder and the re-place). */
export const VERSION_MIN_BOOK_MS = 20_000;
/** How many front pages of a book are probed when it lists few pages: a 主要諸元 table sits near the front. */
export const VERSION_FRONT_PAGES = 12;

/** The book columns the re-place pass (`retickDrafts`) reads. */
export const VERSION_BOOK_COLUMNS =
  "id, platform_id, extra_platform_ids, market, title, make, model, models, page_count, pages, page_from, page_offset, " +
  "year_from, year_to, month_from, month_to, engine_codes, model_codes, powertrain, page_engine_cc, car_scope, doc_type, status";

/* ----------------------------------------------------------------------------------------------------------------
 * The page finder
 * -------------------------------------------------------------------------------------------------------------- */

/**
 * The headings a version / specification table prints, in the three languages the books use. The STRONG words name
 * that table itself (型式 is the chassis type, 主要諸元 the main specifications); the WEAK ones (仕様, "specifications")
 * also appear on pages that print no table, so they need more evidence.
 */
const VERSION_TABLE_STRONG =
  /型式|車両型式|主要諸元|諸元表|\bmodel\s*codes?\b|\bchassis\s*(?:type|code|number)\b|\bvehicle\s*type\b/i;
const VERSION_TABLE_WEAK = /仕様|specifications?/i;

/** A chassis type or engine code: letters AND digits together (GK5, NCP58G, L15Z, 1NZ-FE). A bare word is never one. */
const CODE_TOKEN = /[A-Z]{1,4}[- ]?\d{1,4}[A-Z]{0,3}/g;

/**
 * Claude go-live review: a capacity / tyre page prints tyre sizes ("185/60R15 84H") and oil grades ("0W-20"), whose
 * letter + digit parts ("R15", "W20", "84H") look like codes. They are taken out before the codes are counted, so a
 * specifications page is not mistaken for the version table.
 */
const NOT_A_CODE = /\b[A-Z]?\d{3}\/\d{2}\s*Z?R\s*\d{2}(?:\s*\d{2,3}\s*[A-Z])?|\b\d{1,2}\s*W\s*-?\s*\d{2}\b/gi;

/** How many chassis / engine codes the page prints (distinct). A code is at least three characters ("GK5"). */
export function codeTokensIn(text: string): number {
  const set = new Set<string>();
  for (const m of String(text ?? "").replace(NOT_A_CODE, " ").toUpperCase().matchAll(CODE_TOKEN)) {
    const token = m[0].replace(/[\s-]/g, "");
    if (token.length >= 3 && /[0-9]/.test(token) && /[A-Z]/.test(token)) set.add(token);
  }
  return set.size;
}

/**
 * Does this page's own text print a version table? A table page names the table (型式 / 主要諸元 / model code …) AND
 * prints the codes themselves — two for a strong heading, three for a weak one, so a page that merely says
 * "cold-weather specification" is never mistaken for the book's version table.
 */
export function versionPageWords(text: string | null | undefined): boolean {
  const value = String(text ?? "");
  if (!value.trim()) return false;
  const strong = VERSION_TABLE_STRONG.test(value);
  const weak = VERSION_TABLE_WEAK.test(value);
  if (!strong && !weak) return false;
  return codeTokensIn(value) >= (strong ? 2 : 3);
}

/**
 * Claude go-live review: how sure the page is the version table, for ordering. 2 = it names the table itself
 * (主要諸元 / 車両型式 / 諸元表 / model code / chassis type, or a 型式 that is not the engine's エンジン型式); 1 = only a weak
 * heading or the engine's 型式 (a capacity page prints those too); 0 = not a table page.
 */
export function versionPageScore(text: string | null | undefined): number {
  if (!versionPageWords(text)) return 0;
  const value = String(text ?? "");
  const named = /車両型式|主要諸元|諸元表|\bmodel\s*codes?\b|\bchassis\s*(?:type|code|number)\b|\bvehicle\s*type\b/i.test(value) ||
    /型式/.test(value.replace(/エンジン\s*型式/g, ""));
  return named ? 2 : 1;
}

/**
 * The pages worth measuring, most likely first, capped: the pages the book already marks as specification pages (the
 * only lead on a scanned book), the pages its own reader listed, then a bounded window from the front of the book
 * (a 主要諸元 table sits near the front). Deduped, and never outside the book.
 */
export function versionPageCandidates(
  book: {
    spec_pages?: number[] | null;
    evidence_pages?: number[] | null;
    book_pages?: number[] | null;
    page_from?: number | null;
    page_count?: number | null;
  },
  max = VERSION_PAGE_PROBES,
): number[] {
  const pageCount = Number(book.page_count ?? 0);
  const cap = pageCount > 0 ? pageCount : 20_000;
  const out: number[] = [];
  const seen = new Set<number>();
  const add = (raw: unknown) => {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > cap || seen.has(n)) return;
    seen.add(n);
    out.push(n);
  };
  for (const p of book.spec_pages ?? []) add(p);
  // Claude review R-E4: the 仕様 section the book's own figures came from, and the pages beside it (the 主要諸元
  // table sits next to the capacity table, usually at the BACK of a Japanese book). Nearest pages first.
  const evidence = [...new Set(book.evidence_pages ?? [])].sort((a, b) => a - b);
  for (const step of [0, 1, -1, 2, -2]) {
    for (const p of evidence) {
      if (out.length >= max) break;
      add(p + step);
    }
  }
  for (const p of book.book_pages ?? []) {
    if (out.length >= max) break;
    add(p);
  }
  const from = Math.max(1, Number(book.page_from ?? 1));
  for (let p = from; p <= Math.min(cap, from + VERSION_FRONT_PAGES - 1); p += 1) {
    if (out.length >= max) break;
    add(p);
  }
  for (let p = 2; p <= Math.min(cap, VERSION_FRONT_PAGES + 1); p += 1) {
    if (out.length >= max) break;
    add(p);
  }
  return out.slice(0, max);
}

/** What a page's own text said: its score as a version page, and whether it has a usable text layer. */
export type MeasuredPage = { score: number; typed: boolean };

/** What is kept of a book's hunt between runs: its measured pages, and how many there were when the last run began. */
export type HuntNotes = { pages: Map<number, MeasuredPage>; began: number | null };

/**
 * Measures the candidate pages' own text (free: no model call) and answers the pages that really print a version
 * table. Stops at `maxPages` findings and at `maxProbes` measured pages, so one long book cannot eat a run.
 */
export async function findVersionPages(args: {
  candidates: number[];
  textOfPage: (pageNo: number) => Promise<string>;
  maxPages?: number;
  maxProbes?: number;
  timeLeft?: () => number;
  minTimeMs?: number;
  /** The pages measured by an earlier run: they cost nothing now. */
  measured?: Map<number, MeasuredPage>;
  /** Called after each newly measured page, so that a run that is killed loses none. */
  onMeasured?: () => Promise<void>;
  /** True when the run has no computing time for another page: the hunt then goes on in the next run. */
  enough?: (newPages: number) => boolean;
}): Promise<{ pages: number[]; probed: number; typed: boolean; unfinished: boolean }> {
  const maxPages = Math.max(1, args.maxPages ?? VERSION_PAGES_PER_BOOK);
  const maxProbes = Math.max(1, args.maxProbes ?? VERSION_PAGE_PROBES);
  const hits: Array<{ page: number; score: number; order: number }> = [];
  let probed = 0;
  let typed = false;
  let newPages = 0;
  const measured = args.measured ?? new Map<number, MeasuredPage>();
  for (const pageNo of args.candidates) {
    // Claude go-live review: the pages are ranked before any is read, so a capacity page tried first can no longer take
    // every slot from the real table beside it. Probing stops early only once enough pages NAME the table.
    if (hits.filter((h) => h.score >= 2).length >= maxPages || probed >= maxProbes) break;
    if (args.timeLeft && args.timeLeft() < (args.minTimeMs ?? 5_000)) break;
    let page = measured.get(pageNo);
    if (!page) {
      if (args.enough?.(newPages)) return { pages: [], probed, typed, unfinished: true };
      try {
        const text = await args.textOfPage(pageNo);
        // A page with a usable text layer: a version table would have been found here if it printed one.
        page = { score: versionPageScore(text), typed: text.trim().length >= 200 };
        newPages += 1;
        measured.set(pageNo, page);
        await args.onMeasured?.();
      } catch {
        // No saved copy, or storage did not answer: nothing is known about the page, so nothing is kept about it.
        page ??= { score: 0, typed: false };
      }
    }
    probed += 1;
    if (page.typed) typed = true;
    if (page.score > 0) hits.push({ page: pageNo, score: page.score, order: hits.length });
  }
  const pages = hits
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, maxPages)
    .map((h) => h.page);
  return { pages, probed, typed, unfinished: false };
}

/* ----------------------------------------------------------------------------------------------------------------
 * The version-only read
 * -------------------------------------------------------------------------------------------------------------- */

/**
 * The prompt for ONE page: version rows only. The reader is told, once and plainly, that nothing else on the page is
 * wanted — no capacity, no tyre, no bulb, no interval — because this read exists to fill the car adder's own table and
 * never to write a value.
 */
export function buildVersionPagePrompt(args: { pageNo: number; manualTitle: string; market: string }): string {
  const title = String(args.manualTitle ?? "").trim().slice(0, 160) || "this car's owner's manual";
  const pageNo = Math.max(1, Math.floor(Number(args.pageNo) || 1));
  return [
    `You are reading page ${pageNo} of ${title} (market ${args.market}).`,
    "This page prints the vehicle specification table (型式 / 車両型式 / 主要諸元 / model code of the car).",
    "Return the VERSION ROWS ONLY. Do not return capacities, fluids, tyres, pressures, bulbs, batteries, fuel figures or",
    "replacement intervals: only the table of the cars' own build.",
    "",
    "Return JSON only, in this exact shape:",
    '{"type_codes":[{"code":"<型式 / chassis type, e.g. NCP58G>","engine":"<engine code, e.g. 1NZ-FE, or null>",',
    `"engine_cc":"<the 排気量 / engine size in cc, e.g. 1496, or null>","drive":"<2WD|4WD or null>",`,
    '"gearbox":"<AT|MT|CVT or null>","fuel":"<the fuel word printed for that row, or null>",',
    '"body":"<the 車両形状 / body / frame words printed for that row, as printed, or null>",',
    '"body_en":"<the same body words in English, comma-separated, e.g. bus, short frame - or null>",',
    '"grade":"<the grade printed for that row, e.g. DX, or null>","page":' + pageNo + "}]}",
    "",
    "Rules:",
    "- One object per PRINTED row of the table. Every figure of a row stays on that row: never take a number from the row",
    "  above or below, and never mix two rows that share a column.",
    "- code is the 型式 / chassis type printed for that row (letters and digits together, e.g. NCP58G, GK5, KDH201V).",
    "  A row with no printed code is not returned: never invent a code and never use a grade or a trim as one.",
    "- engine is the エンジン型式 / engine code printed in the SAME row (e.g. 1NZ-FE, L15Z). Null when the row prints none.",
    "- engine_cc is the 排気量 / engine size printed in the SAME row, in cc (1496, never 1.5). Null when the row prints none.",
    "- drive is the printed 2WD / 4WD (or FF / FR / RR); gearbox is the printed AT / MT / CVT / DCT / AMT.",
    "- fuel is the fuel word the page prints for that row (ガソリン, ディーゼル, LPG, hybrid). Null when the row prints none.",
    "- body is every body / shape / frame / roof / width word the SAME row prints (the 車両形状 column, e.g.",
    "  バス（ショートフレーム車）, バン, ワイド, ハイルーフ). body_en is the same words in plain English, one phrase per printed",
    '  idea, comma-separated: バス（ショートフレーム車） → "bus, short frame"; 超ロングフレーム → "super long frame";',
    '  ワイド → "wide body". Null when the row prints none.',
    "- grade is the grade / trim name printed in the SAME row (DX, GL, X). Null when the row prints none.",
    `- page is the PDF page you are reading: ${pageNo}.`,
    '- Answer {"type_codes":[]} when the page prints no such table. Never guess one row to have something to answer.',
    "- Answer with the JSON object only: no prose, no markdown, no code fence.",
  ].join("\n");
}

/** The model's answer read as version rows, in the shape Step D saves (and never more than a table page holds). */
export function parseVersionPage(raw: unknown, pageNo: number): ParsedTypeCode[] {
  let list: unknown = [];
  if (Array.isArray(raw)) list = raw;
  else if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    list = obj.type_codes ?? obj.typeCodes ?? obj.model_code_rows ?? obj.rows ?? [];
  }
  return parseTypeCodes(list, pageNo).slice(0, MAX_TYPE_CODES_PER_PAGE);
}

/** One parsed row as the database saver reads it (snake_case, the shape `maintenance_manual_type_codes_save` keeps). */
export function versionRowPayload(rows: ParsedTypeCode[]): Array<Record<string, unknown>> {
  return rows.slice(0, MAX_TYPE_CODES_PER_PAGE).map((row) => ({
    code: row.code,
    engine: row.engine,
    engine_cc: row.engineCc,
    drive: row.drive,
    gearbox: row.gearbox,
    fuel: row.fuel,
    page: row.page,
    body: row.body ?? [],
    grade: row.grade ?? null,
  }));
}

/* ----------------------------------------------------------------------------------------------------------------
 * The paced pass
 * -------------------------------------------------------------------------------------------------------------- */

export type VersionBook = {
  manual_id: string;
  title: string;
  make: string | null;
  model: string | null;
  market: string;
  doc_type: string;
  file_key: string;
  page_count: number;
  page_from: number;
  page_offset: number;
  book_pages: number[];
  spec_pages: number[];
  /** Claude review R-E4: the pages the book's own capacity / tyre / fuel figures came from (its 仕様 section). */
  evidence_pages?: number[];
};

export type VersionBookResult = {
  manual_id: string;
  title: string;
  /** The pages whose own text was measured (free) before any page was read. */
  pages_probed: number;
  /** The pages actually read for version rows. */
  pages_read: number[];
  /** Version rows this book's read left on it (0 = the book prints no version table). */
  version_rows: number;
  /** Cars the Step B / D adder added from those rows ("added from book, page N"). */
  cars_added: number;
  /** Waiting values the re-place pass moved. */
  drafts_placed: number;
  /** TRUE when the book printed a version table. */
  found: boolean;
  /** Batch C: pages the read wanted that have no saved one-page copy yet (the book stays "not read yet"). */
  pages_not_saved?: number[];
  stamp: "stamped" | "not_stamped";
  note: string | null;
};

export type VersionPassResult = {
  books: VersionBookResult[];
  /** The books still to look at after this call (0 = every book has been looked at). */
  books_left: number;
  /** "time" / "budget" / "storage" when the pass had to stop before its books. */
  stopped: string | null;
  /** True when a book's hunt used this run's computing time: the run should end here. */
  spent?: boolean;
};

export type VersionPassDeps = {
  supabase: SupabaseClient;
  model: string;
  /** One page read with one named reader. */
  readPage: (reader: ManualReaderName, input: {
    model: string;
    prompt: string;
    pdfBytes: Uint8Array;
    pageNo: number;
    picture?: boolean;
  }) => Promise<unknown>;
  /** The one-page PDF of the book (the same helper the decide step reads a page with). */
  pagePdf: (manual: DecideManual, pageNo: number) => Promise<Uint8Array>;
  /** A one-page PDF's own text layer, "" for a scanned page. */
  pageText: (pageBytes: Uint8Array) => Promise<string>;
  /** What is kept of this book's hunt. With these two a hunt may stop half-way and go on in the next run. */
  loadHunt?: (manualId: string) => Promise<HuntNotes>;
  saveHunt?: (manualId: string, notes: HuntNotes) => Promise<void>;
  /** True once the runtime has said the computing time is nearly used. */
  computingTimeLow?: () => boolean;
  /** Milliseconds, for timing the words of a page. */
  clock?: () => number;
  /** The shared provider guards: kill switch, monthly / daily budget. */
  checkGuardsFor: (reader: ManualReaderName) => Promise<void>;
  /** What one page read cost, added to today's figure (best effort). */
  noteSpend?: (reader: ManualReaderName, usd: number) => Promise<void>;
  /** Places the book's waiting drafts again by the one rule (`retickDrafts`). */
  retick: (book: Record<string, unknown>) => Promise<number>;
  now: () => Date;
};

export type VersionPassOptions = {
  /** How many books this call may look at (1 by default, 3 for the measured run). */
  books?: number;
  /** Only books of this make ("Honda", "Toyota"): the measured run names one book of each. */
  make?: string | null;
  /** Only this one book. */
  manualId?: string | null;
  /** Carry on from the last book of the previous call. */
  after?: string | null;
  budgetMs?: number;
  startedAt?: number;
  /** The reader; the page's picture is read with the book reader (DeepSeek by default). */
  reader?: ManualReaderName;
};

function num(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

async function rpc<T>(supabase: SupabaseClient, name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message ?? String(error)}`);
  return data as T;
}

function bookOf(row: Record<string, unknown>): VersionBook {
  const ints = (value: unknown): number[] =>
    Array.isArray(value) ? value.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n >= 1) : [];
  return {
    manual_id: String(row.manual_id ?? ""),
    title: String(row.title ?? ""),
    make: row.make == null ? null : String(row.make),
    model: row.model == null ? null : String(row.model),
    market: String(row.market ?? ""),
    doc_type: String(row.doc_type ?? ""),
    file_key: String(row.file_key ?? ""),
    page_count: num(row.page_count),
    page_from: num(row.page_from) || 1,
    page_offset: num(row.page_offset),
    book_pages: ints(row.book_pages),
    spec_pages: ints(row.spec_pages),
    evidence_pages: ints(row.evidence_pages),
  };
}

/**
 * ONE paced call: the next books with no version rows yet are looked at, one at a time. For each book the pass
 *   1. finds the version page (its own text layer, else the page the book already marks as a specification page);
 *   2. reads ONLY those pages, for version rows only;
 *   3. saves the rows with their page, runs the Step B / D car adder, places the book's waiting drafts again;
 *   4. stamps the book, so it is never read for this again.
 * A book whose read failed is NOT stamped: the next call tries it again. A book that prints no table IS stamped, with
 * 0 rows. Everything is best-effort per book, so one damaged book never stops the walk.
 */
export async function runVersionPagePass(
  deps: VersionPassDeps,
  opts: VersionPassOptions = {},
): Promise<VersionPassResult> {
  const started = opts.startedAt ?? deps.now().getTime();
  const budget = opts.budgetMs ?? VERSION_RUN_BUDGET_MS;
  const limit = Math.max(1, Math.min(Math.floor(opts.books ?? VERSION_BOOKS_PER_RUN), VERSION_BOOKS_MAX));
  const reader: ManualReaderName = opts.reader ?? "deepseek";
  const timeLeft = () => budget - (deps.now().getTime() - started);

  const rows = await rpc<Array<Record<string, unknown>>>(deps.supabase, "mm_version_books_to_check", {
    p_limit: limit,
    p_after: opts.after ?? null,
    p_make: opts.make ?? null,
    p_manual_id: opts.manualId ?? null,
  });
  const list = (Array.isArray(rows) ? rows : []).map(bookOf).filter((b) => b.manual_id);
  const leftAtStart = num((Array.isArray(rows) ? rows[0] : null)?.books_left);

  const result: VersionPassResult = { books: [], books_left: Math.max(0, leftAtStart), stopped: null };
  let done = 0;

  for (const book of list) {
    if (timeLeft() < VERSION_MIN_BOOK_MS) {
      result.stopped = result.stopped ?? "time";
      break;
    }
    try {
      await deps.checkGuardsFor(reader);
    } catch (err) {
      if (err instanceof ProviderBlockedError) {
        result.stopped = "budget";
        break;
      }
      throw err;
    }

    const outcome = await versionBookPass(deps, book, {
      reader,
      timeLeft,
      minTimeMs: VERSION_MIN_BOOK_MS,
    });
    result.books.push(outcome);
    if (outcome.note === HUNT_UNFINISHED) {
      result.stopped = outcome.note;
      result.spent = true;
      break;
    }
    done += 1;
    if (outcome.note && outcome.stamp === "not_stamped") result.stopped = result.stopped ?? outcome.note;
  }

  result.books_left = Math.max(0, leftAtStart - done);
  return result;
}

/** A book's note when its hunt goes on in the next run. */
const HUNT_UNFINISHED = "computing time";

/** One book: find, read, save, add the cars, place the drafts again, stamp. Never throws for a reading problem. */
async function versionBookPass(
  deps: VersionPassDeps,
  book: VersionBook,
  opts: { reader: ManualReaderName; timeLeft: () => number; minTimeMs: number },
): Promise<VersionBookResult> {
  const outcome: VersionBookResult = {
    manual_id: book.manual_id,
    title: book.title,
    pages_probed: 0,
    pages_read: [],
    version_rows: 0,
    cars_added: 0,
    drafts_placed: 0,
    found: false,
    stamp: "not_stamped",
    note: null,
  };

  const manual: DecideManual = {
    id: book.manual_id,
    title: book.title,
    market: book.market,
    fileKey: book.file_key,
    pageOffset: book.page_offset,
  };
  // One page's bytes, fetched at most once per page: the finder and the read both need it.
  const pages = new Map<number, Uint8Array>();
  const pageBytes = async (pageNo: number): Promise<Uint8Array> => {
    const hit = pages.get(pageNo);
    if (hit) return hit;
    const bytes = await deps.pagePdf(manual, pageNo);
    pages.set(pageNo, bytes);
    return bytes;
  };

  // 6 Dec fix: the try is counted BEFORE the book is touched. A run that dies on the book (out of memory, timeout) never
  // reaches a "failed" line, so counting afterwards let one book block the line forever. After 3 tries it is skipped.
  // A run that goes on with a hunt the last run got further with uses no try: only the first run, a run after one that got
  // nowhere, and the paid reading below do.
  let counted = false;
  const useTry = async () => {
    if (counted) return;
    counted = true;
    await countTry(deps, book.manual_id);
  };
  const { loadHunt, saveHunt } = deps;
  const notes = loadHunt && saveHunt ? await loadHunt(book.manual_id) : null;
  if (!notes || notes.began === null || notes.pages.size <= notes.began) await useTry();
  if (notes && saveHunt) {
    notes.began = notes.pages.size;
    await saveHunt(book.manual_id, notes);
  }

  // 1. The version page(s): the book's own text layer first.
  let candidates: number[];
  try {
    candidates = versionPageCandidates(book);
  } catch {
    candidates = [];
  }
  const clock = deps.clock ?? (() => performance.now());
  let wordsMs = 0;
  let found: Awaited<ReturnType<typeof findVersionPages>>;
  try {
    found = await findVersionPages({
      candidates,
      textOfPage: async (pageNo) => {
        const bytes = await pageBytes(pageNo);
        const from = clock();
        const text = await deps.pageText(bytes);
        wordsMs += clock() - from;
        return text;
      },
      ...(notes && saveHunt
        ? {
          measured: notes.pages,
          onMeasured: () => saveHunt(book.manual_id, notes),
          enough: (newPages: number) =>
            newPages > 0 && (deps.computingTimeLow?.() === true || (wordsMs >= VERSION_WORDS_MS && newPages >= VERSION_MIN_NEW_PAGES)),
        }
        : {}),
      maxPages: VERSION_PAGES_PER_BOOK,
      maxProbes: VERSION_PAGE_PROBES,
      timeLeft: opts.timeLeft,
      minTimeMs: Math.min(opts.minTimeMs, 10_000),
    });
  } catch (err) {
    outcome.note = err instanceof Error ? err.message : "the book could not be opened";
    return outcome;
  }
  outcome.pages_probed = found.probed;
  if (found.unfinished) {
    outcome.note = HUNT_UNFINISHED;
    return outcome;
  }

  // A scanned book (no usable text layer) keeps its table on the page it already marks as a specification page.
  // Claude go-live review: only a scanned book. A typed book's text was measured, so no table there means none.
  let toRead = found.pages;
  if (!toRead.length && !found.typed && book.spec_pages.length) {
    toRead = book.spec_pages.slice(0, 2).filter((p) => p <= Math.max(1, book.page_count));
  }
  // Live 3-book check (5 Dec): Japanese books often have no readable Japanese text (only page numbers come out), so
  // the text finder can never see 型式, and their index pages make the book look "typed". A Honda book prints each
  // grade's 型式 on its own 仕様 page — the very pages the book's capacity / tyre / fuel figures came from. So when the
  // text finds nothing, those pages are read as pictures: every one of them (one per grade), at most 6, about $0.01.
  let readAll = false;
  let afterEvidence: number[] = [];
  if (!toRead.length) {
    const evidence = [...new Set((book.evidence_pages ?? []).filter((p) => p >= 1 && p <= Math.max(1, book.page_count)))]
      .sort((x, y) => x - y)
      .slice(0, VERSION_EVIDENCE_PAGES_MAX);
    if (evidence.length) {
      toRead = evidence;
      readAll = true;
      // After the LAST page any figure came from (not only the first 6 read here), skipping the pages just read.
      const allEvidence = (book.evidence_pages ?? []).filter((p) => p >= 1 && p <= Math.max(1, book.page_count));
      afterEvidence = pagesAfterEvidence(allEvidence.length ? allEvidence : evidence, book.page_count)
        .filter((p) => !evidence.includes(p));
    }
  }

  if (!toRead.length) {
    // The book prints no page to read: stamp it (0 rows) so it is never looked for again.
    outcome.stamp = await stampBook(deps, book.manual_id, 0);
    outcome.note = outcome.stamp === "stamped" ? null : "the stamp could not be saved";
    return outcome;
  }

  await useTry();

  // 2. Read ONLY those pages, version rows only, from the page's picture (a table keeps which figure is in which row).
  const rowsByPage: Array<{ page: number; rows: ParsedTypeCode[] }> = [];
  const notSaved: number[] = [];
  let lastError: string | null = null;
  let readFailed = false;
  let cutShort = false;
  let blocked = false;
  const readOne = async (pageNo: number): Promise<void> => {
    try {
      const raw = await deps.readPage(opts.reader, {
        model: deps.model,
        prompt: buildVersionPagePrompt({ pageNo, manualTitle: book.title, market: book.market }),
        pdfBytes: await pageBytes(pageNo),
        pageNo,
        picture: true,
      });
      outcome.pages_read.push(pageNo);
      if (deps.noteSpend) {
        await deps.noteSpend(opts.reader, manualPageReadCostUSD(1, opts.reader))
          .catch((err) => console.error("[maintenance-manual-versions] spend not noted", err));
      }
      const parsed = parseVersionPage(raw, pageNo);
      if (parsed.length) rowsByPage.push({ page: pageNo, rows: parsed });
    } catch (err) {
      if (err instanceof ProviderBlockedError) {
        blocked = true;
        return;
      }
      // 6 Dec fix: no saved copy of this page — skip it and take what the other pages give.
      if (err instanceof PageNotSavedError) {
        notSaved.push(pageNo);
        return;
      }
      lastError = err instanceof Error ? err.message : String(err);
      readFailed = true;
      console.error("[maintenance-manual-versions] version page not read", err);
    }
  };
  if (readAll) {
    // Live 3-book check: one page per grade, read side by side so a 6-page book fits the worker's one-minute slot.
    if (opts.timeLeft() < 15_000) {
      outcome.note = "time";
      return outcome;
    }
    await Promise.all(toRead.map((pageNo) => readOne(pageNo)));
    // Batch C: no rows on the spec pages → the pages right after them (Toyota's 型式 table), side by side again.
    if (!rowsByPage.length && !blocked && afterEvidence.length && opts.timeLeft() >= 15_000) {
      await Promise.all(afterEvidence.map((pageNo) => readOne(pageNo)));
    }
    rowsByPage.sort((x, y) => x.page - y.page);
    outcome.pages_read.sort((x, y) => x - y);
  } else {
    for (const pageNo of toRead) {
      // Claude go-live review: once a page printed rows, only the page right beside it can be the same table going on.
      if (rowsByPage.length && !rowsByPage.some((r) => Math.abs(r.page - pageNo) === 1)) continue;
      if (opts.timeLeft() < 10_000) {
        lastError = lastError ?? "time";
        cutShort = true;
        break;
      }
      await readOne(pageNo);
      if (blocked) break;
    }
  }
  if (blocked) {
    outcome.note = "budget";
    return outcome;
  }

  if (readFailed) {
    // Claude go-live review: a page that could not be read leaves the book half-read. Nothing is saved and the book is
    // NOT stamped; the next call tries it again, at most 3 times, so one unreadable book never stops the walk.
    outcome.note = lastError ?? "no page could be read";
    return outcome;
  }
  outcome.pages_not_saved = [...new Set(notSaved)].sort((x, y) => x - y);
  if (!rowsByPage.length && notSaved.length) {
    // Batch C: a page with no saved copy is not "no table". The book is NOT stamped; the page-copy job saves the
    // listed pages and the next call reads them.
    outcome.note = `pages not saved: ${outcome.pages_not_saved.join(", ")}`;
    return outcome;
  }
  if (cutShort && !rowsByPage.length) {
    // The call ran out of time before the table was found: not a failure, the next call carries on.
    outcome.note = "time";
    return outcome;
  }

  // 3. Save the rows with their page, then the cars, then the book's waiting values again.
  try {
    for (const pageRows of rowsByPage) {
      const saved = await rpc<Array<Record<string, unknown>>>(deps.supabase, "mm_version_rows_save", {
        p_manual_id: book.manual_id,
        p_page: pageRows.page,
        p_rows: versionRowPayload(pageRows.rows),
      });
      const one = (Array.isArray(saved) ? saved[0] : saved) ?? {};
      outcome.version_rows += num(one.rows_added);
    }
    outcome.found = outcome.version_rows > 0;

    if (outcome.found) {
      // The SAME adder Step B / D uses: it is what proves a 4WD / manual car from a printed row, and it stamps the
      // book and page the car came from.
      try {
        const adder = await rpc<Array<Record<string, unknown>>>(deps.supabase, "mm_add_missing_cars_from_book", {
          p_manual_id: book.manual_id,
          p_actor: null,
          p_limit: 8,
        });
        const one = (Array.isArray(adder) ? adder[0] : adder) ?? {};
        outcome.cars_added = num(one.cars_added);
      } catch (err) {
        console.error("[maintenance-manual-versions] car adder failed", err);
      }
      // Batch C1: the cars the adder just made carry the book's body / frame words too. Best effort.
      try {
        await rpc(deps.supabase, "mm_book_details_write", { p_manual_id: book.manual_id });
      } catch (err) {
        console.error("[maintenance-manual-versions] book words not written on cars", err);
      }

      // Place the book's waiting drafts again, so a value the new car now proves is ticked on it. Best effort.
      try {
        const { data: bookRow, error } = await deps.supabase
          .from("maintenance_manual")
          .select(VERSION_BOOK_COLUMNS)
          .eq("id", book.manual_id)
          .maybeSingle();
        if (error) throw error;
        if (bookRow) outcome.drafts_placed = await deps.retick(bookRow as unknown as Record<string, unknown>);
      } catch (err) {
        console.error("[maintenance-manual-versions] drafts not placed again", err);
      }
    }

    // 4. Stamp the book: read once, found what it printed.
    outcome.stamp = await stampBook(deps, book.manual_id, outcome.version_rows);
    if (outcome.stamp !== "stamped") outcome.note = "the stamp could not be saved";
  } catch (err) {
    outcome.note = err instanceof Error ? err.message : String(err);
    console.error("[maintenance-manual-versions] rows not saved", err);
  }

  return outcome;
}

/** Batch C: the pages right after the last spec page the book's figures came from, inside the book. */
export function pagesAfterEvidence(evidence: number[], pageCount: number | null | undefined, n = VERSION_AFTER_EVIDENCE_PAGES): number[] {
  if (!evidence.length) return [];
  const last = Math.max(...evidence);
  const cap = Number(pageCount ?? 0) > 0 ? Number(pageCount) : last + n;
  const seen = new Set(evidence);
  const out: number[] = [];
  for (let p = last + 1; p <= Math.min(cap, last + n); p += 1) if (!seen.has(p)) out.push(p);
  return out;
}

/** 6 Dec fix: count one try of the book BEFORE it is opened (after 3 it leaves the paced list). Best effort. */
async function countTry(deps: VersionPassDeps, manualId: string): Promise<void> {
  try {
    await rpc(deps.supabase, "mm_version_rows_try_failed", { p_manual_id: manualId });
  } catch (err) {
    console.error("[maintenance-manual-versions] failed try not counted", err);
  }
}

/** The stamp, best effort: a failure is reported, never thrown (the next call reads the book again). */
async function stampBook(deps: VersionPassDeps, manualId: string, found: number): Promise<"stamped" | "not_stamped"> {
  try {
    await rpc(deps.supabase, "mm_version_rows_checked", { p_manual_id: manualId, p_found: Math.max(0, found) });
    return "stamped";
  } catch (err) {
    console.error("[maintenance-manual-versions] book not stamped", err);
    return "not_stamped";
  }
}
