import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { carRequestOf, frameOf, sameRequest } from "./fleet_car_facts.ts";

const PLATE = "PA1234";
const car = { id: PLATE, licensePlate: PLATE, make: "Toyota", model: "Roomy", year: "2020", vin: "M900A-0123456", bodyType: "Minivan", ccRating: "996 cc", vehicle_catalog_trim_hint: "G", vehicle_catalog_fuel_type_hint: "Petrol", vehicle_catalog_transmission_hint: "CVT", engineNumber: "1KR7654321", currentDriverName: "Somebody" };

Deno.test("the model part of a frame number, never the car's own number", () => {
  const cases: Array<[string, string, string]> = [
    ["Toyota", "M900A-0123456", "M900A"], ["Toyota", "M900A0123456", "M900A"], ["Toyota", "NZE1611234567", "NZE161"], ["Toyota", "DBA-M900A-GBME", "M900A"], ["Nissan", "E12123456", "E12"], ["Nissan", "E12-123456", "E12"],
    ["Mazda", "DJ3FS123456", "DJ3FS"], ["Honda", "GK31234567", "GK3"], ["Toyota", "ZRR80G", "ZRR80G"], ["Toyota", "0123456", ""], ["Toyota", "JTDBR32E430123456", ""], ["Toyota", "", ""], ["Toyota", "TOYOTA-0123456", ""],
  ];
  for (const [make, number, code] of cases) assertEquals([number, frameOf(make, number)], [number, code]);
});
Deno.test("only known details are sent, and nothing that says whose car it is", () => {
  const got = carRequestOf(car);
  assertEquals(got, { proposed_make: "Toyota", proposed_model: "Roomy", proposed_year: 2020, proposed_trim_series: "G", proposed_body_type: "Minivan", proposed_vehicle_class: "car", proposed_facts: { frame: "M900A", fuel: "Petrol", gearbox: "CVT", cc: 996 } });
  const all = JSON.stringify(got);
  for (const own of [PLATE, "0123456", "7654321", "Somebody"]) assertEquals(all.includes(own), false);
});
Deno.test("a missing year stays missing, and '<plate>-VIN' is not a chassis number", () => {
  const got = carRequestOf({ id: PLATE, licensePlate: PLATE, vin: `${PLATE}-VIN`, year: "" });
  assertEquals([got.proposed_make, got.proposed_year, got.proposed_facts], ["Unknown", null, {}]);
  assertEquals(carRequestOf({ id: PLATE, vin: PLATE }).proposed_facts, {});
});
Deno.test("a full VIN gives only its first eight, never compared with a frame code", () => {
  assertEquals(carRequestOf({ ...car, vin: "JTDBR32E430123456", vehicle_catalog_chassis_hint: "JTDBR32E43" }).proposed_facts.frame, undefined);
  assertEquals(carRequestOf({ ...car, vin: "JTDBR32E430123456" }).proposed_facts.vinStart, "JTDBR32E");
  assertEquals(carRequestOf({ ...car, vin: "JTDBR32E430123456", vehicle_catalog_chassis_hint: "NZE121" }).proposed_facts.frame, "NZE121");
});
Deno.test("a chassis code somebody chose beats the one cut from the number; the app's own guess doesn't", () => {
  assertEquals(carRequestOf({ ...car, vehicle_catalog_chassis_hint: "M910A" }).proposed_facts.frame, "M910A");
  assertEquals(carRequestOf({ ...car, make: "Nissan", vin: "E12123456", vehicle_catalog_chassis_hint: "E1" }).proposed_facts.frame, "E12");
});
Deno.test("the same car spelled another way is the same request; a new detail isn't", () => {
  const a = carRequestOf(car);
  assertEquals(sameRequest(a, carRequestOf({ ...car, make: "TOYOTA", bodyType: "MINIVAN" })), true);
  assertEquals(sameRequest({ ...a, proposed_facts: { cc: 996, gearbox: "CVT", fuel: "Petrol", frame: "M900A" } }, a), true);
  assertEquals(sameRequest(a, carRequestOf({ ...car, year: "2019" })), false);
  assertEquals(sameRequest(a, carRequestOf({ ...car, vehicle_catalog_drivetrain_hint: "4WD" })), false);
});
