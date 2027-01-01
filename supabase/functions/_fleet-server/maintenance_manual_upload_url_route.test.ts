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
  ilike?: Array<[string, unknown]>;
  inserted?: Record<string, unknown>;
};

/**
 * The tables upload-url touches on its way to the duplicate: platform, its cars, and the earlier book.
 *
 * `familyCars` and `makeCars` are what a `vehicle_catalog` read by platform (`in platform_id`) and by make
 * (`ilike make`) answer: the book's own families may hold only other cars, while the make holds the car the book
 * names under another name (BU-ENG-34).
 */
function fakeDb(opts: {
  platform: Record<string, unknown>;
  cars: Array<Record<string, unknown>>;
  earlier: Record<string, unknown>;
  familyCars?: Array<Record<string, unknown>>;
  makeCars?: Array<Record<string, unknown>>;
}) {
  const queries: Query[] = [];

  function answer(q: Query): { data: unknown; error: unknown } {
    if (q.inserted) {
      // The unique index on the file (maintenance_manual_file_once) refuses the second row.
      return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } };
    }
    if (q.table === "vehicle_platform" && q.eq?.[0] === "id") return { data: opts.platform, error: null };
    if (q.table === "vehicle_platform") return { data: [], error: null };
    if (q.table === "vehicle_catalog" || q.table === "vehicle_catalog_live") {
      if (q.in?.[0] === "platform_id") return { data: opts.familyCars ?? opts.cars, error: null };
      if (q.ilike?.length) return { data: opts.makeCars ?? opts.cars, error: null };
      return { data: opts.cars, error: null };
    }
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

Deno.test("BU-ENG-23: a navigation manual is refused in plain words, before any row or catalogue read", async () => {
  const { client, queries } = fakeDb({
    platform: { id: PLATFORM, code: "ROOMY", maker: "Toyota", label: "Roomy" },
    cars: [{ make: "Toyota", model: "Roomy" }],
    earlier: EARLIER,
  });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    const res = await upload(ctx("platform_support", { ...BODY, doc_type: "navigation" }));
    assertEquals(res.status, 400);
    const body = (await res.json()) as { error?: string; code?: string };
    assertEquals(body.code, "NAVIGATION_MANUAL");
    assert(body.error?.includes("navigation manual"), "names what the book is");
    assert(body.error?.includes("holds no maintenance values"), "says why it is not added");
    assertEquals(queries.length, 0, "no row is written and no catalogue or book is read");
  } finally {
    setManualStorageEnabledForTests(null);
  }
});

/** One page's facts shape as the browser sends it: `{ value, pdf_page, rule, sure }`. */
const fact = (value: unknown) => ({ value, pdf_page: null, rule: "test", sure: true });

/** The book's own facts, with the two facts this refusal reads (R9-2 sends the whole record). */
const bookFacts = (extra: Record<string, unknown> = {}) => ({
  navigation: fact(false),
  not_a_manual: fact(null),
  ...extra,
});

Deno.test("owner, 4 Dec: the book's own facts say not_a_manual — refused even when the body says owners_manual", async () => {
  const { client, queries } = fakeDb({
    platform: { id: PLATFORM, code: "ROOMY", maker: "Toyota", label: "Roomy" },
    cars: [{ make: "Toyota", model: "Roomy" }],
    earlier: EARLIER,
  });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    const res = await upload(ctx("platform_support", {
      ...BODY,
      doc_type: "owners_manual",
      book_facts: bookFacts({
        not_a_manual: fact({
          kind: "brochure",
          reason: "This looks like a sales brochure, not a car maker's owner's manual: it prints prices and no car specifications.",
        }),
      }),
    }));
    assertEquals(res.status, 400);
    const body = (await res.json()) as { error?: string; code?: string };
    assertEquals(body.code, "NOT_A_MANUAL");
    assert(body.error?.includes("sales brochure"), "the book's own plain reason is the answer");
    assertEquals(queries.length, 0, "no row is written and no catalogue or book is read");
  } finally {
    setManualStorageEnabledForTests(null);
  }
});

Deno.test("owner, 4 Dec: the book's own facts say navigation — refused with NAVIGATION_MANUAL", async () => {
  const { client, queries } = fakeDb({
    platform: { id: PLATFORM, code: "ROOMY", maker: "Toyota", label: "Roomy" },
    cars: [{ make: "Toyota", model: "Roomy" }],
    earlier: EARLIER,
  });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    const res = await upload(ctx("platform_support", {
      ...BODY,
      doc_type: "owners_manual",
      book_facts: bookFacts({ navigation: fact(true) }),
    }));
    assertEquals(res.status, 400);
    const body = (await res.json()) as { error?: string; code?: string };
    assertEquals(body.code, "NAVIGATION_MANUAL");
    assertEquals(queries.length, 0);
  } finally {
    setManualStorageEnabledForTests(null);
  }
});

