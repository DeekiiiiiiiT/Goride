/**
 * Step 5c (docs/manuals-self-running-audit.md §5 "Step 5c: older editions", item 1).
 *
 * The owner's rule: the newest edition of the same market that covers a car wins, and an older book stays as evidence.
 * A value the rule set aside (an older edition, or the same lamp printed twice) is DECIDED: it is counted on its own
 * line — never in "wait" — and the run summary says how many it set aside.
 *
 * What is asserted here, from real-shaped answers:
 *   - the classify answer carries the two new facts (the set-aside type and the cars a newer edition decides for);
 *   - the dry run counts set-aside values on their own line, never as waiting and never as a second read;
 *   - the walk says how many it set aside and sends that number to the one run, so the run summary is right;
 *   - a book decided by the worker finishes its run with its own set-aside count.
 *
 * deno test --no-config --node-modules-dir=none --no-lock --no-check -A supabase/functions/_fleet-server/maintenance_manual_decide_step5c.test.ts
 */
import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  addToRun,
  applyWalkBatch,
  classify,
  decideManual,
  dryRun,
  type DecideCounts,
  type DecideDeps,
} from "./maintenance_manual_decide.ts";

const MANUAL = "11111111-1111-4111-8111-111111111111";
const RUN = "44444444-4444-4444-8444-444444444444";

type Args = Record<string, unknown>;

/** One row as public.mm_decide_classify answers it after Step 5c. */
const row = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  spec_row_id: "22222222-2222-4222-8222-222222222222",
  manual_id: MANUAL,
  kind: "fluid",
  spec_key: "coolant_capacity_l",
  value_text: "4.6",
  evidence_page: 12,
  verdict: "wait",
  test: null,
  code: "same_book",
  needs_second_read: false,
  set_aside: false,
  set_aside_kind: null,
  newer_edition_car_ids: null,
  ...over,
});

function fakeClient(state: { classify?: Array<Record<string, unknown>>; walk?: Record<string, unknown>; book?: Record<string, unknown> }) {
  const calls: Array<{ name: string; args: Args }> = [];
  const answer = (name: string, args: Args) => {
    calls.push({ name, args });
    if (name === "mm_decide_classify") return { data: state.classify ?? [], error: null };
    if (name === "mm_decide_run_start") return { data: RUN, error: null };
    if (name === "mm_decide_apply_books") {
      return {
        data: [state.walk ?? { skipped: false, books_done: 1, books_left: 0, next_after: null, approved: 0, waited: 0, second_reads_needed: 0, set_aside: 0, done: true }],
        error: null,
      };
    }
    if (name === "mm_decide_apply_book") {
      return { data: [state.book ?? { skipped: false, approved: 0, waited: 0, second_reads_needed: 0, set_aside: 0 }], error: null };
    }
    return { data: null, error: null };
  };
  const builder = () => {
    const api: Record<string, unknown> = {
      select: () => api,
      eq: () => api,
      in: () => api,
      gt: () => api,
      order: () => api,
      limit: () => api,
      maybeSingle: () => Promise.resolve({ data: null, error: null }),
      then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) =>
        Promise.resolve({ data: [], error: null, count: 0 }).then(ok, bad),
    };
    return api;
  };
  const client = {
    rpc: (name: string, args: Args) => Promise.resolve(answer(name, args)),
    from: () => builder(),
  };
  return { client: client as unknown as SupabaseClient, calls };
}

function deps(client: SupabaseClient): DecideDeps {
  return {
    supabase: client,
    model: "gemini-3.8-flash",
    readPage: async () => ({ specs: [] }),
    pagePdf: async () => new Uint8Array([1]),
    checkGuardsFor: async () => {},
  };
}

