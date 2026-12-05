/**
 * BU-ENG-41 — the facts the server's placement reads travel from the catalogue row to the book.
 *
 * `toSpecVersion` (a car of the book's scope), `placeBookOf` (the book's own proof), `specOfCarRow` (a car read for the
 * library's bodies) and `VERSION_COLUMNS`' own list: a car or a book that loses `powertrain`, the car's 型式 code or its
 * family would silently stop the gates from working, and the draft ticks would not agree with the approve gate.
 *
 * deno test --no-check supabase/functions/_fleet-server/maintenance_manual_book_facts.test.ts
 */
import { assertEquals } from "jsr:@std/assert@1";
import { placeBookOf, toSpecVersion } from "./maintenance_manual_car_match.ts";
import { specOfCarRow } from "./maintenance_manual_bodies.ts";
import { VERSION_COLUMNS } from "./maintenance_manual_job_db.ts";
import { gateCovers } from "./manual_placement.ts";

/** One catalogue row as the database returns it (the PHEV Crown and the HEV Crown on the same engine). */
const PHEV = {
  id: "crown-phev",
  platform_id: "11111111-1111-1111-1111-111111111111",
  make: "Toyota",
  model: "Crown",
  chassis_code: "AZSH39W",
  engine_code: "A25A-FXS",
  engine_type: "Plug-in Hybrid",
  fuel_type: "Hybrid(petrol)",
  fuel_category: "Hybrid",
  powertrain: "phev",
  drivetrain: "4WD",
  market: "JP",
  production_start_year: 2023,
  production_start_month: 1,
  production_end_year: null,
  production_end_month: null,
};
const HEV = { ...PHEV, id: "crown-hev", chassis_code: "TZSH35", engine_type: "Hybrid", powertrain: "hev" };
const OTHER_CODE = { ...PHEV, id: "crown-other-family", chassis_code: "ZZZ999", platform_id: "33333333-3333-3333-3333-333333333333" };

/** The book row as `maintenance_manual` holds it, after BU-ENG-41 saved its proof. */
const BOOK = {
  id: "book-phev",
  platform_id: "11111111-1111-1111-1111-111111111111",
  extra_platform_ids: ["22222222-2222-2222-2222-222222222222"],
  engine_codes: ["A25A-FXS"],
  market: "JP",
  powertrain: "phev",
  model_codes: ["AZSH39W"],
};

Deno.test("BU-ENG-41: toSpecVersion carries the car's powertrain, 型式 code and family", () => {
  const car = toSpecVersion(PHEV);
  assertEquals(car.powertrain, "phev");
  assertEquals(car.modelCode, "AZSH39W");
  assertEquals(car.platformId, "11111111-1111-1111-1111-111111111111");
  assertEquals(car.fuelType, "Hybrid(petrol)");
});

Deno.test("BU-ENG-41: placeBookOf carries the book's powertrain, 型式 codes and families", () => {
  const book = placeBookOf(BOOK);
  assertEquals(book.powertrain, "phev");
  assertEquals(book.modelCodes, ["AZSH39W"]);
  assertEquals(book.families, ["11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222"]);
  assertEquals(book.engineCodes, ["A25A-FXS"]);
  assertEquals(book.marketGate, true);
});

Deno.test("BU-ENG-41: a book uploaded before this reads exactly as it did (both proofs null, no gate)", () => {
  const book = placeBookOf({ ...BOOK, powertrain: null, model_codes: null });
  assertEquals(book.powertrain, null);
  assertEquals(book.modelCodes, null);
  assertEquals(gateCovers(book, toSpecVersion(HEV)).fits, true);
  assertEquals(gateCovers(book, toSpecVersion(PHEV)).fits, true);
});

Deno.test("BU-ENG-41: the book's proved powertrain refuses the HEV car on the same engine", () => {
  const book = placeBookOf(BOOK);
  assertEquals(gateCovers(book, toSpecVersion(HEV)), { fits: false, why: "wrong-powertrain" });
  assertEquals(gateCovers(book, toSpecVersion(PHEV)).fits, true);
});

Deno.test("BU-ENG-41: the 型式 codes it prints refuse a car of another code in another family", () => {
  const book = placeBookOf(BOOK);
  assertEquals(gateCovers(book, toSpecVersion(OTHER_CODE)), { fits: false, why: "other-car" });
  // A car of the code it prints is the book's car even in another family.
  const coded = { ...OTHER_CODE, chassis_code: "AZSH39W" };
  assertEquals(gateCovers(book, toSpecVersion(coded)).fits, true);
  // And a car of one of the book's own families is its car even without a printed code.
  const family = { ...OTHER_CODE, chassis_code: "QQQ111", platform_id: "11111111-1111-1111-1111-111111111111" };
  assertEquals(gateCovers(book, toSpecVersion(family)).fits, true);
});

Deno.test("BU-ENG-41: specOfCarRow (the bodies' read) carries the same three facts", () => {
  const car = specOfCarRow(PHEV);
  assertEquals(car.powertrain, "phev");
  assertEquals(car.modelCode, "AZSH39W");
  assertEquals(car.platformId, "11111111-1111-1111-1111-111111111111");
});

Deno.test("BU-ENG-41: VERSION_COLUMNS reads every fact the placement gates on", () => {
  for (const column of ["powertrain", "chassis_code", "platform_id", "fuel_type", "engine_type", "market"]) {
    assertEquals(VERSION_COLUMNS.includes(column), true, `${column} is missing from VERSION_COLUMNS`);
  }
});
