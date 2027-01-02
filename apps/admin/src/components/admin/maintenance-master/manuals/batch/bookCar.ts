/**
 * Filling Dominion's Add vehicle form from the book already in hand (BU-ENG-20).
 *
 * A book whose car is not in the catalogue opens the catalogue's own Add vehicle form from its row (BU-ENG-06). The
 * book's 型式 (vehicle specification) page, already read in the browser by `identifyPdf`, prints the chassis code,
 * engine, displacement, fuel, drivetrain and (sometimes) the full model code. This module turns that page — and the
 * read answer's own market and build run — into form values. Nothing is guessed: a field the book does not print
 * stays empty, and a table with several variants offers choices instead of merging them into one car.
 *
 * Client only. The values are form state until the owner presses Create.
 *
 * R9-2: what the BOOK says (its model codes, its engine sizes, its powertrain, its 型式 table) is read by
 * `readBookFacts` in `../bookFacts.ts`, once, where the pages are. This module fills the Add-car form from those facts
 * and from the printed rows; it no longer reads the book's own level facts for itself.
 */
import { isCatalogReferenceMake } from "../../../../../data/vehicleMakesReference";
import type { VehicleCatalogRecord } from "../../../../../types/vehicleCatalog";
import { MARKETS, firstEditionRun, marketLabel, type IdentifyResult } from "../manualsApi";
import type { BookFieldMark, BookFillView } from "../../../vehicle-catalog/BookFieldMark";
import type { FormState } from "../../../vehicle-catalog/VehicleCatalogEditDialog";
import {
  chassisCodesIn,
  collapse,
  displacementCcIn,
  engineCellsIn,
  engineCodesIn,
  engineColumnIn,
  engineFamily,
  engineOnlySpecBlock,
  MANUAL_GEAR_OIL,
  MANUAL_GEARBOX_ROW,
  motorColumnIn,
  printedPageOf,
  powertrainWords,
  readBookFacts,
  specTableRegion,
  vehicleSpecTable,
  type BookFacts,
  type BookPowertrain,
  type BookPowertrainKind,
} from "../bookFacts";
import type { RowBook } from "./rowStatus";

// R9-2: the 型式-code reader moved to `../bookFacts.ts` with the rest of the book's own facts. It is still exported
// here, because that is where the Add-car form's own tests have always imported it from.
export { chassisCodesIn } from "../bookFacts";


export type BookSpecPage = { pdf_page: number; text: string };

export type BookSpecVariant = {
  id: string;
  chassis_code: string;
  engine_code: string | null;
  engine_displacement_l: number | null;
  /** The displacement the book prints in cc (`総排気量 658cc`), when it prints that rather than litres (BU-ENG-35). */
  engine_displacement_cc?: number | null;
  fuel_category: string | null;
  fuel_type: string | null;
  /** The catalogue's engine_type word for this car: the powertrain's own word (`Plug-in Hybrid`, `Fuel Cell`, `Mild
   * Hybrid`) and the book's turbo word (`Turbo`) — so the catalogue's trigger derives the right powertrain and the
   * maintenance rules still read the turbo (BU-ENG-41). Null = the book proves neither. */
  engine_type?: string | null;
  /** The powertrain the book proves for this car (BU-ENG-41). Null = proven none: the row's own fuel words decide. */
  powertrain?: BookPowertrainKind | null;
  /** The body the table's own 車両形式 column gives this row: printed on it or carried down from the row above
   * ("Van", "Truck", "Wagon" — BU-ENG-30/31). */
  body_type: string | null;
  drivetrain: string | null;
  transmission: string | null;
  /** True when `transmission` came from the book's fluid table (BU-ENG-64), not from the row's own printed words. */
  transmission_from_book?: boolean;
  full_model_code: string | null;
  generation: string | null;
  /** Whether the book's own row says the car is a turbo one. A book with no 型式 table prints the engine rows
   * instead, one per car (`KF型（ターボ車）` / `KF型（ターボ車以外）` — BU-ENG-35). A 型式 table row that prints several
   * engine codes says it by the code's own Toyota suffix (`KF-VET`, `1KR-VET` — BU-ENG-37); a row that prints its one
   * engine cell and no turbo word says nothing, and stays null. */
  turbo?: boolean | null;
  pdf_page: number;
  printed_page: number | null;
};

/**
 * BU-ENG-64: the gearbox the book's own fluid table names (`CVT フルード`, `オートマチックトランスミッション`, a
 * hybrid's `ハイブリッドトランスミッション` / `e-トランスアクスル`, `オートフルード`). The car the book creates takes
 * this word, in the catalogue's own words; a book that prints none proves none.
 */
export type BookGearbox = {
  /** What the fluid table names: a CVT, a hybrid transaxle, an automatic transmission, or a manual gearbox (BU-ENG-74). */
  kind: "cvt" | "hybrid" | "automatic" | "manual";
  /** The catalogue's own word: `CVT`, `eCVT`, `8AT`, `Automatic`, `MT`. */
  word: string;
  pdf_page: number;
  /** BU-ENG-74: for the manual row, the words printed right after it (the engine it names, if any), NFKC, upper case. */
  near?: string;
};

export type BookSpecs = {
  /** The best specifications page (its text is already in hand). */
  page: BookSpecPage;
  variants: BookSpecVariant[];
  /** BU-ENG-64: every gearbox the book's fluid table proves, one entry per kind. Empty when it proves none. */
  gearboxes?: BookGearbox[];
  model_codes: string[];
  engine_codes: string[];
  /** The displacement the book prints (`総排気量 658cc`), from its service-data or owner's memo page (BU-ENG-36). */
  displacement_cc: number | null;
  /** The words the page prints right after each model code, stopped at the next code (`S403U → トラック 2WD 車（後輪駆動）`). */
  code_words: Record<string, string>;
  printed_page: number | null;
  generation: string | null;
  has_motor: boolean;
  /** The powertrain the book proves from its own words (BU-ENG-41), when it proved one. */
  powertrain: BookPowertrain | null;
  /**
   * BU-ENG-48: the book is one book for both kinds of car — its own pages print a `ガソリン車` part and a `ハイブリッド車`
   * part — so no single powertrain is the book's, but each printed car still has its own.
   */
  proves_both_fuels?: boolean;
  /** BU-ENG-48: the engines the book's own petrol-car parts name (`WA-VE`, `1KR-VET`), never the hybrid's. */
  petrol_engines?: string[];
  /** BU-ENG-48: the size the book prints for an engine family (`996cc（1KR 型エンジン）` → { "1KR": 996 }). */
  engine_sizes?: Record<string, number>;
};

export type BookCarChoice = {
  id: string;
  label: string;
  /** "Variant" / "Model code" / "Engine". */
  group: string;
  fields: Partial<FormState>;
};

export type BookSister = {
  /** "Toyota Probox NHP160V". */
  label: string;
  values: Partial<FormState>;
  fields: string[];
};

export type BookCarFill = {
  /** The values to put into the form now (only what the book proves). */
  form: Partial<FormState>;
  view: BookFillView;
  /** Market proof kept on the car row; the server writes it (BU-ENG-20). */
  market: { market: string; market_source: "manual"; market_evidence: string } | null;
  choices: BookCarChoice[];
  sister: BookSister | null;
  family: { code: string; label: string } | null;
  page: number | null;
};

type ParsedSpec = {
  page: BookSpecPage;
  text: string;
  variants: BookSpecVariant[];
  model_codes: string[];
  engine_codes: string[];
  code_words: Record<string, string>;
  printed_page: number | null;
  generation: string | null;
  has_motor: boolean;
};

const MOTOR_WORDS = /電動機型式|駆動機型式|モーター|ハイブリッド|hybrid/i;




type RawRow = { chassis: string; own: string };
type RowFuel = { category: string | null; type: string | null };

/** How far after a model code the table's own row can print (engine cell, body cell, drive cell). */
const ROW_TAIL = 80;

/**
 * The engine code a row prints as its own first cell (`S403M 2NR-VE（ガソリン）`). A row that prints only its body
 * and drive (`S413M 4WD 車（4 輪駆動）`) has no engine of its own: its engine is the cell the table printed above it
 * (BU-ENG-31).
 */
const OWN_ENGINE = /^((?=[A-Z0-9]*\d)[A-Z0-9]{1,5})\s*-\s*([A-Z]{2,4})\b/;

/**
 * The table's rows, in the order it prints them: each model code with the text after it, stopped before the next
 * model code. A code is read once, at its first place in the table (BU-ENG-31).
 */
function rawRows(region: string, codes: string[]): RawRow[] {
  const found: Array<{ chassis: string; start: number; end: number }> = [];
  const token = /\b([A-Z][A-Z0-9]{3,9})\b/g;
  let match: RegExpExecArray | null;
  while ((match = token.exec(region))) {
    const chassis = match[1].toUpperCase();
    if (!codes.includes(chassis)) continue;
    found.push({ chassis, start: match.index, end: match.index + match[0].length });
  }
  const seen = new Set<string>();
  const rows: RawRow[] = [];
  for (let i = 0; i < found.length; i += 1) {
    const row = found[i];
    if (seen.has(row.chassis)) continue;
    seen.add(row.chassis);
    const next = found[i + 1];
    const stop = Math.min(next ? next.start : region.length, row.end + ROW_TAIL);
    rows.push({ chassis: row.chassis, own: region.slice(row.end, stop) });
  }
  return rows;
}

/** One drive cell as a table prints it: `4WD（4輪駆動）`, `FF（前輪駆動）`, `2WD 車（後輪駆動）`, read through NFKC. */
const DRIVE_CELL = /\b(?:4WD|AWD|2WD|FF|FR)\b(?:\s*車)?(?:\s*\([^)]{0,10}\))?/gi;

/**
 * BU-ENG-62: a 型式 table that prints several model codes side by side in one cell, then their shared engine, then the
 * same number of drive cells in the same order — the 2013 / 2016 RAV4's `ＡＣＡ31Ｗ ＡＣＡ36Ｗ 2ＡＺ－ＦＥ（2.4Ｌガソリン）
 * 4ＷＤ（4輪駆動） ＦＦ（前輪駆動）` (rav4_201312.pdf PDF p.459 / printed p.457). Read in text order, the first code's row
 * is empty and the last code takes the first drive. Here each code gets the shared cells and its own drive, by order.
 * Only when the codes print nothing of their own and the drive cells match them one for one; any other table is
 * returned exactly as it was.
 */
/** A row cell that is only the table's body-length note: `(ロング)`, `(標準)` (R1-01). */
const NOTE_ONLY = /^\s*(?:\([^)]{0,10}\)\s*)+$/;
const LEADING_NOTES = /^\s*(?:\([^)]{0,10}\)\s*)+/;

/**
 * R1-01 (2 Dec): the Coaster 2011 / 2015 tables print stacked codes, each with only its body-length note, then the
 * engine cell they share: `BZB50 (ロング) BZB40 (標準) 1BZ-FPE (4.1L LPG)` (coaster_201108.pdf PDF p.219). Read in
 * text order BZB50 printed no engine and took the diesel N04C cell carried down from the rows above. Codes whose own
 * cell is only a note, straight before a row whose own cell is its note and then an engine code, share that engine.
 * Any other table is returned exactly as it was.
 */
