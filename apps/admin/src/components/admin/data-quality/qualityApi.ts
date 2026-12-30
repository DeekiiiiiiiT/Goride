/** Data quality: what the server sends, the changes, and the words and small rules the screens share. */
import { API_ENDPOINTS } from "../../../services/apiConfig";
import { publicAnonKey } from "../../../utils/supabase/info";
import { supabase } from "../../../utils/supabase/client";
import { placeWords } from "../parts-database/find/sectionShared";
import { count, lineOf } from "../platforms/platformsApi";
import type { GapId } from "./qualityUrl";

export type Overview = {
  fix: { parts: number; partCars: number; gone: number; goneFits: number; twice: number; inUse: number; makers: number; matches: number; schedules: number };
  matching: { state: "ok" | "late" | "off"; lastAt: string | null };
  gaps: Record<GapId, { have: number; of: number; missing: number }>;
  hidden: number;
};
/** One car this part waits on. `own`: the owner wrote the reason; otherwise Roam did. */
export type Fit = {
  id: string; carId: string; make: string; model: string; code: string | null; trim: string | null; engine: string | null;
  from: number | null; to: number | null; position: string | null; side: string | null; reason: string | null; own: boolean; url: string | null;
};
export type PartToCheck = { groupId: string; name: string; componentId: string | null; numbers: string[]; fits: Fit[] };
export type GonePart = { groupId: string; name: string | null; at: string | null; fits: number; cars: Array<{ make: string; model: string }> };
export type GapRow = { make: string; model?: string; cars: number; models?: number; from?: number | null; to?: number | null };
export type CarInUse = { id: string; make: string; model: string; chassis_code: string | null; catalog_trim: string | null; production_start_year: number | null; production_end_year: number | null };
export type LateMaker = { make_key: string; last_done_at: string | null };

const BASE = `${API_ENDPOINTS.catalog}/make-server-37f42386/admin/catalog/vehicle-quality`;
async function call<T>(path: string, body?: unknown): Promise<T> {
  const token = (await supabase.auth.getSession()).data.session?.access_token ?? "";
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, apikey: publicAnonKey };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { method: body === undefined ? "GET" : "POST", headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new Error("No connection. Nothing was changed. Try again.");
  }
  const answer = (await res.json().catch(() => null /* no answer to read: the status below decides */)) as (T & { error?: string }) | null;
  if (res.ok && answer) return answer;
  if (res.status === 403) throw new Error("Only the owner can do this.");
  throw new Error(answer?.error || "That didn't work. Try again.");
}
async function listOf<T>(path: string): Promise<T[]> {
  const answer = await call<T[]>(path);
  if (!Array.isArray(answer)) throw new Error("That didn't load. Try again.");
  return answer;
}

export const QUALITY_KEY = ["vehicle-quality"] as const;
export async function fetchOverview(): Promise<Overview> {
  const answer = await call<Overview>("/overview");
  if (!answer.fix || !answer.gaps || !answer.matching) throw new Error("That didn't load. Try again.");
  return answer;
}
export const fetchParts = () => listOf<PartToCheck>("/fits");
export const fetchGone = () => listOf<GonePart>("/gone");
export const fetchInUse = () => listOf<CarInUse>("/in-use");
export const fetchLateMakers = () => listOf<LateMaker>("/makers");
export const fetchGap = (gap: GapId, make: string) => listOf<GapRow>(`/gap?${new URLSearchParams(make ? { gap, make } : { gap })}`);

type Done = { done: number; ids: string[] };
/** `note`: undefined keeps each fit's own note, "" clears it. */
export const confirmFits = (ids: string[], note?: string) => call<Done>("/fits/confirm", note === undefined ? { ids } : { ids, note });
export const removeGone = (ids: string[]) => call<Done>("/gone/remove", { ids });
export const undoFits = (ids: string[]) => call<{ done: number }>("/undo", { ids });
export const retryMaker = (make: string) => call<unknown>("/makers/retry", { make });

