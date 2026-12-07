/**
 * Step 3 - the decide step (G1 + G7), R3-06 shape.
 *
 * What is asserted here, from real-shaped data:
 *   - a value another book agrees with: the book is applied in ONE database call (public.mm_decide_apply_book), which
 *     writes through the one writer; the JS runner never writes an approval row by row;
 *   - a value in the normal range with no second book needs a second read, and the OTHER reader (the one that did not
 *     make the row) is the one asked; the answer is stored AND the apply is asked again after it;
 *   - a paused provider stops the reading BEFORE any page is sent, and the apply still runs for the rest of the book;
 *   - a bulb row and a row with no car are never read;
 *   - the walk is ONE call per batch (public.mm_decide_apply_books) with a few books and reports a skip when another
 *     decide holds the lock;
 *   - the dry run counts and writes nothing.
 *
 * deno test --no-config --node-modules-dir=none --no-lock supabase/functions/_fleet-server/maintenance_manual_decide.test.ts
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { ProviderBlockedError } from "./api_usage_logger.ts";
import {
  applyWalkBatch,
  booksToDecideSelf,
  decideCore,
  decideManual,
  decideReadyBooks,
  decideSecondReadBatch,
  decideSelfBooks,
  decideValueText,
  DECIDE_SELF_BOOKS,
  DECIDE_SELF_ROWS,
  DECIDE_WALK_BOOKS,
  dryRun,
  otherReader,
  secondReadMatch,
  type DecideDeps,
  type DecideRow,
} from "./maintenance_manual_decide.ts";
import type { ParsedSpecRow } from "./maintenance_manual_specs_prompt.ts";
import {
  bulbValuesAgree,
  conditionRemark,
  fluidValuesAgree,
  specLabelFor,
  tyreSizeText,
  withoutTyreSize,
  withoutItemPosition,
  reserveTankNote,
} from "./maintenance_manual_item.ts";

const MANUAL = "11111111-1111-4111-8111-111111111111";
const MANUAL2 = "55555555-5555-4555-8555-555555555555";
const ROW = "22222222-2222-4222-8222-222222222222";
const ROW2 = "66666666-6666-4666-8666-666666666666";
const CAR = "33333333-3333-4333-8333-333333333333";
const RUN = "44444444-4444-4444-8444-444444444444";

type Args = Record<string, unknown>;
type Answer = { data: unknown; error: { message?: string } | null; count?: number };

type ApplyAnswer = { skipped: boolean; approved: number; waited: number; second_reads_needed: number; set_aside?: number; truncated?: boolean };

function fakeClient(state: {
  classify?: (args: Args, call: number) => Array<Record<string, unknown>>;
  applyBook?: (args: Args) => ApplyAnswer;
  applyBooks?: (args: Args) => Record<string, unknown>;
  manual?: Record<string, unknown> | null;
  pageReader?: string | null;
  draftLeft?: number;
  /** Step 4e: the books that still hold a value waiting for a second read. */
  secondReadBooks?: (args: Args) => Array<Record<string, unknown>>;
  /** Step 6 item 1: the books the worker decides by itself, in the order the database answers. */
  selfBooks?: (args: Args) => Array<Record<string, unknown>>;
  /** Step 6 item 2: today's worker run. */
  todayRun?: string;
  /** The decide step's own list (new uploads and books still waiting for a second read). */
  readyBooks?: (args: Args) => Array<Record<string, unknown>>;
}) {
  const calls: Array<{ name: string; args: Args }> = [];
  let classifyCall = 0;

  const answer = (name: string, args: Args): Answer => {
    calls.push({ name, args });
    if (name === "mm_decide_classify") {
      const list = state.classify ? state.classify(args, classifyCall) : [];
      classifyCall += 1;
      return { data: list, error: null };
    }
    if (name === "mm_decide_run_start") return { data: RUN, error: null };
    // Step 6 item 2: one run a day for the worker.
    if (name === "mm_decide_run_today") return { data: state.todayRun ?? "77777777-7777-4777-8777-777777777777", error: null };
    if (name === "mm_decide_run_finish") return { data: null, error: null };
    if (name === "mm_decide_run_add") return { data: null, error: null };
    // Step 6 item 1: the worker's own decide.
    if (name === "mm_decide_books_self") return { data: state.selfBooks ? state.selfBooks(args) : [], error: null };
    if (name === "mm_decide_book_done") return { data: null, error: null };
    if (name === "mm_decide_book_mark") return { data: null, error: null };
    if (name === "mm_second_read_save") return { data: null, error: null };
    if (name === "mm_second_read_spend_add") return { data: null, error: null };
    // Step 4e: the "Do the second reads" cursor.
    if (name === "mm_decide_second_read_books") {
      return { data: state.secondReadBooks ? state.secondReadBooks(args) : [], error: null };
    }
    if (name === "mm_decide_apply_book") {
      return { data: [state.applyBook ? state.applyBook(args) : { skipped: false, approved: 0, waited: 0, second_reads_needed: 0 }], error: null };
    }
    if (name === "mm_decide_books_ready") {
      return { data: state.readyBooks ? state.readyBooks(args) : [], error: null };
    }
    if (name === "mm_decide_apply_books") {
      return { data: [state.applyBooks ? state.applyBooks(args) : { skipped: false, books_done: 0, books_left: 0, next_after: null, approved: 0, waited: 0, second_reads_needed: 0, done: true }], error: null };
    }
    return { data: null, error: null };
  };

  const builder = (table: string, filters: Record<string, unknown>, columns: string, head: boolean) => {
    const api: Record<string, unknown> = {
      select(_columns?: string, opts?: { count?: string; head?: boolean }) {
        return builder(table, filters, _columns ?? columns, opts?.head === true);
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
      order() {
        return api;
      },
      upsert(row: Args) {
        calls.push({ name: `upsert:${table}`, args: row });
        return Promise.resolve({ data: null, error: null });
      },
      limit() {
        return api;
      },
      maybeSingle() {
        if (table === "maintenance_manual") {
          return Promise.resolve({ data: state.manual ?? null, error: null });
        }
        if (table === "maintenance_manual_page_job") {
          return Promise.resolve({ data: { reader: state.pageReader ?? null }, error: null });
        }
        return Promise.resolve({ data: null, error: null });
      },
      then(onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) {
        let result: Answer;
        if (table === "maintenance_manual_spec_row" && head) {
          result = { data: null, error: null, count: state.draftLeft ?? 0 };
        } else {
          result = { data: [], error: null };
        }
        return Promise.resolve(result).then(onFulfilled, onRejected);
      },
    };
    return api;
  };

  const client = {
    rpc(name: string, args: Args) {
      return Promise.resolve(answer(name, args));
    },
    from(table: string) {
      return builder(table, {}, "", false);
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

function deps(client: SupabaseClient, overrides: Partial<DecideDeps> = {}): DecideDeps {
  return {
    supabase: client,
    model: "gemini-3.8-flash",
    readPage: async () => ({ specs: [] }),
    pagePdf: async () => new Uint8Array([1, 2, 3]),
    checkGuardsFor: async () => {},
    ...overrides,
  };
}

const SECOND_READ_ROW: DecideRow = {
  spec_row_id: ROW,
  manual_id: MANUAL,
  kind: "fluid",
  spec_key: "coolant_capacity_l",
  value_text: "4.6",
  evidence_page: 12,
  verdict: "second_read",
  test: null,
  code: "needs_second_read",
  needs_second_read: true,
  set_aside: false,
  set_aside_kind: null,
  newer_edition_car_ids: [],
};

/* ---------------------------------------------------------------------------------------------------------------- */

Deno.test("a value and its core: numbers, grades and fuel names compare the way the database compares them", () => {
  assertEquals(decideValueText("fluid", { value: " 4.60 " }), "4.60");
  assertEquals(decideCore("fluid", "engine_oil_capacity_l", "4.6"), decideCore("fluid", "engine_oil_capacity_l", "4.60"));
  assertEquals(
    decideCore("fluid", "engine_oil_grade", "Toyota Genuine Motor Oil SP 0W-16"),
    decideCore("fluid", "engine_oil_grade", "0W-16"),
  );
  assertEquals(
    decideCore("fuel", "fuel_grade", "Regular unleaded gasoline"),
    decideCore("fuel", "fuel_grade", "Regular unleaded"),
  );
  // A tyre compares by size AND printed pressure, exactly like private.mm_spec_value_text.
  assertEquals(decideValueText("tyre", { size: "165/65R14", pressure_kpa: 240 }), "165/65R14 240");
  assert(decideCore("tyre", "front", "165/65R14 240") !== decideCore("tyre", "front", "165/65R14 220"));
});

Deno.test("the second read asks the other reader, never the one that made the row", () => {
  assertEquals(otherReader("deepseek", "gemini"), "gemini");
  assertEquals(otherReader("gemini", "deepseek"), "deepseek");
  // A page read before the reader was recorded: the other of the reader configured now.
  assertEquals(otherReader(null, "deepseek"), "gemini");
  assertEquals(otherReader("", "gemini"), "deepseek");
});

Deno.test("same key and same value by core agrees; a different figure is kept with its number; nothing is null", () => {
  const rows: ParsedSpecRow[] = [
    { kind: "fluid", key: "coolant_capacity_l", value: { value: "4.6", unit: "L" }, appliesTo: null, confidence: "high" },
    { kind: "fluid", key: "engine_oil_capacity_l", value: { value: "4.2", unit: "L" }, appliesTo: null, confidence: "high" },
  ];
  assertEquals(secondReadMatch(rows, "fluid", "coolant_capacity_l", "4.60"), { value: "4.6", unit: "L", agrees: true });

  const different: ParsedSpecRow[] = [
    { kind: "fluid", key: "coolant_capacity_l", value: { value: "5.2", unit: "L" }, appliesTo: null, confidence: "high" },
  ];
  assertEquals(secondReadMatch(different, "fluid", "coolant_capacity_l", "4.6"), { value: "5.2", unit: "L", agrees: false });
  assertEquals(secondReadMatch([], "fluid", "coolant_capacity_l", "4.6"), null);
});

Deno.test("D-2 (7 Dec): the same row in another word order is found; another row's words are not", () => {
  const rows: ParsedSpecRow[] = [
    { kind: "tyre", key: "front", value: { size: "185/75R15", pressure_kpa: 325 }, appliesTo: "Super GL long van (light load)", confidence: "high" },
    { kind: "tyre", key: "front", value: { size: "185/75R15", pressure_kpa: 450 }, appliesTo: "Super GL long van", confidence: "high" },
  ];
  const own = { spec_label: "long van, super gl, light load", applies_note: "Long van, Super GL, light load" };
  assertEquals(secondReadMatch(rows, "tyre", "front", "185/75R15 325", own), { value: "185/75R15 325", unit: "kPa", agrees: true });
  // "4WD, light load" is another row: nothing found, never the 325 or 450 row.
  assertEquals(secondReadMatch(rows, "tyre", "front", "185/75R15 400", { spec_label: "4wd, light load", applies_note: "4WD, light load" }), null);
});

Deno.test("D-2: tyres agree on size + pressure; ANOTHER size is not found, never a disagreement", () => {
  const rows: ParsedSpecRow[] = [
    { kind: "tyre", key: "front", value: { size: "185/65R15", pressure_kpa: 230 }, appliesTo: null, confidence: "high" },
    { kind: "tyre", key: "front", value: { size: "195/65R15", pressure_kpa: 240 }, appliesTo: null, confidence: "high" },
  ];
  // The first reader put "91H" in the size; the second did not. The second row of the page is the same tyre.
  assertEquals(secondReadMatch(rows, "tyre", "front", "195/65R15 91H 240"), { value: "195/65R15 240", unit: "kPa", agrees: true });
  // Same size, different pressure: disagrees.
  assertEquals(secondReadMatch(rows, "tyre", "front", "195/65R15 91H 250")?.agrees, false);
  // Step D (D-2): a size the page does not print is a DIFFERENT item — the row for 185/65R15 is never "the other
  // answer" for 205/55R16, so nothing is found (the value still gets its third read, not a disagreement).
  assertEquals(secondReadMatch(rows, "tyre", "front", "205/55R16 91V 220"), null);
  // The first read printed no pressure: the size alone agrees.
  assertEquals(secondReadMatch(rows, "tyre", "front", "195/65R15")?.agrees, true);
  // A stored size that carries its load index is still the same size (the load index is not part of the wheel).
  const withLoad: ParsedSpecRow[] = [
    { kind: "tyre", key: "front", value: { size: "195/65R15 91H", pressure_kpa: 240 }, appliesTo: null, confidence: "high" },
  ];
  assertEquals(secondReadMatch(withLoad, "tyre", "front", "195/65R15 240")?.agrees, true);
  // A temporary spare keeps its T and D.
  const spare: ParsedSpecRow[] = [
    { kind: "tyre", key: "spare", value: { size: "T125/70D16", pressure_kpa: 420 }, appliesTo: null, confidence: "high" },
  ];
  assertEquals(secondReadMatch(spare, "tyre", "spare", "T125/70D16 96M 420")?.agrees, true);
  assertEquals(secondReadMatch(spare, "tyre", "spare", "T135/80D16 101M 420"), null);
});

Deno.test("D-2: the same item only — the label and the printed remark decide it, not the raw text", () => {
  const rows: ParsedSpecRow[] = [
    {
      kind: "battery",
      key: "battery_jis",
      value: { value: "44B19L-MF" },
      appliesTo: "with door mirror turn signal",
      confidence: "high",
    },
  ];
  // The row's own identity is the version with the door-mirror turn signal (Step C prints it as the remark; no option
  // word of the battery keys, so it is carried as the printed remark, never a label).
  const identity = { spec_label: null, applies_note: "with door mirror turn signal" };
  assertEquals(secondReadMatch(rows, "battery", "battery_jis", "44B19L-MF", identity)?.agrees, true);
  // The base row (no remark) is not this item: it is not found, whatever it prints.
  assertEquals(
    secondReadMatch(rows, "battery", "battery_jis", "44B19L-MF", { spec_label: null, applies_note: null }),
    null,
  );
  // A different remark is a different figure of one item: not this item.
  assertEquals(
    secondReadMatch(rows, "battery", "battery_jis", "44B19L-MF", {
      spec_label: null,
      applies_note: "without door mirror turn signal",
    }),
    null,
  );
});

Deno.test("D-2 / D-1: a bulb is compared after one normaliser; a legend letter is never a bulb reference", () => {
  // "watts" and "wattage_w" are one field (decideValueText), and "55/60" = "60/55".
  assertEquals(secondReadMatch([], "bulb", "headlamp_low_beam", "H4 55/60"), null);
  const rows: ParsedSpecRow[] = [
    { kind: "bulb", key: "Headlamp low beam", value: { bulb_ref: "H4", wattage_w: "60/55" }, appliesTo: null, confidence: "high" },
    // The reader answered the table's legend letter "B" instead of the bulb it names; "B" is not a bulb reference.
    { kind: "bulb", key: "Rear turn signal", value: { bulb_ref: "B", wattage_w: "21" }, appliesTo: null, confidence: "high" },
  ];
  assertEquals(secondReadMatch(rows, "bulb", "headlamp_low_beam", "H4 55/60")?.agrees, true);
  // The legend letter alone is dropped, so the printed wattage is what is compared.
  assertEquals(secondReadMatch(rows, "bulb", "rear_turn_signal", "21")?.agrees, true);
});

Deno.test("D-4 (W-09): a fluid is its type word + product code; two different codes still disagree", () => {
  const agree = (a: string, b: string) =>
    secondReadMatch([{ kind: "fluid", key: "transmission_fluid", value: { value: b }, appliesTo: null, confidence: "high" }],
      "fluid", "transmission_fluid", a)?.agrees;
  // "A or B" agrees with A and with B, and the maker's own words are not part of the code.
  assertEquals(agree("Toyota Genuine CVT Fluid TC or FE", "CVT Fluid TC"), true);
  assertEquals(agree("Toyota Genuine CVT Fluid TC or FE", "CVT Fluid FE"), true);
  assertEquals(agree("e-Transaxle Fluid TE", "e-Axle Fluid TE"), true);
  assertEquals(agree("Toyota Genuine ATF WS", "ATF WS"), true);
  // Two different codes, or two different words with no code, are two figures.
  assertEquals(agree("CVT Fluid TC", "CVT Fluid FE") ?? false, false);
  assertEquals(agree("Drive Battery Coolant", "Traction Battery Coolant") ?? false, false);
});

Deno.test("R4e-04: a bulb is found by its position code and compared as number + watts, like the database", () => {
  const rows: ParsedSpecRow[] = [
    { kind: "bulb", key: "Front fog lamp", value: { bulb_ref: "H16", wattage_w: "19" }, appliesTo: null, confidence: "high" },
    { kind: "bulb", key: "Rear turn signal lamps", value: { watts: "21W" }, appliesTo: null, confidence: "high" },
  ];
  assertEquals(secondReadMatch(rows, "bulb", "front_fog", "H16 19"), { value: "H16 19", unit: null, agrees: true });
  assertEquals(secondReadMatch(rows, "bulb", "rear_turn_signal", "21")?.agrees, true);
  assertEquals(secondReadMatch(rows, "bulb", "front_fog", "H11 55")?.agrees, false);
  assertEquals(secondReadMatch(rows, "bulb", "back_up_lamp", "16"), null);
});

Deno.test("one book is applied in ONE database call, with its run, and the JS runner writes no approval itself", async () => {
  const { client, calls } = fakeClient({
    classify: () => [{ ...SECOND_READ_ROW, verdict: "approve", test: "second_book", needs_second_read: false }],
    applyBook: (args) => {
      assertEquals(args.p_manual_id, MANUAL);
      assertEquals(args.p_run_id, RUN);
      return { skipped: false, approved: 1, waited: 0, second_reads_needed: 0 };
    },
  });
  const counts = await decideManual(deps(client), { manualId: MANUAL, source: "manual", defaultReader: "deepseek" });
  assertEquals(counts.approved, 1);
  assertEquals(counts.waited, 0);
  assertEquals(counts.runId, RUN);
  const names = calls.map((c) => c.name);
  assert(names.includes("mm_decide_apply_book"), "the book was applied in one call");
  // The old step approved row by row from TypeScript; it must not any more.
  assertEquals(names.filter((n) => n === "maintenance_manual_spec_approve").length, 0);
  // The run the apply stamped is opened and finished around it.
  assert(names.indexOf("mm_decide_run_start") < names.indexOf("mm_decide_apply_book"));
  assert(names.indexOf("mm_decide_run_finish") > names.indexOf("mm_decide_apply_book"));
});

Deno.test("range + a second read that agrees: the other reader is asked, its answer stored, then the book applied", async () => {
  let readerAsked: string | null = null;
  const { client, calls } = fakeClient({
    classify: () => [SECOND_READ_ROW as unknown as Record<string, unknown>],
    pageReader: "deepseek",
    manual: { id: MANUAL, title: "Toyota HiAce 2022 owner's manual", market: "JP", file_key: "maintenance-manuals/x.pdf", page_offset: 0 },
    applyBook: () => ({ skipped: false, approved: 1, waited: 0, second_reads_needed: 0 }),
  });
  const counts = await decideManual(deps(client, {
    readPage: async (reader) => {
      readerAsked = reader;
      return { answers: [{ n: 1, value: { value: "4.6", unit: "L" } }] };
    },
  }), { manualId: MANUAL, source: "manual", defaultReader: "deepseek" });

  assertEquals(readerAsked, "gemini", "the other reader read the page");
  const save = calls.find((c) => c.name === "mm_second_read_save");
  assert(save, "the second read was stored on the row");
  assertEquals(save.args.p_spec_id, ROW);
  assertEquals(save.args.p_reader, "gemini");
  assertEquals(save.args.p_agrees, true);
  assertEquals(save.args.p_value, "4.6");
  // The approval is the database's: the apply is called AFTER the read was stored.
  const names = calls.map((c) => c.name);
  assert(names.includes("mm_decide_apply_book"));
  assert(names.indexOf("mm_decide_apply_book") > names.indexOf("mm_second_read_save"));
  assertEquals(counts.approved, 1);
  assertEquals(counts.secondReads, 1);
});

Deno.test("range + a second read that disagrees: both numbers are kept and the apply is asked (it approves nothing)", async () => {
  const { client, calls } = fakeClient({
    classify: () => [SECOND_READ_ROW as unknown as Record<string, unknown>],
    pageReader: "deepseek",
    manual: { id: MANUAL, title: "Toyota HiAce 2022 owner's manual", market: "JP", file_key: "k", page_offset: 0 },
    applyBook: () => ({ skipped: false, approved: 0, waited: 1, second_reads_needed: 0 }),
  });
  const counts = await decideManual(deps(client, {
    readPage: async () => ({ answers: [{ n: 1, value: { value: "5.2", unit: "L" } }] }),
  }), { manualId: MANUAL, source: "manual", defaultReader: "deepseek" });

  const save = calls.find((c) => c.name === "mm_second_read_save");
  assert(save);
  assertEquals(save.args.p_agrees, false);
  assertEquals(save.args.p_value, "5.2");
  assertEquals(counts.approved, 0);
  assertEquals(counts.waited, 1);
});

Deno.test("D-2: the other reader printing no row is saved as not found, not as a disagreement", async () => {
  const { client, calls } = fakeClient({
    classify: () => [SECOND_READ_ROW as unknown as Record<string, unknown>],
    pageReader: "deepseek",
    manual: { id: MANUAL, title: "Toyota HiAce 2022 owner's manual", market: "JP", file_key: "k", page_offset: 0 },
    applyBook: () => ({ skipped: false, approved: 0, waited: 1, second_reads_needed: 1 }),
  });
  await decideManual(deps(client, {
    // The other reader answered the page, but printed no row for this item.
    readPage: async () => ({ answers: [{ n: 1, value: null }, { n: 2, value: { value: "4.2", unit: "L" } }] }),
  }), { manualId: MANUAL, source: "manual", defaultReader: "deepseek" });

  const save = calls.find((c) => c.name === "mm_second_read_save");
  assert(save, "the second read was stored");
  assertEquals(save.args.p_value, null, "not found is saved as no value, never as another item's figure");
  assertEquals(save.args.p_agrees, false);
});

Deno.test("D-3: a value the two readers disagreed on is read a THIRD time, as DeepSeek on the picture", async () => {
  const THIRD_READ_ROW: DecideRow = {
    ...SECOND_READ_ROW,
    verdict: "third_read",
    code: "needs_third_read",
    needs_third_read: true,
  };
  const { client, calls } = fakeClient({
    classify: () => [THIRD_READ_ROW as unknown as Record<string, unknown>],
    pageReader: "gemini",
    manual: { id: MANUAL, title: "Toyota HiAce 2022 owner's manual", market: "JP", file_key: "k", page_offset: 0 },
    applyBook: () => ({ skipped: false, approved: 1, waited: 0, second_reads_needed: 0 }),
  });
  let readerAsked: string | null = null;
  let picture: boolean | undefined;
  await decideManual(deps(client, {
    readPage: async (reader, input) => {
      readerAsked = reader;
      picture = input.picture;
      return { answers: [{ n: 1, value: { value: "4.6", unit: "L" } }] };
    },
  }), { manualId: MANUAL, source: "manual", defaultReader: "gemini" });

  assertEquals(readerAsked, "deepseek", "the third read is DeepSeek");
  assertEquals(picture, true, "the third read is the page's picture");
  const save = calls.find((c) => c.name === "mm_third_read_save");
  assert(save, "the third answer was stored on the row");
  assertEquals(save.args.p_agrees, true);
  assertEquals(save.args.p_value, "4.6");
});

Deno.test("a paused provider stops the reading before any page is sent; the rest of the book is still applied", async () => {
  const { client, calls } = fakeClient({
    classify: () => [SECOND_READ_ROW as unknown as Record<string, unknown>],
    manual: { id: MANUAL, title: "Toyota HiAce 2022 owner's manual", market: "JP", file_key: "k", page_offset: 0 },
    applyBook: () => ({ skipped: false, approved: 0, waited: 1, second_reads_needed: 1 }),
  });
  let read = 0;
  const counts = await decideManual(deps(client, {
    checkGuardsFor: async (reader) => {
      throw new ProviderBlockedError(reader as never, "killswitch", "the provider is paused");
    },
    readPage: async () => {
      read += 1;
      return { specs: [] };
    },
  }), { manualId: MANUAL, source: "worker", defaultReader: "deepseek" });

  assertEquals(read, 0, "no page was sent to a paused provider");
  assertEquals(counts.stopped, "budget");
  assertEquals(calls.filter((c) => c.name === "mm_second_read_save").length, 0);
  // The rest of the book still goes through the one apply (a read it did not need is not a write it loses).
  assertEquals(calls.filter((c) => c.name === "mm_decide_apply_book").length, 1);
});

Deno.test("a bulb and a row with no car are left alone: no read, and the apply counts them as waiting", async () => {
  const { client, calls } = fakeClient({
    classify: () => [
      { ...SECOND_READ_ROW, kind: "bulb", spec_key: "Headlamp", verdict: "wait", code: "bulb", needs_second_read: false },
      { ...SECOND_READ_ROW, spec_row_id: "55555555-5555-4555-8555-555555555555", verdict: "wait", code: "no_car", needs_second_read: false },
    ] as unknown as Array<Record<string, unknown>>,
    applyBook: () => ({ skipped: false, approved: 0, waited: 2, second_reads_needed: 0 }),
  });
  const counts = await decideManual(deps(client), { manualId: MANUAL, source: "manual", defaultReader: "deepseek" });
  assertEquals(counts.approved, 0);
  assertEquals(counts.waited, 2);
  assertEquals(calls.filter((c) => c.name === "mm_second_read_save").length, 0);
});

Deno.test("the walk asks the database for a few books in one call and reports when another decide holds the lock", async () => {
  const seen: Args[] = [];
  const { client } = fakeClient({
    applyBooks: (args) => {
      seen.push(args);
      return { skipped: false, books_done: 3, books_left: 547, next_after: "9a9a0000-0000-4000-8000-000000000009", approved: 12, waited: 31, second_reads_needed: 2, done: false };
    },
  });
  const batch = await applyWalkBatch(deps(client), { runId: RUN, after: null });
  assertEquals(batch.books_done, 3);
  assertEquals(batch.books_left, 547);
  assertEquals(batch.approved, 12);
  assertEquals(batch.done, false);
  assertEquals(seen[0].p_book_limit, DECIDE_WALK_BOOKS);
  assertEquals(seen[0].p_run_id, RUN);
  assertEquals(seen[0].p_after, null);

  const locked = fakeClient({ applyBooks: () => ({ skipped: true, books_done: 0, books_left: 0, next_after: null, approved: 0, waited: 0, second_reads_needed: 0, done: false }) });
  const skipped = await applyWalkBatch(deps(locked.client), { runId: RUN });
  assertEquals(skipped.skipped, true);
  assertEquals(skipped.approved, 0);
  assertEquals(skipped.done, false);
});

Deno.test("a book skipped by another decide is reported, not silently written", async () => {
  const { client } = fakeClient({
    classify: () => [SECOND_READ_ROW as unknown as Record<string, unknown>],
    applyBook: () => ({ skipped: true, approved: 0, waited: 0, second_reads_needed: 0 }),
  });
  const counts = await decideManual(deps(client), { manualId: MANUAL, source: "worker", defaultReader: "deepseek" });
  assertEquals(counts.stopped, "locked");
  assertEquals(counts.approved, 0);
});

Deno.test("the dry run counts what the rule would approve and writes nothing at all", async () => {
  const first = [
    { ...SECOND_READ_ROW, verdict: "approve", test: "second_book", code: null, needs_second_read: false },
    { ...SECOND_READ_ROW, spec_row_id: "66666666-6666-4666-8666-666666666666", verdict: "wait", code: "cross_book", needs_second_read: false },
  ];
  const { client, calls } = fakeClient({
    classify: (_args, call) => (call === 0
      ? first as unknown as Array<Record<string, unknown>>
      : [{ ...SECOND_READ_ROW, spec_row_id: "77777777-7777-4777-8777-777777777777", verdict: "second_read" }] as unknown as Array<Record<string, unknown>>),
  });
  // Two batches of one row each: the walk continues from the last row id.
  const dry = await dryRun(deps(client), { batch: 2 });
  assertEquals(dry.rows, 3);
  assertEquals(dry.approved, 1);
  assertEquals(dry.secondBook, 1);
  assertEquals(dry.waiting, 1);
  assertEquals(dry.byCode.cross_book, 1);
  assertEquals(dry.needsSecondRead, 1);
  assertEquals(calls.filter((c) => c.name === "mm_second_read_save").length, 0);
  assertEquals(calls.filter((c) => c.name === "mm_decide_apply_book").length, 0);
});

Deno.test("7 Dec: a dry run for ONE book names the values the rule would approve (sureIds); a library run names none", async () => {
  const rows = [
    { ...SECOND_READ_ROW, verdict: "approve", test: "catalogue", code: null, needs_second_read: false },
    { ...SECOND_READ_ROW, spec_row_id: ROW2, verdict: "wait", code: "second_read_disagrees", needs_second_read: false },
    { ...SECOND_READ_ROW, spec_row_id: "77777777-7777-4777-8777-777777777777", verdict: "wait", code: "not_sure", needs_second_read: false },
  ];
  const { client } = fakeClient({ classify: () => rows as unknown as Array<Record<string, unknown>> });
  const book = await dryRun(deps(client), { manualId: MANUAL, batch: 10 });
  assertEquals(book.sureIds, [SECOND_READ_ROW.spec_row_id]);
  const library = await dryRun(deps(client), { batch: 10 });
  assertEquals(library.sureIds, undefined);
});

Deno.test("step 4e: the dry run counts the pages a second read needs and about what they cost", async () => {
  // Four values waiting for a read on three pages (two of them on page 12): three pages, not four.
  const rows = [
    { ...SECOND_READ_ROW },
    { ...SECOND_READ_ROW, spec_row_id: ROW2 },
    { ...SECOND_READ_ROW, spec_row_id: "77777777-7777-4777-8777-777777777777", evidence_page: 13 },
    { ...SECOND_READ_ROW, spec_row_id: "88888888-8888-4888-8888-888888888888", evidence_page: 14 },
  ];
  const { client } = fakeClient({ classify: () => rows as unknown as Array<Record<string, unknown>> });
  const dry = await dryRun(deps(client), { batch: 10 });
  assertEquals(dry.needsSecondRead, 4);
  assertEquals(dry.pagesNeedingRead, 3);
  assert(dry.estimatedCostUsd > 0, "the estimate is shown with the count");
  assert(dry.estimatedCostUsd < 1, "four values on three pages are cents, not dollars");
  assertEquals(dry.maxBatchMs >= 0, true);
});

Deno.test("step 4e: the second-read walk reads a few books' pages, applies each book, and is ONE run", async () => {
  const asked: string[] = [];
  const books = [
    { manual_id: MANUAL, needed: 1, books_left: 2 },
    { manual_id: MANUAL2, needed: 1, books_left: 1 },
  ];
  const { client, calls } = fakeClient({
    classify: () => [SECOND_READ_ROW as unknown as Record<string, unknown>],
    pageReader: "deepseek",
    manual: { id: MANUAL, title: "Toyota HiAce 2022 owner's manual", market: "JP", file_key: "maintenance-manuals/x.pdf", page_offset: 0 },
    secondReadBooks: () => books,
    applyBook: () => ({ skipped: false, approved: 0, waited: 1, second_reads_needed: 1 }),
  });
  const batch = await decideSecondReadBatch(deps(client, {
    readPage: async (reader) => {
      asked.push(reader);
      return { answers: [{ n: 1, value: { value: "4.6", unit: "L" } }] };
    },
  }), { defaultReader: "deepseek", bookLimit: 2, maxPages: 2, deadline: Date.now() + 30_000 });

  assertEquals(asked.length, 2, "both books' page 12 was read");
  assertEquals(asked[0], "gemini", "the reader that did not make the row");
  assertEquals(batch.pages_read, 2);
  assertEquals(batch.books_done, 2);
  assertEquals(batch.run_id, RUN);
  assertEquals(batch.skipped, false);
  const names = calls.map((c) => c.name);
  assertEquals(names.filter((n) => n === "mm_decide_run_start").length, 1, "ONE run for the whole press");
  assertEquals(names.filter((n) => n === "mm_decide_apply_book").length, 2, "each book applied once");
  assert(names.includes("mm_decide_run_add"), "the one run collects the batch's counts");
  assertEquals(names.filter((n) => n === "maintenance_manual_spec_approve").length, 0, "the writer is the database's");
});

Deno.test("step 4e: a spent budget ends the press, says so, and opens no second run", async () => {
  let calls = 0;
  const { client } = fakeClient({
    classify: () => [SECOND_READ_ROW as unknown as Record<string, unknown>],
    manual: { id: MANUAL, title: "Toyota HiAce 2022 owner's manual", market: "JP", file_key: "maintenance-manuals/x.pdf", page_offset: 0 },
    secondReadBooks: () => ([
      { manual_id: MANUAL, needed: 1, books_left: 2 },
      { manual_id: MANUAL2, needed: 1, books_left: 1 },
    ]),
    applyBook: () => ({ skipped: false, approved: 0, waited: 0, second_reads_needed: 1 }),
  });
  const batch = await decideSecondReadBatch(deps(client, {
    checkGuardsFor: async () => {
      calls += 1;
      if (calls > 1) throw new ProviderBlockedError("gemini", "budget_daily", "Daily budget exceeded.");
    },
    readPage: async () => ({ answers: [{ n: 1, value: { value: "4.6", unit: "L" } }] }),
  }), { defaultReader: "deepseek", bookLimit: 2, maxPages: 4, deadline: Date.now() + 30_000 });

  assertEquals(batch.stopped, "budget");
  assertEquals(batch.done, true, "the screen must not call again into the same wall");
  assert(batch.pages_read <= 1, "the page after the block was never paid for");
});

Deno.test("R4e-02: a book with more pages than the call may read is NOT passed: the next call starts with it", async () => {
  // Two pages waiting in the first book, one page allowed a call.
  const rows = [
    { ...SECOND_READ_ROW },
    { ...SECOND_READ_ROW, spec_row_id: ROW2, evidence_page: 13 },
  ];
  const { client, calls } = fakeClient({
    classify: () => rows as unknown as Array<Record<string, unknown>>,
    manual: { id: MANUAL, title: "Toyota HiAce 2022 owner's manual", market: "JP", file_key: "maintenance-manuals/x.pdf", page_offset: 0 },
    secondReadBooks: () => ([
      { manual_id: MANUAL, needed: 2, books_left: 2 },
      { manual_id: MANUAL2, needed: 1, books_left: 1 },
    ]),
    applyBook: () => ({ skipped: false, approved: 0, waited: 0, second_reads_needed: 1 }),
  });
  const batch = await decideSecondReadBatch(deps(client, {
    readPage: async () => ({ answers: [{ n: 1, value: { value: "4.6", unit: "L" } }] }),
  }), { defaultReader: "deepseek", bookLimit: 2, maxPages: 1, after: null, deadline: Date.now() + 30_000 });

  assertEquals(batch.pages_read, 1);
  assertEquals(batch.next_after, null, "the cursor stays before the part-read book");
  assertEquals(batch.books_done, 0);
  assertEquals(batch.done, false, "the press carries on with the same book");
  assertEquals(calls.filter((c) => c.name === "mm_decide_apply_book").length, 1, "the second book waits for the next call");
});

/* ----------------------------------------------------------------------------------------------------------------
 * Step 6 items 1-2: the worker decides by itself, in one run a day
 * -------------------------------------------------------------------------------------------------------------- */

const TODAY = "77777777-7777-4777-8777-777777777777";
const BOOK_A = "aaaaaaaa-1111-4111-8111-111111111111";
const BOOK_B = "bbbbbbbb-2222-4222-8222-222222222222";
const BOOK_C = "cccccccc-3333-4333-8333-333333333333";

Deno.test("step 6 item 1: the self-decide takes the database's order, one small call a book, and records each one", async () => {
  const applied: Args[] = [];
  const { client, calls } = fakeClient({
    selfBooks: () => [
      { manual_id: BOOK_A, why: "marked", due_at: "2026-12-04T16:44:00Z" },
      { manual_id: BOOK_B, why: "older_rule", due_at: "2026-12-04T16:30:00Z" },
      { manual_id: BOOK_C, why: "older_rule", due_at: "2026-12-04T16:20:00Z" },
    ],
    applyBook: (args) => {
      applied.push(args);
      return { skipped: false, approved: 2, waited: 1, second_reads_needed: 0 };
    },
  });

  const counts = await decideSelfBooks(deps(client), { deadline: Date.now() + 30_000 });

  // Three books a run, in the order the database gave them (marked first, then oldest).
  assertEquals(DECIDE_SELF_BOOKS, 3);
  assertEquals(applied.map((a) => a.p_manual_id), [BOOK_A, BOOK_B, BOOK_C]);
  // Each book is ONE small call, never the whole book, and it goes into today's ONE run.
  assert(applied.every((a) => a.p_max_rows === DECIDE_SELF_ROWS), "each book is decided in a small call");
  assert(applied.every((a) => a.p_run_id === TODAY), "every book joins today's run");
  assertEquals(calls.filter((c) => c.name === "mm_decide_run_today").length, 3, "asked fresh before each book");
  assertEquals(calls.filter((c) => c.name === "mm_decide_run_start").length, 0, "it never opens a run of its own");
  assertEquals(calls.filter((c) => c.name === "mm_decide_book_done").length, 3, "each whole book is recorded as decided");
  assertEquals(counts.booksDone, 3);
  assertEquals(counts.approved, 6);
  assertEquals(counts.waited, 3);
  assertEquals(counts.runId, TODAY);
  // The run's summary is added to, never closed: the day's run stays open for the next minute.
  const adds = calls.filter((c) => c.name === "mm_decide_run_add");
  assertEquals(adds.length, 3);
  assert(adds.every((c) => c.args.p_finish === false), "the day's run is never finished by a minute's work");
});

Deno.test("step 6 item 1: only a few books a run, and a book the call stopped inside is NOT recorded as decided", async () => {
  let seen = 0;
  const { client, calls } = fakeClient({
    selfBooks: (args) => {
      assertEquals(args.p_limit, DECIDE_SELF_BOOKS + 1, "the count asked for one more, to know if work is left");
      return [
        { manual_id: BOOK_A, why: "marked", due_at: null },
        { manual_id: BOOK_B, why: "older_rule", due_at: null },
        { manual_id: BOOK_C, why: "older_rule", due_at: null },
        { manual_id: "dddddddd-4444-4444-8444-444444444444", why: "older_rule", due_at: null },
      ];
    },
    applyBook: () => {
      seen += 1;
      // The first book is too big for one call: its decision carries on next minute.
      return seen === 1
        ? { skipped: false, approved: 150, waited: 0, second_reads_needed: 0, truncated: true }
        : { skipped: false, approved: 1, waited: 0, second_reads_needed: 0 };
    },
  });

  const counts = await decideSelfBooks(deps(client), { deadline: Date.now() + 30_000 });
  assertEquals(seen, DECIDE_SELF_BOOKS, "three books a run, never the whole library");
  const done = calls.filter((c) => c.name === "mm_decide_book_done").map((c) => c.args.p_manual_id);
  assertEquals(done, [BOOK_B, BOOK_C], "the truncated book is decided again next run, so it is not recorded");
  assertEquals(counts.booksDone, 3);
});

Deno.test("step 6 item 1: the walk holds the one decide lock, so the self-decide stops instead of waiting", async () => {
  const { client, calls } = fakeClient({
    selfBooks: () => [{ manual_id: BOOK_A, why: "marked", due_at: null }],
    applyBook: () => ({ skipped: true, approved: 0, waited: 0, second_reads_needed: 0 }),
  });
  const counts = await decideSelfBooks(deps(client), { deadline: Date.now() + 30_000 });
  assertEquals(counts.stopped, "locked");
  assertEquals(counts.booksDone, 0);
  assertEquals(calls.filter((c) => c.name === "mm_decide_run_add").length, 0, "a skipped call changes no run");
});

Deno.test("step 6 item 1: booksToDecideSelf keeps the database's order and its reason", async () => {
  const { client } = fakeClient({
    selfBooks: () => [
      { manual_id: BOOK_A, why: "marked", due_at: "2026-12-04T16:44:00Z" },
      { manual_id: BOOK_B, why: "older_rule", due_at: "2026-12-04T16:30:00Z" },
    ],
  });
  assertEquals(await booksToDecideSelf(deps(client), 3), [
    { manualId: BOOK_A, why: "marked", dueAt: "2026-12-04T16:44:00Z" },
    { manualId: BOOK_B, why: "older_rule", dueAt: "2026-12-04T16:30:00Z" },
  ]);
});

Deno.test("step 6 item 2: the decide step joins today's ONE run and never closes it", async () => {
  const { client, calls } = fakeClient({
    readyBooks: () => [{ manual_id: MANUAL }],
    classify: () => [{ ...SECOND_READ_ROW, verdict: "approve", test: "second_book", needs_second_read: false } as unknown as Record<string, unknown>],
    manual: { id: MANUAL, title: "Toyota HiAce 2022 owner's manual", market: "JP", file_key: "maintenance-manuals/x.pdf", page_offset: 0 },
    applyBook: () => ({ skipped: false, approved: 1, waited: 0, second_reads_needed: 0 }),
  });
  const counts = await decideReadyBooks(deps(client), { defaultReader: "deepseek", maxBooks: 2, deadline: Date.now() + 30_000 });
  assertEquals(counts.runId, TODAY);
  const applied = calls.filter((c) => c.name === "mm_decide_apply_book");
  assertEquals(applied[0].args.p_run_id, TODAY, "the book joined the day's run");
  assertEquals(calls.filter((c) => c.name === "mm_decide_run_start").length, 0, "no run of its own");
  assertEquals(calls.filter((c) => c.name === "mm_decide_run_finish").length, 0, "the day's run is not closed");
  assert(calls.some((c) => c.name === "mm_decide_run_add" && c.args.p_run_id === TODAY));
  // A whole book decided here is recorded too, so the self-decide does not decide it again a minute later.
  assert(calls.some((c) => c.name === "mm_decide_book_mark" && c.args.p_manual_id === MANUAL));
});

Deno.test("step 6 item 2: a button press keeps its own run", async () => {
  const { client, calls } = fakeClient({
    classify: () => [{ ...SECOND_READ_ROW, verdict: "approve", test: "second_book", needs_second_read: false } as unknown as Record<string, unknown>],
    manual: { id: MANUAL, title: "Toyota HiAce 2022 owner's manual", market: "JP", file_key: "maintenance-manuals/x.pdf", page_offset: 0 },
    applyBook: () => ({ skipped: false, approved: 1, waited: 0, second_reads_needed: 0 }),
  });
  const counts = await decideManual(deps(client), { manualId: MANUAL, source: "manual", defaultReader: "deepseek" });
  assertEquals(counts.runId, RUN);
  assertEquals(calls.filter((c) => c.name === "mm_decide_run_today").length, 0, "a press never joins the day's run");
  assertEquals(calls.filter((c) => c.name === "mm_decide_run_start").length, 1);
  assertEquals(calls.filter((c) => c.name === "mm_decide_run_finish").length, 1);
});

Deno.test("step 6 items 3-4: a page read a second time adds its price to today's figure", async () => {
  const spends: Array<{ provider: string; usd: number }> = [];
  const { client } = fakeClient({
    classify: () => [{ ...SECOND_READ_ROW } as unknown as Record<string, unknown>],
    pageReader: "deepseek",
    manual: { id: MANUAL, title: "Toyota HiAce 2022 owner's manual", market: "JP", file_key: "maintenance-manuals/x.pdf", page_offset: 0 },
    applyBook: () => ({ skipped: false, approved: 1, waited: 0, second_reads_needed: 0 }),
  });
  await decideManual(deps(client, {
    readPage: async () => ({ answers: [{ n: 1, value: { value: "4.6", unit: "L" } }] }),
    noteSecondReadSpend: async (provider, usd) => {
      spends.push({ provider, usd });
    },
  }), { manualId: MANUAL, source: "manual", defaultReader: "deepseek" });
  assertEquals(spends.length, 1, "one page, one price");
  assertEquals(spends[0].provider, "gemini", "the other reader's day is the one charged");
  assert(spends[0].usd > 0, "a real figure, not zero");
});

Deno.test("D-4 / D-6: the item helpers — the fluid code, the tyre size, the drain word, the reserve tank", () => {
  // D-4: the same type + product code is one fluid; a different code, or two words with no code, is not.
  assertEquals(fluidValuesAgree("Toyota Genuine CVT Fluid TC or FE", "CVT Fluid TC"), true);
  assertEquals(fluidValuesAgree("e-Transaxle Fluid TE", "e-Axle Fluid TE"), true);
  assertEquals(fluidValuesAgree("CVT Fluid TC", "CVT Fluid FE"), false);
  assertEquals(fluidValuesAgree("Drive Battery Coolant", "Traction Battery Coolant"), false);
  // Review R-D2: a grade row with no type word takes the fluid from its item.
  assertEquals(fluidValuesAgree("Honda Genuine ULTRA NEXT 1 / ULTRA Green / ULTRA LEO", "Honda純正 ULTRA NEXT", "engine_oil_grade"), true);
  assertEquals(fluidValuesAgree("API SN/RC, SM/EC or ILSAC certified oil", "API SN/RC, SM/EC or ILSAC", "engine_oil_grade"), true);
  assertEquals(fluidValuesAgree("Honda Genuine ULTRA NEXT", "API SP", "engine_oil_grade"), false);
  // Review R-D3: one shared code with two different viscosities does not agree.
  assertEquals(fluidValuesAgree("API SP 0W-20", "API SP 0W-16", "engine_oil_grade"), false);
  assertEquals(fluidValuesAgree("API SP 0W-20", "API SP 0w20", "engine_oil_grade"), true);
  // D-2: a bulb after one normaliser (watts/wattage, 55/60 = 60/55).
  assertEquals(bulbValuesAgree("H4 55/60", "H4 60/55"), true);
  assertEquals(bulbValuesAgree("H4 55/60", "H4 60"), false);
  // D-6: a tyre size is its own text, and it never reaches the car condition.
  assertEquals(tyreSizeText("185/55R16.83V タイヤ装備車"), "185/55R16");
  assertEquals(tyreSizeText("T125/70D16"), "T125/70D16");
  assertEquals(withoutTyreSize("4WD 185/55R16.83V タイヤ装備車"), "4WD");
  assertEquals(conditionRemark("fluid", "185/55R16 83V", { value: "4.6" }), null);
  assertEquals(specLabelFor("fluid", "coolant_capacity_l", "185/55R16 83V", { value: "4.6" }), "185/55r16");
  // D-6: the drain words stay a label, and the refill note is not a condition.
  assertEquals(specLabelFor("fluid", "transmission_fluid_capacity_l", "2WD, at change", { value: "5.8" }), "at change");
  assertEquals(conditionRemark("fluid", "2WD, including 0.40 L reserve tank", { value: "5.8" }), "2WD");
});
Deno.test("Claude review R-D4 / R-D5: the edge label matches the database (position word, incl. reserve tank)", () => {
  // R-D4: the position the item carries is not part of its label, for a differential as for a tyre (Step C W-10).
  assertEquals(withoutItemPosition("fluid", "differential_oil_capacity_l", "4WD, wide body, rear differential"), "4WD, wide body, differential");
  assertEquals(withoutItemPosition("tyre", "rear", "with rear height control air suspension"), "with height control air suspension");
  assertEquals(withoutItemPosition("fluid", "coolant_capacity_l", "with rear heater"), "with rear heater");
  // R-D5: "incl." is the same refill note as "including", and its brackets go with it.
  assertEquals(reserveTankNote("CVT, drain (incl. 0.44L reserve tank)"), "incl. 0.44L reserve tank");
  assertEquals(conditionRemark("fluid", "CVT, drain (incl. 0.44L reserve tank)", {}), "CVT, drain");
});

Deno.test("7 Dec: a book whose check found nothing is queued again for its picture read; one that read nothing is not", async () => {
  const run = async (readAnswer: unknown, needed: number) => {
    const { client, calls } = fakeClient({
      classify: () => [SECOND_READ_ROW as unknown as Record<string, unknown>],
      pageReader: "deepseek",
      manual: { id: MANUAL, title: "Toyota HiAce 2021 owner's manual", market: "JP", file_key: "k", page_offset: 0 },
      applyBook: () => ({ skipped: false, approved: 0, waited: 1, second_reads_needed: needed }),
    });
    await decideManual(deps(client, { readPage: async () => readAnswer as never }), {
      manualId: MANUAL, source: "worker", defaultReader: "deepseek",
    });
    return calls.filter((c) => c.name === "upsert:mm_decide_book_todo");
  };
  // The checker read the page but found no figure: the third read is owed, so the book goes back on the queue.
  const queued = await run({ answers: [{ n: 1, value: null }] }, 1);
  assertEquals(queued.length, 1);
  assertEquals(queued[0].args.manual_id, MANUAL);
  // Nothing owed: not queued.
  assertEquals((await run({ answers: [{ n: 1, value: { value: "4.6", unit: "L" } }] }, 0)).length, 0);
});

Deno.test("review 7 Dec: a page with more than 60 waiting rows is asked in parts, and every row gets its own answer", async () => {
  const rows = Array.from({ length: 61 }, (_, i) => ({
    ...SECOND_READ_ROW,
    spec_row_id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  }));
  const { client, calls } = fakeClient({
    classify: () => rows as unknown as Array<Record<string, unknown>>,
    pageReader: "deepseek",
    manual: { id: MANUAL, title: "Toyota HiAce 2021 owner's manual", market: "JP", file_key: "k", page_offset: 0 },
    applyBook: () => ({ skipped: false, approved: 0, waited: 61, second_reads_needed: 0 }),
  });
  const asked: number[] = [];
  await decideManual(deps(client, {
    readPage: async (_reader, input) => {
      const count = (String(input.prompt).match(/^\d+\. /gm) ?? []).length;
      asked.push(count);
      return { answers: Array.from({ length: count }, (_, i) => ({ n: i + 1, value: { value: "4.6", unit: "L" } })) } as never;
    },
    maxSecondReads: 10,
  }), { manualId: MANUAL, source: "manual", defaultReader: "deepseek" });
  assertEquals(asked, [60, 1]);
  const saves = calls.filter((c) => c.name === "mm_second_read_save");
  assertEquals(saves.length, 61);
  assert(saves.every((s) => s.args.p_agrees === true), "no row was saved as not found without being asked");
});
