/**
 * Plan F (8 Dec 2026) — the final checker. Printed lines below are real ones from live waiting values (8 Dec).
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  bookWordsSupport,
  normaliseFix,
  judgeApprovePrinted,
  buildJudgePrompt,
  clashOther,
  closeForNote,
  type FinalRow,
  oneLetterFix,
  parseJudgeAnswer,
  planRow,
  runFinalPass,
  sameLineNames,
  tyrePressures,
  wheelPressure,
} from "./maintenance_manual_final.ts";
import { ProviderBlockedError } from "./api_usage_logger.ts";

const CAR_A = "11111111-1111-4111-8111-111111111111";
const CAR_B = "22222222-2222-4222-8222-222222222222";

function row(over: Partial<FinalRow>): FinalRow {
  return {
    id: "aaaaaaaa-0000-4000-8000-000000000001",
    manual_id: "bbbbbbbb-0000-4000-8000-000000000001",
    kind: "fluid",
    key: "coolant_capacity_l",
    value: {},
    applies_to: null,
    version_ids: [CAR_A],
    newer_edition_car_ids: [],
    draft_note: null,
    printed_text: "x",
    printed_text_en: null,
    printed_tries: 1,
    evidence_page: 12,
    final_tries: 0,
    ...over,
  };
}

Deno.test("fluid: the figure printed on the line is proved", () => {
  assert(bookWordsSupport(row({ value: { value: "5.8", unit: "L" }, printed_text_en: "Turbo vehicle A/T vehicle 5.8 (vehicles with rear heater: 6.2)" })));
  assert(bookWordsSupport(row({ value: { value: "6.6", unit: "L" }, printed_text_en: "6.6*2" })));
  assert(!bookWordsSupport(row({ value: { value: "6.4", unit: "L" }, printed_text_en: "6.6*2" })));
});

Deno.test("fluid grade: codes must be printed, most words too", () => {
  const line = "Except turbo vehicles: Toyota Genuine Motor Oil SAE 5W-30 (API classification SN/RC, ILSAC standard GF-5)";
  assert(bookWordsSupport(row({ key: "engine_oil_grade", value: { value: "Toyota Genuine Motor Oil SAE 5W-30" }, printed_text_en: line })));
  assert(!bookWordsSupport(row({ key: "engine_oil_grade", value: { value: "Toyota Genuine Motor Oil SAE 0W-20" }, printed_text_en: line })));
});

Deno.test("a value kept in Japanese is never approved as it stands", () => {
  const r = row({ kind: "fuel", key: "fuel_grade", value: { value: "無鉛レギュラーガソリン" }, printed_text: "無鉛レギュラーガソリン", printed_text_en: "Unleaded regular gasoline Gasoline 70" });
  assert(!bookWordsSupport(r));
  assertEquals(planRow(r).action, "judge");
});

Deno.test("battery: dashes do not matter", () => {
  assert(bookWordsSupport(row({ kind: "battery", key: "battery_jis", value: { value: "N55" }, printed_text_en: "Capacity/Type: N-55*2 *4" })));
  assert(bookWordsSupport(row({ kind: "battery", key: "battery_jis", value: { value: "44B19L-MF" }, printed_text_en: "Capacity / Type 32AH(5)/44B19L-MF*2" })));
  assert(!bookWordsSupport(row({ kind: "battery", key: "battery_jis", value: { value: "38B19L" }, printed_text_en: "Capacity/type 27AH(5)/34B17L *3" })));
});

Deno.test("bulb: watts, bulb code and LED", () => {
  assert(bookWordsSupport(row({ kind: "bulb", key: "front_fog", value: { wattage_w: 35 }, printed_text_en: "Fog light✤ 12V-35W" })));
  assert(bookWordsSupport(row({ kind: "bulb", key: "low", value: { bulb_ref: "D4R", wattage_w: "35" }, printed_text_en: "Low beam (discharge headlamp: D4R) 35" })));
  assert(bookWordsSupport(row({ kind: "bulb", key: "low", value: { is_led: true, bulb_ref: "LED", wattage_w: "LED" }, printed_text_en: "Vehicles with LED headlamps★ Low beam LED ※1" })));
  assert(bookWordsSupport(row({ kind: "bulb", key: "ash", value: { watts: 1.2 }, printed_text_en: "Ashtray light 1.2" })));
  assert(!bookWordsSupport(row({ kind: "bulb", key: "back", value: { wattage_w: 21 }, printed_text_en: "Back-up light 12V-16W" })));
});

Deno.test("tyre: size and pressure; front and rear on one line", () => {
  assert(bookWordsSupport(row({ kind: "tyre", key: "front", value: { size: "185/60R15", pressure_kpa: 220 }, printed_text_en: "185/60R15 84H 4WD vehicle (4-wheel drive) 15×5 1/2J 220 (2.2)" })));
  const both = "225/40R18 88W 18 x 8J Front: 230 (2.3) Rear: 210 (2.1)";
  assert(bookWordsSupport(row({ kind: "tyre", key: "rear", value: { size: "225/40R18", pressure_kpa: 210 }, printed_text_en: both })));
  assert(!bookWordsSupport(row({ kind: "tyre", key: "front", value: { size: "225/40R18", pressure_kpa: 210 }, printed_text_en: both })));
  assertEquals(wheelPressure(both, "front"), "230");
  // A pressures-only line found for this value: the pressure decides.
  assert(bookWordsSupport(row({ kind: "tyre", key: "front", value: { size: "195/80R15", pressure_kpa: 350 }, printed_text_en: "Light load 350 (3.50) 350 (3.50)" })));
  // The line prints another size: never proved.
  assert(!bookWordsSupport(row({ kind: "tyre", key: "front", value: { size: "185/55R16", pressure_kpa: 230 }, printed_text_en: "185/60R16 86H 16x6J 230 (2.3)" })));
  // Front wheels 240 for a 230 value: not proved (goes to the judge).
  assert(!bookWordsSupport(row({ kind: "tyre", key: "front", value: { size: "185/60R15", pressure_kpa: 230 }, printed_text_en: "Front wheels: 240 (2.4)*2" })));
  assertEquals(tyrePressures("185/60R15 84H 15 x 5 1/2J Type C*: 230 (2.3)"), ["230"]);
});

Deno.test("one-letter slip the line proves is fixed (ETB22 -> ETBE22)", () => {
  const r = row({ kind: "fuel", key: "fuel_grade", value: { value: "Regular gasoline-ethanol blended gasoline (E10/ETB22)" }, printed_text_en: "Fuel type: Unleaded regular gasoline / Regular bio-blend gasoline (E10/ETBE22)" });
  // Words differ too much for a plain approve, so no fix either: the judge decides.
  assertEquals(oneLetterFix(r), null);
  const r2 = row({ kind: "fuel", key: "fuel_grade", value: { value: "Regular bio-blend gasoline (E10/ETB22)" }, printed_text_en: "Fuel type: Unleaded regular gasoline / Regular bio-blend gasoline (E10/ETBE22)" });
  assertEquals(oneLetterFix(r2)?.value, "Regular bio-blend gasoline (E10/ETBE22)");
  assertEquals(planRow(r2).action, "fix");
});

Deno.test("placement notes close a value with its reason", () => {
  assertEquals(closeForNote("This book covers none of these cars (another engine or market), so no car is ticked.")?.kind, "no_car");
  assertEquals(closeForNote("The cars this book covers have no turbo version, so no car is ticked.")?.kind, "no_car");
  assertEquals(closeForNote("The manual gives this figure for MANUAL GEARBOX, and the cars this book covers have no MANUAL GEARBOX version, so no car is ticked.")?.kind, "no_car");
  assertEquals(closeForNote("This line names the oil brand only; the grade the book prints beside it is the car's figure.")?.kind, "duplicate");
  assertEquals(closeForNote("This grade is already allowed on 0W-20, so the book prints this one value twice and it waits here.")?.kind, "duplicate");
  assertEquals(closeForNote("This book prints 5.5 L for this car and key as well, so no car is ticked for either value. Choose the right one."), null);
});

Deno.test("plan: no words yet waits; no car goes to the judge; a proved value is approved", () => {
  assertEquals(planRow(row({ printed_text: null, printed_tries: 0 })).action, "skip");
  assertEquals(planRow(row({ value: { value: "5.5" }, printed_text_en: "5.5", version_ids: [] })).action, "judge");
  const p = planRow(row({ value: { value: "5.5" }, printed_text_en: "5.5", version_ids: [CAR_A, CAR_B], newer_edition_car_ids: [CAR_B] }));
  assertEquals(p, { action: "approve", rule: "book_words", cars: [CAR_A] });
});

Deno.test("Honda Fit fuel: one line, two allowed values", () => {
  const refusal = "this book already gives this car Regular gasoline-ethanol blended gasoline (E10/ETBE22) for fuel_grade; this value is Unleaded regular gasoline";
  assertEquals(clashOther(refusal), "Regular gasoline-ethanol blended gasoline (E10/ETBE22)");
  const r = row({ kind: "fuel", key: "fuel_grade", value: { value: "Unleaded regular gasoline" }, printed_text_en: "Fuel type: Unleaded regular gasoline / Regular bio-blend gasoline (E10/ETBE22)" });
  assert(sameLineNames(r, "Regular bio-blend gasoline (E10/ETBE22)"));
  assert(!sameLineNames(r, "Premium unleaded gasoline"));
});

Deno.test("judge: listed cars only, fixes only from printed words, Japanese turned into English", () => {
  const cars = [{ id: CAR_A, label: "Fit 2WD" }, { id: CAR_B, label: "Fit 4WD" }];
  const jp = row({ id: "r1", kind: "fuel", key: "fuel_grade", value: { value: "無鉛レギュラーガソリン" }, printed_text: "無鉛レギュラーガソリン", printed_text_en: "Unleaded regular gasoline Gasoline 70" });
  const tyre = row({ id: "r2", kind: "tyre", key: "front", value: { size: "185/60R15", pressure_kpa: 230 }, printed_text_en: "Front wheels: 240 (2.4)*2" });
  const twin = row({ id: "r3", value: { value: "5.5" }, printed_text_en: "MT 5.5 / CVT 4.2", version_ids: [] });
  const answers = parseJudgeAnswer({
    values: [
      { id: "r1", action: "fix", cars: ["C1", "C2"], value: { value: "Unleaded regular gasoline" } },
      { id: "r2", action: "fix", cars: ["C2"], value: { pressure_kpa: 240 } },
      { id: "r3", action: "approve", cars: ["C9"] },
      { id: "zz", action: "close", kind: "other", reason: "not asked about this one" },
    ],
  }, [jp, tyre, twin], cars);
  assertEquals(answers.length, 2);
  assertEquals(answers[0], { id: "r1", action: "fix", cars: [CAR_A, CAR_B], value: { value: "Unleaded regular gasoline" } });
  assertEquals(answers[1], { id: "r2", action: "fix", cars: [CAR_B], value: { size: "185/60R15", pressure_kpa: 240 } });

  // An invented figure is dropped; a Japanese approve is dropped.
  const dropped = parseJudgeAnswer({
    values: [
      { id: "r2", action: "fix", cars: ["C1"], value: { pressure_kpa: 250 } },
      { id: "r1", action: "approve", cars: ["C1"] },
      { id: "r3", action: "close", kind: "duplicate", reason: "short" },
    ],
  }, [jp, tyre, twin], cars);
  assertEquals(dropped, []);
  assert(buildJudgePrompt({ title: "Fit", market: "JP", pageNo: 382, cars, rows: [jp] }).includes("C1: Fit 2WD"));
});

// ------------------------------------------------------------------------------------------------------------------
// The pass, with a fake database
// ------------------------------------------------------------------------------------------------------------------

type Call = { name: string; args: Record<string, unknown> };

function fakeDb(rows: Array<Record<string, unknown>>, opts: { approveRefusal?: string; otherActive?: Record<string, unknown>; prevLog?: Array<Record<string, unknown>>; fixError?: string } = {}) {
  const calls: Call[] = [];
  const inserted: unknown[] = [];
  const query = (table: string) => {
    const filters: Record<string, unknown> = {};
    const q: Record<string, unknown> = {};
    const chain = () => q;
    Object.assign(q, {
      select: chain, order: chain, limit: chain, lt: chain, not: chain, is: chain,
      eq: (k: string, v: unknown) => ((filters[k] = v), q),
      in: (k: string, v: unknown) => ((filters[k] = v), q),
      insert: (data: unknown) => {
        inserted.push(data);
        return Promise.resolve({ error: null });
      },
      then: (ok: (r: unknown) => unknown) => {
        if (table === "maintenance_manual_spec_row" && Array.isArray(filters.status) && (filters.status as string[]).includes("active") && filters.kind) {
          return Promise.resolve({ data: opts.otherActive ? [opts.otherActive] : [], error: null }).then(ok);
        }
        if (table === "maintenance_manual_spec_row" && filters.status === "draft") return Promise.resolve({ data: rows, error: null }).then(ok);
        if (table === "maintenance_manual_spec_row") return Promise.resolve({ data: rows, error: null }).then(ok);
        if (table === "mm_final_log") return Promise.resolve({ data: opts.prevLog ?? [], error: null }).then(ok);
        if (table === "vehicle_catalog" || table === "vehicle_catalog_live") return Promise.resolve({ data: [{ id: CAR_A, make: "Honda", model: "Fit", drivetrain: "2WD" }], error: null }).then(ok);
        return Promise.resolve({ data: [], error: null }).then(ok);
      },
    });
    return q;
  };
  const supabase = {
    from: query,
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      if (name === "mm_final_books_next") return Promise.resolve({ data: [{ manual_id: "bbbbbbbb-0000-4000-8000-000000000001", title: "Fit", market: "JP", file_key: "k", page_offset: 0 }], error: null });
      if (name === "mm_decide_run_start") return Promise.resolve({ data: "run-1", error: null });
      if (name === "maintenance_manual_spec_approve") {
        return Promise.resolve({
          data: opts.approveRefusal
            ? [{ written_version_id: CAR_A, refused_reason: opts.approveRefusal }]
            : [{ written_version_id: CAR_A, refused_reason: null, changed: true }],
          error: null,
        });
      }
      if (name === "mm_final_fix" && opts.fixError) return Promise.resolve({ data: null, error: { message: opts.fixError } });
      if (name === "mm_final_also_add") return Promise.resolve({ data: { value: "old" }, error: null });
      return Promise.resolve({ data: 1, error: null });
    },
  };
  return { supabase: supabase as never, calls, inserted };
}

const baseDeps = {
  model: "m",
  readPage: () => Promise.resolve({ values: [] }),
  pagePdf: () => Promise.resolve(new Uint8Array([1])),
  checkGuards: () => Promise.resolve(),
  now: () => new Date(),
};

Deno.test("pass, dry: logs what it would do and writes nothing", async () => {
  const db = fakeDb([
    { id: "s1", manual_id: "m", kind: "fluid", key: "coolant_capacity_l", value: { value: "5.8" }, version_ids: [CAR_A], printed_text: "5.8", printed_tries: 1, evidence_page: 3 },
    { id: "s2", manual_id: "m", kind: "fluid", key: "coolant_capacity_l", value: { value: "5.8" }, version_ids: [], draft_note: "The cars this book covers have no turbo version, so no car is ticked.", evidence_page: 3 },
  ]);
  const out = await runFinalPass({ ...baseDeps, supabase: db.supabase, mode: "dry" }, { budgetMs: 60_000 });
  assertEquals([out.approved, out.closed], [1, 1]);
  assertEquals(db.calls.map((c) => c.name), ["mm_final_books_next"]);
  assertEquals((db.inserted[0] as unknown[]).length, 2);
});

Deno.test("pass, on: approves through the one writer, closes, finishes the run", async () => {
  const db = fakeDb([
    { id: "s1", manual_id: "m", kind: "fluid", key: "coolant_capacity_l", value: { value: "5.8" }, version_ids: [CAR_A], printed_text: "5.8", printed_tries: 1, evidence_page: 3 },
    { id: "s2", manual_id: "m", kind: "fluid", key: "k", value: { value: "1" }, version_ids: [], draft_note: "This book covers none of these cars (another engine or market), so no car is ticked.", evidence_page: 3 },
  ]);
  const out = await runFinalPass({ ...baseDeps, supabase: db.supabase, mode: "on" }, { budgetMs: 60_000 });
  assertEquals([out.approved, out.closed], [1, 1]);
  const names = db.calls.map((c) => c.name);
  assert(names.includes("maintenance_manual_spec_approve"));
  assert(names.includes("mm_final_close"));
  assertEquals(names[names.length - 1], "mm_decide_run_finish");
  assertEquals(db.calls.find((c) => c.name === "maintenance_manual_spec_approve")?.args.p_rule_run, "run-1");
});

Deno.test("pass, on: a refusal whose line names the other value merges (Honda Fit)", async () => {
  const db = fakeDb(
    [{ id: "s1", manual_id: "m", kind: "fuel", key: "fuel_grade", value: { value: "Unleaded regular gasoline" }, version_ids: [CAR_A], printed_text: "無鉛レギュラーガソリン / レギュラーバイオ混合ガソリン(E10/ETBE22)", printed_text_en: "Unleaded regular gasoline / Regular bio-blend gasoline (E10/ETBE22)", printed_tries: 1, evidence_page: 3 }],
    {
      approveRefusal: "this book already gives this car Regular bio-blend gasoline (E10/ETBE22) for fuel_grade; this value is Unleaded regular gasoline",
      otherActive: { id: "other", value: { value: "Regular bio-blend gasoline (E10/ETBE22)" }, version_ids: [CAR_A] },
    },
  );
  const out = await runFinalPass({ ...baseDeps, supabase: db.supabase, mode: "on" }, { budgetMs: 60_000 });
  assertEquals([out.merged, out.closed, out.approved], [1, 1, 0]);
  assertEquals(db.calls.find((c) => c.name === "mm_final_also_add")?.args, { p_spec_id: "other", p_also: "Unleaded regular gasoline" });
});

Deno.test("pass: out of credit stops the judge with no try used", async () => {
  const db = fakeDb([
    { id: "s1", manual_id: "m", kind: "fluid", key: "k", value: { value: "5.5" }, version_ids: [], printed_text: "MT 5.5 / CVT 4.2", printed_tries: 1, evidence_page: 3 },
  ]);
  const out = await runFinalPass({
    ...baseDeps,
    supabase: db.supabase,
    mode: "on",
    checkGuards: () => Promise.reject(new ProviderBlockedError("gemini" as never, "budget_daily", "paused")),
  }, { budgetMs: 60_000 });
  assertEquals(out.stopped, "budget");
  assertEquals(out.tried, 0);
});

Deno.test("every car decided by a newer edition: skipped, never judged (8 Dec live dry run)", () => {
  const r = row({
    kind: "fluid",
    key: "brake_fluid",
    value: { value: "Toyota Genuine Brake Fluid 2500H" },
    printed_text: "トヨタ純正ブレーキフルード 2500H",
    printed_text_en: "Toyota Genuine Brake Fluid 2500H",
    version_ids: [CAR_A],
    newer_edition_car_ids: [CAR_A],
  });
  assertEquals(planRow(r), { action: "skip", rule: "newer_edition" });
  // One car still open: decided for that car only.
  const r2 = row({ ...r, version_ids: [CAR_A, CAR_B] });
  assertEquals(planRow(r2), { action: "approve", rule: "book_words", cars: [CAR_B] });
});

Deno.test("a code is checked whole: HGF-2 is not proved by a line printing HCF-2, and is fixed to it (8 Dec dry run)", () => {
  const r = row({
    kind: "fluid",
    key: "transmission_fluid",
    value: { value: "Honda Genuine Ultra HGF-2" },
    printed_text: "指定液 Honda 純正ウルトラ HCF-2",
    printed_text_en: "Designated fluid: Honda Genuine Ultra HCF-2",
  });
  assertEquals(bookWordsSupport(r), false);
  assertEquals(planRow(r), {
    action: "fix",
    rule: "one_letter",
    value: { value: "Honda Genuine Ultra HCF-2" },
    cars: [CAR_A],
    why: "One letter differed from the book's printed words.",
  });
});

Deno.test("a line that says which cars, or prints two figures, goes to the judge (8 Dec dry run)", () => {
  const lines: Array<[string, string, Record<string, unknown>]> = [
    ["fluid", "Turbo model M/T model: 5.5 (Vehicles with rear heater: 5.9)", { unit: "L", value: "5.9" }],
    ["fluid", "Transmission oil Replacement amount (ℓ) A/T models Approx. 1.7 (drain), Approx. 4.6 (total capacity)", { unit: "L", value: "4.6" }],
    ["fluid", "Transmission oil - Replacement amount (ℓ) - M/T vehicles - 2WD: approx. 1.1", { unit: "L", value: "1.1" }],
    ["tyre", "185/60R15 84H 15 × 5 1/2J Type A*: 270 (2.7)", { size: "185/60R15", pressure_kpa: 270 }],
  ];
  for (const [kind, en, value] of lines) {
    assertEquals(planRow(row({ kind, key: kind === "tyre" ? "front" : "coolant_capacity_l", value, printed_text: en, printed_text_en: en })).rule, "conditions", en);
  }
  // A plain line still approves on the words alone.
  for (const [kind, en, value] of [
    ["fluid", "Toyota Genuine ATF WS 3.8", { unit: "L", value: "3.8" }],
    ["fluid", "Wide 3.55", { unit: "L", value: "3.55" }],
    ["bulb", "Back-up light 16", { watts: 16 }],
    ["fluid", "Toyota Genuine Brake Fluid 2500H", { value: "Toyota Genuine Brake Fluid 2500H" }],
  ] as Array<[string, string, Record<string, unknown>]>) {
    assertEquals(planRow(row({ kind, key: "k", value, printed_text: en, printed_text_en: en })).action, "approve", en);
  }
});

Deno.test("judge approval of a tyre: size and this pressure printed is enough (the page's headings say front / rear)", () => {
  const en = "195/65R15 91S 15 × 6 1/2J 260 (2.6) 250 (2.5)";
  const r = row({ kind: "tyre", key: "rear", value: { size: "195/65R15", pressure_kpa: 250 }, printed_text: en, printed_text_en: en });
  assertEquals(bookWordsSupport(r), false);
  assertEquals(judgeApprovePrinted(r), true);
  assertEquals(judgeApprovePrinted({ ...r, value: { size: "195/65R15", pressure_kpa: 240 } }), false);
  assertEquals(judgeApprovePrinted({ ...r, value: { size: "185/65R15", pressure_kpa: 250 } }), false);
});

Deno.test("pass, on: 'a newer edition already gives' closes as newer edition; another refusal closes on the second try", async () => {
  const value = { id: "s1", manual_id: "m", kind: "fluid", key: "brake_fluid", value: { value: "DOT 4" }, version_ids: [CAR_A], printed_text: "DOT 4", printed_text_en: "DOT 4", printed_tries: 1, evidence_page: 3 };
  const db = fakeDb([value], { approveRefusal: "a newer edition already gives this figure for that car: Noah 2023" });
  const out = await runFinalPass({ ...baseDeps, supabase: db.supabase, mode: "on" }, { budgetMs: 60_000 });
  assertEquals(db.calls.find((c) => c.name === "mm_final_close")?.args.p_kind, "newer_edition");
  assertEquals(out.closed, 1);

  const clash = "this book already gives this car DOT 3 for brake_fluid; this value is DOT 4";
  const first = fakeDb([value], { approveRefusal: clash });
  await runFinalPass({ ...baseDeps, supabase: first.supabase, mode: "on" }, { budgetMs: 60_000 });
  assertEquals(first.calls.some((c) => c.name === "mm_final_close"), false);
  const second = fakeDb([{ ...value, final_tries: 1 }], { approveRefusal: clash });
  await runFinalPass({ ...baseDeps, supabase: second.supabase, mode: "on" }, { budgetMs: 60_000 });
  assertEquals(second.calls.find((c) => c.name === "mm_final_close")?.args.p_kind, "other");
});

Deno.test("judge names only cars a newer edition decides for: closed as newer edition, not dropped (8 Dec live)", () => {
  const en = "Loaded: Front wheels 230 (2.3), Rear wheels 250 (2.5)";
  const r = row({ id: "t1", kind: "tyre", key: "rear", value: { size: "265/65R17", pressure_kpa: 250 }, printed_text: en, printed_text_en: en, version_ids: [CAR_A, CAR_B], newer_edition_car_ids: [CAR_A] });
  const cars = [{ id: CAR_A, label: "Hilux 4WD" }, { id: CAR_B, label: "Hilux 2WD" }];
  assertEquals(parseJudgeAnswer({ values: [{ id: "t1", action: "approve", cars: ["C1"] }] }, [r], cars as never)[0].action, "close");
  assertEquals(parseJudgeAnswer({ values: [{ id: "t1", action: "approve", cars: ["C2"] }] }, [r], cars as never)[0], { id: "t1", action: "approve", cars: [CAR_B] });
});

Deno.test("judge fix with load index in the size is split; a bulb keeps its watts key", () => {
  assertEquals(normaliseFix({ kind: "tyre", value: { size: "185/75R15" } }, [["size", "195/80R15 107/105N LT"], ["pressure_kpa", "425"]]), [
    ["size", "195/80R15"],
    ["load_speed_index", "107/105N LT"],
    ["pressure_kpa", 425],
  ]);
  assertEquals(normaliseFix({ kind: "bulb", value: { watts: 22 } }, [["wattage_w", 21]]), [["watts", 21]]);
});

Deno.test("pass, on: a fix for a value with no printed line needs two reads that agree (8 Dec HiAce tables)", async () => {
  const value = { id: "v1", manual_id: "m", kind: "tyre", key: "rear", value: { size: "185/75R15", pressure_kpa: 425, load_speed_index: "106/104N LT" }, version_ids: [CAR_A], printed_text: null, printed_text_en: null, printed_tries: 2, evidence_page: 492 };
  const answer = { values: [{ id: "v1", action: "fix", cars: ["C1"], value: { size: "195/80R15 107/105N LT", pressure_kpa: 425 } }] };
  const deps = { ...baseDeps, readPage: () => Promise.resolve(answer) };

  const first = fakeDb([value]);
  const out1 = await runFinalPass({ ...deps, supabase: first.supabase, mode: "on" }, { budgetMs: 120_000 });
  assertEquals([out1.fixed, out1.approved], [0, 0]);
  assertEquals(first.calls.some((c) => c.name === "mm_final_fix"), false);

  const proposed = { size: "195/80R15", pressure_kpa: 425, load_speed_index: "107/105N LT" };
  const second = fakeDb([{ ...value, final_tries: 1 }], { prevLog: [{ spec_id: "v1", after: { proposed } }] });
  const out2 = await runFinalPass({ ...deps, supabase: second.supabase, mode: "on" }, { budgetMs: 120_000 });
  assertEquals([out2.fixed, out2.approved], [1, 1]);
  assertEquals(second.calls.find((c) => c.name === "mm_final_fix")?.args.p_value, proposed);

  const differs = fakeDb([{ ...value, final_tries: 1 }], { prevLog: [{ spec_id: "v1", after: { proposed: { ...proposed, pressure_kpa: 400 } } }] });
  const out3 = await runFinalPass({ ...deps, supabase: differs.supabase, mode: "on" }, { budgetMs: 120_000 });
  assertEquals([out3.fixed, out3.closed], [0, 1]);
});

Deno.test("judge fix: only changed fields must be printed; old-style sizes approve on their pressure line (8 Dec live)", () => {
  const cars = [{ id: CAR_A, label: "Corolla" }];
  const en = "Front wheels: 240 (2.4)*2";
  const r = row({ id: "f1", kind: "tyre", key: "front", value: { size: "185/60R15", wheel_size: "15x6J", pressure_kpa: 230, load_speed_index: "84H" }, printed_text: en, printed_text_en: en });
  const fix = parseJudgeAnswer({ values: [{ id: "f1", action: "fix", cars: ["C1"], value: { size: "185/60R15 84H", wheel_size: "15x6J", pressure_kpa: 240 } }] }, [r], cars as never);
  assertEquals(fix[0], { id: "f1", action: "fix", cars: [CAR_A], value: { size: "185/60R15", wheel_size: "15x6J", pressure_kpa: 240, load_speed_index: "84H" } });

  const old = row({ kind: "tyre", key: "rear", value: { size: "165R13-6PR LT", wheel_size: "13x5J", pressure_kpa: 300 }, printed_text: "300 {3.0} *3", printed_text_en: "300 {3.0} *3" });
  assertEquals(judgeApprovePrinted(old), true);
  assertEquals(judgeApprovePrinted({ ...old, value: { ...old.value, pressure_kpa: 280 } }), false);
  assertEquals(judgeApprovePrinted({ ...old, printed_text_en: "155R13-8PR LT 300 {3.0}", printed_text: "155R13-8PR LT 300 {3.0}" }), false);
});

Deno.test("pass, on: a one-read proposal on the last try keeps the try, so the next read settles it (8 Dec Corolla tyres stuck)", async () => {
  const value = { id: "v1", manual_id: "m", kind: "tyre", key: "rear", value: { size: "175/65R15", pressure_kpa: 220 }, version_ids: [CAR_A], printed_text: null, printed_text_en: null, printed_tries: 2, evidence_page: 277, final_tries: 1 };
  const answer = { values: [{ id: "v1", action: "fix", cars: ["C1"], value: { size: "175/65R15", pressure_kpa: 210 } }] };
  const db = fakeDb([value]);
  const out = await runFinalPass({ ...baseDeps, readPage: () => Promise.resolve(answer), supabase: db.supabase, mode: "on" }, { budgetMs: 120_000 });
  assertEquals([out.fixed, out.closed], [0, 0]);
  assertEquals(db.calls.some((c) => c.name === "mm_final_tried"), false);
});

Deno.test("pass, on: a fix that would copy another value of the book closes as duplicate (8 Dec front turn signal 21 W)", async () => {
  const value = { id: "v1", manual_id: "m", kind: "bulb", key: "Front turn signal", value: { watts: 5 }, version_ids: [CAR_A], printed_text: null, printed_text_en: null, printed_tries: 2, evidence_page: 322, final_tries: 1 };
  const answer = { values: [{ id: "v1", action: "fix", cars: ["C1"], value: { wattage_w: 21 } }] };
  const db = fakeDb([value], { fixError: 'duplicate key value violates unique constraint "maintenance_manual_spec_row_once_per_book"', prevLog: [{ spec_id: "v1", after: { proposed: { watts: 21 } } }] });
  const out = await runFinalPass({ ...baseDeps, readPage: () => Promise.resolve(answer), supabase: db.supabase, mode: "on" }, { budgetMs: 120_000 });
  assertEquals([out.fixed, out.closed, out.approved], [0, 1, 0]);
  assertEquals(db.calls.find((c) => c.name === "mm_final_close")?.args.p_kind, "duplicate");
});
