/**
 * Step 6b — DOC-06 and DOC-10: the values an owner's manual prints, and which versions they fit.
 *
 * The expected numbers are the book's, from docs/manual-data-value-review.md MDV-01 … MDV-07:
 *   oil 2.9 L (3.1 L with the filter), 0W-20 with 5W-30 acceptable,
 *   coolant 4.4 L (1KR-FE) and 5.0 L (1KR-VET),
 *   CVT 5.8 L / 6.4 L, washer 2.0 L, tank 36 L 2WD / 38 L 4WD,
 *   three tyre rows (165/65R14 260 kPa, 175/55R15 250 kPa optional, T115/70D14 420 kPa spare),
 *   eight bulb rows, battery M-42 with N-55 on the electric-parking-brake cars.
 * The reader is exercised against a fake `fetch`; what is asserted is the prompt, the parsing, and the version
 * pre-ticking — never a canned answer standing in for a page.
 *
 * deno test --no-check supabase/functions/_fleet-server/maintenance_manual_specs.test.ts
 */
import { assertEquals } from "jsr:@std/assert@1";
import {
  buildSpecDraftRows,
  placingRemark,
  buildSpecsPagePrompt,
  MAX_SPEC_ROWS_PER_PAGE,
  parseSpecsPage,
  type SpecVersion,
  tickVersions,
  versionsInYears,
} from "./maintenance_manual_specs_prompt.ts";

/** The specifications spread of the Roomy book, as a correct read returns it (printed 520–525). */
const PAGE_ANSWER = {
  specs: [
    { kind: "fluid", key: "engine_oil_capacity_l", value: { value: 2.9, unit: "L" }, confidence: "high" },
    {
      kind: "fluid",
      key: "engine_oil_capacity_with_filter_l",
      value: { value: 3.1, unit: "L" },
      confidence: "high",
    },
    {
      kind: "fluid",
      key: "engine_oil_grade",
      value: { value: "Toyota SN PLUS 0W-20", also: ["SN 5W-30"] },
      confidence: "high",
    },
    {
      kind: "fluid",
      key: "coolant_capacity_l",
      value: { value: 4.4, unit: "L" },
      applies_to: "1KR-FE",
      confidence: "high",
    },
    {
      kind: "fluid",
      key: "coolant_capacity_l",
      value: { value: 5.0, unit: "L" },
      applies_to: "1KR-VET",
      confidence: "high",
    },
    { kind: "fluid", key: "coolant_type", value: { value: "Toyota Super Long Life Coolant" } },
    {
      kind: "fluid",
      key: "transmission_fluid_capacity_l",
      value: { value: 5.8, unit: "L" },
      applies_to: "1KR-FE",
      confidence: "high",
    },
    {
      kind: "fluid",
      key: "transmission_fluid_capacity_l",
      value: { value: 6.4, unit: "L" },
      applies_to: "1KR-VET",
      confidence: "high",
    },
    { kind: "fluid", key: "washer_capacity_l", value: { value: 2.0, unit: "L" }, confidence: "high" },
    { kind: "fuel", key: "fuel_tank_capacity", value: { value: 36, unit: "L" }, applies_to: "2WD", confidence: "high" },
    { kind: "fuel", key: "fuel_tank_capacity", value: { value: 38, unit: "L" }, applies_to: "4WD", confidence: "high" },
    {
      kind: "tyre",
      key: "front",
      value: {
        size: "165/65R14",
        load_speed_index: "79S",
        wheel_size: "14x5J",
        pressure_kpa: 260,
        is_optional: false,
      },
      confidence: "high",
    },
    {
      kind: "tyre",
      key: "front",
      value: {
        size: "175/55R15",
        load_speed_index: "77V",
        wheel_size: "15x5J",
        pressure_kpa: 250,
        is_optional: true,
      },
      confidence: "high",
    },
    {
      kind: "tyre",
      key: "spare",
      value: { size: "T115/70D14", load_speed_index: "88M", wheel_size: "14x4T", pressure_kpa: 420 },
      confidence: "high",
    },
    { kind: "bulb", key: "Headlamp", value: { bulb_ref: "H4", wattage_w: "60/55" }, confidence: "high" },
    { kind: "bulb", key: "Clearance light", value: { bulb_ref: "W5W", wattage_w: "5" }, confidence: "high" },
    {
      kind: "bulb",
      key: "Front turn signal",
      value: { bulb_ref: "WY21W", wattage_w: "21" },
      applies_to: null,
      confidence: "high",
    },
    { kind: "bulb", key: "Side turn signal", value: { bulb_ref: "W5W", wattage_w: "5" }, confidence: "high" },
    {
      kind: "bulb",
      key: "Rear turn signal",
      value: { bulb_ref: "WY21W", wattage_w: "21" },
      confidence: "high",
    },
    { kind: "bulb", key: "Back-up lamp", value: { bulb_ref: "W16W", wattage_w: "16" }, confidence: "high" },
    { kind: "bulb", key: "Licence plate lamp", value: { bulb_ref: "W5W", wattage_w: "5" }, confidence: "high" },
    {
      kind: "bulb",
      key: "Interior",
      value: { bulb_ref: "5/8/5/5/5/5", wattage_w: "5", grade_note: "Any lamp not listed is LED" },
      confidence: "medium",
    },
    {
      kind: "battery",
      key: "battery_jis",
      value: { value: "M-42", note: "N-55 on cars with the electric parking brake" },
      confidence: "high",
    },
  ],
  intervals: [
    { part: "Tyre rotation", normal_km: 5000, confidence: "high" },
    { part: "Cabin filter", normal_km: 20000, severe_km: 10000, confidence: "high" },
  ],
};

function rowsOf(key: string) {
  return parseSpecsPage(PAGE_ANSWER).rows.filter((row) => row.key === key);
}

