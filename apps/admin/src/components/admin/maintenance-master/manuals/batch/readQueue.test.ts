import { describe, expect, it } from "vitest";
import type { IdentifyResult, OnFileManual } from "../manualsApi";
import type { ReadOutcome } from "../identifyFile";
import { NOT_A_MANUAL_REASONS } from "../bookFacts";
import { addFiles } from "./batchFiles";
import { createReadQueue, type PdfRead, type ReadQueueDeps } from "./readQueue";

const hex = (seed: string) =>
  Array.from(seed)
    .map((c) => c.charCodeAt(0).toString(16))
    .join("")
    .padEnd(64, "0")
    .slice(0, 64);

const rowsFor = (names: string[]) =>
  addFiles(names.map((name) => ({ name, size: 1000, type: "application/pdf" }))).rows;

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

const pdf = (seed: string): PdfRead => ({ pageCount: 484, sha256: hex(seed) });

/** A book the reader answered (not a navigation manual): the outcome `identifyPdf` hands the queue (BU-ENG-23). */
const read = (over: Partial<IdentifyResult> = {}): ReadOutcome => ({
  result: manual(over),
  scanned: false,
  specifications: [],
  navigation: false,
});

/** A navigation / multimedia book: recognised from its own text, with no reader answer at all. */
const navigationRead = (): ReadOutcome => ({ result: null, scanned: false, specifications: [], navigation: true });

/** A file that is not a car manual at all: refused from the book's own text, with no reader answer (owner, 4 Dec). */
const notManualRead = (): ReadOutcome => ({
  result: null,
  scanned: false,
  specifications: [],
  navigation: false,
  notManual: { kind: "brochure", reason: NOT_A_MANUAL_REASONS.brochure },
});

async function until(condition: () => boolean, label: string): Promise<void> {
  for (let i = 0; i < 500; i += 1) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error(`timed out waiting: ${label}`);
}

