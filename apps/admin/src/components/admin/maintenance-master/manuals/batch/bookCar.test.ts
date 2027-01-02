/**
 * BU-ENG-20 — a book's own 型式 page fills Dominion's Add vehicle form.
 *
 * The real page text below is PDF p. 339 (printed p. 337) of the owner's `succeed_hybrid_202003.pdf`, read with
 * pdf.js and the repo's CJK cmaps. The catalogue row is the live Probox NHP160V badge twin (read-only, 29 Nov 2026).
 */
import { describe, expect, it } from "vitest";
import type { VehicleCatalogRecord } from "../../../../../types/vehicleCatalog";
import {
  badgesIn,
  NO_BUILD_START_NOTE,
  bookCarFill,
  catalogueModel,
  chassisCodesIn,
  copySisterFields,
  readBookSpecs,
  undoSisterFields,
  type BookCarFill,
} from "./bookCar";
import type { FormState } from "../../../vehicle-catalog/VehicleCatalogEditDialog";
import type { RowBook } from "./rowStatus";
import { specificationPages } from "../identifyFile";
import {
  CROWN_2018_INDEX_PAGE,
  CROWN_2018_SPEC_PAGE,
  HIACE_2012_SPEC_PAGE,
  NOAH_PETROL_2026_SPEC_PAGES,
  PIXIS_VAN_2011_MEMO_PAGE,
  PIXIS_VAN_2011_SPEC_PAGE,
  PIXIS_VAN_2021_MEMO_PAGE,
  PIXIS_VAN_2021_SPEC_PAGE,
  PROBOX_2018_SPEC_PAGE,
  TOWN_ACE_2010_SPEC_PAGE,
  TOWN_ACE_2012_SPEC_PAGE,
  TOWN_ACE_2018_SPEC_PAGE,
  TOWN_ACE_2023_MEMO_PAGE,
  TOWN_ACE_2023_SPEC_PAGE,
} from "../bookFixtures";
import type { IdentifyResult } from "../manualsApi";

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

/**
 * BU-ENG-29 — the owner's 400-page Noah book (`NOAH_OM_JP_M28A81_1_2605.pdf`, PDF p.362 = printed p.360). The page
 * text is the real text layer (`bookFixtures.ts`). Its back cover (PDF p.400) is a picture that prints its edition as
 * `Printed in Japan 01-2605` — 01 = first edition, 2605 = May 2026 — which the reader answers as 2026-05.
 */
const noahBook: RowBook = {
  source: "read",
  make: "Toyota",
  model: "Noah",
  title: "Toyota Noah owner's manual",
  doc_type: "owners_manual",
  market: "JP",
  country: "Japan",
  year_from: null,
  year_to: null,
  month_from: null,
  month_to: null,
  uploaded_at: null,
  car_year: null,
  page_count: 400,
  pages: [362],
  pages_to_read: 2,
  families: [],
  close_families: [],
  engines: [],
  engine_text: null,
  engine_codes: ["M20A-FKS"],
  match_problem: "not_in_catalogue",
};

/** The read answer: no catalogue family matched, so the server sent no run — only the book's own edition line. */
const noahResult = (over: Partial<IdentifyResult> = {}): IdentifyResult => ({
  make: "Toyota",
  model: "Noah",
  title: "Toyota Noah owner's manual",
  doc_type: "owners_manual",
  market: "JP",
  country: "Japan",
  printed_date: null,
  page_offset: 2,
  page_count: 400,
  pages: [{ pdf_page: 362, printed_page: 360, reason: "specifications" }],
  model_codes: ["MZRA92W", "MZRA97W"],
  engine_codes: ["M20A-FKS"],
  engine: "2.0 petrol",
  engines: [],
  model_year: null,
  match_problem: "not_in_catalogue",
  families: [],
  close_families: [],
  year_from: null,
  year_to: null,
  month_from: null,
  month_to: null,
  first_edition_date: "2026-05-01",
  years_from_printed_date: false,
  fields: {},
  unsure: [],
  message: "This car is not in the catalogue. Add it to the catalogue first, then upload the document.",
  ...over,
});

