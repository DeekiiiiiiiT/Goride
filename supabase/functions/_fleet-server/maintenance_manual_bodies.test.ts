/**
 * The bodies a book's tables print (BU-ENG-39/40) — the same gate the approve path uses, read from the catalogue.
 *
 * Run: deno test --no-check supabase/functions/_fleet-server/maintenance_manual_bodies.test.ts
 */
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  bodyTypesOfBook,
  carsByName,
  carsOfBook,
  carSummary,
  resolvedBodyOf,
  sectionKey,
  specOfCarRow,
} from "./maintenance_manual_bodies.ts";

const car = (
  id: string,
  model: string,
  body: string | null,
  over: Record<string, unknown> = {},
): Record<string, unknown> => ({
  id,
  platform_id: "fam",
  make: "Toyota",
  model,
  body_type: body,
  engine_code: "3SZ-VE",
  engine_type: null,
  drivetrain: body === "Truck" ? "2WD" : "2WD",
  transmission: null,
  catalog_trim: null,
  full_model_code: null,
  market: "JP",
  fuel_type: "Petrol",
  fuel_category: "Gas",
  production_start_year: 2008,
  production_start_month: null,
  production_end_year: 2020,
  production_end_month: 5,
  ...over,
});

// Live after the BU-ENG-39 paste: S402M / S412M vans and S402U / S412U trucks, both badges.
const cars = [
  car("lv", "Liteace", "Van"),
  car("tv", "Townace", "Van"),
  car("lt", "Liteace", "Truck"),
  car("tt", "Townace", "Truck"),
];

const book = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: "book",
  make: "Toyota",
  model: "Liteace",
  models: ["Liteace", "Townace"],
  engine_codes: ["3SZ-VE"],
  market: "JP",
  year_from: 2008,
  month_from: null,
  year_to: null,
  month_to: null,
  ...over,
});

Deno.test("BU-ENG-39: a two-badge book covers the van AND the truck of both badges", () => {
  assertEquals(bodyTypesOfBook(book(), carsByName(cars)), ["Truck", "Van"]);
});

Deno.test("BU-ENG-39: a one-badge book covers only its own badge, never its twin", () => {
  assertEquals(bodyTypesOfBook(book({ model: "Liteace", models: null }), carsByName(cars)), ["Truck", "Van"]);
  const townaceOnly = [car("tv", "Townace", "Van"), car("lv", "Liteace", "Van")];
  assertEquals(bodyTypesOfBook(book({ model: "Townace", models: null }), carsByName(townaceOnly)), ["Van"]);
  assertEquals(carsOfBook(book({ model: "Townace", models: null }), carsByName(townaceOnly)).map((c) => c.id), ["tv"]);
});

Deno.test("BU-ENG-39: the book's own engine and dates narrow the bodies, never the other way", () => {
  assertEquals(bodyTypesOfBook(book({ engine_codes: ["2NR-VE"] }), carsByName(cars)), []);
  // A car built before the book's own run is another book's car. (A run that matches no car at all keeps them all —
  // versionsInYears' own rule, so a wrong date can never empty a book.)
  const older = [car("lv", "Liteace", "Van"), car("old", "Liteace", "Truck", { production_start_year: 1995, production_end_year: 1998 })];
  assertEquals(bodyTypesOfBook(book({ year_from: 2008 }), carsByName(older)), ["Van"]);
  assertEquals(bodyTypesOfBook(book({ year_from: 2021 }), carsByName(cars)), ["Truck", "Van"]);
});

Deno.test("BU-ENG-39: the cars of both badges are the book's scope, van and truck together", () => {
  assertEquals(carsOfBook(book(), carsByName(cars)).map((c) => String(c.id)).sort(), ["lt", "lv", "tt", "tv"]);
  assertEquals(carsOfBook(book(), carsByName(cars)).map((c) => String(c.body_type)).sort(), ["Truck", "Truck", "Van", "Van"]);
});

Deno.test("BU-ENG-40: a car with no body joins the one body its model prints, else keeps none", () => {
  const minivans = [
    { make: "Toyota", model: "Noah", body_type: "Minivan" },
    { make: "Toyota", model: "Noah", body_type: "Minivan" },
    { make: "Toyota", model: "Noah", body_type: null },
  ];
  assertEquals(resolvedBodyOf("Toyota", "Noah", null, carsByName(minivans)), "Minivan");
  const mixed = [
    { make: "Toyota", model: "Succeed", body_type: "Van" },
    { make: "Toyota", model: "Succeed", body_type: "Station Wagon" },
    { make: "Toyota", model: "Succeed", body_type: null },
  ];
  assertEquals(resolvedBodyOf("Toyota", "Succeed", null, carsByName(mixed)), null);
  assertEquals(resolvedBodyOf("Toyota", "Succeed", "Van", carsByName(mixed)), "Van");
});

Deno.test("BU-ENG-40: the section key is the client's, and a car carries its body", () => {
  assertEquals(sectionKey("Toyota", "Liteace", "Van"), "toyota|liteace|van");
  assertEquals(sectionKey("Toyota", "Succeed", null), "toyota|succeed");
  const spec = specOfCarRow(car("lt", "Liteace", "Truck"));
  assertEquals(spec.bodyType, "Truck");
  assertEquals(spec.engineCode, "3SZ-VE");
  assertEquals(carSummary(car("lt", "Liteace", "Truck")).body_type, "Truck");
});

Deno.test("the cars of a book come in the catalogue's own order, each once, however the names are written", () => {
  const cars = [
    { id: "1", make: "TOYOTA", model: "Townace ", body_type: "Van" },
    { id: "2", make: "Honda", model: "Liteace", body_type: "Van" },
    { id: "3", make: "Toyota", model: "liteace", body_type: "Truck" },
    { id: "4", make: "Toyota", model: "Townace", body_type: null },
  ];
  const own = carsOfBook({ make: " Toyota", model: "Liteace", models: ["Liteace", "LITEACE", "Townace"] }, carsByName(cars));
  assertEquals(own.map((c) => c.id), ["1", "3", "4"]);
});
