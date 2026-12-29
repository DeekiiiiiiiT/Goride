import { rememberPictures } from "../look/placeIcons";
import { placesSend, type Taxonomy } from "../placesApi";
import { rememberBrandWords, rememberCountries, type RegisterRow } from "./registerFormat";

export type RegisterSummary = {
  total: number;
  verified: number;
  pending: number;
  pinsChecked: number;
  /** Its pin hasn't been checked by anyone who was there. Only Dominion ever says so. */
  unchecked: number;
  onPlug: number;
  needAttention: number;
  byType?: { type: string; label: string; count: number }[];
};

export type RegisterList = {
  rows: RegisterRow[];
  total: number;
  page: number;
  summary?: RegisterSummary;
};

export type PlaceDetail = {
  place: Record<string, unknown> & {
    id: string;
    name: string;
    place_type: string;
    lat: number | null;
    lng: number | null;
    status: string;
    pin_state: string;
    address: string | null;
    parish: string | null;
    phone: string | null;
    website: string | null;
    plus_code: string | null;
    pcode: string | null;
    geofence_m: number | null;
    origin_app: string | null;
    verified_at: string | null;
    updated_at: string | null;
    brand_id: string | null;
    country: string | null;
    checked_at: string | null;
    hidden_at: string | null;
    hidden_why: "reports" | "staff" | null;
    source?: { name?: string } | { name?: string }[] | null;
    attributes?: Record<string, unknown> | null;
    brand?: { name?: string; logo_url?: string | null } | { name?: string; logo_url?: string | null }[] | null;
    place_facility?: { id: string; facility_type: string; label: string | null }[];
    place_alias?: { id: string; kind: string; raw_value: string | null }[];
  };
  evidence: { id: string; note: string | null; origin_app?: string | null; accuracy_m?: number | null; created_at: string }[];
  history: { action: string; reason: string | null; actor: string | null; created_at: string }[];
  prices: { grade: string; price_per_litre: number; observed_at: string | null }[];
  public: boolean;
  /** The same row the list shows: area names, where it was added and what is left to fix. */
  listed?: RegisterRow | null;
  links?: PlaceLinks | null;
  /** Said to be here, but it is a place of its own: staff say which one, or that it isn't. */
  asked?: Asked[];
};

type Linked = { id: string; name: string; place_type: string; status: string; distance_m?: number };
export type Asked = { facility: string; place_type: string; label: string };
export type PlaceLinks = { at: (Linked & { moved: boolean }) | null; centre: Linked | null; here: (Linked & { brand: string | null; logo: string | null })[]; maybe_at: Host[]; maybe_here: Guest[] };
/** What a form says about where a place is and what is at it (places.save_links). */
export type LinkBody = { at?: string | null; not_at?: string[]; here?: string[]; not_here?: string[]; another?: string[]; new?: { id: string; place_type: string; brand_id: string | null; name: string | null }[]; no?: string[]; lead?: string };

export type ImportCheck = {
  rows: Array<{
    row: number;
    name: string;
    placeType: string;
    parish: string | null;
    errors: string[];
    duplicates: { name?: string }[];
  }>;
  errorCount: number;
  saved: number;
  /** Already on this list from last time. */
  had?: number;
};
export type ListSource = { id: string; name: string } | { name: string; permission: string };
export type Lead = { id: string; place_type: string; name: string | null; address: string | null; lat: number | null; lng: number | null; state: string; place_id: string | null; brand: { id: string; name: string; logo_url: string | null } | null; source: { name: string } | null };

export function registerPath(filters: Record<string, string>) {
  const params = new URLSearchParams({ list: "places" });
  for (const [key, value] of Object.entries(filters)) {
    if (!value) continue;
    params.set(key === "p" ? "page" : key, value);
  }
  return `/admin/register?${params.toString()}`;
}

export function loadRegister(apiBase: string, getToken: () => Promise<string | null>, filters: Record<string, string>) {
  return placesSend<RegisterList>(apiBase, getToken, registerPath(filters));
}

export function loadPlace(apiBase: string, getToken: () => Promise<string | null>, id: string) {
  return placesSend<PlaceDetail>(apiBase, getToken, `/admin/register/${id}`);
}

export function savePlace(apiBase: string, getToken: () => Promise<string | null>, id: string | null, body: Record<string, unknown>) {
  return placesSend<{ id: string; ok?: boolean; missing?: string[] }>(apiBase, getToken, id ? `/admin/register/${id}` : "/admin/register", {
    method: id ? "PATCH" : "POST",
    body: JSON.stringify(body),
  });
}

export function bulkPlaces(apiBase: string, getToken: () => Promise<string | null>, body: Record<string, unknown>) {
  return placesSend<{ ok: boolean; blocked?: string[]; why?: Record<string, string[]> }>(apiBase, getToken, "/admin/register/bulk", { method: "POST", body: JSON.stringify(body) });
}

