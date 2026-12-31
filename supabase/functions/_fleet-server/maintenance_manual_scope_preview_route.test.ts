/**
 * POST /maintenance-manuals/scope-preview — R9-3's route (docs/manuals-self-running-audit.md).
 *
 * The preview is the upload done on a row that is never written: it reads the catalogue through `placeCarsOf`, judges
 * every car with `gateCovers`, and answers the cars per page group with every blocker in plain words. This test holds
 * the two promises a preview must keep: a petrol book's hybrid family is not sent, and nothing is written.
 *
 * deno test --no-config --node-modules-dir=none --no-lock supabase/functions/_fleet-server/maintenance_manual_scope_preview_route.test.ts
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { registerMaintenanceManualRoutes } from "./maintenance_manual_routes.ts";

const OWNER = "11111111-1111-4111-8111-111111111111";
const FIT_GE = "22222222-2222-4222-8222-222222222222";
const FIT_IMA = "33333333-3333-4333-8333-333333333333";

type CarRow = Record<string, unknown>;

/** The petrol GE Fit and the IMA hybrid the answer wrongly added — the S8-01 case, in catalogue rows. */
function fitCars(): CarRow[] {
  return [
    {
      id: "car-ge-petrol",
      platform_id: FIT_GE,
      make: "Honda",
      model: "Fit",
      chassis_code: "DBA-GE6",
      production_start_year: 2010,
      production_end_year: 2013,
      production_start_month: 9,
      production_end_month: 8,
      drivetrain: "2WD",
      engine_type: "Petrol",
      engine_code: "L13A",
      engine_displacement_l: 1.3,
      engine_displacement_cc: 1339,
      transmission: "5MT/CVT",
      market: "JP",
      fuel_type: "Petrol",
      fuel_category: null,
      powertrain: "ice",
      body_type: "Hatchback",
      catalog_trim: null,
      full_model_code: "DBA-GE6",
      status: "active",
      merged_into_id: null,
    },
    {
      id: "car-ge-hybrid",
      platform_id: FIT_IMA,
      make: "Honda",
      model: "Fit",
      chassis_code: "DAA-GP1",
      production_start_year: 2010,
      production_end_year: 2013,
      production_start_month: 10,
      production_end_month: 8,
      drivetrain: "2WD",
      engine_type: "Hybrid",
      engine_code: "LDA",
      engine_displacement_l: 1.3,
      engine_displacement_cc: 1339,
      transmission: "CVT",
      market: "JP",
      fuel_type: "Hybrid(petrol)",
      fuel_category: null,
      powertrain: "hev",
      body_type: "Hatchback",
      catalog_trim: null,
      full_model_code: "DAA-GP1",
      status: "active",
      merged_into_id: null,
    },
  ];
}

