/**
 * Done tests 10 (summary) and 11 (closing) of docs/manuals-bulk-upload-audit.md, plus the overlay's titles and
 * filters (S2, S3, S5, S6, S10). Made-up files and books.
 */
import { describe, expect, it } from "vitest";
import type { IdentifyResult, OnFileManual } from "../manualsApi";
import { addFiles } from "./batchFiles";
import { batchHeader, canClose, familyWords, closeQuestion, countLine, filterCounts, filterRows, summaryOf, summaryRows, unsentCount } from "./batchScreen";
import { applyIdentify, applyLibrary, applyNavigation, applyNotAManual, markCouldNotRead, markDuplicateInBatch, markNotSent, markReading, markUploaded, markUploading, newRow, type BatchRow } from "./rowStatus";
import { NOT_A_MANUAL_REASONS } from "../bookFacts";

const book = (over: Partial<IdentifyResult> = {}): IdentifyResult => ({
  make: "Toyota",
  model: "Roomy",
  title: null,
  doc_type: "owners_manual",
  market: "JP",
  country: "Japan",
  printed_date: "2019-04-01",
  page_offset: 0,
  page_count: 484,
  pages: [{ pdf_page: 400, printed_page: 400, reason: "specifications" }],
  model_codes: [],
  engine_codes: [],
  engine: null,
  engines: [{ code: "1KR-FE", type: "Petrol", cars: 2, litres: 1, fuel: "Petrol" }],
  match_problem: null,
  families: [{ platform_id: "roomy", name: "Roomy", label: "2WD · M900A", make: "Toyota", model: "Roomy", years: [{ from: 2016, to: 2020 }] }],
  year_from: 2018,
  year_to: 2020,
  month_from: 11,
  month_to: 8,
  model_year: 2019,
  years_from_printed_date: false,
  fields: {},
  unsure: [],
  message: "ok",
  ...over,
});

const library: OnFileManual = {
  id: "chr",
  title: "Toyota C-HR 2018 owner's manual",
  status: "checked",
  uploaded_at: "2026-11-28T10:00:00Z",
  make: "Toyota",
  model: "C-HR",
  market: "JP",
  doc_type: "owners_manual",
  year_from: 2016,
  year_to: 2019,
  month_from: 11,
  month_to: 11,
};

const twoHybrids = book({
  make: "Nissan",
  model: "Note",
  model_year: 2020,
  engine: "ハイブリッド",
  engines: [
    { code: "HR12DE-EM57", type: "Hybrid", cars: 3, litres: 1.2, fuel: "Hybrid(petrol)" },
    { code: "HR16DE-EM57", type: "Hybrid", cars: 2, litres: 1.6, fuel: "Hybrid(petrol)" },
  ],
  families: [{ platform_id: "note", name: "Note", label: "2WD · E13", make: "Nissan", model: "Note", years: [{ from: 2020, to: null }] }],
});

/** Ten rows: 4 ready, 2 need you, 2 already, 1 not in catalogue, 1 could not read. */
function batch(): BatchRow[] {
  const { rows } = addFiles(
    ["a.pdf", "b.pdf", "c.pdf", "d.pdf", "note18.pdf", "note20.pdf", "chr.pdf", "copy.pdf", "corolla.pdf", "scan.jpg"].map((name) => ({
      name,
      size: 1000,
      type: name.endsWith(".pdf") ? "application/pdf" : "image/jpeg",
    })),
  );
  rows.slice(0, 4).forEach((row) => applyIdentify(row, book()));
  applyIdentify(rows[4], twoHybrids);
  applyIdentify(rows[5], twoHybrids);
  applyLibrary(rows[6], library);
  applyLibrary(rows[7], library);
  applyIdentify(rows[8], book({ make: "Toyota", model: "Corolla", families: [], match_problem: "not_in_catalogue" }));
  return rows;
}

describe("the check list (S3, S10)", () => {
  it("counts and filters describe exactly the rows drawn", () => {
    const rows = batch();
    expect(countLine(rows)).toBe("4 ready · 2 need you · 2 already in library · 1 not in catalogue · 1 could not read");
    expect(filterCounts(rows)).toEqual({ all: 10, ready: 4, needs_you: 2, already: 2, copy: 0, problems: 2 });
    expect(filterRows(rows, "problems").map((row) => row.fileName)).toEqual(["corolla.pdf", "scan.jpg"]);
    expect(batchHeader(rows).title).toBe("Add car documents");
  });

  it("a copy in this list has its own filter and its own count words (BU-ENG-47)", () => {
    const rows = batch();
    // The Raize drop: five byte-identical copies in one list, each with its own status.
    for (const row of [rows[0], rows[1], rows[2], rows[3], rows[8]]) markDuplicateInBatch(row, null);
    expect(filterCounts(rows).copy).toBe(5);
    expect(filterRows(rows, "copy")).toHaveLength(5);
    expect(countLine(rows)).toContain("5 copies");
    expect(countLine(rows)).not.toContain("5 already in library");
    // One copy says "1 copy", never "1 copies".
    markDuplicateInBatch(rows[1], rows[0]);
    expect(countLine([rows[1]])).toBe("0 ready · 1 copy");
  });

  it("nothing ready still says 0 ready, so the owner sees why nothing can go (S10)", () => {
    const rows = batch().slice(4, 6);
    expect(countLine(rows)).toBe("0 ready · 2 need you");
  });

  it("preset mode says which car (S8)", () => {
    expect(batchHeader(batch(), { presetName: "Toyota Roomy" }).line).toBe("Only books for the Toyota Roomy can be added here.");
  });
});

