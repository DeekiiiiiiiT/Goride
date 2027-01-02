/**
 * GET /maintenance-manuals/library — the vehicle sections (BU-ENG-40), and the book that no car carries (BU-ENG-43).
 *
 * The Toyota rows below are the live ones read on 1 Dec 2026 (4 HiAce Commuter books, 6 "HiAce Commuter / Regius Ace"
 * books, 8 Regius Ace books, 12 HiAce books) plus the cars the paste adds, so the page's sections are the real shapes:
 * the bus books under Hiace Bus, the van books under their own van sections, and never a book in another vehicle's.
 *
 * deno test --no-config --node-modules-dir=none --no-lock supabase/functions/_fleet-server/maintenance_manual_library_sections.test.ts
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { registerMaintenanceManualRoutes } from "./maintenance_manual_routes.ts";

const OWNER = "11111111-1111-4111-8111-111111111111";

// The families the books are saved on (live ids) and the three the paste adds for the bus codes.
const KDH201V = "cafe1d8a-9590-40a1-8acd-ea3defeb6f10";
const GDH201V = "a1146cdd-ef8f-41b9-ab64-2abd6652d778";
const TRH200V = "91079ea9-c246-4859-b1a1-c1c49772604a";
const TRH223B = "8c4f1558-7880-4abb-9f79-e3d2738aba9c";
const TRH228B = "f0000000-0000-4000-8000-000000000001";
const KDH223B = "f0000000-0000-4000-8000-000000000002";
const GDH223B = "f0000000-0000-4000-8000-000000000003";

type Car = Record<string, unknown>;
const car = (id: string, platform_id: string, model: string, chassis: string, body: string, engine: string, drive: string, market: string | null = "JP"): Car => ({
  id,
  platform_id,
  make: "Toyota",
  model,
  chassis_code: chassis,
  full_model_code: null,
  engine_code: engine,
  engine_type: null,
  body_type: body,
  drivetrain: drive,
  transmission: null,
  catalog_trim: null,
  market,
  fuel_type: engine.includes("KD") || engine.includes("GD") ? "Diesel" : "Petrol",
  fuel_category: engine.includes("KD") || engine.includes("GD") ? "Diesel" : "Gas",
  powertrain: "ice",
  production_start_year: 2004,
  production_start_month: null,
  production_end_year: null,
  production_end_month: null,
});

const CARS: Car[] = [
  car("aa000001-0000-4000-8000-000000000001", KDH201V, "Hiace", "KDH201V", "Van", "1KD-FTV", "2WD"),
  car("aa000002-0000-4000-8000-000000000002", TRH200V, "Hiace", "TRH200V", "Van", "1TR-FE", "2WD"),
  car("aa000003-0000-4000-8000-000000000003", GDH201V, "Hiace", "GDH201V", "Van", "1GD-FTV", "2WD"),
  car("aa000004-0000-4000-8000-000000000004", TRH223B, "Hiace", "TRH223B", "Bus", "2TR-FE", "2WD", "JP"),
  car("aa000005-0000-4000-8000-000000000005", TRH228B, "Hiace", "TRH228B", "Bus", "2TR-FE", "4WD"),
  car("aa000006-0000-4000-8000-000000000006", KDH223B, "Hiace", "KDH223B", "Bus", "1KD-FTV", "2WD"),
  car("aa000007-0000-4000-8000-000000000007", GDH223B, "Hiace", "GDH223B", "Bus", "1GD-FTV", "2WD"),
  car("aa000008-0000-4000-8000-000000000008", KDH201V, "Regiusace", "KDH201V", "Van", "1KD-FTV", "2WD"),
  car("aa000009-0000-4000-8000-000000000009", TRH200V, "Regiusace", "TRH200V", "Van", "1TR-FE", "2WD"),
  car("aa000010-0000-4000-8000-000000000010", GDH201V, "Regiusace", "GDH201V", "Van", "1GD-FTV", "2WD"),
];

const PLATFORMS = [
  { id: KDH201V, parent_id: null },
  { id: GDH201V, parent_id: null },
  { id: TRH200V, parent_id: null },
  { id: TRH223B, parent_id: null },
  { id: TRH228B, parent_id: null },
  { id: KDH223B, parent_id: null },
  { id: GDH223B, parent_id: null },
];

/** One book row, as the route reads it. */
function book(args: {
  id: string;
  platform_id: string;
  model: string;
  title: string;
  year: number;
  models?: string[] | null;
  model_codes?: string[] | null;
  engine_codes: string[];
  extra?: string[];
}): Record<string, unknown> {
  return {
    id: args.id,
    platform_id: args.platform_id,
    extra_platform_ids: args.extra ?? [],
    make: "Toyota",
    model: args.model,
    models: args.models ?? null,
    engine_codes: args.engine_codes,
    model_codes: args.model_codes ?? null,
    powertrain: null,
    market: "JP",
    title: args.title,
    status: "waiting_check",
    doc_type: "owners_manual",
    file_sha256: args.id.replace(/-/g, "").padEnd(64, "0").slice(0, 64),
    year_from: args.year,
    year_to: null,
    month_from: 1,
    month_to: null,
    uploaded_at: "2026-11-30T00:00:00Z",
    created_at: "2026-11-30T00:00:00Z",
  };
}

