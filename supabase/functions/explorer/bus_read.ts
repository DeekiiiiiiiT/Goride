/**
 * A bus company's own routes page, read into plain rows (docs/plans/jutc-buses.md §8). Never talks to anyone: text in, rows out.
 * The routes and stops are inside the page as plain data. Anything missing means the page wasn't whole, and then nothing is used.
 */
export type BusStop = { key: string; name: string; area: string | null; lat: number | null; lng: number | null };
export type BusRoute = { number: string; name: string; kind: "city" | "express" | "premium" | "country"; stops: string[]; fares: Record<"cash" | "card" | "c1" | "c2", number | null> };
export type Reading = { stops: BusStop[]; routes: BusRoute[] };
/** The page couldn't be read, in plain words. */
export class Unread extends Error {}
const CHANGED = "The page changed and we couldn't read it", CUT = "The page was cut off";

const KINDS: Record<string, BusRoute["kind"]> = { "regular route": "city", "express routes": "express", "premium express routes": "premium", "rural stage carriage route": "country", "express carriage route (rural)": "country" };

/** The value that starts right after these words, up to where it closes. */
function valueAfter(text: string, start: RegExp): unknown {
  const m = start.exec(text);
  if (!m) throw new Unread(CHANGED);
  const from = m.index + m[0].length;
  let depth = 0, inside = false;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (inside) { if (c === "\\") i++; else if (c === '"') inside = false; continue; }
    if (c === '"') inside = true;
    else if (c === "{" || c === "[") depth++;
    else if ((c === "}" || c === "]") && --depth === 0) {
      try { return JSON.parse(text.slice(from, i + 1)); } catch { throw new Unread(CHANGED); }
    }
  }
  throw new Unread(CUT);
}
const words = (v: unknown, most: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, most) : "");
/** "$1,200" is 1200. "-" and nothing are no fare, never free. Anything else isn't a fare we know. */
export function fareOf(v: unknown): number | null {
  if (typeof v !== "string") throw new Unread(CHANGED);
  const t = v.trim();
  if (t === "" || t === "-" || t === "\u2013") return null;
  const m = /^(?:J?\$)?\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?$/.exec(t);
  if (!m) throw new Unread(CHANGED);
  return Number(m[1].replace(/,/g, "") + (m[2] || ""));
}
const placeOf = (v: unknown, most: number) => { const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN; return Number.isFinite(n) && Math.abs(n) <= most ? Math.round(n * 1e6) / 1e6 : null; };
/** "stop_st_thomas" → "St Thomas": a stop on a route that isn't on their list of stops. */
const nameOfKey = (key: string) => key.replace(/^stop_/, "").split("_").filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");

export function readBuses(html: string): Reading {
  const list = valueAfter(html, /\bconst stops\s*=\s*(?=\{)/) as Record<string, Record<string, unknown>>, raw = valueAfter(html, /\bvar raw\s*=\s*(?=\[)/) as Record<string, unknown>[];
  const seen = new Set<string>(), used = new Set<string>();
  const routes = raw.map((r): BusRoute => {
    const number = words(r?.id, 12), kind = KINDS[words(r?.routeType, 60).toLowerCase()], fares = r?.fares as Record<string, unknown> | undefined;
    const stops = Array.isArray(r?.stops) ? r.stops : [];
    if (!number || seen.has(number.toLowerCase()) || !kind || !fares || typeof fares !== "object" || stops.length < 2 || stops.length > 200 || stops.some((s) => typeof s !== "string" || !/^[\w-]{1,80}$/.test(s))) throw new Unread(CHANGED);
    seen.add(number.toLowerCase());
    // The same stop twice in a row is once. A bus of one stop goes nowhere.
    const line = (stops as string[]).filter((s, i) => s !== stops[i - 1]);
    if (line.length < 2) throw new Unread(CHANGED);
    line.forEach((s) => used.add(s));
    return { number, name: words(r.displayName, 160) || number, kind, stops: line, fares: { cash: fareOf(fares.adultCash), card: fareOf(fares.adultSmart), c1: fareOf(fares.c1), c2: fareOf(fares.c2) } };
  });
  const stops = [...used].sort().map((key): BusStop => {
    const s = Object.hasOwn(list, key) ? list[key] : undefined, lat = placeOf(s?.lat, 90), lng = placeOf(s?.lng, 180), whole = lat !== null && lng !== null;
    return { key, name: words(s?.name, 80) || nameOfKey(key), area: words(s?.area, 80) || null, lat: whole ? lat : null, lng: whole ? lng : null };
  });
  return { stops, routes };
}

export const priced = (r: Reading) => r.routes.filter((x) => x.fares.cash !== null || x.fares.card !== null).length;
const FIRST = 150, LOW = 10, HIGH = 5000;
/** A whole page that still looks wrong: kept aside, with the reason. had = the last one we used. */
export function doubtReading(r: Reading, had: { routes: number; fares: number }): string | null {
  if (r.routes.length < (had.routes ? had.routes * 0.9 : FIRST)) return `It has ${r.routes.length} buses. ${had.routes ? `It had ${had.routes} before` : `We expected at least ${FIRST}`}, so we changed nothing`;
  if (priced(r) < had.fares * 0.9) return `Only ${priced(r)} buses have a fare. ${had.fares} did before, so we changed nothing`;
  for (const x of r.routes) for (const f of Object.values(x.fares)) if (f !== null && (f < LOW || f > HIGH)) return `Bus ${x.number} has a fare of $${f.toLocaleString("en-US")}, so we changed nothing`;
  return null;
}
