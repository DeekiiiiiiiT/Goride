/**
 * POST /maintenance-manuals/replace-all-drafts (S1-S5).
 *
 * The stored draft values were placed by the rules of their day. After a placement change the admin tab's
 * "Re-check every book's cars" button walks them book by book: this route places 20 books a call by the same
 * retickDrafts the engine save runs, and answers with how many books are left so the button can call it until 0.
 *
 * What is asserted here: the permission (a staff reader cannot start a 548-book write), the batch size and the cursor,
 * the counts the button draws, and that one broken book neither stops the walk nor hides itself.
 *
 * deno test --no-config --node-modules-dir=none --no-lock supabase/functions/_fleet-server/maintenance_manual_replace_drafts_route.test.ts
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { registerMaintenanceManualRoutes } from "./maintenance_manual_routes.ts";
import { tickNote } from "./manual_placement.ts";

const OWNER = "11111111-1111-4111-8111-111111111111";
const CAR = "9a7f0000-0000-4000-8000-000000000001";
const book = (n: number) => `2a2a0000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ROUTE = "POST /maintenance-manuals/replace-all-drafts";

type Query = {
  table: string;
  op: "select" | "update";
  columns?: string;
  patch?: Record<string, unknown>;
  filters: Record<string, unknown>;
};

const MANUAL = (id: string) => ({
  id,
  title: `Book ${id.slice(-2)}`,
  make: "Toyota",
  model: "HiAce",
  models: null,
  market: "JP",
  engine_codes: ["2TR-FE"],
  powertrain: null,
  model_codes: null,
  platform_id: null,
  extra_platform_ids: null,
  year_from: 2004,
  year_to: null,
  month_from: null,
  month_to: null,
  page_offset: 0,
});

/** A draft the rule cannot place (no car in scope), so its stored state does not change. */
const unchangedDraft = () => ({
  id: "5b5b0000-0000-4000-8000-000000000001",
  kind: "fluid",
  key: "coolant_capacity_l",
  value: { value: "13.2", unit: "L" },
  applies_to: "Gasoline",
  confidence: "uncertain",
  version_ids: [] as string[],
  draft_note: tickNote({ ids: [], resolved: false, ask: "none-in-scope" }, "Gasoline"),
});

/** A draft stored as "sure" that the rule can no longer place, so the re-tick has to change it (one update). */
const staleDraft = () => ({
  id: "6c6c0000-0000-4000-8000-000000000002",
  kind: "fluid",
  key: "coolant_capacity_l",
  value: { value: "11.2", unit: "L" },
  applies_to: "Gasoline, with rear heater",
  confidence: "likely",
  version_ids: [CAR],
  draft_note: null,
});