function stackedNoteRows(rows: RawRow[]): RawRow[] {
  const out: RawRow[] = [];
  let group: RawRow[] = [];
  for (const row of rows) {
    if (NOTE_ONLY.test(row.own)) {
      group.push(row);
      continue;
    }
    const rest = row.own.replace(LEADING_NOTES, "");
    if (group.length && rest !== row.own && OWN_ENGINE.test(rest.trimStart())) {
      for (const g of group) out.push({ chassis: g.chassis, own: rest });
      out.push({ chassis: row.chassis, own: rest });
    } else {
      out.push(...group, row);
    }
    group = [];
  }
  out.push(...group);
  return out;
}

function sideBySideRows(rows: RawRow[]): RawRow[] {
  rows = stackedNoteRows(rows);
  const out: RawRow[] = [];
  let group: RawRow[] = [];
  for (const row of rows) {
    if (!row.own.trim()) {
      group.push(row);
      continue;
    }
    if (!group.length) {
      out.push(row);
      continue;
    }
    const codes = [...group, row];
    const cells = [...row.own.matchAll(new RegExp(DRIVE_CELL.source, "gi"))];
    if (cells.length !== codes.length) {
      out.push(...group, row);
      group = [];
      continue;
    }
    const shared = row.own.slice(0, cells[0].index ?? 0);
    codes.forEach((code, i) => out.push({ chassis: code.chassis, own: `${shared}${cells[i][0]}` }));
    group = [];
  }
  out.push(...group);
  return out;
}

/**
 * The engine cells a row prints, in the order the table prints them (`KF-VE`, then `KF-VET` under the same model code
 * — BU-ENG-37). A code is read whole: `KF-VE` never matches inside `KF-VET`.
 */
function engineCellsAt(run: string, cellCodes: readonly string[]): string[] {
  const upper = run.toUpperCase();
  const found: Array<{ code: string; at: number }> = [];
  for (const cell of cellCodes) {
    const code = cell.toUpperCase();
    let from = 0;
    while (from <= upper.length) {
      const at = upper.indexOf(code, from);
      if (at < 0) break;
      from = at + 1;
      const before = at === 0 ? "" : upper.charAt(at - 1);
      const after = upper.charAt(at + code.length);
      if (before && /[A-Z0-9-]/.test(before)) continue;
      if (after && /[A-Z0-9-]/.test(after)) continue;
      found.push({ code, at });
      break;
    }
  }
  return found.sort((a, b) => a.at - b.at).map((cell) => cell.code).filter((code, i, all) => all.indexOf(code) === i);
}

/**
 * Toyota's turbo engine codes end in `VET` (`KF-VET`, `1KR-VET`) or `-T` (BU-ENG-37). The repo already reads that
 * convention when it names a car's engine (`maintenance_manual_routes.ts`'s `/\bVET\b|-T\b/`), so a table row that
 * prints `KF-VET` beside `KF-VE` is the turbo car of that model code and the other one is not.
 */
function turboCode(code: string): boolean {
  return /VET$/i.test(String(code ?? "")) || /-T$/i.test(String(code ?? ""));
}

/** The turbo word a row prints itself (`ターボ車`, `Turbo`), or null when it prints none. */
function turboWords(run: string): boolean | null {
  if (!/ターボ|turbo/i.test(run)) return null;
  return !/以外|except|without|non[- ]?turbo/i.test(run);
}

/**
 * What one row prints on its own: its engine cells (only when the engine code is the row's own first cell), the first
 * cell's size and fuel words, its body cell and its drive. The drive is always the row's own — the table prints it
 * per row and it is never carried (S413M is 4WD while S403M is a 2WD van — BU-ENG-30/31).
 */
/** A motor code a page with no engine column prints (`3KM` on the Crown FCEV, `1CG` on the Pixis BEV). */
const MOTOR_CODE = /^(?=[A-Z0-9]{3,4}$)(?=.*[A-Z])(?=.*\d)[A-Z0-9]+$/;
const NOT_A_MOTOR = new Set(["2WD", "4WD", "AWD", "FF", "FR", "AT", "MT", "CVT", "ABS", "SRS", "LED", "ECU"]);

/**
 * The motor code the row's own words print, when the table has a 電動機型式 column and no エンジン column (BU-ENG-41).
 * A car with no engine carries its motor code as its engine code, exactly as the live Pixis BEV car carries `1CG`:
 * the page prints nothing else that could be the car's own code.
 */
function motorCodeAt(run: string): string | null {
  for (const token of run.toUpperCase().split(/[^A-Z0-9]+/)) {
    if (!token || NOT_A_MOTOR.has(token)) continue;
    if (MOTOR_CODE.test(token)) return token;
  }
  return null;
}

function rowFacts(
  own: string,
  pageText: string,
  hybridPage: boolean,
  cellCodes: readonly string[] = [],
  motorAsEngine = false,
): {
  /** R1-01: an engine cell printed after the row's own engine — it carries down to the rows below, not this row. */
  after: { engine: string; litres: number | null; fuel: RowFuel } | null;
  engine: string | null;
  /** Every engine cell this row prints (`KF-VE`, `KF-VET`) — BU-ENG-37. Empty when the row prints none. */
  engines: string[];
  turbo: boolean | null;
  litres: number | null;
  fuel: RowFuel;
  body: string | null;
  drivetrain: string | null;
  transmission: string | null;
} {
  // R1-01: a row's own cell can open with its body-length note (`(標準) 1BZ-FPE …`): the engine is right after it.
  const head = own.trimStart().replace(LEADING_NOTES, "");
  const found = engineCellsAt(head, cellCodes);
  // R1-01: a row that opens with its own engine (`1BZ-FPE (4.1L LPG) N04C-VJ …`, coaster_201501 p.235) is that
  // engine's row; a cell printed further on belongs to the next row, never this one.
  const upperHead = head.toUpperCase();
  const leading = head.match(OWN_ENGINE);
  const cells = leading && found.length && !found.some((c) => upperHead.startsWith(c.toUpperCase())) ? [] : found;
  const match = cells.length ? null : head.match(OWN_ENGINE);
  const engine = cells[0] ?? (match ? `${match[1]}-${match[2]}`.toUpperCase() : null) ?? (motorAsEngine ? motorCodeAt(head) : null);
  // The engine cell's own words sit right after its code: `（1.5L ガソリン）`. Reading them, not the whole page, keeps
  // a fuel or a size printed for another row out of this one.
  const from = cells.length ? head.toUpperCase().indexOf(cells[0]) + cells[0].length : match ? match[0].length : 0;
  const cell = engine ? head.slice(from, from + 48) : "";
  const litres = cell.match(/([0-9]+(?:\.[0-9]+)?)\s*L\b/);
  // The cell printed after this row's own engine is the one that carries down to the rows below (the Coaster's
  // `N04C-VJ` after `1BZ-FPE`): the XZB rows under it stay diesel.
  const dropped = cells === found ? null : found[found.length - 1] ?? null;
  const droppedAt = dropped ? upperHead.lastIndexOf(dropped) + dropped.length : 0;
  const droppedCell = dropped ? head.slice(droppedAt, droppedAt + 48) : "";
  const droppedLitres = droppedCell.match(/([0-9]+(?:\.[0-9]+)?)\s*L\b/);
  return {
    after: dropped
      ? { engine: dropped, litres: droppedLitres ? Number(droppedLitres[1]) : null, fuel: fuelFrom(droppedCell, pageText, hybridPage) }
      : null,
    engine,
    engines: cells,
    turbo: turboWords(own),
    litres: litres ? Number(litres[1]) : null,
    fuel: engine ? fuelFrom(cell, pageText, hybridPage) : fuelFrom("", pageText, hybridPage),
    body: bodyFrom(own),
    drivetrain: driveFrom(own),
    transmission: transmissionFrom(own),
  };
}

/** The few words after a row, stopped before the next variant's code. */
function nextRun(text: string, from: number, codes: string[]): string {
  let run = text.slice(from, from + 48);
  for (const code of codes) {
    const at = run.indexOf(code);
    if (at > 0) run = run.slice(0, at);
  }
  return run;
}

/**
 * The drive a row's own words name. The direction the table prints comes first, because a Toyota table can print
 * `2WD 車（後輪駆動）` — a rear-wheel-drive van, not a front-wheel-drive one (BU-ENG-30). A bare `2WD` with no
 * direction keeps today's reading (`FF`).
 */
function driveFrom(run: string): string | null {
  if (/\b4WD\b|AWD|四輪駆動|4輪駆動/i.test(run)) return "4WD";
  if (/前輪駆動/i.test(run)) return "FF";
  if (/後輪駆動/i.test(run)) return "FR";
  if (/\bFF\b/i.test(run)) return "FF";
  if (/\bFR\b/i.test(run)) return "FR";
  if (/\b2WD\b/i.test(run)) return "FF";
  return null;
}

/** The body shape a row's own 車両形式 cell prints: `バン` → Van, `トラック` → Truck (BU-ENG-30). */
function bodyFrom(run: string): string | null {
  if (/ステーションワゴン|station\s*wagon/i.test(run)) return "Station Wagon";
  if (/ミニバン|mini\s*van/i.test(run)) return "Mini Van";
  if (/バン(?!パー)|\bvan\b/i.test(run)) return "Van";
  if (/トラック|\btruck\b|\bpick\s*up\b/i.test(run)) return "Truck";
  if (/ワゴン|\bwagon\b/i.test(run)) return "Wagon";
  if (/バス|\bbus\b/i.test(run)) return "Bus";
  if (/ハッチバック|\bhatchback\b/i.test(run)) return "Hatchback";
  if (/セダン|\bsedan\b/i.test(run)) return "Sedan";
  if (/クーペ|\bcoupe\b/i.test(run)) return "Coupe";
  if (/\bSUV\b/i.test(run)) return "SUV";
  return null;
}

function transmissionFrom(run: string): string | null {
  const match = run.match(/\b(eCVT|CVT|5MT|6MT|7MT|4AT|5AT|6AT|7AT|8AT|AT|MT)\b/i);
  return match ? match[1].toUpperCase().replace("ECVT", "eCVT") : null;
}

function fuelFrom(
  words: string,
  pageText: string,
  hybridPage: boolean,
): { category: string | null; type: string | null } {
  const text = words || pageText;
  if (/CNG|ＣＮＧ/i.test(text)) return { category: "CNG", type: "CNG" };
  if (/ディーゼル|diesel/i.test(text)) return { category: "Diesel", type: "Diesel" };
  if (/ガソリン/.test(text)) {
    return hybridPage
      ? { category: "Hybrid", type: "Hybrid(petrol)" }
      : { category: "Gas", type: "Petrol" };
  }
  if (/ハイブリッド|hybrid/i.test(text) || hybridPage) return { category: "Hybrid", type: "Hybrid(petrol)" };
  return { category: null, type: null };
}

/**
 * The engine rows a book that prints no 型式 table gives instead (BU-ENG-35): `エンジン型式 KF型（ターボ車以外）` and
 * `KF型（ターボ車）`. One car per row, turbo `true` when the row's own words say ターボ and do not say 以外.
 */
