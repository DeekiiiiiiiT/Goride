/**
 * Step 3 — the manual page worker: one page per job, inside a time budget, and honest about pauses.
 * deno test --no-check supabase/functions/_fleet-server/maintenance_manual_worker.test.ts
 */
import { assertEquals } from "jsr:@std/assert@1";
import { PDFDocument } from "npm:pdf-lib@1.17.1";
import { ProviderBlockedError } from "./api_usage_logger.ts";
import type { DraftRuleRow } from "./maintenance_manual_draft.ts";
import type { ManualJobDb, ManualRow, PageJobRow } from "./maintenance_manual_job_db.ts";
import type { CategoryRow } from "./maintenance_manual_match.ts";
import { PdfProblemError } from "./maintenance_manual_pdf.ts";
import type { ManualReaderName } from "./maintenance_manual_settings.ts";
import { readPageText } from "./maintenance_manual_text.ts";
import {
  EMPTY_MEASURE_AFTER_A_PAGE,
  EMPTY_MEASURE_PER_RUN,
  EMPTY_REREADS_PER_RUN,
  otherReaderName,
  pageHasFigureWords,
  runMaintenanceManualWorker,
} from "./maintenance_manual_worker.ts";

const MANUAL_ID = "0f0f0f0f-1111-4222-8333-444455556666";

const CATEGORIES: CategoryRow[] = [{ id: "c-oil", name: "Engine oil", code: "oil" }];

async function madeUpPdf(pages = 6): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= pages; i++) doc.addPage([420, 595]);
  return await doc.save();
}

function manual(over: Partial<ManualRow> = {}): ManualRow {
  return {
    id: MANUAL_ID,
    platform_id: "11111111-2222-4333-8444-555555555555",
    market: "JM",
    title: "Test manual",
    file_key: `maintenance-manuals/${MANUAL_ID}.pdf`,
    file_sha256: "a".repeat(64),
    page_count: 6,
    page_from: 2,
    page_to: 6,
    status: "reading",
    progress_page: 1,
    reject_reason: null,
    stop_reason: null,
    ...over,
  };
}

type Call = { name: string; args: unknown[] };

class FakeDb implements ManualJobDb {
  calls: Call[] = [];
  queue: PageJobRow[];
  manuals = new Map<string, ManualRow | null>();
  finished: Array<{ id: string; status: string; rows: number | null; error: string | null; reader: string | null; rowsDropped: number | null }> =
    [];
  replaced: Array<{ manualId: string; pageNo: number; rows: DraftRuleRow[] }> = [];
  requeued: Array<{ id: string; gaveBack: boolean; reason?: string | null }> = [];
  leaseAcquired = true;
  /** U1: the books `maintenance_manual_stuck_uploads` answers, and what the worker did with them. */
  stuck: Array<{ manual_id: string; file_key: string; pages: number[]; uploaded_at: string | null }> = [];
  queuedPages: Array<{ manualId: string; pages: number[] }> = [];
  stoppedUploads: Array<{ manualId: string; reason: string }> = [];
  stuckMinutesAsked: number | null = null;
  stuckLimitAsked: number | null = null;

  constructor(pages: number[]) {
    this.queue = pages.map((pageNo, index) => ({
      id: `job-${pageNo}-${index}`,
      manual_id: MANUAL_ID,
      page_no: pageNo,
      status: "queued" as const,
      attempts: 0,
      error: null,
      rows_found: null,
      rows_dropped: null,
      reader: null,
      lease_until: null,
      next_attempt_at: null,
      started_at: null,
      finished_at: null,
    }));
  }

  async tryAcquireWorkerLease() {
    this.calls.push({ name: "lease", args: [] });
    return this.leaseAcquired;
  }
  async releaseWorkerLease() {
    this.calls.push({ name: "release", args: [] });
  }
  async claimPages(limit: number) {
    const out = this.queue.splice(0, limit);
    return out.map((page) => ({ ...page, status: "reading" as const }));
  }
  async sweepStuck() {
    return 0;
  }
  async sweepStuckUploads(minutes: number, limit: number) {
    this.stuckMinutesAsked = minutes;
    this.stuckLimitAsked = limit;
    return this.stuck;
  }
  async queuePages(manualId: string, pages: number[]) {
    this.queuedPages.push({ manualId, pages });
    return pages.length;
  }
  async stopStuckUpload(manualId: string, reason: string) {
    this.stoppedUploads.push({ manualId, reason });
    return true;
  }
  async incrementAttempts(jobId: string) {
    this.calls.push({ name: "attempt", args: [jobId] });
    return 1;
  }
  async requeue(jobId: string, _next?: string, reason?: string | null) {
    this.requeued.push({ id: jobId, gaveBack: false, reason: reason ?? null });
  }
  async requeueGiveBack(jobId: string) {
    this.requeued.push({ id: jobId, gaveBack: true });
  }
  async finishPage(
    jobId: string,
    status: "done" | "failed" | "skipped",
    rows: number | null,
    error: string | null,
    reader?: ManualReaderName | null,
    rowsDropped?: number | null,
  ) {
    this.finished.push({ id: jobId, status, rows, error, reader: reader ?? null, rowsDropped: rowsDropped ?? null });
  }
  async loadManual(manualId: string) {
    return this.manuals.has(manualId) ? this.manuals.get(manualId)! : null;
  }
  async replacePageDrafts(manualId: string, pageNo: number, rows: DraftRuleRow[]) {
    this.replaced.push({ manualId, pageNo, rows });
    return rows.length;
  }
  async loadCategories() {
    return CATEGORIES;
  }
  // Step 6 item 3: the worker's heartbeat.
  beat: Array<{ stopped: string | null; pagesRead: number; pagesFailed: number }> = [];
  async saveBeat(stopped: string | null, pagesRead: number, pagesFailed: number) {
    this.beat.push({ stopped, pagesRead, pagesFailed });
  }
  // Step 6 item 4: the empty pages.
  emptyToMeasure: PageJobRow[] = [];
  emptyToReread: PageJobRow[] = [];
  measures: Array<{ id: string; words: boolean }> = [];
  rereadsMarked: Array<{ id: string; reader: string }> = [];
  specsReplaced: Array<{ manualId: string; pageNo: number; rows: unknown[] }> = [];
  measureLimit: number | null = null;
  rereadLimit: number | null = null;
  async listEmptyPagesToMeasure(limit: number) {
    this.measureLimit = limit;
    return this.emptyToMeasure.slice(0, limit);
  }
  async listEmptyPagesToReread(limit: number) {
    this.rereadLimit = limit;
    return this.emptyToReread.slice(0, limit);
  }
  async savePageFigureWords(jobId: string, figureWords: boolean) {
    this.measures.push({ id: jobId, words: figureWords });
    return true;
  }
  async markPageReread(jobId: string, reader: string) {
    this.rereadsMarked.push({ id: jobId, reader });
    return true;
  }
  async replacePageSpecs(manualId: string, pageNo: number, rows: unknown[]) {
    this.specsReplaced.push({ manualId, pageNo, rows });
    return rows.length;
  }
  async loadVersions() {
    return [];
  }
  async loadSpecRows() {
    return [];
  }
}

