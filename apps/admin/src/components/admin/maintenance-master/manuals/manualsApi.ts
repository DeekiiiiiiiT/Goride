/**
 * Owner's manuals (maintenance rebuild step 6) and the car lookup the schedule drawer uses (step 4).
 * Server: supabase/functions/_fleet-server/maintenance_manual_routes.ts and maintenance_master_routes.ts.
 */
import { API_ENDPOINTS } from "../../../../services/apiConfig";
import { publicAnonKey } from "../../../../utils/supabase/info";

const OPS = API_ENDPOINTS.fleetOps;

function headers(token: string, json = true): HeadersInit {
  const h: Record<string, string> = { Authorization: `Bearer ${token}`, apikey: publicAnonKey };
  if (json) h["Content-Type"] = "application/json";
  return h;
}

async function readError(res: Response): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
  return body.error || body.message || "That didn't work. Please try again.";
}

async function call<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${OPS}${path}`, {
    ...init,
    headers: headers(token, init.body != null),
  });
  if (!res.ok) throw new Error(await readError(res));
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
  market: string;
  title: string;
  status: ManualStatus | string;
  page_from: number;
  page_to: number;
  page_count: number;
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
};
export type LibraryModel = {
  make: string;
  model: string;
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
export type LibraryResponse = {
  totals: { makers: number; models: number; versions: number; models_with_document: number; documents: number };
  makers: LibraryMaker[];
  models?: LibraryModel[];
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
};

export type DocType = "schedule" | "owners_manual";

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
    /** The engines the owner said the book is for. Null = not answered yet; [] = the whole line. */
    engine_codes?: string[] | null;
    engine_note?: string | null;
  };
  /** Per waiting value: the cars a newer edition already gives this figure for (not offered on this book). */
  superseded?: Record<string, { title: string; cars: string[] }>;
  /** Every version of the book's make and model (one scope); the shared placement rule ticks them. */
  versions?: Array<{ id: string; label: string; drivetrain?: string | null; engine_code?: string | null; engine_type?: string | null; transmission?: string | null; market?: string | null; added_from?: { id: string; title: string; market: string | null } | null }>;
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

export async function getManualPageUrl(token: string, id: string, page: number): Promise<string> {
  const body = await call<{ url: string }>(token, `/maintenance-manuals/${id}/pages/${page}`);
  return body.url;
}

export type UploadStart = {
  platform_id: string;
  /** The other model families the same book covers (one book, one check). */
  extra_platform_ids?: string[];
  /** The vehicle the book is for (from its cover): only those cars are filled, never a badge twin. */
  make?: string | null;
  model?: string | null;
  market: Market;
  title: string;
  file_sha256: string;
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
  /** The engines the owner says the book is for; [] = every engine; absent = not answered. */
  engine_codes?: string[];
  /** The country the book is written for, as the reader read it. */
  country?: string | null;
};

export type IdentifyField = { sure: boolean; reason: string };

export type IdentifyResult = {
  make: string | null;
  model: string | null;
  title: string | null;
  doc_type: DocType;
  market: Market | string | null;
  printed_date: string | null;
  page_offset: number;
  page_count: number;
  pages: Array<{ pdf_page: number; printed_page: number | null; reason: string }>;
  model_codes?: string[];
  /** The engine codes the book prints, in words, and the model's own engines to choose from (review 2.2). */
  engine_codes?: string[];
  engine?: string | null;
  engines?: Array<{ code: string; type: string | null; cars: number }>;
  /** The model year the manual prints, and the country it was written for ("Japan"). Older servers send neither. */
  model_year?: number | null;
  country?: string | null;
  /** Why no family matched: not in the catalogue, or several generations and nothing says which. */
  match_problem?: "not_in_catalogue" | "several_generations" | null;
  /** Every catalogue family the document fits (Roomy 2WD and 4WD both). Empty: the car is not in the catalogue. */
  families: Array<{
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
  const kind = res.doc_type === "owners_manual" ? "owner's manual" : "service schedule";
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
  if (Array.isArray(raw.families)) return res;
  const close = raw.close_families ?? [];
  const families: Family[] = close.length
    ? close
    : raw.family
      ? [{ ...raw.family, label: raw.family.label ?? null }]
      : [];
  return { ...res, families };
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
  manuals: Array<{ id: string; title: string; checked_at: string | null }>;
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

export function approveAllSpecs(token: string, manualId: string): Promise<{ approved?: number; skipped?: number; skipped_unsure?: number; failures?: string[]; message?: string }> {
  return call(token, `/maintenance-manuals/${manualId}/approve-specs`, { method: "POST", body: "{}" });
}

export function patchSpec(token: string, specId: string, body: Record<string, unknown>): Promise<unknown> {
  return call(token, `/maintenance-manual-spec-rows/${specId}`, { method: "PATCH", body: JSON.stringify(body) });
}

export function rejectSpec(token: string, specId: string, reason: string): Promise<unknown> {
  return call(token, `/maintenance-manual-spec-rows/${specId}/reject`, { method: "POST", body: JSON.stringify({ reason }) });
}

export type VehicleMakerSpecs = {
  tyres: Array<{ id: string; position: string; size: string; load_speed_index: string | null; wheel_size: string | null; pressure_kpa: number | null; is_optional: boolean; printed_page: number | null }>;
  bulbs: Array<{ id: string; position: string; bulb_ref: string; wattage_w: string | null; is_led: boolean; grade_note: string | null; printed_page: number | null }>;
  specs: Array<{ key: string; label: string; unit: string | null; value: unknown; source_note: string | null }>;
};

export function getVehicleMakerSpecs(token: string, vehicleCatalogId: string): Promise<VehicleMakerSpecs> {
  return call(token, `/maintenance-manuals/vehicle-specs/${encodeURIComponent(vehicleCatalogId)}`);
}

export async function uploadManual(
  token: string,
  start: UploadStart,
  file: File,
  onStage: (stage: "starting" | "sending" | "queueing") => void,
): Promise<{ manualId: string | null }> {
  onStage("starting");
  const res = await fetch(`${OPS}/maintenance-manuals/upload-url`, {
    method: "POST",
    headers: headers(token, true),
    body: JSON.stringify(start),
  });
  // The same file is already on file for this family: nothing to send, the family is covered.
  if (res.status === 409) return { manualId: null };
  if (!res.ok) throw new Error(await readError(res));
  const begun = (await res.json()) as { manual: { id: string }; upload_url: string };
  onStage("sending");
  const put = await fetch(begun.upload_url, {
    method: "PUT",
    headers: { "Content-Type": "application/pdf" },
    body: file,
  }).catch(() => null);
  if (!put || !put.ok) {
    throw new Error("The PDF could not be sent to Roam's file store. Check your connection and try again.");
  }
  onStage("queueing");
  await call(token, `/maintenance-manuals/${begun.manual.id}/uploaded`, { method: "POST", body: "{}" });
  return { manualId: begun.manual.id };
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
  model: { platform_id: string; name: string; also: string[]; cars: number } | null;
  engine: { engine_family_id: string; name: string; cars: number } | null;
};

export function getCarScope(token: string, vehicleCatalogId: string): Promise<CarScope> {
  return call(token, `/admin/maintenance/car-scope?vehicle_catalog_id=${encodeURIComponent(vehicleCatalogId)}`);
}
