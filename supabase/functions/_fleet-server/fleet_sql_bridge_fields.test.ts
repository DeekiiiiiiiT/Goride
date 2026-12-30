import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import "./fake_database.testkit.ts";
import { plainFields } from "./fleet_sql_bridge.ts";

Deno.test("a select of single fields hands back those fields", () => {
  assertEquals(plainFields("value->id, value->name"), ["id", "name"]);
  assertEquals(plainFields("value->>driverId"), ["driverId"]);
});

Deno.test("any other select keeps its shape", () => {
  for (const s of ["value", "key", "key, value", "*", "key, value->id", "id:value->id"]) assertEquals(plainFields(s), null, s);
});