function clock(startMs = Date.UTC(2026, 10, 27, 12, 0, 0)) {
  let current = startMs;
  return {
    now: () => new Date(current),
    advance: (ms: number) => {
      current += ms;
    },
  };
}

const ONE_ROW_ANSWER = {
  rows: [{ part: "Engine oil", normal_km: 10000, normal_months: 12, one_figure: true, confidence: "high" }],
};

Deno.test("pages that would outrun the time budget are put back untouched, never failed", async () => {
  const db = new FakeDb([2, 3, 4, 5, 6]);
  db.manuals.set(MANUAL_ID, manual());
  const pdf = await madeUpPdf(6);
  const time = clock();

  const result = await runMaintenanceManualWorker({
    now: time.now,
    jobDb: db,
    store: {
      read: async () => pdf,
      put: async () => {},
    },
    readPage: async () => {
      // A page read takes 40 s of the 90 s run.
      time.advance(40_000);
      return { raw: ONE_ROW_ANSWER, reader: "deepseek" };
    },
    checkGuards: async () => {},
    model: "test-model",
  });

  assertEquals(result.pagesRead, 2);
  assertEquals(result.pagesFailed, 0);
  assertEquals(result.stopped, "time");
  // Two pages read, one claimed but never started (put back inside the run), two never claimed (still queued).
  assertEquals(db.finished.length, 2);
  assertEquals(db.finished.every((f) => f.status === "done"), true);
  assertEquals(db.requeued.length, 1);
  assertEquals(db.requeued.every((r) => !r.gaveBack), true);
  assertEquals(db.queue.length, 2);
  assertEquals(db.finished.filter((f) => f.status === "failed").length, 0);
});

Deno.test("a budget pause waits: the page goes back with its attempt given back", async () => {
  const db = new FakeDb([2]);
  db.manuals.set(MANUAL_ID, manual());
  const pdf = await madeUpPdf(6);
  const time = clock();

  const result = await runMaintenanceManualWorker({
    now: time.now,
    jobDb: db,
    store: { read: async () => pdf, put: async () => {} },
    readPage: async () => {
      throw new ProviderBlockedError("gemini", "budget_monthly", "Monthly budget reached");
    },
    checkGuards: async () => {},
    model: "test-model",
  });

  assertEquals(result.stopped, "budget");
  assertEquals(db.finished.filter((f) => f.status === "failed").length, 0);
  const gaveBack = db.requeued.filter((r) => r.gaveBack);
  assertEquals(gaveBack.length, 1);
});

Deno.test("a page that fails three times is failed with a plain reason", async () => {
  const db = new FakeDb([2, 3, 4]);
  db.manuals.set(MANUAL_ID, manual());
  const pdf = await madeUpPdf(6);
  const time = clock();
  let attempt = 0;

  const result = await runMaintenanceManualWorker({
    now: time.now,
    jobDb: db,
    store: { read: async () => pdf, put: async () => {} },
    readPage: async () => {
      attempt += 1;
      throw new Error("Gemini HTTP 500: upstream error");
    },
    checkGuards: async () => {},
    model: "test-model",
    maxAttempts: 1,
  });

  void attempt;
  // maxAttempts = 1: the first failure is final, and the message is kept for the screen.
  assertEquals(result.pagesFailed, 3);
  const failed = db.finished.filter((f) => f.status === "failed");
  assertEquals(failed.length, 3);
  if (!failed[0].error?.includes("Gemini")) throw new Error(`expected the reason to be kept, got ${failed[0].error}`);
});

Deno.test("a page of a stopped manual is skipped, not read", async () => {
  const db = new FakeDb([2]);
  db.manuals.set(MANUAL_ID, manual({ status: "stopped" }));
  const pdf = await madeUpPdf(6);
  const time = clock();
  let readCalls = 0;

  const result = await runMaintenanceManualWorker({
    now: time.now,
    jobDb: db,
    store: { read: async () => pdf, put: async () => {} },
    readPage: async () => {
      readCalls += 1;
      return { raw: ONE_ROW_ANSWER, reader: "gemini" };
    },
    checkGuards: async () => {},
    model: "test-model",
  });

  assertEquals(readCalls, 0);
  assertEquals(result.pagesRead, 0);
  assertEquals(db.finished[0].status, "skipped");
});