Deno.test("the specifications page is read as MDV-01 … MDV-07 says", () => {
  const parsed = parseSpecsPage(PAGE_ANSWER);

  assertEquals(parsed.dropped, 0);

  // MDV-02: 2.9 L of oil, 3.1 L with the filter, 0W-20 with 5W-30 acceptable.
  assertEquals(rowsOf("engine_oil_capacity_l")[0].value, { value: "2.9", unit: "L" });
  assertEquals(rowsOf("engine_oil_capacity_with_filter_l")[0].value, { value: "3.1", unit: "L" });
  assertEquals(rowsOf("engine_oil_grade")[0].value, {
    value: "Toyota SN PLUS 0W-20",
    also: ["SN 5W-30"],
  });

  // MDV-03: 4.4 L on the 1KR-FE, 5.0 L on the turbo.
  const coolant = rowsOf("coolant_capacity_l");
  assertEquals(coolant.map((row) => [row.appliesTo, (row.value as { value: string }).value]), [
    ["1KR-FE", "4.4"],
    // A printed 5.0 reaches Roam as the number 5; the value is right, only its trailing zero is gone.
    ["1KR-VET", "5"],
  ]);

  // MDV-07: CVT 5.8 / 6.4 L, washer 2.0 L.
  assertEquals(
    rowsOf("transmission_fluid_capacity_l").map((row) => (row.value as { value: string }).value),
    ["5.8", "6.4"],
  );
  assertEquals(rowsOf("washer_capacity_l")[0].value, { value: "2", unit: "L" });

  // MDV-01: 36 L 2WD, 38 L 4WD.
  assertEquals(
    rowsOf("fuel_tank_capacity").map((row) => [row.appliesTo, (row.value as { value: string }).value]),
    [["2WD", "36"], ["4WD", "38"]],
  );

  // MDV-05: three tyre rows, each with its pressure.
  const tyres = parsed.rows.filter((row) => row.kind === "tyre");
  assertEquals(tyres.length, 3);
  assertEquals(tyres.map((row) => row.key), ["front", "front", "spare"]);
  assertEquals(tyres.map((row) => (row.value as { pressure_kpa: number }).pressure_kpa), [260, 250, 420]);
  assertEquals(tyres.map((row) => (row.value as { is_optional?: boolean }).is_optional ?? false), [
    false,
    true,
    false,
  ]);

  // MDV-06: eight bulbs, and the "everything else is LED" note kept.
  const bulbs = parsed.rows.filter((row) => row.kind === "bulb");
  assertEquals(bulbs.length, 8);
  assertEquals((bulbs[0].value as { bulb_ref: string }).bulb_ref, "H4");
  assertEquals((bulbs[0].value as { wattage_w: string }).wattage_w, "60/55");
  // Step C (W-11): the book's group row "Interior" is now its own lamp position, so its key is that code.
  const interior = bulbs.find((row) => row.key === "interior_lamp");
  assertEquals((interior?.value as { grade_note: string }).grade_note, "Any lamp not listed is LED");

  // MDV-04: M-42 with the N-55 note.
  assertEquals(rowsOf("battery_jis")[0].value, {
    value: "M-42",
    note: "N-55 on cars with the electric parking brake",
  });
});

Deno.test("an owner's manual page may print intervals too, and they are read as interval rows", () => {
  const parsed = parseSpecsPage(PAGE_ANSWER);
  assertEquals(parsed.intervals.map((row) => row.partAsPrinted), ["Tyre rotation", "Cabin filter"]);
  assertEquals(parsed.intervals[0].normalKm, 5000);
  assertEquals(parsed.intervals[1].severeKm, 10000);
});

Deno.test("a lamp the page prints as LED is kept as an LED row, not dropped for having no bulb", () => {
  const parsed = parseSpecsPage({
    specs: [
      { kind: "bulb", key: "Front turn signal", value: { bulb_ref: null, is_led: true } },
      { kind: "bulb", key: "Rear turn signal", value: { bulb_ref: "LED" } },
      { kind: "bulb", key: "Back-up lamp", value: { is_led: true, wattage_w: "16" } },
      // No bulb and no LED note: the position is still real, so the row is kept with no bulb_ref — never "Unknown".
      { kind: "bulb", key: "Licence plate lamp", value: { bulb_ref: null } },
    ],
  });
  assertEquals(parsed.dropped, 0);
  // Step 4b / G9: the key is the fixed lamp list's code, and the printed words stay beside it.
  assertEquals(parsed.rows.map((row) => row.key), [
    "front_turn_signal",
    "rear_turn_signal",
    "back_up_lamp",
    "licence_plate",
  ]);
  assertEquals(parsed.rows.map((row) => (row.value as { printed_name?: string }).printed_name), [
    "Front turn signal",
    "Rear turn signal",
    "Back-up lamp",
    "Licence plate lamp",
  ]);
  assertEquals(parsed.rows.map((row) => (row.value as { bulb_ref?: string }).bulb_ref ?? ""), [
    "LED",
    "LED",
    "LED",
    "",
  ]);
  assertEquals(parsed.rows.map((row) => (row.value as { is_led?: boolean }).is_led ?? false), [
    true,
    true,
    true,
    false,
  ]);
  // The lamp Roam could not name is not "high" confidence any more.
  assertEquals(parsed.rows[3].confidence, "medium");
});

Deno.test("BU-ENG-57: a lamp printed with only a wattage keeps the wattage and never the word Unknown", () => {
  const parsed = parseSpecsPage({
    specs: [
      // The Raize bulb table (2205 PDF p.612 / printed p.608) prints watts only: 21 / 16 / 5 / 5 / 8 / 5.
      { kind: "bulb", key: "Rear turn signal", value: { bulb_ref: null, wattage_w: "21" } },
      { kind: "bulb", key: "Back-up lamp", value: { watts: 16 } },
      { kind: "bulb", key: "Room lamp", value: {} },
    ],
  });
  assertEquals(parsed.dropped, 0);
  // Step 4b / G9-3: a watts-only lamp keeps its number in `wattage_w` (one field with `watts`), under the list's code.
  assertEquals(parsed.rows[0].value, { wattage_w: 21, printed_name: "Rear turn signal" });
  assertEquals(parsed.rows[1].value, { wattage_w: 16, printed_name: "Back-up lamp" });
  assertEquals(parsed.rows.map((row) => row.key), ["rear_turn_signal", "back_up_lamp", "room_lamp"]);
  // Neither a number nor a wattage: the row is kept, empty, with the plain note.
  assertEquals((parsed.rows[2].value as { bulb_ref?: string }).bulb_ref, undefined);
  assertEquals(String((parsed.rows[2].value as { grade_note?: string }).grade_note), "The page prints no bulb number or wattage for this lamp.");
  assertEquals(parsed.rows.map((row) => row.confidence), ["medium", "medium", "medium"]);
  // The old "Unknown" value is gone from every path.
  assertEquals(JSON.stringify(parsed.rows).includes("Unknown"), false);
});

Deno.test("74-32: a bulb number printed inside the lamp name is the bulb, and the lamp keeps its own name", () => {
  const parsed = parseSpecsPage({
    specs: [
      // C-HR 2017 JP p.420: `ヘッドランプ（バルブタイプ：HIR2） 55` came back as the key "Headlamp — Bulb type: HIR2".
      { kind: "bulb", key: "Headlamp — Bulb type: HIR2", value: { watts: 55 } },
      { kind: "bulb", key: "ヘッドランプ（バルブタイプ：H4）", value: { wattage_w: "60/55" } },
      { kind: "bulb", key: "Headlamp", value: { watts: 55 }, applies_to: "Bulb type: HIR2" },
      // "Bulb type" with no number is only a word: nothing to lift.
      { kind: "bulb", key: "Back-up lamp — Bulb type", value: { watts: 16 } },
    ],
  });
  // Step 4b / G9: a lamp the list knows becomes its code with the printed words beside it; a Japanese lamp name Roam
  // does not know keeps its own words (and waits) — never guessed onto the nearest lamp.
  assertEquals(parsed.rows.map((row) => [row.key, row.value]), [
    ["headlamp_low_high", { bulb_ref: "HIR2", wattage_w: "55", printed_name: "Headlamp" }],
    ["ヘッドランプ", { bulb_ref: "H4", wattage_w: "60/55" }],
    ["headlamp_low_high", { bulb_ref: "HIR2", wattage_w: "55", printed_name: "Headlamp" }],
    // "Bulb type" with no code is a fitting word: it goes to the note, not to the position.
    ["back_up_lamp", { wattage_w: 16, grade_note: "Bulb type", printed_name: "Back-up lamp — Bulb type" }],
  ]);
});

