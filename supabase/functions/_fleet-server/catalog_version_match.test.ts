import { assertEquals, assertMatch } from "jsr:@std/assert@1";
import { catalogVersionConflict } from "./catalog_version_match.ts";

const demio = {
  make: "Mazda", model: "Demio", trim_series: "13S", body_type: "Hatchback", generation: "DJ3FS",
  chassis_code: "DJ3FS", engine_code: "P3-VPS", engine_displacement_cc: 1298, fuel_type: "Petrol",
  transmission: "CVT", drivetrain: "FWD", production_start_year: 2014, production_end_year: 2019,
};

Deno.test("a car with the same details fits", () => {
  const req = { proposed_trim_series: "13S", proposed_body_type: "hatchback", proposed_year: 2017 };
  const car = { ccRating: 1298, vehicle_catalog_generation_hint: "dj3fs", vehicle_catalog_transmission_hint: "CVT" };
  assertEquals(catalogVersionConflict(demio, req, car), null);
});

Deno.test("unknown details never block", () => {
  assertEquals(catalogVersionConflict(demio, {}, null), null);
  assertEquals(catalogVersionConflict({}, { proposed_body_type: "Sedan" }, { ccRating: 1500 }), null);
});

Deno.test("another body, engine or trim stays waiting", () => {
  assertMatch(catalogVersionConflict(demio, { proposed_body_type: "Sedan" }, null) ?? "", /body type/);
  assertMatch(catalogVersionConflict(demio, {}, { ccRating: 1496 }) ?? "", /engine size/);
  assertMatch(catalogVersionConflict(demio, { proposed_trim_series: "15MB" }, null) ?? "", /trim/);
  assertMatch(catalogVersionConflict(demio, {}, { vehicle_catalog_engine_code_hint: "S5-DPTS" }) ?? "", /engine code/);
  assertMatch(catalogVersionConflict(demio, {}, { vehicle_catalog_drivetrain_hint: "4WD" }) ?? "", /drivetrain/);
});

Deno.test("small engine-size differences and spelling are the same version", () => {
  assertEquals(catalogVersionConflict(demio, {}, { ccRating: 1300, vehicle_catalog_chassis_hint: "DJ3-FS" }), null);
});

Deno.test("CVT and Automatic are the same gearbox family; manual is not", () => {
  const auto = { ...demio, transmission: "Automatic" };
  assertEquals(catalogVersionConflict(auto, {}, { vehicle_catalog_transmission_hint: "CVT" }), null);
  assertMatch(catalogVersionConflict(auto, {}, { vehicle_catalog_transmission_hint: "Manual" }) ?? "", /transmission/);
});

Deno.test("a year outside the version's production years stays waiting", () => {
  assertMatch(catalogVersionConflict(demio, { proposed_year: 2021 }, null) ?? "", /year/);
  assertEquals(catalogVersionConflict(demio, { proposed_year: 2019 }, null), null);
});
