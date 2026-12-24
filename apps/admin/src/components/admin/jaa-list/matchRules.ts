// What Match up shows beside each other, kept out of the screens so it can be tested.
import type { MatchGroup, MatchOffer, MatchRow } from "./jaaApi";
import { tidyWords } from "./jaaFormat";

export const GROUPS: { id: MatchGroup; label: string; short: string; colour: string }[] = [
  { id: "same", label: "Same address", short: "Same", colour: "#34d399" },
  { id: "maybe", label: "Maybe", short: "Maybe", colour: "#fbbf24" },
  { id: "none", label: "No match", short: "No match", colour: "#e6f1f4" },
  { id: "done", label: "Done", short: "Done", colour: "#2dd4bf" },
];
/** The first group with something left to answer. */
export const firstOpen = (n: Record<MatchGroup, number>): MatchGroup => (n.same ? "same" : n.maybe ? "maybe" : n.none ? "none" : "done");
export const countGroups = (rows: MatchRow[]) => {
  const n: Record<MatchGroup, number> = { same: 0, maybe: 0, none: 0, done: 0 };
  for (const r of rows) n[r.group] += 1;
  return n;
};

/** The number as it is written ("113 1/4", "22-24", "77A"), starting from the one that was compared. */
export function numberText(address: string | null, no: string | null): string | null {
  if (!no) return null;
  const m = new RegExp(`(?<![\\d+])${no}[A-Za-z]?(?:\\s*[-–&]\\s*\\d+[A-Za-z]?)*(?:\\s+\\d\\s*/\\s*\\d)?(?![\\d+])`).exec(address ?? "");
  return (m?.[0] ?? no).replace(/\s*[-–]\s*/g, "-").toUpperCase();
}
/** The first number in our own address that isn't in a plus code. */
const ourNumber = (address: string | null) => /\d+/.exec((address ?? "").replace(/\S*\+\S*/g, " "))?.[0] ?? null;
/** "113 1/4 Red Hills Road" → "Red Hills Road": the address part that names the street. */
export function streetText(address: string | null): string | null {
  const parts = (address ?? "").replace(/\S*\+\S*/g, " ").split(",").map((p) => p.replace(/^[\s#]*\d+[A-Za-z]?(?:\s*[-–&]\s*\d+[A-Za-z]?)*(?:\s+\d\s*\/\s*\d)?\s+/, "").trim());
  return parts.find((p) => /[a-z]{3}/i.test(p) && /\b(road|rd|street|st|avenue|ave|drive|dr|lane|ln|boulevard|blvd|highway|hwy|parkway|pkwy|terrace|place|pl|crescent|close|way)\b\.?/i.test(p)) ?? parts.find((p) => /[a-z]{3}/i.test(p)) ?? null;
}

/** A brand Roam knows keeps its own spelling ("TotalEnergies"); JAA's shouting is tidied. */
export const brandWords = (s: string) => (/[a-z]/.test(s) ? s : tidyWords(s));

export type Mark = { label: string; short: string; ours: string | null; jaa: string | null; same: boolean | null };
export function marks(r: MatchRow, o: MatchOffer): Mark[] {
  return [
    { label: "Brand", short: "Brand", ours: r.brand, jaa: brandWords(o.brand), same: o.same_brand },
    { label: "Street number", short: "Number", ours: numberText(r.address, o.same_number ? o.street_no : ourNumber(r.address)), jaa: numberText(o.address, o.street_no), same: o.same_number },
    { label: "Street", short: "Street", ours: streetText(r.address) ?? (o.same_street ? "In the name" : null), jaa: tidyWords(o.street ?? streetText(o.address)) || null, same: o.same_street },
    { label: "Parish", short: "Parish", ours: r.parish, jaa: tidyWords(o.parish) || null, same: o.same_parish },
  ];
}

/** Ticked to start with only when nothing differs: the same brand, or neither side has one. */
export const startsTicked = (r: MatchRow) => r.offers[0]?.same_brand !== false;

/** The one chip that says why a "maybe" needs a look. */
export function hint(r: MatchRow): { text: string; warn: boolean } | null {
  const o = r.offers[0];
  if (r.was && !o) return { text: "JAA dropped its match", warn: true };
  if (!o) return null;
  if (r.offers.length > 1) return { text: `${r.offers.length} to pick from`, warn: true };
  if (o.same_brand === false) return { text: "Different brand", warn: true };
  if (o.same_number === false) return { text: "Different number", warn: true };
  const why = o.reason ?? "";
  return { text: why.startsWith("Same name") ? "Same name" : why.includes("street") ? "Same brand and street" : why.includes("area") ? "Same brand and area" : "Looks close", warn: false };
}

/** An address split so the part that was compared can be marked: "54 Main Street" + "May Pen". */
export function splitAddress(address: string | null, no: string | null): { hit: string; rest: string } {
  const parts = (address ?? "").split(",").map((p) => p.trim()).filter(Boolean);
  const i = no ? parts.findIndex((p) => new RegExp(`(?<!\\d)${no}(?!\\d)`).test(p)) : -1;
  return i < 0 ? { hit: "", rest: parts.join(", ") } : { hit: parts[i], rest: parts.filter((_p, k) => k !== i).join(", ") };
}

export const findMine = (rows: MatchRow[], q: string) => {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  return rows.filter((r) => {
    const hay = [r.name, r.brand, r.address, r.parish, r.answer?.site_name].join(" ").toLowerCase();
    return words.every((w) => hay.includes(w));
  });
};
export const mapsLink = (q: string) => `https://www.google.com/maps/search/?${new URLSearchParams({ api: "1", query: q })}`;