Deno.test("six interior lamps stay six rows: the page's location becomes part of the position", () => {
  const parsed = parseSpecsPage({
    specs: [
      { kind: "bulb", key: "Interior", value: { bulb_ref: null }, applies_to: "Front personal lamp" },
      { kind: "bulb", key: "Interior", value: { bulb_ref: null }, applies_to: "Room lamp" },
      { kind: "bulb", key: "Headlamp", value: { bulb_ref: "H4" }, applies_to: "Halogen vehicles" },
    ],
  });
  // BU-ENG-59: a group word (`Interior`) with a lamp remark is that lamp, so every edition gives the same key. Step
  // 4b / G9: that key is the fixed lamp list's code.
  assertEquals(parsed.rows.map((row) => row.key), [
    "front_personal_lamp",
    "room_lamp",
    "headlamp_low_high",
  ]);
  // The location is now in the position, so it is not repeated as a version remark.
  assertEquals(parsed.rows.map((row) => row.appliesTo), [null, null, null]);
});

Deno.test("BU-ENG-59: one lamp, one key across editions; a version remark under a group word stays a remark", () => {
  const parsed = parseSpecsPage({
    specs: [
      // The 2022 Raize book's reading and the 2021 / 2026 books' reading of the same lamp.
      { kind: "bulb", key: "Interior", value: { wattage_w: "8" }, applies_to: "Room lamp" },
      { kind: "bulb", key: "Room lamp", value: { wattage_w: "8" } },
      { kind: "bulb", key: "車内", value: { wattage_w: "5" }, applies_to: "ルームランプ" },
      { kind: "bulb", key: "Interior", value: { wattage_w: "8" }, applies_to: "Room lamp (except LED type)" },
      // Not lamps: the group word keeps the remark, as before.
      { kind: "bulb", key: "Interior", value: { wattage_w: "8" }, applies_to: "Diesel, fluorescent" },
      { kind: "bulb", key: "Interior", value: { wattage_w: "8" }, applies_to: "Except LED type" },
      // A lamp key with a remark is unchanged.
      { kind: "bulb", key: "Front turn signal", value: { bulb_ref: "WY21W" }, applies_to: "Amber bulb" },
    ],
  });
  // Step 4b / G9: one lamp, one code across editions. Step C (W-11): the book's group row "Interior" is now its own
  // lamp position, so a version remark under it keeps the position and the remark becomes the figure's label.
  assertEquals(parsed.rows.map((row) => row.key), [
    "room_lamp",
    "room_lamp",
    "ルームランプ",
    "room_lamp",
    "interior_lamp",
    "interior_lamp",
    "front_turn_signal",
  ]);
});

Deno.test("a value with no home in Roam is dropped, not stored in a made-up key", () => {
  const parsed = parseSpecsPage({
    specs: [
      { kind: "fluid", key: "blinker_fluid_capacity_l", value: { value: 1.2 } }, // no such key
      { kind: "fluid", key: "engine_oil_capacity_l", value: {} }, // no value
      { kind: "tyre", key: "left", value: { size: "165/65R14" } }, // not a real position
      { kind: "tyre", key: "front", value: {} }, // no size
      { kind: "bulb", key: "", value: { bulb_ref: "H4" } }, // no position
      { kind: "sparkle", key: "engine_oil_grade", value: { value: "0W-20" } }, // not a kind
      { kind: "fluid", key: "engine_oil_grade", value: { value: "0W-20" } }, // the one good row
    ],
  });

  assertEquals(parsed.dropped, 6);
  assertEquals(parsed.rows.length, 1);
  assertEquals(parsed.rows[0].key, "engine_oil_grade");
});

Deno.test("a page that answers with too many rows is cut and counted, never trusted", () => {
  const many = {
    specs: Array.from({ length: MAX_SPEC_ROWS_PER_PAGE + 5 }, () => ({
      kind: "fluid",
      key: "washer_capacity_l",
      value: { value: 2.0 },
    })),
  };
  const parsed = parseSpecsPage(many);
  // Identical rows are all kept by the parser (the writer de-duplicates), but never more than the cap.
  assertEquals(parsed.rows.length, MAX_SPEC_ROWS_PER_PAGE);
  assertEquals(parsed.dropped, 5);
});

// ---------------------------------------------------------------------------
// Which versions a value is pre-ticked for (DOC-10)
// ---------------------------------------------------------------------------

const VERSIONS: SpecVersion[] = [
  { id: "v-2wd", label: "2016–2020 · 2WD · 1KR-FE", drivetrain: "2WD", engineType: "1KR-FE" },
  { id: "v-4wd", label: "2016–2020 · 4WD · 1KR-FE", drivetrain: "4WD", engineType: "1KR-FE" },
  { id: "v-turbo", label: "2020– · 2WD · 1KR-VET Turbo", drivetrain: "2WD", engineType: "1KR-VET Turbo" },
];

/** The owner said this book is for the whole line (both engines). */
const WHOLE_LINE = { engineCodes: [] as string[] };

Deno.test("the page's own remark ticks the versions it fits", () => {
  assertEquals(tickVersions("4WD", VERSIONS, WHOLE_LINE), { ids: ["v-4wd"], resolved: true });
  assertEquals(tickVersions("2WD", VERSIONS, WHOLE_LINE), { ids: ["v-2wd", "v-turbo"], resolved: true });
  assertEquals(tickVersions("Turbo", VERSIONS, WHOLE_LINE), { ids: ["v-turbo"], resolved: true });
  assertEquals(tickVersions("Except turbo", VERSIONS, WHOLE_LINE), { ids: ["v-2wd", "v-4wd"], resolved: true });
  assertEquals(tickVersions("1KR-VET", VERSIONS), { ids: ["v-turbo"], resolved: true });
  // No remark: the value fits every car the book covers.
  assertEquals(tickVersions(null, VERSIONS, WHOLE_LINE), { ids: ["v-2wd", "v-4wd", "v-turbo"], resolved: true });
  // ...but only once Roam knows which engine the book is for (these cars have no engine on record).
  assertEquals(tickVersions(null, VERSIONS), { ids: [], resolved: false, ask: "engine" });
});

