/**
 * R2 (docs/part-type-learning-audit.md §3): turn the unknown, proved rows of one saved page into suggestions.
 *
 * One suggestion per catalogue group row. A fixing first, then an existing type, then a new type; the plain name is
 * the page's own words with the head noun last ("INLET, AIR CLEANER, NO.1" → "Air cleaner inlet"); the part group
 * comes from the plan's 13-row table, first match wins; the position scheme comes from the places the page printed.
 * At most 20 suggestions, and any row beyond that is only counted.
 *
 * Nothing here reads the database: the active part types, the part groups on file and the dismissed phrases are
 * passed in, so the rule is one pure function and the route stays the only place that talks to Postgres.
 */
import type { PartType, ProvenRow } from "./saved_page_proof.ts";
import {
  normalisePhrase,
  pagePhraseFromGroupLine,
  parseGroupPhrase,
  plainNameFromPhrase,
} from "./saved_page_phrases.ts";

export type SuggestionKind = "new" | "existing" | "fixings";
/** asked = the name only looks like a part Roam has, so its rows carry a question for the owner. */
export type SuggestionStatus = "open" | "added" | "dismissed" | "skipped" | "waiting" | "asked";

/** D2's shape. `name` is the existing type's name for kind "existing" (that is what the card offers to save under). */
export type Suggestion = {
  key: string;
  name: string;
  groupId: string | null;
  groupName: string;
  kind: SuggestionKind;
  existingTypeId: string | null;
  positionScheme: "none" | "axle" | "axle_left_right";
  pagePhrase: string;
  numbers: string[];
  rowCount: number;
  numberCount: number;
  status: SuggestionStatus;
  typeId: string | null;
  typeName: string | null;
  reason: string | null;
};

/** PT-05: hardware words. A name whose head noun is one of these is a fixing, never a part type of its own. */
export const FIXINGS_WORDS = new Set([
  "bolt",
  "nut",
  "screw",
  "stud",
  "washer",
  "pin",
  "rivet",
  "clip",
  "clamp",
  "band",
  "retainer",
  "grommet",
]);

/**
 * R2.5: the part-group table, in the plan's order. The first row with a word in the suggested name wins, so a real
 * group beats a generic word ("EXHAUST PIPE" is exhaust, not a belt & hose).
 */
export const SUGGEST_GROUPS: ReadonlyArray<{ name: string; words: ReadonlyArray<string> }> = [
  { name: "Filters", words: ["filter", "element"] },
  { name: "Brakes", words: ["pad", "rotor", "disc", "caliper", "drum", "shoe", "brake"] },
  {
    name: "Exhaust & emissions",
    words: ["muffler", "catalyst", "catalytic", "oxygen", "o2", "exhaust", "dpf", "egr", "nox", "resonator"],
  },
  {
    name: "Suspension & steering",
    words: [
      "spring", "shock", "absorber", "strut", "arm", "ball joint", "tie rod", "link", "bar", "bush", "bushing",
      "bump stop", "hub", "bearing", "knuckle", "steering",
    ],
  },
  { name: "Belts & hoses", words: ["clamp", "hose", "pipe", "duct", "tube", "belt", "pulley", "tensioner"] },
  { name: "Lighting & visibility", words: ["lamp", "light", "bulb", "lens", "mirror", "wiper", "blade", "washer"] },
  { name: "HVAC", words: ["compressor", "condenser", "evaporator", "blower", "heater", "air con", "a/c", "refrigerant"] },
  {
    name: "Battery & electrical",
    words: ["battery", "alternator", "starter", "sensor", "switch", "relay", "fuse", "wire", "harness", "horn", "motor"],
  },
  {
    name: "Transmission",
    words: ["clutch", "gear", "gearbox", "transmission", "cv", "driveshaft", "axle", "differential", "converter"],
  },
  { name: "Hybrid & electric", words: ["inverter", "charging", "hv", "traction"] },
  { name: "Fluids", words: ["oil", "coolant", "fluid", "grease"] },
  { name: "Tires & wheels", words: ["tyre", "tire", "wheel", "rim", "valve stem"] },
];

/** R2.5 row 13: anything else is an engine part. */
export const DEFAULT_GROUP = "Engine";

