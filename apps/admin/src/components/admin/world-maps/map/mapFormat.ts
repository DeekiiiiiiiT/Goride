import type { LatLngTuple } from "leaflet";
import { isOldTemplate } from "../boundaryVersions";
import type { MapSummary } from "../jamaica-map/jamaicaMapApi";
import type { BoundaryRow, DraftChecks, VersionRow } from "../levels/levelsFormat";

export type Point = { lat: number; lng: number };
export type Ring = { kind?: string; polygon?: Point[] };
/** One piece of a border: its outside line and any holes. Most areas have one piece; some have cays or islands too. */
export type Part = { outer: Point[]; holes: Point[][] };

const good = (points: unknown): Point[] =>
  (Array.isArray(points) ? points : []).map((p) => ({ lat: Number(p?.lat), lng: Number(p?.lng) })).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));

/** Rings come flat: an outside line, then its holes. */
export function partsFromRings(rings: Ring[] | undefined): Part[] {
  const parts: Part[] = [];
  for (const ring of rings || []) {
    const points = good(ring.polygon);
    if (points.length < 3) continue;
    if (ring.kind === "exclude" && parts.length) parts[parts.length - 1].holes.push(points);
    else if (ring.kind !== "exclude") parts.push({ outer: points, holes: [] });
  }
  return parts;
}

/** The border as saved. A closed ring repeats its first point at the end: dropped, so a corner is never there twice. */
export function wholeParts(parts: unknown): Part[] {
  const open = (points: unknown) => {
    const ring = good(points);
    const a = ring[0], b = ring[ring.length - 1];
    return ring.length > 3 && a.lat === b.lat && a.lng === b.lng ? ring.slice(0, -1) : ring;
  };
  return (Array.isArray(parts) ? parts : []).map((part) => ({ outer: open(part?.outer), holes: (Array.isArray(part?.holes) ? part.holes : []).map(open).filter((hole: Point[]) => hole.length > 2) })).filter((part) => part.outer.length > 2);
}

export const latLngs = (parts: Part[]): LatLngTuple[][][] => parts.map((part) => [part.outer, ...part.holes].map((ring) => ring.map((p): LatLngTuple => [p.lat, p.lng])));

export function partsToGeoJson(parts: Part[]) {
  const close = (ring: Point[]) => [...ring, ring[0]].map((p) => [p.lng, p.lat]);
  return { type: "MultiPolygon" as const, coordinates: parts.map((part) => [part.outer, ...part.holes].map(close)) };
}

export function box(parts: Part[]): { west: number; south: number; east: number; north: number } | null {
  const all = parts.flatMap((part) => part.outer);
  if (!all.length) return null;
  let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
  for (const p of all) { west = Math.min(west, p.lng); east = Math.max(east, p.lng); south = Math.min(south, p.lat); north = Math.max(north, p.lat); }
  return { west, south, east, north };
}

/** What Roam Plug draws for a community with no border: about 500 metres round its middle. */
export function circleRound(at: Point | null, metres = 500): Part[] {
  if (!at) return [];
  const up = metres / 111_320, across = up / Math.cos((at.lat * Math.PI) / 180);
  return [{ outer: Array.from({ length: 48 }, (_, i) => ({ lat: at.lat + up * Math.sin((i * Math.PI) / 24), lng: at.lng + across * Math.cos((i * Math.PI) / 24) })), holes: [] }];
}

/** Where a border came from, in plain words. */
export function sourceName(row: { source?: string | null; notes?: string | null }): string {
  if (isOldTemplate(row.notes)) return "First template";
  if (row.notes?.startsWith("Uploaded ")) return "Uploaded file";
  if (row.notes?.startsWith("Draft from import")) return "From a map file";
  if (row.source === "cod-ab") return "Official map file";
  if (!row.source || row.source === "manual") return "Drawn here";
  return row.source;
}

export const isLive = (row: { id: string }, liveId: string | null | undefined): boolean => Boolean(liveId && row.id === liveId);
export function versionName(row: VersionRow, liveId: string | null | undefined): string {
  return `${isLive(row, liveId) ? "Live" : row.status === "draft" ? "Draft" : row.status === "removed" ? "Removed" : "Old"} ${row.version}`;
}

export type CheckLine = { key: string; state: "ok" | "warn" | "plain"; text: string };
export const percent = (value: number) => `${Number(value.toFixed(1))}%`;

const awayText = (metres: number) => `${metres.toLocaleString("en-US")} m away from its spot on the map`;

