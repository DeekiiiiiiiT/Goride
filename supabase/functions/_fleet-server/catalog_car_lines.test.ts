import { assertEquals } from "jsr:@std/assert@1";
import { toCarLines } from "./catalog_routes.ts";

Deno.test("car lines: ongoing model has no end year, frames sorted, counts kept", () => {
  const out = toCarLines([
    { make: " Toyota ", model: "Roomy", year_from: 2016, year_to: 2020, ongoing: true, versions: 6, frames: ["M910A", "M900A"], has_parts: true },
    { make: "Honda", model: "Fit", year_from: 2013, year_to: 2014, ongoing: false, versions: 2, frames: null, has_parts: false },
  ]);
  assertEquals(out.cars, [
    { make: "Toyota", model: "Roomy", yearFrom: 2016, yearTo: null, versions: 6, frames: ["M900A", "M910A"], hasParts: true },
    { make: "Honda", model: "Fit", yearFrom: 2013, yearTo: 2014, versions: 2, frames: [], hasParts: false },
  ]);
  assertEquals(out.makes, ["Honda", "Toyota"]);
  assertEquals(out.models, ["Fit", "Roomy"]);
  assertEquals(out.years, [2016, 2014, 2013]);
});

Deno.test("car lines: blank maker or model is dropped; no years is fine", () => {
  const out = toCarLines([
    { make: "", model: "X", versions: 1 },
    { make: "Nissan", model: "  ", versions: 1 },
    { make: "Nissan", model: "Note", year_from: null, year_to: null, ongoing: false, versions: 1, frames: [], has_parts: null },
  ]);
  assertEquals(out.cars.length, 1);
  assertEquals(out.cars[0], { make: "Nissan", model: "Note", yearFrom: null, yearTo: null, versions: 1, frames: [], hasParts: false });
  assertEquals(out.years, []);
});