/* ---------- words ---------- */
/** The owner's own words stay as written; what Roam wrote is said more plainly. */
export function reasonWords(fit: Pick<Fit, "reason" | "own">): string {
  const text = (fit.reason ?? "").trim();
  if (!text) return "Not checked yet";
  if (!fit.own && /not on the trusted list/i.test(text)) return "The website is not on your trusted list";
  return text[0].toUpperCase() + text.slice(1);
}
export const placeOf = (fit: Pick<Fit, "position" | "side">) => placeWords(fit.position, fit.side);
export const carName = (car: { make: string; model: string; code?: string | null }) => [car.make, car.model, car.code].filter(Boolean).join(" ");
export const numbersLine = (numbers: string[]) => (numbers.length < 2 ? numbers[0] ?? "" : `${numbers[0]} and ${count(numbers.length - 1, "more number")}`);
const unique = <T>(list: T[]) => [...new Set(list)];
export const reasonsOf = (fits: Fit[]) => unique(fits.map(reasonWords));
export const placesOf = (fits: Fit[]) => unique(fits.map(placeOf).filter(Boolean));
export function modelsOf(list: Array<{ make: string; model: string }>) {
  const seen = new Map<string, { make: string; model: string }>();
  for (const c of list) seen.set(`${c.make}|${c.model}`.toLowerCase(), { make: c.make, model: c.model });
  return [...seen.values()];
}
/** Cars that share one reason can be confirmed together. Different reasons need a look at each, so nothing is ticked. */
export const tickedAtFirst = (part: PartToCheck) => (reasonsOf(part.fits).length === 1 ? part.fits.map((f) => f.id) : []);
/** The one note of the owner that every ticked car carries, or null when they differ or Roam wrote it. */
export function sharedNote(fits: Fit[]): string | null {
  const note = fits[0]?.reason;
  return fits.length && note && fits.every((f) => f.own && f.reason === note) ? note : null;
}

const flat = (text: string) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
/** Every word typed must be somewhere in the text. */
export const hasWords = (text: string, q: string) => { const have = flat(text); return flat(q).split(/\s+/).every((w) => have.includes(w)); };
export const partWords = (p: PartToCheck) => [p.name, ...p.numbers, ...p.fits.flatMap((f) => [carName(f), placeOf(f)])].join(" ");

/** Everything the page checks, in the order it matters. Zero means it passed. */
export type Problem = { id: "parts" | "gone" | "twice" | "in-use" | "makers" | "matches" | "schedules" | "matching"; n: number; title: string; line: string; passed: string };
export function checksOf(o: Overview): Problem[] {
  const f = o.fix;
  return [
    { id: "parts", n: f.parts, title: f.parts === 1 ? "Part to check" : "Parts to check", line: `On ${count(f.partCars, "car")}`, passed: "Every part is checked" },
    { id: "gone", n: f.gone, title: f.gone === 1 ? "Part that is gone" : "Parts that are gone", line: `${count(f.goneFits, "fit")} ${f.goneFits === 1 ? "points" : "point"} at nothing`, passed: "Every fit has its part" },
    { id: "twice", n: f.twice, title: "Same car twice", line: "Join them or keep both", passed: "No car is in twice" },
    { id: "in-use", n: f.inUse, title: f.inUse === 1 ? "Car not in its manual" : "Cars not in their manual", line: "Still in use", passed: "Every car in use is in its manual" },
    { id: "makers", n: f.makers, title: f.makers === 1 ? "Maker not updated" : "Makers not updated", line: "From the manuals", passed: "Every maker is up to date" },
    { id: "matches", n: f.matches, title: f.matches === 1 ? "Match that disagrees" : "Matches that disagree", line: "Two sources say different things", passed: "Part matches agree" },
    { id: "schedules", n: f.schedules, title: f.schedules === 1 ? "Schedule to review" : "Schedules to review", line: "Service schedules", passed: "Service schedules agree" },
    { id: "matching", n: o.matching.state === "ok" ? 0 : 1, title: o.matching.state === "off" ? "Part matching is off" : "Part matching didn't run", line: "Finds parts for sister cars", passed: "Part matching is up to date" },
  ];
}

export const GAP: Record<GapId, { name: string; empty: string; missing: (n: number) => string; have: string; icon: string; from: string; to: string }> = {
  manual: { name: "Maker's manual", empty: "No manual yet", missing: (n) => `${count(n, "car")} ${n === 1 ? "has" : "have"} no manual yet`, have: "have a manual", icon: "menu_book", from: "#6d4aff", to: "#a855f7" },
  years: { name: "Manual for the right years", empty: "Manual is for other years", missing: (n) => `${count(n, "car")} ${n === 1 ? "needs" : "need"} another year`, have: "have the right years", icon: "calendar_month", from: "#0d9488", to: "#22c55e" },
  frame: { name: "Frame code", empty: "No frame code", missing: (n) => `${count(n, "car")} ${n === 1 ? "has" : "have"} no frame code`, have: "have a frame code", icon: "sell", from: "#2563eb", to: "#06b6d4" },
  parts: { name: "Parts", empty: "No parts yet", missing: (n) => `${count(n, "car")} ${n === 1 ? "has" : "have"} no parts yet`, have: "have parts", icon: "extension", from: "#f97316", to: "#ff5f6d" },
  numbers: { name: "Factory part numbers", empty: "No factory numbers yet", missing: (n) => `${count(n, "car")} ${n === 1 ? "has" : "have"} none yet`, have: "have factory numbers", icon: "tag", from: "#db2777", to: "#ff5fa2" },
};
export const dayWords = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Jamaica" }) : "");
export { count, lineOf };