describe("reading the batch (finding 2, R2, R3)", () => {
  it("reads 3 at a time, and the 4th starts only when one finishes", async () => {
    const rows = rowsFor(["a.pdf", "b.pdf", "c.pdf", "d.pdf", "e.pdf"]);
    const gates = new Map<string, () => void>();
    const started: string[] = [];
    let inFlight = 0;
    let maxInFlight = 0;

    const deps: ReadQueueDeps = {
      readPdf: (file) =>
        new Promise<PdfRead>((resolve) => {
          started.push(file.name);
          inFlight += 1;
          maxInFlight = Math.max(maxInFlight, inFlight);
          gates.set(file.name, () => {
            inFlight -= 1;
            resolve(pdf(file.name));
          });
        }),
      onFile: async () => [],
      identify: async () => read(),
    };

    const queue = createReadQueue(rows, deps);
    const running = queue.run();

    await until(() => started.length === 3, "the first three files to start");
    expect(started).toEqual(["a.pdf", "b.pdf", "c.pdf"]);
    expect(queue.active()).toBe(3);

    gates.get("a.pdf")?.();
    await until(() => started.length === 4, "the fourth file to start");
    expect(started[3]).toBe("d.pdf");
    expect(started).toEqual(["a.pdf", "b.pdf", "c.pdf", "d.pdf"]);

    for (const name of ["b.pdf", "c.pdf", "d.pdf"]) gates.get(name)?.();
    await until(() => started.length === 5, "the fifth file to start");
    gates.get("e.pdf")?.();
    await running;

    expect(maxInFlight).toBe(3);
    expect(rows.every((row) => row.status === "ready")).toBe(true);
  });

  it("one file that throws leaves the other nine untouched, and Try again reads only that one", async () => {
    const rows = rowsFor(["a.pdf", "b.pdf", "bad.pdf", "d.pdf", "e.pdf", "f.pdf", "g.pdf", "h.pdf", "i.pdf", "j.pdf"]);
    const reads = new Map<string, number>();
    const identified: string[] = [];
    let failOnce = true;

    const deps: ReadQueueDeps = {
      readPdf: async (file) => {
        reads.set(file.name, (reads.get(file.name) ?? 0) + 1);
        if (file.name === "bad.pdf" && failOnce) {
          failOnce = false;
          throw new Error("This PDF could not be opened. It may be damaged or locked with a password.");
        }
        return pdf(file.name);
      },
      onFile: async () => [],
      identify: async (row) => {
        identified.push(row.fileName);
        return read();
      },
    };

    const queue = createReadQueue(rows, deps);
    await queue.run();

    const bad = rows.find((row) => row.fileName === "bad.pdf");
    expect(bad?.status).toBe("could_not_read");
    expect(bad?.canRetry).toBe(true);
    expect(bad?.reason).toContain("damaged or locked");
    expect(rows.filter((row) => row.status === "ready")).toHaveLength(9);
    expect(identified).not.toContain("bad.pdf");

    await queue.retry(bad?.id ?? "");
    expect(bad?.status).toBe("ready");
    expect(reads.get("bad.pdf")).toBe(2);
    expect(reads.get("a.pdf")).toBe(1);
    expect(identified.filter((name) => name === "bad.pdf")).toHaveLength(1);
  });

  it("a file already in this list costs no identify call: 0 for the copy, 9 for the rest", async () => {
    const names = ["a.pdf", "a_copy.pdf", "b.pdf", "c.pdf", "d.pdf", "e.pdf", "f.pdf", "g.pdf", "h.pdf", "i.pdf"];
    const rows = rowsFor(names);
    const identified: string[] = [];

    const deps: ReadQueueDeps = {
      readPdf: async (file) => pdf(file.name === "a_copy.pdf" ? "a.pdf" : file.name),
      onFile: async () => [],
      identify: async (row) => {
        identified.push(row.fileName);
        return read();
      },
    };

    await createReadQueue(rows, deps).run();
    expect(identified).toHaveLength(9);
    const copy = rows.find((row) => row.fileName === "a_copy.pdf");
    // BU-ENG-47: an in-list copy has its own status and names the row it copies; "ready" is still 9 rows.
    expect(copy?.status).toBe("copy");
    expect(copy?.reason).toBe("Same file as a.pdf above.");
    expect(rows.filter((row) => row.status === "ready")).toHaveLength(9);
  });

  it("an unfinished upload is not 'already in library': it is read once and ends Ready (P-1)", async () => {
    const rows = rowsFor(["half_sent.pdf"]);
    const unfinishedBook: OnFileManual = {
      id: "55555555-5555-4555-8555-555555555555",
      title: "Toyota Roomy 2019 owner's manual",
      status: "reading",
      unfinished: true,
      uploaded_at: null,
      make: "Toyota",
      model: "Roomy",
      market: "JP",
      doc_type: "owners_manual",
      year_from: 2018,
      year_to: 2020,
      month_from: 11,
      month_to: 8,
    };
    let identifyCalls = 0;

    await createReadQueue(rows, {
      readPdf: async () => pdf("half_sent"),
      onFile: async (hashes) => hashes.map((hash) => ({ file_sha256: hash, manual: unfinishedBook })),
      identify: async () => {
        identifyCalls += 1;
        return read();
      },
    }).run();

    expect(identifyCalls).toBe(1);
    expect(rows[0].status).toBe("ready");
    expect(rows[0].book?.source).toBe("read");
    // BU-ENG-66: the batch row says why the file is being added again.
    expect(rows[0].restart).toBe(true);
  });

  it("a PDF the reader refuses (damaged or locked) has no Try again; a reader failure does (finding 14)", async () => {
    const rows = rowsFor(["locked.pdf", "flaky.pdf"]);
    const queue = createReadQueue(rows, {
      readPdf: async (file) => {
        if (file.name === "locked.pdf") throw Object.assign(new Error("This PDF could not be opened. It may be damaged or locked with a password."), { refusal: true });
        return pdf(file.name);
      },
      onFile: async () => [],
      identify: async () => {
        throw new Error("The reader did not answer.");
      },
    });
    await queue.run();
    expect(rows.map((r) => [r.status, r.canRetry])).toEqual([
      ["could_not_read", false],
      ["could_not_read", true],
    ]);
  });

  it("a navigation manual is kept as its own kind, never read for values and never sent (BU-ENG-23)", async () => {
    const rows = rowsFor(["voxy_navi_201410.pdf", "voxy_201004.pdf"]);
    const queue = createReadQueue(rows, {
      readPdf: async (file) => ({ pageCount: file.name.includes("navi") ? 636 : 392, sha256: hex(file.name) }),
      onFile: async () => [],
      identify: async (row) => (row.fileName.includes("navi") ? navigationRead() : read({ page_count: 392 })),
    });
    await queue.run();

    const [navi, owner] = rows;
    expect(navi.status).toBe("navigation");
    expect(navi.book?.doc_type).toBe("navigation");
    expect(navi.reason).toContain("holds no maintenance values");
    expect(navi.pageCount).toBe(636);
    expect(owner.status).toBe("ready");
  });

  it("a file that is not a car manual keeps its own kind with the plain reason, and is never sent (owner, 4 Dec)", async () => {
    const rows = rowsFor(["noah_brochure_2022.pdf", "voxy_201004.pdf"]);
    const asked: string[] = [];
    const queue = createReadQueue(rows, {
      readPdf: async (file) => ({ pageCount: file.name.includes("brochure") ? 3 : 392, sha256: hex(file.name) }),
      onFile: async () => [],
      identify: async (row) => (row.fileName.includes("brochure") ? notManualRead() : read({ page_count: 392 })),
      scope: async (row) => {
        asked.push(row.fileName);
      },
    });
    await queue.run();

    const [brochure, owner] = rows;
    expect(brochure.status).toBe("not_a_manual");
    expect(brochure.book?.doc_type).toBe("not_a_manual");
    expect(brochure.reason).toBe(NOT_A_MANUAL_REASONS.brochure);
    expect(brochure.pageCount).toBe(3);
    expect(owner.status).toBe("ready");
    // "Cars this book can fill" is never asked for a file that is not a car manual: there is no book to place.
    expect(asked).toEqual(["voxy_201004.pdf"]);
  });

  it("R9-3: asks for the cars a book can fill once it has an answer, and never for a book that has none", async () => {
    const rows = rowsFor(["fit_2010_om.pdf", "voxy_navi.pdf", "already_in_library.pdf"]);
    const asked: string[] = [];
    const library: OnFileManual = {
      id: "55555555-5555-4555-8555-555555555555",
      title: "Toyota Roomy 2019 owner's manual",
      status: "checked",
      uploaded_at: "2026-11-28T10:15:00+00:00",
      make: "Toyota",
      model: "Roomy",
      market: "JP",
      doc_type: "owners_manual",
      year_from: 2018,
      year_to: 2020,
      month_from: 11,
      month_to: 8,
    };

    await createReadQueue(rows, {
      readPdf: async (file) => pdf(file.name),
      onFile: async (hashes) => hashes.map((hash) => ({ file_sha256: hash, manual: hash === pdf("already_in_library.pdf").sha256 ? library : null })),
      identify: async (row) => (row.fileName.includes("navi") ? navigationRead() : read()),
      scope: async (row) => {
        asked.push(row.fileName);
        expect(row.book?.title).toBeTruthy();
      },
    }).run();

    expect(asked).toEqual(["fit_2010_om.pdf"]);
    expect(rows.map((one) => one.status)).toEqual(["ready", "navigation", "already"]);
  });
});
