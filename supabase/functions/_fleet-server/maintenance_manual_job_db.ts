/**
 * Step 3 — database access for the manual page worker.
 *
 * Every concurrency-sensitive step is one SQL function from the step-3 migration (claim, sweep, attempts, finish),
 * never an ad-hoc update that could race a second run. Reads name their columns explicitly: these tables are
 * server-only, so a `select('*')` would silently start returning anything added later.
 */
import { carsForBooks, hiddenForNoManual, joinedCopiesOf } from "./cars_for_books.ts";
import { withinLimit, type ScopeLimit } from "./maintenance_manual_car_choice.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { DraftRuleRow } from "./maintenance_manual_draft.ts";
import type { CategoryRow } from "./maintenance_manual_match.ts";
import type { ManualReaderName } from "./maintenance_manual_settings.ts";
import type { ParsedSpecRow, ParsedTypeCode, SpecVersion } from "./maintenance_manual_specs_prompt.ts";

export const MANUAL_PAGE_JOB_COLUMNS =
  "id, manual_id, page_no, status, attempts, error, rows_found, rows_dropped, reader, lease_until, next_attempt_at, started_at, finished_at";

export const MANUAL_COLUMNS =
  "id, platform_id, market, title, file_key, file_sha256, page_count, page_from, page_to, pages, doc_type, page_offset, year_from, year_to, month_from, month_to, printed_date, status, progress_page, reject_reason, stop_reason, extra_platform_ids, make, model, models, engine_codes, powertrain, model_codes, type_codes, page_engine_cc, car_scope";

export type PageJobStatus = "queued" | "reading" | "done" | "failed" | "skipped";

export type PageJobRow = {
  id: string;
  manual_id: string;
  page_no: number;
  status: PageJobStatus;
  attempts: number;
  error: string | null;
  rows_found: number | null;
  /**
   * L1 (CR-03): how many values the reader found on this page but threw away because Roam has no home for them.
   * null = not counted (the page was read before this was recorded). Never 0 for an old page.
   */
  rows_dropped: number | null;
  /** Which reader produced this page's rows (deepseek / gemini), or null for a page read before it was recorded. */
  reader: string | null;
  lease_until: string | null;
  next_attempt_at: string | null;
  started_at: string | null;
  finished_at: string | null;
};

export type ManualRow = {
  id: string;
  platform_id: string;
  /** The other model families this one book covers (one book, one check). */
  extra_platform_ids?: string[];
  /** The make and model the book is for (catalogue words). Only those cars are filled, never badge twins. */
  make?: string | null;
  model?: string | null;
  /**
   * Every badge the book prints that the catalogue has in its own family (BU-ENG-32): the 2010 Town Ace book is
   * Liteace and Townace. Null for a one-badge book, which fills only its `model`.
   */
  models?: string[] | null;
  /** The engines the book is for (owner-confirmed). Null = not answered: nothing Roam cannot prove is ticked. */
  engine_codes?: string[] | null;
  /** The powertrain the book proves from its own words (BU-ENG-41). Null = proven none: no car is turned away. */
  powertrain?: string | null;
  /** The 型式 codes the book's own table prints (BU-ENG-41). Null/empty = the book prints no 型式 table. */
  model_codes?: string[] | null;
  /**
   * R8-05b: the engine size each of the book's specifications pages is for, `{ pdf page → cc }`, read from the
   * `仕様：<grade>` header its page prints. Null = the book has no such page (every Toyota book), and a page then
   * narrows nothing when its values are placed.
   */
  page_engine_cc?: Record<string, number> | null;
  /** The exact versions the owner confirmed for a two-name booklet, and the ones left out. Null for every other book. */
  car_scope?: Record<string, unknown> | null;
  /**
   * Step 5a item 2: the 型式 rows the book's own pages printed — [{code, engine, drive, gearbox, fuel, page}]. Null
   * until a page prints one. A book whose cover printed no model code gets its model_codes from these rows.
   */
  type_codes?: ParsedTypeCode[] | null;
  market: string;
  title: string;
  file_key: string;
  file_sha256: string;
  page_count: number;
  page_from: number;
  page_to: number;
  /** The PDF pages to read. page_from/page_to are its min and max. */
  pages: number[];
  /** `schedule` reads for intervals only; `owners_manual` reads for specs and any intervals it prints;
   * `navigation` is a navigation / multimedia book: it holds no maintenance values and is never read (BU-ENG-23). */
  doc_type: "schedule" | "owners_manual" | "navigation";
  /** printed page = PDF page - this. */
  page_offset: number;
  year_from: number | null;
  year_to: number | null;
  month_from?: number | null;
  month_to?: number | null;
  printed_date: string | null;
  status: "reading" | "waiting_check" | "checked" | "rejected" | "stopped";
  progress_page: number | null;
  reject_reason: string | null;
  stop_reason: string | null;
};

