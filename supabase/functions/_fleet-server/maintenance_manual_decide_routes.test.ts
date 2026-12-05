/**
 * Step 3 - the decide step's routes.
 *
 * What is asserted here:
 *   - with the switch OFF, "run" refuses and writes nothing at all (the dry run is the only thing allowed);
 *   - the dry run answers the counts and never approves anything;
 *   - with the switch ON, one batch approves what the rule proved and returns the cursor and what is left;
 *   - the undo calls the one undo function for the chosen run;
 *   - turning the switch on is an owner (catalog.govern) action, not a staff write.
 *
 * deno test --no-config --node-modules-dir=none --no-lock supabase/functions/_fleet-server/maintenance_manual_decide_routes.test.ts
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { registerMaintenanceManualRoutes } from "./maintenance_manual_routes.ts";
import { setManualSettingsForTests } from "./maintenance_manual_settings.ts";

const OWNER = "11111111-1111-4111-8111-111111111111";
const ROW_A = "2a2a0000-0000-4000-8000-000000000001";
const ROW_B = "2a2a0000-0000-4000-8000-000000000002";
const CAR = "9a7f0000-0000-4000-8000-000000000001";
const MANUAL = "3b3b0000-0000-4000-8000-000000000001";
const RUN = "4c4c0000-0000-4000-8000-000000000001";

type Args = Record<string, unknown>;

const classifyRow = (id: string, overrides: Record<string, unknown> = {}) => ({
  spec_row_id: id,
  manual_id: MANUAL,
  kind: "fluid",
  spec_key: "coolant_capacity_l",
  value_text: "4.6",
  evidence_page: 10,
  verdict: "approve",
  test: "second_book",
  code: null,
  needs_second_read: false,
  ...overrides,
});

function fakeClient(opts: {
  classify?: Array<Record<string, unknown>>;
  classifyForManual?: Array<Record<string, unknown>>;
  booksPage?: Array<{ manual_id: string; books_left: number }>;
  applyBooks?: (args: Args) => Record<string, unknown>;
  approve?: (args: Args) => Array<Record<string, unknown>>;
  undo?: Array<Record<string, unknown>>;
  rowsLeft?: number;
  /** Step 6 item 3: what the one health function answers. */
  health?: Record<string, unknown> | null;
  healthError?: string | null;
  /** Step 6 item 3: what the count-save function answers. */
  countSaved?: string;
}) {
  const calls: Array<{ name: string; args: Args }> = [];

  const answer = (name: string, args: Args) => {
    calls.push({ name, args });
    if (name === "mm_health") {
      if (opts.healthError) return { data: null, error: { message: opts.healthError } };
      return { data: opts.health ?? null, error: null };
    }
    if (name === "mm_decide_count_save") return { data: opts.countSaved ?? "5e5e0000-0000-4000-8000-000000000001", error: null };
    if (name === "mm_decide_classify") {
      return { data: args.p_manual_id ? opts.classifyForManual ?? [] : opts.classify ?? [], error: null };
    }
    if (name === "mm_draft_books") return { data: opts.booksPage ?? [], error: null };
    if (name === "mm_decide_run_start") return { data: RUN, error: null };
    if (name === "mm_decide_run_finish") return { data: null, error: null };
    if (name === "mm_decide_apply_book") {
      return { data: [{ skipped: false, approved: 0, waited: 0, second_reads_needed: 0, truncated: false }], error: null };
    }
    if (name === "mm_decide_apply_books") {
      const row = opts.applyBooks
        ? opts.applyBooks(args)
        : { skipped: false, books_done: 0, books_left: 0, next_after: null, approved: 0, waited: 0, second_reads_needed: 0, done: true };
      return { data: [row], error: null };
    }
    if (name === "mm_decide_other_book") return { data: [], error: null };
    if (name === "mm_decide_reasons") return { data: [], error: null };
    if (name === "mm_decide_undo") return { data: opts.undo ?? [{ rows_returned: 0, values_restored: 0 }], error: null };
    if (name === "maintenance_manual_spec_approve") {
      return { data: opts.approve ? opts.approve(args) : [{ refused_reason: null }], error: null };
    }
    return { data: null, error: null };
  };

  const builder = (table: string, filters: Record<string, unknown>, columns: string, head: boolean) => {
    const api: Record<string, unknown> = {
      select(_columns?: string, o?: { count?: string; head?: boolean }) {
        return builder(table, filters, _columns ?? columns, o?.head === true);
      },
      eq(column: string, value: unknown) {
        filters[column] = value;
        return api;
      },
      in(column: string, values: unknown) {
        filters[column] = values;
        return api;
      },
      gt(column: string, value: unknown) {
        filters[`gt:${column}`] = value;
        return api;
      },
      is(column: string, value: unknown) {
        filters[`is:${column}`] = value;
        return api;
      },
      order() {
        return api;
      },
      limit() {
        return api;
      },
      maybeSingle() {
        // An open walk run answers its id (step 3: one run for the whole walk).
        if (table === "mm_decide_run" && filters.id === RUN) return Promise.resolve({ data: { id: RUN }, error: null });
        return Promise.resolve({ data: null, error: null });
      },
      then(onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) {
        let result: { data: unknown; error: null; count?: number } = { data: [], error: null };
        if (table === "maintenance_manual_spec_row" && head) {
          result = { data: null, error: null, count: opts.rowsLeft ?? 0 };
        } else if (table === "maintenance_manual_spec_row") {
          const ids = Array.isArray(filters.id) ? (filters.id as string[]) : [];
          result = { data: ids.map((id) => ({ id, version_ids: [CAR], status: "draft" })), error: null };
        }
        return Promise.resolve(result).then(onFulfilled, onRejected);
      },
    };
    return api;
  };

  const client = {
    rpc(name: string, args: Args) {
      return Promise.resolve(answer(name, { ...args }));
    },
    from(table: string) {
      return builder(table, {}, "", false);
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

function ctx(role: string, body: unknown = {}, query: Record<string, string> = {}): Context {
  return {
    get: (key: string) =>
      key === "rbacUser" ? { userId: OWNER, resolvedRole: role, rawRole: role, organizationId: "org-1" } : undefined,
    json: (b: unknown, status?: number) => new Response(JSON.stringify(b), { status: status ?? 200 }),
    req: {
      header: () => `Bearer x.${btoa(JSON.stringify({ aal: "aal2" }))}.y`,
      json: () => Promise.resolve(body),
      query: (k: string) => query[k] ?? "",
      param: () => "",
    },
  } as unknown as Context;
}

Deno.test("with the switch OFF, run refuses and writes nothing at all", async () => {
  setManualSettingsForTests({ manual_reader: "deepseek", auto_approve: false });
  const { client, calls } = fakeClient({});
  const res = await routes(client).get("POST /maintenance-manuals/decide/run")!(ctx("platform_owner"));
  assertEquals(res.status, 400);
  const answer = (await res.json()) as { error?: string; auto_approve?: boolean };
  assertEquals(answer.auto_approve, false);
  assert(String(answer.error ?? "").includes("off"));
  // No classify, no approve, no second read, no run: the database was not touched.
  assertEquals(calls.length, 0, JSON.stringify(calls));
  setManualSettingsForTests(null);
});

Deno.test("the dry run counts what the rule would approve and writes nothing", async () => {
  setManualSettingsForTests({ manual_reader: "deepseek", auto_approve: false });
  const { client, calls } = fakeClient({
    classify: [
      classifyRow(ROW_A),
      classifyRow(ROW_B, { verdict: "wait", test: null, code: "cross_book" }),
    ],
  });
  const res = await routes(client).get("GET /maintenance-manuals/decide/dry-run")!(ctx("platform_support"));
  assertEquals(res.status, 200);
  const answer = (await res.json()) as { rows?: number; approved?: number; secondBook?: number; waiting?: number; byCode?: Record<string, number>; needsSecondRead?: number };
  assertEquals(answer.rows, 2);
  assertEquals(answer.approved, 1);
  assertEquals(answer.secondBook, 1);
  assertEquals(answer.waiting, 1);
  assertEquals(answer.byCode?.cross_book, 1);
  assertEquals(answer.needsSecondRead, 0);
  assertEquals(calls.filter((c) => c.name === "maintenance_manual_spec_approve").length, 0);
  assertEquals(calls.filter((c) => c.name === "mm_second_read_save").length, 0);
  setManualSettingsForTests(null);
});

Deno.test("with the switch ON, one walk call decides a few books in ONE database call and says what is left", async () => {
  setManualSettingsForTests({ manual_reader: "deepseek", auto_approve: true });
  const { client, calls } = fakeClient({
    applyBooks: (args) => {
      assertEquals(args.p_book_limit, 3);
      assertEquals(args.p_run_id, null, "the first call opens the walk's run inside SQL");
      return { skipped: false, run_id: RUN, books_done: 3, books_left: 0, next_after: MANUAL, approved: 2, waited: 1, second_reads_needed: 0, done: true };
    },
  });
  const res = await routes(client).get("POST /maintenance-manuals/decide/run")!(ctx("platform_owner"));
  assertEquals(res.status, 200);
  const answer = (await res.json()) as { books_done?: number; approved?: number; waited?: number; second_reads_needed?: number; books_left?: number; next_after?: string; done?: boolean; message?: string };
  assertEquals(answer.books_done, 3);
  assertEquals(answer.books_left, 0);
  assertEquals(answer.approved, 2);
  assertEquals(answer.waited, 1);
  assertEquals(answer.next_after, MANUAL);
  assertEquals(answer.done, true);
  assert(String(answer.message ?? "").includes("Every waiting book has been decided"), String(answer.message));

  // The walk is ONE SQL call for the batch: no per-row classify, no per-row approve, no second read, no JS run.
  const names = calls.map((c) => c.name);
  assertEquals(names.filter((n) => n === "mm_decide_apply_books").length, 1);
  assertEquals(names.filter((n) => n === "mm_decide_classify").length, 0);
  assertEquals(names.filter((n) => n === "maintenance_manual_spec_approve").length, 0);
  assertEquals(names.filter((n) => n === "mm_second_read_save").length, 0);
  assertEquals(names.filter((n) => n === "mm_decide_run_start").length, 0);
  // ONE run for the walk: opened inside the SQL call and passed back to the screen.
  assertEquals((answer as { run_id?: string }).run_id, RUN);
  setManualSettingsForTests(null);
});

Deno.test("step 5c: the walk route reports the set-aside values apart from the waits", async () => {
  setManualSettingsForTests({ manual_reader: "deepseek", auto_approve: true });
  const { client } = fakeClient({
    applyBooks: () => ({
      skipped: false,
      run_id: RUN,
      books_done: 1,
      books_left: 0,
      next_after: MANUAL,
      approved: 2,
      waited: 1,
      second_reads_needed: 0,
      set_aside: 7,
      done: true,
    }),
  });
  const res = await routes(client).get("POST /maintenance-manuals/decide/run")!(ctx("platform_owner"));
  assertEquals(res.status, 200);
  const answer = (await res.json()) as { set_aside?: number; waited?: number; message?: string };
  assertEquals(answer.set_aside, 7);
  assertEquals(answer.waited, 1, "a set-aside value is not in the wait count");
  assert(String(answer.message ?? "").includes("set aside"), String(answer.message));
  assert(!String(answer.message ?? "").includes("8 wait"), String(answer.message));
  setManualSettingsForTests(null);
});

Deno.test("a later walk call carries the same run and cursor: no new run", async () => {
  setManualSettingsForTests({ manual_reader: "deepseek", auto_approve: true });
  const MANUAL_2 = "3b3b0000-0000-4000-8000-000000000002";
  const { client, calls } = fakeClient({
    applyBooks: (args) => {
      assertEquals(args.p_run_id, RUN);
      assertEquals(args.p_after, MANUAL);
      return { skipped: false, run_id: RUN, books_done: 2, books_left: 5, next_after: MANUAL_2, approved: 1, waited: 0, second_reads_needed: 1, done: false };
    },
  });
  const res = await routes(client).get("POST /maintenance-manuals/decide/run")!(
    ctx("platform_owner", { after: MANUAL, run_id: RUN }),
  );
  assertEquals(res.status, 200);
  const answer = (await res.json()) as { run_id?: string; books_left?: number; done?: boolean; second_reads_needed?: number };
  assertEquals(answer.run_id, RUN);
  assertEquals(answer.books_left, 5);
  assertEquals(answer.done, false);
  assertEquals(answer.second_reads_needed, 1);
  const names = calls.map((c) => c.name);
  assertEquals(names.filter((n) => n === "mm_decide_run_start").length, 0);
  setManualSettingsForTests(null);
});

Deno.test("a second decide skips: the walk says so and writes nothing", async () => {
  setManualSettingsForTests({ manual_reader: "deepseek", auto_approve: true });
  const { client, calls } = fakeClient({
    applyBooks: () => ({ skipped: true, books_done: 0, books_left: 0, next_after: null, approved: 0, waited: 0, second_reads_needed: 0, done: false }),
  });
  const res = await routes(client).get("POST /maintenance-manuals/decide/run")!(ctx("platform_owner"));
  assertEquals(res.status, 200);
  const answer = (await res.json()) as { skipped?: boolean; done?: boolean; books_done?: number; message?: string };
  assertEquals(answer.skipped, true);
  assertEquals(answer.done, false);
  assertEquals(answer.books_done, 0);
  assert(String(answer.message ?? "").includes("Another decide"), String(answer.message));
  // No run was started by a call that wrote nothing.
  assertEquals(calls.filter((c) => c.name === "mm_decide_run_start").length, 0);
  setManualSettingsForTests(null);
});

Deno.test("undo calls the one undo function for the chosen run and reports what came back", async () => {
  setManualSettingsForTests({ manual_reader: "deepseek", auto_approve: true });
  const { client, calls } = fakeClient({ undo: [{ rows_returned: 3, values_restored: 4 }] });
  const res = await routes(client).get("POST /maintenance-manuals/decide/undo")!(
    ctx("platform_owner", { run_id: RUN }),
  );
  assertEquals(res.status, 200);
  const answer = (await res.json()) as { rows_returned?: number; values_restored?: number; message?: string };
  assertEquals(answer.rows_returned, 3);
  assertEquals(answer.values_restored, 4);
  assert(String(answer.message ?? "").includes("Put back 4"));
  const undo = calls.find((c) => c.name === "mm_decide_undo");
  assert(undo);
  assertEquals(undo.args.p_run_id, RUN);
  setManualSettingsForTests(null);
});

Deno.test("undo needs a real run id", async () => {
  setManualSettingsForTests({ manual_reader: "deepseek", auto_approve: true });
  const { client, calls } = fakeClient({});
  const res = await routes(client).get("POST /maintenance-manuals/decide/undo")!(
    ctx("platform_owner", { run_id: "not-a-run" }),
  );
  assertEquals(res.status, 400);
  assertEquals(calls.filter((c) => c.name === "mm_decide_undo").length, 0);
  setManualSettingsForTests(null);
});

Deno.test("the switch is an owner action: staff may read it, only the owner may turn it on", async () => {
  setManualSettingsForTests({ manual_reader: "deepseek", auto_approve: false });
  const staff = fakeClient({});
  const read = await routes(staff.client).get("GET /maintenance-manuals/decide/settings")!(ctx("platform_support"));
  assertEquals(read.status, 200);
  assertEquals(((await read.json()) as { auto_approve?: boolean }).auto_approve, false);

  const denied = await routes(staff.client).get("POST /maintenance-manuals/decide/settings")!(
    ctx("platform_support", { auto_approve: true }),
  );
  assertEquals(denied.status, 403);

  const owner = fakeClient({});
  const saved = await routes(owner.client).get("POST /maintenance-manuals/decide/settings")!(
    ctx("platform_owner", { auto_approve: true }),
  );
  assertEquals(saved.status, 200);
  assertEquals(((await saved.json()) as { auto_approve?: boolean }).auto_approve, true);
  setManualSettingsForTests(null);
});

Deno.test("the run route needs a boolean switch value, not a lookalike", async () => {
  setManualSettingsForTests({ manual_reader: "deepseek", auto_approve: false });
  const { client } = fakeClient({});
  const res = await routes(client).get("POST /maintenance-manuals/decide/settings")!(
    ctx("platform_owner", { auto_approve: "yes" }),
  );
  assertEquals(res.status, 400);
  setManualSettingsForTests(null);
});

/* Step 6 item 3: the car library's one health answer, passed on and never added up here. */

const HEALTH = {
  books: { waiting: 3, checked: 115, reading: 0 },
  to_decide: { count: 2, oldest_at: "2026-12-04T16:44:00Z", marked: 2, older_rule: 0 },
  pages: { failed: 0, stuck: 0, queued: 0, empty: 1244, empty_with_figure_words: 0, maybe_missed: 0, failed_books: [], stuck_books: [] },
  worker: { last_ran_at: "2026-12-04T17:30:00Z", stopped: null },
  last_run: null,
  car_match_stalled: 0,
  second_read: [],
  count: null,
};

Deno.test("step 6 item 3: the health route asks the one function and passes its answer on unchanged", async () => {
  const { client, calls } = fakeClient({ health: HEALTH });
  const res = await routes(client).get("GET /maintenance-manuals/health")!(ctx("platform_support"));
  assertEquals(res.status, 200);
  const answer = (await res.json()) as { health?: typeof HEALTH };
  assertEquals(answer.health, HEALTH);
  // One call: the edge function adds nothing up, and reads no other table.
  assertEquals(calls.map((c) => c.name), ["mm_health"]);
});

Deno.test("step 6 item 3: the health route refuses a person who is not staff, and says so when it fails", async () => {
  const denied = await routes(fakeClient({ health: HEALTH }).client)
    .get("GET /maintenance-manuals/health")!(ctx("driver"));
  assertEquals(denied.status, 403);

  const broken = await routes(fakeClient({ healthError: "function public.mm_health() does not exist" }).client)
    .get("GET /maintenance-manuals/health")!(ctx("platform_support"));
  assertEquals(broken.status, 500);
  assertEquals(((await broken.json()) as { error?: string }).error?.includes("mm_health"), true);
});

Deno.test("step 6 item 3: a finished count is saved with whole figures only, and its reasons", async () => {
  const { client, calls } = fakeClient({});
  const res = await routes(client).get("POST /maintenance-manuals/decide/count")!(
    ctx("platform_owner", {
      rows: 2915,
      would_approve: 13,
      waiting: 1555,
      set_aside: 1107,
      by_code: { newer_edition: 1107, second_book: -4, nonsense: "many" },
    }),
  );
  assertEquals(res.status, 200);
  assertEquals(((await res.json()) as { saved?: boolean }).saved, true);
  const saved = calls.find((c) => c.name === "mm_decide_count_save")!.args;
  assertEquals(saved.p_rows, 2915);
  assertEquals(saved.p_waiting, 1555);
  // A negative or non-numeric reason is dropped, never stored as a count.
  assertEquals(saved.p_by_code, { newer_edition: 1107 });
});

Deno.test("step 6 item 3: saving a count is an owner action, not a staff write", async () => {
  const { client, calls } = fakeClient({});
  const res = await routes(client).get("POST /maintenance-manuals/decide/count")!(
    ctx("platform_support", { rows: 10, waiting: 8, by_code: { newer_edition: 8 } }),
  );
  assertEquals(res.status, 403);
  assertEquals(calls.filter((c) => c.name === "mm_decide_count_save").length, 0);
});
