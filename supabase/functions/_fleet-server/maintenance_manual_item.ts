/**
 * Step D (W-08 / W-09, D-2 … D-4): how two readings of ONE printed item are compared.
 *
 * The database is the truth for the decide rule; this file is the edge's copy of the small amount of it the readers
 * need while a page is being read a second or third time:
 *   - the item's label and printed remark (`private.mm_spec_label_for` / `private.mm_condition_remark`), so a row for
 *     another size, another label or the base figure is never "the other answer" (D-2);
 *   - a tyre size printed in a remark is never a car condition (D-6);
 *   - a fluid is compared by type word + product code, so "CVT Fluid TC or FE" agrees with "CVT Fluid TC" (D-4);
 *   - a bulb is compared after one normaliser: watts / wattage, "55/60" = "60/55", LED, and never a legend letter.
 *
 * Keep in step with private.mm_spec_label_for, private.mm_condition_remark, private.mm_tyre_size_text and
 * private.mm_without_tyre_size in supabase/migrations/20261205173020_mm_waiting_stepd_reading.sql.
 */
import { conditionOf, specConditionOfCode } from "./spec_condition.ts";
import { specKeyFor } from "./manual_placement.ts";

/** The tyre size printed in a remark, as size only ("185/55R16.83V" -> "185/55R16"). NULL when it prints none. */
export function tyreSizeText(text: string | null | undefined): string | null {
  const m = /(T?)(\d{3})\s*\/\s*(\d{2})\s*(ZR|R|D)?\s*[.\s]*(\d{2})/i.exec(String(text ?? "").toUpperCase());
  if (!m) return null;
  return `${m[1]}${m[2]}/${m[3]}${m[4] ?? "R"}${m[5]}`.toUpperCase();
}