Deno.test("owner, 4 Dec: no facts keeps today's behaviour (the book is saved as an owner's manual)", async () => {
  const { client, queries } = fakeDb({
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
    // The row was built exactly as before, and nothing refused it for a kind the client never sent.
    assertEquals(insertedRow(queries)?.doc_type, "owners_manual");
  } finally {
    setManualStorageEnabledForTests(null);
  }
});

Deno.test("owner, 4 Dec: an unknown doc_type is a question for the owner, never read as a schedule", async () => {
  const { client, queries } = fakeDb({
    platform: { id: PLATFORM, code: "ROOMY", maker: "Toyota", label: "Roomy" },
    cars: [{ make: "Toyota", model: "Roomy" }],
    earlier: EARLIER,
  });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    const res = await upload(ctx("platform_support", { ...BODY, doc_type: "invoice" }));
    assertEquals(res.status, 400);
    const body = (await res.json()) as { error?: string; code?: string };
    assertEquals(body.code, undefined);
    assert(body.error?.includes("Choose whether this file is"), "it asks instead of guessing");
    assertEquals(queries.length, 0);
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

/**
 * BU-ENG-32 — the owner's two Lite Ace / Town Ace books (townacevan_201006.pdf 244 pages, townacevan_201204.pdf 256
 * pages). Both print both badges (the 2010 back page, PDF p.244: `… ライ トエース／タウンエース`; 型式 table p.222/p.234:
 * S402M 3SZ-VE), and the live catalogue keeps both cars in one family (b707cc77).
 */
const S402_CARS = [
  {
    id: "car-liteace-s402m",
    make: "Toyota",
    model: "Liteace",
    chassis_code: "S402M",
    engine_code: "3SZ-VE",
    platform_id: PLATFORM,
    market: "JP",
    production_start_year: 2008,
    production_start_month: null,
    production_end_year: null,
    production_end_month: null,
  },
  {
    id: "car-townace-s402m",
    make: "Toyota",
    model: "Townace",
    chassis_code: "S402M",
    engine_code: "3SZ-VE",
    platform_id: PLATFORM,
    market: "JP",
    production_start_year: 2008,
    production_start_month: null,
    production_end_year: null,
    production_end_month: null,
  },
];

const TWO_BADGE_BODY = {
  ...BODY,
  make: "Toyota",
  model: "Lite Ace / Town Ace",
  title: "Toyota Lite Ace / Town Ace 2010 owner's manual",
  engine_codes: ["3SZ-VE"],
};

Deno.test("BU-ENG-32: a book printed for two badges is saved for both cars its family has", async () => {
  const { client, queries } = fakeDb({
    platform: { id: PLATFORM, code: "S402M", maker: "Toyota", label: "Liteace / Townace" },
    cars: S402_CARS,
    earlier: EARLIER,
  });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    const res = await upload(ctx("platform_support", TWO_BADGE_BODY));
    // The fake database refuses the insert as a duplicate; what matters is the row the route tried to write.
    const row = insertedRow(queries);
    assert(row, "the route writes the book");
    assertEquals(row.make, "Toyota");
    assertEquals(row.model, "Liteace");
    assertEquals(row.models, ["Liteace", "Townace"]);
    assertEquals(row.engine_codes, ["3SZ-VE"]);
    assert(res.status === 409 || res.status === 200);
  } finally {
    setManualStorageEnabledForTests(null);
  }
});

Deno.test("BU-ENG-32: a one-badge book still fills only its own car, never its twin", async () => {
  const { client, queries } = fakeDb({
    platform: { id: PLATFORM, code: "S402M", maker: "Toyota", label: "Liteace / Townace" },
    cars: S402_CARS,
    earlier: EARLIER,
  });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    await upload(ctx("platform_support", { ...TWO_BADGE_BODY, model: "Town Ace" }));
    const row = insertedRow(queries);
    assert(row, "the route writes the book");
    assertEquals(row.model, "Townace");
    assertEquals(row.models, undefined, "one badge: no list, so the database keeps the exact one-model rule");
  } finally {
    setManualStorageEnabledForTests(null);
  }
});

Deno.test("BU-ENG-32: a badge the book does not name is never added, and a name the family lacks keeps the catalogue's spelling", async () => {
  const { client, queries } = fakeDb({
    platform: { id: PLATFORM, code: "S402M", maker: "Toyota", label: "Liteace / Townace" },
    cars: S402_CARS,
    earlier: EARLIER,
  });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    // "Noah" is not in this family and the book does not name the Townace: the one badge it has is Liteace.
    await upload(ctx("platform_support", { ...TWO_BADGE_BODY, model: "Lite Ace / Noah" }));
    const row = insertedRow(queries);
    assert(row, "the route writes the book");
    assertEquals(row.model, "Liteace");
    assertEquals(row.models, undefined);

    // BU-ENG-34: a name none of the family's cars has is no refusal any more. The catalogue is raw data the book
    // corrects: the book is saved, and the missing car it names is offered by its own missing-vehicle flow.
    const { client: other, queries: written } = fakeDb({
      platform: { id: PLATFORM, code: "S402M", maker: "Toyota", label: "Liteace / Townace" },
      cars: S402_CARS,
      earlier: EARLIER,
    });
    const keep = routes(other).get(UPLOAD_URL);
    assert(keep);
    const res = await keep(ctx("platform_support", { ...TWO_BADGE_BODY, model: "Corolla" }));
    const saved = insertedRow(written);
    assert(saved, "the book is saved, never refused");
    assertEquals(saved.make, "Toyota");
    assertEquals(saved.model, "Corolla", "the book's own name: the catalogue has no car of that name");
    assertEquals(res.status, 409, "the fake database answers the insert as the earlier copy of the file");
  } finally {
    setManualStorageEnabledForTests(null);
  }
});

