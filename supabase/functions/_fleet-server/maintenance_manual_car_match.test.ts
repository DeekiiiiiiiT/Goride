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
  repointMergedValueLinks,
  resolveMergedCarId,
  runCarMatchQueue,
  toSetAsideKind,
  writeApprovedValues,
  type CarMatchResult,
  type MatchSpec,
} from "./maintenance_manual_car_match.ts";
import type { SpecVersion } from "./maintenance_manual_specs_prompt.ts";
import {
  engineTypeProofs,
  fuelToEngineType,
  marketProofs,
  planMissingBuilds,
  rowEngineType,
  type BookFacts,
  type ProofCar,
} from "./maintenance_manual_cars.ts";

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

Deno.test("R5-07: an approved option figure ('with rear heater') reaches a car added after it was approved", () => {
  const n04c = (id: string): SpecVersion => ({ ...car(id, "JP", "N04C"), label: `Dyna N04C ${id}`, engineType: "Diesel" });
  const book = { engineCodes: ["N04C"], market: "JP", marketGate: true };
  const coolant = (id: string, value: string, appliesTo: string) =>
    spec(id, {
      key: "coolant_capacity_l",
      value: { value, unit: "L" },
      applies_to: appliesTo,
      status: "active",
      set_aside_kind: null,
      reject_reason: null,
      version_ids: ["old"],
    });
  const plan = planCarMatch(
    [coolant("with", "15.2", "N04C, with rear heater"), coolant("without", "14.2", "N04C, without rear heater")],
    [n04c("old"), n04c("new")],
    book,
    "new",
  );
  assertEquals(plan.write.map((s) => s.id).sort(), ["with", "without"]);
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

Deno.test("step 5c: a car a newer edition decides for is never written, never offered and never retried", async () => {
  // The decide step keeps those cars on the row as evidence (newer_edition_car_ids) and never writes them.
  const approved = spec("oil", { status: "active", set_aside_kind: null, version_ids: ["us1"], newer_edition_car_ids: ["us2"] });
  const other = spec("cool", { status: "active", set_aside_kind: null, version_ids: ["us1"] });
  const plan = planCarMatch([approved, other], [car("us1", "US"), car("us2", "US")], US_BOOK, "us2");
  assertEquals(plan.write.map((s) => s.id), ["cool"], "only the value the newer edition does not decide for is written");

  // A set-aside value covered by the newer edition is not reopened for that car either.
  const covered = spec("side", { set_aside_kind: "newer_edition", newer_edition_car_ids: ["us2"] });
  assertEquals(planCarMatch([covered], [car("us1", "US"), car("us2", "US")], US_BOOK, "us2").reopen, []);

  // And the write path never asks the database for a refusal it already knows (no retry, no stall).
  const calls: string[] = [];
  const client = {
    rpc: (name: string) => {
      calls.push(name);
      return Promise.resolve({ error: null });
    },
  } as unknown as SupabaseClient;
  const out = await writeApprovedValues(client, [approved], "us2");
  assertEquals(calls, []);
  assertEquals(out, { written: 0, failures: [] });
});

// ---------------------------------------------------------------------------
// BU-ENG-16 (code review, 29 Nov): a failed write is never silently dropped, and one value goes on one more car
// in one database step. The row's own state (its other cars, status, verified_by / verified_at, the history line
// naming the worker) is the database function's job; the live check of it is in
// docs/manuals_car_match_extend_LIVE_apply.sql / the BU-ENG-16 audit entry.
// ---------------------------------------------------------------------------

/** The queue table with one row per car, as the worker sees it: every write it is asked to make is recorded. */
type FakeQueueRow = {
  vehicle_catalog_id: string;
  queued_at: string;
  attempts: number;
  vehicle_catalog?: { id: string; merged_into_id: string | null; status: string } | null;
};

function fakeQueue(
  rows: FakeQueueRow[],
  cars: Record<string, { id: string; merged_into_id: string | null; status: string }> = {},
) {
  const state = rows.map((r) => ({ ...r, last_error: null as string | null }));
  const writes: string[] = [];
  const client = {
    from(table: string) {
      if (table === "vehicle_catalog" || table === "vehicle_catalog_live") {
        return {
          select: () => ({
            eq: (_column: string, id: string) => ({
              maybeSingle: () => Promise.resolve({ data: cars[id] ?? null, error: null }),
            }),
          }),
        };
      }
      if (table !== "maintenance_manual_car_match") throw new Error(`unexpected table ${table}`);
      return {
        select: () => ({
          lt: () => ({
            order: () => ({
              limit: () => Promise.resolve({ data: state.filter((r) => r.attempts < 5).map((r) => ({ ...r })), error: null }),
            }),
          }),
        }),
        upsert(row: { vehicle_catalog_id: string; queued_at: string; attempts: number; last_error: string | null }) {
          writes.push("upsert");
          if (!state.some((r) => r.vehicle_catalog_id === row.vehicle_catalog_id)) {
            state.push({ ...row });
          }
          return Promise.resolve({ error: null });
        },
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

Deno.test("step 7 item 5: the words on a value excluding the car is a skip, never a failure", async () => {
  const client = {
    rpc: () => Promise.resolve({
      error: { message: "the words on this value exclude that car: the catalogue records it as 4WD, so the differential_oil_grade figure is another car's figure" },
    }),
  } as unknown as SupabaseClient;
  const out = await writeApprovedValues(client, [spec("oil", { status: "active", version_ids: ["us1"] })], "us2");
  assertEquals(out, { written: 0, failures: [] });
});

Deno.test("step 7 item 5: an excluded car leaves the queue instead of being tried every minute", async () => {
  const client = {
    rpc: () => Promise.resolve({
      error: { message: "the words on this value exclude that car: the catalogue records it as 4WD" },
    }),
  } as unknown as SupabaseClient;
  const q = fakeQueue([{ vehicle_catalog_id: "car-1", queued_at: "2026-12-04T18:00:00Z", attempts: 0 }]);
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

// ---------------------------------------------------------------------------
// BU-ENG-63: a merged car is never worked on; its queue row and its value links go to the kept car.
// ---------------------------------------------------------------------------

Deno.test("BU-ENG-63: merged_into_id is followed to the end of the chain", async () => {
  const chain: Record<string, { id: string; merged_into_id: string | null }> = {
    old: { id: "old", merged_into_id: "mid" },
    mid: { id: "mid", merged_into_id: "kept" },
    kept: { id: "kept", merged_into_id: null },
  };
  const client = {
    from: () => ({
      select: () => ({
        eq: (_column: string, id: string) => ({
          maybeSingle: () => Promise.resolve({ data: chain[id] ?? null, error: null }),
        }),
      }),
    }),
  } as unknown as SupabaseClient;
  assertEquals(await resolveMergedCarId(client, "old"), "kept");
  assertEquals(await resolveMergedCarId(client, "kept"), "kept");
  assertEquals(await resolveMergedCarId(client, "missing"), "missing");
});

Deno.test("BU-ENG-63: a queue row on a retired car moves to the kept car, and is never matched on the copy", async () => {
  const q = fakeQueue(
    [{
      vehicle_catalog_id: "old",
      queued_at: "2026-12-01T20:00:00Z",
      attempts: 0,
      vehicle_catalog: { id: "old", merged_into_id: "kept", status: "retired" },
    }],
    {
      old: { id: "old", merged_into_id: "kept", status: "retired" },
      kept: { id: "kept", merged_into_id: null, status: "active" },
    },
  );
  let matchedCar = "";
  const run = await runCarMatchQueue(q.client, {
    match: (carId) => {
      matchedCar = carId;
      return Promise.resolve(matched(carId));
    },
  });
  assertEquals(matchedCar, "", "the retired car is never matched");
  assertEquals(run.cars, 0);
  assertEquals(q.state.map((r) => r.vehicle_catalog_id), ["kept"], "the kept car is queued once");
});

Deno.test("BU-ENG-63: a value link left on a merged car is repointed at the kept car, and its value is untouched", async () => {
  const rows = [
    { id: "r1", version_ids: ["old", "x"] },
    { id: "r2", version_ids: ["x"] },
  ];
  const updates: Array<{ id: string; next: string[] }> = [];
  const client = {
    from(table: string) {
      if (table === "vehicle_catalog" || table === "vehicle_catalog_live") {
        return {
          select: () => ({
            eq: (_column: string, _id: string) => Promise.resolve({ data: [{ id: "old" }], error: null }),
          }),
        };
      }
      if (table !== "maintenance_manual_spec_row") throw new Error(`unexpected table ${table}`);
      return {
        select: () => ({
          overlaps: (_column: string, _ids: string[]) => Promise.resolve({ data: rows, error: null }),
        }),
        update(patch: { version_ids: string[] }) {
          return {
            eq: (_column: string, id: string) => {
              updates.push({ id, next: patch.version_ids });
              return Promise.resolve({ error: null });
            },
          };
        },
      };
    },
  } as unknown as SupabaseClient;
  const changed = await repointMergedValueLinks(client, "kept");
  assertEquals(changed, 1);
  assertEquals(updates, [{ id: "r1", next: ["kept", "x"] }]);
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

// ---------------------------------------------------------------------------
// Step 5a (docs/manuals-self-running-audit.md §5): cars and markets from the book
// ---------------------------------------------------------------------------

const book = (over: Partial<BookFacts> = {}): BookFacts => ({
  id: "book-1",
  make: "Toyota",
  model: "Dyna",
  market: "JP",
  title: "Toyota Dyna 2014 owner's manual",
  model_codes: ["XZU605"],
  engine_codes: ["N04C"],
  type_codes: null,
  year_from: 2011,
  year_to: 2016,
  month_from: 1,
  month_to: 12,
  ...over,
});

const proofCar = (over: Partial<ProofCar> = {}): ProofCar => ({
  id: "car-1",
  make: "Toyota",
  model: "Dyna",
  chassis_code: "XZU605",
  engine_code: "N04C",
  engine_type: null,
  market: null,
  market_source: null,
  drivetrain: "2WD",
  ...over,
});

Deno.test("5a-1: the model code AND the engine code prove the market", () => {
  const proofs = marketProofs(book(), [proofCar()]);
  assertEquals(proofs.length, 1);
  assertEquals(proofs[0].market, "JP");
  // The evidence names the printed code, the engine, the book and the page (the cover when no 型式 row printed one).
  assertEquals(proofs[0].evidence.includes("型式 XZU605, N04C"), true);
  assertEquals(proofs[0].evidence.includes("Toyota Dyna 2014 owner's manual"), true);
  assertEquals(proofs[0].evidence.includes("the cover"), true);
});

Deno.test("5a-2 / 5a-3: the code alone, or the engine alone, proves nothing", () => {
  assertEquals(marketProofs(book(), [proofCar({ engine_code: "1KD-FTV" })]), []);
  assertEquals(marketProofs(book(), [proofCar({ chassis_code: "KDH201V" })]), []);
  // A car with no engine code on record is never proven: "the car's engine code is one the book prints" needs one.
  assertEquals(marketProofs(book(), [proofCar({ engine_code: null })]), []);
  // The make is the book's own: another maker's car with the same code is not this book's.
  assertEquals(marketProofs(book(), [proofCar({ make: "Hino" })]), []);
});

Deno.test("5a-4: an owner's answer is never overwritten, and neither is a proven market", () => {
  assertEquals(marketProofs(book(), [proofCar({ market: "JP", market_source: "owner" })]), []);
  assertEquals(marketProofs(book(), [proofCar({ market: "JP", market_source: "jp_type_code" })]), []);
  // A book with no market of its own proves none: it cannot give a market it does not have.
  assertEquals(marketProofs(book({ market: null }), [proofCar()]), []);
  // Nothing printed, nothing proven.
  assertEquals(marketProofs(book({ model_codes: [], engine_codes: [] }), [proofCar()]), []);
});

Deno.test("5a-1 + 5a-2: the printed 型式 row is the evidence and its page is named", () => {
  const proofs = marketProofs(
    book({
      type_codes: [{ code: "XZU605", engine: "N04C", drive: "2WD", gearbox: "mt", fuel: "ディーゼル", page: 339 }],
    }),
    [proofCar()],
  );
  assertEquals(proofs.length, 1);
  assertEquals(proofs[0].evidence.includes("PDF p. 339"), true);
  assertEquals(proofs[0].evidence.includes("the cover"), false);
});

Deno.test("5a-3: the engine type is filled only from a row that printed the fuel", () => {
  assertEquals(fuelToEngineType("ガソリン"), "Petrol");
  assertEquals(fuelToEngineType("ディーゼル"), "Diesel");
  assertEquals(fuelToEngineType("hybrid"), "Hybrid");
  assertEquals(fuelToEngineType("LPG"), "LPG");
  assertEquals(fuelToEngineType("something else entirely"), null);

  const printed = book({
    type_codes: [{ code: "XZU605", engine: "N04C", drive: "2WD", gearbox: "mt", fuel: "ディーゼル", page: 402 }],
  });
  const proofs = engineTypeProofs(printed, [proofCar()]);
  assertEquals(proofs.length, 1);
  assertEquals(proofs[0].engine_type, "Diesel");
  assertEquals(proofs[0].evidence.includes("ディーゼル"), true);
  assertEquals(proofs[0].evidence.includes("PDF p. 402"), true);

  // The engine code without its fuel is never enough.
  const noFuel = book({ type_codes: [{ code: "XZU605", engine: "N04C", drive: "2WD", gearbox: "mt", fuel: null, page: 402 }] });
  assertEquals(engineTypeProofs(noFuel, [proofCar()]), []);
  // A label the car already holds is never changed.
  assertEquals(engineTypeProofs(printed, [proofCar({ engine_type: "Petrol" })]), []);
  // Two rows printing two different fuels: Roam does not pick one.
  const twoFuels = book({
    type_codes: [
      { code: "XZU605", engine: "N04C", drive: "2WD", gearbox: "mt", fuel: "ディーゼル", page: 402 },
      { code: "XZU605", engine: "N04C", drive: "4WD", gearbox: "mt", fuel: "ガソリン", page: 402 },
    ],
  });
  assertEquals(engineTypeProofs(twoFuels, [proofCar()]), []);
});

Deno.test("5a-4: a missing build is added only from a printed 型式 row", () => {
  const printed = book({
    type_codes: [{ code: "XZU605", engine: "N04C", drive: "4WD", gearbox: "mt", fuel: "ディーゼル", page: 339 }],
  });
  // The catalogue has the code only with 2WD: the 4WD build is missing, and the row printed it.
  const builds = planMissingBuilds(printed, [proofCar()]);
  assertEquals(builds.length, 1);
  assertEquals(builds[0].kind, "drivetrain");
  assertEquals(builds[0].key, "4WD");
  assertEquals(builds[0].code, "XZU605");
  assertEquals(builds[0].page, 339);

  // The catalogue already has exactly that build: nothing is added.
  assertEquals(planMissingBuilds(printed, [proofCar({ drivetrain: "4WD" })]), []);
  // A row with no page was not read on a page: it is never a build.
  const noPage = book({ type_codes: [{ code: "XZU605", engine: "N04C", drive: "4WD", gearbox: "mt", fuel: null, page: 0 }] });
  assertEquals(planMissingBuilds(noPage, [proofCar()]), []);
  // No 型式 row at all: a book never makes a car up from a code it did not print on a page.
  assertEquals(planMissingBuilds(book(), [proofCar()]), []);
  // A code of its own whose engine the catalogue already has: another load class / body of the same car.
  const ownCode = book({
    type_codes: [{ code: "XZU615", engine: "N04C", drive: "2WD", gearbox: "mt", fuel: null, page: 341 }],
  });
  const codeBuilds = planMissingBuilds(ownCode, [proofCar()]);
  assertEquals(codeBuilds.length, 1);
  assertEquals(codeBuilds[0].kind, "code");
  assertEquals(codeBuilds[0].key, "XZU615");
  // A printed engine no car of the model has: the engine is what is missing.
  const newEngine = book({
    engine_codes: ["N04C", "1KD-FTV"],
    type_codes: [{ code: "XZU605", engine: "1KD-FTV", drive: "2WD", gearbox: "mt", fuel: null, page: 342 }],
  });
  const engineBuilds = planMissingBuilds(newEngine, [proofCar()]);
  assertEquals(engineBuilds.length, 1);
  assertEquals(engineBuilds[0].kind, "engine");
  assertEquals(engineBuilds[0].key, "1KD-FTV");
  // Claude review: the same row when the book's identify read never saw 1KD-FTV — one reading only, so no car.
  assertEquals(planMissingBuilds({ ...newEngine, engine_codes: ["N04C"] }, [proofCar()]), []);
  // A row with no engine at all adds no car either.
  const noEngine = book({ type_codes: [{ code: "XZU615", engine: null, drive: "2WD", gearbox: "mt", fuel: null, page: 341 }] });
  assertEquals(planMissingBuilds(noEngine, [proofCar()]), []);
});

Deno.test("5a-4: a drive the model already has under another code is never a new car", () => {
  const printed = book({
    type_codes: [{ code: "XZU605", engine: "N04C", drive: "4WD", gearbox: "mt", fuel: null, page: 339 }],
  });
  // The catalogue has a 4WD car of this model, under its own code: the book's 4WD figure is placed on it by the rule.
  assertEquals(
    planMissingBuilds(printed, [proofCar(), proofCar({ id: "car-2", chassis_code: "XZU610", drivetrain: "4WD" })]),
    [],
  );
  // With no 4WD car at all, the printed 4WD build is missing.
  assertEquals(planMissingBuilds(printed, [proofCar()])[0].kind, "drivetrain");
});

Deno.test("Batch C2: on the super-long Coaster, short- and long-frame figures come off; its own and shared ones stay", () => {
  const coaster = (id: string, frame: string): SpecVersion => ({
    ...car(id, "JP", "3GD-FTV"),
    label: `Coaster ${id}`,
    yearFrom: 2025,
    yearTo: null,
    drivetrain: "2WD",
    transmission: "AT",
    bookDetails: ["bus", frame],
  });
  const cars = [coaster("gdb100", "short frame"), coaster("gdb110", "long frame"), coaster("gdb120", "super long frame")];
  const live = (id: string, applies_to: string): MatchSpec =>
    spec(id, { key: "coolant_capacity_l", applies_to, status: "active", version_ids: ["gdb100", "gdb110", "gdb120"], set_aside_kind: null, reject_reason: null });
  const specs = [
    live("short", "Short frame vehicle, with heater, standard vehicle"),
    live("long", "Long frame, with reheat mechanism, standard"),
    live("super", "Super long frame, with reheat mechanism, standard"),
    live("both", "Long frame / super long frame, preschool bus"),
    live("plain", "with heater"),
  ];
  const book = { engineCodes: ["3GD-FTV"], market: "JP", marketGate: true };
  assertEquals(planCarMatch(specs, cars, book, "gdb120").remove.map((s) => s.id), ["short", "long"]);
  assertEquals(planCarMatch(specs, cars, book, "gdb100").remove.map((s) => s.id), ["long", "super", "both"]);
  // A car with no words from its book is never taken off by words.
  const bare = cars.map((c) => ({ ...c, bookDetails: null }));
  assertEquals(planCarMatch(specs, bare, book, "gdb120").remove, []);
});

Deno.test("ガソリン beside a hybrid engine is what it burns, not what kind of car it is", () => {
  const row = (engine: string, fuel: string) => ({ engine, fuel });
  assertEquals(rowEngineType(row("2AR-FXE", "ガソリン"), "hev"), "Hybrid");
  assertEquals(rowEngineType(row("A25A-FXS", "ガソリン"), "phev"), "Plug-in Hybrid");
  // A book for petrol and hybrid cars together: the engine decides.
  assertEquals(rowEngineType(row("M15A-FXE", "ガソリン"), null), "Hybrid");
  assertEquals(rowEngineType(row("3ZR-FAE", "ガソリン"), null), "Petrol");
  assertEquals(rowEngineType(row("3ZR-FAE", "ガソリン"), "ice"), "Petrol");
  assertEquals(rowEngineType(row("N04C", "ディーゼル"), null), "Diesel");
});
