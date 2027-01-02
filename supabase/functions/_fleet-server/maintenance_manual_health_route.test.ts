/**
 * R9-4's two reads, against a fake database (docs/manuals-self-running-audit.md, "R9-4").
 *
 *   GET /maintenance-manuals/:id/health  — "N problems" for one book: the view's lines plus the unknown-word line.
 *   GET /maintenance-manuals             — the list's flag, from ONE aggregated query over the view, never a loop.
 *
 * The promises this test holds: the plain answer carries no internal code in its reason, a failing word table cannot
 * break the page, and neither read writes anything.
 *
 * Run from the repo top:
 *   deno test --no-config --node-modules-dir=none --no-lock -A supabase/functions/_fleet-server/maintenance_manual_health_route.test.ts
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { registerMaintenanceManualRoutes } from "./maintenance_manual_routes.ts";
import { UNKNOWN_WORD_REASON } from "./maintenance_manual_health.ts";

const OWNER = "11111111-1111-4111-8111-111111111111";
const FAMILY = "22222222-2222-4222-8222-222222222222";
const MANUAL = "33333333-3333-4333-8333-333333333333";
const CAR_OUT = "44444444-4444-4444-8444-444444444444";
const CAR_IN = "55555555-5555-4555-8555-555555555555";

type Row = Record<string, unknown>;

/** A client whose tables answer the rows it was given, and whose rpc answers are fixed per function name. */
function fakeDb(db: Record<string, Row[]>, rpcAnswers: Record<string, unknown>) {
  const writes: string[] = [];
  const rpcCalls: Array<{ name: string; args: Record<string, unknown> | undefined }> = [];

  const client = {
    from(table: string) {
      const filters: Array<{ column: string; value: unknown; kind: "eq" | "in" | "is" }> = [];
      let range: [number, number] | null = null;
      let limit: number | null = null;
      const rows = () => {
        let list = [...(db[table] ?? [])];
        for (const f of filters) {
          if (f.kind === "eq") list = list.filter((row) => String(row[f.column] ?? "") === String(f.value ?? ""));
          else if (f.kind === "in") {
            const wanted = (Array.isArray(f.value) ? f.value : []).map(String);
            list = list.filter((row) => wanted.includes(String(row[f.column] ?? "")));
          } else list = list.filter((row) => (row[f.column] ?? null) === f.value);
        }
        if (range) list = list.slice(range[0], range[1] + 1);
        if (limit != null) list = list.slice(0, limit);
        return list;
      };
      const api: Record<string, unknown> = {};
      const chain = () => api;
      api.select = () => chain();
      api.eq = (column: string, value: unknown) => {
        filters.push({ column, value, kind: "eq" });
        return chain();
      };
      api.in = (column: string, value: unknown[]) => {
        filters.push({ column, value, kind: "in" });
        return chain();
      };
      api.is = (column: string, value: unknown) => {
        filters.push({ column, value, kind: "is" });
        return chain();
      };
      for (const name of ["not", "or", "ilike", "gte", "lte", "lt", "neq"]) api[name] = () => chain();
      api.order = () => chain();
      api.range = (from: number, to: number) => {
        range = [from, to];
        return chain();
      };
      api.limit = (n: number) => {
        limit = n;
        return chain();
      };
      api.maybeSingle = () => Promise.resolve({ data: rows()[0] ?? null, error: null });
      api.single = api.maybeSingle;
      api.insert = () => {
        writes.push(`insert ${table}`);
        return chain();
      };
      api.update = () => {
        writes.push(`update ${table}`);
        return chain();
      };
      api.delete = () => {
        writes.push(`delete ${table}`);
        return chain();
      };
      api.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(resolve);
      return api as unknown as Record<string, unknown>;
    },
    rpc(name: string, args?: Record<string, unknown>) {
      rpcCalls.push({ name, args });
      // This one answers families, and the list is narrowed, ordered and paged like a table.
      if (name === "maintenance_manual_families") return client.from("vehicle_platform");
      const answer = rpcAnswers[name];
      const data = typeof answer === "function" ? (answer as (a: unknown) => unknown)(args) : answer ?? null;
      return Promise.resolve({ data, error: null });
    },
  };
  return { client: client as unknown as SupabaseClient, writes, rpcCalls };
}

type Handler = (c: Context) => Promise<Response>;

function routes(client: SupabaseClient) {
  const map = new Map<string, Handler>();
  const add = (method: string) => (path: string, ...handlers: unknown[]) =>
    map.set(`${method} ${path}`, handlers[handlers.length - 1] as Handler);
  registerMaintenanceManualRoutes({ get: add("GET"), post: add("POST"), patch: add("PATCH") }, client);
  return map;
}

