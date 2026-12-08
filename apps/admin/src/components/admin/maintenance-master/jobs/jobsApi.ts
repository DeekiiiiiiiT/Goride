/**
 * Dominion · Maintenance · Jobs — client for the Layer 2 "Dominion write" routes
 * (docs/engine-service-sections-plan.md V2–V8). The server must return exactly these shapes.
 */
import { API_ENDPOINTS } from "../../../../services/apiConfig";
import { publicAnonKey } from "../../../../utils/supabase/info";

const OPS = API_ENDPOINTS.fleetOps;

export const JOB_ACTIONS = [
  "inspect",
  "clean",
  "adjust",
  "replace",
  "rotate",
  "balance",
  "flush",
  "top_up",
  "repair",
  "machine",
  "rebuild",
  "other",
] as const;
export type JobAction = (typeof JOB_ACTIONS)[number];

export const JOB_ACTION_LABEL: Record<JobAction, string> = {
  inspect: "Inspect",
  clean: "Clean",
  adjust: "Adjust",
  replace: "Replace",
  rotate: "Rotate",
  balance: "Balance",
  flush: "Flush",
  top_up: "Top up",
  repair: "Repair",
  machine: "Machine",
  rebuild: "Rebuild",
  other: "Other",
};

/** Icon keys a job or section can use (same keys Fleet's MaintenanceIcon understands). */
export const JOB_ICON_KEYS = [
  "wrench",
  "gears",
  "oil",
  "filter",
  "wind",
  "droplet",
  "spark",
  "belt",
  "thermometer",
  "gauge",
  "tires",
  "rotate",
  "brakes",
  "suspension",
  "lightbulb",
  "wipers",
  // Already used by Brakes and Fluids jobs (review E5): the picker shows them so a job's icon is always selected.
  "bolt",
  "disc_full",
  "straighten",
  "oil_barrel",
  "water_drop",
] as const;

export type JobGroup = {
  id: string;
  code: string;
  name: string;
  iconKey: string | null;
  /** Powertrain job fit: NULL = any car. */
  fitsPowertrains?: string[] | null;
  fitsFuels?: string[] | null;
};

export type AlsoDoLink = { relationId: string; jobId: string; jobName: string; note: string };
export type SuggestedBy = { relationId: string; jobId: string; jobName: string };

export type Job = {
  id: string;
  code: string;
  opCode: string | null;
  name: string;
  /** Short name the apps show (plain_name); the full name when none was set. */
  plainName?: string;
  /** Shows in the quick list mechanics see first when logging. */
  quickJobEligible?: boolean;
  /** The apps ask the mechanic what they found. */
  recordsFindings?: boolean;
  /** Other names for this job ("air cleaner element"), lower-case. Shared with parts and manual matching. */
  alsoCalled?: string[];
  /** Names Roam's parts and manual matching rely on: shown, never removable here. */
  alsoCalledBuiltIn?: string[];
  description: string | null;
  iconKey: string | null;
  isPart: boolean;
  defaultAction: JobAction;
  homeGroupId: string;
  status: "active" | "retired";
  /** True once anything real points at it (D7). Locks home group + form type. */
  used: boolean;
  alsoDo: AlsoDoLink[];
  suggestedBy: SuggestedBy[];
  /** May-need links (S1): active links only, in saved order. */
  items: MayNeedItem[];
  /** Powertrain job fit: NULL = same as group. "All" is stored as the full code list. */
  fitsPowertrains?: string[] | null;
  fitsFuels?: string[] | null;
  isHighVoltage?: boolean;
  groupFitsPowertrains?: string[] | null;
  groupFitsFuels?: string[] | null;
};

export type ItemNeed = "usually" | "sometimes";

/** One May-need link on a job (GET /admin/maintenance/jobs → jobs[].items). */
export type MayNeedItem = {
  linkId: string;
  kind: "part_type" | "supply";
  itemId: string;
  name: string;
  need: ItemNeed;
  qtyHint: number | null;
  note: string | null;
  sortOrder: number;
  itemRetired: boolean;
  unitLabelOne?: string;
  unitLabelMany?: string;
};

