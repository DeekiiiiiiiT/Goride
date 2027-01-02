/**
 * Step 3 — the owner's manual reader routes (fleet-ops).
 *
 * The file never passes through a function: the app asks for a one-time PUT link, sends the PDF straight to the
 * private R2 bucket, then says "uploaded" and the server checks the file and queues its pages. Reading happens in
 * the maintenance-manual-worker function, one page per job.
 *
 * Permissions match the maintenance master: staff may upload and edit drafts (`catalog.write`); approving,
 * rejecting, stopping and therefore making a rule live is the owner's call (`catalog.govern`).
 *
 * Every answer carries a plain-English `error` the screen can show as it is.
 */
import { carsForBooks, joinedCopiesOf } from "./cars_for_books.ts";
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { familyNames } from "./maintenance_family_names.ts";
import { bookEngines, engineCarFromRow, type EngineCar, type OfferedEngine } from "./maintenance_manual_engines.ts";
import { assertCatalogGovernResponse, assertCatalogWriteResponse, catalogActorId } from "./catalog_access.ts";
import { detectFileMagicBytes } from "../_shared/fileMagic.ts";
import { extractPdfPage, MAX_MANUAL_BYTES, MAX_MANUAL_PAGES, PdfProblemError } from "./maintenance_manual_pdf.ts";
import {
  callDeepSeekIdentify,
  carsByBookName,
  chooseYears,
  cluesFromBookFacts,
  columnsFromBookFacts,
  docTypeWords,
  type IdentifyPageText,
  engineCoversEveryCars,
  gradesFromBookFacts,
  identifiedRecord,
  type ListedCar,
  listedCarsOf,
  matchCatalogueFamily,
  matchListedCars,
  pageEngineCcFromBookFacts,
  parseFileMade,
  parsePageEngineCc,
  badgeNames,
  bookOwnRun,
  parseIdentifyAnswer,
  bookKindFromBookFacts,
  NOT_A_MANUAL_MESSAGE,
  withCountedOffset,
  withPrintedCodes,
  printedPageOrNull,
  printedPage,
  toDocType,
} from "./maintenance_manual_identify.ts";
import {
  headManualFile,
  isManualStorageEnabled,
  manualFileKey,
  manualPageLink,
  manualPagePdfKey,
  manualStorageOffMessage,
  presignManualUpload,
  putManualPage,
  readManualFile,
  sha256OfBytes,
} from "./maintenance_manual_storage.ts";
import { assertPlatformStaffResponse, requireAuth } from "./rbac_middleware.ts";
import { createManualJobDb } from "./maintenance_manual_job_db.ts";
import {
  applyWalkBatch,
  DECIDE_WALK_BOOKS,
  decideManual,
  decideSecondReadBatch,
  dryRun,
  manualProviderGuards,
  SECOND_READ_BOOKS,
  SECOND_READ_PAGES_PER_CALL,
  SECOND_READ_TIMEOUT_MS,
  type DecideManual,
  type DecideDeps,
} from "./maintenance_manual_decide.ts";
import { callDeepSeekManualPageReader, callGeminiManualPageReader, MANUAL_READ_MODEL } from "./maintenance_manual_reader.ts";
import { loadManualSettings, saveManualSettings } from "./maintenance_manual_settings.ts";
import { registerManualQuestionRoutes } from "./maintenance_manual_questions.ts";
import { readPageText } from "./maintenance_manual_text.ts";
import { buildTranslatePagePrompt, parseTranslateAnswer } from "./maintenance_manual_quotes.ts";
import { manualPageReadCostUSD } from "./api_pricing.ts";
import { ProviderBlockedError } from "./api_usage_logger.ts";
import { MoreThanOneBookError } from "./manual_json_answer.ts";
import { placeRow, placingRemark, tickNote, versionsInYears, type PlaceBook, type SpecVersion } from "./maintenance_manual_specs_prompt.ts";
import { toMarket, printedEngineCodes } from "./manual_placement.ts";
import { bulbPositionGroupOf, bulbPositionName, bulbPositionOf, printedLampFromNote } from "./bulb_position.ts";
import { bestEngineCar, buildMissingVehicle, findMissingVehicles, gapPageEngineCc, ruleRemark, type CatalogCar, type MissingVehicle } from "./maintenance_manual_missing.ts";
import { invalidateCatalogExistenceCache, stampCatalogProvenance } from "./vehicle_catalog_enterprise.ts";
import { familiesOf, keptNotes, placeBookOf, placeCarsAndYears, placeCarsOf, retickDrafts, toSetAsideKind, toSpecVersion } from "./maintenance_manual_car_match.ts";
import { bookTables, tableProblems, tableRequestProblem, type TableChoice, type TableSpecRow } from "./maintenance_manual_tables.ts";
import { runVersionPagePass, VERSION_BOOKS_MAX } from "./maintenance_manual_versions.ts";
import { readScopePreview } from "./maintenance_manual_scope_preview.ts";
import { carChoicesOf, coverPowertrain, defaultTicks, makesOfBooklet, manualChoicesOf, namesNoCar, pickedChoicesOf, pickedModelIn, resolveCarChoice, runOfChoice, savedPowertrain, scopeLimitOf, withinLimit, type CarBook, type CarChoices, type ResolvedChoice } from "./maintenance_manual_car_choice.ts";
import { bookHealth, problemCountsByManual, type HealthViewRow, type WaitingValue } from "./maintenance_manual_health.ts";
import { parseBookCarsBody } from "./maintenance_manual_book_cars.ts";
import { BODY_CAR_COLUMNS, bodyTypesOfBook, carSummary, readBodyCars, resolvedBodyOf, sectionKey } from "./maintenance_manual_bodies.ts";

type RouteApp = {
  get: (path: string, ...handlers: unknown[]) => void;
  post: (path: string, ...handlers: unknown[]) => void;
  patch: (path: string, ...handlers: unknown[]) => void;
};

const MARKETS = ["JP", "EU", "US", "GCC", "AU", "GEN", "JM"];
const PAGE_SIZE = 25;
/**
 * BU-ENG-66: an upload that never finished shows a row "reading" with no page job. Five minutes is long enough that a
 * normal upload is never called stuck (the row leaves "reading" as soon as its pages are queued), and short enough that
 * the owner sees the warning the same visit.
 */
const STUCK_UPLOAD_MS = 5 * 60 * 1000;
const MAX_TITLE = 200;
const MAX_REASON = 500;

/**
 * BU-ENG-66: a book still "reading" five minutes after it was saved, with no page job at all, is an upload that never
 * finished: the row was made by `upload-url`, but the file PUT or the final "uploaded" call never completed, so no page
 * was queued. The screen must say so and offer the file again, never a silent "reading". Pure so it is tested without
 * a database.
 */
export function stuckUpload(status: unknown, savedAt: unknown, pageJobs: number, now = Date.now()): boolean {
  if (String(status ?? "") !== "reading") return false;
  if (pageJobs > 0) return false;
  const at = Date.parse(String(savedAt ?? ""));
  return Number.isFinite(at) && now - at > STUCK_UPLOAD_MS;
}
/** The text the browser sends for identification is trimmed to this before it reaches the model. */
const MAX_IDENTIFY_BODY_CHARS = 120_000;

// R8-05: `page_engine_cc` is read here because every route that places a book's values (the check screen's own answer,
// the add-missing-vehicle re-place, the engine/market re-ticks) reads the book through this list, and the placement rule
// needs the page's engine size. It is written by upload-url only.
const MANUAL_COLUMNS =
  "id, platform_id, extra_platform_ids, make, model, models, market, engine_codes, engine_note, country, powertrain, model_codes, page_engine_cc, oil_monitor, oil_monitor_page, title, file_key, file_sha256, stored_sha256, page_count, page_from, page_to, pages, doc_type, page_offset, year_from, year_to, month_from, month_to, printed_date, status, progress_page, uploaded_by, uploaded_at, checked_by, checked_at, reject_reason, stop_reason, car_scope, created_at, updated_at";

/**
 * The fields an "Already in library" row draws, and nothing else: country chip (`market`), kind chip (`doc_type`),
 * built run (`year_from`/`month_from` – `year_to`/`month_to`) and the added date (`uploaded_at`). One row, one read.
 */
const ON_FILE_COLUMNS =
  "id, file_sha256, title, status, uploaded_at, make, model, market, doc_type, year_from, year_to, month_from, month_to";

/** The batch sends one hash per file; twenty files is the batch limit. */
const MAX_ON_FILE_HASHES = 20;

const DRAFT_COLUMNS =
  "id, manual_id, evidence_page, component_id, task_name, task_code, interval_km, interval_months, severe_interval_km, severe_interval_months, severe_same_as_normal, first_interval_km, first_interval_months, interval_km_max, interval_months_max, severe_interval_km_max, severe_interval_months_max, interval_is_guide, year_from, year_to, status, source_type, confidence, draft_note, verified_at, updated_at";

const SPEC_COLUMNS =
  "id, manual_id, evidence_page, kind, key, value, applies_to, version_ids, status, confidence, draft_note, reject_reason, set_aside_kind, newer_edition_car_ids, approved_by_rule, approval_reason, approval_run_id, second_read, third_read, verified_by, verified_at, created_at, updated_at, printed_text, printed_text_en, printed_tries";

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

/**
 * R8-04: whether the file in the bucket is the one this upload meant to store. A locked book is stored as the light copy
 * Dominion makes in the browser (no /B or /Annots links, unlocked), which the server cannot open at all; the copy's own
 * SHA-256 travelled with the upload. Every other book — every book uploaded so far — is stored as the owner's own file,
 * which is what `file_sha256` holds. Exported so the rule is tested without R2.
 */
export function storedFileMatches(
  row: { stored_sha256?: unknown; file_sha256?: unknown },
  actualSha: unknown,
): boolean {
  const expected = String(row.stored_sha256 ?? row.file_sha256 ?? "").trim().toLowerCase();
  if (!expected) return false;
  return String(actualSha ?? "").trim().toLowerCase() === expected;
}

/**
 * R9-1: what `/uploaded` checks about the file that arrived, with no PDF parse. The bytes are still read — for the PDF
 * magic and the SHA-256 match above — but the page count is the one `upload-url` saved on the row, never a fresh count
 * of the whole book (opening a 479-page locked book just to count it is what used up the function's memory).
 * Exported so the rule is tested with no R2 and no PDF.
 */
export function storedBookProblem(args: {
  row: { stored_sha256?: unknown; file_sha256?: unknown; page_count?: unknown };
  actualSha: unknown;
  magic: string | null;
}): string | null {
  if (args.magic !== "application/pdf") {
    return "That file is not a PDF. Upload the manual as a PDF file.";
  }
  if (!storedFileMatches(args.row, args.actualSha)) {
    return "The file does not match the one you chose (the SHA-256 is different). Upload it again.";
  }
  const declared = Number(args.row.page_count ?? 0);
  if (!Number.isInteger(declared) || declared < 1) {
    return "This book was saved without a page count. Upload it again so Roam can check the file.";
  }
  if (declared > MAX_MANUAL_PAGES) {
    return `This PDF says it has ${declared} pages, which is more than a manual should.`;
  }
  return null;
}

/**
 * The catalogue cars a book's upload says it added (BU-ENG-36), from the `/uploaded` body. Only real uuids, at most
 * 20, each once; anything else is ignored, so a malformed or hostile body stamps nothing.
 */
export function manualAddedCarIds(body: unknown): string[] {
  const raw = (body ?? {}) as Record<string, unknown>;
  if (!Array.isArray(raw.added_car_ids)) return [];
  const ids = raw.added_car_ids
    .map((value) => String(value ?? "").trim().toLowerCase())
    .filter(isUuid);
  return [...new Set(ids)].slice(0, 20);
}

function plain(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === "object" && "message" in err) return String((err as { message: unknown }).message);
  return "That didn't work. Please try again.";
}

/** U1: the words the screen shows when the pages could not be queued (the book was never read). */
export const UPLOAD_NOT_QUEUED_REASON =
  "The book's pages could not be queued, so it was not read. Upload the book again.";

/**
 * U1 (CR-07): ONE database call marks the book uploaded, queues the pages it listed and stamps the cars the book added
 * (BU-ENG-36) — the three facts can no longer half-happen, and there is no second call to lose. If the call fails, the
 * book is stopped with a plain reason before the error is raised: an upload never leaves a book that looks busy at
 * "reading" with nothing queued.
 */
export async function markManualUploaded(
  supabase: SupabaseClient,
  args: { manualId: string; pages: number[]; addedCarIds: string[] },
): Promise<number> {
  const { data, error } = await supabase.rpc("maintenance_manual_mark_uploaded", {
    p_manual_id: args.manualId,
    p_pages: args.pages,
    p_added_car_ids: args.addedCarIds,
  });
  if (error) {
    await supabase
      .from("maintenance_manual")
      .update({ status: "stopped", stop_reason: UPLOAD_NOT_QUEUED_REASON, updated_at: pageDay() })
      .eq("id", args.manualId)
      .eq("status", "reading");
    throw error;
  }
  return Number(data ?? args.pages.length);
}

function intOrNull(value: unknown, label: string): { ok: true; value: number | null } | { ok: false; error: string } {
  if (value === undefined || value === null || value === "") return { ok: true, value: null };
  const n = Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n <= 0) {
    return { ok: false, error: `${label} must be a whole number greater than zero.` };
  }
  return { ok: true, value: n };
}

function pageDay(): string {
  return new Date().toISOString();
}

/** A whole number inside a range, or the error a person can read. */
function intBetween(
  value: unknown,
  label: string,
  min: number,
  max: number,
): { ok: true; value: number | null } | { ok: false; error: string } {
  if (value === undefined || value === null || value === "") return { ok: true, value: null };
  const n = Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max) {
    return { ok: false, error: `${label} must be a whole number between ${min} and ${max}.` };
  }
  return { ok: true, value: n };
}

/** The page list the owner confirmed: whole numbers, no repeats, in order. Null when none was given. */
function parsePages(
  value: unknown,
  pageCount: number,
): { ok: true; pages: number[] | null } | { ok: false; error: string } {
  if (value == null) return { ok: true, pages: null };
  if (!Array.isArray(value)) return { ok: false, error: "The pages must be a list of page numbers." };
  const pages: number[] = [];
  for (const item of value) {
    const n = Number(item);
    if (!Number.isInteger(n) || n < 1 || n > pageCount) {
      return { ok: false, error: `Page ${String(item)} is not a page of this PDF (${pageCount} pages).` };
    }
    if (!pages.includes(n)) pages.push(n);
  }
  if (!pages.length) return { ok: false, error: "Choose at least one page to read." };
  pages.sort((a, b) => a - b);
  return { ok: true, pages };
}

/** A printed date as YYYY-MM-DD, or the error a person can read. */
function parseDateOnly(value: unknown): { ok: true; date: string | null } | { ok: false; error: string } {
  if (value == null || value === "") return { ok: true, date: null };
  const text = String(value).trim().slice(0, 40);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return { ok: false, error: "The printed date must read as YYYY-MM-DD, for example 2021-06-01." };
  }
  const d = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return { ok: false, error: "That printed date is not a real date." };
  return { ok: true, date: text };
}

/** "2016–2020 · 2WD · 1.0 petrol" — a catalogue version in plain words (owner rule: no frame or engine codes). */
export function plainVersionLabel(row: Record<string, unknown>): string {
  const from = row.production_start_year == null ? null : Number(row.production_start_year);
  const to = row.production_end_year == null ? null : Number(row.production_end_year);
  const years = from ? (to ? `${from}–${to}` : `${from}–`) : "";
  const driveRaw = String(row.drivetrain ?? "").toUpperCase();
  const drive = driveRaw.match(/\b(2WD|4WD|AWD|FWD|RWD)\b/)?.[1] ?? "";
  const words = `${String(row.engine_type ?? "")} ${String(row.catalog_trim ?? "")} ${String(row.trim_series ?? "")}`;
  // The engine type wins over a grade name: the C-HR hybrid carries the "G-T" grade (28 Nov) but is not a turbo.
  const hybrid = /hybrid/i.test(String(row.engine_type ?? ""));
  const turbo = !hybrid && /turbo|\bVET\b|-T\b|\bG-T\b/i.test(words);
  const size = row.engine_displacement_l ? Number(row.engine_displacement_l).toFixed(1) : "";
  const kind = hybrid ? "hybrid" : turbo ? "turbo" : "petrol";
  const engine = size ? `${size} ${kind}` : hybrid || turbo ? kind : "";
  // One family holds several models (Roomy, Tank, Thor, Justy): the model name keeps two "2016–2020 · 2WD" apart.
  const model = String(row.model ?? "").trim();
  return [model, years, drive, engine].filter(Boolean).join(" · ") || "This version";
}

/**
 * R9-4: every book's number of problems in ONE query over the health view (public.mm_book_health_problems). The list
 * never asks once per book — that is what the 3 Dec bulk walk taught us (no per-book loop on a list).
 */
async function bookProblemCounts(supabase: SupabaseClient, manualIds: unknown[]): Promise<Map<string, number>> {
  const ids = [...new Set(manualIds.map((id) => String(id ?? "")).filter(isUuid))];
  if (!ids.length) return new Map();
  const { data, error } = await supabase.rpc("mm_book_health_problems", { p_manual_ids: ids });
  if (error) throw error;
  return problemCountsByManual(data as Array<{ manual_id: string; problems: number | string | null }>);
}

async function plainFamilyVersions(
  supabase: SupabaseClient,
  families: string | string[],
  only?: { make?: unknown; model?: unknown; models?: unknown },
): Promise<Array<{ id: string; label: string; drivetrain: string | null; engine_code: string | null; engine_type: string | null; engine_displacement_cc: number | null; transmission: string | null; fuel_type: string | null; fuel_category: string | null; market: string | null; powertrain: string | null; chassis_code: string | null; platform_id: string | null; added_from: { id: string; title: string; market: string | null } | null }>> {
  const familyIds = [...new Set((Array.isArray(families) ? families : [families]).filter(isUuid))];
  const make = String(only?.make ?? "").trim();
  const model = String(only?.model ?? "").trim();
  // A book printed for several badges shows every badge's cars (BU-ENG-32), and one badge shows only its own.
  const wanted = [...new Set([...(Array.isArray(only?.models) ? only.models : []).map((m) => String(m ?? "").trim()), model].filter(Boolean))];
  if (!familyIds.length && !(make && wanted.length)) return [];
  // One scope (review §3.1): every version of the book's make + model(s), across all its families.
  let ids: string[] = [];
  if (!(make && wanted.length)) {
    const { data: kids, error: kidError } = await supabase.from("vehicle_platform").select("id").in("parent_id", familyIds);
    if (kidError) throw kidError;
    ids = [...familyIds, ...((kids ?? []) as Array<{ id: string }>).map((k) => String(k.id))];
  }
  const data: Array<Record<string, unknown>> = [];
  const scopes = make && wanted.length ? wanted.map((m) => ({ make, model: m })) : [{ make: "", model: "" }];
  for (const scope of scopes) {
    for (let from = 0; ; from += 500) {
      let query = carsForBooks(supabase, "id, make, model, production_start_year, production_end_year, drivetrain, engine_type, engine_code, catalog_trim, trim_series, engine_displacement_l, engine_displacement_cc, transmission, fuel_type, fuel_category, market, powertrain, chassis_code, platform_id, added_from_manual_id");
      query = scope.make ? query.ilike("make", scope.make).ilike("model", scope.model) : query.in("platform_id", ids);
      const { data: page, error } = await query
        .order("production_start_year", { ascending: true })
        .order("id", { ascending: true })
        .range(from, from + 499);
      if (error) throw error;
      data.push(...((page ?? []) as Array<Record<string, unknown>>));
      if (!page || page.length < 500) break;
    }
  }
  // Only the book's own vehicle(s): a badge twin in the same family has its own book.
  const same = (a: unknown, b: unknown) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
  const own = ((data ?? []) as Array<Record<string, unknown>>).filter((r) =>
    !make || (same(r.make, make) && wanted.some((m) => same(r.model, m))));
  // The book a car was added from (its own market is the likely answer when the car's market is asked).
  const fromIds = [...new Set(own.map((r) => r.added_from_manual_id).filter((v): v is string => isUuid(String(v ?? ""))).map(String))];
  const fromBooks = new Map<string, { id: string; title: string; market: string | null }>();
  if (fromIds.length) {
    const { data: books, error: bookError } = await supabase.from("maintenance_manual").select("id, title, market").in("id", fromIds);
    if (bookError) throw bookError;
    for (const b of (books ?? []) as Array<{ id: string; title: string; market: string | null }>) {
      fromBooks.set(String(b.id), { id: String(b.id), title: String(b.title ?? ""), market: b.market ?? null });
    }
  }
  return own.map((r) => ({
    id: String(r.id),
    label: plainVersionLabel(r),
    added_from: r.added_from_manual_id ? fromBooks.get(String(r.added_from_manual_id)) ?? null : null,
    drivetrain: r.drivetrain == null ? null : String(r.drivetrain),
    engine_code: r.engine_code == null ? null : String(r.engine_code),
    engine_type: r.engine_type == null ? null : String(r.engine_type),
    // R8-05b: the car's own size, so a value read from a page that names its engine (仕様：13G) is ticked on that car
    // here exactly as the server ticks it.
    engine_displacement_cc: r.engine_displacement_cc == null ? null : Number(r.engine_displacement_cc),
    transmission: r.transmission == null ? null : String(r.transmission),
    // The car's own fuel, so the check screen reads a fuel note exactly as the server does (BU-ENG-21).
    fuel_type: r.fuel_type == null ? null : String(r.fuel_type),
    fuel_category: r.fuel_category == null ? null : String(r.fuel_category),
    market: r.market == null ? null : String(r.market),
    // 74-31: the car's 型式, family and powertrain, so a book that prints a 型式 table can tick its own cars on the
    // check screen (without them every car read as "another car" and nothing was ticked).
    powertrain: r.powertrain == null ? null : String(r.powertrain),
    chassis_code: r.chassis_code == null ? null : String(r.chassis_code),
    platform_id: r.platform_id == null ? null : String(r.platform_id),
  }));
}

/**
 * The catalogue columns a car is copied from when the catalogue lacks the car a book describes: the body and the
 * engine fields `buildMissingVehicle` copies, and nothing it invents.
 */
const MAKE_CAR_COLUMNS =
  "id, platform_id, make, model, chassis_code, engine_code, engine_type, engine_displacement_l, engine_displacement_cc, engine_configuration, drivetrain, body_type, doors, fuel_type, fuel_category, transmission, vehicle_class, generation, generation_code, seating_capacity, fuel, powertrain, powertrain_status, status, catalog_trim, production_start_year, production_start_month, production_end_year, production_end_month, market";

/** A catalogue row with the two columns every car carries: its make and its model. */
type NamedCar = CatalogCar & { make: string; model: string };

/**
 * Every catalogue car of one make, page by page (no silent cap). A book's own name and engines are looked up across
 * the whole make because the catalogue may keep the very same car under another model name: the Regius Ace is its
 * Hiace (BU-ENG-34).
 */
async function carsOfMake(supabase: SupabaseClient, make: unknown): Promise<NamedCar[]> {
  const wanted = String(make ?? "").trim();
  if (!wanted) return [];
  const out: NamedCar[] = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await carsForBooks(supabase, MAKE_CAR_COLUMNS)
      .ilike("make", wanted)
      .order("id", { ascending: true })
      .range(from, from + 499);
    if (error) throw error;
    out.push(
      ...((data ?? []) as NamedCar[]).filter(
        (car) => String(car.make ?? "").trim().toLowerCase() === wanted.toLowerCase() && car.model,
      ),
    );
    if (!data || data.length < 500) break;
  }
  return out;
}

/**
 * A family and every platform under it (a car's own row may hang off a child platform): the ids a catalogue car can
 * carry when it belongs to the book's family.
 */
async function platformIdsUnder(supabase: SupabaseClient, families: string[]): Promise<string[]> {
  const ids = [...new Set(families.filter(isUuid))];
  if (!ids.length) return [];
  const { data: kids, error } = await supabase.from("vehicle_platform").select("id").in("parent_id", ids);
  if (error) throw error;
  return [...ids, ...((kids ?? []) as Array<{ id: string }>).map((k) => String(k.id))];
}

/**
 * The make and model a book is saved with (BU-ENG-34). The manual is the law, so this never refuses a book: the
 * catalogue's own spelling when a car of the book's families already carries the book's name (the two-badge rule
 * stays exactly as it was), else the catalogue's spelling of that name anywhere in the make — a Regius Ace book
 * matched to the Hiace family is still saved as the catalogue's "Regiusace" — else the book's own words. Null only
 * when the book names no make and no model and its families name no car either: that is an unread cover, not a
 * catalogue disagreement.
 */
