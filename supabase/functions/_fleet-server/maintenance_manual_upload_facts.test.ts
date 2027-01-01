/**
 * R9-2 — the book's own facts reach the server (docs/manuals-self-running-audit.md, §4 "R9-2").
 *
 * Two things are proved here:
 * 1. `upload-url` saves the record `{ v: 1, facts, identify_answer }` in the existing `maintenance_manual.identified`
 *    column (never written before, no new column, no migration), and writes the columns placement reads — `powertrain`,
 *    `model_codes`, `page_engine_cc` — FROM the facts.
 * 2. The identify helpers read the matcher's clues and the upload's columns from the facts, and a client that sends no
 *    facts (an older Dominion) is read exactly as before.
 *
 * deno test --no-config --node-modules-dir=none --no-lock supabase/functions/_fleet-server/maintenance_manual_upload_facts.test.ts
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  cluesFromBookFacts,
  columnsFromBookFacts,
  identifiedRecord,
} from "./maintenance_manual_identify.ts";
import { registerMaintenanceManualRoutes } from "./maintenance_manual_routes.ts";
import { setManualStorageEnabledForTests } from "./maintenance_manual_storage.ts";

const OWNER = "11111111-1111-4111-8111-111111111111";
const PLATFORM = "33333333-3333-4333-8333-333333333333";
const SHA = "e".repeat(64);

type Query = {
  table: string;
  columns: string;
  eq?: [string, unknown];
  in?: [string, unknown[]];
  ilike?: Array<[string, unknown]>;
  inserted?: Record<string, unknown>;
};

/** The tables upload-url touches: the platform, its cars, and the earlier book (the unique index still refuses a 2nd row). */
function fakeDb(opts: { platform: Record<string, unknown>; cars: Array<Record<string, unknown>> }) {
  const queries: Query[] = [];

  function answer(q: Query): { data: unknown; error: unknown } {
    if (q.inserted) {
      return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } };
    }
    if (q.table === "vehicle_platform" && q.eq?.[0] === "id") return { data: opts.platform, error: null };
    if (q.table === "vehicle_platform") return { data: [], error: null };
    if (q.table === "vehicle_catalog") return { data: opts.cars, error: null };
    if (q.table === "maintenance_manual") {
      return { data: { id: "44444444-4444-4444-8444-444444444444", title: "book", status: "checked", uploaded_at: null }, error: null };
    }
    return { data: null, error: null };
  }

  const client = {
    from(table: string) {
      const q: Query = { table, columns: "" };
      let registered = false;
      const remember = () => {
        if (registered) return;
        registered = true;
        queries.push(q);
      };
      const api = {
        select(columns: string) {
          if (!q.inserted) q.columns = columns;
          remember();
          return api;
        },
        insert(row: Record<string, unknown>) {
          q.inserted = row;
          remember();
          return api;
        },
        eq(column: string, value: unknown) {
          q.eq = [column, value];
          return api;
        },
        ilike(column: string, value: unknown) {
          q.ilike = [...(q.ilike ?? []), [column, value]];
          return api;
        },
        in(column: string, values: unknown[]) {
          q.in = [column, values];
          return api;
        },
        limit() {
          return api;
        },
        is() {
          return api;
        },
        or() {
          return api;
        },
        order() {
          return api;
        },
        range() {
          return api;
        },
        maybeSingle() {
          return Promise.resolve(answer(q));
        },
        single() {
          return Promise.resolve(answer(q));
        },
        then(resolve: (value: unknown) => unknown) {
          return Promise.resolve(answer(q)).then(resolve);
        },
      };
      return api;
    },
  };

  return { client: client as unknown as SupabaseClient, queries };
}

type Handler = (c: Context) => Promise<Response>;

function routes(client: SupabaseClient) {
  const map = new Map<string, Handler>();
  const add = (method: string) => (path: string, ...handlers: unknown[]) =>
    map.set(`${method} ${path}`, handlers[handlers.length - 1] as Handler);
  registerMaintenanceManualRoutes({ get: add("GET"), post: add("POST"), patch: add("PATCH") }, client);
  return map;
}

function ctx(role: string, body: unknown): Context {
  return {
    get: (key: string) =>
      key === "rbacUser" ? { userId: OWNER, resolvedRole: role, rawRole: role, organizationId: "org-1" } : undefined,
    json: (b: unknown, status?: number) => new Response(JSON.stringify(b), { status: status ?? 200 }),
    req: {
      header: () => `Bearer x.${btoa(JSON.stringify({ aal: "aal2" }))}.y`,
      json: () => Promise.resolve(body),
      query: () => "",
      param: () => "",
    },
  } as unknown as Context;
}