describe("the real Noah 型式 table offers only the model codes it prints (BU-ENG-29)", () => {
  const specs = readBookSpecs(NOAH_PETROL_2026_SPEC_PAGES);

  it("reads MZRA92W and MZRA97W as model codes; M20A (the front of M20A-FKS) is never one", () => {
    expect(specs?.model_codes).toEqual(["MZRA92W", "MZRA97W"]);
    expect(specs?.engine_codes).toEqual(["M20A-FKS"]);
    // The engine code's front is not a code; a full model code's middle part still is.
    expect(chassisCodesIn("車両仕様 型式 エンジン 駆動方式 ノア MZRA92W M20A-FKS （2.0 L ガソリン） FF（前輪駆動） MZRA97W 4WD（4 輪駆動）")).toEqual([
      "MZRA92W",
      "MZRA97W",
    ]);
    expect(chassisCodesIn("M20A-FKS")).toEqual([]);
    expect(chassisCodesIn("DBA-M900A-GBME")).toEqual(["M900A"]);
  });

  it("the one paired row carries its engine, litres, fuel and FF, and MZRA97W its printed 4WD", () => {
    // BU-ENG-50: the table's ONE engine cell spans both codes, so MZRA97W is that engine's 4WD car too — the same
    // shape as the 2021 Raize's `A200A 1KR-VET FF / A210A 4WD`.
    expect(specs?.variants.map((variant) => [variant.chassis_code, variant.engine_code, variant.drivetrain])).toEqual([
      ["MZRA92W", "M20A-FKS", "FF"],
      ["MZRA97W", "M20A-FKS", "4WD"],
    ]);
    const got = bookCarFill({ book: noahBook, result: noahResult(), specs, catalog: [] });
    expect(got.view.choices.map((choice) => [choice.group, choice.label])).toEqual([
      ["Variant", "MZRA92W · M20A-FKS · 2 L · Gas · FF"],
      ["Variant", "MZRA97W · M20A-FKS · 2 L · Gas · 4WD"],
    ]);
    expect(got.choices.some((choice) => choice.fields.chassis_code === "M20A")).toBe(false);
  });

  it("the form's build start is the book's own first edition, May 2026, marked from the book", () => {
    const got = bookCarFill({ book: noahBook, result: noahResult(), specs, catalog: [] });
    expect(got.form.production_start_year).toBe("2026");
    expect(got.form.production_start_month).toBe("5");
    expect(got.view.marks.production_start_year).toEqual({ kind: "book", page: null });
    expect(got.view.marks.production_start_month).toEqual({ kind: "book", page: null });
    expect(got.view.note).toBe("");
  });

  it("a run the read answered beats the first edition; a book with neither says so plainly", () => {
    const runFirst = bookCarFill({
      book: { ...noahBook, year_from: 2022, month_from: 1 },
      result: noahResult(),
      specs,
      catalog: [],
    });
    expect([runFirst.form.production_start_year, runFirst.form.production_start_month]).toEqual(["2022", "1"]);

    const noDate = bookCarFill({
      book: { ...noahBook, year_from: null, month_from: null, car_year: null },
      result: noahResult({ first_edition_date: null }),
      specs,
      catalog: [],
    });
    expect(noDate.form.production_start_year).toBeUndefined();
    expect(noDate.view.note).toBe(NO_BUILD_START_NOTE);
  });
});

/**
 * BU-ENG-30 — the owner's Town Ace book (`TOWN-ACE_OM_JP_MBZ226_5_2311.pdf`, 356 pages). Its front memo page (PDF p.3)
 * was read as a specifications page and its illustration code KBGR050001 was offered as a model code; its 型式 table
 * (PDF p.326 = printed p.322) prints four codes, and each row's own body and drive. The catalogue holds "Townace"
 * (S402M), not "Town Ace".
 */
const townace = {
  id: "f1f0d4c2-0d5e-4c43-9c66-0a6f3e4c2b11",
  make: "Toyota",
  model: "Townace",
  chassis_code: "S402M",
  engine_code: "3SZ-VE",
  production_start_year: 2008,
} as unknown as VehicleCatalogRecord;

const townAceBook: RowBook = {
  source: "read",
  make: "Toyota",
  model: "Town Ace",
  title: "Toyota Town Ace 2023 owner's manual",
  doc_type: "owners_manual",
  market: "JP",
  country: "Japan",
  // The run the client's own first-edition read fills when no catalogue family matched: June 2020, open-ended.
  year_from: 2020,
  year_to: null,
  month_from: 6,
  month_to: null,
  uploaded_at: null,
  car_year: 2023,
  page_count: 356,
  pages: [326],
  pages_to_read: 2,
  families: [],
  close_families: [],
  engines: [],
  engine_text: null,
  engine_codes: ["2NR-VE"],
  match_problem: "not_in_catalogue",
};

const townAceResult = (over: Partial<IdentifyResult> = {}): IdentifyResult => ({
  make: "Toyota",
  model: "Town Ace",
  title: "Toyota Town Ace 2023 owner's manual",
  doc_type: "owners_manual",
  market: "JP",
  country: "Japan",
  printed_date: "2023-11-15",
  page_offset: 4,
  page_count: 356,
  pages: [{ pdf_page: 326, printed_page: 322, reason: "specifications" }],
  model_codes: ["S403M", "S413M", "S403U", "S413U"],
  engine_codes: ["2NR-VE"],
  engine: null,
  engines: [],
  model_year: null,
  match_problem: "not_in_catalogue",
  families: [],
  close_families: [],
  year_from: 2020,
  year_to: null,
  month_from: 6,
  month_to: null,
  first_edition_date: "2020-06",
  years_from_printed_date: false,
  fields: {},
  unsure: [],
  message: "This car is not in the catalogue. Add it to the catalogue first, then upload the document.",
  ...over,
});

