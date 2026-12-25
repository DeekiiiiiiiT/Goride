import { API_ENDPOINTS } from "../../../services/apiConfig";
import { publicAnonKey } from "../../../utils/supabase/info";

const OPS = API_ENDPOINTS.fleetOps;

function headers(token: string, json = true): HeadersInit {
  const h: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    apikey: publicAnonKey,
  };
  if (json) h["Content-Type"] = "application/json";
  return h;
}

/** No reason came back (a restart, a timeout): the change may or may not have been made. */
const NO_ANSWER = "The server didn't answer. Check if it saved, then try again.";
async function parseErr(res: Response): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
  return body.message || body.error || NO_ANSWER;
}

export type MaintenanceRule = Record<string, unknown> & {
  id: string;
  task_name: string;
  task_code?: string | null;
  template_scope: string;
  component_id: string;
  interval_km?: number | null;
  interval_months?: number | null;
  status: string;
  source_type?: string;
  confidence?: string;
  vehicle_catalog_id?: string | null;
  platform_id?: string | null;
  engine_family_id?: string | null;
  description?: string | null;
  fleet_tip?: string | null;
  overdue_effect?: string | null;
  /** Plain names from the server, so no screen shows a code. */
  model_card?: ModelCard | null;
  engine_name?: string | null;
  manual_title?: string | null;
  manual_market?: string | null;
  printed_page?: number | null;
};

/** A model as the screens show it. */
export type ModelCard = {
  make: string | null;
  model: string | null;
  name: string;
  drivetrain: string | null;
  year_from: number | null;
  year_to: number | null;
  also: string[];
  car_id: string | null;
  body_type: string | null;
};

export type SchedulePart = {
  id: string;
  name: string;
  code: string | null;
  area_id: string | null;
  area_name: string | null;
  area_code: string | null;
  group: "scheduled" | "as_needed" | "none";
  own_rules: number;
  own_models: number;
  not_live: number;
  sources: string[];
  confidences: string[];
  everyone: {
    rule_id: string;
    interval_km: number | null;
    interval_months: number | null;
    severe_interval_km: number | null;
    severe_interval_months: number | null;
    source_type: string;
    confidence: string;
  } | null;
};
export type ScheduleModel = ModelCard & { platform_id: string; parts: number; schedules: number; last_changed_at: string | null };
export type ScheduleOverview = { parts: SchedulePart[]; models: ScheduleModel[]; review: { pairs: number; requests: number; checking: number } };

export type CarScheduleItem = {
  component_id: string;
  component_name: string;
  component_code: string | null;
  area_id: string | null;
  area_name: string | null;
  area_code: string | null;
  rule_id: string;
  template_scope: string;
  status: string;
  interval_km: number | null;
  interval_months: number | null;
  hard_km: number | null;
  hard_months: number | null;
  hard_use: "sooner" | "same" | "only" | null;
  source_type: string;
  confidence: string | null;
  manual_id: string | null;
  manual_title: string | null;
  evidence_page: number | null;
  printed_page: number | null;
  only_for: string | null;
  everyone_km: number | null;
  everyone_months: number | null;
};
export type CarSchedule = {
  catalog: Record<string, unknown> & { id: string };
  items: CarScheduleItem[];
  not_on_car: Array<{ component_id: string; component_name: string; component_code: string | null; reason: string }>;
};

export type MaintenanceHealthResponse = {
  lastCheckedAt: string;
  rows: { key: string; label: string; count: number; detail?: string; page?: string }[];
  fleetCarsUsingSchedules: number;
  sourceCounts: { maker_manual: number; part_maker: number; roam_policy: number };
};

export async function fetchScheduleOverview(token: string): Promise<ScheduleOverview> {
  const res = await fetch(`${OPS}/admin/maintenance/overview`, { headers: headers(token, false) });
  if (!res.ok) throw new Error(await parseErr(res));
  return res.json() as Promise<ScheduleOverview>;
}

