/**
 * Prices (plan §5.5): every call to the Dominion server's /admin/prices routes.
 * Nothing here carries an amount, litres, driver, company or car: reporters are short codes.
 */
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { API_ENDPOINTS } from "../../../services/apiConfig";
import { supabase } from "../../../utils/supabase/client";

export type PricesTab = "review" | "waiting" | "published" | "reporters" | "settings";
export const PRICE_TABS: { id: PricesTab; label: string; owner?: boolean }[] = [
  { id: "review", label: "To review" },
  { id: "waiting", label: "Waiting on station" },
  { id: "published", label: "Published" },
  { id: "reporters", label: "Reporters" },
  { id: "settings", label: "Settings", owner: true },
];

export type PriceBoard = {
  avg_live: Partial<Record<string, number>>;
  live: number;
  benchmark: Partial<Record<string, number | null>>;
  counts: { review: number; waiting: number };
};

export type ReviewRow = {
  source: "fleet" | "plug";
  report_id: string;
  reasons: string[];
  checked_at: string;
  reported_at: string;
  place_id: string | null;
  place_name: string | null;
  place_status: string | null;
  brand_name: string | null;
  parish_name: string | null;
  grade: string;
  price_per_litre: number;
  benchmark: number | null;
  last_published: number | null;
  trust: number | null;
  reporter_reports: number | null;
  reporter_code: string | null;
  photo: string | null;
};
export type ReviewFilters = { source: string; reason: string; grade: string; parish: string; q: string; page: number };
export type ReviewList = { total: number; parishes: { pcode: string; name: string }[]; items: ReviewRow[]; page: number; pageSize: number };

export type WaitingGroup = {
  key: string;
  check_id: string | null;
  why: string | null;
  place_id: string | null;
  place_status: string | null;
  name: string;
  reports: { source: string; report_id: string; grade: string; price_per_litre: number; reported_at: string }[];
};

export type PublishedRow = {
  place_id: string;
  place_name: string;
  brand_name: string | null;
  parish_name: string | null;
  grade: string;
  price_per_litre: number;
  confidence: string | null;
  report_count: number | null;
  valid_until: string | null;
  observed_at: string | null;
  outdated: boolean;
  live: boolean;
};
export type PublishedFilters = { grade: string; confidence: string; outdated: boolean; q: string; page: number };
export type PublishedList = { total: number; items: PublishedRow[]; page: number; pageSize: number };

export type PriceHistory = {
  place_id: string;
  place_name: string;
  parish_name: string | null;
  grade: string;
  current: { price_per_litre: number; confidence: string | null; report_count: number | null; valid_until: string | null; outdated: boolean; live: boolean } | null;
  weeks: { week: string; price: number | null; benchmark: number | null }[];
  reports: { reported_at: string; price_per_litre: number; source: string; status: string | null }[];
};

export type Reporter = {
  reporter_code: string;
  source: "fleet" | "plug";
  trust_weight: number;
  reports: number;
  accepted: number;
  owner_rejected: number;
  last_report_at: string | null;
};

export type PriceSettings = {
  bounds_low: number;
  bounds_high: number;
  change_pct: number;
  mad_k: number;
  mad_min_reports: number;
  window_days: number;
  fleet_weight: number;
  plug_weight: number;
  updated_at?: string;
};

async function token() {
  return (await supabase.auth.getSession()).data.session?.access_token ?? "";
}

export async function pricesFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_ENDPOINTS.explorer}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((body as { error?: string }).error || "Couldn't load prices.");
  return body as T;
}

const post = <T,>(path: string, body: unknown) => pricesFetch<T>(path, { method: "POST", body: JSON.stringify(body) });

function qs(params: Record<string, string | number | boolean | undefined>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "" && v !== false) q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : "";
}