const VAN_OLD = ["TRH200V", "TRH200K", "TRH211K", "TRH221K", "TRH216K", "TRH226K", "KDH201V"];
const VAN_NEW = ["TRH200V", "TRH200K", "TRH211K", "TRH221K", "TRH216K", "TRH226K", "GDH201V"];

/** The 30 Toyota books, exactly as the paste leaves them (models and 型式 codes from their own tables). */
function books(afterPaste: boolean): Array<Record<string, unknown>> {
  const busModels = (models: string[] | null) => (afterPaste ? models : null);
  const busCodes = (codes: string[]) => (afterPaste ? codes : null);
  const vanCodes = (codes: string[]) => (afterPaste ? codes : null);
  const out: Array<Record<string, unknown>> = [];
  // The 12 HiAce van books: 6 on KDH201V (2010–2016), 6 on GDH201V (2017–2024).
  [2010, 2011, 2012, 2013, 2014, 2016].forEach((y, i) =>
    out.push(book({
      id: `b00000${String(i + 1).padStart(2, "0")}-0000-4000-8000-000000000001`,
      platform_id: KDH201V,
      model: "Hiace",
      title: `Toyota HiAce ${y} owner's manual`,
      year: y,
      model_codes: vanCodes(VAN_OLD),
      engine_codes: ["1KD-FTV", "1TR-FE", "2TR-FE"],
      extra: [TRH200V],
    })),
  );
  [2017, 2019, 2020, 2021, 2022, 2024].forEach((y, i) =>
    out.push(book({
      id: `b00000${String(i + 7).padStart(2, "0")}-0000-4000-8000-000000000002`,
      platform_id: GDH201V,
      model: "Hiace",
      title: `Toyota HiAce ${y} owner's manual`,
      year: y,
      model_codes: vanCodes(VAN_NEW),
      engine_codes: ["1GD-FTV", "1TR-FE", "2TR-FE"],
      extra: [TRH200V],
    })),
  );
  // The 8 Regius Ace van books.
  [2010, 2011, 2012, 2013, 2014, 2016].forEach((y, i) =>
    out.push(book({
      id: `b00000${String(i + 13).padStart(2, "0")}-0000-4000-8000-000000000003`,
      platform_id: KDH201V,
      model: "Regiusace",
      title: `Toyota Regius Ace ${y} owner's manual`,
      year: y,
      model_codes: vanCodes(VAN_OLD),
      engine_codes: ["1TR-FE", "2TR-FE", "1KD-FTV"],
      extra: [TRH200V],
    })),
  );
  [2017, 2019].forEach((y, i) =>
    out.push(book({
      id: `b00000${String(i + 19).padStart(2, "0")}-0000-4000-8000-000000000004`,
      platform_id: GDH201V,
      model: "Regiusace",
      title: `Toyota Regius Ace ${y} owner's manual`,
      year: y,
      model_codes: vanCodes(VAN_NEW),
      engine_codes: ["1TR-FE", "2TR-FE", "1GD-FTV"],
      extra: [TRH200V],
    })),
  );
  // The 6 "HiAce Commuter / Regius Ace" books: one book, both badges, the bus table.
  const combined = [2010, 2012, 2013, 2014, 2016, 2017];
  combined.forEach((y, i) =>
    out.push(book({
      id: `b00000${String(i + 21).padStart(2, "0")}-0000-4000-8000-000000000005`,
      platform_id: TRH223B,
      model: "Regiusace",
      title: `Toyota HiAce Commuter / Regius Ace ${y} owner's manual`,
      year: y,
      models: busModels(["Hiace", "Regiusace"]),
      model_codes: busCodes(y >= 2017 ? ["TRH223B", "TRH228B", "GDH223B"] : ["TRH223B", "TRH228B", "KDH223B"]),
      engine_codes: y >= 2017 ? ["2TR-FE", "1GD-FTV"] : ["2TR-FE", "1KD-FTV"],
    })),
  );
  // The 4 HiAce Commuter books.
  [2020, 2021, 2022, 2024].forEach((y, i) =>
    out.push(book({
      id: `b00000${String(i + 27).padStart(2, "0")}-0000-4000-8000-000000000006`,
      platform_id: TRH223B,
      model: "HiAce Commuter",
      title: `Toyota HiAce Commuter ${y} owner's manual`,
      year: y,
      models: busModels(["Hiace"]),
      model_codes: busCodes(["TRH223B", "TRH228B", "GDH223B"]),
      engine_codes: ["2TR-FE", "1GD-FTV"],
    })),
  );
  return out;
}

