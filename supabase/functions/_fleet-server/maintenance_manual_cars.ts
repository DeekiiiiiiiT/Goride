/**
 * Step 5a — the cars and markets a maker's book proves (docs/manuals-self-running-audit.md §5, items 1, 3 and 4).
 *
 * The owner's rule: THE MAKER'S BOOK IS THE ONLY SOURCE OF TRUTH. So Roam never asks "which market is this car?" or
 * "which engine type?" when the book prints the answer, and it never creates a car the book does not print:
 *
 *   - market (item 1): a car with NO market takes the book's market only when the book prints the car's own 型式 code
 *     (its chassis_code) AND the car's engine code is one the book prints. The write goes through
 *     public.mm_car_market_set (owner's answer never overwritten, evidence, audit row, car queued). A saved book is
 *     proved by public.mm_prove_car_markets — the SQL copy of this same rule, kept in step with `marketProofs` here;
 *     the identify step (no book row yet) uses this copy.
 *   - engine type (item 3): an EMPTY engine_type is filled only from a 型式 row that prints the engine code AND its fuel
 *     (ガソリン / ディーゼル / LPG / hybrid). A code alone never fills it. The write goes through
 *     public.mm_car_engine_type_set.
 *   - missing builds (item 4): a build the book's 型式 rows print and the catalogue lacks (another engine, 4WD, or a
 *     code of its own — another load class / body) is added from the book through buildMissingVehicle, stamped
 *     added_from_manual_id, and then matched the usual way (matchCarToBooks), so the book's values are placed on it.
 *
 * Everything here is fail-closed: no proof, no write. The decisions are pure functions (`marketProofs`,
 * `engineTypeProofs`, `planMissingBuilds`) so they can be tested without a database; the runners only read and call the
 * one writers.
 */
import { carsForBooks, hiddenForNoManual } from "./cars_for_books.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { matchCarToBooks } from "./maintenance_manual_car_match.ts";
import { buildMissingVehicle, gapPageEngineCc, type CatalogCar } from "./maintenance_manual_missing.ts";
import type { ParsedTypeCode } from "./maintenance_manual_specs_prompt.ts";
import { invalidateCatalogExistenceCache, stampCatalogProvenance } from "./vehicle_catalog_enterprise.ts";

/** The seven markets (docs/catalogue-market-design.md §1). */
export const MARKETS = ["JP", "EU", "US", "GCC", "AU", "GEN", "JM"] as const;

/** A car a book may prove something about: only the columns the proof reads. */
export type ProofCar = {
  id: string;
  make: string | null;
  model: string | null;
  chassis_code: string | null;
  engine_code: string | null;
  engine_type: string | null;
  market: string | null;
  market_source: string | null;
  drivetrain: string | null;
};

/** The book facts the proof reads (the row, or the identify answer before a row exists). */
export type BookFacts = {
  id?: string | null;
  make: string | null;
  model: string | null;
  market: string | null;
  title: string;
  /** The 型式 codes the cover printed. */
  model_codes?: string[] | null;
  /** The engines the book is for. */
  engine_codes?: string[] | null;
  /** The 型式 rows the book's own pages printed (item 2). */
  type_codes?: ParsedTypeCode[] | null;
  powertrain?: string | null;
  year_from?: number | null;
  year_to?: number | null;
  month_from?: number | null;
  month_to?: number | null;
  /** 8 Dec: page → engine cc the book prints (which engine each specifications page is for). */
  page_engine_cc?: Record<string, number> | null;
};

/** One car the book proves a market for. */
export type MarketProof = { car_id: string; market: string; evidence: string };
/** One car whose empty engine_type the book fills. */
export type EngineTypeProof = { car_id: string; engine_type: string; evidence: string };
/** A build the book prints that the catalogue lacks. */
export type MissingBuild = {
  /** What is missing: an engine code, a drive word, or a printed 型式 code of its own. */
  key: string;
  kind: "engine" | "drivetrain" | "code";
  /** The printed 型式 code of the row that names it (evidence, and a new car's own code). */
  code: string;
  /** The printed engine and drive of that row, when it printed them. */
  engine: string | null;
  drive: string | null;
  /** The PDF page the row was printed on. */
  page: number;
};