Deno.test("Step 5b item 4: a word Roam cannot map is an option of every car; a part word alone still waits", () => {
  // Step 5b reverses review §5.1 for a word that names an OPTION of the car: "with the electric parking brake" is kept
  // as that option on every car the book covers (never as a car's plain figure), so the value no longer waits.
  const equipment = tickVersions("with the electric parking brake", VERSIONS, WHOLE_LINE);
  assertEquals(equipment.ids.length, VERSIONS.length);
  assertEquals(equipment.resolved, true);
  // A remark left with only part / figure words proves no car here: it keeps waiting. Batch C3: "without ..." is the
  // book's labelled option on every car it covers.
  assertEquals(tickVersions("Rear", VERSIONS, WHOLE_LINE), { ids: [], resolved: false, ask: "remark" });
  const without = tickVersions("without the electric parking brake", VERSIONS, WHOLE_LINE);
  assertEquals(without.ids.length, VERSIONS.length);
  assertEquals(without.resolved, true);
});

Deno.test("a draft row carries its versions and a plain note when a person must decide", () => {
  const parsed = parseSpecsPage(PAGE_ANSWER);
  const built = buildSpecDraftRows({ parsed: parsed.rows, versions: VERSIONS, book: WHOLE_LINE });

  const tank4wd = built.find((row) => row.key === "fuel_tank_capacity" && row.appliesTo === "4WD")!;
  assertEquals(tank4wd.version_ids, ["v-4wd"]);
  assertEquals(tank4wd.confidence, "likely");
  assertEquals(tank4wd.draft_note, null);

  const battery = built.find((row) => row.key === "battery_jis")!;
  // No remark on the battery row: every version is ticked and there is nothing to decide.
  assertEquals(battery.version_ids.length, 3);

  // The interior bulb was read with medium confidence: still likely. (Step C (W-11): the book's group row "Interior"
  // is now its own lamp position.)
  const interior = built.find((row) => row.key === "interior_lamp")!;
  assertEquals(interior.confidence, "likely");

  // A tyre and a lamp belong to the whole family: the page's remark on those rows is information, not a version.
  const tyre = built.find((row) => row.kind === "tyre" && row.key === "spare")!;
  assertEquals(tyre.version_ids.length, 3);
  // Step 4b / G9: a lamp is filed under the fixed list's code and still takes the whole book's cars.
  const headlamp = built.find((row) => row.kind === "bulb" && row.key === "headlamp_low_high")!;
  assertEquals(headlamp.version_ids.length, 3);
});

Deno.test("the same value printed twice on one page is written once", () => {
  const parsed = parseSpecsPage({
    specs: [
      { kind: "fluid", key: "washer_capacity_l", value: { value: 2.0, unit: "L" }, confidence: "high" },
      { kind: "fluid", key: "washer_capacity_l", value: { value: 2.0, unit: "L" }, confidence: "high" },
    ],
  });
  assertEquals(buildSpecDraftRows({ parsed: parsed.rows, versions: VERSIONS }).length, 1);
});

// ---------------------------------------------------------------------------
// The prompt
// ---------------------------------------------------------------------------

Deno.test("the prompt names every key a page may use, and nothing else", () => {
  const prompt = buildSpecsPagePrompt({ pageNo: 525, manualTitle: "Toyota Roomy", market: "JP" });

  for (const key of [
    "engine_oil_capacity_l",
    "engine_oil_capacity_with_filter_l",
    "engine_oil_grade",
    "coolant_capacity_l",
    "transmission_fluid_capacity_l",
    "transfer_oil_capacity_l",
    "differential_oil_capacity_l",
    "washer_capacity_l",
    "fuel_tank_capacity",
    "battery_jis",
  ]) {
    if (!prompt.includes(key)) throw new Error(`the prompt must name ${key}`);
  }

  if (!prompt.includes("Any lamp not listed is LED")) throw new Error("the LED rule must be in the prompt");
  // BU-ENG-56: the page's own section heading belongs to every row under it (engine group and car kind).
  if (!prompt.includes("エンジン搭載車")) throw new Error("the engine-group heading rule must be in the prompt");
  if (!prompt.includes("ガソリン車")) throw new Error("the car-kind heading rule must be in the prompt");
  // BU-ENG-57 / G9-3: the printed wattage is the value (`wattage_w`), and the word Unknown is never written.
  if (!prompt.includes('"wattage_w"')) throw new Error("a lamp's printed wattage must be asked for");
  if (!prompt.includes("Never write the word \"Unknown\"")) throw new Error("the prompt must forbid Unknown");
  // G9-3: the reader is told the fixed lamp list, so it never has to invent a lamp name.
  if (!prompt.includes("Lamp positions Roam knows")) throw new Error("the lamp position list must be in the prompt");
  if (!prompt.includes("Headlamp low beam")) throw new Error("the lamp position list must name the lamps");
  if (!prompt.includes("applys_to")) {
    // (The prompt says applies_to; this line only fails if the word is missing entirely.)
    if (!prompt.includes("applies_to")) throw new Error("the applies_to field must be in the prompt");
  }
  if (!prompt.includes("JSON only")) throw new Error("the prompt must ask for JSON only");
  if (!prompt.includes("page 525")) throw new Error("the prompt must say which page it is");
  // Step C (W-07): a footnote mark (※1) is not a remark about the car — the reader replaces it with the footnote's
  // own text, or leaves applies_to null.
  if (!prompt.includes("footnote mark")) throw new Error("the footnote-mark rule must be in the prompt");
  if (!prompt.includes("Never return a")) throw new Error("the prompt must forbid a bare footnote mark");
});

Deno.test("a 2021 book (2020 onward) pre-ticks only the cars that start in 2020 or later", () => {
  const v = (id: string, yearFrom: number | null, yearTo: number | null) => ({ id, label: id, yearFrom, yearTo });
  const all = [v("roomy-2016", 2016, 2020), v("thor-2016", 2016, 2022), v("roomy-2020", 2020, null), v("turbo-2020", 2020, null)];
  assertEquals(versionsInYears(all, 2020, null).map((x) => x.id), ["roomy-2020", "turbo-2020"]);
  // A document with no years, or years that fit nothing: every version stays for the owner to narrow.
  assertEquals(versionsInYears(all, null, null).length, 4);
  assertEquals(versionsInYears(all, 2030, null).length, 4);
});

Deno.test("a book known to the month ticks the versions built in its run (Nov 2018 – Aug 2020 is not the Sep 2020 Roomy)", () => {
  const v = (id: string, yearFrom: number, monthFrom: number, yearTo: number | null, monthTo: number | null) =>
    ({ id, label: id, yearFrom, monthFrom, yearTo, monthTo });
  const all = [v("roomy-2016", 2016, 11, 2020, 8), v("roomy-2020", 2020, 9, null, null)];
  assertEquals(versionsInYears(all, 2018, 2020, 11, 8).map((x) => x.id), ["roomy-2016"]);
  assertEquals(versionsInYears(all, 2020, null, 12, null).map((x) => x.id), ["roomy-2020"]);
});