type Table = Record<string, unknown[]>;
function fakeDb(tables: Table) {
  const from = (table: string) => {
    const rows = tables[table] ?? [];
    const result = () => Promise.resolve({ data: rows, error: null });
    const chain: Record<string, unknown> = {
      select: () => chain,
      order: () => chain,
      limit: () => chain,
      range: () => chain,
      gte: () => chain,
      lte: () => chain,
      in: () => chain,
      eq: () => chain,
      then: (resolve: (v: unknown) => unknown) => result().then(resolve),
    };
    return chain;
  };
  return { from, rpc: () => Promise.resolve({ data: [], error: null }) } as unknown as SupabaseClient;
}

type Handler = (c: Context) => Promise<Response>;
function routes(client: SupabaseClient) {
  const map = new Map<string, Handler>();
  const add = (method: string) => (path: string, ...handlers: unknown[]) =>
    map.set(`${method} ${path}`, handlers[handlers.length - 1] as Handler);
  registerMaintenanceManualRoutes({ get: add("GET"), post: add("POST"), patch: add("PATCH") }, client);
  return map;
}

function ctx(make = "Toyota"): Context {
  return {
    get: (key: string) =>
      key === "rbacUser" ? { userId: OWNER, resolvedRole: "platform_support", rawRole: "platform_support", organizationId: "org-1" } : undefined,
    json: (b: unknown, status?: number) => new Response(JSON.stringify(b), { status: status ?? 200 }),
    req: {
      header: () => `Bearer x.${btoa(JSON.stringify({ aal: "aal2" }))}.y`,
      query: (name: string) => (name === "make" ? make : ""),
      param: () => "",
    },
  } as unknown as Context;
}

type Section = { key: string; make: string; model: string; body: string | null; versions: number; documents: Array<{ key: string; ids: string[]; title: string }> };

async function library(booksRows: Array<Record<string, unknown>>): Promise<Section[]> {
  const db = fakeDb({
    vehicle_catalog: CARS,
    vehicle_platform: PLATFORMS,
    maintenance_manual: booksRows,
    maintenance_manual_car_match: [],
  });
  const handler = routes(db).get("GET /maintenance-manuals/library");
  assert(handler, "the library route is registered");
  const res = await handler(ctx());
  assertEquals(res.status, 200);
  const body = (await res.json()) as { models: Section[] };
  return body.models.filter((s) => s.documents.length);
}

const label = (s: Section) => [s.make, s.model, s.body].filter(Boolean).join(" ");

