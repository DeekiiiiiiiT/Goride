import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { draftDiscardStatus } from "./geoGuards.ts";

Deno.test("U4 discarding a published border is a 400", () => {
  assertEquals(draftDiscardStatus("not_a_draft"), 400);
  assertEquals(draftDiscardStatus("version_not_found"), 400);
  assertEquals(draftDiscardStatus("database unavailable"), 500);
});
