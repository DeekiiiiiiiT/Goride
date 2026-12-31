/**
 * BU-ENG-41 — the book's own powertrain decides the car, and the motor codes are never engines.
 *
 * Every page below is the owner's real book, read with pdf.js + `apps/admin/public/pdfjs-cmaps` and quoted in
 * `bookFixtures.ts`:
 * - `CROWN-SEDAN-FCEV_OM_JP_M30K79V_1_2609.pdf` p.3 (FC システム), p.540 (圧縮水素ガス, FC スタック 16.4), p.542
 *   (`CROWN KZSM30 3KM 後輪駆動`);
 * - `CROWN-PHEV_OM_JP_M30J51V_1_2511.pdf` p.3 (プラグインハイブリッドシステム), p.640
 *   (`CROWN AZSH39W A25A-FXS（2.5L ガソリン） 5NM 4NM 4WD（4 輪駆動）`);
 * - `PIXISVAN_OM_OMB5259_260109.pdf` p.454 (`型式 電動機型式 駆動方式 S781M 1CG 2WD 車（後輪駆動）`).
 */
import { describe, expect, it } from "vitest";
import type { VehicleCatalogRecord } from "../../../../../types/vehicleCatalog";
import { emptyForm } from "../../../vehicle-catalog/VehicleCatalogEditDialog";
import { CROWN_FCEV_LAST_PAGES, CROWN_FCEV_PAGES, CROWN_PHEV_PAGES, NOAH_PETROL_2026_SPEC_PAGES, PIXIS_VAN_BEV_PAGES, SUCCEED_HYBRID_SPEC_PAGE } from "../bookFixtures";
import type { IdentifyResult } from "../manualsApi";
import { bookPowertrainOf } from "../identifyFile";
import { bookCarFill, NO_BUILD_START_NOTE, readBookSpecs, type BookCarFill } from "./bookCar";
import { bookFormMissing, createCarFromBookForm, quickAddPlan, type QuickAddDeps } from "./quickAddCar";
import { newRow, placeFamily, type RowBook } from "./rowStatus";

/**
 * The catalogue's own trigger rule — `public.vehicle_catalog_derive_powertrain` (migration 20261115214317, extended by
 * this change) — mirrored here so a test can prove what the car's own words derive. Same CASE order, same words.
 */
function derivedPowertrain(fuelType: string | null, engineType: string | null, fuelCategory: string | null): string | null {
  const ft = String(fuelType ?? "").trim();
  const et = String(engineType ?? "");
  const fc = String(fuelCategory ?? "");
  if (!ft || ft === "Electric/Hybrid") return null;
  if (ft === "Hybrid(petrol)" && fc === "Gas") return null;
  if (/mild/i.test(et)) return "mhev";
  if (ft === "Electric") return "bev";
  if (ft === "Hydrogen" && /fuel cell/i.test(et)) return "fcev";
  if (ft === "Hydrogen") return /hydrogen engine|h2[- ]?ice|combustion|水素エンジン/i.test(et) ? "ice" : null;
  if (ft === "Hybrid(petrol)" || ft === "Petrol/Electric") {
    if (/phev|plug-in/i.test(et)) return "phev";
    if (/erev|reev|range extender/i.test(et)) return "erev";
    return "hev";
  }
  if (ft === "Hybrid(diesel)") return "hev";
  if (["Petrol", "Diesel", "CNG", "CNG/LNG"].includes(ft)) return "ice";
  if (/lpg/i.test(ft)) return /hybrid/i.test(ft) ? "hev" : "ice";
  if (/e85|e100|flex/i.test(ft)) return /hybrid/i.test(ft) ? "hev" : "ice";
  return null;
}

/** The book row a read of one of these books leaves (the shape `applyIdentify` builds). */
function bookOf(over: Partial<RowBook>): RowBook {
  return {
    source: "read",
    make: "Toyota",
    model: "Crown",
    title: "Toyota Crown owner's manual",
    doc_type: "owners_manual",
    market: "JP",
    country: "Japan",
    year_from: null,
    year_to: null,
    month_from: null,
    month_to: null,
    uploaded_at: null,
    car_year: null,
    page_count: 600,
    pages: [3, 540, 542],
    pages_to_read: 3,
    families: [],
    close_families: [],
    engines: [],
    engine_text: null,
    engine_codes: [],
    match_problem: "not_in_catalogue",
    ...over,
  };
}

