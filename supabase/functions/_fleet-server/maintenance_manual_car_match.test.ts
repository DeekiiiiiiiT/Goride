/**
 * A car picks up its books (29 Nov 2026): what one book does for a car that was added to the catalogue.
 *
 * The case that started it: the C-HR 2018 US book, every value set aside because the catalogue had no US C-HR.
 *
 * deno test --no-check supabase/functions/_fleet-server/maintenance_manual_car_match.test.ts
 */
import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  planCarMatch,
  runCarMatchQueue,
  toSetAsideKind,
  writeApprovedValues,
  type CarMatchResult,
  type MatchSpec,
} from "./maintenance_manual_car_match.ts";
import type { SpecVersion } from "./maintenance_manual_specs_prompt.ts";

const car = (id: string, market: string, engineCode = "3ZR-FAE"): SpecVersion => ({
  id,
  label: `C-HR ${engineCode} ${market}`,
  yearFrom: 2018,
  yearTo: 2019,
  monthFrom: null,
  monthTo: null,
  drivetrain: "2WD",
  engineType: "Petrol",
  engineCode,
  trim: null,
  transmission: "CVT",
  market,
});

const spec = (id: string, over: Partial<MatchSpec> = {}): MatchSpec => ({
  id,
  kind: "fluid",
  key: "engine_oil_capacity_l",
  value: { value: "3.9", unit: "L" },
  applies_to: null,
  status: "rejected",
  version_ids: [],
  set_aside_kind: "no_car",
  draft_note: null,
  reject_reason: "US 2.0 edition: the catalogue has no US-market C-HR, so this stays in the book as evidence.",
  ...over,
});

const US_BOOK = { engineCodes: ["3ZR-FAE"], market: "US", marketGate: true };

Deno.test("a US car added: the US book's 'no car' values come back with it ticked", () => {
  const plan = planCarMatch([spec("oil"), spec("bulb", { kind: "bulb", key: "headlight_low" })], [car("jp1", "JP"), car("us1", "US")], US_BOOK, "us1");
  assertEquals(plan.reopen.map((r) => r.spec.id), ["oil", "bulb"]);
  assertEquals(plan.write, []);
});

Deno.test("a JP car added: the US book gives it nothing", () => {
  const plan = planCarMatch([spec("oil")], [car("jp1", "JP"), car("jp2", "JP")], US_BOOK, "jp2");
  assertEquals(plan.reopen, []);
});

Deno.test("a car with another engine: nothing, the book is for the 3ZR-FAE", () => {
  const plan = planCarMatch([spec("oil")], [car("us2", "US", "8NR-FTS")], US_BOOK, "us2");
  assertEquals(plan.reopen, []);
});

Deno.test("values set aside for good reasons never come back", () => {
  const plan = planCarMatch(
    [spec("np", { set_aside_kind: "not_printed" }), spec("own", { set_aside_kind: "other" }), spec("old", { set_aside_kind: null })],
    [car("us1", "US")],
    US_BOOK,
    "us1",
  );
  assertEquals(plan.reopen, []);
});

Deno.test("approved values are written to the new car, once", () => {
  const approved = spec("oil", { status: "active", set_aside_kind: null, version_ids: ["us1"] });
  const plan = planCarMatch([approved], [car("us1", "US"), car("us2", "US")], US_BOOK, "us2");
  assertEquals(plan.write.map((s) => s.id), ["oil"]);
  // Already on the car: nothing to do (running twice changes nothing).
  assertEquals(planCarMatch([{ ...approved, version_ids: ["us1", "us2"] }], [car("us1", "US"), car("us2", "US")], US_BOOK, "us2").write, []);
});

Deno.test("a book with waiting values places them again", () => {
  const plan = planCarMatch([spec("w", { status: "draft", set_aside_kind: null })], [car("us1", "US")], US_BOOK, "us1");
  assertEquals(plan.retick, true);
});

Deno.test("the set-aside type the screen sends is checked", () => {
  assertEquals(toSetAsideKind("no_car"), "no_car");
  assertEquals(toSetAsideKind("newer_edition"), "newer_edition");
  assertEquals(toSetAsideKind("drop table"), "other");
  assertEquals(toSetAsideKind(undefined), "other");
});

// ---------------------------------------------------------------------------
// BU-ENG-16 (code review, 29 Nov): a failed write is never silently dropped, and one value goes on one more car
// in one database step. The row's own state (its other cars, status, verified_by / verified_at, the history line
// naming the worker) is the database function's job; the live check of it is in
// docs/manuals_car_match_extend_LIVE_apply.sql / the BU-ENG-16 audit entry.
// ---------------------------------------------------------------------------

/** The queue table with one row per car, as the worker sees it: every write it is asked to make is recorded. */
function fakeQueue(rows: Array<{ vehicle_catalog_id: string; queued_at: string; attempts: number }>) {
  const state = rows.map((r) => ({ ...r, last_error: null as string | null }));
  const writes: string[] = [];
  const client = {
    from(table: string) {
      if (table !== "maintenance_manual_car_match") throw new Error(`unexpected table ${table}`);
      return {
        select: () => ({
          lt: () => ({
            order: () => ({
              limit: () => Promise.resolve({ data: state.filter((r) => r.attempts < 5).map((r) => ({ ...r })), error: null }),
            }),
          }),
        }),
        update(patch: { attempts: number; last_error: string | null }) {
          writes.push("update");
          return {
            eq: (_column: string, _value: string) => ({
              eq: (_column2: string, queuedAt: string) => {
                for (const r of state) if (r.queued_at === queuedAt) Object.assign(r, patch);
                return Promise.resolve({ error: null });
              },
            }),
          };
        },
        delete() {
          writes.push("delete");
          return {
            eq: (_column: string, _value: string) => ({
              eq: (_column2: string, queuedAt: string) => {
                const at = state.findIndex((r) => r.queued_at === queuedAt);
                if (at >= 0) state.splice(at, 1);
                return Promise.resolve({ error: null });
              },
            }),
          };
        },
      };
    },
  };
  return { client: client as unknown as SupabaseClient, state, writes };
}

