/**
 * BU-ENG-74 — the body of `POST /maintenance-manuals/book-cars` ("Add these cars"), checked before it reaches
 * `mm_apply_book_cars`. The database checks again (allowed facts, never a cleared fact, the car still as read); this
 * keeps a malformed request from ever opening the transaction and gives the panel a plain answer.
 */

export const BOOK_CAR_FACTS = [
  "market",
  "transmission",
  "drivetrain",
  "production_start_month",
  "production_end_year",
  "production_end_month",
  "fuel_category",
  "fuel_type",
  "engine_type",
  "body_type",
] as const;

export type BookCarFact = (typeof BOOK_CAR_FACTS)[number];

export type BookCarsLine = {
  car_id: string;
  set: Partial<Record<BookCarFact, string | number>>;
  expect: Partial<Record<BookCarFact, string | null>>;
  evidence: string;
};

export type BookCarsBook = { manual_id: string; model_codes: string[]; evidence: string };

/** 2 Dec owner rule: a car of the model no book prints goes (deleted, merged into `into_id`, or retired). */
export type BookCarsRemove = {
  car_id: string;
  into_id: string | null;
  expect: { model: string | null; chassis_code: string | null; engine_code: string | null };
  evidence: string;
};

export type BookCarsBody = { lines: BookCarsLine[]; books: BookCarsBook[]; removes: BookCarsRemove[]; reason: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[A-Z0-9][A-Z0-9-]{1,19}$/;
const INT_FACTS = new Set<BookCarFact>(["production_start_month", "production_end_year", "production_end_month"]);
const MARKETS = new Set(["JP", "EU", "US", "GCC", "AU", "GEN", "JM"]);

const text = (value: unknown, max: number) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

function isFact(key: string): key is BookCarFact {
  return (BOOK_CAR_FACTS as readonly string[]).includes(key);
}

/** One fact's value as the database will store it, or an error sentence. */
function factValue(key: BookCarFact, value: unknown): string | number | { error: string } {
  if (INT_FACTS.has(key)) {
    const n = Number(value);
    if (!Number.isInteger(n)) return { error: `The ${key.replace(/_/g, " ")} must be a whole number.` };
    if (key.endsWith("_month") && (n < 1 || n > 12)) return { error: "A month must be 1 to 12." };
    if (key.endsWith("_year") && (n < 1950 || n > 2100)) return { error: "A year must be between 1950 and 2100." };
    return n;
  }
  const v = text(value, 80);
  if (!v) return { error: `A fact is never cleared (${key}).` };
  if (key === "market" && !MARKETS.has(v.toUpperCase())) return { error: "Choose one of the seven markets." };
  return key === "market" ? v.toUpperCase() : v;
}

export function parseBookCarsBody(body: Record<string, unknown>): BookCarsBody | { error: string } {
  const rawLines = Array.isArray(body.lines) ? body.lines : [];
  const rawBooks = Array.isArray(body.books) ? body.books : [];
  if (rawLines.length > 300) return { error: "Too many cars in one request." };
  if (rawBooks.length > 80) return { error: "Too many books in one request." };

  const lines: BookCarsLine[] = [];
  for (const raw of rawLines) {
    const line = (raw ?? {}) as Record<string, unknown>;
    const carId = text(line.car_id, 40);
    if (!UUID.test(carId)) return { error: "A line names no car." };
    const set: BookCarsLine["set"] = {};
    const rawSet = (line.set ?? {}) as Record<string, unknown>;
    for (const [key, value] of Object.entries(rawSet)) {
      if (!isFact(key)) return { error: `The panel cannot write ${key}.` };
      const v = factValue(key, value);
      if (typeof v === "object") return v;
      set[key] = v;
    }
    if (!Object.keys(set).length) continue;
    const expect: BookCarsLine["expect"] = {};
    const rawExpect = (line.expect ?? {}) as Record<string, unknown>;
    for (const [key, value] of Object.entries(rawExpect)) {
      if (!isFact(key)) continue;
      expect[key] = value == null || value === "" ? null : String(value);
    }
    // Every fact written is checked against what the panel read.
    for (const key of Object.keys(set) as BookCarFact[]) {
      if (!(key in expect)) expect[key] = null;
    }
    lines.push({ car_id: carId, set, expect, evidence: text(line.evidence, 500) });
  }

  const books: BookCarsBook[] = [];
  for (const raw of rawBooks) {
    const book = (raw ?? {}) as Record<string, unknown>;
    const manualId = text(book.manual_id, 40);
    if (!UUID.test(manualId)) return { error: "A book line names no book." };
    const codes = [
      ...new Set(
        (Array.isArray(book.model_codes) ? book.model_codes : [])
          .map((code) => text(code, 20).toUpperCase())
          .filter((code) => CODE.test(code)),
      ),
    ].slice(0, 40);
    if (!codes.length) continue;
    books.push({ manual_id: manualId, model_codes: codes, evidence: text(book.evidence, 500) });
  }

  const rawRemoves = Array.isArray(body.removes) ? body.removes : [];
  if (rawRemoves.length > 300) return { error: "Too many cars to remove in one request." };
  const removes: BookCarsRemove[] = [];
  for (const raw of rawRemoves) {
    const line = (raw ?? {}) as Record<string, unknown>;
    const carId = text(line.car_id, 40);
    if (!UUID.test(carId)) return { error: "A remove line names no car." };
    const intoId = text(line.into_id, 40);
    if (intoId && (!UUID.test(intoId) || intoId === carId)) return { error: "A remove line names a wrong car to merge into." };
    const expect = (line.expect ?? {}) as Record<string, unknown>;
    const held = (key: string) => (expect[key] == null || String(expect[key]).trim() === "" ? null : text(expect[key], 80));
    removes.push({
      car_id: carId,
      into_id: intoId || null,
      expect: { model: held("model"), chassis_code: held("chassis_code"), engine_code: held("engine_code") },
      evidence: text(line.evidence, 500),
    });
  }

  return { lines, books, removes, reason: text(body.reason, 300) };
}
