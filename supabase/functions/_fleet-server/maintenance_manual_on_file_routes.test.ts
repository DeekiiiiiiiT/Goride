/**
 * POST /maintenance-manuals/on-file (manuals bulk upload, Part A).
 *
 * The batch asks, before it reads anything: which of these files are already in the library? One answer per hash,
 * carrying exactly the fields an "Already in library" row draws (`market`, `doc_type`, the build years and months,
 * the added date), from one indexed read and no writes.
 *
 * deno test --no-config --node-modules-dir=none --no-lock supabase/functions/_fleet-server/maintenance_manual_on_file_routes.test.ts
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { registerMaintenanceManualRoutes } from "./maintenance_manual_routes.ts";

const OWNER = "11111111-1111-4111-8111-111111111111";
const ON_FILE = "a".repeat(64);
const UNKNOWN_1 = "b".repeat(64);
const UNKNOWN_2 = "c".repeat(64);

/** The book already in the library: every field an "Already in library" row draws. */
const BOOK: Record<string, unknown> = {
  id: "22222222-2222-4222-8222-222222222222",
  file_sha256: ON_FILE,
  title: "Toyota C-HR 2018 owner's manual",
  status: "checked",
  uploaded_at: "2026-11-28T10:15:00+00:00",
  make: "Toyota",
  model: "C-HR",
  market: "JP",
  doc_type: "owners_manual",
  year_from: 2016,
  year_to: 2019,
  month_from: 11,
  month_to: 11,
};

type Read = { table: string; columns: string; column?: string; values?: unknown[] };

/**
 * Exactly the queries the route makes: `select(columns).in("file_sha256", hashes)` on the books, and — only when a
 * hit is still reading (P-1) — the database's own count of its page jobs.
 */
function fakeDb(rows: Array<Record<string, unknown>>, jobs: Array<{ manual_id: string }> = []) {
  const reads: Read[] = [];
  const client = {
    // The database counts a book's page jobs: one answer, whatever the number of books or jobs.
    rpc(name: string, args: { p_manual_ids: string[] }) {
      reads.push({ table: name, columns: "", column: "p_manual_ids", values: args.p_manual_ids });
      const counts: Record<string, number> = {};
      for (const job of jobs) if (args.p_manual_ids.includes(job.manual_id)) counts[job.manual_id] = (counts[job.manual_id] ?? 0) + 1;
      return Promise.resolve({ data: counts, error: null });
    },
    from(table: string) {
      return {
        select(columns: string) {
          const read: Read = { table, columns };
          reads.push(read);
          return {
            in(column: string, values: unknown[]) {
              read.column = column;
              read.values = values;
              const matches = rows.filter((row) => values.includes(row.file_sha256));
              return Promise.resolve({ data: matches, error: null });
            },
          };
        },
      };
    },
  };
  return { client: client as unknown as SupabaseClient, reads };
}

type Handler = (c: Context) => Promise<Response>;

function routes(client: SupabaseClient) {
  const map = new Map<string, Handler>();
  const add = (method: string) => (path: string, ...handlers: unknown[]) =>
    map.set(`${method} ${path}`, handlers[handlers.length - 1] as Handler);
  registerMaintenanceManualRoutes(
    { get: add("GET"), post: add("POST"), patch: add("PATCH") },
    client,
  );
  return map;
}

function ctx(role: string, body: unknown): Context {
  return {
    get: (key: string) =>
      key === "rbacUser"
        ? { userId: OWNER, resolvedRole: role, rawRole: role, organizationId: "org-1" }
        : undefined,
    json: (b: unknown, status?: number) => new Response(JSON.stringify(b), { status: status ?? 200 }),
    req: {
      header: () => `Bearer x.${btoa(JSON.stringify({ aal: "aal2" }))}.y`,
      json: () => Promise.resolve(body),
      query: () => "",
      param: () => "",
    },
  } as unknown as Context;
}

const ON_FILE_ROUTE = "POST /maintenance-manuals/on-file";