/** Letters and digits only, lower-cased: "1NZ-FE" and "1nzfe" are one engine code. */
export function compactCode(value: unknown): string {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** A 型式 code as the catalogue writes it: upper-case, no spaces ("NCP58G"). */
export function printedFormCode(value: unknown): string {
  return String(value ?? "").normalize("NFKC").toUpperCase().replace(/\s+/g, "");
}

function flat(value: unknown): string {
  return String(value ?? "").normalize("NFKC").trim().toLowerCase();
}

function driveWord(value: unknown): string {
  const word = String(value ?? "").toUpperCase().trim();
  return /^(2WD|4WD|AWD|FWD|RWD|FF|FR|MR|RR)$/.test(word) ? word : "";
}

/** The type rows a book holds, whatever shape the JSONB came back in. */
export function typeCodesOf(book: BookFacts): ParsedTypeCode[] {
  return normaliseTypeCodes(book.type_codes);
}

/** The same normalisation for a raw JSONB column (the book row, or the identify answer). */
export function normaliseTypeCodes(raw: unknown): ParsedTypeCode[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((row) => row && typeof row === "object")
    .map((row) => {
      const t = row as Record<string, unknown>;
      const page = Number(t.page);
      // Step D (D-5): the engine size the same row printed, in cc.
      const cc = Number(t.engine_cc ?? t.engineCc ?? t.engine_displacement_cc ?? 0);
      return {
        code: printedFormCode(t.code),
        engine: t.engine == null ? null : printedFormCode(t.engine),
        engineCc: Number.isFinite(cc) && cc >= 500 && cc <= 8000 ? Math.round(cc) : null,
        drive: t.drive == null ? null : String(t.drive).toUpperCase(),
        gearbox: t.gearbox == null ? null : String(t.gearbox).toLowerCase(),
        fuel: t.fuel == null ? null : String(t.fuel).trim() || null,
        page: Number.isInteger(page) && page >= 1 ? page : 0,
      } satisfies ParsedTypeCode;
    })
    .filter((row) => row.code !== "");
}

/**
 * Every 型式 code and engine code the book prints: its cover's list and its own 型式 rows. Codes are compared the way
 * the catalogue writes them (upper-case, no spaces); engines with letters and digits only.
 */
export function printedCodes(book: BookFacts): { codes: string[]; engines: string[] } {
  const codes = new Set<string>();
  const engines = new Set<string>();
  for (const code of book.model_codes ?? []) {
    const printed = printedFormCode(code);
    if (printed) codes.add(printed);
  }
  for (const engine of book.engine_codes ?? []) {
    const printed = compactCode(engine);
    if (printed) engines.add(printed);
  }
  for (const row of typeCodesOf(book)) {
    if (row.code) codes.add(row.code);
    if (row.engine) engines.add(compactCode(row.engine));
  }
  return { codes: [...codes], engines: [...engines] };
}

/** The page a printed code came from: the book's own 型式 row for it, else null (the cover). */
function pageOfCode(book: BookFacts, code: string): number | null {
  const pages = typeCodesOf(book)
    .filter((row) => row.code === code && row.page > 0)
    .map((row) => row.page);
  return pages.length ? Math.min(...pages) : null;
}

/** The proof stamp a person reads: the printed code and engine, the book, and the page. */
export function marketEvidence(book: BookFacts, car: ProofCar, page: number | null): string {
  const where = page == null ? "the cover" : `PDF p. ${page}`;
  return `型式 ${printedFormCode(car.chassis_code)}, ${printedFormCode(car.engine_code)} — printed in "${
    String(book.title ?? "").slice(0, 160)
  }" (${where})`;
}

/**
 * Item 1: the cars this book proves a market for.
 *
 * The car must have no market (an owner's answer is never overwritten), be the book's make, print a chassis_code the
 * book prints, and carry an engine code the book prints. Both halves are required: a code alone or an engine alone
 * proves nothing. Keep in step with public.mm_prove_car_markets.
 */
export function marketProofs(book: BookFacts, cars: ProofCar[]): MarketProof[] {
  const market = String(book.market ?? "").trim().toUpperCase();
  if (!(MARKETS as readonly string[]).includes(market)) return [];
  const make = flat(book.make);
  if (!make) return [];
  const printed = printedCodes(book);
  if (!printed.codes.length || !printed.engines.length) return [];

  const out: MarketProof[] = [];
  for (const car of cars) {
    if (String(car.market ?? "").trim() !== "") continue;
    if (flat(car.market_source) === "owner") continue;
    if (flat(car.make) !== make) continue;
    const code = printedFormCode(car.chassis_code);
    if (!code || !printed.codes.includes(code)) continue;
    const engine = compactCode(car.engine_code);
    if (!engine || !printed.engines.includes(engine)) continue;
    out.push({ car_id: car.id, market, evidence: marketEvidence(book, car, pageOfCode(book, code)) });
  }
  return out;
}

/**
 * The catalogue's own word for a fuel a book prints (item 3). Null when the printed word is none Roam knows: the
 * engine_type is then left empty rather than guessed. The catalogue's engine_type is a free label ("Petrol", "Diesel",
 * "Hybrid", "Turbo"), so the words used here are its own.
 */
export function fuelToEngineType(printed: unknown): string | null {
  const word = String(printed ?? "").normalize("NFKC").trim().toLowerCase();
  if (!word) return null;
  if (/plug-?in|\bphev\b|プラグイン/.test(word)) return "Plug-in Hybrid";
  if (/ハイブリッド|hybrid|\bhev\b|\bmhev\b/.test(word)) return "Hybrid";
  if (/ディーゼル|diesel|軽油/.test(word)) return "Diesel";
  if (/\blpg\b|液化石油/.test(word)) return "LPG";
  if (/\bcng\b|天然ガス|compressed natural/.test(word)) return "CNG";
  if (/電気|electric|\bbev\b|ev\b/.test(word)) return "Electric";
  if (/燃料電池|fuel ?cell/.test(word)) return "Fuel Cell";
  if (/ガソリン|gasoline|petrol|unleaded|レギュラー|ハイオク/.test(word)) return "Petrol";
  return null;
}

/**
 * The engine_type a printed row proves. ガソリン beside a hybrid engine is what it burns, so a book proved hybrid (or, in
 * a book for both, Toyota's FXE / FXS engines) says Hybrid. Keep in step with private.mm_book_row_fuel.
 */
export function rowEngineType(row: { fuel: string | null; engine: string | null }, powertrain: string | null | undefined): string | null {
  const word = fuelToEngineType(row.fuel);
  if (word !== "Petrol" && word !== "Diesel") return word;
  if (powertrain === "phev") return "Plug-in Hybrid";
  if (powertrain === "hev") return "Hybrid";
  if (!powertrain && word === "Petrol" && /[0-9][A-Z]{1,2}-?FX[A-Z]$/i.test(row.engine ?? "")) return "Hybrid";
  return word;
}

/**
 * Item 3: the cars whose empty engine_type a printed row proves.
 *
 * The row must print BOTH the engine code and its fuel — "a code alone is never enough". A car whose engine has two
 * rows that print two different fuels is left empty (Roam does not pick one). A car whose label already has a word is
 * never touched.
 */
export function engineTypeProofs(book: BookFacts, cars: ProofCar[]): EngineTypeProof[] {
  const make = flat(book.make);
  if (!make) return [];
  const rows = typeCodesOf(book).filter((row) => row.engine && row.fuel);
  if (!rows.length) return [];

  const out: EngineTypeProof[] = [];
  for (const car of cars) {
    if (String(car.engine_type ?? "").trim() !== "") continue;
    if (flat(car.make) !== make) continue;
    const engine = compactCode(car.engine_code);
    if (!engine) continue;
    const matching = rows.filter((row) => compactCode(row.engine) === engine);
    if (!matching.length) continue;
    const labels = [...new Set(matching.map((row) => rowEngineType(row, book.powertrain)).filter((x): x is string => x != null))];
    if (labels.length !== 1) continue;
    // Prefer the row that printed the car's own code; otherwise the engine's own row in this book.
    const own = matching.find((row) => row.code === printedFormCode(car.chassis_code)) ?? matching[0];
    const where = own.page > 0 ? `PDF p. ${own.page}` : "a specifications page";
    out.push({
      car_id: car.id,
      engine_type: labels[0],
      evidence: `型式 ${own.code}${own.engine ? `, ${own.engine}` : ""}（${own.fuel}） — printed in "${
        String(book.title ?? "").slice(0, 160)
      }" (${where})`,
    });
  }
  return out;
}

/** A car's drive the way a printed row names it ("4WD"). */
function carDrive(car: ProofCar): string {
  return driveWord(car.drivetrain);
}

/**
 * Item 4: the builds the book's 型式 rows print that the catalogue lacks.
 *
 * Only a row the page printed (a code, and the page it was read on) is ever a build; a row the catalogue already has
 * (the code, and the engine / drive it printed) is not. The gap is named the way buildMissingVehicle builds it:
 *   - an engine no car of the book's model has yet  -> "engine";
 *   - a drive the code is not sold with              -> "drivetrain";
 *   - a code of its own (another load class / body)  -> "code".
 * `cars` are the book's own model's cars: a badge twin's car is never a reason to build one for this book.
 */
export function planMissingBuilds(book: BookFacts, cars: ProofCar[]): MissingBuild[] {
  const make = flat(book.make);
  if (!make) return [];
  // Claude review (4 Dec): a new car is created with nobody watching, so one AI reading of one page is not enough. The
  // row's engine must also be an engine the book's identify read printed (`engine_codes`, read separately from the
  // cover/contents) — two independent readings, the same idea as the second read for values. A row with no engine, or
  // an engine identify never saw, adds no car.
  const identifyEngines = new Set((book.engine_codes ?? []).map(compactCode).filter(Boolean));
  const rows = typeCodesOf(book).filter(
    (row) => row.code && row.page > 0 && row.engine && identifyEngines.has(compactCode(row.engine)),
  );
  if (!rows.length) return [];
  const ofMake = cars.filter((car) => flat(car.make) === make);
  const enginesOfModel = new Set(ofMake.map((car) => compactCode(car.engine_code)).filter(Boolean));

  const out: MissingBuild[] = [];
  const seen = new Set<string>();
  const push = (row: ParsedTypeCode, kind: MissingBuild["kind"], key: string) => {
    if (!key) return;
    const id = `${kind}\u0000${key}`;
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ key, kind, code: row.code, engine: row.engine, drive: driveWord(row.drive) || null, page: row.page });
  };

  for (const row of rows) {
    const engine = row.engine ? compactCode(row.engine) : "";
    const drive = driveWord(row.drive);
    const withCode = ofMake.filter((car) => printedFormCode(car.chassis_code) === row.code);
    const matches = withCode.filter(
      (car) => (!engine || compactCode(car.engine_code) === engine) && (!drive || carDrive(car) === drive),
    );
    // The catalogue already has this printed build: nothing to add.
    if (matches.length) continue;

    if (!withCode.length) {
      // No car of the book's model carries this printed code at all.
      if (engine && !enginesOfModel.has(engine)) push(row, "engine", printedFormCode(row.engine));
      else push(row, "code", row.code);
      continue;
    }
    // The code is known, but not with what the row printed.
    if (engine && !enginesOfModel.has(engine)) {
      push(row, "engine", printedFormCode(row.engine));
    } else if (drive && !ofMake.some((car) => carDrive(car) === drive)) {
      // A drive no car of the book's model has at all: the 4WD build the book prints is missing. A drive another car
      // of the model already has (under another code) is that car's figure, placed by the rule, never a new car.
      push(row, "drivetrain", drive);
    }
    // Otherwise the build exists in the model under another code: the rule places the book's figure on that car.
  }
  return out;
}

