/**
 * Step 4d dry run (docs/manuals-self-running-audit.md, "Step 4d"). READ ONLY: every call is a select — it writes
 * nothing. It runs the SHIPPED placement rule (planDraftTicks: the one rule, then S4's one-value-per-car-and-key) over
 * every live draft of every book, so what is measured is exactly what `retickDrafts` will store when a book is placed
 * again after the Step 4d paste.
 *
 * It prints, for the values that wait as "unsure" with no car on 3 Dec 2026, how many get cars now — per group of the
 * Step 4d table (A cannot tell the cars, C two values from one book, unknown condition, no such version, G covers none,
 * F headless repeat, H hard to read) — and what still waits, with causes. It also writes, for the decide-step dry run,
 * the new cars of those rows as SQL VALUES:
 *   deno run -A --no-check scripts/manuals-step4d-measure.ts [out.json]
 */
import { createClient } from "npm:@supabase/supabase-js@2";
import { placeBookOf, placeCarsOf, planDraftTicks, type DraftTickInput } from "../supabase/functions/_fleet-server/maintenance_manual_car_match.ts";
import { placingRemark, specKeyFor } from "../supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts";
import { conditionCode, conditionIsOption, conditionMisfitName, conditionOf, conditionParts, specConditionName } from "../packages/vehicle-catalog-core/src/specCondition.ts";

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

/** The Step 4d table's groups, read from the note the waiting value carries today. */
function groupOf(note: string | null): string {
  const n = String(note ?? "");
  if (/hard to read/.test(n)) return "H hard to read";
  if (/covers none of these cars/.test(n)) return "G covers none";
  if (/prints this figure again under another heading/.test(n)) return "F headless repeat";
  if (/does not know the condition/.test(n)) return "U unknown condition";
  if (/have no .* version/.test(n)) return "E no such version";
  if (/as well, so no car is ticked for either value/.test(n)) return "C two values from one book";
  if (/cannot tell which cars|no car is ticked|Choose the cars/.test(n)) return "A cannot tell the cars";
  return "other";
}

const unsure = rows.filter((r) => r.confidence === "uncertain" && (r.version_ids ?? []).length === 0);
const stats = new Map<string, { n: number; cars: number; likely: number }>();
const still = new Map<string, { n: number; example: string }>();
const conditions = new Map<string, number>();
const unknownWords = new Map<string, number>();
const multiWord: string[] = [];
const sim: Array<[string, string]> = [];
const groups: Array<[string, string]> = [];
let bookErrors = 0;

for (const [manualId, drafts] of byManual) {
  const manual = manualById.get(manualId);
  if (!manual) continue;
  let versions;
  try {
    versions = await placeCarsOf(supabase, manual);
  } catch {
    bookErrors += 1;
    continue;
  }
  const ticks = planDraftTicks({ drafts: drafts as unknown as DraftTickInput[], versions, book: placeBookOf(manual) });
  const byId = new Map(ticks.map((t) => [t.id, t]));
  for (const d of drafts) {
    if (d.confidence !== "uncertain" || (d.version_ids ?? []).length > 0) continue;
    const t = byId.get(d.id)!;
    const grp = groupOf(d.draft_note);
    const s = stats.get(grp) ?? { n: 0, cars: 0, likely: 0 };
    s.n += 1;
    const got = t.version_ids.length > 0;
    if (got) s.cars += 1;
    if (t.confidence === "likely") s.likely += 1;
    stats.set(grp, s);
    if (!got) {
      const effective = specKeyFor(d.kind, d.key, d.applies_to).key;
      const key = `${grp} :: ${effective}`;
      const cur = still.get(key) ?? { n: 0, example: "" };
      cur.n += 1;
      if (!cur.example) cur.example = `${String(d.applies_to ?? "(no remark)").slice(0, 50)} :: ${String(t.draft_note ?? "").slice(0, 70)}`;
      still.set(key, cur);
      continue;
    }
    groups.push([d.id, grp]);
    for (const car of t.version_ids) sim.push([d.id, car]);
    const remark = placingRemark(d.kind, d.key, d.applies_to, d.value);
    const note = conditionOf(d.kind, d.key, remark);
    if (note) {
      const label = note.startsWith("?")
        ? `unknown: ${conditionMisfitName(note)}`
        : `${conditionParts(note).map((p) => `${p.negated ? "not " : ""}${specConditionName(p.code)}`).join(" + ")} (${conditionIsOption(note) ? "option" : "base"})`;
      conditions.set(label, (conditions.get(label) ?? 0) + 1);
      if (note.startsWith("?")) unknownWords.set(String(remark ?? "").slice(0, 70), (unknownWords.get(String(remark ?? "").slice(0, 70)) ?? 0) + 1);
      if (conditionParts(note).length > 1 && multiWord.length < 40) multiWord.push(`${d.kind}/${specKeyFor(d.kind, d.key, d.applies_to).key} "${String(remark ?? "").slice(0, 60)}" -> ${note}`);
    } else conditions.set("(no condition)", (conditions.get("(no condition)") ?? 0) + 1);
    void conditionCode;
  }
}

console.log("");
console.log(`=== 1. the ${unsure.length} "unsure, no car" values: cars now, by Step 4d group ===`);
let tot = 0, got = 0, likely = 0;
for (const [g, s] of [...stats.entries()].sort((a, b) => b[1].n - a[1].n)) {
  tot += s.n; got += s.cars; likely += s.likely;
  console.log(`  ${g.padEnd(30)} ${String(s.n).padStart(5)} values, ${String(s.cars).padStart(5)} get cars, ${String(s.likely).padStart(5)} "sure"`);
}
console.log(`  ${"TOTAL".padEnd(30)} ${String(tot).padStart(5)} values, ${String(got).padStart(5)} get cars, ${String(likely).padStart(5)} "sure"`);

console.log("");
console.log("=== 2. what still waits, by group and resolved key ===");
for (const [k, s] of [...still.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 40)) {
  console.log(`  ${String(s.n).padStart(4)}  ${k.padEnd(46)} e.g. ${s.example}`);
}

console.log("");
console.log("=== 3. the condition each placed value carries ===");
for (const [c, n] of [...conditions.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log(`  ${String(n).padStart(5)}  ${c}`);

console.log("");
console.log("=== 4. words Roam knows but the figure cannot carry (they keep waiting) ===");
for (const [w, n] of [...unknownWords.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20)) console.log(`  ${String(n).padStart(4)}  ${w}`);

console.log("");
console.log(`=== 5. figures carrying two or more words (first ${multiWord.length}) ===`);
for (const m of multiWord) console.log(`  ${m}`);
console.log(`books that could not be read: ${bookErrors}`);

const out = Deno.args[0];
if (out) {
  await Deno.writeTextFile(out, JSON.stringify({ sim, groups }, null, 0));
  console.log(`\nwrote ${out}: ${sim.length} (row, car) pairs, ${groups.length} rows`);
}
