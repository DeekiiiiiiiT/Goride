/**
 * Owner's manuals (maintenance rebuild step 6) and the car lookup the schedule drawer uses (step 4).
 * Server: supabase/functions/_fleet-server/maintenance_manual_routes.ts and maintenance_master_routes.ts.
 */
import { API_ENDPOINTS } from "../../../../services/apiConfig";
import { publicAnonKey } from "../../../../utils/supabase/info";
import { supabase } from "../../../../utils/supabase/client";
import type { ModelCard } from "../maintenanceMasterApi";
import type { BookFacts } from "./bookFacts";
import { openPdfBytes } from "./pdfTools";
import { isLockedPdf, makeLightCopy } from "./lightCopy";

const OPS = API_ENDPOINTS.fleetOps;

/**
 * 74-10: the signed-in token now, not the one a screen was handed when it opened. "Check every model"
 * runs for over an hour; the token it started with expired mid-run (2 Dec 07:02 UTC: every page after
 * that came back 401). Supabase refreshes the session itself; each call reads it.
 */
export async function liveToken(given: string): Promise<string> {
  const now = (await supabase.auth.getSession().catch(() => null))?.data.session?.access_token;
  return now || given;
}

function headers(token: string, json = true): HeadersInit {
  const h: Record<string, string> = { Authorization: `Bearer ${token}`, apikey: publicAnonKey };
  if (json) h["Content-Type"] = "application/json";
  return h;
}

async function readError(res: Response): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
  return body.error || body.message || "That didn't work. Please try again.";
}