function fakeDb(opts: {
  page: Array<{ manual_id: string; books_left: number }>;
  manuals: Record<string, Record<string, unknown> | null>;
  drafts: Record<string, Array<Record<string, unknown>>>;
  brokenBooks?: string[];
}) {
  const seen = {
    rpc: [] as Array<{ name: string; args: Record<string, unknown> }>,
    manuals: [] as string[],
    spec_reads: [] as string[],
    updates: [] as Array<{ id: string; patch: Record<string, unknown> }>,
    vehicle_reads: 0,
  };

  const resolve = (q: Query) => {
    if (q.table === "maintenance_manual_spec_row") {
      const manualId = String(q.filters.manual_id ?? "");
      if (q.op === "update") {
        seen.updates.push({ id: String(q.filters.id ?? ""), patch: q.patch ?? {} });
        return { data: null, error: null };
      }
      seen.spec_reads.push(manualId);
      if (opts.brokenBooks?.includes(manualId)) return { data: null, error: { message: "the rows could not be read" } };
      return { data: (opts.drafts[manualId] ?? []).map((row) => ({ ...row })), error: null };
    }
    if (q.table === "maintenance_manual") {
      seen.manuals.push(String(q.filters.id ?? ""));
      return { data: opts.manuals[String(q.filters.id ?? "")] ?? null, error: null };
    }
    if (q.table === "vehicle_catalog") {
      seen.vehicle_reads += 1;
      return { data: [], error: null };
    }
    return { data: [], error: null };
  };

  const builder = (q: Query) => {
    const api = {
      select(columns?: string) {
        q.op = "select";
        q.columns = columns;
        return api;
      },
      update(patch: Record<string, unknown>) {
        q.op = "update";
        q.patch = patch;
        return api;
      },
      eq(column: string, value: unknown) {
        q.filters[column] = value;
        return api;
      },
      ilike() {
        return api;
      },
      in() {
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
      limit() {
        return api;
      },
      maybeSingle() {
        return Promise.resolve(resolve(q));
      },
      then(onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) {
        return Promise.resolve(resolve(q)).then(onFulfilled, onRejected);
      },
    };
    return api;
  };

  const client = {
    from(table: string) {
      return builder({ table, op: "select", filters: {} });
    },
    rpc(name: string, args: Record<string, unknown>) {
      seen.rpc.push({ name, args });
      return Promise.resolve({ data: opts.page, error: null });
    },
  };
  return { client: client as unknown as SupabaseClient, seen };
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

type Answer = {
  books_done?: number;
  values_changed?: number;
  books_left?: number;
  next_after?: string | null;
  done?: boolean;
  failures?: Array<{ book: string; title: string; reason: string }>;
  message?: string;
};

Deno.test("20 books a call: each re-placed by the same re-tick, and 528 left after 20 of 548", async () => {
  const ids = Array.from({ length: 20 }, (_, i) => book(i + 1));
  const page = ids.map((id) => ({ manual_id: id, books_left: 548 }));
  const manuals = Object.fromEntries(ids.map((id) => [id, MANUAL(id)]));
  // Every book has one unchanged draft and one stale draft: the stale one changes exactly once per book.
  const drafts = Object.fromEntries(ids.map((id) => [id, [unchangedDraft(), staleDraft()]]));
  const { client, seen } = fakeDb({ page, manuals, drafts });
  const handler = routes(client).get(ROUTE);
  assert(handler, "the route is registered");

  const res = await handler(ctx("platform_support", {}));
  assertEquals(res.status, 200);
  const answer = (await res.json()) as Answer;

  // One read asks for 20 books from the start, and every book was read once and re-placed once.
  assertEquals(seen.rpc.length, 1);
  assertEquals(seen.rpc[0].name, "mm_draft_books");
  assertEquals(seen.rpc[0].args.p_limit, 20);
  assertEquals(seen.rpc[0].args.p_after, null);
  assertEquals(seen.manuals, ids);
  assertEquals(seen.spec_reads, ids);
  assertEquals(seen.vehicle_reads, 20);

  assertEquals(answer.books_done, 20);
  assertEquals(answer.values_changed, 20);
  assertEquals(answer.books_left, 528);
  assertEquals(answer.next_after, ids[19]);
  assertEquals(answer.done, false);
  assert(String(answer.message ?? "").includes("528 books still to go"), String(answer.message));

  // Only draft ticks are written, never a catalogue value.
  assertEquals(seen.updates.length, 20);
  for (const update of seen.updates) {
    assertEquals(Object.keys(update.patch).sort(), ["confidence", "draft_note", "updated_at", "version_ids"]);
  }
});

Deno.test("the cursor is passed straight through, and a non-uuid after is treated as the start", async () => {
  const cursor = book(7);
  const { client, seen } = fakeDb({ page: [{ manual_id: book(8), books_left: 3 }], manuals: { [book(8)]: MANUAL(book(8)) }, drafts: { [book(8)]: [] } });
  const handler = routes(client).get(ROUTE)!;
  await handler(ctx("platform_support", { after: cursor }));
  assertEquals(seen.rpc[0].args.p_after, cursor);

  const second = fakeDb({ page: [], manuals: {}, drafts: {} });
  await routes(second.client).get(ROUTE)!(ctx("platform_support", { after: "not-a-uuid" }));
  assertEquals(second.seen.rpc[0].args.p_after, null);
});

Deno.test("the last batch says done, with no cursor to follow and nothing left", async () => {
  const id = book(3);
  const { client } = fakeDb({ page: [{ manual_id: id, books_left: 1 }], manuals: { [id]: MANUAL(id) }, drafts: { [id]: [] } });
  const res = await routes(client).get(ROUTE)!(ctx("platform_support", {}));
  const answer = (await res.json()) as Answer;
  assertEquals(answer.books_left, 0);
  assertEquals(answer.done, true);
  assertEquals(answer.books_done, 1);
  assertEquals(answer.values_changed, 0);
  assert(String(answer.message ?? "").includes("Every book is re-checked"), String(answer.message));
});

Deno.test("one broken book is named and the other books of the batch still go through", async () => {
  const good = book(1);
  const bad = book(2);
  const { client, seen } = fakeDb({
    page: [{ manual_id: good, books_left: 2 }, { manual_id: bad, books_left: 2 }],
    manuals: { [good]: MANUAL(good), [bad]: MANUAL(bad) },
    drafts: { [good]: [], [bad]: [] },
    brokenBooks: [bad],
  });
  const res = await routes(client).get(ROUTE)!(ctx("platform_support", {}));
  assertEquals(res.status, 200);
  const answer = (await res.json()) as Answer;
  assertEquals(answer.books_done, 1);
  assertEquals(answer.failures?.length, 1);
  assertEquals(answer.failures?.[0].book, bad);
  assertEquals(answer.failures?.[0].title, MANUAL(bad).title);
  assert(String(answer.failures?.[0].reason ?? "").includes("could not be read"));
  // The cursor moved past both books: the failed one is never re-read by this walk.
  assertEquals(answer.next_after, bad);
  assertEquals(answer.books_left, 0);
  assertEquals(seen.manuals, [good, bad]);
});

Deno.test("a book that has gone from the library is skipped without an error", async () => {
  const gone = book(4);
  const { client } = fakeDb({ page: [{ manual_id: gone, books_left: 1 }], manuals: { [gone]: null }, drafts: {} });
  const res = await routes(client).get(ROUTE)!(ctx("platform_support", {}));
  const answer = (await res.json()) as Answer;
  assertEquals(res.status, 200);
  assertEquals(answer.books_done, 0);
  assertEquals(answer.failures?.length, 0);
  assertEquals(answer.done, true);
});

Deno.test("an empty page answers done with nothing left, and reads no book", async () => {
  const { client, seen } = fakeDb({ page: [], manuals: {}, drafts: {} });
  const res = await routes(client).get(ROUTE)!(ctx("platform_support", {}));
  const answer = (await res.json()) as Answer;
  assertEquals(answer.books_left, 0);
  assertEquals(answer.done, true);
  assertEquals(seen.manuals, []);
});

Deno.test("a staff reader without catalog.write is refused 403 and starts no walk", async () => {
  const { client, seen } = fakeDb({ page: [{ manual_id: book(1), books_left: 1 }], manuals: {}, drafts: {} });
  const res = await routes(client).get(ROUTE)!(ctx("platform_analyst", {}));
  assertEquals(res.status, 403);
  assertEquals(seen.rpc.length, 0);
  assertEquals(seen.manuals.length, 0);
});

Deno.test("a database that cannot list the books answers 500, not a half-done walk", async () => {
  const client = {
    from: () => {
      throw new Error("unexpected read");
    },
    rpc: () => Promise.resolve({ data: null, error: { message: "the database is busy" } }),
  } as unknown as SupabaseClient;
  const res = await routes(client).get(ROUTE)!(ctx("platform_support", {}));
  assertEquals(res.status, 500);
});
