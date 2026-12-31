/** Pending catalog: one job per car. What the server sends, and the small rules the screens share. Plan: docs/plans/dominion-pending-catalog.md */
import { API_ENDPOINTS } from "../../../services/apiConfig";
import { publicAnonKey } from "../../../utils/supabase/info";
import { supabase } from "../../../utils/supabase/client";
import { yearWords } from "../platforms/platformsApi";

export type StepState = "open" | "closed" | "done";
export type Next = "kind" | "manual" | "schedule" | "page" | "answer" | "parts" | "check" | null;
export type Stop = "car" | "book" | "page" | "parts";
export type WaitingItem = { job: string; app: "plug" | "fleet"; make: string; model: string; frame: string | null; from: number | null; to: number | null; cc: number | null; fuel: string | null; waiting: number };
export type CarFace = {
  id: string; make: string; model: string; trim: string | null; frame: string | null; engine: string | null; cc: number | null; powertrain: string | null; fuel: string | null; market: string | null;
  from: number | null; fromMonth: number | null; to: number | null; toMonth: number | null;
};
export type Steps = { car: StepState; manual: StepState; schedule: StepState; page: StepState; parts: StepState };
export type Counts = { parts: number; ready: number; missing: number; question: number; checking: number; questions: number; pages: number };
export type CarItem = CarFace & { why: "in_use" | "started" | null; steps: Steps; next: Next; counts: Counts; gaps: string[] };
export type JobItem = WaitingItem | CarItem;
export type JobList = { needs: number; history: number; other: number; items: JobItem[] };
export type Book = { id: string; title: string; type: string; status: "reading" | "waiting_check" | "checked"; from: number | null; to: number | null; rules: number; oil: boolean; toCheck: number };
export type Page = { id: string; site: string | null; grade: string | null; url: string | null; sections: number };
export type PartState = "ready" | "not_on_car" | "question" | "checking" | "not_found" | "missing";
export type Part = {
  code: string; label: string; componentId: string | null; state: PartState; numbers: string[] | null; notOnCar: { scope: string; reason: string | null } | null; question: string | null;
  section: { id: string; number: string | null; name: string; url: string | null; drawing: string | null } | null;
};
export type Span = [number, number];
export type CarJob = CarItem & {
  job: boolean; kind: string | null; build: Span | null; manual: { missing: Span[] }; schedule: { missing: Span[] }; books: Book[]; pages: Page[]; parts: Part[];
  oil: Record<string, string> | null; find: { name: string | null; manual: string | null; schedule: string | null };
};
export type BookAnswer = { id: string; title: string; type: string; status: Book["status"] | string; why: string | null; from: number | null; to: number | null; cars: number };

export class Refused extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) { super(message); }
}
const BASE = `${API_ENDPOINTS.catalog}/make-server-37f42386/admin/car-jobs`;
async function call<T>(path = "", method = "GET", body?: unknown): Promise<T> {
  const token = (await supabase.auth.getSession()).data.session?.access_token ?? "";
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, apikey: publicAnonKey };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new Refused(method === "GET" ? "No connection. Try again." : "Couldn't save. Try again", 0);
  }
  const answer = (await res.json().catch(() => null /* cut off on the way: treated as failed below */)) as { error?: string; code?: string } | null;
  if (res.ok && answer) return answer as T;
  throw new Refused(res.status === 403 ? "You can only look at this" : answer?.error || "That didn't work. Try again.", res.ok ? 0 : res.status, answer?.code);
}
export const carJobsApi = {
  list: (list: "needs" | "history") => call<JobList>(`?list=${list}`),
  count: () => call<{ waiting: number }>("/count").then((a) => { if (typeof a.waiting !== "number") throw new Refused("Couldn't count the cars", 0); return a.waiting; }),
  one: (id: string) => call<CarJob | { movedTo: string }>(`/${encodeURIComponent(id)}`),
  book: (id: string, manual: string) => call<BookAnswer>(`/${id}/book/${manual}`),
  start: (carId: string) => call<{ id: string; already: boolean }>("", "POST", { carId }),
  cantFind: (id: string, what: string) => call(`/${id}/gaps/${what}`, "POST", {}),
  lookAgain: (id: string, what: string) => call(`/${id}/gaps/${what}`, "DELETE"),
  notOnCar: (id: string, part: string, reason: string) => call(`/${id}/not-on-car/${part}`, "POST", { reason }),
  onCarAfterAll: (id: string, part: string, all = false) => call(`/${id}/not-on-car/${part}${all ? "?all=1" : ""}`, "DELETE"),
};
export const JOBS_KEY = ["car-jobs"] as const;

