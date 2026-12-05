/**
 * The upload form's engine list is the book's own cars (29 Nov): the Japanese 2022 C-HR book matched the MAXH10 and
 * NGX10 families, built Aug 2022 – Sep 2023. It was offered all 4 C-HR engines, the 2016 3ZR-FAE included.
 *
 * Bulk upload (Part A): every offered engine also carries its size and fuel, so a row can say "1.8 hybrid" and the
 * client can match a size the book prints against `litres`, not against the free-text type.
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { bookEngines, type EngineCar } from "./maintenance_manual_engines.ts";
import { modelEngines } from "./maintenance_manual_routes.ts";

const car = (
  platformId: string,
  engineCode: string,
  engineType: string | null,
  market: string,
  from: [number, number | null],
  to: [number, number | null] | null,
  litres: number | null = null,
  fuel: string | null = null,
): EngineCar => ({
  platformId,
  engineCode,
  engineType,
  market,
  yearFrom: from[0],
  monthFrom: from[1],
  yearTo: to ? to[0] : null,
  monthTo: to ? to[1] : null,
  engineDisplacementL: litres,
  fuelType: fuel,
});

// The catalogue's C-HR rows on 29 Nov, with the size and fuel it now also carries.
const cars = [
  car("zyx10", "2ZR-FXE", "Hybrid", "JP", [2016, 11], [2019, 9], 1.8, "Hybrid(petrol)"),
  car("zyx11", "2ZR-FXE", "Hybrid", "JP", [2019, 10], [2023, 9], 1.8, "Hybrid(petrol)"),
  car("zyx20", "2ZR-FXE", "Hybrid", "JP", [2023, 10], null, 1.8, "Hybrid(petrol)"),
  car("zgx10", "3ZR-FAE", null, "JP", [2016, 11], [2022, 12], 2, "Petrol"),
  car("ngx10", "8NR-FTS", "Turbo", "EU", [2016, null], [2023, null], 1.2, "Petrol"),
  car("ngx50", "8NR-FTS", "Turbo", "JP", [2016, 11], [2019, 9], 1.2, "Petrol"),
  car("ngx10", "8NR-FTS", "Turbo", "JP", [2016, 11], [2019, 9], 1.2, "Petrol"),
  car("ngx10", "8NR-FTS", "Turbo", "JP", [2019, 10], [2023, 9], 1.2, "Petrol"),
  car("maxh10", "M20A-FXS", "Hybrid (2.0L)", "JP", [2019, 10], [2023, 9], 2, "Hybrid(petrol)"),
];

const scope = { platformIds: ["maxh10", "ngx10"], market: "JP", yearFrom: 2022, monthFrom: 8, yearTo: 2023, monthTo: 9 };

Deno.test("only the engines of the book's matched cars, in its dates and country", () => {
  assertEquals(bookEngines(cars, scope), [
    { code: "8NR-FTS", type: "Turbo", cars: 1, litres: 1.2, fuel: "Petrol", models: [] },
    { code: "M20A-FXS", type: "Hybrid (2.0L)", cars: 1, litres: 2, fuel: "Hybrid(petrol)", models: [] },
  ]);
});

Deno.test("a step that would leave no car is skipped, never an empty list", () => {
  assertEquals(bookEngines(cars, { ...scope, market: "US" }).map((e) => e.code), ["8NR-FTS", "M20A-FXS"]);
  assertEquals(bookEngines(cars, { ...scope, platformIds: ["nope"], yearFrom: null }).map((e) => e.code), ["2ZR-FXE", "3ZR-FAE", "8NR-FTS", "M20A-FXS"]);
});

Deno.test("R8-05c: a matched family whose only car has no engine code offers nothing, never the model's other engines", () => {
  const fits = [
    car("ge", "L13A", "Petrol", "JP", [2007, 10], [2013, 8], 1.3, "Petrol"),
    car("gk", "L13B", "Petrol", "JP", [2013, 9], [2020, 1], 1.3, "Petrol"),
    car("gk", "L15B", "Petrol", "JP", [2013, 9], [2020, 1], 1.5, "Petrol"),
    car("gr", "LEB-H5", "Hybrid", "JP", [2020, 2], null, 1.5, "Hybrid(petrol)"),
    { ...car("added", "", "Petrol", "", [0, null], null, 1.5, "Petrol"), engineCode: null, market: null, yearFrom: null },
  ];
  assertEquals(bookEngines(fits, { platformIds: ["added"], market: "JP", yearFrom: 2016, monthFrom: null, yearTo: null, monthTo: null }), []);
  // A family with no car at all still falls back to the model's cars, as before.
  assertEquals(bookEngines(fits, { platformIds: ["nope"], market: "JP", yearFrom: 2008, monthFrom: null, yearTo: 2008, monthTo: null }).map((e) => e.code), ["L13A"]);
});

Deno.test("every offered engine carries the car's size and fuel", () => {
  const jp = bookEngines(cars, scope);
  assertEquals(jp.map((e) => [e.code, e.litres, e.fuel]), [
    ["8NR-FTS", 1.2, "Petrol"],
    ["M20A-FXS", 2, "Hybrid(petrol)"],
  ]);
  const hybrid = bookEngines(cars.filter((c) => c.engineCode === "2ZR-FXE"), { ...scope, platformIds: ["zyx10"], yearFrom: 2018, yearTo: 2018 });
  assertEquals(hybrid, [{ code: "2ZR-FXE", type: "Hybrid", cars: 1, litres: 1.8, fuel: "Hybrid(petrol)", models: [] }]);
});

Deno.test("a car with no displacement still offers its engine, with litres null", () => {
  const thin = [car("p1", "NODSP-01", "Petrol", "JP", [2020, 1], [2021, 1], null, "Petrol")];
  assertEquals(
    bookEngines(thin, { platformIds: ["p1"], market: "JP", yearFrom: null, yearTo: null, monthFrom: null, monthTo: null }),
    [{ code: "NODSP-01", type: "Petrol", cars: 1, litres: null, fuel: "Petrol", models: [] }],
  );
});

/** The two reads modelEngines makes: the family's child platforms, then the catalogue rows (paged). */
function fakeCatalogDb(rows: Array<Record<string, unknown>>) {
  const selects: string[] = [];
  const client = {
    from(table: string) {
      if (table === "vehicle_platform") {
        return {
          select: () => ({
            in: () => Promise.resolve({ data: [], error: null }),
          }),
        };
      }
      return {
        select(columns: string) {
          selects.push(columns);
          return {
            ilike: () => ({
              ilike: () => ({
                order: () => ({
                  range: (from: number) => Promise.resolve({ data: from === 0 ? rows : [], error: null }),
                }),
              }),
            }),
          };
        },
      };
    },
  };
  return { client: client as unknown as SupabaseClient, selects };
}