/** A server refusal that keeps the server's own `code` ("READER_OFF", "STORAGE_OFF") beside its plain message. */
export class ApiError extends Error {
  code: string | null;
  status: number;
  constructor(message: string, code: string | null, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

async function call<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${OPS}${path}`, {
    ...init,
    headers: headers(await liveToken(token), init.body != null),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string; code?: string };
    throw new ApiError(body.error || body.message || "That didn't work. Please try again.", body.code ?? null, res.status);
  }
  return (await res.json()) as T;
}

/** The seven markets (docs/catalogue-market-design.md §1). "OTHER" is retired: it meant "don't know". */
export type Market = "JP" | "EU" | "US" | "GCC" | "AU" | "GEN" | "JM";

export const MARKETS: { value: Market; label: string; flag: string }[] = [
  { value: "JP", label: "Japan", flag: "🇯🇵" },
  { value: "EU", label: "Europe", flag: "🇪🇺" },
  { value: "US", label: "United States", flag: "🇺🇸" },
  { value: "GCC", label: "Gulf (GCC)", flag: "🇦🇪" },
  { value: "AU", label: "Australia", flag: "🇦🇺" },
  { value: "GEN", label: "General export", flag: "🌐" },
  { value: "JM", label: "Jamaica", flag: "🇯🇲" },
];

export function marketLabel(m: string | null | undefined): { label: string; flag: string } {
  const code = String(m ?? "").toUpperCase();
  const hit = MARKETS.find((x) => x.value === code);
  if (hit) return { label: hit.label, flag: hit.flag };
  return code === "OTHER" ? { label: "Market not set", flag: "🏳️" } : { label: "—", flag: "" };
}

export type ManualStatus = "reading" | "waiting_check" | "checked" | "rejected" | "stopped";

export type ManualSummary = {
  id: string;
  /** The book's own car (BU-ENG-25; newer server). A twin family names its first car, so the library files by these. */
  make?: string | null;
  model?: string | null;
  market: string;
  title: string;
  status: ManualStatus | string;
  page_from: number;
  page_to: number;
  page_count: number;
  /** Printed page = PDF page minus this (newer server). */
  page_offset?: number;
  progress_page: number | null;
  created_at: string | null;
  /** Library fields (newer server). */
  doc_type?: DocType | string | null;
  file_sha256?: string | null;
  pages_count?: number | null;
  year_from?: number | null;
  year_to?: number | null;
  month_from?: number | null;
  month_to?: number | null;
  printed_date?: string | null;
  uploaded_at?: string | null;
  checked_at?: string | null;
  /** The engines the owner said the book is for (null = not answered, [] = every engine). */
  engine_codes?: string[] | null;
  /** The badges a twin book prints that the catalogue has (BU-ENG-32). Null = a one-badge book. */
  models?: string[] | null;
  /**
   * The bodies the book's own tables print, proven by the catalogue cars it covers (BU-ENG-39/40): the Lite Ace /
   * Town Ace book prints `バン` and `トラック`, so one book covers both. Null/empty = not proven, and the library shows
   * it under every body of its badges.
   */
  body_types?: string[] | null;
  /** BU-ENG-66 (newer server): how many page jobs this book has. */
  page_jobs?: number | null;
  /** BU-ENG-66: still "reading" five minutes after it was saved with no page job = the upload never finished. */
  stuck?: boolean;
  /**
   * R9-4 (newer server): what the book-health view found wrong with this book, from ONE query over the whole page of
   * books. 0 / absent = no known problem (an older server never sends it).
   */
  problem_count?: number | null;
  has_problems?: boolean | null;
};

/** One catalogue car of a family, for the library's vehicle sections (BU-ENG-40). */
export type FamilyCar = {
  make: string;
  model: string;
  body_type: string | null;
  from_year?: number | null;
  from_month?: number | null;
  to_year?: number | null;
  to_month?: number | null;
};

export type ModelFamilyRow = {
  platform_id: string;
  code: string;
  maker: string | null;
  label: string | null;
  name: string | null;
  also_sold_as: string[];
  catalogue_cars: number;
  manual_status: string;
  manuals: ManualSummary[];
  /** Library fields (newer server): the main car word for word, its drivetrain, its build periods. */
  make?: string | null;
  model?: string | null;
  drivetrain?: string | null;
  periods?: BuildPeriod[];
  /** Every catalogue car in the family, so the library can split it into vehicle sections (BU-ENG-40). */
  cars?: FamilyCar[];
};

export type BuildPeriod = { from_year: number | null; from_month: number | null; to_year: number | null; to_month: number | null };

export type ModelListResponse = { items: ModelFamilyRow[]; page: number; page_size: number; total: number };

/** The whole library: every maker in the catalogue (and, with make, that maker's models). */
export type LibraryMaker = {
  make: string;
  models: number;
  versions: number;
  models_with_document: number;
  documents: number;
  covers: Array<{ model: string; doc_type: string | null; year: number | null }>;
};
export type LibraryDocument = {
  key: string;
  ids: string[];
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
  uploaded_at: string | null;
  /** BU-ENG-66 (newer server): 0 page jobs after five minutes = the upload never finished. */
  page_jobs?: number;
  stuck?: boolean;
  /** R9-4 (newer server): the book's problems, already counted by the server (one query for the whole library). */
  problem_count?: number | null;
  has_problems?: boolean | null;
};
export type LibraryModel = {
  make: string;
  model: string;
  /** The body type of this vehicle section ("Van", "Truck", "Minivan"), null = body not recorded (BU-ENG-40). */
  body?: string | null;
  versions: number;
  year_from: number | null;
  year_to: number | null;
  /** The model's build periods with months, oldest first (newer server). */
  periods?: BuildPeriod[];
  /** Families the model's cars sit in (a document is added to one of these). Empty: not linked to a family yet. */
  platform_ids: string[];
  /** Families whose main car is this model (preferred for adding a document and for its page). */
  main_platform_ids?: string[];
  /** Families whose documents belong to this model. */
  document_platform_ids: string[];
  documents: LibraryDocument[];
};
/** A car the car-match worker could not match to its books after 5 tries (newer server, BU-ENG-16). */
export type LibraryStalledCar = {
  car_id: string;
  label: string;
  attempts: number;
  last_error: string | null;
  queued_at: string;
};
export type LibraryResponse = {
  totals: { makers: number; models: number; versions: number; models_with_document: number; documents: number };
  makers: LibraryMaker[];
  models?: LibraryModel[];
  /** Cars whose books could not be matched to them, so the owner sees it here, not only in the worker's log. */
  stalled_cars?: LibraryStalledCar[];
  /** 74-25 (with ?make=): every 型式 a book of the make has saved, wagon W dropped — the cars removal always keeps. */
  saved_codes?: string[];
};

export function getLibrary(token: string, make?: string): Promise<LibraryResponse> {
  return call(token, `/maintenance-manuals/library${make ? `?make=${encodeURIComponent(make)}` : ""}`);
}

export function listModelFamilies(
  token: string,
  opts: { q?: string; hasManual?: "true" | "false" | ""; page?: number; platformId?: string } = {},
): Promise<ModelListResponse> {
  const sp = new URLSearchParams();
  if (opts.q) sp.set("q", opts.q);
  if (opts.hasManual) sp.set("has_manual", opts.hasManual);
  if (opts.page) sp.set("page", String(opts.page));
  if (opts.platformId) sp.set("platform_id", opts.platformId);
  return call(token, `/maintenance-manuals?${sp}`);
}

/**
 * 7 Dec: every page of the model-family list, not only the first 25. The library's counts ("models with a document",
 * "waiting for you", "Checked") were built from page 1 alone, so they showed 6 models / 17 waiting while the live
 * library had 60 models / 274 waiting books. Pages after the first are asked 3 at a time.
 */
export async function listAllModelFamilies(
  token: string,
  opts: { hasManual: "true" | "false" },
): Promise<ModelListResponse> {
  const first = await listModelFamilies(token, { hasManual: opts.hasManual });
  const size = Math.max(1, first.page_size || first.items.length || 1);
  const pages = Math.ceil(first.total / size);
  const items = [...first.items];
  for (let p = 2; p <= pages; p += 3) {
    const batch = await Promise.all(
      [p, p + 1, p + 2].filter((n) => n <= pages).map((n) => listModelFamilies(token, { hasManual: opts.hasManual, page: n })),
    );
    for (const b of batch) items.push(...b.items);
  }
  return { ...first, items, page: 1, page_size: items.length };
}

export type ManualRow = {
  id: string;
  manual_id: string;
  evidence_page: number | null;
  printed_page?: number | null;
  component_id: string | null;
  part_name: string | null;
  task_name: string | null;
  interval_km: number | null;
  interval_months: number | null;
  severe_interval_km: number | null;
  severe_interval_months: number | null;
  severe_same_as_normal: boolean;
  first_interval_km: number | null;
  first_interval_months: number | null;
  /** The later end when the page prints a range. */
  interval_km_max?: number | null;
  interval_months_max?: number | null;
  severe_interval_km_max?: number | null;
  severe_interval_months_max?: number | null;
  interval_is_guide?: boolean;
  status: string;
  confidence: string | null;
  draft_note: string | null;
  needs_checking: boolean;
};

export type ManualPage = {
  /** PDF page (used for links and actions). */
  pdf_page: number;
  /** The number printed in the book (what people see). */
  printed_page: number | null;
  status: "queued" | "reading" | "done" | "failed" | "skipped" | string;
  attempts: number;
  error: string | null;
  rows_found: number | null;
  /**
   * L1 (CR-03): values the reader found on this page but threw away because Roam has no home for them. null = the
   * page was read before this was counted ("not counted"), never 0.
   */
  rows_dropped: number | null;
  /**
   * Step 6 item 4: TRUE when this empty page's own text prints a figure word (capacity, L, kPa, W, SAE, a bulb code…),
   * so finding nothing on it may be a miss. null = not measured yet; false = the text prints none (not a miss).
   */
  figure_words?: boolean | null;
  /** Step 6 item 4: when the other reader read this empty page once more (one attempt per page). */
  empty_reread_at?: string | null;
  empty_reread_reader?: string | null;
};

/**
 * What a book is. `navigation` is the car maker's navigation / multimedia book (ナビゲーション取扱書): it holds no
 * maintenance values at all, so it is never read and never put on a car (BU-ENG-23). `not_a_manual` is a file that is
 * not a car maker's manual at all — a scan with no readable text, a sales brochure, an accessories or parts catalogue,
 * a warranty booklet, or a document that is not about a car (owner, 4 Dec): it is never read, saved or put on a car.
 */
export type DocType = "schedule" | "owners_manual" | "navigation" | "not_a_manual";

/** The kind of book in the owner's words, everywhere it is shown: "Owner's manual", "Maintenance note", "Navigation manual", "Not a car manual". */
export function docKindLabel(docType: string | null | undefined): string {
  if (docType === "owners_manual") return "Owner's manual";
  if (docType === "schedule") return "Maintenance note";
  if (docType === "navigation") return "Navigation manual";
  if (docType === "not_a_manual") return "Not a car manual";
  return "";
}

/**
 * A stored/returned type read as one of the three real document kinds. Anything else is read as a maintenance note,
 * as the screens always did; a navigation book and a file that is not a car manual keep their own type (BU-ENG-23 and
 * the owner's 4 Dec rule).
 */
export function docTypeOf(value: string | null | undefined): DocType {
  return value === "owners_manual" || value === "navigation" || value === "not_a_manual" ? value : "schedule";
}

/** A car's fluid, tyre, battery, bulb or fuel value read from an owner's manual (build step 6b). */
export type SpecRow = {
  id: string;
  manual_id: string;
  kind: "fluid" | "tyre" | "battery" | "bulb" | "fuel" | string;
  key: string;
  value: Record<string, unknown> | null;
  applies_to: string | null;
  version_ids: string[];
  status: string;
  confidence: string | null;
  draft_note: string | null;
  /** Why the value was set aside (status "rejected", or a draft the rule set aside): kept in the book as evidence. */
  reject_reason?: string | null;
  set_aside_kind?: SetAsideKind | null;
  /** Step 5c item 3: the cars a newer edition decides for. Evidence only, never written to a car. */
  newer_edition_car_ids?: string[] | null;
  /** Step 3: true when Roam's decide step approved this value by itself. */
  approved_by_rule?: boolean | null;
  /** Which test passed, in the owner's words: "second book <title>", "catalogue already holds it", "range + second read". */
  approval_reason?: string | null;
  /** The decide run that approved it (the undo button names this run). */
  approval_run_id?: string | null;
  /** G7: the other reader's answer for this value, once it has read the page. */
  second_read?: { reader?: string | null; value?: string | null; unit?: string | null; agrees?: boolean; at?: string | null } | null;
  /** Step D (D-3): the third read's answer, kept beside the second so the screen can show all three. */
  third_read?: { reader?: string | null; value?: string | null; unit?: string | null; agrees?: boolean; at?: string | null } | null;
  /** Step 4e: the maker prints a figure outside Roam's normal range (information only, never a wait). */
  outside_range?: boolean | null;
  /** Plan T (7 Dec): the words the page prints for this value, in the book's own language, and their English. */
  printed_text?: string | null;
  printed_text_en?: string | null;
  /** Plan T: how many times the one-off pass asked the page for these words (2 = it gave up). */
  printed_tries?: number | null;
  evidence_page: number | null;
  printed_page: number | null;
  /** What the catalogue holds today, per version. */
  now: Array<{ vehicle_catalog_id: string; value: string }>;
  matches: boolean;
};

export type ManualDetail = {
  manual: Record<string, unknown> & {
    id: string;
    platform_id: string;
    /** The other model families this one book covers. */
    extra_platform_ids?: string[];
    market: string;
    title: string;
    status: string;
    page_count: number;
    page_from: number;
    page_to: number;
    progress_page: number | null;
    uploaded_at: string | null;
    checked_at: string | null;
    stop_reason?: string | null;
    reject_reason?: string | null;
    doc_type?: DocType | string | null;
    pages?: number[] | null;
    printed_pages?: number[];
    page_offset?: number | null;
    year_from?: number | null;
    year_to?: number | null;
    printed_date?: string | null;
    /** Only a booklet that names two cars: how its versions were chosen. */
    car_scope?: { note?: string; confirmed?: string[] } | null;
    /** Whether this owner's manual says its cars have an oil monitor, and the printed page that proves it. */
    oil_monitor?: "every_car" | "some_cars" | "none" | null;
    oil_monitor_printed_page?: number | null;
    /** The engines the owner said the book is for. Null = not answered yet; [] = the whole line. */
    engine_codes?: string[] | null;
    engine_note?: string | null;
    /**
     * R8-05b: the engine size each of the book's specifications pages is for (`{ pdf page → cc }`). Null = no such
     * pages (every Toyota book). The check screen reads it so a 13G page's figure shows on the 1.3 car only.
     */
    page_engine_cc?: Record<string, number> | null;
  };
  /** Per waiting value: the cars a newer edition already gives this figure for (not offered on this book). */
  superseded?: Record<string, { title: string; cars: string[] }>;
  /** Every version of the book's make and model (one scope); the shared placement rule ticks them. */
  versions?: Array<{ id: string; label: string; drivetrain?: string | null; engine_code?: string | null; engine_type?: string | null; engine_displacement_cc?: number | null; transmission?: string | null; fuel_type?: string | null; fuel_category?: string | null; market?: string | null; powertrain?: string | null; chassis_code?: string | null; platform_id?: string | null; added_from?: { id: string; title: string; market: string | null } | null }>;
  /** The other families of the same car (the Roomy 4WD M910 for the 2WD M900), and whether they have this document. */
  sibling_families?: Array<{ platform_id: string; name: string; drivetrain: string | null; has_document: boolean }>;
  /** Vehicles the book describes that the catalogue is missing (the manual is the law), ready to add. */
  missing_vehicles?: MissingVehicleProposal[];
  specs?: SpecRow[];
  platform: { id: string; code: string; maker: string | null; label: string | null } | null;
  progress: {
    page_from: number;
    page_to: number;
    pages_total: number;
    pages_done: number;
    pages_failed: number;
    pages_pending: number;
    pages_skipped: number;
    page: number | null;
  };
  pages: ManualPage[];
  rows: ManualRow[];
};

export function getManual(token: string, id: string): Promise<ManualDetail> {
  return call(token, `/maintenance-manuals/${id}`);
}

/**
 * The book's own row only (stored pages, 型式, make, model) — what "Check every model" reads. A server without
 * `?only=manual` answers with the full detail, which has the same `manual`, so this works before and after its deploy.
 */
export function getManualRow(token: string, id: string): Promise<ManualDetail> {
  return call(token, `/maintenance-manuals/${id}?only=manual`);
}

export async function getManualPageUrl(token: string, id: string, page: number): Promise<string> {
  const body = await call<{ url: string }>(token, `/maintenance-manuals/${id}/pages/${page}`);
  return body.url;
}

/** Plan T (7 Dec): the page in English. Read once on the server and kept, so the same page is never paid twice. */
export function translateManualPage(token: string, id: string, page: number): Promise<{ page: number; text_en: string; cached: boolean }> {
  return call(token, `/maintenance-manuals/${id}/pages/${page}/translate`, { method: "POST", body: "{}" });
}

/**
 * BU-ENG-74: one stored page as PDF bytes, straight from fleet-ops. The signed page link redirects through file-link,
 * which the page's pdf.js may not read (no CORS header on the redirect); this answer it may.
 */
export async function getManualPagePdf(token: string, id: string, page: number): Promise<ArrayBuffer> {
  const res = await fetch(`${OPS}/maintenance-manuals/${id}/pages/${page}/pdf`, { headers: headers(await liveToken(token), false) });
  if (!res.ok) throw new ApiError(await readError(res), null, res.status);
  return await res.arrayBuffer();
}

/**
 * A booklet that names two cars ("Tank/Roomy"): every catalogue version of those cars, judged by the booklet's date.
 * Mirrors `maintenance_manual_car_choice.ts` on the server, which decides; the window only shows it.
 */
export type CarChoice = {
  id: string;
  platform_id: string | null;
  make: string;
  model: string;
  chassis_code: string | null;
  engine_code: string | null;
  engine_type: string | null;
  engine_displacement_l: number | null;
  drivetrain: string | null;
  trim: string | null;
  market: string | null;
  year_from: number | null;
  month_from: number | null;
  year_to: number | null;
  month_to: number | null;
  state: "on_sale" | "not_sure" | "ended_before" | "started_between" | "started_after" | "not_named" | "not_ready" | "has_newer";
  can_tick: boolean;
  ticked: boolean;
  /** Why it is not ticked. Blank when there is nothing to add. */
  reason: string;
};
export type CarChoices = {
  /**
   * `owners_manuals`: the booklet names no car, and the list is the cars whose owner's manual is on file.
   * `picked`: the owner chose the model by hand, and the list is its versions.
   */
  basis: "print_date" | "first_edition" | "owner" | "owners_manuals" | "picked";
  date: string | null;
  names: Array<{ printed: string; model: string | null }>;
  cars: CarChoice[];
  /** Ticked by the maker's own list of cars for this note. Older servers send none. */
  listed?: boolean;
  /** What the server judged the versions by. Sent back untouched, so the upload judges the same thing. */
  asked?: Record<string, unknown>;
};

export type UploadStart = {
  platform_id: string;
  /** The other model families the same book covers (one book, one check). */
  extra_platform_ids?: string[];
  /** The vehicle the book is for (from its cover): only those cars are filled, never a badge twin. */
  make?: string | null;
  model?: string | null;
  market: Market;
  title: string;
  /** The SHA-256 of the file the OWNER chose. It stays this even when a light copy is what is stored (R8-04). */
  file_sha256: string;
  /**
   * R8-04: the SHA-256 of the file actually stored, when it is not the owner's own file — the light copy made from a
   * locked book. `uploadManual` sets it; absent means the stored file is the original (`null` in the database).
   */
  stored_sha256?: string;
  page_count: number;
  page_from: number;
  page_to: number;
  file_bytes: number;
  doc_type?: DocType;
  /** PDF page numbers to read (several ranges allowed). */
  pages?: number[];
  page_offset?: number;
  year_from?: number | null;
  year_to?: number | null;
  /** Build months on each end of the years (Nov 2018 – Aug 2020). */
  month_from?: number | null;
  month_to?: number | null;
  printed_date?: string | null;
  // The engines the owner says the book is for; [] = every engine; absent = not answered.
  engine_codes?: string[];
  /** BU-ENG-41: the powertrain the book proves from its own words (ice / mhev / hev / phev / erev / bev / fcev). */
  powertrain?: string | null;
  /** BU-ENG-41: the 型式 codes the book's own table prints. */
  model_codes?: string[];
  /**
   * R8-05b: the engine size each of the book's specifications pages is for, `{ pdf page → cc }`, from the identify
   * answer. Saved on the book by upload-url; a book without such pages sends none.
   */
  page_engine_cc?: Record<string, number>;
  /** The catalogue cars this book added, so the upload can stamp them as "added from a manual" (BU-ENG-36). */
  added_car_ids?: string[];
  /** A two-name booklet: the exact catalogue versions the owner confirmed. The server works out the dates from them. */
  confirmed_car_ids?: string[];
  /** The country the book is written for, as the reader read it. */
  country?: string | null;
  /**
   * R9-2: what the book says, read once in the browser from every page (`readBookFacts`). The server writes the columns
   * placement reads — `engine_codes`, `model_codes`, `powertrain`, `page_engine_cc`, the years — from these facts, and
   * saves the record in `maintenance_manual.identified`. Absent from an older client: the columns are written as before.
   */
  book_facts?: BookFacts | null;
  /** R9-2: the identify answer the owner checked, saved beside the facts in `identified`. */
  identify_answer?: IdentifyResult | null;
};

export type IdentifyField = { sure: boolean; reason: string };

export type IdentifyResult = {
  make: string | null;
  model: string | null;
  title: string | null;
  /**
   * The kind the reader answered. Null when it could not tell: the row then asks the owner (Needs you) instead of
   * guessing a kind — an unknown type is never read as a maintenance note (owner, 4 Dec).
   */
  doc_type: DocType | null;
  market: Market | string | null;
  printed_date: string | null;
  page_offset: number;
  page_count: number;
  pages: Array<{ pdf_page: number; printed_page: number | null; reason: string }>;
  model_codes?: string[];
  /** The engine codes the book prints, in words, and the model's own engines to choose from (review 2.2). */
  engine_codes?: string[];
  engine?: string | null;
  /**
   * BU-ENG-41: the powertrain the book's own words prove — its contents chapter (プラグインハイブリッドシステム, FC
   * システム, ハイブリッドシステム), its fuel table (無鉛ガソリン / 軽油 / 圧縮水素ガス / CNG / LPG / エタノール) and
   * whether it prints an engine column and a 電動機型式 one. The browser works it out from every page's text it already
   * holds (`bookPowertrainOf`, identifyFile.ts); the server never sends it.
   */
  book_powertrain?: {
    kind: "ice" | "mhev" | "hev" | "phev" | "erev" | "bev" | "fcev";
    fuel_type: string;
    fuel_category: string;
    engine_type: string;
    evidence: string;
    pdf_page: number;
  } | null;
  /**
   * The book's own words say it is written for petrol and hybrid cars alike, and it prints no specifications page
   * (型式) and no engine code: it covers every engine it names, so the engine is answered, never asked (BU-ENG-05).
   * The browser works that out from the book's pages it already holds (`coversEveryEngine`, identifyFile.ts); the
   * identify route sets the same flag for the other case — it prints a size for every engine of the cars it matched
   * (R8-05b), which is also no question.
   */
  engine_covers_every?: boolean;
  /**
   * R8-05b: the book prints a size for every engine of the cars it matched (the 3-GK Fit book: 1,317 for GK3, 1,496 for
   * GK5), so no engine is asked for. Sent by the identify route, which reads the matched cars' own sizes.
   */
  engine_cc?: number[];
  /**
   * R8-05a: the petrol / hybrid answer the browser's own words prove (`bookPowertrainClue`: ice / hev / phev / mhev /
   * erev), echoed by identify. The add-car form uses it for the fuel of a car added from the book, and only when the
   * book prints exactly one 排気量.
   */
  powertrain_clue?: "ice" | "hev" | "phev" | "mhev" | "erev" | null;
  /**
   * R8-05b: the engine size each of the book's specifications pages is for, `{ pdf page → cc }`, read from the page's own
   * `仕様：<grade>` header. Null/absent = the book has no such page (every Toyota book). Kept through the upload and
   * saved on the book, so a page's figures go on that engine's car only.
   */
  page_engine_cc?: Record<string, number> | null;
  /** `models`: the model codes ("MAXH10") of the cars with that engine. Older servers send none. */
  engines?: Array<{ code: string; type: string | null; cars: number; litres?: number | null; fuel?: string | null; models?: string[] }>;
  /** The model year the manual prints, and the country it was written for ("Japan"). Older servers send neither. */
  model_year?: number | null;
  country?: string | null;
  /** Why no family matched: not in the catalogue, or several generations and nothing says which. */
  match_problem?: "not_in_catalogue" | "several_generations" | null;
  /** Only for a booklet that names two cars, or none: the versions it may be for. */
  car_choices?: CarChoices | null;
  /** Every catalogue family the document fits (Roomy 2WD and 4WD both). Empty: the car is not in the catalogue. */
  families: Array<{
    platform_id: string;
    name: string;
    label: string | null;
    make: string;
    model: string;
    years: Array<{ from: number | null; to: number | null }>;
  }>;
  /**
   * When nothing settled (BU-ENG-06): the families nearest the book's own name and codes, for the owner to pick
   * one in the row. Empty when a family matched. Older servers send none.
   */
  close_families?: Array<{
    platform_id: string;
    name: string;
    label: string | null;
    make: string;
    model: string;
    years: Array<{ from: number | null; to: number | null }>;
  }>;
  year_from: number | null;
  year_to: number | null;
  /** The build months the document speaks for, from its first edition and the catalogue. Older servers: absent. */
  month_from?: number | null;
  month_to?: number | null;
  first_edition_date?: string | null;
  years_from_printed_date: boolean;
  fields: Record<string, IdentifyField>;
  unsure: Array<{ field: string; reason: string }>;
  message: string;
};

/** One car the book can fill, as the scope preview answers it (R9-3). */
export type ScopePreviewCar = {
  id: string;
  /** The car's short 型式 code ("GK3"), or the trim / engine code the catalogue has instead. */
  code: string;
  cc: number | null;
  /** The specifications pages whose own size is this car's. */
  pages: number[];
  grades: string[];
};

/** One page group of the preview: a specifications page's own engine size and the cars that size fills. */
export type ScopePreviewGroup = { title: string; pages: number[]; grades: string[]; cars: string[] };

/**
 * R9-3: "Cars this book can fill", answered by `POST /maintenance-manuals/scope-preview` before the book is sent. It is
 * the upload done on a row that is never written: the same cars `planDraftTicks` can tick, every blocker in plain words,
 * and the two answers the upload must obey — the families (a) dropped and the engine (b) Roam can prove.
 */
export type ScopePreviewAnswer = {
  /** "Cars this book can fill: GK3 (13G pages) · GK5 (15X / RS pages)" — or "…: none". */
  line: string;
  cars: ScopePreviewCar[];
  groups: ScopePreviewGroup[];
  /** Information only: a family left out, an engine Roam will answer with. */
  notes: string[];
  /** Why the cars outside the list are not filled, in plain words (information only). */
  blockers: string[];
  /** The main family, and the extras the upload must send (the families (a) dropped are not in it). */
  platform_id: string;
  extra_platform_ids: string[];
  dropped_families: Array<{ platform_id: string; name: string; reason: string }>;
  /** (b) The engine the upload must send, or the client's own answer as it stands. Null = unanswered. */
  engine_codes: string[] | null;
  /** (b) "Roam will use L15Z (the only 1,498 cc car)." Null when the book itself answered the engine. */
  engine_note: string | null;
  /** (c) The plain Needs-you line when a car of the book's own families is not filled in. */
  needs_you: string | null;
  /** "No car can be filled: …" — set only when the list has no car at all. */
  no_cars_reason: string | null;
  /** A two-name booklet: the versions checked, and the build dates they give. Exactly what the upload saves. */
  confirmed?: {
    car_ids: string[];
    basis: CarChoices["basis"];
    note: string;
    year_from: number | null;
    month_from: number | null;
    year_to: number | null;
    month_to: number | null;
  };
};

/**
 * R9-3: the cars this book can fill. Sends the same start body the upload sends, so the preview judges exactly the row
 * the upload would write. Nothing is stored: a failure leaves the row as it is (the caller ignores it).
 */
export function scopePreview(token: string, start: UploadStart): Promise<ScopePreviewAnswer> {
  return call<ScopePreviewAnswer>(token, "/maintenance-manuals/scope-preview", {
    method: "POST",
    body: JSON.stringify(start),
  });
}

/** Every version of one model, for a book the owner matches by hand. */
export async function modelVersions(token: string, picked: { make: string; model: string }): Promise<CarChoices> {
  const answer = await call<{ car_choices: CarChoices }>(token, "/maintenance-manuals/model-versions", {
    method: "POST",
    body: JSON.stringify(picked),
  });
  return answer.car_choices;
}

export function identifyDocument(
  token: string,
  body: {
    file_name: string;
    page_count: number;
    pages_text: Array<{ pdf_page: number; text: string }>;
    page_heads?: Array<{ pdf_page: number; text: string }>;
    page_images?: string[];
    page_images_pages?: number[];
    page_images_type?: string;
    /**
     * R8-02: the date the PDF file itself was made, as "YYYY-MM", from its own CreationDate metadata. A Honda book
     * prints no model code and no date; this is the only date it gives, and the matcher uses it only to pick which
     * generation of the car the book is for. Null when the file carries no date.
     */
    file_made?: string | null;
    /** R8-02: every distinct 排気量 figure the book's specification pages print, in cc (1,317 → 1317). */
    engine_cc?: number[];
    /** R8-02: the powertrain the book's own words prove (ice / hev / phev / mhev / …), or null when it proves none. */
    powertrain?: string | null;
    /**
     * R8-05b: the engine size each of the book's specifications pages is for, `{ pdf page → cc }`, from the 仕様：<grade>
     * header its page prints. The identify answer echoes it back, so the upload can save it on the book.
     */
    page_engine_cc?: Record<string, number>;
    /**
     * R9-2: the book's own facts, read once in the browser from every page. The server matches the catalogue from
     * these instead of a second copy of the same numbers, and the upload saves them in `maintenance_manual.identified`.
     */
    book_facts?: BookFacts;
  },
): Promise<IdentifyResult> {
  return call<IdentifyResult>(token, "/maintenance-manuals/identify", { method: "POST", body: JSON.stringify(body) })
    .then(withFamilies);
}

type Family = IdentifyResult["families"][number];
type OldIdentifyShape = {
  families?: Family[];
  family?: Omit<Family, "label"> & { label?: string | null } | null;
  close_families?: Family[];
};

/**
 * The years one family's copy of the document covers, worked out (never asked): the catalogue range that holds
 * the document's printed year; with no printed year, or none that fits, the family's whole span.
 */
export function familyYears(
  family: { years: Array<{ from: number | null; to: number | null }> },
  res: Pick<IdentifyResult, "printed_date" | "year_from">,
): { from: number | null; to: number | null } {
  const ranges = family.years.filter((y) => y && y.from != null);
  if (!ranges.length) return { from: res.year_from ?? null, to: null };
  const printed = res.printed_date && /^\d{4}/.test(res.printed_date) ? Number(res.printed_date.slice(0, 4)) : null;
  const year = printed ?? res.year_from ?? null;
  const covering = year != null ? ranges.filter((y) => year >= (y.from as number) && year <= (y.to ?? 9999)) : [];
  const use = covering.length ? covering : ranges;
  const from = Math.min(...use.map((y) => y.from as number));
  const to = use.some((y) => y.to == null) ? null : Math.max(...use.map((y) => y.to as number));
  return { from, to };
}

/** The model year the manual is for: the one it prints, else the year of its printed date. */
export function manualYear(res: Pick<IdentifyResult, "model_year" | "printed_date">): number | null {
  if (res.model_year) return res.model_year;
  const m = String(res.printed_date ?? "").match(/^(\d{4})/);
  return m ? Number(m[1]) : null;
}

/** The country the manual was written for, in plain words. */
export function manualCountry(res: Pick<IdentifyResult, "country" | "market">): string {
  if (res.country) return res.country;
  const m = String(res.market ?? "").toUpperCase();
  return m === "JP" ? "Japan" : m === "JM" ? "Jamaica" : m === "GEN" ? "Export (other countries)" : "";
}

/** "Toyota Roomy 2019 owner's manual": the manual's make, model, year and kind. */
export function manualName(res: Pick<IdentifyResult, "make" | "model" | "model_year" | "printed_date" | "doc_type" | "title">): string {
  const car = [res.make, res.model].filter(Boolean).join(" ");
  if (!car) return res.title || "Car document";
  const year = manualYear(res);
  const kind = res.doc_type === "schedule" ? "service schedule" : docKindLabel(res.doc_type).toLowerCase();
  return [car, year, kind].filter(Boolean).join(" ");
}

/** Only the drivetrain and code from a catalogue label ("Roomy / Tank / Thor / Justy · 2WD (M900)" → "2WD (M900)"). */
export function drivetrainOf(label: string | null | undefined): string {
  return String(label ?? "")
    .split("·")
    .map((part) => part.trim())
    .filter((part) => part && !part.includes("/"))
    .join(" · ");
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * The build start a book's own edition line proves (BU-ENG-29), used where no catalogue run exists for the car: its
 * first edition — a `2022年1月13日 初版` line, or the newer Toyota back cover's `Printed in Japan 01-2605` printing code
 * that the reader answers as 2026-05 — as a year, and the month when the book prints one. Null when the book prints
 * no edition date at all: nothing is guessed and nothing defaults to this year.
 */
export function firstEditionRun(date: string | null | undefined): { year: number; month: number | null } | null {
  const match = String(date ?? "").trim().match(/^(\d{4})(?:-(\d{1,2}))?/);
  if (!match) return null;
  const year = Number(match[1]);
  if (!year) return null;
  const month = match[2] ? Number(match[2]) : null;
  return { year, month: month != null && month >= 1 && month <= 12 ? month : null };
}

/** "November 2018 – August 2020", "September 2020 – now", "2018 – 2020". Blank with no start year. */
export function builtRunLabel(run: { year_from: number | null; month_from?: number | null; year_to: number | null; month_to?: number | null }): string {
  const side = (y: number, m: number | null | undefined) => (m != null && m >= 1 && m <= 12 ? `${MONTHS[m - 1]} ${y}` : String(y));
  if (!run.year_from) return "";
  const start = side(run.year_from, run.month_from);
  const end = run.year_to ? side(run.year_to, run.month_to) : "now";
  return start === end ? start : `${start} – ${end}`;
}

export function yearsLabel(y: { from: number | null; to: number | null }): string {
  if (!y.from) return "";
  return y.to ? (y.to === y.from ? `${y.from}` : `${y.from}–${y.to}`) : `${y.from} onward`;
}

/** An older server sends one `family` plus `close_families` instead of `families`. Read both shapes. */
export function withFamilies(res: IdentifyResult): IdentifyResult {
  const raw = res as IdentifyResult & OldIdentifyShape;
  if (Array.isArray(raw.families)) {
    // New shape: `close_families` stays beside `families` (the row's picks when the car did not settle).
    return { ...res, close_families: Array.isArray(res.close_families) ? res.close_families : [] };
  }
  const close = raw.close_families ?? [];
  const families: Family[] = close.length
    ? close
    : raw.family
      ? [{ ...raw.family, label: raw.family.label ?? null }]
      : [];
  // The old shape used close_families AS the families; there is nothing left to offer as picks.
  return { ...res, families, close_families: [] };
}

export function approveSpec(token: string, specId: string, versionIds: string[]): Promise<{ message?: string }> {
  return call(token, `/maintenance-manual-spec-rows/${specId}/approve`, {
    method: "POST",
    body: JSON.stringify({ version_ids: versionIds }),
  });
}

/** Whether a maker's manual stands behind a catalogue car (the catalogue is placeholder data until one does). */
export type CarVerification = {
  status: "verified" | "partly" | "added_from_manual" | "unverified";
  /** How many of the figures a car needs a covering book gives (verified = all of them). */
  coverage?: { have: number; need: number; missing: string[] };
  manuals: Array<{ id: string; title: string; checked_at: string | null; page?: number | null }>;
  fields: Array<{ kind: string; key: string; manual_id: string; title: string; printed_page: number | null }>;
  /** How many approved rules from a maker's maintenance note this car gets. */
  note_rules?: number;
};

/** One service item of a car and where it comes from. */
export type ScheduleSource = {
  component_id: string;
  part_name: string | null;
  rule_name: string | null;
  interval_km: number | null;
  interval_months: number | null;
  severe_interval_km?: number | null;
  severe_interval_months?: number | null;
  source: "maker_note" | "roam_default";
  manual_id: string | null;
  manual_title: string | null;
  printed_page: number | null;
};

export function getScheduleSources(token: string, carId: string): Promise<{ items: ScheduleSource[] }> {
  return call(token, `/maintenance-manuals/schedule/${encodeURIComponent(carId)}`);
}

export function getVerification(token: string, ids: string[]): Promise<{ items: Record<string, CarVerification> }> {
  return call(token, `/maintenance-manuals/verification?ids=${encodeURIComponent(ids.slice(0, 500).join(","))}`);
}

export function getVerificationSummary(token: string): Promise<{ models_total: number; models_verified: number; versions_total: number; versions_verified: number; versions_with_note?: number }> {
  return call(token, "/maintenance-manuals/verification/summary");
}

/** A vehicle the book describes that the catalogue lacks: the new catalogue version, built from the book. */
export type MissingVehicleProposal = {
  key: string;
  kind: "engine" | "drivetrain" | "turbo" | "gearbox";
  title: string;
  built: string;
  spec_ids: string[];
  pages: number[];
  preview: Record<string, unknown>;
  platform_id: string | null;
};

/** Add a vehicle the book describes to the catalogue; the book's values that fit it are written to it. */
export function addMissingVehicle(token: string, manualId: string, key: string): Promise<{ vehicle_id?: string; failures?: string[]; message?: string }> {
  return call(token, `/maintenance-manuals/${manualId}/add-missing-vehicle`, { method: "POST", body: JSON.stringify({ key }) });
}

/** Add another family of the same car to this book (one book, one check): its cars join the same check. */
/** The owner's one answer: the market of this book's cars whose market is not proven. Never overwrites a set market. */
export function setCarsMarket(token: string, manualId: string, market: Market, carIds?: string[]): Promise<{ message?: string }> {
  return call(token, `/maintenance-manuals/${manualId}/cars-market`, {
    method: "POST",
    body: JSON.stringify({ market, ...(carIds ? { car_ids: carIds } : {}) }),
  });
}

/** BU-ENG-74: what "Add these cars" sends after the New cars are created — the facts to fill and the books' 型式 codes. */
export type BookCarsApplyBody = {
  lines: Array<{ car_id: string; set: Record<string, string | number>; expect: Record<string, string | null>; evidence: string }>;
  books: Array<{ manual_id: string; model_codes: string[]; evidence: string }>;
  reason: string;
  /** Cars no book prints (owner rule 2 Dec): removed, merged into `into_id`, or retired when people's records use them. */
  removes?: Array<{
    car_id: string;
    into_id: string | null;
    expect: { model: string | null; chassis_code: string | null; engine_code: string | null };
    evidence: string;
  }>;
};

export type BookCarsApplyResult = {
  filled: number;
  books: number;
  queued: number;
  skipped: Array<{ car_id: string; why: string }>;
  removed?: Array<{ car_id: string; how: "deleted" | "merged" | "hidden" }>;
};

export function applyBookCars(token: string, body: BookCarsApplyBody): Promise<BookCarsApplyResult> {
  return call(token, `/maintenance-manuals/book-cars`, { method: "POST", body: JSON.stringify(body) });
}

/** Correct the market the book itself is written for (the European C-HR book was filed as export). */
export function setManualMarket(token: string, manualId: string, market: Market): Promise<{ message?: string }> {
  return call(token, `/maintenance-manuals/${manualId}/market`, { method: "PATCH", body: JSON.stringify({ market }) });
}

/** Say which engine the book is for ([] = the whole line). Every waiting value is placed again. */
export function setManualEngine(token: string, manualId: string, engineCodes: string[], engineNote?: string): Promise<{ message?: string }> {
  return call(token, `/maintenance-manuals/${manualId}/engine`, {
    method: "POST",
    body: JSON.stringify({ engine_codes: engineCodes, engine_note: engineNote ?? null }),
  });
}

export function addToFamily(token: string, manualId: string, platformId: string): Promise<{ message?: string }> {
  return call(token, `/maintenance-manuals/${manualId}/add-to-family`, { method: "POST", body: JSON.stringify({ platform_id: platformId }) });
}

/** A car the database refused to write (the book does not cover it, a newer edition does, or the book already gave
 *  that car a different value), with its reason. */
export type RefusedCar = { car: string; reason: string };

export function approveAllSpecs(token: string, manualId: string): Promise<{ approved?: number; skipped?: number; skipped_unsure?: number; failures?: string[]; refused?: RefusedCar[]; message?: string }> {
  return call(token, `/maintenance-manuals/${manualId}/approve-specs`, { method: "POST", body: "{}" });
}

/**
 * Re-place every book's stored draft values, 20 books a call (S1-S5). `after` is the cursor the last call returned;
 * the answer says how many books are left, so the caller repeats until 0.
 */
export function replaceAllDrafts(token: string, after: string | null): Promise<{
  books_done?: number;
  values_changed?: number;
  books_left?: number;
  next_after?: string | null;
  done?: boolean;
  failures?: Array<{ book: string; title: string; reason: string }>;
  message?: string;
}> {
  return call(token, "/maintenance-manuals/replace-all-drafts", { method: "POST", body: JSON.stringify({ after }) });
}

export function patchSpec(token: string, specId: string, body: Record<string, unknown>): Promise<unknown> {
  return call(token, `/maintenance-manual-spec-rows/${specId}`, { method: "PATCH", body: JSON.stringify(body) });
}

/* ----------------------------------------------------------------------------------------------------------------
 * Step E (E-1 / E-2): the book's version page, and the values whose reads still differ (W-14)
 * -------------------------------------------------------------------------------------------------------------- */

/** One book the version-page pass looked at: what it read and what came of it. */
export type VersionPageBookResult = {
  manual_id: string;
  title: string;
  /** Pages whose own text was measured (free, no model call) before any page was read. */
  pages_probed: number;
  /** The pages actually read for version rows. */
  pages_read: number[];
  /** Version rows this book's read left on it (0 = the book prints no version table). */
  version_rows: number;
  /** Cars the Step B / D adder added from those rows ("added from book, page N"). */
  cars_added: number;
  /** Waiting values the re-place pass moved. */
  drafts_placed: number;
  found: boolean;
  stamp: "stamped" | "not_stamped";
  note: string | null;
};

export type VersionPageAnswer = {
  books: VersionPageBookResult[];
  books_left: number;
  stopped: string | null;
  message?: string;
};

/**
 * Step E (E-1): read the version pages of the next books — a few a call, never the whole library. `books` is the
 * measure-first limit (3); `manual_id` or `make` names one book on purpose.
 */
export function runVersionPages(
  token: string,
  body: { books?: number; manual_id?: string | null; make?: string | null; after?: string | null } = {},
): Promise<VersionPageAnswer> {
  return call(token, "/maintenance-manuals/version-pages/run", { method: "POST", body: JSON.stringify(body) });
}

/** One waiting value whose reads all disagree, with every answer kept (E-2 / W-14). */
export type HardToReadRow = {
  spec_row_id: string;
  manual_id: string;
  /** The book's model family, so the row can open the book's own check screen. */
  platform_id: string;
  title: string;
  make: string | null;
  model: string | null;
  market: string | null;
  kind: string;
  spec_key: string;
  value_text: string;
  reason: string | null;
  evidence_page: number | null;
  second_read: { reader?: string | null; value?: string | null; unit?: string | null; agrees?: boolean; at?: string | null } | null;
  third_read: { reader?: string | null; value?: string | null; unit?: string | null; agrees?: boolean; at?: string | null } | null;
};

/** "Hard to read": the values where every reader's answer differs, so only a person can settle them. */
export function getHardToRead(token: string, limit = 120): Promise<{ count: number; rows: HardToReadRow[] }> {
  return call(token, `/maintenance-manuals/hard-to-read?limit=${limit}`);
}

/** The rows grouped by the book they are in, the book with the most first — what the "Hard to read" list shows. */
export type HardToReadBook = {
  manual_id: string;
  platform_id: string;
  title: string;
  make: string | null;
  model: string | null;
  market: string | null;
  rows: HardToReadRow[];
};

export function groupHardToRead(rows: HardToReadRow[]): HardToReadBook[] {
  const byBook = new Map<string, HardToReadBook>();
  for (const row of rows) {
    const book = byBook.get(row.manual_id);
    if (book) {
      book.rows.push(row);
      continue;
    }
    byBook.set(row.manual_id, {
      manual_id: row.manual_id,
      platform_id: row.platform_id,
      title: row.title,
      make: row.make,
      model: row.model,
      market: row.market,
      rows: [row],
    });
  }
  return [...byBook.values()].sort((a, b) => b.rows.length - a.rows.length || a.title.localeCompare(b.title));
}

/* ----------------------------------------------------------------------------------------------------------------
 * Step 3 - the decide step (G1 + G7): the switch, the dry run, the walk and the undo
 * -------------------------------------------------------------------------------------------------------------- */

/** The platform setting: whether Roam may put a proved value live by itself. Off by default. */
export type DecideSettings = { auto_approve: boolean; manual_reader?: string };

export function getDecideSettings(token: string): Promise<DecideSettings> {
  return call(token, "/maintenance-manuals/decide/settings");
}

export function setDecideSettings(token: string, autoApprove: boolean): Promise<DecideSettings & { message?: string }> {
  return call(token, "/maintenance-manuals/decide/settings", { method: "POST", body: JSON.stringify({ auto_approve: autoApprove }) });
}

/** The plain words for a wait code the decision returns (the panel groups "M wait, by reason"). */
export const DECIDE_REASON_LABELS: Record<string, string> = {
  cross_book: "another book disagrees (G8)",
  newer_edition: "a newer edition covers the car",
  second_read_disagrees: "the second read disagrees",
  needs_second_read: "needs a second read",
  needs_third_read: "needs a third read",
  not_sure: "stored as unsure",
  no_car: "no car proved",
  waits_note: "the note says a person must choose",
  not_covered: "the book does not cover its cars",
  same_book: "this book gives one car two figures",
  unknown_lamp: "Roam does not know the lamp",
  unknown_condition: "Roam does not know the condition for this figure",
  bad_key: "a tyre with no valid position",
  not_draft: "not waiting any more",
  unknown: "other",
};

export function decideReasonLabel(code: string): string {
  return DECIDE_REASON_LABELS[code] ?? code.replace(/_/g, " ");
}

/** The dry run: the same decision, counted. No writes and no second reads. */
export type DecideDryRun = {
  rows: number;
  approved: number;
  secondBook: number;
  catalogue: number;
  /** Step 4e: approved because the other reader read the same page the same way. */
  secondReadApproved: number;
  needsSecondRead: number;
  /** Step D (D-3): values whose two readers did not agree, so the page must be read a third time. */
  needsThirdRead?: number;
  /** Step 4e: pages a second read would have to read, and about what that costs (an estimate). */
  pagesNeedingRead: number;
  estimatedCostUsd: number;
  /** Values that wait for a person. Step 5c: a set-aside value is never counted here. */
  waiting: number;
  /** Step 5c item 1: values decided already, on their own line — an older edition plus the same lamp printed twice. */
  setAside: number;
  setAsideOlderEdition: number;
  setAsideDuplicate: number;
  byCode: Record<string, number>;
  /** How long the slowest batch of this call took (a 600-row batch must stay under 20 s on live). */
  maxBatchMs: number;
  complete: boolean;
  after: string | null;
  rowsLeft: number;
  /** 7 Dec: for one book, the values Roam's rule would approve itself (the only ones "Roam is sure of"). */
  sureIds?: string[];
};

export function getDecideDryRun(token: string, manualId?: string | null, after?: string | null): Promise<DecideDryRun> {
  const q = new URLSearchParams();
  if (manualId) q.set("manual_id", manualId);
  if (after) q.set("after", after);
  const suffix = q.toString() ? `?${q.toString()}` : "";
  return call(token, `/maintenance-manuals/decide/dry-run${suffix}`);
}

export type DecideRunAnswer = {
  run_id?: string;
  /** R3-06: another decide held the lock, so this call wrote nothing and the screen waits and retries. */
  skipped?: boolean;
  books_done?: number;
  books_left?: number;
  approved?: number;
  waited?: number;
  second_reads?: number;
  second_reads_needed?: number;
  /** Step 5c item 1: values this call decided already (an older edition, or the same lamp printed twice). */
  set_aside?: number;
  stopped?: string | null;
  rows_left?: number;
  next_after?: string | null;
  done?: boolean;
  failures?: Array<{ book: string; reason: string }>;
  message?: string;
};

/** One batch of "Run on everything waiting": the caller repeats with `after` until `done`. */
export function runDecideBatch(token: string, after: string | null, runId: string | null = null): Promise<DecideRunAnswer> {
  return call(token, "/maintenance-manuals/decide/run", { method: "POST", body: JSON.stringify({ after, run_id: runId }) });
}

/**
 * Step 4e: one batch of "Do the second reads". It walks the books that still hold a value waiting for a second read,
 * reads their pages with the other reader (inside the shared guards) and applies the decision. The caller repeats with
 * `next_after` + `run_id` until `done`; a `stopped: "budget"` batch ends the press.
 */
export type SecondReadAnswer = DecideRunAnswer & {
  pages_read?: number;
  second_reads?: number;
};

export function runSecondReadBatch(token: string, after: string | null, runId: string | null = null): Promise<SecondReadAnswer> {
  return call(token, "/maintenance-manuals/decide/second-reads", { method: "POST", body: JSON.stringify({ after, run_id: runId }) });
}

/** The decide step for one book (the check screen's "Run Roam's rule on this book"). */
export function runDecideBook(token: string, manualId: string): Promise<DecideRunAnswer> {
  return call(token, "/maintenance-manuals/decide/run", { method: "POST", body: JSON.stringify({ manual_id: manualId }) });
}

export type DecideRunRow = {
  id: string;
  source: string;
  manual_id: string | null;
  started_at: string;
  finished_at: string | null;
  approved: number;
  waited: number;
  second_reads: number;
  second_reads_needed: number;
  /** Step 5c item 1: values this run decided already (an older edition, or the same lamp printed twice). */
  set_aside: number;
  stopped: string | null;
  undone_at: string | null;
};

export function getDecideRuns(token: string): Promise<{ runs: DecideRunRow[] }> {
  return call(token, "/maintenance-manuals/decide/runs");
}

/**
 * Step 6 item 3: the finished "Count again" answer is saved, so the health card can name the top reasons values wait
 * without counting them again (a full count takes seconds on live).
 */
export function saveDecideCount(token: string, body: {
  rows: number;
  would_approve: number;
  waiting: number;
  set_aside: number;
  by_code: Record<string, number>;
}): Promise<{ saved?: boolean; id?: string | null; message?: string }> {
  return call(token, "/maintenance-manuals/decide/count", { method: "POST", body: JSON.stringify(body) });
}

/**
 * Step 6 item 3: everything the car library's health card shows, from ONE read-only database function (mm_health).
 * The screen only puts it into plain words; it never adds anything up.
 */
/** What the books on file need to know: see ManualQuestions.tsx. */
export type FactKind = { key: string; name: string; question: string; answers: Array<{ value: string; label: string }> };
export type CarQuestionGroup = {
  ids: string[];
  name: string;
  detail: string;
  lines: Array<{ manual_id: string; manual_title: string; job: string; remark: string | null; interval_km: number | null; interval_months: number | null; evidence_page: number | null }>;
};
export type FactQuestion = FactKind & { cars: CarQuestionGroup[] };
export type WordingQuestion = { printed: string; job: string; lines: number; beside: string[] | null; manual_id: string; manual_title: string; evidence_page: number | null };
export type ManualQuestions = { facts: FactQuestion[]; wordings: WordingQuestion[]; kinds: FactKind[]; count: number; answered: boolean };
export const getManualQuestions = (token: string) => call<ManualQuestions>(token, "/maintenance-manuals/questions");
export const answerCarQuestion = (token: string, body: { cars: string[]; fact: string; value: string | null }) =>
  call<{ cars: number }>(token, "/maintenance-manuals/questions/car", { method: "POST", body: JSON.stringify(body) });
export const explainWording = (token: string, body: { printed: string; about: string; fact?: string; answers?: string[]; new_question?: string }) =>
  call<{ key: string }>(token, "/maintenance-manuals/questions/wording", { method: "POST", body: JSON.stringify(body) });
export type AnswersGiven = {
  cars: Array<{ fact: string; question: string; ids: string[]; name: string; detail: string; value: string; label: string }>;
  wordings: Array<{ key: string; printed: string; meaning: string; by_roam: boolean }>;
};
export const getAnswersGiven = (token: string) => call<AnswersGiven>(token, "/maintenance-manuals/questions/answers");
export const askWordingAgain = (token: string, key: string) =>
  call<{ printed: string }>(token, "/maintenance-manuals/questions/wording/again", { method: "POST", body: JSON.stringify({ key }) });

export type HealthFacts = {
  generated_at: string;
  books: { waiting: number; checked: number; reading: number };
  to_decide: { count: number; oldest_at: string | null; marked: number; older_rule: number };
  pages: {
    failed: number;
    stuck: number;
    queued: number;
    empty: number;
    empty_with_figure_words: number;
    maybe_missed: number;
    failed_books: Array<{ manual_id: string; title: string; pages: number }>;
    stuck_books: Array<{ manual_id: string; title: string; pages: number }>;
  };
  worker: { last_ran_at: string | null; stopped: string | null };
  last_run: {
    id: string;
    source: string;
    started_at: string;
    finished_at: string | null;
    stopped: string | null;
    approved: number;
    waited: number;
    undone_at: string | null;
  } | null;
  car_match_stalled: number;
  /**
   * Step 7 item 6: approved values sitting on a car their own printed words exclude ("Except turbo" on a turbo car).
   * The clean-up should leave this at 0; the card shows a line only while it is above 0.
   */
  wrong_car: number;
  second_read: Array<{ provider: string; pages: number; usd: number; cap_usd: number | null; hard_stop: boolean }>;
  count: {
    at: string;
    rows: number;
    would_approve: number;
    waiting: number;
    set_aside: number;
    top: Array<{ code: string; values: number }>;
  } | null;
};

export function getHealth(token: string): Promise<{ health: HealthFacts | null }> {
  return call(token, "/maintenance-manuals/health");
}

// ---------------------------------------------------------------------------
// R9-4: what is wrong with one book, checked fresh against the catalogue
// ---------------------------------------------------------------------------
/**
 * One plain line of a book's problems. `kind` is the server's own name (never shown); the screen shows `reason`, then
 * the cars or the words it names. Nothing is stored, so the answer is read when the book's page opens.
 */
export type BookHealthProblem = {
  kind: string;
  count: number;
  reason: string;
  cars?: string[];
  words?: string[];
};

/** GET /maintenance-manuals/:id/health: "N problems" (count) and every line that makes it up. */
/** R9-4-02: `waiting` = values right to wait (information, never counted). An older server sends none. */
export type BookHealthAnswer = { count: number; problems: BookHealthProblem[]; waiting?: BookHealthProblem[] };

export function getManualHealth(token: string, manualId: string): Promise<BookHealthAnswer> {
  return call(token, `/maintenance-manuals/${encodeURIComponent(manualId)}/health`);
}

/**
 * Step 6 item 2: the worker's runs join one run per UTC day, named by its day ("Roam, 4 Dec"). A button press keeps
 * its own run, named by the moment it started.
 */
export function decideRunName(run: Pick<DecideRunRow, "source" | "started_at">): string {
  const d = new Date(run.started_at);
  if (Number.isNaN(d.getTime())) return run.source === "worker" ? "Roam" : "";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  if (run.source === "worker") return `Roam, ${d.getUTCDate()} ${months[d.getUTCMonth()]}`;
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getDate()} ${months[d.getMonth()]} ${hh}:${mm}`;
}

export function undoDecideRun(token: string, runId: string): Promise<{ rows_returned?: number; values_restored?: number; message?: string }> {
  return call(token, "/maintenance-manuals/decide/undo", { method: "POST", body: JSON.stringify({ run_id: runId }) });
}

/** Why a value is set aside: "no_car" / "newer_edition" come back on their own when a fitting car is added; a draft the
 * rule set aside carries "newer_edition" (an older edition) or "duplicate" (the same lamp printed twice). */
export type SetAsideKind = "no_car" | "newer_edition" | "not_printed" | "duplicate" | "other";

export function rejectSpec(token: string, specId: string, reason: string, kind: SetAsideKind = "other"): Promise<unknown> {
  return call(token, `/maintenance-manual-spec-rows/${specId}/reject`, { method: "POST", body: JSON.stringify({ reason, kind }) });
}

// ---------------------------------------------------------------------------
// B4: "Choose the right figure" — a book's unclear tables (server: maintenance_manual_tables.ts)
// ---------------------------------------------------------------------------
/** One car the book covers, as a chip: "Diesel · XZB40", "2011–2015". */
export type TableCar = { id: string; name: string; years: string; fuel: string | null; drive: string | null; gearbox: string | null };

/** One figure of a table. `condition_by_car`, `label_key` and `core` are the worker's clash-rule facts. */
export type TableFigure = {
  id: string;
  page: number | null;
  value_text: string;
  words: string | null;
  label_key: string;
  core: string;
  cars: string[];
  condition_by_car: Record<string, string>;
  /** The cars Roam ticked because the words name their fuel, drive, gearbox or model/engine code. */
  suggested?: string[];
  /** The phrases of the words Roam cannot check against the cars: what the person looks up. */
  unchecked?: string[];
};

export type DecideTable = {
  id: string;
  kind: string;
  key: string;
  pages: number[];
  clash: boolean;
  figures: TableFigure[];
  /** Figures of the same item the book already put on cars. */
  held: TableFigure[];
};

export type BookTablesAnswer = { cars: TableCar[]; tables: DecideTable[]; on_cars: number; page_offset?: number };

export type TableDecideAnswer = {
  decision_id: string;
  run_id: string;
  figures: Array<{ row_id: string; cars: string[]; written: number; refused: Array<{ car_id: string; reason: string }> }>;
  set_aside: number;
  decided_at: string;
};

export function getBookTables(token: string, manualId: string): Promise<BookTablesAnswer> {
  return call(token, `/maintenance-manuals/${encodeURIComponent(manualId)}/tables-to-decide`);
}

export function decideTable(
  token: string,
  manualId: string,
  body: { table_id: string; choices: Array<{ figure_id: string; car_ids: string[] }>; set_aside: string[] },
): Promise<TableDecideAnswer> {
  return call(token, `/maintenance-manuals/${encodeURIComponent(manualId)}/tables/decide`, { method: "POST", body: JSON.stringify(body) });
}

export function undoTableDecision(token: string, decisionId: string): Promise<{ rows_returned?: number; values_restored?: number }> {
  return call(token, `/maintenance-manuals/table-decisions/${encodeURIComponent(decisionId)}/undo`, { method: "POST", body: "{}" });
}

export type VehicleMakerSpecs = {
  tyres: Array<{ id: string; position: string; size: string; load_speed_index: string | null; wheel_size: string | null; pressure_kpa: number | null; is_optional: boolean; /** Step C (W-04): the book's own words for this figure. */ label: string | null; printed_page: number | null }>;
  /**
   * Step 4b / G9-6: `position` is the fixed lamp list's code; the server adds the list's name, the group it is shown
   * under (outside front / side / rear, inside) and the words the page printed (null for a row written before the list).
   */
  bulbs: Array<{
    id: string;
    position: string;
    position_name: string;
    position_group: string | null;
    position_sort: number;
    printed_name: string | null;
    bulb_ref: string;
    wattage_w: string | null;
    is_led: boolean;
    grade_note: string | null;
    group_note: string | null;
    /** Step C (W-06): the book's own words for this bulb of the lamp ("Halogen headlamp", "LED headlamp"). */
    label: string | null;
    source_note?: string | null;
    printed_page: number | null;
  }>;
  specs: Array<{
    key: string;
    label: string;
    unit: string | null;
    value: unknown;
    source_note: string | null;
    /** Step 4e: the maker prints this figure outside Roam's normal range (information only). */
    outside_range?: boolean;
  }>;
  /**
   * C4c-7: the car's option figures (the coolant "with rear heater", the battery "cold climate"). Each one sits under
   * the base figure of the same key on the car page. `condition` is the code from public.spec_condition and
   * `condition_name` is what a person reads. The option table has no printed page, so there is none here.
   */
  options: Array<{
    key: string;
    label: string;
    unit: string | null;
    condition: string;
    condition_name: string;
    /** Step C (W-04): the book's own words for this figure; null = the item's plain figure. */
    printed_label: string | null;
    value: unknown;
    source_note: string | null;
    /** Step 4e: the maker prints this option figure outside Roam's normal range (information only). */
    outside_range?: boolean;
  }>;
};

/**
 * Step 4e: what the screens say about a figure the maker prints outside Roam's own normal range. It is information,
 * never a wait: the maker's book is the truth, and the range exists only to point a person at an unusual figure.
 */
export const OUTSIDE_RANGE_NOTE = "Outside Roam's normal range — the maker's book prints it";

/** "7.2 L — Cold climate specification": an option figure as the car page shows it under its base figure (C4c-7). */
export function makerOptionText(option: Pick<VehicleMakerSpecs["options"][number], "value" | "unit" | "condition_name" | "printed_label">): string {
  const raw = typeof option.value === "object" && option.value !== null ? (option.value as Record<string, unknown>) : null;
  const text = String(raw ? (raw.value ?? raw.text ?? "") : (option.value ?? "")).trim();
  const unit = String(option.unit ?? "").trim();
  // The reader keeps the number and its unit apart ("7.2" + "L"); a value that already carries the unit keeps it once.
  const figure = text && unit && !text.endsWith(unit) ? `${text} ${unit}` : text;
  // Step C (W-04): the book's own words for the figure are its label, so the two figures of one item are told apart
  // ("2.3 L — with rear wiper" beside "1.5 L — without rear wiper").
  const printedLabel = String(option.printed_label ?? "").trim();
  if (printedLabel) return `${figure} — ${printedLabel}`;
  return `${figure} — ${option.condition_name}`;
}

export function getVehicleMakerSpecs(token: string, vehicleCatalogId: string): Promise<VehicleMakerSpecs> {
  return call(token, `/maintenance-manuals/vehicle-specs/${encodeURIComponent(vehicleCatalogId)}`);
}

/**
 * One PDF is one book (bulk upload, finding 5): what a file already in the library is, as the library row holds it.
 * Exactly the fields an `/Already in library/` row draws — country chip, kind chip, built run, added date.
 */
export type OnFileManual = {
  id: string;
  title: string;
  status: string;
  /**
   * True when the book exists only because an earlier upload stopped before its file arrived (a row still
   * "reading" with no page job). `upload-url` reuses that row, so this is not "already in library" (P-1).
   */
  unfinished?: boolean;
  uploaded_at: string | null;
  make: string | null;
  model: string | null;
  market: string | null;
  doc_type: DocType | string | null;
  year_from: number | null;
  year_to: number | null;
  month_from: number | null;
  month_to: number | null;
};

export type OnFileAnswer = { file_sha256: string; manual: OnFileManual | null };

/**
 * Which of these files are already in the library (bulk upload, finding 2 step 3): one answer per hash, before any
 * page text or AI read. One indexed read on the server, no writes.
 */
export function manualsOnFile(token: string, hashes: string[]): Promise<{ items: OnFileAnswer[] }> {
  return call(token, "/maintenance-manuals/on-file", {
    method: "POST",
    body: JSON.stringify({ file_sha256: hashes }),
  });
}

/** What a row is doing while its file is sent. `preparing` is the light copy of a locked book (R8-04). */
export type UploadStage = "preparing" | "starting" | "sending" | "queueing";

/** What actually reaches Roam's file store, and the fingerprint the server will find there (null = the original). */
type PreparedUpload = { body: Blob | Uint8Array<ArrayBuffer>; storedSha256: string | null };

/**
 * R8-04: a locked book is sent as a light copy; anything else is sent as the owner's own file, unchanged.
 *
 * Locked is read the way pdf.js reads it (`EncryptFilterName` in the file's metadata). The copy is made here because the
 * server cannot: it cannot even open a Honda book (233 MB and ~9 s for one, 297 MB for one of its pages). A copy that
 * fails, a file pdf.js cannot describe, and an unlocked file all send the original exactly as they did before.
 */
async function prepareUpload(file: File, onStage: (stage: UploadStage) => void): Promise<PreparedUpload> {
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    return { body: file, storedSha256: null };
  }
  let locked = false;
  try {
    // pdf.js takes ownership of the buffer it is handed, so it gets a copy: the original is still needed for the copy.
    const doc = await openPdfBytes(bytes.slice(0));
    const meta = await doc.getMetadata().catch(() => null);
    locked = isLockedPdf((meta?.info ?? {}) as Record<string, unknown>);
    await doc.loadingTask.destroy().catch(() => undefined); // tidying up only: the answer is already known
  } catch {
    // Not a file pdf.js can open: the server reads it and says plainly what is wrong with it, as before.
    return { body: file, storedSha256: null };
  }
  if (!locked) return { body: file, storedSha256: null };
  onStage("preparing");
  try {
    const copy = await makeLightCopy(bytes);
    return { body: copy.bytes, storedSha256: copy.sha256 };
  } catch {
    // A copy that fails sends the original, as today: the upload still works for a book the server can open.
    return { body: file, storedSha256: null };
  }
}