describe("the Town Ace book prints four whole cars: a shared cell carries down (BU-ENG-30/31)", () => {
  const specs = readBookSpecs([TOWN_ACE_2023_MEMO_PAGE, TOWN_ACE_2023_SPEC_PAGE]);
  const got = bookCarFill({ book: townAceBook, result: townAceResult(), specs, catalog: [townace] });

  it("the memo page and its picture code KBGR050001 are never model codes", () => {
    expect(chassisCodesIn(TOWN_ACE_2023_MEMO_PAGE.text)).toEqual([]);
    expect(specs?.model_codes).toEqual(["S403M", "S413M", "S403U", "S413U"]);
    expect(got.choices.map((choice) => choice.fields.chassis_code)).toEqual(["S403M", "S413M", "S403U", "S413U"]);
    expect(got.choices.some((choice) => String(choice.label).includes("KBGR"))).toBe(false);
    expect(got.view.choices.some((choice) => choice.label.includes("KBGR"))).toBe(false);
  });

  it("the one 2NR-VE cell and each body cell carry down; the drive is always the row's own", () => {
    const byCode = new Map(got.choices.map((choice) => [choice.fields.chassis_code, choice.fields]));
    // The engine cell is printed once for all four rows and the body cell once per group: both carry down. The drive
    // never does (S413M's 4WD does not reach S403M or S403U).
    expect(byCode.get("S403M")).toMatchObject({ drivetrain: "FR", body_type: "Van", engine_code: "2NR-VE" });
    expect(byCode.get("S413M")).toMatchObject({ drivetrain: "4WD", body_type: "Van", engine_code: "2NR-VE" });
    expect(byCode.get("S403U")).toMatchObject({ drivetrain: "FR", body_type: "Truck", engine_code: "2NR-VE" });
    expect(byCode.get("S413U")).toMatchObject({ drivetrain: "4WD", body_type: "Truck", engine_code: "2NR-VE" });
    // Never the neighbour's drive: S403U is a 2WD truck, S403M the 2WD van.
    expect(byCode.get("S403U")?.drivetrain).not.toBe("4WD");
    expect(byCode.get("S403M")?.drivetrain).not.toBe("4WD");
    expect(got.view.choices.map((choice) => choice.label)).toEqual([
      "S403M · 2NR-VE · 1496 cc · Gas · Van · FR",
      "S413M · 2NR-VE · 1496 cc · Gas · Van · 4WD",
      "S403U · 2NR-VE · 1496 cc · Gas · Truck · FR",
      "S413U · 2NR-VE · 1496 cc · Gas · Truck · 4WD",
    ]);
  });

  it("the form's model is the catalogue's own spelling, so one car never becomes two tiles", () => {
    expect(got.form.model).toBe("Townace");
    expect(got.form.production_start_year).toBe("2020");
    expect(got.form.production_start_month).toBe("6");
    expect(got.view.marks.production_start_year).toEqual({ kind: "book", page: null });
  });

  it("the form leaves the variant fields to the owner's choice (four whole cars)", () => {
    expect(got.choices.length).toBe(4);
    expect(got.form.chassis_code).toBeUndefined();
    expect(got.form.engine_code).toBeUndefined();
    expect(got.form.drivetrain).toBeUndefined();
  });
});

describe("townacevan_201805.pdf's table reads the same way (BU-ENG-30/31)", () => {
  const specs = readBookSpecs([TOWN_ACE_2018_SPEC_PAGE]);
  const got = bookCarFill({ book: townAceBook, result: townAceResult(), specs, catalog: [townace] });

  it("prints S402M / S412M / S402U / S412U, each carrying the 3SZ-VE cell and its own body and drive", () => {
    expect(specs?.model_codes).toEqual(["S402M", "S412M", "S402U", "S412U"]);
    expect(specs?.variants.map((variant) => [variant.chassis_code, variant.engine_code])).toEqual([
      ["S402M", "3SZ-VE"],
      ["S412M", "3SZ-VE"],
      ["S402U", "3SZ-VE"],
      ["S412U", "3SZ-VE"],
    ]);
    expect(specs?.variants.map((variant) => [variant.body_type, variant.drivetrain])).toEqual([
      ["Van", "FR"],
      ["Van", "4WD"],
      ["Truck", "FR"],
      ["Truck", "4WD"],
    ]);
    expect(got.view.choices.map((choice) => choice.label)).toEqual([
      "S402M · 3SZ-VE · Van · FR",
      "S412M · 3SZ-VE · Van · 4WD",
      "S402U · 3SZ-VE · Truck · FR",
      "S412U · 3SZ-VE · Truck · 4WD",
    ]);
  });
});