const UPLOAD_URL = "POST /maintenance-manuals/upload-url";

const BODY = {
  platform_id: PLATFORM,
  make: "Toyota",
  model: "C-HR",
  market: "JP",
  title: "Toyota C-HR 2020 owner's manual",
  file_sha256: SHA,
  page_count: 484,
  pages: [1, 2, 3, 400, 401, 402],
  file_bytes: 12_000_000,
  doc_type: "owners_manual",
  year_from: 2020,
  country: "Japan",
};

/** One catalogue row as `loadVersions` and `modelEngines` read it. */
const CAR = {
  id: "car-8nr",
  make: "Toyota",
  model: "C-HR",
  platform_id: PLATFORM,
  chassis_code: "NGX10",
  engine_code: "8NR-FTS",
  engine_type: "Turbo",
  engine_displacement_l: 1.2,
  fuel_type: "Petrol",
  market: "JP",
  production_start_year: 2019,
  production_start_month: 10,
  production_end_year: 2023,
  production_end_month: 9,
  drivetrain: "2WD",
  catalog_trim: null,
  transmission: "CVT",
  full_model_code: null,
};

/** A book's facts exactly as `readBookFacts` writes them (every fact is `{ value, pdf_page, rule, sure }`). */
const FACTS = {
  make: { value: "Toyota", pdf_page: 1, rule: "maker-word", sure: true },
  model: { value: { name: "C-HR", badge: null }, pdf_page: 467, rule: "toyota-katashiki-name", sure: true },
  model_codes: { value: ["NGX10", "NGX50"], pdf_page: 467, rule: "toyota-katashiki-table", sure: true },
  engine_codes: { value: ["8NR-FTS"], pdf_page: 467, rule: "printed-engine-codes", sure: true },
  engine_cc: { value: [1196], pdf_page: 467, rule: "engine-displacement", sure: true },
  engine_sizes: { value: {}, pdf_page: null, rule: "engine-size-by-family", sure: true },
  grades: { value: [], pdf_page: null, rule: "honda-grade-header", sure: true },
  page_engine_cc: { value: { 280: 1317, 284: 1496 }, pdf_page: 280, rule: "honda-grade-header", sure: true },
  powertrain: {
    value: {
      kind: "hev",
      fuel_type: "Hybrid(petrol)",
      fuel_category: "Hybrid",
      engine_type: "Hybrid",
      evidence: "ハイブリッドシステム",
      proved: true,
    },
    pdf_page: 3,
    rule: "powertrain-proof",
    sure: true,
  },
  powertrain_clue: { value: "hev", pdf_page: 3, rule: "powertrain-clue", sure: true },
  proves_both_fuels: { value: false, pdf_page: null, rule: "petrol-car-parts", sure: true },
  petrol_engines: { value: [], pdf_page: null, rule: "petrol-car-parts", sure: true },
  fuel: { value: { fuel_type: "Petrol", fuel_category: "Gas", engine_type: "" }, pdf_page: 462, rule: "fuel-table", sure: true },
  edition: { value: { year: 2020, month: 6 }, pdf_page: 484, rule: "edition-first-printing", sure: true },
  file_made: { value: "2014-05", pdf_page: null, rule: "file-made", sure: true },
  specs_pages: { value: [462, 467], pdf_page: 462, rule: "specification-pages", sure: true },
  navigation: { value: false, pdf_page: null, rule: "navigation-book", sure: true },
  covers_every_engine: { value: false, pdf_page: null, rule: "covers-every-engine", sure: true },
  country: { value: "Japan", pdf_page: 484, rule: "country-language", sure: true },
  language: { value: "ja", pdf_page: null, rule: "country-language", sure: true },
  missing: [],
};

const ANSWER = { make: "Toyota", model: "C-HR", doc_type: "owners_manual", page_offset: 0, families: [] };

