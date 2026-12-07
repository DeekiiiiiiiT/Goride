// MIRROR of packages/vehicle-catalog-core/src/specCondition.ts. Do not edit here: edit the package, then run node scripts/sync-manual-placement.mjs
/**
 * Conditions get a fixed list (Step 4c / C4c-1 = G5; two words on one figure = Step 4d / C4c-8).
 *
 * A page prints two figures for one part and names the thing that picks between them: "Cold climate specification
 * vehicles" 4.4 L beside the ordinary 4.1 L, "with rear heater" 13.2 L beside 11.2 L, "Rear, with LSD" against "Rear,
 * normal", "4WD" against "2WD", "Automatic transmission" against "Manual transmission". Roam has nowhere to put the
 * second figure (`catalog_spec_value` holds one value per car + key), so every one of these values waited — 1,518 of
 * the 2,559 "unsure" values on 3 Dec 2026 were only this.
 *
 * Here is the one list, and the one mapping from printed words onto (condition, with/without):
 *
 *   - `public.spec_condition` in the database is the same list, seeded from the same rows;
 *   - `private.mm_spec_condition_for(kind, key, applies_to)` is the same mapping in SQL, and the decide rule
 *     (mm_decide_classify / mm_decide_newer_edition) compares per car + key + condition with it;
 *   - `public.catalog_spec_value_option` is where an option figure lives; the base figure stays in
 *     `catalog_spec_value`.
 *
 * Step 4d / C4c-8: one remark can name TWO things — a word that says WHICH KIND OF CAR the figure is for (drive,
 * gearbox, turbo, fuel: the `narrow` family) and a word that says WHICH OPTION of that car it is (rear heater, cold
 * climate, LSD, diff lock, rear wiper, full load: the `option` family). "Manual transmission, with rear heater" is the
 * manual cars' rear-heater coolant. The note therefore carries every word it names, joined with `+`:
 *
 *   note := part ( "+" part )*
 *   part := [ "!" ] code        ("!" = printed as "without / except X")
 *
 * A `?` in front of the whole note means the value waits: Roam knows the word but cannot use it on this figure's key
 * (a rear wiper on a tyre), or the remark names two option words and Roam must not pick one. The codes after it are the
 * words to show.
 *
 * The car's own row decides a `narrow` word (C4c-3): a 4WD car takes the 4WD figure as its base value, a car recorded
 * with both drives (or nothing) takes it as an option row, and a car recorded with the opposite is not that figure's
 * car. When the remark also names an option word, that word is the condition the figure is stored under, and the
 * narrow word only decides which cars the figure is for (C4c-8).
 *
 * KEEP IN SYNC WITH supabase/migrations/20261203203546_mm_step4c_conditions.sql (the table seed and
 * private.mm_spec_condition_for) and supabase/functions/_fleet-server/spec_condition.ts. The shared table of real
 * spellings at the bottom is asserted by specCondition.test.ts here, by the same rows in
 * supabase/tests/mm_step4c_CHECK.sql and supabase/tests/mm_step4d_CHECK.sql, and by the parity test that reads those
 * files.
 *
 * A word that maps to nothing is `null` — never a guess. The value then keeps waiting with "Roam does not know the
 * condition 'X' for this figure".
 */

/*
 * Step 5b (docs/manuals-self-running-audit.md §5 "Step 5b", items 2-5) widens the list in three ways:
 *   - an `option` word is an option on ANY key now ("With rear wiper" printed on a tyre pressure, "LSD equipped" on a
 *     gearbox figure): the figure is kept as that option instead of waiting;
 *   - a bulb's own note ("12V (gasoline/LPG)", "halogen") is read like a remark, because the book prints one lamp per
 *     system and per lamp type; `lamp_type` is its option;
 *   - any word left over that maps to no car field (a body, a grade, a load class, a tyre type, equipment) makes the
 *     value `printed_option` — an option of the cars the rest of the remark places, never the car's plain figure and
 *     never a wait. A remark that says "without / except" those words keeps the base meaning (and the placement rule
 *     keeps waiting on it, because which cars lack the thing is not proved).
 * The words that are not a car field but also not an option (a part, a unit, a market, an engine code) are listed in
 * CONDITION_IGNORED_WORDS; `private.mm_condition_word_ignored` is the same list in SQL.
 */

export type ConditionFamily = "option" | "narrow";

export type SpecConditionRow = {
  /** The code written to catalog_spec_value_option.condition_code (lower snake case). */
  code: string;
  /** The words Dominion shows. */
  name: string;
  /**
   * `option`: the named figure is an option of the car (cold climate, rear heater, LSD, a full-load tyre pressure), so
   * it is stored as an option row and the plain figure stays the base.
   *
   * `narrow`: the word names a kind of car Roam has a catalogue column for (drive, gearbox, turbo, fuel). Placement
   * narrows the cars with it; a car whose own row records weather than one — or nothing — takes the figure as an
   * option row with that condition (C4c-3).
   */
  family: ConditionFamily;
  /** The spec keys this condition may qualify. `"*"` means any key. */
  keys: readonly string[];
  /** Order Dominion shows them in, and the order a remark that names two is read in. */
  sort: number;
  /**
   * C4c-10: the word a plain sentence uses when the cars this book covers are none of this kind — "The cars this book
   * covers have no diesel version". Never "cannot tell which cars".
   */
  word: string;
};

/** The list, in display order. Seeded into public.spec_condition from this exact set. */
export const SPEC_CONDITIONS: readonly SpecConditionRow[] = [
  { code: "cold_climate", name: "Cold climate specification", family: "option", sort: 10, word: "cold-climate", keys: ["*"] },
  { code: "rear_heater", name: "Rear heater / rear air conditioner", family: "option", sort: 20, word: "rear-heater", keys: ["*"] },
  { code: "rear_wiper", name: "Rear wiper", family: "option", sort: 30, word: "rear-wiper", keys: ["*"] },
  { code: "lamp_type", name: "Lamp type (halogen / LED / discharge)", family: "option", sort: 35, word: "lamp-type", keys: ["*"] },
  { code: "lsd", name: "Limited-slip differential", family: "option", sort: 40, word: "LSD", keys: ["*"] },
  { code: "diff_lock", name: "Differential lock", family: "option", sort: 50, word: "diff-lock", keys: ["*"] },
  { code: "full_load", name: "Full load", family: "option", sort: 60, word: "full-load", keys: ["*"] },
  { code: "printed_option", name: "The option the page prints by name", family: "option", sort: 65, word: "printed-option", keys: ["*"] },
  { code: "drive_4wd", name: "4WD", family: "narrow", sort: 70, word: "4WD", keys: ["*"] },
  { code: "drive_2wd", name: "2WD", family: "narrow", sort: 80, word: "2WD", keys: ["*"] },
  { code: "gearbox_automatic", name: "Automatic gearbox", family: "narrow", sort: 90, word: "automatic", keys: ["*"] },
  { code: "gearbox_manual", name: "Manual gearbox", family: "narrow", sort: 100, word: "manual", keys: ["*"] },
  { code: "turbo", name: "Turbo", family: "narrow", sort: 110, word: "turbo", keys: ["*"] },
  { code: "fuel_diesel", name: "Diesel", family: "narrow", sort: 120, word: "diesel", keys: ["*"] },
  { code: "fuel_gasoline", name: "Gasoline", family: "narrow", sort: 130, word: "gasoline", keys: ["*"] },
] as const;

const BY_CODE = new Map(SPEC_CONDITIONS.map((c) => [c.code, c]));

/** The list row for a code, or null when the code is not in the list. */
export function specConditionOfCode(code: string | null | undefined): SpecConditionRow | null {
  return BY_CODE.get(String(code ?? "").trim()) ?? null;
}

/** The words to show for a code; an unknown code is shown as it is stored, never hidden. */
export function specConditionName(code: string | null | undefined): string {
  const row = specConditionOfCode(code);
  if (row) return row.name;
  const text = String(code ?? "").trim();
  return text === "" ? "Condition unknown" : text;
}

/** C4c-10: the word a plain sentence uses for "the cars this book covers have no … version". */
export function specConditionWord(code: string | null | undefined): string {
  const row = specConditionOfCode(code);
  if (row) return row.word;
  return String(code ?? "").trim();
}

// ---------------------------------------------------------------------------
// The mapping: printed words -> (condition, with/without)
// ---------------------------------------------------------------------------

