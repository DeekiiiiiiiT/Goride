// Finds a place by its name in OpenStreetMap, through Photon (photon.komoot.io: free, no key, made for searching while typing).
// Not Google: its results may not be shown on, or saved from, a map that isn't Google's.
import { decodePlusCode, isFullPlusCode, isValidPlusCode, recoverShortCode } from "../../utils/plusCode";
import type { CountryBox } from "./registerFormat";

export type Spotted = { key: string; name: string; sub: string; lat: number; lng: number };
type Near = { lat: number; lng: number };
type Feature = { geometry?: { coordinates?: [number, number] }; properties?: Record<string, string | number | undefined> };

export const SHORTEST = 3;
const MOST = 6;
const kept = new Map<string, Spotted[]>();
const clean = (typed: string) => typed.trim().replace(/\s+/g, " ").slice(0, 120);

export function searchUrl(typed: string, country: CountryBox, near: Near | null): string {
  const p = new URLSearchParams({ q: clean(typed), limit: "15", lang: "en" });
  if (country.min_lng != null && country.min_lat != null && country.max_lng != null && country.max_lat != null) p.set("bbox", [country.min_lng, country.min_lat, country.max_lng, country.max_lat].join(","));
  // About a kilometre is close enough to put nearer places first.
  if (near) { p.set("lat", near.lat.toFixed(2)); p.set("lon", near.lng.toFixed(2)); }
  return `https://photon.komoot.io/api/?${p}`;
}

/** What to show: each place once, only in this country, with where it is under its name. */
export function readPlaces(features: Feature[], code: string): Spotted[] {
  const seen = new Set<string>(), out: Spotted[] = [];
  for (const f of features) {
    const p = f.properties || {}, [lng, lat] = f.geometry?.coordinates || [], text = (k: string) => String(p[k] ?? "").trim();
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (text("countrycode") && text("countrycode").toUpperCase() !== code.toUpperCase())) continue;
    const street = [text("housenumber"), text("street")].filter(Boolean).join(" "), name = text("name") || street;
    if (!name) continue;
    const sub = [...new Set([street, text("district"), text("city"), text("county")])].filter((s) => s && s !== name).join(", ");
    // One road or school is often several pieces on the map.
    const same = `${name}|${sub}`.toLowerCase();
    if (seen.has(same)) continue;
    seen.add(same);
    out.push({ key: `${text("osm_type")}${text("osm_id")}|${same}`, name, sub, lat: lat!, lng: lng! });
    if (out.length === MOST) break;
  }
  return out;
}

export async function findPlaces(typed: string, country: CountryBox, near: Near | null, signal?: AbortSignal): Promise<Spotted[]> {
  const url = searchUrl(typed, country, near), had = kept.get(url);
  if (had) return had;
  const res = await fetch(url, { signal: signal || AbortSignal.timeout(10_000), referrerPolicy: "origin" });
  if (!res.ok) throw new Error(`Search answered ${res.status}`);
  const list = readPlaces(((await res.json()) as { features?: Feature[] }).features || [], country.code);
  if (kept.size > 100) kept.clear();
  kept.set(url, list);
  return list;
}

/** "18.01, -76.80" or a plus code is a spot already: nothing to choose from. Null when it is a name. */
export async function exactSpot(typed: string, country: CountryBox, near: Near): Promise<Near | null> {
  const pair = typed.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (pair) return { lat: Number(pair[1]), lng: Number(pair[2]) };
  const code = (typed.trim().split(/[\s,]+/)[0] || "").toUpperCase();
  if (!isValidPlusCode(code)) return null;
  if (isFullPlusCode(code)) return decodePlusCode(code);
  const town = typed.trim().slice(code.length).replace(/^[\s,]+/, "");
  const from = town ? (await findPlaces(town, country, null))[0] : near;
  const full = from ? recoverShortCode(code, from.lat, from.lng) : null;
  return full ? decodePlusCode(full) : null;
}