/** One spec row as the page-draft writer takes it. */
export type DraftSpecRow = ParsedSpecRow & {
  version_ids: string[];
  draft_note: string | null;
  /** Plan T: the words the page prints for the value, and their English. Evidence only. */
  printed_text?: string | null;
  printed_text_en?: string | null;
  /** The car names at the head of the sheet; the database joins them when a second sheet prints the same figure. */
  sheet_cars?: string[] | null;
};

/**
 * U1 (CR-07): a book still "reading" with no page job at all. Its upload call never ran, so nothing was ever queued;
 * `pages` is the book's own list, so a recovery queues exactly what the upload asked for.
 */
export type StuckUploadRow = {
  manual_id: string;
  file_key: string;
  pages: number[];
  uploaded_at: string | null;
};

export type ManualJobDb = {
  tryAcquireWorkerLease(holderId: string, heldUntilIso: string): Promise<boolean>;
  releaseWorkerLease(holderId: string): Promise<void>;
  claimPages(limit: number, leaseSeconds: number): Promise<PageJobRow[]>;
  sweepStuck(): Promise<number>;
  /**
   * U1: books still "reading" with no page job for more than `minutes`, so the worker can give them their pages (their
   * file is in storage) or stop them with a plain reason. Bounded: `limit` per run.
   */
  sweepStuckUploads(minutes: number, limit: number): Promise<StuckUploadRow[]>;
  /** U1: queue a book's own listed pages (the existing re-read path), after its file was found in storage. */
  queuePages(manualId: string, pages: number[]): Promise<number>;
  /** U1: stop a book that has no page job, with a plain reason the screen shows. True when it was stopped. */
  stopStuckUpload(manualId: string, reason: string): Promise<boolean>;
  incrementAttempts(jobId: string): Promise<number>;
  /** Back to the queue. `error` = why this try failed (kept on the page so the screen can say). */
  requeue(jobId: string, nextAttemptIso: string, error?: string | null): Promise<void>;
  requeueGiveBack(jobId: string, nextAttemptIso: string): Promise<void>;
  finishPage(
    jobId: string,
    status: "done" | "failed" | "skipped",
    rowsFound: number | null,
    error: string | null,
    reader?: ManualReaderName | null,
    rowsDropped?: number | null,
  ): Promise<void>;
  loadManual(manualId: string): Promise<ManualRow | null>;
  /**
   * Step 6 item 3: the worker says it finished a run, and how (one row the health card reads; nothing to sum).
   */
  saveBeat(stopped: string | null, pagesRead: number, pagesFailed: number): Promise<void>;
  /** Step 6 item 4: empty pages whose own text has not been measured for figure words yet. */
  listEmptyPagesToMeasure(limit: number): Promise<PageJobRow[]>;
  /** Step 6 item 4: empty pages that print figure words and have not been read once more by the other reader. */
  listEmptyPagesToReread(limit: number): Promise<PageJobRow[]>;
  /** Step 6 item 4: records whether an empty page's own text prints a figure word. */
  savePageFigureWords(jobId: string, figureWords: boolean): Promise<boolean>;
  /** Step 6 item 4: marks the one second read of an empty page (before it is read). False when it was already tried. */
  markPageReread(jobId: string, reader: string): Promise<boolean>;
  /**
   * Step 5a item 2: keep the 型式 rows this page printed on the book, with the page. Returns how many rows were new.
   * Optional so an older caller (and a test's fake) that never reads a specs page simply does not call it.
   */
  saveTypeCodes?(manualId: string, pageNo: number, codes: ParsedTypeCode[]): Promise<number>;
  replacePageDrafts(manualId: string, pageNo: number, rows: DraftRuleRow[]): Promise<number>;
  replacePageSpecs(manualId: string, pageNo: number, rows: DraftSpecRow[]): Promise<number>;
  /**
   * The book's spec rows already read, for the sibling rule (BU-ENG-52 / 56): a row with no remark whose key the same
   * book prints again under a heading waits instead of ticking every car. Only the fields the rule reads.
   */
  loadSpecRows(manualId: string): Promise<Array<{ kind: string; key: string; appliesTo: string | null; value: unknown }>>;
  loadCategories(): Promise<CategoryRow[]>;
  /** The catalogue versions of the families a book covers, for pre-ticking a spec row's "applies to". */
  loadVersions(
    platformIds: string | string[],
    only?: { make?: string | null; model?: string | null; models?: string[] | null } & Partial<ScopeLimit>,
  ): Promise<SpecVersion[]>;
};