/**
 * One recorded word of the fixed list, in the order a remark is read, with the printed spellings the books really use
 * (checked against the live remarks on 3 Dec 2026 — the shared table at the bottom is those). Japanese spellings are
 * here because the books print them.
 *
 * KEEP IN STEP WITH private.mm_spec_condition_for in the migration: the same branches, in the same order.
 */
type WordRule = {
  code: string;
  /** Matches the printed words, on the normalised text (lower case, punctuation to spaces, padded with one space). */
  words: RegExp;
};

/** Whether the key is a gearbox figure, where a bare "automatic" / "manual" names the gearbox. */
export function isGearboxKey(key: string | null | undefined): boolean {
  return /transmission|gearbox|transaxle/i.test(String(key ?? ""));
}

export const CONDITION_WORD_RULES: readonly WordRule[] = [
  {
    code: "cold_climate",
    words:
      /\b(?:cold[- ]?climate|cold[- ]?region|cold[- ]?area|cold[- ]?weather|cold[- ]?spec)(?: specification)?(?: vehicles?)?\b|\b寒冷地(?:仕様|対策)\b|コールド(?:ディストリクト|エリア)(?:仕様)?/,
  },
  {
    code: "rear_heater",
    words:
      /\brear (?:heater|a c|air conditioner|air conditioning|auto air conditioner|auto air conditioning|automatic air conditioner|automatic air conditioning|cooler)\b|\brear heater\b|\bリアヒーター\b|後席エアコン|リアエアコン|リアオートエアコン/,
  },
  {
    code: "rear_wiper",
    words: /\brear (?:window )?wiper\b|リヤワイパー|リアワイパー|後方ワイパー/,
  },
  // Step 5b item 2: the lamp a bulb table prints beside its figure. A book prints one wattage per system (12V / 24V)
  // and per lamp type (halogen / LED / discharge), so the lamp type is an option of the same lamp.
  { code: "lamp_type", words: /\bhalogen\b|\bled\b|\bdischarge\b|\bhid\b|\bxenon\b|ハロゲン|キセノン|放電灯/ },
  // A differential lock is read before the LSD: "without differential lock and LSD" is one word pair, not two.
  { code: "diff_lock", words: /\bdifferential lock\b|\bdiff lock\b|デフロック|差動(?:装置)?ロック/ },
  { code: "lsd", words: /\blsd\b|limited slip differential|torque[- ]sensing lsd/ },
  { code: "full_load", words: /\bfull[- ]load(?:ed)?\b|\bfully loaded\b|\bladen\b/ },
  {
    code: "gearbox_automatic",
    // C4c-8: the lookahead keeps "rear automatic air conditioning" a rear-heater word, not a gearbox word, even when
    // both words are carried in the same note (a bare "automatic" IS the gearbox: "1NZ-FE, automatic").
    words: /\ba t\b|\bautomatic\b(?! ?(?:air|a c))|\bcvt\b|\be cvt\b|\bmultidrive\b|\d+[- ]speed automatic\b|オートマチック|CVT/,
  },
  {
    code: "gearbox_manual",
    words: /\bm t\b|\bmanual\b|\d+[- ]speed manual\b|\bmt\b|マニュアル|MT/,
  },
  { code: "drive_4wd", words: /\b4wd\b|\bawd\b|\b4x4\b|four[- ]wheel drive|四駆|四輪駆動/ },
  {
    code: "drive_2wd",
    words: /\b2wd\b|\bfwd\b|\bff\b|\bf f\b|\bfr\b|\brwd\b|front[- ]wheel drive|rear[- ]wheel drive|二駆|前輪駆動|後輪駆動/,
  },
  { code: "turbo", words: /\bturbo(?:charged|charger|charge)?\b|ターボ/ },
  { code: "fuel_diesel", words: /\bdiesel\b|ディーゼル|軽油/ },
  { code: "fuel_gasoline", words: /\bgasoline\b|\bpetrol\b|\bunleaded\b|ガソリン/ },
];

/**
 * The words that say the figure is the BASE one: "without / except / no" before the condition word. Step 7 item 3: a
 * negation belongs to its OWN PHRASE only — it ends at the next comma, semicolon, colon or bracket (now a `|` in the
 * boundary text), so "Except 2NR-FKE engine, FF" leaves the FF word alone and "EU area: unleaded gasoline only" leaves
 * the fuel word alone. Inside its phrase, one negation belongs to the closest word after it (at most three words away).
 */
const NEGATION_WORDS = /\b(?:except|without|no|not|non)\b/g;

/** One negation and the phrase it owns, as offsets in the boundary text (the same length as the printed text). */
type NegationPhrase = { start: number; end: number };

function negationPhrases(boundary: string): NegationPhrase[] {
  const out: NegationPhrase[] = [];
  for (const m of boundary.matchAll(NEGATION_WORDS)) {
    const start = (m.index ?? 0) + m[0].length;
    const bar = boundary.indexOf("|", start);
    out.push({ start, end: bar === -1 ? boundary.length : bar });
  }
  return out;
}

/**
 * Step 7 item 3: the printed remark, one character for one (positions are the printed text's own). Lower case, a comma /
 * semicolon / colon / bracket becomes `|` (a phrase boundary), every other punctuation mark a space. Kept in step with
 * private.mm_condition_boundary_text.
 */