export async function uploadManual(
  token: string,
  start: UploadStart,
  file: File,
  onStage: (stage: UploadStage) => void,
): Promise<{ manualId: string | null; alreadyOnFile: boolean; existing: OnFileManual | null }> {
  // R8-04: a locked book goes as the light copy, with both fingerprints — its own in the start body, the owner's file's
  // in `file_sha256`, so "already in library", siblings and the library grouping keep working off the original.
  const prepared = await prepareUpload(file, onStage);
  onStage("starting");
  const res = await fetch(`${OPS}/maintenance-manuals/upload-url`, {
    method: "POST",
    headers: headers(token, true),
    body: JSON.stringify(prepared.storedSha256 ? { ...start, stored_sha256: prepared.storedSha256 } : start),
  });
  // The same file is already in the library (one PDF is one book). Nothing to send; `error` is the older client's
  // message, and `manual` is the book, so a race still lands on the right row.
  if (res.status === 409) {
    const body = (await res.json().catch(() => ({}))) as { manual?: OnFileManual | null };
    return { manualId: null, alreadyOnFile: true, existing: body.manual ?? null };
  }
  if (!res.ok) throw new Error(await readError(res));
  const begun = (await res.json()) as { manual: { id: string }; upload_url: string };
  onStage("sending");
  const put = await fetch(begun.upload_url, {
    method: "PUT",
    headers: { "Content-Type": "application/pdf" },
    body: prepared.body,
  }).catch(() => null);
  if (!put || !put.ok) {
    throw new Error("The PDF could not be sent to Roam's file store. Check your connection and try again.");
  }
  onStage("queueing");
  await call(token, `/maintenance-manuals/${begun.manual.id}/uploaded`, {
    method: "POST",
    body: JSON.stringify({ added_car_ids: start.added_car_ids ?? [] }),
  });
  return { manualId: begun.manual.id, alreadyOnFile: false, existing: null };
}

