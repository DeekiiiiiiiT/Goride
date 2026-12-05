// Copies the one placement rule into the edge (the edge cannot import packages/).
// Run after any change to packages/vehicle-catalog-core/src/manualPlacement.ts or specCondition.ts:
//   node scripts/sync-manual-placement.mjs
import { readFileSync, writeFileSync } from "node:fs";

function mirror(pkgFile, edgeFile, note) {
  const src = readFileSync(pkgFile, "utf8");
  const header = `// MIRROR of ${pkgFile}. Do not edit here: edit the package, then run node scripts/sync-manual-placement.mjs\n`;
  writeFileSync(edgeFile, header + src);
  console.log(`${edgeFile.split("/").pop()} synced${note ? ` (${note})` : ""}`);
}

mirror("packages/vehicle-catalog-core/src/manualPlacement.ts", "supabase/functions/_fleet-server/manual_placement.ts");
mirror("packages/vehicle-catalog-core/src/specCondition.ts", "supabase/functions/_fleet-server/spec_condition.ts");
