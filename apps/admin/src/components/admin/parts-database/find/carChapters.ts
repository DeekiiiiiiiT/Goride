// Stitch "Parts car page with chapters" (desktop + phone, 19 Dec): the car's areas sorted into four big chapters,
// like a printed parts catalogue. Shared so Roam Fleet's Find parts can reuse the same sorting later.

export type ChapterKey = "engine" | "chassis" | "body" | "electrical";

export type Chapter = {
  key: ChapterKey;
  name: string;
  icon: string;
  from: string;
  to: string;
};

export const CHAPTERS: Chapter[] = [
  { key: "engine", name: "Engine & fuel", icon: "local_gas_station", from: "#6d4aff", to: "#a855f7" },
  { key: "chassis", name: "Power train & chassis", icon: "settings", from: "#f43f5e", to: "#f97316" },
  { key: "body", name: "Body & cabin", icon: "airline_seat_recline_normal", from: "#0ea5e9", to: "#6366f1" },
  { key: "electrical", name: "Electrical", icon: "bolt", from: "#eab308", to: "#f97316" },
];

// First match wins, so the narrow words come before the wide ones ("Battery & electrical" before "electric").
const RULES: Array<[RegExp, ChapterKey]> = [
  [/hybrid|battery|electric|lighting|light|lamp|bulb|sensor|switch|fuse|starter|alternator|ignition coil|spark|wiring/i, "electrical"],
  [/brake|suspension|steering|tyre|tire|wheel|transmission|gearbox|clutch|drive ?shaft|axle|differential|hub/i, "chassis"],
  [/hvac|climate|air ?con|cabin|body|glass|mirror|wiper|door|interior|seat|trim|bumper|panel/i, "body"],
  [/engine|filter|fluid|oil|belt|hose|exhaust|emission|cool|radiator|fuel|ignition|intake|turbo/i, "engine"],
];

/** Which chapter an area of the car belongs in, by its plain name. Anything unknown goes in Body & cabin. */
export function chapterOf(areaName: string): ChapterKey {
  for (const [re, key] of RULES) if (re.test(areaName)) return key;
  return "body";
}

export function chapterByKey(key: string | null | undefined): Chapter | null {
  return CHAPTERS.find((c) => c.key === key) ?? null;
}

/** The page address keeps a chapter in the same `area` slot as an area id: `ch:engine`. */
export const CHAPTER_PREFIX = "ch:";
export function chapterFromArea(area: string): ChapterKey | null {
  if (!area.startsWith(CHAPTER_PREFIX)) return null;
  const key = area.slice(CHAPTER_PREFIX.length);
  return chapterByKey(key)?.key ?? null;
}

/** "1 part" / "42 parts". */
export function partsWord(n: number): string {
  return `${n} part${n === 1 ? "" : "s"}`;
}

/** Plain left/right words for the sides a part's numbers cover, or "". */
export function sidesText(sides: Iterable<string | null | undefined>): string {
  const set = new Set([...sides].map((s) => String(s ?? "").toLowerCase()));
  const left = set.has("left") || set.has("both");
  const right = set.has("right") || set.has("both");
  if (left && right) return "left, right";
  if (left) return "left";
  if (right) return "right";
  return "";
}
