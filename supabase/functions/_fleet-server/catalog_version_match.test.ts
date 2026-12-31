import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { cantBe, checksOf, onlyFit } from "./catalog_version_match.ts";
import type { CarFacts, CarRequest } from "./fleet_car_facts.ts";

const demio = {
  id: "demio", make: "Mazda", model: "Demio", trim_series: "13S", body_type: "Hatchback", generation: "Fourth generation", chassis_code: "DJ3FS", engine_code: "P3-VPS",
  engine_displacement_cc: 1298, fuel_type: "Petrol", transmission: "6AT", drivetrain: "FWD", production_start_year: 2014, production_end_year: 2019,
};
const car = (facts: CarFacts = {}, more: Partial<CarRequest> = {}): CarRequest => ({ proposed_make: "Mazda", proposed_model: "Demio", proposed_year: 2017, proposed_trim_series: null, proposed_body_type: null, proposed_vehicle_class: "car", proposed_facts: facts, ...more });
const wrong = (c: Record<string, unknown>, r: CarRequest) => checksOf(c, r).filter((k) => !k.ok).map((k) => k.what);

Deno.test("a car with the same details fits, and each one is said", () => {
  const all = checksOf(demio, car({ frame: "DJ3FS", engineCode: "P3VPS", cc: 1300, fuel: "Gasoline", gearbox: "Automatic", drive: "2WD" }, { proposed_trim_series: "13s", proposed_body_type: "hatchback" }));
  assertEquals([all.length, all.every((k) => k.ok)], [9, true]);
});
Deno.test("what isn't known is left out, on either side", () => {
  assertEquals(checksOf(demio, car({}, { proposed_year: null })), []);
  assertEquals(checksOf({ make: "Mazda" }, car({ frame: "DJ3FS", cc: 1298, fuel: "Petrol", gearbox: "CVT", drive: "4WD" })), []);
  // "Fourth generation" is a name, not a frame code to disagree with.
  assertEquals(checksOf({ generation: "Fourth generation" }, car({ frame: "DJ3FS" }, { proposed_year: null })), []);
});
Deno.test("another frame, engine, size or fuel can't be the same car", () => {
  for (const [facts, what] of [[{ frame: "DJ5FS" }, "frame"], [{ engineCode: "S5-DPTS" }, "engine"], [{ cc: 1496 }, "size"], [{ fuel: "Diesel" }, "fuel"], [{ fuel: "Hybrid" }, "fuel"]] as Array<[CarFacts, string]>) assertEquals(cantBe(demio, car(facts)), what);
});
Deno.test("trim, body, gearbox and drive are said, but wording alone doesn't refuse the car", () => {
  const r = car({ gearbox: "Manual", drive: "4WD" }, { proposed_trim_series: "15MB", proposed_body_type: "Sedan" });
  assertEquals([wrong(demio, r).sort(), cantBe(demio, r)], [["Body", "Drive", "Gearbox", "Trim"], ""]);
});
Deno.test("registered after the last year is a warning, made after the papers' year is a no", () => {
  assertEquals([wrong(demio, car({}, { proposed_year: 2020 })), cantBe(demio, car({}, { proposed_year: 2020 }))], [["Year"], ""]);
  assertEquals(cantBe(demio, car({}, { proposed_year: 2013 })), "year");
});
Deno.test("the catalogue's ways of writing things", () => {
  const ok = (c: Record<string, unknown>, f: CarFacts) => checksOf(c, car(f, { proposed_year: null }))[0]?.ok;
  assertEquals([ok({ transmission: "5MT" }, { gearbox: "Manual" }), ok({ transmission: "5MT" }, { gearbox: "CVT" }), ok({ transmission: "6MT/8AT" }, { gearbox: "Automatic" }), ok({ transmission: "AT / MT" }, { gearbox: "Manual" }), ok({ transmission: "6AMT" }, { gearbox: "Manual" })], [true, false, true, true, false]);
  assertEquals([ok({ drivetrain: "FF" }, { drive: "FWD" }), ok({ drivetrain: "2WD" }, { drive: "RWD" }), ok({ drivetrain: "AWD" }, { drive: "4WD" }), ok({ drivetrain: "FWD/AWD" }, { drive: "4WD" }), ok({ drivetrain: "FR" }, { drive: "FWD" })], [true, true, true, true, false]);
  assertEquals([ok({ fuel_type: "Hybrid(petrol)" }, { fuel: "Hybrid" }), ok({ fuel_type: "Petrol/Electric" }, { fuel: "Hybrid" }), ok({ fuel_type: "Petrol/Electric" }, { fuel: "Petrol" }), ok({ fuel_type: null, fuel: "petrol" }, { fuel: "Gas" })], [true, true, false, true]);
});
Deno.test("Toyota's frame number leaves out the last letter; a Daihatsu-built one doesn't", () => {
  const ok = (code: string, frame: string) => checksOf({ make: "Toyota", chassis_code: code }, car({ frame }, { proposed_year: null }))[0].ok;
  assertEquals([ok("ZRR80G", "ZRR80"), ok("ZRR80", "ZRR80G"), ok("M900A", "M900"), ok("M900A", "M910A")], [true, true, false, false]);
});
Deno.test("a car nobody looked at is answered only by the one version that fits it", () => {
  const roomy = { ...demio, id: "g", make: "Toyota", model: "Roomy", chassis_code: "M900A", trim_series: "G", engine_code: null }, twin = { ...roomy, id: "x", trim_series: "X" };
  const waiting = (facts: CarFacts, more: Partial<CarRequest> = {}) => car(facts, { proposed_make: "Toyota", proposed_model: "Roomy", ...more });
  assertEquals(onlyFit([roomy], waiting({ frame: "M900A" })), "g");
  assertEquals(onlyFit([roomy, twin], waiting({ frame: "M900A" })), null);
  assertEquals(onlyFit([roomy, twin], waiting({ frame: "M900A" }, { proposed_trim_series: "X" })), "x");
  assertEquals(onlyFit([roomy], waiting({})), null);
  assertEquals(onlyFit([roomy], waiting({ frame: "M900A" }, { proposed_year: null })), null);
  assertEquals(onlyFit([roomy], waiting({ frame: "M900A", drive: "4WD" })), null);
});
