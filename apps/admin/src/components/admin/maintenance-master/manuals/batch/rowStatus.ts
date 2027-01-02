/**
 * One row of a bulk manual upload, and the six statuses the plan draws (R4, R5).
 *
 * A row holds only what is known (finding 15): the file name, its size and — once the PDF is open — its page count,
 * until an identify answer (or an on-file answer) fills the book. Nothing is guessed from the file name.
 *
 * A file refused by a rule is a row that stays `/Could not read/` with no `Try again` (finding 14): the same file
 * fails the same way. Only a failure while reading has `canRetry`.
 */
import {
  MARKETS,
  builtRunLabel,
  docKindLabel,
  firstEditionRun,
  manualName,
  manualYear,
  marketLabel,
  pickBookEngine,
  type CarChoices,
  type DocType,
  type IdentifyResult,
  type Market,
  type OnFileManual,
  type ScopePreviewAnswer,
} from "../manualsApi";
import { engineChoiceLabel, engineWords, EVERY_ENGINE_LABEL } from "./engineWords";
import { catalogueCarRun, readBookSpecs, type BookSpecs, type CarRun } from "./bookCar";
import {
  NOT_A_MANUAL_REASONS,
  notAManualKindOf,
  type BookFacts,
  type BookFactsNotAManual,
} from "../bookFacts";
import {
  carVersionsQuestion,
  defaultVersionTicks,
  tickable,
  versionBuiltRun,
  type CarVersionsAnswer,
} from "./carVersions";
import type { VehicleCatalogRecord } from "../../../../../types/vehicleCatalog";

export { EVERY_ENGINE_LABEL, engineWords };

export type BatchFile = { name: string; size: number; type?: string };
export type Preset = { platformId: string; name: string };

/** Which answer fixes a refused send: the car (the owner places it) or another try (network, timeouts). */
export type RefusalKind = "car" | "other";

/**
 * Which answer fixes a refusal, read from the server's own reason (BU-ENG-17). One place, so the screen never
 * guesses: a refusal about the model family is fixed by placing the car, everything else by trying again.
 *
 * Since BU-ENG-34 the upload never refuses a book because the catalogue lacks or disagrees with it — the book is
 * saved with what it prints and its missing cars are flagged — so no catalogue sentence is read as a car answer
 * here. `Place the car` now belongs only to a family that is genuinely not there.
 */
export function classifyRefusal(message: string): RefusalKind {
  const text = String(message ?? "");
  if (/model famil(?:y|ies) (?:was|were) not found/i.test(text)) return "car";
  return "other";
}

export type RowStatus =
  | "waiting"
  | "reading"
  | "ready"
  | "needs_you"
  | "already"
  /** A byte-identical copy of a file already in this drop (BU-ENG-47): its own status, never "already in library". */
  | "copy"
  | "navigation"
  /** A file that is not a car maker's manual at all (owner, 4 Dec): its own kind, never read, never sent. */
  | "not_a_manual"
  | "not_in_catalogue"
  | "wrong_car"
  | "could_not_read"
  | "uploading"
  | "uploaded"
  | "not_sent";

export type FamilyRow = {
  platform_id: string;
  name: string;
  label: string | null;
  make: string;
  model: string;
  /** The family's catalogue years, when the answer carries them (a close family does). */
  years?: Array<{ from: number | null; to: number | null }>;
};

/**
 * A family the owner placed a book on when Roam could not (BU-ENG-06): a close family the read offered, or the
 * family of a car the owner picked. Same shape as an identify family, so the upload uses it exactly like a match.
 */
export type PlacedFamily = {
  platform_id: string;
  name: string;
  label: string | null;
  make: string;
  model: string;
  years: Array<{ from: number | null; to: number | null }>;
};

export type EngineOption = {
  code: string;
  type: string | null;
  cars: number;
  litres?: number | null;
  fuel?: string | null;
};

/** The book a row is drawn from: a read answer, or the library's own row (never read). */
export type RowBook = {
  source: "read" | "library";
  make: string | null;
  model: string | null;
  title: string;
  doc_type: string | null;
  market: string | null;
  country: string | null;
  year_from: number | null;
  year_to: number | null;
  month_from: number | null;
  month_to: number | null;
  /** The added date an /Already in library/ row shows. */
  uploaded_at: string | null;
  /** The model year, for "Toyota Corolla 2019 is not in your catalogue yet." */
  car_year: number | null;
  page_count: number | null;
  /** The PDF pages the book's read said to read. */
  pages: number[];
  pages_to_read: number;
  families: FamilyRow[];
  /** The families nearest the book's name and codes when nothing matched: the row's picks (BU-ENG-06). */
  close_families: FamilyRow[];
  /** The read answer's engine list, widened with the book's own sizes and fuels (BU-ENG-48's engine chip). */
  engines: EngineOption[];
  /** The book's own engine words, quoted when the engine has to be asked. */
  engine_text: string | null;
  engine_codes: string[];
  match_problem: "not_in_catalogue" | "several_generations" | null;
  /**
   * BU-ENG-51: the run of the catalogue car the book's first printed 型式 code names, when the catalogue has that car.
   * The row's "Built …" line shows the car's start, not this copy's edition (the 2022+ Raize books' five 初版 lines are
   * five part numbers, and their car A201A was built from 2021-11, which B1206's own first edition prints).
   */
  car_run?: CarRun | null;
  /** A booklet that names two cars: the versions it may be for. Null for every other book. */
  car_choices?: CarChoices | null;
};

export type RowProgress = { step?: "opening" | "finding" | "reading"; page?: number; of?: number } | null;

