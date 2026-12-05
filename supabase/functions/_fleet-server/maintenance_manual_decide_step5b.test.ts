/**
 * Step 5b item 1 (docs/manuals-self-running-audit.md §5): the fuel an engine family already proves.
 *
 * The rule is one function the database runs too (public.mm_car_engine_type_from_family +
 * public.mm_fill_engine_types_from_families): one family must match the car's engine code EXACTLY, dashes and case
 * ignored, and that family must print a fuel. The engine code alone never says diesel.
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { compactEngineCode, engineTypeFromFamily, fillEngineTypesFromFamilies } from "./maintenance_manual_decide.ts";

Deno.test("5b-1: an engine code is compared with dashes and case ignored (the database's own rule)", () => {
  assertEquals(compactEngineCode("1NZ-FE"), "1nzfe");
  assertEquals(compactEngineCode(" 1nz fe "), "1nzfe");
  assertEquals(compactEngineCode(null), "");
});

Deno.test("5b-1: the fuel comes from the ONE family the car's engine code names", () => {
  const families = [
    { code: "1KD-FTV", fuelType: "Diesel" },
    { code: "1GD-FTV", fuelType: "Diesel" },
    { code: "1NZ-FE", fuelType: "Petrol" },
    { code: "2ZR-FXE", fuelType: "Hybrid(petrol)" },
  ];
  assertEquals(engineTypeFromFamily("1KD-FTV", families), "Diesel");
  // The dash and the case are not part of the code.
  assertEquals(engineTypeFromFamily("1kdf-tv", families), "Diesel");
  assertEquals(engineTypeFromFamily("1KD FTV", families), "Diesel");
  assertEquals(engineTypeFromFamily("3SZ-VE", families), null);
  assertEquals(engineTypeFromFamily(null, families), null);
  assertEquals(engineTypeFromFamily("", families), null);
});

Deno.test("5b-1: a code two families share, or a family with no fuel, proves nothing", () => {
  const shared = [
    { code: "1KD-FTV", fuelType: "Diesel" },
    { code: "1KDFTV", fuelType: "Petrol" },
  ];
  assertEquals(engineTypeFromFamily("1KD-FTV", shared), null);
  const noFuel = [{ code: "1KD-FTV", fuelType: "" }, { code: "1GD-FTV", fuelType: null }];
  assertEquals(engineTypeFromFamily("1KD-FTV", noFuel), null);
  assertEquals(engineTypeFromFamily("1GD-FTV", noFuel), null);
});

Deno.test("5b-1: the library pass asks the database's one writer", async () => {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const supabase = {
    rpc(name: string, args: Record<string, unknown>) {
      calls.push({ name, args });
      return Promise.resolve({ data: 7, error: null });
    },
  } as unknown as SupabaseClient;
  const n = await fillEngineTypesFromFamilies(supabase, null);
  assertEquals(n, 7);
  assertEquals(calls.length, 1);
  assertEquals(calls[0].name, "mm_fill_engine_types_from_families");
  assertEquals(calls[0].args, { p_actor: null });
  // A database error is a thrown error, so the decide pass can keep going and try again next minute.
  const broken = {
    rpc() {
      return Promise.resolve({ data: null, error: { message: "boom" } });
    },
  } as unknown as SupabaseClient;
  let failed = false;
  try {
    await fillEngineTypesFromFamilies(broken, null);
  } catch {
    failed = true;
  }
  assert(failed, "a failed pass must surface, so the caller can log it and carry on");
});
