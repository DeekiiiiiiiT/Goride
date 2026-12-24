import { API_ENDPOINTS } from "../../../services/apiConfig";
import { supabase } from "../../../utils/supabase/client";

/** The JAA list (docs/plans/dominion-jaa.md §8). Kept apart from Roam's own stations and prices. */
export type JaaStatus = "todo" | "have" | "added" | "skipped";
export type JaaBadge = "yours" | "maybe" | "new" | "shared" | "gone";
export type JaaState = "filling" | "real" | "old" | "check" | "unused" | "not_linked";
export type SkipReason = "duplicate_listing" | "closed" | "not_a_station" | "other";

export type JaaOverview = {
  counts: Record<JaaStatus, number>;
  batch: { uploaded_at: string | null; newest_price_date: string | null; row_count: number; site_count: number } | null;
  /** The newest JAA price is from before this Petrojam week, or there is no file yet. */
  due: boolean;
  pull: JaaPullState | null;
};
export type JaaLogin = "none" | "unchecked" | "ok" | "refused";
export type JaaPullState = {
  login: JaaLogin;
  schedule_on: boolean;
  /** 0 is Sunday. */
  days: number[];
  at_time: string;
  skip_fuels: string[];
  last: { run: string; outcome: "running" | "saved" | "same" | "held" | "failed"; message: string | null; at: string; by_schedule: boolean; result: JaaUpload | null } | null;
};
export type JaaPulled = { run?: string; outcome: "saved" | "same" | "held" | "failed"; message: string | null; result: JaaUpload | null };
export type JaaSettings = {
  username: string | null;
  login_state: JaaLogin;
  login_at: string | null;
  schedule_on: boolean;
  days: number[];
  at_time: string;
  skip_fuels: string[];
  skip_parishes: string[];
  skip_companies: string[];
  tell_failed: boolean;
  fuels: string[];
  parishes: string[];
  companies: string[];
};
export type JaaRow = { id: string; station_name: string; company: string; address: string | null; parish: string | null; status: JaaStatus; badge: JaaBadge | null; listed: boolean; fuels: string[] };
export type JaaList = { total: number; ids: string[]; rows: JaaRow[]; parishes: string[]; companies: string[]; page: number; pageSize: number };
export type JaaMatch = { id: string; name: string; address: string | null; parish: string | null; brand: string | null; strong: boolean; reason: string; taken_by: string | null };
export type JaaSite = {
  id: string;
  station_name: string;
  company: string;
  address: string | null;
  parish: string | null;
  has_number: boolean;
  street: string | null;
  brand: { id: string; name: string } | null;
  status: JaaStatus;
  badge: JaaBadge | null;
  listed: boolean;
  uploaded_at: string | null;
  prices: { fuel: string; grade: string | null; price: number; date: string }[];
  matches: JaaMatch[];
  shared_with: string[];
  was: { id: string; station_name: string; address: string | null } | null;
  place: { id: string; name: string; status: string } | null;
  skipped_reason: SkipReason | null;
  skipped_note: string | null;
  decided_at: string | null;
  decided_by_name: string | null;
};
export type JaaPriceRow = {
  site_id: string;
  station_name: string;
  jaa_parish: string | null;
  place_id: string | null;
  place_name: string | null;
  fuel_label: string;
  grade: string | null;
  price: number;
  price_date: string;
  state: JaaState;
  why: string | null;
  our_price: number | null;
  our_live: boolean;
};
export type JaaPriceList = { total: number; counts: Record<JaaState, number>; parishes: string[]; rows: JaaPriceRow[]; page: number; pageSize: number };
export type JaaPlacePrice = { site_id: string; grade: string; price: number; price_date: string; state: JaaState; why: string | null };
/** What's in a file. "same": it's the one already in. "used_before": an earlier one. Both save nothing. */
export type JaaUpload = {
  outcome: "ready" | "saved" | "same" | "used_before";
  stations?: number;
  prices?: number;
  newest_price_date?: string;
  this_week?: number;
  new_stations?: string[];
  gone_stations?: string[];
  unknown_fuels?: string[];
};

export type StationQuery = { status: string; q: string; parish: string; company: string; sort: string; badge: string; p: number };
export type PriceQuery = { fuel: string; state: string; q: string; parish: string; p: number };

async function ask(path: string, init: RequestInit | undefined, fallback: string): Promise<Response> {
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  let res: Response;
  try {
    res = await fetch(`${API_ENDPOINTS.explorer}/admin/jaa/${path}`, {
      ...init,
      headers: { Authorization: token ? `Bearer ${token}` : "", ...(init?.body ? { "Content-Type": "application/json" } : {}) },
    });
  } catch {
    throw new Error(fallback);
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
    throw new Error(body.error || body.message || fallback);
  }
  return res;
}
const get = async <T,>(path: string, fallback: string) => (await ask(path, undefined, fallback)).json() as Promise<T>;
const send = async <T,>(method: string, path: string, body: unknown, fallback: string) =>
  (await ask(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, fallback)).json() as Promise<T>;
const post = async <T,>(path: string, body: unknown, fallback: string) => (await ask(path, { method: "POST", body: JSON.stringify(body) }, fallback)).json() as Promise<T>;
const query = (o: Record<string, string | number>) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== "" && v !== 1) q.set(k, String(v));
  return q.toString();
};

