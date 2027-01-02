/**
 * Step 6b — DOC-06: reading the values out of an owner's manual page.
 *
 * A Japanese owner's manual prints almost no service intervals; its value is the specifications chapter —
 * capacities, grades, tyre pressures, battery size, bulbs. So an owner's-manual page is read with this prompt
 * instead of the interval prompt, and it answers with two lists:
 *   - `specs`: one value per row, with the page's own remark that says which cars it fits ("4WD", "Turbo",
 *     "with the electric parking brake"),
 *   - `intervals`: any replacement interval the page prints (tyre rotation, cabin filter). Those become the same
 *     draft rules a maintenance sheet produces.
 *
 * Every value keeps the shape it was printed in, and every key is one Roam already knows: a made-up key would be
 * a value with nowhere to live, which is the problem this step exists to fix. Anything that does not fit is
 * dropped and counted — never guessed at.
 */
import type { ManualRowConfidence, ParsedManualRow } from "./maintenance_manual_prompt.ts";
import { parseManualPage } from "./maintenance_manual_prompt.ts";
import { reserveTankNote, specLabelFor, specLabelKey, tyreSizeText, withoutTyreSize } from "./maintenance_manual_item.ts";
import {
  BULB_POSITIONS,
  BULB_POSITION_GROUPS,
  bulbFittingWords,
  bulbPosition,
  bulbPositionName,
} from "./bulb_position.ts";

export const SPEC_KINDS = ["fluid", "tyre", "battery", "bulb", "fuel"] as const;
export type SpecKind = (typeof SPEC_KINDS)[number];

/**
 * Step 4b / G9-3: the fixed lamp list, said out loud to the reader. It is the same list the database files a bulb
 * under (public.bulb_position) and the same code the value is compared by, so the reader is never asked to invent a
 * lamp name and a lamp it does not know is kept as printed instead of being bent onto the nearest one.
 */
export const BULB_POSITION_LINES: string[] = [
  "  Lamp positions Roam knows (one lamp is one of these; the page's own words are kept beside it):",
  ...BULB_POSITION_GROUPS.map(
    (g) =>
      `    ${g.label}: ` +
      BULB_POSITIONS.filter((p) => p.group === g.group)
        .map((p) => bulbPositionName(p.code))
        .join(" / "),
  ),
  "  A lamp that is none of these keeps the page's own words and waits for a person. Never rename it to the nearest one.",
];

/** The numeric columns the catalogue already has, so these are written to the car itself. */
export const CATALOGUE_COLUMN_KEYS = [
  "engine_oil_capacity_l",
  "coolant_capacity_l",
  "fuel_tank_capacity",
] as const;

/**
 * The keys a page may name. This is the spec_key table plus the three catalogue columns: a key outside this list
 * has no home in Roam, so it is dropped rather than stored in a column nobody reads.
 *
 * BU-ENG-76 (docs/manuals-self-running-audit.md S2): the coolant circuits a hybrid or a turbo car prints beside the
 * engine's own are keys too — the power control unit / inverter's, the intercooler's and the fuel-cell stack's. They
 * already exist in the live `spec_key` table, and `specKeyFor` routes a coolant row to them, so one key never holds two
 * systems.
 */
export const SPEC_KEYS = new Set([
  // the three catalogue columns
  "engine_oil_capacity_l",
  "coolant_capacity_l",
  "fuel_tank_capacity",
  // BU-ENG-76: the other coolant circuits, each its own key
  "hybrid_coolant_capacity_l",
  "intercooler_coolant_capacity_l",
  "fc_stack_coolant_capacity_l",
  // G3: the six fluid keys
  "transmission_fluid_capacity_l",
  "transfer_oil_grade",
  "transfer_oil_capacity_l",
  "differential_oil_grade",
  "differential_oil_capacity_l",
  "washer_capacity_l",
  // C4c-4: the four systems that used to have no key of their own.
  "differential_front_oil_capacity_l",
  "differential_front_oil_grade",
  "clutch_fluid",
  "transmission_total_capacity_l",
  "transfer_total_capacity_l",
  "power_steering_fluid",
  // keys that already existed
  "engine_oil_capacity_with_filter_l",
  "engine_oil_grade",
  "coolant_type",
  "transmission_fluid",
  "washer_fluid",
  "brake_fluid",
  "fuel_grade",
  "battery_jis",
  "battery_type",
  "tire_size",
]);

/** A tyre position, as the tyre table and the screens use it. */
export const TYRE_POSITIONS = ["front", "rear", "spare"] as const;

export type ParsedSpecRow = {
  kind: SpecKind;
  key: string;
  value: Record<string, unknown>;
  /** The page's remark that decides which cars the value fits, or null. */
  appliesTo: string | null;
  confidence: ManualRowConfidence;
  /**
   * Plan T (7 Dec): the exact words the page prints for this value, in the book's own language, and those words in
   * English (null when the book is already English). Evidence for the owner only: nothing places or decides by them.
   */
  printed?: string | null;
  printedEn?: string | null;
  /** The car name(s) printed at the head of the sheet this value is on ("Stepwgn Spada"), or null when it names none. */
  sheetCars?: string[] | null;
};

export type ParsedSpecPage = {
  rows: ParsedSpecRow[];
  /** Intervals the page also prints (tyre rotation, cabin filter), read by the interval reader's own parser. */
  intervals: ParsedManualRow[];
  /**
   * Step 5a item 2: the 型式 / model-code rows the page prints (code, engine, drive, gearbox, fuel), with the PDF page.
   * The worker keeps them on the book (`maintenance_manual_type_codes_save`), so a book whose cover prints no model
   * code has its codes after its own pages are read.
   */
  typeCodes: ParsedTypeCode[];
  /** Rows the model returned that could not be used. */
  dropped: number;
};

/** One 型式 / model-code row a page printed. */
export type ParsedTypeCode = {
  /** The printed code, upper-cased ("NCP58G", "KDH201V"). */
  code: string;
  /** The engine code printed beside it, or null. */
  engine: string | null;
  /** Step D (D-5): the engine size the SAME printed row names (排気量), in cc, or null. */
  engineCc: number | null;
  /** The drive word printed for it ("2WD" / "4WD"), or null. */
  drive: string | null;
  /** The gearbox printed for it ("at" / "mt" / "cvt"), or null. */
  gearbox: string | null;
  /** The fuel word exactly as printed (ガソリン, ディーゼル, LPG, hybrid…), or null. The engine-type proof needs it. */
  fuel: string | null;
  /** The PDF page this row was printed on. */
  page: number;
  /**
   * Batch C: the row's body / frame words in English, one phrase each ("bus", "short frame"), as the book's 車両形状 /
   * body column prints them. Empty when the row prints none.
   */
  body?: string[];
  /** Batch C: the grade the row prints (G, X, DX), or null. */
  grade?: string | null;
};

/** A 型式 table has a dozen rows; a bigger answer is a confused read. */
export const MAX_TYPE_CODES_PER_PAGE = 24;

/** A specifications page prints a dozen values; a bigger answer is a confused read. */
export const MAX_SPEC_ROWS_PER_PAGE = 120;
const MAX_APPLIES_TO = 80;