// ---------------------------------------------------------------------------
// Reading the catalogue (explicit columns, page by page: no `select *`, no silent cap)
// ---------------------------------------------------------------------------

/** Every column the proof and buildMissingVehicle read. */
export const PROOF_CAR_COLUMNS =
  "id, platform_id, make, model, chassis_code, engine_code, engine_type, engine_displacement_l, engine_displacement_cc, engine_configuration, drivetrain, body_type, doors, fuel_type, fuel_category, transmission, vehicle_class, generation, generation_code, seating_capacity, fuel, powertrain, powertrain_status, status, status_reason, catalog_trim, production_start_year, production_start_month, production_end_year, production_end_month, market, market_source, merged_into_id";

const PAGE = 500;

/** Every active catalogue car of the book's make and model, page by page. */
export async function loadModelCars(
  supabase: SupabaseClient,
  book: BookFacts,
): Promise<Array<CatalogCar & ProofCar>> {
  const make = String(book.make ?? "").trim();
  const model = String(book.model ?? "").trim();
  if (!make || !model) return [];
  const same = (a: unknown, b: unknown) => flat(a) === flat(b);
  const out: Array<CatalogCar & ProofCar> = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await carsForBooks(supabase, PROOF_CAR_COLUMNS)
      .ilike("make", make)
      .ilike("model", model)
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const rows = (data ?? []) as Array<Record<string, unknown>>;
    for (const row of rows) {
      if (!same(row.make, make) || !same(row.model, model)) continue;
      // A car hidden for want of a manual is still this book's car (carsForBooks).
      if (!hiddenForNoManual(row) && String(row.status ?? "active") !== "active") continue;
      if (row.merged_into_id != null) continue;
      out.push(row as unknown as CatalogCar & ProofCar);
    }
    if (rows.length < PAGE) break;
  }
  return out;
}

