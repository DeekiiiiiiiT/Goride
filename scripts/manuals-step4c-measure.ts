/**
 * Step 4c dry run (docs/manuals-self-running-audit.md, "Step 4c"). READ ONLY: every call is a select — it writes
 * nothing. It runs the SHIPPED placement rule (planDraftTicks: the one rule, then S4's one-value-per-car-and-key) over
 * every live draft of every book, so what is measured is exactly what `retickDrafts` will store when a book is placed
 * again after the Step 4c paste.
 *
 * It prints, for the 2,559 values that wait as "unsure" on 3 Dec 2026:
 *   1. how many now get cars, by group (A option words, B no key, C two values, D both gearboxes, E book variant,
 *      F headless repeat, G book covers none, H hard to read, other);
 *   2. the condition each one carries (C4c-1), and every word that maps to nothing;
 *   3. other movement: keys the four new systems move.
 * And it writes, for the decide-step dry run, the new cars of those rows as SQL VALUES:
 *   deno run -A --no-check scripts/manuals-step4c-measure.ts [out.json]
 */
import { createClient } from "npm:@supabase/supabase-js@2";
import { placeBookOf, placeCarsOf, planDraftTicks, type DraftTickInput } from "../supabase/functions/_fleet-server/maintenance_manual_car_match.ts";
import { placingRemark, specKeyFor } from "../supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts";
import { conditionCode, conditionIsOption, conditionMisfitName, conditionOf, specConditionName } from "../packages/vehicle-catalog-core/src/specCondition.ts";

const envText = await Deno.readTextFile(new URL("../.env.local", import.meta.url));
const env: Record<string, string> = {};
for (const line of envText.split(/\r?\n/)) {
  if (!line || line.startsWith("#") || !line.includes("=")) continue;
  const i = line.indexOf("=");
  env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^"(.*)"$/, "$1");
}
const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

type Row = {
  id: string;
  manual_id: string;
  kind: string;
  key: string;
  value: Record<string, unknown>;
  applies_to: string | null;
  draft_note: string | null;
  version_ids: string[] | null;
  confidence: string | null;
};

