import type { ReactNode } from "react";

export type PlacesStates = {
  Loading: () => ReactNode;
  Empty: (props: { body?: string }) => ReactNode;
  Error: (props: { onRetry?: () => void }) => ReactNode;
};

export async function placesSend<T>(
  apiBase: string,
  getToken: () => Promise<string | null>,
  path: string,
  init?: RequestInit,
): Promise<T> {
  const token = await getToken();
  const response = await fetch(`${apiBase}${path}`, {
    ...init,
    headers: {
      Authorization: token ? `Bearer ${token}` : "",
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error || "Could not load places") as Error & { missing?: string[] };
    error.missing = body.missing;
    throw error;
  }
  return body as T;
}

export function visibleTaxonomy(tree: Taxonomy): Taxonomy {
  const keep = <T extends { active?: boolean }>(rows: T[] | undefined) => (rows || []).filter((row) => row.active !== false);
  return {
    ...tree,
    groups: keep(tree.groups),
    categories: keep(tree.categories),
    placeTypes: keep(tree.placeTypes),
    facilityTypes: keep(tree.facilityTypes),
    brands: keep(tree.brands),
  };
}

export type Taxonomy = {
  groups: { code: string; slug?: string; icon?: string | null; label: string; colour: string; sort: number; active?: boolean }[];
  categories: { code: string; slug?: string; icon?: string | null; group_code: string; label: string; sort: number; active?: boolean }[];
  placeTypes: {
    slug: string;
    category_code: string;
    label: string;
    default_geofence_m: number;
    default_facilities: string[];
    match_profile: string;
    attribute_schema: { properties?: Record<string, { type?: string; title?: string; items?: { type?: string } }> } | null;
    active?: boolean;
    icon?: string | null;
    plug_chip?: string | null;
    plug_label?: string | null;
    plug_map_label?: string | null;
    grid_icon?: string | null;
    grid_sort?: number | null;
    empty_hint?: string | null;
    /** Can't be verified without one (an ATM needs its bank), and what that is called. */
    needs_brand?: boolean;
    brand_label?: string | null;
    can_host?: boolean;
    can_be_at?: boolean;
    plug_add?: boolean;
  }[];
  facilityTypes: {
    slug: string;
    category_code: string;
    label: string;
    icon: string | null;
    attribute_schema: { properties?: Record<string, { type?: string; title?: string }> } | null;
    active?: boolean;
    /** This one is a place of its own, of this kind. It is never ticked by staff. */
    own_type?: string | null;
  }[];
  brands: { id: string; name: string; slug: string; active?: boolean; aliases?: string[]; logo_url?: string | null; place_types?: string[] }[];
  countries?: { code: string; name: string; min_lat: number | null; max_lat: number | null; min_lng: number | null; max_lng: number | null; money_sign?: string | null; time_zone?: string | null; area_name?: string | null; area_name_plural?: string | null; areas?: string[] | null }[];
  plugChips?: {
    chip: string;
    placeType: string;
    label: string;
    mapLabel: string;
    icon: string;
    empty: string;
    sort: number;
  }[];
};

export function readPlacesQuery(): Record<string, string> {
  const params = new URLSearchParams(window.location.search);
  return {
    q: params.get("q") || "",
    group: params.get("group") || "",
    category: params.get("category") || "",
    type: params.get("type") || "",
    status: params.get("status") || "",
    p: params.get("p") || "1",
  };
}

export function writePlacesQuery(next: Record<string, string>) {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(next)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  window.history.replaceState({}, "", `${url.pathname}${url.search}`);
}