Deno.test("a page of a navigation manual is skipped without a reader call (BU-ENG-23)", async () => {
  const db = new FakeDb([2]);
  db.manuals.set(MANUAL_ID, manual({ doc_type: "navigation" }));
  const pdf = await madeUpPdf(6);
  const time = clock();
  let readCalls = 0;

  const result = await runMaintenanceManualWorker({
    now: time.now,
    jobDb: db,
    store: { read: async () => pdf, put: async () => {} },
    readPage: async () => {
      readCalls += 1;
      return { raw: ONE_ROW_ANSWER, reader: "deepseek" };
    },
    checkGuards: async () => {},
    model: "test-model",
  });

  // No AI page is ever spent on a navigation book, and nothing is written from it.
  assertEquals(readCalls, 0);
  assertEquals(result.pagesRead, 0);
  assertEquals(db.finished[0].status, "skipped");
  assertEquals(db.replaced.length, 0);
});

Deno.test("a read page writes its drafts to that page and caches the one-page PDF", async () => {
  const db = new FakeDb([4]);
  db.manuals.set(MANUAL_ID, manual());
  const pdf = await madeUpPdf(6);
  const time = clock();
  const puts: string[] = [];

  await runMaintenanceManualWorker({
    now: time.now,
    jobDb: db,
    store: {
      read: async () => pdf,
      put: async (_bucket, key) => {
        puts.push(key);
      },
    },
    readPage: async () => ({ raw: ONE_ROW_ANSWER, reader: "deepseek" }),
    checkGuards: async () => {},
    model: "test-model",
  });

  assertEquals(db.replaced.length, 1);
  assertEquals(db.replaced[0].pageNo, 4);
  assertEquals(db.replaced[0].manualId, MANUAL_ID);
  assertEquals(db.replaced[0].rows.length, 1);
  assertEquals(db.replaced[0].rows[0].component_id, "c-oil");
  assertEquals(puts, [`maintenance-manuals/${MANUAL_ID}/page-4.pdf`]);
  assertEquals(db.finished[0].status, "done");
  assertEquals(db.finished[0].rows, 1);
  assertEquals(db.finished[0].reader, "deepseek");
});

Deno.test("a second run cannot start while the first holds the lease", async () => {
  const db = new FakeDb([2]);
  db.leaseAcquired = false;
  const time = clock();

  const result = await runMaintenanceManualWorker({
    now: time.now,
    jobDb: db,
    store: null,
    readPage: async () => ({ raw: ONE_ROW_ANSWER, reader: "deepseek" }),
    checkGuards: async () => {},
    model: "test-model",
  });

  assertEquals(result.skipped, true);
  assertEquals(db.finished.length, 0);
});

Deno.test("the page job records which reader produced its rows (a DeepSeek fallback is not silent)", async () => {
  const db = new FakeDb([2, 3]);
  db.manuals.set(MANUAL_ID, manual());
  const pdf = await madeUpPdf(6);
  const time = clock();
  let reads = 0;

  await runMaintenanceManualWorker({
    now: time.now,
    jobDb: db,
    store: { read: async () => pdf, put: async () => {} },
    readPage: async () => {
      reads += 1;
      // The first page DeepSeek read; the second DeepSeek failed and Gemini read it in the same attempt.
      return { raw: ONE_ROW_ANSWER, reader: reads === 1 ? "deepseek" : "gemini" };
    },
    checkGuards: async () => {},
    model: "test-model",
  });

  assertEquals(db.finished.map((f) => f.reader), ["deepseek", "gemini"]);
});

Deno.test("a page tried again keeps the real reason, also for a database error (not an Error object)", async () => {
  const db = new FakeDb([5]);
  db.manuals.set(MANUAL_ID, manual());
  const pdf = await madeUpPdf(6);
  const time = clock();

  await runMaintenanceManualWorker({
    now: time.now,
    jobDb: db,
    store: { read: async () => pdf, put: async () => {} },
    readPage: async () => ONE_ROW_ANSWER,
    checkGuards: async () => {},
    model: "test-model",
    maxAttempts: 3,
  });
  // The read worked; now make the save fail the way supabase-js does: a plain object with a message.
  const db2 = new FakeDb([5]);
  db2.manuals.set(MANUAL_ID, manual());
  db2.replacePageDrafts = async () => {
    throw { message: 'duplicate key value violates unique constraint "mtt_platform_task_code_unique"', code: "23505" };
  };
  await runMaintenanceManualWorker({
    now: time.now,
    jobDb: db2,
    store: { read: async () => pdf, put: async () => {} },
    readPage: async () => ONE_ROW_ANSWER,
    checkGuards: async () => {},
    model: "test-model",
    maxAttempts: 3,
  });
  const retry = db2.requeued.find((r) => !r.gaveBack);
  if (!retry?.reason?.includes("clash with rules already saved")) throw new Error(`expected the reason on the retry, got ${retry?.reason}`);
  if (!retry.reason.includes("duplicate key")) throw new Error("the database's own words must be kept too");
});

/** U1 (CR-07): the Prado 2018 case — "reading", no page job at all, since 1 Dec 22:14. */
function stuckBook() {
  return {
    manual_id: MANUAL_ID,
    file_key: `maintenance-manuals/${MANUAL_ID}.pdf`,
    pages: [12, 13, 41],
    uploaded_at: "2026-12-01T22:14:36Z",
  };
}

