import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { bestEngineCar, buildMissingVehicle, gapPageEngineCc, findMissingVehicles, type CatalogCar } from "./maintenance_manual_missing.ts";
import { missingVehiclesOf } from "./maintenance_manual_routes.ts";
import { tickVersions } from "./manual_placement.ts";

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

// ---------------------------------------------------------------------------
// BU-ENG-34 - the Regius Ace books: the catalogue is raw data the book corrects
// ---------------------------------------------------------------------------

const REGIUS_FAMILY = "11111111-2222-4333-8444-555555555555";
const TRH_FAMILY = "22222222-3333-4444-8555-666666666666";
const GDH_FAMILY = "33333333-4444-4555-8666-777777777777";

/** The one live `Regiusace` car: 1KD-FTV 3.0 diesel, family KDH201V. */
const REGIUS_1KD: CatalogCar = {
  id: "car-regius-1kd",
  platform_id: REGIUS_FAMILY,
  make: "Toyota",
  model: "Regiusace",
  chassis_code: "KDH201V",
  engine_code: "1KD-FTV",
  engine_type: "Diesel",
  engine_displacement_l: 3,
  fuel_type: "Diesel",
  transmission: "AT",
  body_type: "Van",
  production_start_year: 2004,
  production_end_year: 2020,
  market: "JP",
};

/** The same van under its other name: `Hiace` 1TR-FE (TRH200V) and 1GD-FTV (GDH201V). */
const HIACE_TRH: CatalogCar = {
  ...REGIUS_1KD,
  id: "car-hiace-trh",
  platform_id: TRH_FAMILY,
  model: "Hiace",
  chassis_code: "TRH200V",
  engine_code: "1TR-FE",
  engine_type: "Petrol",
  engine_displacement_l: 2,
  fuel_type: "Petrol",
};
const HIACE_GDH: CatalogCar = {
  ...REGIUS_1KD,
  id: "car-hiace-gdh",
  platform_id: GDH_FAMILY,
  model: "Hiace",
  chassis_code: "GDH201V",
  engine_code: "1GD-FTV",
  engine_displacement_l: 2.8,
};
/** A Hilux pickup with the same 1TR-FE engine: the pick must not copy a pickup for a van book. */
const HILUX_TRH: CatalogCar = {
  ...HIACE_TRH,
  id: "car-hilux",
  platform_id: "99999999-9999-4999-8999-999999999999",
  model: "Hilux",
  chassis_code: "TGN126R",
  body_type: "Pickup",
};

const specRow = (id: string, applies_to: string) => ({
  id,
  key: "engine_oil_capacity_l",
  kind: "fluid",
  value: 5.5,
  applies_to,
  status: "active",
  evidence_page: 412,
});

/** The book's own car as the placement rule reads it (the scope handed to `findMissingVehicles`). */
const REGIUS_1KD_CAR = {
  id: "car-regius-1kd",
  label: "2004-2020 · 1KD-FTV",
  engineCode: "1KD-FTV",
  engineType: "Diesel",
  transmission: "AT",
  yearFrom: 2004,
  yearTo: 2020,
  market: "JP",
};

Deno.test("BU-ENG-34 (a): a 2010 book (1KD-FTV + 1TR-FE) makes the 1TR-FE Regiusace the missing car, on TRH200V", () => {
  const book = { engineCodes: ["1KD-FTV", "1TR-FE"], market: "JP", marketGate: true };
  const gaps = findMissingVehicles([specRow("a", "1TR-FE"), specRow("b", "1KD-FTV")], [REGIUS_1KD_CAR], book);
  assertEquals(gaps.map((gap) => gap.key), ["1TR-FE"]);
  const built = buildMissingVehicle({
    missing: gaps[0],
    make: "Toyota",
    model: "Regiusace",
    run: { year_from: 2010, month_from: null, year_to: 2019, month_to: null },
    inRun: [REGIUS_1KD],
    allOfModel: [REGIUS_1KD],
    engineCars: [HIACE_TRH, HILUX_TRH],
  });
  assertEquals(built.row.model, "Regiusace");
  assertEquals(built.row.engine_code, "1TR-FE");
  assertEquals(built.row.chassis_code, "TRH200V");
  assertEquals(built.platform_id, TRH_FAMILY);
  assertEquals(built.engine_from, "car-hiace-trh");
});

