/**
 * BU-ENG-20 — a book's own 型式 page fills Dominion's Add vehicle form.
 *
 * The real page text below is PDF p. 339 (printed p. 337) of the owner's `succeed_hybrid_202003.pdf`, read with
 * pdf.js and the repo's CJK cmaps. The catalogue row is the live Probox NHP160V badge twin (read-only, 29 Nov 2026).
 */
import { describe, expect, it } from "vitest";
import type { VehicleCatalogRecord } from "../../../../../types/vehicleCatalog";
import { bookCarFill, copySisterFields, readBookSpecs, undoSisterFields, type BookCarFill } from "./bookCar";
import type { FormState } from "../../../vehicle-catalog/VehicleCatalogEditDialog";
import type { RowBook } from "./rowStatus";
import { specificationPages } from "../identifyFile";

const page = (text: string, pdf_page = 339) => ({ pdf_page, text });

/** The Succeed hybrid's 車両仕様 table, exactly as the browser already read it. */
const SUCCEED_SPEC = page(
  "337 9 9-1. 仕様一覧 車両情報 ※ 表に記載のないランプは LED を採用しています。 電球（バルブ） ※ ★ ：グレード、オプションなどにより、装備の有無があります。 電球 W（ワット）数 車外 ヘッドランプ（バルブタイプ：H4） 60 ／ 55 車幅灯 5 フロント方向指示灯／非常点滅灯 21 サイド方向指示灯／非常点滅灯 5 制動灯／尾灯 21 ／ 5 リヤ方向指示灯／非常点滅灯 21 後退灯 16 リヤフォグランプ ★ 21 ハイマウントストップランプ 21 番号灯 5 車内 フロントルームランプ 8 リヤルームランプ 8 車両仕様 型式 エンジン 電動機型式 駆動方式 NHP160V 1NZ-FXE（1.5L ガソリン） 1LM FF（前輪駆動）",
);

/** A two-variant 型式 table: one row per variant, never one merged car. */
const TWO_VARIANTS = page(
  "車両仕様 型式 エンジン 駆動方式 NHP160V 1NZ-FXE（1.5L ガソリン） FF NCP160V 1NZ-FE（1.5L ガソリン） 4WD",
);

const probox = {
  id: "031e893a-3307-4755-9e1e-ee1b12beb7b3",
  make: "Toyota",
  model: "Probox",
  chassis_code: "NHP160V",
  full_model_code: "6AA-NHP160V-EXDXC",
  engine_code: "1NZ-FXE",
  engine_type: "Hybrid",
  fuel_category: "Hybrid",
  fuel_type: "Hybrid(petrol)",
  drivetrain: "2WD",
  transmission: "eCVT",
  body_type: "Station Wagon",
  generation: "2nd Gen",
  production_start_year: 2018,
  production_start_month: 11,
  production_end_year: null,
  production_end_month: null,
  length_mm: 4245,
  width_mm: 1690,
  height_mm: 1525,
  wheelbase_mm: 2550,
  ground_clearance_mm: 140,
  tire_size: "155/80R14",
  front_tire_size: null,
  rear_tire_size: null,
  engine_displacement_l: 1.5,
  engine_displacement_cc: 1496,
} as unknown as VehicleCatalogRecord;

const succeedBook: RowBook = {
  source: "read",
  make: "Toyota",
  model: "Succeed",
  title: "Toyota Succeed 2020 owner's manual",
  doc_type: "owners_manual",
  market: "JP",
  country: "Japan",
  year_from: 2018,
  year_to: null,
  month_from: 11,
  month_to: null,
  uploaded_at: null,
  car_year: 2020,
  page_count: 368,
  pages: [339],
  pages_to_read: 1,
  families: [],
  close_families: [],
  engines: [],
  engine_text: null,
  engine_codes: [],
  match_problem: "not_in_catalogue",
};

const fill = (specs = readBookSpecs([SUCCEED_SPEC])): BookCarFill =>
  bookCarFill({ book: succeedBook, result: null, specs, catalog: [probox] });