function asBookFacts(row: Record<string, unknown>): BookFacts {
  return {
    id: row.id == null ? null : String(row.id),
    make: row.make == null ? null : String(row.make),
    model: row.model == null ? null : String(row.model),
    market: row.market == null ? null : String(row.market),
    title: String(row.title ?? ""),
    model_codes: Array.isArray(row.model_codes) ? (row.model_codes as unknown[]).map(String) : null,
    engine_codes: Array.isArray(row.engine_codes) ? (row.engine_codes as unknown[]).map(String) : null,
    type_codes: normaliseTypeCodes(row.type_codes),
    powertrain: row.powertrain == null ? null : String(row.powertrain),
    year_from: row.year_from == null ? null : Number(row.year_from),
    year_to: row.year_to == null ? null : Number(row.year_to),
    month_from: row.month_from == null ? null : Number(row.month_from),
    month_to: row.month_to == null ? null : Number(row.month_to),
    page_engine_cc: row.page_engine_cc && typeof row.page_engine_cc === "object" && !Array.isArray(row.page_engine_cc)
      ? (row.page_engine_cc as Record<string, number>)
      : null,
  };
}

// ---------------------------------------------------------------------------
// The runners: what the edge function calls
// ---------------------------------------------------------------------------

export type CarsPassResult = {
  /** Cars that took the book's market (item 1). */
  markets: number;
  /** Cars whose empty engine_type was filled (item 3). */
  engineTypes: number;
  /** Cars added from the book's 型式 rows (item 4). */
  carsAdded: number;
  failures: string[];
};