Deno.test("3 hashes, one already on file: that book's every field, null for the other two", async () => {
  const { client, reads } = fakeDb([BOOK]);
  const onFile = routes(client).get(ON_FILE_ROUTE);
  assert(onFile);

  const res = await onFile(ctx("platform_support", { file_sha256: [ON_FILE, UNKNOWN_1, UNKNOWN_2] }));
  assertEquals(res.status, 200);
  const body = (await res.json()) as {
    items: Array<{ file_sha256: string; manual: Record<string, unknown> | null }>;
  };

  assertEquals(body.items.length, 3);
  assertEquals(body.items[0].file_sha256, ON_FILE);
  const manual = body.items[0].manual ?? {};
  assertEquals(manual.id, BOOK.id);
  assertEquals(manual.title, BOOK.title);
  assertEquals(manual.status, BOOK.status);
  assertEquals(manual.uploaded_at, BOOK.uploaded_at);
  assertEquals(manual.make, "Toyota");
  assertEquals(manual.model, "C-HR");
  assertEquals(manual.market, "JP");
  assertEquals(manual.doc_type, "owners_manual");
  assertEquals(manual.year_from, 2016);
  assertEquals(manual.year_to, 2019);
  assertEquals(manual.month_from, 11);
  assertEquals(manual.month_to, 11);
  // A checked book is a finished book: not unfinished, and no page-job read was needed for it.
  assertEquals(manual.unfinished, false);
  assertEquals(body.items[1], { file_sha256: UNKNOWN_1, manual: null });
  assertEquals(body.items[2], { file_sha256: UNKNOWN_2, manual: null });

  // One indexed read by the file alone, on the columns the row draws. No select *, no page-job read for a
  // finished book.
  assertEquals(reads.length, 1);
  assertEquals(reads[0].table, "maintenance_manual");
  assertEquals(reads[0].column, "file_sha256");
  assertEquals(reads[0].values, [ON_FILE, UNKNOWN_1, UNKNOWN_2]);
  assert(!reads[0].columns.includes("*"), "no select * on this path");
  for (const column of ["title", "status", "uploaded_at", "make", "model", "market", "doc_type", "year_from", "year_to", "month_from", "month_to"]) {
    assert(reads[0].columns.includes(column), `the read carries ${column}`);
  }
});

Deno.test("an unfinished upload (reading, no page job) says unfinished true, and its pages are counted once", async () => {
  const reading = { ...BOOK, id: "33333333-3333-4333-8333-333333333333", status: "reading" };
  const { client, reads } = fakeDb([reading], []);
  const onFile = routes(client).get(ON_FILE_ROUTE);
  assert(onFile);

  const res = await onFile(ctx("platform_support", { file_sha256: [ON_FILE] }));
  assertEquals(res.status, 200);
  const body = (await res.json()) as { items: Array<{ manual: Record<string, unknown> | null }> };
  assertEquals(body.items[0].manual?.status, "reading");
  assertEquals(body.items[0].manual?.unfinished, true);

  // One read of the book, then the database's count of its page jobs.
  assertEquals(reads.length, 2);
  assertEquals(reads[1].table, "maintenance_manual_page_counts");
  assertEquals(reads[1].values, [reading.id]);
});

Deno.test("a reading book with page jobs is a finished library book: unfinished false", async () => {
  const reading = { ...BOOK, id: "44444444-4444-4444-8444-444444444444", status: "reading" };
  const { client, reads } = fakeDb([reading], [{ manual_id: String(reading.id) }, { manual_id: String(reading.id) }]);
  const onFile = routes(client).get(ON_FILE_ROUTE);
  assert(onFile);

  const res = await onFile(ctx("platform_support", { file_sha256: [ON_FILE] }));
  assertEquals(res.status, 200);
  const body = (await res.json()) as { items: Array<{ manual: Record<string, unknown> | null }> };
  assertEquals(body.items[0].manual?.status, "reading");
  assertEquals(body.items[0].manual?.unfinished, false);
  assertEquals(reads.length, 2);
});