function ctx(param: string, query = ""): Context {
  return {
    get: (key: string) =>
      key === "rbacUser"
        ? { userId: OWNER, resolvedRole: "platform_support", rawRole: "platform_support", organizationId: "org-1" }
        : undefined,
    json: (b: unknown, status?: number) => new Response(JSON.stringify(b), { status: status ?? 200 }),
    req: {
      header: () => `Bearer x.${btoa(JSON.stringify({ aal: "aal2" }))}.y`,
      json: () => Promise.resolve({}),
      query: (key?: string) => (key ? new URLSearchParams(query).get(key) ?? undefined : query),
      param: () => param,
    },
  } as unknown as Context;
}

/** The book's waiting values: one with a maker word no table knows, one with a car (so it is not waiting), one known. */
function specRows(): Row[] {
  return [
    {
      id: "r-1",
      manual_id: MANUAL,
      kind: "fluid",
      key: "engine_oil_capacity_l",
      applies_to: "e-POWER vehicles",
      value: { value: 3.4, unit: "L" },
      version_ids: [],
      status: "draft",
    },
    {
      id: "r-2",
      manual_id: MANUAL,
      kind: "fluid",
      key: "coolant_capacity_l",
      applies_to: "Hybrid",
      value: { value: 4.6, unit: "L" },
      version_ids: [CAR_OUT],
      status: "draft",
    },
    {
      id: "r-3",
      manual_id: MANUAL,
      kind: "fluid",
      key: "brake_fluid",
      applies_to: "2WD",
      value: { value: 1.0, unit: "L" },
      version_ids: [],
      status: "draft",
    },
    {
      // set aside by a newer edition: not waiting, so its unknown word is not a gap either
      id: "r-4",
      manual_id: MANUAL,
      kind: "fluid",
      key: "differential_oil_capacity_l",
      applies_to: "e-POWER",
      value: { value: 0.8, unit: "L" },
      version_ids: [],
      status: "draft",
      set_aside_kind: "newer_edition",
    },
  ];
}

Deno.test("R9-4: one book's health is the view's lines plus the unknown-word line, in plain words", async () => {
  const { client, writes, rpcCalls } = fakeDb(
    { maintenance_manual_spec_row: specRows() },
    {
      mm_book_health: [
        {
          manual_id: MANUAL,
          kind: "outside_run",
          reason: "Values on a car built outside the years this book's own cars were built (Sep 2013 – Jan 2020)",
          problem_count: 3,
          cars: ["Honda Fit · GR1 · Feb 2020 – Dec 2026"],
        },
      ],
    },
  );
  const health = routes(client).get("GET /maintenance-manuals/:id/health");
  assert(health);

  const res = await health(ctx(MANUAL));
  assertEquals(res.status, 200);
  const body = (await res.json()) as { count: number; problems: Array<Record<string, unknown>> };

  assertEquals(body.count, 4, "3 values on the wrong cars + 1 value with an unreadable word");
  assertEquals(body.problems.map((p) => p.kind), ["outside_run", "unknown_word"]);
  assertEquals(body.problems[0].cars, ["Honda Fit · GR1 · Feb 2020 – Dec 2026"]);
  // The unknown word is named, and the sentence is the owner's, never the table's name.
  assertEquals(body.problems[1].words, ["e-power"]);
  assertEquals(body.problems[1].reason, UNKNOWN_WORD_REASON);
  assert(!String(body.problems[1].reason).includes("PART_WORDS"), "no internal name on the screen");
  // The value that already has a car is not "waiting", so it is not counted by the word check; the value set aside by a
  // newer edition is not waiting either, so its word is not named.
  assertEquals(body.problems[1].count, 1);

  assertEquals(writes, [], "the health read writes nothing");
  assertEquals(rpcCalls.map((call) => call.name), ["mm_book_health"], "one question for one book");
  assertEquals(rpcCalls[0].args, { p_manual_id: MANUAL });
});

Deno.test("R9-4: a book with nothing wrong answers 0 problems for the screen to hide the card", async () => {
  const { client, writes } = fakeDb({ maintenance_manual_spec_row: [] }, { mm_book_health: [] });
  const health = routes(client).get("GET /maintenance-manuals/:id/health");
  assert(health);
  const res = await health(ctx(MANUAL));
  const body = (await res.json()) as Record<string, unknown>;
  assertEquals(res.status, 200);
  assertEquals(body, { count: 0, problems: [], waiting: [] });
  assertEquals(writes, []);
});

Deno.test("R9-4: a bad id is refused before any read", async () => {
  const { client, writes, rpcCalls } = fakeDb({}, {});
  const health = routes(client).get("GET /maintenance-manuals/:id/health");
  assert(health);
  const res = await health(ctx("not-a-manual"));
  assertEquals(res.status, 404);
  assertEquals(writes, []);
  assertEquals(rpcCalls, []);
});

