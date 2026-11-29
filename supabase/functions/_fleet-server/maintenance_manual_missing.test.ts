import { assertEquals } from "jsr:@std/assert@1";
import { buildMissingVehicle, findMissingVehicles, type CatalogCar } from "./maintenance_manual_missing.ts";

// The 2019 Roomy book's own cars (built inside Nov 2018 – Aug 2020): 1KR-FE only, 2WD and 4WD.
const IN_RUN = [
  { id: "fe2", label: "Roomy 2WD", yearFrom: 2016, yearTo: 2020, drivetrain: "2WD", engineCode: "1KR-FE" },
  { id: "fe4", label: "Roomy 4WD", yearFrom: 2016, yearTo: 2020, drivetrain: "4WD", engineCode: "1KR-FE" },
];

const row = (id: string, applies_to: string | null, over: Record<string, unknown> = {}) => ({
  id,
  key: "coolant_capacity_l",
  kind: "fluid",
  applies_to,
  status: "active",
  evidence_page: 449,
  ...over,
});

Deno.test("a value for an engine no car inside the book's dates has is a missing vehicle", () => {
  const gaps = findMissingVehicles(
    [row("a", "1KR-VET"), row("b", "1KR-VET", { key: "transmission_fluid_capacity_l", evidence_page: 450 }), row("c", "1KR-FE")],
    IN_RUN,
  );
  assertEquals(gaps, [{ key: "1KR-VET", kind: "engine", spec_ids: ["a", "b"], pages: [449, 450] }]);
});

Deno.test("values with no remark, tyres, bulbs and rejected values never point at a missing vehicle", () => {
  const gaps = findMissingVehicles(
    [row("a", null), row("b", "1KR-VET", { kind: "tyre" }), row("c", "1KR-VET", { status: "rejected" })],
    IN_RUN,
  );
  assertEquals(gaps, []);
});

Deno.test("a 4WD figure for a model with no 4WD car is a missing drivetrain", () => {
  const twoWdOnly = [IN_RUN[0]];
  assertEquals(findMissingVehicles([row("a", "4WD", { key: "fuel_tank_capacity" })], twoWdOnly)[0].kind, "drivetrain");
});

Deno.test("the new vehicle takes the body from a car of the book's dates, the engine from a car with that code, and the book's dates", () => {
  const preFacelift: CatalogCar = {
    id: "fe2", platform_id: "m900", make: "Toyota", model: "Roomy", drivetrain: "2WD", engine_code: "1KR-FE",
    engine_type: null, engine_displacement_l: 1.0, body_type: "Wagon", transmission: "CVT", catalog_trim: "G",
    fuel_tank_capacity: 36,
  };
  const faceliftTurbo: CatalogCar = {
    id: "vet", platform_id: "m900b", make: "Toyota", model: "Roomy", drivetrain: "2WD", engine_code: "1KR-VET",
    engine_type: "Turbo", engine_displacement_l: 1.0,
  };
  const built = buildMissingVehicle({
    missing: { key: "1KR-VET", kind: "engine", spec_ids: ["a"], pages: [449] },
    make: "Toyota",
    model: "Roomy",
    run: { year_from: 2018, month_from: 11, year_to: 2020, month_to: 8 },
    inRun: [preFacelift],
    allOfModel: [preFacelift, faceliftTurbo],
  });
  assertEquals(built.platform_id, "m900");
  assertEquals(built.row.engine_code, "1KR-VET");
  assertEquals(built.row.engine_type, "Turbo");
  assertEquals(built.row.body_type, "Wagon");
  assertEquals(built.row.drivetrain, "2WD");
  assertEquals([built.row.production_start_year, built.row.production_start_month, built.row.production_end_year, built.row.production_end_month], [2018, 11, 2020, 8]);
  // Never copied from another version: trim and capacities come from the book or stay empty.
  assertEquals(built.row.catalog_trim, undefined);
  assertEquals(built.row.fuel_tank_capacity, undefined);
});