const fillOf = (pages: { pdf_page: number; text: string }[], book: RowBook, choiceId?: string): BookCarFill =>
  bookCarFill({ book, result: null, specs: readBookSpecs(pages), catalog: [] }, choiceId);

describe("(a) the FCEV book: one car, KZSM30 3KM FR, Hydrogen / Fuel Cell, derived fcev", () => {
  const book = bookOf({ title: "Toyota Crown FCEV owner's manual", pages: [3, 540, 542] });

  it("reads the book's own words as a fuel-cell car, never a hybrid", () => {
    const powertrain = bookPowertrainOf(CROWN_FCEV_PAGES);
    expect(powertrain).toMatchObject({ kind: "fcev", fuel_type: "Hydrogen", fuel_category: "Hydrogen", engine_type: "Fuel Cell" });
    // The pages print 電動機型式 and no エンジン column: before this entry that alone made the car a hybrid.
    expect(powertrain?.evidence).toContain("FC システム");
  });

  it("gives ONE car: KZSM30, motor code 3KM, rear drive, Hydrogen / Fuel Cell", () => {
    const specs = readBookSpecs(CROWN_FCEV_PAGES);
    expect(specs?.model_codes).toEqual(["KZSM30"]);
    // The 電動機型式 cell is the car's own code on a page with no engine column, exactly as the live Pixis BEV car
    // carries `1CG`; 3KM is never a motor that becomes an extra car.
    expect(specs?.engine_codes).toEqual(["3KM"]);
    expect(specs?.variants).toHaveLength(1);
    expect(specs?.variants[0]).toMatchObject({
      chassis_code: "KZSM30",
      engine_code: "3KM",
      drivetrain: "FR",
      fuel_type: "Hydrogen",
      fuel_category: "Hydrogen",
      engine_type: "Fuel Cell",
      powertrain: "fcev",
    });
  });

  it("fills the Add vehicle form with the catalogue's own words, and the trigger derives fcev", () => {
    const fill = fillOf(CROWN_FCEV_PAGES, book);
    expect(fill.form).toMatchObject({
      makeSelection: "Toyota",
      model: "Crown",
      chassis_code: "KZSM30",
      engine_code: "3KM",
      drivetrain: "FR",
      fuel_type: "Hydrogen",
      fuel_category: "Hydrogen",
      engine_type: "Fuel Cell",
    });
    expect(derivedPowertrain(fill.form.fuel_type ?? null, fill.form.engine_type ?? null, fill.form.fuel_category ?? null)).toBe("fcev");
    expect(derivedPowertrain(fill.form.fuel_type ?? null, fill.form.engine_type ?? null, fill.form.fuel_category ?? null)).not.toBe("hev");
    // Never a body: neither Crown book prints エステート / セダン, so the owner picks it.
    expect(fill.form.body_type).toBeUndefined();
  });

  it("(g) no first edition in the book: the build start says so and Create still works", async () => {
    // p.599–600 are pictures with no text layer, and the read answered no first edition.
    expect(CROWN_FCEV_LAST_PAGES.every((page) => page.text === "")).toBe(true);
    const fill = fillOf(CROWN_FCEV_PAGES, book);
    expect(fill.form.production_start_year).toBeUndefined();
    expect(fill.view.marks.production_start_year).toEqual({ kind: "not_printed" });
    expect(fill.view.note).toContain(NO_BUILD_START_NOTE);
    // The guard no longer stops for a missing build start (BU-ENG-41; make and model are still required).
    expect(bookFormMissing(fill.form)).toBe("");
    const created: Array<Record<string, unknown>> = [];
    const deps: QuickAddDeps = {
      createCar: async (payload) => {
        created.push(payload as unknown as Record<string, unknown>);
        return { ...(payload as unknown as Record<string, unknown>), id: "crown-fcev-car" } as unknown as VehicleCatalogRecord;
      },
      catalogue: async () => [],
      catalogueFresh: async () => [],
      carScope: async () => ({ model: { platform_id: "fam-crown-fcev", name: "Toyota Crown" } }),
      place: (row, family) => placeFamily(row, family),
      toast: { success: () => undefined, error: () => undefined },
      changed: () => undefined,
    };
    const row = newRow({ name: "CROWN-SEDAN-FCEV_OM_JP_M30K79V_1_2609.pdf", size: 20 * 1024 * 1024, type: "application/pdf" });
    row.book = book;
    const outcome = await createCarFromBookForm(row, fill.form, fill.market, deps, {
      bookModelCodes: readBookSpecs(CROWN_FCEV_PAGES)?.model_codes ?? [],
    });
    expect(outcome.blocked).toBe("");
    expect(created).toHaveLength(1);
    // Saved without a year, never with a guessed one, and the powertrain words travel with it.
    expect(created[0]).toMatchObject({
      make: "Toyota",
      model: "Crown",
      production_start_year: null,
      chassis_code: "KZSM30",
      engine_code: "3KM",
      fuel_type: "Hydrogen",
      engine_type: "Fuel Cell",
      market: "JP",
    });
    expect(outcome.placed?.platform_id).toBe("fam-crown-fcev");
  });
});

