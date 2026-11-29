/**
 * POST /maintenance-manuals/upload-url, the duplicate answer (manuals bulk upload, Part A).
 *
 * One PDF is one book in the whole library, so a second upload of the same file is still 409 — but the body now
 * names the book it is already on, and says it in the same `error` an older client reads.
 *
 * deno test --no-config --node-modules-dir=none --no-lock supabase/functions/_fleet-server/maintenance_manual_upload_url_route.test.ts
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { registerMaintenanceManualRoutes } from "./maintenance_manual_routes.ts";
import { setManualStorageEnabledForTests } from "./maintenance_manual_storage.ts";

const OWNER = "11111111-1111-4111-8111-111111111111";
const PLATFORM = "33333333-3333-4333-8333-333333333333";
const SHA = "d".repeat(64);

type Query = {
  table: string;
  columns: string;
  eq?: [string, unknown];
  in?: [string, unknown[]];
  inserted?: Record<string, unknown>;
};

/** The tables upload-url touches on its way to the duplicate: platform, its cars, and the earlier book. */
function fakeDb(opts: {
  platform: Record<string, unknown>;
  cars: Array<Record<string, unknown>>;
  earlier: Record<string, unknown>;
}) {
  const queries: Query[] = [];

  function answer(q: Query): { data: unknown; error: unknown } {
    if (q.inserted) {
      // The unique index on the file (maintenance_manual_file_once) refuses the second row.
      return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } };
    }
    if (q.table === "vehicle_platform" && q.eq?.[0] === "id") return { data: opts.platform, error: null };
    if (q.table === "vehicle_platform") return { data: [], error: null };
    if (q.table === "vehicle_catalog") return { data: opts.cars, error: null };
    if (q.table === "maintenance_manual") return { data: opts.earlier, error: null };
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
        ilike() {
          return api;
        },
        in(column: string, values: unknown[]) {
          q.in = [column, values];
          return api;
        },
        limit() {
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
  model: "Roomy",
  market: "JP",
  title: "Toyota Roomy 2019 owner's manual",
  file_sha256: SHA,
  page_count: 484,
  pages: [1, 2, 3, 400, 401, 402],
  file_bytes: 12_000_000,
  doc_type: "owners_manual",
  year_from: 2019,
  country: "Japan",
};

const EARLIER = {
  id: "44444444-4444-4444-8444-444444444444",
  title: "Toyota Roomy 2019 owner's manual",
  status: "checked",
  uploaded_at: "2026-11-20T09:00:00+00:00",
};

Deno.test("the 409 carries code FILE_ALREADY_ON_FILE, the earlier book, and the error older clients read", async () => {
  const { client } = fakeDb({
    platform: { id: PLATFORM, code: "ROOMY", maker: "Toyota", label: "Roomy" },
    cars: [{ make: "Toyota", model: "Roomy" }],
    earlier: EARLIER,
  });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    const res = await upload(ctx("platform_support", BODY));
    assertEquals(res.status, 409);
    const body = (await res.json()) as {
      error?: string;
      code?: string;
      manual?: Record<string, unknown> | null;
    };
    assertEquals(body.error, "This file is already in your library.");
    assertEquals(body.code, "FILE_ALREADY_ON_FILE");
    assertEquals(body.manual?.id, EARLIER.id);
    assertEquals(body.manual?.title, EARLIER.title);
    assertEquals(body.manual?.status, EARLIER.status);
    assertEquals(body.manual?.uploaded_at, EARLIER.uploaded_at);
  } finally {
    setManualStorageEnabledForTests(null);
  }
});

Deno.test("the duplicate answer reads the earlier title and added date from the same row", async () => {
  const { client, queries } = fakeDb({
    platform: { id: PLATFORM, code: "ROOMY", maker: "Toyota", label: "Roomy" },
    cars: [{ make: "Toyota", model: "Roomy" }],
    earlier: EARLIER,
  });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    await upload(ctx("platform_support", BODY));
    const earlierRead = queries.find(
      (q) => q.table === "maintenance_manual" && !q.inserted && q.eq?.[0] === "file_sha256",
    );
    assert(earlierRead, "the earlier book is read by its file");
    for (const column of ["id", "title", "status", "uploaded_at"]) {
      assert(earlierRead.columns.includes(column), `the read carries ${column}`);
    }
    assert(!earlierRead.columns.includes("*"), "no select * on this path");
    assert(
      queries.some((q) => q.inserted?.file_sha256 === SHA),
      "the upload still tries its own row first, and the unique index is the last guard",
    );
  } finally {
    setManualStorageEnabledForTests(null);
  }
});