async function bookVehicle(
  supabase: SupabaseClient,
  families: string[],
  make: unknown,
  model: unknown,
  printed?: { codes?: unknown; engines?: unknown },
): Promise<{ make: string; model: string; models: string[] | null } | null> {
  const ids = [...new Set(families.filter(isUuid))];
  const bookMake = String(make ?? "").trim();
  const bookModel = String(model ?? "").trim();
  if (!ids.length && !(bookMake && bookModel)) return null;
  const list: Array<{ make: string | null; model: string | null }> = [];
  if (ids.length) {
    const { data: kids, error: kidError } = await supabase.from("vehicle_platform").select("id").in("parent_id", ids);
    if (kidError) throw kidError;
    const all = [...ids, ...((kids ?? []) as Array<{ id: string }>).map((k) => String(k.id))];
    const { data: cars, error } = await carsForBooks(supabase, "make, model").in("platform_id", all).limit(500);
    if (error) throw error;
    list.push(...((cars ?? []) as Array<{ make: string | null; model: string | null }>).filter((c) => c.make && c.model));
  }
  const low = (v: unknown) => String(v ?? "").trim().toLowerCase();
  if (bookMake && bookModel) {
    // Same name rule as the family match (BU-ENG-07): "Probox Van & Wagon" is the catalogue's "Probox", and each badge
    // a twin book prints ("Lite Ace / Town Ace") is its own catalogue car (BU-ENG-32).
    const hits = carsByBookName(list.filter((c) => low(c.make) === low(bookMake)), bookModel);
    if (hits.length) {
      const models = [...new Set(hits.map((hit) => String(hit.model)))];
      return { make: String(hits[0].make), model: models[0], models: models.length > 1 ? models : null };
    }
    // None of these families has a car of that name: the catalogue's spelling of the name anywhere in the make, so the
    // book is saved as the car the catalogue already knows (never a second name for the same car).
    const spelling = await carsOfMake(supabase, bookMake).catch(() => [] as NamedCar[]);
    const known = carsByBookName(spelling, bookModel)[0];
    if (known) return { make: String(known.make), model: String(known.model), models: null };
    // BU-ENG-60: the same car under another model name. A book that prints a 型式 code and an engine names the
    // catalogue's car with that make + code + engine whatever name either side uses — Toyota prints the plug-in RAV4
    // as "RAV4 PHV" (2020 book) and "RAV4" (2022 book). The book keeps the catalogue's model and its own name becomes
    // a badge twin, so the two books fill one car and the library shows both names (BU-ENG-32).
    const codes = new Set(
      (Array.isArray(printed?.codes) ? printed.codes : []).map((code) => String(code ?? "").trim().toUpperCase()).filter(Boolean),
    );
    const engines = new Set(
      (Array.isArray(printed?.engines) ? printed.engines : []).map((code) => String(code ?? "").trim().toUpperCase()).filter(Boolean),
    );
    if (codes.size && engines.size) {
      // The same model line only: `RAV4` / `RAV4 PHV` are one car; `Probox` / `Succeed` share the code and engine but
      // are different nameplates with their own catalogue rows (BU-ENG-32), so a Succeed book never lands on the Probox.
      const line = (value: unknown) => String(value ?? "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
      const sameLine = (a: unknown, b: unknown) => {
        const left = line(a);
        const right = line(b);
        if (!left || !right) return false;
        return left === right || left.startsWith(`${right} `) || right.startsWith(`${left} `);
      };
      const sameCar = spelling.filter(
        (car) =>
          car.model &&
          low(car.make) === low(bookMake) &&
          sameLine(car.model, bookModel) &&
          codes.has(String(car.chassis_code ?? "").trim().toUpperCase()) &&
          engines.has(String(car.engine_code ?? "").trim().toUpperCase()),
      );
      if (sameCar.length) {
        const start = (car: NamedCar) => {
          const year = Number(car.production_start_year);
          if (!Number.isFinite(year) || year <= 0) return Number.POSITIVE_INFINITY;
          const month = Number(car.production_start_month);
          return year * 12 + (Number.isFinite(month) && month >= 1 && month <= 12 ? month : 1);
        };
        const car = sameCar.sort((a, b) => start(a) - start(b) || String(a.id).localeCompare(String(b.id)))[0];
        const names = [bookModel, String(car.model)].filter(Boolean);
        const unique = names.filter((name, index) => names.findIndex((other) => low(other) === low(name)) === index);
        return { make: String(car.make), model: String(car.model), models: unique.length > 1 ? unique : null };
      }
    }
    // The catalogue has no car of this name at all: the book's own words are the truth, and the missing car the book
    // names is offered by the book's own missing-vehicle flow once its pages are read.
    return { make: bookMake, model: bookModel, models: null };
  }
  const main = (await familyNames(supabase, [ids[0]])).get(ids[0]);
  return main?.make && main.model ? { make: main.make, model: main.model, models: null } : null;
}

/** Every book on file that covers a car of one maker, page by page (no silent cap). */
async function booksOnCars(supabase: SupabaseClient, make: string): Promise<CarBook[]> {
  const out: CarBook[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.rpc("mm_books_on_cars", { p_make: make }).order("car_id").order("manual_id").range(from, from + 999);
    if (error) throw error;
    out.push(...((data ?? []) as CarBook[]));
    if (!data || data.length < 1000) return out;
  }
}

/**
 * Every version of the cars a two-name booklet names, judged by the booklet's date; for a schedule that names no car, the
 * maker's cars whose owner's manual is on file. Null for a one-name book. The identify answer, the preview and the upload
 * all ask this one function, so they can never disagree.
 */
async function carChoicesFor(
  supabase: SupabaseClient,
  book: {
    make: unknown; model: unknown; first_edition_date: unknown; printed_date: unknown; model_codes: unknown; engine_codes: unknown;
    names_no_car?: unknown; powertrain?: unknown; listed?: unknown; picked?: unknown;
  },
): Promise<CarChoices | null> {
  const picked = pickedModelIn(book.picked);
  if (picked) return pickedChoicesOf({ cars: await carsOfMake(supabase, picked.make), picked });
  const make = String(book.make ?? "").trim();
  const model = String(book.model ?? "").trim();
  if (make && !model && book.names_no_car === true) {
    const makes = makesOfBooklet(make);
    return manualChoicesOf({
      cars: (await Promise.all(makes.map((one) => carsOfMake(supabase, one)))).flat(),
      books: (await Promise.all(makes.map((one) => booksOnCars(supabase, one)))).flat(),
      printedDate: book.printed_date == null ? null : String(book.printed_date),
      powertrain: book.powertrain === "ice" || book.powertrain === "hev" ? book.powertrain : null,
    });
  }
  if (!make || badgeNames(model).length < 2) return null;
  const list = (value: unknown) => (Array.isArray(value) ? value.map((one) => String(one ?? "")) : []);
  return carChoicesOf({
    cars: await carsOfMake(supabase, make),
    model,
    dates: {
      first_edition_date: book.first_edition_date == null ? null : String(book.first_edition_date),
      printed_date: book.printed_date == null ? null : String(book.printed_date),
    },
    modelCodes: list(book.model_codes),
    engineCodes: list(book.engine_codes),
    listed: listedCarsIn(book.listed),
  });
}

/** The maker's list as the browser sends it back; anything that is not one is read as "no list". */
function listedCarsIn(value: unknown): ListedCar[] | null {
  if (!Array.isArray(value)) return null;
  const at = (one: unknown) => (typeof one === "number" && Number.isInteger(one) ? one : null);
  const out = value.slice(0, 60).map((one) => ({ code: String(one?.code ?? "").trim().toUpperCase(), from: at(one?.from), until: at(one?.until) }))
    .filter((one) => /^[A-Z0-9]{3,12}$/.test(one.code));
  return out.length ? out : null;
}

/** The codes the maker's own list gave this note when it was read; null when the note is not on a list. */
function listedCodesIn(answer: unknown): string[] | null {
  const codes = (answer as { listed_codes?: unknown } | null | undefined)?.listed_codes;
  if (!Array.isArray(codes)) return null;
  const out = [...new Set(codes.map((code) => String(code ?? "").trim().toUpperCase()).filter((code) => /^[A-Z0-9]{3,12}$/.test(code)))].slice(0, 40);
  return out.length ? out : null;
}

/** The make, the model and every printed name a two-name booklet is saved with. */
function savedCarOf(chosen: ResolvedChoice): { make: string; model: string; models: string[] | null } {
  return { make: chosen.make, model: chosen.model, models: chosen.models.length > 1 ? chosen.models : null };
}

/** The versions the owner confirmed, checked again and turned into what the book is saved with. Null: not sent. */
async function confirmedCarsOf(
  supabase: SupabaseClient,
  body: Record<string, unknown>,
  market: string,
  actor: string | null,
): Promise<{ ok: true; value: ResolvedChoice } | { ok: false; error: string } | null> {
  if (!Array.isArray(body.confirmed_car_ids)) return null;
  // The booklet's own words, exactly as identify judged them: the same dates, codes and engines.
  const answer = body.identify_answer as { car_choices?: { asked?: Record<string, unknown> } } | null | undefined;
  // A page that sends no identify answer is judged by what the booklet's own fields say, never by "no date".
  const asked = answer?.car_choices?.asked ??
    { printed_date: body.printed_date, model_codes: body.model_codes, engine_codes: body.engine_codes };
  if (asked.names_no_car === true && toDocType(body.doc_type) !== "schedule") {
    return { ok: false, error: "Only a service schedule can be added for cars it does not name. Change what this is, or remove this file." };
  }
  const choices = await carChoicesFor(supabase, {
    names_no_car: asked.names_no_car,
    powertrain: asked.powertrain,
    make: body.make,
    model: body.model,
    first_edition_date: asked.first_edition_date,
    printed_date: asked.printed_date,
    model_codes: asked.model_codes,
    engine_codes: asked.engine_codes,
    listed: asked.listed,
    picked: asked.picked,
  });
  const added = Array.isArray(body.added_car_ids) ? body.added_car_ids.map(String) : [];
  const platformIds = [...new Set((choices?.cars ?? []).map((car) => String(car.platform_id ?? "")).filter(isUuid))];
  const familyOf = new Map<string, string>();
  if (platformIds.length) {
    const { data, error } = await supabase.from("vehicle_platform").select("id, parent_id").in("id", platformIds);
    if (error) throw error;
    for (const row of (data ?? []) as Array<{ id: string; parent_id: string | null }>) {
      familyOf.set(String(row.id), String(row.parent_id ?? row.id));
    }
  }
  return resolveCarChoice({
    choices,
    market,
    // A car this booklet itself just added to the catalogue is one of its cars: it was not there to be ticked.
    // Only for the book's own country, as for every other version.
    confirmed: [
      ...body.confirmed_car_ids,
      // Cars chosen by hand are exactly the ticked ones, so an added one is listed and ticked like any other.
      ...(choices?.basis === "picked" ? [] : choices?.cars ?? []).filter((car) => added.includes(car.id) && car.can_tick && car.market === toMarket(market)).map((car) => car.id),
    ],
    mainPlatformId: String(body.platform_id ?? "").trim(),
    familyOf,
    actor,
  });
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function monthYear(y: number | null, m: number | null): string {
  if (y == null) return "now";
  return m != null && m >= 1 && m <= 12 ? `${MONTH_NAMES[m - 1]} ${y}` : String(y);
}

/** Per waiting value of a book: the cars a newer edition (same market) already gives that figure for, and its title. */
async function supersededOf(supabase: SupabaseClient, manualId: string): Promise<Record<string, { title: string; cars: string[] }>> {
  const { data, error } = await supabase.rpc("mm_superseded_cars", { p_manual_id: manualId });
  if (error) throw error;
  const out: Record<string, { title: string; cars: string[] }> = {};
  for (const r of (data ?? []) as Array<{ spec_id: string; car_id: string; newer_title: string }>) {
    const cur = out[String(r.spec_id)] ?? { title: String(r.newer_title), cars: [] };
    cur.cars.push(String(r.car_id));
    out[String(r.spec_id)] = cur;
  }
  return out;
}

/**
 * The engines the book's own cars have (code, words, size, fuel, how many cars), for the upload form's engine
 * question: only the matched families, built inside the book's dates, sold in its country
 * (maintenance_manual_engines.ts). `models` is for a book printed for badge twins: the question is over every badge
 * the book names (BU-ENG-32), never one badge alone. Exported for its test: `litres` and `fuel` must come from the car.
 */
export async function modelEngines(
  supabase: SupabaseClient,
  families: Array<{ platform_id: string; make?: string | null; model?: string | null }>,
  scope: { market: string | null; year_from: number | null; year_to: number | null; month_from: number | null; month_to: number | null },
  models?: string[] | null,
): Promise<OfferedEngine[]> {
  const first = families[0];
  if (!first?.make || !first?.model) return [];
  const familyIds = [...new Set(families.map((f) => f.platform_id).filter(Boolean))];
  const { data: children, error: childError } = await supabase.from("vehicle_platform").select("id").in("parent_id", familyIds);
  if (childError) throw childError;
  const platformIds = [...familyIds, ...((children ?? []) as Array<{ id: string }>).map((c) => String(c.id))];
  const same = (a: unknown, b: unknown) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
  const wanted = [...new Set([...(models ?? []).map((m) => String(m ?? "").trim()), String(first.model).trim()].filter(Boolean))];
  const rows: Array<Record<string, unknown>> = [];
  for (const model of wanted) {
    for (let from = 0; ; from += 500) {
      const { data, error } = await carsForBooks(supabase, "id, make, model, platform_id, chassis_code, engine_code, engine_type, engine_displacement_l, fuel_type, market, production_start_year, production_end_year, production_start_month, production_end_month")
        .ilike("make", String(first.make))
        .ilike("model", model)
        .order("id", { ascending: true })
        .range(from, from + 499);
      if (error) throw error;
      rows.push(...((data ?? []) as Array<Record<string, unknown>>));
      if (!data || data.length < 500) break;
    }
  }
  const cars: EngineCar[] = rows
    .filter((r) => same(r.make, first.make) && wanted.some((model) => same(r.model, model)))
    .map(engineCarFromRow);
  return bookEngines(cars, {
    platformIds,
    market: scope.market,
    yearFrom: scope.year_from,
    yearTo: scope.year_to,
    monthFrom: scope.month_from,
    monthTo: scope.month_to,
  });
}

/**
 * The one engine every car of the book's own families offers, or null when they offer none or more than one
 * (BU-ENG-22). One engine is settled by the cars themselves, so the book is saved with it even when the client
 * did not send it. Placement reads a wider scope — every car of the make and model in the book's dates, where
 * several engines can exist — and would otherwise wait for an answer the book already has.
 */
export function oneEngineOf(engines: Array<{ code?: string | null }>): string | null {
  const codes = [...new Set(engines.map((engine) => String(engine.code ?? "").trim()).filter(Boolean))];
  return codes.length === 1 ? codes[0] : null;
}

/** Every catalogue car of the book's make and model (or of its own families under a shorter model name), and the ones built inside the book's dates. */
async function bookCars(
  supabase: SupabaseClient,
  row: Record<string, unknown>,
): Promise<{ all: CatalogCar[]; inRun: CatalogCar[] }> {
  if (!row.make || !row.model) return { all: [], inRun: [] };
  // No silent cap (review 3.6): read page by page.
  const all: CatalogCar[] = [];
  const same = (a: unknown, b: unknown) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
  for (let from = 0; ; from += 500) {
    const { data, error } = await carsForBooks(supabase, "*")
      .ilike("make", String(row.make))
      .ilike("model", String(row.model))
      .order("production_start_year", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + 499);
    if (error) throw error;
    all.push(...((data ?? []) as CatalogCar[]).filter((car) => same(car.make, row.make) && same(car.model, row.model)));
    if (!data || data.length < 500) break;
  }
  // 8 Dec 2026: a car of the book's own families whose model name is part of the book's ("Yaris" in "GR Yaris",
  // "Camry" in "Camry Hybrid", "HiAce" in "HiAce Commuter") is the book's car too, as placement already reads it.
  // Otherwise such a book looked carless and the final checker offered to add a copy of a car that already exists
  // (GR Yaris G16E-GTS). Another badge on the family (a Regius Ace book on the Hiace family) keeps its own cars.
  const words = (v: unknown) => String(v ?? "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const bookWords = new Set(words(row.model));
  const partOfBookModel = (car: CatalogCar) => {
    const carWords = words(car.model);
    return carWords.length > 0 && carWords.every((w) => bookWords.has(w));
  };
  const familyIds = await platformIdsUnder(supabase, familiesOf(row)).catch(() => [] as string[]);
  if (familyIds.length) {
    const seen = new Set(all.map((car) => String(car.id)));
    for (let from = 0; ; from += 500) {
      const { data, error } = await carsForBooks(supabase, "*")
        .in("platform_id", familyIds)
        .order("production_start_year", { ascending: true })
        .order("id", { ascending: true })
        .range(from, from + 499);
      if (error) throw error;
      for (const car of (data ?? []) as CatalogCar[]) {
        if (!seen.has(String(car.id)) && same(car.make, row.make) && partOfBookModel(car)) {
          seen.add(String(car.id));
          all.push(car);
        }
      }
      if (!data || data.length < 500) break;
    }
  }
  const num = (v: unknown) => (v == null ? null : Number(v));
  const inRunIds = new Set(versionsInYears(all.map(toSpecVersion), num(row.year_from), num(row.year_to), num(row.month_from), num(row.month_to)).map((v) => v.id));
  // versionsInYears keeps everything when nothing overlaps; a book's dates that match no car keep none here.
  const at = (y: number, m: number | null, end: boolean) => y * 12 + ((m != null && m >= 1 && m <= 12 ? m : end ? 12 : 1) - 1);
  const overlaps = (car: CatalogCar) => {
    if (row.year_from == null) return true;
    const start = at(Number(car.production_start_year ?? 0), num(car.production_start_month), false);
    const end = car.production_end_year == null ? Infinity : at(Number(car.production_end_year), num(car.production_end_month), true);
    const docStart = at(Number(row.year_from), num(row.month_from), false);
    const docEnd = row.year_to == null ? Infinity : at(Number(row.year_to), num(row.month_to), true);
    return start <= docEnd && end >= docStart;
  };
  const limit = scopeLimitOf(row);
  const joined = limit.onlyCars ? await joinedCopiesOf(supabase, limit.onlyCars) : new Map<string, string[]>();
  const allowed = (car: CatalogCar) => withinLimit(limit, String(car.id), joined.get(String(car.id)));
  return { all, inRun: all.filter((car) => inRunIds.has(String(car.id)) && overlaps(car) && allowed(car)) };
}

/**
 * Adds the version a book describes to Dominion's car catalogue and puts the book's values that fit it on it (the
 * "Add" button on the book page, and Plan G2's final checker, 8 Dec 2026). `actor` is null when Roam adds it itself.
 */
export async function addBookVehicle(
  supabase: SupabaseClient,
  row: Record<string, unknown>,
  proposal: MissingProposal,
  actor: string | null,
): Promise<{ carId: string; written: number; waiting: number; failures: string[]; message: string }> {
  const id = String(row.id);
  if (!proposal.platform_id) throw new Error("Roam could not tell which model family the vehicle belongs to.");
  // 1. The new catalogue version, from the book.
  // A vehicle created from a manual is verified from the start.
  const carRow: Record<string, unknown> = { ...proposal.preview, platform_id: proposal.platform_id, added_from_manual_id: id };
  // The car the book describes is sold in the book's market (market design §6, review 7.1).
  const bookMarket = toMarket(row.market);
  if (bookMarket) {
    carRow.market = bookMarket;
    carRow.market_source = "manual";
    carRow.market_evidence = `Added from ${String(row.title ?? "the manual")}`;
    carRow.market_set_by = actor;
    carRow.market_set_at = new Date().toISOString();
  }
  stampCatalogProvenance(carRow, { userId: actor, source: "manual", isCreate: true });
  carRow.updated_at = new Date().toISOString();
  const { data: inserted, error: insertError } = await supabase.from("vehicle_catalog").insert(carRow).select("id").single();
  if (insertError) throw insertError;
  const carId = String((inserted as { id: string }).id);
  invalidateCatalogExistenceCache(carId);
  await supabase.rpc("apply_vehicle_catalog_links", { p_vehicle_id: carId });

  // A new family for a missing drivetrain is covered by the book too.
  if (!familiesOf(row).includes(proposal.platform_id)) {
    const { data: fam } = await supabase.from("vehicle_platform").select("id, parent_id").eq("id", proposal.platform_id).maybeSingle();
    const familyId = String((fam as { parent_id?: string | null; id?: string } | null)?.parent_id ?? proposal.platform_id);
    if (!familiesOf(row).includes(familyId)) {
      const extra = [...familiesOf(row).filter((f) => f !== String(row.platform_id)), familyId];
      await supabase.from("maintenance_manual").update({ extra_platform_ids: extra }).eq("id", id);
    }
  }

  // 2. The book's values that fit the new car go on it: the ones that named it, and the ones with no remark.
  const newVersion = toSpecVersion({ ...proposal.preview, id: carId });
  const cars = await bookCars(supabase, row);
  const versions = [...cars.inRun.filter((car) => String(car.id) !== carId).map(toSpecVersion), newVersion];
  const { data: specs, error: specError } = await supabase
    .from("maintenance_manual_spec_row")
    // R8-05b: the row's own page, so a value read from a `仕様：13G` page goes on the 1,317 cc car only.
    .select("id, kind, key, value, applies_to, evidence_page, status, version_ids, verified_by, draft_note")
    .eq("manual_id", id)
    .in("status", ["draft", "active"]);
  if (specError) throw specError;
  let waiting = 0;
  let written = 0;
  const failures: string[] = [];
  const bookRowLikes = ((specs ?? []) as Array<{ kind: string; key: string; value: unknown; applies_to: string | null }>).map((s) => ({
    kind: s.kind,
    key: s.key,
    appliesTo: s.applies_to,
    value: s.value,
  }));
  for (const s of (specs ?? []) as Array<{ id: string; kind: string; key: string; value: unknown; applies_to: string | null; evidence_page: number | null; status: string; version_ids: string[] | null; verified_by: string | null; draft_note: string | null }>) {
    const tick = placeRow({ kind: s.kind, key: s.key, appliesTo: s.applies_to, value: s.value, evidencePage: s.evidence_page }, versions, placeBookOf(row), bookRowLikes);
    if (!tick.ids.includes(carId)) continue;
    const ids = [...new Set([...(s.version_ids ?? []), carId])];
    if (s.status === "draft") {
      // The car the value was waiting for now exists: it is placed by the page's own words, so it is sure and
      // its "this family has no … version" note no longer applies (other notes stay — review 7.5).
      const kept = keptNotes(s.draft_note);
      const settle = tick.resolved ? { confidence: "likely", draft_note: kept.length ? kept.join(" ") : null } : {};
      const { error: e } = await supabase.from("maintenance_manual_spec_row").update({ version_ids: ids, ...settle }).eq("id", s.id).eq("status", "draft");
      if (e) failures.push(plain(e));
      else waiting += 1;
      continue;
    }
    // Approved before: the reading was already confirmed, so it is written to the new car as well.
    const { error: back } = await supabase.from("maintenance_manual_spec_row").update({ status: "draft" }).eq("id", s.id).eq("status", "active");
    if (back) {
      failures.push(plain(back));
      continue;
    }
    const { data: approveOut, error: approveError } = await supabase.rpc("maintenance_manual_spec_approve", {
      p_spec_id: s.id,
      p_version_ids: [carId],
      p_actor: s.verified_by ?? actor,
    });
    // CR-06: the database skips a refused car and says why instead of failing the call.
    const refusedCar = ((approveOut ?? []) as Array<Record<string, unknown>>).find((w) => w.refused_reason != null);
    if (approveError || refusedCar) {
      await supabase.from("maintenance_manual_spec_row").update({ status: "active" }).eq("id", s.id);
      failures.push(approveError ? plain(approveError) : `that car was refused: ${String(refusedCar?.refused_reason ?? "")}`);
      continue;
    }
    await supabase.from("maintenance_manual_spec_row").update({ version_ids: ids }).eq("id", s.id);
    written += 1;
  }
  return {
    carId,
    written,
    waiting,
    failures,
    message: `Added ${proposal.title} (built ${proposal.built}) to the catalogue. ${written} approved value${written === 1 ? " was" : "s were"} written to it${waiting ? ` and ${waiting} waiting value${waiting === 1 ? " is" : "s are"} ticked on it` : ""}.`,
  };
}

export type MissingProposal = MissingVehicle & {
  title: string;
  built: string;
  preview: Record<string, unknown>;
  platform_id: string | null;
  based_on: string | null;
  engine_from: string | null;
};

/**
 * The vehicles this book describes that the catalogue is missing, each with the new version ready to add (BU-ENG-34).
 * The manual is the law: when the catalogue has no car of the book's model inside its dates, the book's own pages
 * still name its cars, so the missing cars are offered from the make's own catalogue rows — the very same car under
 * its other name (the Regius Ace's 1TR-FE is the Hiace TRH200V), never a copy of the book's other car's chassis.
 */
export async function missingVehiclesOf(
  supabase: SupabaseClient,
  row: Record<string, unknown>,
  opts: { countNoCar?: boolean } = {},
): Promise<MissingProposal[]> {
  if (!row.make || !row.model || row.year_from == null) return [];
  const { data: specRows, error } = await supabase
    .from("maintenance_manual_spec_row")
    .select("id, key, kind, value, applies_to, status, evidence_page, set_aside_kind")
    .eq("manual_id", String(row.id));
  if (error) throw error;
  // Plan G2 (8 Dec 2026): a value the final checker set aside as "no car in Dominion's catalogue" still names the
  // version the book prints, so it counts when the checker asks which versions to add.
  const specs = ((specRows ?? []) as Array<Record<string, unknown>>).map((s) =>
    opts.countNoCar && s.status === "rejected" && s.set_aside_kind === "no_car" ? { ...s, status: "draft" } : s
  );
  // A maintenance note's schedule rules name versions too ("Engine oil (Turbo)").
  const { data: rules, error: ruleError } = await supabase
    .from("maintenance_task_templates")
    .select("id, task_code, task_name, status, evidence_page, applies_to")
    .eq("manual_id", String(row.id))
    .is("archived_at", null)
    .in("status", ["draft", "needs_checking", "active"]);
  if (ruleError) throw ruleError;
  const ruleRows = ((rules ?? []) as Array<{ id: string; task_code: string | null; task_name: string; status: string; evidence_page: number | null; applies_to: string | null }>)
    .map((r) => ({
      id: r.id,
      key: String(r.task_code ?? r.task_name),
      kind: "rule",
      // The remark in its own column (10.6); rules saved before 29 Nov keep it in brackets in the name.
      applies_to: r.applies_to ?? ruleRemark(r.task_name),
      status: r.status === "needs_checking" ? "draft" : r.status,
      evidence_page: r.evidence_page,
    }));
  const cars = await bookCars(supabase, row);
  const rowsOfBook: Array<{ id: string; key: string; kind: string; value?: unknown; applies_to: string | null; status: string; evidence_page: number | null }> = [
    ...((specs ?? []) as Array<{ id: string; key: string; kind: string; value: unknown; applies_to: string | null; status: string; evidence_page: number | null }>),
    ...ruleRows,
  ];
  const gaps = findMissingVehicles(rowsOfBook, cars.inRun.map(toSpecVersion), placeBookOf(row));
  // The engines the book says it is for that no car of its model inside its dates has (BU-ENG-34): the cover itself
  // names the car the catalogue is missing, so the car is offered even before a page is read. A code a car of the
  // model has is never a gap, and a gap the book's own values already name keeps their pages.
  const compactCode = (v: unknown) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const haveEngine = new Set(cars.inRun.map((car) => compactCode(car.engine_code)).filter(Boolean));
  for (const code of placeBookOf(row).engineCodes ?? []) {
    const key = String(code ?? "").trim().toUpperCase();
    if (!key || haveEngine.has(compactCode(key)) || gaps.some((gap) => gap.key === key)) continue;
    const named = rowsOfBook.filter((one) =>
      one.status !== "rejected" &&
      printedEngineCodes(placingRemark(one.kind, one.key, one.applies_to, one.value)).some((printed) => compactCode(printed) === compactCode(key))
    );
    gaps.push({
      key,
      kind: "engine",
      spec_ids: named.map((one) => one.id),
      pages: [...new Set(named.map((one) => one.evidence_page).filter((page): page is number => page != null))].sort((a, b) => a - b),
    });
  }
  if (!gaps.length) return [];
  const siblings = await siblingFamilies(supabase, String(row.platform_id ?? ""), String(row.file_sha256 ?? ""), familiesOf(row)).catch(() => []);
  const run = {
    year_from: Number(row.year_from),
    month_from: row.month_from == null ? null : Number(row.month_from),
    year_to: row.year_to == null ? null : Number(row.year_to),
    month_to: row.month_to == null ? null : Number(row.month_to),
  };
  const make = String(row.make);
  // The make's own catalogue rows are read once, and only when the book names an engine the catalogue's cars of the
  // book's model do not have: the same engine is sold in other cars, and the one that is this car must be chosen by
  // `bestEngineCar`, never by "the first row".
  const bookFamilies = familiesOf(row);
  const familyPlatforms = await platformIdsUnder(supabase, bookFamilies).catch(() => bookFamilies);
  const makeCars = gaps.some((gap) => gap.kind === "engine") ? await carsOfMake(supabase, make).catch(() => [] as CatalogCar[]) : [];
  const proposals: MissingProposal[] = [];
  for (const gap of gaps) {
    const family = gap.kind === "drivetrain"
      ? siblings.find((f) => String(f.drivetrain ?? "").toUpperCase() === gap.key)?.platform_id ?? null
      : null;
    const engineCar = gap.kind === "engine"
      ? bestEngineCar(makeCars, {
          engine: gap.key,
          model: String(row.model),
          platformIds: familyPlatforms,
          chassisCodes: cars.all.map((car) => String(car.chassis_code ?? "")).filter(Boolean),
          market: row.market == null ? null : String(row.market),
          yearFrom: run.year_from,
          yearTo: run.year_to,
        })
      : null;
    const built = buildMissingVehicle({
      missing: gap,
      make,
      model: String(row.model),
      run,
      inRun: cars.inRun,
      allOfModel: cars.all,
      engineCars: engineCar ? [engineCar] : [],
      drivetrainFamily: family,
      bookEngineCodes: placeBookOf(row).engineCodes,
      // BU-ENG-41: the car this proposal adds carries the powertrain the book proves.
      bookPowertrain: row.powertrain == null ? null : String(row.powertrain),
      // 8 Dec: the engine size the gap's own pages are for picks the car to copy (a Fit MT on 1,496 cc pages).
      pageEngineCc: gapPageEngineCc(row.page_engine_cc, gap.pages),
    });
    // A car no family can hold is never offered: the owner would get a button that can never work.
    if (!built.platform_id) continue;
    proposals.push({
      ...gap,
      title: gap.kind === "gearbox"
        ? `${row.make} ${row.model} with a ${gap.key === "CVT" ? "CVT" : gap.key.toLowerCase()}`
        : `${row.make} ${row.model} ${gap.kind === "turbo" ? "turbo" : gap.key}`,
      built: `${monthYear(run.year_from, run.month_from)} – ${monthYear(run.year_to, run.month_to)}`,
      preview: built.row,
      platform_id: built.platform_id,
      based_on: built.based_on,
      engine_from: built.engine_from,
    });
  }
  return proposals;
}

/**
 * A book waiting for the owner with nothing left to decide (no value or rule waiting, no page being read, something
 * approved) is checked. Approving specs never moved it on before, so a fully approved book still said "waiting".
 */
async function finishIfDone(supabase: SupabaseClient, manualId: string, actor: string | null): Promise<boolean> {
  if (!isUuid(manualId)) return false;
  const count = async (q: PromiseLike<{ count: number | null; error: unknown }>) => {
    const { count: n, error } = await q;
    if (error) throw error;
    return n ?? 0;
  };
  const [specsLeft, rulesLeft, pagesOpen, specsDone, rulesDone] = await Promise.all([
    // Step 5c item 1: a draft that is set aside (an older edition, or the same lamp printed twice) is decided. It does
    // not keep the book in front of the owner; it stays in the book as evidence.
    count(supabase
      .from("maintenance_manual_spec_row")
      .select("id", { count: "exact", head: true })
      .eq("manual_id", manualId)
      .eq("status", "draft")
      .or("set_aside_kind.is.null,set_aside_kind.not.in.(newer_edition,duplicate)")),
    count(supabase.from("maintenance_task_templates").select("id", { count: "exact", head: true }).eq("manual_id", manualId).is("archived_at", null).in("status", ["draft", "needs_checking"])),
    count(supabase.from("maintenance_manual_page_job").select("id", { count: "exact", head: true }).eq("manual_id", manualId).in("status", ["queued", "reading"])),
    count(supabase.from("maintenance_manual_spec_row").select("id", { count: "exact", head: true }).eq("manual_id", manualId).eq("status", "active")),
    count(supabase.from("maintenance_task_templates").select("id", { count: "exact", head: true }).eq("manual_id", manualId).is("archived_at", null).eq("status", "active")),
  ]);
  // A value set aside is decided too, so a book whose only drafts are set aside can be checked (item 1).
  const { count: specsSetAside, error: setAsideError } = await supabase
    .from("maintenance_manual_spec_row")
    .select("id", { count: "exact", head: true })
    .eq("manual_id", manualId)
    .eq("status", "draft")
    .in("set_aside_kind", ["newer_edition", "duplicate"]);
  if (setAsideError) throw setAsideError;
  const decidedCount = specsDone + rulesDone + (specsSetAside ?? 0);
  if (specsLeft || rulesLeft || pagesOpen || !decidedCount) return false;
  const { data, error } = await supabase
    .from("maintenance_manual")
    .update({ status: "checked", checked_by: actor && isUuid(actor) ? actor : null, checked_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", manualId)
    .eq("status", "waiting_check")
    .select("id");
  if (error) throw error;
  return (data ?? []).length > 0;
}

/**
 * The other model families of the same car (the Roomy 2WD M900 has the 4WD M910). The manual is the law: a 4WD figure
 * in a 2WD family is not wrong, the document belongs on the 4WD family too. Each one says whether it already has
 * this document (same file).
 */
async function siblingFamilies(
  supabase: SupabaseClient,
  platformId: string,
  fileSha: string,
  linked: string[] = [],
): Promise<Array<{ platform_id: string; name: string; drivetrain: string | null; has_document: boolean }>> {
  if (!isUuid(platformId)) return [];
  const own = (await familyNames(supabase, [platformId])).get(platformId);
  if (!own?.make || !own.model) return [];
  const { data: cars, error } = await carsForBooks(supabase, "platform_id")
    .eq("make", own.make)
    .eq("model", own.model)
    .not("platform_id", "is", null)
    .limit(500);
  if (error) throw error;
  const platformIds = [...new Set(((cars ?? []) as Array<{ platform_id: string }>).map((c) => String(c.platform_id)))];
  if (!platformIds.length) return [];
  const { data: plats, error: platError } = await supabase.from("vehicle_platform").select("id, parent_id").in("id", platformIds);
  if (platError) throw platError;
  const familyIds = [...new Set(((plats ?? []) as Array<{ id: string; parent_id: string | null }>).map((x) => String(x.parent_id ?? x.id)))]
    .filter((id) => id !== platformId);
  if (!familyIds.length) return [];
  const names = await familyNames(supabase, familyIds);
  const { data: copies } = await supabase
    .from("maintenance_manual")
    .select("platform_id")
    .eq("file_sha256", fileSha)
    .in("platform_id", familyIds);
  // A family has the document when the book is linked to it, or (before one book, one check) holds its own copy.
  const has = new Set([...linked, ...((copies ?? []) as Array<{ platform_id: string }>).map((c) => String(c.platform_id))]);
  return familyIds
    // Only families whose main car is this model (a Corolla car in the Axio family does not make it a Corolla family).
    .filter((id) => names.get(id)?.make === own.make && names.get(id)?.model === own.model)
    .map((id) => ({
      platform_id: id,
      name: names.get(id)?.name ?? "",
      drivetrain: names.get(id)?.drivetrain ?? null,
      has_document: has.has(id),
    }));
}

/** The PDF page a row carries, as the page number printed on it. */
function withPrintedPage<T extends { evidence_page?: number | null }>(row: T, offset: number) {
  return {
    ...row,
    printed_page: row.evidence_page == null ? null : printedPageOrNull(Number(row.evidence_page), offset),
  };
}

/**
 * Every model family in the catalogue, with the years every version under it covers. One read, so identifying a
 * document does not walk the catalogue twice.
 */
/** One catalogue car's production run, with months when the catalogue has them. */
type CatalogueSpan = { from: number | null; to: number | null; fromMonth: number | null; toMonth: number | null; market?: string | null };

async function loadCatalogueFamilies(
  supabase: SupabaseClient,
): Promise<Array<{
  platform_id: string;
  name: string;
  make: string | null;
  model: string | null;
  years: Array<CatalogueSpan>;
  label: string | null;
  cars: Array<{
    make: string | null;
    model: string | null;
    chassis_code?: string | null;
    /** R8-02: the car's engine size in cc and its powertrain, so a quiet book's 排気量 and petrol/hybrid word pick it. */
    engine_displacement_cc?: number | null;
    powertrain?: string | null;
    fuel?: string | null;
    years: Array<CatalogueSpan>;
  }>;
}>> {
  // Page by page (BU-ENG-03, 29 Nov): the server caps one read at 1,000 rows (config.toml max_rows), and the
  // catalogue has more (1,210 families, 1,918 cars). One `.limit(5000)` read silently stopped at family 1,000, so
  // ZYX11 (no. 1,208 by code) was "not in your catalogue" though it is.
  const platforms: Array<Record<string, unknown>> = [];
  for (let from = 0; ; from += 1000) {
    const { data, error: platformError } = await supabase
      .from("vehicle_platform")
      .select("id, code, maker, label, parent_id")
      .order("code", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + 999);
    if (platformError) throw platformError;
    platforms.push(...((data ?? []) as Array<Record<string, unknown>>));
    if (!data || data.length < 1000) break;
  }

  const rows = (platforms ?? []) as Array<{
    id: string;
    code: string | null;
    maker: string | null;
    label: string | null;
    parent_id: string | null;
  }>;

  const familyOf = new Map<string, string>();
  for (const row of rows) {
    if (!row.parent_id) familyOf.set(row.id, row.id);
  }
  for (const row of rows) {
    if (row.parent_id && familyOf.has(row.parent_id)) familyOf.set(row.id, row.parent_id);
  }

  const cars: Array<Record<string, unknown>> = [];
  for (let from = 0; ; from += 1000) {
    // chassis_code: the model code a book prints, so a book's codes can settle its family (BU-ENG-06).
    // R8-02: engine_displacement_cc + powertrain, so a book that prints no code and no date is matched by the
    // 排気量 figure and the petrol / hybrid kind its own pages give (a 1.5 petrol Fit and a 1.5 hybrid one differ).
    const { data, error: carError } = await carsForBooks(supabase, "platform_id, make, model, chassis_code, engine_displacement_cc, powertrain, fuel, market, production_start_year, production_end_year, production_start_month, production_end_month")
      .not("platform_id", "is", null)
      .order("id", { ascending: true })
      .range(from, from + 999);
    if (carError) throw carError;
    cars.push(...((data ?? []) as Array<Record<string, unknown>>));
    if (!data || data.length < 1000) break;
  }

  type Built = {
    platform_id: string;
    name: string;
    make: string | null;
    label: string | null;
    model: string | null;
    years: Array<CatalogueSpan>;
    models: Map<string, number>;
    cars: Map<string, {
      make: string | null;
      model: string | null;
      chassis_code: string | null;
      engine_displacement_cc: number | null;
      powertrain: string | null;
      fuel: string | null;
      years: Array<CatalogueSpan>;
    }>;
  };

  const built = new Map<string, Built>();
  for (const row of rows) {
    const familyId = familyOf.get(row.id);
    if (!familyId || familyId !== row.id) continue;
    built.set(row.id, {
      platform_id: row.id,
      name: [row.maker?.toLowerCase() === "family" ? null : row.maker, row.label ?? row.code].filter(Boolean).join(" ").trim() || "Model family",
      make: row.maker,
      label: row.label ?? row.code,
      model: null,
      years: [],
      models: new Map(),
      cars: new Map(),
    });
  }

  for (const car of (cars ?? []) as Array<Record<string, unknown>>) {
    const familyId = familyOf.get(String(car.platform_id ?? ""));
    const family = familyId ? built.get(familyId) : null;
    if (!family) continue;
    const span = {
      from: car.production_start_year == null ? null : Number(car.production_start_year),
      to: car.production_end_year == null ? null : Number(car.production_end_year),
      fromMonth: car.production_start_month == null ? null : Number(car.production_start_month),
      toMonth: car.production_end_month == null ? null : Number(car.production_end_month),
    };
    family.years.push(span);
    const model = String(car.model ?? "").trim();
    if (model) family.models.set(model, (family.models.get(model) ?? 0) + 1);
    const carMake = String(car.make ?? "").trim();
    const chassis = String(car.chassis_code ?? "").trim();
    // R8-02: the engine size and powertrain travel with the car, so a book that prints no code and no date can be matched
    // by the 排気量 figure and the petrol / hybrid kind its own pages give. The key keeps a build with another engine
    // apart (a 1.5 petrol GK5 and a 1.5 hybrid GP5 are two different cars under two families anyway).
    const engineCc = car.engine_displacement_cc == null ? null : Number(car.engine_displacement_cc);
    const powertrain = String(car.powertrain ?? "").trim();
    const fuel = String(car.fuel ?? "").trim();
    if (model || carMake) {
      // One entry per catalogue car (its own code and years), so a code the book prints picks that car's family.
      const key = `${carMake}|${model}|${chassis}|${engineCc ?? ""}|${powertrain}|${fuel}`;
      const known = family.cars.get(key) ?? {
        make: carMake || null,
        model: model || null,
        chassis_code: chassis || null,
        engine_displacement_cc: engineCc,
        powertrain: powertrain || null,
        fuel: fuel || null,
        years: [],
      };
      known.years.push({ ...span, market: car.market == null ? null : String(car.market) });
      family.cars.set(key, known);
    }
  }

  return [...built.values()].map((family) => {
    const best = [...family.models.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    // The platform row's own maker can be the word "family"; the make comes from the catalogue cars.
    const bestMake = (best ? [...family.cars.values()].find((car) => car.model === best[0])?.make : null) ??
      (family.make && family.make.toLowerCase() !== "family" ? family.make : null);
    return {
      platform_id: family.platform_id,
      name: best ? `${bestMake ?? ""} ${best[0]}`.trim() : family.name,
      make: bestMake,
      model: best ? best[0] : null,
      years: family.years,
      label: family.label,
      cars: [...family.cars.values()],
    };
  });
}

export function registerMaintenanceManualRoutes(route: RouteApp, supabase: SupabaseClient): void {
  // Before "/maintenance-manuals/:id", which would take "questions" for a book.
  registerManualQuestionRoutes(route, supabase);

  // -------------------------------------------------------------------------
  // 0. Identify: what document is this? (DOC-01)
  // -------------------------------------------------------------------------
  route.post("/maintenance-manuals/identify", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWriteResponse(c);
    if (denied) return denied;

    const apiKey = (Deno.env.get("DEEPSEEK_API_KEY") ?? "").trim();
    if (!apiKey) {
      return c.json({
        error: "The document reader is switched off on this server, so Roam cannot fill the form. Type it in.",
        code: "READER_OFF",
      }, 503);
    }

    try {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;

      const fileName = String(body.file_name ?? "").trim().slice(0, 200) || "document.pdf";
      const pageCount = intOrNull(body.page_count, "The page count");
      if (!pageCount.ok) return c.json({ error: pageCount.error }, 400);
      if (pageCount.value == null) return c.json({ error: "The page count of the PDF is required." }, 400);

      // The browser sends the text of the first pages and the contents page; only pages that exist are kept.
      const rawPages = Array.isArray(body.pages_text) ? body.pages_text : [];
      const pages: IdentifyPageText[] = [];
      let budget = MAX_IDENTIFY_BODY_CHARS;
      for (const item of rawPages) {
        if (budget <= 0) break;
        const obj = (item ?? {}) as Record<string, unknown>;
        const pdfPage = Number(obj.pdf_page);
        if (!Number.isInteger(pdfPage) || pdfPage < 1 || pdfPage > pageCount.value) continue;
        const pageText = String(obj.text ?? "");
        if (!pageText.trim()) continue;
        const slice = pageText.slice(0, Math.min(6000, budget));
        budget -= slice.length;
        pages.push({ pdf_page: pdfPage, text: slice });
      }
      pages.sort((a, b) => a.pdf_page - b.pdf_page);

      // One short line per page (its running header), so the specs chapter at the back of a thick book is found.
      const pageHeads: IdentifyPageText[] = [];
      const seenHeads = new Set<number>();
      for (const item of Array.isArray(body.page_heads) ? body.page_heads : []) {
        const obj = (item ?? {}) as Record<string, unknown>;
        const pdfPage = Number(obj.pdf_page);
        if (!Number.isInteger(pdfPage) || pdfPage < 1 || pdfPage > pageCount.value || seenHeads.has(pdfPage)) continue;
        const head = String(obj.text ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
        if (!head) continue;
        seenHeads.add(pdfPage);
        pageHeads.push({ pdf_page: pdfPage, text: head });
        if (pageHeads.length >= 1500) break;
      }

      // A scanned document has no text layer; the browser sends the first page pictures instead.
      const images = (Array.isArray(body.page_images) ? body.page_images : [])
        .map((image) => String(image ?? ""))
        .filter((image) => image.length > 0)
        .slice(0, 6);

      if (!pages.length && !images.length) {
        return c.json({
          error: "Send the document's own text, or the first pages as pictures, so Roam can read it.",
        }, 400);
      }

      const imagePages = (Array.isArray(body.page_images_pages) ? body.page_images_pages : [])
        .map(Number)
        .filter((n: number) => Number.isInteger(n) && n >= 1 && n <= (pageCount.value ?? 0))
        .slice(0, images.length);
      const reader = callDeepSeekIdentify(apiKey);
      const raw = await reader({
        fileName,
        pageCount: pageCount.value,
        pages,
        pageHeads,
        pageImages: images,
        imagePages,
        imagesMimeType: String(body.page_images_type ?? "image/jpeg"),
      });

      // The page offset is counted from the printed page numbers when the book shows them; the reader's guess varies.
      const answer = withPrintedCodes(
        withCountedOffset(parseIdentifyAnswer(raw, pageCount.value), pageHeads),
        pages,
        pageHeads,
        body.book_facts,
        imagePages,
      );

      // A schedule that names no car is for the cars the owner ticks. What the reader put there ("Gasoline") is no model.
      const cover = pages.find((page) => page.pdf_page === 1)?.text;
      const noCar = namesNoCar(answer, cover);
      if (noCar) answer.model = null;

      // Which catalogue family this is, and the years the printed date covers.
      // R8-02: what a book that prints no model code and no date still gives — the date the PDF file was made, the
      // 排気量 figures its specification pages print, and the powertrain the browser proves from the book's own words.
      // Only the catalogue match reads them, and only for a book with no code and no date; they are never stored as
      // the book's date, edition or run.
      // R9-2: read from the book's own facts when the browser sends them (every page read once, one record); the body's
      // own numbers are still read for a client that sends none, so an older Dominion behaves exactly as before.
      const factsClues = cluesFromBookFacts(body.book_facts);
      const fileMade = factsClues ? factsClues.fileMade : parseFileMade(body.file_made);
      const engineCc = factsClues ? (factsClues.engineCc ?? []) : (Array.isArray(body.engine_cc) ? body.engine_cc : [])
        .map((cc: unknown) => Number(cc))
        .filter((cc: number) => Number.isFinite(cc) && cc >= 49 && cc <= 20000)
        .slice(0, 12);
      const powertrain = factsClues ? (factsClues.powertrain ?? null) : (typeof body.powertrain === "string" ? body.powertrain.trim().toLowerCase() : null);
      // R8-05b: the engine size each specifications page is for, from the 仕様：<grade> header its page prints. Sent by
      // the browser, echoed back so the upload carries it (the upload start's body saves it on the book), and never a
      // build start, an edition or a run.
      const pageEngineCc = factsClues
        ? pageEngineCcFromBookFacts(body.book_facts, pageCount.value)
        : parsePageEngineCc(body.page_engine_cc, pageCount.value);
      const families = await loadCatalogueFamilies(supabase);
      // A Toyota maintenance note prints no code: the maker's own list says which cars it is for. A note that names two
      // cars keeps its own question, where the owner confirms every version.
      const onList = listedCarsOf({ fileName, make: answer.make, docType: answer.doc_type, printedDate: answer.printed_date });
      const listed = badgeNames(answer.model).length === 1 ? onList : null;
      const match = listed ? matchListedCars(families, answer.make, answer.model, listed, answer.market) : matchCatalogueFamily(
        families,
        answer.make,
        answer.model,
        answer.model_codes,
        answer.model_year,
        answer.first_edition_date
          ? { year: Number(answer.first_edition_date.slice(0, 4)), month: Number(answer.first_edition_date.slice(5, 7)) || null }
          : null,
        { fileMade, engineCc, powertrain, fuel: factsClues?.fuel ?? null, printedDate: answer.printed_date },
      );
      // R8-05b: the book prints a size for every engine its matched cars have (the 3-GK Fit book: 1,317 for GK3 and
      // 1,496 for GK5), so there is no engine to choose — the check screen must not ask.
      const engineCoversEvery = engineCoversEveryCars(match.families, engineCc);
      const years = chooseYears(answer.model_year ? String(answer.model_year) : answer.printed_date, match.families.flatMap((f) => f.years));
      // BU-ENG-29: a book whose car is not in the catalogue has no catalogue version to take a run from, and used to
      // lose its own first edition with it. Its own edition line is the proof the Add vehicle form's build start needs.
      // A two-name booklet: the exact versions it may be for, the ones on sale on its day already ticked. The run it
      // answers is those versions' own, never "from the print date to now".
      // The first edition the browser read from the back page beats the reader's, as it does for every other book.
      const edition = (body.book_facts as { edition?: { value?: { year?: number; month?: number | null } | null } } | null)?.edition?.value;
      const carChoices = await carChoicesFor(supabase, {
        ...answer,
        first_edition_date: edition?.year && edition.month
          ? `${edition.year}-${String(edition.month).padStart(2, "0")}`
          : answer.first_edition_date,
        names_no_car: noCar,
        powertrain: coverPowertrain(cover),
        listed: onList,
      });
      const choiceRun = carChoices ? runOfChoice(carChoices, answer.market, defaultTicks(carChoices, answer.market)) : null;
      const run = choiceRun ?? match.run;
      const ownRun = run ? null : bookOwnRun(answer);

      // Step 5a item 1 runs on the SAVED book (proveCarsFromBook, before it is decided), never here: identify only
      // previews a file the owner may still remove, so it writes nothing to the catalogue (Claude review, 4 Dec).

      const pagesOut = answer.pages.map((page) => ({
        pdf_page: page.pdf_page,
        printed_page: page.printed_page,
        reason: page.reason,
      }));

      const unsure = Object.entries(answer.fields)
        .filter(([, field]) => !field.sure)
        .map(([field, value]) => ({ field, reason: value.reason || "Roam is not sure about this field." }));

      return c.json({
        make: answer.make,
        model: answer.model,
        title: answer.title,
        doc_type: answer.doc_type,
        market: answer.market,
        country: answer.country,
        model_year: answer.model_year,
        printed_date: answer.printed_date,
        page_offset: answer.page_offset,
        page_count: pageCount.value,
        pages: pagesOut,
        pages_to_read: pagesOut.length,
        model_codes: answer.model_codes,
        // The cars the maker's own list gives this note. Saved as the book's codes, so no other car of its name joins it.
        ...(listed ? { listed_codes: listed.map((one) => one.code) } : {}),
        // Step 5a item 1: how many cars of this model took their market from the codes this book prints.
        // The engine the book says it is for, and the model's own engines to choose from (review 2.2).
        engine_codes: answer.engine_codes,
        engine: answer.engine,
        // R8-05 (R8-05a / R8-05b): the book's own engine clues, echoed so the add-car form and the upload can use them.
        // `engine_cc` is every 排気量 figure its pages print, `powertrain_clue` its petrol / hybrid answer, and
        // `page_engine_cc` each specifications page's own size. `engine_covers_every` is true only when the book prints
        // a size for every engine of the cars it matched, so no engine is asked for.
        engine_cc: engineCc,
        powertrain_clue: powertrain,
        page_engine_cc: pageEngineCc,
        ...(engineCoversEvery ? { engine_covers_every: true } : {}),
        engines: await modelEngines(supabase, match.families, {
          market: answer.market,
          year_from: run ? run.from_year : ownRun?.from_year ?? years.year_from,
          year_to: run ? run.to_year : ownRun ? null : years.year_to,
          month_from: run ? run.from_month : ownRun?.from_month ?? null,
          month_to: run?.to_month ?? null,
        }),
        ...(carChoices ? { car_choices: carChoices } : {}),
        match_problem: match.problem,
        // Every catalogue family the document fits. The manual is saved once for each; none means no upload.
        families: match.families.map((f) => ({
          platform_id: f.platform_id,
          name: f.name,
          label: f.label ?? null,
          make: f.make,
          model: f.model,
          years: f.years,
        })),
        // When nothing settled: the families nearest the book's own name and codes, so the owner can pick one in
        // the upload row instead of being sent away (BU-ENG-06). Empty when a family matched.
        close_families: match.close.map((f) => ({
          platform_id: f.platform_id,
          name: f.name,
          label: f.label ?? null,
          make: f.make,
          model: f.model,
          years: f.years,
        })),
        // The build run (first edition to the end of the catalogue version) beats the printed-date years; with no
        // family to read it from, the book's own edition line is the run (BU-ENG-29).
        year_from: run ? run.from_year : ownRun?.from_year ?? years.year_from,
        year_to: run ? run.to_year : ownRun ? null : years.year_to,
        month_from: run ? run.from_month : ownRun?.from_month ?? null,
        month_to: run?.to_month ?? null,
        first_edition_date: answer.first_edition_date,
        years_from_printed_date: run ? false : years.fromPrintedDate,
        fields: answer.fields,
        unsure,
        message: answer.doc_type === "navigation"
          // A navigation / multimedia book is not an owner's manual: it holds no maintenance values (BU-ENG-23).
          ? "This is a navigation manual: its chapters are the navigation, audio, phone and ETC ones, and it holds no maintenance values. Roam does not read it or add it to your library."
          // A file that is not a car manual at all (owner, 4 Dec): it is never read, saved or put on a car.
          : answer.doc_type === "not_a_manual"
          ? "This is not a car maker's owner's manual or maintenance schedule: it holds no maintenance values. Roam does not read it or add it to your library."
          // An answer that could not tell the kind is a question for the owner, never a guessed maintenance note.
          : answer.doc_type == null
          ? "Roam could not tell what kind of document this is. Choose Owner's manual or Maintenance note."
          : noCar
          ? "This schedule names no car. Tick the cars it goes with."
          : match.families.length
          ? `Roam read this as ${match.families.map((f) => f.label || f.name).join(" and ")}, ${docTypeWords(answer.doc_type)}${pagesOut.length ? `, ${pagesOut.length} pages to read` : ""}. Check it before uploading.`
          : match.problem === "several_generations"
          ? "This model is in the catalogue more than once, and the document does not say which years or chassis code it is for."
          // The manual is the law (BU-ENG-34): a car the catalogue lacks never holds the book back, it is added from it.
          : "This car is not in the catalogue yet. Roam can add it from this book, and the book is saved with what it prints.",
      });
    } catch (err) {
      // R5-02: the answer held more than one JSON object, so the file holds more than one book. The upload card shows
      // exactly this sentence; the file is never read as only its first book.
      if (err instanceof MoreThanOneBookError) {
        return c.json({ error: err.message, code: "MORE_THAN_ONE_BOOK" }, 409);
      }
      console.error("[maintenance-manuals] identify failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // 0b. On file: which of these files are already in the library? (bulk upload)
  // -------------------------------------------------------------------------
  route.post("/maintenance-manuals/on-file", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWriteResponse(c);
    if (denied) return denied;

    try {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const raw = body.file_sha256;
      if (!Array.isArray(raw)) {
        return c.json({ error: "Send the files' SHA-256 hashes as a list." }, 400);
      }
      if (raw.length < 1 || raw.length > MAX_ON_FILE_HASHES) {
        return c.json({ error: `Send between 1 and ${MAX_ON_FILE_HASHES} files at a time.` }, 400);
      }
      const hashes = raw.map((hash) => String(hash ?? "").trim().toLowerCase());
      if (hashes.some((hash) => !/^[0-9a-f]{64}$/.test(hash))) {
        return c.json({ error: "One of the files' SHA-256 hashes is not a 64-character hash." }, 400);
      }

      // One read by the file's unique index, every field taken from that same row: no writes.
      const unique = [...new Set(hashes)];
      const { data, error } = await supabase
        .from("maintenance_manual")
        .select(ON_FILE_COLUMNS)
        .in("file_sha256", unique);
      if (error) throw error;
      const byHash = new Map<string, Record<string, unknown>>();
      for (const row of (data ?? []) as Array<Record<string, unknown>>) {
        const sha = String(row.file_sha256 ?? "").trim().toLowerCase();
        if (sha) byHash.set(sha, row);
      }

      // P-1: an earlier upload that never finished sending its file is a row with no page job — still "reading"
      // (the finish call was lost) or already "stopped" by the worker's 15-minute sweep. upload-url reuses that row,
      // so it must not be reported as a book already in the library. One extra read, only when a hit has no pages yet,
      // counting its pages by `manual_id` (no select *).
      const unfinishedIds = [
        ...new Set(
          [...byHash.values()]
            .filter((row) => {
              const status = String(row.status ?? "");
              return status === "reading" || status === "stopped";
            })
            .map((row) => String(row.id)),
        ),
      ];
      const jobsByManual = new Map<string, number>();
      if (unfinishedIds.length) {
        const { data: jobs, error: jobsError } = await supabase
          .from("maintenance_manual_page_job")
          .select("manual_id")
          .in("manual_id", unfinishedIds);
        if (jobsError) throw jobsError;
        for (const job of (jobs ?? []) as Array<{ manual_id: string }>) {
          const manualId = String(job.manual_id);
          jobsByManual.set(manualId, (jobsByManual.get(manualId) ?? 0) + 1);
        }
      }
      const isUnfinished = (row: Record<string, unknown>): boolean => {
        const status = String(row.status ?? "");
        const jobless = (jobsByManual.get(String(row.id)) ?? 0) === 0;
        return jobless && (status === "reading" || status === "stopped");
      };

      return c.json({
        items: hashes.map((hash) => {
          const row = byHash.get(hash);
          return {
            file_sha256: hash,
            manual: row
              ? {
                id: String(row.id),
                title: String(row.title ?? ""),
                status: String(row.status ?? ""),
                // True: the book exists only because an upload stopped before its file arrived. Read it again.
                unfinished: isUnfinished(row),
                uploaded_at: row.uploaded_at == null ? null : String(row.uploaded_at),
                make: row.make == null ? null : String(row.make),
                model: row.model == null ? null : String(row.model),
                market: row.market == null ? null : String(row.market),
                doc_type: row.doc_type == null ? null : String(row.doc_type),
                year_from: row.year_from == null ? null : Number(row.year_from),
                year_to: row.year_to == null ? null : Number(row.year_to),
                month_from: row.month_from == null ? null : Number(row.month_from),
                month_to: row.month_to == null ? null : Number(row.month_to),
              }
              : null,
          };
        }),
      });
    } catch (err) {
      console.error("[maintenance-manuals] on-file failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // 1. Upload: a one-time PUT link to the private R2 bucket
  // -------------------------------------------------------------------------
  route.post("/maintenance-manuals/upload-url", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWriteResponse(c);
    if (denied) return denied;

    try {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;

      let platformId = String(body.platform_id ?? "").trim();
      if (!isUuid(platformId)) {
        return c.json({ error: "Choose the model family this manual is for." }, 400);
      }

      const market = String(body.market ?? "").trim().toUpperCase();
      if (!MARKETS.includes(market)) {
        return c.json({ error: "Choose the market the book is written for: Japan, Europe, United States, Gulf, Australia, General export or Jamaica." }, 400);
      }

      const title = String(body.title ?? "").trim().slice(0, MAX_TITLE);
      if (!title) {
        return c.json({ error: "Give the manual a title, for example \"Roomy 2018-2022 owner's manual\"." }, 400);
      }

      const fileSha = String(body.file_sha256 ?? "").trim().toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(fileSha)) {
        return c.json({ error: "The file's SHA-256 (64 letters and numbers) is required." }, 400);
      }

      // R8-04: a locked book reaches the bucket as the browser's light copy, so the copy's own SHA-256 travels with the
      // upload and `/uploaded` checks the stored file against it. `file_sha256` stays the owner's own file's, so
      // "already in library", siblings and the library grouping keep working. Null: the stored file is the original.
      const storedShaInput = String(body.stored_sha256 ?? "").trim().toLowerCase();
      if (storedShaInput && !/^[0-9a-f]{64}$/.test(storedShaInput)) {
        return c.json({ error: "The stored file's SHA-256 must be 64 letters and numbers." }, 400);
      }
      const storedSha = storedShaInput || null;

      const pageCount = intOrNull(body.page_count, "The page count");
      if (!pageCount.ok) return c.json({ error: pageCount.error }, 400);
      if (pageCount.value == null) {
        return c.json({ error: "The page count is required." }, 400);
      }

      // The pages to read are a LIST (DOC-03). A caller that still sends one range gets the same answer as before.
      const pageList = parsePages(body.pages, pageCount.value);
      if (!pageList.ok) return c.json({ error: pageList.error }, 400);

      const pageFrom = intOrNull(body.page_from, "The first page of the maintenance table");
      if (!pageFrom.ok) return c.json({ error: pageFrom.error }, 400);
      const pageTo = intOrNull(body.page_to, "The last page of the maintenance table");
      if (!pageTo.ok) return c.json({ error: pageTo.error }, 400);

      let pages: number[];
      if (pageList.pages) {
        pages = pageList.pages;
      } else {
        if (pageFrom.value == null || pageTo.value == null) {
          return c.json({
            error: "Choose the pages to read, or the first and last page of the maintenance table.",
          }, 400);
        }
        if (pageFrom.value > pageTo.value) {
          return c.json({ error: "The first page of the table must not be after the last page." }, 400);
        }
        if (pageTo.value > pageCount.value) {
          return c.json({
            error: `The table cannot end on page ${pageTo.value} because the PDF has only ${pageCount.value} pages.`,
          }, 400);
        }
        pages = [];
        for (let p = pageFrom.value; p <= pageTo.value; p += 1) pages.push(p);
      }

      // The body's kind, and the BOOK's own facts. Neither is ever guessed: an unknown type is a question for the owner,
      // never a maintenance note (owner, 4 Dec).
      const docTypeInput = toDocType(body.doc_type);
      // A navigation / multimedia book holds no maintenance values: it is never read, never saved and never put on a
      // car (BU-ENG-23). Refused here, before the storage check and before any row exists.
      if (docTypeInput === "navigation") {
        return c.json({
          error:
            "This is a navigation manual, not an owner's manual. Its chapters are the navigation, audio, phone and ETC ones, and it holds no maintenance values, so Roam does not add it to the library.",
          code: "NAVIGATION_MANUAL",
        }, 400);
      }
      // The server never trusts the body over the book itself (owner, 4 Dec): when the facts R9-2 already sends say the
      // book is a navigation manual or not a car manual, the upload is refused with the same 400 and code — even when
      // the body says owners_manual — before the storage check and before any row exists.
      const factsKind = bookKindFromBookFacts(body.book_facts);
      if (factsKind?.kind === "navigation") {
        return c.json({
          error:
            "This is a navigation manual, not an owner's manual. Its chapters are the navigation, audio, phone and ETC ones, and it holds no maintenance values, so Roam does not add it to the library.",
          code: "NAVIGATION_MANUAL",
        }, 400);
      }
      if (factsKind?.kind === "not_a_manual") {
        return c.json({ error: factsKind.reason || NOT_A_MANUAL_MESSAGE, code: "NOT_A_MANUAL" }, 400);
      }
      if (docTypeInput === "not_a_manual") {
        return c.json({ error: NOT_A_MANUAL_MESSAGE, code: "NOT_A_MANUAL" }, 400);
      }
      if (!docTypeInput) {
        return c.json({
          error: "Choose whether this file is the car maker's owner's manual or a maintenance note, then send it again.",
        }, 400);
      }
      const docType = docTypeInput;

      const pageOffsetInput = intBetween(body.page_offset, "The printed-page offset", -50, 50);
      if (!pageOffsetInput.ok) return c.json({ error: pageOffsetInput.error }, 400);
      const pageOffset = pageOffsetInput.value ?? 0;

      const yearFromInput = intBetween(body.year_from, "The first model year", 1900, 2100);
      if (!yearFromInput.ok) return c.json({ error: yearFromInput.error }, 400);
      const yearToInput = intBetween(body.year_to, "The last model year", 1900, 2100);
      if (!yearToInput.ok) return c.json({ error: yearToInput.error }, 400);
      if (yearFromInput.value == null && yearToInput.value != null) {
        return c.json({ error: "A last model year needs a first model year." }, 400);
      }
      if (yearFromInput.value != null && yearToInput.value != null && yearFromInput.value > yearToInput.value) {
        return c.json({ error: "The first model year must not be after the last model year." }, 400);
      }

      const monthFromInput = intBetween(body.month_from, "The first build month", 1, 12);
      if (!monthFromInput.ok) return c.json({ error: monthFromInput.error }, 400);
      const monthToInput = intBetween(body.month_to, "The last build month", 1, 12);
      if (!monthToInput.ok) return c.json({ error: monthToInput.error }, 400);
      // A month only means something beside its year.
      const monthFrom = yearFromInput.value != null ? monthFromInput.value : null;
      const monthTo = yearToInput.value != null ? monthToInput.value : null;

      const printedDateInput = parseDateOnly(body.printed_date);
      if (!printedDateInput.ok) return c.json({ error: printedDateInput.error }, 400);

      const fileBytes = Number(body.file_bytes);
      if (!Number.isFinite(fileBytes) || fileBytes <= 0) {
        return c.json({ error: "The size of the file is required." }, 400);
      }
      if (fileBytes > MAX_MANUAL_BYTES) {
        return c.json({ error: "That file is bigger than 100 MB. Upload a smaller copy of the manual." }, 413);
      }

      if (!isManualStorageEnabled()) {
        return c.json({ error: manualStorageOffMessage(), code: "STORAGE_OFF" }, 503);
      }

      // A two-name booklet is saved for the exact versions the owner confirmed: they give the families, the build
      // dates and the engines. Nothing the browser worked out for those is used.
      const confirmed = await confirmedCarsOf(supabase, body, market, catalogActorId(c));
      if (confirmed && !confirmed.ok) return c.json({ error: confirmed.error, code: "CAR_VERSIONS" }, 400);
      const chosen = confirmed?.value ?? null;
      if (chosen) platformId = chosen.platformIds[0];
      const built = chosen
        ? { from: chosen.run?.from_year ?? null, fromMonth: chosen.run?.from_month ?? null, to: chosen.run?.to_year ?? null, toMonth: chosen.run?.to_month ?? null }
        : { from: yearFromInput.value, fromMonth: monthFrom, to: yearToInput.value, toMonth: monthTo };

      const { data: platform, error: platformError } = await supabase
        .from("vehicle_platform")
        .select("id, code, maker, label")
        .eq("id", platformId)
        .maybeSingle();
      if (platformError) throw platformError;
      if (!platform) {
        return c.json({ error: "That model family was not found." }, 404);
      }

      // One book, one check: the other families the same book covers (Roomy 2WD + 4WD), read and checked once.
      const extraIds = chosen ? chosen.platformIds.slice(1) : [...new Set((Array.isArray(body.extra_platform_ids) ? body.extra_platform_ids : []).map((v) => String(v ?? "").trim()))]
        .filter((v) => isUuid(v) && v !== platformId);
      if (extraIds.length) {
        const { data: extraRows, error: extraError } = await supabase.from("vehicle_platform").select("id").in("id", extraIds);
        if (extraError) throw extraError;
        if ((extraRows ?? []).length !== extraIds.length) {
          return c.json({ error: "One of the other model families was not found." }, 404);
        }
      }

      // The vehicle the book is for, in the catalogue's own words: only those cars are ever filled from it, never
      // a badge twin in the same family. Taken from the book; without one, the main car of the main family. The
      // catalogue never decides whether the book may be saved (BU-ENG-34): the manual is the law. BU-ENG-60: the
      // book's printed 型式 codes and engines are handed over, so a car the catalogue keeps under another name is
      // found rather than duplicated (the plug-in RAV4).
      const ownCar = chosen ? savedCarOf(chosen) : await bookVehicle(supabase, [platformId, ...extraIds], body.make, body.model, {
        codes: body.model_codes,
        engines: body.engine_codes,
      });
      if (!ownCar) {
        return c.json({ error: "Roam could not read the make and model of this book. Upload it again so Roam can read its cover." }, 400);
      }

      // The engine the book is for (review 3a): every code the book prints, as it prints it. A code the catalogue's
      // cars of this make and model lack is still the book's own answer, so it is kept — in the catalogue's spelling
      // when a car already carries that code — and the car it names is offered by the book's missing-vehicle flow
      // once its pages are read. Refusing a printed code would refuse the book for the catalogue's gap (BU-ENG-34).
      // Not sent = not answered: placement waits for it (the check screen asks) — unless the book's own families
      // offer exactly one engine, which settles it (BU-ENG-22).
      let engineCodes: string[] | null = null;
      if (chosen) {
        engineCodes = chosen.engineCodes;
      } else if (Array.isArray(body.engine_codes)) {
        const cars = await createManualJobDb(supabase).loadVersions([platformId, ...extraIds], {
          make: ownCar.make,
          model: ownCar.model,
          models: ownCar.models,
        });
        const known = new Map(cars.filter((v) => v.engineCode).map((v) => [String(v.engineCode).toUpperCase(), String(v.engineCode)]));
        const wanted = [...new Set((body.engine_codes as unknown[]).map((v) => String(v ?? "").trim().toUpperCase()).filter(Boolean))];
        engineCodes = wanted.map((code) => known.get(code) ?? code);
      } else {
        const offered = await modelEngines(
          supabase,
          [platformId, ...extraIds].map((id) => ({ platform_id: id, make: ownCar.make, model: ownCar.model })),
          {
            market,
            year_from: yearFromInput.value,
            year_to: yearToInput.value,
            month_from: monthFrom,
            month_to: monthTo,
          },
          ownCar.models,
        );
        const settled = oneEngineOf(offered);
        if (settled) engineCodes = [settled];
      }
      const country = body.country == null ? null : String(body.country).trim().slice(0, 60) || null;
      // BU-ENG-41: the powertrain the book proves from its own words (its contents chapter, its fuel table, whether it
      // prints an engine and a charging port) and the 型式 codes its own table prints. Both are the book's proof; a
      // book that proves neither saves null, and every existing placement rule stays exactly as it was.
      // R9-2: both are read from the book's own facts when the browser sends them (one record, read once), and from the
      // body's own list when it does not — so an older Dominion still saves exactly what it saved before.
      const factsColumns = columnsFromBookFacts(body.book_facts, pageCount.value);
      const bodyPowertrain = body.powertrain == null ? "" : String(body.powertrain).trim().toLowerCase();
      const powertrain = savedPowertrain(chosen, factsColumns
        ? factsColumns.powertrain
        : (["ice", "mhev", "hev", "phev", "erev", "bev", "fcev"].includes(bodyPowertrain) ? bodyPowertrain : null));
      const bodyModelCodes = Array.isArray(body.model_codes)
        ? [...new Set((body.model_codes as unknown[]).map((v) => String(v ?? "").trim().toUpperCase()).filter(Boolean))].slice(0, 40)
        : null;
      // The client merges the identify answer's codes into the facts' own list, so a code only the reader named is never
      // dropped; the facts' list is used when it is the one that has codes.
      const modelCodes = factsColumns?.modelCodes?.length ? factsColumns.modelCodes : bodyModelCodes?.length ? bodyModelCodes : chosen ? null : listedCodesIn(body.identify_answer);
      // R8-05b: the engine size each specifications page is for (`{ pdf page → cc }`), sent back by the identify answer.
      // Saved on the book so every later placement of its values keeps a page's figure on that engine's car only.
      const pageEngineCc = factsColumns ? factsColumns.pageEngineCc : parsePageEngineCc(body.page_engine_cc, pageCount.value);
      // R9-2: the book's own record — `{ v: 1, facts, identify_answer }` — saved in the column that has never been
      // written (`maintenance_manual.identified`). No new column, no migration; an older client saves nothing there.
      const identified = identifiedRecord(body.book_facts, body.identify_answer);
      // An owner's manual is the proof that its cars have (or do not have) an oil monitor; a booklet only names both kinds.
      // No answer writes nothing, so a page left open from before this was read never clears what the book already has.
      const oilMonitor = factsColumns?.oilMonitor.value && docType === "owners_manual"
        ? { oil_monitor: factsColumns.oilMonitor.value, oil_monitor_page: factsColumns.oilMonitor.page }
        : {};

      const id = crypto.randomUUID();
      const actor = catalogActorId(c);
      const { data: inserted, error: insertError } = await supabase
        .from("maintenance_manual")
        .insert({
          id,
          platform_id: platformId,
          extra_platform_ids: extraIds,
          make: ownCar.make,
          model: ownCar.model,
          // A book printed for badge twins fills each badge the catalogue has in its family (BU-ENG-32); a one-badge
          // book keeps no list and fills only its own model.
          ...(ownCar.models ? { models: ownCar.models } : {}),
          market,
          engine_codes: engineCodes,
          powertrain,
          model_codes: modelCodes,
          page_engine_cc: pageEngineCc,
          ...oilMonitor,
          ...(identified ? { identified } : {}),
          country,
          title,
          file_key: manualFileKey(id),
          file_sha256: fileSha,
          stored_sha256: storedSha,
          page_count: pageCount.value,
          // The list is the truth; the trigger keeps page_from/page_to as its min and max.
          pages,
          page_from: pages[0],
          page_to: pages[pages.length - 1],
          doc_type: docType,
          page_offset: pageOffset,
          year_from: built.from,
          year_to: built.to,
          month_from: built.fromMonth,
          month_to: built.toMonth,
          ...(chosen ? { car_scope: chosen.scope } : {}),
          printed_date: printedDateInput.date,
          status: "reading",
          progress_page: 0,
          uploaded_by: actor,
          uploaded_at: pageDay(),
        })
        .select(MANUAL_COLUMNS)
        .single();

      if (insertError) {
        if (String((insertError as { code?: string }).code ?? "") === "23505") {
          // Same file, same family. If the earlier upload never got its file through (the browser could not
          // send it, so no page was ever queued), reuse that row instead of blocking the owner forever.
          const { data: earlier, error: earlierError } = await supabase
            .from("maintenance_manual")
            .select("id, title, status, uploaded_at")
            // One PDF is one book (one_plan_schema): the earlier upload is found by the file alone.
            .eq("file_sha256", fileSha)
            .maybeSingle();
          if (earlierError) throw earlierError;
          const earlierRow = earlier as { id: string; title: string | null; status: string; uploaded_at: string | null } | null;
          // U1: a book whose upload never finished can be `reading` (the finish call never arrived) or `stopped` (the
          // worker's 15-minute sweep stopped it for a file that was not there). Both are given the file again as long
          // as nothing was ever queued: the same row, a new PUT link, and the upload starts over from a known state.
          if (earlierRow && (earlierRow.status === "reading" || earlierRow.status === "stopped")) {
            const { count: jobCount, error: jobError } = await supabase
              .from("maintenance_manual_page_job")
              .select("id", { count: "exact", head: true })
              .eq("manual_id", earlierRow.id);
            if (jobError) throw jobError;
            if ((jobCount ?? 0) === 0) {
              const { data: reused, error: reuseError } = await supabase
                .from("maintenance_manual")
                .update({
                  // The confirmed versions of this attempt replace whatever the unfinished one was saved for.
                  ...(chosen
                    ? {
                      platform_id: platformId,
                      extra_platform_ids: extraIds,
                      make: ownCar.make,
                      model: ownCar.model,
                      models: ownCar.models,
                      car_scope: chosen.scope,
                    }
                    : { car_scope: null }),
                  market,
                  engine_codes: engineCodes,
                  powertrain,
                  model_codes: modelCodes,
                  page_engine_cc: pageEngineCc,
                  ...oilMonitor,
                  ...(identified ? { identified } : {}),
                  country,
                  title,
                  // R8-04: the file this attempt stores, so `/uploaded` checks the copy it actually receives.
                  stored_sha256: storedSha,
                  page_count: pageCount.value,
                  pages,
                  page_from: pages[0],
                  page_to: pages[pages.length - 1],
                  doc_type: docType,
                  page_offset: pageOffset,
                  year_from: built.from,
                  year_to: built.to,
                  month_from: built.fromMonth,
                  month_to: built.toMonth,
                  printed_date: printedDateInput.date,
                  progress_page: 0,
                  // The book is uploading again: it leaves "Stopped" and waits for its own finish call (or the sweep).
                  status: "reading",
                  stop_reason: null,
                  uploaded_by: actor,
                  uploaded_at: pageDay(),
                })
                .eq("id", earlierRow.id)
                .select(MANUAL_COLUMNS)
                .single();
              if (reuseError) throw reuseError;
              const reuseUrl = await presignManualUpload(earlierRow.id);
              return c.json({
                manual: reused,
                upload_url: reuseUrl,
                headers: { "content-type": "application/pdf" },
                expires_in_seconds: 600,
                reused_unfinished_upload: true,
              });
            }
          }
          // One PDF is one book in the whole library. The body names the book it is already on, so a race (two
          // people adding the same file) still lands on the right row; `error` stays what older clients read.
          return c.json({
            error: "This file is already in your library.",
            code: "FILE_ALREADY_ON_FILE",
            manual: earlierRow
              ? {
                id: earlierRow.id,
                title: earlierRow.title,
                status: earlierRow.status,
                uploaded_at: earlierRow.uploaded_at,
              }
              : null,
          }, 409);
        }
        throw insertError;
      }

      let uploadUrl: string;
      try {
        uploadUrl = await presignManualUpload(id);
      } catch (err) {
        // No link means no usable row: take it back so the owner can try again cleanly.
        await supabase.from("maintenance_manual").delete().eq("id", id);
        throw err;
      }

      return c.json({
        manual: inserted,
        upload_url: uploadUrl,
        headers: { "content-type": "application/pdf" },
        expires_in_seconds: 600,
      });
    } catch (err) {
      console.error("[maintenance-manuals] upload-url failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // 1b. Scope preview: the cars this book can fill, before it is sent (R9-3)
  // -------------------------------------------------------------------------
  /**
   * R9-3: what the upload would do, done on a row that is never written. It builds the same row `upload-url` builds
   * (the same make, model, years, powertrain, 型式 codes, engine codes and page → size map), runs placement's own loader
   * `placeCarsOf` (never `bookCars`) and `gateCovers`, and answers the cars per page group and every blocker in plain
   * words. No AI call, no write, no storage: a preview that fails leaves the row exactly as it is.
   */
  route.post("/maintenance-manuals/scope-preview", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWriteResponse(c);
    if (denied) return denied;

    try {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;

      let platformId = String(body.platform_id ?? "").trim();
      if (!isUuid(platformId)) {
        return c.json({ error: "Choose the model family this manual is for." }, 400);
      }
      const market = String(body.market ?? "").trim().toUpperCase();
      if (!MARKETS.includes(market)) {
        return c.json({ error: "Choose the market the book is written for." }, 400);
      }
      const pageCount = intOrNull(body.page_count, "The page count");
      if (!pageCount.ok) return c.json({ error: pageCount.error }, 400);
      if (pageCount.value == null) return c.json({ error: "The page count is required." }, 400);

      // The same refusal the upload gives (owner, 4 Dec): a file the body or the book's own facts say is a navigation
      // manual or not a car manual is never previewed as a car's book — and an unknown type is never read as one.
      const previewType = toDocType(body.doc_type);
      if (previewType === "navigation") {
        return c.json({
          error:
            "This is a navigation manual, not an owner's manual. Its chapters are the navigation, audio, phone and ETC ones, and it holds no maintenance values, so Roam does not add it to the library.",
          code: "NAVIGATION_MANUAL",
        }, 400);
      }
      const previewFactsKind = bookKindFromBookFacts(body.book_facts);
      if (previewFactsKind?.kind === "navigation") {
        return c.json({
          error:
            "This is a navigation manual, not an owner's manual. Its chapters are the navigation, audio, phone and ETC ones, and it holds no maintenance values, so Roam does not add it to the library.",
          code: "NAVIGATION_MANUAL",
        }, 400);
      }
      if (previewFactsKind?.kind === "not_a_manual") {
        return c.json({ error: previewFactsKind.reason || NOT_A_MANUAL_MESSAGE, code: "NOT_A_MANUAL" }, 400);
      }
      if (previewType === "not_a_manual") {
        return c.json({ error: NOT_A_MANUAL_MESSAGE, code: "NOT_A_MANUAL" }, 400);
      }
      if (!previewType) {
        return c.json({
          error: "Choose whether this file is the car maker's owner's manual or a maintenance note, then send it again.",
        }, 400);
      }

      // The confirmed versions of a two-name booklet, judged by the very function the upload saves them with.
      const confirmed = await confirmedCarsOf(supabase, body, market, null);
      if (confirmed && !confirmed.ok) return c.json({ error: confirmed.error, code: "CAR_VERSIONS" }, 400);
      const chosen = confirmed?.value ?? null;
      if (chosen) platformId = chosen.platformIds[0];

      const extraIds = chosen ? chosen.platformIds.slice(1) : [...new Set((Array.isArray(body.extra_platform_ids) ? body.extra_platform_ids : []).map((v) => String(v ?? "").trim()))]
        .filter((v) => isUuid(v) && v !== platformId);

      const yearFromInput = intBetween(body.year_from, "The first model year", 1900, 2100);
      if (!yearFromInput.ok) return c.json({ error: yearFromInput.error }, 400);
      const yearToInput = intBetween(body.year_to, "The last model year", 1900, 2100);
      if (!yearToInput.ok) return c.json({ error: yearToInput.error }, 400);
      const monthFromInput = intBetween(body.month_from, "The first build month", 1, 12);
      if (!monthFromInput.ok) return c.json({ error: monthFromInput.error }, 400);
      const monthToInput = intBetween(body.month_to, "The last build month", 1, 12);
      if (!monthToInput.ok) return c.json({ error: monthToInput.error }, 400);

      // The vehicle the book is for, in the catalogue's own words — exactly what `upload-url` writes (a badge twin keeps
      // its own book). A book whose make and model Roam cannot read has nothing to preview; the upload refuses it too.
      const ownCar = chosen ? savedCarOf(chosen) : await bookVehicle(supabase, [platformId, ...extraIds], body.make, body.model, {
        codes: body.model_codes,
        engines: body.engine_codes,
      });
      const noCar = (reason: string) =>
        c.json({
          line: "Cars this book can fill: none",
          cars: [],
          groups: [],
          notes: [],
          blockers: [],
          platform_id: platformId,
          extra_platform_ids: extraIds,
          dropped_families: [],
          engine_codes: Array.isArray(body.engine_codes) ? (body.engine_codes as unknown[]).map(String) : null,
          engine_note: null,
          needs_you: null,
          no_cars_reason: `No car can be filled: ${reason}`,
        });
      if (!ownCar) return noCar("Roam could not read the make and model of this book.");

      // R9-2: the columns are read from the book's own facts when the browser sends them, and from the body when it does
      // not — the same rule `upload-url` uses, so the preview judges the row the upload would save.
      const factsColumns = columnsFromBookFacts(body.book_facts, pageCount.value);
      const bodyPowertrain = body.powertrain == null ? "" : String(body.powertrain).trim().toLowerCase();
      const powertrain = savedPowertrain(chosen, factsColumns
        ? factsColumns.powertrain
        : (["ice", "mhev", "hev", "phev", "erev", "bev", "fcev"].includes(bodyPowertrain) ? bodyPowertrain : null));
      const bodyModelCodes = Array.isArray(body.model_codes)
        ? [...new Set((body.model_codes as unknown[]).map((v) => String(v ?? "").trim().toUpperCase()).filter(Boolean))].slice(0, 40)
        : null;
      const modelCodes = factsColumns?.modelCodes?.length ? factsColumns.modelCodes : bodyModelCodes?.length ? bodyModelCodes : chosen ? null : listedCodesIn(body.identify_answer);
      const pageEngineCc = factsColumns ? factsColumns.pageEngineCc : parsePageEngineCc(body.page_engine_cc, pageCount.value);

      const row: Record<string, unknown> = {
        platform_id: platformId,
        extra_platform_ids: extraIds,
        make: ownCar.make,
        model: ownCar.model,
        ...(ownCar.models ? { models: ownCar.models } : {}),
        market,
        powertrain,
        model_codes: modelCodes,
        page_engine_cc: pageEngineCc,
        year_from: yearFromInput.value,
        year_to: yearToInput.value,
        month_from: yearFromInput.value != null ? monthFromInput.value : null,
        month_to: yearToInput.value != null ? monthToInput.value : null,
        ...(chosen
          ? {
            year_from: chosen.run?.from_year ?? null,
            month_from: chosen.run?.from_month ?? null,
            year_to: chosen.run?.to_year ?? null,
            month_to: chosen.run?.to_month ?? null,
            car_scope: chosen.scope,
          }
          : {}),
      };

      // The cars the book may fill, from placement's own loader (never `bookCars`).
      // Confirmed versions are read strictly: their dates never fall back to "every car of the model".
      const cars = chosen ? (await placeCarsAndYears(supabase, row)).versions : await placeCarsOf(supabase, row);

      // The engine `upload-url` would save: the client's own answer, spelling a printed code the way the catalogue does.
      let engineCodes: string[] | null = null;
      if (chosen) {
        engineCodes = chosen.engineCodes;
      } else if (Array.isArray(body.engine_codes)) {
        const known = new Map(cars.filter((v) => v.engineCode).map((v) => [String(v.engineCode).toUpperCase(), String(v.engineCode)]));
        const wanted = [...new Set((body.engine_codes as unknown[]).map((v) => String(v ?? "").trim().toUpperCase()).filter(Boolean))];
        engineCodes = wanted.map((code) => known.get(code) ?? code);
      }
      // A book whose client answers no engine still gets one from `upload-url` when its families offer exactly one
      // (BU-ENG-22). Read the same way here, so the preview never asks for an engine the upload already knows.
      let settledEngine: string | null = null;
      if (!chosen && !Array.isArray(body.engine_codes)) {
        const offered = await modelEngines(
          supabase,
          [{ platform_id: platformId, make: ownCar.make, model: ownCar.model }, ...extraIds.map((id) => ({ platform_id: id, make: ownCar.make, model: ownCar.model }))],
          {
            market,
            year_from: yearFromInput.value,
            year_to: yearToInput.value,
            month_from: yearFromInput.value != null ? monthFromInput.value : null,
            month_to: yearToInput.value != null ? monthToInput.value : null,
          },
          ownCar.models,
        );
        settledEngine = oneEngineOf(offered);
      }

      // Every car of every family the answer names: (a) judges a whole family, (c) names a car the book's families hold.
      const names = await familyNames(supabase, [platformId, ...extraIds]);
      const familyCars: Record<string, typeof cars> = {};
      const familyWords: Record<string, string> = {};
      for (const id of [platformId, ...extraIds]) {
        familyCars[id] = await createManualJobDb(supabase).loadVersions([id], chosen ? scopeLimitOf({ car_scope: chosen.scope }) : undefined);
        const named = names.get(id);
        familyWords[id] = [named?.make, named?.model].filter(Boolean).join(" ").trim() || "That family";
      }

      const answer = readScopePreview({
        row,
        cars,
        familyCars,
        familyNames: familyWords,
        facts: { pageEngineCc, grades: gradesFromBookFacts(body.book_facts) },
        engineCodes,
        settledEngine,
      });
      return c.json(
        chosen
          ? {
            ...answer,
            // The build dates these versions give, and how they were chosen: exactly what the upload saves.
            confirmed: {
              car_ids: chosen.scope.confirmed,
              basis: chosen.scope.basis,
              note: chosen.scope.note,
              year_from: row.year_from ?? null,
              month_from: row.month_from ?? null,
              year_to: row.year_to ?? null,
              month_to: row.month_to ?? null,
            },
          }
          : answer,
      );
    } catch (err) {
      console.error("[maintenance-manuals] scope-preview failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // 1c. The versions of one model, for a book the owner matches by hand
  // -------------------------------------------------------------------------
  route.post("/maintenance-manuals/model-versions", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWriteResponse(c);
    if (denied) return denied;
    try {
      // A body that is not JSON chose nothing: the line below says so.
      const picked = pickedModelIn(await c.req.json().catch(() => null));
      if (!picked) return c.json({ error: "Choose the make and the model first." }, 400);
      const choices = await carChoicesFor(supabase, {
        picked, make: null, model: null, first_edition_date: null, printed_date: null, model_codes: null, engine_codes: null,
      });
      if (!choices?.cars.length) return c.json({ error: `The ${picked.make} ${picked.model} is not in your catalogue any more. Choose another model.` }, 404);
      return c.json({ car_choices: choices });
    } catch (err) {
      console.error("[maintenance-manuals] model-versions failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // 2. Uploaded: check the file really is the PDF we were told about, then queue its pages
  // -------------------------------------------------------------------------
  route.post("/maintenance-manuals/:id/uploaded", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWriteResponse(c);
    if (denied) return denied;

    const id = String(c.req.param("id") ?? "").trim();
    if (!isUuid(id)) return c.json({ error: "That manual was not found." }, 404);

    const stop = async (reason: string): Promise<Response> => {
      await supabase
        .from("maintenance_manual")
        .update({ status: "stopped", stop_reason: reason, updated_at: pageDay() })
        .eq("id", id);
      return c.json({ error: reason, code: "READ_STOPPED" }, 400) as unknown as Response;
    };

    try {
      const { data: manual, error: manualError } = await supabase
        .from("maintenance_manual")
        .select(MANUAL_COLUMNS)
        .eq("id", id)
        .maybeSingle();
      if (manualError) throw manualError;
      if (!manual) return c.json({ error: "That manual was not found." }, 404);

      const row = manual as Record<string, unknown>;
      if (String(row.status) === "rejected") {
        return c.json({ error: "This manual was rejected, so its file is not read." }, 409);
      }
      // A navigation book is in the library only as a record (BU-ENG-23): its pages are never queued, so no reader
      // call is ever spent on it and no maintenance value can come out of it.
      if (String(row.doc_type ?? "") === "navigation") {
        return c.json({
          error: "This is a navigation manual. Roam does not read it: it holds no maintenance values.",
          code: "NAVIGATION_MANUAL",
        }, 400);
      }

      if (!isManualStorageEnabled()) {
        return c.json({ error: manualStorageOffMessage(), code: "STORAGE_OFF" }, 503);
      }

      const key = String(row.file_key ?? "");
      let head: { size: number; contentType: string | null } | null = null;
      try {
        head = await headManualFile(key);
      } catch (err) {
        console.error("[maintenance-manuals] uploaded head failed", err);
        return c.json({ error: "The file could not be checked right now. Try again in a moment." }, 503);
      }
      if (!head) {
        return await stop("The file did not arrive. Upload it again.");
      }
      if (head.size <= 0) {
        return await stop("The uploaded file is empty. Upload it again.");
      }
      if (head.size > MAX_MANUAL_BYTES) {
        return await stop("That file is bigger than 100 MB. Upload a smaller copy of the manual.");
      }

      let bytes: Uint8Array;
      try {
        bytes = await readManualFile(key);
      } catch (err) {
        console.error("[maintenance-manuals] uploaded read failed", err);
        return c.json({ error: "The file could not be read right now. Try again in a moment." }, 503);
      }

      // R9-1: the bytes are still read — the PDF magic and the file's SHA-256 are checks on the file that arrived — but
      // the page count is the one `upload-url` saved on the row. Opening the whole book again to count its pages is what
      // ran a 479-page Fit book out of memory for nothing the row did not already say.
      const magic = detectFileMagicBytes(bytes.subarray(0, Math.min(bytes.length, 32)));
      const actualSha = await sha256OfBytes(bytes);
      const problem = storedBookProblem({ row, actualSha, magic });
      if (problem) return await stop(problem);

      // Exactly the listed pages: an owner's manual's useful pages are in several places, and reading the span
      // between them would queue a whole book (DOC-03).
      const listed = Array.isArray(row.pages)
        ? (row.pages as unknown[]).map((p) => Number(p)).filter((p) => Number.isInteger(p) && p >= 1)
        : [];
      let pageList: number[];
      if (listed.length) {
        pageList = [...new Set(listed)].sort((a, b) => a - b);
      } else {
        const from = Number(row.page_from ?? 1);
        const to = Number(row.page_to ?? from);
        pageList = [];
        for (let p = from; p <= to; p += 1) pageList.push(p);
      }

      // U1 (CR-07): the page jobs are made by the SAME database call that marks the book uploaded and stamps the
      // cars this book added (BU-ENG-36). A lost call can no longer leave the book at "reading" with nothing queued;
      // if this call fails the book is stopped with a plain reason instead.
      const addedIds = manualAddedCarIds(await c.req.json().catch(() => ({})));
      let queued: number;
      try {
        queued = await markManualUploaded(supabase, { manualId: id, pages: pageList, addedCarIds: addedIds });
      } catch (err) {
        console.error("[maintenance-manuals] uploaded queue failed", err);
        return c.json({ error: UPLOAD_NOT_QUEUED_REASON, code: "READ_NOT_QUEUED" }, 500);
      }

      const { data: refreshed } = await supabase
        .from("maintenance_manual")
        .select(MANUAL_COLUMNS)
        .eq("id", id)
        .maybeSingle();

      return c.json({
        manual: refreshed ?? manual,
        queued: Number(queued ?? pageList.length),
        message: `Reading ${pageList.length} page${pageList.length === 1 ? "" : "s"} in the background.`,
      });
    } catch (err) {
      console.error("[maintenance-manuals] uploaded failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // Car page (Vehicles): the car maker's tyres, battery, bulbs and fluids for one catalogue version (DOC-07/08/09)
  // -------------------------------------------------------------------------
  route.get("/maintenance-manuals/vehicle-specs/:vehicleCatalogId", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    const carId = String(c.req.param("vehicleCatalogId") ?? "").trim();
    if (!isUuid(carId)) return c.json({ error: "That car version was not found." }, 404);
    try {
      const [tyres, bulbs, specs, options] = await Promise.all([
        supabase.from("vehicle_tyre").select("id, position, size, load_speed_index, wheel_size, pressure_kpa, is_optional, label, manual_id, evidence_page").eq("vehicle_catalog_id", carId).order("is_optional").order("position"),
        supabase.from("vehicle_bulb").select("id, position, bulb_ref, wattage_w, is_led, grade_note, label, source_note, manual_id, evidence_page").eq("vehicle_catalog_id", carId).order("position"),
        supabase.from("catalog_spec_value").select("spec_key, value, source_note, trust, trust_route").eq("vehicle_catalog_id", carId).eq("trust_route", "maker_document"),
        // C4c-7: the car's option figures (the coolant "with rear heater", the battery "cold climate") sit under the
        // base figure. Written by the one writer with the same trust route as the base values, so they are read the
        // same way. The table has no evidence page (its note is the page's own words), so no printed_page is sent.
        supabase.from("catalog_spec_value_option").select("spec_key, condition_code, label, value, source_note").eq("vehicle_catalog_id", carId).eq("trust_route", "maker_document").order("spec_key").order("condition_code"),
      ]);
      for (const r of [tyres, bulbs, specs, options]) if (r.error) throw r.error;

      // Printed page numbers: look up each manual's offset once.
      const manualIds = [
        ...new Set(
          [...(tyres.data ?? []), ...(bulbs.data ?? [])]
            .map((r) => String((r as { manual_id?: string | null }).manual_id ?? ""))
            .filter(isUuid),
        ),
      ];
      const offsets = new Map<string, number>();
      if (manualIds.length) {
        const { data: manuals, error: mErr } = await supabase.from("maintenance_manual").select("id, page_offset").in("id", manualIds);
        if (mErr) throw mErr;
        for (const m of (manuals ?? []) as Array<{ id: string; page_offset: number | null }>) offsets.set(m.id, Number(m.page_offset ?? 0));
      }
      const printed = (r: { manual_id?: string | null; evidence_page?: number | null }) =>
        r.evidence_page == null ? null : printedPageOrNull(Number(r.evidence_page), offsets.get(String(r.manual_id ?? "")) ?? 0);

      const [{ data: keys }, { data: conditions }, { data: rangeFlags }] = await Promise.all([
        supabase.from("spec_key").select("key, label, unit"),
        // C4c-7: the condition list is the same fixed list the screens read from @roam/vehicle-catalog-core; its `name`
        // is what a person reads ("Cold climate specification"), never the stored code.
        supabase.from("spec_condition").select("code, name"),
        // Step 4e: the range is information only. One call answers for the car's maker values whether the book prints a
        // figure Roam's normal range did not expect, so the page can say "Outside Roam's normal range - the maker's
        // book prints it". NULL (no range / not a plain number) is not a flag.
        supabase.rpc("mm_car_outside_range", { p_car_id: carId }),
      ]);
      const labelOf = new Map(((keys ?? []) as Array<{ key: string; label: string; unit: string | null }>).map((k) => [k.key, k]));
      const conditionNameOf = new Map(((conditions ?? []) as Array<{ code: string; name: string }>).map((c) => [c.code, c.name]));
      const outsideOf = new Map<string, boolean>();
      for (const flag of (rangeFlags ?? []) as Array<{ spec_key: string; condition_code: string | null; outside_range: boolean | null }>) {
        outsideOf.set(`${flag.spec_key}\u0000${flag.condition_code ?? ""}`, flag.outside_range === true);
      }

      return c.json({
        tyres: ((tyres.data ?? []) as Array<Record<string, unknown>>).map((t) => ({ ...t, printed_page: printed(t) })),
        // Step 4b / G9-6: a bulb's position is a code from the fixed lamp list, and the words the page printed stay
        // beside it (source_note: 'Printed as "…"'). The screen shows the list's name, grouped outside / inside.
        bulbs: ((bulbs.data ?? []) as Array<Record<string, unknown>>).map((b) => {
          const code = String(b.position ?? "");
          return {
            ...b,
            position_name: bulbPositionName(code),
            position_group: bulbPositionGroupOf(code),
            position_sort: bulbPositionOf(code)?.sort ?? 9999,
            printed_name: printedLampFromNote(b.source_note as string | null),
            group_note: b.grade_note ?? null,
            printed_page: printed(b),
          };
        }),
        specs: ((specs.data ?? []) as Array<Record<string, unknown>>).map((s) => ({
          key: String(s.spec_key),
          label: labelOf.get(String(s.spec_key))?.label ?? String(s.spec_key),
          unit: labelOf.get(String(s.spec_key))?.unit ?? null,
          value: s.value,
          source_note: s.source_note ?? null,
          // Step 4e: "Outside Roam's normal range - the maker's book prints it", on the car page.
          outside_range: outsideOf.get(`${String(s.spec_key)}\u0000`) === true,
        })),
        // C4c-7: an option figure per condition, keyed by the spec it qualifies, so a screen shows it under the base
        // figure with the condition's name ("7.2 L — Cold climate specification").
        options: ((options.data ?? []) as Array<Record<string, unknown>>).map((o) => {
          const key = String(o.spec_key);
          const condition = String(o.condition_code);
          return {
            key,
            label: labelOf.get(key)?.label ?? key,
            unit: labelOf.get(key)?.unit ?? null,
            condition,
            condition_name: conditionNameOf.get(condition) ?? condition,
            // Step C (W-04): the book's own words for this figure ("with rear wiper", "light load"). One item can
            // hold several; a figure with no label is the item's plain one.
            printed_label: o.label ?? null,
            value: o.value,
            source_note: o.source_note ?? null,
            outside_range: outsideOf.get(`${key}\u0000${condition}`) === true,
          };
        }),
      });
    } catch (err) {
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // 2b. Step 6 item 3: the car library's one health answer
  // -------------------------------------------------------------------------
  /**
   * Everything the health card at the top of the car library shows, in ONE read-only call (public.mm_health). The
   * database does every count and sum; this route only passes the answer on, so no row is ever added up here (the
   * ledger rule). It must stay under 2 s on live.
   */
  route.get("/maintenance-manuals/health", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const { data, error } = await supabase.rpc("mm_health");
      if (error) throw error;
      return c.json({ health: data ?? null });
    } catch (err) {
      console.error("[maintenance-manuals] health unreadable", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // 3. The model list, with each family's manual state (Dominion data only)
  // -------------------------------------------------------------------------
  // The whole library (Manuals tab "All"): every maker and model in the catalogue, with how many have a document.
  // Built from the catalogue, not from the family list, so models with no document are there too. With ?make=
  // the maker's models come back as well. A family's documents belong to its main car (most catalogue rows),
  // so the Roomy family's manuals count for the Roomy, not for the Tank sold under the same family.
  route.get("/maintenance-manuals/library", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const wantMake = String(c.req.query("make") ?? "").trim().toLowerCase();

      // The server may cap one read at 1,000 rows; read the catalogue and the platforms page by page.
      const readAll = async (table: string, cols: string) => {
        const rows: Array<Record<string, unknown>> = [];
        for (let from = 0; from < 50000; from += 1000) {
          const { data, error } = await supabase.from(table).select(cols).order("id", { ascending: true }).range(from, from + 999);
          if (error) return { data: null, error };
          rows.push(...((data ?? []) as unknown as Array<Record<string, unknown>>));
          if (!data || data.length < 1000) break;
        }
        return { data: rows, error: null };
      };
      const [carRes, platRes, manualRes] = await Promise.all([
        readAll("vehicle_catalog", BODY_CAR_COLUMNS),
        readAll("vehicle_platform", "id, parent_id"),
        supabase
          .from("maintenance_manual")
          .select("id, platform_id, extra_platform_ids, make, model, models, engine_codes, model_codes, title, status, doc_type, market, file_sha256, year_from, year_to, month_from, month_to, uploaded_at, created_at")
          .order("created_at", { ascending: false })
          .limit(5000),
      ]);
      if (carRes.error) throw carRes.error;
      if (platRes.error) throw platRes.error;
      if (manualRes.error) throw manualRes.error;
      // BU-ENG-66: the page-job count each reading book has, so a 0-job upload can say it never finished.
      const libraryReadingIds = [...new Set(((manualRes.data ?? []) as Array<Record<string, unknown>>)
        .filter((manual) => String(manual.status ?? "") === "reading")
        .map((manual) => String(manual.id)))];
      const libraryJobs = new Map<string, number>();
      if (libraryReadingIds.length) {
        const { data: jobs, error: jobsError } = await supabase
          .from("maintenance_manual_page_job")
          .select("manual_id")
          .in("manual_id", libraryReadingIds);
        if (jobsError) throw jobsError;
        for (const job of (jobs ?? []) as Array<{ manual_id: string }>) {
          const manualId = String(job.manual_id);
          libraryJobs.set(manualId, (libraryJobs.get(manualId) ?? 0) + 1);
        }
      }
      const libraryJobCount = (manual: Record<string, unknown>) => libraryJobs.get(String(manual.id)) ?? 0;

      const familyOf = new Map<string, string>();
      for (const p of (platRes.data ?? []) as unknown as Array<{ id: string; parent_id: string | null }>) {
        familyOf.set(String(p.id), String(p.parent_id ?? p.id));
      }

      type Period = { from_year: number | null; from_month: number | null; to_year: number | null; to_month: number | null };
      type ModelAcc = { make: string; model: string; versions: number; from: number | null; to: number | null; open: boolean; families: Set<string>; periods: Map<string, Period> };
      const models = new Map<string, ModelAcc>();
      const familyCars = new Map<string, Map<string, number>>();
      for (const car of (carRes.data ?? []) as Array<Record<string, unknown>>) {
        const make = String(car.make ?? "").trim();
        const model = String(car.model ?? "").trim();
        if (!make || !model) continue;
        const key = `${make.toLowerCase()}|${model.toLowerCase()}`;
        const m = models.get(key) ?? { make, model, versions: 0, from: null, to: null, open: false, families: new Set<string>(), periods: new Map<string, Period>() };
        m.versions += 1;
        const y0 = car.production_start_year == null ? null : Number(car.production_start_year);
        const y1 = car.production_end_year == null ? null : Number(car.production_end_year);
        if (y0 && (m.from == null || y0 < m.from)) m.from = y0;
        if (y1 == null) m.open = true;
        else if (m.to == null || y1 > m.to) m.to = y1;
        // The model's build periods with months (the shelves and the coverage ribbon use these).
        const period: Period = {
          from_year: y0,
          from_month: car.production_start_month == null ? null : Number(car.production_start_month),
          to_year: y1,
          to_month: car.production_end_month == null ? null : Number(car.production_end_month),
        };
        if (period.from_year) m.periods.set(`${period.from_year}-${period.from_month}-${period.to_year}-${period.to_month}`, period);
        const fam = car.platform_id ? familyOf.get(String(car.platform_id)) : undefined;
        if (fam) {
          m.families.add(fam);
          const counts = familyCars.get(fam) ?? new Map<string, number>();
          counts.set(key, (counts.get(key) ?? 0) + 1);
          familyCars.set(fam, counts);
        }
        models.set(key, m);
      }

      // One section per vehicle: make + model + the body the car prints (BU-ENG-40). A car with no body recorded joins
      // the one body every other car of its model prints; a model with two bodies leaves it its own section.
      type SectionAcc = { body: string | null; periods: Map<string, Period>; families: Set<string>; cars: number; from: number | null; to: number | null; open: boolean };
      const carRows = (carRes.data ?? []) as unknown as Array<Record<string, unknown>>;
      const bodyOfCar = (car: Record<string, unknown>) =>
        resolvedBodyOf(String(car.make ?? ""), String(car.model ?? ""), car.body_type == null ? null : String(car.body_type), carRows as unknown as Array<{ make: string; model: string; body_type: string | null }>);
      const sectionsOf = new Map<string, Map<string, SectionAcc>>();
      const sectionMeta = new Map<string, { make: string; model: string; body: string | null }>();
      const familySections = new Map<string, Map<string, number>>();
      for (const car of carRows) {
        const make = String(car.make ?? "").trim();
        const model = String(car.model ?? "").trim();
        if (!make || !model) continue;
        const modelKey = `${make.toLowerCase()}|${model.toLowerCase()}`;
        const body = bodyOfCar(car) ?? null;
        const secKey = sectionKey(make, model, body);
        const secs = sectionsOf.get(modelKey) ?? new Map<string, SectionAcc>();
        const acc = secs.get(secKey) ?? { body, periods: new Map<string, Period>(), families: new Set<string>(), cars: 0, from: null, to: null, open: false };
        acc.cars += 1;
        const y0 = car.production_start_year == null ? null : Number(car.production_start_year);
        const y1 = car.production_end_year == null ? null : Number(car.production_end_year);
        if (y0 && (acc.from == null || y0 < acc.from)) acc.from = y0;
        if (y1 == null) acc.open = true;
        else if (acc.to == null || y1 > acc.to) acc.to = y1;
        const period: Period = {
          from_year: y0,
          from_month: car.production_start_month == null ? null : Number(car.production_start_month),
          to_year: y1,
          to_month: car.production_end_month == null ? null : Number(car.production_end_month),
        };
        if (period.from_year) acc.periods.set(`${period.from_year}-${period.from_month}-${period.to_year}-${period.to_month}`, period);
        const fam = car.platform_id ? familyOf.get(String(car.platform_id)) : undefined;
        if (fam) {
          acc.families.add(fam);
          const counts = familySections.get(fam) ?? new Map<string, number>();
          counts.set(secKey, (counts.get(secKey) ?? 0) + 1);
          familySections.set(fam, counts);
        }
        secs.set(secKey, acc);
        sectionsOf.set(modelKey, secs);
        sectionMeta.set(secKey, { make, model, body });
      }
      // The main vehicle section of each family: most catalogue rows, then by key (the same rule as the plain names).
      const mainSectionOf = new Map<string, string>();
      for (const [fam, counts] of familySections) {
        const best = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
        if (best) mainSectionOf.set(fam, best[0]);
      }
      // The main car of each family: most catalogue rows, then by name (the same rule as the plain family names).
      const mainOf = new Map<string, string>();
      for (const [fam, counts] of familyCars) {
        const best = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
        if (best) mainOf.set(fam, best[0]);
      }

      // Documents per model: one per PDF (copies saved to several families share a fingerprint).
      type Doc = {
        key: string;
        ids: string[];
        /** The copies waiting to be checked (Check specs opens the first). */
        waiting_ids: string[];
        platform_ids: string[];
        title: string;
        doc_type: string | null;
        status: string;
        market: string;
        year_from: number | null;
        year_to: number | null;
        month_from: number | null;
        month_to: number | null;
        uploaded_at: unknown;
        /** The book's make and every badge it prints, and the bodies its own tables print (BU-ENG-39/40). */
        make: string;
        /** The book's own model on record, which names its section when no car carries it (BU-ENG-43). */
        model: string;
        badges: string[];
        body_types: string[];
        /** BU-ENG-66: 0 after five minutes = the upload never finished (see `stuck`). */
        page_jobs: number;
        stuck: boolean;
        /** R9-4: what the health view found wrong with this book, across its copies (0 = nothing known is wrong). */
        problem_count: number;
        /** R9-4: the list's own flag (problem_count > 0), so a screen never has to re-derive it. */
        has_problems: boolean;
      };
      const RANK: Record<string, number> = { reading: 0, waiting_check: 1, stopped: 2, rejected: 3, checked: 4 };
      const num = (v: unknown) => (v == null ? null : Number(v));
      const docsOf = new Map<string, Map<string, Doc>>();
      const mainFamilies = new Map<string, Set<string>>();
      // One book can cover several families (one book, one check): it shows on each of them.
      const placements = ((manualRes.data ?? []) as Array<Record<string, unknown>>).flatMap((man) =>
        familiesOf(man).map((pid) => ({ man, pid })));
      const bookBodies = new Map<string, string[]>();
      const bodiesOf = (man: Record<string, unknown>) => {
        const id = String(man.id ?? "");
        const hit = bookBodies.get(id);
        if (hit) return hit;
        const bodies = bodyTypesOfBook(man, carRows, bodyOfCar);
        bookBodies.set(id, bodies);
        return bodies;
      };
      for (const { man, pid } of placements) {
        const fam = familyOf.get(pid) ?? pid;
        // The book's OWN car first (BU-ENG-25): a twin family's main car is the other twin (Noah for a Voxy book,
        // Probox for a Succeed book). The family's main car is used only for a book saved without its own car.
        const ownKey = man.make && man.model
          ? `${String(man.make).trim().toLowerCase()}|${String(man.model).trim().toLowerCase()}`
          : "";
        const owner = ownKey && models.has(ownKey) ? ownKey : mainOf.get(fam);
        if (!owner) continue;
        const fams = mainFamilies.get(owner) ?? new Set<string>();
        fams.add(fam);
        mainFamilies.set(owner, fams);
        const byKey = docsOf.get(owner) ?? new Map<string, Doc>();
        const dk = String(man.file_sha256 ?? man.id);
        const status = String(man.status ?? "");
        const badges = [
          ...new Set([
            ...(Array.isArray(man.models) ? (man.models as unknown[]).map((b) => String(b ?? "").trim()) : []),
            String(man.model ?? "").trim(),
          ].filter(Boolean)),
        ];
        const bodies = bodiesOf(man);
        const jobs = libraryJobCount(man);
        const stuck = stuckUpload(status, man.uploaded_at ?? man.created_at, jobs);
        const cur = byKey.get(dk);
        if (cur) {
          if (!cur.ids.includes(String(man.id))) cur.ids.push(String(man.id));
          if (status === "waiting_check" && !cur.waiting_ids.includes(String(man.id))) cur.waiting_ids.push(String(man.id));
          if (!cur.platform_ids.includes(fam)) cur.platform_ids.push(fam);
          for (const b of bodies) if (!cur.body_types.includes(b)) cur.body_types.push(b);
          if ((RANK[status] ?? 0) < (RANK[cur.status] ?? 0)) cur.status = status;
          cur.page_jobs += jobs;
          cur.stuck = cur.page_jobs === 0 && (cur.stuck || stuck);
        } else {
          byKey.set(dk, {
            key: dk,
            ids: [String(man.id)],
            waiting_ids: status === "waiting_check" ? [String(man.id)] : [],
            platform_ids: [fam],
            title: String(man.title ?? ""),
            doc_type: man.doc_type == null ? null : String(man.doc_type),
            status,
            market: String(man.market ?? ""),
            year_from: num(man.year_from),
            year_to: num(man.year_to),
            month_from: num(man.month_from),
            month_to: num(man.month_to),
            uploaded_at: man.uploaded_at ?? man.created_at ?? null,
            make: String(man.make ?? "").trim(),
            model: String(man.model ?? "").trim(),
            badges,
            body_types: bodies,
            page_jobs: jobs,
            stuck,
            problem_count: 0,
            has_problems: false,
          });
        }
        docsOf.set(owner, byKey);
      }
      // Every document once, for the vehicle sections below (a book can sit in more than one section).
      const allDocs = [...new Map(
        [...docsOf.values()].flatMap((byKey) => [...byKey.values()]).map((doc) => [doc.key, doc] as const),
      ).values()];

      // R9-4: one query for the whole library (never one per book). A copy of a PDF saved to two families is the same
      // book, so its copies' problems are not added up twice: the largest copy's count stands for the book.
      const libraryProblems = await bookProblemCounts(supabase, allDocs.flatMap((doc) => doc.ids)).catch((err) => {
        console.error("[maintenance-manuals] library problem counts failed", err);
        return new Map<string, number>();
      });
      for (const doc of allDocs) {
        doc.problem_count = doc.ids.reduce((most, id) => Math.max(most, libraryProblems.get(String(id)) ?? 0), 0);
        doc.has_problems = doc.problem_count > 0;
      }

      // One entry per vehicle section: make + model + body (BU-ENG-40). A model with no car row keeps one section, so
      // a book whose model the catalogue never recorded is never lost.
      type SectionRow = {
        key: string;
        make: string;
        model: string;
        body: string | null;
        versions: number;
        yearFrom: number | null;
        yearTo: number | null;
        periods: Period[];
        platformIds: string[];
        mainPlatformIds: string[];
        documentPlatformIds: string[];
        docs: Doc[];
      };
      const periodSort = (a: Period, b: Period) =>
        (a.from_year ?? 0) * 12 + (a.from_month ?? 1) - ((b.from_year ?? 0) * 12 + (b.from_month ?? 1));
      const sectionRows: SectionRow[] = [];
      for (const [modelKey, m] of models) {
        const secs = sectionsOf.get(modelKey);
        if (!secs || !secs.size) {
          const docs = allDocs.filter(
            (d) => d.make.toLowerCase() === m.make.toLowerCase() && d.badges.some((b) => b.toLowerCase() === m.model.toLowerCase()),
          );
          const families = [...m.families];
          sectionRows.push({
            key: modelKey,
            make: m.make,
            model: m.model,
            body: null,
            versions: m.versions,
            yearFrom: m.from,
            yearTo: m.open ? null : m.to,
            periods: [...m.periods.values()].sort(periodSort),
            platformIds: families,
            mainPlatformIds: families.filter((f) => mainOf.get(f) === modelKey),
            documentPlatformIds: [...new Set([...(mainFamilies.get(modelKey) ?? []), ...docs.flatMap((d) => d.platform_ids)])],
            docs,
          });
          continue;
        }
        for (const [secKey, acc] of secs) {
          const meta = sectionMeta.get(secKey) ?? { make: m.make, model: m.model, body: acc.body };
          const docs = allDocs.filter(
            (d) =>
              d.make.toLowerCase() === meta.make.toLowerCase() &&
              d.badges.some((b) => b.toLowerCase() === meta.model.toLowerCase()) &&
              // A book whose tables prove their bodies shows only under those (BU-ENG-39); no proof covers the badge.
              (d.body_types.length === 0 ||
                (meta.body != null && d.body_types.some((x) => x.toLowerCase() === meta.body!.toLowerCase()))),
          );
          const families = [...acc.families];
          sectionRows.push({
            key: secKey,
            make: meta.make,
            model: meta.model,
            body: meta.body,
            versions: acc.cars,
            yearFrom: acc.from,
            yearTo: acc.open ? null : acc.to,
            periods: [...acc.periods.values()].sort(periodSort),
            platformIds: families,
            mainPlatformIds: families.filter((f) => mainSectionOf.get(f) === secKey),
            documentPlatformIds: [...new Set(docs.flatMap((d) => d.platform_ids))],
            docs,
          });
        }
      }

      // A book whose model (and every badge it lists) no catalogue car carries is its own vehicle: its own section,
      // named after the book's make + model (BU-ENG-43). It is never filed under its family's main vehicle — that
      // fallback (BU-ENG-40) put the HiAce Commuter books inside the Regiusace section. The client files it the same
      // way (apps/admin/.../library/libraryModel.ts, groupLibrary).
      const sectionByKey = new Map(sectionRows.map((sec) => [sec.key, sec]));
      const matchedDocs = new Set(sectionRows.flatMap((sec) => sec.docs.map((d) => d.key)));
      for (const d of allDocs) {
        if (matchedDocs.has(d.key)) continue;
        // A book that names no vehicle at all keeps the oldest rule: it stays on its family's main vehicle.
        if (!d.make || !d.model) {
          for (const fam of d.platform_ids) {
            const key = mainSectionOf.get(fam);
            const sec = key ? sectionByKey.get(key) : undefined;
            if (!sec) continue;
            sec.docs.push(d);
            for (const pid of d.platform_ids) if (!sec.documentPlatformIds.includes(pid)) sec.documentPlatformIds.push(pid);
            matchedDocs.add(d.key);
            break;
          }
          continue;
        }
        const secKey = sectionKey(d.make, d.model, null);
        let sec = sectionByKey.get(secKey);
        if (!sec) {
          // No car stands behind this section: its versions are none, and its shelves are the books' own years, so
          // the model page has a period to draw each book on.
          sec = {
            key: secKey,
            make: d.make,
            model: d.model,
            body: null,
            versions: 0,
            yearFrom: d.year_from,
            yearTo: d.year_to,
            periods: [],
            platformIds: [...d.platform_ids],
            mainPlatformIds: [],
            documentPlatformIds: [...d.platform_ids],
            docs: [],
          };
          sectionRows.push(sec);
          sectionByKey.set(secKey, sec);
        }
        sec.docs.push(d);
        for (const pid of d.platform_ids) if (!sec.documentPlatformIds.includes(pid)) sec.documentPlatformIds.push(pid);
        if (d.year_from != null && (sec.yearFrom == null || d.year_from < sec.yearFrom)) sec.yearFrom = d.year_from;
        if (d.year_to == null) sec.yearTo = null;
        else if (sec.yearTo != null && d.year_to > sec.yearTo) sec.yearTo = d.year_to;
        const period: Period = { from_year: d.year_from, from_month: d.month_from, to_year: d.year_to, to_month: d.month_to };
        const periodKey = (p: Period) => `${p.from_year}-${p.from_month}-${p.to_year}-${p.to_month}`;
        if (period.from_year && !sec.periods.some((p) => periodKey(p) === periodKey(period))) sec.periods.push(period);
        sec.periods.sort(periodSort);
        matchedDocs.add(d.key);
      }

      type Maker = {
        make: string;
        models: number;
        versions: number;
        models_with_document: number;
        documents: number;
        covers: Array<{ model: string; doc_type: string | null; year: number | null }>;
      };
      const makers = new Map<string, Maker>();
      const makerDocs = new Map<string, Set<string>>();
      for (const sec of sectionRows) {
        const mk = makers.get(sec.make.toLowerCase()) ?? { make: sec.make, models: 0, versions: 0, models_with_document: 0, documents: 0, covers: [] };
        mk.models += 1;
        mk.versions += sec.versions;
        if (sec.docs.length) mk.models_with_document += 1;
        const set = makerDocs.get(sec.make.toLowerCase()) ?? new Set<string>();
        for (const d of sec.docs) set.add(d.key);
        makerDocs.set(sec.make.toLowerCase(), set);
        makers.set(sec.make.toLowerCase(), mk);
      }
      for (const [make, set] of makerDocs) {
        const mk = makers.get(make);
        if (mk) mk.documents = set.size;
      }
      // Up to three covers per maker: one per section first (C-HR, Roomy, then the Lite Ace van and truck).
      for (const round of [0, 1, 2]) {
        for (const sec of sectionRows) {
          const mk = makers.get(sec.make.toLowerCase());
          const d = sec.docs[round];
          const titleYear = d?.title.match(/\b(19[5-9]\d|20\d\d)\b/);
          if (mk && d && mk.covers.length < 3) {
            mk.covers.push({ model: [sec.model, sec.body].filter(Boolean).join(" "), doc_type: d.doc_type, year: titleYear ? Number(titleYear[1]) : d.year_from });
          }
        }
      }
      const makerList = [...makers.values()];

      const out: Record<string, unknown> = {
        totals: {
          makers: makerList.length,
          models: sectionRows.length,
          versions: makerList.reduce((n, m) => n + m.versions, 0),
          models_with_document: makerList.reduce((n, m) => n + m.models_with_document, 0),
          documents: makerList.reduce((n, m) => n + m.documents, 0),
        },
        makers: makerList,
      };
      if (wantMake) {
        out.models = sectionRows
          .filter((sec) => sec.make.toLowerCase() === wantMake)
          .map((sec) => ({
            make: sec.make,
            model: sec.model,
            body: sec.body,
            versions: sec.versions,
            year_from: sec.yearFrom,
            year_to: sec.yearTo,
            periods: sec.periods,
            // Families the section's cars sit in (to add a document), and those whose documents are this section's.
            platform_ids: sec.platformIds,
            // Families whose main car is this vehicle.
            main_platform_ids: sec.mainPlatformIds,
            document_platform_ids: sec.documentPlatformIds,
            documents: sec.docs,
          }));
        // 74-25: every 型式 a book of this make has saved (wagon W dropped), the same set mm_remove_book_cars keeps
        // (74-16), so the "Cars these books print" check never lists a removal the server will always skip.
        const savedCodes = new Set<string>();
        for (const man of (manualRes.data ?? []) as Array<Record<string, unknown>>) {
          if (String(man.make ?? "").trim().toLowerCase() !== wantMake || !Array.isArray(man.model_codes)) continue;
          for (const code of man.model_codes as unknown[]) {
            const c = String(code ?? "").trim().toUpperCase().replace(/W$/, "");
            if (c) savedCodes.add(c);
          }
        }
        out.saved_codes = [...savedCodes].sort();
      }
      // Cars the worker could not match after 5 tries (BU-ENG-16): the owner sees them here, on the library, not only
      // in the worker's log. Editing the car in the catalogue queues it again by itself.
      const { data: stuckCars } = await supabase
        .from("maintenance_manual_car_match")
        .select("vehicle_catalog_id, attempts, last_error, queued_at")
        .gte("attempts", 5)
        .order("queued_at", { ascending: true })
        .limit(50);
      const stuck = (stuckCars ?? []) as Array<{ vehicle_catalog_id: string; attempts: number; last_error: string | null; queued_at: string }>;
      let stalledCars: Array<{ car_id: string; label: string; attempts: number; last_error: string | null; queued_at: string }> = [];
      if (stuck.length) {
        const { data: stuckRows } = await supabase
          .from("vehicle_catalog")
          .select("id, make, model, chassis_code, engine_code")
          .in("id", stuck.map((q) => q.vehicle_catalog_id));
        const labelOf = new Map(
          ((stuckRows ?? []) as Array<Record<string, unknown>>).map((car) => [
            String(car.id),
            [car.make, car.model, car.chassis_code, car.engine_code].filter(Boolean).join(" "),
          ]),
        );
        stalledCars = stuck.map((q) => ({
          car_id: q.vehicle_catalog_id,
          label: labelOf.get(String(q.vehicle_catalog_id)) ?? "A car",
          attempts: Number(q.attempts),
          last_error: q.last_error ?? null,
          queued_at: q.queued_at,
        }));
      }
      out.stalled_cars = stalledCars;
      return c.json(out);
    } catch (err) {
      console.error("[maintenance-manuals] library failed", err);
      return c.json({ error: "The library could not be loaded." }, 500);
    }
  });

  route.get("/maintenance-manuals", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;

    try {
      const platformId = String(c.req.query("platform_id") ?? "").trim();
      const hasManualRaw = String(c.req.query("has_manual") ?? "").trim().toLowerCase();
      const q = String(c.req.query("q") ?? "").trim();
      const page = Math.max(1, Number(c.req.query("page") ?? 1) || 1);

      const manualPlatformIds: string[] = [];
      if (hasManualRaw === "true" || hasManualRaw === "false") {
        const { data: manualRows, error: manualError } = await supabase
          .from("maintenance_manual")
          .select("platform_id, extra_platform_ids");
        if (manualError) throw manualError;
        for (const row of (manualRows ?? []) as Array<Record<string, unknown>>) {
          for (const pid of familiesOf(row)) {
            if (!manualPlatformIds.includes(pid)) manualPlatformIds.push(pid);
          }
        }
      }

      let query = supabase
        .from("vehicle_platform")
        .select("id, code, maker, label, parent_id", { count: "exact" })
        .is("parent_id", null)
        .order("code", { ascending: true });

      if (isUuid(platformId)) query = query.eq("id", platformId);
      if (q) {
        const like = q.replace(/[%,()]/g, " ").replace(/\s+/g, " ").trim();
        if (like) {
          // People search by make and model ("Toyota Roomy"), so also find the families whose catalogue cars match.
          const words = like.split(" ").slice(0, 3);
          let carQuery = carsForBooks(supabase, "platform_id").not("platform_id", "is", null).limit(400);
          // The body is a vehicle's own word now (BU-ENG-40): searching "truck" finds the Liteace / Townace trucks.
          for (const w of words) carQuery = carQuery.or(`make.ilike.%${w}%,model.ilike.%${w}%,body_type.ilike.%${w}%`);
          const { data: carHits, error: carHitError } = await carQuery;
          if (carHitError) throw carHitError;
          const hitPlatforms = [...new Set(((carHits ?? []) as Array<{ platform_id: string }>).map((r) => r.platform_id))];
          const familyIds = new Set<string>();
          if (hitPlatforms.length) {
            const { data: hitRows, error: hitRowError } = await supabase
              .from("vehicle_platform")
              .select("id, parent_id")
              .in("id", hitPlatforms);
            if (hitRowError) throw hitRowError;
            for (const p of (hitRows ?? []) as Array<{ id: string; parent_id: string | null }>) {
              familyIds.add(p.parent_id ?? p.id);
            }
          }
          const ors = [`code.ilike.%${like}%`, `maker.ilike.%${like}%`, `label.ilike.%${like}%`];
          if (familyIds.size) ors.push(`id.in.(${[...familyIds].join(",")})`);
          query = query.or(ors.join(","));
        }
      }
      if (hasManualRaw === "true") {
        if (!manualPlatformIds.length) return c.json({ items: [], page, page_size: PAGE_SIZE, total: 0 });
        query = query.in("id", manualPlatformIds);
      } else if (hasManualRaw === "false") {
        if (manualPlatformIds.length) query = query.not("id", "in", `(${manualPlatformIds.join(",")})`);
      }

      const from = (page - 1) * PAGE_SIZE;
      const { data: platforms, error: platformError, count } = await query.range(from, from + PAGE_SIZE - 1);
      if (platformError) throw platformError;

      const ids = ((platforms ?? []) as Array<Record<string, unknown>>).map((row) => String(row.id));
      const manualsByPlatform = new Map<string, Array<Record<string, unknown>>>();
      if (ids.length) {
        const { data: manuals, error: manualError } = await supabase
          .from("maintenance_manual")
          .select(MANUAL_COLUMNS)
          .or(`platform_id.in.(${ids.join(",")}),extra_platform_ids.ov.{${ids.join(",")}}`)
          .order("created_at", { ascending: false });
        if (manualError) throw manualError;
        // A book that covers several families is listed under each of them.
        for (const manual of (manuals ?? []) as Array<Record<string, unknown>>) {
          for (const pid of familiesOf(manual).filter((f) => ids.includes(f))) {
            const list = manualsByPlatform.get(pid) ?? [];
            list.push(manual);
            manualsByPlatform.set(pid, list);
          }
        }
      }
      // BU-ENG-66: how many page jobs each reading book has. Zero five minutes after saving means the upload never
      // finished, and the library offers the file again instead of a silent "reading".
      const readingIds = [...new Set([...manualsByPlatform.values()].flat()
        .filter((manual) => String(manual.status ?? "") === "reading")
        .map((manual) => String(manual.id)))];
      const pageJobsByManual = new Map<string, number>();
      if (readingIds.length) {
        const { data: jobs, error: jobsError } = await supabase
          .from("maintenance_manual_page_job")
          .select("manual_id")
          .in("manual_id", readingIds);
        if (jobsError) throw jobsError;
        for (const job of (jobs ?? []) as Array<{ manual_id: string }>) {
          const manualId = String(job.manual_id);
          pageJobsByManual.set(manualId, (pageJobsByManual.get(manualId) ?? 0) + 1);
        }
      }

      // Plain names for the screen: "Toyota Roomy 2016–2020", never the platform code (owner rule).
      const names = await familyNames(supabase, ids);

      // The cars of these families and of the page's makes: the library's vehicle sections (make + model + body) and
      // the bodies each book's own tables print (BU-ENG-39/40). Cars of a child platform belong to its family.
      const { data: childRows } = ids.length
        ? await supabase.from("vehicle_platform").select("id, parent_id").in("parent_id", ids)
        : { data: [] as Array<{ id: string; parent_id: string }> };
      const familyOfPlatform = new Map<string, string>();
      for (const id of ids) familyOfPlatform.set(id, id);
      for (const child of (childRows ?? []) as Array<{ id: string; parent_id: string }>) {
        familyOfPlatform.set(String(child.id), String(child.parent_id));
      }
      const pageManuals = [...manualsByPlatform.values()].flat() as Array<Record<string, unknown>>;
      // R9-4: one query for every book on this page (never one per book), so a row can say it has problems.
      const problemCounts = await bookProblemCounts(supabase, pageManuals.map((m) => m.id)).catch((err) => {
        console.error("[maintenance-manuals] problem counts failed", err);
        return new Map<string, number>();
      });
      for (const manual of pageManuals) manual.problem_count = problemCounts.get(String(manual.id)) ?? 0;
      const itemMakes = [...new Set(pageManuals.map((m) => String(m.make ?? "").trim()).filter(Boolean))];
      const carRows = await readBodyCars(supabase, {
        platformIds: [...ids, ...[...familyOfPlatform.keys()].filter((id) => !ids.includes(id))],
        makes: itemMakes,
      });
      const bodyOfCar = (car: Record<string, unknown>) =>
        resolvedBodyOf(String(car.make ?? ""), String(car.model ?? ""), car.body_type == null ? null : String(car.body_type), carRows as Array<{ make: string; model: string; body_type: string | null }>);
      const carsByFamily = new Map<string, Array<Record<string, unknown>>>();
      for (const car of carRows) {
        const fam = familyOfPlatform.get(String(car.platform_id ?? ""));
        if (!fam || !ids.includes(fam)) continue;
        const list = carsByFamily.get(fam) ?? [];
        list.push(car);
        carsByFamily.set(fam, list);
      }
      const bodiesOfManual = new Map<string, string[]>();
      const bookBodies = (manual: Record<string, unknown>) => {
        const id = String(manual.id ?? "");
        const hit = bodiesOfManual.get(id);
        if (hit) return hit;
        const bodies = bodyTypesOfBook(manual, carRows, bodyOfCar);
        bodiesOfManual.set(id, bodies);
        return bodies;
      };

      const items = ((platforms ?? []) as Array<Record<string, unknown>>).map((platform) => {
        const pid = String(platform.id);
        const manuals = manualsByPlatform.get(pid) ?? [];
        const plainName = names.get(pid);
        return {
          platform_id: pid,
          code: String(platform.code ?? ""),
          maker: platform.maker == null ? null : String(platform.maker),
          label: platform.label == null ? null : String(platform.label),
          name: plainName?.name ?? null,
          also_sold_as: plainName?.also ?? [],
          catalogue_cars: plainName?.cars ?? 0,
          // For the library: the main car word for word, its drivetrain and its build periods with months.
          make: plainName?.make ?? null,
          model: plainName?.model ?? null,
          drivetrain: plainName?.drivetrain ?? null,
          periods: plainName?.periods ?? [],
          // Every car in this family, so the library's sections can be make + model + body (BU-ENG-40).
          cars: (carsByFamily.get(pid) ?? []).map(carSummary),
          manual_status: manuals.length ? String(manuals[0].status ?? "") : "none",
          manuals: manuals.map((manual) => ({
            id: String(manual.id),
            // BU-ENG-66: 0 page jobs after five minutes = the upload never finished.
            page_jobs: pageJobsByManual.get(String(manual.id)) ?? 0,
            stuck: stuckUpload(manual.status, manual.uploaded_at ?? manual.created_at, pageJobsByManual.get(String(manual.id)) ?? 0),
            // The book's OWN car (BU-ENG-25): a twin family ("ZRR80G — Toyota Esquire, Toyota Noah, Toyota Voxy")
            // names its first car, so the library files each book by these, never by the family's make and model.
            make: manual.make == null ? null : String(manual.make),
            model: manual.model == null ? null : String(manual.model),
            // The badges a twin book prints (BU-ENG-32) and the bodies its own tables print (BU-ENG-39/40).
            models: Array.isArray(manual.models) ? (manual.models as unknown[]).map(String) : null,
            body_types: bookBodies(manual),
            market: String(manual.market ?? ""),
            title: String(manual.title ?? ""),
            status: String(manual.status ?? ""),
            page_from: Number(manual.page_from ?? 0),
            page_to: Number(manual.page_to ?? 0),
            page_count: Number(manual.page_count ?? 0),
            page_offset: Number(manual.page_offset ?? 0),
            progress_page: manual.progress_page == null ? null : Number(manual.progress_page),
            created_at: manual.created_at ?? null,
            doc_type: manual.doc_type == null ? null : String(manual.doc_type),
            file_sha256: manual.file_sha256 == null ? null : String(manual.file_sha256),
            pages_count: Array.isArray(manual.pages) ? (manual.pages as unknown[]).length : null,
            year_from: manual.year_from == null ? null : Number(manual.year_from),
            year_to: manual.year_to == null ? null : Number(manual.year_to),
            month_from: manual.month_from == null ? null : Number(manual.month_from),
            month_to: manual.month_to == null ? null : Number(manual.month_to),
            printed_date: manual.printed_date ?? null,
            uploaded_at: manual.uploaded_at ?? null,
            checked_at: manual.checked_at ?? null,
            engine_codes: Array.isArray(manual.engine_codes) ? (manual.engine_codes as unknown[]).map(String) : null,
            // R9-4: what the health view found wrong with this book (0 = nothing known is wrong).
            problem_count: Number(manual.problem_count ?? 0),
            has_problems: Number(manual.problem_count ?? 0) > 0,
          })),
        };
      });

      return c.json({ items, page, page_size: PAGE_SIZE, total: Number(count ?? items.length) });
    } catch (err) {
      console.error("[maintenance-manuals] list failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // 4. One manual: progress, its pages, and the draft rows by page
  // -------------------------------------------------------------------------
  /**
   * The owner's one answer for the cars of this book whose market is not proven (market design §7). Only cars with
   * no market are set (never an owner answer or a type-code proof), who/when/why is kept, and the book's waiting
   * values are placed again. `car_ids` narrows it to some of those cars; otherwise every unproven car of the book.
   */
  /**
   * BU-ENG-74 — "Add these cars": the facts a book prints for cars the catalogue already has, and the book's own 型式
   * codes. New cars are created before this call through the catalogue's own create route. One transaction in
   * `mm_apply_book_cars`; a car that changed since the panel read it is skipped and named.
   */
  route.post("/maintenance-manuals/book-cars", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWriteResponse(c);
    if (denied) return denied;
    try {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const parsed = parseBookCarsBody(body);
      if ("error" in parsed) return c.json({ error: parsed.error }, 400);
      const none = { filled: 0, books: 0, queued: 0, skipped: [] as unknown[], removed: [] as unknown[] };
      if (!parsed.lines.length && !parsed.books.length && !parsed.removes.length) return c.json(none);
      const actor = catalogActorId(c);
      const pActor = isUuid(String(actor ?? "")) ? actor : null;
      let out: Record<string, unknown> = { ...none };
      if (parsed.lines.length || parsed.books.length) {
        const { data, error } = await supabase.rpc("mm_apply_book_cars", {
          p_lines: parsed.lines,
          p_books: parsed.books,
          p_actor: pActor,
          p_reason: parsed.reason,
        });
        if (error) throw error;
        out = { ...out, ...((data ?? {}) as Record<string, unknown>) };
      }
      // 2 Dec owner rule: the book is the truth — the model's cars no book prints go (mm_remove_book_cars).
      if (parsed.removes.length) {
        const { data, error } = await supabase.rpc("mm_remove_book_cars", { p_lines: parsed.removes, p_actor: pActor, p_reason: parsed.reason });
        if (error) throw error;
        const r = (data ?? {}) as { removed?: unknown[]; skipped?: unknown[] };
        out.removed = r.removed ?? [];
        out.skipped = [...((out.skipped as unknown[]) ?? []), ...(r.skipped ?? [])];
      }
      return c.json(out);
    } catch (err) {
      console.error("[maintenance-manuals] book-cars failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  route.post("/maintenance-manuals/:id/cars-market", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWriteResponse(c);
    if (denied) return denied;
    const id = String(c.req.param("id") ?? "").trim();
    if (!isUuid(id)) return c.json({ error: "That manual was not found." }, 404);
    try {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const market = toMarket(body.market);
      if (!market) return c.json({ error: "Choose the market these cars were sold in." }, 400);
      const { data: manual, error: manualError } = await supabase.from("maintenance_manual").select(MANUAL_COLUMNS).eq("id", id).maybeSingle();
      if (manualError) throw manualError;
      if (!manual) return c.json({ error: "That manual was not found." }, 404);
      const row = manual as Record<string, unknown>;
      const cars = await createManualJobDb(supabase).loadVersions(familiesOf(row), {
        make: row.make == null ? null : String(row.make),
        model: row.model == null ? null : String(row.model),
        models: Array.isArray(row.models) ? (row.models as unknown[]).map(String) : null,
        ...scopeLimitOf(row),
      });
      const wanted = Array.isArray(body.car_ids) ? new Set((body.car_ids as unknown[]).map(String).filter(isUuid)) : null;
      const unknown = cars.filter((v) => !toMarket(v.market) && (!wanted || wanted.has(v.id))).map((v) => v.id);
      if (!unknown.length) return c.json({ manual: row, message: "Every car of this book already has its market." });
      const { data: done, error: setError } = await supabase.rpc("mm_set_cars_market", {
        p_car_ids: unknown,
        p_market: market,
        p_actor: isUuid(String(catalogActorId(c) ?? "")) ? catalogActorId(c) : null,
        p_reason: `Owner answer on ${String(row.title ?? "a manual")}`,
      });
      if (setError) throw setError;
      const changed = await retickDrafts(supabase, row);
      const n = Number(done ?? 0);
      return c.json({
        manual: row,
        message: `${n} car${n === 1 ? " is" : "s are"} now recorded as ${market}. ${changed} waiting value${changed === 1 ? " was" : "s were"} placed again.`,
      });
    } catch (err) {
      console.error("[maintenance-manuals] cars-market failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  /** The book's own market, corrected (market design §9 item 7: the European C-HR book was filed GEN). */
  route.patch("/maintenance-manuals/:id/market", requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    const id = String(c.req.param("id") ?? "").trim();
    if (!isUuid(id)) return c.json({ error: "That manual was not found." }, 404);
    try {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const market = toMarket(body.market);
      if (!market) return c.json({ error: "Choose the market the book is written for." }, 400);
      const { data: manual, error: manualError } = await supabase.from("maintenance_manual").select(MANUAL_COLUMNS).eq("id", id).maybeSingle();
      if (manualError) throw manualError;
      if (!manual) return c.json({ error: "That manual was not found." }, 404);
      const row = manual as Record<string, unknown>;
      const { error: saveError } = await supabase
        .from("maintenance_manual")
        .update({ market, updated_at: new Date().toISOString() })
        .eq("id", id);
      if (saveError) throw saveError;
      await supabase.from("dominion_audit_log").insert({
        actor: isUuid(String(catalogActorId(c) ?? "")) ? catalogActorId(c) : null,
        action: "manual_market_set",
        table_name: "maintenance_manual",
        row_id: id,
        before: { market: row.market ?? null },
        after: { market },
      });
      const changed = await retickDrafts(supabase, { ...row, market });
      return c.json({
        manual: { ...row, market },
        message: `This book is now recorded as written for ${market}. ${changed} waiting value${changed === 1 ? " was" : "s were"} placed again; approved values were not changed.`,
      });
    } catch (err) {
      console.error("[maintenance-manuals] market failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  /**
   * The owner says which engine the book is for (review 3a): one answer per book. `engine_codes: []` = the whole
   * line. Every waiting value is then placed again by the one rule; approved values are never touched.
   */
  route.post("/maintenance-manuals/:id/engine", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWriteResponse(c);
    if (denied) return denied;
    const id = String(c.req.param("id") ?? "").trim();
    if (!isUuid(id)) return c.json({ error: "That manual was not found." }, 404);
    try {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (!Array.isArray(body.engine_codes)) return c.json({ error: "Choose the engine this book is for, or the whole line." }, 400);
      const { data: manual, error: manualError } = await supabase.from("maintenance_manual").select(MANUAL_COLUMNS).eq("id", id).maybeSingle();
      if (manualError) throw manualError;
      if (!manual) return c.json({ error: "That manual was not found." }, 404);
      const row = manual as Record<string, unknown>;
      if (String(row.status) === "rejected") return c.json({ error: "This manual was rejected, so nothing is placed from it." }, 409);

      // The book's own printed engine codes are the answer (BU-ENG-34): a code the catalogue's cars of this book lack
      // is kept as the book prints it, never refused. The car it names is offered by the missing-vehicle flow.
      const cars = await createManualJobDb(supabase).loadVersions(familiesOf(row), {
        make: row.make == null ? null : String(row.make),
        model: row.model == null ? null : String(row.model),
        models: Array.isArray(row.models) ? (row.models as unknown[]).map(String) : null,
        ...scopeLimitOf(row),
      });
      const known = new Map(cars.filter((v) => v.engineCode).map((v) => [String(v.engineCode).toUpperCase(), String(v.engineCode)]));
      const wanted = [...new Set((body.engine_codes as unknown[]).map((v) => String(v ?? "").trim().toUpperCase()).filter(Boolean))];
      const codes = wanted.map((code) => known.get(code) ?? code);
      const note = String(body.engine_note ?? "").trim().slice(0, 120) || null;

      const { error: saveError } = await supabase
        .from("maintenance_manual")
        .update({ engine_codes: codes, engine_note: note, updated_at: new Date().toISOString() })
        .eq("id", id);
      if (saveError) throw saveError;
      const changed = await retickDrafts(supabase, { ...row, engine_codes: codes });
      return c.json({
        manual: { ...row, engine_codes: codes, engine_note: note },
        message: `${codes.length ? `This book is now for the ${codes.join(", ")}.` : "This book is now for the whole line."} ${changed} waiting value${changed === 1 ? " was" : "s were"} placed again; approved values were not changed.`,
      });
    } catch (err) {
      console.error("[maintenance-manuals] engine failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  route.post("/maintenance-manuals/:id/add-to-family", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWriteResponse(c);
    if (denied) return denied;
    const id = String(c.req.param("id") ?? "").trim();
    if (!isUuid(id)) return c.json({ error: "That manual was not found." }, 404);
    try {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const target = String(body.platform_id ?? "").trim();
      if (!isUuid(target)) return c.json({ error: "Choose the family to add the document to." }, 400);

      const { data: manual, error: manualError } = await supabase.from("maintenance_manual").select(MANUAL_COLUMNS).eq("id", id).maybeSingle();
      if (manualError) throw manualError;
      if (!manual) return c.json({ error: "That manual was not found." }, 404);
      const row = manual as Record<string, unknown>;
      if (String(row.status) === "rejected") return c.json({ error: "This manual was rejected, so it is not added anywhere." }, 409);

      // Only a family of the same car (same make and model as its main car).
      const siblings = await siblingFamilies(supabase, String(row.platform_id ?? ""), String(row.file_sha256 ?? ""), familiesOf(row));
      const sibling = siblings.find((f) => f.platform_id === target);
      if (!sibling) return c.json({ error: "That family is not the same car, so this document cannot be added to it." }, 400);
      if (sibling.has_document) return c.json({ error: "That family already has this document." }, 409);

      // One book, one check: the family is linked to this same book (no second copy, no second read).
      const families = [...familiesOf(row), target];
      const extra = families.filter((f) => f !== String(row.platform_id));
      const { error: linkError } = await supabase
        .from("maintenance_manual")
        .update({ extra_platform_ids: extra, updated_at: new Date().toISOString() })
        .eq("id", id);
      if (linkError) throw linkError;
      // A note's approved schedule rules go to the new family's cars they fit.
      const { error: shareError } = await supabase.rpc("maintenance_manual_share_rules", { p_manual_id: id });
      if (shareError) console.error("[maintenance-manuals] share rules after link failed", shareError);
      // Never silent (review 12.2): a family that did not get the book's rules is named in the answer.
      const shareProblem = shareError ? ` The book's schedule rules could not be shared with ${sibling.name || "that family"}: ${plain(shareError)}.` : "";

      // Values still waiting are placed again by the one rule, across every car of the book.
      const reticked = await retickDrafts(supabase, { ...row, extra_platform_ids: extra });
      return c.json({
        manual: { ...row, extra_platform_ids: extra },
        message: `${sibling.name || "That family"} now uses this document. ${reticked} waiting value${reticked === 1 ? " was" : "s were"} ticked again for its cars; values approved before stay on the cars they were approved for.${shareProblem}`,
      });
    } catch (err) {
      console.error("[maintenance-manuals] add-to-family failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // Verified vs unverified catalogue (owner, 28 Nov 2026): the catalogue is AI placeholder data until a maker's
  // manual stands behind it. Per car: its status, the manuals behind it and the figures they wrote.
  route.get("/maintenance-manuals/verification", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const ids = [...new Set(String(c.req.query("ids") ?? "").split(",").map((v) => v.trim()).filter(isUuid))].slice(0, 500);
      if (!ids.length) return c.json({ items: {} });
      const { data, error } = await supabase.rpc("catalog_verification", { p_ids: ids });
      if (error) throw error;
      const { data: counts, error: countError } = await supabase.rpc("catalog_note_rule_counts", { p_ids: ids });
      if (countError) throw countError;
      const noteRules = new Map(((counts ?? []) as Array<{ vehicle_catalog_id: string; note_rules: number }>).map((r) => [String(r.vehicle_catalog_id), Number(r.note_rules ?? 0)]));
      const items: Record<string, unknown> = {};
      for (const row of (data ?? []) as Array<{ vehicle_catalog_id: string; status: string; manuals: unknown; fields: unknown; coverage?: unknown }>) {
        items[String(row.vehicle_catalog_id)] = {
          status: row.status,
          manuals: row.manuals ?? [],
          fields: row.fields ?? [],
          coverage: row.coverage ?? undefined,
          note_rules: noteRules.get(String(row.vehicle_catalog_id)) ?? 0,
        };
      }
      return c.json({ items });
    } catch (err) {
      console.error("[maintenance-manuals] verification failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  route.get("/maintenance-manuals/verification/summary", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const { data, error } = await supabase.rpc("catalog_verification_summary");
      if (error) throw error;
      const row = ((data ?? []) as Array<Record<string, unknown>>)[0] ?? {};
      return c.json({
        models_total: Number(row.models_total ?? 0),
        models_verified: Number(row.models_verified ?? 0),
        versions_total: Number(row.versions_total ?? 0),
        versions_verified: Number(row.versions_verified ?? 0),
        versions_with_note: Number(row.versions_with_note ?? 0),
      });
    } catch (err) {
      console.error("[maintenance-manuals] verification summary failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  route.get("/maintenance-manuals/schedule/:carId", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    const carId = String(c.req.param("carId") ?? "").trim();
    if (!isUuid(carId)) return c.json({ error: "That car was not found." }, 404);
    try {
      const { data, error } = await supabase.rpc("catalog_schedule_sources", { p_catalog_id: carId });
      if (error) throw error;
      return c.json({ items: data ?? [] });
    } catch (err) {
      console.error("[maintenance-manuals] schedule sources failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  route.post("/maintenance-manuals/:id/add-missing-vehicle", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWriteResponse(c);
    if (denied) return denied;
    const id = String(c.req.param("id") ?? "").trim();
    if (!isUuid(id)) return c.json({ error: "That manual was not found." }, 404);
    try {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const key = String(body.key ?? "").trim().toUpperCase();
      const { data: manual, error: manualError } = await supabase.from("maintenance_manual").select(MANUAL_COLUMNS).eq("id", id).maybeSingle();
      if (manualError) throw manualError;
      if (!manual) return c.json({ error: "That manual was not found." }, 404);
      const row = manual as Record<string, unknown>;
      if (String(row.status) === "rejected") return c.json({ error: "This manual was rejected, so nothing is added from it." }, 409);

      const proposal = (await missingVehiclesOf(supabase, row)).find((m) => m.key === key);
      if (!proposal) return c.json({ error: "Your catalogue already has this vehicle, or the book does not describe it." }, 409);
      if (!proposal.platform_id) return c.json({ error: "Roam could not tell which model family the vehicle belongs to." }, 409);

      const added = await addBookVehicle(supabase, row, proposal, catalogActorId(c));
      return c.json({ vehicle_id: added.carId, failures: added.failures, message: added.message });
    } catch (err) {
      console.error("[maintenance-manuals] add-missing-vehicle failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // 4b. R9-4: what is wrong with this book, checked fresh against the catalogue
  // -------------------------------------------------------------------------
  /**
   * "N problems" for one book: the database's own view rows (a value with no car; a value on a car built outside the
   * book's own cars' run; a value on a car whose powertrain none of the book's families has) plus the unknown-word check,
   * which only TypeScript can make (the placement word tables live in manualPlacement.ts). Read-only: nothing is stored,
   * so the answer is never stale after a car, engine or re-check changes.
   */
  route.get("/maintenance-manuals/:id/health", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    const id = String(c.req.param("id") ?? "").trim();
    if (!isUuid(id)) return c.json({ error: "That manual was not found." }, 404);
    try {
      const [view, waiting] = await Promise.all([
        supabase.rpc("mm_book_health", { p_manual_id: id }),
        // The waiting values are the book's drafts (an approved value is 'active', a set-aside one is 'rejected').
        supabase
          .from("maintenance_manual_spec_row")
          .select("kind, key, applies_to, value, version_ids, set_aside_kind")
          .eq("manual_id", id)
          .eq("status", "draft"),
      ]);
      if (view.error) throw view.error;
      if (waiting.error) throw waiting.error;
      const values: WaitingValue[] = ((waiting.data ?? []) as Array<Record<string, unknown>>)
        // A value with a car is not waiting for a person, so its remark is not a gap (it placed fine).
        .filter((row) => !Array.isArray(row.version_ids) || (row.version_ids as unknown[]).length === 0)
        // Set aside is not waiting (the audit's own rule): the view leaves those out of (a), so (d) leaves them out too.
        .filter((row) => !["newer_edition", "duplicate"].includes(String(row.set_aside_kind ?? "")))
        .map((row) => ({
          kind: String(row.kind ?? ""),
          key: String(row.key ?? ""),
          applies_to: row.applies_to == null ? null : String(row.applies_to),
          value: row.value,
        }));
      return c.json(bookHealth((view.data ?? []) as HealthViewRow[], values));
    } catch (err) {
      console.error("[maintenance-manuals] health for one book failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // B4: "Choose the right figure" — a book's unclear tables, one decision each (maintenance_manual_tables.ts)
  // -------------------------------------------------------------------------
  /** The book, the cars the worker places its figures on, its spec rows, and its tables to decide. */
  const loadBookTables = async (id: string) => {
    const { data: manual, error: manualError } = await supabase
      .from("maintenance_manual")
      .select(MANUAL_COLUMNS)
      .eq("id", id)
      .maybeSingle();
    if (manualError) throw manualError;
    if (!manual) return null;
    const row = manual as Record<string, unknown>;
    const [{ versions: placed }, specs] = await Promise.all([
      placeCarsAndYears(supabase, row),
      supabase
        .from("maintenance_manual_spec_row")
        .select("id, evidence_page, kind, key, applies_to, value, version_ids, status, confidence, draft_note, set_aside_kind")
        .eq("manual_id", id)
        .in("status", ["draft", "active"]),
    ]);
    if (specs.error) throw specs.error;
    // Offer only the cars the writer accepts for this book (its printed 型式 codes, families, years, powertrain), so a
    // person is never shown a car the save would then refuse.
    const covers = await Promise.all(
      placed.map((v) => supabase.rpc("mm_manual_covers_car", { p_manual_id: id, p_car_id: v.id })),
    );
    const versions = placed.filter((_, i) => !covers[i].error && covers[i].data == null);
    const rows = ((specs.data ?? []) as Array<Record<string, unknown>>).map((r) => ({
      id: String(r.id),
      evidence_page: r.evidence_page == null ? null : Number(r.evidence_page),
      kind: String(r.kind ?? ""),
      key: String(r.key ?? ""),
      applies_to: r.applies_to == null ? null : String(r.applies_to),
      value: r.value,
      version_ids: Array.isArray(r.version_ids) ? (r.version_ids as unknown[]).map(String) : [],
      status: String(r.status ?? ""),
      confidence: r.confidence == null ? null : String(r.confidence),
      draft_note: r.draft_note == null ? null : String(r.draft_note),
      set_aside_kind: r.set_aside_kind == null ? null : String(r.set_aside_kind),
    })) as TableSpecRow[];
    return { row, versions, rows, answer: bookTables(rows, versions) };
  };

  route.get("/maintenance-manuals/:id/tables-to-decide", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    const id = String(c.req.param("id") ?? "").trim();
    if (!isUuid(id)) return c.json({ error: "That manual was not found." }, 404);
    try {
      const book = await loadBookTables(id);
      if (!book) return c.json({ error: "That manual was not found." }, 404);
      return c.json({ ...book.answer, page_offset: Number(book.row.page_offset ?? 0) });
    } catch (err) {
      console.error("[maintenance-manuals] tables to decide failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  route.post("/maintenance-manuals/:id/tables/decide", requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    const id = String(c.req.param("id") ?? "").trim();
    if (!isUuid(id)) return c.json({ error: "That manual was not found." }, 404);
    try {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const tableId = String(body.table_id ?? "").trim();
      const choices: TableChoice[] = (Array.isArray(body.choices) ? body.choices : []).map((raw) => {
        const c0 = (raw ?? {}) as Record<string, unknown>;
        const cars = Array.isArray(c0.car_ids) ? (c0.car_ids as unknown[]).map(String).filter(isUuid) : [];
        return { figure_id: String(c0.figure_id ?? ""), car_ids: [...new Set(cars)] };
      });
      const setAside = (Array.isArray(body.set_aside) ? body.set_aside : []).map(String).filter(isUuid);

      const book = await loadBookTables(id);
      if (!book) return c.json({ error: "That manual was not found." }, 404);
      const table = book.answer.tables.find((t) => t.id === tableId);
      if (!table) return c.json({ error: "This table is no longer waiting. Open the book again." }, 409);
      const wrong = tableRequestProblem(table, new Set(book.answer.cars.map((car) => car.id)), choices, setAside);
      if (wrong) return c.json({ error: wrong }, 400);
      const problems = tableProblems(book.rows, table, choices, book.versions);
      if (problems.length) {
        return c.json({
          error: "Two amounts on one car need the book's words to tell them apart. Give a figure different cars, or mark it not for our cars.",
          problems,
        }, 400);
      }

      const { data, error } = await supabase.rpc("mm_table_decide", {
        p_manual_id: id,
        p_kind: table.kind,
        p_spec_key: table.key,
        p_choices: choices.map((choice) => ({ row_id: choice.figure_id, car_ids: choice.car_ids })),
        p_set_aside: setAside,
        p_actor: catalogActorId(c),
      });
      if (error) {
        const message = plain(error);
        if (/changed since it was opened|each figure its cars|set aside at once|no longer a draft|already (active|rejected)/i.test(message)) {
          return c.json({ error: message }, 409);
        }
        throw error;
      }
      await finishIfDone(supabase, id, catalogActorId(c)).catch(() => false);
      return c.json(data ?? {});
    } catch (err) {
      console.error("[maintenance-manuals] table decide failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  route.post("/maintenance-manuals/table-decisions/:decisionId/undo", requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    const decisionId = String(c.req.param("decisionId") ?? "").trim();
    if (!isUuid(decisionId)) return c.json({ error: "That decision was not found." }, 404);
    try {
      const { data, error } = await supabase.rpc("mm_table_decide_undo", { p_decision_id: decisionId, p_actor: catalogActorId(c) });
      if (error) {
        const message = plain(error);
        if (/not found|already been undone/i.test(message)) return c.json({ error: message }, 400);
        throw error;
      }
      return c.json(data ?? {});
    } catch (err) {
      console.error("[maintenance-manuals] table decide undo failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  route.get("/maintenance-manuals/:id", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;

    const id = String(c.req.param("id") ?? "").trim();
    if (!isUuid(id)) return c.json({ error: "That manual was not found." }, 404);

    try {
      const { data: manual, error: manualError } = await supabase
        .from("maintenance_manual")
        .select(MANUAL_COLUMNS)
        .eq("id", id)
        .maybeSingle();
      if (manualError) throw manualError;
      if (!manual) return c.json({ error: "That manual was not found." }, 404);

      const row = manual as Record<string, unknown>;
      // BU-ENG-74 (2 Dec): "Check every model" needs only the book's own row (its stored pages, 型式, make, model). The
      // full answer below reads every figure of the book and took ~31 s a book (live 2 Dec 14:47) — most of a 4-hour
      // run. `?only=manual` answers with the row alone; nothing is changed or finished on the way.
      if (c.req.query("only") === "manual") return c.json({ manual: row, pages: [], rows: [] });
      if (String(row.status) === "waiting_check" && await finishIfDone(supabase, id, null).catch(() => false)) {
        row.status = "checked";
      }
      const { data: platform } = await supabase
        .from("vehicle_platform")
        .select("id, code, maker, label")
        .eq("id", String(row.platform_id))
        .maybeSingle();

      const { data: pages, error: pagesError } = await supabase
        .from("maintenance_manual_page_job")
        .select("page_no, status, attempts, error, rows_found, rows_dropped, finished_at, figure_words, empty_reread_at, empty_reread_reader")
        .eq("manual_id", id)
        .order("page_no", { ascending: true });
      if (pagesError) throw pagesError;

      const { data: drafts, error: draftsError } = await supabase
        .from("maintenance_task_templates")
        .select(DRAFT_COLUMNS)
        .eq("manual_id", id)
        // A retired rule (archived) is not part of the check any more.
        .is("archived_at", null)
        // Copies shared with the other families the book covers are the same rules: the check lists each once.
        .eq("platform_id", String(row.platform_id ?? ""))
        .in("status", ["draft", "needs_checking", "active"])
        .order("evidence_page", { ascending: true });
      if (draftsError) throw draftsError;

      const draftRows = (drafts ?? []) as Array<Record<string, unknown>>;
      const componentIds = [
        ...new Set(draftRows.map((d) => String(d.component_id ?? "")).filter((v) => isUuid(v))),
      ];
      const namesById = new Map<string, string>();
      if (componentIds.length) {
        const { data: categories } = await supabase
          .from("maintenance_service_categories")
          .select("id, name")
          .in("id", componentIds);
        for (const category of (categories ?? []) as Array<Record<string, unknown>>) {
          namesById.set(String(category.id), String(category.name ?? ""));
        }
      }

      const pageRows = (pages ?? []) as Array<Record<string, unknown>>;
      const countBy = (status: string) => pageRows.filter((p) => String(p.status) === status).length;
      const offset = Number(row.page_offset ?? 0);
      // The family's catalogue versions in plain words, for the check screen's tick boxes (DOC-10). No codes.
      // Only the cars the book covers: its own make and model, built inside its dates (the 2019 Roomy book never
      // offers the Sep 2020 facelift).
      const ownCars = await plainFamilyVersions(supabase, familiesOf(row), { make: row.make, model: row.model, models: row.models });
      const inRun = new Set(versionsInYears(
        await createManualJobDb(supabase).loadVersions(familiesOf(row), {
          make: row.make == null ? null : String(row.make),
          model: row.model == null ? null : String(row.model),
          models: Array.isArray(row.models) ? (row.models as unknown[]).map(String) : null,
          ...scopeLimitOf(row),
        }),
        row.year_from == null ? null : Number(row.year_from),
        row.year_to == null ? null : Number(row.year_to),
        row.month_from == null ? null : Number(row.month_from),
        row.month_to == null ? null : Number(row.month_to),
      ).map((v) => v.id));
      const versions = ownCars.filter((v) => inRun.has(v.id));
      const siblings = await siblingFamilies(supabase, String(row.platform_id ?? ""), String(row.file_sha256 ?? ""), familiesOf(row)).catch(() => []);
      const listedPages = Array.isArray(row.pages)
        ? (row.pages as unknown[]).map((p) => Number(p)).filter((p) => Number.isInteger(p) && p >= 1)
        : [];
      const pageFrom = Number(row.page_from ?? 1);
      const pageTo = Number(row.page_to ?? pageFrom);
      const pagesTotal = listedPages.length || Math.max(0, pageTo - pageFrom + 1);

      // The spec values this manual produced, each with the catalogue's current value per version, so the screen
      // can show "Now -> Manual" and "Matches" without a second call (DOC-12).
      const { data: specData, error: specError } = await supabase
        .from("maintenance_manual_spec_row")
        .select(SPEC_COLUMNS)
        .eq("manual_id", id)
        .in("status", ["draft", "active", "rejected"])
        .order("evidence_page", { ascending: true })
        .order("kind", { ascending: true });
      if (specError) throw specError;

      const { data: nowData, error: nowError } = await supabase.rpc("maintenance_manual_spec_current", {
        p_manual_id: id,
      });
      if (nowError) console.error("[maintenance-manuals] current values unreadable", nowError.message);

      // Step 4e: the range is information only. One call answers for every value of the book whether the maker printed
      // a figure Roam's normal range did not expect, so the check screen can say "Outside Roam's normal range - the
      // maker's book prints it" on an approved value.
      const specIds = ((specData ?? []) as Array<Record<string, unknown>>).map((spec) => String(spec.id));
      const outsideOf = new Map<string, boolean>();
      if (specIds.length) {
        const { data: flags, error: flagError } = await supabase.rpc("mm_spec_outside_range_rows", { p_spec_ids: specIds });
        if (flagError) console.error("[maintenance-manuals] range flags unreadable", flagError.message);
        for (const flag of (flags ?? []) as Array<{ spec_row_id: string; outside_range: boolean | null }>) {
          outsideOf.set(String(flag.spec_row_id), flag.outside_range === true);
        }
      }

      const nowByKey = new Map<string, Array<{ vehicle_catalog_id: string; value: string }>>();
      for (const item of (nowData ?? []) as Array<Record<string, unknown>>) {
        const mapKey = `${String(item.kind)}:${String(item.spec_key)}`;
        const list = nowByKey.get(mapKey) ?? [];
        list.push({ vehicle_catalog_id: String(item.vehicle_catalog_id), value: String(item.now_value ?? "") });
        nowByKey.set(mapKey, list);
      }

      return c.json({
        manual: {
          ...row,
          // Every page a person sees is the printed page (DOC-04). The PDF page stays in the row itself.
          oil_monitor_printed_page: row.oil_monitor_page == null ? null : printedPageOrNull(Number(row.oil_monitor_page), offset),
          printed_pages: listedPages.map((p) => printedPageOrNull(p, offset)).filter((p) => p != null),
          pages_total: pagesTotal,
        },
        platform: platform ?? null,
        versions,
        sibling_families: siblings,
        missing_vehicles: await missingVehiclesOf(supabase, row).catch((err) => {
          console.error("[maintenance-manuals] missing vehicles failed", err);
          return [];
        }),
        // Per waiting value: the cars a NEWER edition already gives this figure for (they are not offered).
        superseded: await supersededOf(supabase, id).catch((err) => {
          console.error("[maintenance-manuals] superseded failed", err);
          return {};
        }),
        progress: {
          page_from: pageFrom,
          page_to: pageTo,
          pages_total: pagesTotal,
          pages_done: countBy("done"),
          pages_failed: countBy("failed"),
          pages_pending: countBy("queued") + countBy("reading"),
          pages_skipped: countBy("skipped"),
          page: row.progress_page == null ? null : printedPageOrNull(Number(row.progress_page), offset),
        },
        pages: pageRows.map((p) => ({
          pdf_page: Number(p.page_no),
          printed_page: printedPageOrNull(Number(p.page_no), offset),
          status: String(p.status),
          attempts: Number(p.attempts ?? 0),
          error: p.error == null ? null : String(p.error),
          rows_found: p.rows_found == null ? null : Number(p.rows_found),
          // L1 (CR-03): how many values this page threw away. null = not counted (a page read before it was kept).
          rows_dropped: p.rows_dropped == null ? null : Number(p.rows_dropped),
          // Step 6 item 4: an empty page the other reader read once more. `figure_words` says the page's own text prints
          // a figure (so an empty read may be a miss); `empty_reread_at` says that second read already happened.
          figure_words: p.figure_words == null ? null : p.figure_words === true,
          empty_reread_at: p.empty_reread_at ?? null,
          empty_reread_reader: p.empty_reread_reader == null ? null : String(p.empty_reread_reader),
          finished_at: p.finished_at ?? null,
        })),
        rows: draftRows.map((d) => ({
          ...withPrintedPage(d, offset),
          part_name: d.component_id == null ? null : namesById.get(String(d.component_id)) ?? null,
          needs_checking: String(d.confidence ?? "") === "uncertain",
        })),
        specs: ((specData ?? []) as Array<Record<string, unknown>>).map((spec) => {
          const now = nowByKey.get(`${String(spec.kind)}:${String(spec.key)}`) ?? [];
          const ticked = Array.isArray(spec.version_ids) ? (spec.version_ids as unknown[]).map(String) : [];
          const nowForTicked = now.filter((n) => ticked.includes(n.vehicle_catalog_id));
          const rawValue = spec.value as Record<string, unknown> | null;
          const manualValue = rawValue && typeof rawValue === "object"
            ? String(rawValue.value ?? "")
            : String(spec.value ?? "");
          const matches = nowForTicked.length > 0 &&
            nowForTicked.every((n) => n.value.trim().toLowerCase() === manualValue.trim().toLowerCase());
          return { ...withPrintedPage(spec, offset), now, matches, outside_range: outsideOf.get(String(spec.id)) === true };
        }),
      });
    } catch (err) {
      console.error("[maintenance-manuals] detail failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // 5. One page as a one-page PDF the screen draws (cut and cached on first ask)
  // -------------------------------------------------------------------------
  route.get("/maintenance-manuals/:id/pages/:n", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;

    const id = String(c.req.param("id") ?? "").trim();
    const pageNo = Number(c.req.param("n"));
    if (!isUuid(id)) return c.json({ error: "That manual was not found." }, 404);
    if (!Number.isInteger(pageNo) || pageNo < 1) return c.json({ error: "That page number is not valid." }, 400);

    try {
      const { data: manual, error: manualError } = await supabase
        .from("maintenance_manual")
        .select(MANUAL_COLUMNS)
        .eq("id", id)
        .maybeSingle();
      if (manualError) throw manualError;
      if (!manual) return c.json({ error: "That manual was not found." }, 404);

      const row = manual as Record<string, unknown>;
      const from = Number(row.page_from ?? 1);
      const to = Number(row.page_to ?? from);
      if (pageNo < from || pageNo > to) {
        return c.json({ error: `This manual's maintenance table is pages ${from} to ${to}.` }, 404);
      }
      if (!isManualStorageEnabled()) {
        return c.json({ error: manualStorageOffMessage(), code: "STORAGE_OFF" }, 503);
      }

      const pageKey = manualPagePdfKey(id, pageNo);
      let cached = false;
      try {
        cached = (await headManualFile(pageKey)) != null;
      } catch {
        cached = false;
      }

      if (!cached) {
        const bytes = await readManualFile(String(row.file_key ?? ""));
        const pageBytes = await extractPdfPage(bytes, pageNo);
        await putManualPage(pageKey, pageBytes);
      }

      const url = await manualPageLink(id, pageNo);
      return c.json({
        page: pageNo,
        url,
        cached,
        expires_in_seconds: 900,
      });
    } catch (err) {
      if (err instanceof PdfProblemError) return c.json({ error: err.message }, 400);
      console.error("[maintenance-manuals] page failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  /**
   * BU-ENG-74 — the same one-page PDF, sent as bytes. Dominion reads a stored book's pages in the browser ("Check this
   * model's books for cars"); the signed link above redirects through `file-link`, whose redirect carries no CORS
   * header, so pdf.js in the page could never read it (the preview falls back to a frame). This answer comes from
   * fleet-ops, which the page may read. Staff only; the page is cut and cached exactly as above.
   */
  route.get("/maintenance-manuals/:id/pages/:n/pdf", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;

    const id = String(c.req.param("id") ?? "").trim();
    const pageNo = Number(c.req.param("n"));
    if (!isUuid(id)) return c.json({ error: "That manual was not found." }, 404);
    if (!Number.isInteger(pageNo) || pageNo < 1) return c.json({ error: "That page number is not valid." }, 400);

    try {
      const { data: manual, error: manualError } = await supabase
        .from("maintenance_manual")
        .select("id, file_key, page_count")
        .eq("id", id)
        .maybeSingle();
      if (manualError) throw manualError;
      if (!manual) return c.json({ error: "That manual was not found." }, 404);
      const row = manual as Record<string, unknown>;
      const total = Number(row.page_count ?? 0);
      if (total && pageNo > total) return c.json({ error: `This manual has ${total} pages.` }, 404);
      if (!isManualStorageEnabled()) {
        return c.json({ error: manualStorageOffMessage(), code: "STORAGE_OFF" }, 503);
      }

      const pageKey = manualPagePdfKey(id, pageNo);
      let pageBytes: Uint8Array | null = null;
      try {
        if ((await headManualFile(pageKey)) != null) pageBytes = await readManualFile(pageKey);
      } catch {
        pageBytes = null;
      }
      if (!pageBytes) {
        const bytes = await readManualFile(String(row.file_key ?? ""));
        pageBytes = await extractPdfPage(bytes, pageNo);
        await putManualPage(pageKey, pageBytes);
      }
      // c.body (not a bare Response) so the app's CORS headers are added to it like to every JSON answer.
      const out = pageBytes.slice().buffer as ArrayBuffer;
      return c.body(out, 200, { "Content-Type": "application/pdf", "Cache-Control": "private, no-store" });
    } catch (err) {
      if (err instanceof PdfProblemError) return c.json({ error: err.message }, 400);
      console.error("[maintenance-manuals] page pdf failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  /**
   * Plan T (7 Dec 2026) — "Translate this page" on the check page. The page's English, read once by Gemini and kept
   * (public.maintenance_manual_page_translation), so the same page is never paid for twice. Staff only. Evidence for
   * the person checking; it changes no value.
   */
  route.post("/maintenance-manuals/:id/pages/:n/translate", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;

    const id = String(c.req.param("id") ?? "").trim();
    const pageNo = Number(c.req.param("n"));
    if (!isUuid(id)) return c.json({ error: "That manual was not found." }, 404);
    if (!Number.isInteger(pageNo) || pageNo < 1) return c.json({ error: "That page number is not valid." }, 400);

    try {
      const { data: kept, error: keptError } = await supabase
        .from("maintenance_manual_page_translation")
        .select("text_en, created_at")
        .eq("manual_id", id)
        .eq("page_no", pageNo)
        .maybeSingle();
      if (keptError) throw keptError;
      if (kept) return c.json({ page: pageNo, text_en: String((kept as Record<string, unknown>).text_en ?? ""), cached: true });

      const { data: manual, error: manualError } = await supabase
        .from("maintenance_manual")
        .select("id, title, file_key, page_count")
        .eq("id", id)
        .maybeSingle();
      if (manualError) throw manualError;
      if (!manual) return c.json({ error: "That manual was not found." }, 404);
      const row = manual as Record<string, unknown>;
      const total = Number(row.page_count ?? 0);
      if (total && pageNo > total) return c.json({ error: `This manual has ${total} pages.` }, 404);
      if (!isManualStorageEnabled()) {
        return c.json({ error: manualStorageOffMessage(), code: "STORAGE_OFF" }, 503);
      }

      try {
        await manualProviderGuards("gemini");
      } catch (err) {
        if (err instanceof ProviderBlockedError) {
          return c.json({ error: "Translation is paused: the reader's spending limit is reached. Try again later." }, 503);
        }
        throw err;
      }

      const pageKey = manualPagePdfKey(id, pageNo);
      let pageBytes: Uint8Array | null = null;
      try {
        if ((await headManualFile(pageKey)) != null) pageBytes = await readManualFile(pageKey);
      } catch {
        pageBytes = null;
      }
      if (!pageBytes) {
        const bytes = await readManualFile(String(row.file_key ?? ""));
        pageBytes = await extractPdfPage(bytes, pageNo);
        await putManualPage(pageKey, pageBytes);
      }

      const gemini = callGeminiManualPageReader(Deno.env.get("GEMINI_API_KEY"), { timeoutMs: SECOND_READ_TIMEOUT_MS });
      let raw: unknown;
      try {
        raw = await gemini({
          model: MANUAL_READ_MODEL,
          prompt: buildTranslatePagePrompt({ title: String(row.title ?? ""), pageNo }),
          pdfBytes: pageBytes,
          pageNo,
          picture: true,
        });
      } catch (err) {
        const text = err instanceof Error ? err.message : String(err);
        console.error("[maintenance-manuals] translate read failed", text);
        if (/HTTP 402/.test(text)) return c.json({ error: "Translation is not available right now: the reader's credit has run out." }, 503);
        return c.json({ error: "The page could not be translated. Try again in a minute." }, 502);
      }
      const spend = await supabase.rpc("mm_second_read_spend_add", { p_provider: "gemini", p_usd: manualPageReadCostUSD(1, "gemini"), p_pages: 1 });
      if (spend.error) console.error("[maintenance-manuals] translate spend not saved", spend.error);

      const textEn = parseTranslateAnswer(raw);
      if (!textEn) return c.json({ error: "The reader found nothing to translate on this page." }, 422);
      const { error: saveError } = await supabase
        .from("maintenance_manual_page_translation")
        .upsert({ manual_id: id, page_no: pageNo, text_en: textEn }, { onConflict: "manual_id,page_no" });
      if (saveError) console.error("[maintenance-manuals] translation not kept", saveError);
      return c.json({ page: pageNo, text_en: textEn, cached: false });
    } catch (err) {
      if (err instanceof PdfProblemError) return c.json({ error: err.message }, 400);
      console.error("[maintenance-manuals] translate failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // 6. Edit one draft row
  // -------------------------------------------------------------------------
  route.patch("/maintenance-manual-rows/:ruleId", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWriteResponse(c);
    if (denied) return denied;

    const ruleId = String(c.req.param("ruleId") ?? "").trim();
    if (!isUuid(ruleId)) return c.json({ error: "That row was not found." }, 404);

    try {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;

      const { data: rule, error: ruleError } = await supabase
        .from("maintenance_task_templates")
        .select(DRAFT_COLUMNS)
        .eq("id", ruleId)
        .maybeSingle();
      if (ruleError) throw ruleError;
      if (!rule) return c.json({ error: "That row was not found." }, 404);

      const current = rule as Record<string, unknown>;
      if (current.manual_id == null) {
        return c.json({ error: "That row did not come from a manual." }, 400);
      }
      if (String(current.status) !== "draft") {
        return c.json({
          error: "This row is already approved, so it cannot be edited here. Retire it first if it is wrong.",
        }, 409);
      }

      const patch: Record<string, unknown> = { updated_at: pageDay() };
      const actor = catalogActorId(c);

      if (body.component_id !== undefined) {
        const componentId = body.component_id == null ? "" : String(body.component_id).trim();
        if (componentId && !isUuid(componentId)) {
          return c.json({ error: "Choose a part type from the list." }, 400);
        }
        if (componentId) {
          const { data: category } = await supabase
            .from("maintenance_service_categories")
            .select("id, kind")
            .eq("id", componentId)
            .maybeSingle();
          if (!category || String((category as Record<string, unknown>).kind) !== "component") {
            return c.json({ error: "That part type was not found." }, 400);
          }
        }
        patch.component_id = componentId || null;
        // The owner has answered the matching question, so the row no longer needs checking for it.
        patch.draft_note = null;
        patch.confidence = "likely";
      }

      for (const [key, label] of [
        ["interval_km", "The normal distance"],
        ["interval_months", "The normal months"],
        ["severe_interval_km", "The harder-driving distance"],
        ["severe_interval_months", "The harder-driving months"],
        ["first_interval_km", "The first-time distance"],
        ["first_interval_months", "The first-time months"],
        ["interval_km_max", "The later distance"],
        ["interval_months_max", "The later months"],
      ] as const) {
        if (body[key] === undefined) continue;
        const parsed = intOrNull(body[key], label);
        if (!parsed.ok) return c.json({ error: parsed.error }, 400);
        patch[key] = parsed.value;
      }

      for (const [from, to] of [["interval_km", "interval_km_max"], ["interval_months", "interval_months_max"]] as const) {
        const end = patch[to] as number | null | undefined;
        if (end == null) continue;
        const start = (patch[from] !== undefined ? patch[from] : current[from]) as number | null;
        if (start == null || end <= start) return c.json({ error: "The later figure of a range must be bigger than the first one." }, 400);
      }

      if (body.evidence_page !== undefined) {
        const parsed = intOrNull(body.evidence_page, "The page");
        if (!parsed.ok || parsed.value == null) {
          return c.json({ error: "The page must be a whole number greater than zero." }, 400);
        }
        patch.evidence_page = parsed.value;
      }

      if (body.severe_same_as_normal !== undefined) {
        const flag = body.severe_same_as_normal === true;
        patch.severe_same_as_normal = flag;
        if (flag) {
          // One figure means one figure: the severe columns stay empty.
          patch.severe_interval_km = null;
          patch.severe_interval_months = null;
        }
      }

      if (body.draft_note !== undefined && patch.draft_note === undefined) {
        const note = String(body.draft_note ?? "").trim();
        patch.draft_note = note ? note.slice(0, 300) : null;
      }

      patch.updated_by = actor;

      const { data: updated, error: updateError } = await supabase
        .from("maintenance_task_templates")
        .update(patch)
        .eq("id", ruleId)
        .select(DRAFT_COLUMNS)
        .single();
      if (updateError) throw updateError;

      return c.json({ row: updated });
    } catch (err) {
      console.error("[maintenance-manual-rows] patch failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // 7. Approve drafts: they become the family's live rules and its cars update now
  // -------------------------------------------------------------------------
  route.post("/maintenance-manuals/:id/approve", requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;

    const id = String(c.req.param("id") ?? "").trim();
    if (!isUuid(id)) return c.json({ error: "That manual was not found." }, 404);

    try {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const all = body.all === true;
      const ruleIdsRaw = body.rule_ids ?? body.ruleIds;
      const ruleIds = Array.isArray(ruleIdsRaw)
        ? ruleIdsRaw.map((v) => String(v)).filter((v) => isUuid(v))
        : null;

      if (!all && (!ruleIds || !ruleIds.length)) {
        return c.json({ error: "Choose the rows to approve, or send all: true to approve every certain row." }, 400);
      }

      const { data: manual } = await supabase
        .from("maintenance_manual")
        .select(MANUAL_COLUMNS)
        .eq("id", id)
        .maybeSingle();
      if (!manual) return c.json({ error: "That manual was not found." }, 404);

      // "All" never approves a row that needs checking; it says how many it left.
      let skippedUncertain = 0;
      if (all) {
        const { data: uncertain, error: uncertainError } = await supabase
          .from("maintenance_task_templates")
          .select("id")
          .eq("manual_id", id)
          .eq("status", "draft")
          .eq("confidence", "uncertain");
        if (uncertainError) throw uncertainError;
        skippedUncertain = (uncertain ?? []).length;
      }

      const actor = catalogActorId(c);
      const { data: approved, error: approveError } = await supabase.rpc("maintenance_manual_approve", {
        p_manual_id: id,
        p_rule_ids: all ? null : ruleIds,
        p_actor: actor,
      });
      if (approveError) throw approveError;

      const rows = ((approved ?? []) as Array<Record<string, unknown>>).map((row) => ({
        rule_id: String(row.rule_id),
        component_id: row.component_id == null ? null : String(row.component_id),
        became_active: row.became_active === true,
      }));
      if (!rows.length) {
        return c.json({ error: "There is nothing on this manual to approve yet." }, 400);
      }

      const active = rows.filter((row) => row.became_active);
      const heldBack = rows.filter((row) => !row.became_active);

      // Every car of this family updates now (the existing recompute path), not tonight.
      let recomputedRules = 0;
      for (const row of active) {
        try {
          const { error: recomputeError } = await supabase.rpc("recompute_component_schedules_for_rule", {
            p_rule_id: row.rule_id,
          });
          if (recomputeError) console.error("[maintenance-manuals] recompute failed", recomputeError.message);
          else recomputedRules += 1;
        } catch (err) {
          console.error("[maintenance-manuals] recompute threw", err);
        }
      }

      const { data: refreshed } = await supabase
        .from("maintenance_manual")
        .select(MANUAL_COLUMNS)
        .eq("id", id)
        .maybeSingle();

      const messages: string[] = [];
      messages.push(`${active.length} rule${active.length === 1 ? "" : "s"} now live.`);
      if (all && skippedUncertain) {
        messages.push(`${skippedUncertain} row${skippedUncertain === 1 ? "" : "s"} left for checking.`);
      }
      if (heldBack.length) {
        messages.push(`${heldBack.length} row${heldBack.length === 1 ? "" : "s"} had another rule at the same level and needs checking.`);
      }

      return c.json({
        approved: active.length,
        needs_checking: heldBack.length,
        skipped_uncertain: all ? skippedUncertain : 0,
        recomputed_rules: recomputedRules,
        rules: rows,
        manual: refreshed ?? manual,
        message: messages.join(" "),
      });
    } catch (err) {
      console.error("[maintenance-manuals] approve failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // 8. Reject: its drafts are retired and the manual is closed with a reason
  // -------------------------------------------------------------------------
  route.post("/maintenance-manuals/:id/reject", requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;

    const id = String(c.req.param("id") ?? "").trim();
    if (!isUuid(id)) return c.json({ error: "That manual was not found." }, 404);

    try {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const reason = String(body.reason ?? "").trim().slice(0, MAX_REASON);
      if (reason.length < 10) {
        return c.json({ error: "Give a reason of at least 10 characters, so the next person knows why." }, 400);
      }

      const actor = catalogActorId(c);
      const { data: retired, error } = await supabase.rpc("maintenance_manual_reject", {
        p_manual_id: id,
        p_reason: reason,
        p_actor: actor,
      });
      if (error) {
        const message = plain(error);
        if (/reason of at least 10 characters/i.test(message)) return c.json({ error: message }, 400);
        if (/not found/i.test(message)) return c.json({ error: "That manual was not found." }, 404);
        throw error;
      }

      const { data: refreshed } = await supabase
        .from("maintenance_manual")
        .select(MANUAL_COLUMNS)
        .eq("id", id)
        .maybeSingle();

      return c.json({
        retired: Number(retired ?? 0),
        manual: refreshed ?? null,
        message: `Manual rejected. ${Number(retired ?? 0)} draft row${Number(retired ?? 0) === 1 ? "" : "s"} retired.`,
      });
    } catch (err) {
      console.error("[maintenance-manuals] reject failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // 9. Stop: pages not started are skipped; the rows read so far are kept
  // -------------------------------------------------------------------------
  route.post("/maintenance-manuals/:id/stop", requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;

    const id = String(c.req.param("id") ?? "").trim();
    if (!isUuid(id)) return c.json({ error: "That manual was not found." }, 404);

    try {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const reason = String(body.reason ?? "").trim().slice(0, MAX_REASON) || "Stopped by the owner.";
      const actor = catalogActorId(c);

      const { data: skipped, error } = await supabase.rpc("maintenance_manual_stop", {
        p_manual_id: id,
        p_reason: reason,
        p_actor: actor,
      });
      if (error) {
        const message = plain(error);
        if (/not found/i.test(message)) return c.json({ error: "That manual was not found." }, 404);
        throw error;
      }

      const { data: refreshed } = await supabase
        .from("maintenance_manual")
        .select(MANUAL_COLUMNS)
        .eq("id", id)
        .maybeSingle();

      return c.json({
        skipped: Number(skipped ?? 0),
        manual: refreshed ?? null,
        message: `Reading stopped. ${Number(skipped ?? 0)} page${Number(skipped ?? 0) === 1 ? "" : "s"} skipped; the rows already read are kept.`,
      });
    } catch (err) {
      console.error("[maintenance-manuals] stop failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // 10. Read chosen pages again (their drafts are replaced; approved rules stay)
  // -------------------------------------------------------------------------
  route.post("/maintenance-manuals/:id/reread", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWriteResponse(c);
    if (denied) return denied;

    const id = String(c.req.param("id") ?? "").trim();
    if (!isUuid(id)) return c.json({ error: "That manual was not found." }, 404);

    try {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const raw = body.pages ?? body.page_numbers ?? body.pageNumbers;
      const pages = Array.isArray(raw)
        ? raw.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0)
        : [];
      if (!pages.length) {
        return c.json({ error: "Choose the pages to read again." }, 400);
      }

      const { data: manual } = await supabase
        .from("maintenance_manual")
        .select(MANUAL_COLUMNS)
        .eq("id", id)
        .maybeSingle();
      if (!manual) return c.json({ error: "That manual was not found." }, 404);

      const row = manual as Record<string, unknown>;
      if (String(row.status) === "rejected") {
        return c.json({ error: "This manual was rejected. Upload it again to read it." }, 409);
      }
      // A navigation book is never read again: it holds no maintenance values (BU-ENG-23).
      if (String(row.doc_type ?? "") === "navigation") {
        return c.json({
          error: "This is a navigation manual. Roam does not read it: it holds no maintenance values.",
          code: "NAVIGATION_MANUAL",
        }, 400);
      }

      const from = Number(row.page_from ?? 1);
      const to = Number(row.page_to ?? from);
      const outside = pages.filter((p) => p < from || p > to);
      if (outside.length) {
        return c.json({
          error: `Page${outside.length === 1 ? "" : "s"} ${outside.join(", ")} ${outside.length === 1 ? "is" : "are"} outside the maintenance table (pages ${from} to ${to}).`,
        }, 400);
      }

      const { data: queued, error } = await supabase.rpc("maintenance_manual_queue_pages", {
        p_manual_id: id,
        p_pages: [...new Set(pages)].sort((a, b) => a - b),
      });
      if (error) {
        const message = plain(error);
        if (/outside/i.test(message)) return c.json({ error: message }, 400);
        if (/not found/i.test(message)) return c.json({ error: "That manual was not found." }, 404);
        throw error;
      }

      const { data: refreshed } = await supabase
        .from("maintenance_manual")
        .select(MANUAL_COLUMNS)
        .eq("id", id)
        .maybeSingle();

      return c.json({
        queued: Number(queued ?? pages.length),
        manual: refreshed ?? null,
        message: `Reading ${pages.length} page${pages.length === 1 ? "" : "s"} again in the background.`,
      });
    } catch (err) {
      console.error("[maintenance-manuals] reread failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // 11. One spec value on the check screen: edit it while it is still a draft
  // -------------------------------------------------------------------------
  route.patch("/maintenance-manual-spec-rows/:specId", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWriteResponse(c);
    if (denied) return denied;

    const specId = String(c.req.param("specId") ?? "").trim();
    if (!isUuid(specId)) return c.json({ error: "That value was not found." }, 404);

    try {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;

      const { data: spec, error: specError } = await supabase
        .from("maintenance_manual_spec_row")
        .select(SPEC_COLUMNS)
        .eq("id", specId)
        .maybeSingle();
      if (specError) throw specError;
      if (!spec) return c.json({ error: "That value was not found." }, 404);

      const current = spec as Record<string, unknown>;
      if (String(current.status) !== "draft") {
        return c.json({
          error: "This value is already approved, so it cannot be edited here.",
        }, 409);
      }

      const patch: Record<string, unknown> = { updated_at: pageDay() };

      if (body.value !== undefined) {
        if (!body.value || typeof body.value !== "object" || Array.isArray(body.value)) {
          return c.json({ error: "The value must be an object, for example {\"value\": 2.9, \"unit\": \"L\"}." }, 400);
        }
        patch.value = body.value;
      }

      if (body.applies_to !== undefined) {
        const note = String(body.applies_to ?? "").trim().slice(0, 80);
        patch.applies_to = note || null;
      }

      if (body.evidence_page !== undefined) {
        const page = intOrNull(body.evidence_page, "The page");
        if (!page.ok) return c.json({ error: page.error }, 400);
        if (page.value == null) return c.json({ error: "The page must be a whole number greater than zero." }, 400);
        patch.evidence_page = page.value;
      }

      if (body.version_ids !== undefined) {
        const raw = Array.isArray(body.version_ids) ? body.version_ids : [];
        const ids = raw.map((v) => String(v)).filter((v) => isUuid(v));
        if (!ids.length) {
          return c.json({ error: "Tick at least one version this value applies to." }, 400);
        }
        patch.version_ids = ids;
        // The owner chose these cars: the placement rule never re-places this value again (retickDrafts skips it).
        patch.confidence = "confirmed";
      }

      if (body.draft_note !== undefined) {
        const note = String(body.draft_note ?? "").trim().slice(0, 300);
        patch.draft_note = note || null;
      }

      const { data: updated, error: updateError } = await supabase
        .from("maintenance_manual_spec_row")
        .update(patch)
        .eq("id", specId)
        .select(SPEC_COLUMNS)
        .single();
      if (updateError) throw updateError;

      return c.json({ spec: updated });
    } catch (err) {
      console.error("[maintenance-manual-spec-rows] patch failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // 12. Approve one spec value: it reaches the ticked versions only, and is logged (DOC-10, DOC-12)
  // -------------------------------------------------------------------------
  route.post("/maintenance-manual-spec-rows/:specId/approve", requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;

    const specId = String(c.req.param("specId") ?? "").trim();
    if (!isUuid(specId)) return c.json({ error: "That value was not found." }, 404);

    try {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const raw = body.version_ids ?? body.versionIds;
      const versionIds = Array.isArray(raw) ? raw.map((v) => String(v)).filter((v) => isUuid(v)) : null;
      if (versionIds && !versionIds.length) {
        return c.json({ error: "Tick at least one version this value applies to." }, 400);
      }

      const actor = catalogActorId(c);
      const { data: written, error } = await supabase.rpc("maintenance_manual_spec_approve", {
        p_spec_id: specId,
        p_version_ids: versionIds,
        p_actor: actor,
      });
      if (error) {
        const message = plain(error);
        if (/not found/i.test(message)) return c.json({ error: "That value was not found." }, 404);
        if (/choose at least one version|not one of this manual|already (active|rejected)|is empty/i.test(message)) {
          return c.json({ error: message }, 400);
        }
        throw error;
      }

      // CR-06: the database now returns a refused car instead of failing the whole value, so it is split out here —
      // a refused car is never reported as written.
      const out = (written ?? []) as Array<Record<string, unknown>>;
      const refused = out
        .filter((row) => row.refused_reason != null)
        .map((row) => ({ car: String(row.written_version_id ?? ""), reason: String(row.refused_reason) }));
      const rows = out
        .filter((row) => row.refused_reason == null)
        .map((row) => ({
          vehicle_catalog_id: String(row.written_version_id ?? ""),
          target: String(row.target_table ?? ""),
          old_value: row.old_value == null ? null : String(row.old_value),
          new_value: row.new_value == null ? null : String(row.new_value),
          changed: row.changed === true,
        }));
      if (!rows.length) {
        return c.json({
          error: refused.length
            ? `Nothing was written: ${refused.map((r) => `${r.car.slice(0, 8)} (${r.reason})`).join("; ")}.`
            : "Nothing was written: tick the versions this value applies to.",
          refused,
        }, 400);
      }

      const changed = rows.filter((row) => row.changed).length;
      const { data: refreshed } = await supabase
        .from("maintenance_manual_spec_row")
        .select(SPEC_COLUMNS)
        .eq("id", specId)
        .maybeSingle();
      const ownerManual = (refreshed as { manual_id?: string } | null)?.manual_id;
      if (ownerManual) await finishIfDone(supabase, ownerManual, catalogActorId(c)).catch(() => false);

      return c.json({
        approved: rows.length,
        changed,
        written: rows,
        refused,
        spec: refreshed ?? null,
        message: `Written to ${rows.length} version${rows.length === 1 ? "" : "s"}; ${changed} value${changed === 1 ? " was" : "s were"} different from what Roam held.` +
          (refused.length ? ` ${refused.length} car${refused.length === 1 ? " was" : "s were"} refused and left out: ${refused.map((r) => `${r.car.slice(0, 8)} (${r.reason})`).join("; ")}.` : ""),
      });
    } catch (err) {
      console.error("[maintenance-manual-spec-rows] approve failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // 13. Approve every certain spec of a manual; rows that need a person stay (DOC-06)
  // -------------------------------------------------------------------------
  route.post("/maintenance-manuals/:id/approve-specs", requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;

    const id = String(c.req.param("id") ?? "").trim();
    if (!isUuid(id)) return c.json({ error: "That manual was not found." }, 404);

    try {
      const { data: manual } = await supabase
        .from("maintenance_manual")
        .select(MANUAL_COLUMNS)
        .eq("id", id)
        .maybeSingle();
      if (!manual) return c.json({ error: "That manual was not found." }, 404);

      // Never trust ticks stored by an older rule: every waiting value is placed again by the one rule first, so a
      // value Roam cannot prove (wrong engine, unknown engine, unplaceable remark) has no car and is left alone.
      await retickDrafts(supabase, manual as Record<string, unknown>);

      const { data: drafts, error: draftError } = await supabase
        .from("maintenance_manual_spec_row")
        .select("id, confidence, version_ids")
        .eq("manual_id", id)
        .eq("status", "draft");
      if (draftError) throw draftError;

      // Cars a newer edition already covers are left out, so "approve all" never asks for a refused write.
      const superseded = await supersededOf(supabase, id);
      const all = ((drafts ?? []) as Array<Record<string, unknown>>).map((row) => {
        const newer = superseded[String(row.id)];
        if (!newer || !Array.isArray(row.version_ids)) return row;
        return { ...row, version_ids: (row.version_ids as string[]).filter((car) => !newer.cars.includes(car)) };
      });
      // 7 Dec: "Approve all Roam is sure of" approves only what Roam's own rule would approve (mm_decide_classify
      // verdict "approve"). Before, it approved every placed value, so a tyre pressure the second reader disagreed with,
      // or one of two figures the book prints for the same car, went live in bulk (Honda Fit 2020: 11 "sure", all 11
      // held by the rule). A value the walk did not reach in its time budget is not approved here; it stays for a person.
      const sure = new Set((await dryRun(decideDepsFor(supabase), { manualId: id })).sureIds ?? []);
      const ready = all.filter(
        (row) =>
          sure.has(String(row.id)) &&
          String(row.confidence ?? "") !== "uncertain" &&
          Array.isArray(row.version_ids) &&
          (row.version_ids as unknown[]).length > 0,
      );
      const skipped = all.length - ready.length;

      if (!ready.length) {
        return c.json({
          approved: 0,
          skipped_unsure: skipped,
          message: skipped
            ? `${skipped} value${skipped === 1 ? "" : "s"} need${skipped === 1 ? "s" : ""} a person; nothing was approved.`
            : "There are no values to approve on this manual yet.",
        }, 200);
      }

      const actor = catalogActorId(c);
      let approved = 0;
      const failures: string[] = [];
      // CR-06 (docs/manuals-self-running-audit.md): a car the book does not cover, or one a newer edition covers, is
      // refused by the database and the other cars of the value are still written. Every refused car is listed here,
      // never only the first, so the screen says exactly which cars were left out and why.
      const refused: Array<{ car: string; reason: string }> = [];
      for (const row of ready) {
        const { data, error } = await supabase.rpc("maintenance_manual_spec_approve", {
          p_spec_id: String(row.id),
          p_version_ids: row.version_ids as string[],
          p_actor: actor,
        });
        if (error) {
          failures.push(plain(error));
          continue;
        }
        const out = (data ?? []) as Array<Record<string, unknown>>;
        for (const w of out) {
          if (w.refused_reason == null) continue;
          const car = String(w.written_version_id ?? "");
          if (car) refused.push({ car, reason: String(w.refused_reason) });
        }
        // A value counts as approved only when at least one car was actually written.
        if (out.some((w) => w.refused_reason == null)) approved += 1;
      }

      // The refused cars in plain words (the database only knows their ids).
      const carNames = new Map<string, string>();
      if (refused.length) {
        const ids = [...new Set(refused.map((r) => r.car).filter(isUuid))];
        const { data: cars } = await supabase.from("vehicle_catalog").select("id, model, chassis_code").in("id", ids);
        for (const car of (cars ?? []) as Array<Record<string, unknown>>) {
          const name = [car.model, car.chassis_code].filter(Boolean).join(" ");
          carNames.set(String(car.id), name || String(car.id));
        }
      }

      await finishIfDone(supabase, id, catalogActorId(c)).catch(() => false);
      const messages = [`${approved} value${approved === 1 ? "" : "s"} written.`];
      if (skipped) messages.push(`${skipped} left for a person.`);
      if (failures.length) messages.push(`${failures.length} could not be written: ${failures.join(" | ")}`);
      if (refused.length) {
        messages.push(
          `${refused.length} car${refused.length === 1 ? " was" : "s were"} refused and left out: ` +
            refused.map((r) => `${carNames.get(r.car) ?? r.car} (${r.reason})`).join("; ") + ".",
        );
      }

      return c.json({
        approved,
        skipped_unsure: skipped,
        failures,
        refused,
        message: messages.join(" "),
      });
    } catch (err) {
      console.error("[maintenance-manuals] approve-specs failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // 14. Reject one spec value, with a reason a person can read
  // -------------------------------------------------------------------------
  route.post("/maintenance-manual-spec-rows/:specId/reject", requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;

    const specId = String(c.req.param("specId") ?? "").trim();
    if (!isUuid(specId)) return c.json({ error: "That value was not found." }, 404);

    try {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const reason = String(body.reason ?? "").trim().slice(0, MAX_REASON);
      if (reason.length < 10) {
        return c.json({ error: "Give a reason of at least 10 characters, so the next person knows why." }, 400);
      }

      const actor = catalogActorId(c);
      const { error } = await supabase.rpc("maintenance_manual_spec_reject", {
        p_spec_id: specId,
        p_reason: reason,
        p_actor: actor,
      });
      if (error) {
        const message = plain(error);
        if (/not found/i.test(message)) return c.json({ error: "That value was not found." }, 404);
        if (/at least 10 characters|no longer a draft/i.test(message)) return c.json({ error: message }, 400);
        throw error;
      }
      // Why it was set aside, as a fixed type: "no_car" / "newer_edition" come back when a fitting car is added.
      const { error: kindError } = await supabase
        .from("maintenance_manual_spec_row")
        .update({ set_aside_kind: toSetAsideKind(body.kind) })
        .eq("id", specId)
        .eq("status", "rejected");
      if (kindError) throw kindError;

      const { data: refreshed } = await supabase
        .from("maintenance_manual_spec_row")
        .select(SPEC_COLUMNS)
        .eq("id", specId)
        .maybeSingle();

      const ownerOfRejected = (refreshed as { manual_id?: string } | null)?.manual_id;
      if (ownerOfRejected) await finishIfDone(supabase, ownerOfRejected, catalogActorId(c)).catch(() => false);
      return c.json({ spec: refreshed ?? null, message: "Value rejected." });
    } catch (err) {
      console.error("[maintenance-manual-spec-rows] reject failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // 15. Re-place every book's stored draft values by the one rule (S1-S5), a few books a call
  // -------------------------------------------------------------------------
  /**
   * The values already stored were placed by the rules of their day. After a placement change they have to be placed
   * again — and doing that book by book by hand is ~548 clicks. This walks the books that still hold draft values,
   * 20 a call, by the same `retickDrafts` the engine save runs, and says how many books are left so one button can
   * call it until 0. Nothing is approved and no catalogue value changes: only draft ticks, notes and confidence.
   */
  route.post("/maintenance-manuals/replace-all-drafts", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWriteResponse(c);
    if (denied) return denied;

    try {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const rawAfter = String(body.after ?? "").trim();
      const after = isUuid(rawAfter) ? rawAfter : null;
      const batch = 20;

      // The next books (in id order) that still hold draft values, and how many are left: one read, no select *.
      const { data: page, error: pageError } = await supabase.rpc("mm_draft_books", { p_after: after, p_limit: batch });
      if (pageError) throw pageError;
      const rows = (page ?? []) as Array<Record<string, unknown>>;
      const books = rows.map((row) => String(row.manual_id ?? "")).filter((id) => isUuid(id));
      const leftAtStart = Number(rows[0]?.books_left ?? 0);

      let rechecked = 0;
      let changed = 0;
      const failures: Array<{ book: string; title: string; reason: string }> = [];
      for (const bookId of books) {
        const { data: manual, error: manualError } = await supabase
          .from("maintenance_manual")
          .select(MANUAL_COLUMNS)
          .eq("id", bookId)
          .maybeSingle();
        if (manualError) throw manualError;
        if (!manual) continue;
        try {
          changed += await retickDrafts(supabase, manual as Record<string, unknown>);
          rechecked += 1;
        } catch (err) {
          // One broken book never stops the walk: it is named and the next batch (or a later call) carries on.
          console.error("[maintenance-manuals] replace-all-drafts failed for one book", err);
          failures.push({ book: bookId, title: String((manual as Record<string, unknown>).title ?? ""), reason: plain(err) });
        }
      }

      // The cursor only ever moves forward, so the caller reaches 0 and can never loop on one book.
      const nextAfter = books.length ? books[books.length - 1] : after;
      const left = Math.max(0, leftAtStart - books.length);
      const bookWord = (n: number) => `${n} book${n === 1 ? "" : "s"}`;
      const valueWord = (n: number) => `${n} value${n === 1 ? "" : "s"}`;
      return c.json({
        books_done: rechecked,
        values_changed: changed,
        books_left: left,
        next_after: nextAfter,
        done: left === 0,
        failures,
        message: left
          ? `Re-checked ${bookWord(rechecked)}: ${valueWord(changed)} changed. ${bookWord(left)} still to go.`
          : `Every book is re-checked. ${bookWord(rechecked)} in this call, ${valueWord(changed)} changed.` +
            (failures.length ? ` ${failures.length} book${failures.length === 1 ? "" : "s"} could not be read: ${failures.map((f) => `${f.title || f.book} (${f.reason})`).join("; ")}.` : ""),
      });
    } catch (err) {
      console.error("[maintenance-manuals] replace-all-drafts failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // 16. The decide step (G1 + G7): the switch, the dry run, the write and the undo
  // -------------------------------------------------------------------------
  /**
   * The decide step's dependencies. The readers are the SAME two the worker uses (same prompt, same guards); the file
   * is read straight from the private bucket; the page-above context is the worker's own helper.
   */
  const decideDepsFor = (client: SupabaseClient, opts: { secondReadPages?: number } = {}): DecideDeps => {
    // 4 Dec: Gemini (the usual second reader) often needs more than the worker's 45 s on a dense specs page.
    const gemini = callGeminiManualPageReader(Deno.env.get("GEMINI_API_KEY"), { timeoutMs: SECOND_READ_TIMEOUT_MS });
    const deepseek = callDeepSeekManualPageReader(Deno.env.get("DEEPSEEK_API_KEY"));
    // One download per book per call: a book's pages are cut from the same bytes.
    const books = new Map<string, Uint8Array>();
    const bytesOf = async (fileKey: string): Promise<Uint8Array> => {
      const cached = books.get(fileKey);
      if (cached) return cached;
      const bytes = await readManualFile(fileKey);
      books.set(fileKey, bytes);
      return bytes;
    };
    // 4 Dec: the worker already saved every page it read as its own one-page PDF. Use that copy, and only cut the page
    // out of the whole book (a download of up to ~500 pages + a full parse) when it is missing. One page, one fetch.
    const pages = new Map<string, Uint8Array>();
    const pageOf = async (manual: DecideManual, pageNo: number): Promise<Uint8Array> => {
      const key = manualPagePdfKey(manual.id, pageNo);
      const hit = pages.get(key);
      if (hit) return hit;
      let bytes: Uint8Array | null = null;
      try {
        if ((await headManualFile(key)) != null) bytes = await readManualFile(key);
      } catch {
        bytes = null;
      }
      if (!bytes) bytes = await extractPdfPage(await bytesOf(manual.fileKey), pageNo);
      pages.set(key, bytes);
      return bytes;
    };
    return {
      supabase: client,
      model: MANUAL_READ_MODEL,
      readPage: (reader, input) => (reader === "gemini" ? gemini(input) : deepseek(input)),
      pagePdf: pageOf,
      checkGuardsFor: (reader) => manualProviderGuards(reader),
      // Step 6 items 3-4: a page paid for a second time adds its price to today's figure for that reader, so the
      // health card says what today's second reads cost without summing provider rows.
      noteSecondReadSpend: async (provider, usd) => {
        const { error } = await client.rpc("mm_second_read_spend_add", {
          p_provider: provider,
          p_usd: usd,
          p_pages: 1,
        });
        if (error) throw error;
      },
      // BU-ENG-58's page-above context, the same text the worker sends with the first read.
      pageAboveText: async (manual, pageNo) => readPageText(await pageOf(manual, pageNo)),
      // Step 4e: one call may read this many pages for one book (the "Do the second reads" walk asks for more).
      maxSecondReads: opts.secondReadPages ?? 4,
      budgetMs: 25_000,
    };
  };

  /** The switch is a platform setting (maintenance_manual:settings.auto_approve), read the same way as manual_reader. */
  route.get("/maintenance-manuals/decide/settings", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const settings = await loadManualSettings();
      return c.json({ auto_approve: settings.auto_approve, manual_reader: settings.manual_reader });
    } catch (err) {
      console.error("[maintenance-manuals] decide settings unreadable", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  route.post("/maintenance-manuals/decide/settings", requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    try {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.auto_approve !== "boolean") {
        return c.json({ error: "Say whether Roam may approve proved values by itself." }, 400);
      }
      const settings = await saveManualSettings({ auto_approve: body.auto_approve });
      return c.json({
        auto_approve: settings.auto_approve,
        manual_reader: settings.manual_reader,
        message: settings.auto_approve
          ? "Roam will now put a proved value live by itself. Everything else stays on the check screen."
          : "Roam no longer approves anything by itself. Every value waits for a person.",
      });
    } catch (err) {
      console.error("[maintenance-manuals] decide setting not saved", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  /**
   * The dry run: the same decision, counted, for one book or for everything waiting. No writes, no second reads.
   * It walks the waiting rows in batches inside one call; `complete: false` means "carry on from `after`".
   */
  route.get("/maintenance-manuals/decide/dry-run", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const rawManual = String(c.req.query("manual_id") ?? "").trim();
      const manualId = isUuid(rawManual) ? rawManual : null;
      const rawAfter = String(c.req.query("after") ?? "").trim();
      const after = isUuid(rawAfter) ? rawAfter : null;
      const counts = await dryRun(decideDepsFor(supabase), { manualId, after });
      return c.json(counts);
    } catch (err) {
      console.error("[maintenance-manuals] decide dry run failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  /**
   * Step 6 item 3: saves the finished "Count again" answer, so the health card can name the top reasons values wait
   * without counting them again (a count over every waiting value takes seconds; the card must stay under 2 s).
   */
  route.post("/maintenance-manuals/decide/count", requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    try {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const whole = (value: unknown, max = 100_000_000) => {
        const n = Math.floor(Number(value ?? 0));
        return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0;
      };
      const rawByCode = (body.by_code ?? body.byCode) as Record<string, unknown> | undefined;
      const byCode: Record<string, number> = {};
      for (const [code, value] of Object.entries(rawByCode ?? {})) {
        const n = whole(value);
        if (n > 0) byCode[String(code).slice(0, 80)] = n;
      }
      const { data, error } = await supabase.rpc("mm_decide_count_save", {
        p_rows: whole(body.rows),
        p_would_approve: whole(body.would_approve ?? body.wouldApprove),
        p_waiting: whole(body.waiting),
        p_set_aside: whole(body.set_aside ?? body.setAside),
        p_by_code: byCode,
        p_actor: catalogActorId(c),
      });
      if (error) throw error;
      return c.json({ saved: true, id: data ?? null });
    } catch (err) {
      console.error("[maintenance-manuals] count not saved", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  /**
   * "Run on everything waiting": one batch of the waiting values, decided and written by the rule, with the cursor so
   * the button can call it until 0. The switch must be on; the whole call is one decided batch (a few pages of second
   * reads at most), never a partial write of a book.
   */
  route.post("/maintenance-manuals/decide/run", requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    try {
      const settings = await loadManualSettings();
      if (!settings.auto_approve) {
        return c.json({
          error: "The decide step is off. Turn the switch on first, or use the dry run.",
          auto_approve: false,
        }, 400);
      }

      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const rawAfter = String(body.after ?? "").trim();
      const after = isUuid(rawAfter) ? rawAfter : null;
      const rawManual = String(body.manual_id ?? "").trim();
      const manualId = isUuid(rawManual) ? rawManual : null;
      const actor = catalogActorId(c);
      const deps = decideDepsFor(supabase);

      if (manualId) {
        const counts = await decideManual(deps, {
          manualId,
          source: "manual",
          defaultReader: settings.manual_reader,
          actor,
        });
        return c.json({
          ...counts,
          done: true,
          message: counts.approved
            ? `Roam approved ${counts.approved} value${counts.approved === 1 ? "" : "s"} on its own; ${counts.waited} wait for a person` +
              (counts.setAside ? `; ${counts.setAside} set aside (an older edition, or the same lamp printed twice — not waiting)` : "") + "."
            : `Nothing was approved by itself; ${counts.waited} value${counts.waited === 1 ? "" : "s"} wait for a person` +
              (counts.setAside ? `, and ${counts.setAside} are set aside (not waiting)` : "") + ".",
        });
      }

      // "Run on everything waiting": R3-06. ONE database call decides a FEW books (DECIDE_WALK_BOOKS) in one
      // transaction, behind the one decide lock, with no second read. The screen repeats it with `next_after` until
      // `done`, pausing between calls. The cursor is the same `mm_draft_books` order "Re-check every book's cars" uses.
      //
      // ONE run for the whole walk, so "Undo Roam's approvals from this run" undoes all of it: the first call opens it,
      // every later call passes run_id back, and the call that leaves nothing finishes it.
      const rawRun = String(body.run_id ?? "").trim();
      let runId: string | null = null;
      if (isUuid(rawRun)) {
        const { data: open } = await supabase
          .from("mm_decide_run")
          .select("id")
          .eq("id", rawRun)
          .is("finished_at", null)
          .is("undone_at", null)
          .maybeSingle();
        if (open) runId = rawRun;
      }

      let batch: Awaited<ReturnType<typeof applyWalkBatch>>;
      try {
        batch = await applyWalkBatch(deps, { runId, after, actor, bookLimit: DECIDE_WALK_BOOKS });
      } catch (err) {
        const message = plain(err);
        if (/not found, is finished or was undone/i.test(message)) {
          return c.json({
            skipped: false,
            books_done: 0,
            approved: 0,
            waited: 0,
            second_reads: 0,
            second_reads_needed: 0,
            set_aside: 0,
            stopped: null,
            run_id: null,
            books_left: 0,
            next_after: after,
            done: true,
            failures: [],
            message: "This run is already finished or undone. Start the walk again.",
          });
        }
        throw err;
      }
      runId = batch.run_id ?? runId;

      if (batch.skipped) {
        return c.json({
          skipped: true,
          books_done: 0,
          approved: 0,
          waited: 0,
          second_reads: 0,
          second_reads_needed: 0,
          set_aside: 0,
          stopped: "locked",
          run_id: null,
          books_left: batch.books_left,
          next_after: after,
          done: false,
          failures: [],
          message: "Another decide is already running, so this call skipped and wrote nothing. It carries on with the next call.",
        });
      }

      const word = (n: number) => `${n} value${n === 1 ? "" : "s"}`;
      const bookWord = (n: number) => `${n} book${n === 1 ? "" : "s"}`;
      return c.json({
        skipped: false,
        books_done: batch.books_done,
        approved: batch.approved,
        waited: batch.waited,
        second_reads: 0,
        second_reads_needed: batch.second_reads_needed,
        set_aside: batch.set_aside,
        stopped: null,
        run_id: runId,
        books_left: batch.books_left,
        next_after: batch.next_after ?? after,
        done: batch.done,
        failures: [],
        message: batch.done && batch.books_done === 0
          ? "Every waiting value has been decided."
          : `Decided ${bookWord(batch.books_done)}: Roam approved ${word(batch.approved)} by itself, ${word(batch.waited)} wait for a person` +
            (batch.set_aside
              ? `, ${word(batch.set_aside)} set aside (an older edition, or the same lamp printed twice — not waiting)`
              : "") +
            `, ${word(batch.second_reads_needed)} need a second read (the worker reads those). ` +
            (batch.books_left ? `${bookWord(batch.books_left)} still to go.` : "Every waiting book has been decided."),
      });
    } catch (err) {
      console.error("[maintenance-manuals] decide run failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  /**
   * Step 4e: "Do the second reads" — the values already stored that still wait for a second reader. One press is ONE
   * run (the screen passes `run_id` back each call and the last call finishes it), so one Undo undoes all of it. Each
   * batch reads the pages those books still need, with the SAME guards as the worker (kill switch, daily / monthly
   * budget) and the same time budget, then applies the decision through the one writer. It stops cleanly when the
   * budget says so, and says which.
   */
  route.post("/maintenance-manuals/decide/second-reads", requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    try {
      const settings = await loadManualSettings();
      if (!settings.auto_approve) {
        return c.json({
          error: "The decide step is off. Turn the switch on first, or use the dry run.",
          auto_approve: false,
        }, 400);
      }

      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const rawAfter = String(body.after ?? "").trim();
      const after = isUuid(rawAfter) ? rawAfter : null;
      const rawRun = String(body.run_id ?? "").trim();
      let runId: string | null = null;
      if (isUuid(rawRun)) {
        const { data: open } = await supabase
          .from("mm_decide_run")
          .select("id")
          .eq("id", rawRun)
          .is("finished_at", null)
          .is("undone_at", null)
          .maybeSingle();
        if (open) runId = rawRun;
      }

      const batch = await decideSecondReadBatch(
        decideDepsFor(supabase, { secondReadPages: SECOND_READ_PAGES_PER_CALL }),
        {
          runId,
          after,
          bookLimit: SECOND_READ_BOOKS,
          maxPages: SECOND_READ_PAGES_PER_CALL,
          defaultReader: settings.manual_reader,
          actor: catalogActorId(c),
        },
      );

      if (batch.skipped) {
        return c.json({
          ...batch,
          message: "Another decide is already running, so this call skipped and wrote nothing. It carries on with the next call.",
        });
      }

      const word = (n: number) => `${n} value${n === 1 ? "" : "s"}`;
      const pageWord = (n: number) => `${n} page${n === 1 ? "" : "s"}`;
      const stopped = batch.stopped === "budget"
        ? " Roam stopped there: the reader's daily or monthly budget is used up (or its kill switch is on), so no more pages were read."
        : "";
      const message = batch.books_done === 0
        ? "Nothing is waiting for a second read. Roam records a book's second reads while it decides the book, so press \"Run on everything waiting\" first if this looks empty."
        : `Read ${pageWord(batch.pages_read)}: Roam approved ${word(batch.approved)} by the second read; ${word(batch.second_reads_needed)} still need one` +
          (batch.books_left
            ? `, ${batch.books_left} book${batch.books_left === 1 ? "" : "s"} still to go.`
            : ". Every value that needed a second read has one.") +
          stopped;
      return c.json({ ...batch, message });
    } catch (err) {
      console.error("[maintenance-manuals] second reads failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  /** The last decide runs, so the undo button can name the run it will undo. */
  route.get("/maintenance-manuals/decide/runs", requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    try {
      const { data, error } = await supabase
        .from("mm_decide_run")
        .select("id, source, manual_id, started_at, finished_at, approved, waited, second_reads, second_reads_needed, set_aside, stopped, undone_at")
        .eq("mode", "apply")
        .order("started_at", { ascending: false })
        .limit(10);
      if (error) throw error;
      return c.json({ runs: data ?? [] });
    } catch (err) {
      console.error("[maintenance-manuals] decide runs unreadable", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  /** Undo Roam's approvals from one run: the old values go back from mm_spec_history, the rows return to draft. */
  route.post("/maintenance-manuals/decide/undo", requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    try {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const runId = String(body.run_id ?? body.runId ?? "").trim();
      if (!isUuid(runId)) return c.json({ error: "Choose a run to undo." }, 400);

      const { data, error } = await supabase.rpc("mm_decide_undo", {
        p_run_id: runId,
        p_actor: catalogActorId(c),
      });
      if (error) {
        const message = plain(error);
        if (/not found|already been undone/i.test(message)) return c.json({ error: message }, 400);
        throw error;
      }
      const out = ((data ?? []) as Array<Record<string, unknown>>)[0] ?? {};
      const rows = Number(out.rows_returned ?? 0);
      const values = Number(out.values_restored ?? 0);
      const kept = Number(out.values_kept ?? 0);
      return c.json({
        rows_returned: rows,
        values_restored: values,
        values_kept: kept,
        message: rows
          ? `Put back ${values} value${values === 1 ? "" : "s"} on ${rows} row${rows === 1 ? "" : "s"}; ${rows === 1 ? "it is" : "they are"} waiting for a person again.` +
            (kept ? ` ${kept} value${kept === 1 ? " was" : "s were"} kept because a newer value has been written since.` : "")
          : "That run had no approvals left to undo.",
      });
    } catch (err) {
      console.error("[maintenance-manuals] decide undo failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // 17. Step E (E-1): each book's version page, read once — measured on a few books
  // -------------------------------------------------------------------------
  /**
   * The paced pass the every-minute worker also runs, with a books limit so it can be measured first: 3 books, or one
   * book by id / make (a Honda Fit 2013-2020 book, a Toyota book). It reads ONLY the version page, saves the version
   * rows with their page, runs the Step B / D adder and places the book's waiting drafts again, then stamps the book.
   * The same provider guards and spend note as every other paid page read; nothing is approved here.
   */
  route.post("/maintenance-manuals/version-pages/run", requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    try {
      // Claude go-live review: the pass can add cars, so it follows Roam's rule switch here too (as the worker does).
      const settings = await loadManualSettings();
      if (!settings.auto_approve) {
        return c.json({
          error: "Roam's rule is off. Turn the switch on first: reading the version pages can add cars from the book.",
          auto_approve: false,
        }, 400);
      }

      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const rawAfter = String(body.after ?? "").trim();
      const after = isUuid(rawAfter) ? rawAfter : null;
      const manualId = isUuid(String(body.manual_id ?? "").trim()) ? String(body.manual_id).trim() : null;
      const make = String(body.make ?? "").trim() || null;
      const books = Math.max(1, Math.min(Number(body.books ?? VERSION_BOOKS_MAX) || VERSION_BOOKS_MAX, VERSION_BOOKS_MAX));

      const decideDeps = decideDepsFor(supabase);
      const pass = await runVersionPagePass(
        {
          supabase,
          model: decideDeps.model,
          readPage: decideDeps.readPage,
          pagePdf: decideDeps.pagePdf,
          pageText: readPageText,
          checkGuardsFor: decideDeps.checkGuardsFor,
          noteSpend: decideDeps.noteSecondReadSpend,
          retick: (book) => retickDrafts(supabase, book),
          now: () => new Date(),
        },
        { books, make, manualId, after, budgetMs: 100_000 },
      );

      const bookWord = (n: number) => `${n} book${n === 1 ? "" : "s"}`;
      const read = pass.books.reduce((n, b) => n + b.pages_read.length, 0);
      const rows = pass.books.reduce((n, b) => n + b.version_rows, 0);
      const cars = pass.books.reduce((n, b) => n + b.cars_added, 0);
      const stopped = pass.stopped === "budget"
        ? " Roam stopped there: the reader's daily or monthly budget is used up (or its kill switch is on)."
        : pass.stopped === "time"
          ? " Roam stopped there: the call ran out of time, so the rest waits for the next call."
          : "";
      const message = !pass.books.length
        ? "Every book's version page has been looked at. Nothing is left to read."
        : `Read ${bookWord(pass.books.length)} (${read} page${read === 1 ? "" : "s"}): ${rows} version row${rows === 1 ? "" : "s"} found, ${cars} car${cars === 1 ? "" : "s"} added.` +
          (pass.books_left ? ` ${bookWord(pass.books_left)} still to go.` : " Every book has been looked at.") +
          stopped;
      return c.json({ ...pass, message });
    } catch (err) {
      console.error("[maintenance-manuals] version page pass failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });

  // -------------------------------------------------------------------------
  // 18. Step E (E-2 / W-14): the values whose reads still differ after the third read
  // -------------------------------------------------------------------------
  /**
   * "Hard to read": the waiting values the decide step calls `second_read_disagrees` — every reader's answer is kept
   * on the row and none agrees. One database call (bounded) decides them with the SAME rule the worker uses; the screen
   * groups them by book and opens the book's own check screen, where all three reads sit beside the page picture.
   */
  route.get("/maintenance-manuals/hard-to-read", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const limit = Math.max(1, Math.min(Number(c.req.query("limit") ?? 120) || 120, 400));
      const { data, error } = await supabase.rpc("mm_hard_to_read", { p_limit: limit });
      if (error) throw error;
      const rows = (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>;
      return c.json({ count: rows.length, rows });
    } catch (err) {
      console.error("[maintenance-manuals] hard-to-read list failed", err);
      return c.json({ error: plain(err) }, 500);
    }
  });
}