export type BatchRow = {
  id: string;
  file: BatchFile;
  fileName: string;
  sizeBytes: number;
  pageCount: number | null;
  sha256: string | null;
  status: RowStatus;
  /** One plain line: what the owner must answer, or why the row cannot be used. */
  reason: string;
  /** True only when trying again can help (a read failure). A rule refusal is false. */
  canRetry: boolean;
  /** Why the last send was refused, when it was: the car (place it) or another try (BU-ENG-17). */
  refusal: RefusalKind | null;
  book: RowBook | null;
  /** R9-2: what the book says, read once by `identifyPdf` from every page. The upload sends it to be saved. */
  facts?: BookFacts;
  /** The owner's or the reader's word for why a file is not a car manual, kept when the row is worked out again. */
  notManual?: BookFactsNotAManual | null;
  /**
   * The reader could not tell what kind of document this is. The row asks the owner (Needs you) instead of assuming a
   * maintenance note; the owner's own answer (`docType`) clears it.
   */
  docTypeUnknown?: boolean;
  /**
   * R9-3: "Cars this book can fill", answered before the book is sent. Information only, except the two answers the
   * upload obeys — the families it must not send (a) and the engine Roam can prove (b) — and the Needs-you line (c).
   */
  scopePreview?: ScopePreviewAnswer | null;
  preset: Preset | null;
  /** The family the owner placed a book on when Roam could not (BU-ENG-06). Null: Roam's own match stands. */
  placedFamily: PlacedFamily | null;
  /** The owner's answers, when they differ from the book. */
  market: Market | null;
  docType: DocType | null;
  pages: number[] | null;
  /** The owner's engine answer: [code], [] = every engine, null = not answered. */
  engineChoice: string[] | null;
  /** A two-name booklet: the ticked versions, and whether the owner confirmed them and the server checked them. */
  carVersions?: CarVersionsAnswer | null;
  /** The owner chose the model by hand: its versions. Roam's own answer stays in `book`, and comes back with one press. */
  pickedCars?: CarChoices | null;
  /** What the row had before the car was chosen by hand, put back with Roam's own answer. */
  beforePick?: { engineChoice: string[] | null; placedFamily: BatchRow["placedFamily"]; scopePreview: BatchRow["scopePreview"]; market: string | null } | null;
  /** The catalogue cars this book added (BU-ENG-36): the upload stamps them as added from this book. */
  addedCarIds?: string[];
  /** The row this one is a byte-identical copy of, while that row is still in the list (BU-ENG-47). */
  copyOfId?: string | null;
  progress: RowProgress;
  /**
   * BU-ENG-66: this file matches a row the library already made that never finished its upload (no page job). The row
   * is being added again and says so, so the owner knows why the same file is being read a second time.
   */
  restart?: boolean;
};

let rowSeq = 0;

function nextRowId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  rowSeq += 1;
  return `row-${Date.now()}-${rowSeq}`;
}

/** A new row: a known file name and size, nothing else yet. */
export function newRow(
  file: BatchFile,
  opts: { preset?: Preset | null; refusal?: string | null } = {},
): BatchRow {
  const refusal = opts.refusal ?? null;
  return {
    id: nextRowId(),
    file,
    fileName: file.name,
    sizeBytes: file.size,
    pageCount: null,
    sha256: null,
    status: refusal ? "could_not_read" : "waiting",
    reason: refusal ?? "",
    canRetry: false,
    refusal: null,
    book: null,
    notManual: null,
    docTypeUnknown: false,
    preset: opts.preset ?? null,
    placedFamily: null,
    market: null,
    docType: null,
    pages: null,
    engineChoice: null,
    addedCarIds: [],
    copyOfId: null,
    progress: null,
    restart: false,
  };
}

/**
 * The read answer: what it is, the car, the country, the built run, the pages and the engines.
 *
 * BU-ENG-36: the pages the browser already read are passed too, because a book can print its engine only on its own
 * service-data page (`KF型（ターボ車以外）`, `KF型（ターボ車）`) — the reader may not name it, but the book printed it, so
 * it is the book's engine answer and the upload saves it.
 */
