// Copies the one placement rule into the edge (the edge cannot import packages/).
// Run after any change to packages/vehicle-catalog-core/src/manualPlacement.ts:
//   node scripts/sync-manual-placement.mjs
import { readFileSync, writeFileSync } from "node:fs";
const src = readFileSync("packages/vehicle-catalog-core/src/manualPlacement.ts", "utf8");
const header = "// MIRROR of packages/vehicle-catalog-core/src/manualPlacement.ts. Do not edit here: edit the package, then run node scripts/sync-manual-placement.mjs\n";
writeFileSync("supabase/functions/_fleet-server/manual_placement.ts", header + src);
console.log("manual_placement.ts synced");