Deno.test("the identify answer's engines read engine_displacement_l and fuel_type from the car", async () => {
  const { client, selects } = fakeCatalogDb([
    { make: "Toyota", model: "C-HR", platform_id: "zyx11", chassis_code: "ZYX11", engine_code: "2ZR-FXE", engine_type: "Hybrid", market: "JP", production_start_year: 2019, production_end_year: 2023, production_start_month: 10, production_end_month: 9, engine_displacement_l: 1.8, fuel_type: "Hybrid(petrol)" },
    { make: "Toyota", model: "C-HR", platform_id: "ngx10", chassis_code: "NGX10", engine_code: "8NR-FTS", engine_type: "Turbo", market: "JP", production_start_year: 2019, production_end_year: 2023, production_start_month: 10, production_end_month: 9, engine_displacement_l: 1.2, fuel_type: "Petrol" },
  ]);

  const engines = await modelEngines(
    client,
    [{ platform_id: "zyx11", make: "Toyota", model: "C-HR" }, { platform_id: "ngx10", make: "Toyota", model: "C-HR" }],
    { market: "JP", year_from: 2019, year_to: 2023, month_from: 10, month_to: 9 },
  );

  assertEquals(engines, [
    { code: "2ZR-FXE", type: "Hybrid", cars: 1, litres: 1.8, fuel: "Hybrid(petrol)", models: ["ZYX11"] },
    { code: "8NR-FTS", type: "Turbo", cars: 1, litres: 1.2, fuel: "Petrol", models: ["NGX10"] },
  ]);
  assertEquals(selects.length, 1);
  for (const column of ["chassis_code", "engine_code", "engine_type", "engine_displacement_l", "fuel_type"]) {
    assert(selects[0].includes(column), `the catalogue read carries ${column}`);
  }
  assert(!selects[0].includes("*"), "no select * on this path");
});
