/**
 * Step 6b — the page worker after a manual knows what kind of document it is.
 *
 * Two things are proved here:
 *  1. a maintenance sheet's rows really reach the page writer — the reader answers `{ raw, reader }`, and the
 *     parser must be handed `raw`. No earlier test looked at the rows a page wrote, so this one does.
 *  2. an owner's manual page writes spec values (with the versions pre-ticked from the page's remark) and, when
 *     the page also prints an interval, its draft rule — while a maintenance sheet still writes only rules.
 *
 * deno test --no-check supabase/functions/_fleet-server/maintenance_manual_worker_specs.test.ts
 */
import { assertEquals } from "jsr:@std/assert@1";
import { PDFDocument } from "npm:pdf-lib@1.17.1";
import type { DraftRuleRow } from "./maintenance_manual_draft.ts";
import type {
  DraftSpecRow,
  ManualJobDb,
  ManualRow,
  PageJobRow,
} from "./maintenance_manual_job_db.ts";
import type { CategoryRow } from "./maintenance_manual_match.ts";
import type { ManualReaderName } from "./maintenance_manual_settings.ts";
import type { SpecVersion } from "./maintenance_manual_specs_prompt.ts";
import { runMaintenanceManualWorker } from "./maintenance_manual_worker.ts";

const MANUAL_ID = "f1000000-0000-4000-8000-000000000001";
const PLATFORM_ID = "f1000000-0000-4000-8000-000000000002";

const VERSIONS: SpecVersion[] = [
  { id: "f1000000-0000-4000-8000-00000000000a", label: "2016–2020 · 2WD", drivetrain: "2WD", engineCode: "1KR-FE", market: "JP" },
  { id: "f1000000-0000-4000-8000-00000000000b", label: "2016–2020 · 4WD", drivetrain: "4WD", engineCode: "1KR-FE", market: "JP" },
];

const CATEGORIES: CategoryRow[] = [
  { id: "cat-oil", name: "Engine oil & filter", code: "oil" },
  { id: "cat-rotate", name: "Tyre rotation", code: "rotate_tires" },
];

function manualRow(over: Partial<ManualRow> = {}): ManualRow {
  return {
    id: MANUAL_ID,
    platform_id: PLATFORM_ID,
    market: "JP",
    title: "Step 6b manual",
    file_key: `maintenance-manuals/${MANUAL_ID}.pdf`,
    file_sha256: "a".repeat(64),
    page_count: 40,
    page_from: 1,
    page_to: 2,
    pages: [1, 2],
    doc_type: "schedule",
    page_offset: 0,
    year_from: 2020,
    year_to: null,
    printed_date: "2021-06-01",
    status: "reading",
    progress_page: 0,
    reject_reason: null,
    stop_reason: null,
    ...over,
  };
}

function pageJob(pageNo: number): PageJobRow {
  return {
    id: `job-${pageNo}`,
    manual_id: MANUAL_ID,
    page_no: pageNo,
    status: "queued",
    attempts: 0,
    error: null,
    rows_found: null,
    rows_dropped: null,
    reader: null,
    lease_until: null,
    next_attempt_at: null,
    started_at: null,
    finished_at: null,
  };
}

class FakeDb implements ManualJobDb {
  rules: Array<{ pageNo: number; rows: DraftRuleRow[] }> = [];
  specs: Array<{ pageNo: number; rows: DraftSpecRow[] }> = [];
  finished: Array<{ status: string; rows: number | null; rowsDropped: number | null; reader: string | null }> = [];
  versionsAsked = 0;
  familiesAsked: string[][] = [];
  onlyAsked: Array<{ make?: string | null; model?: string | null; models?: string[] | null } | undefined> = [];
  private queue: PageJobRow[];
  private manual: ManualRow | null;

  constructor(pageNumbers: number[], manual: ManualRow | null) {
    this.queue = pageNumbers.map(pageJob);
    this.manual = manual;
  }

