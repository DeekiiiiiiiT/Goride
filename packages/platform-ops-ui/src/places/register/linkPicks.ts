import type { Taxonomy } from "../placesApi";
import type { Guest, Host, LinkBody } from "./registerApi";

/** What the person has said so far. Nothing said = the one obvious answer, filled in for them. */
export type LinkPicks = { at?: string | null; here: string[]; notHere: string[]; another: string[]; fresh: NewOne[]; no: string[] };
export type NewOne = { id: string; type: string; brandId: string; name: string };
export const noPicks = (): LinkPicks => ({ here: [], notHere: [], another: [], fresh: [], no: [] });
type Around = { hosts: Host[]; guests: Guest[] };

/** The place it is at: what was picked, else the only one close enough. Undefined = nobody has said. */
export function atOf(picks: LinkPicks, around: Around): string | null | undefined {
  if (picks.at === null || (picks.at && around.hosts.some((row) => row.id === picks.at))) return picks.at;
  const close = around.hosts.filter((row) => row.close);
  return close.length === 1 ? close[0].id : undefined;
}
/** More than one could be it, so somebody has to say. */
export const mustSay = (picks: LinkPicks, around: Around) => atOf(picks, around) === undefined && around.hosts.filter((row) => row.close).length > 1;
export const isHere = (picks: LinkPicks, row: Guest) => (row.close ? !picks.notHere.includes(row.id) : picks.here.includes(row.id));

export function linkBody(picks: LinkPicks, around: Around, lead?: string): LinkBody | null {
  const at = atOf(picks, around), here = around.guests.filter((row) => isHere(picks, row)).map((row) => row.id), notHere = around.guests.filter((row) => picks.notHere.includes(row.id)).map((row) => row.id);
  const body: LinkBody = {
    ...(at ? { at } : {}), ...(at === null && around.hosts.length ? { at: null, not_at: around.hosts.map((row) => row.id) } : {}),
    ...(here.length ? { here } : {}), ...(notHere.length ? { not_here: notHere } : {}), ...(picks.another.length ? { another: picks.another } : {}),
    ...(picks.fresh.length ? { new: picks.fresh.map((row) => ({ id: row.id, place_type: row.type, brand_id: row.brandId || null, name: row.name.trim() || null })) } : {}),
    ...(picks.no.length ? { no: picks.no } : {}), ...(lead ? { lead } : {}),
  };
  return Object.keys(body).length ? body : null;
}

export const kindOf = (taxonomy: Taxonomy | null, slug: string) => taxonomy?.placeTypes.find((row) => row.slug === slug);
/** The brands a kind can have. A brand that says no kinds can be used for any. */
export const brandsFor = (taxonomy: Taxonomy | null, type: string, keep = "") => (taxonomy?.brands || []).filter((brand) => brand.id === keep || !type || !brand.place_types?.length || brand.place_types.includes(type));
/** The kinds that can be at this one: smaller, and not always on their own. */
export function kindsHere(taxonomy: Taxonomy | null, host: string) {
  const mine = kindOf(taxonomy, host);
  return mine?.can_host ? (taxonomy?.placeTypes || []).filter((row) => row.can_be_at && row.default_geofence_m < mine.default_geofence_m) : [];
}
export const freshReady = (taxonomy: Taxonomy | null, rows: NewOne[]) => rows.every((row) => (kindOf(taxonomy, row.type)?.needs_brand ? Boolean(row.brandId) : Boolean(row.brandId || row.name.trim())));
/** "NCB ATM": the name fills itself for kinds that are always somebody's. */
export function filledName(taxonomy: Taxonomy | null, type: string, brandId: string) {
  const kind = kindOf(taxonomy, type), brand = taxonomy?.brands.find((row) => row.id === brandId);
  return kind?.needs_brand && brand ? `${brand.name} ${kind.label}` : "";
}