export async function fetchMaintenanceGovernanceFlag(token: string): Promise<boolean> {
  const res = await fetch(`${OPS}/admin/platform-feature-flags/maintenance_master_governance`, {
    headers: headers(token, false),
  });
  if (!res.ok) return false;
  const body = (await res.json()) as { enabled?: boolean };
  return body.enabled === true;
}

export async function fetchMaintenanceRules(token: string): Promise<MaintenanceRule[]> {
  const res = await fetch(`${OPS}/admin/maintenance/rules`, { headers: headers(token, false) });
  if (!res.ok) throw new Error(await parseErr(res));
  const body = (await res.json()) as { items?: MaintenanceRule[] };
  return body.items || [];
}

export async function fetchMaintenanceCategories(token: string, kind?: string) {
  const q = kind ? `?kind=${encodeURIComponent(kind)}` : "";
  const res = await fetch(`${OPS}/admin/maintenance-categories${q}`, {
    headers: headers(token, false),
  });
  if (!res.ok) throw new Error(await parseErr(res));
  const body = (await res.json()) as { items?: Record<string, unknown>[] };
  return body.items || [];
}

export async function fetchAllMaintenanceCategories(token: string) {
  return fetchMaintenanceCategories(token);
}

export type ReviewList = { conflicts: Record<string, unknown>[]; proposals: Record<string, unknown>[]; checking: MaintenanceRule[] };
export async function fetchReviewList(token: string) {
  const res = await fetch(`${OPS}/admin/maintenance/review-list`, { headers: headers(token, false) });
  if (!res.ok) throw new Error(await parseErr(res));
  return res.json() as Promise<ReviewList>;
}

export async function fetchMaintenanceHealth(token: string): Promise<MaintenanceHealthResponse> {
  const res = await fetch(`${OPS}/admin/maintenance/health`, { headers: headers(token, false) });
  if (!res.ok) throw new Error(await parseErr(res));
  return res.json() as Promise<MaintenanceHealthResponse>;
}

/** Everything one car needs, normal and hard use. The server picks; the screen only shows. */
export async function fetchCarSchedule(token: string, catalogId: string): Promise<CarSchedule> {
  const res = await fetch(`${OPS}/admin/maintenance/preview?car=${encodeURIComponent(catalogId)}`, { headers: headers(token, false) });
  if (!res.ok) throw new Error(await parseErr(res));
  return res.json() as Promise<CarSchedule>;
}

