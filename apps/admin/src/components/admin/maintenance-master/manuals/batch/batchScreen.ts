/**
 * What the bulk-upload overlay says at each moment (S2–S10): its title, its line, which rows a filter shows, and what
 * closing would lose (R9). Pure, so the words and counts are tested without a browser.
 */
import { statusCounts, summaryLine, type BatchRow, type RowStatus } from "./rowStatus";

export type BatchFilter = "all" | "ready" | "needs_you" | "already" | "copy" | "problems";

const PROBLEMS: RowStatus[] = ["not_in_catalogue", "wrong_car", "could_not_read", "not_sent"];

export function filterRows(rows: BatchRow[], filter: BatchFilter): BatchRow[] {
  if (filter === "all") return rows;
  if (filter === "problems") return rows.filter((row) => PROBLEMS.includes(row.status));
  return rows.filter((row) => row.status === filter);
}

export function filterCounts(rows: BatchRow[]): Record<BatchFilter, number> {
  const c = statusCounts(rows);
  return {
    all: rows.length,
    ready: c.ready,
    needs_you: c.needs_you,
    already: c.already,
    copy: c.copy,
    problems: PROBLEMS.reduce((sum, status) => sum + (c[status] ?? 0), 0),
  };
}

/** Rows that could still go to the library and would be lost by closing: everything not sent and not refused. */
const UNSENT: RowStatus[] = ["waiting", "reading", "ready", "needs_you", "not_sent"];

export function unsentCount(rows: BatchRow[]): number {
  return rows.filter((row) => UNSENT.includes(row.status)).length;
}

/** The in-app question before closing, or null when nothing would be lost (close at once). */
export function closeQuestion(rows: BatchRow[]): { line: string; keep: string; lose: string } | null {
  const n = unsentCount(rows);
  if (!n) return null;
  return {
    line: `${n} file${n === 1 ? " has" : "s have"} not been sent.`,
    keep: n === 1 ? "Keep it" : "Keep them",
    lose: `Close and lose ${n}`,
  };
}

/** Closing is not offered while a file is on its way to the library. */
export function canClose(rows: BatchRow[]): boolean {
  return !rows.some((row) => row.status === "uploading");
}

export type Header = { title: string; line: string };

/** The overlay's title and line for the rows as they are now. */
export function batchHeader(rows: BatchRow[], opts: { presetName?: string | null; sending?: { done: number; total: number } | null } = {}): Header {
  const c = statusCounts(rows);
  if (opts.sending && c.uploading > 0) {
    return { title: `Uploading ${Math.min(opts.sending.total, opts.sending.done + c.uploading)} of ${opts.sending.total}`, line: "Sending two files at a time. This takes a moment." };
  }
  if (c.reading + c.waiting > 0 && c.reading > 0) {
    const already = c.already;
    return {
      title: `Reading ${c.reading} of ${rows.length}`,
      line: `Roam is reading each file. You can leave this open; it carries on.${already ? ` ${already} file${already === 1 ? " is" : "s are"} already in your library, so ${already === 1 ? "it is" : "they are"} not read again.` : ""}`,
    };
  }
  return {
    title: "Add car documents",
    line: opts.presetName ? `Only books for the ${opts.presetName} can be added here.` : "",
  };
}

/** The count strip; "0 ready" stays on screen once the reads are done so the owner sees why nothing can go. */
export function countLine(rows: BatchRow[]): string {
  const c = statusCounts(rows);
  const reading = c.reading + c.waiting > 0;
  return summaryLine(rows, { zero: reading ? [] : ["ready"] });
}

/** A family's own words without the car name repeated: "MAXH10 — Toyota C-HR" → "MAXH10" on a Toyota C-HR row. */
export function familyWords(label: string | null | undefined, car: string): string {
  return String(label ?? "")
    .split(/\s+[—–-]\s+|\s*·\s*/)
    .map((part) => part.trim())
    .filter((part) => part && part.toLowerCase() !== car.trim().toLowerCase())
    .join(" · ");
}

/** After "Upload all ready": the summary's title and its amber line for the rows still needing the owner. */
export function summaryOf(rows: BatchRow[]): { title: string; needYou: string | null } {
  const c = statusCounts(rows);
  const waiting = rows.filter((row) => row.status === "needs_you");
  const names = waiting.map((row) => row.book?.title || row.fileName);
  const list = names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return {
    title: c.uploaded ? `${c.uploaded} uploaded` : "Nothing was sent",
    needYou: waiting.length ? `${waiting.length} still need${waiting.length === 1 ? "s" : ""} you: ${list}.` : null,
  };
}

/**
 * The rows the summary lists after a send: a refused row (so it can be sent again), the books that went to the library,
 * and the files kept in the list with their plain reason and nothing to do — a navigation manual (BU-ENG-23) and a file
 * that is not a car manual at all (owner, 4 Dec), so a skipped file is never silently gone.
 */
export function summaryRows(rows: BatchRow[]): BatchRow[] {
  return [
    ...rows.filter((row) => row.status !== "uploaded" && (row.status === "not_sent" || row.refusal != null)),
    ...rows.filter((row) => row.status === "uploaded"),
    ...rows.filter((row) => row.status === "navigation" || row.status === "not_a_manual"),
  ];
}
