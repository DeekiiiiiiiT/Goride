import { assert, assertEquals } from "jsr:@std/assert@1";
import { bookTables, tableCars, tableProblems, tableRequestProblem, waitsForTable, type TableSpecRow } from "./maintenance_manual_tables.ts";
import type { SpecVersion } from "./maintenance_manual_specs_prompt.ts";

const car = (id: string, code: string, fuel: string, extra: Partial<SpecVersion> = {}): SpecVersion => ({
  id,
  label: `Coaster ${code}`,
  yearFrom: 2011,
  yearTo: 2015,
  modelCode: code,
  fuelType: fuel,
  drivetrain: "FR",
  transmission: "5MT",
  ...extra,
});

const CARS: SpecVersion[] = [
  car("c1", "XZB40", "Diesel"),
  car("c2", "XZB50", "Diesel"),
  car("c3", "BZB40", "LPG", { yearTo: 2016 }),
];

const clash = (other: string) => `This book prints ${other} for this car and key as well, so no car is ticked for either value. Choose the right one.`;

const row = (id: string, value: string, appliesTo: string | null, extra: Partial<TableSpecRow> = {}): TableSpecRow => ({
  id,
  evidence_page: 215,
  kind: "fluid",
  key: "coolant_capacity_l",
  applies_to: appliesTo,
  value: { value, unit: "L" },
  version_ids: [],
  status: "draft",
  confidence: "uncertain",
  draft_note: clash("another figure"),
  set_aside_kind: null,
  ...extra,
});

Deno.test("B4: a car chip says the fuel and the model code, with the years", () => {
  const cars = tableCars(CARS);
  assertEquals(cars.map((c) => c.name), ["Diesel · XZB40", "Diesel · XZB50", "LPG · BZB40"]);
  assertEquals(cars.map((c) => c.years), ["2011–2015", "2011–2015", "2011–2016"]);
  assertEquals(cars[0].gearbox, "Manual");
  assertEquals(cars[0].drive, "2WD");
});

Deno.test("B4: two chips that would read the same get the words that tell them apart", () => {
  const cars = tableCars([car("a", "XZB40", "Diesel", { drivetrain: "FR" }), car("b", "XZB40", "Diesel", { drivetrain: "4WD" })]);
  assertEquals(cars.map((c) => c.name), ["Diesel · XZB40 · 2WD", "Diesel · XZB40 · 4WD"]);
});

Deno.test("B4: only waiting rows with a clash or choose-the-cars note make a table", () => {
  assert(waitsForTable(row("a", "17.5", null)));
  assert(!waitsForTable(row("a", "17.5", null, { version_ids: ["c1"] })));
  assert(!waitsForTable(row("a", "17.5", null, { set_aside_kind: "newer_edition" })));
  assert(!waitsForTable(row("a", "17.5", null, { status: "active" })));
  assert(!waitsForTable(row("a", "17.5", null, { draft_note: "The page was hard to read - check this value." })));
  assert(waitsForTable(row("a", "17.5", null, { draft_note: 'The page says "Power control unit" - Roam cannot tell which cars that is, so no car is ticked. Choose the cars.' })));
});

Deno.test("B4: one item of the book is one table across its pages; approved figures count as held", () => {
  const rows = [
    row("a", "17.5", "Diesel"),
    row("b", "22", "Diesel", { evidence_page: 216 }),
    row("held", "18", null, { status: "active", version_ids: ["c3"], confidence: "confirmed", draft_note: null }),
    row("oil", "5.5", null, { key: "engine_oil_capacity_l" }),
  ];
  const answer = bookTables(rows, CARS);
  const coolant = answer.tables.find((t) => t.key.includes("coolant"))!;
  assertEquals(coolant.figures.map((f) => f.id), ["a", "b"]);
  assertEquals(coolant.pages, [215, 216]);
  assertEquals(coolant.held.map((f) => f.id), ["held"]);
  assertEquals(coolant.figures[0].value_text, "17.5 L");
  assertEquals(coolant.figures[0].words, "Diesel");
  // Batch C5: a lone clash figure with nothing to doubt against is left to the re-place pass, never a table.
  assertEquals(answer.tables.length, 1);
  assertEquals(answer.on_cars, 1);
  assertEquals(Object.keys(coolant.figures[0].condition_by_car).sort(), ["c1", "c2", "c3"]);
});

Deno.test("Batch C5: figures the book tells apart by its words are never a table; same words, two figures are", () => {
  const told = bookTables([
    row("a", "17.5", "Diesel, without power heater"),
    row("b", "22", "Diesel, with power heater"),
  ], CARS);
  assertEquals(told.tables.length, 0);
  const doubt = bookTables([row("a", "17.5", "Diesel"), row("b", "22", "Diesel")], CARS);
  assertEquals(doubt.tables.length, 1);
  assertEquals(doubt.tables[0].figures.map((f) => f.id), ["a", "b"]);
  // The same figure written twice is not a doubt either.
  assertEquals(bookTables([row("a", "17.5", "Diesel"), row("b", "17.50", "Diesel")], CARS).tables.length, 0);
  // A row no rule can tie to a car still shows.
  const cars = bookTables([row("a", "17.5", "Rear", { draft_note: "Roam cannot tell which cars that is. Choose the cars." })], CARS);
  assertEquals(cars.tables.length, 1);
});