/** One catalogue row as `loadVersions` and `modelEngines` read it. */
const CAR = (engine: string, over: Record<string, unknown> = {}) => ({
  id: `car-${engine}`,
  make: "Toyota",
  model: "C-HR",
  platform_id: PLATFORM,
  chassis_code: engine === "2ZR-FXE" ? "ZYX11" : "NGX10",
  engine_code: engine,
  engine_type: engine === "2ZR-FXE" ? "Hybrid" : "Turbo",
  engine_displacement_l: engine === "2ZR-FXE" ? 1.8 : 1.2,
  fuel_type: engine === "2ZR-FXE" ? "Hybrid(petrol)" : "Petrol",
  market: "JP",
  production_start_year: 2019,
  production_start_month: 10,
  production_end_year: 2023,
  production_end_month: 9,
  drivetrain: "2WD",
  catalog_trim: null,
  transmission: "eCVT",
  full_model_code: null,
  ...over,
});

const CHR_BODY = {
  ...BODY,
  make: "Toyota",
  model: "C-HR",
  title: "Toyota C-HR 2020 owner's manual",
};

/** The row upload-url tried to insert (the fake database refuses the duplicate after that). */
function insertedRow(queries: Query[]): Record<string, unknown> | undefined {
  return queries.find((q) => q.inserted)?.inserted;
}

Deno.test("a one-engine book the client settled is saved with its engine (BU-ENG-22)", async () => {
  const { client, queries } = fakeDb({
    platform: { id: PLATFORM, code: "ZYX11", maker: "Toyota", label: "C-HR" },
    cars: [CAR("2ZR-FXE")],
    earlier: EARLIER,
  });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    await upload(ctx("platform_support", { ...CHR_BODY, engine_codes: ["2ZR-FXE"] }));
    assertEquals(insertedRow(queries)?.engine_codes, ["2ZR-FXE"]);
  } finally {
    setManualStorageEnabledForTests(null);
  }
});

Deno.test("a several-engine book keeps the owner's chosen engine (BU-ENG-22)", async () => {
  const { client, queries } = fakeDb({
    platform: { id: PLATFORM, code: "ZYX11", maker: "Toyota", label: "C-HR" },
    cars: [CAR("2ZR-FXE"), CAR("8NR-FTS")],
    earlier: EARLIER,
  });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    await upload(ctx("platform_support", { ...CHR_BODY, engine_codes: ["8NR-FTS"] }));
    assertEquals(insertedRow(queries)?.engine_codes, ["8NR-FTS"]);
  } finally {
    setManualStorageEnabledForTests(null);
  }
});

Deno.test("a one-engine family settles a book even when the client did not send the engine (BU-ENG-22)", async () => {
  const { client, queries } = fakeDb({
    platform: { id: PLATFORM, code: "ZYX11", maker: "Toyota", label: "C-HR" },
    cars: [CAR("2ZR-FXE")],
    earlier: EARLIER,
  });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    await upload(ctx("platform_support", CHR_BODY));
    assertEquals(insertedRow(queries)?.engine_codes, ["2ZR-FXE"]);
  } finally {
    setManualStorageEnabledForTests(null);
  }
});

Deno.test("a several-engine book with no answer is still saved as not answered (BU-ENG-22)", async () => {
  const { client, queries } = fakeDb({
    platform: { id: PLATFORM, code: "ZYX11", maker: "Toyota", label: "C-HR" },
    cars: [CAR("2ZR-FXE"), CAR("8NR-FTS")],
    earlier: EARLIER,
  });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    await upload(ctx("platform_support", CHR_BODY));
    assertEquals(insertedRow(queries)?.engine_codes, null);
  } finally {
    setManualStorageEnabledForTests(null);
  }
});

Deno.test("platform_analyst cannot start an upload (403, no insert)", async () => {
  const { client, queries } = fakeDb({
    platform: { id: PLATFORM, code: "ROOMY", maker: "Toyota", label: "Roomy" },
    cars: [{ make: "Toyota", model: "Roomy" }],
    earlier: EARLIER,
  });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    const res = await upload(ctx("platform_analyst", BODY));
    assertEquals(res.status, 403);
    assertEquals(queries.length, 0);
  } finally {
    setManualStorageEnabledForTests(null);
  }
});