Deno.test("BU-ENG-34 (b): a 2018 book with no car of its model in its dates makes both printed engines missing cars", () => {
  // No catalogue `Regiusace` car is built in 2018: the book's pages still name its two engines.
  const gaps = findMissingVehicles(
    [specRow("a", "1GD-FTV"), specRow("b", "1TR-FE")],
    [],
    { engineCodes: ["1GD-FTV", "1TR-FE"], market: "JP", marketGate: true },
  );
  assertEquals(gaps.map((gap) => gap.key).sort(), ["1GD-FTV", "1TR-FE"]);
  const proposals = gaps.map((gap) => buildMissingVehicle({
    missing: gap,
    make: "Toyota",
    model: "Regiusace",
    run: { year_from: 2018, month_from: null, year_to: 2019, month_to: null },
    inRun: [],
    allOfModel: [REGIUS_1KD],
    engineCars: [gap.key === "1GD-FTV" ? HIACE_GDH : HIACE_TRH],
  }));
  assertEquals(proposals.map((one) => [one.row.model, one.row.engine_code, one.platform_id]), [
    ["Regiusace", "1GD-FTV", GDH_FAMILY],
    ["Regiusace", "1TR-FE", TRH_FAMILY],
  ]);
});

Deno.test("BU-ENG-34 (c): the book's figures never land on a Hiace, even when a Hiace has the engine", () => {
  // The scope a book is placed in is its own make and model (loadVersions), so a Hiace is never in it. And the
  // missing car is still proposed: a Hiace is not a Regiusace.
  const book = { engineCodes: ["1KD-FTV", "1TR-FE"], market: "JP", marketGate: true };
  const hiace = { ...REGIUS_1KD_CAR, id: "car-hiace-trh", engineCode: "1TR-FE", engineType: "Petrol" };
  assertEquals(tickVersions("1TR-FE", [REGIUS_1KD_CAR], book).ids, []);
  assertEquals(tickVersions("1TR-FE", [REGIUS_1KD_CAR, hiace], book).ids, ["car-hiace-trh"]);
  assertEquals(findMissingVehicles([specRow("a", "1TR-FE")], [REGIUS_1KD_CAR], book)[0].key, "1TR-FE");
});

Deno.test("BU-ENG-34: the catalogue car that carries a missing engine is chosen by name, family and chassis series", () => {
  const cars = [HILUX_TRH, HIACE_GDH, HIACE_TRH];
  // A van book: the same chassis series' van, not the Hilux pickup that shares the engine.
  assertEquals(
    bestEngineCar(cars, { engine: "1TR-FE", model: "Regiusace", chassisCodes: ["KDH201V"], market: "JP", yearFrom: 2010, yearTo: 2019 })?.id,
    "car-hiace-trh",
  );
  // A car already in the book's own family wins over any other.
  assertEquals(bestEngineCar(cars, { engine: "1TR-FE", model: "Regiusace", platformIds: [TRH_FAMILY] })?.id, "car-hiace-trh");
  // The book's own model name is the strongest proof.
  const sameModel: CatalogCar = { ...HIACE_TRH, id: "car-other-name", model: "Regiusace" };
  assertEquals(bestEngineCar([HILUX_TRH, sameModel], { engine: "1TR-FE", model: "Regiusace" })?.id, "car-other-name");
  // Only a car that carries the missing engine is ever a candidate.
  assertEquals(bestEngineCar([HIACE_GDH], { engine: "1TR-FE", model: "Regiusace" }), null);
});