export function patchManualRow(token: string, ruleId: string, body: Record<string, unknown>): Promise<unknown> {
  return call(token, `/maintenance-manual-rows/${ruleId}`, { method: "PATCH", body: JSON.stringify(body) });
}

export function approveManualRows(
  token: string,
  manualId: string,
  body: { rule_ids: string[] } | { all: true },
): Promise<{ approved?: number; needs_checking?: number; skipped_uncertain?: number; message?: string }> {
  return call(token, `/maintenance-manuals/${manualId}/approve`, { method: "POST", body: JSON.stringify(body) });
}

export function rejectManual(token: string, manualId: string, reason: string): Promise<unknown> {
  return call(token, `/maintenance-manuals/${manualId}/reject`, { method: "POST", body: JSON.stringify({ reason }) });
}

export function stopManual(token: string, manualId: string): Promise<unknown> {
  return call(token, `/maintenance-manuals/${manualId}/stop`, { method: "POST", body: "{}" });
}

export function rereadPages(token: string, manualId: string, pages: number[]): Promise<unknown> {
  return call(token, `/maintenance-manuals/${manualId}/reread`, { method: "POST", body: JSON.stringify({ pages }) });
}

export type CarScope = {
  vehicle_catalog_id: string;
  model: { platform_id: string; name: string; also: string[]; cars: number; card?: ModelCard } | null;
  engine: { engine_family_id: string; name: string; cars: number } | null;
};

