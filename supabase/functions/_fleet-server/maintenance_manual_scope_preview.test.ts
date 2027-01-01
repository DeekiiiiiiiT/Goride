/**
 * R9-3 — "Cars this book can fill", before a book is sent (docs/manuals-self-running-audit.md, R9-3).
 *
 * The preview runs on in-memory cars only: the same gate the placement rule uses, the three checks the 5 Dec Step 8
 * re-check asked for, and the promise that the cars it lists are exactly the cars `planDraftTicks` can tick.
 *
 * deno test --no-config --node-modules-dir=none --no-lock supabase/functions/_fleet-server/maintenance_manual_scope_preview.test.ts
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import { readScopePreview } from "./maintenance_manual_scope_preview.ts";
import { placeBookOf, planDraftTicks } from "./maintenance_manual_car_match.ts";
import type { PlaceCar } from "./manual_placement.ts";

const FIT_GE = "11111111-1111-4111-8111-111111111111";
const FIT_IMA = "22222222-2222-4222-8222-222222222222";
const TOWNACE = "33333333-3333-4333-8333-333333333333";
const LITEACE = "44444444-4444-4444-8444-444444444444";
const OTHER = "55555555-5555-4555-8555-555555555555";

/** One catalogue car as placement reads it, with only the facts the preview judges. */
function car(over: Partial<PlaceCar> & { id: string }): PlaceCar {
  return {
    label: "2013–2020 · 2WD · 1.3",
    yearFrom: 2013,
    yearTo: 2020,
    monthFrom: null,
    monthTo: null,
    drivetrain: "2WD",
    engineType: "Petrol",
    engineCode: null,
    engine_displacement_cc: null,
    transmission: "CVT",
    fuelType: "Petrol",
    fuelCategory: null,
    market: "JP",
    powertrain: "ice",
    modelCode: null,
    platformId: null,
    ...over,
  };
}

/** The page's own grade and size, as `readBookFacts` gives them (Honda prints `仕様：13G` 排気量 1,317). */
const FIT_FACTS = {
  pageEngineCc: { "241": 1317, "250": 1496, "251": 1496 } as Record<string, number>,
  grades: [
    { pdf_page: 241, grade: "13G", cc: 1317 },
    { pdf_page: 250, grade: "15X", cc: 1496 },
    { pdf_page: 251, grade: "RS", cc: 1496 },
  ],
};

Deno.test("R9-3 (a): a petrol GE Fit book drops the IMA hybrid family and says why", () => {
  const petrol = car({
    id: "ge-petrol",
    engineCode: "L13A",
    engine_displacement_cc: 1339,
    modelCode: "DBA-GE6",
    platformId: FIT_GE,
  });
  const hybrid = car({
    id: "ge-hybrid",
    engineCode: "LDA",
    engine_displacement_cc: 1339,
    powertrain: "hev",
    modelCode: "DAA-GP1",
    platformId: FIT_IMA,
  });
  const preview = readScopePreview({
    row: {
      platform_id: FIT_GE,
      extra_platform_ids: [FIT_IMA],
      make: "Honda",
      model: "Fit",
      market: "JP",
      powertrain: "ice",
      engine_codes: null,
      year_from: 2010,
      year_to: 2013,
    },
    cars: [petrol, hybrid],
    familyCars: { [FIT_GE]: [petrol], [FIT_IMA]: [hybrid] },
    familyNames: { [FIT_GE]: "Honda Fit", [FIT_IMA]: "Honda Fit Hybrid" },
    facts: { pageEngineCc: null, grades: [] },
  });

  assertEquals(preview.dropped_families.map((family) => family.platform_id), [FIT_IMA]);
  assertEquals(preview.extra_platform_ids, [], "the upload sends no hybrid family");
  assertEquals(preview.cars.map((one) => one.id), ["ge-petrol"]);
  assert(preview.notes[0].includes("Honda Fit Hybrid was left out"), "the reason names the family");
  assert(preview.notes[0].includes("hybrid"), "and the kind of car it is");
});

Deno.test("a car with no code on file is named by its model and drive, never by its database number", () => {
  const preview = readScopePreview({
    row: { platform_id: FIT_GE, make: "Honda", model: "Fit", market: "JP", powertrain: "ice", year_from: 2010, year_to: 2013 },
    cars: [car({ id: "dec01e6d-b450", model: "Fit", drivetrain: "4WD", platformId: FIT_GE })],
    facts: { pageEngineCc: null, grades: [] },
  });
  assertEquals(preview.line, "Cars this book can fill: Fit 4WD (no code on file)");
});