/* ---------- words ---------- */
export const isWaiting = (i: JobItem): i is WaitingItem => "job" in i && typeof i.job === "string";
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec"];
/** Months are counted as year × 12 + month, so a book and a car can be compared. */
export const monthWords = (n: number) => `${MONTH[(n - 1) % 12]} ${Math.floor((n - 1) / 12)}`;
/** A car still being made has no last month: the server sends a far-off one. */
const FAR = 2100 * 12;
export function spanWords([a, b]: Span): string {
  if (a < 1900 * 12) return b > FAR ? "all years" : `up to ${monthWords(b)}`;
  return b > FAR ? `${monthWords(a)} on` : a === b ? monthWords(a) : `${monthWords(a)} – ${monthWords(b)}`;
}
export const spansWords = (list: Span[]) => list.map(spanWords).join(" and ");
export const bookDates = (b: Pick<Book, "from" | "to">) => (b.from == null && b.to == null ? "No dates in it" : spanWords([b.from ?? 0, b.to ?? FAR + 1]));
/** "2016 – 2020 · 1.0 petrol · M900A" */
export function factsLine(c: Pick<CarFace, "from" | "to" | "cc" | "fuel" | "frame"> & { powertrain?: string | null }): string {
  const years = yearWords(c.from, c.to).replace("–", " – ");
  const size = c.cc && c.powertrain !== "bev" ? (c.cc / 1000).toFixed(1) : "";
  const kind = c.powertrain === "hev" ? "hybrid" : c.powertrain === "phev" ? "plug-in hybrid" : c.powertrain === "bev" ? "electric" : c.powertrain === "mhev" ? "mild hybrid" : (c.fuel ?? "").toLowerCase();
  return [years, [size, kind].filter(Boolean).join(" "), c.frame].filter(Boolean).join(" · ");
}
export const bookState = (s: Steps): StepState => (s.manual === "open" || s.schedule === "open" ? "open" : s.manual === "closed" || s.schedule === "closed" ? "closed" : "done");
export const roadOf = (s: Steps): Record<Stop, StepState> => ({ car: s.car, book: bookState(s), page: s.page, parts: s.parts });
export const stopOf = (next: Next): Stop | null => (next === "kind" ? "car" : next === "manual" || next === "schedule" ? "book" : next === "page" ? "page" : next ? "parts" : null);
const some = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** One line saying what is missing, and the button that puts it right. */
export function nextWords(i: JobItem): { line: string; button: string } {
  if (isWaiting(i)) return { line: "We don't know the exact car", button: "Say which car" };
  const { counts: n, steps: s } = i;
  switch (i.next) {
    case "kind": return { line: "Petrol, hybrid, diesel or electric?", button: "Say which one" };
    case "manual": return { line: s.schedule === "open" ? "Needs its manual and schedule" : "Needs its manual", button: "Add manual" };
    case "schedule": return { line: "Needs its service schedule", button: "Find the schedule" };
    case "page": return { line: "Needs its catalogue page", button: "Add main page" };
    case "answer": return { line: some(n.question, "part needs your answer", "parts need your answer"), button: `Answer ${some(n.questions, "question", "questions")}` };
    case "parts": return { line: some(n.missing, "part still missing", "parts still missing"), button: "Add parts" };
    case "check": return { line: some(n.checking, "part to check", "parts to check"), button: "Check parts" };
    default: return { line: "Ready", button: "Open" };
  }
}
/** History: what could not be found. */
export function gapWords(gaps: string[]): string {
  const parts = gaps.filter((g) => !["manual", "schedule", "main_page"].includes(g)).length;
  const words = [gaps.includes("manual") ? "manual" : "", gaps.includes("schedule") ? "schedule" : "", gaps.includes("main_page") ? "catalogue page" : ""].filter(Boolean);
  return [words.length ? `No ${words.join(", ").replace(/, ([^,]*)$/, " or $1")} found` : "", parts ? some(parts, "part not found", "parts not found") : ""].filter(Boolean).join(" · ");
}
export const matchesText = (i: JobItem, q: string) => {
  const hay = [i.make, i.model, i.frame, isWaiting(i) ? "" : i.trim].filter(Boolean).join(" ").toLowerCase();
  return q.trim().toLowerCase().split(/\s+/).every((w) => hay.includes(w));
};
/** The words to search the web with: the maker's own where they are on file, English where not. */
export function findUrl(car: Pick<CarJob, "make" | "model" | "frame" | "find" | "from" | "to">, what: "manual" | "schedule"): string {
  const own = car.find[what];
  const text = own
    ? own.replace("{model}", car.find.name || car.model).replace("{frame}", car.frame ?? "")
    : [car.make, car.model, car.frame, yearWords(car.from, car.to), what === "manual" ? "owner's manual pdf" : "maintenance schedule pdf"].filter(Boolean).join(" ");
  return `https://www.google.com/search?q=${encodeURIComponent(text.replace(/\s+/g, " ").trim())}`;
}