/** R2.7: at most this many suggestions (fixings are counted separately, because the screen shows them as one line). */
export const MAX_SUGGESTIONS = 20;

/**
 * R2.5: the group a plain name belongs to, first match wins. A word matches inside a longer word on purpose — the
 * catalogue says "HEADLIGHT", and the plan's table word is "light". Two-letter words ("o2", "cv", "hv") must be whole
 * words, or "cv" would match half the language.
 */
export function suggestedGroupName(name: string): string {
  const hay = ` ${String(name ?? "").toLowerCase().replace(/[^a-z0-9/]+/g, " ").replace(/\s+/g, " ").trim()} `;
  for (const group of SUGGEST_GROUPS) {
    for (const word of group.words) {
      if (word.length <= 2 ? hay.includes(` ${word} `) : hay.includes(word)) return group.name;
    }
  }
  return DEFAULT_GROUP;
}

/**
 * PT-05 + AS-10: a fixing is a name whose FIRST comma segment (the catalogue's thing itself: `BOLT(FOR …)`,
 * `GROMMET (FOR …)`, `HOSE CLIP`) carries a hardware word. The old rule looked at the last word only, which missed
 * every Toyota row written `THING(FOR …)`.
 */
export function isFixingsName(name: string): boolean {
  const parsed = parseGroupPhrase(name);
  if (!parsed) return false;
  return parsed.headWords.some((word) => FIXINGS_WORDS.has(word.toLowerCase()));
}

/**
 * Words that say how a name is written, not which part it is. The twin check drops them, so the live
 * "DAMPER, MODE SERVO" does not become a twin of "Damper for airmix servo" on the shared word "for" alone (AS-31).
 */
const TWIN_STOP_WORDS = new Set([
  "for",
  "of",
  "the",
  "and",
  "with",
  "to",
  "from",
  "by",
  "no",
  "nos",
  "number",
  "assy",
  "sub",
  "set",
  "sa",
]);

/** The words the twin check compares: lower case, a trailing "NO.n" gone, filler and one-letter words dropped. */
function twinWords(name: string | null | undefined): string[] {
  return String(name ?? "")
    .replace(/\bno\.?\s*\d+\s*$/i, " ")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 2 && !TWIN_STOP_WORDS.has(word));
}

function headOfWords(words: ReadonlyArray<string>): string {
  return words[words.length - 1] ?? "";
}

/**
 * R2.1 + R2.3, tightened (AS-31): two names are the same part only when they end on the same head noun **and** every
 * meaningful word of the shorter name, beyond the head noun, appears in the longer one. So "HOSE, DRAIN COOLER" is
 * "Drain cooler hose", while "DAMPER, MODE SERVO" is not "Damper for airmix servo" (only "for" would have matched).
 * A name with nothing beyond its head noun is only the same part as itself, so "Filter" never becomes "Cabin filter".
 */
export function samePartName(a: string | null | undefined, b: string | null | undefined): boolean {
  const wordsA = twinWords(a);
  const wordsB = twinWords(b);
  if (!wordsA.length || !wordsB.length) return false;
  if (headOfWords(wordsA) !== headOfWords(wordsB)) return false;
  const [shorter, longer] = wordsA.length <= wordsB.length ? [wordsA, wordsB] : [wordsB, wordsA];
  const rest = shorter.slice(0, -1);
  if (!rest.length) return shorter.join(" ") === longer.join(" ");
  const inLonger = new Set(longer);
  return rest.every((word) => inLonger.has(word));
}

/** The same meaningful words, in any order, ending on the same head noun. */
function sameWords(a: string, b: string): boolean {
  const wordsA = twinWords(a);
  const wordsB = twinWords(b);
  if (!wordsA.length || headOfWords(wordsA) !== headOfWords(wordsB)) return false;
  return [...new Set(wordsA)].sort().join(" ") === [...new Set(wordsB)].sort().join(" ");
}

/**
 * R2.1 + R2.3: the active part type with this very name (word order and filler aside). A longer or shorter name is
 * only a lookalike: on 29 Dec "Oil control valve filter" was saved as the "Oil filter" because of its shared words.
 */
export function existingTypeFor(baseName: string, types: ReadonlyArray<PartType>): PartType | null {
  return types.filter((type) => sameWords(baseName, type.name)).sort((a, b) => a.name.localeCompare(b.name))[0] ?? null;
}

