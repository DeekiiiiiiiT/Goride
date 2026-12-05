/**
 * BU-ENG-48 — the Raize books are one book for petrol and hybrid cars, and the book proves which car is which.
 *
 * The page text is the real text of the owner's own books (pdf.js + apps/admin/public/pdfjs-cmaps), and `readBookSpecs`
 * is fed exactly the pages the bulk upload feeds it: the fixtures are what `bookSpecPages` picks, nothing else.
 *
 * The five newer books (`2205`, `2311`, `2411`, `2509`, `2610`) print the same 型式 table — `A201A WA-VE / A202A
 * WA-VEX / A210A 1KR-VET`, all three called `ガソリン` — and split their figures by `ガソリン車` / `ハイブリッド車`. Only
 * their petrol-car parts name a car's engines (`WA-VE エンジン 4.2`, `1KR-VET エンジン 4.7`), so WA-VEX is the one engine
 * left out: A202A is the hybrid. The 2021 book prints no `ハイブリッド車` at all and stays petrol.
 */
import { describe, expect, it } from "vitest";
import type { VehicleCatalogRecord } from "../../../../../types/vehicleCatalog";
import type { IdentifyResult } from "../manualsApi";
import {
  CROWN_2012_GRS_SPEC_PAGE,
  CROWN_FCEV_PAGES,
  CROWN_PHEV_PAGES,
  HIACE_2012_SPEC_PAGE,
  PIXIS_VAN_2011_SPEC_PAGE,
  PIXIS_VAN_2021_MEMO_PAGE,
  PIXIS_VAN_2021_SPEC_PAGE,
  PROBOX_2018_SPEC_PAGE,
  RAIZE_2021_SPEC_PAGES,
  RAIZE_2022_SPEC_PAGES,
  RAIZE_POWERTRAIN_PAGES,
  TOWN_ACE_2010_SPEC_PAGE,
  TOWN_ACE_2012_SPEC_PAGE,
  TOWN_ACE_2018_SPEC_PAGE,
  TOWN_ACE_2023_SPEC_PAGE,
} from "../bookFixtures";
import { bookPowertrainOf, bookSpecPages, contentsNameBothFuels, firstChapterPageOf, petrolCarParts, petrolCarSplitPages, specificationPages } from "../identifyFile";
import { notInCatalogueReason, quickAddPlan } from "./quickAddCar";
import { bookCarFill, readBookSpecs, specsWithCataloguePowertrain } from "./bookCar";
import { applyIdentify, engineAsks, newRow, rowBuiltRun, rowEngineParts, type RowBook } from "./rowStatus";

/** The live catalogue's own Raize car (read-only, 1 Dec 2026): one petrol A200A. A201A / A202A / A210A are missing. */
const RAIZE_A200A = {
  id: "bbbbbbbb-0000-4000-8000-000000000048",
  make: "Toyota",
  model: "Raize",
  chassis_code: "A200A",
  engine_code: "1KR-VET",
  engine_type: "Turbo",
  fuel_category: "Gas",
  fuel_type: "Petrol",
  drivetrain: "2WD",
  transmission: "CVT",
  body_type: "SUV",
  generation: "1st Gen",
  production_start_year: 2021,
  production_start_month: 11,
  production_end_year: null,
  production_end_month: null,
  engine_displacement_l: 1,
  engine_displacement_cc: 996,
  powertrain: "ice",
} as unknown as VehicleCatalogRecord;

/** The only car in the catalogue with a WA-VEX engine: Daihatsu Rocky A202S, a hybrid (BU-ENG-48's last resort). */
const ROCKY_A202S = {
  ...RAIZE_A200A,
  id: "bbbbbbbb-0000-4000-8000-000000000049",
  make: "Daihatsu",
  model: "Rocky",
  chassis_code: "A202S",
  engine_code: "WA-VEX",
  engine_type: "Hybrid",
  fuel_category: "Hybrid",
  fuel_type: "Hybrid(petrol)",
  powertrain: "hev",
} as unknown as VehicleCatalogRecord;

