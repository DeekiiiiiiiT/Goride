// Data fixes (plan §5.4): the work queues and the two writes the fix runner needs beyond a plain station save.
import { API_ENDPOINTS } from "../../../services/apiConfig";
import { supabase } from "../../../utils/supabase/client";

export type FixQueue = "duplicates" | "names" | "pins" | "parish" | "brand";

export const FIX_QUEUES: FixQueue[] = ["pins", "names", "brand", "duplicates", "parish"];

export type FixCandidate = { id: string; name: string; address: string | null; distance_m: number | null; status: string; fill_count: number; lat?: number | null; lng?: number | null };

export type FixRow = {
  id: string;
  name: string;
  address: string | null;
  status: string;
  pin_state: string;
  brand_id: string | null;
  brand_name: string | null;
  parish_name: string | null;
  parish_text: string | null;
  pcode1: string | null;
  lat: number;
  lng: number;
  fill_count: number;
  last_fill_at: string | null;
  candidate?: FixCandidate | null;
  suggested_name?: string | null;
  map_parish?: string | null;
  suggest?: { lat: number; lng: number; fills: number; days: number; spread_m: number; move_m: number | null } | null;
};

export type FixCounts = Record<FixQueue, number>;

export type FixList = { queue: FixQueue; counts: FixCounts; total: number; page: number; pageSize: number; rows: FixRow[] };

async function authHeader() {
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  return { Authorization: token ? `Bearer ${token}` : "" };
}

async function readJson(response: Response, fallback: string) {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((body as { error?: string }).error || fallback);
  return body;
}

export async function fetchFixes(queue: FixQueue, page = 1): Promise<FixList> {
  const query = new URLSearchParams({ queue, page: String(page) });
  const response = await fetch(`${API_ENDPOINTS.explorer}/admin/fixes?${query}`, { headers: await authHeader() });
  return readJson(response, "Couldn't load data fixes.") as Promise<FixList>;
}

/** Remembers that two stations near each other are really two stations, so they stop showing as duplicates. */
export async function notDuplicate(id: string, otherId: string, reason: string) {
  const response = await fetch(`${API_ENDPOINTS.explorer}/admin/register/${encodeURIComponent(id)}/not-duplicate`, {
    method: "POST",
    headers: { ...(await authHeader()), "Content-Type": "application/json" },
    body: JSON.stringify({ otherId, reason }),
  });
  return readJson(response, "Couldn't save. Nothing was changed.");
}

/** Merges `dropId` into `keepId`: everything moves to the kept station (the server's one merge). */
export async function mergeInto(keepId: string, dropId: string, reason: string) {
  const response = await fetch(`${API_ENDPOINTS.explorer}/admin/register/${encodeURIComponent(keepId)}/merge`, {
    method: "POST",
    headers: { ...(await authHeader()), "Content-Type": "application/json" },
    body: JSON.stringify({ keep: keepId, drop: dropId, reason }),
  });
  return readJson(response, "Couldn't merge. Nothing was changed.");
}

/** Which of the two stations to keep: the verified one, else the one with more fills. */
export function keepOf(row: { id: string; status: string; fill_count: number }, other: { id: string; status: string; fill_count: number }) {
  if (row.status === "verified" && other.status !== "verified") return { keep: row.id, drop: other.id };
  if (other.status === "verified" && row.status !== "verified") return { keep: other.id, drop: row.id };
  return other.fill_count > row.fill_count ? { keep: other.id, drop: row.id } : { keep: row.id, drop: other.id };
}