export function applyIdentify(
  row: BatchRow,
  result: IdentifyResult,
  specifications?: Array<{ pdf_page: number; text: string }>,
  catalog: VehicleCatalogRecord[] = [],
  facts?: BookFacts | null,
): void {
  const specs = specifications?.length ? readBookSpecs(specifications, facts ?? null) : null;
  // R9-2: the book's own record, kept on the row so the upload sends exactly what the read found.
  row.facts = facts ?? undefined;
  row.notManual = null;
  // The reader itself can name the file as not a manual (a brochure that prints a specifications page): it keeps its own
  // kind, exactly like a file the browser's readers refused, and is never read for values or sent.
  if (result.doc_type === "not_a_manual") {
    const kind = notAManualKindOf(result.fields?.doc_type?.reason);
    applyNotAManual(row, result.page_count ?? null, { kind, reason: NOT_A_MANUAL_REASONS[kind] });
    return;
  }
  // An answer that could not tell the kind is a question for the owner, never a guessed maintenance note.
  row.docTypeUnknown = result.doc_type == null;
  const engineCodes = [
    ...new Set(
      [...(result.engine_codes ?? []).map((code) => String(code ?? "")), ...(specs?.engine_codes ?? [])]
        .map((code) => code.trim().toUpperCase())
        .filter(Boolean),
    ),
  ];
  const withCodes: IdentifyResult = engineCodes.length ? { ...result, engine_codes: engineCodes } : result;
  const pages = (result.pages ?? []).map((page) => page.pdf_page);
  // The run the answer carries. When the server sent none — a book whose car is not in the catalogue has no catalogue
  // version to read the run from — the book's own first edition is the proof (BU-ENG-29: "Built May 2026 – now",
  // read from the back cover's edition line), never a guess and never this year.
  const edition = firstEditionRun(result.first_edition_date);
  const yearFrom = result.year_from ?? edition?.year ?? null;
  const monthFrom = result.month_from ?? (edition && yearFrom === edition.year ? edition.month : null);
  row.pageCount = result.page_count;
  row.book = {
    source: "read",
    make: result.make,
    model: result.model,
    // The same name the one-file dialog gives the book ("Toyota Roomy 2019 owner's manual"), not the cover's raw words.
    title: manualName(result),
    doc_type: result.doc_type ?? null,
    // Only one of the seven markets counts; anything else is a question for the owner ("Choose the country").
    market: MARKETS.some((m) => m.value === String(result.market ?? "").toUpperCase()) ? String(result.market).toUpperCase() : null,
    country: result.country ?? null,
    year_from: yearFrom,
    year_to: result.year_to,
    month_from: monthFrom,
    month_to: result.month_to ?? null,
    uploaded_at: null,
    car_year: manualYear(result),
    page_count: result.page_count,
    pages,
    pages_to_read: pages.length,
    families: result.families ?? [],
    close_families: result.close_families ?? [],
    // BU-ENG-48: the book's own 型式 rows name an engine's shape (1.2 L, turbo, hybrid) even when the catalogue has no
    // car with that code, so the engine chip can say "1.2 hybrid" with the code in small print instead of a bare code.
    engines: enginesWithBookFacts(result.engines ?? [], specs),
    engine_text: result.engine ?? null,
    engine_codes: withCodes.engine_codes ?? [],
    match_problem: result.match_problem ?? null,
    // BU-ENG-51: the row's "Built …" line is the catalogue car's run, never this copy's edition.
    car_run: catalogueCarRun(specs, result.make, catalog),
    car_choices: result.car_choices ?? null,
  };
  row.carVersions = null;
  row.pickedCars = null;
  // A fresh read replaces any family the owner had picked for an earlier read, and the cars preview read for it (R9-3).
  row.placedFamily = null;
  row.scopePreview = null;
  row.refusal = null;
  // The engine the book settles itself (a printed code, a printed size, or the only engine) is not a question.
  const picked = pickBookEngine(withCodes);
  row.engineChoice = picked ? [...picked] : null;
  if (row.book.car_choices) startCarVersions(row);
  refreshRow(row);
}

/** The versions the owner is asked about: the model chosen by hand, else the cars the booklet names. */
export function rowChoices(row: BatchRow): CarChoices | null {
  return row.pickedCars ?? row.book?.car_choices ?? null;
}

/** The owner chose the model by hand: its versions are ticked next, and nothing Roam read about the car counts. */
export function pickCars(row: BatchRow, choices: CarChoices): void {
  if (!row.pickedCars) {
    row.beforePick = { engineChoice: row.engineChoice, placedFamily: row.placedFamily, scopePreview: row.scopePreview, market: effectiveMarket(row) };
  }
  row.pickedCars = choices;
  row.placedFamily = null;
  // A book refused for its car, or sent and refused, can be sent again once its cars are confirmed.
  if (row.status === "not_sent") row.status = "needs_you";
  startCarVersions(row);
  refreshRow(row);
}

/** Back to what Roam read: its own car, and its own question when it had one. */
export function unpickCars(row: BatchRow): void {
  if (!row.pickedCars) return;
  row.pickedCars = null;
  row.carVersions = null;
  dropVersionsCheck(row);
  const before = row.beforePick;
  row.beforePick = null;
  row.placedFamily = before?.placedFamily ?? null;
  if (row.book?.car_choices && !row.placedFamily) startCarVersions(row);
  else {
    row.engineChoice = before?.engineChoice ?? null;
    // The check was for that country; for another one it is asked again when the row is kept.
    row.scopePreview = before?.market === effectiveMarket(row) ? before.scopePreview : null;
  }
  if (row.refusal === "car") row.status = "not_sent";
  refreshRow(row);
}

/** The versions question from the start: the default ticks for the row's country, nothing confirmed. */
function startCarVersions(row: BatchRow): void {
  const choices = rowChoices(row);
  if (!choices) return;
  row.carVersions = { ticks: defaultVersionTicks(choices, effectiveMarket(row)), step: "ask", error: "" };
  dropVersionsCheck(row);
}

/** What the last check answered is about other versions now: the engines and the dates come from the ticked ones. */
function dropVersionsCheck(row: BatchRow): void {
  row.scopePreview = null;
  row.engineChoice = null;
}

/** True for a booklet that names two cars or none: the owner confirms its versions, and no engine or family is asked. */
export function asksCarVersions(row: BatchRow): boolean {
  const choices = rowChoices(row);
  if (!choices || !row.carVersions || row.placedFamily) return false;
  // A booklet that names no car, or a model chosen by hand, is never a car to add to the catalogue.
  if (choices.basis === "owners_manuals" || choices.basis === "picked") return true;
  // No family found: still these cars' question (a car in the catalogue is never offered to be added again), unless the
  // booklet prints a model code or engine that none of them has.
  return Boolean(row.book?.families.length) || choices.cars.some((car) => car.state !== "not_named");
}

type VersionFamily = FamilyRow & { years: NonNullable<FamilyRow["years"]> };

/**
 * The families of the ticked versions, for a booklet whose printed code fits no family's label: the match found none,
 * but its versions can still be ticked. The server works out the families it saves from the versions again.
 */
export function versionFamilies(row: BatchRow): VersionFamily[] {
  const out = new Map<string, VersionFamily>();
  for (const id of confirmedCarIds(row) ?? []) {
    const car = rowChoices(row)?.cars.find((one) => one.id === id);
    if (!car?.platform_id) continue;
    const family = out.get(car.platform_id) ??
      { platform_id: car.platform_id, name: car.model, label: null, make: car.make, model: car.model, years: [] };
    family.years.push({ from: car.year_from, to: car.year_to });
    out.set(car.platform_id, family);
  }
  return [...out.values()];
}