export async function createMaintenanceRule(token: string, payload: Record<string, unknown>) {
  const res = await fetch(`${OPS}/admin/maintenance/rules`, {
    method: "POST",
    headers: headers(token),
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error || NO_ANSWER);
  return body as { item: MaintenanceRule; proposal?: unknown };
}

export async function patchMaintenanceRule(token: string, id: string, payload: Record<string, unknown>) {
  const res = await fetch(`${OPS}/admin/maintenance/rules/${id}`, {
    method: "PATCH",
    headers: headers(token),
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((body as { error?: string }).error || NO_ANSWER);
  }
  return body as { item: MaintenanceRule; impact?: Record<string, unknown>; proposal?: unknown };
}

export async function retireMaintenanceRule(token: string, id: string) {
  const res = await fetch(`${OPS}/admin/maintenance/rules/${id}/retire`, {
    method: "POST",
    headers: headers(token),
    body: JSON.stringify({}),
  });
  if (!res.ok) throw new Error(await parseErr(res));
  return res.json() as Promise<{ item?: MaintenanceRule; proposal?: unknown }>;
}

export async function resolveConflict(token: string, conflictId: string, pickRuleId: string) {
  const res = await fetch(`${OPS}/admin/maintenance/conflicts/${conflictId}/resolve`, {
    method: "POST",
    headers: headers(token),
    body: JSON.stringify({ pick: pickRuleId }),
  });
  if (!res.ok) throw new Error(await parseErr(res));
  return res.json();
}

export async function retireBothConflictRules(token: string, conflictId: string) {
  const res = await fetch(`${OPS}/admin/maintenance/conflicts/${conflictId}/retire-both`, {
    method: "POST",
    headers: headers(token),
    body: JSON.stringify({}),
  });
  if (!res.ok) throw new Error(await parseErr(res));
  return res.json();
}

export async function loadRoamPolicyStarter(token: string) {
  const res = await fetch(`${OPS}/admin/maintenance/rules/load-roam-policy-starter`, {
    method: "POST",
    headers: headers(token),
    body: JSON.stringify({}),
  });
  if (!res.ok) throw new Error(await parseErr(res));
  return res.json() as Promise<{ created: string[]; skipped: string[]; unmatched: string[] }>;
}

export function historyExportUrl(): string {
  return `${OPS}/admin/maintenance/history/export.csv`;
}

export function carScheduleExportUrl(catalogId: string, hard: boolean): string {
  return `${OPS}/admin/maintenance/preview/export.csv?car=${encodeURIComponent(catalogId)}${hard ? "&hard=1" : ""}`;
}

export async function downloadCsv(url: string, token: string, filename: string) {
  const res = await fetch(url, { headers: headers(token, false) });
  if (!res.ok) throw new Error(await parseErr(res));
  const blob = await res.blob();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** History across jobs, sections, also-do links and schedules (V8). kind: all | jobs | sections | links | schedules. */
export async function fetchMaintenanceHistoryKind(token: string, kind: string) {
  const res = await fetch(`${OPS}/admin/maintenance/history?kind=${encodeURIComponent(kind)}`, {
    headers: headers(token, false),
  });
  if (!res.ok) throw new Error(await parseErr(res));
  const body = (await res.json()) as { items?: Record<string, unknown>[] };
  return body.items || [];
}

export async function approveProposal(token: string, id: string) {
  const res = await fetch(`${OPS}/admin/maintenance/proposals/${id}/approve`, { method: "POST", headers: headers(token) });
  if (!res.ok) throw new Error(await parseErr(res));
  return res.json() as Promise<{ success: true; /** What the schedule became: a second one for the same cars waits in Review. */ status?: string | null }>;
}

export async function rejectProposal(token: string, id: string, note: string) {
  const res = await fetch(`${OPS}/admin/maintenance/proposals/${id}/reject`, {
    method: "POST",
    headers: headers(token),
    body: JSON.stringify({ note }),
  });
  if (!res.ok) throw new Error(await parseErr(res));
}

/** Step 16e: the limits that decide hard use each night (distance against the average-use baseline). */
export type HardUsePolicy = {
  baseline_km_per_year: number;
  high_use_multiple: number;
  window_days: number;
  min_span_days: number;
  short_trip_km: number;
  short_trip_share: number;
  min_trips: number;
  clear_days: number;
  kept_normal_days: number;
  kept_hard_days: number;
  updated_at?: string;
  updated_by?: string | null;
};

export type HardUsePolicyLogRow = {
  changed_at: string;
  changed_by: string | null;
  changed_by_label?: string;
  before_json: Partial<HardUsePolicy> | null;
  after_json: Partial<HardUsePolicy> | null;
};

export async function fetchHardUsePolicy(token: string): Promise<{ policy: HardUsePolicy | null; log: HardUsePolicyLogRow[] }> {
  const res = await fetch(`${OPS}/admin/maintenance/hard-use-policy`, { headers: headers(token, false) });
  if (!res.ok) throw new Error(await parseErr(res));
  return res.json();
}

export async function saveHardUsePolicy(token: string, patch: Partial<HardUsePolicy>): Promise<HardUsePolicy> {
  const res = await fetch(`${OPS}/admin/maintenance/hard-use-policy`, {
    method: "PUT",
    headers: headers(token),
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error(await parseErr(res));
  const body = (await res.json()) as { policy: HardUsePolicy };
  return body.policy;
}