export const priceKeys = {
  all: ["prices"] as const,
  board: ["prices", "board"] as const,
  review: (f: ReviewFilters) => ["prices", "review", f] as const,
  waiting: ["prices", "waiting"] as const,
  published: (f: PublishedFilters) => ["prices", "published", f] as const,
  history: (place: string, grade: string) => ["prices", "history", place, grade] as const,
  reporters: ["prices", "reporters"] as const,
  settings: ["prices", "settings"] as const,
};

export const useBoard = () => useQuery({ queryKey: priceKeys.board, queryFn: () => pricesFetch<PriceBoard>("/admin/prices/board"), staleTime: 30_000 });

export const useReview = (f: ReviewFilters) =>
  useQuery({
    queryKey: priceKeys.review(f),
    queryFn: () => pricesFetch<ReviewList>(`/admin/prices/review${qs({ source: f.source, reason: f.reason, grade: f.grade, parish: f.parish, q: f.q, page: f.page > 1 ? f.page : undefined })}`),
    placeholderData: keepPreviousData,
  });

export const useWaiting = () =>
  useQuery({ queryKey: priceKeys.waiting, queryFn: () => pricesFetch<{ total: number; groups: WaitingGroup[] }>("/admin/prices/waiting") });

function publishedQuery(f: PublishedFilters, page?: number) {
  return qs({ grade: f.grade, confidence: f.confidence, outdated: f.outdated ? undefined : "0", q: f.q, page });
}

export const usePublished = (f: PublishedFilters) =>
  useQuery({
    queryKey: priceKeys.published(f),
    queryFn: () => pricesFetch<PublishedList>(`/admin/prices/published${publishedQuery(f, f.page > 1 ? f.page : undefined)}`),
    placeholderData: keepPreviousData,
  });

export const useHistory = (place: string, grade: string) =>
  useQuery({ queryKey: priceKeys.history(place, grade), queryFn: () => pricesFetch<PriceHistory>(`/admin/prices/published/${encodeURIComponent(place)}/${encodeURIComponent(grade)}`) });

export const useReporters = () => useQuery({ queryKey: priceKeys.reporters, queryFn: () => pricesFetch<{ items: Reporter[] }>("/admin/prices/reporters") });

export const useSettings = () =>
  useQuery({ queryKey: priceKeys.settings, queryFn: () => pricesFetch<{ settings: PriceSettings; defaults: PriceSettings }>("/admin/prices/settings") });

export const decide = (row: { source: string; report_id: string }, decision: "approve" | "reject") =>
  post<{ ok: true }>(`/admin/prices/review/${row.source}/${row.report_id}`, { decision });
export const fixPrice = (row: { source: string; report_id: string }, pricePerLitre: number) =>
  post<{ ok: true }>(`/admin/prices/review/${row.source}/${row.report_id}/fix`, { pricePerLitre });
export const setGrade = (row: { source: string; report_id: string }, grade: string) =>
  post<{ ok: true }>(`/admin/prices/review/${row.source}/${row.report_id}/grade`, { grade });
export const bulkReview = (rows: { source: string; report_id: string }[], action: { decision?: "approve" | "reject"; grade?: string }) =>
  post<{ done: number; failed: string[] }>("/admin/prices/review/bulk", { items: rows.map((r) => ({ source: r.source, id: r.report_id })), ...action });
export const resetTrust = (code: string, reason: string) => post<{ trust: number }>(`/admin/prices/reporters/${encodeURIComponent(code)}/reset-trust`, { reason });
export const saveSettings = (s: PriceSettings) => pricesFetch<{ settings: PriceSettings }>("/admin/prices/settings", { method: "PATCH", body: JSON.stringify(s) });
export const recalculateAll = () => post<{ republished: number }>("/admin/prices/recalculate-all", {});