/**
 * The catalogue columns a book's scope is read from. Exported so the drift is visible: a fact the placement rule reads
 * (powertrain, the car's 型式 code, its family) must be in this list, or every car silently loses it (BU-ENG-41).
 */
export const VERSION_COLUMNS =
  // BU-ENG-63: `status` / `merged_into_id` are read so a book is never placed on a retired copy of a car.
  // Step 7 item 3: `engine_displacement_l` is read so an "except 1.5L" phrase is answered with the car's own size.
  // R8-05b: `engine_displacement_cc` is read so a page that names its engine (仕様：13G prints 1,317) goes on that
  // engine's car only.
  "id, platform_id, make, model, chassis_code, production_start_year, production_end_year, production_start_month, production_end_month, drivetrain, engine_type, engine_code, engine_displacement_l, engine_displacement_cc, body_type, catalog_trim, full_model_code, transmission, market, fuel_type, fuel_category, powertrain, status, status_reason, merged_into_id, book_details";

function textOrNull(value: unknown): string | null {
  return value == null ? null : String(value);
}

function mapJob(data: Record<string, unknown>): PageJobRow {
  return {
    id: String(data.id),
    manual_id: String(data.manual_id),
    page_no: Number(data.page_no ?? 0),
    status: String(data.status ?? "queued") as PageJobStatus,
    attempts: Number(data.attempts ?? 0),
    error: textOrNull(data.error),
    rows_found: data.rows_found == null ? null : Number(data.rows_found),
    rows_dropped: data.rows_dropped == null ? null : Number(data.rows_dropped),
    reader: textOrNull(data.reader),
    lease_until: textOrNull(data.lease_until),
    next_attempt_at: textOrNull(data.next_attempt_at),
    started_at: textOrNull(data.started_at),
    finished_at: textOrNull(data.finished_at),
  };
}