/**
 * BU-ENG-31's other half: the carry needs a cell the table really prints once for several rows. These three books'
 * tables have no 車両形式 (body) column, so each code keeps the engine its own row prints and a code that prints none
 * keeps none — the Probox's NCP165V and the Noah's MZRA97W are never handed a neighbour's engine.
 */
describe("a table with no body column carries no engine onto a row that prints none (BU-ENG-31)", () => {
  it("the Probox keeps 1NR-FE on NSP160V and 1NZ-FE on NCP160V; NCP165V gets no engine", () => {
    const specs = readBookSpecs([PROBOX_2018_SPEC_PAGE]);
    expect(specs?.model_codes).toEqual(["NSP160V", "NCP160V", "NCP165V"]);
    expect(specs?.variants.map((variant) => [variant.chassis_code, variant.engine_code])).toEqual([
      ["NSP160V", "1NR-FE"],
      ["NCP160V", "1NZ-FE"],
    ]);
    expect(specs?.variants.some((variant) => variant.chassis_code === "NCP165V")).toBe(false);
    const got = bookCarFill({ book: succeedBook, result: null, specs, catalog: [] });
    expect(got.choices.map((choice) => [choice.group, choice.label])).toEqual([
      ["Variant", "NSP160V · 1NR-FE · 1.3 L · Gas · FF"],
      ["Variant", "NCP160V · 1NZ-FE · 1.5 L · Gas"],
    ]);
  });

  it("the HiAce keeps 1TR-FE / 2TR-FE / 1KD-FTV on their own rows; the shared codes get none", () => {
    const specs = readBookSpecs([HIACE_2012_SPEC_PAGE]);
    expect(specs?.model_codes).toHaveLength(12);
    expect(specs?.variants.map((variant) => [variant.chassis_code, variant.engine_code])).toEqual([
      ["TRH200V", "1TR-FE"],
      ["TRH211K", "2TR-FE"],
      ["KDH201V", "1KD-FTV"],
    ]);
    expect(
      specs?.variants.map((variant) => [
        variant.engine_displacement_l,
        variant.fuel_category,
        variant.drivetrain,
      ]),
    ).toEqual([
      [2, "Gas", "FR"],
      [2.7, "Gas", null],
      [3, "Diesel", "FR"],
    ]);
    for (const shared of ["TRH200K", "TRH221K", "TRH216K", "TRH226K", "KDH201K", "KDH206K"]) {
      expect(specs?.variants.some((variant) => variant.chassis_code === shared)).toBe(false);
    }
  });
});

/** The live catalogue's two S402M cars, family b707cc77: one van sold under two badges (BU-ENG-32). */
const liteaceS402 = {
  id: "d38d4646-61a0-433e-b2ed-eff1dc39dfb6",
  make: "Toyota",
  model: "Liteace",
  chassis_code: "S402M",
  engine_code: "3SZ-VE",
  production_start_year: 2008,
  production_start_month: null,
  production_end_year: null,
  production_end_month: null,
} as unknown as VehicleCatalogRecord;
const townaceS402 = { ...liteaceS402, id: "a47706c4-b209-40f1-96d9-355c3b9841d9", model: "Townace" } as VehicleCatalogRecord;

/** The owner's 2010 book, whose own name and back page print both badges. */
const twoBadgeBook: RowBook = {
  source: "read",
  make: "Toyota",
  model: "Lite Ace / Town Ace",
  title: "Toyota Lite Ace / Town Ace 2010 owner's manual",
  doc_type: "owners_manual",
  market: "JP",
  country: "Japan",
  year_from: 2010,
  year_to: null,
  month_from: 6,
  month_to: null,
  uploaded_at: null,
  car_year: 2010,
  page_count: 244,
  pages: [222],
  pages_to_read: 1,
  families: [
    {
      platform_id: "b707cc77-2a20-4b60-b973-1a14f1a49c06",
      name: "Toyota Liteace / Townace",
      label: "Liteace / Townace · S402M",
      make: "Toyota",
      model: "Liteace",
      years: [{ from: 2008, to: null }],
    },
  ],
  close_families: [],
  engines: [],
  engine_text: null,
  engine_codes: [],
  match_problem: null,
};