Deno.test("U1: a book stuck at reading with no jobs is given its pages when its file is in storage", async () => {
  const db = new FakeDb([]);
  db.stuck = [stuckBook()];
  const heads: string[] = [];

  const result = await runMaintenanceManualWorker({
    now: clock().now,
    jobDb: db,
    store: {
      // The sweep must not download the book to answer "is it there": one HEAD is enough.
      read: async () => {
        throw new Error("the sweep must not read the whole file");
      },
      head: async (_bucket, key) => {
        heads.push(key);
        return { size: 12_345_678 };
      },
      put: async () => {},
    },
    readPage: async () => {
      throw new Error("no page was queued by this run");
    },
    checkGuards: async () => {},
    model: "test-model",
  });

  assertEquals(result.skipped, false);
  // The 15-minute rule, and the file it asked about: the book's own.
  assertEquals(db.stuckMinutesAsked, 15);
  assertEquals(db.stuckLimitAsked, 5);
  assertEquals(heads, [`maintenance-manuals/${MANUAL_ID}.pdf`]);
  // Its three listed pages are queued, and it is never stopped.
  assertEquals(db.queuedPages, [{ manualId: MANUAL_ID, pages: [12, 13, 41] }]);
  assertEquals(db.stoppedUploads.length, 0);
});

Deno.test("U1: a stuck book whose file never arrived is stopped with a plain reason", async () => {
  const db = new FakeDb([]);
  db.stuck = [stuckBook()];

  await runMaintenanceManualWorker({
    now: clock().now,
    jobDb: db,
    store: {
      read: async () => {
        throw new Error("no read");
      },
      head: async () => null,
      put: async () => {},
    },
    readPage: async () => {
      throw new Error("no read");
    },
    checkGuards: async () => {},
    model: "test-model",
  });

  assertEquals(db.queuedPages.length, 0);
  assertEquals(db.stoppedUploads.length, 1);
  assertEquals(db.stoppedUploads[0].manualId, MANUAL_ID);
  // Plain words the screen can show as they are.
  assertEquals(db.stoppedUploads[0].reason.includes("file never arrived"), true);
  assertEquals(db.stoppedUploads[0].reason.includes("Upload the book again"), true);
});

Deno.test("U1: a storage hiccup stops nothing: the next run asks again", async () => {
  const db = new FakeDb([]);
  db.stuck = [stuckBook()];

  await runMaintenanceManualWorker({
    now: clock().now,
    jobDb: db,
    store: {
      read: async () => {
        throw new Error("no read");
      },
      head: async () => {
        throw new Error("R2 HEAD 503");
      },
      put: async () => {},
    },
    readPage: async () => {
      throw new Error("no read");
    },
    checkGuards: async () => {},
    model: "test-model",
  });

  assertEquals(db.queuedPages.length, 0);
  assertEquals(db.stoppedUploads.length, 0);
});

/* ----------------------------------------------------------------------------------------------------------------
 * Step 6 item 4: pages read with nothing found — measured, then read once more by the other reader
 * -------------------------------------------------------------------------------------------------------------- */

function emptyPage(over: Partial<PageJobRow> = {}): PageJobRow {
  return {
    id: "job-empty-1",
    manual_id: MANUAL_ID,
    page_no: 4,
    status: "done",
    attempts: 1,
    error: null,
    rows_found: 0,
    rows_dropped: null,
    reader: "deepseek",
    lease_until: null,
    next_attempt_at: null,
    started_at: null,
    finished_at: "2026-11-27T11:00:00.000Z",
    ...over,
  };
}

const SPECS_ANSWER = {
  rows: [{ kind: "fluid", key: "coolant_capacity_l", value: { value: "4.6", unit: "L" }, applies_to: null, confidence: "high" }],
  type_codes: [],
  intervals: [],
};

Deno.test("step 6 item 4: the figure words a page must print to be worth a second read", () => {
  // A specs page prints a number with a unit, or the plain word a spec table uses.
  assertEquals(pageHasFigureWords("Engine coolant 5.2 L"), true);
  assertEquals(pageHasFigureWords("Tyre pressure  230 kPa"), true);
  assertEquals(pageHasFigureWords("12V 21W"), true);
  assertEquals(pageHasFigureWords("SAE 0W-20"), true);
  assertEquals(pageHasFigureWords("バッテリー 12V"), true);
  assertEquals(pageHasFigureWords("冷却水の容量"), true);
  // A drawing, a blank page, a table of contents: nothing to miss.
  assertEquals(pageHasFigureWords(""), false);
  assertEquals(pageHasFigureWords("   "), false);
  assertEquals(pageHasFigureWords("Contents\nForeword\nSafety notices"), false);
  assertEquals(pageHasFigureWords("2015"), false);
});

Deno.test("step 6 item 4: the second read asks the reader that did NOT read the page", () => {
  assertEquals(otherReaderName("deepseek", "deepseek"), "gemini");
  assertEquals(otherReaderName("gemini", "gemini"), "deepseek");
  // A page read before its reader was recorded: the other one of the reader configured now.
  assertEquals(otherReaderName(null, "deepseek"), "gemini");
  assertEquals(otherReaderName("", "gemini"), "deepseek");
});

Deno.test("step 6 item 4: an empty page's own text is measured, and a blank page is never called a miss", async () => {
  const db = new FakeDb([]);
  db.manuals.set(MANUAL_ID, manual());
  db.emptyToMeasure = [emptyPage()];
  const pdf = await madeUpPdf(6);

  await runMaintenanceManualWorker({
    now: clock().now,
    jobDb: db,
    store: { read: async () => pdf, put: async () => {} },
    readPage: async () => ({ raw: ONE_ROW_ANSWER, reader: "deepseek" }),
    checkGuards: async () => {},
    model: "test-model",
  });

  assertEquals(db.measureLimit, EMPTY_MEASURE_PER_RUN);
  // The page has no text layer at all, so it prints no figure: measured, and not worth a paid read.
  assertEquals(db.measures, [{ id: "job-empty-1", words: false }]);
  assertEquals(db.rereadsMarked.length, 0);
  assertEquals(db.beat.length, 1, "the run still says it happened");
});

