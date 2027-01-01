/**
 * Fails when a Fleet server address isn't on the packages list (supabase/functions/_fleet-server/plan_addresses.ts).
 * A new address must be given its feature, or "always", before it can go live.
 *   node scripts/check-plan-addresses.mjs          check
 *   node scripts/check-plan-addresses.mjs --list   print every address with its feature
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { transformSync } from "esbuild";
import { fleetAddresses } from "./lib/fleetAddresses.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export async function loadPlanAddresses() {
  const ts = fs.readFileSync(path.join(root, "supabase/functions/_fleet-server/plan_addresses.ts"), "utf8");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "plan-"));
  const file = path.join(dir, "rules.mjs");
  fs.writeFileSync(file, transformSync(ts, { loader: "ts", format: "esm" }).code);
  try { return await import(pathToFileURL(file).href); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

const { planRuleFor, PLAN_RULES } = await loadPlanAddresses();
// The admin sign-in pages are made once for each product; all of them are Roam's own.
const all = fleetAddresses(root).map((a) => ({ ...a, address: a.address.replace(/^\/\$\{prefix\}/, "/fleet-admin") }));
const rows = all.map((a) => ({ ...a, rule: planRuleFor(a.address.replace(/\$\{\w+\}/g, "x")) }));
const missing = rows.filter((r) => !r.rule);
const unused = PLAN_RULES.filter((r) => !rows.some((x) => x.rule === r)).map((r) => r.at);

if (process.argv.includes("--list")) {
  for (const r of rows) console.log(`${r.method.padEnd(6)} ${r.address}  →  ${!r.rule ? "MISSING" : r.rule.needs === "always" ? "always" : r.rule.needs.join(r.rule.any ? " or " : " + ")}`);
}
if (missing.length) {
  console.error(`These server addresses have no feature in plan_addresses.ts:\n${missing.map((m) => `  ${m.method} ${m.address}  (${m.file})`).join("\n")}`);
  process.exit(1);
}
console.log(`Plan addresses: ${rows.length} checked, all on the list.${unused.length ? ` Lines nothing uses: ${unused.join(", ")}` : ""}`);
