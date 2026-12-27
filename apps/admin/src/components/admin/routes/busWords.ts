// Buses: what the server sends, and the plain words for why a stop needs a closer look (docs/plans/jutc-buses.md §6).
import { checkedLine } from "./taWords";
import type { Town } from "./roadApi";

export type BusHome = { name: string; read_at: string | null; error: string | null; running: boolean; more: boolean; held: string | null; buses: number; left: number; done: number; first_left: number; first_all: number; first_name: string | null };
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