export type Supply = {
  id: string;
  code: string;
  name: string;
  description: string;
  iconKey: string;
  unitId: string;
  unitCode: string;
  status: "active" | "retired";
  /** Family (docs/supplies-section-full-review.md S1). Missing before the server round → treated as workshop. */
  family?: string;
  /** Active jobs listing it in May need. */
  usedOnJobs: number;
  /** Times mechanics ticked it while logging, and when last (S7). */
  loggedCount?: number;
  lastLoggedAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  createdByName?: string | null;
  updatedByName?: string | null;
};

export type Unit = { id: string; code: string; labelOne: string; labelMany: string };

export type JobSection = {
  id: string;
  sectionGroupId: string;
  groupId: string;
  code: string;
  name: string;
  description: string;
  iconKey: string;
  sortOrder: number;
  /** Ordered job ids (may include jobs whose home group is another group). */
  jobIds: string[];
};

export type JobSectionGroup = {
  id: string;
  groupId: string;
  code: string;
  name: string;
  sortOrder: number;
  sections: JobSection[];
};

export type JobsPayload = {
  groups: JobGroup[];
  sectionGroups: JobSectionGroup[];
  jobs: Job[];
  /** Every supply (active + retired), by name. */
  supplies: Supply[];
  /** Active units, in order. */
  units: Unit[];
  /** Look-alike job pairs (Screen 11), minus the ones marked "They're different". */
  lookAlikes: LookAlikePair[];
};

export type LookAlikePair = { aId: string; bId: string };

function headers(token: string, json = true): HeadersInit {
  const h: Record<string, string> = { Authorization: `Bearer ${token}`, apikey: publicAnonKey };
  if (json) h["Content-Type"] = "application/json";
  return h;
}