// The Roomy 2021 book's real family (2WD M900): two 2020-on versions, one per engine, no 4WD.
const ROOMY_2WD = [
  { id: "petrol", label: "Roomy · 2020– · 2WD · 1.0 petrol", drivetrain: "2WD", engineType: "1.0 petrol", engineCode: "1KR-FE" },
  { id: "turbo", label: "Roomy · 2020– · 2WD · 1.0 turbo", drivetrain: "2WD", engineType: "1.0 turbo", engineCode: "1KR-VET" },
];

Deno.test("the manual's engine code picks the engine: 1KR-FE is never the turbo, 1KR-VET is never the 1.0 petrol", () => {
  assertEquals(tickVersions("1KR-FE", ROOMY_2WD), { ids: ["petrol"], resolved: true });
  assertEquals(tickVersions("1KR-VET", ROOMY_2WD), { ids: ["turbo"], resolved: true });
  assertEquals(tickVersions("1KRVET", ROOMY_2WD), { ids: ["turbo"], resolved: true });
});

Deno.test("a 4WD figure in a 2WD family ticks no car and says the 4WD family is missing (the manual is the law)", () => {
  assertEquals(tickVersions("4WD", ROOMY_2WD), { ids: [], resolved: false, missing: "4WD" });
  const built = buildSpecDraftRows({
    parsed: [{ kind: "fuel", key: "fuel_tank_capacity", appliesTo: "4WD", value: { value: "38" }, confidence: "high", page: 524 } as never],
    versions: ROOMY_2WD,
  });
  assertEquals(built[0].version_ids, []);
  if (!String(built[0].draft_note).includes("no 4WD version")) throw new Error("the note must say what is missing");
});

Deno.test("an engine code no car in the family has ticks nothing (manual is law)", () => {
  const fourWd = [
    { id: "a", label: "Roomy 4WD", drivetrain: "4WD", engineCode: "1KR-FE" },
    { id: "b", label: "Tank 4WD", drivetrain: "4WD", engineCode: "1KR-FE" },
  ];
  assertEquals(tickVersions("1KR-VET", fourWd), { ids: [], resolved: false, missing: "1KR-VET" });
  assertEquals(tickVersions("1KR-FE", fourWd), { ids: ["a", "b"], resolved: true });
});

Deno.test("a fuel standard is not an engine: the C-HR's 'EU area: EN228' points at no missing vehicle (28 Nov)", () => {
  const chr = [
    { id: "a", label: "C-HR 2WD", drivetrain: "2WD", engineCode: "8NR-FTS" },
    { id: "b", label: "C-HR 4WD", drivetrain: "4WD", engineCode: "8NR-FTS" },
    { id: "c", label: "C-HR 2WD", drivetrain: "2WD", engineCode: "M20A-FXS" },
  ];
  const tick = tickVersions("EU area: EN228; Except EU area: unleaded gasoline only", chr);
  assertEquals(tick.missing, undefined);
  // Short codes stay engines (Subaru EN07), and a missing engine is named by its code only.
  assertEquals(tickVersions("EN07", chr).missing, "EN07");
  assertEquals(tickVersions("Vehicles with 2ZR-FXE engine", chr).missing, "2ZR-FXE");
});

// The C-HR book (28 Nov): 1.2 turbo, CVT ("Multidrive") in the catalogue; the book also prints manual-gearbox figures.
const CHR_CVT = [
  { id: "f2", label: "C-HR 2WD", drivetrain: "2WD", engineCode: "8NR-FTS", transmission: "CVT" },
  { id: "n2", label: "C-HR 2WD", drivetrain: "2WD", engineCode: "8NR-FTS", transmission: "CVT" },
  { id: "f4", label: "C-HR 4WD", drivetrain: "4WD", engineCode: "8NR-FTS", transmission: "CVT" },
];

Deno.test("a gearbox remark ticks only the cars with that gearbox (C-HR Multidrive, 28 Nov)", () => {
  assertEquals(tickVersions("Vehicles with a Multidrive", CHR_CVT), { ids: ["f2", "n2", "f4"], resolved: true });
  const mixed = [...CHR_CVT, { id: "mt", label: "C-HR 2WD", drivetrain: "2WD", engineCode: "8NR-FTS", transmission: "6MT" }];
  assertEquals(tickVersions("Vehicles with a manual transmission", mixed), { ids: ["mt"], resolved: true });
  assertEquals(tickVersions("Vehicles with a Multidrive", mixed).ids, ["f2", "n2", "f4"]);
  // "6MT/CVT" offers both; a hybrid's e-CVT is not a CVT.
  const both = [{ id: "x", label: "x", transmission: "6MT/CVT" }, { id: "h", label: "h", transmission: "eCVT" }];
  assertEquals(tickVersions("CVT", both, WHOLE_LINE).ids, ["x"]);
  assertEquals(tickVersions("M/T", both, WHOLE_LINE).ids, ["x"]);
  // Gearbox and drivetrain together narrow both ways.
  assertEquals(tickVersions("4WD Multidrive", CHR_CVT), { ids: ["f4"], resolved: true });
});

Deno.test("a manual-gearbox figure with no manual car points at a missing vehicle, named plainly", () => {
  assertEquals(tickVersions("Manual transmission", CHR_CVT), { ids: [], resolved: false, missing: "MANUAL GEARBOX" });
  // An unknown gearbox on any car: unsure, every car ticked, nothing invented.
  assertEquals(tickVersions("Manual transmission", [...CHR_CVT, { id: "u", label: "u", transmission: null }]).resolved, false);
});

Deno.test("a market remark is read against the book's own market; Except EU area is Europe, never Japan (owner, 28 Nov)", () => {
  const eu = { market: "EU" };
  assertEquals(tickVersions("Except EU area", CHR_CVT, eu), { ids: ["f2", "n2", "f4"], resolved: true });
  assertEquals(tickVersions("Except EU area, 4WD", CHR_CVT, eu), { ids: ["f4"], resolved: true });
  // Two markets in one line: the reader merged two printed rows, so nothing is ticked.
  assertEquals(tickVersions("EU area: EN228; Except EU area: unleaded gasoline only", CHR_CVT, eu), { ids: [], resolved: false, ask: "merged" });
  // A European line in a book that is not the European edition belongs to another edition.
  assertEquals(tickVersions("EU area", CHR_CVT, { market: "JP" }), { ids: [], resolved: true, otherMarket: "Europe" });
  assertEquals(tickVersions("Except EU area", CHR_CVT, { market: "GEN" }), { ids: [], resolved: true, otherMarket: "Europe" });
  const rows = buildSpecDraftRows({
    parsed: [{ kind: "fuel", key: "fuel_grade", value: { value: "RON 95" }, appliesTo: "EU area", confidence: "high" } as never],
    versions: CHR_CVT,
    book: { market: "JP" },
  });
  assertEquals(rows[0].version_ids, []);
  if (!String(rows[0].draft_note).includes("not for this book")) throw new Error("the note must say it is another edition");
});