/** Tick or untick one version. A changed answer has to be confirmed again. */
export function toggleCarVersion(row: BatchRow, id: string): void {
  const answer = row.carVersions;
  const car = rowChoices(row)?.cars.find((one) => one.id === id);
  if (!answer || !car?.can_tick) return;
  setTicks(row, answer.ticks.includes(id) ? answer.ticks.filter((one) => one !== id) : [...answer.ticks, id]);
}

/** Tick every version of the row's country that can be ticked, or none. Only for a model chosen by hand. */
export function tickAllVersions(row: BatchRow, on: boolean): void {
  const choices = rowChoices(row);
  if (!choices || !row.carVersions) return;
  setTicks(row, on ? tickable(choices, effectiveMarket(row)) : []);
}

function setTicks(row: BatchRow, ticks: string[]): void {
  row.carVersions = { ticks, step: "ask", error: "" };
  dropVersionsCheck(row);
  refreshRow(row);
}

/** The owner's yes to the ticked versions: the server checks them before the row is Ready. */
export function confirmCarVersions(row: BatchRow): void {
  if (!row.carVersions?.ticks.length) return;
  row.carVersions = { ...row.carVersions, step: "checking", error: "" };
  dropVersionsCheck(row);
  refreshRow(row);
}

/** The check could not be made: the row stays with the owner, never Ready on an unchecked answer. */
export function carVersionsNotChecked(row: BatchRow, message: string): void {
  if (!row.carVersions) return;
  row.carVersions = { ...row.carVersions, step: "ask", error: message };
  dropVersionsCheck(row);
  refreshRow(row);
}

/** The versions the upload and the preview send. Undefined for every other book. */
export function confirmedCarIds(row: BatchRow): string[] | undefined {
  return asksCarVersions(row) && row.carVersions?.step !== "ask" ? [...(row.carVersions?.ticks ?? [])] : undefined;
}

/** The plain reason a navigation / multimedia book is not added (BU-ENG-23): it holds no maintenance values. */
export const NAVIGATION_REASON =
  "This is a navigation manual, not an owner's manual: its contents are the navigation, audio, phone and ETC chapters, and it prints no car specifications. It holds no maintenance values, so Roam will not read it or add it to your library.";

/**
 * A navigation / multimedia book (BU-ENG-23): kept in the list with its own kind, never read, never sent, never put on
 * a car and never a reason to add one to the catalogue. It is not an error: nothing is wrong with the file.
 */
export function applyNavigation(row: BatchRow, pageCount: number | null): void {
  row.pageCount = pageCount;
  row.book = {
    source: "read",
    make: null,
    model: null,
    title: "",
    doc_type: "navigation",
    market: null,
    country: null,
    year_from: null,
    year_to: null,
    month_from: null,
    month_to: null,
    uploaded_at: null,
    car_year: null,
    page_count: pageCount,
    pages: [],
    pages_to_read: 0,
    families: [],
    close_families: [],
    engines: [],
    engine_text: null,
    engine_codes: [],
    match_problem: null,
  };
  row.placedFamily = null;
  row.docType = "navigation";
  row.engineChoice = null;
  row.status = "navigation";
  row.reason = NAVIGATION_REASON;
  row.canRetry = false;
  row.refusal = null;
  row.progress = null;
  row.notManual = null;
  row.docTypeUnknown = false;
}

/**
 * A file that is not a car maker's manual at all (owner, 4 Dec): a scan with no readable text, a sales brochure, an
 * accessories or parts catalogue, a warranty booklet, or a document that is not about a car. It keeps its own kind in
 * the list, with the plain reason, is never read, never sent, never put on a car and never counted as an error. There is
 * no override: the owner's rule is the book or nothing.
 */
export function applyNotAManual(
  row: BatchRow,
  pageCount: number | null,
  notManual: BookFactsNotAManual,
): void {
  row.pageCount = pageCount;
  row.notManual = notManual;
  row.book = {
    source: "read",
    make: null,
    model: null,
    title: "",
    doc_type: "not_a_manual",
    market: null,
    country: null,
    year_from: null,
    year_to: null,
    month_from: null,
    month_to: null,
    uploaded_at: null,
    car_year: null,
    page_count: pageCount,
    pages: [],
    pages_to_read: 0,
    families: [],
    close_families: [],
    engines: [],
    engine_text: null,
    engine_codes: [],
    match_problem: null,
  };
  row.placedFamily = null;
  row.docType = "not_a_manual";
  row.engineChoice = null;
  row.status = "not_a_manual";
  row.reason = notManual.reason;
  row.canRetry = false;
  row.refusal = null;
  row.progress = null;
}

/** An /Already in library/ row, drawn only from the on-file answer: no country or run is invented. */
export function applyLibrary(row: BatchRow, manual: OnFileManual): void {
  row.book = {
    source: "library",
    make: manual.make ?? null,
    model: manual.model ?? null,
    title: manual.title || "Car document",
    doc_type: manual.doc_type ?? null,
    market: manual.market ?? null,
    country: null,
    year_from: manual.year_from ?? null,
    year_to: manual.year_to ?? null,
    month_from: manual.month_from ?? null,
    month_to: manual.month_to ?? null,
    uploaded_at: manual.uploaded_at ?? null,
    car_year: manual.year_from ?? null,
    page_count: row.pageCount,
    pages: [],
    pages_to_read: 0,
    families: [],
    close_families: [],
    engines: [],
    engine_text: null,
    engine_codes: [],
    match_problem: null,
  };
  row.placedFamily = null;
  row.status = "already";
  row.reason = "Already in your library.";
  row.canRetry = false;
  row.refusal = null;
  row.progress = null;
}

/**
 * The engine cards the read offered, with the book's own rows filled in (BU-ENG-48): an engine the catalogue has no car
 * for (`WA-VE`, `WA-VEX`) still gets the size, the fuel and the powertrain the book printed, so the chip names every
 * engine by its size and fuel ("1.2 hybrid") and keeps the code for the small print underneath.
 */