Deno.test("a book the 15-minute sweep stopped with no page job is still unfinished: its file may be sent again", async () => {
  // U1 (CR-07): the sweep turns "reading with no jobs" into "stopped". The owner must still be able to re-upload that
  // same PDF (upload-url reuses the row), so on-file must not report it as a finished library book.
  const stopped = { ...BOOK, id: "55555555-5555-4555-8555-555555555555", status: "stopped" };
  const { client } = fakeDb([stopped], []);
  const onFile = routes(client).get(ON_FILE_ROUTE);
  assert(onFile);

  const res = await onFile(ctx("platform_support", { file_sha256: [ON_FILE] }));
  assertEquals(res.status, 200);
  const body = (await res.json()) as { items: Array<{ manual: Record<string, unknown> | null }> };
  assertEquals(body.items[0].manual?.status, "stopped");
  assertEquals(body.items[0].manual?.unfinished, true);
});

Deno.test("a stopped book that was really read is a library book, not an unfinished upload", async () => {
  const stopped = { ...BOOK, id: "66666666-6666-4666-8666-666666666666", status: "stopped" };
  const { client } = fakeDb([stopped], [{ manual_id: String(stopped.id) }]);
  const onFile = routes(client).get(ON_FILE_ROUTE);
  assert(onFile);

  const res = await onFile(ctx("platform_support", { file_sha256: [ON_FILE] }));
  assertEquals(res.status, 200);
  const body = (await res.json()) as { items: Array<{ manual: Record<string, unknown> | null }> };
  assertEquals(body.items[0].manual?.unfinished, false);
});

Deno.test("20 hashes are allowed; the read is still one query", async () => {  const hashes = Array.from({ length: 20 }, (_, i) => String(i).padStart(64, "0"));
  const { client, reads } = fakeDb([]);
  const onFile = routes(client).get(ON_FILE_ROUTE);
  assert(onFile);

  const res = await onFile(ctx("platform_owner", { file_sha256: hashes }));
  assertEquals(res.status, 200);
  const body = (await res.json()) as { items: Array<{ manual: unknown }> };
  assertEquals(body.items.length, 20);
  assertEquals(body.items.every((item) => item.manual === null), true);
  assertEquals(reads.length, 1);
});

Deno.test("21 hashes: 400, no read, and nothing is written", async () => {
  const hashes = Array.from({ length: 21 }, (_, i) => String(i).padStart(64, "0"));
  const { client, reads } = fakeDb([]);
  const onFile = routes(client).get(ON_FILE_ROUTE);
  assert(onFile);

  const res = await onFile(ctx("platform_support", { file_sha256: hashes }));
  assertEquals(res.status, 400);
  assertEquals(reads.length, 0);
  const body = (await res.json()) as { error?: string };
  assert(String(body.error ?? "").length > 0);
});

Deno.test("an empty list, a missing list and a 12-character hash are all 400", async () => {
  const onFile = routes(fakeDb([]).client).get(ON_FILE_ROUTE);
  assert(onFile);
  for (const body of [
    { file_sha256: [] },
    {},
    { file_sha256: "a".repeat(64) },
    { file_sha256: ["a".repeat(12)] },
    { file_sha256: ["a".repeat(64), "not-a-hash"] },
  ]) {
    const res = await onFile(ctx("platform_support", body));
    assertEquals(res.status, 400, `refused: ${JSON.stringify(body)}`);
  }
});

Deno.test("platform_analyst (staff, no catalog.write) is refused 403", async () => {
  const { client, reads } = fakeDb([BOOK]);
  const onFile = routes(client).get(ON_FILE_ROUTE);
  assert(onFile);

  const res = await onFile(ctx("platform_analyst", { file_sha256: [ON_FILE] }));
  assertEquals(res.status, 403);
  assertEquals(reads.length, 0);
});

Deno.test("a staff writer (platform_support, catalog.write) may ask", async () => {
  const onFile = routes(fakeDb([BOOK]).client).get(ON_FILE_ROUTE);
  assert(onFile);
  const res = await onFile(ctx("platform_support", { file_sha256: [ON_FILE] }));
  assertEquals(res.status, 200);
});

Deno.test("registration lists the route beside identify (fleet-ops registration)", () => {
  const map = routes(fakeDb([]).client);
  assert(map.has(ON_FILE_ROUTE));
  assert(map.has("POST /maintenance-manuals/identify"));
});