/** A fake client for the one function that reads the catalogue: `missingVehiclesOf`. */
function fakeClient(rows: { cars: CatalogCar[]; specs: Array<Record<string, unknown>> }) {
  const answer = (table: string) => {
    if (table === "maintenance_manual_spec_row") return rows.specs;
    if (table === "maintenance_task_templates") return [];
    if (table === "vehicle_catalog" || table === "vehicle_catalog_live") return rows.cars;
    if (table === "vehicle_platform") return [{ id: GDH_FAMILY, parent_id: null }];
    if (table === "maintenance_manual") return [];
    return [];
  };
  const from = (table: string) => {
    const api: Record<string, unknown> = {
      select: () => api,
      eq: () => api,
      is: () => api,
      or: () => api,
      ilike: () => api,
      in: () => api,
      not: () => api,
      limit: () => api,
      order: () => api,
      range: () => api,
      insert: () => api,
      update: () => api,
      maybeSingle: () => Promise.resolve({ data: null, error: null }),
      single: () => Promise.resolve({ data: null, error: null }),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: answer(table), error: null }).then(resolve),
    };
    return api;
  };
  return { client: { from } as unknown as SupabaseClient };
}

Deno.test("BU-ENG-34: a saved 2018 Regius Ace book proposes both missing cars, each on its own family", async () => {
  // The book as the upload now saves it: family GDH201V (the Hiace's), make Toyota, model Regiusace, both engines.
  const book = {
    id: "44444444-5555-4666-8777-888888888888",
    platform_id: GDH_FAMILY,
    extra_platform_ids: [],
    make: "Toyota",
    model: "Regiusace",
    models: null,
    engine_codes: ["1GD-FTV", "1TR-FE"],
    market: "JP",
    year_from: 2018,
    year_to: 2019,
    month_from: null,
    month_to: null,
    file_sha256: "e".repeat(64),
    status: "waiting_check",
  };
  const { client } = fakeClient({
    cars: [REGIUS_1KD, HIACE_GDH, HIACE_TRH, HILUX_TRH],
    specs: [specRow("a", "1GD-FTV"), specRow("b", "1TR-FE")],
  });
  const proposals = await missingVehiclesOf(client, book);
  assertEquals(proposals.map((one) => [one.key, one.preview.model, one.platform_id]), [
    ["1GD-FTV", "Regiusace", GDH_FAMILY],
    ["1TR-FE", "Regiusace", TRH_FAMILY],
  ]);
  assertEquals(proposals.every((one) => one.preview.make === "Toyota"), true);
});


Deno.test("BU-ENG-41: a car the book describes carries the book's powertrain, never the template's", () => {
  // The Crown FCEV book's car: the catalogue has no KZSM30, so the proposal is copied from a Crown HEV on another
  // engine. The new car must still be a fuel-cell car.
  const hevTemplate: CatalogCar = {
    id: "crown-hev",
    platform_id: "fam-crown",
    make: "Toyota",
    model: "Crown",
    drivetrain: "4WD",
    engine_code: "A25A-FXS",
    engine_type: "Hybrid",
    fuel_type: "Hybrid(petrol)",
    fuel_category: "Hybrid",
    powertrain: "hev",
    fuel: "petrol",
    powertrain_status: "derived",
    body_type: "Sedan",
  };
  const built = buildMissingVehicle({
    missing: { key: "3KM", kind: "engine", spec_ids: ["a"], pages: [542] },
    make: "Toyota",
    model: "Crown",
    run: { year_from: 2024, month_from: null, year_to: null, month_to: null },
    inRun: [hevTemplate],
    allOfModel: [hevTemplate],
    bookPowertrain: "fcev",
  });
  assertEquals(built.row.fuel_type, "Hydrogen");
  assertEquals(built.row.fuel_category, "Hydrogen");
  assertEquals(built.row.engine_type, "Fuel Cell");
  assertEquals(built.row.powertrain, "fcev");
  assertEquals(built.row.fuel, "hydrogen");
});