const raizeBook = (over: Partial<RowBook> = {}): RowBook => ({
  source: "read",
  make: "Toyota",
  model: "Raize",
  title: "Toyota Raize 2022 owner's manual",
  doc_type: "owners_manual",
  market: "JP",
  country: "Japan",
  year_from: 2021,
  year_to: null,
  month_from: 11,
  month_to: null,
  uploaded_at: null,
  car_year: 2022,
  page_count: 652,
  pages: [3, 593, 609, 611, 612],
  pages_to_read: 5,
  families: [],
  close_families: [],
  engines: [],
  engine_text: null,
  engine_codes: [],
  match_problem: "not_in_catalogue",
  ...over,
});

const variant = (specs: ReturnType<typeof readBookSpecs>, code: string) =>
  (specs?.variants ?? []).find((one) => one.chassis_code === code) ?? null;

describe("BU-ENG-48 — the Raize book proves which of its three cars is the hybrid", () => {
  it("its 型式 table page and the radiator page are both specifications pages the batch now reads", () => {
    // The 型式 table alone says nothing about the powertrain: ガソリン車 / ハイブリッド車 and the engine rows are on it.
    expect(specificationPages(RAIZE_2022_SPEC_PAGES).map((page) => page.pdf_page)).toEqual([612, 611]);
    expect(petrolCarSplitPages(RAIZE_2022_SPEC_PAGES).map((page) => page.pdf_page)).toEqual([593, 609]);
    expect(bookSpecPages(RAIZE_2022_SPEC_PAGES).map((page) => page.pdf_page)).toEqual([612, 611, 593, 609, 3]);
  });

  it("reads the petrol cars' engines out of its own ガソリン車 parts, and proves both kinds of car", () => {
    const parts = petrolCarParts(RAIZE_2022_SPEC_PAGES);
    expect(parts.provesBoth).toBe(true);
    expect([...parts.engines].sort()).toEqual(["1KR-VET", "WA-VE"]);
    // The engine-oil line `WA-VE、WA-VEX エンジン搭載車` must never make the hybrid's engine (WA-VEX) petrol.
    expect(parts.engines).not.toContain("WA-VEX");
  });

  it("A202A comes out hev, and A201A / A210A come out ice", () => {
    const specs = readBookSpecs(RAIZE_2022_SPEC_PAGES);
    expect(specs).not.toBeNull();
    expect(specs?.proves_both_fuels).toBe(true);
    // A petrol-and-hybrid book proves no single powertrain for the book itself (BU-ENG-41 kept).
    expect(specs?.powertrain).toBeNull();

    expect(variant(specs, "A201A")).toMatchObject({ engine_code: "WA-VE", powertrain: "ice", fuel_type: "Petrol", fuel_category: "Gas", drivetrain: "FF" });
    expect(variant(specs, "A210A")).toMatchObject({ engine_code: "1KR-VET", powertrain: "ice", fuel_type: "Petrol", drivetrain: "4WD" });
    expect(variant(specs, "A202A")).toMatchObject({
      engine_code: "WA-VEX",
      powertrain: "hev",
      fuel_type: "Hybrid(petrol)",
      fuel_category: "Hybrid",
      engine_type: "Hybrid",
      drivetrain: "FF",
    });

    // The sizes are the book's own memo: `996cc（1KR 型エンジン）` / `1196cc（WA 型エンジン）`.
    expect(variant(specs, "A201A")?.engine_displacement_l).toBeCloseTo(1.196, 3);
    expect(variant(specs, "A210A")?.engine_displacement_l).toBeCloseTo(0.996, 3);
    expect(specs?.engine_sizes).toEqual({ "1KR": 996, WA: 1196 });
  });

  it("the 2021 book proves no hybrid: A200A stays a petrol car", () => {
    const specs = readBookSpecs(RAIZE_2021_SPEC_PAGES);
    expect(specs).not.toBeNull();
    expect(specs?.proves_both_fuels).toBe(false);
    expect(specs?.petrol_engines).toEqual([]);
    expect(specs?.powertrain).toBeNull();
    expect(variant(specs, "A200A")).toMatchObject({ engine_code: "1KR-VET", fuel_type: "Petrol", fuel_category: "Gas", drivetrain: "FF" });
    expect((specs?.variants ?? []).some((one) => one.powertrain === "hev")).toBe(false);
  });

  it("only when the book leaves no single engine out does the catalogue's own car with that engine decide", () => {
    // Without the radiator page the book names only WA-VE as petrol: WA-VEX and 1KR-VET are both left out, so nothing
    // is proved about either and the catalogue answers — the Rocky A202S makes WA-VEX a hybrid, A200A keeps 1KR-VET ice.
    const withoutRadiator = RAIZE_MINUS_RADIATOR();
    const specs = readBookSpecs(withoutRadiator);
    expect(variant(specs, "A201A")).toMatchObject({ powertrain: "ice" });
    expect(variant(specs, "A202A")?.powertrain ?? null).toBeNull();
    const resolved = specsWithCataloguePowertrain(specs, null, [RAIZE_A200A, ROCKY_A202S]);
    expect(variant(resolved, "A202A")).toMatchObject({ powertrain: "hev", fuel_type: "Hybrid(petrol)" });
    expect(variant(resolved, "A210A")).toMatchObject({ powertrain: "ice", fuel_type: "Petrol" });
  });

  it("the engine chip names each engine by size and fuel, with its code for the small print", () => {
    const row = newRow({ name: "RAIZE_OM_JP_MB1206_4_2205  hybrid.pdf", size: 10221166 });
    // The live read offered one engine (the catalogue's own 1KR-VET); the book's table prints three.
    const result = {
      make: "Toyota",
      model: "Raize",
      title: "Toyota Raize 2022 owner's manual",
      doc_type: "owners_manual",
      market: "JP",
      country: "Japan",
      printed_date: "2022-05-01",
      page_offset: 0,
      page_count: 652,
      pages: [{ pdf_page: 612, printed_page: 608, reason: "specifications" }],
      model_codes: [],
      engine_codes: [],
      engine: null,
      engines: [{ code: "1KR-VET", type: "Turbo", cars: 1, litres: 1, fuel: "Petrol" }],
      match_problem: "not_in_catalogue",
      families: [],
      year_from: 2021,
      year_to: null,
      month_from: 11,
      month_to: null,
      years_from_printed_date: false,
      fields: {},
      unsure: [],
      message: "ok",
    } as unknown as IdentifyResult;
    applyIdentify(row, result, RAIZE_2022_SPEC_PAGES);
    const parts = rowEngineParts(row);
    expect(parts.map((part) => part.words)).toEqual(["1.0 turbo petrol", "1.2 petrol", "1.2 hybrid"]);
    expect(parts.map((part) => part.code)).toEqual(["1KR-VET", "WA-VE", "WA-VEX"]);
    // The owner is never asked: the book prints its own engine codes, so no engine question is raised.
    expect(engineAsks(row)).toBe(false);
  });

  it("one click adds all three cars with their own powertrain, and the row names all three missing codes", () => {
    const row = newRow({ name: "RAIZE_OM_JP_MB1206_4_2205  hybrid.pdf", size: 10221166 });
    const book = raizeBook();
    const plan = quickAddPlan({ book, result: null, specs: readBookSpecs(RAIZE_2022_SPEC_PAGES), catalog: [RAIZE_A200A] });
    expect(plan.ok).toBe(true);
    expect(plan.cars.map((car) => car.payload.chassis_code)).toEqual(["A201A", "A202A", "A210A"]);
    const payload = (code: string) => plan.cars.find((car) => car.payload.chassis_code === code)!.payload;
    expect(payload("A201A")).toMatchObject({ engine_code: "WA-VE", fuel_type: "Petrol", fuel_category: "Gas", drivetrain: "FF" });
    expect(payload("A210A")).toMatchObject({ engine_code: "1KR-VET", fuel_type: "Petrol", drivetrain: "4WD" });
    // What "Add car to catalogue" creates for A202A: the catalogue's hybrid words, so the trigger derives hev.
    expect(payload("A202A")).toMatchObject({
      engine_code: "WA-VEX",
      fuel_type: "Hybrid(petrol)",
      fuel_category: "Hybrid",
      engine_type: "Hybrid",
    });
    expect(notInCatalogueReason(row, plan)).toBe("Toyota Raize A201A, A202A and A210A are not in your catalogue yet.");
  });

  it("the Add vehicle form offers all three printed cars, each with its own powertrain", () => {
    const fill = bookCarFill({ book: raizeBook(), result: null, specs: readBookSpecs(RAIZE_2022_SPEC_PAGES), catalog: [RAIZE_A200A] });
    expect(fill.choices.map((choice) => choice.fields.chassis_code)).toEqual(["A201A", "A202A", "A210A"]);
    expect(fill.choices[0].fields).toMatchObject({ engine_code: "WA-VE", fuel_type: "Petrol", fuel_category: "Gas" });
    expect(fill.choices[1].fields).toMatchObject({ engine_code: "WA-VEX", fuel_type: "Hybrid(petrol)", fuel_category: "Hybrid", engine_type: "Hybrid" });
    expect(fill.choices[2].fields).toMatchObject({ engine_code: "1KR-VET", fuel_type: "Petrol", drivetrain: "4WD" });
    // Nothing is decided for the book as a whole: it is one book for both kinds of car.
    expect(fill.form.fuel_type).toBeUndefined();
    expect(fill.view.choices.map((choice) => choice.label)).toEqual([
      "A201A · WA-VE · 1196 cc · Gas · FF",
      "A202A · WA-VEX · 1196 cc · Hybrid · FF",
      "A210A · 1KR-VET · 996 cc · Gas · 4WD",
    ]);
  });
});

