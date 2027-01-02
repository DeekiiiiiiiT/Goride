/**
 * A bill's lines in words: the same ones on the owner's page, on Roam's page and on the printed bill.
 * The amounts come from the database as they are; nothing is added up here.
 */
type Json = Record<string, unknown>;
export type BillRow = { what: string; small?: string; minor: number };

export const SERVICE: Record<string, string> = { rideshare: "Rideshare", rental: "Rental" };
/** J$1,000, with cents only when there are some, and -J$5 when it is taken off. */
export const jmd = (minor: number): string => `${minor < 0 ? "-" : ""}J$${(Math.abs(minor) / 100).toLocaleString("en-US", { minimumFractionDigits: minor % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const many = (n: number, one: string): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : `${one}s`}`;
/** 12 January, or 12 January 2027. */
export const dayOf = (day: string, year = false): string => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC", ...(year ? { year: "numeric" } : {}) });
/** January 2027 */
export const monthOf = (day: string): string => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const num = (v: unknown) => Number(v ?? 0);

export function billRows(lines: unknown): BillRow[] {
  const all = (Array.isArray(lines) ? lines : []) as Json[];
  const steps = [...all, ...all.flatMap((l) => (Array.isArray(l.of) ? l.of as Json[] : []))].filter((l) => l.kind === "vehicles");
  const both = new Set(steps.map((l) => l.serviceLine)).size > 1;
  const cars = (l: Json) => `${both && SERVICE[String(l.serviceLine)] ? `${SERVICE[String(l.serviceLine)]}, ` : ""}${many(num(l.vehicles), "car")} × ${jmd(num(l.eachMinor))}`;
  const count = (l: Json) => (l.chargedBy === "company" ? "" : `, ${many(num(l.count), l.chargedBy === "card" ? "card" : "car")} × ${jmd(num(l.eachMinor))}`);
  return all.map((l): BillRow => {
    const minor = num(l.minor), months = num(l.months);
    switch (l.kind) {
      case "vehicles": return { what: cars(l), minor };
      case "flat": return { what: String(l.name ?? "Package"), minor };
      case "least": return { what: `Up to the smallest charge, ${jmd(num(l.leastMinor))}`, minor };
      case "year": {
        const of = (Array.isArray(l.of) ? l.of as Json[] : []).filter((x) => x.kind === "vehicles").map(cars).join(", ");
        return { what: months < 12 ? `12 months for the price of ${months}` : "12 months", small: `${of ? `${of}. ` : ""}${jmd(num(l.monthMinor))} a month`, minor };
      }
      case "more": return { what: "More than the year was paid for", small: `${jmd(num(l.nowMinor))} a month now, ${jmd(num(l.paidMinor))} paid for${months < 12 ? ", at the yearly price" : ""}`, minor };
      case "extra": return { what: `${String(l.name ?? "Extra")}${count(l)}`, minor };
      case "reads": return { what: `${num(l.count).toLocaleString("en-US")} more photo reads`, minor };
      case "part": return { what: `Only ${num(l.days)} of ${num(l.of)} days`, minor };
      case "add": return {
        what: l.why === "stays" ? `${String(l.name)} for ${monthOf(String(l.from))}` : `${String(l.name)}, from ${dayOf(String(l.from))}`,
        small: `${jmd(num(l.newMinor) - num(l.oldMinor))} more a month${num(l.days) < num(l.of) ? `, ${num(l.days)} of ${num(l.of)} days` : ""}${months < 12 ? ", at the yearly price" : ""}`, minor,
      };
      default: return { what: String(l.name ?? "Other"), minor };
    }
  });
}
/** What a bill is for: "January 2027", "20 to 31 January 2027", "A year from February 2027". */
export function billFor(b: Json): string {
  const from = String(b.from), to = String(b.to);
  if (b.kind === "year") return `A year from ${monthOf(from)}`;
  if (b.kind === "last") return `Last bill, ${monthOf(from)}`;
  return from.endsWith("-01") ? monthOf(from) : `${Number(from.slice(8))} to ${dayOf(to, true)}`;
}
/** Adds the words to one bill, wherever it came from. */
export const withWords = (b: Json): Json => ({ ...b, for: billFor(b), ...(Array.isArray(b.lines) ? { rows: billRows(b.lines), lines: undefined } : {}) });
