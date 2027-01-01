/**
 * Plan F (8 Dec 2026) — the final checker. docs/manuals-self-running-audit.md §0 "Plan F".
 *
 * The owner confirms nothing ("i wont be confirming anything, you have to do it"). Every waiting value of a book is
 * settled here from the book's own printed words (Plan T: `printed_text` / `printed_text_en`), first rule that fires:
 *   1. the printed line supports the value and cars are ticked        -> approve ("the book's printed words match");
 *   2. approval refused because the book already gives the car another value that the SAME printed line also names
 *      (the Honda Fit "regular / E10-ETBE22" case)                    -> the other value keeps this one in "also",
 *                                                                        this one is closed as a duplicate;
 *   3. the line prints a figure one letter away from the value (ETB22 -> ETBE22) -> fixed, then approved;
 *   4. a placement note that says the value is for a version not in Dominion's car catalogue, or repeats another value -> closed;
 *   5. anything else (label picks, a line that disagrees, a value stored in Japanese, no line found) -> one Gemini
 *      call per page ("the judge"). Its fixes are kept only when the printed words carry them;
 *   6. still unsettled on the second try                                -> closed "other" (never waits for the owner).
 *
 * Every write is logged in mm_final_log with the value before, and stamped with one decide run, so
 * public.mm_final_undo puts a whole run back. In "dry" mode only the log is written.
 *
 * Light on the database by design: never mm_decide_classify / mm_decide_reasons in bulk (8 Dec: 60 rows timed out).
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { ProviderBlockedError } from "./api_usage_logger.ts";
import { manualPageReadCostUSD } from "./api_pricing.ts";
import type { DecideManual } from "./maintenance_manual_decide.ts";
import { bulbParts, tyreSizeText } from "./maintenance_manual_item.ts";
import type { FinalCheckMode } from "./maintenance_manual_settings.ts";

/** Books one worker run looks at. */
export const FINAL_BOOKS_PER_RUN = 3;
/** Judge pages one worker run may pay for. */
export const FINAL_JUDGE_PAGES_PER_RUN = 3;
/** A judge read is only started with this much of the pass's time left. */
export const FINAL_JUDGE_MIN_MS = 30_000;
/** The waiting values read for one book in one run. */
export const FINAL_ROWS_PER_BOOK = 200;
/** The values one judge read is asked about. */
/** Values per judge call (8 Dec dry run: a 40-value tyre page came back with no answer for most of them). */
export const FINAL_JUDGE_GROUP = 15;
export const FINAL_JUDGE_MAX_ROWS = 40;

export type FinalRow = {
  id: string;
  manual_id: string;
  kind: string;
  key: string;
  value: Record<string, unknown>;
  applies_to: string | null;
  version_ids: string[];
  newer_edition_car_ids: string[];
  draft_note: string | null;
  printed_text: string | null;
  printed_text_en: string | null;
  printed_tries: number;
  evidence_page: number | null;
  final_tries: number;
};

export type FinalCar = { id: string; label: string };

export type FinalAction =
  | { action: "approve"; rule: "book_words"; cars: string[] }
  | { action: "fix"; rule: "one_letter"; value: Record<string, unknown>; cars: string[]; why: string }
  | { action: "close"; rule: "note"; kind: "no_car" | "duplicate" | "other"; reason: string }
  | { action: "judge"; rule: string }
  | { action: "skip"; rule: "no_words_yet" | "newer_edition" };

// ---------------------------------------------------------------------------------------------------------------
// Reading a printed line
// ---------------------------------------------------------------------------------------------------------------

