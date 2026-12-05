/**
 * S1-S5 measurement (docs/manuals-self-running-audit.md, step 1). READ ONLY: every call is a select — it writes nothing.
 *
 * It fetches today's live draft rows (project csfllzzastacofsvcdsc) and runs the SHIPPED placement plan
 * (planDraftTicks: the one placement rule, then S4's one-value-per-car-and-key) over every row, so what is measured is
 * exactly what the app will store when a book is placed again. It prints:
 *   1. (book, kind, key, car) groups that hold two different "likely" values — before (as stored) and after (new rule);
 *   2. how many "likely" values move to "waiting", by cause (S1 leftover word / S2 no key for that system / S4 two
 *      values for one car / S5 both gearboxes / other);
 *   3. the rows whose key the S2 split moves (the power control unit's coolant and friends), and the values that lose
 *      some cars but stay likely.
 *
 * Run from the repo root:  deno run -A --no-check scripts/manuals-s1-s5-measure.ts
 */
import { createClient } from "npm:@supabase/supabase-js@2";
import { placeBookOf, placeCarsOf, planDraftTicks, type DraftTickInput } from "../supabase/functions/_fleet-server/maintenance_manual_car_match.ts";
import { OPTION_WORDS, specKeyFor, specValueCore } from "../supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts";

const envText = await Deno.readTextFile(new URL("../.env.local", import.meta.url));
const env: Record<string, string> = {};
for (const line of envText.split(/\r?\n/)) {
  if (!line || line.startsWith("#") || !line.includes("=")) continue;
  const i = line.indexOf("=");
  env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^"(.*)"$/, "$1");
}
const url = env.SUPABASE_URL;
const key = env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error("No SUPABASE_URL / SUPABASE_SECRET_KEY in .env.local");
  Deno.exit(1);
}
const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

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
console.log(`draft rows: ${rows.length}`);

const manualIds = [...new Set(rows.map((r) => r.manual_id))];
const manuals = [] as Array<Record<string, unknown>>;
for (let i = 0; i < manualIds.length; i += 200) {
  const chunk = manualIds.slice(i, i + 200);
  manuals.push(...(await page<Record<string, unknown>>(
    "maintenance_manual",
    "id, title, make, model, models, market, engine_codes, powertrain, model_codes, platform_id, extra_platform_ids, year_from, year_to, month_from, month_to",
    (q) => q.in("id", chunk),
  )));
}
const manualById = new Map(manuals.map((m) => [String(m.id), m]));
const byManual = new Map<string, Row[]>();
for (const r of rows) {
  const list = byManual.get(r.manual_id) ?? [];
  list.push(r);
  byManual.set(r.manual_id, list);
}

/** "value" core of a stored row, exactly as the rule compares it. */
const rawValue = (r: { value: Record<string, unknown> }) => String(r.value?.value ?? "").trim();
const coreOf = (r: { kind: string; key: string; value: Record<string, unknown> }) => specValueCore(r.kind, r.key, r.value);

/** (book|kind|key|car) groups holding more than one distinct value. `cmp` picks how two values are compared. */
function clashes(groups: Array<{ manual: string; kind: string; key: string; car: string; value: string }>): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const g of groups) {
    const id = `${g.manual}\u0000${g.kind}\u0000${g.key}\u0000${g.car}`;
    const set = map.get(id) ?? new Set<string>();
    set.add(g.value);
    map.set(id, set);
  }
  for (const [id, set] of map) if (set.size < 2) map.delete(id);
  return map;
}

// ---- before: exactly what is stored today, the audit's way (raw value, stored key) and by core (S3) --------------
const oldRaw: Array<{ manual: string; kind: string; key: string; car: string; value: string }> = [];
const oldCore: Array<{ manual: string; kind: string; key: string; car: string; value: string }> = [];
for (const r of rows) {
  if (r.confidence !== "likely") continue;
  for (const car of r.version_ids ?? []) {
    if (rawValue(r)) oldRaw.push({ manual: r.manual_id, kind: r.kind, key: r.key, car, value: rawValue(r) });
    oldCore.push({ manual: r.manual_id, kind: r.kind, key: r.key, car, value: coreOf(r) });
  }
}

// ---- after: the shipped plan over every book ----------------------------------------------------------------------
type Cause = "S1b option word" | "S1 leftover word" | "S2 no key for that system" | "S4 two values for one car" | "S5 car records both gearboxes" | "other";
const causeCount = new Map<string, number>();
const causes: Cause[] = ["S1b option word", "S1 leftover word", "S2 no key for that system", "S4 two values for one car", "S5 car records both gearboxes", "other"];
for (const c of causes) causeCount.set(c, 0);
const causeSamples = new Map<string, string[]>();
const causeKind = new Map<string, number>();

/** S1b's own measure: a "sure" row whose remark names a car option must not exist. */
const namesOption = (r: { applies_to: string | null }) => OPTION_WORDS.test(String(r.applies_to ?? ""));
let storedOptionSure = 0;
let newOptionSure = 0;
const newOptionSureSamples: string[] = [];

const newRaw: Array<{ manual: string; kind: string; key: string; car: string; value: string }> = [];
const newCore: Array<{ manual: string; kind: string; key: string; car: string; value: string }> = [];
let becameWaiting = 0;
let lostSomeCars = 0;
let keyMoved = 0;
let confirmedRows = 0;
let bookErrors = 0;

