/**
 * 7 Dec 2026 — the checker reads a page by its rows (docs/manuals-self-running-audit.md §0, "Checker readers").
 *
 * Before, a second / third read was the whole page read again from scratch, and Roam then looked for "the same row" in
 * that answer by its printed words. In a big table ("Long van, except Just Low, Deluxe (3/6, 2/5, 3/6/9 passengers), full
 * load") or a lamp list with one line per fitting ("Side marker lamp — LED headlamp"), the checker writes the row in its
 * own words, so most rows came back "found nothing" and waited for a person.
 *
 * Now the checker is handed the page's rows by their own words and asked what the page prints for each one. It is never
 * shown Roam's figure (only a tyre's size, which is how the table names the row), so it cannot simply agree. Each answer
 * comes back under the row's number, so nothing has to be matched by words.
 */

/** One row the checker is asked about. */
export type CheckRow = {
  n: number;
  kind: string;
  /** The stored key: "front" / "rear" for a tyre, a bulb position code, "coolant_capacity_l" ... */
  specKey: string;
  /** The page's own words for the row (its printed remark, or its label when there is no remark). */
  words: string | null;
  /** A tyre's size: the table names its rows by size, so it is given; the pressure is what is checked. */
  tyreSize?: string | null;
};

/** One answer: the figure the page prints for row `n`, in the stored shape of its kind, or null when not printed. */
export type CheckAnswer = { n: number; value: Record<string, unknown> | null };

/** The most rows asked in one question; a bigger page is asked in parts (groupByPage). */
export const CHECK_MAX_ROWS = 60;
const MAX_ROWS = CHECK_MAX_ROWS;

function itemName(row: CheckRow): string {
  const key = String(row.specKey ?? "").replace(/_(l|kpa|w)$/i, "").replace(/_/g, " ").trim();
  if (row.kind === "tyre") return `Tyre pressure — ${key} tyre${row.tyreSize ? `, size ${row.tyreSize}` : ""}`;
  if (row.kind === "bulb") return `Light bulb — ${key}`;
  if (row.kind === "battery") return `Battery — ${key}`;
  if (row.kind === "fuel") return `Fuel — ${key}`;
  const name = `${key.charAt(0).toUpperCase()}${key.slice(1)}`;
  // 7 Dec: "Transmission fluid" alone was answered with the amount (3.0); a key that is not an amount asks for the name.
  if (/_l$|capacity|amount/i.test(row.specKey)) return `${name} (the amount)`;
  return `${name} (its name, type or grade — not the amount)`;
}

/** One line of the list the checker reads. */
export function checkRowLine(row: CheckRow): string {
  const words = String(row.words ?? "").replace(/\s+/g, " ").trim();
  return `${row.n}. ${itemName(row)}${words ? ` — printed as: "${words}"` : ""}`;
}

export function buildCheckRowsPrompt(input: { pageNo: number; manualTitle: string; rows: CheckRow[] }): string {
  const rows = input.rows.slice(0, MAX_ROWS);
  return [
    `You are checking one page of a car maker's owner's manual: page ${input.pageNo} of "${input.manualTitle}".`,
    "",
    "Below is a numbered list of rows that are printed on this page. For EACH row, find the line or table cell on the",
    "page that has the same words (they may be in another order, split across a table's headings, or in Japanese), and",
    "copy the figure the page prints for that row. Copy it exactly as printed. Do not calculate, convert or guess.",
    "If the page does not print that row, or you cannot tell which figure belongs to it, answer null for that row.",
    "",
    "Answer with JSON only, one answer per row number:",
    '{"answers":[{"n":1,"value":{...}},{"n":2,"value":null}]}',
    "",
    "The value's shape depends on the row:",
    '- Tyre pressure: {"size":"185/75R15","pressure_kpa":350} — the pressure in kPa as printed for that row.',
    '- Light bulb: {"bulb_ref":"H4","watts":"60/55"} — an LED lamp is {"bulb_ref":"LED"}.',
    '- Anything else (capacities, grades, fluids, battery, fuel): {"value":"4.6","unit":"L"} — for a grade, type or',
    '  code, the text as printed, e.g. {"value":"0W-20"} or {"value":"Toyota Genuine ATF WS"}.',
    "",
    "Rows:",
    ...rows.map(checkRowLine),
  ].join("\n");
}

function asObject(x: unknown): Record<string, unknown> {
  return x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
}

function parseRaw(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  const text = raw.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

/** The checker's answers, by row number. A row the checker left out is "not printed" (null). */
export function parseCheckRowsAnswer(raw: unknown): Map<number, Record<string, unknown> | null> {
  const obj = asObject(parseRaw(raw));
  const list = Array.isArray(obj.answers) ? obj.answers : Array.isArray(parseRaw(raw)) ? (parseRaw(raw) as unknown[]) : [];
  const out = new Map<number, Record<string, unknown> | null>();
  for (const item of list) {
    const entry = asObject(item);
    const n = Number(entry.n);
    if (!Number.isInteger(n) || n < 1) continue;
    const value = entry.value;
    if (value == null || value === "") {
      out.set(n, null);
      continue;
    }
    // A bare figure ("350", "0W-20") is taken as the plain value.
    out.set(n, typeof value === "object" ? asObject(value) : { value: String(value) });
  }
  return out;
}

/** True when an answer prints nothing usable (every field empty). */
export function emptyAnswer(value: Record<string, unknown> | null | undefined): boolean {
  if (!value) return true;
  return !Object.values(value).some((x) => x != null && String(x).trim() !== "");
}
