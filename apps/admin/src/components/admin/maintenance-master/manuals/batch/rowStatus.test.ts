import { describe, expect, it } from "vitest";
import type { IdentifyResult, OnFileManual } from "../manualsApi";
import { addFiles } from "./batchFiles";
import {
  applyIdentify,
  applyLibrary,
  clearPlacement,
  markDuplicateInBatch,
  markNotSent,
  needsPlacement,
  placeFamily,
  refusalAction,
  rowAdded,
  rowBuiltRun,
  rowCar,
  rowCountry,
  rowKind,
  statusCounts,
  summaryLine,
  uploadAllLabel,
} from "./rowStatus";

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
  pages: [{ pdf_page: 1, printed_page: 1, reason: "cover" }, { pdf_page: 2, printed_page: 2, reason: "contents" }],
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

const chrBook: OnFileManual = {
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
};

/** The plan's 10-file mixed batch. */
function mixedBatch() {
  const names = [
    "2019_toyota_roomy_om.pdf",
    "roomy_maintenance_list_2106.pdf",
    "roomy_2021_om.pdf",
    "honda_fit_booklet_2017.pdf",
    "nissan_note_2018_om.pdf",
    "note_2020_om.pdf",
    "chr_2018_om.pdf",
    "roomy_2019_om_copy.pdf",
    "corolla_2019_om.pdf",
    "booklet_scan.jpg",
  ];
  return addFiles(
    names.map((name) => ({
      name,
      size: 5 * 1024 * 1024,
      type: name.endsWith(".jpg") ? "image/jpeg" : "application/pdf",
    })),
  ).rows;
}

/** Mark the row with this file name as the mixed-batch result the plan draws, for that one file. */
function fillBatch(rows: ReturnType<typeof mixedBatch>) {
  const byName = (name: string) => rows.find((row) => row.fileName === name);
  const twoPetrols = [
    { code: "1.2-01", type: "Petrol", cars: 3, litres: 1.2, fuel: "Petrol" },
    { code: "1.8-02", type: "Petrol", cars: 2, litres: 1.8, fuel: "Petrol" },
  ];
  const twoHybrids = [
    { code: "HR12DE-EM57", type: "Hybrid", cars: 3, litres: 1.2, fuel: "Hybrid(petrol)" },
    { code: "HR16DE-EM57", type: "Hybrid", cars: 2, litres: 1.6, fuel: "Hybrid(petrol)" },
  ];

  applyIdentify(byName("2019_toyota_roomy_om.pdf")!, manual());
  applyIdentify(byName("roomy_maintenance_list_2106.pdf")!, manual({
    doc_type: "schedule",
    title: "Toyota Roomy maintenance list (June 2021)",
    pages: [{ pdf_page: 1, printed_page: 1, reason: "table" }],
    year_from: 2020,
    year_to: null,
    month_from: 9,
    month_to: null,
  }));
  applyIdentify(byName("roomy_2021_om.pdf")!, manual({
    title: "Toyota Roomy 2021 owner's manual",
    page_count: 568,
    year_from: 2020,
    year_to: null,
    month_from: 9,
    month_to: null,
  }));
  applyIdentify(byName("honda_fit_booklet_2017.pdf")!, manual({
    make: "Honda",
    model: "Fit",
    doc_type: "schedule",
    title: "Honda Fit maintenance booklet (2017)",
    page_count: 96,
    families: [{ platform_id: "fit", name: "Fit", label: "Fit · 2WD (GK)", make: "Honda", model: "Fit", years: [{ from: 2017, to: 2020 }] }],
    year_from: 2017,
    year_to: 2020,
    month_from: 6,
    month_to: 10,
  }));
  applyIdentify(byName("nissan_note_2018_om.pdf")!, manual({
    make: "Nissan",
    model: "Note",
    title: "Nissan Note 2018 owner's manual",
    page_count: 412,
    engine: null,
    engines: twoPetrols,
    families: [{ platform_id: "note", name: "Note", label: "Note · 2WD (E12)", make: "Nissan", model: "Note", years: [{ from: 2016, to: 2020 }] }],
    year_from: 2016,
    year_to: 2020,
    month_from: 7,
    month_to: 11,
  }));
  applyIdentify(byName("note_2020_om.pdf")!, manual({
    make: "Nissan",
    model: "Note",
    title: "Nissan Note 2020 owner's manual",
    page_count: 396,
    engine: "ハイブリッド",
    engine_codes: [],
    engines: twoHybrids,
    families: [{ platform_id: "note", name: "Note", label: "Note · 2WD (E13)", make: "Nissan", model: "Note", years: [{ from: 2020, to: 2024 }] }],
    year_from: 2020,
    year_to: null,
    month_from: 2,
    month_to: null,
  }));
  applyLibrary(byName("chr_2018_om.pdf")!, chrBook);
  markDuplicateInBatch(byName("roomy_2019_om_copy.pdf")!, byName("2019_toyota_roomy_om.pdf"));
  applyIdentify(byName("corolla_2019_om.pdf")!, manual({
    make: "Toyota",
    model: "Corolla",
    title: "Toyota Corolla 2019 owner's manual",
    page_count: 402,
    families: [],
    match_problem: "not_in_catalogue",
    year_from: null,
    year_to: null,
    month_from: null,
    month_to: null,
  }));
}