for (const [manualId, drafts] of byManual) {
  const manual = manualById.get(manualId);
  if (!manual) continue;
  let versions;
  try {
    versions = await placeCarsOf(supabase, manual);
  } catch (e) {
    bookErrors += 1;
    console.log(`  ! book ${manualId} (${String(manual.title ?? "")}) could not be read: ${(e as Error).message}`);
    continue;
  }
  const ticks = planDraftTicks({ drafts: drafts as unknown as DraftTickInput[], versions, book: placeBookOf(manual) });
  for (const d of drafts) {
    const t = ticks.find((x) => x.id === d.id)!;
    if (d.confidence === "confirmed") {
      confirmedRows += 1;
      continue;
    }
    const effective = specKeyFor(d.kind, d.key, d.applies_to).key;
    if (effective !== d.key) keyMoved += 1;
    const oldLikely = d.confidence === "likely";
    const newLikely = t.confidence === "likely";
    if (oldLikely && namesOption(d)) storedOptionSure += 1;
    if (newLikely && namesOption(d)) {
      newOptionSure += 1;
      if (newOptionSureSamples.length < 5) newOptionSureSamples.push(`${d.kind}/${d.key} "${d.applies_to ?? ""}"`);
    }
    if (oldLikely && !newLikely) {
      becameWaiting += 1;
      const wait = specKeyFor(d.kind, d.key, d.applies_to).wait;
      const note = String(t.draft_note ?? "");
      let cause: Cause = "other";
      if (namesOption(d)) cause = "S1b option word";
      else if (wait) cause = "S2 no key for that system";
      else if (/both gearboxes/.test(note)) cause = "S5 car records both gearboxes";
      else if (/as well, so no car is ticked for either value/.test(note)) cause = "S4 two values for one car";
      else if (/cannot tell which cars that is/.test(note)) cause = "S1 leftover word";
      causeCount.set(cause, (causeCount.get(cause) ?? 0) + 1);
      const kindKey = `${cause}|${d.kind}`;
      causeKind.set(kindKey, (causeKind.get(kindKey) ?? 0) + 1);
      const samples = causeSamples.get(cause) ?? [];
      if (samples.length < 3) samples.push(`${d.kind}/${d.key} "${d.applies_to ?? "(no remark)"}"`);
      causeSamples.set(cause, samples);
    } else if (oldLikely && newLikely && (t.version_ids.length < (d.version_ids ?? []).length)) {
      lostSomeCars += 1;
    }
    if (!newLikely) continue;
    for (const car of t.version_ids) {
      if (rawValue({ value: d.value })) newRaw.push({ manual: manualId, kind: d.kind, key: effective, car, value: rawValue({ value: d.value }) });
      newCore.push({ manual: manualId, kind: d.kind, key: effective, car, value: specValueCore(d.kind, effective, d.value) });
    }
  }
}

const before = clashes(oldRaw).size;
const beforeCore = clashes(oldCore).size;
// The audit counts a "value" as the printed figure; tyres have no `value` (they carry a size) and a car legitimately
// has more than one size at one position, so the tyre rows are reported separately and never counted against the goal.
const nonTyre = (list: Array<{ kind: string }>) => list.filter((g) => g.kind !== "tyre");
const afterCoreNonTyre = clashes(nonTyre(newCore) as typeof newCore).size;
const afterCoreTyre = clashes(newCore.filter((g) => g.kind === "tyre")).size;
const afterRawNonTyre = clashes(nonTyre(newRaw) as typeof newRaw).size;
const afterCoreGroups = [...clashes(nonTyre(newCore) as typeof newCore).keys()];

console.log("");
console.log("=== 1. (book, kind, key, car) groups with two different LIKELY values ===");
console.log(`  stored today, the audit's comparison (value text, stored key) : ${before}`);
console.log(`  stored today, same but compared by core grade/fuel (S3)       : ${beforeCore}`);
console.log(`  NEW RULE, core comparison, every kind but tyre (target 0)      : ${afterCoreNonTyre}`);
console.log(`  NEW RULE, core comparison, tyre rows only (legit: sizes)       : ${afterCoreTyre}`);
console.log(`  NEW RULE, value-text comparison, every kind but tyre (S3 left) : ${afterRawNonTyre}`);
if (afterCoreGroups.length) {
  console.log("  remaining groups (first 10):");
  const sample = clashes(nonTyre(newCore) as typeof newCore);
  for (const g of afterCoreGroups.slice(0, 10)) {
    console.log(`    ${g.replaceAll("\u0000", " | ")}  ->  ${[...(sample.get(g) ?? [])].join(" / ")}`);
  }
}

console.log("");
console.log("=== 2. likely values that move to waiting (by cause) ===");
console.log(`  total moved: ${becameWaiting} of ${rows.length} draft rows`);
for (const c of causes) {
  console.log(`  ${c.padEnd(34)} ${causeCount.get(c)}`);
  const kinds = [...causeKind.entries()].filter(([k]) => k.startsWith(`${c}|`)).map(([k, n]) => `${k.split("|")[1]} ${n}`);
  if (kinds.length) console.log(`      by kind: ${kinds.join(", ")}`);
  for (const s of causeSamples.get(c) ?? []) console.log(`      e.g. ${s}`);
}

console.log("");
console.log("=== 3. other movement ===");
console.log(`  values that lose some cars but stay likely : ${lostSomeCars}`);
console.log(`  rows whose key the S2 split moves          : ${keyMoved}`);
console.log(`  owner-confirmed rows (not re-placed)       : ${confirmedRows}`);
console.log(`  books that could not be read               : ${bookErrors}`);

console.log("");
console.log("=== 4. S1b: sure rows whose remark names a car option (rear heater / rear wiper / cold / rear A/C / LSD) ===");
console.log(`  stored today (likely, option word)         : ${storedOptionSure}`);
console.log(`  NEW RULE (likely, option word) - target 0  : ${newOptionSure}`);
for (const s of newOptionSureSamples) console.log(`    still sure: ${s}`);
