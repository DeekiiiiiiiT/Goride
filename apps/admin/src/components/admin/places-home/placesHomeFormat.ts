import type { LatestChange, PlacesOverview } from "./placesHomeApi";
import { AREA_ICON, WORK_ICON } from "@roam/platform-ops-ui/places/look/placeIcons.ts";

const TZ = "America/Jamaica";

export type Need = {
  key: string;
  icon: string;
  tint: string;
  title: string;
  detail?: string;
  count: number;
  action: "Review" | "Open";
  page: string;
  params: Record<string, string>;
};

export const wholePercent = (part: number, whole: number): number => (whole > 0 ? Math.round((part * 100) / whole) : 0);

const day = (at: string | Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));

export const clock = (at: string | Date) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).format(new Date(at)).replace(/\u202f/g, " ");

export function dayName(at: string): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" }).formatToParts(new Date(at)).map((p) => [p.type, p.value]));
  return `${parts.weekday} ${parts.day} ${parts.month}`;
}

export const dayMonth = (at: string) => dayName(at).split(" ").slice(1).join(" ");

/** Today shows the time, any other day shows the date. */
export const whenLabel = (at: string, now: string) => (day(at) === day(now) ? clock(at) : dayName(at));

/** Work waiting for staff, most useful first. Nothing at zero is listed. */
export function needs(data: PlacesOverview): Need[] {
  const { review, issues, map } = data;
  const oldest = review.review_oldest_at;
  const drafts = map.draft_areas || [];
  const draft = map.drafts === 1 ? drafts[0] : undefined;
  const all: Need[] = [
    { key: "to_review", icon: WORK_ICON.review, tint: "#dbe6ff", title: "To review", detail: oldest ? `Oldest from ${day(oldest) === day(data.generated_at) ? "today" : dayName(oldest)}` : undefined, count: review.to_review, action: "Review", page: "places-review", params: {} },
    { key: "verified_pin_unchecked", icon: WORK_ICON.attention, tint: "#fff2cc", title: "Verified, pin never checked", detail: "These already show on Roam Plug", count: issues.verified_pin_unchecked, action: "Open", page: "places-register", params: { issue: "verified_pin_unchecked" } },
    { key: "waiting", icon: WORK_ICON.waiting, tint: "#fff2cc", title: "Waiting to be verified", detail: "Added by hand or from a file", count: review.waiting, action: "Open", page: "places-register", params: { status: "pending" } },
    { key: "pin_unchecked", icon: WORK_ICON.pinChecked, tint: "#f8cecc", title: "Pins to check", count: issues.pin_unchecked, action: "Open", page: "places-register", params: { issue: "pin_unchecked" } },
    { key: "no_brand", icon: WORK_ICON.brand, tint: "#fff2cc", title: "Gas stations with no brand", count: issues.no_brand, action: "Open", page: "places-register", params: { issue: "no_brand" } },
    { key: "area_parish_only", icon: AREA_ICON[1], tint: "#dbe6ff", title: "Only a parish set", detail: "No town or community yet", count: issues.area_parish_only, action: "Open", page: "places-register", params: { issue: "area_parish_only" } },
    { key: "drafts", icon: WORK_ICON.borderDraft, tint: "#ffe6cc", title: map.drafts === 1 ? "Border draft to publish" : "Border drafts to publish", detail: drafts.map((area) => area.name).join(", ") || undefined, count: map.drafts, action: "Open", page: "world-jamaica", params: draft ? { edit: draft.pcode } : { view: "list", level: String(drafts[0]?.level || 1), draft: "1" } },
    { key: "map_checks", icon: WORK_ICON.quality, tint: "#e1d5e7", title: "Map problems to fix", count: map.open_checks, action: "Open", page: "world-jamaica", params: { view: "checks" } },
  ];
  return all.filter((row) => row.count > 0);
}

export function changeTitle(row: LatestChange): string {
  switch (row.kind) {
    case "places_changed": return `${row.name} changed together`;
    case "place_added": return `${row.name} added`;
    case "place_verified": return `${row.name} verified`;
    case "border_published": return `${row.name} border published`;
    case "review_approved": return `${row.name} approved in Review`;
    case "review_rejected": return `${row.name} rejected in Review`;
    case "map_file": return `${row.name} uploaded`;
    default: return `${row.name} edited`;
  }
}

/** Colour picture for a change that isn't about one place's type. Null = use the place type's own picture. */
export function changeIcon(row: LatestChange): string | null {
  if (row.kind === "place_verified") return WORK_ICON.verified;
  if (row.kind === "border_published") return WORK_ICON.borderDraft;
  if (row.kind === "review_approved" || row.kind === "review_rejected") return WORK_ICON.review;
  if (row.kind === "map_file") return WORK_ICON.mapFile;
  return row.type ? null : WORK_ICON.places;
}