  async tryAcquireWorkerLease() {
    return true;
  }
  async releaseWorkerLease() {}
  async claimPages(limit: number) {
    return this.queue.splice(0, limit).map((page) => ({ ...page, status: "reading" as const }));
  }
  async sweepStuck() {
    return 0;
  }
  async sweepStuckUploads() {
    return [];
  }
  async queuePages() {
    return 0;
  }
  async stopStuckUpload() {
    return false;
  }
  async incrementAttempts() {
    return 1;
  }
  async requeue() {}
  async requeueGiveBack() {}
  async finishPage(
    _jobId: string,
    status: "done" | "failed" | "skipped",
    rowsFound: number | null,
    _error: string | null,
    reader?: ManualReaderName | null,
    rowsDropped?: number | null,
  ) {
    this.finished.push({ status, rows: rowsFound, rowsDropped: rowsDropped ?? null, reader: reader ?? null });
  }
  async loadManual() {
    return this.manual;
  }
  async replacePageDrafts(_manualId: string, pageNo: number, rows: DraftRuleRow[]) {
    this.rules.push({ pageNo, rows });
    return rows.length;
  }
  async replacePageSpecs(_manualId: string, pageNo: number, rows: DraftSpecRow[]) {
    this.specs.push({ pageNo, rows });
    return rows.length;
  }
  /** The book's rows already read (BU-ENG-52 / 56): the pages finished before this one. */
  async loadSpecRows() {
    return this.specs.flatMap((page) => page.rows.map((row) => ({ kind: row.kind, key: row.key, appliesTo: row.appliesTo, value: row.value })));
  }
  async loadCategories() {
    return CATEGORIES;
  }
  async loadVersions(families: string | string[], only?: { make?: string | null; model?: string | null; models?: string[] | null }) {
    this.versionsAsked += 1;
    this.onlyAsked.push(only);
    this.familiesAsked.push(Array.isArray(families) ? families : [families]);
    return VERSIONS;
  }
  // Step 6 item 3: the worker's heartbeat (this test does not read it).
  async saveBeat() {}
  // Step 6 item 4: nothing to measure and nothing to read again in these runs.
  async listEmptyPagesToMeasure() {
    return [];
  }
  async listEmptyPagesToReread() {
    return [];
  }
  async savePageFigureWords() {
    return true;
  }
  async markPageReread() {
    return true;
  }
}

/** A real (if empty) PDF, because the worker cuts a page out of the manual's own file. */
const PAGE_BYTES = await (async () => {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= 3; i += 1) doc.addPage([420, 595]);
  return await doc.save();
})();

function deps(db: FakeDb, readPage: () => Promise<{ raw: unknown; reader: ManualReaderName }>) {
  return {
    now: () => new Date("2026-11-27T12:00:00Z"),
    jobDb: db,
    store: {
      read: async () => PAGE_BYTES,
      put: async () => {},
    },
    readPage,
    checkGuards: async () => {},
    model: "unused",
  };
}

const SHEET_ANSWER = {
  rows: [
    {
      part: "Engine oil",
      applies_to: "Except turbo",
      normal_km: 15000,
      normal_months: 12,
      severe_km: 7500,
      one_figure: false,
      confidence: "high",
    },
  ],
};

Deno.test("a maintenance sheet page writes its rules (the raw answer is what is parsed)", async () => {
  const db = new FakeDb([1], manualRow());
  const result = await runMaintenanceManualWorker(
    deps(db, async () => ({ raw: SHEET_ANSWER, reader: "deepseek" })),
  );

  assertEquals(result.pagesRead, 1);
  assertEquals(db.rules.length, 1);
  assertEquals(db.rules[0].rows.length, 1);
  assertEquals(db.rules[0].rows[0].interval_km, 15000);
  assertEquals(db.specs.length, 0);
  assertEquals(db.finished[0].rows, 1);
  assertEquals(db.finished[0].reader, "deepseek");
});

