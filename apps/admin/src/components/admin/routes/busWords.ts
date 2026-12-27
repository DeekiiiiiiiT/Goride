// Buses: what the server sends, and the plain words for why a stop needs a closer look (docs/plans/jutc-buses.md §6).
import { checkedLine } from "./taWords";
import type { Town } from "./roadApi";

export type BusHome = { name: string; read_at: string | null; error: string | null; running: boolean; more: boolean; held: string | null; buses: number; left: number; done: number; first_left: number; first_all: number; first_name: string | null; /** Out, and people can see it. */ live: number; /** Out, but it lost a stop or its fare. */ hidden: number; ready: number; /** Which ones are ready: Publish all works only on these. */ ready_mark: string | null; reports: number };
export type Doubt = "no_pin" | "no_town" | "area" | "shared" | "named" | "ours";
export type StopRow = { id: string; name: string; area: string | null; town: string | null; buses: number; lat: number | null; lng: number | null; doubt: Doubt[]; alone: boolean };
export type StopList = { total: number; rows: StopRow[] };
export type GroupStop = { id: string; name: string; lat: number; lng: number; town: string; buses: number; seen: string };
export type OurPlace = { id: string; name: string; type: string; address: string | null; lat: number; lng: number; usable: boolean; metres: number | null };
export type OneStop = {
  id: string; name: string; area: string | null; lat: number | null; lng: number | null; town: Town | null; seen: string; checked: boolean; /** On a bus people can see. */ live: boolean; alone: boolean; doubt: Doubt[];
  place: { id: string; name: string; own: boolean; with: string[] } | null; buses: { number: string; kind: string; from: string; to: string }[]; towns: Town[]; ours: OurPlace[];
};
export type NextUp = { left: number; group?: GroupStop[]; stop?: OneStop };

export const busesWord = (n: number) => `${n} ${n === 1 ? "bus" : "buses"}`;
export const farLine = (m: number | null) => (m === null ? "" : m < 1000 ? `${Math.round(m / 10) * 10} m away` : `${(m / 1000).toFixed(1)} km away`);
/** One plain line for each reason. */
export function doubtLines(s: Pick<OneStop, "doubt" | "alone" | "area" | "towns" | "name">, company: string): string[] {
  const say: Record<Doubt, string> = { no_pin: `${company} has no good pin for it`, no_town: "The pin isn't in a town we know", area: `${company} says ${s.area}, but the pin isn't there`, shared: "Another stop is in the same spot", named: `The pin is far from ${s.towns[0]?.name || s.name}`, ours: "We may already have this stop" };
  return [...(s.alone ? ["Someone said this pin looks wrong"] : []), ...s.doubt.map((d) => say[d])];
}
/** The button under a group: it counts the ones that weren't tapped. */
export const rightLabel = (all: number, wrong: number) => (wrong === 0 ? `All ${all} are right` : wrong === all ? "Look at them one by one" : all - wrong === 1 ? "The other one is right" : `The other ${all - wrong} are right`);
/** The same words as the Transport Authority's line. Nothing reads this page by itself yet, so an old reading isn't a fault. */
export function readLine(h: BusHome, now = Date.now()): { text: string; bad: boolean } {
  if (!h.read_at) return { text: h.error || "Not loaded yet", bad: Boolean(h.error) };
  const line = checkedLine({ good_at: h.read_at, never: false, error: null, on: true, failing: null }, now);
  return { text: h.error ? `${line.text}. ${h.error}` : line.text, bad: Boolean(h.error) };
}

export type Part = "all" | "ready" | "live" | "hidden" | "waiting" | "down" | "reports";
export type Lack = "start" | "end" | "same" | "fare";
export type BusRow = { id: string; number: string; kind: string; state: "to_check" | "published" | "taken_down"; from: string; to: string; loop: boolean; cash: number | null; card: number | null; missing: Lack[]; reports: number };
export type BusList = { total: number; rows: BusRow[] };
type DeskFare = { amount: number; came_from: "page" | "typed"; note: string | null; checked: string | null };
export type DeskBus = Omit<BusRow, "cash" | "card" | "reports"> & {
  name: string; company: string; seen: string; missed: number; published_at: string | null; stops: { id: string; name: string; lat: number | null; lng: number | null; town: string | null; checked: boolean }[]; fares: Partial<Record<"cash" | "card" | "c1" | "c2", DeskFare>>;
  reports: { what: string; stop: string | null; amount: number | null; note: string | null; at: string }[];
};
export const PARTS: [Part, string][] = [["all", "All buses"], ["ready", "Ready"], ["live", "Live"], ["waiting", "Needs something"], ["hidden", "Hidden"], ["reports", "Reported"], ["down", "Taken down"]];
export const KINDS: [string, string][] = [["", "Any kind"], ["city", "City"], ["express", "Express"], ["premium", "Premium"], ["country", "Country"]];
export const kindWord = (kind: string) => KINDS.find(([k]) => k === kind)?.[1] ?? kind;
/** Where a bus stands: the word, and its colour. */
export const standing = (b: Pick<BusRow, "state" | "missing">): [string, string] => (b.state === "taken_down" ? ["Taken down", ""] : b.state === "published" ? (b.missing.length ? ["Hidden", "pm-chip-fix"] : ["Live", "pm-chip-used"]) : b.missing.length ? ["Needs something", "pm-chip-wait"] : ["Ready", "pm-chip-plug"]);
export const lineName = (b: Pick<BusRow, "from" | "to" | "loop">) => (b.loop ? `${b.from}, and back round` : `${b.from} – ${b.to}`);
/** What it still needs before people can see it. */
export const lackLine = (lack: Lack, b: Pick<BusRow, "from" | "to">): string => ({ start: `${b.from} isn't checked yet`, end: `${b.to} isn't checked yet`, same: "Both ends are the same place", fare: "No fare yet" })[lack];
export const saidLine = (r: DeskBus["reports"][number], money: (n: number) => string): string => (r.what === "fare" ? (r.amount ? `Fare is wrong: paid ${money(r.amount)}` : "Fare is wrong") : r.what === "stop" ? `Stop is wrong: ${r.stop || "a stop"}` : r.what === "not_running" ? "It doesn't run" : "Something else");
