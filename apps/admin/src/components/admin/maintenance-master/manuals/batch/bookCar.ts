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
 */
import { isCatalogReferenceMake } from "../../../../../data/vehicleMakesReference";
import type { VehicleCatalogRecord } from "../../../../../types/vehicleCatalog";
import { MARKETS, marketLabel, type IdentifyResult } from "../manualsApi";
import type { BookFieldMark, BookFillView } from "../../../vehicle-catalog/BookFieldMark";
import type { FormState } from "../../../vehicle-catalog/VehicleCatalogEditDialog";
import { engineCodesIn } from "../identifyFile";
import type { RowBook } from "./rowStatus";

export type BookSpecPage = { pdf_page: number; text: string };

export type BookSpecVariant = {
  id: string;
  chassis_code: string;
  engine_code: string | null;
  engine_displacement_l: number | null;
  fuel_category: string | null;
  fuel_type: string | null;
  drivetrain: string | null;
  transmission: string | null;
  full_model_code: string | null;
  generation: string | null;
  pdf_page: number;
  printed_page: number | null;
};

export type BookSpecs = {
  /** The best specifications page (its text is already in hand). */
  page: BookSpecPage;
  variants: BookSpecVariant[];
  model_codes: string[];
  engine_codes: string[];
  printed_page: number | null;
  generation: string | null;
  has_motor: boolean;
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
  printed_page: number | null;
  generation: string | null;
  has_motor: boolean;
};

const SPEC_HEADER = /型式|model code/i;
const MOTOR_WORDS = /電動機型式|モーター|ハイブリッド|hybrid/i;

/** Bulb / fluid / tyre words that look like a model code but are not one. */
const CHASSIS_NOISE = new Set([
  "HIR2",
  "D1S",
  "D2R",
  "D4S",
  "H11",
  "H16",
  "HB3",
  "HB4",
  "W21W",
  "T145",
  "T135",
  "T125",
  "SN",
  "SM",
  "SL",
  "ILSAC",
  "SAE",
]);

function collapse(text: string): string {
  return String(text ?? "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The chassis / model codes a page prints: `NHP160V`, `NCP58G`, `ZYX11`, `M900A`. Read through NFKC (a JP table
 * prints `ＮＣＰ58Ｇ`). A token needs a digit and either two digits or a final letter, which keeps `HIR2`, `H4`,
 * `FF`, `4WD`, `1LM`, `LED` and `0W-20` out.
 */
export function chassisCodesIn(text: string): string[] {
  const upper = collapse(text).toUpperCase();
  const out: string[] = [];
  const seen = new Set<string>();
  for (const token of upper.split(/[^A-Z0-9]+/)) {
    if (!token || token.length < 4 || token.length > 10) continue;
    if (!/^[A-Z]/.test(token)) continue;
    const digits = (token.match(/[0-9]/g) ?? []).length;
    if (!digits) continue;
    if (!(digits >= 2 || /[A-Z]$/.test(token))) continue;
    if (CHASSIS_NOISE.has(token)) continue;
    if (seen.has(token)) continue;
    seen.add(token);
    out.push(token);
  }
  return out;
}

type RawRow = { chassis: string; engine: string; litres: number | null; words: string; follow: string };

/** One 型式 table row: the model code followed by its engine code (`NHP160V 1NZ-FXE(1.5L ガソリン) 1LM FF`). */
function variantRows(text: string, codes: string[]): RawRow[] {
  const rows: RawRow[] = [];
  const re =
    /([A-Z][A-Z0-9]{3,9})\s+((?=[A-Z0-9]*\d)[A-Z0-9]{1,5})\s*-\s*([A-Z]{2,4})(?:\s*\(?\s*([0-9]+(?:\.[0-9]+)?)\s*L\s*([^)]{0,40})\)?)?/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    const chassis = match[1].toUpperCase();
    if (!codes.includes(chassis)) continue;
    rows.push({
      chassis,
      engine: `${match[2]}-${match[3]}`.toUpperCase(),
      litres: match[4] ? Number(match[4]) : null,
      words: match[5] ?? "",
      follow: nextRun(text, re.lastIndex, codes),
    });
  }
  return rows;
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