Deno.test("BU-ENG-41: a petrol or diesel book keeps the template's own fuel words", () => {
  const diesel: CatalogCar = {
    id: "kdh",
    platform_id: "fam-hiace",
    make: "Toyota",
    model: "Hiace",
    drivetrain: "2WD",
    engine_code: "1KD-FTV",
    engine_type: null,
    fuel_type: "Diesel",
    fuel_category: "Diesel",
    powertrain: "ice",
    fuel: "diesel",
    powertrain_status: "derived",
  };
  const built = buildMissingVehicle({
    missing: { key: "1KD-FTV", kind: "engine", spec_ids: ["a"], pages: [393] },
    make: "Toyota",
    model: "Hiace",
    run: { year_from: 2010, month_from: null, year_to: null, month_to: null },
    inRun: [diesel],
    allOfModel: [diesel],
    bookPowertrain: "ice",
  });
  assertEquals(built.row.fuel_type, "Diesel");
  assertEquals(built.row.fuel_category, "Diesel");
});

Deno.test("8 Dec: a GR Yaris book finds its G16E-GTS car filed under 'Yaris' in its family and adds no copy", async () => {
  const YARIS_FAMILY = "55555555-6666-4777-8888-999999999999";
  const grYaris: CatalogCar = {
    ...REGIUS_1KD,
    id: "car-yaris-g16e",
    platform_id: YARIS_FAMILY,
    model: "Yaris",
    chassis_code: "GXPA16",
    engine_code: "G16E-GTS",
    engine_type: "Petrol",
    engine_displacement_l: 1.6,
    fuel_type: "Petrol",
    transmission: "6MT",
    body_type: "Hatchback",
    production_start_year: 2020,
    production_end_year: null,
  };
  const book = {
    id: "66666666-7777-4888-8999-aaaaaaaaaaaa",
    platform_id: YARIS_FAMILY,
    extra_platform_ids: [],
    make: "Toyota",
    model: "GR Yaris",
    models: null,
    engine_codes: ["G16E-GTS"],
    market: "JP",
    year_from: 2022,
    year_to: null,
    month_from: null,
    month_to: null,
    file_sha256: "f".repeat(64),
    status: "checked",
  };
  const { client } = fakeClient({ cars: [grYaris], specs: [specRow("a", "G16E-GTS")] });
  assertEquals(await missingVehiclesOf(client, book), []);
});

Deno.test("8 Dec: a Fit book's manual gearbox on its 1,496 cc pages copies the 1.5 car, never the run's first car (a 1.3)", () => {
  const l13b: CatalogCar = {
    id: "l13", platform_id: "gk3", make: "Honda", model: "Fit", drivetrain: "2WD", engine_code: "L13B",
    engine_type: "Petrol", engine_displacement_l: 1.3, engine_displacement_cc: 1317, transmission: "CVT", chassis_code: "GK3",
  };
  const l15b: CatalogCar = {
    id: "l15", platform_id: "gk5", make: "Honda", model: "Fit", drivetrain: "2WD", engine_code: "L15B",
    engine_type: "Petrol", engine_displacement_l: 1.5, engine_displacement_cc: null, transmission: "CVT", chassis_code: "GK5",
  };
  const pageEngineCc = gapPageEngineCc({ "280": 1317, "281": 1317, "284": 1496, "285": 1496 }, [284, 285]);
  assertEquals(pageEngineCc, 1496);
  const args = {
    missing: { key: "MANUAL GEARBOX", kind: "gearbox" as const, spec_ids: ["mt"], pages: [284, 285] },
    make: "Honda",
    model: "Fit",
    run: { year_from: 2013, month_from: 9, year_to: 2020, month_to: 1 },
    inRun: [l13b, l15b],
    allOfModel: [l13b, l15b],
    bookEngineCodes: [] as string[],
  };
  const built = buildMissingVehicle({ ...args, pageEngineCc });
  assertEquals(built.row.transmission, "MT");
  assertEquals(built.row.engine_code, "L15B");
  assertEquals(built.platform_id, "gk5");
  // Pages of two sizes (or a page the map lacks) name no one size: the old choice stands.
  assertEquals(gapPageEngineCc({ "281": 1317, "284": 1496 }, [281, 284]), null);
  assertEquals(gapPageEngineCc({ "284": 1496 }, [284, 290]), null);
  assertEquals(buildMissingVehicle({ ...args, pageEngineCc: null }).row.engine_code, "L13B");
});