export function checkLines(checks: DraftChecks | null | undefined): CheckLine[] {
  if (!checks) return [];
  const lines: CheckLine[] = [checks.valid === false ? { key: "shape", state: "warn", text: "Shape is broken" } : { key: "shape", state: "ok", text: "Shape is good" }];
  const over = checks.overlap_pct ?? 0, out = checks.outside_parent_pct ?? 0, points = checks.vertex_count ?? 0;
  lines.push(over > 0 && checks.overlap_with ? { key: "overlap", state: over > 1 ? "warn" : "ok", text: `Overlaps ${checks.overlap_with} ${percent(over)}` } : { key: "overlap", state: "ok", text: "Overlaps nothing" });
  const parent = checks.outside_parent_name || "its parent";
  lines.push({ key: "outside", state: out > 2 ? "warn" : "ok", text: out > 0 ? `Outside ${parent} ${percent(out)}` : `Inside ${parent}` });
  const away = checks.away_from_point_m;
  if (away != null) lines.push(away > 0 ? { key: "point", state: "warn", text: awayText(away) } : { key: "point", state: "ok", text: "Covers its spot on the map" });
  lines.push({ key: "size", state: "plain", text: checks.area_change_pct === null ? "New border" : `Changed ${percent(Math.abs(checks.area_change_pct ?? 0))} from live` });
  if (points) lines.push({ key: "points", state: points > 8000 ? "warn" : "plain", text: `${points.toLocaleString("en-US")} points${points > 8000 ? ", too many" : ""}` });
  return lines;
}

/** Things staff must tick before a border goes live. Same limits as the server's own warnings. */
export function publishWarnings(checks: DraftChecks | null | undefined): string[] {
  const lines: string[] = [];
  if ((checks?.overlap_pct ?? 0) > 1 && checks?.overlap_with) lines.push(`Overlaps ${checks.overlap_with} by ${percent(checks.overlap_pct ?? 0)}`);
  if ((checks?.outside_parent_pct ?? 0) > 2) lines.push(`${percent(checks?.outside_parent_pct ?? 0)} is outside ${checks?.outside_parent_name || "its parent"}`);
  if ((checks?.vertex_count ?? 0) > 8000) lines.push("Too many points");
  if ((checks?.away_from_point_m ?? 0) > 0) lines.push(awayText(checks!.away_from_point_m!));
  return lines;
}

export type Change = { pcode: string; name: string; level: number; version: number | null; at: string; state: "Draft" | "Live" | "Removed" };
/** Drafts waiting first, then what went live, newest first. */
export function latestChanges(summary: MapSummary): Change[] {
  const drafts = (summary.draft_list || []).slice(0, 5).map((row): Change => ({ pcode: row.pcode, name: row.name, level: row.admin_level, version: row.version, at: row.created_at, state: "Draft" }));
  const live = (summary.recent || []).map((row): Change => ({ pcode: row.pcode, name: row.name, level: row.admin_level, version: row.version, at: row.created_at, state: row.action === "removed" ? "Removed" : "Live" }));
  return [...drafts, ...live];
}

export const joinNames = (names: string[]): string => (names.length < 2 ? names[0] || "" : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);
export const plural = (count: number, one: string, many: string) => `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
export const kindName = (level: number): string => ["Country", "Parish", "Town", "Community", "Small community"][level] || "Area";
const parishOf = (row: BoundaryRow) => (row.parent_name || "").split(" › ").pop() || "";
export const whereLine = (row: BoundaryRow): string => (row.admin_level >= 3 ? (row.parent_name || "").split(" › ").join(", ") : row.parent_name || "");

export type SharedName = { key: string; name: string; level: number; where: string };
/** One line per name, saying which parishes use it. */
export function sharedNames(rows: BoundaryRow[]): SharedName[] {
  const groups = new Map<string, BoundaryRow[]>();
  for (const row of rows) if (row.same_name_count > 1) {
    const key = `${row.admin_level}:${row.name.trim().toLowerCase()}`;
    groups.set(key, [...(groups.get(key) || []), row]);
  }
  return [...groups].map(([key, list]) => {
    const parishes = [...new Set(list.map(parishOf))].sort();
    return { key, name: list[0].name, level: list[0].admin_level, where: parishes.length > 1 ? joinNames(parishes) : `${list.length} times in ${parishes[0]}` };
  }).sort((a, b) => a.name.localeCompare(b.name));
}