/** The same book without its radiator page: only the jump-start page names a petrol car's engine. */
function RAIZE_MINUS_RADIATOR() {
  return RAIZE_2022_SPEC_PAGES.filter((page) => page.pdf_page !== 609);
}

/**
 * BU-ENG-50 — the 2021 book's 型式 table prints ONE engine cell over TWO model codes:
 * `A200A 1KR-VET（ガソリン） FF（前輪駆動） A210A 4WD（4 輪駆動）` (raize_202103.pdf PDF p.506, printed p.502). A210A's row
 * prints a drive and no engine of its own, so it was never offered; the book's one engine is its engine.
 *
 * The rule must never touch a table with two or more engines (the Crown's GRS210 4GR-FSE / GRS214 2GR-FSE table prints
 * GRS211's 4WD row under the first engine's cell) and must leave every other book exactly as it read before — the Town
 * Ace / Lite Ace, the Pixis Van, the Probox, the HiAce and the Noah, whose real page text is in `bookFixtures.ts`.
 */
describe("BU-ENG-50 — a one-engine 型式 table's drive-only row is that engine's car", () => {
  it("the 2021 book gives both cars it prints: A200A 1KR-VET FF and A210A 1KR-VET 4WD, both petrol", () => {
    const specs = readBookSpecs(RAIZE_2021_SPEC_PAGES);
    expect(specs?.model_codes).toEqual(["A200A", "A210A"]);
    expect(specs?.engine_codes).toEqual(["1KR-VET"]);
    expect(specs?.variants.map((one) => [one.chassis_code, one.engine_code, one.drivetrain, one.body_type])).toEqual([
      ["A200A", "1KR-VET", "FF", null],
      ["A210A", "1KR-VET", "4WD", null],
    ]);
    expect(variant(specs, "A210A")).toMatchObject({ fuel_type: "Petrol", fuel_category: "Gas" });
    // Nothing is invented for the 2021 book: it prints no ハイブリッド車, so no row is a hybrid.
    expect((specs?.variants ?? []).some((one) => one.powertrain === "hev")).toBe(false);
  });

  it("BU-ENG-53: both 2021 cars carry the memo's one engine size, 996 cc", () => {
    const specs = readBookSpecs(RAIZE_2021_SPEC_PAGES);
    for (const code of ["A200A", "A210A"]) {
      expect(variant(specs, code)).toMatchObject({ engine_displacement_cc: 996, engine_displacement_l: 0.996 });
    }
  });

  it("one click plans both cars the 2021 table prints, A210A with its printed 4WD", () => {
    const plan = quickAddPlan({
      book: raizeBook({ year_from: 2019, month_from: 11 }),
      result: null,
      specs: readBookSpecs(RAIZE_2021_SPEC_PAGES),
      catalog: [RAIZE_A200A],
    });
    expect(plan.ok).toBe(true);
    expect(plan.cars.map((car) => car.payload.chassis_code)).toEqual(["A200A", "A210A"]);
    expect(plan.cars[1].payload).toMatchObject({ engine_code: "1KR-VET", drivetrain: "4WD", fuel_type: "Petrol" });
    // The catalogue's A200A is never a second car: only the code the catalogue lacks is named for the owner (BU-ENG-33).
    expect(plan.missingCodes).toEqual(["A210A"]);
  });

  // BU-ENG-67: GRS211 prints only 4WD straight under GRS210's own 4GR-FSE FR row, so it is the 4GR-FSE 4WD car. The
  // one-engine rule of BU-ENG-50 is not what places it (rav4Books.test.ts).
  it("a table with two engines: GRS211 takes the engine above it only through BU-ENG-67", () => {
    const specs = readBookSpecs([CROWN_2012_GRS_SPEC_PAGE]);
    expect(specs?.model_codes).toEqual(["GRS210", "GRS211", "GRS214"]);
    expect(specs?.variants.map((one) => [one.chassis_code, one.engine_code, one.drivetrain])).toEqual([
      ["GRS210", "4GR-FSE", "FR"],
      ["GRS211", "4GR-FSE", "4WD"],
      ["GRS214", "2GR-FSE", "FR"],
    ]);
  });

  it("the Town Ace / Lite Ace tables read exactly as before (four whole cars per table)", () => {
    const expected = [
      ["S402M", "3SZ-VE", "Van", "FR"],
      ["S412M", "3SZ-VE", "Van", "4WD"],
      ["S402U", "3SZ-VE", "Truck", "FR"],
      ["S412U", "3SZ-VE", "Truck", "4WD"],
    ];
    for (const page of [TOWN_ACE_2010_SPEC_PAGE, TOWN_ACE_2012_SPEC_PAGE, TOWN_ACE_2018_SPEC_PAGE]) {
      // Fed exactly as the batch feeds it: only the pages `bookSpecPages` picks.
      expect(bookSpecPages([page]).map((one) => one.pdf_page)).toEqual([page.pdf_page]);
      const specs = readBookSpecs(bookSpecPages([page]));
      expect(specs?.variants.map((one) => [one.chassis_code, one.engine_code, one.body_type, one.drivetrain])).toEqual(expected);
    }
    // The 2023 book's table is the same shape with 2NR-VE.
    const specs2023 = readBookSpecs(bookSpecPages([TOWN_ACE_2023_SPEC_PAGE]));
    expect(specs2023?.variants.map((one) => [one.chassis_code, one.engine_code, one.body_type, one.drivetrain])).toEqual([
      ["S403M", "2NR-VE", "Van", "FR"],
      ["S413M", "2NR-VE", "Van", "4WD"],
      ["S403U", "2NR-VE", "Truck", "FR"],
      ["S413U", "2NR-VE", "Truck", "4WD"],
    ]);
  });

  it("the Pixis Van, Probox and HiAce tables read exactly as before", () => {
    // The 2011 book prints no 型式 table: its engine rows only (KF non-turbo / turbo).
    const pixis2011 = readBookSpecs(bookSpecPages([PIXIS_VAN_2011_SPEC_PAGE]));
    expect(pixis2011?.model_codes).toEqual([]);
    expect(pixis2011?.variants.map((one) => [one.engine_code, one.turbo])).toEqual([
      ["KF", false],
      ["KF", true],
    ]);
    // The 2021 book's table prints two engines (KF-VE and KF-VET) on each of its two codes.
    const pixis2021 = readBookSpecs(bookSpecPages([PIXIS_VAN_2021_SPEC_PAGE, PIXIS_VAN_2021_MEMO_PAGE]));
    expect(pixis2021?.variants.map((one) => [one.chassis_code, one.engine_code, one.drivetrain])).toEqual([
      ["S700M", "KF-VE", "FR"],
      ["S700M", "KF-VET", "FR"],
      ["S710M", "KF-VE", "4WD"],
      ["S710M", "KF-VET", "4WD"],
    ]);
    // The Probox prints two engines on their own rows, and NCP165V's 4WD row keeps none.
    const probox = readBookSpecs(bookSpecPages([PROBOX_2018_SPEC_PAGE]));
    expect(probox?.variants.map((one) => [one.chassis_code, one.engine_code])).toEqual([
      ["NSP160V", "1NR-FE"],
      ["NCP160V", "1NZ-FE"],
    ]);
    expect(probox?.variants.some((one) => one.chassis_code === "NCP165V")).toBe(false);
    // The HiAce prints three engines on their own rows; the shared codes keep none.
    const hiace = readBookSpecs(bookSpecPages([HIACE_2012_SPEC_PAGE]));
    expect(hiace?.variants.map((one) => [one.chassis_code, one.engine_code])).toEqual([
      ["TRH200V", "1TR-FE"],
      ["TRH211K", "2TR-FE"],
      ["KDH201V", "1KD-FTV"],
    ]);
  });
});

