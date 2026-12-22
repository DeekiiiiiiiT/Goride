import { API_ENDPOINTS } from "../../../services/apiConfig";
import { supabase } from "../../../utils/supabase/client";

/** Fill counts for one station (counts only: no driver, company, car, amount or litres). */
export type StationFills = {
  total: number;
  last_fill_at: string | null;
  weeks: { week: string; fills: number }[];
  open_check: { id: string; why: string; waiting: number } | null;
};

async function authHeader() {
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  return { Authorization: token ? `Bearer ${token}` : "" };
}

async function readJson(response: Response) {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "The station register did not answer.");
  return body;
}

export async function getStationFills(id: string): Promise<StationFills> {
  const response = await fetch(`${API_ENDPOINTS.explorer}/admin/register/${encodeURIComponent(id)}/fills`, { headers: await authHeader() });
  return readJson(response) as Promise<StationFills>;
}

/** Merges `dropId` into `keepId` (places.merge_place moves aliases, amenities, prices, checks and fill links). */
export async function mergeStations(keepId: string, dropId: string, reason: string): Promise<{ ok: boolean; keep: string }> {
  const response = await fetch(`${API_ENDPOINTS.explorer}/admin/register/${encodeURIComponent(keepId)}/merge`, {
    method: "POST",
    headers: { ...(await authHeader()), "Content-Type": "application/json" },
    body: JSON.stringify({ keep: keepId, drop: dropId, reason }),
  });
  return readJson(response);
}