Deno.test("a note's turbo rule with no turbo car inside its dates is a missing turbo, built from the model's turbo engine", () => {
  const petrolOnly = [{ id: "fe", label: "Roomy 2WD", yearFrom: 2020, yearTo: null, drivetrain: "2WD", engineCode: "1KR-FE", engineType: null }];
  const gaps = findMissingVehicles(
    [{ id: "r1", key: "ENG_OIL_TURBO", kind: "rule", applies_to: "Turbo", status: "draft", evidence_page: 5 },
     { id: "r2", key: "ENG_OIL", kind: "rule", applies_to: "Except turbo", status: "active", evidence_page: 5 }],
    petrolOnly,
  );
  assertEquals(gaps, [{ key: "TURBO", kind: "turbo", spec_ids: ["r1"], pages: [5] }]);
  const turbo: CatalogCar = { id: "vet", platform_id: "x", engine_code: "1KR-VET", engine_type: "Turbo", engine_displacement_l: 1.0 };
  const body: CatalogCar = { id: "fe", platform_id: "m900", drivetrain: "2WD", engine_code: "1KR-FE", body_type: "Hatchback" };
  const built = buildMissingVehicle({
    missing: gaps[0], make: "Toyota", model: "Roomy",
    run: { year_from: 2020, month_from: 9, year_to: null, month_to: null },
    inRun: [body], allOfModel: [body, turbo],
  });
  assertEquals([built.row.engine_code, built.row.engine_type, built.row.body_type, built.platform_id], ["1KR-VET", "Turbo", "Hatchback", "m900"]);
});

Deno.test("a manual-gearbox figure the catalogue has no car for is a missing gearbox vehicle; a note's rule is not proof", () => {
  const cvt = [
    { id: "f2", label: "C-HR 2WD", drivetrain: "2WD", engineCode: "8NR-FTS", transmission: "CVT" },
    { id: "f4", label: "C-HR 4WD", drivetrain: "4WD", engineCode: "8NR-FTS", transmission: "CVT" },
  ];
  const gaps = findMissingVehicles(
    [row("a", "Manual transmission", { key: "transmission_fluid_capacity_l" }), row("r", "manual transmission", { kind: "rule" })],
    cvt,
  );
  assertEquals(gaps, [{ key: "MANUAL GEARBOX", kind: "gearbox", spec_ids: ["a"], pages: [449] }]);
  const built = buildMissingVehicle({
    missing: gaps[0],
    make: "Toyota",
    model: "C-HR",
    run: { year_from: 2016, month_from: null, year_to: 2023, month_to: null },
    inRun: [{ id: "f2", platform_id: "p2", transmission: "CVT", engine_code: "8NR-FTS", drivetrain: "2WD", engine_type: "Turbo", body_type: "SUV" }],
    allOfModel: [],
  });
  assertEquals([built.row.transmission, built.row.engine_code, built.row.drivetrain, built.row.engine_type, built.platform_id], ["MT", "8NR-FTS", "2WD", "Turbo", "p2"]);
});

Deno.test("a missing-gearbox car is copied from a car the book is for, never a hybrid of another engine (review 6.7)", () => {
  const gap = { key: "MANUAL GEARBOX", kind: "gearbox" as const, spec_ids: ["a"], pages: [449] };
  const inRun = [
    { id: "hy", platform_id: "pz", transmission: "eCVT", engine_code: "2ZR-FXE", drivetrain: "2WD", engine_type: "Hybrid" },
    { id: "tu", platform_id: "pn", transmission: "CVT", engine_code: "8NR-FTS", drivetrain: "2WD", engine_type: "Turbo" },
  ];
  const args = { missing: gap, make: "Toyota", model: "C-HR", run: { year_from: 2016, month_from: null, year_to: 2023, month_to: null }, inRun, allOfModel: [] };
  // The book's engine is answered: the turbo is copied, with a manual gearbox.
  const built = buildMissingVehicle({ ...args, bookEngineCodes: ["8NR-FTS"] });
  assertEquals([built.row.engine_code, built.row.transmission, built.platform_id, built.based_on], ["8NR-FTS", "MT", "pn", "tu"]);
  // Not answered and two engines: Roam does not know which car to copy, so it builds nothing.
  const unsure = buildMissingVehicle(args);
  assertEquals([unsure.based_on, unsure.platform_id], [null, null]);
});