/** A client whose every table answer is the rows it was given, with no write path at all. */
function fakeDb(rows: CarRow[]) {
  const calls: string[] = [];

  function answer(query: { table: string; filters: Array<[string, unknown, string]>; range?: [number, number]; limit?: number }) {
    let list = rows.filter((row) => {
      for (const [column, value, kind] of query.filters) {
        const own = row[column];
        if (kind === "in") {
          const wanted = Array.isArray(value) ? value : [value];
          if (!wanted.some((one) => String(one) === String(own))) return false;
          continue;
        }
        if (String(own ?? "").trim().toLowerCase() !== String(value ?? "").trim().toLowerCase()) return false;
      }
      return true;
    });
    if (query.range) list = list.slice(query.range[0], query.range[1] + 1);
    if (query.limit != null) list = list.slice(0, query.limit);
    if (query.table === "vehicle_platform") return { data: [], error: null };
    return { data: list, error: null };
  }

  const client = {
    from(table: string) {
      const query = { table, filters: [] as Array<[string, unknown, string]>, range: undefined as [number, number] | undefined, limit: undefined as number | undefined };
      const api: Record<string, unknown> = {};
      const chain = () => api;
      api.select = () => chain();
      api.eq = (column: string, value: unknown) => {
        query.filters.push([column, value, "eq"]);
        return chain();
      };
      api.in = (column: string, value: unknown[]) => {
        query.filters.push([column, value, "in"]);
        return chain();
      };
      api.ilike = (column: string, value: unknown) => {
        query.filters.push([column, value, "ilike"]);
        return chain();
      };
      api.order = () => chain();
      api.is = () => api;
      api.or = () => api;
      api.range = (from: number, to: number) => {
        query.range = [from, to];
        return chain();
      };
      api.limit = (n: number) => {
        query.limit = n;
        return chain();
      };
      api.maybeSingle = () => Promise.resolve({ data: (answer(query).data as CarRow[])[0] ?? null, error: null });
      api.single = api.maybeSingle;
      api.insert = () => {
        calls.push(`insert ${table}`);
        return chain();
      };
      api.update = () => {
        calls.push(`update ${table}`);
        return chain();
      };
      api.delete = () => {
        calls.push(`delete ${table}`);
        return chain();
      };
      api.then = (resolve: (value: unknown) => unknown) => Promise.resolve(answer(query)).then(resolve);
      return api as unknown as Record<string, unknown>;
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

type Handler = (c: Context) => Promise<Response>;

function routes(client: SupabaseClient) {
  const map = new Map<string, Handler>();
  const add = (method: string) => (path: string, ...handlers: unknown[]) =>
    map.set(`${method} ${path}`, handlers[handlers.length - 1] as Handler);
  registerMaintenanceManualRoutes({ get: add("GET"), post: add("POST"), patch: add("PATCH") }, client);
  return map;
}

function ctx(body: unknown): Context {
  return {
    get: (key: string) =>
      key === "rbacUser" ? { userId: OWNER, resolvedRole: "platform_support", rawRole: "platform_support", organizationId: "org-1" } : undefined,
    json: (b: unknown, status?: number) => new Response(JSON.stringify(b), { status: status ?? 200 }),
    req: {
      header: () => `Bearer x.${btoa(JSON.stringify({ aal: "aal2" }))}.y`,
      json: () => Promise.resolve(body),
      query: () => "",
      param: () => "",
    },
  } as unknown as Context;
}

/** The facts the browser read from the GE book: one specifications page names 13G and its 1,339 cc. */
function bookFacts() {
  return {
    make: { value: "Honda", pdf_page: 1, rule: "maker-word", sure: true },
    model: { value: { name: "Fit", badge: null }, pdf_page: 1, rule: "honda-shiyou-page", sure: true },
    model_codes: { value: ["DBA-GE6"], pdf_page: 240, rule: "printed-engine-codes", sure: true },
    engine_codes: { value: [], pdf_page: null, rule: "printed-engine-codes", sure: false },
    engine_cc: { value: [1339], pdf_page: 240, rule: "engine-displacement", sure: true },
    engine_sizes: { value: {}, pdf_page: null, rule: "engine-size-by-family", sure: false },
    grades: { value: [{ pdf_page: 240, grade: "13G", cc: 1339 }], pdf_page: 240, rule: "honda-grade-header", sure: true },
    page_engine_cc: { value: { "240": 1339 }, pdf_page: 240, rule: "honda-grade-header", sure: true },
    powertrain: { value: { kind: "ice", fuel_type: "Petrol", fuel_category: "", engine_type: "", evidence: "無鉛レギュラーガソリン", proved: true }, pdf_page: 250, rule: "powertrain-proof", sure: true },
    powertrain_clue: { value: "ice", pdf_page: 250, rule: "powertrain-clue", sure: true },
    proves_both_fuels: { value: false, pdf_page: null, rule: "petrol-car-parts", sure: false },
    petrol_engines: { value: [], pdf_page: null, rule: "petrol-car-parts", sure: false },
    fuel: { value: null, pdf_page: null, rule: "fuel-table", sure: false },
    edition: { value: null, pdf_page: null, rule: "edition-first-printing", sure: false },
    file_made: { value: "2011-09", pdf_page: null, rule: "file-made", sure: true },
    specs_pages: { value: [240], pdf_page: 240, rule: "specification-pages", sure: true },
    navigation: { value: false, pdf_page: null, rule: "navigation-book", sure: false },
    covers_every_engine: { value: false, pdf_page: null, rule: "covers-every-engine", sure: false },
    country: { value: "Japan", pdf_page: null, rule: "country-language", sure: true },
    language: { value: "ja", pdf_page: null, rule: "country-language", sure: true },
    missing: ["engine_codes"],
  };
}

const BODY = {
  platform_id: FIT_GE,
  extra_platform_ids: [FIT_IMA],
  make: "Honda",
  model: "Fit",
  market: "JP",
  title: "Honda Fit 2010 owner's manual",
  page_count: 300,
  pages: [240],
  page_offset: 2,
  doc_type: "owners_manual",
  year_from: 2010,
  month_from: 9,
  year_to: 2013,
  month_to: 8,
  file_bytes: 20_000_000,
  file_sha256: "a".repeat(64),
  powertrain: "ice",
  page_engine_cc: { "240": 1339 },
  book_facts: bookFacts(),
};

const PREVIEW = "POST /maintenance-manuals/scope-preview";

Deno.test("R9-3: the preview answers the cars this petrol book can fill and drops the hybrid family", async () => {
  const { client, calls } = fakeDb(fitCars());
  const preview = routes(client).get(PREVIEW);
  assert(preview);

  const res = await preview(ctx(BODY));
  assertEquals(res.status, 200);
  const body = (await res.json()) as Record<string, unknown>;

  assertEquals(body["platform_id"], FIT_GE);
  assertEquals(body["extra_platform_ids"], [], "the upload must not send the hybrid family");
  assertEquals((body["dropped_families"] as Array<Record<string, unknown>>).map((one) => one["platform_id"]), [FIT_IMA]);
  assert(String(body["line"]).startsWith("Cars this book can fill: GE6"), "the car and its 13G page are named");
  assertEquals((body["cars"] as Array<Record<string, unknown>>).map((one) => one["id"]), ["car-ge-petrol"]);
  assertEquals(body["engine_codes"], ["L13A"], "(b) the only coded car of the one size answers the engine");
  assertEquals(body["needs_you"], null);
  assertEquals(body["no_cars_reason"], null);
  assertEquals(calls, [], "a preview writes nothing");
});

Deno.test("R9-3: a book with no engine answer is never asked for an engine the preview can prove", async () => {
  // The family offers two engines (so `upload-url` would save `engine_codes` null), but the petrol book's own scope is
  // one size — 1,496 cc — with exactly one car that has a code. That code is the answer, and the upload sends it.
  const row = (over: CarRow): CarRow => ({
    platform_id: FIT_GE,
    make: "Honda",
    model: "Fit",
    production_start_year: 2013,
    production_end_year: 2020,
    production_start_month: 9,
    production_end_month: 1,
    drivetrain: "2WD",
    engine_type: "Petrol",
    engine_displacement_l: 1.5,
    transmission: "CVT",
    market: "JP",
    fuel_type: "Petrol",
    fuel_category: null,
    powertrain: "ice",
    status: "active",
    merged_into_id: null,
    ...over,
  });
  const { client } = fakeDb([
    row({ id: "car-gr", chassis_code: "5BA-GS4", engine_code: "L15Z", engine_displacement_cc: 1496 }),
    // Another engine in the same family: the book is a petrol one, so this hybrid car fails the gate — but the family
    // still offers two engines, which is why the upload would not answer the book's engine by itself.
    row({ id: "car-gr-hybrid", chassis_code: "6AA-GR6", engine_code: "LEB", engine_displacement_cc: 1496, engine_type: "Hybrid", fuel_type: "Hybrid(petrol)", powertrain: "hev", engine_displacement_l: 1.5 }),
  ]);
  const preview = routes(client).get(PREVIEW);
  assert(preview);
  const res = await preview(ctx({
    ...BODY,
    extra_platform_ids: [],
    year_from: 2020,
    month_from: 2,
    year_to: null,
    month_to: null,
    page_engine_cc: null,
  }));
  assertEquals(res.status, 200);
  const body = (await res.json()) as Record<string, unknown>;
  assertEquals(body["engine_codes"], ["L15Z"]);
  assertEquals(body["engine_note"], "Roam will use L15Z (the only 1,496 cc car).");
});

Deno.test("R9-3: a book whose car cannot be read answers no car, in plain words, and writes nothing", async () => {
  const { client, calls } = fakeDb([]);
  const preview = routes(client).get(PREVIEW);
  assert(preview);
  const res = await preview(ctx({ ...BODY, make: "Honda", model: "Fit", extra_platform_ids: [] }));
  assertEquals(res.status, 200);
  const body = (await res.json()) as Record<string, unknown>;
  assertEquals(body["cars"], []);
  assertEquals(body["line"], "Cars this book can fill: none");
  assert(body["no_cars_reason"], "says why nothing can be filled");
  assertEquals(calls, []);
});

Deno.test("R9-3: a body that names no family is refused before any read", async () => {
  const { client, calls } = fakeDb(fitCars());
  const preview = routes(client).get(PREVIEW);
  assert(preview);
  const res = await preview(ctx({ ...BODY, platform_id: "" }));
  assertEquals(res.status, 400);
  assertEquals(calls, []);
});

Deno.test("owner, 4 Dec: the preview refuses from the book's own facts, before reading any car", async () => {
  const { client, calls } = fakeDb(fitCars());
  const preview = routes(client).get(PREVIEW);
  assert(preview);
  const res = await preview(ctx({
    ...BODY,
    doc_type: "owners_manual",
    book_facts: {
      ...bookFacts(),
      not_a_manual: {
        value: { kind: "warranty", reason: "This looks like a warranty booklet with no figures, not a car maker's owner's manual." },
        pdf_page: null,
        rule: "not-a-manual",
        sure: true,
      },
    },
  }));
  assertEquals(res.status, 400);
  const body = (await res.json()) as { error?: string; code?: string };
  assertEquals(body.code, "NOT_A_MANUAL");
  assert(body.error?.includes("warranty booklet"), "the book's own plain reason is the answer");
  assertEquals(calls, [], "no car was read and nothing was written");
});

Deno.test("owner, 4 Dec: the preview refuses a navigation book from its own facts too (BU-ENG-23)", async () => {
  const { client, calls } = fakeDb(fitCars());
  const preview = routes(client).get(PREVIEW);
  assert(preview);
  const res = await preview(ctx({
    ...BODY,
    doc_type: "owners_manual",
    book_facts: { ...bookFacts(), navigation: { value: true, pdf_page: null, rule: "navigation-book", sure: true } },
  }));
  assertEquals(res.status, 400);
  const body = (await res.json()) as { code?: string };
  assertEquals(body.code, "NAVIGATION_MANUAL");
  assertEquals(calls, []);
});