function mapManual(data: Record<string, unknown>): ManualRow {
  const pages = Array.isArray(data.pages)
    ? (data.pages as unknown[]).map((p) => Number(p)).filter((p) => Number.isInteger(p) && p >= 1)
    : [];
  return {
    id: String(data.id),
    platform_id: String(data.platform_id),
    extra_platform_ids: Array.isArray(data.extra_platform_ids) ? (data.extra_platform_ids as unknown[]).map(String) : [],
    make: textOrNull(data.make),
    model: textOrNull(data.model),
    models: Array.isArray(data.models) ? (data.models as unknown[]).map(String) : null,
    engine_codes: Array.isArray(data.engine_codes) ? (data.engine_codes as unknown[]).map(String) : null,
    powertrain: textOrNull(data.powertrain),
    model_codes: Array.isArray(data.model_codes) ? (data.model_codes as unknown[]).map(String) : null,
    type_codes: Array.isArray(data.type_codes)
      ? (data.type_codes as unknown[]).filter((row) => row && typeof row === "object").map((row) => {
        const t = row as Record<string, unknown>;
        const page = Number(t.page);
        // Step D (D-5): the engine size the row printed (cc), when the book holds one.
        const cc = Number(t.engine_cc ?? t.engineCc ?? t.engine_displacement_cc ?? 0);
        return {
          code: String(t.code ?? "").toUpperCase(),
          engine: t.engine == null ? null : String(t.engine),
          engineCc: Number.isFinite(cc) && cc >= 500 && cc <= 8000 ? Math.round(cc) : null,
          drive: t.drive == null ? null : String(t.drive),
          gearbox: t.gearbox == null ? null : String(t.gearbox),
          fuel: t.fuel == null ? null : String(t.fuel),
          page: Number.isInteger(page) && page >= 1 ? page : 0,
        };
      })
      : null,
    // R8-05b: the page → engine-size map, kept as the book stored it (only real pages with a real cc).
    page_engine_cc: data.page_engine_cc && typeof data.page_engine_cc === "object" && !Array.isArray(data.page_engine_cc)
      ? Object.fromEntries(
        Object.entries(data.page_engine_cc as Record<string, unknown>)
          .map(([page, cc]) => [String(Number(page)), Number(cc)] as const)
          .filter(([page, cc]) => Number.isInteger(Number(page)) && Number(page) >= 1 && Number.isFinite(cc) && cc > 0),
      )
      : null,
    market: String(data.market ?? ""),
    title: String(data.title ?? ""),
    file_key: String(data.file_key ?? ""),
    file_sha256: String(data.file_sha256 ?? ""),
    page_count: Number(data.page_count ?? 0),
    page_from: Number(data.page_from ?? 1),
    page_to: Number(data.page_to ?? 1),
    pages: pages.length ? pages : [Number(data.page_from ?? 1)],
    // A navigation book keeps its own type, so the worker can skip it without a reader call (BU-ENG-23).
    doc_type: String(data.doc_type ?? "schedule") === "owners_manual"
      ? "owners_manual"
      : String(data.doc_type ?? "schedule") === "navigation"
        ? "navigation"
        : "schedule",
    page_offset: Number(data.page_offset ?? 0),
    year_from: data.year_from == null ? null : Number(data.year_from),
    year_to: data.year_to == null ? null : Number(data.year_to),
    month_from: data.month_from == null ? null : Number(data.month_from),
    month_to: data.month_to == null ? null : Number(data.month_to),
    printed_date: data.printed_date == null ? null : String(data.printed_date),
    status: String(data.status ?? "reading") as ManualRow["status"],
    progress_page: data.progress_page == null ? null : Number(data.progress_page),
    reject_reason: textOrNull(data.reject_reason),
    stop_reason: textOrNull(data.stop_reason),
  };
}