function engineOnlyRows(text: string): Array<{ code: string; turbo: boolean }> {
  const out: Array<{ code: string; turbo: boolean }> = [];
  const seen = new Set<string>();
  for (const match of text.matchAll(/([A-Z][A-Z0-9]{0,4})\s*型\s*[（(]([^）)]{0,40})[）)]/g)) {
    const code = match[1].toUpperCase();
    const turbo = /ターボ/.test(match[2]) && !/以外/.test(match[2]);
    const key = `${code}:${turbo}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ code, turbo });
  }
  return out;
}

/** `6AA-NHP160V-EXDXC` / `DBA-M900A-GBME`, keyed by the chassis code in the middle. */
function fullModelCodesIn(text: string, codes: string[]): Map<string, string> {
  const out = new Map<string, string>();
  const re = /\b([A-Z0-9]{2,4})-([A-Z0-9]{4,10})-([A-Z0-9]{3,6})\b/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    const chassis = match[2].toUpperCase();
    if (codes.includes(chassis) && !out.has(chassis)) out.set(chassis, `${match[1]}-${match[2]}-${match[3]}`);
  }
  return out;
}

function generationIn(text: string): string | null {
  const english = text.match(/\b(\d+)(?:st|nd|rd|th)\s+Gen(?:eration)?\b/i);
  if (english) {
    const n = Number(english[1]);
    const suffix = n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th";
    return `${n}${suffix} Gen`;
  }
  const japanese = text.match(/第\s*(\d+)\s*世代/);
  if (japanese) {
    const suffix = japanese[1] === "1" ? "st" : japanese[1] === "2" ? "nd" : japanese[1] === "3" ? "rd" : "th";
    return `${japanese[1]}${suffix} Gen`;
  }
  return null;
}

/** The form fields one printed 型式 row proves (chassis, engine, fuel, drive, body, gearbox, code, generation). */
export function variantFields(variant: BookSpecVariant): Partial<FormState> {
  return {
    // A book with no 型式 table prints no model code, so none is written into the form (BU-ENG-35).
    ...(variant.chassis_code ? { chassis_code: variant.chassis_code } : {}),
    ...(variant.engine_code ? { engine_code: variant.engine_code } : {}),
    ...(variant.engine_displacement_l != null
      ? { engine_displacement_l: String(variant.engine_displacement_l) }
      : {}),
    ...(variant.engine_displacement_cc != null
      ? { engine_displacement_cc: String(variant.engine_displacement_cc) }
      : {}),
    // The book's own turbo / non-turbo words (BU-ENG-35). "Turbo" is the catalogue's word; the non-turbo car is
    // written empty on purpose, because a car with no turbo claim must never read as a turbo one to the maintenance
    // rules (they match `engine_type ~* 'turbo'`). BU-ENG-41: a proved powertrain puts its own word first
    // (`Plug-in Hybrid`, `Fuel Cell`, `Mild Hybrid`) and keeps the turbo word where the book prints one.
    ...(variant.engine_type != null
      ? { engine_type: variant.engine_type }
      : variant.turbo === true
        ? { engine_type: "Turbo" }
        : variant.turbo === false
          ? { engine_type: "" }
          : {}),
    ...(variant.fuel_category ? { fuel_category: variant.fuel_category } : {}),
    ...(variant.fuel_type ? { fuel_type: variant.fuel_type } : {}),
    ...(variant.body_type ? { body_type: variant.body_type } : {}),
    ...(variant.drivetrain ? { drivetrain: variant.drivetrain } : {}),
    ...(variant.transmission ? { transmission: variant.transmission } : {}),
    ...(variant.full_model_code ? { full_model_code: variant.full_model_code } : {}),
    ...(variant.generation ? { generation: variant.generation } : {}),
  };
}

function variantLabel(variant: BookSpecVariant): string {
  return [
    variant.chassis_code,
    variant.engine_code,
    variant.engine_displacement_cc != null
      ? `${variant.engine_displacement_cc} cc`
      : variant.engine_displacement_l != null
        ? `${variant.engine_displacement_l} L`
        : "",
    // A book with no 型式 table proves its cars by the engine row alone, so its own turbo word is part of the car's
    // name here: "KF · 658 cc · non-turbo" (BU-ENG-35).
    variant.turbo === true ? "turbo" : variant.turbo === false ? "non-turbo" : "",
    variant.fuel_category,
    variant.body_type,
    variant.drivetrain,
  ]
    .filter(Boolean)
    .join(" · ");
}

function parseSpecPage(page: BookSpecPage): ParsedSpec | null {
  const text = collapse(page.text);
  // Only the book's own 型式 / 車両仕様 table is read: a page that merely mentions the words (the front memo page's
  // blank `型式：`/`エンジン型式` form) is not the table, and nothing on it is a car's code (BU-ENG-30). A book that
  // prints no 型式 table at all still has its engine rows (`engineOnlySpecBlock`, BU-ENG-35).
  const engineOnly = engineOnlySpecBlock(text);
  const table = vehicleSpecTable(text);
  if (!table && !engineOnly) return null;
  // A code printed above the table's header beside a picture is not a model code: read the table's own part only.
  // An engine-only page prints no model code at all — its codes are part numbers (the Pixis Van's `ILKR7D9` iridium
  // plug), never a car's (BU-ENG-36).
  const region = table ? specTableRegion(text) : text;
  const modelCodes = table ? chassisCodesIn(region) : [];
  // The table's own columns decide what kind of car the page prints (BU-ENG-41): an エンジン column beside a
  // 電動機型式 one is a hybrid's table (the Succeed's `型式 エンジン 電動機型式 駆動方式`); a 電動機型式 column with **no**
  // engine column is a car with no engine (the Crown FCEV's `型式 電動機型式 駆動方式`, the Pixis BEV's), and its motor
  // code is the car's own code, exactly as the live Pixis BEV car carries `1CG`.
  const engineColumn = table ? engineColumnIn(region) : false;
  const motorColumn = table ? motorColumnIn(region) : false;
  const motorAsEngine = motorColumn && !engineColumn;
  const engineCodes = [
    ...new Set([...engineCodesIn(text).map((code) => code.toUpperCase()), ...(table ? engineCellsIn(region, modelCodes) : [])]),
  ];
  const hasMotor = MOTOR_WORDS.test(text);
  // A page that prints 電動機型式 is not a hybrid for that alone (BU-ENG-41): the motor word says the car has an
  // electric motor, which a battery car and a fuel-cell car have too. Only the table with an engine **and** a motor
  // column is a hybrid's, and the book's own powertrain word (read from all its pages) overrides this anyway.
  const hybridPage = engineColumn && motorColumn;
  const printedPage = printedPageOf(text, page.pdf_page);
  const fullCodes = fullModelCodesIn(text, modelCodes);
  const generation = generationIn(text);
  const codeWords: Record<string, string> = {};
  for (const code of modelCodes) codeWords[code] = wordsAfterCode(region, code, modelCodes);
  // The engine cells the table itself prints (`KF-VE`, `KF-VET`): a model code's rows are the cars those cells name.
  const cellCodes = table ? engineCellsIn(region, modelCodes) : [];
  // BU-ENG-50: a 型式 table that prints exactly ONE engine code for more than one model code prints it in a cell
  // spanning its rows — the 2021 Raize's `A200A 1KR-VET（ガソリン） FF（前輪駆動） A210A 4WD（4 輪駆動）` (PDF p.506 /
  // printed p.502): A210A's row prints a drive and no engine of its own, and without this it never became a car. Such a
  // row is that one engine's car. Never a table with two or more engines: the Crown's `GRS210 4GR-FSE … GRS211 4WD …
  // GRS214 2GR-FSE` table, the Probox's two engines and the Hiace's three stay exactly as they were (BU-ENG-31).
  // The engine codes are the ones the rows print themselves, digits first (`1KR-VET`) included — a full engine cell
  // (`KF-VE`) is read by `engineCellsAt`, an own cell by `OWN_ENGINE`.
  const tableRows = sideBySideRows(rawRows(region, modelCodes));
  const ownEngines = new Set<string>();
  for (const row of tableRows) {
    const facts = rowFacts(row.own, text, hybridPage, cellCodes, motorAsEngine);
    for (const code of facts.engines.length ? facts.engines : facts.engine ? [facts.engine] : []) ownEngines.add(code);
  }
  const oneEngineTable = ownEngines.size === 1 && modelCodes.length > 1;
  const variants: BookSpecVariant[] = [];
  /** The engine cell the table printed most recently: it covers the rows below it until a new engine is printed. */
  let carriedEngine: { engine: string; litres: number | null; fuel: RowFuel } | null = null;
  /** The 車両形式 cell the table printed most recently: バン covers the van rows, トラック the truck rows. */
  let carriedBody: string | null = null;
  /** The row just above, when it printed its own engine cell: its own drive (BU-ENG-67). */
  let previousOwn: { drive: string | null } | null = null;
  for (const row of tableRows) {
    const facts = rowFacts(row.own, text, hybridPage, cellCodes, motorAsEngine);
    // The body cell carries down like the engine cell: a row that prints no body is the same shape as the row above
    // it (`S413M` is the van `S403M` prints, `S413U` the truck `S403U` prints).
    const body: string | null = facts.body ?? carriedBody;
    if (body) carriedBody = body;
    // BU-ENG-31: a cell the table prints once for several rows (engine, fuel, body) carries down to the rows below it
    // until the table prints a new one, so every printed row is a whole car: S413M / S403U / S413U are the 2NR-VE
    // cars the Town Ace table prints, not half rows. Only a row the table gives a body is a whole car: a table with no
    // body column (the Probox's, the Noah's, the HiAce's) prints each code beside its own engine, and a code that
    // prints none keeps none — NCP165V and MZRA97W are never handed a neighbour's engine.
    let engine = facts.engine;
    let litres = facts.litres;
    let fuel = facts.fuel;
    // The drive a row prints itself (the row's own 駆動方式 cell): a row of a ONE-engine table that prints a drive and
    // no engine is that engine's car (BU-ENG-50). A row that prints neither an engine nor a drive is still no car.
    const ownDrive = facts.drivetrain;
    // BU-ENG-67: a row that prints only a drive, straight under a row that printed its own engine AND its own other
    // drive, is that engine's other-drive car: the engine cell spans both rows and the drive cell is per row. The Mark X
    // `GRX130 4GR-FSE（2.5L ガソリン） FR（後輪駆動） GRX135 4WD（4 輪駆動） GRX133 2GR-FSE …` (markx_201208.pdf PDF p.419)
    // and the Crown's `GRS210 4GR-FSE … FR GRS211 4WD GRS214 2GR-FSE …`: GRX135 / GRS211 are the 2.5 L 4WD cars. A row
    // under a row with no drive of its own (the Probox's NCP165V) or with no engine of its own (the HiAce's shared-code
    // cells) still keeps none.
    const underOwnEngine = Boolean(
      !engine && ownDrive && previousOwn && previousOwn.drive && previousOwn.drive !== ownDrive,
    );
    if (engine) {
      carriedEngine = { engine, litres, fuel };
    } else if ((body || (oneEngineTable && ownDrive) || underOwnEngine) && carriedEngine) {
      engine = carriedEngine.engine;
      litres = carriedEngine.litres;
      fuel = carriedEngine.fuel;
    }
    previousOwn = facts.engine ? { drive: ownDrive } : null;
    if (facts.after) carriedEngine = facts.after;
    // BU-ENG-37: a row that prints a full engine code in each of its own cells is one car per code — `S700M` with
    // `KF-VE（ガソリン）` and `KF-VET（ガソリン）` is two cars of that model code, not one car with the engine family
    // `KF`. The row's drive and body are both cars' (the table prints them once, beside the first code), and the
    // turbo one is the code the maker's own suffix names (`-VET`) or the row's word (`ターボ`).
    if (facts.engines.length > 1) {
      const ownTurbo = facts.turbo;
      for (const code of facts.engines) {
        const turbo = ownTurbo ?? (turboCode(code) ? true : false);
        variants.push({
          id: `v:${row.chassis}:${code}`,
          chassis_code: row.chassis,
          engine_code: code,
          engine_displacement_l: litres,
          fuel_category: fuel.category,
          fuel_type: fuel.type,
          body_type: body,
          drivetrain: facts.drivetrain,
          transmission: facts.transmission,
          full_model_code: fullCodes.get(row.chassis) ?? null,
          generation,
          turbo,
          pdf_page: page.pdf_page,
          printed_page: printedPage,
        });
      }
      continue;
    }
    // A row the book prints no engine for (and no cell above covers) is still offered as its own model code, never
    // turned into a car with a guessed engine (BU-ENG-23's guard refuses it in plain words).
    if (!engine) continue;
    variants.push({
      id: `v:${row.chassis}:${engine}`,
      chassis_code: row.chassis,
      engine_code: engine,
      engine_displacement_l: litres,
      fuel_category: fuel.category,
      fuel_type: fuel.type,
      body_type: body,
      drivetrain: facts.drivetrain,
      transmission: facts.transmission,
      full_model_code: fullCodes.get(row.chassis) ?? null,
      generation,
      pdf_page: page.pdf_page,
      printed_page: printedPage,
    });
  }
  // A table whose cells pdf.js joins differently: one code and one engine still settle one variant.
  if (!variants.length && modelCodes.length === 1 && engineCodes.length === 1) {
    const fuel = fuelFrom("", text, hybridPage);
    variants.push({
      id: `v:${modelCodes[0]}:${engineCodes[0]}`,
      chassis_code: modelCodes[0],
      engine_code: engineCodes[0],
      engine_displacement_l: litresNear(region, engineCodes[0]),
      fuel_category: fuel.category,
      fuel_type: fuel.type,
      body_type: bodyFrom(region),
      drivetrain: driveFrom(region),
      transmission: transmissionFrom(region),
      full_model_code: fullCodes.get(modelCodes[0]) ?? null,
      generation,
      pdf_page: page.pdf_page,
      printed_page: printedPage,
    });
  }
  // A book with no 型式 table prints one row per car instead: its engine rows (BU-ENG-35). Nothing here is a model
  // code, so `chassis_code` stays empty — the book never printed one, and no other car's code is ever borrowed.
  if (!variants.length && !modelCodes.length) {
    const cc = displacementCcIn(text);
    // The book prints `無鉛ガソリン使用` on the same service-data page (the Pixis Van's p.254), so the fuel is the
    // book's own word too (BU-ENG-36).
    const fuel = fuelFrom("", text, hybridPage);
    for (const row of engineOnlyRows(text)) {
      variants.push({
        id: `v:${row.code}:${row.turbo ? "turbo" : "non-turbo"}`,
        chassis_code: "",
        engine_code: row.code,
        engine_displacement_l: cc != null ? Number((cc / 1000).toFixed(3)) : null,
        engine_displacement_cc: cc,
        fuel_category: fuel.category,
        fuel_type: fuel.type,
        body_type: bodyFrom(region),
        drivetrain: driveFrom(region),
        transmission: transmissionFrom(region),
        full_model_code: null,
        generation,
        turbo: row.turbo,
        pdf_page: page.pdf_page,
        printed_page: printedPage,
      });
    }
  }
  return {
    page,
    text,
    variants: dedupeVariants(variants),
    model_codes: modelCodes,
    engine_codes: engineCodes,
    code_words: codeWords,
    printed_page: printedPage,
    generation,
    has_motor: hasMotor,
  };
}

