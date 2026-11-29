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
  manualName,
  manualYear,
  marketLabel,
  pickBookEngine,
  type DocType,
  type IdentifyResult,
  type Market,
  type OnFileManual,
} from "../manualsApi";
import { engineChoiceLabel, engineWords, EVERY_ENGINE_LABEL } from "./engineWords";

export { EVERY_ENGINE_LABEL, engineWords };

export type BatchFile = { name: string; size: number; type?: string };
export type Preset = { platformId: string; name: string };

/** Which answer fixes a refused send: the car (the owner places it) or another try (network, timeouts). */
export type RefusalKind = "car" | "other";

/**
 * Which answer fixes a refusal, read from the server's own reason (BU-ENG-17). One place, so the screen never
 * guesses: a refusal about the vehicle or its model family is fixed by placing the car, everything else by trying
 * again. The upload route names no code for a car refusal today, so its message is the evidence.
 */
export function classifyRefusal(message: string): RefusalKind {
  const text = String(message ?? "");
  if (/could not tell which vehicle/i.test(text)) return "car";
  if (/model famil(?:y|ies) (?:was|were) not found/i.test(text)) return "car";
  if (/not in (?:your|the) catalogue/i.test(text)) return "car";
  return "other";
}

export type RowStatus =
  | "waiting"
  | "reading"
  | "ready"
  | "needs_you"
  | "already"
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
  engines: EngineOption[];
  /** The book's own engine words, quoted when the engine has to be asked. */
  engine_text: string | null;
  engine_codes: string[];
  match_problem: "not_in_catalogue" | "several_generations" | null;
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
  preset: Preset | null;
  /** The family the owner placed a book on when Roam could not (BU-ENG-06). Null: Roam's own match stands. */
  placedFamily: PlacedFamily | null;
  /** The owner's answers, when they differ from the book. */
  market: Market | null;
  docType: DocType | null;
  pages: number[] | null;
  /** The owner's engine answer: [code], [] = every engine, null = not answered. */
  engineChoice: string[] | null;
  progress: RowProgress;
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
    preset: opts.preset ?? null,
    placedFamily: null,
    market: null,
    docType: null,
    pages: null,
    engineChoice: null,
    progress: null,
  };
}

/** The read answer: what it is, the car, the country, the built run, the pages and the engines. */
export function applyIdentify(row: BatchRow, result: IdentifyResult): void {
  const pages = (result.pages ?? []).map((page) => page.pdf_page);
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
    year_from: result.year_from,
    year_to: result.year_to,
    month_from: result.month_from ?? null,
    month_to: result.month_to ?? null,
    uploaded_at: null,
    car_year: manualYear(result),
    page_count: result.page_count,
    pages,
    pages_to_read: pages.length,
    families: result.families ?? [],
    close_families: result.close_families ?? [],
    engines: result.engines ?? [],
    engine_text: result.engine ?? null,
    engine_codes: result.engine_codes ?? [],
    match_problem: result.match_problem ?? null,
  };
  // A fresh read replaces any family the owner had picked for an earlier read.
  row.placedFamily = null;
  row.refusal = null;
  // The engine the book settles itself (a printed code, a printed size, or the only engine) is not a question.
  const picked = pickBookEngine(result);
  row.engineChoice = picked ? [...picked] : null;
  refreshRow(row);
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

/** The same file again in this list: never read, never sent. The row keeps only its file name. */
export function markDuplicateInBatch(row: BatchRow, _firstRow?: BatchRow | null): void {
  row.book = null;
  row.status = "already";
  row.reason = "The same file is already in this list.";
  row.canRetry = false;
  row.refusal = null;
  row.progress = null;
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
  return row.book?.families ?? [];
}

/** True when Roam could not place the car and the owner has not picked one yet (BU-ENG-06), or when the server
 * refused the book for its car (BU-ENG-17): both open the same Place the car panel. */
export function needsPlacement(row: BatchRow): boolean {
  const book = row.book;
  if (!book || book.source === "library" || row.placedFamily) return false;
  return book.families.length === 0 || row.refusal === "car";
}

/** The close families the panel offers as picks, in Roam's order. Empty: only the car picker is left. */
export function placeChoices(row: BatchRow): FamilyRow[] {
  return needsPlacement(row) ? row.book?.close_families ?? [] : [];
}

/** The owner places the book on a family: the row works itself out again like any other row. */
export function placeFamily(row: BatchRow, family: FamilyRow): void {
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

/** The book's car, in the catalogue's words: "Toyota Roomy". */
export function rowCar(row: BatchRow): string {
  const book = row.book;
  if (!book) return "";
  return [book.make, book.model].filter(Boolean).join(" ");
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
  if (!effectiveMarket(row)) return "Choose the country this book is written for.";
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
  const book = row.book;
  if (!book) return;
  if (book.source === "library") {
    row.status = "already";
    return;
  }
  const families = rowFamilies(row);
  row.canRetry = false;
  if (!families.length) {
    // Roam could not place the car: the row opens the car choices, never a dead end with only Remove (BU-ENG-06).
    if (book.match_problem === "several_generations") {
      row.status = "needs_you";
      row.reason = "This model is in your catalogue more than once. Pick the one this book is for.";
    } else {
      row.status = "not_in_catalogue";
      row.reason = `${carWithYear(row)} is not in your catalogue yet. Add it to the catalogue, or pick the car.`;
    }
    return;
  }
  if (row.preset && !families.some((family) => family.platform_id === row.preset?.platformId)) {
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
  row.status = "ready";
  row.reason = "";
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

export function setCountry(row: BatchRow, market: Market): void {
  row.market = market;
  refreshRow(row);
}

export function setDocType(row: BatchRow, docType: DocType): void {
  row.docType = docType;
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
 * The words for every engine the row answers with, each one once (BU-ENG-08): a book for two engines says so —
 * "1.5 petrol + 1.3 petrol" — and two engines that read the same in words are said once. A code the book's list does
 * not carry keeps the old fallback: the code itself.
 */
function engineWordsOf(book: RowBook, codes: string[]): string {
  const seen = new Set<string>();
  const words: string[] = [];
  for (const code of codes) {
    const hit = book.engines.find((engine) => engine.code === code);
    const word = String(hit ? engineWords(hit) : code).trim();
    const key = word.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    words.push(word);
  }
  return words.join(" + ");
}

/** The words on the row now: "1.8 hybrid", "1.5 petrol + 1.3 petrol", or "Every engine" after that answer. */
export function rowEngineLabel(row: BatchRow): string {
  const book = row.book;
  if (!book) return "";
  const choice = row.engineChoice;
  if (choice && choice.length === 0) return "Every engine";
  if (choice && choice.length) return engineWordsOf(book, choice);
  return "";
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

/** The kind chip: "Owner's manual" / "Maintenance note". Blank until the book says. */
export function rowKind(row: BatchRow): string {
  const kind = row.docType ?? row.book?.doc_type ?? null;
  if (kind === "owners_manual") return "Owner's manual";
  if (kind === "schedule") return "Maintenance note";
  return "";
}

/** "November 2018 – August 2020", blank when no start year is known. */
export function rowBuiltRun(row: BatchRow): string {
  const book = row.book;
  if (!book) return "";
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
    parts.push(`${count} ${SUMMARY_WORDS[status]}`);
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