/**
 * BU-ENG-60 — the owner's plug-in RAV4 books: the 2020 PHV book prints `RAV4 PHV` and the 2022 book prints `RAV4`,
 * both 型式 AXAP54 with engine A25A-FXS (live catalogue: id 8f75baf6, model `RAV4 PHV`, start 2020-06). The book's own
 * name must become a badge twin of the one catalogue car, never a second car.
 */
const RAV4_CAR = {
  id: "car-rav4-axap54",
  make: "Toyota",
  model: "RAV4",
  chassis_code: "AXAP54",
  engine_code: "A25A-FXS",
  platform_id: PLATFORM,
  market: "JP",
  production_start_year: 2020,
  production_start_month: 6,
};

Deno.test("BU-ENG-60: a book named RAV4 PHV is saved as the catalogue's RAV4 car, with both names", async () => {
  const { client, queries } = fakeDb({
    platform: { id: PLATFORM, code: "AXAP54", maker: "Toyota", label: "Toyota · AXAP54" },
    cars: [RAV4_CAR],
    earlier: EARLIER,
    makeCars: [RAV4_CAR],
  });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    await upload(ctx("platform_support", {
      ...BODY,
      make: "Toyota",
      model: "RAV4 PHV",
      title: "Toyota RAV4 PHV 2020 owner's manual",
      model_codes: ["AXAP54"],
      engine_codes: ["A25A-FXS"],
    }));
    const row = insertedRow(queries);
    assert(row, "the route writes the book");
    assertEquals(row.make, "Toyota");
    assertEquals(row.model, "RAV4", "the catalogue's model, not the book's variant name");
    assertEquals(row.models, ["RAV4 PHV", "RAV4"], "the book's own name is a badge twin");
  } finally {
    setManualStorageEnabledForTests(null);
  }
});