function litresNear(text: string, engineCode: string): number | null {
  const escaped = engineCode.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = text.match(new RegExp(`${escaped}\\s*\\(?\\s*([0-9]+(?:\\.[0-9]+)?)\\s*L`, "i"));
  return match ? Number(match[1]) : null;
}

function dedupeVariants(variants: BookSpecVariant[]): BookSpecVariant[] {
  const seen = new Set<string>();
  return variants.filter((variant) => {
    if (seen.has(variant.id)) return false;
    seen.add(variant.id);
    return true;
  });
}

/** The powertrains whose gearbox is the hybrid transaxle (BU-ENG-64; the same list the placement rule uses). */
const ELECTRIC_KINDS = new Set(["hev", "phev", "erev", "bev", "fcev"]);

/**
 * BU-ENG-64 — the gearbox the book's **own fluid table** names. A 型式 table prints the model code, engine and drive,
 * never the gearbox, so every RAV4 car the batch created carried `transmission` NULL and the books' CVT fluid rows
 * waited with "no CVT version". The book does print the gearbox: in the maintenance-data table, under the transmission
 * part name, beside the fluid it takes —
 *   2019-2024 petrol RAV4 (PDF p.381)          `トランスミッション … トヨタ純正 CVT フルード FE 8.6`        → CVT
 *   2020-2024 plug-in RAV4 (PDF p.474)         `トランスミッション … トヨタ純正オートフルード WS 4.4`      → the hybrid
 *                                                                                                               transaxle, eCVT
 *   2026 hybrid / plug-in RAV4 (p.526 / p.622) `トランスミッション … トヨタ純正 e- トランスアクスルフルード TE` → eCVT
 * The catalogue's own word for a Toyota hybrid's automatic transaxle is `eCVT` (every one of its 51 hybrid cars), so a
 * book that prints only `オートフルード` on an electric-drive car takes `eCVT`; a petrol car takes `CVT`. A speed the
 * book prints (`8速オートマチック`) is kept as `8AT`. A book that names no gearbox in its fluid table proves none, and
 * the row keeps empty (never a guessed gearbox).
 */
function gearboxesIn(pages: BookSpecPage[]): BookGearbox[] {
  const found = new Map<BookGearbox["kind"], BookGearbox>();
  const add = (kind: BookGearbox["kind"], word: string, pdf_page: number) => {
    if (!found.has(kind)) found.set(kind, { kind, word, pdf_page });
  };
  for (const page of pages) {
    const text = String(page.text ?? "").normalize("NFKC");
    // The maintenance-data table: a transmission part name and a capacity figure. A caution page that only talks
    // about the fluid ("CVT フルードについて") prints no table, so it never proves a gearbox.
    if (!/トランスミッション|トランスアクスル|transmission/i.test(text)) continue;
    if (!/容量|capacity/i.test(text)) continue;
    if (/CVT\s*フルード|CVT\s*Fluid/i.test(text)) add("cvt", "CVT", page.pdf_page);
    if (/ハイブリッドトランスミッション|ハイブリッドトランスアクスル|e-?\s*トランスアクスル|e-?\s*Transaxle/i.test(text)) {
      add("hybrid", "eCVT", page.pdf_page);
    }
    if (/オートフルード|オートマチックフルード|\bATF\b|Automatic transmission fluid/i.test(text)) {
      const speeds = text.match(/([0-9]+)\s*速\s*オートマチック|([0-9]+)[- ]?speed automatic/i);
      add("automatic", speeds ? `${speeds[1] ?? speeds[2]}AT` : "Automatic", page.pdf_page);
    }
  }
  // BU-ENG-74 (74-01): the manual gearbox's own row (`マニュアルトランスミッション … ギヤオイル`), on any page given.
  for (const page of pages) {
    const text = String(page.text ?? "").normalize("NFKC");
    const hit = MANUAL_GEARBOX_ROW.exec(text);
    if (!hit || !MANUAL_GEAR_OIL.test(text)) continue;
    if (!found.has("manual")) {
      // The row's own words: from the heading up to the table's next part (transfer, differential, brake, clutch …).
      // A heading that names its transfer too (Town Ace p.218 `マニュアルトランスミッション&トランスファー*`) keeps it.
      const head = hit.index + hit[0].length;
      const joined = /^\s*[&＆]\s*(トランスファー|transfer)\s*\*?/i.exec(text.slice(head));
      const from = head + (joined ? joined[0].length : 0);
      const rest = text.slice(from);
      const stop = rest.search(/トランスファ|ディファレンシャル|ブレーキ|クラッチ|ラジエーター|クーラント|transfer|differential|brake|clutch|coolant/i);
      const near = text.slice(hit.index, stop < 0 ? from + 260 : from + stop).toUpperCase();
      found.set("manual", { kind: "manual", word: "MT", pdf_page: page.pdf_page, near });
    }
  }
  return [...found.values()];
}

/** "CVT / MT", "4AT / MT", "AT / MT": the catalogue's words for a car built with either gearbox (BU-ENG-69 pastes). */
function withManual(automatic: string | null): string {
  if (!automatic) return "MT";
  return `${automatic === "Automatic" ? "AT" : automatic} / MT`;
}

/**
 * BU-ENG-74: which printed rows the manual row is for. A book with one engine: every row. A book with several engines
 * whose manual row names some of them (`8NR-FTS`): only those. Several engines and the row names none: no row — the
 * book does not say which car is the manual one, so none is guessed.
 */
function manualFits(variant: BookSpecVariant, manual: BookGearbox, engines: Set<string>, drives: Set<string>): boolean {
  const near = manual.near ?? "";
  // Engine: one engine in the book, or the row names this one.
  const engine = String(variant.engine_code ?? "").trim().toUpperCase();
  if (engines.size > 1) {
    const named = [...engines].filter((code) => code && near.includes(code));
    if (!named.length || !engine || !named.includes(engine)) return false;
  }
  // Drive: the drives the row names (`FR（後輪駆動）1.1 L / 4WD 2.4 L`), or the book's only drive. A book with several
  // drives whose manual row names none does not say which car is the manual one (C-HR 2019: one 2.4 L figure, FF and
  // 4WD in its table) — none is guessed; those figures wait for the person.
  const named = driveWordsIn(near);
  const drive = driveKey(variant.drivetrain);
  if (named.size) return drive != null && (named.has(drive) || (drive !== "4WD" && named.has("2WD")));
  return drives.size <= 1;
}

/** The drive of a printed row as one key: FF / FR / 4WD (null = the row prints none). */
function driveKey(drivetrain: string | null | undefined): string | null {
  const d = String(drivetrain ?? "").trim().toUpperCase();
  if (!d) return null;
  if (/4WD|AWD/.test(d)) return "4WD";
  if (/FR|RWD/.test(d)) return "FR";
  if (/FF|FWD/.test(d)) return "FF";
  if (/2WD/.test(d)) return "2WD";
  return null;
}

function driveWordsIn(text: string): Set<string> {
  const out = new Set<string>();
  if (/4WD|AWD|4輪駆動|四輪駆動/.test(text)) out.add("4WD");
  if (/\bFR\b|後輪駆動/.test(text)) out.add("FR");
  if (/\bFF\b|前輪駆動/.test(text)) out.add("FF");
  if (/2WD/.test(text)) out.add("2WD");
  return out;
}

/**
 * Put the book's own gearbox word on the rows that print none (BU-ENG-64). A row that already printed a gearbox keeps
 * it. Called again after the book's whole-page powertrain proof is known (`specsWithBookPowertrain`), because the same
 * 2020 plug-in RAV4 page gives `Automatic` when its powertrain is not yet known and `eCVT` once the book proves phev.
 */