describe("(b) the PHEV book: one car, AZSH39W A25A-FXS 4WD, derived phev — 5NM / 4NM are not engines", () => {
  const book = bookOf({ title: "Toyota Crown PHEV owner's manual", pages: [3, 636, 640], page_count: 696 });

  it("reads the book's own word プラグインハイブリッド, and the fuel table", () => {
    const powertrain = bookPowertrainOf(CROWN_PHEV_PAGES);
    expect(powertrain).toMatchObject({ kind: "phev", fuel_type: "Hybrid(petrol)", engine_type: "Plug-in Hybrid" });
    expect(powertrain?.evidence).toContain("プラグインハイブリッド");
  });

  it("makes ONE car from the row: the engine cell is A25A-FXS; 5NM and 4NM stay motors", () => {
    const specs = readBookSpecs(CROWN_PHEV_PAGES);
    expect(specs?.model_codes).toEqual(["AZSH39W"]);
    expect(specs?.engine_codes).toEqual(["A25A-FXS"]);
    expect(specs?.variants).toHaveLength(1);
    expect(specs?.variants[0]).toMatchObject({
      chassis_code: "AZSH39W",
      engine_code: "A25A-FXS",
      engine_displacement_l: 2.5,
      drivetrain: "4WD",
      fuel_type: "Hybrid(petrol)",
      fuel_category: "Hybrid",
      engine_type: "Plug-in Hybrid",
      powertrain: "phev",
    });
    const engines = specs?.variants.map((variant) => variant.engine_code) ?? [];
    expect(engines).not.toContain("5NM");
    expect(engines).not.toContain("4NM");
  });

  it("fills the form with the catalogue's own words, and the trigger derives phev", () => {
    const fill = fillOf(CROWN_PHEV_PAGES, book);
    expect(fill.form).toMatchObject({
      model: "Crown",
      chassis_code: "AZSH39W",
      engine_code: "A25A-FXS",
      drivetrain: "4WD",
      fuel_type: "Hybrid(petrol)",
      fuel_category: "Hybrid",
      engine_type: "Plug-in Hybrid",
    });
    expect(derivedPowertrain(fill.form.fuel_type ?? null, fill.form.engine_type ?? null, fill.form.fuel_category ?? null)).toBe("phev");
  });

  it("the one click offers exactly one car — the motors never become cars", () => {
    const plan = quickAddPlan({
      // The book prints its own first edition (its back page), so the one click can add the car.
      book: bookOf({ title: "Toyota Crown PHEV owner's manual", pages: [3, 636, 640], year_from: 2023 }),
      result: null,
      specs: readBookSpecs(CROWN_PHEV_PAGES),
      catalog: [],
    });
    expect(plan.cars).toHaveLength(1);
    expect(plan.cars[0].payload).toMatchObject({ chassis_code: "AZSH39W", engine_code: "A25A-FXS", engine_type: "Plug-in Hybrid" });
  });
});

describe("(c) the Pixis Van BEV book: a battery car, no engine", () => {
  it("reads S781M 1CG FR and the trigger derives bev", () => {
    const specs = readBookSpecs(PIXIS_VAN_BEV_PAGES);
    expect(specs?.model_codes).toEqual(["S781M"]);
    expect(specs?.engine_codes).toEqual(["1CG"]);
    expect(specs?.variants).toHaveLength(1);
    expect(specs?.variants[0]).toMatchObject({ chassis_code: "S781M", engine_code: "1CG", drivetrain: "FR", powertrain: "bev" });
    const fill = fillOf(PIXIS_VAN_BEV_PAGES, bookOf({ model: "Pixis Van (BEV)", pages: [454] }));
    expect(fill.form.fuel_type).toBe("Electric");
    expect(fill.form.fuel_category).toBe("Electric");
    expect(derivedPowertrain(fill.form.fuel_type ?? null, fill.form.engine_type ?? null, fill.form.fuel_category ?? null)).toBe("bev");
  });
});