/** The part type a name only looks like (twin rule), most specific first: a question for the owner, never an answer. */
function closestTypeFor(baseName: string, types: ReadonlyArray<PartType>): PartType | null {
  const head = headOfWords(twinWords(baseName));
  if (!head) return null;
  let best: { type: PartType; words: number } | null = null;
  for (const type of types) {
    if (headOfWords(twinWords(type.name)) !== head) continue;
    if (!samePartName(baseName, type.name)) continue;
    const words = twinWords(type.name).length;
    if (!best || words > best.words || (words === best.words && type.name.localeCompare(best.type.name) < 0)) {
      best = { type, words };
    }
  }
  return best?.type ?? null;
}

/**
 * §2 step 3 (AS-30): the part type Roam already has for this name — the page phrase first, then the plain name.
 *
 * A fixing never matches an existing type: the catalogue writes the thing first and the hardware word after it
 * (`BOLT(FOR COOLER EXPANSION VALVE)`), so the fixing check is ahead of this on every path (the sorter, the Add
 * button and the review list's Track it all come through here or through the sorter's own step 2).
 */
export function typeRoamAlreadyHas(
  phrase: string,
  name: string,
  types: ReadonlyArray<PartType>,
): PartType | null {
  if (isFixingsName(phrase) || isFixingsName(name)) return null;
  const parsed = parseGroupPhrase(phrase);
  return (parsed ? existingTypeFor(parsed.baseName, types) : null) ?? existingTypeFor(name, types);
}

/** The part type this name looks like without being its name ("Oil control valve filter" and "Oil filter"), or null. */
export function typeLooksLike(phrase: string, name: string, types: ReadonlyArray<PartType>): PartType | null {
  if (isFixingsName(phrase) || isFixingsName(name) || typeRoamAlreadyHas(phrase, name, types)) return null;
  const parsed = parseGroupPhrase(phrase);
  return (parsed ? closestTypeFor(parsed.baseName, types) : null) ?? closestTypeFor(name, types);
}

/** R2.6: no front/rear words → none; front/rear → axle; front/rear and left/right → axle_left_right. */
export function positionSchemeOf(rows: ReadonlyArray<{ axle: string | null; side: string | null }>): "none" | "axle" | "axle_left_right" {
  const axle = rows.some((r) => r.axle === "front" || r.axle === "rear");
  const side = rows.some((r) => r.side === "left" || r.side === "right" || r.side === "both");
  if (axle && side) return "axle_left_right";
  return axle ? "axle" : "none";
}

export type SuggestionBuild = {
  suggestions: Suggestion[];
  /** D1: each covered row's suggestion key, by line number. Rows with no suggestion stay absent. */
  keyByLine: Map<number, string>;
  /** R2.7: rows Roam doesn't know beyond the 20 suggestions, for the screen's one line. */
  moreUnknownRows: number;
};

/**
 * Build one upload's suggestions. `rows` is every proven row; only unknown rows that passed every check are grouped.
 * Rows sharing a group row become one suggestion, so the three INLET rows of the sample page are one card.
 */