function withGearboxes(variants: BookSpecVariant[], gearboxes: BookGearbox[]): BookSpecVariant[] {
  if (!gearboxes.length) return variants;
  const engines = new Set(variants.map((v) => String(v.engine_code ?? "").trim().toUpperCase()).filter(Boolean));
  const drives = new Set(variants.map((v) => driveKey(v.drivetrain)).filter((d): d is string => d != null));
  const manual = gearboxes.find((g) => g.kind === "manual") ?? null;
  const automatics = gearboxes.filter((g) => g.kind !== "manual");
  return variants.map((variant) => {
    if (variant.transmission && !variant.transmission_from_book) return variant;
    // A word this helper put there before is re-read, not kept: `gearboxFor` must not see its own earlier answer.
    const bare = variant.transmission_from_book ? { ...variant, transmission: null } : variant;
    let transmission = automatics.length ? gearboxFor(bare, automatics) : null;
    // BU-ENG-74: a petrol / diesel car whose book also prints the manual gearbox for it is built with either. An
    // electric-drive car never has one. When the automatic word is unsure (a book with two automatic kinds), the
    // manual one is not added either.
    const electric = variant.powertrain != null && ELECTRIC_KINDS.has(variant.powertrain);
    const unsureAutomatic = automatics.length > 0 && transmission == null;
    if (manual && !electric && !unsureAutomatic && manualFits(variant, manual, engines, drives)) {
      transmission = withManual(transmission);
    }
    if (transmission === variant.transmission) return variant;
    return { ...variant, transmission, transmission_from_book: transmission != null };
  });
}

/** The gearbox word one printed row takes from the book's fluid table (BU-ENG-64); null when the book proves none. */
function gearboxFor(variant: BookSpecVariant, gearboxes: BookGearbox[]): string | null {
  if (variant.transmission || !gearboxes.length) return variant.transmission;
  const word = (kind: BookGearbox["kind"]) => gearboxes.find((g) => g.kind === kind)?.word ?? null;
  const electric = variant.powertrain != null && ELECTRIC_KINDS.has(variant.powertrain);
  if (electric) {
    // A hybrid's automatic transaxle is the catalogue's `eCVT`; a book that prints the part by name says so itself.
    return word("hybrid") ?? (word("automatic") ? "eCVT" : null);
  }
  if (variant.powertrain == null) {
    // The book proves no powertrain for this row: only a book with exactly one gearbox word is that row's.
    return gearboxes.length === 1 ? gearboxes[0].word : null;
  }
  // A petrol car: a CVT word is its gearbox; an automatic word is the catalogue's `Automatic` / `8AT`. A book that
  // prints both names for petrol cars (a CVT and an 8AT line) cannot say which one this row is — it waits.
  const cvt = word("cvt");
  const automatic = word("automatic");
  return cvt && automatic ? null : cvt ?? automatic;
}

/**
 * The specifications pages' variants. Returns null when the book has no specifications page: the form then keeps
 * today's make / model / year fill only.
 *
 * R9-2: the book-level half — its model codes, the size it prints for an engine family, its powertrain, whether it is
 * one book for both kinds of car, and the engine its petrol-car parts name — is read by `readBookFacts` from the same
 * pages, and passed in when the caller already read it (the identify step reads every page; the form is handed those
 * facts). Without them they are read here from the pages given, exactly as before.
 */
export function readBookSpecs(pages: BookSpecPage[], facts?: BookFacts | null): BookSpecs | null {
  const parsed = pages.map((page) => parseSpecPage(page)).filter((p): p is ParsedSpec => p != null);
  if (!parsed.length) return null;
  const book = facts ?? readBookFacts(pages);
  const first = parsed[0];
  // BU-ENG-41: the powertrain the book proves from its own words, read from every page it was given (its contents
  // chapter, its fuel table and its tables' columns). When the caller has every page, this is the book's proof; the
  // identify step reads it from all pages and hands it over with the read answer (`book_powertrain`).
  const proved = book.powertrain.value?.proved ? book.powertrain.value : null;
  const powertrain: BookPowertrain | null = proved
    ? {
      kind: proved.kind,
      fuel_type: proved.fuel_type,
      fuel_category: proved.fuel_category,
      engine_type: proved.engine_type,
      evidence: proved.evidence,
      pdf_page: book.powertrain.pdf_page ?? 0,
    }
    : null;
  // BU-ENG-48: a book written for both kinds of car proves no single powertrain, but each printed car still has its own.
  // Its own `ガソリン車` parts name the petrol cars' engines, and the one engine the table prints that no petrol part
  // names is the hybrid's. Nothing here asks the owner: the book has the details.
  // R9-2: both are the book's facts; the page the petrol car's engines are printed on is the facts' own page.
  const parts = {
    provesBoth: book.proves_both_fuels.value,
    engines: book.petrol_engines.value,
    pdf_page: book.petrol_engines.pdf_page ?? first.page.pdf_page,
  };
  const engineSizes = book.engine_sizes.value;
  const withSizes = (variant: BookSpecVariant): BookSpecVariant => {
    if (variant.engine_displacement_l != null || variant.engine_displacement_cc != null) return variant;
    const cc = engineSizes[engineFamily(variant.engine_code ?? "")] ?? null;
    return cc == null ? variant : { ...variant, engine_displacement_cc: cc, engine_displacement_l: Number((cc / 1000).toFixed(3)) };
  };
  // 74-20: one 型式 is one engine (or a turbo pair of it, the Pixis Van's KF-VE / KF-VET). A code the table text gives two
  // engines is a jumbled table — the June 2010 Probox p.333, whose columns pdf.js joins out of order, paired every
  // code with both 1NZ-FE and 2NZ-FE (or 1NZ-FNE) and NCP50V with 4WD. Such a code makes no car; it stays a printed code.
  const engineKey = (code: string | null | undefined) => upperCode(code).replace(/VET$/, "VE").replace(/-T$/, "");
  const enginesOf = new Map<string, Set<string>>();
  for (const v of parsed.flatMap((p) => p.variants)) {
    const chassis = upperCode(v.chassis_code);
    if (!chassis || !v.engine_code) continue;
    enginesOf.set(chassis, (enginesOf.get(chassis) ?? new Set()).add(engineKey(v.engine_code)));
  }
  const jumbled = (v: BookSpecVariant) => (enginesOf.get(upperCode(v.chassis_code))?.size ?? 0) > 1;
  const rows = dedupeVariants(parsed.flatMap((p) => p.variants).filter((v) => !jumbled(v)).map(withSizes));
  const rowEngines = [...new Set(rows.map((variant) => upperCode(variant.engine_code)).filter(Boolean))];
  const petrolEngines = new Set(parts.engines);
  const leftOut = rowEngines.filter((code) => !petrolEngines.has(code));
  // The hybrid is the one engine the book leaves out of its petrol parts, and only when exactly one is left out.
  const hybridCode = parts.provesBoth && leftOut.length === 1 ? leftOut[0] : null;
  const variants = rows.map((variant) => {
    if (powertrain || !parts.provesBoth) return withPowertrain(variant, powertrain);
    const code = upperCode(variant.engine_code);
    if (petrolEngines.has(code)) return withPowertrain(variant, { kind: "ice", ...powertrainWords("ice"), evidence: "ガソリン車", pdf_page: parts.pdf_page });
    if (hybridCode && code === hybridCode) {
      return withPowertrain(variant, {
        kind: "hev",
        ...powertrainWords("hev"),
        evidence: "ハイブリッド車",
        pdf_page: parts.pdf_page,
      });
    }
    return withPowertrain(variant, null);
  });
  // R9-2: the book's own 型式 codes and the engine codes its specifications pages print are the facts' — one record,
  // read once. The engine codes the table's own cells name are still added here, because they are the rows' (a
  // `KF-VET` cell is a car the row makes, not a code the page prints loosely).
  const modelCodes = [...new Set(book.model_codes.value)];
  const printedEngines = [...new Set(book.engine_codes.value)];
  // BU-ENG-36: the book prints `総排気量 658cc` on a page that holds no table (the Pixis Van's owner's memo, p.3), so
  // the displacement is read from whichever page prints it. It fills the **engine-only** rows (a book with no model
  // code) only when they all share one engine and print no size of their own — never a table row whose own cell would
  // carry a different engine's size. (BU-ENG-53: a table whose rows all print one engine code takes it too — the Town Ace
  // memo's 1496cc is its one 2NR-VE.)
  const displacement_cc = pages.map((page) => displacementCcIn(page.text)).find((cc): cc is number => cc != null) ?? null;
  const engineOnlyRows = variants.length > 0 && variants.every((variant) => !variant.chassis_code);
  const engineCodesOnRows = [...new Set(variants.map((variant) => variant.engine_code).filter((code): code is string => Boolean(code)))];
  const oneEngine = engineCodesOnRows.length === 1;
  // BU-ENG-37: a 型式 table whose rows print the full engine code on each row (`S700M` KF-VE / KF-VET, `S710M` KF-VE /
  // KF-VET) prints the size on another page (`総排気量 658cc` on the owner's memo), and every row is one engine family's
  // own code. That one figure is theirs. A table whose rows print a size of their own, or that names more than one
  // engine family, is left alone.
  // BU-ENG-53: a table that prints ONE engine code over all its rows (the 2021 Raize: A200A / A210A, both 1KR-VET, and
  // the memo's `総排気量 996cc`) is the same case: the one figure is that one engine's.
  const rowFamilies = new Set(engineCodesOnRows.map(engineFamily));
  const tableOneFamily = variants.length > 0 &&
    variants.every((variant) => Boolean(variant.chassis_code)) &&
    engineCodesOnRows.length >= 1 &&
    rowFamilies.size === 1 &&
    variants.every((variant) => variant.engine_displacement_l == null && variant.engine_displacement_cc == null);
  const filled = displacement_cc != null && (engineOnlyRows ? oneEngine : tableOneFamily)
    ? variants.map((variant) =>
        variant.engine_displacement_cc == null && variant.engine_displacement_l == null
          ? {
              ...variant,
              engine_displacement_cc: displacement_cc,
              engine_displacement_l: Number((displacement_cc / 1000).toFixed(3)),
            }
          : variant,
      )
    : variants;
  // BU-ENG-64: the gearbox the book's own fluid table names, on the rows that print none of their own.
  const gearboxes = gearboxesIn(pages);
  const geared = withGearboxes(filled, gearboxes);
  return {
    page: first.page,
    variants: geared,
    gearboxes,
    model_codes: modelCodes,
    // Every engine code the book prints is the book's own engine code: the table's own cells (`KF-VE`, `KF-VET`) and
    // the engine rows of a book with no 型式 table (`KF`) alike (BU-ENG-36). A page whose cells never became rows keeps
    // the codes its cells print, so the upload saves them and a car can carry them (BU-ENG-37: the family is never
    // condensed into one `KF` car, because a `KF-VET` figure has no `KF` car to tick).
    engine_codes: [...new Set([...printedEngines, ...engineCodesOnRows])],
    displacement_cc,
    code_words: Object.assign({}, ...parsed.map((p) => p.code_words)),
    printed_page: first.printed_page,
    generation: parsed.find((p) => p.generation)?.generation ?? null,
    has_motor: parsed.some((p) => p.has_motor),
    powertrain,
    proves_both_fuels: parts.provesBoth,
    petrol_engines: parts.engines,
    engine_sizes: engineSizes,
  };
}

/** An engine code compared by its letters and digits only, upper case (`WA-VE` → `WA-VE`). */
function upperCode(code: string | null | undefined): string {
  return String(code ?? "").replace(/\s+/g, "").toUpperCase();
}


/**
 * The book's proved powertrain written onto one of its cars (BU-ENG-41): the catalogue's own words for the fuel and
 * the engine, plus the book's turbo word where it prints one, so the trigger derives the right family
 * (`Hybrid(petrol)` + `Plug-in Hybrid` → phev) and `engine_type ~* 'turbo'` still reads. A petrol car keeps the row's
 * own fuel words (the row's cell is the more specific fact); a book with no proved powertrain changes nothing.
 */