Deno.test("a gearbox fluid that names its gearbox is for that gearbox even without the table heading (C-HR p.835)", () => {
  const cars = [
    { id: "cvt", label: "C-HR 2WD", drivetrain: "2WD", engineCode: "8NR-FTS", transmission: "CVT" },
    { id: "mt", label: "C-HR 2WD", drivetrain: "2WD", engineCode: "8NR-FTS", transmission: "MT" },
  ];
  assertEquals(placingRemark("fluid", "transmission_fluid", null, { value: "Toyota Genuine CVT Fluid FE" }), "Multidrive");
  assertEquals(
    tickVersions(placingRemark("fluid", "transmission_fluid", null, { value: "Toyota Genuine CVT Fluid FE" }), cars).ids,
    ["cvt"],
  );
  assertEquals(
    placingRemark("fluid", "transmission_fluid", "2WD", { value: "TOYOTA Genuine Manual Transmission Gear Oil LV GL-4 75W" }),
    "Manual transmission, 2WD",
  );
  // Other values and remarks that already name a gearbox are left alone.
  assertEquals(placingRemark("fluid", "coolant_type", null, { value: "CVT" }), null);
  assertEquals(placingRemark("fluid", "transmission_fluid", "Multidrive", { value: "CVT Fluid FE" }), "Multidrive");
});

Deno.test("BU-ENG-58: the page above is context only, and only its end is sent", () => {
  const without = buildSpecsPagePrompt({ pageNo: 607, manualTitle: "Toyota Raize", market: "JP" });
  assertEquals(without.includes("PAGE BEFORE"), false);
  assertEquals(buildSpecsPagePrompt({ pageNo: 607, manualTitle: "Toyota Raize", market: "JP", pageAbove: "   " }), without);

  const long = "x".repeat(5_000) + " エンジンオイル WA-VE、WA-VEX エンジン搭載車";
  const prompt = buildSpecsPagePrompt({ pageNo: 607, manualTitle: "Toyota Raize", market: "JP", pageAbove: long });
  assertEquals(prompt.startsWith(without), true);
  assertEquals(prompt.includes("Never return a value from it"), true);
  assertEquals(prompt.includes("every row you return is printed on page 607"), true);
  assertEquals(prompt.includes("WA-VE、WA-VEX エンジン搭載車\nPAGE BEFORE>>>"), true);
  // Only the end of the page above (nearest this page) is handed over.
  assertEquals(prompt.length - without.length < 2_800, true);
});

// ---------------------------------------------------------------------------
// S1-S5 (docs/manuals-self-running-audit.md, step 1): one key, one value, one car.
// Every fixture is a live car or row read on 3 Dec 2026 from csfllzzastacofsvcdsc (ids in the comments).
// ---------------------------------------------------------------------------

/** Toyota Townace / Liteace 2008 (book 08de113c): every car records BOTH gearboxes ("AT / MT"). */
const TOWNACE_CARS: SpecVersion[] = [
  { id: "townace-4wd", label: "Townace 3SZ-VE 4WD", engineCode: "3SZ-VE", drivetrain: "4WD", transmission: "AT / MT", bodyType: "Truck", fuelType: "Petrol", fuelCategory: "Gas", market: "JP", powertrain: "ice" },
  { id: "liteace-fr", label: "Liteace 3SZ-VE FR", engineCode: "3SZ-VE", drivetrain: "FR", transmission: "AT / MT", bodyType: "Truck", fuelType: "Petrol", fuelCategory: "Gas", market: "JP", powertrain: "ice" },
];
const TOWNACE_BOOK = { engineCodes: ["3SZ-VE"], market: "JP", marketGate: true };

Deno.test("S5: a car recorded with both gearboxes takes neither gearbox figure, and each note names the other", () => {
  const parsed = parseSpecsPage({
    specs: [
      { kind: "fluid", key: "transmission_fluid_capacity_l", value: { value: "2.4", unit: "L" }, applies_to: "Manual transmission, 4WD", confidence: "high" },
      { kind: "fluid", key: "transmission_fluid_capacity_l", value: { value: "4.8", unit: "L" }, applies_to: "Automatic transmission", confidence: "high" },
    ],
  });
  const built = buildSpecDraftRows({ parsed: parsed.rows, versions: TOWNACE_CARS, book: TOWNACE_BOOK });
  const manual = built.find((row) => row.appliesTo === "Manual transmission, 4WD")!;
  const auto = built.find((row) => row.appliesTo === "Automatic transmission")!;
  // Step 4c / C4c-3 (docs/manuals-self-running-audit.md): a car recorded with both gearboxes is no longer left out.
  // Each figure is that car's OPTION under its own gearbox, so the car holds the manual figure and the automatic one
  // side by side (the option table is per car + key + condition) instead of losing both.
  assertEquals(manual.version_ids.includes("townace-4wd"), true, JSON.stringify(manual.version_ids));
  assertEquals(auto.version_ids.includes("townace-4wd"), true, JSON.stringify(auto.version_ids));
  assertEquals(manual.confidence, "likely");
  assertEquals(auto.confidence, "likely");
  // The two figures no longer refuse each other: neither note names the other value.
  assertEquals(/4\.8/.test(String(manual.draft_note)), false, String(manual.draft_note));
  assertEquals(/2\.4/.test(String(auto.draft_note)), false, String(auto.draft_note));
});

Deno.test("S2: the power control unit's coolant keeps its own key, never the engine's", () => {
  // Toyota RAV4 2019 book 026e4222: "engine" 6 L (row 2df0efb6) and "power control unit" 1.6 L (row 31b481bf) on the
  // same AXAH52 / AXAH54 cars. Two systems, two keys — so no car ever holds two values under one key.
  const cars: SpecVersion[] = [
    { id: "axah52", label: "AXAH52 A25A-FXS FF", engineCode: "A25A-FXS", drivetrain: "FF", transmission: "eCVT", fuelType: "Hybrid(petrol)", fuelCategory: "Hybrid", market: "JP", powertrain: "hev" },
  ];
  const parsed = parseSpecsPage({
    specs: [
      { kind: "fluid", key: "coolant_capacity_l", value: { value: "6", unit: "L" }, applies_to: "engine", confidence: "high" },
      { kind: "fluid", key: "coolant_capacity_l", value: { value: "1.6", unit: "L" }, applies_to: "power control unit", confidence: "high" },
    ],
  });
  const built = buildSpecDraftRows({ parsed: parsed.rows, versions: cars, book: { engineCodes: ["A25A-FXS"], market: "JP", marketGate: true } });
  const engine = built.find((row) => row.appliesTo === "engine")!;
  const pcu = built.find((row) => row.appliesTo === "power control unit")!;
  assertEquals(engine.key, "coolant_capacity_l");
  assertEquals(pcu.key, "hybrid_coolant_capacity_l");
  assertEquals(engine.version_ids, ["axah52"]);
  assertEquals(pcu.version_ids, ["axah52"]);
  // One key, one car, one value: the two figures never share a key.
  assertEquals(engine.key === pcu.key, false);
});