async function call<T>(token: string, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${OPS}${path}`, {
    ...init,
    headers: headers(token, Boolean(init?.body)),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
    throw new Error(body.message || body.error || `HTTP ${res.status}`);
  }
  return (await res.json().catch(() => ({}))) as T;
}

const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) });

function normalizeJobsPayload(raw: JobsPayload): JobsPayload {
  return {
    groups: raw.groups ?? [],
    sectionGroups: (raw.sectionGroups ?? []).map((sg) => ({
      ...sg,
      sections: (sg.sections ?? []).map((s) => ({ ...s, jobIds: s.jobIds ?? [] })),
    })),
    jobs: (raw.jobs ?? []).map((j) => ({ ...j, items: j.items ?? [], alsoCalled: j.alsoCalled ?? [], alsoCalledBuiltIn: j.alsoCalledBuiltIn ?? [] })),
    supplies: raw.supplies ?? [],
    units: raw.units ?? [],
    lookAlikes: raw.lookAlikes ?? [],
  };
}

// V2
export const fetchJobs = async (token: string) =>
  normalizeJobsPayload(await call<JobsPayload>(token, "/admin/maintenance/jobs"));

// V3
export type JobInput = {
  name: string;
  homeGroupId: string;
  isPart: boolean;
  defaultAction: JobAction;
  description: string;
  iconKey: string;
  /** Empty = the apps use the name. */
  plainName?: string;
  quickJobEligible?: boolean;
  recordsFindings?: boolean;
};
export const createJob = (token: string, input: JobInput) =>
  call<{ item: Job }>(token, "/admin/maintenance/jobs", { method: "POST", ...json(input) });
/** Fit fields: key missing = leave as is; null = same as group; array = that list. */
export type JobFitInput = { fitsPowertrains?: string[] | null; fitsFuels?: string[] | null; isHighVoltage?: boolean };
export const updateJob = (token: string, id: string, input: Partial<JobInput> & JobFitInput) =>
  call<{ item: Job }>(token, `/admin/maintenance/jobs/${id}`, { method: "PATCH", ...json(input) });

/** Screen 11: "They're different — don't show this pair again". */
/** Compare "Same job — keep this one": fromId becomes another name for intoId and retires. */
export const mergeJobInto = (token: string, fromId: string, intoId: string) =>
  call<{ mergeId: string; moved: number; skipped: number; aliasAdded?: boolean }>(token, `/admin/maintenance/jobs/${fromId}/merge-into`, {
    method: "POST",
    ...json({ intoId }),
  });

export const undoJobMerge = (token: string, mergeId: string) =>
  call<{ movedBack: number }>(token, `/admin/maintenance/jobs/merges/${mergeId}/undo`, { method: "POST", ...json({}) });

export type JobNames = { alsoCalled: string[]; alsoCalledBuiltIn?: string[] };

export const addAlsoCalled = (token: string, jobId: string, term: string) =>
  call<JobNames>(token, `/admin/maintenance/jobs/${jobId}/also-called`, { method: "POST", ...json({ term }) });

export const removeAlsoCalled = (token: string, jobId: string, term: string) =>
  call<JobNames>(token, `/admin/maintenance/jobs/${jobId}/also-called/remove`, { method: "POST", ...json({ term }) });

export const dismissLookAlike = (token: string, aId: string, bId: string) =>
  call<{ success: true }>(token, "/admin/maintenance/jobs/look-alikes/dismiss", { method: "POST", ...json({ aId, bId }) });

// V5
export const retireJob = (token: string, id: string) =>
  call<{ removedFromSections: number; removedLinks: number; hiddenFromMayNeed?: number }>(token, `/admin/maintenance/jobs/${id}/retire`, {
    method: "POST",
  });
export const restoreJob = (token: string, id: string) =>
  call<{ item: Job }>(token, `/admin/maintenance/jobs/${id}/restore`, { method: "POST" });

// V4 — section groups
export const createSectionGroup = (token: string, groupId: string, name: string) =>
  call(token, "/admin/maintenance/section-groups", { method: "POST", ...json({ groupId, name }) });
export const renameSectionGroup = (token: string, id: string, name: string) =>
  call(token, `/admin/maintenance/section-groups/${id}`, { method: "PATCH", ...json({ name }) });
export const deleteSectionGroup = (token: string, id: string) =>
  call(token, `/admin/maintenance/section-groups/${id}`, { method: "DELETE" });
/** Saves the full order of section groups in one group (server renumbers 10, 20, 30…). */
export const reorderSectionGroups = (token: string, groupId: string, orderedIds: string[]) =>
  call(token, "/admin/maintenance/section-groups/order", { method: "PUT", ...json({ groupId, orderedIds }) });

// V4 — sections
export type SectionInput = { name: string; description: string; iconKey: string };
export const createSection = (token: string, sectionGroupId: string, input: SectionInput) =>
  call(token, "/admin/maintenance/sections", { method: "POST", ...json({ sectionGroupId, ...input }) });
export const updateSection = (token: string, id: string, input: Partial<SectionInput>) =>
  call(token, `/admin/maintenance/sections/${id}`, { method: "PATCH", ...json(input) });
export const deleteSection = (token: string, id: string) =>
  call(token, `/admin/maintenance/sections/${id}`, { method: "DELETE" });
export const reorderSections = (token: string, sectionGroupId: string, orderedIds: string[]) =>
  call(token, "/admin/maintenance/sections/order", { method: "PUT", ...json({ sectionGroupId, orderedIds }) });
/** Sets the full ordered job list of a section (server renumbers and enforces once-per-group). */
export const setSectionJobs = (token: string, sectionId: string, jobIds: string[]) =>
  call(token, `/admin/maintenance/sections/${sectionId}/members`, { method: "PUT", ...json({ jobIds }) });

// V6
export const addAlsoDo = (token: string, fromJobId: string, toJobId: string, note: string) =>
  call(token, "/admin/maintenance/job-relations", { method: "POST", ...json({ fromJobId, toJobId, note }) });
export const removeAlsoDo = (token: string, relationId: string) =>
  call(token, `/admin/maintenance/job-relations/${relationId}`, { method: "DELETE" });

// Service items (S1) — May-need links
export type MayNeedInput = {
  jobId: string;
  kind: "part_type" | "supply";
  itemId: string;
  need: ItemNeed;
  qtyHint?: number | null;
  note?: string | null;
};
export const addMayNeed = (token: string, input: MayNeedInput) =>
  call<{ item: MayNeedItem }>(token, "/admin/maintenance/job-items", { method: "POST", ...json(input) });
export const updateMayNeed = (
  token: string,
  linkId: string,
  patch: { need?: ItemNeed; qtyHint?: number | null; note?: string | null },
) => call<{ item: MayNeedItem }>(token, `/admin/maintenance/job-items/${linkId}`, { method: "PATCH", ...json(patch) });
export const removeMayNeed = (token: string, linkId: string) =>
  call<{ success: true }>(token, `/admin/maintenance/job-items/${linkId}/remove`, { method: "POST" });
/** Saves the full order of a job's active May-need links (server renumbers 10, 20, 30…). */
export const reorderMayNeed = (token: string, jobId: string, orderedIds: string[]) =>
  call<{ success: true }>(token, `/admin/maintenance/jobs/${jobId}/items/order`, { method: "PUT", ...json({ orderedIds }) });

// Service items (S1) — supplies
export type SupplyInput = { name: string; description: string; unitId: string; iconKey: string; family: string };
export const fetchSupplies = (token: string, status: "active" | "retired") =>
  call<{ items: Supply[] }>(token, `/admin/maintenance/supplies?status=${status}`);
export const createSupply = (token: string, input: SupplyInput) =>
  call<{ item: Supply }>(token, "/admin/maintenance/supplies", { method: "POST", ...json(input) });
export const updateSupply = (token: string, id: string, input: Partial<SupplyInput>) =>
  call<{ item: Supply }>(token, `/admin/maintenance/supplies/${id}`, { method: "PATCH", ...json(input) });
export const retireSupply = (token: string, id: string) =>
  call<{ item: Supply; hiddenFromJobs: number }>(token, `/admin/maintenance/supplies/${id}/retire`, { method: "POST" });
export const restoreSupply = (token: string, id: string) =>
  call<{ item: Supply }>(token, `/admin/maintenance/supplies/${id}/restore`, { method: "POST" });

// Powertrain job fit (S1 routes)
export const updateGroupFits = (
  token: string,
  id: string,
  input: { fitsPowertrains?: string[] | null; fitsFuels?: string[] | null },
) =>
  call<{ item: { id: string; fitsPowertrains: string[] | null; fitsFuels: string[] | null } }>(
    token,
    `/admin/maintenance/groups/${id}/fits`,
    { method: "PATCH", ...json(input) },
  );

export type FitOverrides = { fits_powertrains?: string[] | null; fits_fuels?: string[] | null };
export type FitCount = { fits: number; unknown: number; total: number };

const overridesQuery = (o: FitOverrides | null) => (o ? `overrides=${encodeURIComponent(JSON.stringify(o))}` : "");

/** "Fits N of T car models": one DB count (job_fit_count) with the unsaved choices as overrides. */
export const fetchFitCount = (token: string, jobId: string, overrides: FitOverrides | null, signal?: AbortSignal) => {
  const q = overridesQuery(overrides);
  return call<FitCount>(token, `/admin/maintenance/jobs/${jobId}/fit-count${q ? `?${q}` : ""}`, { signal });
};

export type FitModel = {
  vehicleCatalogId: string;
  make: string;
  model: string;
  yearFrom: number | null;
  yearTo: number | null;
  powertrain: string | null;
  fuel: string | null;
};

/** "See which": the matching models (same rule and overrides as the count). */
export const fetchFitModels = (token: string, jobId: string, overrides: FitOverrides | null, limit = 200) => {
  const q = overridesQuery(overrides);
  return call<{ items: FitModel[] }>(token, `/admin/maintenance/jobs/${jobId}/fit-models?limit=${limit}${q ? `&${q}` : ""}`);
};