function textOf(value: unknown, max = 120): string {
  if (value == null) return "";
  if (typeof value === "number") return String(value);
  return String(value).replace(/\s+/g, " ").trim().slice(0, max);
}

function cleanAppliesTo(value: unknown): string | null {
  const t = textOf(value, MAX_APPLIES_TO);
  if (!t || /^(null|none|n\/?a|-+|—)$/i.test(t)) return null;
  return t;
}

/** Plan T: the printed words of a value (≤ 300 characters), or null when the reader gave none. */
export const MAX_PRINTED_TEXT = 300;
export function printedTextOf(value: unknown): string | null {
  const t = textOf(value, MAX_PRINTED_TEXT);
  if (!t || /^(null|none|n\/?a|-+|—)$/i.test(t)) return null;
  return t;
}

/** The car names at the head of the page's sheet. A book prints one or two; anything longer is not a name. */
function sheetCarsOf(value: unknown): string[] | null {
  // "ステップワゴン／ステップワゴン スパーダ" is two cars: kept as one name it would read as the Spada's sheet alone.
  const list = (Array.isArray(value) ? value : [value])
    .flatMap((v) => String(v ?? "").split(/[\n/／、,，&＆+＋・]|\s(?:and|と|及び|および)\s/))
    .map((v) => textOf(v, 60)).filter((v) => v.length >= 2 && !/^(null|none|n\/?a|-+|—)$/i.test(v));
  return list.length ? [...new Set(list)].sort().slice(0, 4) : null;
}

function confidenceOf(value: unknown): ManualRowConfidence {
  const t = String(value ?? "").trim().toLowerCase();
  if (t === "high" || t === "medium" || t === "low") return t;
  return "low";
}