function plain(err: unknown): string {
  if (err && typeof err === "object" && "message" in err) return String((err as { message: unknown }).message);
  return String(err);
}

/** One build the catalogue must get: the row that names it, read into buildMissingVehicle's arguments. */
function buildCarRow(
  book: BookFacts,
  build: MissingBuild,
  cars: Array<CatalogCar & ProofCar>,
): { row: Record<string, unknown>; platform_id: string | null } | null {
  // A car the book's edition line cannot date is never built: never a guessed year.
  if (book.year_from == null) return null;
  const inRun = carsInRun(book, cars);
  const built = buildMissingVehicle({
    missing: { key: build.key, kind: build.kind, spec_ids: [], pages: build.page ? [build.page] : [] },
    make: String(book.make ?? ""),
    model: String(book.model ?? ""),
    run: {
      year_from: Number(book.year_from),
      month_from: book.month_from ?? null,
      year_to: book.year_to ?? null,
      month_to: book.month_to ?? null,
    },
    inRun,
    allOfModel: cars,
    familyCars: cars,
    engineCars: [],
    drivetrainFamily: null,
    bookEngineCodes: book.engine_codes ?? null,
    pageEngineCc: gapPageEngineCc(book.page_engine_cc, build.page ? [build.page] : []),
    bookPowertrain: book.powertrain ?? null,
  });
  if (!built.platform_id) return null;
  // The row the book printed is the car's own code, engine and drive, whatever the template carried.
  const row: Record<string, unknown> = { ...built.row };
  row.chassis_code = build.code;
  if (build.engine) row.engine_code = build.engine;
  if (build.drive) row.drivetrain = build.drive;
  return { row, platform_id: built.platform_id };
}

