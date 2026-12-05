/**
 * BU-ENG-24 — one click puts a book's own car in the catalogue.
 *
 * A **Not in catalogue** row used to open make / model / years / version pickers from its main button ("Place the
 * car"), and adding the car took a second button plus the full Add vehicle form. The owner asked for the button to
 * just add the car: "this button should rename to add vehicle to catalogue … when user clicks it, it just adds it".
 *
 * This module is that click, and nothing else:
 * - `quickAddPlan` reads the book's own 型式 / 車両仕様 page (`bookCarFill`, BU-ENG-20) and works out the car(s) it
 *   proves, one per printed variant row — never merged. Each car's create payload is exactly what the form would hold
 *   before the owner types (`toCreatePayload`), with the market the book proves.
 * - The **guard** from BU-ENG-23's empty "Noah/Voxy" car: a car is only offered here when the book itself proves its
 *   make, model, chassis code, engine code and build start (year; the month too when the book prints one). A book
 *   that does not print one of those gets no one-click button, and `sentence` says which fact it does not print.
 * - `addCarsForRow` creates every car the catalogue does not have yet (skipping the ones it does), then puts the book
 *   on a new car's family with the same `getCarScope` + `placeFamily` step the form's Create uses. The row re-checks
 *   itself and goes Ready. A 409 `ALREADY_IN_CATALOGUE` is success: the car is found and the book placed on it.
 * - `createCarFromBookForm` is the Add vehicle form's own Create (BU-ENG-28/33/35): the guard stops only for make,
 *   model and build start, the duplicate check is the same one, and the book goes on the car's family — which the
 *   server names after the book's make and model when the book prints no model code.
 *
 * Client only. Nothing is written until the owner presses the button.
 */
import type { VehicleCatalogCreatePayload, VehicleCatalogRecord } from "../../../../../types/vehicleCatalog";
import type { IdentifyResult } from "../manualsApi";
import { emptyForm, toCreatePayload, type CatalogCreateExtras, type FormState } from "../../../vehicle-catalog/VehicleCatalogEditDialog";
import { bookCarFill, specsWithBookPowertrain, specsWithCataloguePowertrain, variantFields, type BookCarFill, type BookSpecs, type BookSpecVariant } from "./bookCar";
import { rowCar, settleBookEngines, type BatchRow, type FamilyRow, type RowBook } from "./rowStatus";

/** The facts the book must print before Roam may add a car by itself. */
export type QuickAddFact = "make" | "model" | "chassis" | "engine" | "build_start";

export type QuickAddCar = {
  /** The printed variant's id (`v:NHP160V:1NZ-FXE`), or "book" when the page settles one car. */
  id: string;
  /** "Toyota Succeed NHP160V". */
  label: string;
  /** Exactly the payload the Add vehicle form's Create sends for this fill. */
  payload: VehicleCatalogCreatePayload;
  form: Partial<FormState>;
};

export type QuickAddPlan = {
  /** True only when every car the book proves can be created as it stands. */
  ok: boolean;
  /** The cars one click adds, all of them or none (empty when `ok` is false). */
  cars: QuickAddCar[];
  /** BU-ENG-61: every printed car whose facts are all there, even when another printed car's are not. */
  addable: QuickAddCar[];
  /**
   * BU-ENG-61: the printed cars whose 型式 code the catalogue has no car for, whose facts are all there — the cars
   * "Add the missing cars (AXAH52)" adds, and only those. Empty when the catalogue has every code the book prints.
   */
  missingCars: QuickAddCar[];
  missing: QuickAddFact[];
  /** In plain words which fact the book does not print, or "". */
  sentence: string;
  /** "Toyota Succeed NHP160V" (the first car), or the book's make and model when it prints no code. */
  label: string;
  /** The book's own fill (the first car), for the caller's marks or a fallback form. */
  fill: BookCarFill;
  /** When the book prints exactly one car: its form values (model code, engine …), for the Add vehicle form even when
   * one click is not possible because a fact is missing (BU-ENG-28). */
  draft: Partial<FormState> | null;
  /** Every 型式 code the book's table prints that no catalogue car of the book's own make and model carries (BU-ENG-48):
   * the row's line names all of them. */
  missingCodes: string[];
  /** The book's make and model in the catalogue's own spelling ("Toyota Townace"), for the row's line. */
  carName?: string;
};

export type QuickAddInput = {
  book: RowBook;
  result: IdentifyResult | null;
  /** The book's specifications pages, already parsed from the text read in the browser (BU-ENG-20). */
  specs: BookSpecs | null;
  /** The catalogue rows the row already holds (families, the catalogue's own model spelling). */
  catalog: VehicleCatalogRecord[];
};

/** The identity facts the catalogue's unique index and the owner's own eyes use. */
type CarIdentity = Pick<VehicleCatalogCreatePayload, "make" | "model"> &
  Partial<
    Pick<
      VehicleCatalogCreatePayload,
      "chassis_code" | "engine_code" | "engine_type" | "production_start_year" | "production_start_month"
    >
  >;

const norm = (value: unknown) => String(value ?? "").trim().toUpperCase();

/** True when the car's own words say it is a turbo car (the catalogue's `engine_type`, never blank for turbo). */
const isTurbo = (engineType: unknown) => /turbo/i.test(String(engineType ?? ""));