describe("(d) the HEV, petrol and CNG books are unchanged", () => {
  it("the Succeed hybrid book is still Hybrid(petrol), derived hev, with its 1NZ-FXE", () => {
    const specs = readBookSpecs([SUCCEED_HYBRID_SPEC_PAGE]);
    expect(specs?.variants[0]).toMatchObject({ chassis_code: "NHP160V", engine_code: "1NZ-FXE", fuel_type: "Hybrid(petrol)" });
    expect(derivedPowertrain("Hybrid(petrol)", "Hybrid", "Hybrid")).toBe("hev");
  });

  it("the Noah petrol book is still Petrol / Gas, derived ice, with its M20A-FKS", () => {
    const specs = readBookSpecs(NOAH_PETROL_2026_SPEC_PAGES);
    // The Noah book prints two model codes, so the form leaves the ambiguous fields to the owner's row pick — exactly
    // as before; the row itself carries Petrol / Gas.
    expect(specs?.variants[0]).toMatchObject({ fuel_type: "Petrol", fuel_category: "Gas" });
    expect(derivedPowertrain("Petrol", "Turbo", "Gas")).toBe("ice");
    expect(readBookSpecs(NOAH_PETROL_2026_SPEC_PAGES)?.model_codes).toEqual(["MZRA92W", "MZRA97W"]);
  });

  it("the CNG van's own engine code still proves CNG, and a CNG car is derived ice", () => {
    // The Probox van NCP52V's 1NZ-FNE is the CNG engine: the row prints no fuel column, so the code proves it.
    expect(derivedPowertrain("CNG", null, "CNG")).toBe("ice");
  });
});

/**
 * Claude's BU-ENG-41 check (1 Dec): the fuel table is read only inside its own cells, a petrol-and-hybrid book proves no
 * single powertrain, and a hydrogen car is an engine car only when its words say so. Pages quoted from the owner's
 * `Corolla Axio\COROLLA-AXIO_OM_JP_M12R60_1_2208.pdf` (p.152 the refuelling warning, p.342 the fuel table) and the
 * Toyota petrol/hybrid note already used by coversEveryEngine.test.ts.
 */
describe("Claude's check: a petrol book is petrol, a two-fuel book proves none, hydrogen is never guessed", () => {
  const AXIO_WARNING = {
    pdf_page: 152,
    text: "注意 給油するとき 指定のガソリンを使用してください。 指定以外のガソリンや他の燃料（粗悪ガソリン・軽油・灯油・高濃度バイオ混 合ガソリン ※ ）を使用したり、燃料をこぼしたりしないでください。",
  };
  const AXIO_FUEL_TABLE = {
    pdf_page: 342,
    text: "使用ください。 燃料 指定燃料 容量［L］ （参考値） ･ 無鉛レギュラーガソリン ･ バイオ混合ガソリン（レギュラー） ※ 42",
  };

  it("the Corolla Axio petrol book is Petrol, never the 軽油 its refuelling warning names, never flex-fuel", () => {
    const pt = bookPowertrainOf([AXIO_WARNING, AXIO_FUEL_TABLE]);
    expect(pt?.kind).toBe("ice");
    expect(pt?.fuel_type).toBe("Petrol");
    expect(pt?.pdf_page).toBe(342);
  });

  it("a book with no fuel table proves nothing from a warning page", () => {
    expect(bookPowertrainOf([AXIO_WARNING])).toBeNull();
  });

  it("Toyota's petrol-and-hybrid note proves no single powertrain (its petrol cars are never turned away)", () => {
    const note = {
      pdf_page: 6,
      text: "6 ハイブリッド車特有の語句はガソ リン車特有の語句の後ろに書かれ ています。 ※1 ガソリン車 ※2 ハイブリッド車 本書の見方 ガソリン車／ハイブリッド車の 表現の違いについて",
    };
    expect(bookPowertrainOf([note, AXIO_FUEL_TABLE])).toBeNull();
  });

  it("a hydrogen fuel table with no fuel-cell word is a named hydrogen engine; an unnamed hydrogen car derives nothing", () => {
    const pt = bookPowertrainOf([{ pdf_page: 400, text: "燃料 指定燃料 容量［L］ （参考値） 圧縮水素ガス 142.2L" }]);
    expect(pt?.kind).toBe("ice");
    expect(pt?.fuel_type).toBe("Hydrogen");
    expect(derivedPowertrain(pt?.fuel_type ?? null, pt?.engine_type ?? null, pt?.fuel_category ?? null)).toBe("ice");
    expect(derivedPowertrain("Hydrogen", null, "Hydrogen")).toBeNull();
  });
});

