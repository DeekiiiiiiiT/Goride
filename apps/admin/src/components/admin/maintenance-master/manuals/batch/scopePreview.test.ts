/**
 * R9-3 — "Cars this book can fill", on the Add car documents row (docs/manuals-self-running-audit.md).
 *
 * The preview is information only, with three exceptions the audit names: a family whose cars are all another powertrain
 * from the book's is not sent as an extra family (a), the engine Roam can prove is sent (b), and a car of the book's own
 * families that is not filled in sends the row to Needs you (c). An older Dominion (no preview) uploads exactly as today.
 */
import { describe, expect, it } from "vitest";
import type { IdentifyResult, ScopePreviewAnswer } from "../manualsApi";
import {
  applyIdentify,
  applyScopePreview,
  canUpload,
  newRow,
  rowEngineLabel,
  scopeFamilyIds,
  scopeLine,
  scopeNotes,
  scopeTargets,
  uploadEngineCodes,
  type BatchRow,
} from "./rowStatus";

const FIT_GE = "11111111-1111-4111-8111-111111111111";
const FIT_IMA = "22222222-2222-4222-8222-222222222222";

const fitBook = (over: Partial<IdentifyResult> = {}): IdentifyResult => ({
  make: "Honda",
  model: "Fit",
  title: "Honda Fit 2010 owner's manual",
  doc_type: "owners_manual",
  market: "JP",
  country: "Japan",
  printed_date: null,
  page_offset: 2,
  page_count: 300,
  pages: [{ pdf_page: 240, printed_page: 238, reason: "specifications" }],
  model_codes: [],
  engine_codes: [],
  engine: "1.3 L",
  engines: [],
  match_problem: null,
  families: [
    { platform_id: FIT_GE, name: "Fit", label: "Fit · GE", make: "Honda", model: "Fit", years: [{ from: 2010, to: 2013 }] },
    { platform_id: FIT_IMA, name: "Fit Hybrid", label: "Fit · IMA", make: "Honda", model: "Fit", years: [{ from: 2010, to: 2013 }] },
  ],
  year_from: 2010,
  year_to: 2013,
  month_from: 9,
  month_to: 8,
  years_from_printed_date: false,
  fields: {},
  unsure: [],
  message: "ok",
  ...over,
});

/** A row the read has answered, ready to be previewed. */
function readRow(over: Partial<IdentifyResult> = {}): BatchRow {
  const row = newRow({ name: "honda_fit_2010_om.pdf", size: 20 * 1024 * 1024 });
  row.sha256 = "a".repeat(64);
  row.pageCount = 300;
  applyIdentify(row, fitBook(over));
  return row;
}

const preview = (over: Partial<ScopePreviewAnswer> = {}): ScopePreviewAnswer => ({
  line: "Cars this book can fill: GE6 (13G pages)",
  cars: [{ id: "car-ge-petrol", code: "GE6", cc: 1339, pages: [240], grades: ["13G"] }],
  groups: [{ title: "13G pages", pages: [240], grades: ["13G"], cars: ["GE6"] }],
  notes: [],
  blockers: [],
  platform_id: FIT_GE,
  extra_platform_ids: [],
  dropped_families: [],
  engine_codes: null,
  engine_note: null,
  needs_you: null,
  no_cars_reason: null,
  ...over,
});

describe("R9-3 (a) a family whose cars are all another powertrain is not sent", () => {
  it("drops the IMA hybrid family from what the upload sends and says why", () => {
    const row = readRow();
    expect(row.status).toBe("ready");
    const dropped = {
      platform_id: FIT_IMA,
      name: "Honda Fit Hybrid",
      reason: "Honda Fit Hybrid was left out: every car in it is a hybrid car and the book is a petrol car.",
    };
    applyScopePreview(
      row,
      preview({ extra_platform_ids: [], dropped_families: [dropped], notes: [dropped.reason] }),
    );

    expect(scopeFamilyIds(row)).toEqual([FIT_GE]);
    expect(scopeTargets(row, row.book!.families).map((family) => family.platform_id)).toEqual([FIT_GE]);
    expect(scopeNotes(row)).toContain(dropped.reason);
    expect(row.status).toBe("ready");
    expect(canUpload(row)).toBe(true);
  });

  it("keeps every family when no preview has answered (an older Dominion)", () => {
    const row = readRow();
    const targets = row.book!.families;

    expect(scopeFamilyIds(row)).toBeNull();
    expect(scopeTargets(row, targets)).toBe(targets);
    expect(scopeLine(row)).toBe("");
    expect(row.status).toBe("ready");
  });
});

describe("R9-3 (b) the engine Roam can answer is the engine the upload sends", () => {
  it("fills the row's engine from the preview and shows the answer", () => {
    const row = readRow();
    expect(uploadEngineCodes(row)).toBeUndefined();

    applyScopePreview(
      row,
      preview({ engine_codes: ["L15Z"], engine_note: "Roam will use L15Z (the only 1,496 cc car)." }),
    );

    expect(uploadEngineCodes(row)).toEqual(["L15Z"]);
    expect(rowEngineLabel(row)).toContain("L15Z");
    expect(scopeNotes(row)).toContain("Roam will use L15Z (the only 1,496 cc car).");
    expect(row.status).toBe("ready");
  });

  it("never replaces the owner's own engine answer", () => {
    const row = readRow();
    row.engineChoice = ["L13A"];

    applyScopePreview(row, preview({ engine_codes: ["L15Z"] }));

    expect(row.engineChoice).toEqual(["L13A"]);
  });
});

describe("R9-3 (c) a car of the book's own families that is not filled in needs you", () => {
  it("sends the row to Needs you with the car named, and keeps it out of the upload", () => {
    const row = readRow();
    const reason = "Honda Fit has no engine code / years / market — fill it in Vehicles first.";

    applyScopePreview(row, preview({ needs_you: reason }));

    expect(row.status).toBe("needs_you");
    expect(row.reason).toBe(reason);
    expect(canUpload(row)).toBe(false);
    // Information only: the cars the book can still fill are shown.
    expect(scopeLine(row)).toBe("Cars this book can fill: GE6 (13G pages)");
  });

  it("goes to Needs you when the scope gives no car at all", () => {
    const row = readRow();
    applyScopePreview(
      row,
      preview({
        line: "Cars this book can fill: none",
        cars: [],
        groups: [],
        no_cars_reason: "No car can be filled: GE has no market yet.",
      }),
    );

    expect(row.status).toBe("needs_you");
    expect(row.reason).toBe("No car can be filled: GE has no market yet.");
    expect(scopeLine(row)).toBe("Cars this book can fill: none");
  });
});

describe("R9-3 information only", () => {
  it("leaves a Ready row Ready and shows the line and the blockers", () => {
    const row = readRow();
    applyScopePreview(
      row,
      preview({
        notes: ["Roam will use L13A (the only 1,339 cc car)."],
        blockers: ["2 cars have no market yet."],
      }),
    );

    expect(row.status).toBe("ready");
    expect(scopeLine(row)).toBe("Cars this book can fill: GE6 (13G pages)");
    expect(scopeNotes(row)).toEqual(["Roam will use L13A (the only 1,339 cc car).", "2 cars have no market yet."]);
  });
});