Deno.test("B4: two figures with no words on one car are refused (the worker's own clash rule)", () => {
  const rows = [row("a", "2.9", null), row("b", "3.4", null)];
  const table = bookTables(rows, CARS).tables[0];
  const problems = tableProblems(rows, table, [
    { figure_id: "a", car_ids: ["c1", "c2", "c3"] },
    { figure_id: "b", car_ids: ["c1", "c2"] },
  ], CARS);
  const b = problems.find((p) => p.figure_id === "b")!;
  assertEquals(b.car_ids.sort(), ["c1", "c2"]);
  assertEquals(b.others, ["2.9 L"]);
});

Deno.test("B4: two figures on different cars save; one figure set aside saves", () => {
  const rows = [row("a", "2.9", null), row("b", "3.4", null)];
  const table = bookTables(rows, CARS).tables[0];
  assertEquals(tableProblems(rows, table, [
    { figure_id: "a", car_ids: ["c1", "c2"] },
    { figure_id: "b", car_ids: ["c3"] },
  ], CARS), []);
  assertEquals(tableProblems(rows, table, [{ figure_id: "a", car_ids: ["c1", "c2", "c3"] }], CARS), []);
});

Deno.test("B4: a figure on a car that already holds another figure of the book is refused", () => {
  const rows = [row("a", "2.9", null), row("held", "3.4", null, { status: "active", version_ids: ["c1"], confidence: "confirmed", draft_note: null })];
  const table = bookTables(rows, CARS).tables[0];
  const problems = tableProblems(rows, table, [{ figure_id: "a", car_ids: ["c1", "c2"] }], CARS);
  assertEquals(problems.map((p) => [p.figure_id, p.car_ids]), [["a", ["c1"]]]);
  assertEquals(problems[0].others, ["3.4 L"]);
});

Deno.test("B4: the same value written twice on one car is not a clash", () => {
  // A third, different figure makes the table (Batch C5: the same value twice alone is no doubt).
  const rows = [row("a", "2.9", null), row("b", "2.90", null), row("c", "3.4", null)];
  const table = bookTables(rows, CARS).tables[0];
  assertEquals(tableProblems(rows, table, [
    { figure_id: "a", car_ids: ["c1"] },
    { figure_id: "b", car_ids: ["c1"] },
  ], CARS), []);
});

Deno.test("B4: a save names every figure once, with cars the book covers", () => {
  const rows = [row("a", "2.9", null), row("b", "3.4", null)];
  const table = bookTables(rows, CARS).tables[0];
  const cars = new Set(["c1", "c2", "c3"]);
  assertEquals(tableRequestProblem(table, cars, [{ figure_id: "a", car_ids: ["c1"] }], ["b"]), null);
  assertEquals(tableRequestProblem(table, cars, [], ["a", "b"]), null);
  assert(tableRequestProblem(table, cars, [{ figure_id: "a", car_ids: ["c1"] }], []));
  assert(tableRequestProblem(table, cars, [{ figure_id: "a", car_ids: ["c1"] }], ["a", "b"]));
  assert(tableRequestProblem(table, cars, [{ figure_id: "a", car_ids: ["zz"] }], ["b"]));
  assert(tableRequestProblem(table, cars, [{ figure_id: "a", car_ids: [] }], ["b"]));
  assert(tableRequestProblem(table, cars, [], ["a", "b", "x"]));
});

Deno.test("Roam ticks the cars the words name, and lists the words it cannot check", async () => {
  const { suggestCars, uncheckedWords } = await import("./maintenance_manual_tables.ts");
  const cars = [
    { id: "d1", fuelType: "Diesel", modelCode: "GDJ150W", engineCode: "1GD-FTV", drivetrain: "4WD", transmission: "6AT" },
    { id: "p1", fuelType: "Petrol", modelCode: "TRJ150W", engineCode: "2TR-FE", drivetrain: "4WD", transmission: "6AT" },
    { id: "d2", fuelType: "Diesel", modelCode: "KDH206V", engineCode: "1KD-FTV", drivetrain: "2WD", transmission: "5MT" },
  ] as never[];
  assertEquals(suggestCars("Diesel", cars), ["d1", "d2"]);
  assertEquals(suggestCars("Diesel, 4WD", cars), ["d1"]);
  assertEquals(suggestCars("1KD-FTV", cars), ["d2"]);
  assertEquals(suggestCars("Short frame vehicle, without heater", cars), []);
  assertEquals(suggestCars(null, cars), []);
  assertEquals(uncheckedWords("Diesel, cold-weather specification, with power heater", cars), ["cold-weather specification", "with power heater"]);
  assertEquals(uncheckedWords("2TR-FE, without rear heater", cars), ["without rear heater"]);
  assertEquals(uncheckedWords("Diesel", cars), []);
});