const SPECS_ANSWER = {
  specs: [
    { kind: "fuel", key: "fuel_tank_capacity", value: { value: 38, unit: "L" }, applies_to: "4WD" },
    { kind: "tyre", key: "front", value: { size: "165/65R14", pressure_kpa: 260 } },
  ],
  intervals: [
    { part: "Tyre rotation", normal_km: 5000, one_figure: true, confidence: "high" },
  ],
};

Deno.test("an owner's-manual page writes spec values with their versions, and any interval it prints", async () => {
  const db = new FakeDb([1], manualRow({ doc_type: "owners_manual", page_offset: 4 }));
  const result = await runMaintenanceManualWorker(
    deps(db, async () => ({ raw: SPECS_ANSWER, reader: "deepseek" })),
  );

  assertEquals(result.pagesRead, 1);
  assertEquals(db.specs.length, 1);
  assertEquals(db.specs[0].rows.length, 2);

  const tank = db.specs[0].rows.find((row) => row.key === "fuel_tank_capacity")!;
  // The page says 4WD, so only the 4WD version is pre-ticked.
  assertEquals(tank.appliesTo, "4WD");
  assertEquals(tank.version_ids, ["f1000000-0000-4000-8000-00000000000b"]);

  const tyre = db.specs[0].rows.find((row) => row.key === "front")!;
  // No remark: every version of the family.
  assertEquals(tyre.version_ids.length, 2);

  // The interval the page also prints is a draft rule, read by the interval parser.
  assertEquals(db.rules.length, 1);
  assertEquals(db.rules[0].rows[0].interval_km, 5000);

  assertEquals(db.finished[0].rows, 3);
  // Nothing was thrown away on that page: a real 0, not "not counted".
  assertEquals(db.finished[0].rowsDropped, 0);
  assertEquals(db.versionsAsked, 1);
});

Deno.test("the versions are read once for the whole run, not once per page", async () => {
  const db = new FakeDb([1, 2], manualRow({ doc_type: "owners_manual", pages: [1, 2] }));
  await runMaintenanceManualWorker(
    deps(db, async () => ({ raw: SPECS_ANSWER, reader: "deepseek" })),
  );
  assertEquals(db.specs.length, 2);
  assertEquals(db.versionsAsked, 1);
});

Deno.test("one book, one check: a book that covers two families reads against the cars of both", async () => {
  const other = "f2000000-0000-4000-8000-000000000001";
  const db = new FakeDb([1], manualRow({ doc_type: "owners_manual", pages: [1], extra_platform_ids: [other] }));
  await runMaintenanceManualWorker(deps(db, async () => ({ raw: SPECS_ANSWER, reader: "deepseek" })));
  assertEquals(db.familiesAsked, [[PLATFORM_ID, other]]);
});

Deno.test("a book fills only its own make and model, never a badge twin in the same family", async () => {
  const db = new FakeDb([1], manualRow({ doc_type: "owners_manual", pages: [1], make: "Toyota", model: "Roomy" }));
  await runMaintenanceManualWorker(deps(db, async () => ({ raw: SPECS_ANSWER, reader: "deepseek" })));
  assertEquals(db.onlyAsked, [{ make: "Toyota", model: "Roomy" }]);
});

Deno.test("a book printed for two badges reads their cars, and a one-badge book asks exactly as before (BU-ENG-32)", async () => {
  // The owner's townacevan_201006.pdf: its own name prints both badges, so the read covers the Liteace and the Townace.
  const db = new FakeDb([1], manualRow({
    doc_type: "owners_manual",
    pages: [1],
    make: "Toyota",
    model: "Liteace",
    models: ["Liteace", "Townace"],
  }));
  await runMaintenanceManualWorker(deps(db, async () => ({ raw: SPECS_ANSWER, reader: "deepseek" })));
  assertEquals(db.onlyAsked, [{ make: "Toyota", model: "Liteace", models: ["Liteace", "Townace"] }]);

  // A one-badge book sends no list at all, so its call is byte-for-byte what it was before.
  const one = new FakeDb([1], manualRow({ doc_type: "owners_manual", pages: [1], make: "Toyota", model: "Townace", models: null }));
  await runMaintenanceManualWorker(deps(one, async () => ({ raw: SPECS_ANSWER, reader: "deepseek" })));
  assertEquals(one.onlyAsked, [{ make: "Toyota", model: "Townace" }]);
});

