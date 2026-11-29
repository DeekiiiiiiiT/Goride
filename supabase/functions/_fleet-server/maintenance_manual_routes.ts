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
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { familyNames } from "./maintenance_family_names.ts";
import { bookEngines, engineCarFromRow, type EngineCar, type OfferedEngine } from "./maintenance_manual_engines.ts";
import { assertCatalogGovernResponse, assertCatalogWriteResponse, catalogActorId } from "./catalog_access.ts";
import { detectFileMagicBytes } from "../_shared/fileMagic.ts";
import { countPdfPages, extractPdfPage, MAX_MANUAL_BYTES, PdfProblemError } from "./maintenance_manual_pdf.ts";
import {
  callDeepSeekIdentify,
  carByModelName,
  chooseYears,
  type IdentifyPageText,
  matchCatalogueFamily,
  parseIdentifyAnswer,
  withCountedOffset,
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
import { placeRow, tickNote, versionsInYears, type PlaceBook, type SpecVersion } from "./maintenance_manual_specs_prompt.ts";
import { toMarket } from "./manual_placement.ts";
import { buildMissingVehicle, findMissingVehicles, ruleRemark, type CatalogCar, type MissingVehicle } from "./maintenance_manual_missing.ts";
import { invalidateCatalogExistenceCache, stampCatalogProvenance } from "./vehicle_catalog_enterprise.ts";
import { familiesOf, keptNotes, placeBookOf, placeCarsOf, retickDrafts, toSetAsideKind, toSpecVersion } from "./maintenance_manual_car_match.ts";

type RouteApp = {
  get: (path: string, ...handlers: unknown[]) => void;
  post: (path: string, ...handlers: unknown[]) => void;
  patch: (path: string, ...handlers: unknown[]) => void;
};

const MARKETS = ["JP", "EU", "US", "GCC", "AU", "GEN", "JM"];
const PAGE_SIZE = 25;
const MAX_TITLE = 200;
const MAX_REASON = 500;
/** The text the browser sends for identification is trimmed to this before it reaches the model. */
const MAX_IDENTIFY_BODY_CHARS = 120_000;

const MANUAL_COLUMNS =
  "id, platform_id, extra_platform_ids, make, model, market, engine_codes, engine_note, country, title, file_key, file_sha256, page_count, page_from, page_to, pages, doc_type, page_offset, year_from, year_to, month_from, month_to, printed_date, status, progress_page, uploaded_by, uploaded_at, checked_by, checked_at, reject_reason, stop_reason, created_at, updated_at";

/**
 * The fields an "Already in library" row draws, and nothing else: country chip (`market`), kind chip (`doc_type`),
 * built run (`year_from`/`month_from` – `year_to`/`month_to`) and the added date (`uploaded_at`). One row, one read.
 */
const ON_FILE_COLUMNS =
  "id, file_sha256, title, status, uploaded_at, make, model, market, doc_type, year_from, year_to, month_from, month_to";

/** The batch sends one hash per file; twenty files is the batch limit. */
const MAX_ON_FILE_HASHES = 20;

const DRAFT_COLUMNS =
  "id, manual_id, evidence_page, component_id, task_name, task_code, interval_km, interval_months, severe_interval_km, severe_interval_months, severe_same_as_normal, first_interval_km, first_interval_months, year_from, year_to, status, source_type, confidence, draft_note, verified_at, updated_at";

const SPEC_COLUMNS =
  "id, manual_id, evidence_page, kind, key, value, applies_to, version_ids, status, confidence, draft_note, reject_reason, set_aside_kind, verified_by, verified_at, created_at, updated_at";

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function plain(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === "object" && "message" in err) return String((err as { message: unknown }).message);
  return "That didn't work. Please try again.";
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

async function plainFamilyVersions(
  supabase: SupabaseClient,
  families: string | string[],
  only?: { make?: unknown; model?: unknown },
): Promise<Array<{ id: string; label: string; drivetrain: string | null; engine_code: string | null; engine_type: string | null; transmission: string | null; fuel_type: string | null; fuel_category: string | null; market: string | null; added_from: { id: string; title: string; market: string | null } | null }>> {
  const familyIds = [...new Set((Array.isArray(families) ? families : [families]).filter(isUuid))];
  const make = String(only?.make ?? "").trim();
  const model = String(only?.model ?? "").trim();
  if (!familyIds.length && !(make && model)) return [];
  // One scope (review §3.1): every version of the book's make + model, across all its families.
  let ids: string[] = [];
  if (!(make && model)) {
    const { data: kids, error: kidError } = await supabase.from("vehicle_platform").select("id").in("parent_id", familyIds);
    if (kidError) throw kidError;
    ids = [...familyIds, ...((kids ?? []) as Array<{ id: string }>).map((k) => String(k.id))];
  }
  const data: Array<Record<string, unknown>> = [];
  for (let from = 0; ; from += 500) {
    let query = supabase
      .from("vehicle_catalog")
      .select("id, make, model, production_start_year, production_end_year, drivetrain, engine_type, engine_code, catalog_trim, trim_series, engine_displacement_l, transmission, fuel_type, fuel_category, market, added_from_manual_id");
    query = make && model ? query.ilike("make", make).ilike("model", model) : query.in("platform_id", ids);
    const { data: page, error } = await query
      .order("production_start_year", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + 499);
    if (error) throw error;
    data.push(...((page ?? []) as Array<Record<string, unknown>>));
    if (!page || page.length < 500) break;
  }
  // Only the book's own vehicle: a badge twin in the same family has its own book.
  const same = (a: unknown, b: unknown) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
  const own = ((data ?? []) as Array<Record<string, unknown>>).filter((r) =>
    !only?.make || (same(r.make, only.make) && same(r.model, only.model)));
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
    transmission: r.transmission == null ? null : String(r.transmission),
    // The car's own fuel, so the check screen reads a fuel note exactly as the server does (BU-ENG-21).
    fuel_type: r.fuel_type == null ? null : String(r.fuel_type),
    fuel_category: r.fuel_category == null ? null : String(r.fuel_category),
    market: r.market == null ? null : String(r.market),
  }));
}

