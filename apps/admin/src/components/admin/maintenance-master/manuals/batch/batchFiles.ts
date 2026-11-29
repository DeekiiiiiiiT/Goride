/**
 * Choosing files for a bulk manual upload (finding 1, R1).
 *
 * Every chosen file becomes a row. A file that breaks a per-file rule (not a PDF, over 100 MB) is a row that says
 * why and has no `Try again` (finding 14). A file that cannot join at all (the 20-file or 500 MB batch limit) is
 * named in one line at the top, so nothing disappears without a word.
 */
import { newRow, type BatchFile, type BatchRow, type Preset } from "./rowStatus";

export type { BatchFile };

export const MAX_FILES = 20;
export const MAX_FILE_BYTES = 100 * 1024 * 1024;
export const MAX_BATCH_BYTES = 500 * 1024 * 1024;

/** The limits, stated once on screen. */
export const FILE_RULES = "PDF only · up to 100 MB each · up to 20 files · 500 MB in one batch";

export function isPdfFile(file: BatchFile): boolean {
  return /\.pdf$/i.test(String(file.name ?? "")) || String(file.type ?? "").toLowerCase() === "application/pdf";
}

/** The plain reason a chosen file cannot be read at all, or null when it can. */
export function fileRuleRefusal(file: BatchFile): string | null {
  if (Number(file.size) > MAX_FILE_BYTES) return "This file is bigger than 100 MB.";
  if (!isPdfFile(file)) return "This file is not a PDF.";
  return null;
}

/** The bytes a batch is holding: rows that can still be read or sent (a rule refusal holds none). */
export function batchBytes(rows: BatchRow[]): number {
  return rows.reduce((sum, row) => {
    const holdsBytes = row.status !== "could_not_read" || row.canRetry;
    return sum + (holdsBytes ? row.sizeBytes : 0);
  }, 0);
}

export type AddFilesResult = {
  /** One row per file that gets its own row: readable files waiting, and rule refusals saying why. */
  rows: BatchRow[];
  /** One plain sentence per file that could not join at all. */
  skipped: string[];
  skippedLine: string;
};

/** Turn chosen files into rows, keeping the batch inside 20 files and 500 MB. */
export function addFiles(
  files: BatchFile[],
  existing: { count: number; bytes: number } = { count: 0, bytes: 0 },
  opts: { preset?: Preset | null } = {},
): AddFilesResult {
  const rows: BatchRow[] = [];
  const skipped: string[] = [];
  let count = Math.max(0, Math.floor(Number(existing.count) || 0));
  let bytes = Math.max(0, Number(existing.bytes) || 0);

  for (const chosen of files) {
    const size = Math.max(0, Number(chosen.size) || 0);
    // The chosen object itself, never a copy: a browser File keeps its name and bytes on its prototype, so
    // `{ ...file }` would lose both and the read could never open it.
    const file: BatchFile = chosen;
    if (count >= MAX_FILES) {
      skipped.push(`${file.name} was not added: 20 files at most.`);
      continue;
    }
    const refusal = fileRuleRefusal(file);
    if (refusal) {
      rows.push(newRow(file, { preset: opts.preset ?? null, refusal }));
      count += 1;
      continue;
    }
    if (bytes + size > MAX_BATCH_BYTES) {
      skipped.push(`${file.name} was not added: 500 MB in one batch.`);
      continue;
    }
    rows.push(newRow(file, { preset: opts.preset ?? null }));
    count += 1;
    bytes += size;
  }

  return { rows, skipped, skippedLine: skipped.join(" ") };
}