Deno.test("R9-4: the Manuals list flags a book with problems from ONE query, not one per book", async () => {
  const manual = {
    id: MANUAL,
    platform_id: FAMILY,
    extra_platform_ids: [],
    make: "Toyota",
    model: "Roomy",
    models: null,
    market: "JP",
    title: "Toyota Roomy 2019 owner's manual",
    status: "checked",
    doc_type: "owners_manual",
    file_sha256: "a".repeat(64),
    page_from: 10,
    page_to: 20,
    page_count: 300,
    pages: [10, 11, 12],
    created_at: "2026-12-04T10:00:00Z",
    uploaded_at: "2026-12-04T10:00:00Z",
    engine_codes: [],
  };
  const { client, writes, rpcCalls } = fakeDb(
    {
      vehicle_platform: [{ id: FAMILY, code: "M900", maker: "Toyota", label: "Roomy", parent_id: null }],
      maintenance_manual: [manual],
      maintenance_manual_page_job: [],
      vehicle_catalog: [{ id: CAR_IN, platform_id: FAMILY, make: "Toyota", model: "Roomy", body_type: "Minivan" }],
    },
    { mm_book_health_problems: [{ manual_id: MANUAL, problems: 2 }] },
  );
  const list = routes(client).get("GET /maintenance-manuals");
  assert(list);

  const res = await list(ctx("", ""));
  assertEquals(res.status, 200);
  const body = (await res.json()) as { items: Array<{ manuals: Array<Record<string, unknown>> }> };
  const books = body.items.flatMap((item) => item.manuals);
  assertEquals(books.length, 1);
  assertEquals(books[0].problem_count, 2);
  assertEquals(books[0].has_problems, true);

  assertEquals(rpcCalls.filter((call) => call.name === "mm_book_health_problems").length, 1, "one query for the page");
  assertEquals(writes, [], "the list writes nothing");
});

Deno.test("R9-4: a book the view says nothing about is not flagged", async () => {
  const manual = {
    id: MANUAL,
    platform_id: FAMILY,
    extra_platform_ids: [],
    make: "Toyota",
    model: "Roomy",
    models: null,
    market: "JP",
    title: "Toyota Roomy 2019 owner's manual",
    status: "checked",
    doc_type: "owners_manual",
    file_sha256: "b".repeat(64),
    page_from: 10,
    page_to: 20,
    page_count: 300,
    pages: [10],
    created_at: "2026-12-04T10:00:00Z",
    uploaded_at: "2026-12-04T10:00:00Z",
    engine_codes: [],
  };
  const { client } = fakeDb(
    {
      vehicle_platform: [{ id: FAMILY, code: "M900", maker: "Toyota", label: "Roomy", parent_id: null }],
      maintenance_manual: [manual],
      maintenance_manual_page_job: [],
      vehicle_catalog: [],
    },
    // the view answers a row only for a book that HAS problems, so an empty answer is a clean book
    { mm_book_health_problems: [] },
  );
  const list = routes(client).get("GET /maintenance-manuals");
  assert(list);
  const res = await list(ctx("", ""));
  const body = (await res.json()) as { items: Array<{ manuals: Array<Record<string, unknown>> }> };
  const books = body.items.flatMap((item) => item.manuals);
  assertEquals(books[0].problem_count, 0);
  assertEquals(books[0].has_problems, false);
});

Deno.test("the Manuals list hands its filter and search to the database, never a list of families in the address", async () => {
  const platforms = Array.from({ length: 300 }, (_, i) => `${String(i).padStart(8, "0")}-0000-4000-8000-000000000000`);
  const { client, rpcCalls } = fakeDb(
    { vehicle_platform: [], vehicle_catalog: platforms.map((platform_id) => ({ platform_id, make: "Toyota" })) },
    {},
  );
  const list = routes(client).get("GET /maintenance-manuals");
  assert(list);
  const asked = async (query: string) => {
    rpcCalls.length = 0;
    assertEquals((await list(ctx("", query))).status, 200);
    return rpcCalls.find((call) => call.name === "maintenance_manual_families")?.args;
  };
  assertEquals(await asked("has_manual=true&q=Toyota,%20(SUV)"), {
    p_has_manual: true,
    p_search: "Toyota SUV",
    p_car_platforms: platforms,
  });
  assertEquals(await asked("has_manual=false"), { p_has_manual: false, p_search: null, p_car_platforms: [] });
  assertEquals(await asked(""), { p_has_manual: null, p_search: null, p_car_platforms: [] });
});