/**
 * "6AA-MAXH10-AHXEX" → ["6AA", "MAXH10", "AHXEX"]: the parts a printed model code is made of. Read through NFKC,
 * like the server's own matcher, so a full-width code (ＮＣＰ５８Ｇ) is the catalogue's NCP58G.
 */
function modelCodeParts(code: string): string[] {
  return String(code ?? "").normalize("NFKC").toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
}

/**
 * The engines of the model codes the book prints, or null when they do not settle it: no codes, an offered engine
 * without model codes (older server), or a printed code that none of the offered cars has.
 */
function enginesOfModelCodes(modelCodes: string[], offered: NonNullable<IdentifyResult["engines"]>): string[] | null {
  const printed = modelCodes.map((code) => modelCodeParts(code)).filter((parts) => parts.length);
  if (!printed.length) return null;
  if (offered.some((engine) => !Array.isArray(engine.models))) return null;
  const picked = new Set<string>();
  for (const parts of printed) {
    const hits = offered.filter((engine) =>
      (engine.models ?? []).some((model) => parts.includes(String(model).normalize("NFKC").toUpperCase())),
    );
    if (!hits.length) return null;
    for (const engine of hits) picked.add(engine.code);
  }
  return offered.filter((engine) => picked.has(engine.code)).map((engine) => engine.code);
}