/** A quiet (Honda) book: no 型式 table, no engine code, and the petrol / hybrid clue it was matched by (R8-05h). */
const QUIET_FACTS = {
  ...FACTS,
  make: { value: "Honda", pdf_page: 1, rule: "maker-word", sure: true },
  model: { value: { name: "Fit", badge: null }, pdf_page: 241, rule: "honda-shiyou-page", sure: true },
  model_codes: { value: [], pdf_page: null, rule: "toyota-katashiki-table", sure: true },
  engine_codes: { value: [], pdf_page: null, rule: "printed-engine-codes", sure: true },
  powertrain: {
    value: { kind: "ice", fuel_type: "Petrol", fuel_category: "Gas", engine_type: "", evidence: "", proved: false },
    pdf_page: 241,
    rule: "powertrain-clue",
    sure: false,
  },
  powertrain_clue: { value: "ice", pdf_page: 241, rule: "powertrain-clue", sure: false },
  page_engine_cc: { value: {}, pdf_page: null, rule: "honda-grade-header", sure: true },
};

/** The row the last upload-url call tried to insert (the fake database refuses the duplicate after that). */
function insertedRow(queries: Query[]): Record<string, unknown> | undefined {
  return queries.filter((q) => q.inserted).pop()?.inserted;
}

Deno.test("R9-2: a book with facts is saved with `identified` = { v: 1, facts, identify_answer }", async () => {
  const { client, queries } = fakeDb({ platform: { id: PLATFORM, code: "NGX10", maker: "Toyota", label: "C-HR" }, cars: [CAR] });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    await upload(ctx("platform_support", { ...BODY, book_facts: FACTS, identify_answer: ANSWER, engine_codes: ["8NR-FTS"] }));
    const row = insertedRow(queries);
    assert(row, "the row was built");
    assertEquals(row.identified, { v: 1, facts: FACTS, identify_answer: ANSWER });
  } finally {
    setManualStorageEnabledForTests(null);
  }
});

Deno.test("R9-2: the columns placement reads are written FROM the facts", async () => {
  const { client, queries } = fakeDb({ platform: { id: PLATFORM, code: "NGX10", maker: "Toyota", label: "C-HR" }, cars: [CAR] });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    // The body's own copies disagree on purpose: the facts are the record that wins.
    await upload(ctx("platform_support", {
      ...BODY,
      book_facts: FACTS,
      engine_codes: ["8NR-FTS"],
      powertrain: "phev",
      page_engine_cc: { 1: 999 },
      model_codes: ["ZZZ999"],
    }));
    const row = insertedRow(queries);
    assert(row, "the row was built");
    assertEquals(row.powertrain, "hev", "the proved powertrain from the facts");
    assertEquals(row.page_engine_cc, { 280: 1317, 284: 1496 }, "the facts' page → engine map");
    assertEquals(row.model_codes, ["NGX10", "NGX50"], "the facts' 型式 codes");
    // The engine codes stay the owner's / reader's settled answer (it already includes the facts' printed codes).
    assertEquals(row.engine_codes, ["8NR-FTS"]);
    // The years are written as today, from the run the identify answer settled.
    assertEquals(row.year_from, 2020);
  } finally {
    setManualStorageEnabledForTests(null);
  }
});

Deno.test("R9-2: a quiet (Honda) book saves the clue from its facts, and a book that prints codes saves none", async () => {
  const { client, queries } = fakeDb({ platform: { id: PLATFORM, code: "NGX10", maker: "Toyota", label: "C-HR" }, cars: [CAR] });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    await upload(ctx("platform_support", { ...BODY, book_facts: QUIET_FACTS, engine_codes: ["8NR-FTS"] }));
    assertEquals(insertedRow(queries)?.powertrain, "ice");
    // A book whose facts print a 型式 code keeps the proof alone, even when its clue says something else.
    await upload(ctx("platform_support", {
      ...BODY,
      book_facts: {
        ...FACTS,
        powertrain: { value: null, pdf_page: null, rule: "powertrain-proof", sure: false },
        powertrain_clue: { value: "ice", pdf_page: 3, rule: "powertrain-clue", sure: false },
      },
      engine_codes: ["8NR-FTS"],
    }));
    assertEquals(insertedRow(queries)?.powertrain, null);
  } finally {
    setManualStorageEnabledForTests(null);
  }
});