export function buildSuggestions(input: {
  rows: ReadonlyArray<ProvenRow>;
  types: ReadonlyArray<PartType>;
  groups: ReadonlyArray<{ id: string; name: string }>;
  dismissed?: ReadonlySet<string>;
  /** The note saved with each dismissal ("A fixing"), shown as the already-answered name's reason. */
  dismissedNotes?: ReadonlyMap<string, string | null>;
  max?: number;
}): SuggestionBuild {
  const max = input.max ?? MAX_SUGGESTIONS;
  const dismissed = input.dismissed ?? new Set<string>();
  const notes = input.dismissedNotes ?? new Map<string, string | null>();
  const groupByName = new Map(input.groups.map((g) => [g.name, g.id]));

  // R2.4's "another NO. of the same thing": every group row on the page (a known row's group counts too), by the
  // name without its "no. n".
  const numbersByBase = new Map<string, Set<number>>();
  for (const row of input.rows) {
    const parsed = parseGroupPhrase(row.groupLine);
    if (!parsed) continue;
    const set = numbersByBase.get(parsed.baseName) ?? new Set<number>();
    if (parsed.noNumber != null) set.add(parsed.noNumber);
    numbersByBase.set(parsed.baseName, set);
  }

  type Bucket = { key: string; phrase: string; rows: ProvenRow[] };
  const buckets = new Map<string, Bucket>();
  for (const row of input.rows) {
    if (row.type || row.dropped || row.reason) continue;
    const phrase = pagePhraseFromGroupLine(row.groupLine);
    if (!phrase) continue;
    const key = normalisePhrase(phrase);
    if (!key) continue;
    const bucket = buckets.get(key) ?? { key, phrase, rows: [] };
    bucket.rows.push(row);
    buckets.set(key, bucket);
  }

  const ordered = [...buckets.values()].sort((a, b) => a.rows[0].lineNo - b.rows[0].lineNo);
  const cards: Array<{ suggestion: Suggestion; firstLine: number }> = [];
  const fixings: Array<{ suggestion: Suggestion; firstLine: number }> = [];

  for (const bucket of ordered) {
    // A phrase already answered "not a part we track" (by the owner or Roam) is never offered again, on any page
    // (D3, R6). Owner 26 Nov: it is still listed as answered, so the result says what Roam did instead of asking.
    const answered = dismissed.has(bucket.key);
    const parsed = parseGroupPhrase(bucket.rows[0].groupLine);
    if (!parsed) continue;
    const keepNumber = parsed.noNumber != null && (numbersByBase.get(parsed.baseName)?.size ?? 0) > 1;
    const suggested = plainNameFromPhrase(bucket.rows[0].groupLine, { keepNumber });
    if (!suggested) continue;

    const existing = existingTypeFor(parsed.baseName, input.types);
    // AS-30: the fixing check is ahead of "Roam already has the type" on every path, so a hardware row is never
    // shown (or saved) as the part its words happen to name: `GROMMET (FOR DRAIN HOSE)` is not a drain hose.
    const kind: SuggestionKind = isFixingsName(parsed.baseName) ? "fixings" : existing ? "existing" : "new";
    const groupName = suggestedGroupName(suggested);
    const numbers: string[] = [];
    for (const row of bucket.rows) {
      const number = String(row.number ?? "").trim();
      if (number && !numbers.includes(number)) numbers.push(number);
    }

    const suggestion: Suggestion = {
      key: bucket.key,
      // The card offers "Save under <name>" for an existing type, so the name shown is that type's own (R2.1 / S1).
      // A fixing keeps the page's own words: it is never offered as the part its words happen to name.
      name: kind === "existing" && existing ? existing.name : suggested,
      groupId: groupByName.get(groupName) ?? null,
      groupName,
      kind,
      existingTypeId: kind === "existing" ? existing?.id ?? null : null,
      positionScheme: positionSchemeOf(bucket.rows),
      pagePhrase: bucket.phrase,
      numbers,
      rowCount: bucket.rows.length,
      numberCount: numbers.length,
      status: answered ? "skipped" : "open",
      typeId: null,
      typeName: null,
      reason: answered ? notes.get(bucket.key) || (kind === "fixings" ? "A fixing" : "Not a part we track") : null,
    };
    (kind === "fixings" ? fixings : cards).push({ suggestion, firstLine: bucket.rows[0].lineNo });
  }

  // R2.7: the cap counts suggestions (cards). Fixings are never cards; the screen shows them as one line.
  const keptCards = cards.slice(0, Math.max(0, max));
  let moreUnknownRows = 0;
  for (const dropped of cards.slice(keptCards.length)) moreUnknownRows += dropped.suggestion.rowCount;

  const suggestions = [...keptCards, ...fixings].sort((a, b) => a.firstLine - b.firstLine).map((entry) => entry.suggestion);
  const keyByLine = new Map<number, string>();
  for (const bucket of [...keptCards, ...fixings]) {
    for (const row of input.rows) {
      if (!row.type && !row.dropped && !row.reason && normalisePhrase(pagePhraseFromGroupLine(row.groupLine)) === bucket.suggestion.key) {
        keyByLine.set(row.lineNo, bucket.suggestion.key);
      }
    }
  }
  return { suggestions, keyByLine, moreUnknownRows };
}
