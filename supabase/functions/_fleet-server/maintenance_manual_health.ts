/**
 * R9-4 — a book's problems, in plain words (docs/manuals-self-running-audit.md, "R9-4").
 *
 * The database view `private.mm_book_health` answers three of the four checks fresh from the catalogue on every read
 * (a value with no car; a value on a car built outside the book's own cars' run; a value on a car whose powertrain none
 * of the book's families has). The fourth check cannot live in SQL: the placement word tables (`PART_WORDS`,
 * `FUEL_WORDS`, `BODY_KINDS`, `GEARBOX_WORDS`) exist only in TypeScript, so `unknownRemarkWords` (the placement rule
 * itself, mirrored into manual_placement.ts) names the words of a waiting value's remark that no table knows.
 *
 * Nothing here writes, and nothing here is stored: the answer is made where the read happens.
 */
import { unknownRemarkWords } from "./manual_placement.ts";

/**
 * One problem line. `kind` is the internal name the two halves agree on (never shown to the owner — the screen shows
 * `reason`); `count` is how many values it is about; `cars` names the catalogue cars, `words` the remark words.
 */
export type BookHealthProblem = {
  kind: string;
  count: number;
  reason: string;
  cars?: string[];
  words?: string[];
};

/** What GET /maintenance-manuals/:id/health answers: the total and every line that makes it up. */
/**
 * R9-4-02 (Claude review): `waiting` holds the values that are RIGHT to wait (the book prints a figure for cars this
 * book has none of — a 4WD figure, no 4WD car). They are information, never problems: not in `count`, not on the list.
 */
export type BookHealthAnswer = { count: number; problems: BookHealthProblem[]; waiting: BookHealthProblem[] };

/** The view's kind for a car-less value that is right to wait (private.mm_no_car_waits). */
export const RIGHT_TO_WAIT = "right_to_wait";

/** One row of public.mm_book_health (the private view's reader). */
export type HealthViewRow = {
  manual_id: string;
  kind: string;
  reason: string;
  problem_count: number | string | null;
  cars: string[] | null;
};

/** One waiting value, as the unknown-word check reads it. */
export type WaitingValue = {
  kind: string;
  key: string;
  applies_to: string | null;
  value: unknown;
};

/**
 * The plain sentence for the unknown-word line. It says what the check means, never which table is missing a word:
 * the owner reads "Roam has no word for it", not "PART_WORDS".
 */
export const UNKNOWN_WORD_REASON =
  "The page's own words name a kind of car, a fuel or a body Roam has no word for";

/** The most remark words one book's answer names (a book with 40 odd words is not a list anyone reads). */
export const MAX_UNKNOWN_WORDS = 20;

/**
 * (d): one problem line for every waiting value whose remark keeps a word no placement table knows, or null when every
 * word is known. A value counts once however many unknown words it carries; each word is named once.
 */
export function unknownWordsProblem(values: WaitingValue[]): BookHealthProblem | null {
  let count = 0;
  const words: string[] = [];
  for (const value of values) {
    let found: string[] = [];
    try {
      found = unknownRemarkWords(value.kind, value.key, value.applies_to, value.value);
    } catch {
      // A shape the placement rule cannot read is the reader's problem, never a reason to fail the whole page.
      found = [];
    }
    if (!found.length) continue;
    count += 1;
    for (const word of found) if (!words.includes(word)) words.push(word);
  }
  if (!count) return null;
  return { kind: "unknown_word", count, reason: UNKNOWN_WORD_REASON, words: words.slice(0, MAX_UNKNOWN_WORDS) };
}

/**
 * The whole answer for one book: the database's own lines in the order it answered them, then (d). `count` is what the
 * screen's "N problems" says — the number of values every line is about, added up.
 */
export function bookHealth(rows: HealthViewRow[], values: WaitingValue[]): BookHealthAnswer {
  const problems: BookHealthProblem[] = [];
  const waiting: BookHealthProblem[] = [];
  for (const row of rows) {
    const count = Number(row.problem_count ?? 0);
    if (!Number.isFinite(count) || count <= 0) continue;
    const cars = Array.isArray(row.cars) ? row.cars.filter((c) => String(c ?? "").trim() !== "") : [];
    (String(row.kind ?? "") === RIGHT_TO_WAIT ? waiting : problems).push({
      kind: String(row.kind ?? ""),
      count,
      reason: String(row.reason ?? ""),
      ...(cars.length ? { cars } : {}),
    });
  }
  const unknown = unknownWordsProblem(values);
  if (unknown) problems.push(unknown);
  return { count: problems.reduce((sum, problem) => sum + problem.count, 0), problems, waiting };
}

/** The view's answer for many books, as one map (public.mm_book_health_problems). */
export function problemCountsByManual(rows: Array<{ manual_id: string; problems: number | string | null }> | null | undefined): Map<string, number> {
  const out = new Map<string, number>();
  for (const row of rows ?? []) {
    const id = String(row.manual_id ?? "");
    const n = Number(row.problems ?? 0);
    if (id && Number.isFinite(n) && n > 0) out.set(id, n);
  }
  return out;
}