export const getOverview = () => get<JaaOverview>("overview", "Couldn't load the JAA list.");
export const getStations = (s: StationQuery) => get<JaaList>(`stations?${query({ ...s, status: s.status === "all" ? "" : s.status })}`, "Couldn't load the JAA list.");
export const getSite = async (id: string) => (await get<{ site: JaaSite }>(`stations/${encodeURIComponent(id)}`, "Couldn't load this station.")).site;
export const getPrices = (s: PriceQuery) => get<JaaPriceList>(`prices?${query(s)}`, "Couldn't load JAA prices.");
export const getPlacePrices = async (placeId: string) => (await get<{ items: JaaPlacePrice[] }>(`place/${encodeURIComponent(placeId)}/prices`, "Couldn't load JAA prices.")).items;
export const exportPrices = async (s: PriceQuery) => (await ask(`prices/export?${query({ ...s, p: 1 })}`, undefined, "Couldn't export. Nothing was changed.")).blob();
/** save false: only checks the file and says what's in it. */
export const uploadReport = (fileName: string, csv: string, save: boolean) =>
  post<JaaUpload>("upload", { fileName, csv, save }, save ? "Couldn't save the file. Try again: the same file is never saved twice." : "Couldn't check the file. Nothing was changed.");
/** Roam's server signs in to JAA with the saved login; about 20 seconds. */
export const pullPrices = () => post<JaaPulled>("pull", {}, "Couldn't get the prices. Refresh the page to see if they came in.");
export const answerHeld = (run: string, save: boolean) => post<JaaUpload>("pull/held", { run, save }, "Couldn't save. Nothing was changed.");
export const getSettings = () => get<JaaSettings>("settings", "Couldn't load JAA settings.");
export const saveSettings = (s: Pick<JaaSettings, "schedule_on" | "days" | "at_time" | "skip_fuels" | "skip_parishes" | "skip_companies" | "tell_failed">) =>
  send<{ ok: true }>("PUT", "settings", s, "Couldn't save. Nothing was changed.");
export const saveLogin = (username: string, password: string) => send<{ ok: true }>("PUT", "login", { username, password }, "Couldn't save the login. Nothing was changed.");
export const forgetLogin = () => send<{ ok: true }>("DELETE", "login", undefined, "Couldn't remove the login. Nothing was changed.");
export const linkSite = (id: string, placeId: string) => post<{ ok: true }>(`stations/${id}/link`, { placeId }, "Couldn't save. Nothing was changed.");
export const skipSite = (id: string, reason: SkipReason, note: string) => post<{ ok: true }>(`stations/${id}/skip`, { reason, note }, "Couldn't skip. Nothing was changed.");
export const sameSite = (id: string, siteId: string) => post<{ ok: true }>(`stations/${id}/same-as`, { siteId }, "Couldn't save. Nothing was changed.");
export const undoSite = (id: string) => post<{ ok: true }>(`stations/${id}/undo`, {}, "Couldn't undo. Nothing was changed.");
export const addSite = (id: string, body: { name: string; brandId: string; address: string | null; parish: string | null; lat: number; lng: number; pinChecked: boolean; reason: string }) =>
  post<{ ok: true; place_id: string }>(`stations/${id}/add`, body, "Couldn't add the station. Nothing was changed.");

/** Match up (§18): our verified stations, each with JAA's equivalent beside it. */
export type MatchGroup = "same" | "maybe" | "none" | "done";
export type MatchOffer = {
  id: string;
  station_name: string;
  address: string | null;
  parish: string | null;
  street_no: string | null;
  street: string | null;
  brand: string;
  /** null: nothing to compare. */
  same_brand: boolean | null;
  same_number: boolean | null;
  same_street: boolean | null;
  same_parish: boolean | null;
  prices: { fuel: string; grade: string | null; price: number; date: string }[];
  reason?: string;
  sure?: boolean;
};
export type MatchRow = {
  id: string;
  name: string;
  brand: string | null;
  address: string | null;
  parish: string | null;
  lat: number | null;
  lng: number | null;
  group: MatchGroup;
  offers: MatchOffer[];
  /** JAA stations still on the list that were answered "not this one". */
  said_no: number;
  /** It was matched to this one, which JAA no longer lists. */
  was: string | null;
  answer: { matched: boolean; site_name: string | null; site_address: string | null; added: boolean; by: string | null; at: string | null } | null;
};
export type MatchList = { read: boolean; others: number; rows: MatchRow[] };
export const getMatches = () => get<MatchList>("match", "Couldn't load your stations.");
export const searchMatches = (place: string, o: { q: string; brand: boolean; parish: boolean }) =>
  get<{ total: number; rows: MatchOffer[] }>(`match/${encodeURIComponent(place)}/search?${new URLSearchParams({ q: o.q, brand: o.brand ? "1" : "0", parish: o.parish ? "1" : "0" })}`, "Couldn't search JAA's list.");
/** sameAddress: ticked together, so the server checks that each address is still the same. */
export const saveMatches = (pairs: { place: string; site: string }[], sameAddress = false) =>
  post<{ matched: number; failed: { place: string; message: string }[] }>("match", { pairs, sameAddress }, "Couldn't save. Refresh the page to see what was matched.");
export const matchAct = (place: string, action: "no" | "again" | "not-listed" | "undo", sites: string[] = []) =>
  post<{ ok: true }>(`match/${encodeURIComponent(place)}/${action}`, { sites }, "Couldn't save. Nothing was changed.");