Deno.test("an interval printed in a sentence makes a maintenance sheet's empty page worth a second read, and the reader gets the sentence", async () => {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= 4; i++) doc.addPage([420, 595]).drawText("Replace the brake hoses every 5 to 7 years.", { x: 20, y: 300, size: 10 });
  const pdf = await doc.save();
  for (const [docType, words] of [["schedule", true], ["owners_manual", false]] as const) {
    const db = new FakeDb([]);
    db.manuals.set(MANUAL_ID, manual({ doc_type: docType }));
    db.emptyToMeasure = [emptyPage()];
    db.emptyToReread = docType === "schedule" ? [emptyPage()] : [];
    const prompts: string[] = [];
    await runMaintenanceManualWorker({
      now: clock().now,
      jobDb: db,
      store: { read: async () => pdf, put: async () => {} },
      readPage: async () => ({ raw: ONE_ROW_ANSWER, reader: "deepseek" }),
      readPageAs: (reader) => async (input) => {
        prompts.push(input.prompt);
        return { raw: ONE_ROW_ANSWER, reader };
      },
      pageText: readPageText,
      readerChoice: "deepseek",
      checkGuardsForReader: async () => {},
      checkGuards: async () => {},
      model: "test-model",
    });
    assertEquals(db.measures, [{ id: "job-empty-1", words }]);
    assertEquals(prompts.map((p) => p.includes('"Replace the brake hoses every 5 to 7 years."')), docType === "schedule" ? [true] : []);
  }
});

Deno.test("a database that does not answer leaves an empty page unmeasured, never marked as having nothing on it", async () => {
  const doc = await PDFDocument.create();
  doc.addPage([420, 595]).drawText("Replace the brake hoses every 5 to 7 years.", { x: 20, y: 300, size: 10 });
  const pdf = await doc.save();
  const db = new FakeDb([]);
  db.emptyToMeasure = [emptyPage()];
  db.loadManual = () => Promise.reject(new Error("timeout"));
  await runMaintenanceManualWorker({
    now: clock().now,
    jobDb: db,
    store: { read: async () => pdf, put: async () => {} },
    readPage: async () => ({ raw: ONE_ROW_ANSWER, reader: "deepseek" }),
    checkGuards: async () => {},
    model: "test-model",
  });
  assertEquals(db.measures, []);
});

Deno.test("step 6 item 4: a page that prints figures is read once more by the other reader, then left alone", async () => {
  const db = new FakeDb([]);
  db.manuals.set(MANUAL_ID, manual({ doc_type: "owners_manual" }));
  db.emptyToReread = [emptyPage()];
  const pdf = await madeUpPdf(6);
  const asked: string[] = [];
  const spends: Array<{ reader: string; usd: number }> = [];

  const result = await runMaintenanceManualWorker({
    now: clock().now,
    jobDb: db,
    store: { read: async () => pdf, put: async () => {} },
    readPage: async () => ({ raw: ONE_ROW_ANSWER, reader: "deepseek" }),
    readPageAs: (reader) => async () => {
      asked.push(reader);
      return { raw: SPECS_ANSWER, reader };
    },
    readerChoice: "deepseek",
    checkGuardsForReader: async () => {},
    noteSecondReadSpend: async (reader, usd) => {
      spends.push({ reader, usd });
    },
    checkGuards: async () => {},
    model: "test-model",
  });

  assertEquals(db.rereadLimit, EMPTY_REREADS_PER_RUN);
  assertEquals(db.rereadsMarked, [{ id: "job-empty-1", reader: "gemini" }], "the attempt is recorded BEFORE the read");
  assertEquals(asked, ["gemini"], "the reader that did not read it first");
  assertEquals(db.finished.at(-1)?.status, "done");
  assertEquals(db.finished.at(-1)?.reader, "gemini");
  assertEquals(db.finished.at(-1)?.rows, 1, "the values it found are written as drafts");
  assertEquals(spends.length, 1, "the page's price is put on today's second-read figure");
  assertEquals(spends[0].reader, "gemini");
  assertEquals(result.pagesRead, 1);
});

Deno.test("step 6 item 4: the day's cap stops the second read before any page is paid for", async () => {
  const db = new FakeDb([]);
  db.manuals.set(MANUAL_ID, manual({ doc_type: "owners_manual" }));
  db.emptyToReread = [emptyPage()];
  const pdf = await madeUpPdf(6);

  const result = await runMaintenanceManualWorker({
    now: clock().now,
    jobDb: db,
    store: { read: async () => pdf, put: async () => {} },
    readPage: async () => ({ raw: ONE_ROW_ANSWER, reader: "deepseek" }),
    readPageAs: () => async () => {
      throw new Error("no page may be sent");
    },
    readerChoice: "deepseek",
    checkGuardsForReader: async () => {
      throw new ProviderBlockedError("gemini", "budget_daily", "Daily budget exceeded.");
    },
    checkGuards: async () => {},
    model: "test-model",
  });

  assertEquals(result.stopped, "budget");
  assertEquals(db.rereadsMarked.length, 0, "nothing is marked, so the page waits for a day with budget");
  assertEquals(db.finished.filter((f) => f.status === "failed").length, 0);
});