function numberOrNull(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(/[^0-9.\-]/g, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** A fluid, fuel or battery value: one main figure plus what it is in. */
function scalarValue(raw: Record<string, unknown>): Record<string, unknown> | null {
  const main = raw.value ?? raw.litres ?? raw.liters ?? raw.capacity ?? raw.grade ?? raw.size ?? raw.spec;
  const text = textOf(main, 80);
  if (!text) return null;

  const out: Record<string, unknown> = { value: text };
  const unit = textOf(raw.unit, 20);
  if (unit) out.unit = unit;
  const note = textOf(raw.note, 200);
  if (note) out.note = note;
  const also = raw.also ?? raw.alternatives ?? raw.acceptable;
  if (Array.isArray(also) && also.length) {
    const list = also.map((v) => textOf(v, 60)).filter(Boolean);
    if (list.length) out.also = list;
  }
  // "3.1 L with filter" is a different key, not a note on 2.9 L; keep it if the page printed both.
  const withFilter = numberOrNull(raw.with_filter ?? raw.withFilter);
  if (withFilter != null) out.with_filter = withFilter;

  return out;
}

function tyreValue(raw: Record<string, unknown>): Record<string, unknown> | null {
  const size = textOf(raw.size, 40);
  if (!size) return null;
  const out: Record<string, unknown> = { size };
  const load = textOf(raw.load_speed_index ?? raw.load_index ?? raw.loadSpeedIndex, 20);
  if (load) out.load_speed_index = load;
  const wheel = textOf(raw.wheel_size ?? raw.wheel, 20);
  if (wheel) out.wheel_size = wheel;
  const pressure = numberOrNull(raw.pressure_kpa ?? raw.pressure ?? raw.kpa);
  if (pressure != null) out.pressure_kpa = Math.round(pressure);
  if (raw.is_optional === true) out.is_optional = true;
  const note = textOf(raw.note, 200);
  if (note) out.note = note;
  return out;
}

/** A bulb key that is only the table's group word: `Interior`, `Exterior lamps`, `車内`, `車外` (BU-ENG-59). */
export function bulbGroupWord(key: string): boolean {
  return /^(?:vehicle\s+)?(?:interior|exterior|inside|outside|cabin|車内|車外)(?:\s+(?:lamps?|lights?|bulbs?))?$/i.test(String(key ?? "").trim());
}

/**
 * A remark that is itself a lamp position — `Room lamp`, `Front personal lamp`, `Ashtray illumination`, `ルームランプ` —
 * and not a version remark (`Diesel, fluorescent`, `Except LED type`, `Halogen headlamp vehicles`). Words in brackets
 * (`Room lamp (except LED type)`) are the lamp's own note and are not read as a version (BU-ENG-59).
 */
export function bulbLampName(remark: string): boolean {
  const text = String(remark ?? "").trim();
  if (!/lamp|light|illumination|ランプ|灯/i.test(text)) return false;
  const outside = text.replace(/[（(][^）)]*[）)]/g, " ");
  return !/vehicle|equipped|diesel|lpg|petrol|gasoline|hybrid|grade|model|\bexcept\b|\bwithout\b|\bwith\b|if equipped|車$/i.test(outside);
}

function bulbValue(raw: Record<string, unknown>): Record<string, unknown> | null {
  const ref = textOf(raw.bulb_ref ?? raw.bulb ?? raw.ref ?? raw.size, 40);
  const isLed = raw.is_led === true || /^(led)$/i.test(ref);
  const watts = textOf(raw.wattage_w ?? raw.watts ?? raw.wattage, 20);
  // One plain figure ("21", "21 W") is a number; a pair like "60/55" stays as printed (never 6055).
  const wattsNumber = watts && /^\s*\d+(?:\.\d+)?\s*W?\s*$/i.test(watts) ? numberOrNull(watts.replace(/[^0-9.]/g, "")) : null;

  // BU-ENG-57: a lamp position the page prints with NO bulb number is still a real row — and the figure these tables
  // do print is the wattage (the Raize book: `リヤ方向指示／非常点滅車 21 / 後退灯 16 / 番号灯 5 …`). Keep that figure as
  // `wattage_w` and leave `bulb_ref` empty; never write the word "Unknown", which throws the printed number away.
  // Step 4b / G9-3: `watts` and `wattage_w` are ONE field (`wattage_w`); the old spelling is still read.
  if (!ref && !isLed) {
    if (watts) return { wattage_w: wattsNumber ?? watts };
    return {
      grade_note: textOf(raw.grade_note ?? raw.note, 200) || "The page prints no bulb number or wattage for this lamp.",
    };
  }

  const out: Record<string, unknown> = { bulb_ref: ref || "LED" };
  if (isLed) out.is_led = true;
  if (watts) out.wattage_w = watts;
  const note = textOf(raw.grade_note ?? raw.note, 200);
  if (note) out.grade_note = note;
  return out;
}

/** The key a row carries: a spec_key, a tyre position, or the maker's own lamp position. */
function keyOf(kind: SpecKind, raw: Record<string, unknown>, fallback: string): string {
  const given = textOf(raw.key ?? raw.spec_key ?? raw.position ?? raw.name, 80);
  const candidate = given || fallback;
  if (kind === "fluid" || kind === "fuel" || kind === "battery") {
    return SPEC_KEYS.has(candidate) ? candidate : "";
  }
  if (kind === "tyre") {
    const position = candidate.toLowerCase();
    return (TYRE_POSITIONS as readonly string[]).includes(position) ? position : "";
  }
  // Step 4b / G9-2: a bulb keeps the maker's position wording here, and is filed under the fixed lamp list a few
  // lines below (`bulbPosition` -> the code, the printed words kept as `printed_name`). A wording Roam does not know
  // keeps its own words as the key, so the value is stored and waits instead of being guessed.
  return candidate.length >= 2 ? candidate : "";
}

/**
 * Step 5a item 2: the 型式 / model-code rows a specifications page prints, as the book keeps them. Only a row that
 * carries a real code (letters and digits together, like the catalogue's chassis_code) is kept; the words around it
 * never become a code. One printed build is one row (code + engine + drive), so a page read twice adds nothing.
 */
export function parseTypeCodes(raw: unknown, pageNo: number): ParsedTypeCode[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: ParsedTypeCode[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (out.length >= MAX_TYPE_CODES_PER_PAGE) break;
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    const code = textOf(row.code ?? row.model_code ?? row.chassis_code ?? row.type_code, 20).toUpperCase().replace(/\s+/g, "");
    // A 型式 code is letters and digits together: "NCP58G", "S710M". A bare word is never a code.
    if (!/^[A-Z0-9-]{2,20}$/.test(code) || !/[A-Z]/.test(code) || !/[0-9]/.test(code)) continue;
    const engine = textOf(row.engine ?? row.engine_code, 20).toUpperCase().replace(/\s+/g, "");
    // Step D (D-5): the engine size the SAME printed row names. cc; a printed litre figure ("1.5") becomes 1500.
    let engineCc = numberOrNull(row.engine_cc ?? row.engine_displacement_cc ?? row.engine_size);
    if (engineCc != null && engineCc < 100) engineCc = Math.round(engineCc * 1000);
    if (engineCc != null && (engineCc < 500 || engineCc > 8000)) engineCc = null;
    const rawDrive = textOf(row.drive ?? row.drivetrain, 12).toUpperCase();
    // Batch C: the book prints FF / FR / RR for a two-wheel-drive row; it is 2WD (it used to be dropped).
    const drive = /^(FF|FR|RR|MR)$/.test(rawDrive) ? "2WD" : rawDrive;
    const gearbox = textOf(row.gearbox ?? row.transmission, 12).toLowerCase();
    const bodyRaw = row.body_en ?? row.body;
    const body = [
      ...new Set(
        (Array.isArray(bodyRaw) ? bodyRaw : String(bodyRaw ?? "").split(/[,;/、]/))
          .map((w) => textOf(w, 40).toLowerCase().replace(/\s+/g, " ").trim())
          .filter((w) => /[a-z]/.test(w) && w.length >= 2),
      ),
    ].slice(0, 6);
    const grade = textOf(row.grade, 20) || null;
    // Batch C: short and long frame rows can share a code, engine and drive; the body keeps them apart.
    const key = [code, engine, drive, body.join(",")].join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    const printedPage = Number(row.pdf_page ?? row.page);
    out.push({
      code,
      engine: /^[A-Z0-9-]{2,20}$/.test(engine) && /[0-9]/.test(engine) ? engine : null,
      engineCc,
      drive: /^(2WD|4WD|AWD|FWD|RWD)$/.test(drive) ? drive : null,
      gearbox: /^(at|mt|cvt|dct|amt|ecvt|e-cvt|e.cvt)$/.test(gearbox) ? gearbox : null,
      fuel: textOf(row.fuel ?? row.fuel_word, 40) || null,
      page: Number.isInteger(printedPage) && printedPage >= 1 ? printedPage : pageNo,
      body,
      grade,
    });
  }
  return out;
}

/**
 * Turn the model's answer into rows we can store. A row is kept when its kind is known, its key has a home in
 * Roam, and it carries a value; everything else is counted as dropped.
 */
export function parseSpecsPage(raw: unknown): ParsedSpecPage {
  const obj = asObject(raw);
  const specList = Array.isArray(obj.specs)
    ? obj.specs
    : Array.isArray(obj.rows)
    ? obj.rows
    : Array.isArray(raw)
    ? (raw as unknown[])
    : [];

  const rows: ParsedSpecRow[] = [];
  const pageCars = sheetCarsOf(obj.sheet_cars);
  let dropped = 0;

  for (const item of specList) {
    if (rows.length >= MAX_SPEC_ROWS_PER_PAGE) {
      dropped += 1;
      continue;
    }
    const entry = asObject(item);
    const kind = textOf(entry.kind ?? entry.type, 20).toLowerCase() as SpecKind;
    if (!(SPEC_KINDS as readonly string[]).includes(kind)) {
      dropped += 1;
      continue;
    }

    // The value is its own object; when the model puts the fields straight on the row, the row is the value.
    // An EMPTY value object is still a value object: it must not fall back to the row and become "[object Object]".
    const hasValue = entry.value !== undefined && entry.value !== null;
    const valueRaw = asObject(entry.value);
    const flatValue = hasValue ? valueRaw : entry;

    let key = keyOf(kind, entry, textOf(flatValue.position, 40));
    if (!key) {
      dropped += 1;
      continue;
    }

    let value: Record<string, unknown> | null = null;
    if (kind === "tyre") value = tyreValue(flatValue);
    else if (kind === "bulb") value = bulbValue(flatValue);
    else value = scalarValue(flatValue);

    if (!value) {
      dropped += 1;
      continue;
    }

    const unknownBulb = kind === "bulb" && !String(value.bulb_ref ?? "").trim() && value.is_led !== true;
    const readConfidence = confidenceOf(entry.confidence);
    let appliesTo = cleanAppliesTo(entry.applies_to ?? entry.appliesTo ?? entry.remark);

    // BU-ENG-76 (S2): one key holds one system. The coolant circuits (power control unit / inverter, intercooler,
    // FC stack) and the parts Roam has no key for are routed by the one rule here, so a hybrid's power-control-unit
    // coolant is never stored as the engine's coolant capacity — the two figures of one car under one key is what made
    // 1,843 pairs carry two "likely" values.
    if (kind === "fluid" || kind === "fuel") key = specKeyFor(kind, key, appliesTo).key;

    // Step D (D-6): a refill note ("including 0.40 L reserve tank") is the value's note, never a car condition.
    const refill = reserveTankNote(appliesTo);
    if (appliesTo && refill) {
      value = { ...value, note: [textOf(value.note, 200), refill].filter(Boolean).join(". ") };
      appliesTo = cleanAppliesTo(
        String(appliesTo)
          .replace(/\(?\s*incl(?:uding|\.)[^,;()]*reserve tank[^,;()]*\)?/i, " ")
          .replace(/^[\s,;]+|[\s,;]+$/g, ""),
      );
    }
    // Step D (D-6): on a tyre row, a size printed in the remark that is the row's OWN size is not a condition.
    if (kind === "tyre" && appliesTo) {
      const own = String(value.size ?? "").toUpperCase().replace(/\s+/g, "");
      const size = tyreSizeText(appliesTo);
      if (size && own.includes(size)) appliesTo = cleanAppliesTo(withoutTyreSize(appliesTo));
    }

    // Six interior lamps share one position name ("Interior"), and a bulb table stores one row per position: the
    // page's own location remark becomes part of the position, so six lamps stay six rows instead of one.
    // BU-ENG-59: when the key is only the table's group word (`Interior`, `車内`) and the remark is itself a lamp
    // (`Room lamp`, `Front personal lamp`), the lamp is the position: every edition then gives the same key, whether the
    // reader wrote the group word or not.
    if (kind === "bulb" && appliesTo) {
      key = (bulbGroupWord(key) && bulbLampName(appliesTo) ? appliesTo : `${key} — ${appliesTo}`).slice(0, 80);
      appliesTo = null;
    }
    // 74-32: the bulb number printed inside the lamp name ("Headlamp — Bulb type: HIR2", "ヘッドランプ（バルブタイプ：H4）")
    // is the bulb, not part of the position: lift it into bulb_ref and keep the printed watts beside it.
    if (kind === "bulb" && value && !String(value.bulb_ref ?? "").trim() && value.is_led !== true) {
      const named = /\s*(?:[—(（-]\s*)?(?:bulb\s*type|バルブタイプ)\s*[:：]\s*([A-Z0-9][A-Z0-9/-]*)\s*[)）]?\s*$/i.exec(key);
      if (named) {
        const watts = value.watts ?? value.wattage_w;
        value = { bulb_ref: named[1].toUpperCase(), ...(watts != null && String(watts).trim() ? { wattage_w: String(watts) } : {}) };
        key = key.slice(0, named.index).replace(/[\s—-]+$/, "").trim() || key;
      }
    }

    // Step 4b / G9-3: a bulb is filed under the fixed lamp list, so two books call one lamp the same thing.
    //   - the position becomes the list's code (`headlamp_low_beam`), and the words the page printed stay beside it as
    //     `printed_name` — evidence, never the position;
    //   - the words that only describe the fitting ("Halogen headlamp equipped vehicles", "— Bulb type",
    //     "except LED type") go to `grade_note`, because they say which bulb or which version, not which lamp;
    //   - a lamp Roam does not know keeps the printed words as its key, so it is stored and waits with
    //     "Roam does not know the lamp 'X'" — never guessed onto another lamp.
    if (kind === "bulb" && value) {
      const printedWords = key;
      const fitting = bulbFittingWords(printedWords);
      if (fitting) {
        value = { ...value, grade_note: [textOf(value.grade_note, 200), fitting].filter(Boolean).join(". ") };
      }
      const code = bulbPosition(printedWords);
      if (code) {
        value = { ...value, printed_name: printedWords };
        key = code;
      }
    }

    // Plan T: the printed words and their English ride along untouched; a missing one is null, never a dropped value.
    const printed = printedTextOf(entry.printed ?? entry.printed_text);
    const printedEn = printed ? printedTextOf(entry.printed_en ?? entry.printed_text_en) : null;
    rows.push({
      kind,
      key,
      value,
      appliesTo,
      printed,
      printedEn: printedEn && printedEn !== printed ? printedEn : null,
      sheetCars: sheetCarsOf(entry.sheet_cars) ?? pageCars,
      // A lamp the page prints nothing for is a question for the owner, whatever the model's own confidence.
      confidence: unknownBulb ? "medium" : readConfidence,
    });
  }

  // An owner's manual page may also print an interval (tyre rotation, cabin filter): the interval reader's own
  // parser reads that list, so the two kinds of row are stored the same way they always were.
  const intervalRaw = Array.isArray(obj.intervals) ? { rows: obj.intervals } : null;
  const parsedIntervals = intervalRaw ? parseManualPage(intervalRaw) : { rows: [], dropped: 0 };

  return {
    rows,
    intervals: parsedIntervals.rows,
    // Step 5a item 2: the page's own 型式 rows, kept on the book with this page.
    typeCodes: parseTypeCodes(obj.type_codes ?? obj.typeCodes ?? obj.model_code_rows, pageOfRaw(obj)),
    dropped: dropped + parsedIntervals.dropped,
  };
}

/** The PDF page of the answer itself, when the reader records it (the worker passes the page as it reads it). */
function pageOfRaw(obj: Record<string, unknown>): number {
  const page = Number(obj.pdf_page ?? obj.page);
  return Number.isInteger(page) && page >= 1 ? page : 0;
}

/** How much of the page above is handed over: its end, nearest this page, where a running heading sits (BU-ENG-58). */
export const PAGE_ABOVE_MAX_CHARS = 2_000;

/**
 * BU-ENG-58: the reader sees one page at a time, so a chart whose heading is printed on the page above (the Raize's
 * `WA-VE、WA-VEX エンジン搭載車` on PDF p.606, its 0W-16 viscosity chart on p.607) lost its heading. The page above's own
 * text is handed over as context only: nothing is read from it, but a table or chart here that prints no heading of
 * its own carries the heading it continues.
 */
function pageAboveBlock(pageNo: number, pageAbove: string | null | undefined): string[] {
  const text = String(pageAbove ?? "").trim();
  if (!text) return [];
  const tail = text.length > PAGE_ABOVE_MAX_CHARS ? text.slice(text.length - PAGE_ABOVE_MAX_CHARS) : text;
  return [
    "",
    `CONTEXT ONLY — the text printed on page ${pageNo - 1}, the page before this one. Never return a value from it:`,
    `every row you return is printed on page ${pageNo}. Use it for one thing: a table or chart on page ${pageNo} that`,
    "prints no heading of its own continues the last heading the page before printed for it (an engine group such as",
    '"WA-VE、WA-VEX エンジン搭載車", a gearbox, a drive, "ガソリン車" / "ハイブリッド車"). Carry that heading as the',
    "applies_to of every row under it, exactly as if it were printed on this page.",
    "<<<PAGE BEFORE",
    tail,
    "PAGE BEFORE>>>",
  ];
}

export function buildSpecsPagePrompt(args: { pageNo: number; manualTitle: string; market: string; pageAbove?: string | null }): string {
  const title = String(args.manualTitle ?? "").trim().slice(0, 160) || "this car's owner's manual";
  return [
    `You are reading page ${args.pageNo} of ${title} (market ${args.market}).`,
    "This is an OWNER'S MANUAL. Pull out the car's numbers: fluids and their capacities, fuel, tyres and",
    "pressures, the battery, and every bulb. Also return any replacement interval the page prints.",
    "",
    "Return JSON only, in this exact shape:",
    '{"sheet_cars":["<the car name printed at the head of this page\'s sheet>"] or null,',
    '"specs":[{"kind":"fluid"|"tyre"|"battery"|"bulb"|"fuel","key":"<see the key list>",',
    '"value":{...},"applies_to":"<the page\'s own remark, or null>","confidence":"high"|"medium"|"low",',
    '"printed":"<this row exactly as the page prints it, in the page\'s own language>",',
    '"printed_en":"<those printed words in English, or null when the page is already English>"}],',
    '"type_codes":[{"code":"<型式 code>","engine":"<engine code or null>","engine_cc":"<the 排気量 / engine size in cc, e.g. 1496, or null>","drive":"<2WD|4WD|null>",',
    '"gearbox":"<AT|MT|CVT|null>","fuel":"<the fuel the page prints beside the code, or null>"}],',
    '"intervals":[{"part":"<part name in English>","applies_to":"<the condition the page prints for it: which cars or which kind of part, or null>","normal_km":<number or null>,',
    '"normal_months":<number or null>,"severe_km":<number or null>,"severe_months":<number or null>,',
    '"one_figure":<true or false>,"first_km":<number or null>,"first_months":<number or null>,',
    '"normal_km_max":<the later end when the page prints a range, or null>,"normal_months_max":<the same, or null>,"guide":<true when the page calls it a guide, 目安>,',
    '"confidence":"high"|"medium"|"low"}]}',
    "",
    "Keys, and what their value looks like:",
    '- fluid "engine_oil_capacity_l": {"value":2.9,"unit":"L"}. Oil only, without the filter.',
    '- fluid "engine_oil_capacity_with_filter_l": {"value":3.1,"unit":"L"}. With the filter changed.',
    '- fluid "engine_oil_grade": {"value":"0W-20","also":["5W-30"]}. The maker\'s grade first, then any grade',
    "  it allows. If the page gives a different grade per engine or per market, return one row per grade with",
    '  applies_to saying which (for example "1KR-FE").',
    '- fluid "coolant_capacity_l": {"value":4.4,"unit":"L"}. One row per engine when the page gives two.',
    '  The ENGINE\'s coolant only. A separate circuit gets its own key: the power control unit / inverter /',
    '  hybrid system\'s coolant is "hybrid_coolant_capacity_l", the intercooler\'s is',
    '  "intercooler_coolant_capacity_l", the fuel-cell stack\'s is "fc_stack_coolant_capacity_l".',
    '  Never put two circuits under coolant_capacity_l.',
    '- fluid "coolant_type": {"value":"Toyota Super Long Life Coolant"}.',
    '- fluid "transmission_fluid_capacity_l", "transfer_oil_capacity_l", "differential_oil_capacity_l",',
    '  "washer_capacity_l": {"value":5.8,"unit":"L"}.',
    '- fluid "differential_front_oil_capacity_l", "differential_front_oil_grade", "transmission_total_capacity_l",',
    '  "transfer_total_capacity_l": {"value":1.3,"unit":"L"}. A FRONT differential is its own key, and the total',
    '  (dry) fill is its own key too; never put either under the rear differential or the drain figure.',
    '- fluid "clutch_fluid", "power_steering_fluid": {"value":"DOT 3"} / {"value":"ATF WS"}. The clutch and the power',
    '  steering are neither the brake fluid nor the washer fluid.',
    '- fluid "transmission_fluid", "transfer_oil_grade", "differential_oil_grade", "washer_fluid",',
    '  "brake_fluid": {"value":"CVT Fluid FE"} / {"value":"Hypoid Gear Oil SX 85W-90"} /',
    '  {"value":"Toyota Super Long Life Coolant"} / {"value":"DOT 3"}.',
    '- fuel "fuel_tank_capacity": {"value":36,"unit":"L"}. One row per drive when the page gives two, with',
    '  applies_to "2WD" or "4WD".',
    '- fuel "fuel_grade": {"value":"Regular unleaded"}.',
    '- battery "battery_jis": {"value":"M-42","note":"N-55 on cars with the electric parking brake"}.',
    '  When the page prints two sizes, the main value is the one for the ordinary car and the note names the',
    "  other and what selects it.",
    '- battery "battery_type": {"value":"EFB"} only when the page prints the type.',
    '- tyre "front" / "rear" / "spare": {"size":"165/65R14","load_speed_index":"79S","wheel_size":"14x5J",',
    '  "pressure_kpa":260,"is_optional":false}. One row per size. The optional size is is_optional true; the',
    "  spare is its own row with its own pressure.",
    '- bulb "<the maker\'s lamp position>": {"bulb_ref":"H4","wattage_w":"60/55","is_led":false}. One row per',
    "  lamp position the page lists. Keep the maker's position words in English (Headlamp, Front turn signal,",
    '  Side turn signal, Rear turn signal, Back-up lamp, Licence plate lamp, Room lamp, Front personal lamp). An',
    '  inside lamp is named by the lamp itself ("Room lamp"), never by the table\'s group word "Interior".',
    "  Roam files the lamp under its fixed lamp list (below): keep the page's own words, including which headlamp",
    '  ("Headlamp — Halogen headlamp"), which beam ("Headlamp low beam") and any condition ("— except LED type").',
    ...BULB_POSITION_LINES,
    "",
    "Rules:",
    // Step D (D-1 / W-08): a table page is read from its picture, so the rows are asked for whole and the table's
    // legend letters are resolved, never returned as a bulb reference.
    "- A page that prints a TABLE (tyres, capacities or fluids, bulbs) is answered ROW BY ROW from the page's picture.",
    "  One printed row is one object, and every figure of that row stays together. Never move a number from one row to",
    "  another, and never mix two rows that share a column.",
    '- Tyres: size + load/speed index + pressure + the row\'s own words (a load, a trim, a drive) go together on ONE',
    "  object. A row's pressure is the number in the SAME printed row, never the number in the row above or below.",
    "- Bulbs: the lamp name + bulb_ref + wattage exactly as printed. A table's LEGEND LETTER (A, B, C …) is never the bulb_ref:",
    "  look it up in the table's legend and answer the bulb the legend names (A = H4). When the legend names",
    '  only a lamp type ("A = LED"), answer is_led true. When no legend is printed, leave bulb_ref out and keep the',
    "  printed wattage.",
    "- The unit lives in the column header, never in the number. 2.9 in a リットル column is 2.9 L.",
    "- One printed row is one object. When a value is printed twice for two engines or two drives, return two",
    "  objects with different applies_to.",
    "- printed is the row's own line copied from the page — its label and its figure — in the page's language and",
    '  script ("無鉛レギュラーガソリン", "エンジンオイル交換時 3.2L"). Never translate it. printed_en is the same line in plain',
    "  English. They are for a person checking the value and never change the value itself.",
    '- applies_to is the page\'s remark in English and short: "2WD", "4WD", "1KR-FE", "1KR-VET", "Turbo",',
    '  "Except turbo", "with the electric parking brake". Use null when the row has no remark.',
    "- A table or chart printed under a heading is for the cars that heading names: carry it in EVERY row under it.",
    '  A gearbox / drive heading ("Multidrive", "Manual transmission", "4WD") and an engine group heading ("WA-VE、WA-VEX',
    '  エンジン搭載車", "1KR-VET エンジン搭載車") join the row\'s own remark ("Multidrive, 2WD", "WA-VE, WA-VEX"). A car-kind',
    '  heading ("ガソリン車" / "ハイブリッド車") is written as "Gasoline" / "Hybrid" with the row\'s own words after it when',
    '  the page prints them ("Hybrid, gasoline engine"). The heading is the remark for the whole table or chart; never',
    "  leave a row under a heading with applies_to null.",
    '- A mark beside a part\'s own heading is the remark of EVERY row under that heading: "デファレンシャルオイル [4WD 車のみ]"',
    '  (differential oil, 4WD cars only) gives both its amount and its fluid applies_to "4WD". The same goes for a mark',
    '  beside a transfer, a tyre table or a lamp ("装備車のみ").',
    '- sheet_cars is the car the page\'s sheet is for. Some books print one sheet per version of the car, with the car\'s',
    '  name at the head of the page ("ステップワゴン", "ステップワゴン スパーダ"). Copy the name exactly as printed there; give two',
    "  names when the one sheet is headed by two, and null when the page prints no car name of its own. Never take it from",
    "  the manual's title. When two sheets for two cars share this page, put sheet_cars on each row instead.",
    "- One row is one part's one quantity. A page prints the same part twice — the drain (refill) capacity and the",
    '  total capacity — and those are two rows with two different remarks ("A/T (drain)", "A/T (total capacity)");',
    "  never merge them and never give the same car both.",
    "- A front differential and a rear differential are two parts: say which one the page means in applies_to",
    '  ("Front, 4WD" / "Rear, 4WD"). Brake fluid and clutch fluid are two parts too, and power-steering fluid is',
    "  neither the brake fluid nor the washer fluid.",
    '- Write the gearbox whole, as the page means it: "A/T" for A/T車 / オートマチック車, "M/T" for M/T車 / マニュアル車.',
    '  Never shorten it to "T/M" or "T車".',
    "- Copy the page's option words exactly as printed when they decide which cars a figure is for (\"with rear",
    '  heater", "cold-weather specification", "rear wiper", "with LSD"). Never drop them: a remark that keeps them',
    '  waits for a person instead of being put on every car. Use "rear heater" only when the page itself splits the',
    "  figure by it.",
    // Step C (W-07): a footnote mark is not a remark about the car. Roam read "※1" / "※2" as a condition on the figure,
    // so two coolant capacities of one car waited; the footnote's own words are what the page means.
    "- A footnote mark (※1, ※2, *1) is NOT a remark: replace it with the footnote's own text printed at the foot of",
    '  the page ("※1 4WD vehicles" -> "4WD vehicles", "※2: with rear heater" -> "with rear heater"). Never return a',
    "  bare mark as applies_to, and never keep one beside the real words. A row whose only remark is a mark has",
    "  applies_to null.",
    "- A lamp position printed with NO bulb number but a wattage (the lamp table prints only watts): keep the row",
    '  with no bulb_ref and the printed figure as `wattage_w` ({"wattage_w":21}). Never write the word "Unknown": the',
    "  page's own wattage is the value. Only a lamp with neither a number nor a wattage is left blank.",
    '- A page that says every other lamp is LED: say so in the row\'s grade_note ("Any lamp not listed is LED").',
    "- Intervals: only rows that print a replacement interval. The unit comes from the column header; convert",
    "  years to months and thousand-km to km. Use the same rules as a maintenance table.",
    "- type_codes is the vehicle specification table (型式 / 車両仕様 / 諸元) when this page prints one: one object per",
    '  printed row with the model code (型式, e.g. "NCP58G"), the engine code printed beside it (エンジン型式, e.g.',
    '  "1NZ-FE"), the engine size printed in the SAME row (排気量, e.g. 1496 — cc, never litres), the drive the row names',
    '  (2WD / 4WD), the gearbox (AT / MT / CVT) and the fuel word the page prints for that row (ガソリン / ディーゼル /',
    "  LPG / hybrid). Copy them; never infer a code or a size, and never take a figure from the row above or below.",
    "  Answer [] when the page prints no such table.",
    "- Skip feature descriptions, warnings, fuse layouts, and anything that is not a number for this car.",
    "- confidence is high when the page is typed and clear, medium when part of it is unclear, low when you had",
    "  to guess.",
    "- Answer with the JSON object only: no prose, no markdown, no code fence.",
    ...pageAboveBlock(args.pageNo, args.pageAbove),
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Which cars a value goes on: the ONE rule, shared with Dominion (manual_placement.ts mirrors
// packages/vehicle-catalog-core/src/manualPlacement.ts). Fail-closed: what Roam cannot prove ticks no car.
// ---------------------------------------------------------------------------

import { placeRow, placingRemark, specKeyFor, specValueCore, tickNote, type PlaceBook, type PlaceCar } from "./manual_placement.ts";
import { conditionForCar, conditionProvesCar, placeCondition } from "./spec_condition.ts";
export {
  engineCodesIn,
  GEARBOX_NAME,
  gearboxOf,
  hasGearbox,
  hasSecondFigure,
  OPTION_WORDS,
  placeRow,
  placingRemark,
  specKeyFor,
  specValueCore,
  tickNote,
  tickVersions,
  type Gearbox,
  type PlaceBook,
  type Tick,
} from "./manual_placement.ts";

/** A catalogue version as the placement rule reads it. */
export type SpecVersion = PlaceCar;

/**
 * The rows the page-spec writer stores: the parsed value, the versions pre-ticked from the page's own remark, and
 * a plain note when a person still has to decide. A value whose remark could not be placed is `uncertain`, so
 * "approve all" leaves it alone.
 */
export function buildSpecDraftRows(args: {
  parsed: ParsedSpecRow[];
  versions: SpecVersion[];
  /** The book's confirmed engine (and, with the market release, its market). Omitted = not answered. */
  book?: PlaceBook | null;
  /**
   * The book's other spec rows already read (BU-ENG-52 / 56). A row with no remark whose key the same book prints
   * again under another heading waits ("cannot tell") instead of ticking every car. Omitted on an older caller: the
   * row is placed exactly as before.
   */
  bookRows?: Array<{ kind: string; key: string; appliesTo: string | null; value: unknown }> | null;
  /**
   * R8-05b: the PDF page these rows were read from. With the book's `pageEngineCc` it keeps a figure read from a page
   * that names its engine (`仕様：13G` prints 1,317) on that engine's car only. Omitted = no page known, nothing narrows.
   */
  evidencePage?: number | null;
}): DraftRow[] {
  const out: DraftRow[] = [];
  const seen = new Map<string, DraftRow>();
  const siblings = [
    ...(args.bookRows ?? []),
    ...args.parsed.map((row) => ({ kind: row.kind, key: row.key, appliesTo: row.appliesTo, value: row.value })),
  ];

  for (const row of args.parsed) {
    // BU-ENG-76: the row is stored under the key its own system has, not under the part's coarsest key.
    const placed: ParsedSpecRow & { evidencePage?: number | null } = {
      ...row,
      key: specKeyFor(row.kind, row.key, row.appliesTo).key,
      evidencePage: args.evidencePage ?? null,
    };
    const fingerprint = JSON.stringify([placed.kind, placed.key, placed.appliesTo, placed.value]);
    const first = seen.get(fingerprint);
    if (first) {
      // Two sheets on one page print the same figure: it is both sheets' figure, or everyone's when one names no car.
      first.sheet_cars = first.sheet_cars && row.sheetCars ? [...new Set([...first.sheet_cars, ...row.sheetCars])].sort() : null;
      continue;
    }

    // Fail-closed: tyres and bulbs take the book's own cars; everything else its remark, after the gate.
    const tick = placeRow(placed, args.versions, args.book ?? null, siblings, placeCondition(placed.kind, placed.key, placingRemark(placed.kind, placed.key, placed.appliesTo, placed.value), args.versions));
    const notes: string[] = [];
    const why = tickNote(tick, placed.appliesTo);
    if (why) notes.push(why);
    if (row.confidence === "low") notes.push("The page was hard to read - check this value.");

    const draft: DraftRow = {
      kind: placed.kind,
      key: placed.key,
      appliesTo: placed.appliesTo,
      value: placed.value,
      // `confidence` arrives as high/medium/low; the spec row stores likely/uncertain.
      confidence: tick.resolved && row.confidence !== "low" ? "likely" : "uncertain",
      version_ids: tick.ids,
      draft_note: notes.length ? notes.join(" ") : null,
      printed_text: row.printed ?? null,
      printed_text_en: row.printed ? row.printedEn ?? null : null,
      sheet_cars: row.sheetCars ?? null,
    };
    seen.set(fingerprint, draft);
    out.push(draft);
  }

  // BU-ENG-77/78 (S3/S4): one book, one value per car and key. Two different values for one car never both stay.
  resolveDraftClashes(out, undefined, args.versions);
  return out;
}

// ---------------------------------------------------------------------------
// S3 / S4: one book, one value per car and key (docs/manuals-self-running-audit.md)
// ---------------------------------------------------------------------------

/** One draft row as it is stored: its value, the cars Roam can prove, and the note a person reads. */
export type DraftRow = {
  kind: string;
  key: string;
  appliesTo: string | null;
  value: unknown;
  /** "likely" / "uncertain" (a draft) or "confirmed" (the owner ticked the cars by hand). */
  confidence: string;
  version_ids: string[];
  draft_note: string | null;
  /** Plan T: the words the page prints for the value, and their English. Evidence only. */
  printed_text?: string | null;
  printed_text_en?: string | null;
  sheet_cars?: string[] | null;
};

/** The plain words a value prints, for a note that names the other value. */
function rowValueText(row: { value: unknown }): string {
  const v = (row.value ?? {}) as Record<string, unknown>;
  const main = String(v.value ?? v.size ?? v.bulb_ref ?? "").trim();
  if (!main) return "";
  const unit = String(v.unit ?? "").trim();
  return unit ? `${main} ${unit}` : main;
}

/**
 * S4 of the audit (BU-ENG-78): after the placement rule has run, if one book still gives one car two DIFFERENT values
 * for one key, neither value ticks that car — both wait, and each note names the other value (the HiAce's 13.2 L and
 * 11.2 L coolant are the case this exists for). S3 (BU-ENG-77) says two spellings of one grade are ONE value: a pair
 * like "0W-16" and "Toyota Genuine Motor Oil SP 0W-16" has one core, so neither row loses its car; the longer wording
 * is kept as the note on the shorter row.
 *
 * `frozen` rows are the owner's own ticks (`confidence = confirmed`): they are counted (they are part of the book) but
 * never changed.
 */
/** Batch C4: the note on an oil line that names only the brand, when the book prints the grade beside it. */
export const BRAND_ONLY_OIL_NOTE = "This line names the oil brand only; the grade the book prints beside it is the car's figure.";
/** Batch C4: the note on a row that names no figure, when another row of the book gives it. */
export const EMPTY_FIGURE_NOTE = "This line names no figure; the same line beside it gives the car's figure.";

/** 7 Dec 2026: the note on a plain figure (no words beside it) when the book names the car's own figure elsewhere. */
export const PLAIN_FIGURE_NOTE = "The book prints this figure with no words beside it, and names this car's own figure on another line; that one is the car's.";

export function resolveDraftClashes(rows: DraftRow[], frozen?: Set<DraftRow>, versions?: PlaceCar[]): void {
  type Entry = { row: DraftRow; key: string; core: string; label: string };
  const entries: Entry[] = rows.map((row) => {
    const key = specKeyFor(row.kind, row.key, row.appliesTo).key;
    // 6 Dec: the book's own words for this figure ("4WD, wide body"), compared by one spelling. Two figures under
    // different words are two options of the car, not a clash (the HiAce rear-diff table); same words or none = a clash.
    const label = specLabelKey(specLabelFor(row.kind, row.key, row.appliesTo, row.value as Record<string, unknown> | null)) ?? "";
    return { row, key, core: specValueCore(row.kind, key, row.value), label };
  });
  // C4c-2: two values are only two values for one car under the SAME condition. A book's "with rear heater" coolant
  // and its plain one are two figures, not a clash; the diesel grade and the gasoline grade are two cars' figures.
  const carById = new Map((versions ?? []).map((v) => [v.id, v]));
  const conditionFor = (row: DraftRow, key: string, car: string): string => {
    const carRow = carById.get(car);
    if (!carRow) return "";
    // C4c-9: the resolved key decides a clutch-fluid figure's gearbox condition as well as the printed words.
    return conditionForCar(row.kind, row.key, placingRemark(row.kind, row.key, row.appliesTo, row.value), carRow, key) ?? "";
  };

  // car + kind + key + condition -> every row that claims the car under that key and condition.
  const claims = new Map<string, Entry[]>();
  for (const e of entries) {
    // A car legitimately has more than one tyre size at one position (the standard size and the optional one, stored
    // as two vehicle_tyre rows), so a tyre row is never part of this rule.
    if (e.row.kind === "tyre") continue;
    for (const car of e.row.version_ids ?? []) {
      const id = `${e.row.kind}\u0000${e.key}\u0000${car}\u0000${conditionFor(e.row, e.key, car)}\u0000${e.label}`;
      const list = claims.get(id);
      if (list) list.push(e);
      else claims.set(id, [e]);
    }
  }

  const lost = new Map<DraftRow, Set<string>>();
  const notes = new Map<DraftRow, string[]>();
  const addNote = (row: DraftRow, text: string) => {
    const list = notes.get(row) ?? [];
    if (!list.includes(text)) list.push(text);
    notes.set(row, list);
  };

  for (const [id, list] of claims) {
    if (list.length < 2) continue;
    const car = id.split("\u0000")[2];
    // Batch C4: an oil line that names only the brand ("Toyota Genuine Castle Motor Oil") prints no grade, so it is not
    // a second grade for the car. When the book prints a grade beside it, the grade is the figure and the brand line
    // gives up this car (it stays in the book as evidence) — never a question to the owner.
    // Batch C4: a row that names no figure at all (a bulb row with no bulb, a blank value) is the same line read twice
    // without its figure: when another row gives the figure, the empty one gives up this car. Never a question.
    if (list.some((e) => e.core === "") && list.some((e) => e.core !== "")) {
      for (const e of list) {
        if (e.core !== "" || frozen?.has(e.row)) continue;
        addNote(e.row, e.key === "engine_oil_grade" ? BRAND_ONLY_OIL_NOTE : EMPTY_FIGURE_NOTE);
        const set = lost.get(e.row) ?? new Set<string>();
        set.add(car);
        lost.set(e.row, set);
      }
      list.splice(0, list.length, ...list.filter((e) => e.core !== ""));
      if (list.length < 2) continue;
    }
    const isGrade = (e: Entry) => /^\d{1,2}w-\d{1,2}$/.test(e.core);
    if (list.some((e) => e.key === "engine_oil_grade" && isGrade(e)) && list.some((e) => e.key === "engine_oil_grade" && !isGrade(e))) {
      for (const e of list) {
        if (isGrade(e) || frozen?.has(e.row)) continue;
        addNote(e.row, BRAND_ONLY_OIL_NOTE);
        const set = lost.get(e.row) ?? new Set<string>();
        set.add(car);
        lost.set(e.row, set);
      }
      list.splice(0, list.length, ...list.filter(isGrade));
      if (list.length < 2) continue;
    }
    // 7 Dec 2026: the book names this figure for something the car is proven to be ("Diesel", "4WD", "2NZ-FE") and also
    // prints a plain figure with no words at all (the page heading the reader dropped). The named one is the car's; the
    // plain one gives up this car (it stays in the book as evidence) — never a question to the owner.
    const carRow = carById.get(car);
    if (carRow && new Set(list.map((e) => e.core)).size > 1) {
      const remark = (e: Entry) => placingRemark(e.row.kind, e.row.key, e.row.appliesTo, e.row.value);
      const plain = (e: Entry) => !String(remark(e) ?? "").trim();
      const proven = (e: Entry) => conditionProvesCar(e.row.kind, e.row.key, remark(e), carRow);
      if (list.some(proven) && list.some(plain)) {
        for (const e of list) {
          if (!plain(e) || frozen?.has(e.row)) continue;
          addNote(e.row, PLAIN_FIGURE_NOTE);
          const set = lost.get(e.row) ?? new Set<string>();
          set.add(car);
          lost.set(e.row, set);
        }
        // A frozen plain figure keeps its car, so it stays in the clash (review 7 Dec): two figures on one car are
        // still a question, never silently both kept.
        list.splice(0, list.length, ...list.filter((e) => !plain(e) || frozen?.has(e.row)));
        if (list.length < 2) continue;
      }
    }
    const cores = [...new Set(list.map((e) => e.core))];
    if (cores.length < 2) {
      // S3: one value written two ways. Keep the longer wording as a note on the shorter row, so nothing the book
      // printed is lost; neither row loses its car.
      const texts = [...new Set(list.map((e) => rowValueText(e.row)).filter(Boolean))];
      if (texts.length > 1) {
        const longer = texts.reduce((a, b) => (b.length > a.length ? b : a));
        for (const e of list) {
          if (frozen?.has(e.row)) continue;
          const own = rowValueText(e.row);
          if (own && own.length < longer.length) addNote(e.row, `The page prints this same value as "${longer}" elsewhere; it is one value.`);
        }
      }
      continue;
    }
    for (const e of list) {
      if (frozen?.has(e.row)) continue;
      const others = [...new Set(list.filter((x) => x.core !== e.core).map((x) => rowValueText(x.row) || "another figure"))];
      addNote(e.row, `This book prints ${others.join(" / ")} for this car and key as well, so no car is ticked for either value. Choose the right one.`);
      const set = lost.get(e.row) ?? new Set<string>();
      set.add(car);
      lost.set(e.row, set);
    }
  }

  for (const [row, cars] of lost) {
    row.version_ids = (row.version_ids ?? []).filter((car) => !cars.has(car));
    if (!row.version_ids.length) row.confidence = "uncertain";
  }
  for (const [row, list] of notes) {
    row.draft_note = [row.draft_note, ...list].filter(Boolean).join(" ") || null;
  }
}

/**
 * The versions a document's years cover: a version counts when it STARTS inside the document's years, so a
 * 2021 book (2020 onward) never ticks the 2016–2020 cars that merely end in 2020. No years on the document, or
 * nothing left after the filter: every version stays, and the owner narrows it on the check screen.
 */
export function versionsInYears(
  versions: SpecVersion[],
  yearFrom: number | null,
  yearTo: number | null,
  monthFrom: number | null = null,
  monthTo: number | null = null,
  opts: { strict?: boolean } = {},
): SpecVersion[] {
  if (yearFrom == null && yearTo == null) return versions;
  // 6 Dec (strict, placement only): never "every car" when the book's years reach none of them. A car whose build
  // years overlap the book's years still counts (a 2021 book for a car built from 2019); a car built wholly outside
  // them never does (a 2026 Camry book on 2017–2023 cars). The screens keep the old fallback.
  if (opts.strict) {
    const at = (y: number, m: number | null | undefined, end: boolean) => y * 12 + ((m != null && m >= 1 && m <= 12 ? m : end ? 12 : 1) - 1);
    const docStart = yearFrom == null ? -Infinity : at(yearFrom, monthFrom, false);
    const docEnd = yearTo == null ? Infinity : at(yearTo, monthTo, true);
    const overlaps = (v: SpecVersion) => {
      if (v.yearFrom == null) return true;
      const start = at(v.yearFrom, v.monthFrom, false);
      const end = v.yearTo == null ? Infinity : at(v.yearTo, v.monthTo, true);
      return start <= docEnd && end >= docStart;
    };
    // The old rule's answer, minus any car built wholly outside the book's years; if that leaves none, the cars that
    // overlap (possibly none).
    const narrowed = versionsInYears(versions, yearFrom, yearTo, monthFrom, monthTo).filter(overlaps);
    return narrowed.length ? narrowed : versions.filter(overlaps);
  }
  // A document known to the month: a version is kept when the cars it was built for overlap the document's run
  // (a Nov 2018 – Aug 2020 book is the Nov 2016 – Aug 2020 Roomy, never the Sep 2020 one).
  if (yearFrom != null && monthFrom != null) {
    const at = (y: number, m: number | null | undefined, end: boolean) => y * 12 + ((m != null && m >= 1 && m <= 12 ? m : end ? 12 : 1) - 1);
    const docStart = at(yearFrom, monthFrom, false);
    const docEnd = yearTo == null ? Infinity : at(yearTo, monthTo, true);
    const overlap = versions.filter((v) => {
      if (v.yearFrom == null) return true;
      const start = at(v.yearFrom, v.monthFrom, false);
      const end = v.yearTo == null ? Infinity : at(v.yearTo, v.monthTo, true);
      return start <= docEnd && end >= docStart;
    });
    return overlap.length ? overlap : versions;
  }
  const kept = versions.filter((v) => {
    if (v.yearFrom == null) return true;
    if (yearFrom != null && v.yearFrom < yearFrom) return false;
    if (yearTo != null && v.yearFrom > yearTo) return false;
    return true;
  });
  return kept.length ? kept : versions;
}
