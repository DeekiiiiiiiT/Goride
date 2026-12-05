/**
 * Fail when the edge copies drift from @roam/vehicle-catalog-core (manualPlacement.ts and specCondition.ts).
 * Fix: node scripts/sync-manual-placement.mjs
 */
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { dirname, fromFileUrl, join } from "https://deno.land/std@0.224.0/path/mod.ts";

const here = dirname(fromFileUrl(import.meta.url));
const core = join(here, "../../../packages/vehicle-catalog-core/src");

async function mirrorIsThePackageFile(pkg: string, edge: string) {
  const a = (await Deno.readTextFile(join(core, pkg))).replace(/\r\n/g, "\n");
  const b = (await Deno.readTextFile(join(here, edge))).replace(/\r\n/g, "\n");
  assertEquals(b.slice(b.indexOf("\n") + 1), a, `${edge} must be ${pkg} below its first line (run node scripts/sync-manual-placement.mjs)`);
}

Deno.test("manual_placement.ts is the package file, byte for byte, below its first line", async () => {
  await mirrorIsThePackageFile("manualPlacement.ts", "manual_placement.ts");
});

Deno.test("spec_condition.ts is the package file, byte for byte, below its first line", async () => {
  await mirrorIsThePackageFile("specCondition.ts", "spec_condition.ts");
});