Deno.test("step 6 item 4: a first read's whole page's time is needed, so the last seconds are never spent on one", async () => {
  const db = new FakeDb([2, 3, 4, 5, 6]);
  db.manuals.set(MANUAL_ID, manual({ doc_type: "owners_manual" }));
  db.emptyToReread = [emptyPage()];
  const pdf = await madeUpPdf(6);
  const time = clock();
  const asked: string[] = [];

  await runMaintenanceManualWorker({
    now: time.now,
    jobDb: db,
    store: { read: async () => pdf, put: async () => {} },
    readPage: async () => {
      // Each page read eats 40 s of the 90 s run: after two, a model read no longer has room.
      time.advance(40_000);
      return { raw: ONE_ROW_ANSWER, reader: "deepseek" };
    },
    readPageAs: (reader) => async () => {
      asked.push(reader);
      return { raw: SPECS_ANSWER, reader };
    },
    readerChoice: "deepseek",
    checkGuardsForReader: async () => {},
    checkGuards: async () => {},
    model: "test-model",
  });

  assertEquals(asked, [], "no second read was started with too little time left");
  assertEquals(db.rereadsMarked.length, 0);
});

/* ----------------------------------------------------------------------------------------------------------------
 * R9-1: one whole-book download and one PDF parse per book per run — and none at all when the page copies exist
 * -------------------------------------------------------------------------------------------------------------- */

const BOOK_KEY = `maintenance-manuals/${MANUAL_ID}.pdf`;
const pageKey = (pageNo: number) => `maintenance-manuals/${MANUAL_ID}/page-${pageNo}.pdf`;

Deno.test("R9-1: a page whose one-page copy exists is read without opening the stored book", async () => {
  const db = new FakeDb([4]);
  db.manuals.set(MANUAL_ID, manual({ doc_type: "owners_manual" }));
  const copy = await madeUpPdf(1);
  const keys: string[] = [];
  const puts: string[] = [];
  let opened = 0;
  let sent: Uint8Array | null = null;

  await runMaintenanceManualWorker({
    now: clock().now,
    jobDb: db,
    store: {
      // Both the page's copy and the page above's copy are already in storage.
      head: async (_bucket, key) => ({ size: key.includes("/page-") ? copy.length : 0 }),
      read: async (_bucket, key) => {
        keys.push(key);
        return copy;
      },
      put: async (_bucket, key) => {
        puts.push(key);
      },
    },
    readPage: async (input) => {
      sent = input.pdfBytes;
      return { raw: ONE_ROW_ANSWER, reader: "deepseek" };
    },
    pageText: async () => "the page above",
    openBook: async () => {
      opened += 1;
      return async () => {
        throw new Error("the stored book must not be opened while its page copies exist");
      };
    },
    checkGuards: async () => {},
    model: "test-model",
  });

  assertEquals(keys.filter((key) => key === BOOK_KEY), [], "the stored book is never downloaded");
  assertEquals(opened, 0, "and never opened to cut the page");
  assertEquals(puts, [], "a page read from its copy is not saved again");
  assertEquals(sent === copy, true, "the page the reader gets is the cached one-page copy");
  assertEquals(db.finished[0].status, "done");
});

Deno.test("R9-1: a book with no page copies is downloaded and opened ONCE for the run, page above included", async () => {
  const db = new FakeDb([4, 5, 6, 7]);
  db.manuals.set(MANUAL_ID, manual({ doc_type: "owners_manual" }));
  const bookReads: string[] = [];
  const puts: string[] = [];
  const cuts: number[] = [];
  const abovePages: number[] = [];
  let opened = 0;

  await runMaintenanceManualWorker({
    now: clock().now,
    jobDb: db,
    store: {
      // No one-page copy for any page yet: every page must be cut out of the book.
      head: async () => null,
      read: async (_bucket, key) => {
        bookReads.push(key);
        return await madeUpPdf(8);
      },
      put: async (_bucket, key) => {
        puts.push(key);
      },
    },
    readPage: async () => ({ raw: ONE_ROW_ANSWER, reader: "deepseek" }),
    pageText: async (pageBytes) => {
      abovePages.push(pageBytes[0]);
      return `page ${pageBytes[0]}`;
    },
    openBook: async () => {
      opened += 1;
      return async (pageNo) => {
        cuts.push(pageNo);
        return new Uint8Array([pageNo, 0, 0]);
      };
    },
    checkGuards: async () => {},
    model: "test-model",
  });

  // Four pages, two claimed batches, one book: one download and one parse for the whole run.
  assertEquals(bookReads, [BOOK_KEY], "the stored book is downloaded once per run however many pages");
  assertEquals(opened, 1, "the book is opened (parsed) once per run, never per page");
  // Page 3 is cut only for its text. Each later page's own page above is the page just read, so it is never cut again.
  assertEquals(cuts, [4, 3, 5, 6, 7]);
  assertEquals(abovePages, [3, 4, 5, 6], "the page above is cut, not downloaded, and its text is sent");
  assertEquals([...new Set(puts)].sort(), [3, 4, 5, 6, 7].map(pageKey), "each cut page is saved as its own copy, the page above included");
  assertEquals(db.finished.length, 4);
  assertEquals(db.finished.every((f) => f.status === "done"), true);
});