Deno.test("BU-ENG-60: a book named RAV4 keeps no badge list, and a different engine is never that car", async () => {
  const { client, queries } = fakeDb({
    platform: { id: PLATFORM, code: "AXAP54", maker: "Toyota", label: "Toyota · AXAP54" },
    cars: [RAV4_CAR],
    earlier: EARLIER,
    makeCars: [RAV4_CAR],
  });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    await upload(ctx("platform_support", {
      ...BODY,
      make: "Toyota",
      model: "RAV4",
      title: "Toyota RAV4 2022 owner's manual",
      model_codes: ["AXAP54"],
      engine_codes: ["A25A-FXS"],
    }));
    assertEquals(insertedRow(queries)?.model, "RAV4");
    assertEquals(insertedRow(queries)?.models, undefined);

    // The same 型式 with another engine is another car: the book keeps its own name.
    const { client: other, queries: written } = fakeDb({
      platform: { id: PLATFORM, code: "AXAP54", maker: "Toyota", label: "Toyota · AXAP54" },
      cars: [RAV4_CAR],
      earlier: EARLIER,
      makeCars: [RAV4_CAR],
    });
    const keep = routes(other).get(UPLOAD_URL);
    assert(keep);
    await keep(ctx("platform_support", {
      ...BODY,
      make: "Toyota",
      model: "RAV4 PHV",
      title: "Toyota RAV4 PHV 2020 owner's manual",
      model_codes: ["AXAP54"],
      engine_codes: ["M20A-FKS"],
    }));
    assertEquals(insertedRow(written)?.model, "RAV4 PHV");
    assertEquals(insertedRow(written)?.models, undefined);

    // A different nameplate with the same code and engine is its own car, as BU-ENG-32 always had it.
    const probox = { ...RAV4_CAR, id: "car-probox", model: "Probox", chassis_code: "NHP160V", engine_code: "1NZ-FXE" };
    const { client: twin, queries: twinWritten } = fakeDb({
      platform: { id: PLATFORM, code: "NHP160V", maker: "Toyota", label: "Toyota · NHP160V" },
      cars: [probox],
      earlier: EARLIER,
      makeCars: [probox],
    });
    const keepTwin = routes(twin).get(UPLOAD_URL);
    assert(keepTwin);
    await keepTwin(ctx("platform_support", {
      ...BODY,
      make: "Toyota",
      model: "Succeed",
      title: "Toyota Succeed 2020 owner's manual",
      model_codes: ["NHP160V"],
      engine_codes: ["1NZ-FXE"],
    }));
    assertEquals(insertedRow(twinWritten)?.model, "Succeed");
    assertEquals(insertedRow(twinWritten)?.models, undefined);
  } finally {
    setManualStorageEnabledForTests(null);
  }
});

/**
 * BU-ENG-34 — the owner's eight Toyota Regius Ace books (Japan, 2010–2019). The live catalogue has ONE car called
 * `Regiusace` (1KD-FTV 3.0 diesel, family `KDH201V`); the same van's 1TR-FE 2.0 petrol (`TRH200V`) and 1GD-FTV 2.8
 * diesel (`GDH201V`) exist only as `Hiace`. Nothing the cover prints may refuse the book.
 */
const REGIUS_FAMILY = "55555555-5555-4555-8555-555555555555";
const TRH_FAMILY = "66666666-6666-4666-8666-666666666666";
const GDH_FAMILY = "77777777-7777-4777-8777-777777777777";

/** The catalogue's cars as `loadVersions` and `carsOfMake` read them. */
const CATALOGUE_VAN = (over: Record<string, unknown> = {}) => ({
  id: "car-1kd",
  make: "Toyota",
  model: "Regiusace",
  platform_id: REGIUS_FAMILY,
  chassis_code: "KDH201V",
  engine_code: "1KD-FTV",
  engine_type: "Diesel",
  engine_displacement_l: 3,
  fuel_type: "Diesel",
  transmission: "AT",
  body_type: "Van",
  market: "JP",
  production_start_year: 2004,
  production_end_year: 2020,
  ...over,
});

const HIACE_TRH = CATALOGUE_VAN({
  id: "car-hiace-trh",
  model: "Hiace",
  platform_id: TRH_FAMILY,
  chassis_code: "TRH200V",
  engine_code: "1TR-FE",
  engine_type: "Petrol",
  engine_displacement_l: 2,
  fuel_type: "Petrol",
  transmission: "AT",
});
const HIACE_GDH = CATALOGUE_VAN({
  id: "car-hiace-gdh",
  model: "Hiace",
  platform_id: GDH_FAMILY,
  chassis_code: "GDH201V",
  engine_code: "1GD-FTV",
  engine_type: "Diesel",
  engine_displacement_l: 2.8,
});

Deno.test("BU-ENG-34 (a): a 2010 Regius Ace book (1KD-FTV + 1TR-FE) is saved, not refused for the missing engine", async () => {
  const { client, queries } = fakeDb({
    platform: { id: REGIUS_FAMILY, code: "KDH201V", maker: "Toyota", label: "Regiusace" },
    cars: [CATALOGUE_VAN()],
    familyCars: [CATALOGUE_VAN()],
    makeCars: [CATALOGUE_VAN(), HIACE_TRH],
    earlier: EARLIER,
  });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    const res = await upload(ctx("platform_support", {
      ...BODY,
      platform_id: REGIUS_FAMILY,
      make: "Toyota",
      model: "Regius Ace",
      title: "Toyota Regius Ace 2010 owner's manual",
      year_from: 2010,
      engine_codes: ["1KD-FTV", "1TR-FE"],
    }));
    const row = insertedRow(queries);
    assert(row, "the book is written");
    assertEquals(row.make, "Toyota");
    assertEquals(row.model, "Regiusace", "the catalogue's own spelling of the book's name");
    assertEquals(row.engine_codes, ["1KD-FTV", "1TR-FE"], "every code the book prints is kept, the missing one included");
    assertEquals(res.status, 409, "the fake database answers the insert as the earlier copy of the file");
  } finally {
    setManualStorageEnabledForTests(null);
  }
});