function makeOf(form: Partial<FormState>): string {
  const selection = String(form.makeSelection ?? "").trim();
  if (selection && selection !== "Other") return selection;
  return String(form.makeOther ?? "").trim();
}

/** "Toyota Succeed NHP160V": the car as the catalogue will show it. A car the book gives no model code is told apart
 * by its turbo word ("Toyota Pixis Van Turbo"), because that is the only fact that separates the book's two cars. */
function labelOf(form: Partial<FormState>): string {
  const chassis = String(form.chassis_code ?? "").trim();
  return [
    makeOf(form),
    String(form.model ?? "").trim(),
    chassis,
    !chassis && isTurbo(form.engine_type) ? "Turbo" : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** "Toyota Pixis Van S700M KF-VET": two cars of one model code are told apart by the engine the book prints on their
 * rows, so one click's message never names the same car twice (BU-ENG-37). */
function disambiguated(cars: QuickAddCar[]): QuickAddCar[] {
  const counts = new Map<string, number>();
  for (const car of cars) counts.set(car.label, (counts.get(car.label) ?? 0) + 1);
  return cars.map((car) => {
    if ((counts.get(car.label) ?? 0) < 2) return car;
    const engine = String(car.payload.engine_code ?? "").trim();
    return engine ? { ...car, label: `${car.label} ${engine}` } : car;
  });
}

function formForVariant(input: QuickAddInput, fill: BookCarFill, variant: BookSpecVariant): {
  form: Partial<FormState>;
  market: BookCarFill["market"];
} {
  // The form's own variant pick (BU-ENG-20) already carries that row's market evidence ("型式 NCP160V, 1NZ-FE").
  if (fill.choices.some((choice) => choice.id === variant.id)) {
    const picked = bookCarFill(input, variant.id);
    return { form: picked.form, market: picked.market };
  }
  // A single printed row whose page also lists other codes has no choice of its own: use the row itself.
  return { form: { ...fill.form, ...variantFields(variant) }, market: fill.market };
}

const FACT_WORDS: Record<QuickAddFact, string> = {
  make: "the make",
  model: "the model",
  chassis: "the model code (型式)",
  engine: "the engine",
  build_start: "the build start",
};

/** "The book does not print the engine, so Roam can't add this car by itself." */
export function missingFactSentence(
  missing: QuickAddFact[],
  opts: { readSpecs: boolean } = { readSpecs: true },
): string {
  const words = missing.map((fact) => FACT_WORDS[fact]);
  if (!words.length) return "";
  const list =
    words.length === 1 ? words[0] : `${words.slice(0, -1).join(", ")} or ${words[words.length - 1]}`;
  // No 型式 page was read at all (a scan, a book with no specification chapter): say that, not "does not print" —
  // what was never read is not the same as what the book never printed.
  const start = opts.readSpecs
    ? `The book does not print ${list}`
    : `Roam could not read ${list} from the book`;
  return `${start}, so Roam can't add this car by itself.`;
}

/**
 * The Add vehicle form opened from a book (BU-ENG-28): the facts Create cannot do without. Live 30 Nov, a Noah book's
 * form was saved with no model code, a build start of 2026 (the form's "this year" default) and so no model family — a
 * car the book could never be put on.
 *
 * BU-ENG-35: a model code (型式) and a full engine code are **not** among them. The manual is law — a book that prints
 * no 型式 table and only the engine family KF still proves its car, and the catalogue never blocks the car because the
 * book does not print a fact the catalogue wants. The car's family is named after the book's make and model; the model
 * code and the full engine code stay empty until a book or the owner gives them. "" when the form can be created.
 *
 * BU-ENG-41: the build start is not one of them either. The Crown FCEV book prints no first edition (its last pages
 * have no text layer), so the field says "Not printed in this book" and Create goes ahead without a year — never a
 * guessed date, and never a car the owner cannot create.
 */
export function bookFormMissing(form: Partial<FormState>): string {
  const missing: QuickAddFact[] = [];
  if (!makeOf(form)) missing.push("make");
  if (!String(form.model ?? "").trim()) missing.push("model");
  if (!missing.length) return "";
  const words = missing.map((fact) => FACT_WORDS[fact]);
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
  return `Fill in ${list} before Create, so the book can be put on this car.`;
}

/**
 * The car(s) one click adds, or the reason it cannot. The book's own page, never a guess: a page with several
 * variant rows gives one car per row (NCP160V and NCP165V are never merged).
 *
 * BU-ENG-36: a page that prints several model codes and several engines is no longer refused for "pairing". When all
 * the printed engines share one family, that family is the engine each printed code gets (the 2021-12 Pixis Van:
 * S700M / S710M, `KF-VE` / `KF-VET` → S700M KF and S710M KF). A book that truly pairs nothing (more than one engine
 * family) is still made into the cars it prints — every printed code with every printed family — never into a car the
 * owner did not ask for and never into one empty code-less car.
 */
export function quickAddPlan(rawInput: QuickAddInput): QuickAddPlan {
  // The book's whole-book powertrain proof goes on every printed row first (Claude's check, 1 Dec), then BU-ENG-48's
  // last resort: a book written for both kinds of car whose pages leave no single engine out takes each row's powertrain
  // from the catalogue's own car with the same engine code.
  const input: QuickAddInput = {
    ...rawInput,
    specs: specsWithCataloguePowertrain(
      specsWithBookPowertrain(rawInput.specs, rawInput.result),
      rawInput.result,
      rawInput.catalog,
    ),
  };
  const fill = bookCarFill(input);
  const specs = input.specs;
  const variants = specs?.variants ?? [];

  const planned: Array<{ id: string; form: Partial<FormState>; market: BookCarFill["market"] }> = [];
  if (variants.length) {
    for (const variant of variants) {
      const { form, market } = formForVariant(input, fill, variant);
      planned.push({ id: variant.id, form, market });
    }
  } else if (specs && specs.model_codes.length === 1) {
    // One code, several engines the rows never paired: every printed engine is a car of that one code.
    const engines = specs.engine_codes.length ? specs.engine_codes : [""];
    for (const engine of engines) {
      planned.push({
        id: `c:${specs.model_codes[0]}:${engine}`,
        form: { ...fill.form, chassis_code: specs.model_codes[0], ...(engine ? { engine_code: engine } : {}) },
        market: fill.market,
      });
    }
  } else if (specs && specs.model_codes.length > 1) {
    // A page whose cells never became rows: every printed model code with every printed engine code — what the book
    // prints, all of it (BU-ENG-37). An engine is never condensed into its family here (`KF-VE` and `KF-VET` are two
    // engines, and a value the book tags `KF-VET` has no `KF` car to tick).
    const engines = specs.engine_codes.length ? specs.engine_codes : [""];
    for (const code of specs.model_codes) {
      const words = specs.code_words[code] ?? "";
      const body = bodyOf(words);
      const drive = driveOf(words);
      for (const engine of engines) {
        planned.push({
          id: `c:${code}:${engine}`,
          form: {
            ...fill.form,
            chassis_code: code,
            ...(engine ? { engine_code: engine } : {}),
            ...(body ? { body_type: body } : {}),
            ...(drive ? { drivetrain: drive } : {}),
          },
          // The market proof names the code it was read for: each car gets its own printed code (BU-ENG-36).
          market: fill.market
            ? { ...fill.market, market_evidence: fill.market.market_evidence.replace(specs.model_codes[0], code) }
            : null,
        });
      }
    }
  } else if (specs && specs.engine_codes.length > 0) {
    // No model codes and no variant rows, but the page prints engines: one car per printed engine (BU-ENG-35's rule).
    for (const engine of specs.engine_codes) {
      planned.push({ id: `e:${engine}`, form: { ...fill.form, engine_code: engine }, market: fill.market });
    }
  } else {
    planned.push({ id: "book", form: fill.form, market: fill.market });
  }

  /** The book prints no model code at all: a car without one is still the book's own car (BU-ENG-35). */
  const bookHasModelCodes = Boolean(specs && specs.model_codes.length > 0);
  const facts = new Set<QuickAddFact>();
  const cars: QuickAddCar[] = [];
  for (const { id, form, market } of planned) {
    const make = makeOf(form);
    const model = String(form.model ?? "").trim();
    const chassis = String(form.chassis_code ?? "").trim();
    const engine = String(form.engine_code ?? "").trim();
    const startYear = String(form.production_start_year ?? "").trim();
    if (!make) facts.add("make");
    if (!model) facts.add("model");
    // A model code is required only when the book prints one (or when no specifications page was read at all). A book
    // that prints none proves its car without it: the catalogue never blocks the book (BU-ENG-35/36).
    if (!chassis && (bookHasModelCodes || !specs)) facts.add("chassis");
    if (!engine) facts.add("engine");
    if (!startYear) facts.add("build_start");
    if (!make || !model || (!chassis && (bookHasModelCodes || !specs)) || !engine || !startYear) continue;
    cars.push({
      id,
      label: labelOf(form),
      form,
      payload: toCreatePayload({ ...emptyForm(), ...form }, market ?? {}),
    });
  }

  const ok = facts.size === 0 && cars.length > 0;
  const missing = [...facts];
  const named = disambiguated(cars);
  const label = named[0]?.label || labelOf(planned[0]?.form ?? fill.form) || rowCarOf(input.book);
  // BU-ENG-48 / BU-ENG-61: every 型式 code the book's table prints that no catalogue car of the book's make carries.
  // The car is the make + the printed code + the engine (BU-ENG-60), never the model name: a book that calls the
  // plug-in RAV4 "RAV4 PHV" and one that calls it "RAV4" read the same car, so neither sees the other's code missing.
  const make = makeOf(fill.form);
  const model = String(fill.form.model ?? "").trim();
  const printedCodes = [...new Set((specs?.model_codes ?? []).map((code) => norm(code)).filter(Boolean))];
  const printedEngines = new Set((specs?.engine_codes ?? []).map((code) => norm(code)).filter(Boolean));
  const missingCodes = printedCodes.filter(
    (code) =>
      !input.catalog.some(
        (car) =>
          norm(car.make) === norm(make) &&
          norm(car.chassis_code) === code &&
          (norm(car.engine_code) === "" || printedEngines.size === 0 || printedEngines.has(norm(car.engine_code))),
      ),
  );
  const missingCars = named.filter((car) => missingCodes.includes(norm(car.payload.chassis_code)));
  return {
    ok,
    cars: ok ? named : [],
    addable: named,
    missingCars,
    missing,
    sentence: ok ? "" : missingFactSentence(missing, { readSpecs: Boolean(specs) }),
    label,
    fill,
    // The form opens on the book's first printed car; the owner can pick another (BU-ENG-36). A book that cannot be
    // added by itself still offers its one draft so the form starts on the book's own facts.
    draft: cars.length ? cars[0].form : planned.length === 1 ? planned[0].form : null,
    missingCodes,
    carName: [make, model].filter(Boolean).join(" "),
  };
}

/** The drive a printed row's own words name (`2WD 車（後輪駆動）` → FR). */
function driveOf(words: string): string | null {
  if (/\b4WD\b|AWD|四輪駆動|4輪駆動/i.test(words)) return "4WD";
  if (/後輪駆動/i.test(words)) return "FR";
  if (/前輪駆動/i.test(words)) return "FF";
  return null;
}

/** The body a printed row's own words name (`バン` → Van). */
function bodyOf(words: string): string | null {
  if (/バン(?!パー)|\bvan\b/i.test(words)) return "Van";
  if (/トラック|\btruck\b/i.test(words)) return "Truck";
  return null;
}

function rowCarOf(book: RowBook): string {
  return [book.make, book.model].filter(Boolean).join(" ");
}

/**
 * "Toyota Succeed NHP160V is not in your catalogue yet." — and, when one click cannot do it, the fact the book does
 * not print. Never "upload it again": a second read of the same cover cannot print what it never printed.
 *
 * BU-ENG-48: every 型式 code the book's table prints is named ("Toyota Raize A201A, A202A and A210A are not in your
 * catalogue yet."), because the owner needs all of them, not the first one the plan happens to order first.
 */
export function notInCatalogueReason(row: BatchRow, plan?: QuickAddPlan | null): string {
  const car = plan?.label || rowCar(row) || row.fileName;
  const codes = [
    ...new Set(
      (plan?.missingCodes ?? []).map((code) => String(code ?? "").trim()).filter(Boolean),
    ),
  ];
  if (codes.length > 1) {
    const name = plan?.carName || rowCar(row) || car;
    const base = `${name} ${listWords(codes)} are not in your catalogue yet.`;
    return plan && !plan.ok && plan.sentence ? `${base} ${plan.sentence}` : base;
  }
  const base = `${car} is not in your catalogue yet.`;
  if (plan && !plan.ok && plan.sentence) return `${base} ${plan.sentence}`;
  return base;
}

/**
 * The row's line: a /Not in catalogue/ row says its car is missing, in the true words (BU-ENG-24); every other row
 * shows the server's own answer unchanged.
 *
 * BU-ENG-34: the upload never refuses a book because the catalogue lacks or disagrees with it, so there is no "upload
 * it again" sentence to rewrite any more. The book is saved with what it prints, and the cars the catalogue is
 * missing are offered by the book's own missing-vehicle flow.
 */
export function rowReasonText(row: BatchRow, plan?: QuickAddPlan | null): string {
  if (row.status === "not_in_catalogue") return notInCatalogueReason(row, plan);
  return row.reason;
}

/** A build point as one sortable number: `2021-12` → 2021*12+12. Null when the year is unknown. */
function buildMonth(year: unknown, month: unknown): number | null {
  const y = Number(year);
  if (!Number.isFinite(y) || y <= 0) return null;
  const m = Number(month);
  return y * 12 + (Number.isFinite(m) && m >= 1 && m <= 12 ? m : 1);
}

/** The month before a car's start (`2021-12` → 2021-11): where the older generation ends (BU-ENG-36). */
function monthBefore(year: unknown, month: unknown): { year: number; month: number } | null {
  const y = Number(year);
  if (!Number.isFinite(y) || y <= 0) return null;
  const m = Number(month);
  const start = Number.isFinite(m) && m >= 1 && m <= 12 ? m : 1;
  return start === 1 ? { year: y - 1, month: 12 } : { year: y, month: start - 1 };
}

/**
 * BU-ENG-36: when the book adds a car by a printed model code, the catalogue's older code-less car of the same make
 * and model is the previous generation. The new car's start proves where that generation ended, so the old car gets
 * the month before it — never a guessed date, and only once per car.
 */
async function closeSuperseded(
  records: VehicleCatalogRecord[],
  payload: VehicleCatalogCreatePayload,
  close: PlacementDeps["closeCar"],
  closed: Set<string>,
): Promise<void> {
  if (!close) return;
  if (!norm(payload.chassis_code)) return;
  const newest = buildMonth(payload.production_start_year, payload.production_start_month);
  const end = monthBefore(payload.production_start_year, payload.production_start_month);
  if (newest == null || end == null) return;
  for (const record of records) {
    if (norm(record.make) !== norm(payload.make) || norm(record.model) !== norm(payload.model)) continue;
    if (norm(record.chassis_code)) continue;
    if (record.production_end_year != null) continue;
    if (closed.has(String(record.id))) continue;
    const older = buildMonth(record.production_start_year, record.production_start_month);
    if (older == null || newest <= older) continue;
    // Best effort: a car that was added must not be reported as failed because closing the old one hit a hiccup.
    await close(String(record.id), end.year, end.month).catch(() => undefined);
    closed.add(String(record.id));
  }
}

/**
 * The same car the catalogue would refuse as a duplicate: make, model and printed model code, plus the engine when
 * both sides know one. A catalogue car with no engine code counts as the same car (an older row), so a second click
 * never adds an empty twin.
 *
 * BU-ENG-33: the build start is not identity. A later edition of the same book prints a later first edition, so a
 * different start year never makes a second row — the car the catalogue already has is the one recorded first, and an
 * existing car's start is never moved later.
 *
 * BU-ENG-36: a car with **no model code** is only the same car as a book that also prints no model code, and only when
 * the book's build start falls inside that car's run. A book that prints model codes (`bookModelCodes` non-empty) never
 * matches a code-less car: it gets its own cars by its codes. This is what stopped the 17 Pixis Van books collapsing
 * onto the one 2011 car.
 */
export function sameCatalogueCar(
  record: VehicleCatalogRecord,
  want: CarIdentity,
  bookModelCodes: readonly string[] = [],
): boolean {
  if (norm(record.make) !== norm(want.make)) return false;
  if (norm(record.model) !== norm(want.model)) return false;
  const chassis = norm(want.chassis_code);
  if (chassis) {
    if (norm(record.chassis_code) !== chassis) return false;
  } else {
    // The book prints no model code: it can only be the catalogue's own code-less car, and never a coded one.
    if (bookModelCodes.length) return false;
    if (norm(record.chassis_code)) return false;
  }
  const engine = norm(want.engine_code);
  if (engine && norm(record.engine_code) && norm(record.engine_code) !== engine) return false;
  // BU-ENG-35: a book with no 型式 table proves two cars with one engine code — `KF型（ターボ車以外）` and
  // `KF型（ターボ車）` — and the turbo word is the only fact that tells them apart. So for a car with no model code
  // the turbo word is identity; a car the book gives a 型式 code is told apart by its code, exactly as before.
  if (!chassis && isTurbo(want.engine_type) !== isTurbo(record.engine_type)) return false;
  // A code-less car is the book's car only while the book's build start falls inside that car's run (BU-ENG-36): the
  // 2011–2021 car does not take a book whose car was first built after its run ended.
  if (!chassis) {
    const start = buildMonth(want.production_start_year, want.production_start_month);
    if (start != null) {
      const recordStart = buildMonth(record.production_start_year, record.production_start_month);
      const recordEnd = buildMonth(record.production_end_year, record.production_end_month);
      if (recordStart != null && start < recordStart) return false;
      if (recordEnd != null && start > recordEnd) return false;
    }
  }
  return true;
}

/** A record's build start as a sortable number: a null or unknown start sorts after every known year. */
function buildStartYear(record: VehicleCatalogRecord): number {
  const year = Number(record.production_start_year);
  return Number.isFinite(year) && year > 0 ? year : Number.POSITIVE_INFINITY;
}

/** Of several matching rows, the car with the earliest known build start, ties by id — the same pick every time. */
function earliestCar(records: VehicleCatalogRecord[]): VehicleCatalogRecord | undefined {
  let best: VehicleCatalogRecord | undefined;
  for (const record of records) {
    if (!best) {
      best = record;
      continue;
    }
    const year = buildStartYear(record);
    const bestYear = buildStartYear(best);
    if (year < bestYear || (year === bestYear && String(record.id) < String(best.id))) best = record;
  }
  return best;
}

/**
 * Two names of the same model line: one is the other plus a variant word. Toyota prints the plug-in RAV4 as `RAV4`
 * and `RAV4 PHV`; a different nameplate (`Probox` / `Succeed`) shares no word and stays its own car (BU-ENG-32's
 * badge twin is its own catalogue row, never the other's).
 */
function sameModelLine(a: string | null | undefined, b: string | null | undefined): boolean {
  const words = (value: string | null | undefined) =>
    norm(value).replace(/[^A-Z0-9]+/g, " ").trim();
  const left = words(a);
  const right = words(b);
  if (!left || !right) return false;
  if (left === right) return true;
  return left.startsWith(`${right} `) || right.startsWith(`${left} `);
}

/**
 * BU-ENG-60: the same car under another model name. A book that prints a 型式 code and an engine names the
 * catalogue's car with that make + code + engine **whatever variant name either side uses** — Toyota prints the
 * plug-in RAV4 as `RAV4 PHV` (2020 PHV book) and as `RAV4` (2022 book), and one click on the second book must not make
 * a second car. The names must be the same model line (one is the other plus a variant word): a different nameplate
 * with the same code and engine (the Probox NHP160V beside the Succeed NHP160V) keeps its own car, as it always has.
 * Both sides must print the engine: a car with no engine code cannot be proved the same one, and a book with no
 * engine code proves nothing about it (never a guess).
 */
export function sameCatalogueCarByCode(record: VehicleCatalogRecord, want: CarIdentity): boolean {
  if (norm(record.make) !== norm(want.make)) return false;
  const chassis = norm(want.chassis_code);
  if (!chassis) return false;
  if (norm(record.chassis_code) !== chassis) return false;
  const engine = norm(want.engine_code);
  if (!engine || !norm(record.engine_code)) return false;
  if (norm(record.engine_code) !== engine) return false;
  return sameModelLine(record.model, want.model);
}

/**
 * The car the catalogue already has for `want`: a car of the book's own name (BU-ENG-33/32), or — BU-ENG-60 — the car
 * with the same make + 型式 code + engine under the same model line's other variant name (the plug-in RAV4's two book
 * names). Of several, the one with the EARLIEST known build start, never the newest edition (BU-ENG-33: the live pair
 * is the same car from the 2020 book and its 2025-edition twin, and the catalogue's car is the 2020 one).
 */
export function existingCatalogueCar(
  records: VehicleCatalogRecord[],
  want: CarIdentity,
  bookModelCodes: readonly string[] = [],
): VehicleCatalogRecord | undefined {
  return earliestCar(
    records.filter(
      (record) => sameCatalogueCar(record, want, bookModelCodes) || sameCatalogueCarByCode(record, want),
    ),
  );
}

/** The platform-catalog create route's second-Create answer (BU-ENG-23): success, not an error. */
export function isAlreadyInCatalogue(error: unknown): boolean {
  const e = error as { code?: unknown; status?: unknown; message?: unknown } | null;
  if (!e) return false;
  if (String(e.code ?? "").toUpperCase() === "ALREADY_IN_CATALOGUE") return true;
  return Number(e.status) === 409 && /already in your catalogue/i.test(String(e.message ?? ""));
}

/** What the add needs from the app: the catalogue, a car's family, and the row's own place step. */
export type PlacementDeps = {
  /** The same catalogue, fetched again after a 409: the car the server says already exists. */
  catalogueFresh: () => Promise<VehicleCatalogRecord[]>;
  carScope: (vehicleCatalogId: string) => Promise<{ model: { platform_id: string; name: string } | null } | null>;
  /** Put the book on the car's family (the same `placeFamily` step the form's Create does). */
  place: (row: BatchRow, family: FamilyRow) => void;
  /**
   * BU-ENG-36: end the older generation's code-less car where the new generation's first car starts. The later
   * generation's first book proves both dates; the catalogue never guesses one.
   */
  closeCar?: (id: string, endYear: number, endMonth: number) => Promise<void>;
};

export type QuickAddDeps = PlacementDeps & {
  createCar: (payload: VehicleCatalogCreatePayload) => Promise<VehicleCatalogRecord>;
  /** The full catalogue rows, so a car that is already there is skipped instead of created again. */
  catalogue: () => Promise<VehicleCatalogRecord[]>;
  toast: { success: (message: string) => void; error: (message: string) => void };
  /** The catalogue changed: the page reloads its car list. */
  changed?: () => void;
};

export type QuickAddOutcome = {
  plan: QuickAddPlan;
  created: VehicleCatalogRecord[];
  skipped: VehicleCatalogRecord[];
  placed: FamilyRow | null;
  /** The toast's words; "" when the plan had nothing to add. */
  message: string;
};

function listWords(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

async function placeOn(
  row: BatchRow,
  record: VehicleCatalogRecord,
  deps: PlacementDeps,
): Promise<FamilyRow | null> {
  const scope = await deps.carScope(record.id).catch(() => null);
  const model = scope?.model ?? null;
  if (!model) return null;
  const family: FamilyRow = {
    platform_id: model.platform_id,
    name: model.name,
    label: null,
    make: String(record.make ?? ""),
    model: String(record.model ?? ""),
    years: [],
  };
  deps.place(row, family);
  return family;
}

/**
 * A second Create of a car the catalogue already has (`409 ALREADY_IN_CATALOGUE`): find that car and put the book on
 * it. Used by both create paths, so the owner never sees an error for a car that is already there.
 */
export async function placeBookOnExistingCar(
  row: BatchRow,
  want: CarIdentity,
  deps: PlacementDeps,
  bookModelCodes: readonly string[] = [],
): Promise<FamilyRow | null> {
  const fresh = await deps.catalogueFresh().catch(() => [] as VehicleCatalogRecord[]);
  const hit = existingCatalogueCar(fresh, want, bookModelCodes);
  if (!hit) return null;
  return placeOn(row, hit, deps);
}

/** What the Add vehicle form's Create needs: the catalogue, the new car's family, and the row's own place step. */
export type BookFormDeps = PlacementDeps & {
  createCar: (payload: VehicleCatalogCreatePayload) => Promise<VehicleCatalogRecord>;
  /** The full catalogue rows, so a car that is already there is found instead of created again (BU-ENG-33). */
  catalogue: () => Promise<VehicleCatalogRecord[]>;
  toast: { success: (message: string) => void; error: (message: string) => void };
  /** The catalogue changed: the page reloads its car list. */
  changed?: () => void;
};

export type BookFormOutcome = {
  /** The guard's sentence when Create must not go ahead (BU-ENG-28); "" when it may. */
  blocked: string;
  /** The car Create made, or null when it was blocked or the car was already there. */
  created: VehicleCatalogRecord | null;
  /** The catalogue's car when the book's car is already there (BU-ENG-33): the book goes on it, no second row. */
  existing: VehicleCatalogRecord | null;
  /** The family the book was put on; null when the new car has no family yet. */
  placed: FamilyRow | null;
  /** The toast's words; "" when the guard blocked Create. */
  message: string;
};

/**
 * Create on the Add vehicle form opened from a book (BU-ENG-28/33/35), the form's own path next to the one click.
 *
 * The guard stops only for the facts the catalogue's own car needs to exist at all — make, model, build start
 * (BU-ENG-35: never the model code or the full engine code the book may not print). The car the catalogue already has
 * is found first and the book is put on it (BU-ENG-33); otherwise the car is created and the book goes on the family
 * the server gives it — named after the book's make and model when the book prints no model code (BU-ENG-35). A 409 is
 * success: the car is found and the book placed on it.
 */
export async function createCarFromBookForm(
  row: BatchRow,
  form: Partial<FormState>,
  market: CatalogCreateExtras | null | undefined,
  deps: BookFormDeps,
  opts: { bookModelCodes?: readonly string[] } = {},
): Promise<BookFormOutcome> {
  const blocked = bookFormMissing(form);
  if (blocked) return { blocked, created: null, existing: null, placed: null, message: "" };
  const bookModelCodes = opts.bookModelCodes ?? [];
  // BU-ENG-36: a book that prints model codes must never create (or find) the catalogue's code-less car. The form
  // opens on the book's first printed car; when the owner has cleared its code, ask for the pick instead of silently
  // making a car the book does not describe.
  if (bookModelCodes.length && !String(form.chassis_code ?? "").trim()) {
    return {
      blocked: "Choose one of the book's model codes (型式) before Create, so the book is put on the right car.",
      created: null,
      existing: null,
      placed: null,
      message: "",
    };
  }
  // BU-ENG-41: the form's own "this year" default is never a build start. A form that carries none (a book that prints
  // no first edition) saves the car without one; the dialog sets the field to "" the same way.
  const payload = toCreatePayload({ ...emptyForm(), production_start_year: "", ...form }, market ?? {});
  const name = [payload.make, payload.model, payload.chassis_code].filter(Boolean).join(" ") || "The car";

  const known = await deps.catalogue().catch(() => [] as VehicleCatalogRecord[]);
  const already = existingCatalogueCar(known, payload, bookModelCodes);
  if (already) {
    const placed = await placeOn(row, already, deps);
    const message = `${[payload.make, payload.model].filter(Boolean).join(" ") || "The car"} is already in your catalogue.`;
    deps.changed?.();
    deps.toast.success(message);
    return { blocked: "", created: null, existing: already, placed, message };
  }

  let created: VehicleCatalogRecord;
  try {
    created = await deps.createCar(payload);
  } catch (error) {
    if (!isAlreadyInCatalogue(error)) throw error;
    // BU-ENG-24: a car the catalogue already has answers 409. That is success: find it, put the book on it.
    const hit = await existingCatalogueCar(await deps.catalogueFresh().catch(() => []), payload, bookModelCodes);
    const placed = hit ? await placeOn(row, hit, deps) : null;
    const message = `${[payload.make, payload.model].filter(Boolean).join(" ") || "The car"} is in your catalogue now.`;
    deps.changed?.();
    deps.toast.success(message);
    return { blocked: "", created: null, existing: hit ?? null, placed, message };
  }

  // BU-ENG-36: the book that added this car stamps it as "added from a manual" once it is uploaded.
  if (created?.id) row.addedCarIds = [...new Set([...(row.addedCarIds ?? []), String(created.id)])];
  // BU-ENG-36: a printed model code proves a new generation; the older code-less car ends the month before it.
  await closeSuperseded(known, payload, deps.closeCar, new Set());
  const placed = created?.id ? await placeOn(row, created, deps) : null;
  deps.changed?.();
  // A car with no model family yet cannot carry the book: say so in the same breath, so the owner is never stuck
  // pressing Create again.
  const message = placed
    ? `${name} is in your catalogue now.`
    : `${name} was added, but it has no model family yet, so the book could not be put on it.`;
  if (placed) deps.toast.success(message);
  else deps.toast.error(message);
  return { blocked: "", created, existing: null, placed, message };
}

/**
 * One click: create every car the book proves that the catalogue does not have, skip the ones it has, then place the
 * book on a new car's family. A 409 counts as success — the car is found and the book placed on it, with no error.
 */
export async function addCarsForRow(
  row: BatchRow,
  input: QuickAddInput,
  deps: QuickAddDeps,
): Promise<QuickAddOutcome> {
  return await addPlannedCars(row, input, deps, (plan) => (plan.ok ? plan.cars : []));
}

/**
 * BU-ENG-61: one click on a Ready row's "Add the missing cars (AXAH52)" — adds exactly the printed cars whose 型式
 * code the catalogue lacks, and nothing else. Same rules as the Not-in-catalogue click (BU-ENG-24/31/36/41): each car
 * is the book's own printed row (code, engine, fuel, drive, body, build start), never a guess, and the book is put on
 * the first new car's family.
 */
export async function addMissingCarsForRow(
  row: BatchRow,
  input: QuickAddInput,
  deps: QuickAddDeps,
): Promise<QuickAddOutcome> {
  return await addPlannedCars(row, input, deps, (plan) => plan.missingCars);
}

/**
 * The Add vehicle form a book opens. With a missing 型式 code (the Ready row's "Add the missing cars" button), the form
 * is that code's own car: its printed row when the book gives one, otherwise the code alone with the engine left for
 * the owner. Never the book's first car — that one is already in the catalogue, so Create only said "already in your
 * catalogue" and nothing was added (BU-ENG-67, Mark X GRX135).
 */
export function missingCodeForm(plan: QuickAddPlan, bookForm: Partial<FormState>, code?: string): FormState {
  const base: FormState = { ...emptyForm(), production_start_year: "", ...bookForm };
  const want = norm(code);
  if (!want) return { ...base, ...(plan.draft ?? {}) };
  const own = plan.addable.find((car) => norm(car.payload.chassis_code) === want);
  if (own) return { ...base, ...own.form };
  const isOtherCar = norm(bookForm.chassis_code) !== want;
  return {
    ...base,
    chassis_code: want,
    ...(isOtherCar ? { engine_code: "", engine_displacement_l: "", engine_displacement_cc: "", drivetrain: "" } : {}),
  } as FormState;
}

/** The button's words: "Add the missing cars (AXAH52)", or both: "Add the missing cars (AXAH52, ACA36W)". */
export function missingCarsLabel(codes: readonly string[]): string {
  const seen = new Set<string>();
  const named = codes
    .map((code) => String(code ?? "").trim())
    .filter(Boolean)
    .filter((code) => {
      const key = code.toUpperCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  return `Add the missing cars (${named.join(", ")})`;
}

/** The shared click: the planned cars the picker names, created unless the catalogue has them, then the book placed. */
async function addPlannedCars(
  row: BatchRow,
  input: QuickAddInput,
  deps: QuickAddDeps,
  pick: (plan: QuickAddPlan) => QuickAddCar[],
): Promise<QuickAddOutcome> {
  const plan = quickAddPlan(input);
  const wanted = pick(plan);
  if (!wanted.length) return { plan, created: [], skipped: [], placed: null, message: "" };

  const known = await deps.catalogue().catch(() => [] as VehicleCatalogRecord[]);
  const created: VehicleCatalogRecord[] = [];
  const skipped: VehicleCatalogRecord[] = [];
  const bookModelCodes = input.specs?.model_codes ?? [];
  const closed = new Set<string>();
  /** A car the server said exists, but that the lists we asked for did not name. */
  let unreachable = 0;

  for (const car of wanted) {
    const already = existingCatalogueCar(known, car.payload, bookModelCodes);
    if (already) {
      skipped.push(already);
      continue;
    }
    try {
      created.push(await deps.createCar(car.payload));
      // BU-ENG-36: the new generation's first car ends the older code-less car the month before it starts.
      await closeSuperseded(known, car.payload, deps.closeCar, closed);
    } catch (error) {
      if (!isAlreadyInCatalogue(error)) throw error;
      const fresh = await deps.catalogueFresh().catch(() => [] as VehicleCatalogRecord[]);
      const hit =
        existingCatalogueCar(fresh, car.payload, bookModelCodes) ??
        existingCatalogueCar(fresh, {
          make: car.payload.make,
          model: car.payload.model,
          chassis_code: car.payload.chassis_code,
          engine_type: car.payload.engine_type,
          production_start_year: car.payload.production_start_year,
          production_start_month: car.payload.production_start_month,
        }, bookModelCodes);
      if (hit) skipped.push(hit);
      else unreachable += 1;
    }
  }
  // BU-ENG-36: the book stamps the cars it created once it is uploaded ("added from a manual").
  if (created.length) row.addedCarIds = [...new Set([...(row.addedCarIds ?? []), ...created.map((record) => String(record.id))])];

  let placed: FamilyRow | null = null;
  for (const record of [...created, ...skipped]) {
    placed = await placeOn(row, record, deps);
    if (placed) break;
  }
  // The book printed each new car's engine (the guard required it), so that is the row's engine answer too: it
  // re-checks and goes Ready instead of asking a question the book already answered.
  settleBookEngines(
    row,
    wanted.map((car) => String(car.payload.engine_code ?? "")),
  );

  deps.changed?.();
  const names = wanted.map((car) => car.label);
  const freshOnes = created.length > 0 || unreachable > 0;
  // A car with no model family yet cannot carry the book: say so in the same breath, and point at the picker, so the
  // owner is never stuck pressing the button again.
  const famililess = placed ? "" : " Roam could not find its model family yet — pick the car on the row to put the book on it.";
  const message = `${listWords(names)} ${names.length === 1 ? "is" : "are"} ${
    freshOnes ? "in your catalogue now" : "already in your catalogue"
  }.${famililess}`;
  // Never an error: a car that is already there (the 409) is the result the owner wanted.
  deps.toast.success(message);
  return { plan, created, skipped, placed, message };
}

export type CatalogueAdder = {
  /** True while this row's click is still working. */
  busy: (key: string) => boolean;
  /** One click per row: a second press while the first is working returns the same work, never a second car. */
  add: (key: string, row: BatchRow, input: QuickAddInput) => Promise<QuickAddOutcome>;
  /** BU-ENG-61: one click on a Ready row's missing 型式 codes; same one-press guard, its own key. */
  addMissing: (key: string, row: BatchRow, input: QuickAddInput) => Promise<QuickAddOutcome>;
};

export function createCatalogueAdder(deps: QuickAddDeps): CatalogueAdder {
  const running = new Map<string, Promise<QuickAddOutcome>>();
  const once = (key: string, work: () => Promise<QuickAddOutcome>) => {
    const underway = running.get(key);
    if (underway) return underway;
    const run = work();
    running.set(key, run);
    const clear = () => running.delete(key);
    run.then(clear, clear);
    return run;
  };
  return {
    busy: (key) => running.has(key),
    add: (key, row, input) => once(key, () => addCarsForRow(row, input, deps)),
    addMissing: (key, row, input) => once(key, () => addMissingCarsForRow(row, input, deps)),
  };
}