describe("the Succeed hybrid book fills every field its own 型式 page proves (BU-ENG-20)", () => {
  it("the specifications-page picker finds the real 型式 page first", () => {
    const picked = specificationPages([
      { pdf_page: 1, text: "Introduction Reading this manual SRS airbags" },
      { pdf_page: 339, text: SUCCEED_SPEC.text },
    ]);
    expect(picked.map((p) => p.pdf_page)).toEqual([339]);
    expect(readBookSpecs(picked)?.variants[0]?.chassis_code).toBe("NHP160V");
  });

  it("make, model, chassis, engine, hybrid, FF, November 2018, JP", () => {
    const got = fill();
    expect(got.form.makeSelection).toBe("Toyota");
    expect(got.form.model).toBe("Succeed");
    expect(got.form.vehicle_class).toBe("car");
    expect(got.form.chassis_code).toBe("NHP160V");
    expect(got.form.engine_code).toBe("1NZ-FXE");
    expect(got.form.engine_displacement_l).toBe("1.5");
    expect(got.form.fuel_category).toBe("Hybrid");
    expect(got.form.fuel_type).toBe("Hybrid(petrol)");
    expect(got.form.drivetrain).toBe("FF");
    expect(got.form.production_start_year).toBe("2018");
    expect(got.form.production_start_month).toBe("11");
    // The book's run is open ("– now"), so no end year/month is invented.
    expect(got.form.production_end_year).toBeUndefined();
    expect(got.form.production_end_month).toBeUndefined();
  });

  it("the market is JP with the book and page as evidence, not a guess", () => {
    const got = fill();
    expect(got.market?.market).toBe("JP");
    expect(got.market?.market_source).toBe("manual");
    expect(got.market?.market_evidence).toContain("Toyota Succeed 2020 owner's manual");
    expect(got.market?.market_evidence).toContain("p. 339");
    expect(got.market?.market_evidence).toContain("NHP160V");
    expect(got.view.marketLabel).toContain("Japan");
  });

  it("every pre-filled field says it came from the book, with the page", () => {
    const got = fill();
    expect(got.view.marks.chassis_code).toEqual({ kind: "book", page: 337 });
    expect(got.view.marks.engine_code).toEqual({ kind: "book", page: 337 });
    expect(got.view.marks.drivetrain).toEqual({ kind: "book", page: 337 });
    expect(got.view.marks.model).toEqual({ kind: "book", page: null });
    expect(got.view.pageLabel).toContain("339");
    expect(got.view.pageLabel).toContain("337");
  });

  it("the printed 型式 settles the existing NHP160V family, beside the Probox", () => {
    const got = fill();
    expect(got.family?.code).toBe("NHP160V");
    expect(got.family?.label).toBe("NHP160V — Toyota Probox");
  });

  it("Create's chassis code is the NHP160V family code, so the server links the new car to it", () => {
    const got = fill();
    // The same fields `toCreatePayload` writes: identity, the printed codes, and the market proof.
    const payload = { ...got.form, ...(got.market ?? {}) };
    expect(payload.chassis_code).toBe("NHP160V");
    expect(payload.engine_code).toBe("1NZ-FXE");
    expect(payload.market).toBe("JP");
    expect(payload.market_source).toBe("manual");
    expect(payload.market_evidence).toContain("p. 339");
  });
});

describe("a book with two variants offers choices; it never merges them into one car", () => {
  const specs = readBookSpecs([TWO_VARIANTS]);
  const got = bookCarFill({ book: succeedBook, result: null, specs, catalog: [probox] });

  it("the 型式 table gives two variants and two choices", () => {
    expect(specs?.variants.map((variant) => [variant.chassis_code, variant.engine_code])).toEqual([
      ["NHP160V", "1NZ-FXE"],
      ["NCP160V", "1NZ-FE"],
    ]);
    expect(got.choices.map((choice) => choice.fields.chassis_code)).toEqual(["NHP160V", "NCP160V"]);
    expect(got.view.choices.length).toBe(2);
  });

  it("the form itself is left empty for the ambiguous fields, not filled with one of the two", () => {
    expect(got.form.chassis_code).toBeUndefined();
    expect(got.form.engine_code).toBeUndefined();
    expect(got.form.drivetrain).toBeUndefined();
  });

  it("picking one fills only that row's fields", () => {
    const picked = bookCarFill({ book: succeedBook, result: null, specs, catalog: [probox] }, got.choices[1].id);
    expect(picked.form.chassis_code).toBe("NCP160V");
    expect(picked.form.engine_code).toBe("1NZ-FE");
    expect(picked.form.drivetrain).toBe("4WD");
  });
});

describe("a book with no specifications page keeps today's fill only", () => {
  it("make, model and the book's year; no chassis, engine, market or twin", () => {
    const got = bookCarFill({ book: succeedBook, result: null, specs: null, catalog: [probox] });
    expect(got.form.makeSelection).toBe("Toyota");
    expect(got.form.model).toBe("Succeed");
    expect(got.form.production_start_year).toBe("2018");
    expect(got.form.production_start_month).toBe("11");
    expect(got.form.chassis_code).toBeUndefined();
    expect(got.form.engine_code).toBeUndefined();
    expect(got.form.fuel_category).toBeUndefined();
    expect(got.market).toBeNull();
    expect(got.sister).toBeNull();
    expect(got.view.choices).toEqual([]);
  });
});

describe("the badge-twin copy is the owner's choice and never overwrites their edits", () => {
  const got = fill();
  const sister = got.sister!;

  it("is offered off by default, with the twin's name and only the fields the book does not print", () => {
    expect(sister.label).toBe("Toyota Probox NHP160V");
    expect(sister.fields).toContain("tire_size");
    expect(sister.fields).toContain("length_mm");
    expect(sister.fields).not.toContain("chassis_code");
    expect(sister.fields).not.toContain("engine_code");
    expect(got.view.sister).toEqual({ label: "Toyota Probox NHP160V", count: sister.fields.length });
  });

  it("copies only empty fields, and unticking clears the copy but keeps the owner's edit", () => {
    const form = { ...got.form } as unknown as FormState;
    const copied = copySisterFields(form, sister);
    expect(copied.tire_size).toBe("155/80R14");
    copied.tire_size = "175/65R14";
    const undone = undoSisterFields(copied, sister);
    expect(undone.tire_size).toBe("175/65R14");
    expect(undone.length_mm).toBe("");
  });
});
