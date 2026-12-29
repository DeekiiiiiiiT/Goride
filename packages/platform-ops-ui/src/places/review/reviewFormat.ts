import { WORK_ICON, iconFor, typeTint } from "../look/placeIcons.ts";

export type ReviewItem = {
  id: string; place_id: string; kind: string; suggestion: string | null; distinct_users: number; best_accuracy_m: number | null; created_at: string;
  payload: { name?: string; lat?: number; lng?: number; phone?: string | null; hours?: string | null; opening?: Record<string, [string, string] | null> | null; note?: string | null; services?: string[]; brand?: string | null; photoUrl?: string | null; facility_type?: string; label?: string | null; /** A pin moved: where it was, and how far off it is now. */ host_id?: string; host_name?: string; host_type?: string; distance_m?: number; plus_code?: string };
  place: { id: string; name: string; place_type: string; type_label?: string | null; brand_id?: string | null; status: string; address?: string | null; phone?: string | null; lat: number | null; lng: number | null; geofence_display?: number | null; parish_name?: string | null; town_name?: string | null } | null;
  spots: { lat: number; lng: number }[];
  facilities: string[];
};
export type Group = "new" | "learnt" | "facility" | "moved" | "spot";
export type Sure = "right" | "copy" | "weak" | "none";

export const groupOf = (item: ReviewItem): Group => (item.kind === "still_at" ? "moved" : item.kind === "move" ? "spot" : item.kind === "learnt" ? "learnt" : item.kind.startsWith("facility_") ? "facility" : "new");
export const nameOf = (item: ReviewItem) => (["facility", "moved", "spot"].includes(groupOf(item)) ? item.place?.name : item.payload.name || item.place?.name) || "No name";
export const peopleLabel = (n: number) => (n > 0 ? `${n} ${n === 1 ? "person" : "people"}` : "");

/** What the server's note says, as one of four plain answers. Facility changes are only counted. */
export function sureOf(item: ReviewItem): Sure {
  if (["facility", "moved", "spot"].includes(groupOf(item))) return "none";
  const note = item.suggestion || "";
  if (/duplicate|merge/i.test(note)) return "copy";
  if (/strong/i.test(note) || (item.distinct_users >= 3 && item.best_accuracy_m != null && item.best_accuracy_m <= 25)) return "right";
  return /weak|check/i.test(note) ? "weak" : "none";
}
export const SURE_LABEL: Record<Exclude<Sure, "none">, string> = { right: "Looks right", copy: "Maybe a copy", weak: "Check closely" };
export const SURE_CHIP: Record<Exclude<Sure, "none">, string> = { right: "pm-chip-used", copy: "pm-chip-wait", weak: "pm-chip-fix" };

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
/** "Mon 08:00–17:00, Tue 08:00–17:00". Days with the same hours run together: "Mon–Fri 08:00–17:00". */
export function openingWords(opening: Record<string, [string, string] | null> | null | undefined): string {
  const said: { from: string; to: string; hours: string }[] = [];
  for (const day of DAYS) {
    const pair = opening?.[day];
    const hours = !pair ? "" : pair[0] === "00:00" && pair[1] === "24:00" ? "all day" : `${pair[0]}–${pair[1]}`;
    const last = said[said.length - 1];
    if (last && last.hours === hours) last.to = day;
    else said.push({ from: day, to: day, hours });
  }
  const cap = (day: string) => day[0].toUpperCase() + day.slice(1);
  return said.filter((row) => row.hours).map((row) => `${row.from === "mon" && row.to === "sun" ? "Every day" : row.from === row.to ? cap(row.from) : `${cap(row.from)}–${cap(row.to)}`} ${row.hours}`).join(", ");
}

export const daysOld = (iso: string, now = Date.now()) => Math.max(0, Math.floor((now - Date.parse(iso)) / 86_400_000));
export const ageLabel = (iso: string, now = Date.now()) => { const days = daysOld(iso, now); return days === 0 ? "Today" : `${days} ${days === 1 ? "day" : "days"}`; };

export function rowPicture(item: ReviewItem) {
  if (groupOf(item) === "facility") return { name: WORK_ICON.facilityChange as string | null, colour: "#fff2cc" as string | undefined };
  const type = item.place?.place_type || "";
  return { name: iconFor("place_type", type), colour: typeTint(type) };
}

export function facilityWords(item: ReviewItem, label: (slug: string) => string) {
  return `${item.kind === "facility_remove" ? "Remove" : "Add"} ${item.payload.label || label(item.payload.facility_type || "")}`;
}

export function subLine(item: ReviewItem, label: (slug: string) => string) {
  const group = groupOf(item);
  const first = group === "facility" ? facilityWords(item, label) : group === "moved" ? `Still at ${item.payload.host_name}?` : group === "spot" ? `People stood ${Math.round(item.payload.distance_m || 0)} m away` : group === "learnt" ? "Found by apps" : item.place?.town_name || item.place?.parish_name || "No area yet";
  return `${first} · ${ageLabel(item.created_at)}`;
}

export type ReviewFilters = { kind: string; q: string; parish: string; type: string; sure: string; age: string; sort: string };
const RANK: Record<Sure, number> = { right: 0, none: 1, copy: 2, weak: 3 };

/** Everything but the four cards, so the cards count what the other filters leave. */
export function filterItems(items: ReviewItem[], f: ReviewFilters, now = Date.now()) {
  const text = f.q.trim().toLowerCase();
  return items.filter((item) => {
    if (f.parish && item.place?.parish_name !== f.parish) return false;
    if (f.type && item.place?.place_type !== f.type) return false;
    if (f.sure && sureOf(item) !== f.sure) return false;
    const days = daysOld(item.created_at, now);
    if (f.age === "today" && days > 0) return false;
    if (f.age === "few" && (days < 1 || days > 3)) return false;
    if (f.age === "old" && days <= 3) return false;
    return !text || `${nameOf(item)} ${item.place?.town_name || ""} ${item.place?.parish_name || ""} ${item.payload.phone || ""}`.toLowerCase().includes(text);
  }).sort((a, b) => {
    if (f.sort === "newest") return b.created_at.localeCompare(a.created_at);
    if (f.sort === "oldest") return a.created_at.localeCompare(b.created_at);
    if (f.sort === "parish") return (a.place?.parish_name || "~").localeCompare(b.place?.parish_name || "~") || a.created_at.localeCompare(b.created_at);
    return RANK[sureOf(a)] - RANK[sureOf(b)] || a.created_at.localeCompare(b.created_at);
  });
}

/** The apps send services as words or ids: match each to one of our facilities so it gets its picture. */
export function serviceSlug(service: string, facilities: { slug: string; label: string }[]) {
  const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
  return facilities.find((row) => plain(row.slug) === plain(service) || plain(row.label) === plain(service)) || null;
}
