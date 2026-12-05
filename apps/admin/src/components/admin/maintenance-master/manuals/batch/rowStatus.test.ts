import { describe, expect, it } from "vitest";
import type { IdentifyResult, OnFileManual } from "../manualsApi";
import { addFiles } from "./batchFiles";
import {
  applyIdentify,
  applyLibrary,
  applyNavigation,
  applyNotAManual,
  canUpload,
  clearPlacement,
  markDuplicateInBatch,
  markNotSent,
  needsPlacement,
  newRow,
  placeFamily,
  refreshRow,
  refusalAction,
  rowAdded,
  rowBuiltRun,
  rowCar,
  rowCountry,
  rowKind,
  setDocType,
  statusCounts,
  summaryLine,
  uploadAllLabel,
} from "./rowStatus";
import { NOT_A_MANUAL_REASONS } from "../bookFacts";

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
    // BU-ENG-47: only the book the library really has is "already in library"; the copy in this drop is its own status.
    expect(counts.already).toBe(1);
    expect(counts.copy).toBe(1);
    expect(counts.not_in_catalogue).toBe(1);
    expect(counts.could_not_read).toBe(1);
    expect(counts.wrong_car).toBe(0);
    expect(summaryLine(rows)).toBe("4 ready · 2 need you · 1 already in library · 1 copy · 1 not in catalogue · 1 could not read");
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

  it("a book whose car is not in the catalogue shows the run its own first edition proves (BU-ENG-29)", () => {
    // The owner's 400-page Noah book: nothing matched, so the server sent no run; its back cover (PDF p.400) prints
    // "Printed in Japan 01-2605" — first edition, May 2026 — which the reader answers as first_edition_date.
    const row = newRow({ name: "NOAH_OM_JP_M28A81_1_2605.pdf", size: 9 * 1024 * 1024, type: "application/pdf" });
    applyIdentify(row, manual({
      make: "Toyota",
      model: "Noah",
      title: "Toyota Noah owner's manual",
      printed_date: null,
      page_count: 400,
      pages: [{ pdf_page: 362, printed_page: 360, reason: "specifications" }],
      model_year: null,
      families: [],
      close_families: [],
      match_problem: "not_in_catalogue",
      year_from: null,
      year_to: null,
      month_from: null,
      month_to: null,
      first_edition_date: "2026-05-01",
    }));

    expect(row.status).toBe("not_in_catalogue");
    expect([row.book?.year_from, row.book?.month_from]).toEqual([2026, 5]);
    expect(rowBuiltRun(row)).toBe("May 2026 – now");
    // A run the read answered is never replaced by the first edition.
    const answered = newRow({ name: "2024_toyota_noah_om.pdf", size: 9 * 1024 * 1024, type: "application/pdf" });
    applyIdentify(answered, manual({
      make: "Toyota",
      model: "Noah",
      year_from: 2024,
      year_to: null,
      month_from: 4,
      month_to: null,
      first_edition_date: "2022-01-13",
    }));
    expect([answered.book?.year_from, answered.book?.month_from]).toEqual([2024, 4]);
  });

  it("the Town Ace book's own 2020年 6月22日 初版 gives the row its run (BU-ENG-30)", () => {
    const row = newRow({ name: "TOWN-ACE_OM_JP_MBZ226_5_2311.pdf", size: 12 * 1024 * 1024, type: "application/pdf" });
    applyIdentify(row, manual({
      make: "Toyota",
      model: "Town Ace",
      title: "Toyota Town Ace 2023 owner's manual",
      printed_date: "2023-11-15",
      page_count: 356,
      pages: [{ pdf_page: 326, printed_page: 322, reason: "specifications" }],
      model_codes: ["S403M", "S413M", "S403U", "S413U"],
      engine_codes: ["2NR-VE"],
      model_year: null,
      families: [],
      close_families: [],
      match_problem: "not_in_catalogue",
      year_from: null,
      year_to: null,
      month_from: null,
      month_to: null,
      first_edition_date: "2020-06",
    }));

    expect(row.status).toBe("not_in_catalogue");
    expect([row.book?.year_from, row.book?.month_from]).toEqual([2020, 6]);
    expect(rowBuiltRun(row)).toBe("June 2020 – now");
  });

  it("the copy in this list has its own status and names the row it copies (BU-ENG-47)", () => {
    const rows = mixedBatch();
    fillBatch(rows);
    const copy = rows.find((one) => one.fileName === "roomy_2019_om_copy.pdf")!;
    expect(copy.status).toBe("copy");
    expect(copy.reason).toBe("Same file as Toyota Roomy 2019 owner's manual above.");
    // It is still read nowhere and sent nowhere, and it is not part of the library answer.
    expect(copy.book).toBeNull();
    expect(canUpload(copy)).toBe(false);
    expect(copy.copyOfId).toBe(rows.find((one) => one.fileName === "2019_toyota_roomy_om.pdf")!.id);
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

  it("a family the server cannot find offers the Place the car panel, not Try again", () => {
    const row = refused("That model family was not found.");
    expect(row.refusal).toBe("car");
    expect(refusalAction(row)).toBe("place_car");
    expect(needsPlacement(row)).toBe(true);
  });

  it("BU-ENG-34: the catalogue never refuses the book, so no catalogue sentence is a car answer", () => {
    // These were the two Regius Ace refusals. Both are gone: the book is saved and its missing cars are flagged,
    // so a row that somehow carried such a sentence is not sent to the car panel any more.
    expect(refused("Roam could not tell which vehicle this book is for. Upload it again so Roam can read its cover.").refusal).toBe("other");
    expect(refused("None of the Toyota Regiusace cars has the engine 1TR-FE.").refusal).toBe("other");
    expect(refused("This car is not in the catalogue. Add it to the catalogue first, then upload the document.").refusal).toBe("other");
    expect(refused("Toyota Probox is not in your catalogue yet.").refusal).toBe("other");
    expect(refusalAction(refused("Toyota Probox is not in your catalogue yet."))).toBe("try_again");
    expect(needsPlacement(refused("Toyota Probox is not in your catalogue yet."))).toBe(false);
  });

  it("a network refusal keeps Try again: placing a car cannot fix it", () => {
    const row = refused("Failed to fetch");
    expect(row.refusal).toBe("other");
    expect(refusalAction(row)).toBe("try_again");
    expect(needsPlacement(row)).toBe(false);
  });

  it("after the owner places the car, the refused row is sendable again", () => {
    const row = refused("That model family was not found.");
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

describe("BU-ENG-34 - a Regius Ace book whose cars the catalogue lacks", () => {
  /** The 2018 book (1GD-FTV + 1TR-FE): its matched family GDH201V holds only the catalogue's 1GD-FTV Hiace. */
  const regius = (over: Partial<IdentifyResult> = {}) => manual({
    make: "Toyota",
    model: "Regius Ace",
    title: "Toyota Regius Ace 2018 owner's manual",
    engine_codes: ["1GD-FTV", "1TR-FE"],
    engine: null,
    engines: [{ code: "1GD-FTV", type: "Diesel", cars: 1, litres: 2.8, fuel: "Diesel" }],
    families: [{ platform_id: "gdh201v", name: "Hiace", label: "GDH201V — Hiace", make: "Toyota", model: "Hiace", years: [{ from: 2004, to: 2020 }] }],
    year_from: 2018,
    year_to: 2019,
    month_from: null,
    month_to: null,
    ...over,
  });

  it("sends the engines the book prints, including the one no catalogue car has, and asks nothing", () => {
    const row = addFiles([{ name: "regiusace_201803.pdf", size: 9 * 1024 * 1024, type: "application/pdf" }]).rows[0];
    applyIdentify(row, regius());
    expect(row.status).toBe("ready");
    expect(row.engineChoice).toEqual(["1GD-FTV", "1TR-FE"]);
    expect(canUpload(row)).toBe(true);
    // Nothing about the catalogue's gap is a question: the book is saved and its missing cars are flagged.
    expect(needsPlacement(row)).toBe(false);
    expect(refusalAction(row)).toBeNull();
  });

  it("a book whose names match no car is still sent: the read never holds the book back", () => {
    const row = addFiles([{ name: "regiusace_201003.pdf", size: 9 * 1024 * 1024, type: "application/pdf" }]).rows[0];
    applyIdentify(row, regius({ year_from: 2010, year_to: 2017 }));
    expect(canUpload(row)).toBe(true);
    expect(row.reason).toBe("");
  });
});

describe("BU-ENG-23 — a navigation manual keeps its own status and is never sent", () => {
  const navigationRow = () => {
    const row = newRow({ name: "voxy_navi_201410.pdf", size: 11_000_000 });
    applyNavigation(row, 636);
    return row;
  };

  it("gives the row its own kind, the plain reason, and no car at all", () => {
    const row = navigationRow();
    expect(row.status).toBe("navigation");
    expect(rowKind(row)).toBe("Navigation manual");
    expect(row.reason).toContain("navigation manual");
    expect(row.reason).toContain("holds no maintenance values");
    expect(row.book?.families).toEqual([]);
    expect(row.book?.engines).toEqual([]);
    expect(row.pageCount).toBe(636);
  });

  it("is never sent and never asks the owner to place a car", () => {
    const row = navigationRow();
    expect(canUpload(row)).toBe(false);
    expect(needsPlacement(row)).toBe(false);
    expect(uploadAllLabel([row])).toBe("Upload all ready (0)");
  });

  it("keeps its status when the row is worked out again (Keep, a market pick, a pass)", () => {
    const row = navigationRow();
    refreshRow(row);
    expect(row.status).toBe("navigation");
    expect(row.docType).toBe("navigation");
  });

  it("is counted in the summary in its own words", () => {
    const rows = [navigationRow()];
    expect(summaryLine(rows)).toBe("1 navigation manual skipped");
    expect(statusCounts(rows).navigation).toBe(1);
  });
});

describe("owner, 4 Dec — a file that is not a car manual keeps its own kind and is never sent", () => {
  const brochureRow = () => {
    const row = newRow({ name: "noah_brochure_2022.pdf", size: 4_000_000 });
    applyNotAManual(row, 3, { kind: "brochure", reason: NOT_A_MANUAL_REASONS.brochure });
    return row;
  };

  it("gives the row its own kind, the plain reason, and no car at all", () => {
    const row = brochureRow();
    expect(row.status).toBe("not_a_manual");
    expect(rowKind(row)).toBe("Not a car manual");
    expect(row.reason).toBe(NOT_A_MANUAL_REASONS.brochure);
    expect(row.reason).toContain("sales brochure");
    expect(row.reason).toContain("will not read it");
    expect(row.book?.doc_type).toBe("not_a_manual");
    expect(row.book?.families).toEqual([]);
    expect(row.pageCount).toBe(3);
  });

  it("is never sent, never offers a Try again, and never asks the owner to place a car (no override)", () => {
    const row = brochureRow();
    expect(canUpload(row)).toBe(false);
    expect(needsPlacement(row)).toBe(false);
    expect(refusalAction(row)).toBeNull();
    expect(row.canRetry).toBe(false);
    expect(uploadAllLabel([row])).toBe("Upload all ready (0)");
  });

  it("keeps its status when the row is worked out again (Keep, a market pick, a pass)", () => {
    const row = brochureRow();
    refreshRow(row);
    expect(row.status).toBe("not_a_manual");
    expect(row.docType).toBe("not_a_manual");
    expect(row.reason).toBe(NOT_A_MANUAL_REASONS.brochure);
  });

  it("is counted in the summary in its own words, as not an error", () => {
    const rows = [brochureRow(), { ...brochureRow(), id: "second" }];
    expect(summaryLine(rows)).toBe("2 files were not car manuals");
    expect(statusCounts(rows).not_a_manual).toBe(2);
    expect(summaryLine([brochureRow()])).toBe("1 file was not a car manual");
  });

  it("the reader's own not_a_manual answer lands on the row, never as an owner's manual", () => {
    const row = newRow({ name: "accessories.pdf", size: 4_000_000 });
    applyIdentify(row, manual({
      doc_type: "not_a_manual",
      make: null,
      model: null,
      families: [],
      fields: { doc_type: { sure: true, reason: "an accessories catalogue with part numbers and prices" } },
    }));
    expect(row.status).toBe("not_a_manual");
    expect(row.notManual?.kind).toBe("catalogue");
    expect(row.reason).toBe(NOT_A_MANUAL_REASONS.catalogue);
  });

  it("an unknown kind is a question for the owner, never a guessed maintenance note", () => {
    const row = addFiles([{ name: "unknown_document.pdf", size: 2_000_000, type: "application/pdf" }]).rows[0];
    applyIdentify(row, manual({ doc_type: null }));
    expect(row.docTypeUnknown).toBe(true);
    expect(row.status).toBe("needs_you");
    expect(row.reason).toBe("Roam could not tell what kind of document this is. Choose Owner's manual or Maintenance note.");
    // The owner's answer settles it: it is never read as a maintenance note by itself.
    setDocType(row, "owners_manual");
    expect(row.docTypeUnknown).toBe(false);
    expect(row.status).toBe("ready");
  });
});

describe("a book printed for two badges (BU-ENG-32)", () => {
  it("the row is Ready on the family both cars are in, and shows both badges as the book prints them", () => {
    // The owner's townacevan_201006.pdf: the read answer says "Lite Ace / Town Ace"; the chassis code S402M matched
    // family b707cc77, which holds the catalogue's Liteace and Townace. The screen calls it Ready, and the upload now
    // accepts the same book (the server saves it for both badges).
    const row = newRow({ name: "townacevan_201006.pdf", size: 3384803 });
    applyIdentify(row, manual({
      make: "Toyota",
      model: "Lite Ace / Town Ace",
      title: "Toyota Lite Ace / Town Ace 2010 owner's manual",
      year_from: 2010,
      year_to: null,
      month_from: 6,
      month_to: null,
      engine_codes: ["3SZ-VE"],
      engines: [],
      families: [{
        platform_id: "b707cc77-2a20-4b60-b973-1a14f1a49c06",
        name: "Toyota Liteace / Townace",
        label: null,
        make: "Toyota",
        model: "Liteace",
        years: [{ from: 2008, to: null }],
      }],
    }));
    expect(row.status).toBe("ready");
    expect(canUpload(row)).toBe(true);
    expect(rowCar(row)).toBe("Toyota Lite Ace / Town Ace");
    expect(row.book?.families).toHaveLength(1);
  });
});