function driveFrom(run: string): string | null {
  if (/\b4WD\b|AWD|四輪駆動|4輪駆動/i.test(run)) return "4WD";
  if (/\bFF\b|前輪駆動|2WD/i.test(run)) return "FF";
  if (/\bFR\b|後輪駆動/i.test(run)) return "FR";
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

/** The page's own printed number, when it is close to the PDF page (a JP book prints 337 on PDF page 339). */
function printedPageOf(text: string, pdfPage: number): number | null {
  const head = text.match(/^(\d{1,4})\b/);
  if (!head) return null;
  const printed = Number(head[1]);
  return Math.abs(printed - pdfPage) <= 20 ? printed : null;
}

function variantFields(variant: BookSpecVariant): Partial<FormState> {
  return {
    chassis_code: variant.chassis_code,
    ...(variant.engine_code ? { engine_code: variant.engine_code } : {}),
    ...(variant.engine_displacement_l != null
      ? { engine_displacement_l: String(variant.engine_displacement_l) }
      : {}),
    ...(variant.fuel_category ? { fuel_category: variant.fuel_category } : {}),
    ...(variant.fuel_type ? { fuel_type: variant.fuel_type } : {}),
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
    variant.engine_displacement_l != null ? `${variant.engine_displacement_l} L` : "",
    variant.fuel_category,
    variant.drivetrain,
  ]
    .filter(Boolean)
    .join(" · ");
}

function parseSpecPage(page: BookSpecPage): ParsedSpec | null {
  const text = collapse(page.text);
  if (!SPEC_HEADER.test(text) && !engineCodesIn(text).length) return null;
  const modelCodes = chassisCodesIn(text);
  const engineCodes = [...new Set(engineCodesIn(text).map((code) => code.toUpperCase()))];
  const hasMotor = MOTOR_WORDS.test(text);
  // A hybrid page prints 電動機型式. With one engine on the page that is the row's engine; with several, only the
  // book's own ハイブリッド word may say so (a page listing petrol and hybrid rows must not mark the petrol one).
  const hybridPage = hasMotor && (engineCodes.length <= 1 || /ハイブリッド|hybrid/i.test(text));
  const printedPage = printedPageOf(text, page.pdf_page);
  const fullCodes = fullModelCodesIn(text, modelCodes);
  const generation = generationIn(text);
  const variants: BookSpecVariant[] = [];
  for (const row of variantRows(text, modelCodes)) {
    const fuel = fuelFrom(row.words, text, hybridPage);
    variants.push({
      id: `v:${row.chassis}:${row.engine}`,
      chassis_code: row.chassis,
      engine_code: row.engine || (engineCodes.length === 1 ? engineCodes[0] : null),
      engine_displacement_l: row.litres,
      fuel_category: fuel.category,
      fuel_type: fuel.type,
      drivetrain: driveFrom(row.follow),
      transmission: transmissionFrom(row.follow),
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
      engine_displacement_l: litresNear(text, engineCodes[0]),
      fuel_category: fuel.category,
      fuel_type: fuel.type,
      drivetrain: driveFrom(text),
      transmission: transmissionFrom(text),
      full_model_code: fullCodes.get(modelCodes[0]) ?? null,
      generation,
      pdf_page: page.pdf_page,
      printed_page: printedPage,
    });
  }
  return {
    page,
    text,
    variants: dedupeVariants(variants),
    model_codes: modelCodes,
    engine_codes: engineCodes,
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

/**
 * The specifications pages' variants. Returns null when the book has no specifications page: the form then keeps
 * today's make / model / year fill only.
 */
export function readBookSpecs(pages: BookSpecPage[]): BookSpecs | null {
  const parsed = pages.map((page) => parseSpecPage(page)).filter((p): p is ParsedSpec => p != null);
  if (!parsed.length) return null;
  const first = parsed[0];
  return {
    page: first.page,
    variants: dedupeVariants(parsed.flatMap((p) => p.variants)),
    model_codes: [...new Set(parsed.flatMap((p) => p.model_codes))],
    engine_codes: [...new Set(parsed.flatMap((p) => p.engine_codes))],
    printed_page: first.printed_page,
    generation: parsed.find((p) => p.generation)?.generation ?? null,
    has_motor: parsed.some((p) => p.has_motor),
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

/** The catalogue's own spelling of the model, when it has the car ("Probox Van & Wagon" → "Probox"). */
function catalogueModel(make: string, model: string, catalog: VehicleCatalogRecord[]): string {
  const norm = (s: string | null | undefined) => String(s ?? "").trim().toUpperCase();
  const sameMake = catalog.filter((car) => norm(car.make) === norm(make));
  const exact = sameMake.find((car) => norm(car.model) === norm(model));
  if (exact) return exact.model;
  const core = model
    .replace(/\b(Van\s*(?:&|and)?\s*Wagon|Van|Wagon|Hatchback|Sedan|Coupe|Pick\s*up|SUV)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  const coreHit = core ? sameMake.find((car) => norm(car.model) === norm(core)) : undefined;
  return coreHit?.model ?? model;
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
  const drive = one(matching.map((variant) => variant.drivetrain).filter((x): x is string => Boolean(x)));
  const transmission = one(
    matching.map((variant) => variant.transmission).filter((x): x is string => Boolean(x)),
  );
  const full = one(matching.map((variant) => variant.full_model_code).filter((x): x is string => Boolean(x)));
  return {
    id: `c:${code}`,
    label: [code, engine, litres != null ? `${litres} L` : "", fuelCategory, drive].filter(Boolean).join(" · "),
    group: "Model code",
    fields: {
      chassis_code: code,
      ...(engine ? { engine_code: engine } : {}),
      ...(litres != null ? { engine_displacement_l: String(litres) } : {}),
      ...(fuelCategory ? { fuel_category: fuelCategory } : {}),
      ...(fuelType ? { fuel_type: fuelType } : {}),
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
  const what = code ? `型式 ${code}${engine ? `, ${engine}` : ""}` : "型式 (the book's vehicle specification table)";
  return {
    market: raw,
    market_source: "manual",
    market_evidence: `${what} — printed in "${book.title}" (${pageLabelOf(specs)})`,
  };
}

function emptyView(): BookFillView {
  return {
    title: "",
    pageLabel: "",
    marketLabel: "",
    evidence: "",
    familyLabel: "",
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
  const { book, result, specs, catalog } = input;
  const make = String(book.make ?? result?.make ?? "").trim();
  const rawModel = String(book.model ?? result?.model ?? "").trim();
  const model = rawModel ? catalogueModel(make, rawModel, catalog) : rawModel;
  const year = book.year_from ?? result?.year_from ?? book.car_year ?? null;
  const month = book.month_from ?? result?.month_from ?? null;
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
  const settledEngine = settled?.engine_code ?? (specs?.engine_codes.length === 1 ? specs.engine_codes[0] : null);
  const baseFields: Partial<FormState> = {};
  if (settled) {
    Object.assign(baseFields, variantFields(settled));
  } else if (specs) {
    if (settledCode) baseFields.chassis_code = settledCode;
    if (settledEngine) baseFields.engine_code = settledEngine;
    const litres = one(variants.map((v) => v.engine_displacement_l).filter((x): x is number => x != null));
    if (litres != null) baseFields.engine_displacement_l = String(litres);
    const fuelCategory = one(variants.map((v) => v.fuel_category).filter((x): x is string => Boolean(x)));
    if (fuelCategory) baseFields.fuel_category = fuelCategory;
    const fuelType = one(variants.map((v) => v.fuel_type).filter((x): x is string => Boolean(x)));
    if (fuelType) baseFields.fuel_type = fuelType;
    const drive = one(variants.map((v) => v.drivetrain).filter((x): x is string => Boolean(x)));
    if (drive) baseFields.drivetrain = drive;
    const transmission = one(variants.map((v) => v.transmission).filter((x): x is string => Boolean(x)));
    if (transmission) baseFields.transmission = transmission;
    if (specs.generation) baseFields.generation = specs.generation;
  }

  const chosenFields = choice?.fields ?? {};
  const fields: Partial<FormState> = { ...common, ...baseFields, ...chosenFields };
  const code = (chosenFields.chassis_code as string | undefined) ?? settledCode ?? null;
  const engine = (chosenFields.engine_code as string | undefined) ?? settledEngine ?? null;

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
    "fuel_category",
    "fuel_type",
    "drivetrain",
    "transmission",
  ]) {
    markBook(key, page);
  }

  const sister = sisterOf(code, book, catalog, fields);
  const market = marketOf(book, result, code, engine, specs);
  const family = familyOf(code, catalog);
  const marketWords = market ? marketLabel(market.market) : null;

  const view: BookFillView = specs
    ? {
        title: book.title,
        pageLabel: pageLabelOf(specs),
        marketLabel: marketWords ? `${marketWords.flag} ${marketWords.label} · from the book` : "",
        evidence: market?.market_evidence ?? "",
        familyLabel: family?.label ?? "",
        marks,
        choices: choices.map(({ id, label, group }) => ({ id, label, group })),
        chosen: choice ? [choice.id] : settled ? [settled.id] : [],
        sister: sister ? { label: sister.label, count: sister.fields.length } : null,
      }
    : { ...emptyView(), title: book.title, marks };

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