Deno.test("R9-3 (a): a family that holds any car of the book's powertrain is kept", () => {
  const petrol = car({ id: "ge-petrol", engineCode: "L13A", engine_displacement_cc: 1339, platformId: FIT_GE });
  const hybrid = car({ id: "ge-hybrid", engineCode: "LDA", engine_displacement_cc: 1339, powertrain: "hev", platformId: FIT_IMA });
  const preview = readScopePreview({
    row: {
      platform_id: FIT_GE,
      extra_platform_ids: [FIT_IMA],
      make: "Honda",
      model: "Fit",
      market: "JP",
      powertrain: "ice",
      year_from: 2010,
      year_to: 2013,
    },
    cars: [petrol, hybrid],
    familyCars: { [FIT_GE]: [petrol], [FIT_IMA]: [hybrid, car({ id: "gp-petrol", powertrain: "ice", platformId: FIT_IMA })] },
    facts: { pageEngineCc: null, grades: [] },
  });
  assertEquals(preview.dropped_families, []);
  assertEquals(preview.extra_platform_ids, [FIT_IMA]);
});

Deno.test("R9-3 (b): a one-size scope with one coded car answers the book's engine", () => {
  const coded = car({ id: "fit-gr", engineCode: "L15Z", engine_displacement_cc: 1496, modelCode: "5BA-GS4", platformId: FIT_GE });
  const quiet = car({ id: "fit-quiet", engineCode: null, engine_displacement_cc: 1496, platformId: FIT_GE });
  const preview = readScopePreview({
    row: {
      platform_id: FIT_GE,
      extra_platform_ids: [],
      make: "Honda",
      model: "Fit",
      market: "JP",
      powertrain: "ice",
      engine_codes: null,
      year_from: 2022,
      year_to: null,
    },
    cars: [coded, quiet],
    familyCars: { [FIT_GE]: [coded, quiet] },
    facts: { pageEngineCc: null, grades: [] },
  });

  assertEquals(preview.engine_codes, ["L15Z"]);
  assertEquals(preview.engine_note, "Roam will use L15Z (the only 1,496 cc car).");
  assert(preview.notes.includes("Roam will use L15Z (the only 1,496 cc car)."), "the row shows it");
  // The engine the upload sends is now the gate's own: the car that has no code of that size is not filled.
  assertEquals(preview.cars.map((one) => one.id), ["fit-gr"]);
});

Deno.test("R9-3 (b): a book whose whole scope is one car is that car's engine", () => {
  // The 459/463-page Fit books' added car (R8-05f): one car in scope, one engine code — no engine question is left.
  const only = car({ id: "fit-only", engineCode: "L15Z", engine_displacement_cc: 1496, modelCode: "5BA-GS4", platformId: FIT_GE });
  const preview = readScopePreview({
    row: { platform_id: FIT_GE, extra_platform_ids: [], make: "Honda", model: "Fit", market: "JP", powertrain: "ice", engine_codes: null },
    cars: [only],
    familyCars: { [FIT_GE]: [only] },
  });
  assertEquals(preview.engine_codes, ["L15Z"]);
  assertEquals(preview.engine_note, "Roam will use L15Z (the only 1,496 cc car).");
  assertEquals(preview.cars.map((one) => one.id), ["fit-only"]);
  assertEquals(preview.needs_you, null);
});

Deno.test("R9-3 (b): the book's own answer is never replaced", () => {
  const coded = car({ id: "fit-gr", engineCode: "L15Z", engine_displacement_cc: 1496, platformId: FIT_GE });
  const preview = readScopePreview({
    row: { platform_id: FIT_GE, extra_platform_ids: [], make: "Honda", model: "Fit", market: "JP", powertrain: "ice" },
    cars: [coded],
    familyCars: { [FIT_GE]: [coded] },
    engineCodes: ["L15Z"],
  });
  assertEquals(preview.engine_codes, ["L15Z"]);
  assertEquals(preview.engine_note, null);
  assertEquals(preview.notes, []);
});