describe("a book printed for two badges (BU-ENG-32)", () => {
  it("reads every separator Toyota prints, so both badge names are known", () => {
    expect(badgesIn("Lite Ace / Town Ace")).toEqual(["Lite Ace", "Town Ace"]);
    // The back page's own words (PDF p.244 of townacevan_201006.pdf).
    expect(badgesIn("ライ トエース／タウンエース")).toEqual(["ライ トエース", "タウンエース"]);
    expect(badgesIn("Town Ace")).toEqual(["Town Ace"]);
    expect(badgesIn("")).toEqual([]);
  });

  it("the form uses the catalogue's own first badge, never one car named for both badges", () => {
    const fill = bookCarFill({
      book: twoBadgeBook,
      result: null,
      specs: readBookSpecs([TOWN_ACE_2010_SPEC_PAGE]),
      catalog: [liteaceS402, townaceS402],
    });
    expect(fill.form.model).toBe("Liteace");
    // The table prints four model codes, so none of them goes into the form before the owner picks its row.
    expect(String(fill.form.chassis_code ?? "")).toBe("");
    expect(fill.view.choices.map((choice) => choice.label)).toEqual(
      expect.arrayContaining([expect.stringContaining("S402M")]),
    );
  });

  it("the 2012 book's own table reads the same cars and engine", () => {
    const specs = readBookSpecs([TOWN_ACE_2012_SPEC_PAGE]);
    expect(specs?.model_codes).toEqual(expect.arrayContaining(["S402M", "S412M", "S402U", "S412U"]));
    expect(specs?.engine_codes).toEqual(expect.arrayContaining(["3SZ-VE"]));
  });
});

/**
 * BU-ENG-35 — the owner's 2011 Pixis Van book (`pixisvan_201112.pdf`, 268 pages). The book prints no 型式 table, so
 * there is no model code to put on its car; PDF p.254 prints the engine only as `KF型（ターボ車以外）` and
 * `KF型（ターボ車）`, 658 cc. The form is filled with what the book does print — the engine family, the displacement,
 * the turbo and non-turbo cars — and never with a code from the Daihatsu Hijet or any other car.
 */
const pixisBook: RowBook = {
  source: "read",
  make: "Toyota",
  model: "Pixis Van",
  title: "Toyota Pixis Van 2011 owner's manual",
  doc_type: "owners_manual",
  market: "JP",
  country: "Japan",
  year_from: 2011,
  year_to: null,
  month_from: 12,
  month_to: null,
  uploaded_at: null,
  car_year: 2011,
  page_count: 268,
  pages: [254],
  pages_to_read: 1,
  families: [],
  close_families: [],
  engines: [],
  engine_text: null,
  engine_codes: [],
  match_problem: "not_in_catalogue",
};

describe("the Pixis Van book prints no 型式 table: its engine rows fill the form (BU-ENG-35/36)", () => {
  // BU-ENG-36: the real service-data page (p.254) has no 総排気量 line; the book prints `658` on its owner's memo
  // (p.3). Both pages are read, and the memo page is never treated as a specifications page.
  const specs = readBookSpecs([PIXIS_VAN_2011_SPEC_PAGE, PIXIS_VAN_2011_MEMO_PAGE]);
  const fill = bookCarFill({ book: pixisBook, result: null, specs, catalog: [] });

  it("the book's specifications page is read; the blank owner's memo page never is", () => {
    expect(specificationPages([PIXIS_VAN_2011_MEMO_PAGE])).toEqual([]);
    expect(readBookSpecs([PIXIS_VAN_2011_MEMO_PAGE])).toBeNull();
    expect(specs?.page.pdf_page).toBe(254);
  });

  it("gives two cars — turbo and non-turbo — with engine KF, 658 cc and no model code", () => {
    expect(specs?.model_codes).toEqual([]);
    expect(
      specs?.variants.map((variant) => [variant.chassis_code, variant.engine_code, variant.engine_displacement_cc, variant.turbo]),
    ).toEqual([
      ["", "KF", 658, false],
      ["", "KF", 658, true],
    ]);
    // The service-data page prints `（無鉛ガソリン使用）`, so the book's fuel word is carried too (BU-ENG-36).
    expect(fill.choices.map((choice) => choice.label)).toEqual([
      "KF · 658 cc · non-turbo · Gas",
      "KF · 658 cc · turbo · Gas",
    ]);
    expect(fill.choices.map((choice) => choice.fields.engine_type)).toEqual(["", "Turbo"]);
    expect(fill.view.choices.map((choice) => choice.id)).toEqual(fill.choices.map((choice) => choice.id));
  });

  it("fills the form with what the book prints, each field marked from the book", () => {
    expect(fill.form.makeSelection).toBe("Toyota");
    expect(fill.form.model).toBe("Pixis Van");
    expect(fill.form.engine_code).toBe("KF");
    expect(fill.form.engine_displacement_cc).toBe("658");
    expect(fill.form.engine_displacement_l).toBe("0.658");
    expect(fill.form.production_start_year).toBe("2011");
    expect(fill.form.production_start_month).toBe("12");
    // No model code is printed anywhere in the book, so none is invented.
    expect(fill.form.chassis_code).toBeUndefined();
    expect(fill.form.full_model_code).toBeUndefined();
    expect(fill.view.marks.engine_code).toEqual({ kind: "book", page: 254 });
    expect(fill.view.marks.engine_displacement_cc).toEqual({ kind: "book", page: 254 });
    expect(fill.view.marks.model).toEqual({ kind: "book", page: null });
    // The book prints the engine family only: the full engine code stays unverified, and the form says so.
    expect(fill.view.note).toContain("KF only");
    expect(fill.view.note).not.toContain("build start");
  });

  it("says plainly that the model code is not printed, instead of stopping Create", () => {
    expect(fill.view.marks.chassis_code).toEqual({ kind: "not_printed" });
    expect(fill.view.marks.full_model_code).toEqual({ kind: "not_printed" });
    // The book's first printed car (the non-turbo one) is the one in the form.
    expect(fill.view.chosen).toEqual([specs?.variants[0].id]);
  });

  it("never copies the model code from the Daihatsu Hijet or any other car", () => {
    // The live badge twin's rows: a Hijet with S331V / KF-VE. It is not this book's car and must not fill its identity.
    const hijet = {
      id: "hijet-s331v",
      make: "Daihatsu",
      model: "Hijet",
      chassis_code: "S331V",
      full_model_code: "EBD-S331V-GBDF",
      engine_code: "KF-VE",
      engine_displacement_cc: 658,
    } as unknown as VehicleCatalogRecord;
    const withTwin = bookCarFill({ book: pixisBook, result: null, specs, catalog: [hijet] });
    expect(withTwin.sister).toBeNull();
    expect(withTwin.form.chassis_code).toBeUndefined();
    expect(withTwin.form.full_model_code).toBeUndefined();
    expect(withTwin.form.engine_code).toBe("KF");
  });

  it("picking the turbo car fills only the book's turbo word", () => {
    const turbo = bookCarFill({ book: pixisBook, result: null, specs, catalog: [] }, fill.choices[1].id);
    expect(turbo.form.engine_type).toBe("Turbo");
    expect(turbo.form.engine_code).toBe("KF");
    expect(turbo.form.engine_displacement_cc).toBe("658");
    expect(turbo.form.chassis_code).toBeUndefined();
  });
});

