import type { CheckWhy, GpsDoubt } from "./stationChecksApi";

export const WHY_LABEL: Record<CheckWhy, string> = {
  pending_station: "At a pending station",
  outside_fence: "Outside a station's fence",
  no_station: "No station near",
  gps_unclear: "GPS unclear",
  plug_pin: "Plug user pin",
};

/** Why Roam doesn't trust where the phone said it was. */
export const DOUBT_LINE: Record<GpsDoubt, string> = {
  mock: "The phone sent a fake location.",
  no_reading: "The phone had no location when the pump photo was taken.",
  moving: "The phone was moving when the photo was taken.",
  apart: "The odometer and pump photos were taken in different places.",
  weak: "The phone's location was only a rough guess.",
  single: "The phone got only one location reading.",
};

export const WHY_ORDER: CheckWhy[] = ["pending_station", "outside_fence", "no_station", "gps_unclear", "plug_pin"];

/** "3 fills · 1 price report" — never an amount. */
export function waitingLabel(fills: number, reports: number, pins = 0): string {
  const parts: string[] = [];
  if (fills) parts.push(`${fills} ${fills === 1 ? "fill" : "fills"}`);
  if (reports) parts.push(`${reports} price ${reports === 1 ? "report" : "reports"}`);
  if (pins) parts.push(`${pins} ${pins === 1 ? "pin" : "pins"}`);
  return parts.join(" · ") || "Nothing waiting";
}

/** "2 d", "5 h", "12 min", "just now". */
export function ageLabel(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "—";
  const ms = now - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 60_000) return "just now";
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h} h`;
  return `${Math.floor(h / 24)} d`;
}

/** "just now", "12 min ago", "2 d ago". */
export function sinceLabel(iso: string | null | undefined, now = Date.now()): string {
  const a = ageLabel(iso, now);
  return a === "just now" || a === "—" ? a : `${a} ago`;
}

export function distanceLabel(m: number | null | undefined): string {
  if (m == null || !Number.isFinite(m)) return "—";
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}

export function jamaicaDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-JM", {
    timeZone: "America/Jamaica",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function releasedLine(fills: number, reports: number): string {
  if (!fills && !reports) return "Check closed. Nothing was waiting.";
  return `Check closed. Released ${waitingLabel(fills, reports)}.`;
}

/** "Thu 17 Dec" in Jamaica time, as on the Station checks rows. */
export function jamaicaDay(iso: string | null | undefined): string {
  if (!iso) return "—";
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Jamaica", weekday: "short", day: "numeric", month: "short" }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("weekday")} ${get("day")} ${get("month")}`;
}

/** Title of a check: its station, "Near <station>", or why it has none. */
export function checkTitle(c: { why: CheckWhy; place_name?: string | null; nearest_name?: string | null; lat?: number | null; lng?: number | null }): string {
  if (c.place_name) return c.place_name;
  if (c.why === "no_station" || c.why === "gps_unclear") return WHY_LABEL[c.why];
  if (c.nearest_name) return `Near ${c.nearest_name}`;
  if (c.lat != null && c.lng != null) return `${c.lat.toFixed(4)}, ${c.lng.toFixed(4)}`;
  return "No location";
}

/** Google Maps with a pin on the spot, and Street View at it. Only the coordinates are sent, never who filled up. */
export function mapLinks(lat: number, lng: number): { map: string; street: string } {
  const at = encodeURIComponent(`${lat},${lng}`);
  return {
    map: `https://www.google.com/maps/search/?api=1&query=${at}`,
    street: `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${at}`,
  };
}