/** A remark with the tyre size and the word "tyre" (same wheel) taken out. NULL when nothing is left. */
export function withoutTyreSize(text: string | null | undefined): string | null {
  const out = String(text ?? "")
    .replace(/T?\d{3}\s*\/\s*\d{2}\s*(ZR|R|D)?\s*[.\s]*\d{2}([.\s]*\d{2,3})?([.\s]*[A-Z]{1,2})?/gi, " ")
    .replace(/\b(tyres?|tires?)\b|タイヤ(装備車)?/gi, " ")
    .replace(/^[\s,;]+|[\s,;]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return out || null;
}

/** The "including 0.40 L reserve tank" note a capacity row prints beside its figure. */
export function reserveTankNote(text: string | null | undefined): string | null {
  const m = /(incl(?:uding|\.)[^,;()]*reserve tank[^,;()]*)/i.exec(String(text ?? ""));
  return m ? m[1].trim() : null;
}

/** One label's spelling: lower case, single spaces, nothing at either end. */
export function labelText(text: string | null | undefined): string | null {
  const out = String(text ?? "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/^[\s,;.:/]+|[\s,;.:/]+$/g, "")
    .trim();
  return out || null;
}

/** Words that never tell two options apart. The words that turn a figure around (except, without, no, not, non) are NOT here. */
const LABEL_FILLER = new Set(["with", "the", "a", "an", "vehicle", "vehicles", "specification", "specifications", "model", "models"]);
/** The words that turn the rest of their part of a label around (7 Dec). */
const LABEL_NEGATION = new Set(["without", "except", "no", "not", "non"]);

/**
 * 6 Dec 2026 — one label's identity, for COMPARING only (the screen keeps `labelText`). Two spellings of one printed
 * option are one key ("4WD, wide body" = "Wide-body 4WD"); "with rear wiper" and "without rear wiper" stay two keys;
 * the drain words (drain / refill / at change / 交換時 ...) are one key. Letters of every script are kept, so a
 * Japanese label never turns into nothing.
 */
export function specLabelKey(label: string | null | undefined): string | null {
  const text = String(label ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/交換時|ドレン|補充時/g, " drain ")
    .replace(/\bat\s+change\b/g, " drain ");
  // 7 Dec: a word after "without / except / no / not / non" in the same part of the label (parts end at , ; : and
  // brackets) is that word turned around, kept as "!word". Before, "with heater, … without power heater" and "without
  // heater, … with power heater" were one key (the Coaster cold-climate coolant table waited for the owner).
  // 7 Dec (round 2): a word is counted once per part, but a word printed again in another part counts again, so "With
  // heater, cold-climate vehicle with power heater" (heater ×2) is not "Cold-climate vehicle with power heater"
  // (heater ×1) — the Coaster coolant table prints 23 L and 22 L under those two.
  const words: string[] = [];
  for (const part of text.split(/[,;:()[\]、，]+/)) {
    let negated = false;
    const own = new Set<string>();
    for (const raw of part.split(/[^\p{L}\p{N}]+/u)) {
      if (!raw) continue;
      if (LABEL_NEGATION.has(raw)) {
        negated = true;
        continue;
      }
      const w = /^(drain|drained|drainage|refill)$/.test(raw) ? "drain" : raw;
      if (LABEL_FILLER.has(w)) continue;
      own.add(negated ? `!${w}` : w);
    }
    words.push(...own);
  }
  if (!words.length) return null;
  return words.sort().join(" ");
}

/**
 * The words after the lamp's own name ("Halogen headlamp", "GX, AX"). The Step C rule, for the reader's own rows.
 */
export function lampFittingWords(printed: string | null | undefined, appliesTo: string | null | undefined): string | null {
  const whole = [printed, appliesTo].map((x) => String(x ?? "").trim()).filter(Boolean).join(" ");
  if (!/[—–‐‑−,]/.test(whole)) return null;
  const after = whole
    .replace(/^[^—–‐‑−,]*[—–‐‑−,]/, "")
    .replace(/^[\s—–‐‑−,]+/, "")
    .trim();
  return after || null;
}

/**
 * The printed remark as the decide helpers read it: footnote marks and a refill note are not conditions, a tyre size is
 * not a car version, and a bulb's own note / lamp name join its remark.
 */
export function conditionRemark(
  kind: string,
  appliesTo: string | null | undefined,
  value: Record<string, unknown> | null | undefined,
): string | null {
  let out = String(appliesTo ?? "")
    .replace(/※[0-9０-９]*[:：]?|[*＊][0-9０-９]+[:：]?/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  out = out
    .replace(/\(?\s*(incl(?:uding|\.)[^,;()]*reserve tank[^,;()]*)\)?/gi, " ")
    .replace(/^[\s,;]+|[\s,;]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const size = tyreSizeText(out);
  if (size) {
    const own = String(value?.size ?? "").toUpperCase().replace(/\s+/g, "");
    if (kind !== "tyre" || (own !== "" && own.includes(size))) {
      out = withoutTyreSize(out) ?? "";
    }
  }
  if (kind !== "bulb" || !value) return out || null;
  const grade = String(value.grade_note ?? "").trim();
  const name = String(value.printed_name ?? "").trim();
  if (grade && grade.toLowerCase() !== out.toLowerCase()) out = [out, grade].filter(Boolean).join(", ");
  if (name && name.toLowerCase() !== out.toLowerCase() && name.toLowerCase() !== grade.toLowerCase()) {
    out = [out, name].filter(Boolean).join(", ");
  }
  out = out.replace(/\s+/g, " ").trim();
  return out || null;
}

/**
 * Review R-D4: the position word the item itself carries is not part of its label — the edge copy of
 * `private.mm_without_tyre_position` (Step C W-10): a tyre's own front / rear / spare, and for any other item the
 * position its resolved key names (a rear differential is the plain differential key).
 */
export function withoutItemPosition(kind: string, key: string, printed: string | null | undefined): string | null {
  const text = String(printed ?? "");
  const k = String(key ?? "").toLowerCase().trim();
  let pos: "front" | "rear" | "spare" | null = null;
  if (kind === "tyre" && (k === "front" || k === "rear" || k === "spare")) {
    pos = k;
  } else {
    const derived = String(specKeyFor(kind, k, printed ?? null).key ?? "").toLowerCase();
    if (/(^|_)front(_|$)/.test(derived)) pos = "front";
    else if (/(^|_)rear(_|$)/.test(derived)) pos = "rear";
    else if (/^differential_oil/.test(derived)) pos = "rear";
  }
  if (!pos) return printed ?? null;
  const words = pos === "front" ? "front|フロント" : pos === "rear" ? "rear|リヤ|リア" : pos;
  const out = text
    .replace(new RegExp(`(^|[\\s,(/])(?:${words})(?=$|[\\s,)/])`, "gi"), "$1 ")
    .replace(/^[\s,;]+|[\s,;]+$/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return out || null;
}

const DRAIN_WORD = /\b(at change|drain(?:ed|age)?|refill)\b|交換時|ドレン|補充時/i;

/**
 * The book's own label for one figure (NULL for the item's plain figure), as `private.mm_spec_label_for` reads it.
 * A tyre size on a non-tyre row and the drain words are labels; an option word is the label; a narrow or "without"
 * word is the plain figure.
 */
export function specLabelFor(
  kind: string,
  key: string,
  appliesTo: string | null | undefined,
  value: Record<string, unknown> | null | undefined,
): string | null {
  if (kind === "bulb") {
    const remark = String(value?.printed_name ?? "").trim() || key;
    return labelText(lampFittingWords(remark, appliesTo));
  }
  if (kind !== "tyre") {
    const size = tyreSizeText(appliesTo);
    if (size) return labelText(size);
  }
  const drain = DRAIN_WORD.exec(String(appliesTo ?? ""));
  if (drain) return labelText(drain[1]);
  const remark = conditionRemark(kind, appliesTo, value);
  if (!remark) return null;
  const cond = conditionOf(kind, key, appliesTo);
  if (!cond || cond.startsWith("?") || cond.startsWith("~")) return null;
  const parts = cond.split("+");
  const last = parts[parts.length - 1] ?? "";
  if (last.startsWith("!")) return null;
  if (specConditionOfCode(last)?.family !== "option") return null;
  return labelText(withoutItemPosition(kind, key, remark));
}

/* ----------------------------------------------------------------------------------------------------------------
 * D-4 (W-09): a fluid is its type word + product code
 * -------------------------------------------------------------------------------------------------------------- */

/** The maker's own wrapper words: never part of a fluid's code (D-4: 純正 = Genuine). */
const MAKER_WRAPPER = /\b(toyota|lexus|daihatsu|honda|acura|nissan|infiniti|datsun|mazda|suzuki|mitsubishi|subaru|isuzu|hino|hyundai|kia|genuine|original|certified|approved)\b|純正/g;
const FILLER = /\b(or equivalent|the equivalent|equivalent)\b/g;
/** The product codes the books print (D-4); a code with a digit is its own shape. The type words (CVT, ATF, MTF) are
 * NOT codes: they say which fluid it is, and two CTVs of one type still have to name the same product code. */
const CODE_WORDS = /\b(DW-?\d+|WS|TC|FE|TE|LX|DOT\s*\d|SP|SN|SM|SL|GF-?\d[A-Z]?|ULTRA NEXT)\b/g;

type FluidParts = { type: string | null; codes: string[]; words: string };

function fluidType(text: string): string | null {
  const t = String(text ?? "").toLowerCase();
  if (/cvt|cvtf|transaxle|e-?axle|ハイブリッドトランスアクスル|トランスアクスル/.test(t)) return "transaxle";
  if (/\batf\b|automatic transmission/.test(t)) return "at";
  if (/\bmtf\b|manual transmission/.test(t)) return "mt";
  if (/transfer/.test(t)) return "transfer";
  if (/differential|hypoid|\bgear oil\b/.test(t)) return "differential";
  if (/power steering|パワーステアリング/.test(t)) return "power_steering";
  if (/clutch|クラッチ/.test(t)) return "clutch";
  if (/brake|ブレーキ/.test(t)) return "brake";
  if (/washer|ウォッシャー/.test(t)) return "washer";
  if (/coolant|antifreeze|llc|クーラント/.test(t)) return "coolant";
  if (/engine oil|motor oil|エンジンオイル/.test(t)) return "engine_oil";
  return null;
}

function fluidParts(text: string): FluidParts {
  const raw = String(text ?? "");
  const type = fluidType(raw);
  // A code is printed in capitals; take the known code words and any other all-capitals short token that is not a
  // type word. The whole text is read, so "TC or FE" gives both codes ("A or B" agrees with A and with B).
  const codes: string[] = [];
  for (const m of raw.matchAll(CODE_WORDS)) {
    const code = m[1].toUpperCase().replace(/\s+/g, " ");
    if (!codes.includes(code)) codes.push(code);
  }
  const words = raw
    .toLowerCase()
    .replace(MAKER_WRAPPER, " ")
    .replace(FILLER, " ")
    .replace(/\b(cvt|cvtf|transaxle|e-axle|e axle|atf|mtf|automatic|manual|transmission|transfer|differential|hypoid|gear|power steering|clutch|brake|washer|coolant|antifreeze|llc|engine|motor|oil|fluid|type|exchange|fill)\b|ハイブリッドトランスアクスル|トランスアクスル|パワーステアリング|クラッチ|ブレーキ|ウォッシャー|クーラント|エンジンオイル/g, " ")
    .replace(CODE_WORDS, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return { type, codes, words };
}

/** The SAE viscosities a fluid text prints ("0W-20", "75W-90"), spelled one way. */
function viscosities(text: string): string[] {
  return [...String(text ?? "").toUpperCase().matchAll(/\b(\d{1,2})\s*W\s*-?\s*(\d{1,3})\b/g)].map((m) => `${m[1]}W-${m[2]}`);
}

/**
 * D-4: the same code of the same fluid type agrees ("Toyota Genuine CVT Fluid TC or FE" with "CVT Fluid TC",
 * "e-Transaxle Fluid TE" with "e-Axle Fluid TE"); two different codes, or two different words with no code
 * ("Drive Battery Coolant" / "Traction Battery Coolant"), do not.
 */
export function fluidValuesAgree(a: string, b: string, specKey?: string | null): boolean {
  const x = fluidParts(a);
  const y = fluidParts(b);
  // Review R-D2: a grade row often prints no type word ("Honda Genuine ULTRA NEXT", "API SN/RC or ILSAC"); the item
  // itself (engine_oil_grade, coolant_type …) says which fluid it is.
  const keyType = fluidType(String(specKey ?? "").replace(/_/g, " "));
  const xType = x.type ?? keyType;
  const yType = y.type ?? keyType;
  if (!xType || !yType || xType !== yType) return false;
  // Review R-D3: one shared code is not enough when the two print different viscosities ("SP 0W-20" vs "SP 0W-16").
  const vx = viscosities(a);
  const vy = viscosities(b);
  if (vx.length && vy.length && !vx.some((v) => vy.includes(v))) return false;
  if (x.codes.length && y.codes.length) return x.codes.some((c) => y.codes.includes(c));
  if (x.codes.length || y.codes.length) return false;
  return x.words === y.words;
}

/* ----------------------------------------------------------------------------------------------------------------
 * D-2: a bulb after one normaliser
 * -------------------------------------------------------------------------------------------------------------- */

type BulbParts = { ref: string; watts: string; led: boolean };

function bulbWatts(token: string): string {
  const clean = token.toUpperCase().replace(/\s*W$/, "");
  if (!clean.includes("/")) return String(Number(clean));
  const [left, right] = clean.split("/").map((x) => Number(x));
  if (!Number.isFinite(left) || !Number.isFinite(right)) return clean;
  // "55/60" and "60/55" are the same printed pair.
  return left <= right ? `${left}/${right}` : `${right}/${left}`;
}

/** A bulb as its reference and its watts: "16 W" / "16", "H4 60/55" / "H4 55/60", "LED" / is_led. */
export function bulbParts(text: string | null | undefined): BulbParts {
  let t = String(text ?? "").toUpperCase().replace(/\s+/g, " ").trim();
  const led = /\bLED\b/.test(t);
  t = t.replace(/\bLED\b/g, " ").trim();
  // 7 Dec: a bracket holding a figure is part of the bulb ("H4(60/55W)" = "H4 60/55W"); one holding only words is a
  // colour or a note ("12V-21W(橙色)") and is dropped.
  t = t.replace(/\(([^)]*\d[^)]*)\)/g, " $1 ").replace(/\([^)]*\)?/g, " ").replace(/\s+/g, " ").trim();
  const refs: string[] = [];
  let watts = "";
  for (const raw of t.split(" ").filter(Boolean)) {
    // 7 Dec: a Japanese book prints the bulb as volts + watts ("12V-5W", "12V-60/55W", "12V-21W(橙色)"). The volts are
    // not a bulb reference: "12V-5W" is the 5 W bulb, the same as "5".
    let token = raw;
    const volts = token.match(/^\d{1,2}V-?(.*)$/);
    if (volts) {
      token = volts[1];
      if (!token) continue;
    }
    if (/^\d{1,3}(?:\/\d{1,3})?W?$/.test(token)) {
      watts = bulbWatts(token);
      continue;
    }
    refs.push(token.replace(/[^A-Z0-9/-]/g, ""));
  }
  let ref = refs.join(" ").replace(/\s+/g, " ").trim();
  // A single letter is never a bulb reference: it is the table's legend letter (D-1 / D-2).
  if (/^[A-Z]$/.test(ref)) ref = "";
  return { ref, watts, led };
}

export function bulbValuesAgree(a: string, b: string): boolean {
  const x = bulbParts(a);
  const y = bulbParts(b);
  return x.ref === y.ref && x.watts === y.watts;
}