export function checkImport(apiBase: string, getToken: () => Promise<string | null>, rows: unknown[], fileName: string, dryRun: boolean, source?: ListSource) {
  return placesSend<ImportCheck>(apiBase, getToken, "/admin/register/import", {
    method: "POST",
    body: JSON.stringify({ rows, fileName, dry_run: dryRun, source }),
  });
}

export function mergePlaces(apiBase: string, getToken: () => Promise<string | null>, id: string, keep: string, drop: string, reason: string) {
  return placesSend(apiBase, getToken, `/admin/register/${id}/merge`, {
    method: "POST",
    body: JSON.stringify({ keep, drop, reason }),
  });
}

/** Empty list = verified. Otherwise what still has to be fixed. */
export async function verifyPlace(apiBase: string, getToken: () => Promise<string | null>, id: string): Promise<string[]> {
  try {
    await placesSend(apiBase, getToken, `/admin/register/${id}/verify`, { method: "POST", body: JSON.stringify({ reason: "Verified" }) });
    return [];
  } catch (err) {
    const missing = (err as { missing?: string[] }).missing;
    if (missing?.length) return missing;
    throw err;
  }
}

export function hidePlace(apiBase: string, getToken: () => Promise<string | null>, id: string, hide: boolean) {
  return placesSend(apiBase, getToken, `/admin/register/${encodeURIComponent(id)}/hide`, { method: "POST", body: JSON.stringify({ hide }) });
}
/** Answers the people who said it isn't there: it is, or it's gone for good. */
export function answerNotHere(apiBase: string, getToken: () => Promise<string | null>, id: string, gone: boolean) {
  return placesSend(apiBase, getToken, `/admin/place-reports/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify({ until: new Date().toISOString(), ...(gone ? { gone: true } : { used: false, reason: "We checked, it's there" }) }) });
}

export async function exportPlaces(apiBase: string, getToken: () => Promise<string | null>, filters: Record<string, string>) {
  const token = await getToken();
  const params = new URLSearchParams({ list: "places" });
  for (const [key, value] of Object.entries(filters)) {
    if (value && key !== "p") params.set(key, value);
  }
  const response = await fetch(`${apiBase}/admin/register/export?${params.toString()}`, {
    headers: { Authorization: token ? `Bearer ${token}` : "" },
  });
  if (!response.ok) throw new Error("Could not export places");
  const blob = await response.blob();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "places.csv";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function loadTaxonomy(apiBase: string, getToken: () => Promise<string | null>) {
  return placesSend<Taxonomy>(apiBase, getToken, "/admin/taxonomy").then((lists) => { rememberCountries(lists.countries); rememberBrandWords((lists.placeTypes || []).map((row) => row.brand_label)); return rememberPictures(lists); });
}

export type NearPlace = { id: string; name: string; place_type: string; status: string; distance_m: number; lat: number; lng: number };
/** A place this one could be at, and one that could be at this one. `close`: near enough to be filled in when it is the only one. */
export type Host = { id: string; name: string; place_type: string; status: string; distance_m: number; close: boolean };
export type Guest = Host & { at_id: string | null; at_name: string | null };
export type Spot = { parish: string | null; duplicates: NearPlace[]; nearby: NearPlace[]; hosts: Host[]; guests: Guest[] };

export function loadSpot(apiBase: string, getToken: () => Promise<string | null>, lat: number, lng: number, type: string, except = "", more: { brand?: string; circle?: number } = {}) {
  const params = new URLSearchParams({ lat: String(lat), lng: String(lng), type, except, ...(more.brand ? { brand: more.brand } : {}), ...(more.circle ? { circle: String(more.circle) } : {}) });
  return placesSend<Spot>(apiBase, getToken, `/admin/register/spot?${params.toString()}`);
}

export function loadPlaceLinks(apiBase: string, getToken: () => Promise<string | null>, id: string) {
  return placesSend<{ links: PlaceLinks | null; asked: Asked[] }>(apiBase, getToken, `/admin/register/${encodeURIComponent(id)}/links`);
}

/** "To visit": places from an outside list that somebody still has to go and look at. */
export function loadLeads(apiBase: string, getToken: () => Promise<string | null>, filters: Record<string, string>) {
  return placesSend<{ rows: Lead[]; total: number; page: number; pages: number }>(apiBase, getToken, `/admin/leads?${new URLSearchParams(Object.entries(filters).filter(([, value]) => value)).toString()}`);
}
export function loadSources(apiBase: string, getToken: () => Promise<string | null>) {
  return placesSend<{ rows: { id: string; name: string }[] }>(apiBase, getToken, "/admin/leads/sources");
}
export function setLead(apiBase: string, getToken: () => Promise<string | null>, id: string, state: "to_visit" | "not_here") {
  return placesSend(apiBase, getToken, `/admin/leads/${id}`, { method: "POST", body: JSON.stringify({ state }) });
}

export function markDifferent(apiBase: string, getToken: () => Promise<string | null>, id: string, otherId: string, reason: string) {
  return placesSend(apiBase, getToken, `/admin/register/${encodeURIComponent(id)}/not-duplicate`, { method: "POST", body: JSON.stringify({ otherId, reason }) });
}