function enginesWithBookFacts(offered: EngineOption[], specs: BookSpecs | null): EngineOption[] {
  const engines = offered.map((engine) => ({ ...engine }));
  if (!specs) return engines;
  const sizeByFamily = specs.engine_sizes ?? {};
  for (const variant of specs.variants) {
    const code = String(variant.engine_code ?? "").trim();
    if (!code) continue;
    const litres = variant.engine_displacement_l ??
      (sizeByFamily[code.toUpperCase().split("-")[0]] != null ? Number((sizeByFamily[code.toUpperCase().split("-")[0]] / 1000).toFixed(3)) : null);
    const fuel = variant.fuel_type ?? variant.fuel_category ?? null;
    const hit = engines.find((engine) => String(engine.code).toUpperCase() === code.toUpperCase());
    if (hit) {
      if (hit.litres == null && litres != null) hit.litres = litres;
      if (!hit.fuel && fuel) hit.fuel = fuel;
      if (!hit.type && variant.engine_type) hit.type = variant.engine_type;
      continue;
    }
    engines.push({ code, type: variant.engine_type ?? null, cars: 0, litres, fuel });
  }
  return engines;
}

/** The same file again in this list: never read, never sent. Its own status, and a line naming the row it copies. */
export function markDuplicateInBatch(row: BatchRow, firstRow?: BatchRow | null): void {
  row.book = null;
  row.status = "copy";
  row.copyOfId = firstRow?.id ?? null;
  row.reason = copyLine(firstRow ?? null);
  row.canRetry = false;
  row.refusal = null;
  row.progress = null;
}

/** The name a row is known by on this screen: its book's name, else its car, else its file's name. */
function rowName(row: BatchRow): string {
  const book = row.book;
  if (!book) return row.fileName;
  return rowTitle(row) || [rowCar(row), book.car_year].filter(Boolean).join(" ") || row.fileName;
}

/** "Same file as Toyota Raize 2022 owner's manual above." — the row this copy is the same file as. */
export function copyLine(firstRow: BatchRow | null): string {
  return firstRow ? `Same file as ${rowName(firstRow)} above.` : "The same file is already in this list.";
}

/**
 * A copy's line names the row it copies, and that row may finish reading after the copy was marked (the reader runs 3
 * files at once): re-read the name from the live list. Rows that are no longer copies are left alone.
 */
export function refreshCopyLines(rows: BatchRow[]): void {
  for (const row of rows) {
    if (row.status !== "copy") continue;
    const first = row.copyOfId ? rows.find((one) => one.id === row.copyOfId) : null;
    row.reason = copyLine(first ?? null);
  }
}

/** The last guard: the upload's 409 (two people uploaded the same file at once). No book came with it. */
export function markAlreadyOnFile(row: BatchRow): void {
  row.book = null;
  row.status = "already";
  row.reason = "This file is already in your library.";
  row.canRetry = false;
  row.refusal = null;
  row.progress = null;
}

export function markCouldNotRead(row: BatchRow, reason: string, canRetry: boolean): void {
  row.status = "could_not_read";
  row.reason = reason;
  row.canRetry = canRetry;
  row.refusal = null;
  row.progress = null;
}

export function markReading(row: BatchRow, progress: RowProgress = null): void {
  row.status = "reading";
  row.reason = "";
  row.canRetry = false;
  row.refusal = null;
  row.progress = progress;
}

export function markUploading(row: BatchRow): void {
  row.status = "uploading";
  row.reason = "";
  row.refusal = null;
  row.progress = null;
}

export function markUploaded(row: BatchRow): void {
  row.status = "uploaded";
  row.reason = "Reading now";
  row.canRetry = false;
  row.refusal = null;
  row.progress = null;
  // BU-ENG-66: the unfinished upload is being finished now, so the "add it again" line is no longer true.
  row.restart = false;
}

/** A send the server refused: keep its reason and which answer fixes it (BU-ENG-17). */
export function markNotSent(row: BatchRow, reason: string): void {
  row.status = "not_sent";
  row.reason = reason;
  row.canRetry = true;
  row.refusal = classifyRefusal(reason);
  row.progress = null;
}

/** The main button a refused row offers: the car panel for a car refusal, Try again for the rest. */
export function refusalAction(row: BatchRow): "place_car" | "try_again" | null {
  if (row.status !== "not_sent") return null;
  return row.refusal === "car" ? "place_car" : "try_again";
}

/** "ハイブリッド" → "hybrid", so the question is asked in words the owner reads. */
function spokenEngineWords(word: string): string {
  return word
    .replace(/ハイブリッド/g, "hybrid")
    .replace(/ターボ/g, "turbo")
    .replace(/ディーゼル/g, "diesel")
    .replace(/ガソリン/g, "petrol")
    .trim();
}

function effectiveMarket(row: BatchRow): string | null {
  return row.market ?? row.book?.market ?? null;
}

function effectivePages(row: BatchRow): number[] {
  return row.pages ?? row.book?.pages ?? [];
}

/** The families the row is for: the family the owner placed, else the ones Roam matched (BU-ENG-06). */
export function rowFamilies(row: BatchRow): FamilyRow[] {
  if (row.placedFamily) return [row.placedFamily];
  if (row.pickedCars) return versionFamilies(row);
  return row.book?.families ?? [];
}

/** True when Roam could not place the car and the owner has not picked one yet (BU-ENG-06), or when the server
 * refused the book for its car (BU-ENG-17): both open the same Place the car panel. */
export function needsPlacement(row: BatchRow): boolean {
  const book = row.book;
  if (!book || book.source === "library" || row.placedFamily || row.pickedCars) return false;
  // A navigation book is never "placed": it names no single car, and it is not added at all (BU-ENG-23).
  if (row.status === "navigation" || book.doc_type === "navigation") return false;
  // A file that is not a car manual is never placed either: there is nothing to add and no override (owner, 4 Dec).
  if (row.status === "not_a_manual" || book.doc_type === "not_a_manual") return false;
  return (book.families.length === 0 && !asksCarVersions(row)) || row.refusal === "car";
}