async function page<T>(table: string, columns: string, filter?: (q: any) => any): Promise<T[]> {
  const out: T[] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    let q = supabase.from(table).select(columns);
    if (filter) q = filter(q);
    const { data, error } = await q.range(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

const rows = await page<Row>("maintenance_manual_spec_row", "id, manual_id, kind, key, value, applies_to, draft_note, version_ids, confidence", (q) => q.eq("status", "draft"));
const manualIds = [...new Set(rows.map((r) => r.manual_id))];
const manuals: Array<Record<string, unknown>> = [];
for (let i = 0; i < manualIds.length; i += 200) {
  manuals.push(...(await page<Record<string, unknown>>(
    "maintenance_manual",
    "id, title, make, model, models, market, engine_codes, powertrain, model_codes, platform_id, extra_platform_ids, year_from, year_to, month_from, month_to",
    (q) => q.in("id", manualIds.slice(i, i + 200)),
  )));
}
const manualById = new Map(manuals.map((m) => [String(m.id), m]));
const byManual = new Map<string, Row[]>();
for (const r of rows) {
  const list = byManual.get(r.manual_id) ?? [];
  list.push(r);
  byManual.set(r.manual_id, list);
}
console.log(`draft rows: ${rows.length} in ${byManual.size} books`);

/** The audit's groups, read from the note the waiting value carries today. */
function groupOf(note: string | null): string {
  const n = String(note ?? "");
  if (/hard to read/.test(n)) return "H hard to read";
  if (/covers none of these cars/.test(n)) return "G book covers none";
  if (/prints this figure again under another heading/.test(n)) return "F headless repeat";
  if (/both gearboxes/.test(n)) return "D car has both gearboxes";
  if (/have no .* version/.test(n)) return "E book variant the catalogue lacks";
  if (/as well, so no car is ticked for either value/.test(n)) return "C two values from one book";
  if (/no clutch-fluid key|no power-steering-fluid key|differential key is the rear|total \(dry\) capacity|no key for/.test(n)) return "B no key for this system";
  if (/The page says "/.test(n)) return "A option or condition words";
  return "other";
}

const unsure = rows.filter((r) => r.confidence === "uncertain");
const stats = new Map<string, { n: number; cars: number; likely: number }>();
const lost: string[] = [];
const conditions = new Map<string, number>();
const unknownWords = new Map<string, number>();
const keyMoves = new Map<string, number>();
const sim: Array<[string, string]> = [];
const groups: Array<[string, string]> = [];
let bookErrors = 0;

for (const [manualId, drafts] of byManual) {
  const manual = manualById.get(manualId);
  if (!manual) continue;
  let versions;
  try {
    versions = await placeCarsOf(supabase, manual);
  } catch (e) {
    bookErrors += 1;
    continue;
  }
  const ticks = planDraftTicks({ drafts: drafts as unknown as DraftTickInput[], versions, book: placeBookOf(manual) });
  for (const d of drafts) {
    const effective = specKeyFor(d.kind, d.key, d.applies_to).key;
    if (effective !== d.key) keyMoves.set(`${d.key} -> ${effective}`, (keyMoves.get(`${d.key} -> ${effective}`) ?? 0) + 1);
    if (d.confidence !== "uncertain") continue;
    const t = ticks.find((x) => x.id === d.id)!;
    const grp = groupOf(d.draft_note);
    const s = stats.get(grp) ?? { n: 0, cars: 0, likely: 0 };
    s.n += 1;
    const got = t.version_ids.length > 0;
    if (got) s.cars += 1;
    if (t.confidence === "likely") s.likely += 1;
    stats.set(grp, s);
    if (!got) {
      if (lost.length < 15) lost.push(`${d.kind}/${effective} "${String(d.applies_to ?? "(no remark)").slice(0, 60)}" :: ${String(t.draft_note ?? "").slice(0, 90)}`);
      continue;
    }
    groups.push([d.id, grp]);
    for (const car of t.version_ids) sim.push([d.id, car]);
    const remark = placingRemark(d.kind, d.key, d.applies_to, d.value);
    const note = conditionOf(d.kind, d.key, remark);
    if (note) {
      const label = note.startsWith("?") ? `unknown: ${conditionMisfitName(note)}` : `${conditionIsOption(note) ? "with" : "base"} ${specConditionName(conditionCode(note))}`;
      conditions.set(label, (conditions.get(label) ?? 0) + 1);
      if (note.startsWith("?")) unknownWords.set(String(remark ?? "").slice(0, 70), (unknownWords.get(String(remark ?? "").slice(0, 70)) ?? 0) + 1);
    } else conditions.set("(no condition)", (conditions.get("(no condition)") ?? 0) + 1);
  }
}

console.log("");
console.log("=== 1. the 2,559 'unsure' values: cars now, by group ===");
let tot = 0, got = 0, likely = 0;
for (const [g, s] of [...stats.entries()].sort((a, b) => b[1].n - a[1].n)) {
  tot += s.n; got += s.cars; likely += s.likely;
  console.log(`  ${g.padEnd(34)} ${String(s.n).padStart(5)} values, ${String(s.cars).padStart(5)} get cars, ${String(s.likely).padStart(5)} "sure"`);
}
console.log(`  ${"TOTAL".padEnd(34)} ${String(tot).padStart(5)} values, ${String(got).padStart(5)} get cars, ${String(likely).padStart(5)} "sure"`);

console.log("");
console.log("=== 2. the condition each placed value carries (C4c-1) ===");
for (const [c, n] of [...conditions.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(5)}  ${c}`);

console.log("");
console.log("=== 3. words Roam knows but the figure cannot carry (they keep waiting) ===");
for (const [w, n] of [...unknownWords.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20)) console.log(`  ${String(n).padStart(4)}  ${w}`);

console.log("");
console.log("=== 4. keys the four new systems move (C4c-4) ===");
for (const [k, n] of [...keyMoves.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(5)}  ${k}`);

console.log("");
console.log(`=== 5. still waiting, examples (${lost.length ? "first 15" : "none"}) ===`);
for (const l of lost) console.log(`  ${l}`);
console.log(`books that could not be read: ${bookErrors}`);

const out = Deno.args[0];
if (out) {
  await Deno.writeTextFile(out, JSON.stringify({ sim, groups }, null, 0));
  console.log(`\nwrote ${out}: ${sim.length} (row, car) pairs, ${groups.length} rows`);
}
