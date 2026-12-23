/**
 * Reads the Fuel Prices file (CSV) staff download from JAA after signing in (docs/plans/dominion-jaa.md §15).
 * One odd value refuses the whole file: a half-read price list is worse than last week's.
 */
export const MAX_FILE = 2_000_000;
const MAX_ROWS = 5000;
const NEEDED = ["region_name", "market_company_name", "fuel_vendor_name", "address", "fuel_type_name", "fuel_price", "fuel_price_date"] as const;

export type ReportRow = { company: string; station: string; address: string; parish: string; fuel: string; price: string; price_date: string };
/** Its message is written for staff. */
export class ReportError extends Error {}

/** CSV cells; an address may hold line breaks inside quotes. */
export function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    if (row.length > 1 || row[0].trim()) rows.push(row);
    row = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") endRow();
    else if (ch !== "\r") cell += ch;
  }
  if (quoted) throw new ReportError("This file was cut short. Download it from JAA again.");
  if (cell || row.length) endRow();
  return rows;
}

/** "12/18/2026 00:00:00" (month first) → "2026-12-18"; null for anything else. */
export function reportDate(text: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(20\d{2})(?:\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)?$/i.exec(text.trim());
  if (!m) return null;
  const iso = `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}

export function readReport(csv: string): ReportRow[] {
  const [head, ...body] = csvRows(csv.replace(/^\uFEFF/, ""));
  const names = (head ?? []).map((h) => h.trim().toLowerCase());
  const at = Object.fromEntries(NEEDED.map((n) => [n, names.indexOf(n)])) as Record<(typeof NEEDED)[number], number>;
  if (NEEDED.some((n) => at[n] < 0 || names.lastIndexOf(n) !== at[n])) throw new ReportError("This isn't JAA's Fuel Prices file. Nothing was saved.");
  if (!body.length) throw new ReportError("There are no prices in this file.");
  if (body.length > MAX_ROWS) throw new ReportError("This file is too big to be JAA's Fuel Prices file.");
  const line = (s: string) => s.replace(/\s+/g, " ").trim();
  return body.map((cells, i) => {
    const bad = (what: string) => new ReportError(`Row ${i + 2} ${what}. Nothing was saved. Download the file from JAA again.`);
    if (cells.length !== names.length) throw bad("is broken");
    const company = line(cells[at.market_company_name]);
    const station = line(cells[at.fuel_vendor_name]);
    const fuel = line(cells[at.fuel_type_name]);
    const price = cells[at.fuel_price].trim();
    const price_date = reportDate(cells[at.fuel_price_date]);
    if (!company || !station || !fuel) throw bad("has no brand, station or fuel");
    if (!/^\d{1,4}(\.\d{1,6})?$/.test(price) || Number(price) < 0.01) throw bad("has a price Roam can't read");
    if (!price_date) throw bad("has a date Roam can't read");
    // JAA writes the address on separate lines.
    const address = cells[at.address].split(/\r?\n/).map((s) => line(s).replace(/[\s,]+$/, "")).filter(Boolean).join(", ");
    return { company, station, address, parish: line(cells[at.region_name]), fuel, price, price_date };
  });
}