export async function exportPublished(f: PublishedFilters): Promise<void> {
  const response = await fetch(`${API_ENDPOINTS.explorer}/admin/prices/published/export${publishedQuery(f)}`, { headers: { Authorization: `Bearer ${await token()}` } });
  if (!response.ok) throw new Error("Couldn't export. Nothing was changed.");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(await response.blob());
  a.download = "published-prices.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---- Words -------------------------------------------------------------------------------------

export const jmd = (n: number | null | undefined) => (n == null || Number.isNaN(Number(n)) ? "—" : `J$${Number(n).toFixed(2)}`);
export const signed = (n: number) => `${n >= 0 ? "+" : "−"}J$${Math.abs(n).toFixed(2)}`;

const dayFmt = new Intl.DateTimeFormat("en-JM", { timeZone: "America/Jamaica", weekday: "short", day: "numeric", month: "short" });
const timeFmt = new Intl.DateTimeFormat("en-JM", { timeZone: "America/Jamaica", hour: "numeric", minute: "2-digit" });
export const day = (iso: string | null | undefined) => (iso ? dayFmt.format(new Date(iso)).replace(",", "") : "—");
export const dayTime = (iso: string | null | undefined) => (iso ? `${day(iso)}, ${timeFmt.format(new Date(iso))}` : "—");

export const SOURCE_WORD: Record<string, string> = { fleet: "Fleet", plug: "Plug" };
export const CONFIDENCE_WORD: Record<string, string> = { high: "High", medium: "Medium", low: "Low" };

/** Every reason has a word label (plan §5.5). OUT_OF_BOUNDS reads above or below the benchmark band. */
export function reasonWord(code: string, row?: { price_per_litre: number; benchmark: number | null }): string {
  switch (code) {
    case "BIG_CHANGE":
      return "Big change";
    case "UNUSUAL_FOR_STATION":
    case "MAD_OUTLIER":
      return "Unusual for this station";
    case "OUT_OF_BOUNDS":
      return row?.benchmark != null && row.price_per_litre < row.benchmark ? "Below benchmark" : "Outside benchmark band";
    case "GRADE_UNKNOWN":
    case "UNKNOWN_GRADE":
      return "Grade unknown";
    case "DUPLICATE":
      return "Duplicate";
    case "PLACE_NOT_VERIFIED":
      return "Station not verified";
    default:
      return code.replace(/_/g, " ").toLowerCase();
  }
}

export const REASON_TIPS: Record<string, string> = {
  BIG_CHANGE: "More than the Big change setting away from this station's last published price, after the benchmark's own move.",
  UNUSUAL_FOR_STATION: "Far from the other recent reports at this station.",
  OUT_OF_BOUNDS: "Outside the lowest–highest band around the refinery benchmark.",
  GRADE_UNKNOWN: "The report didn't say which fuel. Set the grade and it is checked again.",
  DUPLICATE: "The same reporter sent this price for this station and grade already.",
};

export const REASON_CHOICES = [
  { v: "", l: "All" },
  { v: "BIG_CHANGE", l: "Big change" },
  { v: "UNUSUAL_FOR_STATION", l: "Unusual for this station" },
  { v: "OUT_OF_BOUNDS", l: "Outside benchmark band" },
  { v: "GRADE_UNKNOWN", l: "Grade unknown" },
  { v: "DUPLICATE", l: "Duplicate" },
];
export const GRADE_CHOICES = [
  { v: "", l: "All" },
  { v: "e10_87", l: "Gasolene 87" },
  { v: "e10_90", l: "Gasolene 90" },
  { v: "diesel", l: "Auto diesel" },
  { v: "ulsd", l: "ULSD" },
  { v: "unknown", l: "Grade unknown" },
];
export const REAL_GRADES = GRADE_CHOICES.filter((g) => g.v && g.v !== "unknown");
export const SOURCE_CHOICES = [
  { v: "", l: "All" },
  { v: "fleet", l: "Fleet" },
  { v: "plug", l: "Plug" },
];

/** "Fleet reporter A7" — the short code without its R- prefix. */
export const reporterName = (source: string, code: string | null) => `${SOURCE_WORD[source] ?? source} reporter ${code ? code.replace(/^R-/, "") : "—"}`;
