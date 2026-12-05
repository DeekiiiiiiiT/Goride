import { describe, expect, it } from "vitest";
import type { IdentifyResult, OnFileManual } from "../manualsApi";
import type { ReadOutcome } from "../identifyFile";
import { addFiles } from "./batchFiles";
import { createReadQueue, type PdfRead } from "./readQueue";
import { createUploadQueue } from "./uploadQueue";
import { applyIdentify, refreshCopyLines, rowBuiltRun, rowCountry, rowKind, uploadableRows, type BatchRow } from "./rowStatus";

const read = (over: Partial<IdentifyResult> = {}): ReadOutcome => ({
  result: manual(over),
  scanned: false,
  specifications: [],
  navigation: false,
});

const hex = (seed: string) =>
  Array.from(seed)
    .map((c) => c.charCodeAt(0).toString(16))
    .join("")
    .padEnd(64, "0")
    .slice(0, 64);

const manual = (over: Partial<IdentifyResult> = {}): IdentifyResult => ({
  make: "Toyota",
  model: "Roomy",
  title: "Toyota Roomy 2019 owner's manual",
  doc_type: "owners_manual",
  market: "JP",
  country: "Japan",
  printed_date: "2019-04-01",
  page_offset: 0,
  page_count: 484,
  pages: [{ pdf_page: 1, printed_page: 1, reason: "cover" }],
  model_codes: [],
  engine_codes: [],
  engine: "1.5 petrol",
  engines: [{ code: "1KR-FE", type: "Petrol", cars: 2, litres: 1.5, fuel: "Petrol" }],
  match_problem: null,
  families: [{ platform_id: "roomy", name: "Roomy", label: "Roomy · 2WD (M900)", make: "Toyota", model: "Roomy", years: [{ from: 2016, to: 2020 }] }],
  year_from: 2018,
  year_to: 2020,
  month_from: 11,
  month_to: 8,
  years_from_printed_date: false,
  fields: {},
  unsure: [],
  message: "ok",
  ...over,
});

const book = (over: Partial<OnFileManual> = {}): OnFileManual => ({
  id: "chr-id",
  title: "Toyota C-HR 2018 owner's manual",
  status: "checked",
  uploaded_at: "2026-11-28T10:15:00+00:00",
  make: "Toyota",
  model: "C-HR",
  market: "JP",
  doc_type: "owners_manual",
  year_from: 2016,
  year_to: 2019,
  month_from: 11,
  month_to: 11,
  ...over,
});

const pdf = (seed: string): PdfRead => ({ pageCount: 484, sha256: hex(seed) });

describe("duplicates (finding 5, R6)", () => {
  it("the same file twice in one batch: the copy is its own status in this list, read and sent nowhere", async () => {
    const rows = addFiles(
      [
        { name: "roomy_2019_om.pdf", size: 14 * 1024 * 1024, type: "application/pdf" },
        { name: "roomy_2019_om_copy.pdf", size: 14 * 1024 * 1024, type: "application/pdf" },
      ],
    ).rows;

    const identified: string[] = [];
    await createReadQueue(rows, {
      readPdf: async (file) => pdf(file.name === "roomy_2019_om_copy.pdf" ? "roomy_2019_om.pdf" : file.name),
      onFile: async () => [],
      identify: async (row) => {
        identified.push(row.fileName);
        return read();
      },
    }).run();

    expect(identified).toEqual(["roomy_2019_om.pdf"]);
    const copy = rows[1];
    // BU-ENG-47: the library never had this file, so the row is never "already in library"; it names the row it copies.
    expect(copy.status).toBe("copy");
    expect(copy.reason).toMatch(/^Same file as .+ above\.$/);
    expect(copy.reason).toContain("roomy_2019_om.pdf");

    // And it is never uploaded: the upload queue only ever sees rows that are ready.
    expect(uploadableRows(rows).map((row) => row.fileName)).toEqual(["roomy_2019_om.pdf"]);
    const sent: string[] = [];
    await createUploadQueue(rows, {
      upload: async (row) => {
        sent.push(row.fileName);
        return { manualId: "manual-id", alreadyOnFile: false, existing: null };
      },
    }).run();
    expect(sent).toEqual(["roomy_2019_om.pdf"]);
  });

  it("an on-file hit is /Already in library/ before any page text, and is drawn only from that answer", async () => {
    const rows = addFiles([{ name: "chr_2018_om.pdf", size: 20 * 1024 * 1024, type: "application/pdf" }]).rows;
    let identifyCalls = 0;

    await createReadQueue(rows, {
      readPdf: async () => pdf("chr"),
      onFile: async (hashes) => hashes.map((hash) => ({ file_sha256: hash, manual: book() })),
      identify: async () => {
        identifyCalls += 1;
        return read();
      },
    }).run();

    const row = rows[0];
    expect(identifyCalls).toBe(0);
    expect(row.status).toBe("already");
    expect(row.book?.source).toBe("library");
    expect(row.book?.title).toBe("Toyota C-HR 2018 owner's manual");
    expect(rowCountry(row)).toEqual({ label: "Japan", flag: "🇯🇵" });
    expect(rowKind(row)).toBe("Owner's manual");
    expect(rowBuiltRun(row)).toBe("November 2016 – November 2019");
  });

  it("a hit with no market or start year invents neither a country nor a built run", async () => {
    const rows = addFiles([{ name: "old_book.pdf", size: 1_000, type: "application/pdf" }]).rows;

    await createReadQueue(rows, {
      readPdf: async () => pdf("old"),
      onFile: async (hashes) => hashes.map((hash) => ({ file_sha256: hash, manual: book({ market: null, year_from: null, month_from: null }) })),
      identify: async () => read(),
    }).run();

    const row = rows[0];
    expect(row.status).toBe("already");
    expect(rowCountry(row)).toEqual({ label: "—", flag: "" });
    expect(rowBuiltRun(row)).toBe("");
    expect(rowKind(row)).toBe("Owner's manual");
  });

  it("a race at upload time (the 409) lands the row on the library book, never on /Reading now/", async () => {
    const rows = addFiles([{ name: "roomy_2019_om.pdf", size: 14 * 1024 * 1024, type: "application/pdf" }]).rows;
    applyIdentify(rows[0], manual());

    await createUploadQueue(rows, {
      upload: async () => ({ manualId: null, alreadyOnFile: true, existing: book({ title: "Toyota Roomy 2019 owner's manual", make: "Toyota", model: "Roomy" }) }),
    }).run();

    expect(rows[0].status).toBe("already");
    expect(rows[0].reason).toBe("Already in your library.");
    expect(rowCountry(rows[0])).toEqual({ label: "Japan", flag: "🇯🇵" });
  });

  it("a 409 with no book attached still says it is already in the library", async () => {
    const rows = addFiles([{ name: "roomy_2019_om.pdf", size: 14 * 1024 * 1024, type: "application/pdf" }]).rows;
    applyIdentify(rows[0], manual());

    await createUploadQueue(rows, {
      upload: async () => ({ manualId: null, alreadyOnFile: true, existing: null }),
    }).run();

    expect(rows[0].status).toBe("already");
    expect(rows[0].reason).toBe("This file is already in your library.");
  });
});

