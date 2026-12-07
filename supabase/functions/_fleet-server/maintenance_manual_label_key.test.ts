/**
 * 6 Dec 2026 — Batch A of the manuals → cars fix (docs/manuals-car-matching-second-opinion.md, Rounds 1–3).
 *   A1 `specLabelKey`: one spelling of the book's own words, for comparing only.
 *   A2 `resolveDraftClashes`: two figures under different printed words are two options of the car, not a clash.
 *   A3 `versionsInYears(..., { strict: true })` + `planDraftTicks` `yearsMiss`: never "every car" when the book's years
 *      reach none of them.
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import { specLabelKey } from "./maintenance_manual_item.ts";
import { type DraftRow, PLAIN_FIGURE_NOTE, resolveDraftClashes, versionsInYears } from "./maintenance_manual_specs_prompt.ts";
import { planDraftTicks, YEARS_MISS_NOTE } from "./maintenance_manual_car_match.ts";

// ---------------------------------------------------------------------------------------------------------------------
// A1
// ---------------------------------------------------------------------------------------------------------------------

Deno.test("A1: two spellings of one printed option are one key", () => {
  assertEquals(specLabelKey("4wd, wide body"), specLabelKey("Wide-body 4WD"));
  assertEquals(specLabelKey("4wd, wide body"), "4wd body wide");
  assertEquals(specLabelKey("fr, standard body"), specLabelKey("FR standard-body"));
});

Deno.test("A1: different options stay different; a 'without' never folds into 'with'", () => {
  assert(specLabelKey("4wd, wide body") !== specLabelKey("4wd, standard body"));
  assert(specLabelKey("with rear wiper") !== specLabelKey("without rear wiper"));
  assert(specLabelKey("with rear wiper (gr sport)") !== specLabelKey("with rear wiper (except gr sport)"));
  assertEquals(specLabelKey("with rear wiper"), specLabelKey("rear wiper"));
});

Deno.test("A1 (7 Dec): a 'without' turns around only the words of its own part", () => {
  // The Coaster cold-climate coolant table: four printed options, four keys.
  const keys = [
    "Long frame, with heater, cold-climate vehicle without power heater",
    "Long frame, without heater, cold-climate vehicle without power heater",
    "Long frame, without heater, cold-climate vehicle with power heater",
    "Long frame, with heater, cold-climate vehicle with power heater",
  ].map(specLabelKey);
  assertEquals(new Set(keys).size, 4);
  assertEquals(specLabelKey("with heater, without power heater"), "!heater !power heater");
  assertEquals(specLabelKey("without rear wiper"), "!rear !wiper");
  // The words after the part's end are the label's own again.
  assertEquals(specLabelKey("without heater, cold-climate"), specLabelKey("cold climate, without heater"));
  assert(specLabelKey("without heater, cold-climate") !== specLabelKey("without heater cold-climate"));
});

Deno.test("A1 (7 Dec round 2): a word printed again in another part counts again", () => {
  // Coaster 2018 p328: 23 L "With heater, cold-climate vehicle with power heater", 22 L "Cold-climate vehicle with power heater".
  assert(specLabelKey("With heater, cold-climate vehicle with power heater") !== specLabelKey("Cold-climate vehicle with power heater"));
  assertEquals(specLabelKey("With heater, cold-climate vehicle with power heater"), "climate cold heater heater power");
  // Inside one part a word still counts once; spellings still meet.
  assertEquals(specLabelKey("drain/refill"), "drain");
  assertEquals(specLabelKey("4wd, wide body"), specLabelKey("Wide-body 4WD"));
  const rows = [
    fluid("coolant_capacity_l", "With heater, cold-climate vehicle with power heater", "23", ["c"]),
    fluid("coolant_capacity_l", "Cold-climate vehicle with power heater", "22", ["c"]),
  ];
  resolveDraftClashes(rows);
  assertEquals(rows.map((r) => r.version_ids), [["c"], ["c"]]);
});

Deno.test("A2 (7 Dec): the Coaster cold-climate table keeps every figure on its car", () => {
  const rows = [
    fluid("coolant_capacity_l", "Long frame, with heater, cold-climate vehicle without power heater", "20", ["gdb110"]),
    fluid("coolant_capacity_l", "Long frame, without heater, cold-climate vehicle without power heater", "19", ["gdb110"]),
    fluid("coolant_capacity_l", "Long frame, without heater, cold-climate vehicle with power heater", "22.4", ["gdb110"]),
  ];
  resolveDraftClashes(rows);
  for (const r of rows) {
    assertEquals(r.version_ids, ["gdb110"], `${r.appliesTo}: ${r.draft_note}`);
    assertEquals(r.draft_note, null);
  }
});

Deno.test("A2 (7 Dec): the HiAce oil page: the named fuel's grade wins over the plain grades", () => {
  const grade = (appliesTo: string | null, value: string, cars: string[]): DraftRow => ({
    kind: "fluid",
    key: "engine_oil_grade",
    appliesTo,
    value: { value },
    confidence: "likely",
    version_ids: [...cars],
    draft_note: null,
  });
  const cars = [
    { id: "dsl", label: "dsl", fuelType: "Diesel", fuelCategory: "Diesel", engineType: "Diesel" },
    { id: "gas", label: "gas", fuelType: "Petrol", fuelCategory: "Gas", engineType: "Petrol" },
  ];
  // HiAce 2018: p457 "Gasoline" 0W-20, p458 plain 0W-20, p459 "Diesel, JASO DL-1", p460 plain 0W-30.
  const rows = [
    grade("Gasoline", "0W-20", ["gas"]),
    grade(null, "0W-20", ["dsl", "gas"]),
    grade("Diesel, JASO DL-1", "Toyota Genuine Castle Diesel Oil DL-1 0W-30", ["dsl"]),
    grade(null, "0W-30", ["dsl", "gas"]),
  ];
  resolveDraftClashes(rows, undefined, cars);
  assertEquals(rows.map((r) => r.version_ids), [["gas"], [], ["dsl"], []]);
  assert(!rows.some((r) => String(r.draft_note ?? "").includes("Choose the right one")));
  assertEquals(rows[1].draft_note, PLAIN_FIGURE_NOTE);
});

Deno.test("A2 (7 Dec): two plain figures and no named one are still a question", () => {
  const cars = [{ id: "c", label: "c", fuelType: "Diesel", fuelCategory: "Diesel" }];
  const rows = [fluid("coolant_capacity_l", null, "17.9", ["c"]), fluid("coolant_capacity_l", null, "19.2", ["c"])];
  resolveDraftClashes(rows, undefined, cars);
  assertEquals(rows.map((r) => r.version_ids), [[], []]);
  // A named figure the car is NOT proven to be (no fuel on the car) never wins either.
  const unknown = [{ id: "u", label: "u" }];
  const rows2 = [fluid("coolant_capacity_l", "Diesel", "17.9", ["u"]), fluid("coolant_capacity_l", null, "19.2", ["u"])];
  resolveDraftClashes(rows2, undefined, unknown);
  assertEquals(rows2[1].version_ids, ["u"]);
  assert(rows2[1].draft_note !== PLAIN_FIGURE_NOTE);
});

Deno.test("A1: the drain words are one key", () => {
  assertEquals(specLabelKey("drain"), "drain");
  assertEquals(specLabelKey("refill"), "drain");
  assertEquals(specLabelKey("at change"), "drain");
  assertEquals(specLabelKey("drain/refill"), "drain");
  assertEquals(specLabelKey("オイル交換時"), specLabelKey("オイル drain"));
});

Deno.test("A1: Japanese words are kept; nothing becomes nothing", () => {
  assertEquals(specLabelKey("ドアミラー"), "ドアミラー");
  assert(specLabelKey("ドアミラー") !== specLabelKey("オイル交換時"));
  assertEquals(specLabelKey(null), null);
  assertEquals(specLabelKey("  , ; "), null);
  assertEquals(specLabelKey("sat"), "sat");
});

// ---------------------------------------------------------------------------------------------------------------------
// A2
// ---------------------------------------------------------------------------------------------------------------------

const fluid = (key: string, appliesTo: string | null, value: string, cars: string[]): DraftRow => ({
  kind: "fluid",
  key,
  appliesTo,
  value: { value, unit: "L" },
  confidence: "likely",
  version_ids: [...cars],
  draft_note: null,
});

Deno.test("A2: the HiAce rear-diff table (p488) keeps every figure on its cars", () => {
  const rows = [
    fluid("differential_oil_capacity_l", "Rear, 4WD, wide body", "3.4", ["h4"]),
    fluid("differential_oil_capacity_l", "Rear, 4WD, standard body", "3.3", ["h4"]),
    fluid("differential_oil_capacity_l", "Rear, FR, wide body", "3.12", ["h2"]),
    fluid("differential_oil_capacity_l", "Rear, FR, standard body", "3.05", ["h2"]),
  ];
  resolveDraftClashes(rows);
  for (const r of rows) {
    assert(r.version_ids.length === 1, `${r.appliesTo} lost its car: ${r.draft_note}`);
    assertEquals(r.draft_note, null);
    assertEquals(r.confidence, "likely");
  }
});

Deno.test("A2: the Aqua GR SPORT washer (2.3 / 4.8) keeps both figures", () => {
  const rows = [
    fluid("washer_capacity_l", "With rear wiper (GR SPORT)", "2.3", ["aqua"]),
    fluid("washer_capacity_l", "With rear wiper (except GR SPORT)", "4.8", ["aqua"]),
  ];
  resolveDraftClashes(rows);
  assertEquals(rows.map((r) => r.version_ids), [["aqua"], ["aqua"]]);
});

Deno.test("A2: same words (or none), different figures = still a clash: both wait for a person", () => {
  const coaster = [
    fluid("coolant_capacity_l", null, "17.9", ["c"]),
    fluid("coolant_capacity_l", null, "19.2", ["c"]),
    fluid("coolant_capacity_l", null, "23.6", ["c"]),
  ];
  resolveDraftClashes(coaster);
  for (const r of coaster) {
    assertEquals(r.version_ids, []);
    assertEquals(r.confidence, "uncertain");
    assert(String(r.draft_note).includes("so no car is ticked"));
  }
  // Two spellings of one option with different figures are one option printed twice: a clash.
  const twice = [
    fluid("differential_oil_capacity_l", "Rear, 4WD, wide body", "3.4", ["h4"]),
    fluid("differential_oil_capacity_l", "Rear, wide-body 4WD", "3.6", ["h4"]),
  ];
  resolveDraftClashes(twice);
  assertEquals(twice.map((r) => r.version_ids), [[], []]);
});

// ---------------------------------------------------------------------------------------------------------------------
// A3
// ---------------------------------------------------------------------------------------------------------------------

const v = (id: string, yearFrom: number | null, yearTo: number | null, monthFrom?: number, monthTo?: number) => ({
  id,
  label: id,
  yearFrom,
  yearTo,
  ...(monthFrom ? { monthFrom } : {}),
  ...(monthTo ? { monthTo } : {}),
});

Deno.test("A3: a 2026 Camry book is never pre-ticked onto 2017–2023 Camrys (strict)", () => {
  const camrys = [v("AXVH70", 2017, 2023), v("AXVH75", 2019, 2023)];
  // The screens keep the old answer ...
  assertEquals(versionsInYears(camrys, 2026, null, 1).length, 2);
  assertEquals(versionsInYears(camrys, 2026, null).length, 2);
  // ... placement does not.
  assertEquals(versionsInYears(camrys, 2026, null, 1, null, { strict: true }), []);
  assertEquals(versionsInYears(camrys, 2026, null, null, null, { strict: true }), []);
});

Deno.test("A3: strict still finds a long-run car the book's years overlap (2021 book, car built from 2019)", () => {
  const corollas = [v("e210", 2019, null), v("e170", 2013, 2018)];
  assertEquals(versionsInYears(corollas, 2021, null, null, null, { strict: true }).map((x) => x.id), ["e210"]);
  // The 2021 rule (a version that STARTS in the book's years) still wins when it finds one.
  const all = [v("roomy-2016", 2016, 2020), v("thor-2016", 2016, 2022), v("roomy-2020", 2020, null), v("turbo-2020", 2020, null)];
  assertEquals(versionsInYears(all, 2020, null, null, null, { strict: true }).map((x) => x.id), ["roomy-2020", "turbo-2020"]);
  // A book with no years: every car, as before.
  assertEquals(versionsInYears(all, null, null, null, null, { strict: true }).length, 4);
  // HiAce H200 (2004 → open) and a 2022 book, known to the month: the van is kept.
  assertEquals(versionsInYears([v("TRH219W", 2004, null)], 2022, null, 3, null, { strict: true }).length, 1);
});

Deno.test("A3: a book whose years reach no car says so on its waiting values", () => {
  const ticks = planDraftTicks({
    drafts: [{ id: "r1", kind: "fluid", key: "coolant_capacity_l", value: { value: "6.5", unit: "L" }, applies_to: null, draft_note: null, version_ids: ["AXVH70"], confidence: "likely" }],
    versions: [],
    book: { engineCodes: null, market: null } as never,
    yearsMiss: true,
  });
  assertEquals(ticks[0].version_ids, []);
  assertEquals(ticks[0].confidence, "uncertain");
  assertEquals(ticks[0].draft_note, YEARS_MISS_NOTE);
});
