import type { Change, Country, Ready, Taxi } from "./roadApi";

export const money = (n: number | string | null | undefined, country?: Pick<Country, "money_sign">) => {
  if (n === null || n === undefined || n === "") return "";
  const value = Number(n);
  return `${country?.money_sign ?? "$"}${value.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 })}`;
};
export const isBus = (type: string, taxis?: Taxi[]) => type === "rural_stage" || taxis?.find((t) => t.slug === type)?.icon === "bus";
export const kindName = (type: string, taxis?: Taxi[]) => taxis?.find((t) => t.slug === type)?.name ?? "Taxi";
export const STATE = { published: ["Published", "pm-chip-used"], ready: ["Ready", "pm-chip-plug"], to_check: ["To check", "pm-chip-wait"], unknown: ["Not known", ""], taken_down: ["Taken down", ""] } as const;
/** A plain day ("2026-07-01") stays that day, wherever the computer is. */
const moment = (at: string) => new Date(at.length === 10 ? `${at}T12:00:00` : at);
export const dayMonth = (at: string) => moment(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(moment(at).getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
/** "7 people this week" */
export function peopleLine(people: number, firstAt: string, now = Date.now()) {
  const days = (now - Date.parse(firstAt)) / 86_400_000;
  return `${people} ${people === 1 ? "person" : "people"} ${days <= 7 ? "this week" : days <= 31 ? "this month" : `since ${dayMonth(firstAt)}`}`;
}
export function changeLine(c: Change, country: Country | undefined, names: { ab: string; ba: string }) {
  const m = (v: string | null) => money(v, country), kind = (v: string | null) => kindName(v || "", country?.transport), way = c.way ? names[c.way] : "";
  switch (c.what) {
    case "added": return "Added";
    case "loaded": return `Loaded from ${c.now || "a file"}`;
    case "published": return `Published${c.now ? ` at ${m(c.now)}` : ""}`;
    case "taken_down": return "Taken down";
    case "fare": return c.was ? `Fare ${m(c.was)} → ${m(c.now)}` : `Fare ${m(c.now)}`;
    case "official": return c.was ? `Transport Authority fare ${m(c.was)} → ${m(c.now)}` : `Transport Authority fare ${m(c.now)}`;
    case "stand": return c.now ? `Leaves from ${c.now}` : "Stand taken off";
    case "kind": return `${kind(c.was)} → ${kind(c.now)}`;
    case "via": return c.now ? `Passes ${c.now}` : "Via taken off";
    case "ready": return "Ready to publish";
    case "goes_back": return `Goes this way too: ${way}`;
    default: return `Doesn't go this way: ${way}`;
  }
}
export const READY: [keyof Ready, string][] = [["map", "Map area"], ["money", "Money"], ["clock", "Clock and week"], ["phone", "Phone numbers"], ["areas", "Area names"], ["emergency", "Emergency numbers"], ["towns", "Towns on the map"], ["places", "Places"], ["papers", "Papers a car needs"]];
export const readyCount = (r: Ready) => READY.filter(([key]) => r[key]).length;

export const DAYS = [["mon", "Mon"], ["tue", "Tue"], ["wed", "Wed"], ["thu", "Thu"], ["fri", "Fri"], ["sat", "Sat"], ["sun", "Sun"]] as const;
export type Opening = Record<string, [string, string] | null>;
export type Hours = { mode: "unknown" | "all" | "some"; from: string; to: string; days: string[] };
/** One set of hours for the days that are ticked. Hours that differ by day can't be shown this way: null. */
export function readHours(raw: unknown): Hours | null {
  const empty: Hours = { mode: "unknown", from: "05:00", to: "22:00", days: DAYS.map(([d]) => d) };
  if (!raw || typeof raw !== "object") return empty;
  const open = Object.entries(raw as Opening).filter((d): d is [string, [string, string]] => Array.isArray(d[1]));
  if (!open.length) return empty;
  const [from, to] = open[0][1];
  if (open.some(([, h]) => h[0] !== from || h[1] !== to)) return null;
  if (from === "00:00" && to === "24:00" && open.length === 7) return { ...empty, mode: "all" };
  return { mode: "some", from, to, days: open.map(([d]) => d) };
}
export const writeHours = (h: Hours): Opening | null => (h.mode === "unknown" ? null : Object.fromEntries(DAYS.map(([d]) => [d, h.mode === "all" ? ["00:00", "24:00"] : h.days.includes(d) ? [h.from, h.to] : null])) as Opening);
export const WHAT: Record<string, string> = { closed: "It's closed", moved: "It moved", hours: "Wrong hours", price: "Wrong price", not_here: "It isn't here", other: "Something else" };