describe("a removed row frees its file (BU-ENG-14)", () => {
  const file = (name: string) => ({ name, size: 1_000, type: "application/pdf" });

  it("add A, remove it, add A again: the new row is read and can reach Ready", async () => {
    const rows: BatchRow[] = [];
    const identified: string[] = [];
    // One queue for the whole dialog, like the screen keeps: the rows array is shared and Remove only splices it.
    const queue = createReadQueue(rows, {
      readPdf: async () => pdf("a"),
      onFile: async () => [],
      identify: async (row) => {
        identified.push(row.fileName);
        return read();
      },
    });

    rows.push(...addFiles([file("a.pdf")]).rows);
    await queue.run();
    expect(rows[0].status).toBe("ready");
    expect(identified).toHaveLength(1);

    // Exactly what `remove` does in AddManualsDialog: the row leaves the list, and the queue is not told.
    rows.splice(0, 1);
    expect(rows).toHaveLength(0);

    rows.push(...addFiles([file("a.pdf")]).rows);
    await queue.run();

    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("ready");
    expect(rows[0].reason).toBe("");
    // Read once more for the new row — it is not "already in this list".
    expect(identified).toHaveLength(2);
  });

  it("add A twice together: still one read and one copy in this list", async () => {
    const rows = addFiles([file("a.pdf"), file("a_copy.pdf")]).rows;
    const identified: string[] = [];

    await createReadQueue(rows, {
      readPdf: async () => pdf("a"),
      onFile: async () => [],
      identify: async (row) => {
        identified.push(row.fileName);
        return read();
      },
    }).run();

    expect(identified).toEqual(["a.pdf"]);
    expect(rows[0].status).toBe("ready");
    // BU-ENG-47: the copy names the row it copies, and is never the library's answer.
    expect(rows[1].status).toBe("copy");
    expect(rows[1].reason).toBe("Same file as a.pdf above.");
  });

  it("a copy's line follows the row it copies once that row's own read arrives", async () => {
    const rows = addFiles([file("a.pdf"), file("a_copy.pdf")]).rows;
    const identified: string[] = [];

    await createReadQueue(rows, {
      readPdf: async () => pdf("a"),
      onFile: async () => [],
      identify: async (row) => {
        identified.push(row.fileName);
        return read({ title: "Toyota Roomy 2019 owner's manual" });
      },
    }).run();

    expect(rows[1].status).toBe("copy");
    refreshCopyLines(rows);
    expect(rows[1].reason).toBe("Same file as Toyota Roomy 2019 owner's manual above.");
  });

  it("add A, add a copy (marked duplicate), remove the FIRST row, add A again: read normally", async () => {
    const rows: BatchRow[] = [];
    const identified: string[] = [];
    const queue = createReadQueue(rows, {
      readPdf: async () => pdf("a"),
      onFile: async () => [],
      identify: async (row) => {
        identified.push(row.fileName);
        return read();
      },
    });

    rows.push(...addFiles([file("a.pdf"), file("a_copy.pdf")]).rows);
    await queue.run();
    expect(identified).toEqual(["a.pdf"]);
    expect(rows[1].status).toBe("copy");

    // The row that actually claimed the file leaves; the duplicate row that never claimed it stays.
    rows.splice(0, 1);
    expect(rows.map((row) => row.fileName)).toEqual(["a_copy.pdf"]);

    rows.push(...addFiles([file("a.pdf")]).rows);
    await queue.run();

    const reAdded = rows[1];
    expect(reAdded.fileName).toBe("a.pdf");
    expect(reAdded.status).toBe("ready");
    expect(reAdded.reason).toBe("");
    expect(identified).toEqual(["a.pdf", "a.pdf"]);
    expect(identified).not.toContain("a_copy.pdf");
  });
});