export function conditionBoundaryText(printed: string | null | undefined): string {
  return String(printed ?? "")
    .replace(/[\t\n\r]/g, " ")
    .replace(/[,;:()[\]{}]/g, "|")
    .replace(/[—–‐‑−_/+&.'’"“”°%-]/g, " ")
    .toLowerCase();
}

/** The things an "except ..." phrase names: a condition word, an engine code, a size. */
export type ConditionExcToken =
  | { kind: "condition"; code: string }
  | { kind: "engine"; code: string }
  | { kind: "size"; litres: number };

/**
 * Step 7 item 3: the engine codes a printed phrase names, read from the printed text itself (a code has a letter AND a
 * digit, is at least four characters compacted, and is never a standard or a "4-speed" word).
 */
function engineCodesInPhrase(printed: string): string[] {
  const out: string[] = [];
  for (const word of printed.split(/[\s,;:/()[\]]+/)) {
    const clean = word.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "");
    const comp = clean.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (comp.length < 4 || !/[a-z]/.test(comp) || !/[0-9]/.test(comp)) continue;
    if (/^(en|iso|din|jis|sae|astm|mil|jaso|api)[0-9]/i.test(clean)) continue;
    if (/^[0-9]+[- ]?(speed|seater|seat|door|doors|wd|person|persons|passenger|passengers)$/i.test(clean)) continue;
    if (!out.includes(comp)) out.push(comp);
  }
  return out;
}

/** Step 7 item 3: the sizes a printed phrase names ("1.5L", "1500cc" → 1.5). */
function sizesInPhrase(printed: string): number[] {
  const out: number[] = [];
  for (const m of printed.matchAll(/\b(\d+(?:\.\d+)?)\s*(?:l|litre|litres|liter|liters)\b/gi)) out.push(Number(m[1]));
  for (const m of printed.matchAll(/\b(\d{3,5})\s*cc\b/gi)) out.push(Number(m[1]) / 1000);
  return [...new Set(out)].filter((n) => Number.isFinite(n));
}

/** What one printed phrase names, as the mapping reads it (Step 7 item 3). */
function phraseThings(rawPhrase: string): { engines: string[]; sizes: number[]; market: boolean } {
  const flat = conditionText(rawPhrase);
  const cold = CONDITION_WORD_RULES.find((r) => r.code === "cold_climate");
  const coldClimate = cold ? new RegExp(cold.words.source, cold.words.flags.replace("g", "")).test(flat) : false;
  return {
    engines: engineCodesInPhrase(rawPhrase),
    sizes: sizesInPhrase(rawPhrase),
    // "except ... area / region / countries / market" is a note about the book's market, not a word about the car —
    // unless the word is the cold-climate rule's own ("cold region specification").
    market: /\b(area|areas|region|regions|countries|country|market|markets)\b/.test(flat) && !coldClimate,
  };
}

/** The `exc:` part of a note as tokens (Step 7 item 3), or [] when there is none. */
export function conditionExcTokens(note: ConditionNote | null | undefined): ConditionExcToken[] {
  const part = String(note ?? "")
    .split("+")
    .find((p) => p.startsWith("exc:"));
  if (!part) return [];
  const out: ConditionExcToken[] = [];
  for (const token of part.slice(4).split("~")) {
    if (token.startsWith("c:")) out.push({ kind: "condition", code: token.slice(2) });
    else if (token.startsWith("e:")) out.push({ kind: "engine", code: token.slice(2) });
    else if (token.startsWith("s:")) {
      const litres = Number(token.slice(2));
      if (Number.isFinite(litres)) out.push({ kind: "size", litres });
    }
  }
  return out;
}

/** How the printed words name a car's fuel (the "except ... gasoline / diesel" words only). */
function fuelWords(car: ConditionCarLike): { gas: boolean; diesel: boolean; other: boolean } {
  const text = `${car.engineType ?? ""} ${car.fuelType ?? ""} ${car.fuelCategory ?? ""}`.toLowerCase();
  return {
    gas: /\b(gasoline|petrol)\b/.test(text),
    diesel: /\bdiesel\b/.test(text),
    other: /\b(cng|lpg|lng|electric|hydrogen|fuel ?cell)\b/.test(text),
  };
}

/**
 * Step 7 item 3: what one `exc:` token means for one car. `true` = the car is definitely NOT this thing, so the phrase
 * cannot be all of it (the figure is still the car's). `false` = it is, or the catalogue cannot prove it.
 */
function excTokenKeepsCar(token: ConditionExcToken, car: ConditionCarLike): boolean {
  if (token.kind === "engine") {
    const own = String(car.engineCode ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
    return own !== "" && own !== token.code;
  }
  if (token.kind === "size") {
    const own = Number(car.engineDisplacementL ?? NaN);
    return Number.isFinite(own) && own > 0 && Math.abs(own - token.litres) > 0.05;
  }
  if (token.code === "fuel_gasoline" || token.code === "fuel_diesel") {
    const f = fuelWords(car);
    const isThis = token.code === "fuel_gasoline" ? f.gas && !f.diesel : f.diesel && !f.gas;
    const isOther = token.code === "fuel_gasoline"
      ? (f.diesel && !f.gas) || (f.other && !f.gas && !f.diesel)
      : (f.gas && !f.diesel) || (f.other && !f.gas && !f.diesel);
    return isOther && !isThis;
  }
  const state = conditionState(token.code, car);
  return state === "other";
}

/**
 * Step 7 item 3: TRUE when this car is definitely not ALL of the things the phrase excludes, so the figure is still the
 * car's. FALSE when it is all of them, or the catalogue cannot prove one — either way the figure is not written there.
 */
export function conditionExcKeepsCar(tokens: readonly ConditionExcToken[], car: ConditionCarLike): boolean {
  if (!tokens.length) return true;
  return tokens.some((token) => excTokenKeepsCar(token, car));
}


/** What `conditionOf` returns: `[!]<code>` (+ `+` more), or `?<code>[+<code>]` when the value must wait. */
export type ConditionNote = string;

/** The printed remark, as the mapping reads it: lower case, punctuation to spaces, one space each side. */
export function conditionText(printed: string | null | undefined): string {
  const s = String(printed ?? "")
    .toLowerCase()
    .replace(/[—–‐‑−]/g, " ")
    .replace(/[-_(),/+&.:;'’"“”（）[\]{}°%]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return ` ${s} `;
}

/** Whether the condition may qualify this key ("differential*" matches every differential key; `tyre` is the kind). */
export function conditionQualifies(code: string, kind: string, key: string): boolean {
  const row = specConditionOfCode(code);
  if (!row) return false;
  const k = String(key ?? "");
  return row.keys.some((allowed) => {
    if (allowed === "*") return true;
    if (allowed === "tyre") return kind === "tyre";
    if (allowed.endsWith("*")) return k.startsWith(allowed.slice(0, -1));
    return k === allowed;
  });
}

// ---------------------------------------------------------------------------
// Step 5b: the words that are not a car field, and the words left over
// ---------------------------------------------------------------------------

/** The tyre positions a tyre row's own key already names. */
const TYRE_POSITIONS = ["front", "rear", "spare"] as const;

/**
 * Step 5b item 5: the position words a tyre row's label repeats from its own key ("Front" on `tyre:front`,
 * "Rear, normal" on `tyre:rear`). The key already says which wheel the figure is for, so the word names the row,
 * never a car: it is dropped before any other word is read.
 */
export function withoutTyrePositionWord(kind: string, key: string, printed: string | null | undefined): string {
  const s = String(printed ?? "");
  if (kind !== "tyre") return s;
  const k = String(key ?? "").toLowerCase().trim();
  if (!(TYRE_POSITIONS as readonly string[]).includes(k)) return s;
  return s
    .replace(new RegExp(`(^|[\\s,(/])${k}(?=$|[\\s,)/])`, "gi"), " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,;]+|[\s,;]+$/g, "")
    .trim();
}

/**
 * Step 5b item 4: the words a remark prints that are NOT a car field the rule records — a body, a grade, a load, a
 * frame, a tyre type, a piece of equipment. They are the option the figure is for, never a reason to wait.
 *
 * Only words that name nothing at all are here: a part of the car, a figure and its unit, where on the car a part is,
 * a market, a fuel or car kind already read elsewhere, a printed number, and a printed engine code's two halves
 * ("1NZ-FE" reaches here as `1nz fe`). Everything else counts as the page's own name for the option.
 */
export const CONDITION_IGNORED_WORDS: ReadonlySet<string> = new Set([
  // words that say nothing about which car or which option ("Vehicles with", "models", "type")
  "vehicle", "vehicles", "car", "cars", "model", "models", "with", "without", "equipped", "equipment", "type", "types",
  "for", "the", "a", "an", "and", "or", "all", "except", "only", "grade", "grades", "area", "countries", "also",
  "including", "include", "from", "than", "other", "as", "per", "of", "in", "on", "by", "at", "to", "it", "its",
  "this", "that", "these", "those", "when", "where", "which", "use", "used", "vehicles", "spec", "specs", "more",
  "less", "above", "below", "over", "under",
  // parts of the car
  "engine", "engines", "motor", "motors", "transmission", "transmissions", "transaxle", "transaxles", "gearbox",
  "gearboxes", "differential", "differentials", "diff", "transfer", "case", "propeller", "shaft", "driveshaft",
  "radiator", "cooler", "intercooler", "condenser", "tank", "filter", "pump", "steering", "brake", "brakes", "clutch",
  "clutches", "washer", "washers", "battery", "batteries", "tyre", "tyres", "tire", "tires", "wheel", "wheels", "bulb",
  "bulbs", "lamp", "lamps", "light", "lights", "unit", "units", "stack", "pcu", "inverter", "module", "modules",
  "system", "systems", "shock", "absorber", "absorbers", "suspension", "spring", "springs",
  // the lamp names a bulb table prints beside its figure (the key already says which lamp it is)
  "headlamp", "headlamps", "headlight", "headlights", "fog", "turn", "signal", "clearance", "marker", "deck", "stop",
  "tail", "licence", "license", "plate", "personal", "map", "reading", "interior", "luggage", "trunk", "vanity",
  "mirror", "door", "doors", "courtesy", "step", "slide", "glove", "box", "console", "cup", "holder", "illumination",
  "ashtray", "shift", "instrument", "panel", "footwell", "scuff", "inside", "handle", "pocket", "spot", "mounted",
  "beam", "beams", "high", "low", "bulb", "combination", "meter", "warning",
  // the figure and its unit
  "capacity", "capacities", "level", "levels", "fluid", "fluids", "oil", "oils", "coolant", "coolants", "grease",
  "size", "sizes", "pressure", "pressures", "load", "loads", "index", "speed", "speeds", "specification",
  "specifications", "refill", "drain", "total", "fill", "litre", "litres", "liter", "liters", "l", "ml", "kg", "kpa",
  "psi", "bar", "volt", "volts", "voltage", "amp", "amps", "ah", "watt", "watts", "w", "v", "approx", "minimum",
  "maximum", "min", "max", "nominal", "concentration", "percent", "ratio", "temperature",
  // how many people a version seats
  "passenger", "passengers", "person", "persons", "people", "seater", "seat", "seats",
  // the standard a fluid must meet ("JASO DL-1", "API GL-5", "EN228", "ISO4925", "Dexron III")
  "jaso", "api", "iso", "din", "sae", "astm", "mil", "en", "acea", "ilsac", "dexron", "mercon", "atf", "mtf", "ws",
  "gl", "dl", "sp", "sn", "sl", "sm", "gf", "c",
  // the tyre table's own row words ("standard tyre" against "emergency tyre")
  "standard", "emergency",
  // where on the car a part is
  "front", "rear", "upper", "lower", "inner", "outer", "left", "right", "back", "side", "sides", "center", "centre",
  "top", "bottom",
  // how long the body is ("Long van", "Super long van"): the body word itself already says the van
  "long", "short", "super", "normal",
  // a market the page names (the placement rule reads those on its own)
  "japan", "japanese", "europe", "european", "eu", "e", "uk", "usa", "us", "u", "united", "kingdom", "states",
  "america", "american", "north", "gcc", "gulf", "middle", "east", "australia", "australian", "zealand", "new",
  "general", "export", "jamaica", "caribbean", "union", "norway", "switzerland", "turkey",
  // a fuel or car kind the placement rule already reads ("Hybrid, with rear heater", "CNG")
  "hybrid", "hev", "phev", "phv", "plugin", "plug", "cng", "lpg", "lng", "autogas", "e85", "e100", "flex", "ethanol",
  "hydrogen", "electric", "fuel", "cell",
  // the book's Japanese filler ("リヤワイパー装着車", "ターボ車以外")
  "車", "車両", "用", "仕様", "装着", "搭載", "系", "付", "無し", "なし", "あり", "のみ", "標準", "除く", "以外",
  "及び", "または", "タイプ", "グレード", "設定", "全車", "該当", "適合",
]);

/** A printed engine code's half, after the hyphen became a space ("1NZ-FE" → `1nz`, `fe`): letters then a digit. */
const CONDITION_CODE_WORD = /^[a-z]{0,4}[0-9][a-z0-9]*$/;

/**
 * Step 5b item 4: what a remark leaves after every word the rule can read has been taken out. Empty means the remark
 * names only the car it is for (or nothing at all), so the figure is not an option of the car by its wording.
 */
export function conditionLateWords(kind: string, key: string, printed: string | null | undefined): string {
  // The word rules are written for the mapped text (lower case, punctuation to spaces), so the remark is mapped before
  // they are taken out — exactly as `conditionOf` reads it.
  let text = conditionText(withoutTyrePositionWord(kind, key, printed));
  for (const rule of CONDITION_WORD_RULES) {
    const flags = `${rule.words.flags}${rule.words.flags.includes("g") ? "" : "g"}`;
    text = text.replace(new RegExp(rule.words.source, flags), " ");
  }
  const words = text.trim().split(" ").filter(Boolean);
  const late: string[] = [];
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    if (CONDITION_CODE_WORD.test(word)) {
      // The second half of a printed engine code (`fe`, `fxe`) belongs to the code, not to the option.
      const next = words[i + 1] ?? "";
      if (/^[a-z]{1,4}$/.test(next) && !CONDITION_IGNORED_WORDS.has(next)) i += 1;
      continue;
    }
    if (CONDITION_IGNORED_WORDS.has(word)) continue;
    late.push(word);
  }
  return late.join(" ");
}

/** Whether the remark says "without / except / no / not / non" — then its words are the base figure's, not an option. */
const NEGATION_ANY = /\b(?:except|without|no|not|non)\b/;

export function conditionHasNegation(printed: string | null | undefined): boolean {
  return NEGATION_ANY.test(conditionText(printed));
}

/** One word of a note: its code and whether the page said "without / except" it. */
export type ConditionPart = { code: string; negated: boolean };

/**
 * The words a note names, in reading order. A `?` note names the words Roam could not use; a normal note names the
 * narrow words first and then the one option word.
 */
export function conditionParts(note: ConditionNote | null | undefined): ConditionPart[] {
  const raw = String(note ?? "");
  const body = raw.replace(/^\?/, "");
  if (!body) return [];
  const parts: ConditionPart[] = [];
  for (const chunk of body.split("+")) {
    const negated = chunk.startsWith("!");
    const code = chunk.replace(/^[!?]/, "");
    if (!code || !specConditionOfCode(code)) continue;
    if (parts.some((p) => p.code === code)) continue;
    parts.push({ code, negated });
  }
  return parts;
}

/** Whether the note says the value must wait (`?`), and which words it names. */
export function conditionIsUnusable(note: ConditionNote | null | undefined): boolean {
  return String(note ?? "").startsWith("?");
}

/** The option word of a note (the condition the figure is stored under), or null when it only narrows. */
export function conditionOptionPart(note: ConditionNote | null | undefined): ConditionPart | null {
  if (conditionIsUnusable(note)) return null;
  const parts = conditionParts(note);
  let found: ConditionPart | null = null;
  for (const part of parts) {
    if (specConditionOfCode(part.code)?.family === "option") found = part;
  }
  return found;
}

/** The narrow words of a note (drive / gearbox / turbo / fuel), in reading order. */
export function conditionNarrowParts(note: ConditionNote | null | undefined): ConditionPart[] {
  if (conditionIsUnusable(note)) return [];
  return conditionParts(note).filter((part) => specConditionOfCode(part.code)?.family === "narrow");
}

/** The code inside a `conditionOf` answer (`rear_heater` from `!rear_heater`), or null. */
export function conditionCode(note: ConditionNote | null | undefined): string | null {
  const parts = conditionParts(note);
  if (!parts.length) return null;
  if (conditionIsUnusable(note)) return parts[0].code;
  const option = conditionOptionPart(note);
  if (option) return option.code;
  return parts[parts.length - 1].code;
}

/** Whether the answer makes the figure the option (true) or the base one (false). */
export function conditionIsOption(note: ConditionNote | null | undefined): boolean {
  const t = String(note ?? "");
  if (!t || conditionIsUnusable(note)) return false;
  const option = conditionOptionPart(note);
  if (option) return !option.negated;
  // A note that only narrows: the car's own row decides base or option (C4c-3), so it names an option the figure may be.
  return conditionParts(note).some((part) => !part.negated);
}

/** The `?<code>` answer's words as Dominion says them, for "Roam does not know the condition 'X' for this figure". */
export function conditionMisfitName(note: ConditionNote | null | undefined): string | null {
  if (!conditionIsUnusable(note)) return null;
  const names = conditionParts(note).map((part) => specConditionName(part.code));
  return names.length ? names.join(" / ") : null;
}

/** A car as this mapping reads it (a placeable car: its drive, gearbox, engine and fuel words). */
export type ConditionCarLike = {
  id: string;
  drivetrain?: string | null;
  transmission?: string | null;
  engineType?: string | null;
  fuelType?: string | null;
  fuelCategory?: string | null;
  /** Step 7 item 3: the car's own engine code (2NR-FKE, KF-VE), read by an "except 2NR-FKE" phrase. */
  engineCode?: string | null;
  /** Step 7 item 3: the car's own displacement in litres (1.5), read by an "except 1.5L" phrase. */
  engineDisplacementL?: number | null;
};

/** The three answers a narrow word can give for one car (C4c-3). */
export type ConditionState = "base" | "option" | "other";

/** Step 7 item 1: the car's engine type names turbo / twin-turbo (never "non-turbo"). */
export function turboNamed(car: ConditionCarLike): boolean {
  const et = String(car.engineType ?? "").toLowerCase();
  return /\bturbo/.test(et) && !/\b(non|no)[ -]?turbo/.test(et);
}

/**
 * Claude review R7-01: the car's engine type proves it is NOT a turbo car only when it names its fuel or power (Petrol,
 * Diesel, Hybrid, Electric, CNG ...) and no charger; the catalogue writes "Turbo" for its turbo cars. A layout word (V8,
 * W12, Inline-4, Flat-6) or "Supercharged" says nothing about a turbo, so that car stays unknown. Same as
 * mm_condition_state's engine_typed.
 */
export function provedNotTurbo(car: ConditionCarLike): boolean {
  const et = String(car.engineType ?? "").toLowerCase();
  return /\b(petrol|gasoline|diesel|hybrid|hev|phev|electric|ev|bev|reev|erev|cng|lng|lpg|fuel cell|range extender|pmsm)\b/.test(et)
    && !/\bturbo|supercharg|\b(v|w)\d|inline|flat|boxer/.test(et);
}

function gearboxOfCar(car: ConditionCarLike): "auto" | "manual" | "both" | null {
  const t = String(car.transmission ?? "").toLowerCase();
  const hasAuto = /cvt|multi|\d*dct|dsg|(^|[^a-z])\d*at\b|automatic|(^|[^a-z])\d*\s*amt\b/.test(t);
  const hasManual = /manual|(^|[^a-z])\d*mt\b/.test(t);
  if (hasAuto && hasManual) return "both";
  if (hasAuto) return "auto";
  if (hasManual) return "manual";
  return null;
}

/**
 * What a printed condition word means for ONE car (C4c-3, the mirror of private.mm_condition_state):
 *   "base"   the car's own row is this very figure (a 4WD figure on a 4WD car) — write it as the car's base value;
 *   "option" the car is this kind of car but its row names both or nothing — write an option row under the condition;
 *   "other"  the car's own row names the opposite figure — this value is not for this car at all.
 */
export function conditionState(
  code: string,
  car: ConditionCarLike,
): ConditionState {
  const dr = String(car.drivetrain ?? "").toLowerCase();
  const f = `${car.engineType ?? ""} ${car.fuelType ?? ""} ${car.fuelCategory ?? ""}`.toLowerCase();
  const fourOnly = /\b(4wd|awd|4x4)\b|four[- ]wheel/.test(dr) && !/\b(2wd|fwd|ff|fr|rwd)\b|front[- ]wheel|rear[- ]wheel/.test(dr);
  const twoOnly = /\b(2wd|fwd|ff|fr|rwd)\b|front[- ]wheel|rear[- ]wheel/.test(dr) && !/\b(4wd|awd|4x4)\b|four[- ]wheel/.test(dr);
  // One kind named = the car is that kind; both named ("4AT / MT") = it cannot decide either figure.
  const gear = gearboxOfCar(car);
  switch (code) {
    case "drive_4wd":
      return fourOnly ? "base" : twoOnly ? "other" : "option";
    case "drive_2wd":
      return twoOnly ? "base" : fourOnly ? "other" : "option";
    case "gearbox_automatic":
      return gear === "auto" ? "base" : gear === "manual" ? "other" : "option";
    case "gearbox_manual":
      return gear === "manual" ? "base" : gear === "auto" ? "other" : "option";
    case "turbo":
      // Step 7 item 1: the car's own engine type is the proof. It names turbo / twin-turbo / supercharger → the car IS
      // a turbo car; it is filled and names none of them → the car is NOT a turbo car (so a "turbo" figure is another
      // car's, and "except turbo" is this car's plain figure); blank → not proved either way, so the value waits.
      return turboNamed(car) ? "base" : provedNotTurbo(car) ? "other" : "option";
    case "fuel_diesel":
      return /\bdiesel\b/.test(f) && !/\b(gasoline|petrol)\b/.test(f) ? "base" : /\b(gasoline|petrol)\b/.test(f) && !/\bdiesel\b/.test(f) ? "other" : "option";
    case "fuel_gasoline":
      return /\b(gasoline|petrol)\b/.test(f) && !/\bdiesel\b/.test(f) ? "base" : /\bdiesel\b/.test(f) && !/\b(gasoline|petrol)\b/.test(f) ? "other" : "option";
    default:
      return "option";
  }
}

/**
 * One part's answer for one car, with the "without / except" inversion applied. A car the catalogue does not prove is
 * NOT that kind ("except turbo" on a car whose row never says) is not the figure's car either: the option slot names the
 * kind, so it cannot hold the opposite figure — the value waits for that car instead of being guessed.
 */
function partState(part: ConditionPart, car: ConditionCarLike): ConditionState {
  const state = conditionState(part.code, car);
  if (!part.negated) return state;
  return state === "base" ? "other" : state === "other" ? "base" : "other";
}

/**
 * What the whole note means for one car (C4c-8): `state` is what to do with the figure, `condition` is the option code
 * to store it under (null when it is the car's base value).
 *
 *   - every narrow word must not name the opposite: one does → "other" (this value is not that car's);
 *   - every narrow word that names this car exactly, or records both/neither, keeps it;
 *   - the option word (if the page named one) is the condition the figure is stored under — that is what makes the
 *     figure different from the car's plain one (C4c-8);
 *   - with no option word, a narrow word the car records both/neither of is the condition (C4c-3);
 *   - C4c-9: a clutch-fluid figure belongs only to the cars with a manual gearbox — manual only is their base value,
 *     a car recorded with both gearboxes takes it under `gearbox_manual`, an automatic-only car is not that figure's.
 */
export function conditionForCarState(
  kind: string,
  key: string,
  appliesTo: string | null | undefined,
  car: ConditionCarLike,
  specKey?: string | null,
): { state: ConditionState; condition: string | null } {
  const note = conditionOf(kind, key, appliesTo);
  // Step 7 item 3: an "except ..." phrase that names an engine code, a size or several things. A car the phrase
  // excludes — or cannot prove — is not this figure's.
  const exc = conditionExcTokens(note);
  if (exc.length && !conditionExcKeepsCar(exc, car)) return { state: "other", condition: null };
  const usable = note != null && !conditionIsUnusable(note);
  const narrows = usable ? conditionNarrowParts(note) : [];
  const option = usable ? conditionOptionPart(note) : null;
  // C4c-9: a clutch-fluid figure belongs to the cars with a manual gearbox, whether or not the page named a condition.
  const clutch = (): { state: ConditionState; condition: string | null } => {
    const gear = gearboxOfCar(car);
    if (gear === "manual") return { state: "base", condition: null };
    if (gear === "auto") return { state: "other", condition: null };
    return { state: "option", condition: "gearbox_manual" };
  };
  if (!usable) {
    if (specKey === "clutch_fluid") return clutch();
    return { state: "base", condition: null };
  }
  let narrowOption: string | null = null;
  for (const part of narrows) {
    const state = partState(part, car);
    if (state === "other") return { state: "other", condition: null };
    if (state === "option" && !narrowOption) narrowOption = part.code;
  }
  if (option) {
    // The option word is the figure's condition. A "without / except X" remark is the base figure (C4c-1).
    return option.negated ? { state: "base", condition: null } : { state: "option", condition: option.code };
  }
  // C4c-9: a clutch-fluid figure with no gearbox word of its own belongs to the manual cars.
  if (specKey === "clutch_fluid" && !narrows.some((part) => /^gearbox_/.test(part.code))) return clutch();
  if (narrowOption) return { state: "option", condition: narrowOption };
  return { state: "base", condition: null };
}

/**
 * 7 Dec 2026: TRUE when the remark names at least one narrowing thing (Diesel, 4WD, an engine code ...), names no option,
 * and the catalogue PROVES the car is every one of them. Such a figure is the car's own; a plain figure of the same
 * book with no words beside it (a page heading the reader dropped) gives way to it.
 */
export function conditionProvesCar(
  kind: string,
  key: string,
  appliesTo: string | null | undefined,
  car: ConditionCarLike,
): boolean {
  const note = conditionOf(kind, key, appliesTo);
  if (note == null || conditionIsUnusable(note)) return false;
  if (conditionOptionPart(note)) return false;
  if (conditionExcTokens(note).length) return false;
  const narrows = conditionNarrowParts(note);
  return narrows.length > 0 && narrows.every((part) => partState(part, car) === "base");
}

/**
 * The condition an option figure is stored under for ONE car, or null when the figure is that car's base (its own row
 * decides the word, or there is no condition word). The mirror of private.mm_spec_condition_of.
 */
export function conditionForCar(
  kind: string,
  key: string,
  appliesTo: string | null | undefined,
  car: ConditionCarLike,
  specKey?: string | null,
): string | null {
  return conditionForCarState(kind, key, appliesTo, car, specKey).condition;
}

/**
 * The remark with the condition words taken out, so the rest of it can still place the cars ("Gasoline, with rear
 * heater" leaves "Gasoline"; "Cold climate specification vehicles" leaves nothing, i.e. every car the book covers).
 *
 * Keep in step with the word rules above: every word a rule consumes must go.
 */
export function withoutConditionWords(kind: string, key: string, printed: string | null | undefined): string {
  let s = String(printed ?? "");
  let gearboxWord = false;
  for (const rule of CONDITION_WORD_RULES) {
    if (rule.code.startsWith("gearbox_") && new RegExp(rule.words.source, "i").test(s)) gearboxWord = true;
    // The rules are written for the lower-cased text; on the printed text the same spellings appear, so the case is
    // folded rather than the text rewritten (an engine code keeps its letters for the placement rule).
    const flags = `${rule.words.flags}${rule.words.flags.includes("i") ? "" : "i"}${rule.words.flags.includes("g") ? "" : "g"}`;
    s = s.replace(new RegExp(rule.words.source, flags), " ");
  }
  // "Manual transmission, with rear heater" leaves the noun the gearbox word was written with; it names no car either.
  if (gearboxWord) s = s.replace(/\b(?:transmission|transaxle|gearbox|drivetrain)\b/gi, " ");
  return s.replace(/\s+/g, " ").replace(/\s+([,;])/g, "$1").replace(/^[\s,;]+|[\s,;]+$/, "").trim();
}

/** What `placeCondition` answers: the shape manualPlacement.ts reads as `PlaceCondition` (that type is the package's). */
type PlaceConditionAnswer = {
  note: string;
  /** The remark with every condition word taken out: the rest of it still places the cars. */
  stripped: string | null;
  /** For a drive / gearbox / turbo / fuel word: the cars whose own row names the opposite figure (never this figure's). */
  otherCars?: string[];
  /** C4c-10: said instead of "Roam cannot tell which cars" when the narrowing left no car at all. */
  noCarsNote?: string;
};

/**
 * C4c-10: the plain sentence for a narrowing that left no car. It names the word the page printed ("no diesel
 * version"), never "cannot tell which cars".
 */
export function noCarsForWordNote(word: string, why?: string | null): string {
  const w = String(word ?? "").trim();
  const tail = why ? ` ${why}` : "";
  return `The cars this book covers have no ${w} version, so no car is ticked.${tail}`;
}

/**
 * What the placement rule needs to know about a value's condition, or null when the page named none.
 */
export function placeCondition(
  kind: string,
  key: string,
  appliesTo: string | null | undefined,
  cars: readonly ConditionCarLike[],
  specKey?: string | null,
): PlaceConditionAnswer | null {
  const note = conditionOf(kind, key, appliesTo);
  if (!note) return null;
  const unusable = conditionIsUnusable(note);
  const narrows = conditionNarrowParts(note);
  let otherCars: string[] = [];
  let noCarsNote: string | undefined;
  if (!unusable) {
    const excluded = new Set<string>();
    for (const part of narrows) {
      for (const car of cars) if (partState(part, car) === "other") excluded.add(car.id);
    }
    // Step 7 item 3: a car an "except" phrase excludes (or cannot prove) is not ticked either.
    const exc = conditionExcTokens(note);
    if (exc.length) {
      for (const car of cars) if (!conditionExcKeepsCar(exc, car)) excluded.add(car.id);
    }
    otherCars = cars.filter((car) => excluded.has(car.id)).map((car) => car.id);
    // C4c-10: when the narrowing leaves no car at all, the sentence names the word that turned them away.
    const first = narrows.find((part) => cars.length > 0 && cars.every((car) => partState(part, car) === "other"));
    if (first) noCarsNote = noCarsForWordNote(specConditionWord(first.code));
  }
  return { note, stripped: withoutConditionWords(kind, key, appliesTo), otherCars, noCarsNote };
}

// ---------------------------------------------------------------------------
// The one mapping, built
// ---------------------------------------------------------------------------

type RawHit = { code: string; family: ConditionFamily; pos: number; pri: number; negated: boolean; usable: boolean };

/**
 * The one mapping: the printed words of a remark onto the fixed list.
 *
 * Returns `null` when no condition word is present (or when the remark only says "with" nothing Roam records).
 * Otherwise every word the page printed, narrow words first and then the one option word, joined with `+`. A word
 * prefixed `!` is one the page said "without / except"; a note prefixed `?` means the value waits — the remark names
 * two option words and Roam must not pick one. Step 5b: an option word is an option on every key, a tyre row's own
 * position word is dropped, and the words left over that map to no car field become `printed_option`.
 */
export function conditionOf(kind: string, key: string, appliesTo: string | null | undefined): ConditionNote | null {
  // Step 5b item 5: a tyre row's label that repeats its own key ("Front" on tyre:front) names the row, not a car.
  const raw = withoutTyrePositionWord(kind, key, appliesTo);
  // Step 7 item 3: the phrase boundaries are read on a text with the printed text's own length, so a negation can be
  // cut out by offset and an engine code ("2NR-FKE") is still one token.
  const b = conditionBoundaryText(raw);
  if (b.trim() === "") return null;
  const hits: RawHit[] = [];
  for (let pri = 0; pri < CONDITION_WORD_RULES.length; pri += 1) {
    const rule = CONDITION_WORD_RULES[pri];
    const re = new RegExp(rule.words.source, rule.words.flags.includes("g") ? rule.words.flags : `${rule.words.flags}g`);
    const m = re.exec(b);
    if (!m || m.index == null) continue;
    hits.push({
      code: rule.code,
      family: specConditionOfCode(rule.code)?.family ?? "option",
      pos: m.index,
      pri,
      negated: false,
      usable: conditionQualifies(rule.code, kind, key),
    });
  }

  // Step 7 item 3: every "except / without / no / not / non" owns the phrase after it, and that phrase ends at the next
  // comma, semicolon, colon or bracket. Nothing outside the phrase is changed by it. This runs even when the remark
  // carries no word of the list, because a phrase may name an engine code or a size on its own ("Except 1.5L").
  const consumed = new Set<string>();
  const exc: ConditionExcToken[] = [];
  for (const phrase of negationPhrases(b)) {
    const rawPhrase = raw.slice(phrase.start, phrase.end);
    const things = phraseThings(rawPhrase);
    if (things.market) continue; // a note about the book's market (the market gate decides), not a car word
    const inside = hits.filter(
      (h) => h.pos >= phrase.start && h.pos < phrase.end && !consumed.has(`${h.code}@${h.pos}`) && !h.negated,
    );
    const conditions = [...new Set(inside.map((h) => h.code))];

    // "without differential lock and LSD" is one phrase about one part: the differential lock's base figure.
    if (conditions.length === 2 && conditions.includes("diff_lock") && conditions.includes("lsd")) {
      for (const hit of inside) {
        if (hit.code === "diff_lock") hit.negated = true;
        else consumed.add(`${hit.code}@${hit.pos}`);
      }
      continue;
    }

    if (!conditions.length && !things.engines.length && !things.sizes.length) continue;

    if (conditions.length >= 2 || things.engines.length > 0 || things.sizes.length > 0) {
      // More than one thing: only a car that is ALL of them is excluded (Step 7 item 3). The words inside the phrase
      // are the phrase's, never this figure's own narrowing words.
      for (const hit of inside) consumed.add(`${hit.code}@${hit.pos}`);
      for (const code of conditions) exc.push({ kind: "condition", code });
      for (const code of things.engines) exc.push({ kind: "engine", code });
      for (const litres of things.sizes) exc.push({ kind: "size", litres });
    } else if (inside.length) {
      // One word: it is the base figure's word ("without LSD", "except cold climate specification").
      inside[0].negated = true;
    }
  }

  if (!hits.length && !exc.length) {
    // Step 5b item 4: a remark with no word of the list still names its option ("RC grade", "Van, unloaded").
    if (!conditionHasNegation(b) && conditionLateWords(kind, key, appliesTo)) return "printed_option";
    return null;
  }
  const live = hits.filter((h) => !consumed.has(`${h.code}@${h.pos}`));

  // A word Roam knows but cannot use on this figure's key: the value waits, and the note names the word(s).
  const unusable = [...new Set(live.filter((h) => !h.usable).sort((a, b) => a.pri - b.pri).map((h) => h.code))];
  if (unusable.length) return `?${unusable.join("+")}`;

  // Two option words on one figure: Roam must not pick one (C4c-8). "Differential lock and LSD" is one phrase about
  // one part, so that pair is read as the differential lock alone.
  let options = live.filter((h) => h.family === "option").sort((a, b) => a.pri - b.pri);
  if (options.length === 2 && options[0].code === "diff_lock" && options[1].code === "lsd") options = [options[0]];
  // Batch C3 (6 Dec, the book is the law): two option words on one figure ("without rear heater, cold-climate vehicle
  // with power heater") no longer wait. The figure is ONE option the page prints by name: `printed_option`, labelled
  // with the book's own words, on the cars the rest of the remark places. Roam never picks one of the two words.
  const option: RawHit | null = options.length > 1
    ? { code: "printed_option", family: "option", pos: options[0].pos, pri: CONDITION_WORD_RULES.length, negated: false, usable: true }
    : options[0] ?? null;

  // Two narrow words that contradict each other ("A/T … M/T") narrow nothing: the car cannot be both.
  let narrows = live.filter((h) => h.family === "narrow").sort((a, b) => a.pri - b.pri);
  const codes = new Set(narrows.map((h) => h.negated ? `!${h.code}` : h.code));
  if (codes.has("gearbox_automatic") && codes.has("gearbox_manual")) {
    narrows = narrows.filter((h) => h.code !== "gearbox_automatic" && h.code !== "gearbox_manual");
  }
  if (codes.has("drive_4wd") && codes.has("drive_2wd")) {
    narrows = narrows.filter((h) => h.code !== "drive_4wd" && h.code !== "drive_2wd");
  }
  if (codes.has("fuel_diesel") && codes.has("fuel_gasoline")) {
    narrows = narrows.filter((h) => h.code !== "fuel_diesel" && h.code !== "fuel_gasoline");
  }

  const parts = [...narrows, option].filter((h): h is RawHit => h != null);
  let note = parts.map((h) => `${h.negated ? "!" : ""}${h.code}`).join("+");
  // Step 5b item 4: the words left over name the option the page prints, never a reason to wait. They only become the
  // option when the page named no option word of its own, and a "without / except" remark keeps the base meaning (its
  // placement rule keeps waiting on it: which cars lack the thing is not proved).
  if (!option && !conditionHasNegation(b) && conditionLateWords(kind, key, appliesTo)) {
    return note ? `${note}+printed_option` : "printed_option";
  }
  // Step 7 item 3: the "except ..." phrase, for the car-by-car answer (conditionExcKeepsCar). The tokens are sorted
  // so the note is the same string every time (the SQL keeps them with ORDER BY x).
  if (exc.length) {
    const tokens = [...new Set(exc.map((t) => excTokenText(t)))].sort();
    note = [note, `exc:${tokens.join("~")}`].filter(Boolean).join("+");
  }
  if (!note) return null;
  return note;
}

/** One `exc:` token as written in a note. */
function excTokenText(token: ConditionExcToken): string {
  if (token.kind === "condition") return `c:${token.code}`;
  if (token.kind === "engine") return `e:${token.code}`;
  return `s:${token.litres}`;
}


/**
 * The real spellings this build was checked against (3 Dec 2026, live): the shared table of C4c-1 and C4c-8. `null`
 * means "no condition word", `!x` the base figure ("without x"), `?x` a word Roam knows but this figure's key cannot
 * carry, and `a+b` two words on one figure (the narrowing word first, then the option word). The key each row was
 * checked on is beside it, because the same word can qualify one key and not another.
 *
 * Asserted here, in supabase/tests/mm_step4c_CHECK.sql, in supabase/tests/mm_step4d_CHECK.sql and by the parity test
 * between them.
 */
export const SPEC_CONDITION_SPELLINGS: readonly { kind: string; key: string; printed: string; code: string | null }[] = [
  // --- cold climate -------------------------------------------------------------------------------------
  { kind: "fluid", key: "washer_capacity_l", printed: "Cold climate specification vehicles", code: "cold_climate" },
  { kind: "fluid", key: "washer_capacity_l", printed: "Cold climate specification", code: "cold_climate" },
  { kind: "fluid", key: "washer_capacity_l", printed: "Cold climate specification vehicle", code: "cold_climate" },
  { kind: "fluid", key: "washer_capacity_l", printed: "Cold region specification", code: "cold_climate" },
  { kind: "fluid", key: "washer_capacity_l", printed: "Cold region specification vehicles", code: "cold_climate" },
  { kind: "fluid", key: "washer_capacity_l", printed: "Cold area specification", code: "cold_climate" },
  { kind: "fluid", key: "washer_capacity_l", printed: "Cold-climate specification vehicles", code: "cold_climate" },
  { kind: "fluid", key: "washer_capacity_l", printed: "Except cold climate specification vehicles", code: "!cold_climate" },
  { kind: "fluid", key: "washer_capacity_l", printed: "Except cold region specification", code: "!cold_climate" },
  { kind: "fluid", key: "washer_capacity_l", printed: "Except cold area specification", code: "!cold_climate" },
  { kind: "fluid", key: "washer_capacity_l", printed: "Except cold-climate specification vehicles", code: "!cold_climate" },
  { kind: "fluid", key: "washer_capacity_l", printed: "Except cold climate specification", code: "!cold_climate" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "Gasoline engine, cold-climate specification", code: "fuel_gasoline+cold_climate" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "Gasoline engine, except cold-climate specification", code: "fuel_gasoline+!cold_climate" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "Gasoline engine, cold climate specification", code: "fuel_gasoline+cold_climate" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "Gasoline engine, except cold climate specification", code: "fuel_gasoline+!cold_climate" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "Cold climate specification vehicle", code: "cold_climate" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "Except cold climate specification vehicle", code: "!cold_climate" },
  // --- rear heater / rear air conditioner -------------------------------------------------------------
  { kind: "fluid", key: "coolant_capacity_l", printed: "Gasoline, with rear heater", code: "fuel_gasoline+rear_heater" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "Gasoline, without rear heater", code: "fuel_gasoline+!rear_heater" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "Diesel, with rear heater", code: "fuel_diesel+rear_heater" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "Diesel, without rear heater", code: "fuel_diesel+!rear_heater" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "with rear heater", code: "rear_heater" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "with rear heater, M/T", code: "gearbox_manual+rear_heater" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "without rear heater, A/T", code: "gearbox_automatic+!rear_heater" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "A/T, without rear heater", code: "gearbox_automatic+!rear_heater" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "M/T, with rear heater", code: "gearbox_manual+rear_heater" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "T/M, without rear heater", code: "!rear_heater" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "Automatic transmission, without rear heater, turbo", code: "gearbox_automatic+turbo+!rear_heater" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "Automatic transmission, with rear heater, except turbo", code: "gearbox_automatic+!turbo+rear_heater" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "Except turbo, A/T, with rear heater", code: "gearbox_automatic+!turbo+rear_heater" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "With rear auto air conditioner", code: "rear_heater" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "Without rear auto air conditioner", code: "!rear_heater" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "with rear air conditioner", code: "rear_heater" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "without rear air conditioner", code: "!rear_heater" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "With rear air conditioning", code: "rear_heater" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "Without rear air conditioning", code: "!rear_heater" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "Gasoline engine, with rear air conditioner", code: "fuel_gasoline+rear_heater" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "Gasoline engine, without rear air conditioner", code: "fuel_gasoline+!rear_heater" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "With heater, cold-climate vehicle without power heater", code: "cold_climate" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "With rear automatic air conditioning", code: "rear_heater" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "without rear automatic air conditioning", code: "!rear_heater" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "Cold-climate vehicle without power heater", code: "cold_climate" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "Cold-climate vehicle with power heater", code: "cold_climate" },
  // --- rear wiper: washer only; on a tyre it maps to nothing -------------------------------------------
  { kind: "fluid", key: "washer_capacity_l", printed: "With rear wiper", code: "rear_wiper" },
  { kind: "fluid", key: "washer_capacity_l", printed: "Without rear wiper", code: "!rear_wiper" },
  { kind: "fluid", key: "washer_capacity_l", printed: "with rear wiper", code: "rear_wiper" },
  { kind: "fluid", key: "washer_capacity_l", printed: "without rear wiper", code: "!rear_wiper" },
  { kind: "fluid", key: "washer_capacity_l", printed: "With rear wiper (G's)", code: "rear_wiper" },
  { kind: "fluid", key: "washer_capacity_l", printed: "With rear wiper (except G's)", code: "rear_wiper" },
  { kind: "fluid", key: "washer_capacity_l", printed: "With rear wiper (GR SPORT)", code: "rear_wiper" },
  { kind: "tyre", key: "front", printed: "With rear wiper, standard tyre", code: "rear_wiper" },
  { kind: "tyre", key: "spare", printed: "With rear wiper, emergency tyre", code: "rear_wiper" },
  { kind: "fuel", key: "fuel_tank_capacity", printed: "With rear wiper", code: "rear_wiper" },
  // --- LSD and the differential lock -------------------------------------------------------------------
  { kind: "fluid", key: "differential_oil_grade", printed: "Rear differential, with LSD", code: "lsd" },
  { kind: "fluid", key: "differential_oil_grade", printed: "Rear differential, without LSD", code: "!lsd" },
  { kind: "fluid", key: "differential_oil_grade", printed: "Rear, with LSD", code: "lsd" },
  { kind: "fluid", key: "differential_oil_grade", printed: "Rear, without differential lock and LSD", code: "!diff_lock" },
  { kind: "fluid", key: "differential_oil_grade", printed: "With LSD", code: "lsd" },
  { kind: "fluid", key: "differential_oil_grade", printed: "Without LSD, 4WD", code: "drive_4wd+!lsd" },
  { kind: "fluid", key: "differential_oil_grade", printed: "Without LSD, FR", code: "drive_2wd+!lsd" },
  { kind: "fluid", key: "differential_oil_capacity_l", printed: "Rear, with torque-sensing LSD", code: "lsd" },
  { kind: "fluid", key: "differential_oil_capacity_l", printed: "Rear, with differential lock", code: "diff_lock" },
  { kind: "fluid", key: "differential_oil_capacity_l", printed: "Rear differential, with LSD, standard", code: "lsd" },
  { kind: "fluid", key: "differential_oil_capacity_l", printed: "Rear differential, with LSD, wide", code: "lsd" },
  { kind: "fluid", key: "differential_oil_capacity_l", printed: "Rear differential, without LSD, 4WD, standard", code: "drive_4wd+!lsd" },
  { kind: "fluid", key: "differential_oil_capacity_l", printed: "Rear differential, without LSD, FR, wide", code: "drive_2wd+!lsd" },
  { kind: "fluid", key: "differential_oil_capacity_l", printed: "Rear differential, LSD, FR", code: "drive_2wd+lsd" },
  { kind: "fluid", key: "differential_oil_capacity_l", printed: "Rear, normal", code: null },
  { kind: "fluid", key: "differential_oil_capacity_l", printed: "Rear", code: null },
  // --- the drive (C4c-3 narrows by the car's own row) --------------------------------------------------
  { kind: "fluid", key: "engine_oil_capacity_l", printed: "FR", code: "drive_2wd" },
  { kind: "fuel", key: "fuel_tank_capacity", printed: "2WD", code: "drive_2wd" },
  { kind: "fuel", key: "fuel_tank_capacity", printed: "4WD", code: "drive_4wd" },
  { kind: "fluid", key: "differential_oil_capacity_l", printed: "4WD, wide body", code: "drive_4wd+printed_option" },
  { kind: "fluid", key: "differential_oil_capacity_l", printed: "FR, wide body", code: "drive_2wd+printed_option" },
  { kind: "fluid", key: "differential_oil_capacity_l", printed: "4WD, standard body, rear differential", code: "drive_4wd+printed_option" },
  { kind: "fluid", key: "transfer_oil_capacity_l", printed: "Dynamic Torque Control 4WD", code: "drive_4wd+printed_option" },
  { kind: "fluid", key: "transfer_oil_capacity_l", printed: "Dynamic Torque Vectoring AWD", code: "drive_4wd+printed_option" },
  { kind: "fuel", key: "fuel_tank_capacity", printed: "F/F", code: "drive_2wd" },
  // --- the gearbox --------------------------------------------------------------------------------------
  { kind: "fluid", key: "transmission_fluid_capacity_l", printed: "manual", code: "gearbox_manual" },
  { kind: "fluid", key: "transmission_fluid", printed: "automatic", code: "gearbox_automatic" },
  { kind: "fluid", key: "transmission_fluid", printed: "automatic (CVT)", code: "gearbox_automatic" },
  { kind: "fluid", key: "transmission_fluid_capacity_l", printed: "1NZ-FE, automatic", code: "gearbox_automatic" },
  { kind: "fluid", key: "transmission_fluid_capacity_l", printed: "1NZ-FE, manual", code: "gearbox_manual" },
  { kind: "fluid", key: "transmission_fluid_capacity_l", printed: "Manual transmission, with LSD", code: "gearbox_manual+lsd" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "Manual transmission, without rear heater", code: "gearbox_manual+!rear_heater" },
  { kind: "fluid", key: "engine_oil_capacity_l", printed: "6-SPEED AUTOMATIC GEARBOX", code: "gearbox_automatic" },
  { kind: "fluid", key: "transmission_fluid_capacity_l", printed: "Manual transaxle (including differential)", code: "gearbox_manual" },
  // --- turbo and fuel ------------------------------------------------------------------------------------
  { kind: "fluid", key: "engine_oil_capacity_l", printed: "Turbo", code: "turbo" },
  { kind: "fluid", key: "engine_oil_capacity_l", printed: "Except turbo", code: "!turbo" },
  { kind: "fluid", key: "engine_oil_grade", printed: "Diesel, JASO DL-1", code: "fuel_diesel" },
  { kind: "fluid", key: "engine_oil_grade", printed: "Gasoline, 0W-20", code: "fuel_gasoline" },
  // --- a tyre's load -------------------------------------------------------------------------------------
  { kind: "tyre", key: "rear", printed: "Long van, Just Low, full load", code: "full_load" },
  { kind: "tyre", key: "rear", printed: "Long van, except Just Low, Super GL, full load", code: "full_load" },
  { kind: "tyre", key: "rear", printed: "Long van, 4WD, Deluxe, full load", code: "drive_4wd+full_load" },
  { kind: "tyre", key: "rear", printed: "Long van, Just Low, light load", code: "printed_option" },
  { kind: "tyre", key: "rear", printed: "Van, unloaded", code: "printed_option" },
  // --- the word is known, but the figure is not one it can qualify ---------------------------------------
  { kind: "fluid", key: "transmission_fluid_capacity_l", printed: "LSD equipped", code: "lsd" },
  { kind: "fluid", key: "brake_fluid", printed: "Clutch (manual transmission)", code: "gearbox_manual" },
  { kind: "tyre", key: "rear", printed: "1.5L gasoline FF automatic, 100 kg or more load (or 4 or more passengers)", code: "gearbox_automatic+drive_2wd+fuel_gasoline" },
  // --- no condition word at all --------------------------------------------------------------------------
  { kind: "fluid", key: "engine_oil_capacity_l", printed: "1NZ-FE", code: null },
  { kind: "fluid", key: "coolant_capacity_l", printed: "1NZ-FE, automatic", code: "gearbox_automatic" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "Standard vehicle, without heater", code: null },
  { kind: "fluid", key: "washer_capacity_l", printed: "RC grade", code: "printed_option" },
  { kind: "fluid", key: "washer_capacity_l", printed: "Without steering heater", code: null },
  { kind: "fluid", key: "coolant_capacity_l", printed: "Engine, concentration 50% (-35°C)", code: null },
  // --- Step 5b item 2: a bulb's own printed note is part of its remark ------------------------------------
  { kind: "bulb", key: "headlamp", printed: "Headlamp, 12V (gasoline/LPG)", code: "fuel_gasoline" },
  { kind: "bulb", key: "headlamp", printed: "Headlamp, 12V (gasoline, LPG)", code: "fuel_gasoline" },
  { kind: "bulb", key: "headlamp", printed: "Headlamp, 24V (diesel)", code: "fuel_diesel" },
  { kind: "bulb", key: "headlamp", printed: "Headlamp, halogen", code: "lamp_type" },
  { kind: "bulb", key: "headlamp", printed: "Headlamp, LED", code: "lamp_type" },
  { kind: "bulb", key: "headlamp", printed: "Headlamp, discharge (HID)", code: "lamp_type" },
  { kind: "bulb", key: "front_turn_signal", printed: "Front turn signal, 12V (gasoline/LPG)", code: "fuel_gasoline" },
  // --- Step 5b item 3: an option word is an option on any key ---------------------------------------------
  { kind: "tyre", key: "front", printed: "Front, with rear wiper", code: "rear_wiper" },
  { kind: "fuel", key: "fuel_tank_capacity", printed: "With LSD", code: "lsd" },
  // --- Step 5b item 5: the position word that repeats the tyre key is dropped ------------------------------
  { kind: "tyre", key: "front", printed: "Front", code: null },
  { kind: "tyre", key: "rear", printed: "Rear, normal", code: null },
  { kind: "tyre", key: "spare", printed: "Spare", code: null },
  // --- Step 5b item 4: the words left over are the option the page prints ----------------------------------
  // Step 5b item 4: the narrowing word still narrows first (FR = 2WD), and `full load` is the option the words name.
  { kind: "tyre", key: "rear", printed: "Long van, FR, Just Low, full load", code: "drive_2wd+full_load" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "With steering heater", code: "printed_option" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "With steering heater, 4WD", code: "drive_4wd+printed_option" },
  { kind: "fluid", key: "coolant_capacity_l", printed: "Sub-radiator", code: "printed_option" },
] as const;