/** The cars of the book's model that were built inside the book's dates (the template for a new one). */
export function carsInRun(book: BookFacts, cars: Array<CatalogCar & ProofCar>): Array<CatalogCar & ProofCar> {
  const from = book.year_from ?? null;
  const to = book.year_to ?? null;
  if (from == null && to == null) return cars;
  const at = (year: number, month: number | null | undefined, end: boolean) =>
    year * 12 + ((month != null && month >= 1 && month <= 12 ? month : end ? 12 : 1) - 1);
  const docStart = from == null ? -Infinity : at(from, book.month_from ?? null, false);
  const docEnd = to == null ? Infinity : at(to, book.month_to ?? null, true);
  const kept = cars.filter((car) => {
    if (car.production_start_year == null) return true;
    const start = at(Number(car.production_start_year), car.production_start_month == null ? null : Number(car.production_start_month), false);
    const end = car.production_end_year == null
      ? Infinity
      : at(Number(car.production_end_year), car.production_end_month == null ? null : Number(car.production_end_month), true);
    return start <= docEnd && end >= docStart;
  });
  return kept.length ? kept : cars;
}

/**
 * The whole Step 5a pass for ONE saved book: its market proofs, its engine types, and the builds it prints that the
 * catalogue lacks. Runs inside the decide step, so it happens right after the last page is read. Idempotent: a second
 * run proves nothing new. Never throws for one car's failure: the rest of the pass and then the decide step carry on.
 */