Deno.test("R9-3 (c): a quick-added car with no engine code sends the row to Needs you", () => {
  const complete = car({ id: "fit-gk3", engineCode: "L13A", engine_displacement_cc: 1317, modelCode: "DBA-GK3", platformId: FIT_GE });
  const quickAdded = car({
    id: "fit-quick",
    // The car the owner quick-added for the 459/463-page books (S8-02): no engine code, no years, no market.
    engineCode: null,
    engine_displacement_cc: null,
    market: null,
    yearFrom: null,
    yearTo: null,
    modelCode: null,
    platformId: FIT_GE,
  });
  const preview = readScopePreview({
    row: { platform_id: FIT_GE, extra_platform_ids: [], make: "Honda", model: "Fit", market: "JP", powertrain: "ice", engine_codes: ["L13A"] },
    cars: [complete, quickAdded],
    familyCars: { [FIT_GE]: [complete, quickAdded] },
  });

  assertEquals(preview.needs_you, "Honda Fit has no engine code / years / market — fill it in Vehicles first.");
  // Information only: the complete car is still listed.
  assertEquals(preview.cars.map((one) => one.id), ["fit-gk3"]);
});

Deno.test("R9-3-01: a family car the book can never fill (other market / other kind) never sends the row to Needs you", () => {
  const mine = car({ id: "fit-gk3", engineCode: "L13A", engine_displacement_cc: 1317, platformId: FIT_GE });
  // Same family, no engine code — but a European car, and a hybrid. The petrol JP book could never fill either of them.
  const ukCar = car({ id: "fit-uk", engineCode: null, market: "EU", platformId: FIT_GE });
  const hybrid = car({ id: "fit-hev", engineCode: null, powertrain: "hev", fuelType: "Hybrid", engineType: "Hybrid", platformId: FIT_GE });
  const preview = readScopePreview({
    row: { platform_id: FIT_GE, extra_platform_ids: [], make: "Honda", model: "Fit", market: "JP", powertrain: "ice", engine_codes: ["L13A"] },
    cars: [mine, ukCar, hybrid],
    familyCars: { [FIT_GE]: [mine, ukCar, hybrid] },
  });
  assertEquals(preview.needs_you, null);
  assertEquals(preview.cars.map((one) => one.id), ["fit-gk3"]);

  // The same family car with no market at all is still the owner's to fill in.
  const noMarket = car({ id: "fit-nomarket", engineCode: null, market: null, platformId: FIT_GE });
  const blocked = readScopePreview({
    row: { platform_id: FIT_GE, extra_platform_ids: [], make: "Honda", model: "Fit", market: "JP", powertrain: "ice", engine_codes: ["L13A"] },
    cars: [mine, noMarket],
    familyCars: { [FIT_GE]: [mine, noMarket] },
  });
  assertEquals(blocked.needs_you, "Honda Fit has no engine code / market — fill it in Vehicles first.");
});

Deno.test("R9-3 (c): a car outside the book's own families never sends the row to Needs you", () => {
  const mine = car({ id: "fit-gk3", engineCode: "L13A", engine_displacement_cc: 1317, platformId: FIT_GE });
  // A live Toyota book reaches cars outside its own families (R8-05h): an empty car there is not this book's problem.
  const elsewhere = car({ id: "fit-other", engineCode: null, market: null, yearFrom: null, platformId: OTHER });
  const preview = readScopePreview({
    row: { platform_id: FIT_GE, extra_platform_ids: [], make: "Honda", model: "Fit", market: "JP", powertrain: "ice", engine_codes: ["L13A"] },
    cars: [mine, elsewhere],
    familyCars: { [FIT_GE]: [mine], [OTHER]: [elsewhere] },
  });
  assertEquals(preview.needs_you, null);
  assert(preview.blockers.length > 0, "it is still named, as information");
  assert(preview.blockers.some((line) => line.includes("engine code")), "the car with no code is named");
});