Deno.test("after the paste: Hiace Van 12 books, Hiace Bus 10, Regiusace Van 8 — and no book in two sections", async () => {
  const sections = await library(books(true));
  const byLabel = new Map(sections.map((s) => [label(s), s]));
  assertEquals(byLabel.get("Toyota Hiace Van")?.documents.length, 12);
  assertEquals(byLabel.get("Toyota Hiace Bus")?.documents.length, 10);
  assertEquals(byLabel.get("Toyota Regiusace Van")?.documents.length, 8);
  assertEquals(sections.length, 3);
  const keys = sections.flatMap((s) => s.documents.map((d) => d.key));
  assertEquals(keys.length, new Set(keys).size);
  // The commuter books (the HiAce Commuter 4 and the six "HiAce Commuter / Regius Ace" books) are the bus's, never a van's.
  assertEquals(byLabel.get("Toyota Hiace Bus")?.documents.filter((d) => /Commuter/.test(d.title)).length, 10);
  assertEquals(byLabel.get("Toyota Regiusace Van")?.documents.filter((d) => /Commuter/.test(d.title)).length, 0);
  // The bus section shows its cars: the four 型式 the books print.
  assertEquals(byLabel.get("Toyota Hiace Bus")?.versions, 4);
});

Deno.test("1,134 books being read at once: every book is listed, and the page jobs are counted by the database", async () => {
  const many = Array.from({ length: 1134 }, (_, i) => ({
    ...books(true)[0],
    id: `c000${String(i).padStart(4, "0")}-0000-4000-8000-000000000001`,
    file_sha256: String(i).padStart(64, "0"),
    status: "reading",
    created_at: "2027-01-02T00:00:00Z",
    uploaded_at: "2027-01-02T00:00:00Z",
  }));
  const asked: Array<{ name: string; ids: number }> = [];
  const tables: Table = { vehicle_catalog: CARS, vehicle_platform: PLATFORMS, maintenance_manual: many, maintenance_manual_car_match: [] };
  // As the live server: a read gives at most 1,000 rows, and a long list of ids in the address is refused.
  const from = (table: string) => {
    let rows = tables[table] ?? [];
    let error: { message: string } | null = null;
    const chain: Record<string, unknown> = {
      range: (a: number, b: number) => ((rows = rows.slice(a, b + 1)), chain),
      in: (_column: string, ids: unknown[]) => ((error = ids.length > 300 ? { message: "Bad Request" } : null), chain),
      then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: error ? null : rows.slice(0, 1000), error }).then(resolve),
    };
    for (const name of ["select", "order", "limit", "gte", "lte", "eq"]) chain[name] = () => chain;
    return chain;
  };
  const rpc = (name: string, args?: { p_manual_ids?: string[] }) => {
    asked.push({ name, ids: args?.p_manual_ids?.length ?? 0 });
    return Promise.resolve({ data: name === "maintenance_manual_page_counts" ? Object.fromEntries(args!.p_manual_ids!.map((id) => [id, 8])) : [], error: null });
  };
  const res = await routes({ from, rpc } as unknown as SupabaseClient).get("GET /maintenance-manuals/library")!(ctx());
  assertEquals(res.status, 200);
  const body = (await res.json()) as { models: Array<{ documents: Array<{ page_jobs: number; stuck: boolean }> }> };
  const documents = body.models.flatMap((m) => m.documents);
  assertEquals(documents.length, 1134);
  assertEquals(documents.filter((d) => d.stuck || d.page_jobs < 8).length, 0, "none is called unfinished");
  assertEquals(asked.filter((a) => a.name === "maintenance_manual_page_counts"), [{ name: "maintenance_manual_page_counts", ids: 1134 }]);
});

Deno.test("before the books are linked: the HiAce Commuter books are their own section, not Regiusace", async () => {
  const sections = await library(books(false));
  const own = sections.find((s) => label(s) === "Toyota HiAce Commuter");
  assert(own, "the commuter books have their own section");
  assertEquals(own?.documents.length, 4);
  assertEquals(own?.versions, 0);
  // Never another vehicle's section: not the Regiusace vans, and not the bus.
  const regius = sections.find((s) => label(s) === "Toyota Regiusace Van");
  assertEquals(regius?.documents.some((d) => /^Toyota HiAce Commuter 20/.test(d.title)), false);
  const bus = sections.find((s) => label(s) === "Toyota Hiace Bus");
  assertEquals(bus?.documents.some((d) => /^Toyota HiAce Commuter 20/.test(d.title)), false);
  // One book, one row: the own section's documents are the four commuter PDFs, once each.
  const keys = own?.documents.map((d) => d.key) ?? [];
  assertEquals(keys.length, new Set(keys).size);
});