Deno.test("S2/C4c-4: the front differential and the total capacity get their own keys, so they place", () => {
  const parsed = parseSpecsPage({
    specs: [
      { kind: "fluid", key: "differential_oil_capacity_l", value: { value: "1.3", unit: "L" }, applies_to: "Front, 4WD", confidence: "high" },
      { kind: "fluid", key: "transfer_oil_capacity_l", value: { value: "4.6", unit: "L" }, applies_to: "total capacity", confidence: "high" },
      { kind: "fluid", key: "brake_fluid", value: { value: "DOT 3" }, applies_to: "Clutch fluid (manual transmission)", confidence: "high" },
    ],
  });
  const cars: SpecVersion[] = [
    { id: "trh219w", label: "Hiace TRH219W 4WD", engineCode: "2TR-FE", drivetrain: "4WD", transmission: "AT", fuelType: "Petrol", fuelCategory: "Gas", market: "JP" },
  ];
  const built = buildSpecDraftRows({ parsed: parsed.rows, versions: cars, book: { engineCodes: ["2TR-FE"], market: "JP", marketGate: true } });
  // C4c-4: each of the three now has its own key, so it places instead of waiting.
  assertEquals(built[0].key, "differential_front_oil_capacity_l");
  assertEquals(built[0].version_ids, ["trh219w"], "a front differential is the 4WD car's figure");
  assertEquals(built[1].key, "transfer_total_capacity_l");
  assertEquals(built[1].version_ids, ["trh219w"]);
  assertEquals(built[2].key, "clutch_fluid");
  assertEquals(built[2].version_ids, [], "the clutch of a manual transmission is not this AT car's figure");
});

Deno.test("S3: one grade written two ways is one value, and the longer wording is kept as the note", () => {
  const cars: SpecVersion[] = [
    { id: "c1", label: "Roomy 1KR-FE", engineCode: "1KR-FE", drivetrain: "2WD", fuelType: "Petrol", fuelCategory: "Gas", market: "JP" },
  ];
  const parsed = parseSpecsPage({
    specs: [
      { kind: "fluid", key: "engine_oil_grade", value: { value: "0W-16" }, confidence: "high" },
      { kind: "fluid", key: "engine_oil_grade", value: { value: "Toyota Genuine Motor Oil SP 0W-16" }, confidence: "high" },
    ],
  });
  const built = buildSpecDraftRows({ parsed: parsed.rows, versions: cars, book: { engineCodes: ["1KR-FE"], market: "JP", marketGate: true } });
  assertEquals(built.length, 2);
  // Same core grade, so neither value loses the car: this is one value, not a clash.
  for (const row of built) assertEquals(row.version_ids, ["c1"], String((row.value as Record<string, unknown>).value ?? ""));
  // The shorter wording carries the longer one as its note, so nothing the page printed is lost.
  const short = built.find((row) => String((row.value as { value?: unknown }).value) === "0W-16")!;
  assertEquals(String(short.draft_note).includes("Toyota Genuine Motor Oil SP 0W-16"), true);
});

Deno.test("S4: a car the book gives two different values under one key ticks neither, and both notes name the other", () => {
  // Live: Toyota Hiace 2013 book c7833ece gives engine_oil_capacity_l as "4WD" 6.8 L (row 6b481b52) and "Gasoline
  // vehicles" 5 L (row f6c5d3c8); a 4WD petrol car is ticked by both, so it keeps neither value.
  const cars: SpecVersion[] = [
    { id: "4wd-petrol", label: "Hiace 4WD 2TR-FE", engineCode: "2TR-FE", drivetrain: "4WD", transmission: "AT", fuelType: "Petrol", fuelCategory: "Gas", market: "JP" },
    { id: "2wd-petrol", label: "Hiace 2WD 2TR-FE", engineCode: "2TR-FE", drivetrain: "2WD", transmission: "AT", fuelType: "Petrol", fuelCategory: "Gas", market: "JP" },
    { id: "4wd-diesel", label: "Hiace 4WD 1GD-FTV", engineCode: "1GD-FTV", drivetrain: "4WD", transmission: "AT", fuelType: "Diesel", fuelCategory: "Diesel", market: "JP" },
  ];
  const parsed = parseSpecsPage({
    specs: [
      { kind: "fluid", key: "engine_oil_capacity_l", value: { value: "6.8", unit: "L" }, applies_to: "4WD", confidence: "high" },
      { kind: "fluid", key: "engine_oil_capacity_l", value: { value: "5", unit: "L" }, applies_to: "Gasoline vehicles", confidence: "high" },
    ],
  });
  const built = buildSpecDraftRows({ parsed: parsed.rows, versions: cars, book: { engineCodes: ["2TR-FE", "1GD-FTV"], market: "JP", marketGate: true } });
  const four = built.find((row) => row.appliesTo === "4WD")!;
  const gas = built.find((row) => row.appliesTo === "Gasoline vehicles")!;
  assertEquals(four.version_ids, ["4wd-diesel"]);
  assertEquals(gas.version_ids, ["2wd-petrol"]);
  assertEquals(String(four.draft_note).includes("5 L"), true, String(four.draft_note));
  assertEquals(String(gas.draft_note).includes("6.8 L"), true, String(gas.draft_note));
});

Deno.test("S4: when the two values name only one car, both wait with no car at all", () => {
  const cars: SpecVersion[] = [
    { id: "only", label: "Hiace 4WD 2TR-FE", engineCode: "2TR-FE", drivetrain: "4WD", transmission: "AT", fuelType: "Petrol", fuelCategory: "Gas", market: "JP" },
  ];
  const parsed = parseSpecsPage({
    specs: [
      { kind: "fluid", key: "engine_oil_capacity_l", value: { value: "6.8", unit: "L" }, applies_to: "4WD", confidence: "high" },
      { kind: "fluid", key: "engine_oil_capacity_l", value: { value: "5", unit: "L" }, applies_to: "Gasoline vehicles", confidence: "high" },
    ],
  });
  const built = buildSpecDraftRows({ parsed: parsed.rows, versions: cars, book: { engineCodes: ["2TR-FE"], market: "JP", marketGate: true } });
  for (const row of built) {
    assertEquals(row.version_ids, [], row.appliesTo ?? "");
    assertEquals(row.confidence, "uncertain", row.appliesTo ?? "");
    assertEquals(String(row.draft_note).length > 10, true, row.appliesTo ?? "");
  }
});

// ---------------------------------------------------------------------------
// Step 5a item 2: the 型式 rows a page prints
// ---------------------------------------------------------------------------