describe("the 2021-12 Pixis Van book prints four cars, one per (型式, engine) row (BU-ENG-37)", () => {
  /**
   * BU-ENG-37 — the manual is law: every car the book's table prints is its own car. PDF p.407 (printed p.403) prints
   * `型式 エンジン 駆動方式 S700M KF-VE（ガソリン） 2WD 車（後輪駆動） KF-VET（ガソリン） S710M KF-VE（ガソリン） 4WD
   * 車（4 輪駆動） KF-VET（ガソリン）` — S700M and S710M, each with a KF-VE car and a KF-VET one. The memo page (PDF
   * p.3) prints `総排気量 658cc`. BU-ENG-36 condensed the four into two cars with the engine family `KF`, which a
   * `KF-VET` or a `ターボ車` figure can never tick (engine codes match whole).
   */
  const book: RowBook = { ...pixisBook, title: "Toyota Pixis Van 2021 owner's manual", year_from: 2021, month_from: 12, car_year: 2021 };
  const specs = readBookSpecs([PIXIS_VAN_2021_SPEC_PAGE, PIXIS_VAN_2021_MEMO_PAGE]);
  const fill = bookCarFill({ book, result: null, specs, catalog: [] });

  it("reads the table as four rows: S700M/S710M × KF-VE/KF-VET, turbo on the VET rows, FR / 4WD, 658 cc", () => {
    expect(specs?.model_codes).toEqual(["S700M", "S710M"]);
    expect(specs?.engine_codes).toEqual(["KF-VE", "KF-VET"]);
    expect(specs?.displacement_cc).toBe(658);
    expect(
      specs?.variants.map((variant) => [
        variant.chassis_code,
        variant.engine_code,
        variant.engine_displacement_cc,
        variant.engine_displacement_l,
        variant.drivetrain,
        variant.turbo,
        variant.fuel_category,
      ]),
    ).toEqual([
      ["S700M", "KF-VE", 658, 0.658, "FR", false, "Gas"],
      ["S700M", "KF-VET", 658, 0.658, "FR", true, "Gas"],
      ["S710M", "KF-VE", 658, 0.658, "4WD", false, "Gas"],
      ["S710M", "KF-VET", 658, 0.658, "4WD", true, "Gas"],
    ]);
  });

  it("offers the four printed cars as four choices, each with its own page", () => {
    expect(fill.choices.map((choice) => choice.label)).toEqual([
      "S700M · KF-VE · 658 cc · non-turbo · Gas · FR",
      "S700M · KF-VET · 658 cc · turbo · Gas · FR",
      "S710M · KF-VE · 658 cc · non-turbo · Gas · 4WD",
      "S710M · KF-VET · 658 cc · turbo · Gas · 4WD",
    ]);
    // The turbo car is the one the book's `KF-VET` names; the other one claims no turbo at all.
    expect(fill.choices.map((choice) => choice.fields.engine_type)).toEqual(["", "Turbo", "", "Turbo"]);
    // No car is condensed into `KF`, and the form is not filled with one of the four before the owner picks (BU-ENG-20).
    expect(fill.choices.some((choice) => choice.fields.engine_code === "KF")).toBe(false);
    expect(fill.form.chassis_code).toBeUndefined();
    expect(fill.form.engine_code).toBeUndefined();
    expect(fill.view.chosen).toEqual([]);
  });

  it("picking one car fills exactly that row, with the book's market proof naming its own code", () => {
    const third = bookCarFill({ book, result: null, specs, catalog: [] }, fill.choices[2].id);
    expect(third.form).toMatchObject({
      chassis_code: "S710M",
      engine_code: "KF-VE",
      drivetrain: "4WD",
      engine_displacement_cc: "658",
      engine_displacement_l: "0.658",
      fuel_category: "Gas",
      production_start_year: "2021",
      production_start_month: "12",
    });
    expect(third.market?.market_evidence).toContain("型式 S710M, KF-VE");
    const turbo = bookCarFill({ book, result: null, specs, catalog: [] }, fill.choices[3].id);
    expect(turbo.form).toMatchObject({ chassis_code: "S710M", engine_code: "KF-VET", engine_type: "Turbo", drivetrain: "4WD" });
    expect(turbo.market?.market_evidence).toContain("型式 S710M, KF-VET");
  });
});

