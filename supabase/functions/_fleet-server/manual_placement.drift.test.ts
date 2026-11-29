/**
 * Fail when the edge copy of the placement rule drifts from @roam/vehicle-catalog-core (manualPlacement.ts).
 * Fix: node scripts/sync-manual-placement.mjs
 */
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { dirname, fromFileUrl, join } from "https://deno.land/std@0.224.0/path/mod.ts";

Deno.test("manual_placement.ts is the package file, byte for byte, below its first line", async () => {
  const here = dirname(fromFileUrl(import.meta.url));
  const core = (await Deno.readTextFile(join(here, "../../../packages/vehicle-catalog-core/src/manualPlacement.ts"))).replace(/\r\n/g, "\n");
  const mirror = (await Deno.readTextFile(join(here, "manual_placement.ts"))).replace(/\r\n/g, "\n");
  assertEquals(mirror.slice(mirror.indexOf("\n") + 1), core);
});