Deno.test("BU-ENG-34 (b): a 2018 Regius Ace book is saved with model Regiusace and both printed engines", async () => {
  // The book's own matched family is the Hiace's GDH201V: no car of the book's name is in it, which used to be the
  // "Roam could not tell which vehicle this book is for" refusal.
  const { client, queries } = fakeDb({
    platform: { id: GDH_FAMILY, code: "GDH201V", maker: "Toyota", label: "Hiace" },
    cars: [HIACE_GDH],
    familyCars: [HIACE_GDH],
    makeCars: [HIACE_GDH, HIACE_TRH, CATALOGUE_VAN()],
    earlier: EARLIER,
  });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    const res = await upload(ctx("platform_support", {
      ...BODY,
      platform_id: GDH_FAMILY,
      make: "Toyota",
      model: "Regius Ace",
      title: "Toyota Regius Ace 2018 owner's manual",
      year_from: 2018,
      engine_codes: ["1GD-FTV", "1TR-FE"],
    }));
    const row = insertedRow(queries);
    assert(row, "the book is written");
    assertEquals(row.model, "Regiusace", "the catalogue's spelling, found outside the family the book matched");
    assertEquals(row.engine_codes, ["1GD-FTV", "1TR-FE"]);
    assertEquals(res.status, 409);
  } finally {
    setManualStorageEnabledForTests(null);
  }
});

/**
 * R8-04 — the light copy of a locked book. `file_sha256` stays the SHA-256 of the file the owner chose (that is what
 * "Already in library" and the library's grouping are keyed on); the copy's own SHA-256 travels as `stored_sha256`, and
 * `/uploaded` checks the file in the bucket against it. A book with no copy saves null and is checked as before.
 */
const COPY_SHA = "e".repeat(64);

Deno.test("R8-04: the upload start saves the stored file's SHA-256 (64 hex or null)", async () => {
  const { client, queries } = fakeDb({
    platform: { id: PLATFORM, code: "ROOMY", maker: "Toyota", label: "Roomy" },
    cars: [{ make: "Toyota", model: "Roomy" }],
    earlier: EARLIER,
  });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    // A locked book: the browser sends the light copy it made, and both hashes.
    await upload(ctx("platform_support", { ...BODY, stored_sha256: COPY_SHA.toUpperCase() }));
    const copy = insertedRow(queries);
    assert(copy, "the route writes the book");
    assertEquals(copy.file_sha256, SHA, "the owner's own file is still what the book is found by");
    assertEquals(copy.stored_sha256, COPY_SHA, "the copy's own hash, lower-cased, is what the stored file is checked against");

    // Every other book: no copy was made, so there is nothing beside the owner's own file.
    const plain = fakeDb({
      platform: { id: PLATFORM, code: "ROOMY", maker: "Toyota", label: "Roomy" },
      cars: [{ make: "Toyota", model: "Roomy" }],
      earlier: EARLIER,
    });
    const plainUpload = routes(plain.client).get(UPLOAD_URL);
    assert(plainUpload);
    await plainUpload(ctx("platform_support", BODY));
    assertEquals(insertedRow(plain.queries)?.stored_sha256, null, "null: the stored file is the original file");
  } finally {
    setManualStorageEnabledForTests(null);
  }
});

Deno.test("R8-04: a stored hash that is not 64 hex is refused before any row is written", async () => {
  const { client, queries } = fakeDb({
    platform: { id: PLATFORM, code: "ROOMY", maker: "Toyota", label: "Roomy" },
    cars: [{ make: "Toyota", model: "Roomy" }],
    earlier: EARLIER,
  });
  const upload = routes(client).get(UPLOAD_URL);
  assert(upload);

  setManualStorageEnabledForTests(true);
  try {
    const res = await upload(ctx("platform_support", { ...BODY, stored_sha256: "not-a-hash" }));
    assertEquals(res.status, 400);
    assertEquals(queries.length, 0);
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