/** A run over `pages` where each page takes `seconds`; `low` says when the computing time is nearly used. */
async function computingRun(pages: number[], opts: { seconds?: number; low?: (read: number) => boolean; docType?: string; maxPages?: number; startMs?: number } = {}) {
  const db = new FakeDb(pages);
  db.manuals.set(MANUAL_ID, manual(opts.docType ? { doc_type: opts.docType } : {}));
  const claims: number[] = [];
  const claim = db.claimPages.bind(db);
  db.claimPages = async (limit: number) => {
    claims.push(limit);
    return await claim(limit);
  };
  const locks: number[] = [];
  const time = clock(opts.startMs);
  const began = time.now().getTime();
  db.tryAcquireWorkerLease = async (_holder?: string, until?: string) => {
    locks.push((Date.parse(until!) - began) / 1000);
    return true;
  };
  let read = 0;
  const result = await runMaintenanceManualWorker({
    now: time.now,
    jobDb: db,
    store: { head: async () => ({ size: 3 }), read: async () => new Uint8Array([1, 2, 3]), put: async () => {} },
    readPage: async () => {
      read += 1;
      time.advance((opts.seconds ?? 1) * 1000);
      return { raw: ONE_ROW_ANSWER, reader: "deepseek" };
    },
    computingTimeLow: () => opts.low?.(read) ?? false,
    maxPages: opts.maxPages,
    checkGuards: async () => {},
    model: "test-model",
  });
  return { db, result, claims, locks };
}

Deno.test("computing time: when it is nearly used no other page is claimed, and the page in hand is finished", async () => {
  const { db, result, claims } = await computingRun([1, 2, 3, 4, 5], { low: (read) => read >= 2 });
  assertEquals(db.finished.map((f) => f.status), ["done", "done"]);
  assertEquals(db.queue.length, 3, "the other pages were never claimed, so nothing holds them up");
  assertEquals(claims, [1, 1], "one page at a time");
  assertEquals([result.stopped, result.spent], ["time", true]);
});

Deno.test("computing time: a run stops after its most pages even without a warning", async () => {
  const { db, result } = await computingRun([1, 2, 3, 4, 5], { maxPages: 4 });
  assertEquals([db.finished.length, result.stopped, result.spent], [4, "time", true]);
});

Deno.test("computing time: a short run of pages leaves the next minute's run to the other jobs", async () => {
  const { db, result, locks } = await computingRun([1, 2, 3]);
  assertEquals(result.spent, true);
  assertEquals(db.calls.filter((c) => c.name === "release").length, 1);
  assertEquals(locks, [120, 100], "the lock is kept past the next minute's run and is free for the one after");
});

Deno.test("computing time: a run as long as a minute, and a run of a page or two, let the lock go", async () => {
  // Two pages of 35 seconds: the next minute's run has already done the other jobs beside it.
  const long = await computingRun([1, 2, 3], { seconds: 35, low: (read) => read >= 2 });
  assertEquals([long.result.spent, long.locks], [true, [120]]);
  const few = await computingRun([1, 2]);
  assertEquals([few.result.spent, few.result.stopped, few.locks], [false, null, [120]]);
});

Deno.test("computing time: while many pages wait, the empty pages still get their look every ten minutes", async () => {
  const looked = async (minute: number) => {
    const { db } = await computingRun([1, 2, 3, 4, 5], { startMs: Date.UTC(2026, 10, 27, 12, minute, 0) });
    return [db.finished.length, db.measureLimit === EMPTY_MEASURE_AFTER_A_PAGE];
  };
  assertEquals(await looked(2), [5, false]);
  assertEquals(await looked(4), [1, true]);
  assertEquals(await looked(15), [1, true], "runs every second minute always meet one of the two minutes");
});

Deno.test("computing time: pages put away unread cost nothing, so the run goes on to all of them", async () => {
  const { db, result } = await computingRun([1, 2, 3, 4, 5], { docType: "navigation", maxPages: 2 });
  assertEquals(db.finished.map((f) => f.status), ["skipped", "skipped", "skipped", "skipped", "skipped"]);
  assertEquals([result.spent, result.stopped], [false, null]);
});

Deno.test("R9-1: a book that cannot be downloaded gives the page back, it is never failed for storage", async () => {
  const db = new FakeDb([4]);
  db.manuals.set(MANUAL_ID, manual());
  let opened = 0;

  const result = await runMaintenanceManualWorker({
    now: clock().now,
    jobDb: db,
    store: {
      head: async () => null,
      read: async () => {
        throw new Error("R2 GET 503");
      },
      put: async () => {},
    },
    readPage: async () => ({ raw: ONE_ROW_ANSWER, reader: "deepseek" }),
    openBook: async () => {
      opened += 1;
      return async () => new Uint8Array([1]);
    },
    checkGuards: async () => {},
    model: "test-model",
  });

  assertEquals(db.finished.length, 0, "the page is not failed: the book, not the page, was unreadable");
  assertEquals(db.requeued.filter((r) => r.gaveBack).length, 1, "its attempt is given back and it waits");
  assertEquals(opened, 0, "nothing is opened when the bytes never arrived");
  assertEquals(result.pagesFailed, 0);
});

Deno.test("a book whose pieces can be read is never downloaded whole, and its try is counted before it is touched", async () => {
  const db = new FakeDb([3]);
  db.manuals.set(MANUAL_ID, manual({ doc_type: "owners_manual" }));
  const bytes = await madeUpPdf(4);
  const order: string[] = [];
  const puts: string[] = [];
  db.incrementAttempts = async () => {
    order.push("counted");
    return 1;
  };
  let whole = 0;
  await runMaintenanceManualWorker({
    now: clock().now,
    jobDb: db,
    store: {
      head: async (_bucket, key) => (key === BOOK_KEY ? { size: bytes.length } : null),
      read: async () => {
        whole += 1;
        return bytes;
      },
      readRange: async (_bucket, key, from, to) => {
        order.push(key === BOOK_KEY ? "book" : key);
        return bytes.slice(from, to);
      },
      put: async (_bucket, key) => {
        puts.push(key);
      },
    },
    readPage: async () => ({ raw: ONE_ROW_ANSWER, reader: "deepseek" }),
    pageText: async () => "the page above",
    checkGuards: async () => {},
    model: "test-model",
  });
  assertEquals(whole, 0, "the whole book is never downloaded");
  assertEquals(order[0], "counted", "a run killed while cutting has still used up a try");
  assertEquals(puts.sort(), [2, 3].map(pageKey));
  assertEquals(db.finished.map((f) => f.status), ["done"]);
});