/**
 * The make and model a book is for, in the catalogue's words. The book's own make and model when a car of those
 * families has them (case does not matter); with none given, the main car of the first family. Null when the book
 * names a vehicle none of the families has.
 */
async function bookVehicle(
  supabase: SupabaseClient,
  families: string[],
  make: unknown,
  model: unknown,
): Promise<{ make: string; model: string } | null> {
  const ids = [...new Set(families.filter(isUuid))];
  if (!ids.length) return null;
  const { data: kids, error: kidError } = await supabase.from("vehicle_platform").select("id").in("parent_id", ids);
  if (kidError) throw kidError;
  const all = [...ids, ...((kids ?? []) as Array<{ id: string }>).map((k) => String(k.id))];
  const { data: cars, error } = await supabase.from("vehicle_catalog").select("make, model").in("platform_id", all).limit(500);
  if (error) throw error;
  const list = ((cars ?? []) as Array<{ make: string | null; model: string | null }>).filter((c) => c.make && c.model);
  const low = (v: unknown) => String(v ?? "").trim().toLowerCase();
  if (low(make) && low(model)) {
    // Same name rule as the family match (BU-ENG-07): "Probox Van & Wagon" is the catalogue's "Probox".
    const hit = carByModelName(list.filter((c) => low(c.make) === low(make)), String(model));
    return hit ? { make: String(hit.make), model: String(hit.model) } : null;
  }
  const main = (await familyNames(supabase, [ids[0]])).get(ids[0]);
  return main?.make && main.model ? { make: main.make, model: main.model } : null;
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
 * (maintenance_manual_engines.ts). Exported for its test: `litres` and `fuel` must come from the car.
 */
export async function modelEngines(
  supabase: SupabaseClient,
  families: Array<{ platform_id: string; make?: string | null; model?: string | null }>,
  scope: { market: string | null; year_from: number | null; year_to: number | null; month_from: number | null; month_to: number | null },
): Promise<OfferedEngine[]> {
  const first = families[0];
  if (!first?.make || !first?.model) return [];
  const familyIds = [...new Set(families.map((f) => f.platform_id).filter(Boolean))];
  const { data: children, error: childError } = await supabase.from("vehicle_platform").select("id").in("parent_id", familyIds);
  if (childError) throw childError;
  const platformIds = [...familyIds, ...((children ?? []) as Array<{ id: string }>).map((c) => String(c.id))];
  const same = (a: unknown, b: unknown) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
  const rows: Array<Record<string, unknown>> = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await supabase
      .from("vehicle_catalog")
      .select("id, make, model, platform_id, chassis_code, engine_code, engine_type, engine_displacement_l, fuel_type, market, production_start_year, production_end_year, production_start_month, production_end_month")
      .ilike("make", String(first.make))
      .ilike("model", String(first.model))
      .order("id", { ascending: true })
      .range(from, from + 499);
    if (error) throw error;
    rows.push(...((data ?? []) as Array<Record<string, unknown>>));
    if (!data || data.length < 500) break;
  }
  const cars: EngineCar[] = rows
    .filter((r) => same(r.make, first.make) && same(r.model, first.model))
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

/** Every catalogue car of the book's make and model, and the ones built inside the book's dates. */
async function bookCars(
  supabase: SupabaseClient,
  row: Record<string, unknown>,
): Promise<{ all: CatalogCar[]; inRun: CatalogCar[] }> {
  if (!row.make || !row.model) return { all: [], inRun: [] };
  // No silent cap (review 3.6): read page by page.
  const all: CatalogCar[] = [];
  const same = (a: unknown, b: unknown) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
  for (let from = 0; ; from += 500) {
    const { data, error } = await supabase
      .from("vehicle_catalog")
      .select("*")
      .ilike("make", String(row.make))
      .ilike("model", String(row.model))
      .order("production_start_year", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + 499);
    if (error) throw error;
    all.push(...((data ?? []) as CatalogCar[]).filter((car) => same(car.make, row.make) && same(car.model, row.model)));
    if (!data || data.length < 500) break;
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
  return { all, inRun: all.filter((car) => inRunIds.has(String(car.id)) && overlaps(car)) };
}

type MissingProposal = MissingVehicle & {
  title: string;
  built: string;
  preview: Record<string, unknown>;
  platform_id: string | null;
  based_on: string | null;
  engine_from: string | null;
};

/** The vehicles this book describes that the catalogue is missing, each with the new version ready to add. */
async function missingVehiclesOf(supabase: SupabaseClient, row: Record<string, unknown>): Promise<MissingProposal[]> {
  if (!row.make || !row.model || row.year_from == null) return [];
  const { data: specs, error } = await supabase
    .from("maintenance_manual_spec_row")
    .select("id, key, kind, value, applies_to, status, evidence_page")
    .eq("manual_id", String(row.id));
  if (error) throw error;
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
  const gaps = findMissingVehicles(
    [
      ...((specs ?? []) as Array<{ id: string; key: string; kind: string; value: unknown; applies_to: string | null; status: string; evidence_page: number | null }>),
      ...ruleRows,
    ],
    cars.inRun.map(toSpecVersion),
    placeBookOf(row),
  );
  if (!gaps.length) return [];
  const siblings = await siblingFamilies(supabase, String(row.platform_id ?? ""), String(row.file_sha256 ?? ""), familiesOf(row)).catch(() => []);
  const run = {
    year_from: Number(row.year_from),
    month_from: row.month_from == null ? null : Number(row.month_from),
    year_to: row.year_to == null ? null : Number(row.year_to),
    month_to: row.month_to == null ? null : Number(row.month_to),
  };
  return gaps.map((gap) => {
    const family = gap.kind === "drivetrain"
      ? siblings.find((f) => String(f.drivetrain ?? "").toUpperCase() === gap.key)?.platform_id ?? null
      : null;
    const built = buildMissingVehicle({
      missing: gap,
      make: String(row.make),
      model: String(row.model),
      run,
      inRun: cars.inRun,
      allOfModel: cars.all,
      drivetrainFamily: family,
      bookEngineCodes: placeBookOf(row).engineCodes,
    });
    return {
      ...gap,
      title: gap.kind === "gearbox"
        ? `${row.make} ${row.model} with a ${gap.key === "CVT" ? "CVT" : gap.key.toLowerCase()}`
        : `${row.make} ${row.model} ${gap.kind === "turbo" ? "turbo" : gap.key}`,
      built: `${monthYear(run.year_from, run.month_from)} – ${monthYear(run.year_to, run.month_to)}`,
      preview: built.row,
      platform_id: built.platform_id,
      based_on: built.based_on,
      engine_from: built.engine_from,
    };
  });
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
    count(supabase.from("maintenance_manual_spec_row").select("id", { count: "exact", head: true }).eq("manual_id", manualId).eq("status", "draft")),
    count(supabase.from("maintenance_task_templates").select("id", { count: "exact", head: true }).eq("manual_id", manualId).is("archived_at", null).in("status", ["draft", "needs_checking"])),
    count(supabase.from("maintenance_manual_page_job").select("id", { count: "exact", head: true }).eq("manual_id", manualId).in("status", ["queued", "reading"])),
    count(supabase.from("maintenance_manual_spec_row").select("id", { count: "exact", head: true }).eq("manual_id", manualId).eq("status", "active")),
    count(supabase.from("maintenance_task_templates").select("id", { count: "exact", head: true }).eq("manual_id", manualId).is("archived_at", null).eq("status", "active")),
  ]);
  if (specsLeft || rulesLeft || pagesOpen || !(specsDone + rulesDone)) return false;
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
  const { data: cars, error } = await supabase
    .from("vehicle_catalog")
    .select("platform_id")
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
type CatalogueSpan = { from: number | null; to: number | null; fromMonth: number | null; toMonth: number | null };

async function loadCatalogueFamilies(
  supabase: SupabaseClient,
): Promise<Array<{
  platform_id: string;
  name: string;
  make: string | null;
  model: string | null;
  years: Array<CatalogueSpan>;
  label: string | null;
  cars: Array<{ make: string | null; model: string | null; chassis_code?: string | null; years: Array<CatalogueSpan> }>;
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
    const { data, error: carError } = await supabase
      .from("vehicle_catalog")
      // chassis_code: the model code a book prints, so a book's codes can settle its family (BU-ENG-06).
      .select("platform_id, make, model, chassis_code, production_start_year, production_end_year, production_start_month, production_end_month")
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
    cars: Map<string, { make: string | null; model: string | null; chassis_code: string | null; years: Array<CatalogueSpan> }>;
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
    if (model || carMake) {
      // One entry per catalogue car (its own code and years), so a code the book prints picks that car's family.
      const key = `${carMake}|${model}|${chassis}`;
      const known = family.cars.get(key) ?? { make: carMake || null, model: model || null, chassis_code: chassis || null, years: [] };
      known.years.push(span);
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

      const reader = callDeepSeekIdentify(apiKey);
      const raw = await reader({
        fileName,
        pageCount: pageCount.value,
        pages,
        pageHeads,
        pageImages: images,
        imagePages: (Array.isArray(body.page_images_pages) ? body.page_images_pages : [])
          .map(Number)
          .filter((n: number) => Number.isInteger(n) && n >= 1 && n <= (pageCount.value ?? 0))
          .slice(0, images.length),
        imagesMimeType: String(body.page_images_type ?? "image/jpeg"),
      });

      // The page offset is counted from the printed page numbers when the book shows them; the reader's guess varies.
      const answer = withCountedOffset(parseIdentifyAnswer(raw, pageCount.value), pageHeads);

      // Which catalogue family this is, and the years the printed date covers.
      const families = await loadCatalogueFamilies(supabase);
      const match = matchCatalogueFamily(
        families,
        answer.make,
        answer.model,
        answer.model_codes,
        answer.model_year,
        answer.first_edition_date
          ? { year: Number(answer.first_edition_date.slice(0, 4)), month: Number(answer.first_edition_date.slice(5, 7)) || null }
          : null,
      );
      const years = chooseYears(answer.model_year ? String(answer.model_year) : answer.printed_date, match.families.flatMap((f) => f.years));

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
        // The engine the book says it is for, and the model's own engines to choose from (review 2.2).
        engine_codes: answer.engine_codes,
        engine: answer.engine,
        engines: await modelEngines(supabase, match.families, {
          market: answer.market,
          year_from: match.run ? match.run.from_year : years.year_from,
          year_to: match.run ? match.run.to_year : years.year_to,
          month_from: match.run?.from_month ?? null,
          month_to: match.run?.to_month ?? null,
        }),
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
        // The build run (first edition to the end of the catalogue version) beats the printed-date years.
        year_from: match.run ? match.run.from_year : years.year_from,
        year_to: match.run ? match.run.to_year : years.year_to,
        month_from: match.run?.from_month ?? null,
        month_to: match.run?.to_month ?? null,
        first_edition_date: answer.first_edition_date,
        years_from_printed_date: match.run ? false : years.fromPrintedDate,
        fields: answer.fields,
        unsure,
        message: match.families.length
          ? `Roam read this as ${match.families.map((f) => f.label || f.name).join(" and ")}, ${answer.doc_type === "owners_manual" ? "owner's manual" : "service schedule"}${pagesOut.length ? `, ${pagesOut.length} pages to read` : ""}. Check it before uploading.`
          : match.problem === "several_generations"
          ? "This model is in the catalogue more than once, and the document does not say which years or chassis code it is for."
          : "This car is not in the catalogue. Add it to the catalogue first, then upload the document.",
      });
    } catch (err) {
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

      // P-1: an earlier upload that never finished sending its file is a row still "reading" with no page job.
      // upload-url reuses that row, so it must not be reported as a book already in the library. One extra read,
      // only when a hit is still reading, counting its pages by `manual_id` (no select *).
      const readingIds = [
        ...new Set(
          [...byHash.values()]
            .filter((row) => String(row.status ?? "") === "reading")
            .map((row) => String(row.id)),
        ),
      ];
      const jobsByManual = new Map<string, number>();
      if (readingIds.length) {
        const { data: jobs, error: jobsError } = await supabase
          .from("maintenance_manual_page_job")
          .select("manual_id")
          .in("manual_id", readingIds);
        if (jobsError) throw jobsError;
        for (const job of (jobs ?? []) as Array<{ manual_id: string }>) {
          const manualId = String(job.manual_id);
          jobsByManual.set(manualId, (jobsByManual.get(manualId) ?? 0) + 1);
        }
      }
      const isUnfinished = (row: Record<string, unknown>): boolean =>
        String(row.status ?? "") === "reading" && (jobsByManual.get(String(row.id)) ?? 0) === 0;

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

      const platformId = String(body.platform_id ?? "").trim();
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

      const docType = toDocType(body.doc_type) ?? "schedule";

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
      const extraIds = [...new Set((Array.isArray(body.extra_platform_ids) ? body.extra_platform_ids : []).map((v) => String(v ?? "").trim()))]
        .filter((v) => isUuid(v) && v !== platformId);
      if (extraIds.length) {
        const { data: extraRows, error: extraError } = await supabase.from("vehicle_platform").select("id").in("id", extraIds);
        if (extraError) throw extraError;
        if ((extraRows ?? []).length !== extraIds.length) {
          return c.json({ error: "One of the other model families was not found." }, 404);
        }
      }

      // The vehicle the book is for, in the catalogue's own words: only those cars are ever filled from it, never
      // a badge twin in the same family. Taken from the book; without one, the main car of the main family.
      const ownCar = await bookVehicle(supabase, [platformId, ...extraIds], body.make, body.model);
      if (!ownCar) {
        return c.json({ error: "Roam could not tell which vehicle this book is for. Upload it again so Roam can read its cover." }, 400);
      }

      // The engine the book is for (review 3a): the owner's choice from the model's own engines, or the whole line ([]).
      // Not sent = not answered: placement waits for it (the check screen asks) — unless the book's own families
      // offer exactly one engine, which settles it (BU-ENG-22). The client sends a settled answer whether the book's
      // family offers one engine or several; this fill is the same rule for an older client, a retry or a re-used row.
      let engineCodes: string[] | null = null;
      if (Array.isArray(body.engine_codes)) {
        const cars = await createManualJobDb(supabase).loadVersions([platformId, ...extraIds], { make: ownCar.make, model: ownCar.model });
        const known = new Map(cars.filter((v) => v.engineCode).map((v) => [String(v.engineCode).toUpperCase(), String(v.engineCode)]));
        const wanted = [...new Set((body.engine_codes as unknown[]).map((v) => String(v ?? "").trim().toUpperCase()).filter(Boolean))];
        const missing = wanted.filter((code) => !known.has(code));
        if (missing.length) return c.json({ error: `None of the ${ownCar.make} ${ownCar.model} cars has the engine ${missing.join(", ")}.` }, 400);
        engineCodes = wanted.map((code) => known.get(code) as string);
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
        );
        const settled = oneEngineOf(offered);
        if (settled) engineCodes = [settled];
      }
      const country = body.country == null ? null : String(body.country).trim().slice(0, 60) || null;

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
          market,
          engine_codes: engineCodes,
          country,
          title,
          file_key: manualFileKey(id),
          file_sha256: fileSha,
          page_count: pageCount.value,
          // The list is the truth; the trigger keeps page_from/page_to as its min and max.
          pages,
          page_from: pages[0],
          page_to: pages[pages.length - 1],
          doc_type: docType,
          page_offset: pageOffset,
          year_from: yearFromInput.value,
          year_to: yearToInput.value,
          month_from: monthFrom,
          month_to: monthTo,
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
          if (earlierRow && earlierRow.status === "reading") {
            const { count: jobCount, error: jobError } = await supabase
              .from("maintenance_manual_page_job")
              .select("id", { count: "exact", head: true })
              .eq("manual_id", earlierRow.id);
            if (jobError) throw jobError;
            if ((jobCount ?? 0) === 0) {
              const { data: reused, error: reuseError } = await supabase
                .from("maintenance_manual")
                .update({
                  market,
                  engine_codes: engineCodes,
                  country,
                  title,
                  page_count: pageCount.value,
                  pages,
                  page_from: pages[0],
                  page_to: pages[pages.length - 1],
                  doc_type: docType,
                  page_offset: pageOffset,
                  year_from: yearFromInput.value,
                  year_to: yearToInput.value,
                  month_from: monthFrom,
                  month_to: monthTo,
                  printed_date: printedDateInput.date,
                  progress_page: 0,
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

      const magic = detectFileMagicBytes(bytes.subarray(0, Math.min(bytes.length, 32)));
      if (magic !== "application/pdf") {
        return await stop("That file is not a PDF. Upload the manual as a PDF file.");
      }

      const actualSha = await sha256OfBytes(bytes);
      if (actualSha.toLowerCase() !== String(row.file_sha256 ?? "").toLowerCase()) {
        return await stop("The file does not match the one you chose (the SHA-256 is different). Upload it again.");
      }

      let actualPages: number;
      try {
        actualPages = await countPdfPages(bytes);
      } catch (err) {
        return await stop(err instanceof PdfProblemError ? err.message : "This PDF could not be opened.");
      }
      const declared = Number(row.page_count ?? 0);
      if (actualPages !== declared) {
        return await stop(
          `The PDF has ${actualPages} page${actualPages === 1 ? "" : "s"} but ${declared} ${declared === 1 ? "was" : "were"} given. Check the page count and upload it again.`,
        );
      }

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

      const { data: queued, error: queueError } = await supabase.rpc("maintenance_manual_queue_pages", {
        p_manual_id: id,
        p_pages: pageList,
      });
      if (queueError) throw queueError;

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
      const [tyres, bulbs, specs] = await Promise.all([
        supabase.from("vehicle_tyre").select("id, position, size, load_speed_index, wheel_size, pressure_kpa, is_optional, manual_id, evidence_page").eq("vehicle_catalog_id", carId).order("is_optional").order("position"),
        supabase.from("vehicle_bulb").select("id, position, bulb_ref, wattage_w, is_led, grade_note, manual_id, evidence_page").eq("vehicle_catalog_id", carId).order("position"),
        supabase.from("catalog_spec_value").select("spec_key, value, source_note, trust, trust_route").eq("vehicle_catalog_id", carId).eq("trust_route", "maker_document"),
      ]);
      for (const r of [tyres, bulbs, specs]) if (r.error) throw r.error;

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

      const { data: keys } = await supabase.from("spec_key").select("key, label, unit");
      const labelOf = new Map(((keys ?? []) as Array<{ key: string; label: string; unit: string | null }>).map((k) => [k.key, k]));

      return c.json({
        tyres: ((tyres.data ?? []) as Array<Record<string, unknown>>).map((t) => ({ ...t, printed_page: printed(t) })),
        bulbs: ((bulbs.data ?? []) as Array<Record<string, unknown>>).map((b) => ({ ...b, printed_page: printed(b) })),
        specs: ((specs.data ?? []) as Array<Record<string, unknown>>).map((s) => ({
          key: String(s.spec_key),
          label: labelOf.get(String(s.spec_key))?.label ?? String(s.spec_key),
          unit: labelOf.get(String(s.spec_key))?.unit ?? null,
          value: s.value,
          source_note: s.source_note ?? null,
        })),
      });
    } catch (err) {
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
        readAll("vehicle_catalog", "id, make, model, platform_id, production_start_year, production_end_year, production_start_month, production_end_month"),
        readAll("vehicle_platform", "id, parent_id"),
        supabase
          .from("maintenance_manual")
          .select("id, platform_id, extra_platform_ids, title, status, doc_type, market, file_sha256, year_from, year_to, month_from, month_to, uploaded_at, created_at")
          .order("created_at", { ascending: false })
          .limit(5000),
      ]);
      if (carRes.error) throw carRes.error;
      if (platRes.error) throw platRes.error;
      if (manualRes.error) throw manualRes.error;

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
      };
      const RANK: Record<string, number> = { reading: 0, waiting_check: 1, stopped: 2, rejected: 3, checked: 4 };
      const num = (v: unknown) => (v == null ? null : Number(v));
      const docsOf = new Map<string, Map<string, Doc>>();
      const mainFamilies = new Map<string, Set<string>>();
      // One book can cover several families (one book, one check): it shows on each of them.
      const placements = ((manualRes.data ?? []) as Array<Record<string, unknown>>).flatMap((man) =>
        familiesOf(man).map((pid) => ({ man, pid })));
      for (const { man, pid } of placements) {
        const fam = familyOf.get(pid) ?? pid;
        const owner = mainOf.get(fam);
        if (!owner) continue;
        const fams = mainFamilies.get(owner) ?? new Set<string>();
        fams.add(fam);
        mainFamilies.set(owner, fams);
        const byKey = docsOf.get(owner) ?? new Map<string, Doc>();
        const dk = String(man.file_sha256 ?? man.id);
        const status = String(man.status ?? "");
        const cur = byKey.get(dk);
        if (cur) {
          if (!cur.ids.includes(String(man.id))) cur.ids.push(String(man.id));
          if (status === "waiting_check" && !cur.waiting_ids.includes(String(man.id))) cur.waiting_ids.push(String(man.id));
          if (!cur.platform_ids.includes(fam)) cur.platform_ids.push(fam);
          if ((RANK[status] ?? 0) < (RANK[cur.status] ?? 0)) cur.status = status;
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
          });
        }
        docsOf.set(owner, byKey);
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
      for (const [key, m] of models) {
        const mk = makers.get(m.make.toLowerCase()) ?? { make: m.make, models: 0, versions: 0, models_with_document: 0, documents: 0, covers: [] };
        mk.models += 1;
        mk.versions += m.versions;
        const docs = [...(docsOf.get(key)?.values() ?? [])];
        if (docs.length) {
          mk.models_with_document += 1;
          mk.documents += docs.length;
        }
        makers.set(m.make.toLowerCase(), mk);
      }
      // Up to three covers per maker: one per model first (C-HR and Roomy), then more of the same model.
      for (const round of [0, 1, 2]) {
        for (const [key, m] of models) {
          const mk = makers.get(m.make.toLowerCase());
          const d = [...(docsOf.get(key)?.values() ?? [])][round];
          const titleYear = d?.title.match(/\b(19[5-9]\d|20\d\d)\b/);
          if (mk && d && mk.covers.length < 3) mk.covers.push({ model: m.model, doc_type: d.doc_type, year: titleYear ? Number(titleYear[1]) : d.year_from });
        }
      }
      const makerList = [...makers.values()];

      const out: Record<string, unknown> = {
        totals: {
          makers: makerList.length,
          models: models.size,
          versions: makerList.reduce((n, m) => n + m.versions, 0),
          models_with_document: makerList.reduce((n, m) => n + m.models_with_document, 0),
          documents: makerList.reduce((n, m) => n + m.documents, 0),
        },
        makers: makerList,
      };
      if (wantMake) {
        out.models = [...models.entries()]
          .filter(([, m]) => m.make.toLowerCase() === wantMake)
          .map(([key, m]) => ({
            make: m.make,
            model: m.model,
            versions: m.versions,
            year_from: m.from,
            year_to: m.open ? null : m.to,
            periods: [...m.periods.values()].sort(
              (a, b) => (a.from_year ?? 0) * 12 + (a.from_month ?? 1) - ((b.from_year ?? 0) * 12 + (b.from_month ?? 1)),
            ),
            // Families the model's cars sit in (to add a document), and those whose documents are this model's.
            platform_ids: [...m.families],
            // Families whose main car is this model (a Corolla car can also sit in the Corolla Axio family).
            main_platform_ids: [...m.families].filter((f) => mainOf.get(f) === key),
            document_platform_ids: [...(mainFamilies.get(key) ?? [])],
            documents: [...(docsOf.get(key)?.values() ?? [])],
          }));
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
          let carQuery = supabase.from("vehicle_catalog").select("platform_id").not("platform_id", "is", null).limit(400);
          for (const w of words) carQuery = carQuery.or(`make.ilike.%${w}%,model.ilike.%${w}%`);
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

      // Plain names for the screen: "Toyota Roomy 2016–2020", never the platform code (owner rule).
      const names = await familyNames(supabase, ids);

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
          manual_status: manuals.length ? String(manuals[0].status ?? "") : "none",
          manuals: manuals.map((manual) => ({
            id: String(manual.id),
            market: String(manual.market ?? ""),
            title: String(manual.title ?? ""),
            status: String(manual.status ?? ""),
            page_from: Number(manual.page_from ?? 0),
            page_to: Number(manual.page_to ?? 0),
            page_count: Number(manual.page_count ?? 0),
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

      // Only engines the book's own cars have: the answer is a choice from the catalogue, never free text.
      const cars = await createManualJobDb(supabase).loadVersions(familiesOf(row), {
        make: row.make == null ? null : String(row.make),
        model: row.model == null ? null : String(row.model),
      });
      const known = new Map(cars.filter((v) => v.engineCode).map((v) => [String(v.engineCode).toUpperCase(), String(v.engineCode)]));
      const wanted = [...new Set((body.engine_codes as unknown[]).map((v) => String(v ?? "").trim().toUpperCase()).filter(Boolean))];
      const unknown = wanted.filter((code) => !known.has(code));
      if (unknown.length) return c.json({ error: `None of this book's cars has the engine ${unknown.join(", ")}.` }, 400);
      const codes = wanted.map((code) => known.get(code) as string);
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
      for (const row of (data ?? []) as Array<{ vehicle_catalog_id: string; status: string; manuals: unknown; fields: unknown }>) {
        items[String(row.vehicle_catalog_id)] = {
          status: row.status,
          manuals: row.manuals ?? [],
          fields: row.fields ?? [],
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

      // 1. The new catalogue version, from the book.
      // A vehicle created from a manual is verified from the start.
      const carRow: Record<string, unknown> = { ...proposal.preview, platform_id: proposal.platform_id, added_from_manual_id: id };
      // The car the book describes is sold in the book's market (market design §6, review 7.1).
      const bookMarket = toMarket(row.market);
      if (bookMarket) {
        carRow.market = bookMarket;
        carRow.market_source = "manual";
        carRow.market_evidence = `Added from ${String(row.title ?? "the manual")}`;
        carRow.market_set_by = catalogActorId(c);
        carRow.market_set_at = new Date().toISOString();
      }
      stampCatalogProvenance(carRow, { userId: catalogActorId(c), source: "manual", isCreate: true });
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
        .select("id, kind, key, value, applies_to, status, version_ids, verified_by, draft_note")
        .eq("manual_id", id)
        .in("status", ["draft", "active"]);
      if (specError) throw specError;
      let waiting = 0;
      let written = 0;
      const failures: string[] = [];
      for (const s of (specs ?? []) as Array<{ id: string; kind: string; key: string; value: unknown; applies_to: string | null; status: string; version_ids: string[] | null; verified_by: string | null; draft_note: string | null }>) {
        const tick = placeRow({ kind: s.kind, key: s.key, appliesTo: s.applies_to, value: s.value }, versions, placeBookOf(row));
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
        // Approved before: the owner already confirmed the reading, so it is written to the new car as well.
        const { error: back } = await supabase.from("maintenance_manual_spec_row").update({ status: "draft" }).eq("id", s.id).eq("status", "active");
        if (back) {
          failures.push(plain(back));
          continue;
        }
        const { error: approveError } = await supabase.rpc("maintenance_manual_spec_approve", {
          p_spec_id: s.id,
          p_version_ids: [carId],
          p_actor: s.verified_by ?? catalogActorId(c),
        });
        if (approveError) {
          await supabase.from("maintenance_manual_spec_row").update({ status: "active" }).eq("id", s.id);
          failures.push(plain(approveError));
          continue;
        }
        await supabase.from("maintenance_manual_spec_row").update({ version_ids: ids }).eq("id", s.id);
        written += 1;
      }
      return c.json({
        vehicle_id: carId,
        failures,
        message: `Added ${proposal.title} (built ${proposal.built}) to the catalogue. ${written} approved value${written === 1 ? " was" : "s were"} written to it${waiting ? ` and ${waiting} waiting value${waiting === 1 ? " is" : "s are"} ticked on it` : ""}.`,
      });
    } catch (err) {
      console.error("[maintenance-manuals] add-missing-vehicle failed", err);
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
        .select("page_no, status, attempts, error, rows_found, finished_at")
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
      const ownCars = await plainFamilyVersions(supabase, familiesOf(row), { make: row.make, model: row.model });
      const inRun = new Set(versionsInYears(
        await createManualJobDb(supabase).loadVersions(familiesOf(row), {
          make: row.make == null ? null : String(row.make),
          model: row.model == null ? null : String(row.model),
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
          return { ...withPrintedPage(spec, offset), now, matches };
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
      ] as const) {
        if (body[key] === undefined) continue;
        const parsed = intOrNull(body[key], label);
        if (!parsed.ok) return c.json({ error: parsed.error }, 400);
        patch[key] = parsed.value;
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

      const rows = ((written ?? []) as Array<Record<string, unknown>>).map((row) => ({
        vehicle_catalog_id: String(row.written_version_id ?? ""),
        target: String(row.target_table ?? ""),
        old_value: row.old_value == null ? null : String(row.old_value),
        new_value: row.new_value == null ? null : String(row.new_value),
        changed: row.changed === true,
      }));
      if (!rows.length) {
        return c.json({ error: "Nothing was written: tick the versions this value applies to." }, 400);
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
        spec: refreshed ?? null,
        message: `Written to ${rows.length} version${rows.length === 1 ? "" : "s"}; ${changed} value${changed === 1 ? " was" : "s were"} different from what Roam held.`,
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
      const ready = all.filter(
        (row) =>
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
      for (const row of ready) {
        const { error } = await supabase.rpc("maintenance_manual_spec_approve", {
          p_spec_id: String(row.id),
          p_version_ids: row.version_ids as string[],
          p_actor: actor,
        });
        if (error) failures.push(plain(error));
        else approved += 1;
      }

      await finishIfDone(supabase, id, catalogActorId(c)).catch(() => false);
      const messages = [`${approved} value${approved === 1 ? "" : "s"} written.`];
      if (skipped) messages.push(`${skipped} left for a person.`);
      if (failures.length) messages.push(`${failures.length} could not be written: ${failures[0]}`);

      return c.json({
        approved,
        skipped_unsure: skipped,
        failures: failures.slice(0, 5),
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
}