describe("a book that prints 型式 and engine fills exactly as before (BU-ENG-35 doesn't touch it)", () => {
  it("the Noah's table still gives its two choices and no 'not printed' state", () => {
    const got = bookCarFill({
      book: noahBook,
      result: noahResult(),
      specs: readBookSpecs(NOAH_PETROL_2026_SPEC_PAGES),
      catalog: [],
    });
    // BU-ENG-50: both rows are whole cars now (the one engine cell spans them), so they are variants, not bare codes.
    expect(got.view.choices.map((choice) => [choice.group, choice.label])).toEqual([
      ["Variant", "MZRA92W · M20A-FKS · 2 L · Gas · FF"],
      ["Variant", "MZRA97W · M20A-FKS · 2 L · Gas · 4WD"],
    ]);
    expect(Object.values(got.view.marks).some((mark) => mark?.kind === "not_printed")).toBe(false);
    expect(got.form.chassis_code).toBeUndefined();
    expect(got.view.note).toBe("");
  });
});

describe("a voltage label is never a 型式 code (BU-ENG-42)", () => {
  /**
   * The Crown 2018 book (`crown_201806.pdf`, live book 384a5de9) is the case that found it. The owner's own pages:
   *  - PDF p.603: the 車両仕様 table, `名称 型式 エンジン 駆動方式 / クラウン ARS220 8AR-FTS（2.0L ガソリン） FR（後輪駆動）`.
   *  - PDF p.636: the 五十音順さくいん index, which prints `車両型式 601`, `車両仕様（スペック） 596` and `エンジン…`, so the
   *    reader's page picker takes it for a specifications page; its own entry reads `AC100V .................................473`.
   *  - PDF p.476: what that entry is — `AC100V で最大消費電力 100W 以下の電気製品を使うときの電源としてお使いください`,
   *    the 100 V accessory power outlet (アクセサリーコンセント), not a car.
   *
   * The batch saves exactly these pages' read: `model_codes` is `readBookSpecs(specPages)` (AddManualsDialog). Three
   * live Crown books (2018-06, 2018-11, 2020-04) carry `["ARS220","AC100V"]` because of it.
   */
  const pages = [CROWN_2018_SPEC_PAGE, CROWN_2018_INDEX_PAGE];

  it("the Crown index's AC100V entry is not saved, and the outlet page prints no code at all", () => {
    const specs = readBookSpecs(pages);
    expect(specs?.model_codes).toEqual(["ARS220"]);
    expect(specs?.model_codes).not.toContain("AC100V");
    // The same read still gives the car the book prints: its engine, its drive and its build start (PDF p.603).
    expect(specs?.variants[0]).toMatchObject({ chassis_code: "ARS220", engine_code: "8AR-FTS", drivetrain: "FR" });
    // The outlet's own sentence, as printed on p.476: a 100 W product's power source, never a car's code.
    expect(chassisCodesIn("AC100V で最大消費電力 100W 以下の電気製品を使うときの電源としてお使いください")).toEqual([]);
  });

  it("a code that merely ends in V (NHP160V) is still a code, and the noise list is unchanged", () => {
    expect(chassisCodesIn("型式 NHP160V 1NZ-FXE（1.5L ガソリン） 1LM FF（前輪駆動）")).toEqual(["NHP160V"]);
    expect(chassisCodesIn("AC100V DC12V 100V 12V ARS220")).toEqual(["ARS220"]);
  });
});