Deno.test("a book whose file is gone from storage fails its page with that reason", async () => {
  const db = new FakeDb([3]);
  db.manuals.set(MANUAL_ID, manual());
  await runMaintenanceManualWorker({
    now: clock().now,
    jobDb: db,
    store: { head: async () => null, read: async () => new Uint8Array(), readRange: async () => new Uint8Array(), put: async () => {} },
    readPage: async () => ({ raw: ONE_ROW_ANSWER, reader: "deepseek" }),
    checkGuards: async () => {},
    model: "test-model",
  });
  assertEquals([db.finished[0]?.status, db.finished[0]?.error?.includes("no longer in storage"), db.requeued.length], ["failed", true, 0]);
});

Deno.test("storage failing half-way through a book gives the page back", async () => {
  const db = new FakeDb([3]);
  db.manuals.set(MANUAL_ID, manual());
  await runMaintenanceManualWorker({
    now: clock().now,
    jobDb: db,
    store: {
      head: async (_bucket, key) => (key === BOOK_KEY ? { size: 5_000_000 } : null),
      read: async () => {
        throw new Error("the whole book is not asked for");
      },
      readRange: async () => {
        throw new Error("R2 GET range 503");
      },
      put: async () => {},
    },
    readPage: async () => ({ raw: ONE_ROW_ANSWER, reader: "deepseek" }),
    checkGuards: async () => {},
    model: "test-model",
  });
  assertEquals([db.finished.length, db.requeued.filter((r) => r.gaveBack).length], [0, 1]);
});

Deno.test("R9-1: a page that cannot be cut out of the book still fails with the PDF's own reason", async () => {
  const db = new FakeDb([4]);
  db.manuals.set(MANUAL_ID, manual());

  await runMaintenanceManualWorker({
    now: clock().now,
    jobDb: db,
    store: { head: async () => null, read: async () => await madeUpPdf(2), put: async () => {} },
    readPage: async () => ({ raw: ONE_ROW_ANSWER, reader: "deepseek" }),
    openBook: async () => {
      throw new PdfProblemError("This PDF is locked with a password. Save an unlocked copy and upload that.");
    },
    checkGuards: async () => {},
    model: "test-model",
  });

  assertEquals(db.finished[0].status, "failed");
  assertEquals(db.finished[0].error?.includes("locked with a password"), true);
});


// 31 Dec 2026: the Tank/Roomy booklet froze on live. Its second read of an empty page failed and queued the page again
// after the book had left "reading": the reader only claims pages of a reading book and the checker only takes a book
// with no queued page, so neither ever moved. A second read is one try: whatever goes wrong, the page is not queued.
async function failedSecondRead(over: {
  page?: Partial<PageJobRow>;
  attempts?: number;
  readPage?: () => Promise<{ raw: unknown; reader: ManualReaderName }>;
  storeRead?: () => Promise<Uint8Array>;
}) {
  const time = clock();
  const db = new FakeDb([]);
  db.emptyToReread = [emptyPage(over.page)];
  db.manuals.set(MANUAL_ID, manual({ status: "waiting_check" }));
  if (over.attempts != null) db.incrementAttempts = async () => over.attempts!;
  const pdf = await madeUpPdf(9);
  const result = await runMaintenanceManualWorker({
    now: time.now,
    jobDb: db,
    store: { read: over.storeRead ?? (async () => pdf), put: async () => {} },
    readPage: async () => ({ raw: { rows: [] }, reader: "deepseek" }),
    readPageAs: () => over.readPage ?? (async () => {
      throw new Error("The page reader answered with no rows for a page that has them.");
    }),
    checkGuards: async () => {},
    checkGuardsForReader: async () => {},
  });
  assertEquals(db.rereadsMarked.length, 1, "the one try is recorded, so it is never paid for again");
  assertEquals(db.requeued, [], "a page of a book that has finished reading is never queued");
  assertEquals(db.finished, [], "the page stays done and empty, on the 'may have been missed' list");
  return result;
}

Deno.test("a second read that fails never queues the page again", async () => {
  const result = await failedSecondRead({});
  assertEquals(result.pagesRead, 0);
});

Deno.test("a second read that fails on the page's last attempt never turns a read page into a failed one", async () => {
  await failedSecondRead({ page: { attempts: 2 }, attempts: 3 });
});

Deno.test("a second read stopped by the day's budget never queues the page, and the run says why", async () => {
  const result = await failedSecondRead({
    readPage: async () => {
      throw new ProviderBlockedError("gemini", "budget_daily", "Daily budget exceeded.");
    },
  });
  assertEquals(result.stopped, "budget");
});

Deno.test("a second read whose book cannot be downloaded never queues the page", async () => {
  await failedSecondRead({
    storeRead: async () => {
      throw new Error("storage hiccup");
    },
  });
});

Deno.test("without file storage no page's one second read is used up", async () => {
  const db = new FakeDb([]);
  db.emptyToReread = [emptyPage()];
  db.manuals.set(MANUAL_ID, manual({ status: "waiting_check" }));
  await runMaintenanceManualWorker({
    now: clock().now,
    jobDb: db,
    store: null,
    readPage: async () => ({ raw: { rows: [] }, reader: "deepseek" }),
    readPageAs: (reader) => async () => ({ raw: { rows: [] }, reader }),
    checkGuards: async () => {},
    checkGuardsForReader: async () => {},
  });
  assertEquals(db.rereadsMarked, []);
  assertEquals(db.requeued, []);
});