/**
 * The specifications rows with the powertrain the book proves from every page (the read answer's `book_powertrain`)
 * put on each row. readBookSpecs only sees the specifications pages, so its own guess cannot see the contents chapter;
 * the whole-book proof wins (Claude's check, 1 Dec: the Crown FCEV car was created bev, the Crown Estate PHEV hev).
 */
export function specsWithBookPowertrain(specs: BookSpecs | null, result: IdentifyResult | null): BookSpecs | null {
  const proof = result?.book_powertrain ?? null;
  if (!specs || !proof) return specs;
  return {
    ...specs,
    powertrain: proof,
    // BU-ENG-64: the gearbox is re-read once the powertrain is known (a plug-in book's `オートフルード` is the hybrid
    // transaxle's eCVT; the same page read before the proof would give the plain automatic word).
    variants: withGearboxes(specs.variants.map((v) => withPowertrain(v, proof)), specs.gearboxes ?? []),
  };
}

/**
 * BU-ENG-48's last resort, and only for a book written for both kinds of car when its own pages leave no single engine
 * out: a 型式 row then takes the powertrain of the catalogue's own car with the same engine code (the Raize's
 * `WA-VEX` is the Rocky A202S's engine, and that car is a hybrid). Nothing is guessed: when the catalogue's cars with
 * that engine disagree, or it has none, the row keeps no powertrain and its figures wait.
 */
export function specsWithCataloguePowertrain(
  specs: BookSpecs | null,
  result: IdentifyResult | null,
  catalog: VehicleCatalogRecord[],
): BookSpecs | null {
  if (!specs || result?.book_powertrain || !specs.proves_both_fuels) return specs;
  if (!specs.variants.some((variant) => variant.powertrain == null && variant.engine_code)) return specs;
  const variants = specs.variants.map((variant) => {
    if (variant.powertrain != null || !variant.engine_code) return variant;
    const kind = cataloguePowertrainOf(variant.engine_code, catalog);
    if (!kind) return variant;
    return withPowertrain(variant, {
      kind,
      ...powertrainWords(kind),
      evidence: `the catalogue's own ${variant.engine_code} car`,
      pdf_page: variant.pdf_page,
    });
  });
  return { ...specs, variants: withGearboxes(variants, specs.gearboxes ?? []) };
}

/** The one powertrain the catalogue's own cars with this engine code carry, or null when they disagree or none has one. */
function cataloguePowertrainOf(engineCode: string, catalog: VehicleCatalogRecord[]): BookPowertrainKind | null {
  const kinds = new Set<BookPowertrainKind>();
  for (const car of catalog) {
    if (upperCode(car.engine_code) !== upperCode(engineCode)) continue;
    const kind = String(car.powertrain ?? "").trim().toLowerCase() as BookPowertrainKind;
    if (POWERTRAIN_KINDS.has(kind)) kinds.add(kind);
  }
  return kinds.size === 1 ? [...kinds][0] : null;
}

const POWERTRAIN_KINDS = new Set<BookPowertrainKind>(["ice", "mhev", "hev", "phev", "erev", "bev", "fcev"]);

function withPowertrain(variant: BookSpecVariant, powertrain: BookPowertrain | null): BookSpecVariant {
  if (!powertrain) return variant;
  const words = powertrainWords(powertrain.kind);
  const turbo = variant.turbo === true;
  // An ice book's own engine word (a hydrogen engine) is kept so the trigger derives it; else the row's own words.
  const iceEngine = powertrain.engine_type || variant.engine_type;
  const engineType =
    powertrain.kind === "ice"
      ? turbo
        ? [powertrain.engine_type, "Turbo"].filter(Boolean).join(" ")
        : iceEngine
      : turbo
        ? `${words.engine_type} Turbo`
        : words.engine_type;
  if (powertrain.kind === "ice") {
    // A hydrogen engine or a flex-fuel engine is the book's fuel table, and no row cell names it: the table fills the
    // row's own words only when the row printed none.
    const fuel = variant.fuel_type ? variant : { ...variant, fuel_type: powertrain.fuel_type, fuel_category: powertrain.fuel_category };
    return { ...fuel, powertrain: "ice", ...(engineType !== undefined ? { engine_type: engineType } : {}) };
  }
  return {
    ...variant,
    fuel_type: words.fuel_type,
    fuel_category: words.fuel_category,
    engine_type: engineType,
    powertrain: powertrain.kind,
  };
}


function one<T>(values: T[]): T | null {
  const unique = [...new Set(values)];
  return unique.length === 1 ? unique[0] : null;
}


/** The one variant the page proves, or null when the table prints several (they become choices). */
function settledVariant(specs: BookSpecs | null): BookSpecVariant | null {
  if (!specs) return null;
  if (specs.variants.length === 1 && specs.model_codes.length === 1 && specs.engine_codes.length <= 1) {
    return specs.variants[0];
  }
  if (specs.variants.length === 0 && specs.model_codes.length === 1 && specs.engine_codes.length === 1) {
    return null; // no row, but readBookSpecs still gives us a synthetic variant below
  }
  return null;
}

function pageMarks(specs: BookSpecs): number | null {
  return specs.printed_page ?? specs.page.pdf_page;
}

/**
 * The badge names a book's own model lists (BU-ENG-32): "Lite Ace / Town Ace" is written for both badges, and the
 * separators a Japanese book prints are `/`, `／`, `・` and `&`. A name with no separator is one badge. Spaces and
 * hyphens are not handled here — `catalogueModel` below ignores them, the same rule the server's `sameModelName` uses.
 */