export function getCarScope(token: string, vehicleCatalogId: string): Promise<CarScope> {
  return call(token, `/admin/maintenance/car-scope?vehicle_catalog_id=${encodeURIComponent(vehicleCatalogId)}`);
}

/**
 * The engine the book is for, worked out from the book so the owner does not have to know engines (29 Nov):
 * 1. engine codes the book prints: every one of them is the answer, in the catalogue's spelling where a car carries
 *    the code and as printed where none does (BU-ENG-17: a one-engine book whose 型式 table lists its whole line must
 *    not keep the line's other engines; BU-ENG-34: a printed code is the book's proof, so the catalogue never takes
 *    one away — the car it names is offered by the book itself);
 * 2. else the model codes the book prints ("MAXH10 · NGX10"): every engine of those codes, when each code is a car
 *    the book was offered. A book for two model codes is for both engines; its words ("2.0 hybrid") never drop one;
 * 3. else one offered engine only;
 * 4. else a book that says it is written for petrol and hybrid cars alike and prints no specifications page or
 *    engine code (`engine_covers_every`): every engine it names, i.e. [] — the book answers itself, no question
 *    (BU-ENG-05: a C-HR multimedia book was offered four engines and asked for one it never prints);
 * 5. else the book's words ("hybrid", "turbo", "diesel", "2.0") when they fit exactly one offered engine.
 *    Nothing fits: null, and the owner is asked.
 */