/** The close families the panel offers as picks, in Roam's order. Empty: only the car picker is left. */
export function placeChoices(row: BatchRow): FamilyRow[] {
  return needsPlacement(row) ? row.book?.close_families ?? [] : [];
}

/** The owner places the book on a family: the row works itself out again like any other row. */
export function placeFamily(row: BatchRow, family: FamilyRow): void {
  row.pickedCars = null;
  row.placedFamily = {
    platform_id: family.platform_id,
    name: family.name,
    label: family.label ?? null,
    make: family.make,
    model: family.model,
    years: family.years ?? [],
  };
  // A refused row is not a dead end: once the owner places the car, work the row out again so it can be sent
  // from the summary (BU-ENG-17). `refreshRow` leaves a refused row alone otherwise.
  if (row.status === "not_sent") row.status = "ready";
  refreshRow(row);
}

/** Back to Roam's own answer ("Change car" in the row's panel). */
export function clearPlacement(row: BatchRow): void {
  row.placedFamily = null;
  // Roam's own answer was refused for its car: the row is refused again until the owner places a car.
  if (row.refusal === "car") row.status = "not_sent";
  refreshRow(row);
}

/** The car chosen by hand, in the catalogue's own words. */
export function pickedCar(row: BatchRow): { make: string; model: string } | null {
  const car = row.pickedCars?.cars[0];
  return car ? { make: car.make, model: car.model } : null;
}

/** The book's car, in the catalogue's words: "Toyota Roomy". */
export function rowCar(row: BatchRow): string {
  const book = row.book;
  if (!book) return "";
  const car = pickedCar(row) ?? book;
  return [car.make, car.model].filter(Boolean).join(" ");
}

/** The name the book is listed and saved under. A car chosen by hand gives its own name, never the one Roam misread. */
export function rowTitle(row: BatchRow): string {
  const book = row.book;
  if (!book) return "";
  const car = pickedCar(row);
  if (!car) return book.title;
  return manualName({ ...car, model_year: book.car_year, printed_date: null, title: book.title, doc_type: (row.docType ?? book.doc_type ?? "owners_manual") as IdentifyResult["doc_type"] });
}

function carWithYear(row: BatchRow): string {
  const book = row.book;
  if (!book) return row.fileName;
  return [rowCar(row), book.car_year].filter(Boolean).join(" ") || book.title || row.fileName;
}

/** True: the owner must pick an engine (no code, no size that fits, more than one offered). */
export function engineAsks(row: BatchRow): boolean {
  const book = row.book;
  if (!book || book.source === "library") return false;
  // The confirmed versions carry their own engines.
  if (asksCarVersions(row)) return false;
  if (row.engineChoice != null) return false;
  return book.engines.length > 1;
}

function engineReason(row: BatchRow): string {
  const words = spokenEngineWords(String(row.book?.engine_text ?? ""));
  return words
    ? `The book only says "${words}", and this car offers more than one engine. Choose one.`
    : "The book does not say which engine. Choose one.";
}

function missingAnswer(row: BatchRow): string | null {
  if (row.docTypeUnknown && row.docType == null) {
    return "Roam could not tell what kind of document this is. Choose Owner's manual or Maintenance note.";
  }
  if (!effectiveMarket(row)) return "Choose the country this book is written for.";
  const choices = rowChoices(row);
  if (asksCarVersions(row) && choices && row.carVersions && row.carVersions.step !== "checked") {
    return carVersionsQuestion(choices, row.carVersions, effectiveMarket(row));
  }
  if (!effectivePages(row).length) return "Choose the pages to read.";
  if (engineAsks(row)) return engineReason(row);
  return null;
}

/**
 * Work the row's status out again from what is known and the owner's answers (after `Keep`).
 * A row that is uploading or sent keeps its upload state.
 */
export function refreshRow(row: BatchRow): void {
  if (row.status === "uploading" || row.status === "uploaded" || row.status === "not_sent") return;
  // A navigation book keeps its own status: there is nothing to answer and nothing to send (BU-ENG-23).
  if (row.status === "navigation") return;
  // A file that is not a car manual keeps its own status too (owner, 4 Dec): never ready, never sent, no override.
  if (row.status === "not_a_manual") return;
  const book = row.book;
  if (!book) return;
  if (book.doc_type === "navigation") {
    applyNavigation(row, row.pageCount ?? book.page_count);
    return;
  }
  if (book.doc_type === "not_a_manual") {
    const notManual = row.notManual ?? { kind: "not_a_car" as const, reason: NOT_A_MANUAL_REASONS.not_a_car };
    applyNotAManual(row, row.pageCount ?? book.page_count, notManual);
    return;
  }
  if (book.source === "library") {
    row.status = "already";
    return;
  }
  const families = rowFamilies(row);
  row.canRetry = false;
  if (!families.length && !asksCarVersions(row)) {
    // Roam could not place the car: the row opens the car choices, never a dead end with only Remove (BU-ENG-06).
    if (book.match_problem === "several_generations") {
      row.status = "needs_you";
      row.reason = "This model is in your catalogue more than once. Pick the one this book is for.";
    } else {
      row.status = "not_in_catalogue";
      // The truth, and only the truth (BU-ENG-24): the car is missing, not a lesson about adding or picking it.
      row.reason = `${carWithYear(row)} is not in your catalogue yet.`;
    }
    return;
  }
  // Cars chosen by hand are the owner's own answer: the car this window was opened from no longer decides.
  if (row.preset && !row.pickedCars && families.length && !families.some((family) => family.platform_id === row.preset?.platformId)) {
    row.status = "wrong_car";
    row.reason = `This is a ${rowCar(row)} book, not the ${row.preset.name}. It will not be uploaded.`;
    return;
  }
  const missing = missingAnswer(row);
  if (missing) {
    row.status = "needs_you";
    row.reason = missing;
    return;
  }
  // R9-3: a car in the book's own families that is not filled in (c), or a book whose scope gives no car at all. Both
  // are information the preview found before the book was sent; nothing else about the preview changes a row's status.
  const scope = row.scopePreview;
  if (scope?.needs_you) {
    row.status = "needs_you";
    row.reason = scope.needs_you;
    return;
  }
  if (scope && !scope.cars.length) {
    row.status = "needs_you";
    row.reason = scope.no_cars_reason ?? "No car can be filled: no car matches this book.";
    return;
  }
  row.status = "ready";
  row.reason = "";
}