describe("a row's status and the summary line (finding 3, R4, R5)", () => {
  it("the 10-file mixed batch gives exactly the plan's six counts and its summary line", () => {
    const rows = mixedBatch();
    fillBatch(rows);

    const counts = statusCounts(rows);
    expect(counts.ready).toBe(4);
    expect(counts.needs_you).toBe(2);
    expect(counts.already).toBe(2);
    expect(counts.not_in_catalogue).toBe(1);
    expect(counts.could_not_read).toBe(1);
    expect(counts.wrong_car).toBe(0);
    expect(summaryLine(rows)).toBe("4 ready · 2 need you · 2 already in library · 1 not in catalogue · 1 could not read");
    expect(uploadAllLabel(rows)).toBe("Upload all ready (4)");
  });

  it("a row shows only what is known before its read (finding 15)", () => {
    const row = addFiles([{ name: "2019_toyota_roomy_om.pdf", size: 14 * 1024 * 1024, type: "application/pdf" }]).rows[0];
    expect(row.status).toBe("waiting");
    expect(row.fileName).toBe("2019_toyota_roomy_om.pdf");
    expect(row.sizeBytes).toBe(14 * 1024 * 1024);
    expect(row.book).toBeNull();
    expect(row.pageCount).toBeNull();
    // Nothing is guessed from the file name: no car, no country, no kind, no built run.
    expect(rowCar(row)).toBe("");
    expect(rowCountry(row)).toEqual({ label: "—", flag: "" });
    expect(rowKind(row)).toBe("");
    expect(rowBuiltRun(row)).toBe("");
    expect(rowAdded(row)).toBe("");
  });

  it("an /Already in library/ row is drawn from the on-file answer alone", () => {
    const rows = mixedBatch();
    fillBatch(rows);
    const row = rows.find((one) => one.fileName === "chr_2018_om.pdf")!;
    expect(row.status).toBe("already");
    expect(row.book?.source).toBe("library");
    expect(rowCar(row)).toBe("Toyota C-HR");
    expect(rowCountry(row)).toEqual({ label: "Japan", flag: "🇯🇵" });
    expect(rowKind(row)).toBe("Owner's manual");
    expect(rowBuiltRun(row)).toBe("November 2016 – November 2019");
    expect(rowAdded(row)).toBe("Added 28 Nov 2026");
  });

  it("the duplicate row is /Already in library/ and says it is the same file in this list", () => {
    const rows = mixedBatch();
    fillBatch(rows);
    const copy = rows.find((one) => one.fileName === "roomy_2019_om_copy.pdf")!;
    expect(copy.status).toBe("already");
    expect(copy.reason).toBe("The same file is already in this list.");
  });

  it("a needs-you row says which one answer is missing", () => {
    const rows = mixedBatch();
    fillBatch(rows);
    const note = rows.find((one) => one.fileName === "note_2020_om.pdf")!;
    expect(note.status).toBe("needs_you");
    expect(note.reason).toContain("hybrid");
    const older = rows.find((one) => one.fileName === "nissan_note_2018_om.pdf")!;
    expect(older.status).toBe("needs_you");
    expect(older.reason).toContain("engine");
  });
});

describe("a refused book says which answer fixes it (BU-ENG-17)", () => {
  /** A read book the server then refused at upload: the row keeps the server's reason and how to fix it. */
  const refused = (reason: string) => {
    const row = addFiles([{ name: "probox_201006.pdf", size: 9 * 1024 * 1024, type: "application/pdf" }]).rows[0];
    applyIdentify(row, manual({ make: "Toyota", model: "Probox", title: "Toyota Probox 2010 owner's manual" }));
    markNotSent(row, reason);
    return row;
  };

  it("a car refusal offers the Place the car panel, not Try again", () => {
    const row = refused("Roam could not tell which vehicle this book is for. Upload it again so Roam can read its cover.");
    expect(row.refusal).toBe("car");
    expect(refusalAction(row)).toBe("place_car");
    // Even though the read already matched a family: the server still could not place the car.
    expect(needsPlacement(row)).toBe(true);
  });

  it("a missing model family or a car not in the catalogue is the same refusal", () => {
    expect(refused("That model family was not found.").refusal).toBe("car");
    expect(refused("One of the other model families was not found.").refusal).toBe("car");
    expect(refused("This car is not in the catalogue. Add it to the catalogue first, then upload the document.").refusal).toBe("car");
    expect(refused("Toyota Probox is not in your catalogue yet.").refusal).toBe("car");
  });

  it("a network refusal keeps Try again: placing a car cannot fix it", () => {
    const row = refused("Failed to fetch");
    expect(row.refusal).toBe("other");
    expect(refusalAction(row)).toBe("try_again");
    expect(needsPlacement(row)).toBe(false);
  });

  it("after the owner places the car, the refused row is sendable again", () => {
    const row = refused("Roam could not tell which vehicle this book is for.");
    placeFamily(row, { platform_id: "probox", name: "Probox", label: null, make: "Toyota", model: "Probox", years: [] });
    expect(row.status).toBe("ready");
    expect(row.refusal).toBe("car");
    expect(needsPlacement(row)).toBe(false);
    expect(refusalAction(row)).toBeNull();
    // Change car goes back to Roam's answer, which the server refused for its car: refused again until placed.
    clearPlacement(row);
    expect(row.status).toBe("not_sent");
    expect(refusalAction(row)).toBe("place_car");
  });
});
