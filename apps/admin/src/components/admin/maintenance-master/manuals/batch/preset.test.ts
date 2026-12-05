import { describe, expect, it } from "vitest";
import type { IdentifyResult } from "../manualsApi";
import type { ReadOutcome } from "../identifyFile";
import { addFiles } from "./batchFiles";
import { createReadQueue, type PdfRead } from "./readQueue";
import { applyIdentify, canUpload, uploadAllLabel } from "./rowStatus";
import { createUploadQueue } from "./uploadQueue";

const hex = (seed: string) =>
  Array.from(seed)
    .map((c) => c.charCodeAt(0).toString(16))
    .join("")
    .padEnd(64, "0")
    .slice(0, 64);

const read = (result: IdentifyResult): ReadOutcome => ({
  result,
  scanned: false,
  specifications: [],
  navigation: false,
});

const pdf = (seed: string): PdfRead => ({ pageCount: 100, sha256: hex(seed) });

const roomy = (over: Partial<IdentifyResult> = {}): IdentifyResult => ({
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

const note = roomy({
  make: "Nissan",
  model: "Note",
  title: "Nissan Note 2020 owner's manual",
  page_count: 396,
  families: [{ platform_id: "note", name: "Note", label: "Note · 2WD (E13)", make: "Nissan", model: "Note", years: [{ from: 2020, to: 2024 }] }],
});

describe("preset mode: adding to one car (finding 10, S8)", () => {
  it("a book for another car is /Wrong car/ and names both cars", async () => {
    const preset = { platformId: "roomy", name: "Roomy" };
    const rows = addFiles([
      { name: "roomy_2019_om.pdf", size: 1000, type: "application/pdf" },
      { name: "note_2020_om.pdf", size: 1000, type: "application/pdf" },
    ], { count: 0, bytes: 0 }, { preset }).rows;

    await createReadQueue(rows, {
      readPdf: async (file) => pdf(file.name),
      onFile: async () => [],
      identify: async (row) => read(row.fileName.startsWith("note") ? note : roomy()),
    }).run();

    const wrong = rows.find((row) => row.fileName === "note_2020_om.pdf")!;
    expect(wrong.status).toBe("wrong_car");
    expect(wrong.reason).toBe("This is a Nissan Note book, not the Roomy. It will not be uploaded.");
    expect(canUpload(wrong)).toBe(false);
    expect(rows.find((row) => row.fileName === "roomy_2019_om.pdf")!.status).toBe("ready");
  });

  it("Upload all ready (2) sends the two Roomy files only; the wrong car cannot be uploaded", async () => {
    const preset = { platformId: "roomy", name: "Roomy" };
    const rows = addFiles([
      { name: "roomy_2019_om.pdf", size: 1000, type: "application/pdf" },
      { name: "roomy_2021_om.pdf", size: 1000, type: "application/pdf" },
      { name: "note_2020_om.pdf", size: 1000, type: "application/pdf" },
    ], { count: 0, bytes: 0 }, { preset }).rows;

    applyIdentify(rows[0], roomy());
    applyIdentify(rows[1], roomy({ title: "Toyota Roomy 2021 owner's manual" }));
    applyIdentify(rows[2], note);

    expect(uploadAllLabel(rows)).toBe("Upload all ready (2)");

    const sent: string[] = [];
    await createUploadQueue(rows, {
      upload: async (row) => {
        sent.push(row.fileName);
        return { manualId: "id", alreadyOnFile: false, existing: null };
      },
    }).run();

    expect(sent.sort()).toEqual(["roomy_2019_om.pdf", "roomy_2021_om.pdf"]);
    expect(rows[2].status).toBe("wrong_car");
  });
});
