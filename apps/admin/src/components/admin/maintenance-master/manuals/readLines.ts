/**
 * Step E (E-2 / W-14): the answers every read of one page gave, side by side.
 *
 * The check screen shows a waiting value's own figure ("Manual") and, when the page was read more than once, what each
 * read printed. The rule is the plan's own: the book is the only truth, so the screen never hides an answer and never
 * picks one — a person compares them against the page picture and approves or fixes the value.
 *
 * The saved reads come from the database (`second_read`, `third_read` on the row; each is
 * `{reader, value, unit, agrees, at}`). A read that printed NO row for this item has an empty value and is shown as
 * "printed nothing" — never as a disagreement in disguise.
 */
import type { SpecRow } from "./manualsApi";
import { specValueText } from "./specsFormat";

export type ReadAnswer = { reader?: string | null; value?: string | null; unit?: string | null; agrees?: boolean } | null;

export type ReadLine = {
  key: "first" | "second" | "third";
  label: string;
  /** What this read printed, in the owner's words ("4.6 L"), or the plain "printed nothing". */
  text: string;
  /** TRUE when this read found no row for the item. */
  printedNothing: boolean;
  /** The reader's name, when the row records it. */
  reader: string | null;
  /** TRUE when this read printed the row's own figure. */
  agrees: boolean | null;
};

const LABELS: Record<ReadLine["key"], string> = {
  first: "First read",
  second: "Second read",
  third: "Third read",
};

/** The reader that made the row's own answer. Only used when a row records it. */
function readerName(read: ReadAnswer): string | null {
  const name = String(read?.reader ?? "").trim();
  return name || null;
}

/** One saved read's answer as the owner reads it: the value with its unit, or "printed nothing". */
export function readAnswerText(read: ReadAnswer): { text: string; printedNothing: boolean } {
  const value = String(read?.value ?? "").trim();
  if (!value) return { text: "printed nothing", printedNothing: true };
  const unit = String(read?.unit ?? "").trim();
  // A value that already carries its unit ("4.6 L", "H4") is never given a second one.
  const text = unit && !value.toLowerCase().endsWith(unit.toLowerCase()) ? `${value} ${unit}` : value;
  return { text, printedNothing: false };
}

/**
 * Every read of this value, in order, from the row's own figure to the last saved read. A row read once answers with
 * one line (the screen then shows it exactly as before); a row read twice or three times answers with two or three.
 */
export function readLines(row: Pick<SpecRow, "kind" | "value" | "second_read" | "third_read">): ReadLine[] {
  const first = specValueText(row);
  const lines: ReadLine[] = [{
    key: "first",
    label: LABELS.first,
    text: first,
    printedNothing: !first.trim() || first.trim() === "—",
    reader: null,
    agrees: true,
  }];
  const reads: Array<[ReadLine["key"], ReadAnswer]> = [
    ["second", (row.second_read ?? null) as ReadAnswer],
    ["third", (row.third_read ?? null) as ReadAnswer],
  ];
  for (const [key, read] of reads) {
    if (!read) continue;
    const answer = readAnswerText(read);
    lines.push({
      key,
      label: LABELS[key],
      text: answer.text,
      printedNothing: answer.printedNothing,
      reader: readerName(read),
      agrees: typeof read.agrees === "boolean" ? read.agrees : null,
    });
  }
  return lines;
}

/**
 * TRUE when the page was read more than once and none of the saved reads printed the row's own figure: this is the
 * value a person has to settle (the decision code `second_read_disagrees`). It is a plain fact about the saved
 * answers — the list that offers these values is decided by the database, and the row states what it holds.
 */
export function readsDisagree(row: Pick<SpecRow, "second_read" | "third_read">): boolean {
  const second = (row.second_read ?? null) as ReadAnswer;
  const third = (row.third_read ?? null) as ReadAnswer;
  return Boolean(second) && Boolean(third) && second?.agrees === false && third?.agrees === false;
}