/**
 * R8-05a (docs/manuals-self-running-audit.md §4 "R8-05 planned"): a car added from a book that prints exactly one
 * 排気量 takes that size and the book's own petrol / hybrid answer. The owner's Honda Fit books print no 型式 table, so
 * `readBookSpecs` has no row for the Add vehicle form — the car added at 20:25 (`5a7b0680…`) was saved with make and
 * model only, and the car's own next book could not be placed on it. Facts: 排気量 1,496 cm³ and the books' unleaded
 * petrol / ハイブリッドシステム words, no PDF in the repo.
 */
describe("a car added from a book takes its one 排気量 and its fuel (R8-05a)", () => {
  const hondaBook: RowBook = {
    ...succeedBook,
    make: "Honda",
    model: "Fit",
    title: "Honda Fit owner's manual",
    year_from: null,
    month_from: null,
    car_year: null,
    page_count: 463,
    pages: [445],
    match_problem: "not_in_catalogue",
  };
  const hondaResult = (over: Partial<IdentifyResult> = {}): IdentifyResult => ({
    make: "Honda",
    model: "Fit",
    title: "Honda Fit owner's manual",
    doc_type: "owners_manual",
    market: "JP",
    country: "Japan",
    printed_date: null,
    page_offset: 0,
    page_count: 463,
    pages: [{ pdf_page: 445, printed_page: 443, reason: "specifications" }],
    model_codes: [],
    engine_codes: [],
    engine: null,
    engines: [],
    model_year: null,
    match_problem: "not_in_catalogue",
    families: [],
    close_families: [],
    year_from: null,
    year_to: null,
    first_edition_date: null,
    years_from_printed_date: false,
    fields: {},
    unsure: [],
    message: "This car is not in the catalogue yet.",
    ...over,
  });
  // The book has no 型式 / 車両仕様 page to read: nothing fills the form from the table.
  const fill = (over: Partial<IdentifyResult>) =>
    bookCarFill({ book: hondaBook, result: hondaResult(over), specs: null, catalog: [] });

  it("排気量 1,496 and the book's petrol words fill the engine size and the fuel", () => {
    const got = fill({ engine_cc: [1496], powertrain_clue: "ice" });
    expect(got.form.engine_displacement_cc).toBe("1496");
    expect(got.form.engine_displacement_l).toBe("1.496");
    expect(got.form.fuel_type).toBe("Petrol");
    expect(got.form.fuel_category).toBe("Gas");
    // The form says where they came from (the book, not a guess by the screen).
    expect(got.view.marks.engine_displacement_cc?.kind).toBe("book");
    expect(got.view.marks.fuel_type?.kind).toBe("book");
  });

  it("a hybrid book fills Hybrid(petrol), and a book that prints no size fills nothing", () => {
    const hybrid = fill({ engine_cc: [1496], powertrain_clue: "hev" });
    expect(hybrid.form.fuel_type).toBe("Hybrid(petrol)");
    expect(hybrid.form.fuel_category).toBe("Hybrid");
    expect(hybrid.form.engine_displacement_cc).toBe("1496");

    const noSize = fill({ engine_cc: [], powertrain_clue: "ice" });
    expect(noSize.form.engine_displacement_cc).toBeUndefined();
    expect(noSize.form.engine_displacement_l).toBeUndefined();
    expect(noSize.form.fuel_type).toBeUndefined();
  });

  it("two 排気量 figures fill nothing: there is no single engine to give the car", () => {
    // The 3-GK book prints 1,317 (13G) and 1,496 (15X / RS). Such a book is placed on GK3 + GK5, never turned into one
    // car; if the owner still opens the form from it, the size stays empty rather than picking one of the two.
    const both = fill({ engine_cc: [1317, 1496], powertrain_clue: "ice" });
    expect(both.form.engine_displacement_cc).toBeUndefined();
    expect(both.form.engine_displacement_l).toBeUndefined();
  });
});

describe("a car added from a book keeps the catalogue's own model name (1 Jan 2027)", () => {
  const catalog = [["Lexus", "RX"], ["Lexus", "IS"], ["Lexus", "IS F"], ["Nissan", "Note"], ["Nissan", "NV200"]].map(([make, model], i) => ({ id: String(i), make, model })) as unknown as VehicleCatalogRecord[];
  it("the engine in a Lexus name and the e-POWER in a Nissan one are no new model", () => {
    for (const [make, book, want] of [
      ["Lexus", "RX450h", "RX"], ["Lexus", "RX 450hL", "RX"], ["Lexus", "RX450h+", "RX"], ["Lexus", "IS300h", "IS"], ["Lexus", "IS F", "IS F"],
      ["Nissan", "Note e-POWER", "Note"], ["Nissan", "NV350", "NV350"], ["Nissan", "Note Aura", "Note Aura"],
    ]) expect(catalogueModel(make, book, catalog), book).toBe(want);
  });
});