Deno.test("R9-2: an older client that sends no facts writes nothing to identified and its columns as before", async () => {
  const { client, queries } = fakeDb({ platform: { id: PLATFORM, code: "NGX10", maker: "Toyota", label: "C-HR" }, cars: [CAR] });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    await upload(ctx("platform_support", {
      ...BODY,
      engine_codes: ["8NR-FTS"],
      powertrain: "phev",
      model_codes: ["ngx10"],
      page_engine_cc: { 280: 1317 },
    }));
    const row = insertedRow(queries);
    assert(row, "the row was built");
    assertEquals("identified" in row, false, "the column is not touched without facts");
    assertEquals(row.powertrain, "phev");
    assertEquals(row.model_codes, ["NGX10"]);
    assertEquals(row.page_engine_cc, { 280: 1317 });
  } finally {
    setManualStorageEnabledForTests(null);
  }
});

Deno.test("R9-2: facts that are not an object are ignored, never a crash and never a record", async () => {
  const { client, queries } = fakeDb({ platform: { id: PLATFORM, code: "NGX10", maker: "Toyota", label: "C-HR" }, cars: [CAR] });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    await upload(ctx("platform_support", { ...BODY, book_facts: "not facts", engine_codes: ["8NR-FTS"] }));
    const row = insertedRow(queries);
    assert(row, "the row was built");
    assertEquals("identified" in row, false);
    assertEquals(row.powertrain, null);
  } finally {
    setManualStorageEnabledForTests(null);
  }
});

Deno.test("R9-2: the identify clues come from the facts (file date, sizes, kind), in the matcher's own words", () => {
  const clues = cluesFromBookFacts(FACTS);
  assert(clues);
  assertEquals(clues.fileMade, { year: 2014, month: 5 });
  assertEquals(clues.engineCc, [1196]);
  assertEquals(clues.powertrain, "hev");
  // No facts at all: null, so the route falls back to the body's own numbers.
  assertEquals(cluesFromBookFacts(undefined), null);
  assertEquals(cluesFromBookFacts({}), { fileMade: null, engineCc: [], powertrain: null, fuel: null });
  // A quiet book still gives its clue, and its facts carry it as the powertrain value too (proved: false).
  assertEquals(cluesFromBookFacts(QUIET_FACTS)?.powertrain, "ice");
});

Deno.test("R9-2: the upload columns read from the facts, and a client with no facts gives null", () => {
  const columns = columnsFromBookFacts(FACTS, 484);
  assert(columns);
  assertEquals(columns.powertrain, "hev");
  assertEquals(columns.modelCodes, ["NGX10", "NGX50"]);
  assertEquals(columns.engineCodes, ["8NR-FTS"]);
  assertEquals(columns.pageEngineCc, { 280: 1317, 284: 1496 });
  assertEquals(columnsFromBookFacts(undefined, 484), null);
  // The page map is validated the way the route always validated it: a page the PDF does not have is dropped.
  const short = columnsFromBookFacts(FACTS, 200);
  assertEquals(short?.pageEngineCc, null);
});

Deno.test("the oil monitor answer is saved with its page, and anything else is unknown", () => {
  const read = (value: unknown, pdf_page: unknown, pages = 484) =>
    columnsFromBookFacts({ ...FACTS, oil_monitor: { value, pdf_page, rule: "oil-monitor-chapter", sure: true } }, pages)?.oilMonitor;
  assertEquals(read("every_car", 400), { value: "every_car", page: 400 });
  assertEquals(read("some_cars", 301), { value: "some_cars", page: 301 });
  assertEquals(read("none", null), { value: "none", page: null });
  // No page of this file proves it, or words Roam does not know: unknown.
  assertEquals(read("every_car", 900), { value: null, page: null });
  assertEquals(read("every_car", null), { value: null, page: null });
  assertEquals(read("yes", 4), { value: null, page: null });
  // An older Dominion sends no such fact.
  assertEquals(columnsFromBookFacts(FACTS, 484)?.oilMonitor, { value: null, page: null });
});

Deno.test("R9-2: identifiedRecord is the versioned record, and null without facts", () => {
  assertEquals(identifiedRecord(FACTS, ANSWER), { v: 1, facts: FACTS, identify_answer: ANSWER });
  assertEquals(identifiedRecord(FACTS, "not an answer"), { v: 1, facts: FACTS, identify_answer: null });
  assertEquals(identifiedRecord(undefined, ANSWER), null);
  assertEquals(identifiedRecord(null, null), null);
  // It is plain JSON: the jsonb column takes it and gives it back unchanged.
  const record = identifiedRecord(FACTS, ANSWER) as Record<string, unknown>;
  assertEquals(JSON.parse(JSON.stringify(record)), record);
});
