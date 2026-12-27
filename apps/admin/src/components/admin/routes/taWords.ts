// The Transport Authority's page: what it is sent, and the plain words for each thing to look at.
import type { Country, Way } from "./roadApi";
import { kindName, money } from "./roadFormat";

export type Part = "prices" | "routes" | "look" | "later";
export type Notice = { id: string; title: string; day: string | null; state: "new" | "read" | "held" | "unknown" | "no_file"; rows: number; read_at: string | null };
export type TaHome = { on: boolean; running: boolean; good_at: string | null; never: boolean; failing: string | null; error: string | null; more: boolean; prices: number; routes: number; later: number; look: number; places: number; areas: string[]; notices: Notice[] };
export type TaItem = {
  key: string; kind: "price" | "later" | "new_route" | "place" | "gone" | "unsure" | "notice" | "held"; why: "odd" | "stand" | null; route: string | null; way?: Way; type: string | null; area: string | null; from: string | null; to: string | null; via: string | null;
  was: number | null; amount: number | null; start: string | null; rows: number | null; live: boolean; facts: { km?: number | null; stand?: number; should?: number; two?: number; old?: number; title?: string; day?: string | null; why?: string | null; maybe?: { id: string; name: string; area: string }[] };
};
export type TaList = { total: number; live: number; seen: string; rows: TaItem[] };

/** "2026-07-01" is a day, not a moment: it must not slip to 30 June in Jamaica. */
export const dayOf = (day: string | null) => (day ? new Date(`${day.slice(0, 10)}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");
const JAMAICA = "America/Jamaica";
const onDay = (at: number) => new Date(at).toLocaleDateString("en-CA", { timeZone: JAMAICA });
export function checkedLine(h: Pick<TaHome, "good_at" | "never" | "error" | "on" | "failing">, now = Date.now()): { text: string; bad: boolean } {
  const why = h.error ? `. ${h.error}` : "", off = h.on ? "" : ". The daily check is off";
  if (h.never || !h.good_at) return { text: h.error ? `Not checked yet${why}` : `Not checked yet${off}`, bad: Boolean(h.error) };
  const at = Date.parse(h.good_at), time = new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: JAMAICA }).toLowerCase(), day = onDay(at);
  const when = day === onDay(now) ? `today, ${time}` : day === onDay(now - 86_400_000) ? `yesterday, ${time}` : new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: JAMAICA });
  const old = now - at > 2 * 86_400_000;
  return { text: `Checked ${when}${old || h.failing ? why : ""}${off}`, bad: old || Boolean(h.failing) };
}
const m = (n: number | null | undefined, c: Country) => money(n, c);
/** One plain sentence: why this needs a person. */
export function whyLine(i: TaItem, c: Country): string {
  switch (i.kind) {
    case "price": return i.why === "stand" ? `You were told ${m(i.facts.stand, c)} at the stand. The Authority says ${m(i.amount, c)}` : `${m(i.was, c)} to ${m(i.amount, c)} is a much bigger change than the others`;
    case "unsure": return i.facts.two ? `The notice has two prices for it: ${m(i.amount, c)} and ${m(i.facts.two, c)}` : `The notice says ${m(i.amount, c)}, but its own rule gives ${i.facts.should ? m(i.facts.should, c) : "another price"}`;
    case "place": return `${i.rows} ${i.rows === 1 ? "route needs" : "routes need"} it${i.area ? ` · ${i.area}` : ""}`;
    case "gone": return "The Authority stopped listing this route";
    case "notice": return i.facts.why || "This notice has no file to read";
    case "held": return i.facts.why || "It looked wrong, so we changed nothing";
    case "new_route": return `${i.type ? kindName(i.type, c.transport) : "Kind not known"}${i.area ? ` · ${i.area}` : ""}`;
    default: return i.start ? `From ${dayOf(i.start)}` : "";
  }
}
export const titleOf = (i: TaItem) => (i.kind === "place" ? `Where is ${i.from}?` : i.kind === "notice" || i.kind === "held" ? i.facts.title || "Notice" : `${i.from} → ${i.to}`);
/** What "Use all" is about to do. Only the owner's yes changes a fare people see. */
export function askAll(part: Part, d: Pick<TaList, "total" | "live">, owner: boolean): { title: string; text: string } {
  const n = d.total.toLocaleString("en-US"), s = d.total === 1 ? "" : "s", live = d.live.toLocaleString("en-US"), are = d.live === 1 ? "is" : "are";
  if (part === "routes") return { title: `Add ${n} new route${s}?`, text: "They go under To check. Nobody sees them yet." };
  if (part === "later") return { title: `Use ${n} price${s} when the day comes?`, text: "Each one starts by itself on its day." };
  return { title: `Change ${n} price${s}?`, text: !d.live ? "None are live now." : owner ? `${live} ${are} live now. People see the new price at once.` : `${live} ${are} live now. The owner still has to publish ${d.live === 1 ? "it" : "those"}.` };
}
export const NOTICE_STATE = { new: ["To read", "pm-chip-wait"], read: ["Read", "pm-chip-used"], held: ["Kept aside", "pm-chip-wait"], unknown: ["Couldn't read", "pm-chip-fix"], no_file: ["No file", ""] } as const;