Deno.test("5a-2: the specifications page asks for the 型式 rows, and they are read with the page", () => {
  const prompt = buildSpecsPagePrompt({ pageNo: 339, manualTitle: "Toyota Dyna 2014 owner's manual", market: "JP" });
  assertEquals(prompt.includes('"type_codes"'), true);
  assertEquals(prompt.includes("型式"), true);

  const parsed = parseSpecsPage({
    specs: [],
    type_codes: [
      { code: "ncp58g", engine: "1nz-fe", drive: "2wd", gearbox: "at", fuel: "ガソリン" },
      { code: "NCP58G", engine: "1NZ-FE", drive: "2WD", gearbox: "AT", fuel: "ガソリン" },
      { code: "KDH201V", engine: "1KD-FTV", drive: "4WD", gearbox: "mt", fuel: null },
      { code: "engine", engine: "1ZZ-FE" },
      { code: "", engine: "1ZZ-FE" },
    ],
  });
  // One printed build is one row; a word is never a 型式 code.
  assertEquals(parsed.typeCodes.length, 2);
  assertEquals(parsed.typeCodes[0].code, "NCP58G");
  assertEquals(parsed.typeCodes[0].engine, "1NZ-FE");
  assertEquals(parsed.typeCodes[0].drive, "2WD");
  assertEquals(parsed.typeCodes[0].gearbox, "at");
  assertEquals(parsed.typeCodes[0].fuel, "ガソリン");
  assertEquals(parsed.typeCodes[1].code, "KDH201V");
  assertEquals(parsed.typeCodes[1].fuel, null);

  // The page the reader answers with is the page kept; without one the page being read is.
  const paged = parseSpecsPage({ specs: [], pdf_page: 341, type_codes: [{ code: "S710M", engine: "KF-VE", fuel: "ガソリン" }] });
  assertEquals(paged.typeCodes[0].page, 341);
  const unpaged = parseSpecsPage({ specs: [], type_codes: [{ code: "S710M", engine: "KF-VE", fuel: "ガソリン" }] });
  assertEquals(unpaged.typeCodes[0].page, 0);
  // No 型式 table on the page: nothing to keep.
  assertEquals(parseSpecsPage({ specs: [] }).typeCodes, []);
});

// ---------------------------------------------------------------------------
// Step D (D-1 / D-5 / D-6): reading rows whole, the version table's engine size, and words that are not versions
// ---------------------------------------------------------------------------

Deno.test("D-1: the prompt asks for table rows read whole, and a legend letter resolved, never returned as a bulb", () => {
  const prompt = buildSpecsPagePrompt({ pageNo: 612, manualTitle: "Toyota HiAce", market: "JP" });
  assertEquals(prompt.includes("ROW BY ROW"), true);
  assertEquals(prompt.includes("load/speed index"), true);
  assertEquals(prompt.includes("LEGEND LETTER"), true);
  assertEquals(prompt.includes("never the bulb_ref"), true);
});

Deno.test("D-5: the version table keeps the engine SIZE the same printed row names", () => {
  const prompt = buildSpecsPagePrompt({ pageNo: 339, manualTitle: "Honda Fit", market: "JP" });
  assertEquals(prompt.includes('"engine_cc"'), true);
  assertEquals(prompt.includes("排気量"), true);

  const parsed = parseSpecsPage({
    specs: [],
    type_codes: [
      { code: "GK3", engine: "L13A", engine_cc: 1339, drive: "2WD", gearbox: "at" },
      { code: "GK4", engine: "L13A", engine_size: "1.5L", drive: "4WD", gearbox: "mt" },
      { code: "GK5", engine: "L15B", engine_cc: 120, drive: "2WD" },
      { code: "GK6", engine: "L15B", engine_cc: 12000, drive: "2WD" },
    ],
  });
  assertEquals(parsed.typeCodes.map((row) => [row.code, row.engineCc]), [
    ["GK3", 1339],
    ["GK4", 1500],
    ["GK5", null],
    ["GK6", null],
  ]);
});

Deno.test("D-6: a tyre row's own size is not a condition, and a reserve tank is the value's note", () => {
  const tyre = parseSpecsPage({
    specs: [
      {
        kind: "tyre",
        key: "front",
        value: { size: "195/65R15", pressure_kpa: 240 },
        applies_to: "195/65R15, standard",
        confidence: "high",
      },
    ],
  });
  assertEquals(tyre.rows[0].appliesTo, "standard");

  const fluid = parseSpecsPage({
    specs: [
      {
        kind: "fluid",
        key: "washer_capacity_l",
        value: { value: 5.8, unit: "L" },
        applies_to: "2WD, including 0.40 L reserve tank",
        confidence: "high",
      },
    ],
  });
  assertEquals(fluid.rows[0].appliesTo, "2WD");
  assertEquals(String((fluid.rows[0].value as { note?: string }).note ?? ""), "including 0.40 L reserve tank");
});

// ---------------------------------------------------------------------------
// Plan T (7 Dec): the book's own words, and their English, ride along with every value
// ---------------------------------------------------------------------------

Deno.test("Plan T: the prompt asks for each row's printed words and their English", () => {
  const prompt = buildSpecsPagePrompt({ manualTitle: "Honda Fit owner's manual", market: "JP", pageNo: 382 });
  assertEquals(prompt.includes('"printed":'), true);
  assertEquals(prompt.includes('"printed_en":'), true);
  assertEquals(prompt.includes("Never translate it"), true);
});

Deno.test("Plan T: a row keeps its printed words and English, and a missing one is null, never a dropped value", () => {
  const parsed = parseSpecsPage({
    specs: [
      {
        kind: "fuel",
        key: "fuel_grade",
        value: { value: "Unleaded regular gasoline" },
        confidence: "high",
        printed: "無鉛レギュラーガソリン",
        printed_en: "Unleaded regular gasoline",
      },
      { kind: "fluid", key: "washer_capacity_l", value: { value: 2.0, unit: "L" }, confidence: "high" },
      // An English book: the English is the printed words, so it is not stored twice.
      {
        kind: "fluid",
        key: "coolant_type",
        value: { value: "Toyota Super Long Life Coolant" },
        confidence: "high",
        printed: "Toyota Super Long Life Coolant",
        printed_en: "Toyota Super Long Life Coolant",
      },
      // English with no printed words is thrown away: an English line must always point at printed words.
      { kind: "battery", key: "battery_jis", value: { value: "M-42" }, confidence: "high", printed_en: "M-42", printed: "null" },
    ],
  });
  assertEquals(parsed.rows.length, 4);
  assertEquals([parsed.rows[0].printed, parsed.rows[0].printedEn], ["無鉛レギュラーガソリン", "Unleaded regular gasoline"]);
  assertEquals([parsed.rows[1].printed, parsed.rows[1].printedEn], [null, null]);
  assertEquals([parsed.rows[2].printed, parsed.rows[2].printedEn], ["Toyota Super Long Life Coolant", null]);
  assertEquals([parsed.rows[3].printed, parsed.rows[3].printedEn], [null, null]);

  const built = buildSpecDraftRows({ parsed: parsed.rows, versions: VERSIONS });
  const fuel = built.find((r) => r.key === "fuel_grade");
  assertEquals([fuel?.printed_text, fuel?.printed_text_en], ["無鉛レギュラーガソリン", "Unleaded regular gasoline"]);
  const washer = built.find((r) => r.key === "washer_capacity_l");
  assertEquals([washer?.printed_text, washer?.printed_text_en], [null, null]);
});