Deno.test("BU-ENG-58: an owner's-manual page is read with the page above's text as context; page 1 and sheets get none", async () => {
  // R9-1: the worker cuts the page above itself and hands the one-page PDF to `pageText`; the stub cutter writes the
  // page number into the bytes, so the test knows exactly which page was sent as context.
  const asked: number[] = [];
  const prompts: string[] = [];
  const pageText = async (pageBytes: Uint8Array) => {
    asked.push(pageBytes[0] ?? -1);
    return "8-1. 仕様一覧 エンジンオイル WA-VE、WA-VEX エンジン搭載車 推奨：トヨタ純正モーターオイル SP 0W-16";
  };
  const reader = async (input: { prompt: string }) => {
    prompts.push(input.prompt);
    return { raw: SPECS_ANSWER, reader: "deepseek" as const };
  };

  const book = new FakeDb([1, 3], manualRow({ doc_type: "owners_manual" }));
  await runMaintenanceManualWorker({
    ...deps(book, reader as never),
    readPage: reader as never,
    pageText,
    openBook: async () => async (pageNo: number) => new Uint8Array([pageNo]),
  });
  // Page 1 has no page above; page 3 is sent with page 2's text.
  assertEquals(asked, [2]);
  assertEquals(prompts[0].includes("PAGE BEFORE"), false);
  assertEquals(prompts[1].includes("CONTEXT ONLY — the text printed on page 2"), true);
  assertEquals(prompts[1].includes("WA-VE、WA-VEX エンジン搭載車 推奨"), true);

  // A maintenance sheet gets no page-above text: only its own page (a real PDF, "%PDF") is looked at, once.
  asked.length = 0;
  const sheet = new FakeDb([2], manualRow());
  await runMaintenanceManualWorker({ ...deps(sheet, async () => ({ raw: SHEET_ANSWER, reader: "deepseek" })), pageText });
  assertEquals(asked, ["%".charCodeAt(0)]);
});

/**
 * L1 (CR-03): the real case from the live library — a page whose values all name a key Roam has no home for (a brake
 * fluid *capacity*, "washer refill", …). The reader found three values and stored none; before this change the page
 * job said `done, rows_found 0`, exactly like a blank index page, and the loss was invisible.
 */
const UNKNOWN_KEYS_ANSWER = {
  specs: [
    { kind: "fluid", key: "brake_fluid_capacity", value: { value: 0.5, unit: "L" }, applies_to: "1KR-FE" },
    { kind: "fluid", key: "washer_refill", value: { value: 2.5, unit: "L" } },
    { kind: "fluid", key: "power_steering_capacity", value: { value: 0.8, unit: "L" } },
  ],
  intervals: [],
};

Deno.test("L1: a page whose values all use unknown keys ends done, rows_found 0, rows_dropped 3", async () => {
  const db = new FakeDb([1], manualRow({ doc_type: "owners_manual", pages: [1] }));
  const result = await runMaintenanceManualWorker(
    deps(db, async () => ({ raw: UNKNOWN_KEYS_ANSWER, reader: "deepseek" })),
  );

  // The page was read: it is done, not failed, and it wrote nothing.
  assertEquals(result.pagesRead, 1);
  assertEquals(result.pagesFailed, 0);
  assertEquals(db.specs[0].rows.length, 0);
  assertEquals(db.finished[0].status, "done");
  assertEquals(db.finished[0].rows, 0);
  // The three values the reader threw away are counted on the page job, never lost.
  assertEquals(db.finished[0].rowsDropped, 3);
});