describe("reading and uploading titles (S2, S5)", () => {
  it("reading: how many are being read now, and that library copies are not read again", () => {
    const rows = batch();
    markReading(rows[0]);
    markReading(rows[1]);
    markReading(rows[2]);
    const header = batchHeader(rows);
    expect(header.title).toBe("Reading 3 of 10");
    expect(header.line).toContain("2 files are already in your library, so they are not read again.");
  });

  it("uploading: two in flight of four", () => {
    const rows = batch();
    markUploading(rows[0]);
    markUploading(rows[1]);
    expect(batchHeader(rows, { sending: { done: 0, total: 4 } }).title).toBe("Uploading 2 of 4");
    expect(canClose(rows)).toBe(false);
  });
});

describe("test 10 — the summary (S6)", () => {
  it("the numbers equal the rows, and each uploaded row is Reading now", () => {
    const rows = batch();
    rows.slice(0, 4).forEach(markUploaded);
    expect(countLine(rows)).toBe("4 uploaded · 0 ready · 2 need you · 2 already in library · 1 not in catalogue · 1 could not read");
    expect(rows.slice(0, 4).every((row) => row.reason === "Reading now")).toBe(true);
    const summary = summaryOf(rows);
    expect(summary.title).toBe("4 uploaded");
    expect(summary.needYou).toBe("2 still need you: Nissan Note 2020 owner's manual and Nissan Note 2020 owner's manual.");
  });

  it("nothing uploaded says so", () => {
    expect(summaryOf(batch().slice(4, 6)).title).toBe("Nothing was sent");
  });

  it("lists a skipped file with its plain reason: a navigation manual and a file that is not a car manual (owner, 4 Dec)", () => {
    const uploaded = newRow({ name: "uploaded.pdf", size: 1000 });
    markUploaded(uploaded);
    const refused = newRow({ name: "refused.pdf", size: 1000 });
    markNotSent(refused, "This file is already in your library.");
    const navi = newRow({ name: "navi.pdf", size: 1000 });
    applyNavigation(navi, 636);
    const brochure = newRow({ name: "brochure.pdf", size: 1000 });
    applyNotAManual(brochure, 3, { kind: "brochure", reason: NOT_A_MANUAL_REASONS.brochure });
    const ready = newRow({ name: "ready.pdf", size: 1000 });
    // The summary shows the refused row first, then the uploaded books, then the skipped files with their reasons; a
    // ready row is not in it (it is still in the list above).
    expect(summaryRows([uploaded, refused, navi, brochure, ready]).map((row) => row.fileName)).toEqual([
      "refused.pdf",
      "uploaded.pdf",
      "navi.pdf",
      "brochure.pdf",
    ]);
    expect(countLine([navi, brochure])).toBe("0 ready · 1 navigation manual skipped · 1 file was not a car manual");
    expect(summaryRows([uploaded, refused, navi, brochure, ready]).includes(ready)).toBe(false);
  });
});

describe("the vehicle line", () => {
  it("never repeats the car name", () => {
    expect(familyWords("MAXH10 — Toyota C-HR", "Toyota C-HR")).toBe("MAXH10");
    expect(familyWords("2WD · M900A", "Toyota Roomy")).toBe("2WD · M900A");
    expect(familyWords("Toyota C-HR", "Toyota C-HR")).toBe("");
  });
});

describe("test 11 — closing (R9)", () => {
  it("3 unsent rows ask first; uploaded rows are never counted as lost", () => {
    const rows = batch().slice(0, 6);
    rows.slice(0, 3).forEach(markUploaded);
    expect(unsentCount(rows)).toBe(3);
    expect(closeQuestion(rows)).toEqual({ line: "3 files have not been sent.", keep: "Keep them", lose: "Close and lose 3" });
  });

  it("nothing unsent closes at once; refused and library rows are not 'lost'", () => {
    const rows = batch().slice(6);
    markCouldNotRead(rows[3], "This file is not a PDF.", false);
    expect(closeQuestion(rows)).toBeNull();
  });
});