/**
 * BU-ENG-51 — the batch row's "Built …" line is the CAR's run, never this copy's edition.
 *
 * The five newer Raize books are five part numbers with five different 初版 lines (B1206 2021-11, B1245 2022-11,
 * B1253 2024-11, and B1289 / B1269 print none at all), yet every one of them adds the same cars. A201A is first printed
 * by B1206, whose own `2021年11月1日 初版` is its build start, so no later part number's edition may read as the car's
 * start. The 2021 book's A200A is the car the catalogue already has (2019-11 … 2021-10 after the paste).
 */
describe("BU-ENG-51 — the row's Built line is the catalogue car's run, not the copy's edition", () => {
  /** The catalogue cars as the BU-ENG-51 paste leaves them (the books' own 型式 tables and 初版 lines). */
  const A201A = {
    ...RAIZE_A200A,
    id: "bbbbbbbb-0000-4000-8000-000000000201",
    chassis_code: "A201A",
    engine_code: "WA-VE",
    production_start_year: 2021,
    production_start_month: 11,
    production_end_year: null,
    production_end_month: null,
  } as unknown as VehicleCatalogRecord;
  const A200A_RUN = {
    ...RAIZE_A200A,
    production_start_year: 2019,
    production_start_month: 11,
    production_end_year: 2021,
    production_end_month: 10,
  } as unknown as VehicleCatalogRecord;

  const row = (
    pages: Array<{ pdf_page: number; text: string }>,
    result: IdentifyResult,
    catalog: VehicleCatalogRecord[],
  ) => {
    const one = newRow({ name: "RAIZE_OM_JP_MB1253_1_2411.pdf", size: 15428125 });
    // Exactly as the batch does: only the specification pages, and the catalogue the screen already holds.
    applyIdentify(one, result, pages, catalog);
    return one;
  };
  const result = (over: Partial<IdentifyResult> = {}) =>
    ({
      make: "Toyota",
      model: "Raize",
      title: "Toyota Raize 2024 owner's manual",
      doc_type: "owners_manual",
      market: "JP",
      country: "Japan",
      printed_date: "2024-11-05",
      page_offset: 0,
      page_count: 652,
      pages: [],
      model_codes: [],
      engine_codes: [],
      engine: null,
      engines: [],
      match_problem: "not_in_catalogue",
      families: [],
      year_from: 2024,
      year_to: null,
      month_from: 11,
      month_to: null,
      first_edition_date: "2024-11-05",
      years_from_printed_date: false,
      fields: {},
      unsure: [],
      message: "ok",
      ...over,
    }) as IdentifyResult;

  it("a 2022+ book's row reads the car's start: November 2021 – now (not this copy's 2024-11)", () => {
    const one = row(RAIZE_2022_SPEC_PAGES, result(), [A201A]);
    expect(rowBuiltRun(one)).toBe("November 2021 – now");
  });

  it("the 2021 book's row reads A200A's own run, November 2019 – October 2021", () => {
    const one = row(RAIZE_2021_SPEC_PAGES, result({ first_edition_date: "2019-11-05" }), [A200A_RUN]);
    expect(rowBuiltRun(one)).toBe("November 2019 – October 2021");
  });

  it("a book whose car the catalogue does not have keeps the run its own first edition proves", () => {
    const one = row(RAIZE_2022_SPEC_PAGES, result(), []);
    expect(rowBuiltRun(one)).toBe("November 2024 – now");
  });

  it("a code the catalogue has under another maker is never the row's car", () => {
    const other = { ...A201A, make: "Daihatsu" } as VehicleCatalogRecord;
    const one = row(RAIZE_2022_SPEC_PAGES, result(), [other]);
    expect(rowBuiltRun(one)).toBe("November 2024 – now");
  });
});