const matched = (carId: string, over: Partial<CarMatchResult> = {}): CarMatchResult => ({
  car_id: carId,
  books: 1,
  written: 0,
  reopened: 0,
  reticked: 0,
  failures: [],
  ...over,
});

Deno.test("BU-ENG-16: a failed write keeps the car queued with a reason, and the next run finishes it", async () => {
  const q = fakeQueue([{ vehicle_catalog_id: "car-1", queued_at: "2026-11-29T18:00:00Z", attempts: 0 }]);
  let first = true;
  const match = (carId: string) => {
    if (first) {
      first = false;
      return Promise.resolve(matched(carId, { failures: ["engine_oil_capacity_l: permission denied for function"] }));
    }
    return Promise.resolve(matched(carId, { written: 1 }));
  };

  const one = await runCarMatchQueue(q.client, { match });
  assertEquals(one.retrying, 1);
  assertEquals(one.written, 0);
  assertEquals(q.state.length, 1, "a failed write must not clear the queue");
  assertEquals(q.state[0].attempts, 1);
  assertEquals(q.state[0].last_error, "engine_oil_capacity_l: permission denied for function");

  // The next minute: the same car is still there, the write works, and only then is the queue emptied.
  const two = await runCarMatchQueue(q.client, { match });
  assertEquals(two.written, 1);
  assertEquals(two.retrying, 0);
  assertEquals(q.state.length, 0);
});

Deno.test("BU-ENG-16: after 5 tries the car is left alone (the same rule as before)", async () => {
  const q = fakeQueue([{ vehicle_catalog_id: "car-1", queued_at: "2026-11-29T18:00:00Z", attempts: 5 }]);
  const run = await runCarMatchQueue(q.client, { match: () => Promise.resolve(matched("car-1")) });
  assertEquals(run.cars, 0, "a car at 5 attempts is not tried again");
  assertEquals(q.state[0].attempts, 5);
});

Deno.test("BU-ENG-16: a car that stayed clean leaves the queue without a reason", async () => {
  const q = fakeQueue([{ vehicle_catalog_id: "car-1", queued_at: "2026-11-29T18:00:00Z", attempts: 0 }]);
  const run = await runCarMatchQueue(q.client, { match: (carId) => Promise.resolve(matched(carId, { reopened: 2, reticked: 3 })) });
  assertEquals(run.reopened, 2);
  assertEquals(run.reticked, 3);
  assertEquals(q.state, []);
});

Deno.test("BU-ENG-16: one value, one database step — a failure writes nothing else", async () => {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const client = {
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      return Promise.resolve({ error: { message: "permission denied for function" } });
    },
    from: () => {
      throw new Error("the worker must not write the row itself");
    },
  } as unknown as SupabaseClient;

  const out = await writeApprovedValues(client, [spec("oil", { status: "active", version_ids: ["us1"] })], "us2");
  assertEquals(calls.map((c) => c.name), ["maintenance_manual_car_match_extend"]);
  assertEquals(calls[0].args, { p_spec_id: "oil", p_car_id: "us2" });
  assertEquals(out.written, 0);
  assertEquals(out.failures, ["engine_oil_capacity_l: permission denied for function"]);
});

Deno.test("BU-ENG-16: a newer edition that covers the car is a skip, never a failure", async () => {
  const client = {
    rpc: () => Promise.resolve({ error: { message: "a newer edition already gives this figure for that car: the 2019 book." } }),
  } as unknown as SupabaseClient;
  const out = await writeApprovedValues(client, [spec("oil", { status: "active", version_ids: ["us1"] })], "us2");
  assertEquals(out, { written: 0, failures: [] });
});

Deno.test("BU-ENG-16: a newer-edition skip leaves no failure, so the car leaves the queue", async () => {
  // The real writing path: the database refuses because a newer edition covers the car.
  const client = {
    rpc: () => Promise.resolve({ error: { message: "a newer edition already gives this figure for that car: the 2019 book." } }),
  } as unknown as SupabaseClient;
  const q = fakeQueue([{ vehicle_catalog_id: "car-1", queued_at: "2026-11-29T18:00:00Z", attempts: 0 }]);
  const run = await runCarMatchQueue(q.client, {
    match: async (carId) => {
      const wrote = await writeApprovedValues(client, [spec("oil", { status: "active", version_ids: ["us1"] })], carId);
      return matched(carId, wrote);
    },
  });
  assertEquals(run.retrying, 0);
  assertEquals(run.written, 0);
  assertEquals(q.state, [], "the expected skip must not keep a car queued for ever");
});

Deno.test("BU-ENG-16: every written car is counted, and the row is never touched by the worker", async () => {
  let touched = 0;
  let calls = 0;
  const client = {
    rpc: () => {
      calls += 1;
      return Promise.resolve({ error: null });
    },
    from: () => {
      touched += 1;
      throw new Error("the worker must not write the row itself");
    },
  } as unknown as SupabaseClient;
  const out = await writeApprovedValues(client, [spec("a", { status: "active" }), spec("b", { status: "active" })], "us2");
  assertEquals(out, { written: 2, failures: [] });
  assertEquals(calls, 2);
  assertEquals(touched, 0, "no draft → approve dance, no version_ids update from the worker");
});