Deno.test("5c: the classify answer carries the set-aside type and the cars a newer edition decides for", async () => {
  const covered = "33333333-3333-4333-8333-333333333333";
  const { client } = fakeClient({
    classify: [row({ set_aside: true, set_aside_kind: "newer_edition", newer_edition_car_ids: [covered] })],
  });
  const rows = await classify(deps(client), { manualId: MANUAL });
  assertEquals(rows.length, 1);
  assertEquals(rows[0].set_aside, true);
  assertEquals(rows[0].set_aside_kind, "newer_edition");
  assertEquals(rows[0].newer_edition_car_ids, [covered]);
});

Deno.test("5c: the dry run counts set-aside values on their own line, never as waiting or a second read", async () => {
  const { client, calls } = fakeClient({
    classify: [
      row({ spec_row_id: "1", verdict: "approve", test: "second_book", code: null }),
      row({ spec_row_id: "2", verdict: "second_read", code: "needs_second_read", needs_second_read: true }),
      // An older edition: decided for every car, so the rule set it aside.
      row({ spec_row_id: "3", verdict: "wait", code: "newer_edition", set_aside: true, set_aside_kind: "newer_edition" }),
      row({ spec_row_id: "4", verdict: "wait", code: "newer_edition", set_aside: true, set_aside_kind: "newer_edition", kind: "bulb" }),
      // The same lamp printed twice: also set aside.
      row({ spec_row_id: "5", verdict: "wait", code: "duplicate_row", set_aside: true, set_aside_kind: "duplicate", kind: "bulb" }),
      // A real wait, with its reason.
      row({ spec_row_id: "6", verdict: "wait", code: "cross_book" }),
    ],
  });
  const counts = await dryRun(deps(client));
  assertEquals(counts.setAside, 3, "three values are decided already");
  assertEquals(counts.setAsideOlderEdition, 2);
  assertEquals(counts.setAsideDuplicate, 1);
  assertEquals(counts.waiting, 1, "only the real wait is waiting");
  assertEquals(counts.byCode, { cross_book: 1 });
  assertEquals(counts.approved, 1);
  assertEquals(counts.needsSecondRead, 1);
  // Claude go-live (5 Dec): 40 values a batch (about 9 s on live since Step D), inside the 30 s limit.
  assertEquals(calls[0]?.args.p_limit, 40);
});

Deno.test("5c: the walk reports the set-aside count, and a set-aside value is not in waited", async () => {
  const { client } = fakeClient({
    walk: { skipped: false, books_done: 2, books_left: 0, next_after: null, approved: 3, waited: 4, second_reads_needed: 0, set_aside: 7, done: true },
  });
  const batch = await applyWalkBatch(deps(client), {});
  assertEquals(batch.set_aside, 7);
  assertEquals(batch.waited, 4, "a set-aside value is not in waited");
  assertEquals(batch.done, true);
});

Deno.test("5c: a book the worker decides finishes its run with its own set-aside count", async () => {
  const { client, calls } = fakeClient({
    classify: [row({ verdict: "approve", test: "second_book", code: null })],
    book: { skipped: false, approved: 2, waited: 1, second_reads_needed: 0, set_aside: 5 },
  });
  const counts = await decideManual(deps(client), { manualId: MANUAL, source: "manual", defaultReader: "deepseek" });
  assertEquals(counts.setAside, 5);
  assertEquals(counts.waited, 1, "set-aside values stay out of the wait count");
  const finished = calls.find((c) => c.name === "mm_decide_run_finish");
  assertEquals(finished?.args.p_set_aside, 5);
  assertEquals(finished?.args.p_waited, 1);
});

Deno.test("5c: adding one call's counts sends the set-aside number too", async () => {
  const { client, calls } = fakeClient({});
  const counts: DecideCounts = { approved: 1, waited: 2, secondReads: 0, secondReadsNeeded: 0, setAside: 6, stopped: null };
  await addToRun(deps(client), RUN, counts, false);
  assertEquals(calls[0].name, "mm_decide_run_add");
  assertEquals(calls[0].args.p_set_aside, 6);
});
