/**
 * A folder dropped on the overlay (finding 1, S1).
 *
 * A plain drop and `<input multiple>` hand over files, not a folder's tree, so a drop is read through
 * `DataTransferItem.webkitGetAsEntry()`: every directory is walked to the bottom, its PDFs are kept, and everything
 * skipped (a JPG, a file over 100 MB, one that would take the batch past 20 files or 500 MB) is named in one line.
 * The picker itself stays files-only (`multiple`, PDF accept) — no `webkitdirectory`.
 */
import {
  isPdfFile,
  MAX_BATCH_BYTES,
  MAX_FILE_BYTES,
  MAX_FILES,
  type BatchFile,
} from "./batchFiles";

/** The bits of the File System Access entries this walk needs (the browser's `FileSystemEntry` fits). */
export type DropEntryLike = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (success: (file: BatchFile) => void, failure?: (error: unknown) => void) => void;
  createReader?: () => {
    readEntries: (success: (entries: DropEntryLike[]) => void, failure?: (error: unknown) => void) => void;
  };
};

export type DropItemLike = { webkitGetAsEntry?: () => DropEntryLike | null };

/** The file picker: files only, many at a time. */
export function filePickerProps(): { multiple: boolean; accept: string } {
  return { multiple: true, accept: "application/pdf,.pdf" };
}

function readFile(entry: DropEntryLike): Promise<BatchFile | null> {
  return new Promise((resolve) => {
    if (!entry.file) {
      resolve(null);
      return;
    }
    entry.file(
      (file) => resolve(file),
      () => resolve(null),
    );
  });
}

function readEntries(entry: DropEntryLike): Promise<DropEntryLike[]> {
  const reader = entry.createReader?.();
  if (!reader) return Promise.resolve([]);
  return new Promise((resolve) => {
    const all: DropEntryLike[] = [];
    const next = () => {
      reader.readEntries(
        (batch) => {
          if (!batch.length) {
            resolve(all);
            return;
          }
          all.push(...batch);
          next();
        },
        () => resolve(all),
      );
    };
    next();
  });
}

export type DropResult = { files: BatchFile[]; skipped: string[]; skippedLine: string };

/** Walk a drop (folders to the bottom) and keep its PDFs, naming everything skipped in one line. */
export async function filesFromDrop(
  items: ArrayLike<DropItemLike>,
  limits: { remainingFiles?: number; remainingBytes?: number } = {},
): Promise<DropResult> {
  const files: BatchFile[] = [];
  const skipped: string[] = [];
  let slotsLeft = Math.max(0, Math.floor(limits.remainingFiles ?? MAX_FILES));
  let bytesLeft = Math.max(0, Number(limits.remainingBytes ?? MAX_BATCH_BYTES));

  const walk = async (entry: DropEntryLike): Promise<void> => {
    if (entry.isFile) {
      const file = await readFile(entry);
      if (!file) {
        skipped.push(`${entry.name} was not added: it could not be read.`);
        return;
      }
      if (!isPdfFile(file)) {
        skipped.push(`${entry.name} was not added: not a PDF.`);
        return;
      }
      if (file.size > MAX_FILE_BYTES) {
        skipped.push(`${entry.name} was not added: bigger than 100 MB.`);
        return;
      }
      if (slotsLeft <= 0) {
        skipped.push(`${entry.name} was not added: 20 files at most.`);
        return;
      }
      if (file.size > bytesLeft) {
        skipped.push(`${entry.name} was not added: 500 MB in one batch.`);
        return;
      }
      files.push(file);
      slotsLeft -= 1;
      bytesLeft -= file.size;
      return;
    }
    if (entry.isDirectory) {
      for (const child of await readEntries(entry)) await walk(child);
    }
  };

  for (const item of Array.from(items)) {
    const entry = item.webkitGetAsEntry?.();
    if (entry) await walk(entry);
  }

  return { files, skipped, skippedLine: skipped.join(" ") };
}