Deno.test("R9-3: a badge-twin Toyota book's preview lists exactly the cars planDraftTicks can tick", () => {
  const row = {
    platform_id: TOWNACE,
    extra_platform_ids: [LITEACE],
    make: "Toyota",
    model: "Townace",
    models: ["Townace", "Liteace"],
    market: "JP",
    powertrain: "ice",
    engine_codes: ["1TR-FE"],
    model_codes: ["TRH200V", "TRH221V"],
    year_from: 2019,
    year_to: null as number | null,
  };
  const cars = [
    car({ id: "townace-1", engineCode: "1TR-FE", engine_displacement_cc: 1998, modelCode: "TRH200V", platformId: TOWNACE, yearFrom: 2019 }),
    car({ id: "townace-4wd", engineCode: "1TR-FE", engine_displacement_cc: 1998, modelCode: "TRH221V", drivetrain: "4WD", platformId: TOWNACE, yearFrom: 2019 }),
    car({ id: "liteace-1", engineCode: "1TR-FE", engine_displacement_cc: 1998, modelCode: "TRH200V", platformId: LITEACE, yearFrom: 2019 }),
    car({ id: "townace-eu", engineCode: "1TR-FE", engine_displacement_cc: 1998, modelCode: "TRH200V", market: "EU", platformId: TOWNACE, yearFrom: 2019 }),
    car({ id: "townace-2tr", engineCode: "2TR-FE", engine_displacement_cc: 2694, modelCode: "TRH200V", platformId: TOWNACE, yearFrom: 2019 }),
  ];
  const preview = readScopePreview({
    row,
    cars,
    familyCars: { [TOWNACE]: cars.slice(0, 2), [LITEACE]: cars.slice(2, 3) },
    facts: { pageEngineCc: null, grades: [] },
  });

  const draft = {
    id: "row-1",
    kind: "fluid",
    key: "engine-oil",
    value: "5.6 L",
    applies_to: null,
    evidence_page: null,
    draft_note: null,
    version_ids: null,
    confidence: null,
  };
  const book = placeBookOf({ ...row, engine_codes: preview.engine_codes });
  const ticks = planDraftTicks({ drafts: [draft], versions: cars, book });
  assertEquals(
    preview.cars.map((one) => one.id).sort(),
    [...ticks[0].version_ids].sort(),
    "the preview lists exactly the cars a value can be ticked on",
  );
  assert(!preview.cars.some((one) => one.id === "townace-eu"), "another market is not the book's");
  assert(!preview.cars.some((one) => one.id === "townace-2tr"), "another engine is not the book's");
  assertEquals(preview.needs_you, null);
});

Deno.test("R9-3: the cars line names each car and the pages that fill it", () => {
  const gk3 = car({ id: "gk3", engineCode: "L13A", engine_displacement_cc: 1317, modelCode: "DBA-GK3", platformId: FIT_GE });
  const gk5 = car({ id: "gk5", engineCode: "L15A", engine_displacement_cc: 1496, modelCode: "DBA-GK5", platformId: FIT_GE });
  const preview = readScopePreview({
    row: { platform_id: FIT_GE, extra_platform_ids: [], make: "Honda", model: "Fit", market: "JP", powertrain: "ice", engine_codes: [] },
    cars: [gk3, gk5],
    familyCars: { [FIT_GE]: [gk3, gk5] },
    facts: FIT_FACTS,
  });

  assertEquals(preview.line, "Cars this book can fill: GK3 (13G pages) · GK5 (15X / RS pages)");
  assertEquals(preview.groups.map((group) => group.title), ["13G pages", "15X / RS pages"]);
  assertEquals(preview.groups[0].cars, ["GK3"]);
  assertEquals(preview.groups[1].cars, ["GK5"]);
  assertEquals(preview.cars.find((one) => one.id === "gk5")?.pages, [250, 251]);
});

Deno.test("R9-3: no car at all says why, in plain words", () => {
  const noMarket = car({ id: "fit-no-market", engineCode: "L13A", market: null, platformId: FIT_GE });
  const preview = readScopePreview({
    row: { platform_id: FIT_GE, extra_platform_ids: [], make: "Honda", model: "Fit", market: "JP", powertrain: "ice", engine_codes: ["L13A"] },
    cars: [noMarket],
    familyCars: { [FIT_GE]: [noMarket] },
  });
  assertEquals(preview.line, "Cars this book can fill: none");
  assertEquals(preview.cars, []);
  assertEquals(preview.no_cars_reason, "No car can be filled: Fit has no market yet.");
  assertEquals(preview.needs_you, "Honda Fit has no market — fill it in Vehicles first.");
});

Deno.test("R9-3: a book with no 型式 page map keeps every car it fills", () => {
  const gk3 = car({ id: "gk3", engineCode: "L13A", engine_displacement_cc: 1317, modelCode: "GK3", platformId: FIT_GE });
  const preview = readScopePreview({
    row: { platform_id: FIT_GE, extra_platform_ids: [], make: "Honda", model: "Fit", market: "JP", powertrain: "ice", engine_codes: [] },
    cars: [gk3],
    familyCars: { [FIT_GE]: [gk3] },
  });
  assertEquals(preview.line, "Cars this book can fill: GK3");
  assertEquals(preview.groups.map((group) => group.title), ["any page"]);
});