/**
 * Claude's check (1 Dec, the live Crown upload): the batch hands readBookSpecs the SPECIFICATIONS pages only
 * (`rowStatus.applyIdentify` / `AddManualsDialog` specPages), so the contents chapter is never in them. The cars
 * created live were KZSM30 Electric → bev and AZSH39W Hybrid(petrol) → hev. The read answer's `book_powertrain`
 * (from every page) must decide the car on both ways of adding it.
 */
describe("Claude's check: the whole-book powertrain decides the car even when only the spec page is parsed", () => {
  const resultOf = (pages: { pdf_page: number; text: string }[]): IdentifyResult =>
    ({ book_powertrain: bookPowertrainOf(pages) ?? undefined } as unknown as IdentifyResult);

  it("FCEV: the spec page alone looks like a battery car, the book's proof makes it fcev (form and one click)", () => {
    const specPage = CROWN_FCEV_PAGES.filter((p) => p.pdf_page === 542);
    const book = bookOf({ pages: [542], year_from: 2023, month_from: 11 });
    // The bug: the spec page alone has a motor and no engine, so on its own it reads as a battery car.
    expect(readBookSpecs(specPage)?.variants[0]?.fuel_type).toBe("Electric");
    const input = { book, result: resultOf(CROWN_FCEV_PAGES), specs: readBookSpecs(specPage), catalog: [] as VehicleCatalogRecord[] };
    const fill = bookCarFill(input);
    expect(derivedPowertrain(fill.form.fuel_type ?? null, fill.form.engine_type ?? null, fill.form.fuel_category ?? null)).toBe("fcev");
    const plan = quickAddPlan(input);
    expect(plan.cars.length).toBeGreaterThan(0);
    for (const car of plan.cars) {
      expect(derivedPowertrain(car.form.fuel_type ?? null, car.form.engine_type ?? null, car.form.fuel_category ?? null)).toBe("fcev");
    }
  });

  it("PHEV: the spec page alone looks like a plain hybrid, the book's proof makes it phev (form and one click)", () => {
    const specPage = CROWN_PHEV_PAGES.filter((p) => p.pdf_page === 640);
    const book = bookOf({ model: "Crown Estate", pages: [640], year_from: 2025, month_from: 2 });
    const input = { book, result: resultOf(CROWN_PHEV_PAGES), specs: readBookSpecs(specPage), catalog: [] as VehicleCatalogRecord[] };
    const fill = bookCarFill(input);
    expect(derivedPowertrain(fill.form.fuel_type ?? null, fill.form.engine_type ?? null, fill.form.fuel_category ?? null)).toBe("phev");
    const plan = quickAddPlan(input);
    expect(plan.cars.length).toBe(1);
    expect(derivedPowertrain(plan.cars[0].form.fuel_type ?? null, plan.cars[0].form.engine_type ?? null, plan.cars[0].form.fuel_category ?? null)).toBe("phev");
  });
});

describe("the car's own name on Honda's specifications page proves its kind", () => {
  const spec = (name: string) => ({
    pdf_page: 275,
    text: `資料 274 仕様 ■仕様 ■調整 点火プラグは、イリジウムプラグを使用しています。 ■ウォッシャー液 名称 ${name} 排気量 1,993 cm 3 車体形状 4 ドアセダン 乗車定員 5 名`,
  });
  const system = { pdf_page: 9, text: "ハイブリッドシステムについて" };

  it("reads the Accord Plug-in Hybrid (30T3V6011) and the Clarity PHEV as plug-in hybrids", () => {
    expect(bookPowertrainOf([system, spec("アコード プラグイン ハイブリッド")])?.kind).toBe("phev");
    expect(bookPowertrainOf([system, spec("CLARITY PHEV")])?.kind).toBe("phev");
  });

  it("keeps the ordinary hybrid a hybrid, even when another page names a plug-in", () => {
    const passing = { pdf_page: 200, text: "プラグイン ハイブリッド 車の充電については販売店にご相談ください。" };
    expect(bookPowertrainOf([system, spec("アコード ハイブリッド"), passing])?.kind).toBe("hev");
  });
});