export async function proveCarsFromBook(
  supabase: SupabaseClient,
  manualId: string,
  actor: string | null = null,
  opts: { maxCars?: number; now?: () => Date } = {},
): Promise<CarsPassResult> {
  const result: CarsPassResult = { markets: 0, engineTypes: 0, carsAdded: 0, failures: [] };
  const { data, error } = await supabase
    .from("maintenance_manual")
    .select("id, make, model, market, title, model_codes, engine_codes, type_codes, powertrain, page_engine_cc, year_from, year_to, month_from, month_to, status, doc_type")
    .eq("id", manualId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return result;
  const row = data as Record<string, unknown>;
  const status = String(row.status ?? "");
  if (status === "rejected" || status === "stopped") return result;
  if (String(row.doc_type ?? "") === "navigation") return result;

  const book = asBookFacts(row);
  if (!book.make || !book.model || !book.market) return result;
  // A car is added only with the book's own market and its own edition dates: never a guessed one.
  const market = String(book.market).trim().toUpperCase();
  if (!(MARKETS as readonly string[]).includes(market)) return result;

  // Item 1: the one SQL rule for a saved book (its cover's codes and the 型式 rows its pages printed).
  try {
    const proved = await supabase.rpc("mm_prove_car_markets", { p_manual_id: manualId, p_actor: actor });
    if (proved.error) throw proved.error;
    result.markets = Number(proved.data ?? 0);
  } catch (err) {
    result.failures.push(`markets: ${plain(err)}`);
  }

  const cars = await loadModelCars(supabase, book);
  if (!cars.length) return result;

  // Item 3: an empty engine_type, only from a row that printed the engine AND its fuel.
  for (const proof of engineTypeProofs(book, cars)) {
    try {
      const { data: set, error: setError } = await supabase.rpc("mm_car_engine_type_set", {
        p_car_id: proof.car_id,
        p_engine_type: proof.engine_type,
        p_evidence: proof.evidence,
        p_manual_id: manualId,
        p_actor: actor,
      });
      if (setError) throw setError;
      if (set === true) result.engineTypes += 1;
    } catch (err) {
      result.failures.push(`engine_type: ${plain(err)}`);
    }
  }

  // Item 4: a build the book prints and the catalogue lacks. Never a car the book does not print.
  // Live 4 Dec (Dyna 2014): 3 a pass left 16 of 22 printed builds missing, and an old book is not decided again by
  // itself. A 型式 table is short, so every build the book prints is added in one pass (40 at most).
  const maxCars = Math.max(0, Math.min(opts.maxCars ?? 40, 40));
  const now = opts.now ?? (() => new Date());
  for (const build of planMissingBuilds(book, cars).slice(0, maxCars)) {
    const planned = buildCarRow(book, build, cars);
    if (!planned) continue;
    const carRow: Record<string, unknown> = {
      ...planned.row,
      platform_id: planned.platform_id,
      added_from_manual_id: manualId,
      market: String(book.market).toUpperCase(),
      market_source: "manual",
      market_evidence: `Added from ${String(book.title ?? "the manual").slice(0, 200)}${
        build.page ? ` (PDF p. ${build.page})` : ""
      }`,
      market_set_by: actor,
      market_set_at: now().toISOString(),
      updated_at: now().toISOString(),
    };
    stampCatalogProvenance(carRow, { userId: actor, source: "manual", isCreate: true });
    try {
      const { data: inserted, error: insertError } = await supabase
        .from("vehicle_catalog")
        .insert(carRow)
        .select("id")
        .single();
      if (insertError) throw insertError;
      const carId = String((inserted as { id: string }).id);
      invalidateCatalogExistenceCache(carId);
      // The catalogue's own links (a new 型式 gets its family), then the usual car-matches-its-books walk.
      const { error: linkError } = await supabase.rpc("apply_vehicle_catalog_links", { p_vehicle_id: carId });
      if (linkError) throw linkError;
      await matchCarToBooks(supabase, carId);
      result.carsAdded += 1;
      // The row printed the fuel: an empty engine_type on the new car is filled from the same proof (item 3).
      const printedFuel = typeCodesOf(book).find((t) => t.code === build.code)?.fuel;
      const type = rowEngineType({ fuel: printedFuel ?? null, engine: build.engine }, book.powertrain);
      if (type) {
        const { error: typeError } = await supabase.rpc("mm_car_engine_type_set", {
          p_car_id: carId,
          p_engine_type: type,
          p_evidence: `型式 ${build.code}${build.engine ? `, ${build.engine}` : ""}（${printedFuel}） — printed in "${
            String(book.title ?? "").slice(0, 160)
          }"${build.page ? ` (PDF p. ${build.page})` : ""}`,
          p_manual_id: manualId,
          p_actor: actor,
        });
        if (typeError) result.failures.push(`engine_type (new car): ${plain(typeError)}`);
      }
    } catch (err) {
      result.failures.push(`car ${build.code}: ${plain(err)}`);
    }
  }

  return result;
}
