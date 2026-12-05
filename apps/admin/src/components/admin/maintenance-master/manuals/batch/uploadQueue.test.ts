import { describe, expect, it } from "vitest";
import type { IdentifyResult } from "../manualsApi";
import { addFiles } from "./batchFiles";
import { applyIdentify, uploadAllLabel } from "./rowStatus";
import { createUploadQueue } from "./uploadQueue";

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

/** 16 rows: 10 ready, 2 need you (ambiguous engine), 4 still reading. */
function sixteenRows() {
  const names = Array.from({ length: 16 }, (_, i) => `file_${String(i).padStart(2, "0")}.pdf`);
  const rows = addFiles(names.map((name) => ({ name, size: 1000, type: "application/pdf" }))).rows;
  for (let i = 0; i < 10; i += 1) applyIdentify(rows[i], manual());
  const twoHybrids = [
    { code: "HR12DE-EM57", type: "Hybrid", cars: 3, litres: 1.2, fuel: "Hybrid(petrol)" },
    { code: "HR16DE-EM57", type: "Hybrid", cars: 2, litres: 1.6, fuel: "Hybrid(petrol)" },
  ];
  for (const i of [10, 11]) {
    applyIdentify(rows[i], manual({ engine: "ハイブリッド", engines: twoHybrids }));
  }
  for (const i of [12, 13, 14, 15]) rows[i].status = "reading";
  return rows;
}

describe("uploading the batch (finding 7, R8)", () => {
  it("Upload all ready (10) sends the 10 ready rows, 1 at a time (R8-05g), in list order, while reads continue", async () => {
    const rows = sixteenRows();
    expect(uploadAllLabel(rows)).toBe("Upload all ready (10)");

    const started: string[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const attempts = new Map<string, number>();

    await createUploadQueue(rows, {
      upload: async (row) => {
        started.push(row.fileName);
        attempts.set(row.fileName, (attempts.get(row.fileName) ?? 0) + 1);
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 0));
        inFlight -= 1;
        return { manualId: `manual-${row.fileName}`, alreadyOnFile: false, existing: null };
      },
    }).run();

    expect(started).toEqual(rows.slice(0, 10).map((row) => row.fileName));
    expect(maxInFlight).toBe(1);
    expect(rows.slice(0, 10).every((row) => row.status === "uploaded")).toBe(true);
    expect(rows.slice(0, 10).every((row) => row.reason === "Reading now")).toBe(true);
    // The reads still going, and the questions still unanswered, are untouched.
    expect(rows.slice(10, 12).every((row) => row.status === "needs_you")).toBe(true);
    expect(rows.slice(12).every((row) => row.status === "reading")).toBe(true);
  });

  it("a row that fails keeps its own reason and Try again, and the rest carry on", async () => {
    const rows = sixteenRows();
    const attempts = new Map<string, number>();
    const failing = rows[3].fileName;

    const queue = createUploadQueue(rows, {
      upload: async (row) => {
        attempts.set(row.fileName, (attempts.get(row.fileName) ?? 0) + 1);
        if (row.fileName === failing && attempts.get(row.fileName) === 1) {
          throw new Error("The PDF could not be sent to Roam's file store. Check your connection and try again.");
        }
        return { manualId: `manual-${row.fileName}`, alreadyOnFile: false, existing: null };
      },
    });

    await queue.run();
    const failed = rows.find((row) => row.fileName === failing)!;
    expect(failed.status).toBe("not_sent");
    expect(failed.canRetry).toBe(true);
    expect(failed.reason).toContain("could not be sent");
    expect(rows.filter((row) => row.status === "uploaded")).toHaveLength(9);

    await queue.retry(failed.id);
    expect(failed.status).toBe("uploaded");
    expect(attempts.get(failing)).toBe(2);
  });

  it("never sends a row that is not ready, whatever the button says", async () => {
    const rows = sixteenRows();
    const sent: string[] = [];
    await createUploadQueue(rows, {
      upload: async (row) => {
        sent.push(row.fileName);
        return { manualId: "id", alreadyOnFile: false, existing: null };
      },
    }).run();
    expect(sent).toHaveLength(10);
    expect(sent).not.toContain("file_10.pdf");
    expect(sent).not.toContain("file_12.pdf");
  });
});