/** Full-width digits and letters as plain ASCII; "×" as "x". */
export function plainText(text: string | null | undefined): string {
  return String(text ?? "")
    .replace(/[０-９Ａ-Ｚａ-ｚ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/[×✕]/g, "x")
    .replace(/[‐‑‒–—−]/g, "-")
    .replace(/　/g, " ");
}

/** A number as one spelling: "3.50" -> "3.5", "07" -> "7". */
export function numberKey(text: string): string {
  const n = Number(text);
  return Number.isFinite(n) ? String(n) : text;
}

/** Every number a line prints, as numberKey. */
export function numbersIn(text: string | null | undefined): Set<string> {
  const out = new Set<string>();
  for (const m of plainText(text).matchAll(/\d+(?:\.\d+)?/g)) out.add(numberKey(m[0]));
  return out;
}

/** Letters and digits only, upper case: "N-55" -> "N55", "44B19L-MF" -> "44B19LMF". */
export function compact(text: string | null | undefined): string {
  return plainText(text).toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Words of three or more letters / codes with a digit, upper case. */
function wordsOf(text: string | null | undefined): string[] {
  return plainText(text).toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w.length >= 3 || /\d/.test(w));
}

const CJK = /[぀-ヿ㐀-鿿]/;

/** The words a value is "made of", for a text value. */
function valueWords(text: string): string[] {
  return wordsOf(text).filter((w) => !["THE", "AND", "FOR", "WITH", "USE", "OIL"].includes(w));
}

/** Whole codes as printed, hyphens and dots dropped: "HGF-2" -> "HGF2", "E10/ETBE22" -> ["E10", "ETBE22"]. */
export function codeTokens(text: string | null | undefined): string[] {
  return plainText(text).toUpperCase().split(/[\s,\/()|:;]+/)
    .map((t) => t.replace(/[^A-Z0-9]/g, ""))
    .filter((t) => t.length >= 2 && /\d/.test(t) && /[A-Z]/.test(t));
}

/**
 * The line says WHICH cars the figure is for (gearbox, drive, turbo, drain vs total, with / without, a type, a load,
 * a model code), or prints more than one figure: the figure alone does not prove it fits the ticked cars, so the judge
 * reads the page with the cars (8 Dec dry run: "M/T model: 5.5 (with rear heater: 5.9)" approved on 5.9 alone).
 */
export function lineConditional(row: Pick<FinalRow, "kind" | "value" | "printed_text" | "printed_text_en">): boolean {
  const en = plainText(row.printed_text_en ?? row.printed_text ?? "");
  if (!en) return false;
  if (/(^|[^A-Za-z])(M\/T|A\/T|MT|AT|CVT|2WD|4WD|AWD|FF|FR|4x4|turbo|drain|total|with|without|except|equipped|type [A-Z]|grade|light load|full load|loaded|models?|vehicles?|cars?)([^A-Za-z]|$)/i.test(en)) return true;
  if (/[A-Z]{2,5}\d{1,3}-[A-Z0-9]+/.test(en)) return true;
  if (row.kind === "fluid" && /^\d+(?:\.\d+)?$/.test(String(row.value?.value ?? "").trim())) {
    // Figures, not codes: "ATF WS 3.8" has one; "1.7 (drain), 4.6 (total)" has two.
    const figures = new Set([...en.replace(/\b[A-Z]+\d+[A-Z0-9]*\b/gi, " ").matchAll(/\d+(?:\.\d+)?/g)].map((m) => numberKey(m[0])));
    return figures.size > 1;
  }
  return false;
}

/** The line(s) a value can be checked against: its English first (figures read the same in both). */
function linesOf(row: Pick<FinalRow, "printed_text" | "printed_text_en">): string[] {
  return [row.printed_text_en, row.printed_text].filter((x): x is string => typeof x === "string" && x.trim() !== "");
}

/** The pressure a tyre line gives for one wheel when it prints both ("Front: 230 (2.3) Rear: 210 (2.1)"). */
export function wheelPressure(line: string, wheel: "front" | "rear"): string | null {
  const t = plainText(line).toLowerCase();
  if (!/front/.test(t) || !/rear/.test(t)) return null;
  const m = new RegExp(`${wheel}[^0-9]{0,20}(\\d{3})`).exec(t);
  return m ? numberKey(m[1]) : null;
}

/** The 3-digit kPa figures of a tyre line, without the size and the load index. */
export function tyrePressures(line: string): string[] {
  const t = plainText(line).toUpperCase()
    .replace(/T?\d{3}\s*\/\s*\d{2}\s*(ZR|R|D)?\s*\d{2}(\s*\d{2,3}(\/\d{2,3})?\s*[A-Z]{1,2})?/g, " ")
    .replace(/\d{2}\s*X\s*\d+(\s+\d\/\d)?\s*[A-Z]{0,2}/g, " ");
  return [...new Set([...t.matchAll(/(?:^|[^\d.])(\d{3})(?![\d.])/g)].map((m) => numberKey(m[1])))];
}

// ---------------------------------------------------------------------------------------------------------------
// Rule 1: does the printed line support the value?
// ---------------------------------------------------------------------------------------------------------------

/** True only when the value's figure is plainly in its printed line. False is "not proved", never "wrong". */
export function bookWordsSupport(row: Pick<FinalRow, "kind" | "key" | "value" | "printed_text" | "printed_text_en">): boolean {
  const lines = linesOf(row);
  if (!lines.length) return false;
  const v = row.value ?? {};
  const all = lines.join(" \n ");
  const nums = numbersIn(all);

  if (row.kind === "tyre") {
    const size = tyreSizeText(String(v.size ?? ""));
    const lineSize = tyreSizeText(all);
    // A line that prints a size must print this size. Many tyre tables print the size once and the pressures on their
    // own lines ("Light load 350 (3.50)"): that line was found for this value, so its pressure decides.
    if (!size || (lineSize && lineSize !== size)) return false;
    const pressure = v.pressure_kpa == null ? null : numberKey(String(v.pressure_kpa));
    if (!pressure) return true;
    const wheel = row.key === "front" || row.key === "rear" ? row.key : null;
    for (const line of lines) {
      const own = wheel ? wheelPressure(line, wheel) : null;
      if (own) return own === pressure;
    }
    const found = tyrePressures(all);
    // One pressure on the line (or the same printed twice): it must be this one. Two different ones: not proved here.
    return found.length === 1 && found[0] === pressure;
  }

  if (row.kind === "bulb") {
    const ref = String(v.bulb_ref ?? "").trim();
    const wattsRaw = String(v.wattage_w ?? v.watts ?? "").trim();
    const led = v.is_led === true || /^led$/i.test(ref) || /^led$/i.test(wattsRaw);
    if (led && !/\bLED\b/i.test(plainText(all))) return false;
    if (ref && !/^led$/i.test(ref) && !compact(all).includes(compact(ref))) return false;
    // "1.2" (a small lamp) is watts too; bulbParts reads whole watts and "55/60" pairs.
    const watts = /^\d+\.\d+\s*W?$/i.test(wattsRaw) ? numberKey(wattsRaw.replace(/\s*W$/i, "")) : bulbParts(wattsRaw).watts;
    if (watts && watts !== "NaN") {
      const parts = watts.split("/").map(numberKey);
      if (!parts.every((p) => nums.has(p))) return false;
    }
    return Boolean(led || ref || (watts && watts !== "NaN"));
  }

  const text = String(v.value ?? "").trim();
  if (!text) return false;
  if (CJK.test(text)) {
    // A value kept in the book's own language is proved by the book's own line, but it is not English: the judge
    // turns it into English (rule 5), so it is never approved as it stands.
    return false;
  }
  if (/^\d+(?:\.\d+)?$/.test(text)) return nums.has(numberKey(text));
  if (row.kind === "battery") return compact(all).includes(compact(text));
  const words = valueWords(text);
  if (!words.length) return false;
  const lineWords = new Set(lines.flatMap((l) => wordsOf(l)));
  const lineCompact = compact(all);
  // Every whole code ("HGF-2", not "HGF" + "2") must be printed as it is (8 Dec: HGF-2 passed on a line printing HCF-2).
  if (!codeTokens(text).every((c) => lineCompact.includes(c))) return false;
  // Every code with a digit (0W-20, DOT4, GF-6, E10) must be printed; most plain words too.
  const codes = words.filter((w) => /\d/.test(w));
  if (!codes.every((c) => lineWords.has(c) || lineCompact.includes(c))) return false;
  const plain = words.filter((w) => !/\d/.test(w));
  if (!plain.length) return codes.length > 0;
  const hit = plain.filter((w) => lineWords.has(w) || lineCompact.includes(w)).length;
  return hit / plain.length >= 0.75;
}

// ---------------------------------------------------------------------------------------------------------------
// Rule 3: a one-letter slip the line proves
// ---------------------------------------------------------------------------------------------------------------

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/**
 * A text value with ONE code the line does not print, where the line prints exactly one code one letter away
 * ("E10/ETB22" vs "E10/ETBE22"): the value with that code as printed. Null when anything else differs.
 */
export function oneLetterFix(row: Pick<FinalRow, "kind" | "key" | "value" | "printed_text" | "printed_text_en">): Record<string, unknown> | null {
  if (row.kind === "tyre" || row.kind === "bulb") return null;
  const v = row.value ?? {};
  const text = String(v.value ?? "");
  if (!text || CJK.test(text)) return null;
  const lines = linesOf(row);
  if (!lines.length) return null;
  const lineCodes = [...new Set(lines.flatMap((l) => codeTokens(l)).filter((w) => w.length >= 3))];
  const mine = codeTokens(text).filter((w) => w.length >= 3);
  const missing = mine.filter((w) => !lineCodes.includes(w));
  if (missing.length !== 1) return null;
  const near = lineCodes.filter((w) => w !== missing[0] && editDistanceAtMostOne(missing[0], w) && !mine.includes(w));
  if (near.length !== 1) return null;
  // Put the printed code back, as printed ("HGF-2" -> "HCF-2"), wherever the value had its hyphen or dot.
  const loose = (code: string) => code.split("").join("[-.\s]?");
  const printed = lines.map((l) => new RegExp(loose(near[0]), "i").exec(plainText(l))?.[0]).find(Boolean) ?? near[0];
  const fixedText = text.replace(new RegExp(loose(missing[0]), "i"), printed);
  const fixed = { ...v, value: fixedText };
  return bookWordsSupport({ ...row, value: fixed }) ? fixed : null;
}

// ---------------------------------------------------------------------------------------------------------------
// Rule 4: placement notes that close a value
// ---------------------------------------------------------------------------------------------------------------

export function closeForNote(note: string | null | undefined): { kind: "no_car" | "duplicate" | "other"; reason: string } | null {
  const n = String(note ?? "");
  if (!n) return null;
  if (/covers none of these cars|is for another version of the car|have no [a-z ]+ version|have no manual gearbox/i.test(n)) {
    return { kind: "no_car", reason: "The book prints this for a version that isn't in Dominion's car catalogue." };
  }
  if (/built inside the book's years/i.test(n)) {
    return { kind: "no_car", reason: "No car in the catalogue was built inside this book's years." };
  }
  if (
    /names the oil brand only|already allowed on|prints this same value as .* elsewhere|names no figure|with no words beside it, and names this car's own figure/i
      .test(n)
  ) {
    return { kind: "duplicate", reason: "The book prints this value again on another line; that line is the one used." };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// One value: what the pass does without asking anyone
// ---------------------------------------------------------------------------------------------------------------

export function planRow(row: FinalRow): FinalAction {
  const close = closeForNote(row.draft_note);
  if (close) return { action: "close", rule: "note", ...close };
  const cars = row.version_ids.filter((id) => !row.newer_edition_car_ids.includes(id));
  // Every car is decided by a newer edition of the book: nothing for this book to settle (Step 5c sets it aside).
  if (row.version_ids.length && !cars.length) return { action: "skip", rule: "newer_edition" };
  const hasWords = Boolean(row.printed_text);
  if (!hasWords && row.printed_tries < 2) return { action: "skip", rule: "no_words_yet" };
  if (cars.length && hasWords && bookWordsSupport(row)) {
    if (lineConditional(row)) return { action: "judge", rule: "conditions" };
    return { action: "approve", rule: "book_words", cars };
  }
  if (cars.length && hasWords) {
    const fixed = oneLetterFix(row);
    if (fixed && !lineConditional({ ...row, value: fixed })) {
      return { action: "fix", rule: "one_letter", value: fixed, cars, why: "One letter differed from the book's printed words." };
    }
  }
  if (!cars.length) return { action: "judge", rule: "no_car" };
  if (!hasWords) return { action: "judge", rule: "no_line" };
  return { action: "judge", rule: "line_differs" };
}

// ---------------------------------------------------------------------------------------------------------------
// Rule 2: two values on one printed line
// ---------------------------------------------------------------------------------------------------------------

/** The other value in "this book already gives this car <X> for <key>; this value is <Y>". */
export function clashOther(refusal: string | null | undefined): string | null {
  const m = /already gives this car (.+) for [^;]+; this value is/i.exec(String(refusal ?? ""));
  return m ? m[1].trim() : null;
}

/** True when this value's printed line also names the other value (one line, two allowed values). */
export function sameLineNames(row: Pick<FinalRow, "kind" | "key" | "value" | "printed_text" | "printed_text_en">, other: string): boolean {
  return bookWordsSupport({ ...row, value: { ...(row.value ?? {}), value: other } });
}

// ---------------------------------------------------------------------------------------------------------------
// Rule 5: the judge (one Gemini call per page)
// ---------------------------------------------------------------------------------------------------------------

export type JudgeAnswer =
  | { id: string; action: "approve"; cars: string[] }
  | { id: string; action: "fix"; cars: string[]; value: Record<string, unknown>; unproved?: boolean }
  | { id: string; action: "close"; kind: "no_car" | "duplicate" | "other" | "newer_edition"; reason: string };

const FIX_FIELDS: Record<string, string[]> = {
  tyre: ["size", "pressure_kpa", "wheel_size", "load_speed_index"],
  bulb: ["bulb_ref", "wattage_w", "is_led"],
  fluid: ["value", "unit"],
  fuel: ["value", "unit"],
  battery: ["value"],
};

export function valueLabel(row: Pick<FinalRow, "kind" | "key" | "value" | "applies_to">): string {
  const v = row.value ?? {};
  const parts = [v.value, v.size, v.bulb_ref, v.wattage_w ?? v.watts, v.pressure_kpa ? `${v.pressure_kpa} kPa` : null, v.wheel_size]
    .map((x) => (x == null ? "" : String(x).trim()))
    .filter(Boolean);
  const unit = String(v.unit ?? "").trim();
  const remark = String(row.applies_to ?? "").trim();
  return `${row.kind} ${row.key}: ${parts.join(" · ")}${unit ? ` ${unit}` : ""}${remark ? ` (printed for: ${remark})` : ""}`
    .replace(/\s+/g, " ").slice(0, 240);
}

export function buildJudgePrompt(args: { title: string; market: string; pageNo: number; cars: FinalCar[]; rows: FinalRow[] }): string {
  const carIndex = new Map(args.cars.map((c, i) => [c.id, `C${i + 1}`]));
  return [
    `This is page ${args.pageNo} of ${String(args.title || "a car's owner's manual").slice(0, 160)} (market ${args.market || "?"}).`,
    "The maker's book is the only truth. Settle each value below from what THIS page prints. Nobody will check after you.",
    "",
    "The cars this book covers:",
    ...args.cars.map((c) => `- ${carIndex.get(c.id)}: ${c.label}`),
    "",
    "The values (each with the line Roam found for it, when it found one):",
    ...args.rows.slice(0, FINAL_JUDGE_MAX_ROWS).map((r) => {
      const ticked = r.version_ids.map((id) => carIndex.get(id)).filter(Boolean).join(", ") || "none";
      const line = r.printed_text_en || r.printed_text;
      return `- id ${r.id}: ${valueLabel(r)} | cars now: ${ticked}${line ? ` | line: ${String(line).slice(0, 200)}` : ""}${
        r.draft_note ? ` | note: ${String(r.draft_note).slice(0, 160)}` : ""
      }`;
    }),
    "",
    "For each id answer ONE of:",
    '- {"id":"…","action":"approve","cars":["C1",…]} — the page prints exactly this value for those cars (the cars the',
    "  page's words name: 2WD/4WD, CVT/MT, engine, grade, with/without an option). Use only listed cars.",
    '- {"id":"…","action":"fix","cars":["C1",…],"value":{…}} — the page prints a different figure for this item; give',
    "  the corrected fields in English exactly as printed (tyre: size, pressure_kpa, wheel_size; bulb: bulb_ref, wattage_w,",
    "  is_led; fluid / fuel: value, unit; battery: value). A value written in Japanese is turned into its English words.",
    '- {"id":"…","action":"close","kind":"no_car"|"duplicate"|"other","reason":"…"} — the value is for none of the listed',
    "  cars (no_car), repeats another value of this page (duplicate), or the page does not print it (other).",
    "",
    'Return JSON only: {"values":[…]}. No prose, no markdown.',
  ].join("\n");
}

/** A field value the judge gives is kept only when the book's printed words carry it. */
function fieldPrinted(field: string, value: unknown, row: FinalRow): boolean {
  if (typeof value === "boolean") return field === "is_led" ? (!value || /\bLED\b/i.test(linesOf(row).join(" "))) : false;
  const text = String(value ?? "").trim();
  if (!text) return false;
  const all = linesOf(row).join(" \n ");
  if (!all) return false;
  if (field === "unit") return true;
  if (field === "size") return tyreSizeText(text) != null && tyreSizeText(all) === tyreSizeText(text);
  if (/^\d+(?:\.\d+)?$/.test(text)) return numbersIn(all).has(numberKey(text));
  if (field === "wattage_w") return bulbParts(text).watts.split("/").every((p) => numbersIn(all).has(numberKey(p)));
  return bookWordsSupport({ kind: row.kind === "battery" ? "battery" : "fluid", key: row.key, value: { value: text }, printed_text: row.printed_text, printed_text_en: row.printed_text_en });
}

/**
 * A judge approval needs the value's figures on its line. For a tyre the judge reads which column is front and which
 * is rear from the page's headings ("195/65R15 91S 15 × 6 1/2J 260 (2.6) 250 (2.5)"), so the size and this pressure
 * being printed is enough (8 Dec: every such approval was dropped and the value closed as unclear).
 */
export function judgeApprovePrinted(row: FinalRow): boolean {
  if (bookWordsSupport(row)) return true;
  if (row.kind !== "tyre") return false;
  const all = linesOf(row).join(" \n ");
  const raw = String(row.value?.size ?? "");
  const size = tyreSizeText(raw);
  const lineSize = tyreSizeText(all);
  if (size) {
    if (lineSize && lineSize !== size) return false;
  } else {
    // An old-style size ("165R13-6PR LT") the size reader does not know: the line must print it as it is, or print no
    // size at all (the pressure line under the table's size heading).
    if (!raw || lineSize != null) return false;
    const printsSize = /\d{3}\s*R\s*\d{2}/i.test(plainText(all));
    if (printsSize && !compact(all).includes(compact(raw).replace(/LT$/, ""))) return false;
  }
  const p = row.value?.pressure_kpa;
  return p == null || tyrePressures(all).includes(numberKey(String(p)));
}

/** A judge fix in the row's own shape: "195/80R15 107/105N LT" is size + load index; a bulb keeps its watts key. */
export function normaliseFix(row: Pick<FinalRow, "kind" | "value">, changes: Array<[string, unknown]>): Array<[string, unknown]> {
  const out: Array<[string, unknown]> = [];
  for (const [k, v] of changes) {
    if (k === "pressure_kpa") {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) out.push([k, n]);
      continue;
    }
    if (row.kind === "tyre" && k === "size") {
      const m = /^\s*(\S+)\s+(.+?)\s*$/.exec(String(v ?? ""));
      if (m && tyreSizeText(m[1])) {
        out.push(["size", m[1]]);
        if (!changes.some(([k2]) => k2 === "load_speed_index")) out.push(["load_speed_index", m[2]]);
        continue;
      }
    }
    if (row.kind === "bulb" && k === "wattage_w" && row.value && "watts" in row.value && !("wattage_w" in row.value)) {
      const n = Number(String(v).replace(/\s*W$/i, ""));
      if (Number.isFinite(n)) out.push(["watts", n]);
      continue;
    }
    out.push([k, v]);
  }
  return out;
}

/** Stable text of a value, to tell whether two reads gave the same one. */
export function sameValueKey(value: Record<string, unknown> | null | undefined): string {
  const v = value ?? {};
  return JSON.stringify(Object.keys(v).sort().map((k) => [k, typeof v[k] === "string" ? compact(String(v[k])) : v[k]]));
}

/** The judge's answers that pass the guards: listed cars only, a fix only from printed words, a close with a reason. */
export function parseJudgeAnswer(raw: unknown, rows: FinalRow[], cars: FinalCar[]): JudgeAnswer[] {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const list = Array.isArray(obj.values) ? obj.values : Array.isArray(raw) ? (raw as unknown[]) : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const carOf = new Map(cars.map((c, i) => [`C${i + 1}`, c.id]));
  const out: JudgeAnswer[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const a = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    const id = String(a.id ?? "").trim();
    const row = byId.get(id);
    if (!row || seen.has(id)) continue;
    const action = String(a.action ?? "").toLowerCase();
    const named = Array.isArray(a.cars) ? (a.cars as unknown[]).map((c) => String(c).trim().toUpperCase()) : [];
    if (named.some((c) => !carOf.has(c))) continue;
    const pickedCars = named.map((c) => carOf.get(c)!).filter((id2) => !row.newer_edition_car_ids.includes(id2));
    if (action === "close") {
      const kind = String(a.kind ?? "other");
      const reason = String(a.reason ?? "").trim().slice(0, 300);
      if (!["no_car", "duplicate", "other"].includes(kind) || reason.length < 10) continue;
      seen.add(id);
      out.push({ id, action: "close", kind: kind as "no_car" | "duplicate" | "other", reason });
      continue;
    }
    if (!pickedCars.length) {
      // Every car the judge named is decided by a newer edition of the book (8 Dec: Hilux / HiAce tyre tables).
      if (named.length && (action === "approve" || action === "fix")) {
        seen.add(id);
        out.push({ id, action: "close", kind: "newer_edition", reason: "A newer edition of this book decides for the cars this figure is printed for; kept as evidence." });
      }
      continue;
    }
    if (action === "approve") {
      // An approval is the value as it stands: it must be English and printed (a Japanese value needs a fix).
      if (CJK.test(String(row.value?.value ?? ""))) continue;
      if (row.printed_text && !judgeApprovePrinted(row)) continue;
      seen.add(id);
      out.push({ id, action: "approve", cars: [...new Set(pickedCars)] });
      continue;
    }
    if (action === "fix") {
      const given = a.value && typeof a.value === "object" && !Array.isArray(a.value) ? (a.value as Record<string, unknown>) : {};
      const allowed = FIX_FIELDS[row.kind] ?? [];
      // Only what the judge actually changes must be printed; a field it repeats, or leaves empty, stays as it is.
      const changes = normaliseFix(row, Object.entries(given).filter(([k, v]) => allowed.includes(k) && v != null && v !== ""))
        .filter(([k, v]) => sameValueKey({ [k]: v }) !== sameValueKey({ [k]: row.value?.[k] }));
      if (!changes.length) continue;
      const printed = changes.every(([k, v]) => fieldPrinted(k, v, row));
      // No printed line at all (Plan T never found the value's words on the page): the judge's reading is the only
      // evidence, so the fix is kept as "unproved" and applied only when a second read gives the same value.
      if (!printed && linesOf(row).length) continue;
      const value: Record<string, unknown> = { ...(row.value ?? {}) };
      for (const [k, v] of changes) value[k] = v;
      if (CJK.test(String(value.value ?? ""))) continue;
      seen.add(id);
      out.push({ id, action: "fix", cars: [...new Set(pickedCars)], value, ...(printed ? {} : { unproved: true }) });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// The pass (worker)
// ---------------------------------------------------------------------------------------------------------------

export type FinalPassDeps = {
  supabase: SupabaseClient;
  model: string;
  mode: Exclude<FinalCheckMode, "off">;
  readPage: (input: { model: string; prompt: string; pdfBytes: Uint8Array; pageNo: number; picture?: boolean }) => Promise<unknown>;
  pagePdf: (manual: DecideManual, pageNo: number) => Promise<Uint8Array>;
  checkGuards: () => Promise<void>;
  noteSpend?: (usd: number) => Promise<void>;
  now: () => Date;
};

export type FinalPassResult = {
  mode: string;
  run: string | null;
  books: number;
  approved: number;
  fixed: number;
  merged: number;
  closed: number;
  judged: number;
  tried: number;
  stopped: string | null;
};

type LogRow = {
  run_id: string;
  mode: "dry" | "on";
  manual_id: string;
  spec_id: string;
  action: "approve" | "merge" | "fix" | "close" | "judge" | "tried" | "refused";
  rule: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
};

async function rpc<T>(supabase: SupabaseClient, name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message ?? String(error)}`);
  return data as T;
}

const ROW_COLUMNS =
  "id, manual_id, kind, key, value, applies_to, version_ids, newer_edition_car_ids, draft_note, printed_text, printed_text_en, printed_tries, evidence_page, final_tries";

function toRow(r: Record<string, unknown>): FinalRow {
  const ids = (x: unknown) => (Array.isArray(x) ? (x as unknown[]).map(String) : []);
  return {
    id: String(r.id),
    manual_id: String(r.manual_id),
    kind: String(r.kind ?? ""),
    key: String(r.key ?? ""),
    value: r.value && typeof r.value === "object" ? (r.value as Record<string, unknown>) : {},
    applies_to: r.applies_to == null ? null : String(r.applies_to),
    version_ids: ids(r.version_ids),
    newer_edition_car_ids: ids(r.newer_edition_car_ids),
    draft_note: r.draft_note == null ? null : String(r.draft_note),
    printed_text: r.printed_text == null ? null : String(r.printed_text),
    printed_text_en: r.printed_text_en == null ? null : String(r.printed_text_en),
    printed_tries: Number(r.printed_tries ?? 0) || 0,
    evidence_page: r.evidence_page == null ? null : Number(r.evidence_page),
    final_tries: Number(r.final_tries ?? 0) || 0,
  };
}

/** The cars the book's values already sit on, with a plain label for the judge. Light: one indexed read each. */
async function bookCars(supabase: SupabaseClient, manualId: string): Promise<FinalCar[]> {
  const { data, error } = await supabase
    .from("maintenance_manual_spec_row")
    .select("version_ids")
    .eq("manual_id", manualId)
    .in("status", ["draft", "active"])
    .limit(2000);
  if (error) throw error;
  const ids = [...new Set(((data ?? []) as Array<{ version_ids: unknown }>).flatMap((r) => (Array.isArray(r.version_ids) ? r.version_ids.map(String) : [])))];
  if (!ids.length) return [];
  const { data: cars, error: carError } = await supabase
    .from("vehicle_catalog")
    .select("id, make, model, production_start_year, production_end_year, drivetrain, transmission, engine_code, engine_type, engine_displacement_cc, catalog_trim, market")
    .in("id", ids.slice(0, 60));
  if (carError) throw carError;
  return ((cars ?? []) as Array<Record<string, unknown>>).map((c) => ({
    id: String(c.id),
    label: [
      `${c.make ?? ""} ${c.model ?? ""}`.trim(),
      c.production_start_year ? `${c.production_start_year}-${c.production_end_year ?? ""}` : null,
      c.drivetrain,
      c.transmission,
      c.engine_code,
      c.engine_type,
      c.engine_displacement_cc ? `${c.engine_displacement_cc} cc` : null,
      c.catalog_trim,
      c.market,
    ].map((x) => (x == null ? "" : String(x).trim())).filter(Boolean).join(" · "),
  }));
}

type ApproveOutcome = { ok: true } | { ok: false; refusal: string };

async function approve(supabase: SupabaseClient, spec: string, cars: string[], reason: string, run: string): Promise<ApproveOutcome> {
  try {
    const rows = await rpc<Array<Record<string, unknown>>>(supabase, "maintenance_manual_spec_approve", {
      p_spec_id: spec,
      p_version_ids: cars,
      p_actor: null,
      p_rule_reason: reason,
      p_rule_run: run,
    });
    const list = Array.isArray(rows) ? rows : [];
    const written = list.filter((r) => r.refused_reason == null && r.written_version_id != null);
    if (written.length) return { ok: true };
    return { ok: false, refusal: String(list.find((r) => r.refused_reason)?.refused_reason ?? "nothing was written") };
  } catch (err) {
    return { ok: false, refusal: err instanceof Error ? err.message : String(err) };
  }
}

/** The value the book already gives the car, found by its text among the book's approved values of that key. */
async function findOtherRow(supabase: SupabaseClient, row: FinalRow, otherText: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("maintenance_manual_spec_row")
    .select("id, value, version_ids")
    .eq("manual_id", row.manual_id)
    .eq("kind", row.kind)
    .eq("key", row.key)
    .in("status", ["active"])
    .limit(50);
  if (error) throw error;
  const want = compact(otherText);
  const hit = ((data ?? []) as Array<Record<string, unknown>>).find((r) => {
    const v = (r.value ?? {}) as Record<string, unknown>;
    return compact(String(v.value ?? "")) === want && Array.isArray(r.version_ids) &&
      (r.version_ids as unknown[]).map(String).some((id) => row.version_ids.includes(id));
  });
  return hit ? String(hit.id) : null;
}

/** A few books a run: every ready value settled, logged, and (mode "on") written. Never throws for one value. */
export async function runFinalPass(
  deps: FinalPassDeps,
  opts: { books?: number; budgetMs: number; startedAt?: number },
): Promise<FinalPassResult> {
  const started = opts.startedAt ?? deps.now().getTime();
  const timeLeft = () => opts.budgetMs - (deps.now().getTime() - started);
  const dry = deps.mode === "dry";
  const result: FinalPassResult = {
    mode: deps.mode, run: null, books: 0, approved: 0, fixed: 0, merged: 0, closed: 0, judged: 0, tried: 0, stopped: null,
  };

  const books = await rpc<Array<Record<string, unknown>>>(deps.supabase, "mm_final_books_next", {
    p_limit: Math.max(1, Math.min(opts.books ?? FINAL_BOOKS_PER_RUN, 20)),
    p_mode: deps.mode,
  });
  const list = Array.isArray(books) ? books : [];
  if (!list.length) return result;

  const run = dry ? crypto.randomUUID() : String(await rpc<string>(deps.supabase, "mm_decide_run_start", {
    p_mode: "apply", p_source: "worker", p_manual_id: null, p_created_by: null,
  }));
  result.run = run;
  const logs: LogRow[] = [];
  const log = (row: FinalRow, action: LogRow["action"], rule: string, after: Record<string, unknown> | null, reason: string | null, before?: Record<string, unknown> | null) =>
    logs.push({ run_id: run, mode: dry ? "dry" : "on", manual_id: row.manual_id, spec_id: row.id, action, rule, before: before ?? null, after, reason });
  const tried: string[] = [];
  let judgePages = 0;

  /** Close (rule 4/6 or the judge). */
  const doClose = async (row: FinalRow, kind: string, reason: string, rule: string) => {
    log(row, "close", rule, { kind }, reason);
    if (!dry) await rpc<boolean>(deps.supabase, "mm_final_close", { p_spec_id: row.id, p_kind: kind, p_reason: reason, p_run_id: run });
    result.closed += 1;
  };

  /** Approve; on "the book already gives this car X" where this line also names X, merge (rule 2). */
  const doApprove = async (row: FinalRow, cars: string[], reason: string, rule: string, before?: Record<string, unknown> | null) => {
    if (dry) {
      log(row, "approve", rule, { cars, value: row.value }, reason, before);
      result.approved += 1;
      return;
    }
    const out = await approve(deps.supabase, row.id, cars, reason, run);
    if (out.ok) {
      log(row, "approve", rule, { cars, value: row.value }, reason, before);
      result.approved += 1;
      return;
    }
    const other = clashOther(out.refusal);
    if (other && sameLineNames(row, other)) {
      const otherId = await findOtherRow(deps.supabase, row, other);
      const mine = String(row.value?.value ?? "").trim();
      if (otherId && mine) {
        const old = await rpc<Record<string, unknown> | null>(deps.supabase, "mm_final_also_add", { p_spec_id: otherId, p_also: mine });
        logs.push({ run_id: run, mode: "on", manual_id: row.manual_id, spec_id: otherId, action: "merge", rule: "same_line", before: old ? { value: old } : null, after: { also: mine }, reason: "The book prints both on one line; this one is also allowed." });
        await doClose(row, "duplicate", `The book prints this on the same line as ${other.slice(0, 120)}; it is kept as also allowed.`, "same_line");
        result.merged += 1;
        return;
      }
    }
    // The one approve writer said no. A newer edition deciding for the car is the answer itself; any other refusal
    // (the book already gives the car another figure) is closed on the second try with the writer's own words.
    if (/newer edition already gives/i.test(out.refusal)) {
      await doClose(row, "newer_edition", `Kept as evidence: ${out.refusal}`.slice(0, 500), "newer_edition");
      return;
    }
    if (row.final_tries >= 1) {
      await doClose(row, "other", `Not approved twice: ${out.refusal}`.slice(0, 500), "refused");
      return;
    }
    log(row, "refused", rule, { cars }, out.refusal.slice(0, 500));
    tried.push(row.id);
  };

  for (const book of list) {
    if (timeLeft() < 5_000) {
      result.stopped = "time";
      break;
    }
    const manual: DecideManual = {
      id: String(book.manual_id ?? ""),
      title: String(book.title ?? ""),
      market: String(book.market ?? ""),
      fileKey: String(book.file_key ?? ""),
      pageOffset: Number(book.page_offset ?? 0) || 0,
    };
    if (!manual.id) continue;
    result.books += 1;
    try {
      let query = deps.supabase
        .from("maintenance_manual_spec_row")
        .select(ROW_COLUMNS)
        .eq("manual_id", manual.id)
        .eq("status", "draft")
        .lt("final_tries", 2)
        // 8 Dec: a value already set aside (a newer edition decides its cars, or the same lamp twice) is not waiting.
        .is("set_aside_kind", null)
        .order("evidence_page", { ascending: true })
        .limit(FINAL_ROWS_PER_BOOK);
      const { data, error } = await query;
      if (error) throw error;
      const done = dry ? await dryDone(deps.supabase, manual.id) : new Set<string>();
      const rows = ((data ?? []) as Array<Record<string, unknown>>).map(toRow).filter((r) => !done.has(r.id));

      const toJudge: FinalRow[] = [];
      for (const row of rows) {
        const plan = planRow(row);
        try {
          if (plan.action === "skip") continue;
          if (plan.action === "close") await doClose(row, plan.kind, plan.reason, "note");
          else if (plan.action === "approve") await doApprove(row, plan.cars, "the book's printed words match", "book_words");
          else if (plan.action === "fix") {
            log(row, "fix", plan.rule, { value: plan.value }, plan.why, { value: row.value });
            if (!dry) await rpc(deps.supabase, "mm_final_fix", { p_spec_id: row.id, p_value: plan.value });
            result.fixed += 1;
            await doApprove({ ...row, value: plan.value }, plan.cars, "fixed to the book's printed words", "one_letter");
          } else toJudge.push(row);
        } catch (err) {
          console.error("[maintenance-manual-final] value failed", row.id, err instanceof Error ? err.message : String(err));
          tried.push(row.id);
        }
      }

      // Rule 5: the judge, one read per page, while time and the budget allow.
      const pages = new Map<number, FinalRow[]>();
      for (const row of toJudge) {
        if (row.evidence_page == null) {
          if (row.final_tries >= 1) await doClose(row, "other", "The book is unclear here (2 reads).", "unclear");
          else tried.push(row.id);
          continue;
        }
        pages.set(row.evidence_page, [...(pages.get(row.evidence_page) ?? []), row]);
      }
      const cars = pages.size ? await bookCars(deps.supabase, manual.id) : [];
      // A dense page (a van's tyre table: 40+ values) is asked in groups, or the answer runs out before the last ones.
      const asks: Array<[number, FinalRow[]]> = [];
      for (const [pageNo, all] of pages) {
        for (let i = 0; i < all.length; i += FINAL_JUDGE_GROUP) asks.push([pageNo, all.slice(i, i + FINAL_JUDGE_GROUP)]);
      }
      for (const [pageNo, pageRows] of asks) {
        if (judgePages >= FINAL_JUDGE_PAGES_PER_RUN || timeLeft() < FINAL_JUDGE_MIN_MS || result.stopped) break;
        try {
          await deps.checkGuards();
        } catch (err) {
          if (err instanceof ProviderBlockedError) {
            result.stopped = "budget";
            break;
          }
          throw err;
        }
        let raw: unknown;
        try {
          raw = await deps.readPage({
            model: deps.model,
            prompt: buildJudgePrompt({ title: manual.title, market: manual.market, pageNo, cars, rows: pageRows }),
            pdfBytes: await deps.pagePdf(manual, pageNo),
            pageNo,
            picture: true,
          });
        } catch (err) {
          const text = err instanceof Error ? err.message : String(err);
          if (err instanceof ProviderBlockedError || /HTTP (402|429)/.test(text)) {
            result.stopped = err instanceof ProviderBlockedError ? "budget" : "provider";
            break;
          }
          console.error("[maintenance-manual-final] judge read failed", manual.id, pageNo, text);
          raw = null;
        }
        judgePages += 1;
        if (deps.noteSpend && raw != null) {
          await deps.noteSpend(manualPageReadCostUSD(1)).catch((e) => console.error("[maintenance-manual-final] spend not saved", e));
        }
        const answers = raw == null ? [] : parseJudgeAnswer(raw, pageRows, cars);
        const byId = new Map(answers.map((a) => [a.id, a]));
        // The value an earlier read proposed for a value with no printed line (two reads must agree).
        const unprovedIds = answers.filter((a) => a.action === "fix" && a.unproved).map((a) => a.id);
        const earlier = new Map<string, string>();
        if (unprovedIds.length) {
          const { data: prev } = await deps.supabase.from("mm_final_log").select("spec_id, after")
            .in("spec_id", unprovedIds).eq("mode", dry ? "dry" : "on").eq("action", "tried");
          for (const p of (prev ?? []) as Array<{ spec_id: string; after: Record<string, unknown> | null }>) {
            const proposed = p.after?.proposed as Record<string, unknown> | undefined;
            if (proposed) earlier.set(String(p.spec_id), sameValueKey(proposed));
          }
        }
        for (const row of pageRows.slice(0, FINAL_JUDGE_MAX_ROWS)) {
          const a = byId.get(row.id);
          try {
            if (!a) {
              if (row.final_tries >= 1) await doClose(row, "other", "The book is unclear here (2 reads).", "unclear");
              else {
                // Keep what the judge said (if anything) so a dropped answer can be read later.
                const said = (Array.isArray((raw as { values?: unknown[] } | null)?.values) ? (raw as { values: unknown[] }).values : [])
                  .find((x) => x && typeof x === "object" && String((x as Record<string, unknown>).id ?? "") === row.id);
                log(row, "tried", "judge_no_answer", said ? { judge: said as Record<string, unknown> } : null, said ? "answer dropped by the guards" : null);
                tried.push(row.id);
              }
              continue;
            }
            if (a.action === "fix" && a.unproved && earlier.get(row.id) !== sameValueKey(a.value)) {
              if (row.final_tries >= 1 && earlier.has(row.id)) {
                await doClose(row, "other", "Two reads of the page gave different figures for this value.", "unclear");
              } else {
                log(row, "tried", "judge_one_read", { proposed: a.value, cars: a.cars }, "The page read gives another figure; waiting for a second read to agree.");
                // The first proposal never uses up the last try: the next read always gets to agree or disagree
                // (both settle the value), so a value can't stop at the try limit still waiting.
                if (row.final_tries < 1 || earlier.has(row.id)) tried.push(row.id);
              }
              continue;
            }
            result.judged += 1;
            if (a.action === "close") await doClose(row, a.kind, a.reason, "judge");
            else if (a.action === "approve") await doApprove(row, a.cars, "the page read for this value agrees", "judge");
            else {
              if (!dry) {
                try {
                  await rpc(deps.supabase, "mm_final_fix", { p_spec_id: row.id, p_value: a.value });
                } catch (err) {
                  // The book already has this exact value for this line (another row): this one is the copy.
                  if (/once_per_book|duplicate key/i.test(err instanceof Error ? err.message : String(err))) {
                    await doClose(row, "duplicate", "The book already gives this figure for this line in another value; this copy is set aside.", "duplicate_fix");
                    continue;
                  }
                  throw err;
                }
              }
              log(row, "fix", "judge", { value: a.value }, a.unproved ? "Two reads of the page agree on this figure." : "The page prints a different figure.", { value: row.value });
              result.fixed += 1;
              await doApprove({ ...row, value: a.value }, a.cars, a.unproved ? "two reads of the page agree" : "fixed to the book's printed words", a.unproved ? "two_reads" : "judge");
            }
          } catch (err) {
            console.error("[maintenance-manual-final] judge value failed", row.id, err instanceof Error ? err.message : String(err));
            tried.push(row.id);
          }
        }
      }
    } catch (err) {
      console.error("[maintenance-manual-final] book failed", manual.id, err instanceof Error ? err.message : String(err));
    }
  }

  if (logs.length) {
    const { error } = await deps.supabase.from("mm_final_log").insert(logs);
    if (error) console.error("[maintenance-manual-final] log not saved", error.message);
  }
  if (!dry && tried.length) result.tried = await rpc<number>(deps.supabase, "mm_final_tried", { p_ids: [...new Set(tried)] });
  if (!dry) {
    await rpc(deps.supabase, "mm_decide_run_finish", {
      p_run_id: run,
      p_approved: result.approved,
      p_waited: result.tried,
      p_second_reads: result.judged,
      p_second_reads_needed: 0,
      p_stopped: result.stopped,
      p_set_aside: result.closed,
    }).catch((err) => console.error("[maintenance-manual-final] run not finished", err));
  }
  return result;
}

/** Dry mode: the values of a book already written to the log in dry mode (never offered twice). */
async function dryDone(supabase: SupabaseClient, manualId: string): Promise<Set<string>> {
  const { data } = await supabase.from("mm_final_log").select("spec_id").eq("manual_id", manualId).eq("mode", "dry").limit(5000);
  return new Set(((data ?? []) as Array<{ spec_id: string }>).map((r) => String(r.spec_id)));
}
