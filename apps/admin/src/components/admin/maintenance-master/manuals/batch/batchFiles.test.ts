import { describe, expect, it } from "vitest";
import {
  addFiles,
  batchBytes,
  FILE_RULES,
  MAX_BATCH_BYTES,
  MAX_FILES,
  MAX_FILE_BYTES,
} from "./batchFiles";

/** The picker hands over real File objects; these are the parts the batch reads. */
const file = (name: string, mb = 1, type = "application/pdf") => ({
  name,
  size: Math.round(mb * 1024 * 1024),
  type,
});

const pdf = (i: number) => file(`book_${i}.pdf`, 1);

describe("choosing files (finding 1)", () => {
  it("states the limits once, in the words the screen shows", () => {
    expect(FILE_RULES).toBe("PDF only · up to 100 MB each · up to 20 files · 500 MB in one batch");
    expect(MAX_FILES).toBe(20);
    expect(MAX_FILE_BYTES).toBe(100 * 1024 * 1024);
    expect(MAX_BATCH_BYTES).toBe(500 * 1024 * 1024);
  });

  it("keeps 20 of 21 chosen files and says why the last one did not join", () => {
    const out = addFiles(Array.from({ length: 21 }, (_, i) => pdf(i)));
    expect(out.rows).toHaveLength(20);
    expect(out.skipped).toHaveLength(1);
    expect(out.skippedLine).toContain("20 files at most");
    expect(out.skippedLine).toContain("book_20.pdf");
  });

  it("a 120 MB file is a row that could not be read, and it has no Try again", () => {
    const out = addFiles([file("huge_880mb.pdf", 120)]);
    expect(out.rows).toHaveLength(1);
    expect(out.rows[0].status).toBe("could_not_read");
    expect(out.rows[0].reason).toContain("bigger than 100 MB");
    expect(out.rows[0].canRetry).toBe(false);
  });

  it("a JPG is a row that could not be read: not a PDF, no Try again", () => {
    const out = addFiles([file("booklet_scan.jpg", 1, "image/jpeg")]);
    expect(out.rows).toHaveLength(1);
    expect(out.rows[0].status).toBe("could_not_read");
    expect(out.rows[0].reason).toBe("This file is not a PDF.");
    expect(out.rows[0].canRetry).toBe(false);
  });

  it("five 100 MB files fill the 500 MB batch, and the sixth is named in the top line", () => {
    const five = Array.from({ length: 5 }, (_, i) => file(`big_${i}.pdf`, 100));
    const out = addFiles([...five, file("one_too_many.pdf", 100)]);
    expect(out.rows).toHaveLength(5);
    expect(batchBytes(out.rows)).toBe(MAX_BATCH_BYTES);
    expect(out.skipped).toHaveLength(1);
    expect(out.skippedLine).toContain("one_too_many.pdf");
    expect(out.skippedLine).toContain("500 MB in one batch");
  });

  it("no chosen file disappears: every one is a row or in the top line", () => {
    const chosen = [
      file("roomy_2019_om.pdf", 2),
      file("booklet_scan.jpg", 1, "image/jpeg"),
      file("huge_880mb.pdf", 120),
      ...Array.from({ length: 19 }, (_, i) => pdf(i)),
    ];
    const out = addFiles(chosen);
    const rows = new Set(out.rows.map((row) => row.fileName));
    for (const one of chosen) {
      const accounted = rows.has(one.name) || out.skippedLine.includes(one.name);
      expect(accounted, `${one.name} is on screen`).toBe(true);
    }
  });

  it("a refused row does not use up the batch's bytes (it is never read or sent)", () => {
    const out = addFiles([file("huge_880mb.pdf", 120), file("roomy_2019_om.pdf", 2)]);
    const waiting = out.rows.find((row) => row.status === "waiting");
    expect(waiting?.fileName).toBe("roomy_2019_om.pdf");
    expect(batchBytes(out.rows)).toBe(2 * 1024 * 1024);
  });

  it("a real browser File stays itself: its name and bytes reach the row (never a copy)", () => {
    const real = new File([new Uint8Array([37, 80, 68, 70, 45])], "roomy_2019_om.pdf", { type: "application/pdf" });
    const { rows } = addFiles([real]);
    expect(rows[0].fileName).toBe("roomy_2019_om.pdf");
    expect(rows[0].file).toBe(real);
    expect(rows[0].sizeBytes).toBe(5);
  });
});