export function pickBookEngine(
  result: Pick<IdentifyResult, "engine" | "engine_codes" | "engines"> &
    Partial<Pick<IdentifyResult, "model_codes" | "engine_covers_every">>,
): string[] | null {
  const offered = result.engines ?? [];
  const byModel = enginesOfModelCodes(result.model_codes ?? [], offered);
  const codes = (result.engine_codes ?? []).map((c) => c.toUpperCase());
  // The book's own engine codes are its answer, and every one of them is kept (BU-ENG-34): the catalogue's spelling
  // when one of its cars carries the code, the printed code itself when none does. The model codes never take one
  // away — a printed code is the book's proof, and the car it names is offered by the book. BU-ENG-36: this holds even
  // when the catalogue offers no engine at all (the Pixis Van was not in the catalogue, so nothing was offered and its
  // printed `KF` was dropped).
  if (codes.length) {
    return [...new Set(codes.map((code) => offered.find((engine) => engine.code.toUpperCase() === code)?.code ?? code))];
  }
  if (!offered.length) return null;
  if (byModel) return byModel;
  if (offered.length === 1) return [offered[0].code];
  // The book says it is for petrol and hybrid cars alike and never prints its own 型式 page or an engine code:
  // it is not a one-engine book, so "every engine it names" is the answer, not a question (BU-ENG-05).
  if (result.engine_covers_every) return [];
  const words = [result.engine ?? "", ...(result.engine_codes ?? [])].join(" ").toLowerCase();
  if (!words.trim()) return null;
  const kinds: Array<[RegExp, RegExp]> = [
    [/hybrid|ハイブリッド/, /hybrid/],
    [/turbo|ターボ/, /turbo/],
    [/diesel|ディーゼル/, /diesel/],
    [/electric|\bev\b|電気自動車/, /electric|\bev\b/],
  ];
  let pool = offered;
  let narrowed = false;
  for (const [inBook, inEngine] of kinds) {
    if (!inBook.test(words)) continue;
    pool = pool.filter((e) => inEngine.test(String(e.type ?? "").toLowerCase()));
    narrowed = true;
  }
  const size = words.match(/(\d\.\d)\s*l?\b/)?.[1];
  if (size) {
    // The size is matched against the car's own `litres`, never the free-text type ("Hybrid" has no size in it).
    // Older answers (and older servers) carry no litres: only then is the type text used, as before.
    const withLitres = pool.filter((e) => e.litres != null && Number.isFinite(Number(e.litres)));
    const bySize = withLitres.length
      ? pool.filter((e) => e.litres != null && Math.abs(Number(e.litres) - Number(size)) < 0.05)
      : pool.filter((e) => String(e.type ?? "").includes(size));
    if (bySize.length) {
      pool = bySize;
      narrowed = true;
    }
  }
  return narrowed && pool.length === 1 ? [pool[0].code] : null;
}