export function badgesIn(model: string | null | undefined): string[] {
  // NFKC turns the full-width `／` into `/`; the katakana middle dot and `&` stay as they are.
  const text = String(model ?? "").normalize("NFKC").trim();
  if (!text) return [];
  return text
    .split(/[/&・･·]/)
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/**
 * The catalogue's own spelling of the model, when it has the car ("Probox Van & Wagon" → "Probox"; the book's
 * "Town Ace" → the catalogue's "Townace"). Two names are the same model when they differ only by spaces, hyphens or
 * case, so one car is never split into two tiles because its book prints a space the catalogue does not (BU-ENG-30).
 * A book printed for badge twins returns the first badge the catalogue has ("Lite Ace / Town Ace" → "Liteace"), so
 * one click never invents a car named for both badges (BU-ENG-32). Lexus prints the engine into the name ("RX450h" is the
 * RX) and Nissan the e-POWER ("Note e-POWER" is the Note): the server's `modelCore` reads them the same way (1 Jan 2027).
 */
export function catalogueModel(make: string, model: string, catalog: VehicleCatalogRecord[]): string {
  const norm = (s: string | null | undefined) => String(s ?? "").trim().toUpperCase();
  const squash = (s: string) => norm(s).replace(/[^A-Z0-9]+/g, "");
  const same = (a: string | null | undefined, b: string | null | undefined) => {
    const left = norm(a);
    const right = norm(b);
    if (!left || !right) return false;
    return left === right || squash(left) === squash(right);
  };
  const sameMake = catalog.filter((car) => norm(car.make) === norm(make));
  const lookup = (name: string): string | null => {
    const exact = sameMake.find((car) => same(car.model, name));
    if (exact) return exact.model;
    const core = name
      .normalize("NFKC")
      .replace(/\be\s*[-‐－]?\s*power\b/gi, "")
      .replace(/\b(CT|ES|GS|GX|HS|IS|LC|LM|LS|LX|NX|RC|RX|RZ|SC|UX)\s*\d{3}\s*(?:hl|[a-z])?\+?(?=\s|$)/gi, "$1")
      .replace(/\b(Van\s*(?:&|and)?\s*Wagon|Van|Wagon|Hatchback|Sedan|Coupe|Pick\s*up|SUV)\b/gi, "")
      .replace(/\s+/g, " ")
      .trim();
    const coreHit = core ? sameMake.find((car) => same(car.model, core)) : undefined;
    return coreHit?.model ?? null;
  };
  for (const badge of badgesIn(model)) {
    const hit = lookup(badge);
    if (hit) return hit;
  }
  return model;
}

function familyOf(code: string | null, catalog: VehicleCatalogRecord[]): { code: string; label: string } | null {
  if (!code) return null;
  const norm = (s: string | null | undefined) => String(s ?? "").trim().toUpperCase();
  const cars = catalog.filter((car) => norm(car.chassis_code) === norm(code));
  const names = [...new Set(cars.map((car) => `${car.make} ${car.model}`.trim()).filter(Boolean))];
  return { code, label: names.length ? `${code} — ${names.join(", ")}` : code };
}

/** The fields the twin can fill: physical specs and service figures, never identity, dates or market. */
const COPY_FIELDS: Array<keyof FormState> = [
  "body_type",
  "doors",
  "length_mm",
  "width_mm",
  "height_mm",
  "wheelbase_mm",
  "ground_clearance_mm",
  "engine_displacement_cc",
  "engine_configuration",
  "engine_type",
  "fuel_grade",
  "transmission",
  "horsepower",
  "torque",
  "torque_unit",
  "fuel_tank_capacity",
  "fuel_tank_unit",
  "fuel_economy_km_per_l",
  "estimated_km_per_refuel",
  "seating_capacity",
  "curb_weight_kg",
  "gross_vehicle_weight_kg",
  "max_payload_kg",
  "max_towing_kg",
  "front_brake_type",
  "rear_brake_type",
  "brake_size_mm",
  "tire_size",
  "bolt_pattern",
  "wheel_offset_mm",
  "engine_oil_capacity_l",
  "coolant_capacity_l",
];

function recordValue(record: VehicleCatalogRecord, key: keyof FormState): string {
  const raw = (record as unknown as Record<string, unknown>)[key as string];
  return raw == null || raw === "" ? "" : String(raw);
}

/** A badge twin in the same family (the Probox NHP160V beside the missing Succeed NHP160V). */
function sisterOf(
  code: string | null,
  book: RowBook,
  catalog: VehicleCatalogRecord[],
  already: Partial<FormState>,
): BookSister | null {
  if (!code) return null;
  const norm = (s: string | null | undefined) => String(s ?? "").trim().toUpperCase();
  const candidates = catalog.filter(
    (car) => norm(car.chassis_code) === norm(code) && norm(car.model) !== norm(book.model),
  );
  const sister =
    candidates.find((car) => norm(car.make) === norm(book.make)) ?? candidates[0] ?? null;
  if (!sister) return null;
  const values: Partial<FormState> = {};
  const fields: string[] = [];
  for (const key of COPY_FIELDS) {
    if (key in already) continue;
    const value = recordValue(sister, key);
    if (!value) continue;
    (values as Record<string, string>)[key] = value;
    fields.push(key);
  }
  if (!fields.length) return null;
  return {
    label: [sister.make, sister.model, sister.chassis_code ?? code].filter(Boolean).join(" "),
    values,
    fields,
  };
}

/** The choice for one printed variant (model code + engine together: never a merge). */
function variantChoice(variant: BookSpecVariant): BookCarChoice {
  return {
    id: variant.id,
    label: variantLabel(variant),
    group: "Variant",
    fields: variantFields(variant),
  };
}

/**
 * The words the page prints right after one code (`MZRA97W 4WD（4 輪駆動）`), stopped before the next code so one
 * row's drive can never be read as its neighbour's (the Town Ace's `S403U ... S413U 4WD` — BU-ENG-30).
 */
function wordsAfterCode(text: string, code: string, codes: string[] = []): string {
  const raw = String(text ?? "");
  const at = raw.toUpperCase().indexOf(code.toUpperCase());
  if (at < 0) return "";
  return nextRun(raw, at + code.length, codes);
}

function codeChoice(
  code: string,
  specs: BookSpecs,
  variants: BookSpecVariant[],
): BookCarChoice {
  const matching = variants.filter((variant) => variant.chassis_code === code);
  const engine = one(matching.map((variant) => variant.engine_code).filter((x): x is string => Boolean(x)));
  const litres = one(matching.map((variant) => variant.engine_displacement_l).filter((x): x is number => x != null));
  const fuelCategory = one(matching.map((variant) => variant.fuel_category).filter((x): x is string => Boolean(x)));
  const fuelType = one(matching.map((variant) => variant.fuel_type).filter((x): x is string => Boolean(x)));
  // A code without a variant row of its own still prints its own body and drive in the table's next cell (the Noah's
  // `MZRA97W 4WD（4 輪駆動）`, the Town Ace's `S403U トラック 2WD 車（後輪駆動）`): read that row's words, and never a
  // drive the page does not print for it (BU-ENG-29, BU-ENG-30).
  const ownWords = matching.length ? "" : specs.code_words[code] ?? "";
  const body = one(matching.map((variant) => variant.body_type).filter((x): x is string => Boolean(x))) ??
    (ownWords ? bodyFrom(ownWords) : null);
  const drive = one(matching.map((variant) => variant.drivetrain).filter((x): x is string => Boolean(x))) ??
    (ownWords ? driveFrom(ownWords) : null);
  const transmission = one(
    matching.map((variant) => variant.transmission).filter((x): x is string => Boolean(x)),
  );
  const full = one(matching.map((variant) => variant.full_model_code).filter((x): x is string => Boolean(x)));
  return {
    id: `c:${code}`,
    label: [code, engine, litres != null ? `${litres} L` : "", fuelCategory, body, drive].filter(Boolean).join(" · "),
    group: "Model code",
    fields: {
      chassis_code: code,
      ...(engine ? { engine_code: engine } : {}),
      ...(litres != null ? { engine_displacement_l: String(litres) } : {}),
      ...(fuelCategory ? { fuel_category: fuelCategory } : {}),
      ...(fuelType ? { fuel_type: fuelType } : {}),
      ...(body ? { body_type: body } : {}),
      ...(drive ? { drivetrain: drive } : {}),
      ...(transmission ? { transmission } : {}),
      ...(full ? { full_model_code: full } : {}),
      ...(specs.generation ? { generation: specs.generation } : {}),
    },
  };
}

function engineChoice(code: string, specs: BookSpecs, variants: BookSpecVariant[]): BookCarChoice {
  const matching = variants.filter((variant) => variant.engine_code === code);
  const litres = one(matching.map((variant) => variant.engine_displacement_l).filter((x): x is number => x != null));
  const fuelCategory = one(matching.map((variant) => variant.fuel_category).filter((x): x is string => Boolean(x)));
  const fuelType = one(matching.map((variant) => variant.fuel_type).filter((x): x is string => Boolean(x)));
  const drive = one(matching.map((variant) => variant.drivetrain).filter((x): x is string => Boolean(x)));
  const transmission = one(
    matching.map((variant) => variant.transmission).filter((x): x is string => Boolean(x)),
  );
  return {
    id: `e:${code}`,
    label: [code, litres != null ? `${litres} L` : "", fuelCategory].filter(Boolean).join(" · "),
    group: "Engine",
    fields: {
      engine_code: code,
      ...(litres != null ? { engine_displacement_l: String(litres) } : {}),
      ...(fuelCategory ? { fuel_category: fuelCategory } : {}),
      ...(fuelType ? { fuel_type: fuelType } : {}),
      ...(drive ? { drivetrain: drive } : {}),
      ...(transmission ? { transmission } : {}),
    },
  };
}

function choicesOf(specs: BookSpecs | null, settled: BookSpecVariant | null): BookCarChoice[] {
  if (!specs) return [];
  if (specs.variants.length > 1) return specs.variants.map(variantChoice);
  const choices: BookCarChoice[] = [];
  if (specs.model_codes.length > 1) {
    for (const code of specs.model_codes) choices.push(codeChoice(code, specs, specs.variants));
  }
  if (specs.engine_codes.length > 1) {
    for (const code of specs.engine_codes) choices.push(engineChoice(code, specs, specs.variants));
  }
  if (!choices.length && settled) return [];
  return choices;
}

function pageLabelOf(specs: BookSpecs): string {
  return specs.printed_page
    ? `PDF p. ${specs.page.pdf_page} (printed p. ${specs.printed_page})`
    : `PDF p. ${specs.page.pdf_page}`;
}

function marketOf(
  book: RowBook,
  result: IdentifyResult | null,
  code: string | null,
  engine: string | null,
  specs: BookSpecs | null,
): { market: string; market_source: "manual"; market_evidence: string } | null {
  const raw = String(book.market ?? result?.market ?? "").toUpperCase();
  if (!MARKETS.some((m) => m.value === raw) || !specs) return null;
  // The page the book proves its car on: its 型式 code, else the engine row of a book that prints no model code.
  const what = code
    ? `型式 ${code}${engine ? `, ${engine}` : ""}`
    : engine
      ? `エンジン型式 ${engine}`
      : "型式 (the book's vehicle specification table)";
  return {
    market: raw,
    market_source: "manual",
    market_evidence: `${what} — printed in "${book.title}" (${pageLabelOf(specs)})`,
  };
}

/** The plain line a book that prints no build start leaves in the Add vehicle form (BU-ENG-29/41). */
export const NO_BUILD_START_NOTE =
  "The book does not print the build start, so the field says so and stays empty. Create still works: the car is saved without one, and a book or the owner can give it later. Never a guessed date.";

/** The build run a catalogue car carries (`production_start_*` / `production_end_*`), in `builtRunLabel`'s shape. */
export type CarRun = { year_from: number | null; month_from: number | null; year_to: number | null; month_to: number | null };

/**
 * BU-ENG-51: the run of the catalogue car the book's own FIRST printed 型式 code names, or null when the catalogue has
 * no such car. The batch row's "Built …" line is the car's, not this copy's: the five newer Raize books are five part
 * numbers with five different 初版 lines (B1206 2021-11 … B1269 2026-10), yet every one of them adds the same car
 * A201A, which B1206's own `2021年11月1日 初版` first prints — so no later part number's edition may move its start
 * (BU-ENG-33). The first code is the table's first row, the car the book is written around.
 */
export function catalogueCarRun(
  specs: BookSpecs | null,
  make: string | null | undefined,
  catalog: VehicleCatalogRecord[],
): CarRun | null {
  const code = upperCode(specs?.model_codes[0]);
  if (!code || !catalog.length) return null;
  const wantMake = String(make ?? "").trim().toUpperCase();
  const cars = catalog.filter(
    (car) => upperCode(car.chassis_code) === code && (!wantMake || String(car.make ?? "").trim().toUpperCase() === wantMake),
  );
  if (!cars.length) return null;
  const month = (year: unknown, m: unknown) => (year == null ? 0 : Number(year) * 12 + Number(m ?? 0));
  // The earliest of them when the catalogue holds the code twice: the car's first build is the earliest start.
  const earliest = cars.reduce((best, car) =>
    month(car.production_start_year, car.production_start_month) < month(best.production_start_year, best.production_start_month) ? car : best,
  );
  if (earliest.production_start_year == null) return null;
  return {
    year_from: Number(earliest.production_start_year),
    month_from: earliest.production_start_month == null ? null : Number(earliest.production_start_month),
    year_to: earliest.production_end_year == null ? null : Number(earliest.production_end_year),
    month_to: earliest.production_end_year == null || earliest.production_end_month == null ? null : Number(earliest.production_end_month),
  };
}

/** The plain name of each powertrain, for the form's note (BU-ENG-41). */
const POWERTRAIN_LABEL: Record<BookPowertrainKind, string> = {
  ice: "petrol / diesel / gas",
  mhev: "mild-hybrid",
  hev: "hybrid",
  phev: "plug-in hybrid",
  erev: "range-extender",
  bev: "battery-electric",
  fcev: "fuel-cell",
};

function emptyView(): BookFillView {
  return {
    title: "",
    pageLabel: "",
    marketLabel: "",
    evidence: "",
    familyLabel: "",
    note: "",
    marks: {},
    choices: [],
    chosen: [],
    sister: null,
  };
}

/**
 * The Add vehicle form's values from the book: identity, the printed variant (one, or the owner's chosen one), the
 * market proof and the optional badge-twin copy. `choiceId` fills the form with one printed variant instead of the
 * whole table (BU-ENG-20).
 */
export function bookCarFill(
  input: {
    book: RowBook;
    result: IdentifyResult | null;
    specs: BookSpecs | null;
    catalog: VehicleCatalogRecord[];
  },
  choiceId?: string,
): BookCarFill {
  const { book, result, catalog } = input;
  // BU-ENG-41: the powertrain the book proves. The read answer carries it (read from every page the browser holds);
  // readBookSpecs also works it out from the pages it was given, so a caller with the whole book needs neither extra.
  const powertrain = result?.book_powertrain ?? input.specs?.powertrain ?? null;
  // Claude's check (1 Dec, live Crown upload): readBookSpecs is handed the specifications pages only, so its own guess
  // never sees the contents chapter (`FC システム`, `プラグインハイブリッドシステム`) — the FCEV's motor-only table read as
  // a battery car and the PHEV's engine + motor table as a plain hybrid, and the cars were created bev / hev. The
  // book's proof from every page wins: it is put on every printed row before the form or the one click reads them.
  const specs = specsWithCataloguePowertrain(specsWithBookPowertrain(input.specs, result), result, catalog);
  const make = String(book.make ?? result?.make ?? "").trim();
  const rawModel = String(book.model ?? result?.model ?? "").trim();
  const model = rawModel ? catalogueModel(make, rawModel, catalog) : rawModel;
  // The build start (BU-ENG-29): the run the read answered, else the book's own first edition (初版, or a new Toyota
  // back cover's `Printed in Japan 01-2605`). A book that prints neither leaves it empty — never this year, never
  // another car's.
  const edition = firstEditionRun(result?.first_edition_date);
  const year = book.year_from ?? result?.year_from ?? edition?.year ?? book.car_year ?? null;
  const month = book.month_from ?? result?.month_from ?? (edition && year === edition.year ? edition.month : null);
  const endYear = book.year_to ?? null;
  const endMonth = endYear ? (book.month_to ?? null) : null;

  const settled = settledVariant(specs);
  const choices = choicesOf(specs, settled);
  const choice = choiceId ? choices.find((c) => c.id === choiceId) ?? null : null;

  const common: Partial<FormState> = {
    model,
    vehicle_class: "car",
  };
  if (make) {
    common.makeSelection = isCatalogReferenceMake(make) ? (make as FormState["makeSelection"]) : "Other";
    common.makeOther = isCatalogReferenceMake(make) ? "" : make;
  }
  if (year) {
    common.production_start_year = String(year);
    if (month) common.production_start_month = String(month);
  }
  if (endYear) {
    common.production_end_year = String(endYear);
    if (endMonth) common.production_end_month = String(endMonth);
  }

  const variants = specs?.variants ?? [];
  const settledCode = settled?.chassis_code ?? (specs?.model_codes.length === 1 ? specs.model_codes[0] : null);
  // One engine on a page that prints one (or no) model code is the car's engine. On a page that prints several codes
  // the engine cell can be merged over a few rows only (the Town Ace's 2NR-VE covers the vans, not the trucks), so it
  // is never put in the form before the owner picks a row (BU-ENG-30).
  const settledEngine = settled?.engine_code ??
    (specs && specs.model_codes.length <= 1 && specs.engine_codes.length === 1 ? specs.engine_codes[0] : null);
  // A book with no 型式 table prints its engine rows instead of codes (BU-ENG-35). The engine and its size are the
  // same on every car the book proves, so they are the form's, and the turbo word is the owner's pick.
  const engineOnly = Boolean(specs && specs.model_codes.length === 0 && variants.length && variants.every((v) => !v.chassis_code));
  // BU-ENG-37: a book whose table prints a full engine code on each row (the 2021-12 Pixis Van: S700M / S710M, each
  // with `KF-VE` and `KF-VET`) has one car per printed row. Nothing is condensed into one `KF` car here: those rows are
  // the form's choices, and Create is never handed a car the book did not print.
  // The displacement the book prints on another page than its table (the Pixis Van's owner's memo): the rows all
  // share one engine family and print no size of their own, so the book's single figure is theirs (BU-ENG-36/37).
  const rowCodes = [...new Set(variants.map((v) => v.engine_code).filter((x): x is string => Boolean(x)))];
  const rowCc = one(variants.map((v) => v.engine_displacement_cc).filter((x): x is number => x != null));
  const bookCc = rowCc ??
    (specs?.displacement_cc != null && rowCodes.length <= 1 && variants.every((v) => v.engine_displacement_l == null)
      ? specs.displacement_cc
      : null);
  const baseFields: Partial<FormState> = {};
  if (settled) {
    Object.assign(baseFields, variantFields(settled));
  } else if (specs) {
    if (settledCode) baseFields.chassis_code = settledCode;
    if (settledEngine) baseFields.engine_code = settledEngine;
    if (engineOnly) {
      const engine = one(variants.map((v) => v.engine_code).filter((x): x is string => Boolean(x)));
      if (engine) baseFields.engine_code = engine;
      if (bookCc != null) {
        baseFields.engine_displacement_cc = String(bookCc);
        baseFields.engine_displacement_l = String(bookCc / 1000);
      }
    }
    if (specs.model_codes.length === 1) {
      // One printed model code: the page settles that car, so its own row's facts may fill the form before the owner
      // picks an engine. With several codes there is no single row to read, and one variant's drive must never stand
      // for another's (BU-ENG-30: the Town Ace's S403M is a 2WD van, its S413M a 4WD one).
      const litres = one(variants.map((v) => v.engine_displacement_l).filter((x): x is number => x != null));
      if (litres != null) baseFields.engine_displacement_l = String(litres);
      if (bookCc != null && baseFields.engine_displacement_cc == null) {
        baseFields.engine_displacement_cc = String(bookCc);
        baseFields.engine_displacement_l = baseFields.engine_displacement_l ?? String(bookCc / 1000);
      }
      const fuelCategory = one(variants.map((v) => v.fuel_category).filter((x): x is string => Boolean(x)));
      if (fuelCategory) baseFields.fuel_category = fuelCategory;
      const fuelType = one(variants.map((v) => v.fuel_type).filter((x): x is string => Boolean(x)));
      if (fuelType) baseFields.fuel_type = fuelType;
      // The powertrain's own engine word (BU-ENG-41): one word for every car the page proves, so it is the form's.
      const engineTypes = variants.map((v) => v.engine_type ?? null);
      if (engineTypes.length && engineTypes.every((t) => t != null) && new Set(engineTypes).size === 1) {
        baseFields.engine_type = String(engineTypes[0]);
      }
      const body = one(variants.map((v) => v.body_type).filter((x): x is string => Boolean(x)));
      if (body) baseFields.body_type = body;
      const drive = one(variants.map((v) => v.drivetrain).filter((x): x is string => Boolean(x)));
      if (drive) baseFields.drivetrain = drive;
      const transmission = one(variants.map((v) => v.transmission).filter((x): x is string => Boolean(x)));
      if (transmission) baseFields.transmission = transmission;
    }
    if (specs.generation) baseFields.generation = specs.generation;
  }
  // R8-05a: a car added from a book that prints exactly one 排気量 carries that engine's size and the book's own
  // petrol / hybrid answer. A Honda Fit book prints `仕様：15X 排気量 1,496` and its own unleaded petrol words, but no
  // 型式 table, so readBookSpecs has no row to fill the form from and the car used to be saved with make + model only
  // — a car the book's own next upload could not be placed on. Two sizes printed (the 3-GK book's 1,317 and 1,496) fill
  // nothing: there is no single engine to give the car.
  const bookSizes = [...new Set((result?.engine_cc ?? []).map((cc) => Number(cc)).filter((cc) => Number.isFinite(cc) && cc > 0))];
  if (bookSizes.length === 1) {
    const cc = bookSizes[0];
    // Only when nothing else gave the car a size: a printed variant row's own size is never overwritten by the book's
    // one figure, and a size is never made up beside another source's.
    if (baseFields.engine_displacement_cc == null && baseFields.engine_displacement_l == null) {
      baseFields.engine_displacement_cc = String(cc);
      baseFields.engine_displacement_l = String(cc / 1000);
    }
    // The book's petrol / hybrid answer (`bookPowertrainClue`, the browser's own reading of its pages). A clue it cannot
    // give (a battery or fuel-cell book) fills nothing, and a fuel the page already proved is never overwritten.
    const clue = result?.powertrain_clue ?? null;
    const fuel = clue === "ice"
      ? { fuel_type: "Petrol", fuel_category: "Gas" }
      : clue === "hev" || clue === "phev" || clue === "mhev" || clue === "erev"
        ? { fuel_type: "Hybrid(petrol)", fuel_category: "Hybrid" }
        : null;
    if (fuel && baseFields.fuel_type == null && baseFields.fuel_category == null) {
      baseFields.fuel_type = fuel.fuel_type;
      baseFields.fuel_category = fuel.fuel_category;
    }
  }

  const chosenFields = choice?.fields ?? {};
  const fields: Partial<FormState> = { ...common, ...baseFields, ...chosenFields };
  const code = (chosenFields.chassis_code as string | undefined) ?? settledCode ?? (typeof baseFields.chassis_code === "string" ? baseFields.chassis_code : null);
  const engine = (chosenFields.engine_code as string | undefined) ??
    (settledEngine ?? (typeof baseFields.engine_code === "string" ? baseFields.engine_code : null));

  const page = specs ? pageMarks(specs) : null;
  const marks: Partial<Record<string, BookFieldMark>> = {};
  const markBook = (key: string, fromPage: number | null) => {
    if (fields[key as keyof FormState] == null || String(fields[key as keyof FormState] ?? "").trim() === "") return;
    marks[key] = { kind: "book", page: fromPage };
  };
  // Identity and the build run come from the book's cover/read, not from the 型式 page: mark them "from book" only.
  for (const key of ["makeSelection", "model", "vehicle_class"] as const) markBook(key, null);
  for (const key of ["production_start_year", "production_start_month", "production_end_year", "production_end_month"] as const) {
    markBook(key, null);
  }
  for (const key of [
    "chassis_code",
    "full_model_code",
    "generation",
    "engine_code",
    "engine_displacement_l",
    "engine_displacement_cc",
    "engine_type",
    "fuel_category",
    "fuel_type",
    "body_type",
    "drivetrain",
    "transmission",
  ]) {
    markBook(key, page);
  }
  // A book with no 型式 table never prints a model code, and the full model code is the same fact (BU-ENG-35): the
  // empty fields say so plainly, in a neutral mark, instead of stopping Create.
  if (engineOnly) {
    if (!fields.chassis_code) marks.chassis_code = { kind: "not_printed" };
    if (!fields.full_model_code) marks.full_model_code = { kind: "not_printed" };
    if (!fields.engine_code) marks.engine_code = { kind: "not_printed" };
  }
  // BU-ENG-41: a book that prints no first edition (the Crown FCEV's last pages have no text layer) leaves the build
  // start empty with the same neutral mark (BU-ENG-35's rule), and Create goes ahead: the owner types the year if the
  // book never printed one. Never this year, never a guess.
  if (!year) marks.production_start_year = { kind: "not_printed" };

  const sister = sisterOf(code, book, catalog, fields);
  const market = marketOf(book, result, code || null, String(fields.engine_code ?? "").trim() || engine, specs);
  const family = familyOf(code, catalog);
  const marketWords = market ? marketLabel(market.market) : null;
  // A book that prints no build start says so plainly in the form (BU-ENG-29): the owner is never left typing a year
  // the book could have given, and is told when it truly cannot. A book that prints only the engine family ("KF", the
  // Pixis Van's) says that too: the full engine code is unverified until a book or the owner gives it (BU-ENG-35).
  const engineFamilyOnly =
    engineOnly && fields.engine_code && !String(fields.engine_code).includes("-")
      ? String(fields.engine_code)
      : "";
  const note = [
    year ? "" : NO_BUILD_START_NOTE,
    engineFamilyOnly
      ? `The book prints the engine as ${engineFamilyOnly} only, not its full engine code: that stays unverified until a book or the owner gives it.`
      : "",
    powertrain && powertrain.kind !== "ice"
      ? `The book's own words prove a ${POWERTRAIN_LABEL[powertrain.kind]} car (${powertrain.evidence}, PDF p. ${powertrain.pdf_page}), so the catalogue derives its powertrain and the maintenance jobs that fit it.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  const view: BookFillView = specs
    ? {
        title: book.title,
        pageLabel: pageLabelOf(specs),
        marketLabel: marketWords ? `${marketWords.flag} ${marketWords.label} · from the book` : "",
        evidence: market?.market_evidence ?? "",
        familyLabel: family?.label ?? "",
        note,
        marks,
        choices: choices.map(({ id, label, group }) => ({ id, label, group })),
        // A book with no 型式 table prints its first car (the non-turbo one) beside its turbo car: the form starts on
        // that one, so Create makes an honest car before the owner picks the turbo (BU-ENG-35).
        chosen: choice ? [choice.id] : settled ? [settled.id] : engineOnly ? [variants[0].id] : [],
        sister: sister ? { label: sister.label, count: sister.fields.length } : null,
      }
    : { ...emptyView(), title: book.title, note, marks };

  return { form: fields, view, market, choices, sister, family, page };
}

/** Fills only the still-empty fields from the twin; the owner's own answers are never overwritten. */
export function copySisterFields(form: FormState, sister: BookSister): FormState {
  const next = { ...form };
  for (const [key, value] of Object.entries(sister.values)) {
    if (String(next[key as keyof FormState] ?? "").trim() === "") {
      (next as Record<string, string>)[key] = value;
    }
  }
  return next;
}

/** Unticking the twin clears only what is still the copied value; an edited field stays as the owner left it. */
export function undoSisterFields(form: FormState, sister: BookSister): FormState {
  const next = { ...form };
  for (const [key, value] of Object.entries(sister.values)) {
    if (next[key as keyof FormState] === value) (next as Record<string, string>)[key] = "";
  }
  return next;
}

/** The `copied` marks for the fields the twin supplied, recomputed from the form the owner sees. */
export function sisterMarks(form: FormState, sister: BookSister): Record<string, BookFieldMark> {
  const marks: Record<string, BookFieldMark> = {};
  for (const key of sister.fields) {
    if (String(form[key as keyof FormState] ?? "").trim() !== "") {
      marks[key] = { kind: "sister", label: sister.label };
    }
  }
  return marks;
}