/**
 * BU-ENG-54 — the 2610 book prints its petrol-and-hybrid note on PDF p.16. The old fixed "pages 1–15" window never
 * saw it, so the contents' next `ハイブリッド車` line made the whole book a hybrid-only book and its petrol cars
 * A201A / A210A were turned away. The contents chapter itself names both kinds.
 */
describe("BU-ENG-54 — the front matter proves both kinds of car, on all six real Raize books", () => {
  it("finds each book's first chapter page from its own contents", () => {
    expect(firstChapterPageOf(RAIZE_POWERTRAIN_PAGES["2026"])).toBe(27);
    expect(firstChapterPageOf(RAIZE_POWERTRAIN_PAGES["2022"])).toBe(25);
    expect(firstChapterPageOf(RAIZE_POWERTRAIN_PAGES["2021"])).toBe(25);
  });

  it("the contents chapter names （ガソリン車） and （ハイブリッド車） in every newer book, never in the 2021 petrol book", () => {
    for (const year of ["2022", "2023", "2024", "2025", "2026"] as const) {
      expect(contentsNameBothFuels(RAIZE_POWERTRAIN_PAGES[year]), year).toBe(true);
    }
    expect(contentsNameBothFuels(RAIZE_POWERTRAIN_PAGES["2021"])).toBe(false);
  });

  it("2021 is ice; the five newer books prove no single powertrain (null)", () => {
    const ice = bookPowertrainOf(RAIZE_POWERTRAIN_PAGES["2021"]);
    expect(ice?.kind).toBe("ice");
    expect(ice?.fuel_type).toBe("Petrol");
    expect(ice?.pdf_page).toBe(502);
    for (const year of ["2022", "2023", "2024", "2025", "2026"] as const) {
      expect(bookPowertrainOf(RAIZE_POWERTRAIN_PAGES[year]), year).toBeNull();
    }
  });

  it("the old fixed 15-page window is what missed the 2610 note (it is printed on p.16)", () => {
    const first15 = RAIZE_POWERTRAIN_PAGES["2026"].filter((page) => page.pdf_page <= 15);
    // The note is on p.16: the 15-page window cannot see it.
    expect(first15.some((page) => /ガソリン車特有/.test(page.text.normalize("NFKC")))).toBe(false);
    expect(RAIZE_POWERTRAIN_PAGES["2026"].some((page) => page.pdf_page === 16 && /ガソリン車特有/.test(page.text.normalize("NFKC")))).toBe(true);
  });

  it("the real hybrid-only and fuel-cell books already in the tests are unchanged", () => {
    expect(bookPowertrainOf(CROWN_PHEV_PAGES)?.kind).toBe("phev");
    expect(bookPowertrainOf(CROWN_FCEV_PAGES)?.kind).toBe("fcev");
    expect(bookPowertrainOf(CROWN_FCEV_PAGES)?.evidence).toContain("FC システム");
  });
});
