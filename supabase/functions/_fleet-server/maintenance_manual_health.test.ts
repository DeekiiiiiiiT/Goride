/**
 * R9-4 — a book's problems in plain words (docs/manuals-self-running-audit.md, "R9-4").
 *
 * Two things are proved here:
 *   1. the unknown-word check names the words of a waiting value's remark that no placement table knows (the audit's
 *      own examples: Nissan `e-POWER`, Suzuki `マイルドハイブリッド`), and names nothing for a remark every table knows;
 *   2. the powertrain rule answers exactly as the SQL copy does — the SAME 18 fixtures are pinned in
 *      supabase/tests/mm_r9_4_book_health_CHECK.sql (r94-10), so a change to either copy fails one of the two.
 *
 * Run from the repo top:
 *   deno test --no-config --node-modules-dir=none --no-lock -A supabase/functions/_fleet-server/maintenance_manual_health.test.ts
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import { powertrainOfCar, type PlaceCar } from "./manual_placement.ts";
import { bookHealth, problemCountsByManual, unknownWordsProblem, UNKNOWN_WORD_REASON, type HealthViewRow, type WaitingValue } from "./maintenance_manual_health.ts";

const value = (over: Partial<WaitingValue>): WaitingValue => ({
  kind: "fluid",
  key: "coolant_capacity_l",
  applies_to: null,
  value: { value: 4.2, unit: "L" },
  ...over,
});

Deno.test("R9-4 (d): an unknown hybrid word is named, in the maker's own words", () => {
  // Suzuki's `マイルドハイブリッド`: the fuel table reads ハイブリッド, so the unread part is マイルド.
  const problem = unknownWordsProblem([value({ applies_to: "マイルドハイブリッド" })]);
  assert(problem);
  assertEquals(problem.kind, "unknown_word");
  assertEquals(problem.count, 1);
  assertEquals(problem.words, ["マイルド"]);
  assertEquals(problem.reason, UNKNOWN_WORD_REASON);
});

Deno.test("R9-4 (d): a Latin maker word is named too (Nissan e-POWER), and only once per word", () => {
  const problem = unknownWordsProblem([
    value({ applies_to: "e-POWER vehicles", key: "engine_oil_capacity_l" }),
    value({ applies_to: "e-POWER, cold weather specification", key: "transmission_fluid_capacity_l" }),
  ]);
  assert(problem);
  assertEquals(problem.count, 2, "two values carry the gap");
  assertEquals(problem.words, ["e-power"], "the word is named once");
});

Deno.test("R9-4 (d): a remark every table knows names nothing", () => {
  for (const remark of [null, "", "2WD", "4WD", "Hybrid", "Automatic transmission", "Rear heater", "1KR-VET", "Van, full load"]) {
    assertEquals(unknownWordsProblem([value({ applies_to: remark })]), null, `"${remark}" must not be a gap`);
  }
  // the control: the SAME reader on an unknown word does answer, so the lines above are not empty by accident
  assert(unknownWordsProblem([value({ applies_to: "e-POWER" })]));
});

Deno.test("R9-4: the answer is the database's lines plus the word line, and its count is what the screen says", () => {
  const rows: HealthViewRow[] = [
    {
      manual_id: "m-1",
      kind: "outside_run",
      reason: "Values on a car built outside the years this book's own cars were built (Sep 2013 – Jan 2020)",
      problem_count: 3,
      cars: ["Honda Fit · GR1 · Feb 2020 – Dec 2026"],
    },
    { manual_id: "m-1", kind: "no_car", reason: "Roam does not know which engine this book is for", problem_count: "2", cars: null },
  ];
  const answer = bookHealth(rows, [value({ applies_to: "e-POWER" })]);
  assertEquals(answer.count, 6, "3 + 2 + 1");
  assertEquals(answer.problems.map((p) => p.kind), ["outside_run", "no_car", "unknown_word"]);
  assertEquals(answer.problems[0].cars, ["Honda Fit · GR1 · Feb 2020 – Dec 2026"]);
  assertEquals(answer.problems[1].cars, undefined, "a line with no cars never carries an empty list");
  assertEquals(answer.problems[2].words, ["e-power"]);

  // the control: a book with nothing wrong answers zero, and the same rows would answer 5 — so count is not constant
  assertEquals(bookHealth([], []), { count: 0, problems: [], waiting: [] });
  assertEquals(bookHealth(rows, []).count, 5);
});

Deno.test("R9-4: the list flag reads one map for many books", () => {
  const counts = problemCountsByManual([
    { manual_id: "m-1", problems: 3 },
    { manual_id: "m-2", problems: 0 },
    { manual_id: "m-3", problems: "2" },
  ]);
  assertEquals(counts.get("m-1"), 3);
  assertEquals(counts.has("m-2"), false, "a book with no problems is not in the map");
  assertEquals(counts.get("m-3"), 2);
  assertEquals([...problemCountsByManual(null).keys()], []);
});

// ---------------------------------------------------------------------------
// The powertrain rule: the same 18 fixtures as r94-10 in the SQL check file
// ---------------------------------------------------------------------------
type Fixture = {
  label: string;
  powertrain: string | null;
  fuelType: string | null;
  fuelCategory: string | null;
  engineType: string | null;
  transmission: string | null;
  expected: string | null;
};

const POWERTRAIN_FIXTURES: Fixture[] = [
  { label: "1 hybrid fuel, PHEV engine", powertrain: null, fuelType: "Hybrid(petrol)", fuelCategory: null, engineType: "PHEV", transmission: "CVT", expected: "phev" },
  { label: "2 hybrid fuel, hybrid engine", powertrain: null, fuelType: "Hybrid(petrol)", fuelCategory: null, engineType: "Hybrid", transmission: "CVT", expected: "hev" },
  { label: "3 range extender", powertrain: null, fuelType: "Hybrid(petrol)", fuelCategory: null, engineType: "Range extender", transmission: "CVT", expected: "erev" },
  { label: "4 eCVT petrol", powertrain: null, fuelType: "Petrol", fuelCategory: null, engineType: "Petrol", transmission: "eCVT", expected: "hev" },
  { label: "5 plain petrol", powertrain: null, fuelType: "Petrol", fuelCategory: null, engineType: "Petrol", transmission: "CVT", expected: "ice" },
  { label: "6 electric", powertrain: null, fuelType: "Electric", fuelCategory: null, engineType: "", transmission: "", expected: "bev" },
  { label: "7 hydrogen fuel cell", powertrain: null, fuelType: "Hydrogen", fuelCategory: null, engineType: "Fuel cell", transmission: "", expected: "fcev" },
  { label: "8 hydrogen engine", powertrain: null, fuelType: "Hydrogen", fuelCategory: null, engineType: "Hydrogen engine", transmission: "", expected: "ice" },
  { label: "9 hydrogen, no engine named", powertrain: null, fuelType: "Hydrogen", fuelCategory: null, engineType: "", transmission: "", expected: null },
  { label: "10 mild hybrid", powertrain: null, fuelType: "Petrol", fuelCategory: null, engineType: "Mild hybrid", transmission: "CVT", expected: "mhev" },
  { label: "11 no fuel at all", powertrain: null, fuelType: "", fuelCategory: null, engineType: "", transmission: "", expected: null },
  { label: "12 CNG", powertrain: null, fuelType: "CNG/LNG", fuelCategory: null, engineType: "", transmission: "", expected: "ice" },
  { label: "13 diesel", powertrain: null, fuelType: "Diesel", fuelCategory: null, engineType: "", transmission: "", expected: "ice" },
  { label: "14 plug-in fuel word", powertrain: null, fuelType: "Plugin hybrid", fuelCategory: null, engineType: "", transmission: "", expected: "phev" },
  { label: "15 petrol/electric fuel", powertrain: null, fuelType: "Petrol/Electric", fuelCategory: null, engineType: "PHEV", transmission: "", expected: "bev" },
  { label: "16 the stored column wins", powertrain: "hev", fuelType: "Petrol", fuelCategory: null, engineType: "", transmission: "", expected: "hev" },
  { label: "17 hybrid with a gas category", powertrain: null, fuelType: "Hybrid(petrol)", fuelCategory: "Gas", engineType: "Hybrid", transmission: "CVT", expected: "hev" },
  { label: "18 LPG hybrid", powertrain: null, fuelType: "LPG", fuelCategory: null, engineType: "LPG hybrid", transmission: "eCVT", expected: "hev" },
];

Deno.test("R9-4: the powertrain rule answers the 18 fixtures the SQL copy also pins", () => {
  for (const fixture of POWERTRAIN_FIXTURES) {
    const car = {
      id: fixture.label,
      label: fixture.label,
      powertrain: fixture.powertrain,
      fuelType: fixture.fuelType,
      fuelCategory: fixture.fuelCategory,
      engineType: fixture.engineType,
      transmission: fixture.transmission,
    } as unknown as PlaceCar;
    assertEquals(powertrainOfCar(car), fixture.expected, `fixture "${fixture.label}"`);
  }
});

Deno.test("R9-4-02: a value that is right to wait is information, never a problem, and never counted", () => {
  const answer = bookHealth([
    { manual_id: "m1", kind: "right_to_wait", reason: "the book prints it for a kind of car this book has none of", problem_count: 4, cars: null },
    { manual_id: "m1", kind: "no_car", reason: "the book prints two different figures for the same car, so a person chooses", problem_count: 2, cars: null },
  ], []);
  assertEquals(answer.count, 2);
  assertEquals(answer.problems.map((p) => p.kind), ["no_car"]);
  assertEquals(answer.waiting.map((p) => [p.kind, p.count]), [["right_to_wait", 4]]);
});