/**
 * R9-3: keep what the preview found and work the row out again. (b) fills the row's engine only when it had no answer:
 * the owner's answer, a printed code or an earlier read is never replaced.
 */
export function applyScopePreview(row: BatchRow, answer: ScopePreviewAnswer): void {
  row.scopePreview = answer;
  if (asksCarVersions(row) && row.carVersions) row.carVersions = { ...row.carVersions, step: "checked", error: "" };
  if (row.engineChoice == null && answer.engine_codes?.length) row.engineChoice = [...answer.engine_codes];
  refreshRow(row);
}

/** The cars line under a row ("Cars this book can fill: …"); blank until the book has been previewed. */
export function scopeLine(row: BatchRow): string {
  return row.scopePreview?.line ?? "";
}

/** The information under the cars line: a family (a) left out, an engine (b) Roam will use, and the plain blockers. */
export function scopeNotes(row: BatchRow): string[] {
  const preview = row.scopePreview;
  if (!preview) return [];
  const notes = [...preview.notes];
  // The server already carries the engine answer in `notes`; an answer that only fills `engine_note` is shown too.
  if (preview.engine_note && !notes.includes(preview.engine_note)) notes.push(preview.engine_note);
  return [...notes, ...preview.blockers];
}

/**
 * R9-3 (a): the families the upload sends. The identify answer's own list, less the families the preview left out — a
 * family whose cars are all a different powertrain from the book's. Null when there is no preview (an older Dominion, or
 * a preview that failed): the upload then sends exactly what it always sent.
 */
export function scopeFamilyIds(row: BatchRow): string[] | null {
  const preview = row.scopePreview;
  if (!preview) return null;
  return [...new Set([preview.platform_id, ...preview.extra_platform_ids].filter(Boolean))];
}

/**
 * R9-3 (a): the families an upload sends, from the identify answer's own list. Without a preview the list is exactly
 * what it always was; with one, a family the preview left out is not sent (and never becomes the book's main family).
 */
export function scopeTargets<T extends { platform_id: string }>(row: BatchRow, targets: T[]): T[] {
  const kept = scopeFamilyIds(row);
  if (!kept) return targets;
  const filtered = targets.filter((target) => kept.includes(target.platform_id));
  return filtered.length ? filtered : targets;
}

/**
 * The engine the upload must save with the book (BU-ENG-22). Whatever Roam or the owner settled travels — a book
 * whose own family offers one engine included: placement reads every car of the book's make and model in its dates,
 * where several engines can exist, so a dropped answer made a one-engine book wait for an engine it already knew.
 * `[]` stays the owner's "It covers every engine"; undefined is only "not answered", which is a real question.
 */
export function uploadEngineCodes(row: BatchRow): string[] | undefined {
  return row.engineChoice == null ? undefined : [...row.engineChoice];
}

/** The owner picks an engine: [code], or null for "It covers every engine" ([]). */
export function chooseEngine(row: BatchRow, code: string | null): void {
  row.engineChoice = code == null ? [] : [code];
  refreshRow(row);
}

/**
 * The engines the book itself printed for the car(s) one click just added (BU-ENG-24): the guard already required
 * each printed engine code, so the row needs no engine question — it re-checks and can go Ready. An answer the owner
 * or an earlier read gave is never overwritten.
 */
export function settleBookEngines(row: BatchRow, codes: string[]): void {
  if (row.engineChoice != null) return;
  const printed = [...new Set(codes.map((code) => String(code ?? "").trim().toUpperCase()).filter(Boolean))];
  if (!printed.length) return;
  row.engineChoice = printed;
  refreshRow(row);
}

export function setCountry(row: BatchRow, market: Market): void {
  const changed = effectiveMarket(row) !== market;
  row.market = market;
  // Another country has other versions: start again from the ones on sale there.
  if (changed && asksCarVersions(row)) startCarVersions(row);
  refreshRow(row);
}

export function setDocType(row: BatchRow, docType: DocType): void {
  row.docType = docType;
  // The owner's answer is the answer: the "which kind is this?" question is gone.
  row.docTypeUnknown = false;
  refreshRow(row);
}

export function setPages(row: BatchRow, pages: number[]): void {
  row.pages = [...new Set(pages)].filter((page) => Number.isInteger(page) && page >= 1).sort((a, b) => a - b);
  refreshRow(row);
}

/** The engine cards a /Needs you/ row offers, in car words: "1.2 hybrid · 3 cars". */
export function engineChoices(row: BatchRow): string[] {
  if (!engineAsks(row)) return [];
  return (row.book?.engines ?? []).map((engine) => engineChoiceLabel({ ...engine, cars: engine.cars }));
}

/**
 * The words on the row now (BU-ENG-08): every engine the row answers with, each one once — "1.5 petrol + 1.3 petrol" —
 * or "Every engine" after that answer. The chip's own pieces are `rowEngineParts` (BU-ENG-48).
 */
