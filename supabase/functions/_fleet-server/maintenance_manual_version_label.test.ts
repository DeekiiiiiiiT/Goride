import { assertEquals } from "jsr:@std/assert@1";
import { plainVersionLabel } from "./maintenance_manual_routes.ts";

Deno.test("a hybrid with a turbo grade name reads as a hybrid, not a turbo (C-HR G-T, 28 Nov)", () => {
  const base = { model: "C-HR", production_start_year: 2019, production_end_year: 2023, drivetrain: "2WD", engine_displacement_l: "2" };
  assertEquals(plainVersionLabel({ ...base, engine_type: "Hybrid (2.0L)", catalog_trim: "G-T" }), "C-HR · 2019–2023 · 2WD · 2.0 hybrid");
  assertEquals(plainVersionLabel({ ...base, engine_type: "Turbo", catalog_trim: "G-T", engine_displacement_l: "1.2" }), "C-HR · 2019–2023 · 2WD · 1.2 turbo");
  assertEquals(plainVersionLabel({ ...base, engine_type: null, catalog_trim: "G" }), "C-HR · 2019–2023 · 2WD · 2.0 petrol");
});