export function createManualJobDb(supabase: SupabaseClient): ManualJobDb {
  return {
    async tryAcquireWorkerLease(holderId, heldUntilIso) {
      const { data, error } = await supabase.rpc("maintenance_manual_try_worker_lease", {
        p_holder: holderId,
        p_held_until: heldUntilIso,
      });
      if (error) throw error;
      return data === true;
    },

    async releaseWorkerLease(holderId) {
      const { error } = await supabase.rpc("maintenance_manual_release_worker_lease", { p_holder: holderId });
      if (error) throw error;
    },

    async claimPages(limit, leaseSeconds) {
      const { data, error } = await supabase.rpc("maintenance_manual_claim_pages", {
        p_limit: limit,
        p_lease_seconds: leaseSeconds,
      });
      if (error) throw error;
      return ((data ?? []) as Array<Record<string, unknown>>).map(mapJob);
    },

    async sweepStuck() {
      const { data, error } = await supabase.rpc("maintenance_manual_sweep_stuck");
      if (error) throw error;
      return Number(data ?? 0);
    },

    // U1 (CR-07): a book left "reading" with no page job. The worker decides per book: its file is in storage, so
    // queue the pages it listed; or the file never arrived, so stop it with the reason the screen shows.
    async sweepStuckUploads(minutes, limit) {
      const { data, error } = await supabase.rpc("maintenance_manual_stuck_uploads", {
        p_minutes: minutes,
        p_limit: limit,
      });
      if (error) throw error;
      return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
        manual_id: String(row.manual_id),
        file_key: String(row.file_key ?? ""),
        pages: Array.isArray(row.pages)
          ? (row.pages as unknown[]).map((p) => Number(p)).filter((p) => Number.isInteger(p) && p >= 1)
          : [],
        uploaded_at: textOrNull(row.uploaded_at),
      }));
    },

    async queuePages(manualId, pages) {
      const { data, error } = await supabase.rpc("maintenance_manual_queue_pages", {
        p_manual_id: manualId,
        p_pages: pages,
      });
      if (error) throw error;
      return Number(data ?? 0);
    },

    async stopStuckUpload(manualId, reason) {
      const { data, error } = await supabase.rpc("maintenance_manual_stop_upload", {
        p_manual_id: manualId,
        p_reason: reason,
      });
      if (error) throw error;
      return data === true;
    },

    async incrementAttempts(jobId) {
      const { data, error } = await supabase.rpc("maintenance_manual_increment_page_attempts", { p_id: jobId });
      if (error) throw error;
      return Number(data ?? 0);
    },

    async requeue(jobId, nextAttemptIso, reason) {
      // With a reason, the three-argument version keeps it on the page; without one, nothing is overwritten.
      const { error } = await supabase.rpc(
        "maintenance_manual_page_requeue",
        reason ? { p_id: jobId, p_next_attempt_at: nextAttemptIso, p_error: reason } : { p_id: jobId, p_next_attempt_at: nextAttemptIso },
      );
      if (error) throw error;
    },

    async requeueGiveBack(jobId, nextAttemptIso) {
      const { error } = await supabase.rpc("maintenance_manual_page_requeue_give_back", {
        p_id: jobId,
        p_next_attempt_at: nextAttemptIso,
      });
      if (error) throw error;
    },

    async finishPage(jobId, status, rowsFound, error, reader, rowsDropped) {
      const { error: rpcError } = await supabase.rpc("maintenance_manual_finish_page", {
        p_job_id: jobId,
        p_status: status,
        p_rows_found: rowsFound,
        p_error: error,
        p_reader: reader ?? null,
        p_rows_dropped: rowsDropped ?? null,
      });
      if (rpcError) throw rpcError;
    },

    async loadManual(manualId) {
      const { data, error } = await supabase
        .from("maintenance_manual")
        .select(MANUAL_COLUMNS)
        .eq("id", manualId)
        .maybeSingle();
      if (error) throw error;
      return data ? mapManual(data as Record<string, unknown>) : null;
    },

    // Step 6 item 3: one row, written at the end of every run.
    async saveBeat(stopped, pagesRead, pagesFailed) {
      const { error } = await supabase.rpc("mm_worker_beat", {
        p_stopped: stopped ?? null,
        p_pages_read: pagesRead,
        p_pages_failed: pagesFailed,
      });
      if (error) throw error;
    },

    // Step 6 item 4: the measurements and the second reads of the pages that found nothing.
    async listEmptyPagesToMeasure(limit) {
      const { data, error } = await supabase.rpc("mm_empty_pages_unmeasured", { p_limit: limit });
      if (error) throw error;
      return ((data ?? []) as Array<Record<string, unknown>>).map(mapJob);
    },

    async listEmptyPagesToReread(limit) {
      const { data, error } = await supabase.rpc("mm_empty_pages_to_reread", { p_limit: limit });
      if (error) throw error;
      return ((data ?? []) as Array<Record<string, unknown>>).map(mapJob);
    },

    async savePageFigureWords(jobId, figureWords) {
      const { data, error } = await supabase.rpc("mm_page_empty_measure", {
        p_job_id: jobId,
        p_figure_words: figureWords,
      });
      if (error) throw error;
      return data === true;
    },

    async markPageReread(jobId, reader) {
      const { data, error } = await supabase.rpc("mm_page_empty_reread", { p_job_id: jobId, p_reader: reader });
      if (error) throw error;
      return data === true;
    },

    // Step 5a item 2: one printed 型式 build is one row on the book, with the page it was read on.
    // Step D (D-5): the engine size the same row printed rides with it (engine_cc).
    async saveTypeCodes(manualId, pageNo, codes) {
      const { data, error } = await supabase.rpc("maintenance_manual_type_codes_save", {
        p_manual_id: manualId,
        p_page: pageNo,
        p_codes: codes.map((code) => ({ ...code, engine_cc: code.engineCc })),
      });
      if (error) throw error;
      return Number(data ?? 0);
    },

    async replacePageDrafts(manualId, pageNo, rows) {      const { data, error } = await supabase.rpc("maintenance_manual_replace_page_drafts", {
        p_manual_id: manualId,
        p_page_no: pageNo,
        p_rows: rows,
      });
      if (error) throw error;
      return Number(data ?? 0);
    },

    async replacePageSpecs(manualId, pageNo, rows) {
      const payload = rows.map((row) => ({
        kind: row.kind,
        key: row.key,
        value: row.value,
        applies_to: row.appliesTo,
        version_ids: row.version_ids,
        confidence: row.confidence,
        draft_note: row.draft_note,
        // Plan T: the printed words and their English (evidence for the owner only).
        printed_text: row.printed_text ?? null,
        printed_text_en: row.printed_text_en ?? null,
        sheet_cars: row.sheet_cars ?? null,
      }));
      const { data, error } = await supabase.rpc("maintenance_manual_replace_page_specs", {
        p_manual_id: manualId,
        p_page_no: pageNo,
        p_rows: payload,
      });
      if (error) throw error;
      return Number(data ?? 0);
    },

    async loadSpecRows(manualId) {
      const { data, error } = await supabase
        .from("maintenance_manual_spec_row")
        .select("kind, key, value, applies_to")
        .eq("manual_id", manualId);
      if (error) throw error;
      return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
        kind: String(row.kind ?? ""),
        key: String(row.key ?? ""),
        appliesTo: row.applies_to == null ? null : String(row.applies_to),
        value: row.value,
      }));
    },

    async loadVersions(families, only) {
      // One scope (review §3.1/3.2): a book's cars are EVERY catalogue version of its make and model, across every
      // family — the C-HR's 7 flat families included — and the placement gate (manual_placement.ts) decides per car.
      // Only a book with no make/model on record falls back to its families. No silent cap: read page by page.
      const COLUMNS = VERSION_COLUMNS;
      const make = String(only?.make ?? "").trim();
      const model = String(only?.model ?? "").trim();
      // A book printed for several badges fills each badge it names (BU-ENG-32: the Town Ace book is the Liteace and
      // the Townace), and a one-badge book is exactly its own model, never its twin.
      const wanted = [...new Set([...(only?.models ?? []).map((m) => String(m ?? "").trim()), model].filter(Boolean))];
      let platformIds: string[] = [];
      if (!make || !wanted.length) {
        const familyIds = [...new Set((Array.isArray(families) ? families : [families]).filter(Boolean))];
        const { data: children, error: childError } = await supabase
          .from("vehicle_platform")
          .select("id, parent_id")
          .in("parent_id", familyIds);
        if (childError) throw childError;
        platformIds = [...familyIds, ...((children ?? []) as Array<{ id: string }>).map((c) => String(c.id))];
      }
      const PAGE = 500;
      const data: Array<Record<string, unknown>> = [];
      const scopes = make && wanted.length ? wanted.map((m) => ({ make, model: m })) : [{ make: "", model: "" }];
      for (const scope of scopes) {
        for (let from = 0; ; from += PAGE) {
          let query = carsForBooks(supabase, COLUMNS);
          query = scope.make ? query.ilike("make", scope.make).ilike("model", scope.model) : query.in("platform_id", platformIds);
          const { data: page, error } = await query
            .order("production_start_year", { ascending: true })
            .order("id", { ascending: true })
            .range(from, from + PAGE - 1);
          if (error) throw error;
          data.push(...((page ?? []) as Array<Record<string, unknown>>));
          if (!page || page.length < PAGE) break;
        }
      }

      // Only the book's own vehicle(s): a badge twin (Tank, Thor, Justy for the Roomy) has its own book. ilike is a
      // pattern match, so the exact words are checked again here ("C-HR" must not match "C_HR").
      const same = (a: unknown, b: unknown) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
      const joined = only?.onlyCars ? await joinedCopiesOf(supabase, only.onlyCars) : new Map<string, string[]>();
      const rows = data
        .filter((row) => !make || (same(row.make, make) && wanted.some((m) => same(row.model, m))))
        // BU-ENG-63: a retired copy (merged into a kept car) is never a car a book may be placed on. The kept car is
        // its own row in this same scope, so the book's cars do not shrink; only the retired duplicate leaves.
        // A car hidden only for want of a manual stays: this may be the book that brings it back (carsForBooks).
        .filter((row) => row.merged_into_id == null && (hiddenForNoManual(row) || String(row.status ?? "active") !== "retired"))
        // The versions the owner left out of a booklet are not its cars (the gate in the database says the same).
        .filter((row) => withinLimit(only, String(row.id), joined.get(String(row.id))));
      return rows.map((row) => {
        const from = row.production_start_year == null ? null : Number(row.production_start_year);
        const to = row.production_end_year == null ? null : Number(row.production_end_year);
        const years = from ? `${from}–${to ?? ""}`.replace(/–$/, "–") : "";
        const bits = [years, row.drivetrain, row.engine_type, row.catalog_trim, row.full_model_code]
          .map((v) => (v == null ? "" : String(v).trim()))
          .filter(Boolean);
        return {
          id: String(row.id),
          label: bits.join(" · "),
          model: row.model == null ? null : String(row.model),
          yearFrom: from,
          yearTo: to,
          monthFrom: row.production_start_month == null ? null : Number(row.production_start_month),
          monthTo: row.production_end_month == null ? null : Number(row.production_end_month),
          drivetrain: row.drivetrain == null ? null : String(row.drivetrain),
          engineType: row.engine_type == null ? null : String(row.engine_type),
          engineCode: row.engine_code == null ? null : String(row.engine_code),
          // Step 7 item 3: the car's own size, so an "except 1.5L" phrase is proved against it.
          engineDisplacementL: row.engine_displacement_l == null ? null : Number(row.engine_displacement_l),
          // R8-05b: the car's own size in cc, so a `仕様：13G` page's 1,317 goes on this car and not the 1,496 one.
          engine_displacement_cc: row.engine_displacement_cc == null ? null : Number(row.engine_displacement_cc),
          // The car's own body ("Van", "Truck"): a page's body word goes on that shape only (BU-ENG-39).
          bodyType: row.body_type == null ? null : String(row.body_type),
          trim: row.catalog_trim == null ? null : String(row.catalog_trim),
          transmission: row.transmission == null ? null : String(row.transmission),
          // The car's own fuel, so a value printed for CNG / diesel / petrol / hybrid cars narrows to them (BU-ENG-21).
          fuelType: row.fuel_type == null ? null : String(row.fuel_type),
          fuelCategory: row.fuel_category == null ? null : String(row.fuel_category),
          market: row.market == null ? null : String(row.market),
          // The car's powertrain family and 型式 code: a book that proves its powertrain, or prints 型式 codes, fills
          // only the cars those name (BU-ENG-41).
          powertrain: row.powertrain == null ? null : String(row.powertrain),
          modelCode: row.chassis_code == null ? null : String(row.chassis_code),
          platformId: row.platform_id == null ? null : String(row.platform_id),
          // Batch C: the words the book's own model-code table prints for this car ("bus", "short frame").
          bookDetails: Array.isArray(row.book_details) ? (row.book_details as unknown[]).map(String) : null,
        };
      });
    },

    async loadCategories() {
      // Part types only: a system row is a group, not something a maintenance table names.
      const { data, error } = await supabase
        .from("maintenance_service_categories")
        .select("id, name, code")
        .eq("kind", "component")
        .eq("status", "active")
        .order("name");
      if (error) throw error;
      return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
        id: String(row.id),
        name: String(row.name ?? ""),
        code: String(row.code ?? ""),
      }));
    },
  };
}