export function rowEngineLabel(row: BatchRow): string {
  return rowEngineParts(row).map((part) => part.words).join(" + ");
}

/**
 * The engine chip's own pieces (BU-ENG-48): each engine in car words ("1.2 hybrid", "1.0 turbo petrol") with its code
 * kept for the small print, so a book whose three engines read alike is still told apart on the screen. A book with no
 * engine answer has no chip.
 */
export function rowEngineParts(row: BatchRow): Array<{ words: string; code: string }> {
  const book = row.book;
  if (!book) return [];
  const choice = row.engineChoice;
  if (choice && choice.length === 0) return [{ words: "Every engine", code: "" }];
  if (!choice || !choice.length) return [];
  const seen = new Set<string>();
  const parts: Array<{ words: string; code: string }> = [];
  for (const code of choice) {
    const hit = book.engines.find((engine) => engine.code === code);
    const words = String(hit ? engineWords(hit) : code).trim();
    const key = words.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    parts.push({ words, code: hit ? code : "" });
  }
  return parts;
}

/** The country chip: the owner's answer, else the book's market, else the book's own words. */
export function rowCountry(row: BatchRow): { label: string; flag: string } {
  const market = row.market ?? row.book?.market ?? null;
  if (market) {
    const hit = marketLabel(market);
    if (hit.label !== "—") return hit;
  }
  const words = String(row.book?.country ?? "").trim();
  return words ? { label: words, flag: "" } : { label: "—", flag: "" };
}

/** The kind chip: "Owner's manual" / "Maintenance note" / "Navigation manual". Blank until the book says. */
export function rowKind(row: BatchRow): string {
  return docKindLabel(row.docType ?? row.book?.doc_type ?? null);
}

/** "November 2018 – August 2020", blank when no start year is known. */
export function rowBuiltRun(row: BatchRow): string {
  const book = row.book;
  if (!book) return "";
  const choices = rowChoices(row);
  if (asksCarVersions(row) && choices && row.carVersions) {
    const run = versionBuiltRun(row.carVersions, row.scopePreview ?? null, book, defaultVersionTicks(choices, effectiveMarket(row)));
    return run ? builtRunLabel(run) : "";
  }
  // BU-ENG-51: the car's own run wins over the copy's edition (`car_run`, the catalogue car its first 型式 code names),
  // so a later part number's 初版 never reads as the car's start. A book whose car the catalogue does not have keeps the
  // run its own first edition proves.
  if (book.car_run && book.car_run.year_from != null) return builtRunLabel(book.car_run);
  return builtRunLabel({
    year_from: book.year_from,
    month_from: book.month_from,
    year_to: book.year_to,
    month_to: book.month_to,
  });
}

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Added 28 Nov 2026" for a library row; blank when the date is not known. */
export function rowAdded(row: BatchRow): string {
  const iso = String(row.book?.uploaded_at ?? "").trim();
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return "";
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return `Added ${day} ${MONTHS_SHORT[month - 1] ?? ""} ${year}`;
}

/** One status name each; a screen may show a zero count for a chosen status (`zero`), never on its own. */
const SUMMARY_ORDER: RowStatus[] = [
  "uploaded",
  "ready",
  "needs_you",
  "waiting",
  "already",
  "copy",
  "navigation",
  "not_a_manual",
  "wrong_car",
  "not_in_catalogue",
  "could_not_read",
  "reading",
  "uploading",
  "not_sent",
];

const SUMMARY_WORDS: Record<RowStatus, string> = {
  uploaded: "uploaded",
  ready: "ready",
  needs_you: "need you",
  waiting: "waiting for the reader",
  already: "already in library",
  copy: "copy in this list",
  navigation: "navigation manual skipped",
  not_a_manual: "not a car manual",
  wrong_car: "wrong car",
  not_in_catalogue: "not in catalogue",
  could_not_read: "could not read",
  reading: "reading",
  uploading: "uploading",
  not_sent: "not sent",
};

export function statusCounts(rows: BatchRow[]): Record<RowStatus, number> {
  const counts = { ...SUMMARY_WORDS } as unknown as Record<RowStatus, number>;
  for (const status of Object.keys(counts)) counts[status as RowStatus] = 0;
  for (const row of rows) counts[row.status] = (counts[row.status] ?? 0) + 1;
  return counts;
}

/** "4 ready · 2 need you · 2 already in library · 1 not in catalogue · 1 could not read". */
export function summaryLine(rows: BatchRow[], opts: { zero?: RowStatus[] } = {}): string {
  const counts = statusCounts(rows);
  const zero = new Set(opts.zero ?? []);
  const parts: string[] = [];
  for (const status of SUMMARY_ORDER) {
    const count = counts[status] ?? 0;
    if (count === 0 && !zero.has(status)) continue;
    // The one status whose word changes with the count: "1 navigation manual skipped" / "2 navigation manuals skipped".
    if (status === "navigation") parts.push(`${count} navigation manual${count === 1 ? "" : "s"} skipped`);
    // A file that is not a car manual at all: "2 files were not car manuals" (owner, 4 Dec).
    else if (status === "not_a_manual") {
      parts.push(count === 1 ? "1 file was not a car manual" : `${count} files were not car manuals`);
    }
    // A copy in this drop names its own count: "1 copy" / "5 copies" (BU-ENG-47).
    else if (status === "copy") parts.push(`${count} cop${count === 1 ? "y" : "ies"}`);
    else parts.push(`${count} ${SUMMARY_WORDS[status]}`);
  }
  return parts.join(" · ");
}

/** `/Ready/` rows only, in list order. */
export function uploadableRows(rows: BatchRow[]): BatchRow[] {
  return rows.filter(canUpload);
}

export function canUpload(row: BatchRow): boolean {
  return row.status === "ready";
}

export function uploadAllLabel(rows: BatchRow[]): string {
  return `Upload all ready (${uploadableRows(rows).length})`;
}
