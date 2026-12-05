/**
 * BU-ENG-24 — one click puts a book's own car in the catalogue.
 *
 * The page text below is the real 車両仕様 table of the owner's `succeed_hybrid_202003.pdf` (PDF p. 339 = printed p.
 * 337), the same text `bookCar.test.ts` uses (BU-ENG-20). The catalogue row is the live Probox NHP160V badge twin.
 */
import { describe, expect, it, vi } from "vitest";
import type { VehicleCatalogCreatePayload, VehicleCatalogRecord } from "../../../../../types/vehicleCatalog";
import type { IdentifyResult } from "../manualsApi";
import { bookCarFill, readBookSpecs, type BookSpecs } from "./bookCar";
import { buildUploadStart } from "../identifyFile";
import { applyIdentify, newRow, placeFamily, uploadEngineCodes, type BatchRow } from "./rowStatus";
import { NOAH_PETROL_2026_SPEC_PAGES, PIXIS_VAN_2011_MEMO_PAGE, PIXIS_VAN_2011_SPEC_PAGE, PIXIS_VAN_2021_MEMO_PAGE, PIXIS_VAN_2021_SPEC_PAGE, TOWN_ACE_2023_SPEC_PAGE } from "../bookFixtures";
import { emptyForm } from "../../../vehicle-catalog/VehicleCatalogEditDialog";
import {
  addCarsForRow,
  addMissingCarsForRow,
  bookFormMissing,
  createCarFromBookForm,
  createCatalogueAdder,
  existingCatalogueCar,
  isAlreadyInCatalogue,
  missingCarsLabel,
  notInCatalogueReason,
  quickAddPlan,
  rowReasonText,
  sameCatalogueCar,
  type QuickAddDeps,
  type QuickAddInput,
} from "./quickAddCar";

const page = (text: string, pdf_page = 339) => ({ pdf_page, text });

/** The Succeed hybrid's 車両仕様 table, exactly as the browser already read it. */
const SUCCEED_SPEC = page(
  "337 9 9-1. 仕様一覧 車両情報 ※ 表に記載のないランプは LED を採用しています。 電球（バルブ） ※ ★ ：グレード、オプションなどにより、装備の有無があります。 電球 W（ワット）数 車外 ヘッドランプ（バルブタイプ：H4） 60 ／ 55 車幅灯 5 フロント方向指示灯／非常点滅灯 21 サイド方向指示灯／非常点滅灯 5 制動灯／尾灯 21 ／ 5 リヤ方向指示灯／非常点滅灯 21 後退灯 16 リヤフォグランプ ★ 21 ハイマウントストップランプ 21 番号灯 5 車内 フロントルームランプ 8 リヤルームランプ 8 車両仕様 型式 エンジン 電動機型式 駆動方式 NHP160V 1NZ-FXE（1.5L ガソリン） 1LM FF（前輪駆動）",
);

/** A two-variant 型式 table: one row per variant, never one merged car. */
const TWO_VARIANTS = page(
  "車両仕様 型式 エンジン 駆動方式 NHP160V 1NZ-FXE（1.5L ガソリン） FF NCP160V 1NZ-FE（1.5L ガソリン） 4WD",
);

/** A page that prints the chassis but no engine. */
const NO_ENGINE = page("車両仕様 型式 エンジン 駆動方式 NHP160V");

/** A page that prints the engine but no chassis code. */
const NO_CHASSIS = page("車両仕様 型式 エンジン 駆動方式 1NZ-FXE（1.5L ガソリン） FF（前輪駆動）");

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
  production_start_year: 2018,
  production_start_month: 11,
} as unknown as VehicleCatalogRecord;

const succeedIdentify = (over: Partial<IdentifyResult> = {}): IdentifyResult => ({
  make: "Toyota",
  model: "Succeed",
  title: "Toyota Succeed 2020 owner's manual",
  doc_type: "owners_manual",
  market: "JP",
  country: "Japan",
  printed_date: "2020-03-01",
  page_offset: 2,
  page_count: 368,
  pages: [{ pdf_page: 339, printed_page: 337, reason: "specifications" }],
  model_codes: [],
  engine_codes: [],
  engine: null,
  engines: [],
  match_problem: "not_in_catalogue",
  families: [],
  close_families: [],
  year_from: 2018,
  year_to: null,
  month_from: 11,
  month_to: null,
  years_from_printed_date: false,
  fields: {},
  unsure: [],
  message: "ok",
  ...over,
});

/** A row whose car is not in the catalogue, as the read leaves it. */
function succeedRow(over: Partial<IdentifyResult> = {}): BatchRow {
  const row = newRow({ name: "succeed_hybrid_202003.pdf", size: 6 * 1024 * 1024, type: "application/pdf" });
  applyIdentify(row, succeedIdentify(over));
  return row;
}

const inputFor = (row: BatchRow, specs: BookSpecs | null): QuickAddInput => ({
  book: row.book!,
  result: null,
  specs,
  catalog: [probox],
});

let seq = 0;
/** The catalogue row the create route answers with. */
const recordOf = (payload: VehicleCatalogCreatePayload): VehicleCatalogRecord =>
  ({
    id: `car-${++seq}`,
    make: payload.make,
    model: payload.model,
    chassis_code: payload.chassis_code ?? null,
    engine_code: payload.engine_code ?? null,
    production_start_year: payload.production_start_year,
    production_start_month: payload.production_start_month ?? null,
  }) as unknown as VehicleCatalogRecord;

function deps(over: Partial<QuickAddDeps> = {}): QuickAddDeps {
  return {
    createCar: async (payload) => recordOf(payload),
    catalogue: async () => [],
    catalogueFresh: async () => [],
    carScope: async () => ({ model: { platform_id: "fam-nhp160v", name: "Toyota Probox" } }),
    place: (row, family) => placeFamily(row, family),
    toast: { success: () => undefined, error: () => undefined },
    changed: () => undefined,
    ...over,
  };
}

describe("one click adds the book's own car", () => {
  it("creates the Succeed from the real p.337 fill, places it, and the row is Ready — no form", async () => {
    const row = succeedRow();
    const createCar = vi.fn(async (payload: VehicleCatalogCreatePayload) => recordOf(payload));
    const carScope = vi.fn(async () => ({ model: { platform_id: "fam-nhp160v", name: "Toyota Probox" } }));
    const success = vi.fn();
    const error = vi.fn();
    const changed = vi.fn();

    const outcome = await addCarsForRow(
      row,
      inputFor(row, readBookSpecs([SUCCEED_SPEC])),
      deps({ catalogue: async () => [probox], createCar, carScope, toast: { success, error }, changed }),
    );

    // One create, from the book's own page: identity, the printed codes, the build start and the market proof.
    expect(createCar).toHaveBeenCalledTimes(1);
    const payload = createCar.mock.calls[0][0];
    expect(payload).toMatchObject({
      make: "Toyota",
      model: "Succeed",
      vehicle_class: "car",
      chassis_code: "NHP160V",
      engine_code: "1NZ-FXE",
      engine_displacement_l: 1.5,
      fuel_category: "Hybrid",
      drivetrain: "FF",
      production_start_year: 2018,
      production_start_month: 11,
      market: "JP",
      market_source: "manual",
    });
    expect(payload.market_evidence).toContain("p. 339");
    // Then the row is put on the new car's family, exactly like the form's Create.
    expect(carScope).toHaveBeenCalledWith("car-1");
    expect(row.placedFamily?.platform_id).toBe("fam-nhp160v");
    expect(row.status).toBe("ready");
    // The book printed the engine, so the row does not ask for one: no extra question after the click.
    expect(row.engineChoice).toEqual(["1NZ-FXE"]);
    // The owner is told what happened, and nothing was an error.
    expect(outcome.message).toBe("Toyota Succeed NHP160V is in your catalogue now.");
    expect(success).toHaveBeenCalledWith(outcome.message);
    expect(error).not.toHaveBeenCalled();
    expect(changed).toHaveBeenCalled();
    expect(outcome.plan.ok).toBe(true);
  });

  it("a double click works once and creates one car", async () => {
    const row = succeedRow();
    let open: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const createCar = vi.fn(async (payload: VehicleCatalogCreatePayload) => {
      await gate;
      return recordOf(payload);
    });
    const adder = createCatalogueAdder(deps({ catalogue: async () => [probox], createCar }));
    const input = inputFor(row, readBookSpecs([SUCCEED_SPEC]));

    const first = adder.add(row.id, row, input);
    const second = adder.add(row.id, row, input);
    expect(adder.busy(row.id)).toBe(true);
    expect(second).toBe(first);
    open();
    const [a, b] = await Promise.all([first, second]);

    expect(a).toBe(b);
    expect(createCar).toHaveBeenCalledTimes(1);
    expect(row.placedFamily?.platform_id).toBe("fam-nhp160v");
    expect(row.status).toBe("ready");
    expect(adder.busy(row.id)).toBe(false);
  });
});

describe("a book that prints several variants adds each one, never a merged car", () => {
  it("creates the missing variant once and skips the one already in the catalogue", async () => {
    const row = succeedRow();
    const existing = {
      id: "car-existing",
      make: "Toyota",
      model: "Succeed",
      chassis_code: "NHP160V",
      engine_code: "1NZ-FXE",
      production_start_year: 2018,
      production_start_month: 11,
    } as unknown as VehicleCatalogRecord;
    const createCar = vi.fn(async (payload: VehicleCatalogCreatePayload) => recordOf(payload));
    const carScope = vi.fn(async (id: string) => ({
      model: { platform_id: `fam-${id}`, name: "Toyota Succeed" },
    }));

    const outcome = await addCarsForRow(
      row,
      inputFor(row, readBookSpecs([TWO_VARIANTS])),
      deps({ catalogue: async () => [existing], createCar, carScope }),
    );

    expect(outcome.plan.cars.map((car) => car.payload.chassis_code)).toEqual(["NHP160V", "NCP160V"]);
    expect(createCar).toHaveBeenCalledTimes(1);
    expect(createCar.mock.calls[0][0]).toMatchObject({
      model: "Succeed",
      chassis_code: "NCP160V",
      engine_code: "1NZ-FE",
      production_start_year: 2018,
    });
    expect(outcome.skipped.map((record) => record.id)).toEqual(["car-existing"]);
    expect(outcome.created).toHaveLength(1);
    expect(carScope).toHaveBeenCalledTimes(1);
    expect(row.placedFamily?.platform_id).toBe(`fam-${outcome.created[0].id}`);
    expect(row.status).toBe("ready");
    expect(outcome.message).toBe("Toyota Succeed NHP160V and Toyota Succeed NCP160V are in your catalogue now.");
  });
});

describe("the guard: no one-click button without every printed fact", () => {
  it("a book that does not print the engine offers no one-click and says so", () => {
    const row = succeedRow();
    const plan = quickAddPlan(inputFor(row, readBookSpecs([NO_ENGINE])));

    expect(plan.ok).toBe(false);
    expect(plan.cars).toEqual([]);
    expect(plan.missing).toContain("engine");
    expect(plan.sentence).toBe("The book does not print the engine, so Roam can't add this car by itself.");
    // The row's own line: the car that is missing, then the fact the book does not print.
    expect(notInCatalogueReason(row, plan)).toBe(
      "Toyota Succeed NHP160V is not in your catalogue yet. The book does not print the engine, so Roam can't add this car by itself.",
    );
  });

  it("BU-ENG-36: a book that prints the engine but no model code still offers its one car", () => {
    const row = succeedRow();
    const plan = quickAddPlan(inputFor(row, readBookSpecs([NO_CHASSIS])));

    // The catalogue never blocks the book for a fact the book does not print (BU-ENG-35's rule, now the one click too).
    expect(plan.ok).toBe(true);
    expect(plan.cars).toHaveLength(1);
    expect(plan.cars[0].payload).toMatchObject({ model: "Succeed", engine_code: "1NZ-FXE", production_start_year: 2018 });
    expect(plan.cars[0].payload.chassis_code).toBeUndefined();
  });

  it("a book with no specifications page read offers no one-click and says so", () => {
    const row = succeedRow();
    const plan = quickAddPlan(inputFor(row, null));

    expect(plan.ok).toBe(false);
    expect(plan.missing).toEqual(expect.arrayContaining(["chassis", "engine"]));
    expect(plan.sentence).toBe(
      "Roam could not read the model code (型式) or the engine from the book, so Roam can't add this car by itself.",
    );
  });
});

describe("a car the catalogue already has is success, never an error", () => {
  it("a 409 ALREADY_IN_CATALOGUE finds the car and puts the book on it", async () => {
    const row = succeedRow();
    const existing = {
      id: "car-existing",
      make: "Toyota",
      model: "Succeed",
      chassis_code: "NHP160V",
      engine_code: "1NZ-FXE",
      production_start_year: 2018,
    } as unknown as VehicleCatalogRecord;
    const createCar = vi.fn(async () => {
      throw Object.assign(new Error("This car is already in your catalogue."), {
        code: "ALREADY_IN_CATALOGUE",
        status: 409,
      });
    });
    const success = vi.fn();
    const error = vi.fn();

    const outcome = await addCarsForRow(
      row,
      inputFor(row, readBookSpecs([SUCCEED_SPEC])),
      deps({
        catalogue: async () => [],
        catalogueFresh: async () => [existing],
        createCar,
        toast: { success, error },
      }),
    );

    expect(createCar).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
    expect(success).toHaveBeenCalled();
    expect(outcome.skipped.map((record) => record.id)).toEqual(["car-existing"]);
    expect(row.placedFamily?.platform_id).toBe("fam-nhp160v");
    expect(row.status).toBe("ready");
  });

  it("reads the route's 409 code and the plain sentence alike, and nothing else", () => {
    expect(isAlreadyInCatalogue(Object.assign(new Error("x"), { code: "ALREADY_IN_CATALOGUE" }))).toBe(true);
    expect(
      isAlreadyInCatalogue(Object.assign(new Error("This car is already in your catalogue."), { status: 409 })),
    ).toBe(true);
    expect(isAlreadyInCatalogue(Object.assign(new Error("boom"), { status: 500 }))).toBe(false);
    expect(isAlreadyInCatalogue(new Error("This car is already in your catalogue."))).toBe(false);
  });

  // BU-ENG-33 removed the build start from the identity, so the name no longer claims it: make, model, code, engine.
  it("recognises the same car by make, model, printed code and engine", () => {
    const want = { make: "Toyota", model: "Succeed", chassis_code: "NHP160V", engine_code: "1NZ-FXE", production_start_year: 2018 };
    expect(
      sameCatalogueCar(
        { id: "a", make: "toyota", model: "succeed", chassis_code: "nhp160v", engine_code: "1nz-fxe", production_start_year: 2018 } as unknown as VehicleCatalogRecord,
        want,
      ),
    ).toBe(true);
    expect(
      sameCatalogueCar(
        { id: "b", make: "Toyota", model: "Succeed", chassis_code: "NHP160V", engine_code: "1NZ-FE", production_start_year: 2018 } as unknown as VehicleCatalogRecord,
        want,
      ),
    ).toBe(false);
    expect(
      sameCatalogueCar(
        { id: "c", make: "Toyota", model: "Probox", chassis_code: "NHP160V", engine_code: "1NZ-FXE", production_start_year: 2018 } as unknown as VehicleCatalogRecord,
        want,
      ),
    ).toBe(false);
  });
});

describe("the row's words", () => {
  it("BU-ENG-34: a not-sent row shows the server's own words, unchanged", () => {
    const row = succeedRow();
    row.status = "not_sent";
    row.reason = "That model family was not found.";
    const plan = quickAddPlan(inputFor(row, readBookSpecs([SUCCEED_SPEC])));

    const line = rowReasonText(row, plan);
    expect(line).toBe("That model family was not found.");
    expect(line).not.toContain("not in your catalogue");
  });

  it("a not-in-catalogue row says the car is missing, not how to add it", () => {
    const row = succeedRow();
    expect(row.status).toBe("not_in_catalogue");
    const line = notInCatalogueReason(row);
    expect(line).toBe("Toyota Succeed is not in your catalogue yet.");
  });

  it("keeps the server's own refusal when the book's car IS in the catalogue (BU-ENG-32)", () => {
    // The owner's two Lite Ace / Town Ace books: the screen matched family b707cc77, so the car is in the catalogue
    // and "not in your catalogue yet" would be a lie about a refusal that says something else.
    const row = succeedRow();
    row.book = {
      ...row.book!,
      model: "Lite Ace / Town Ace",
      families: [{
        platform_id: "b707cc77-2a20-4b60-b973-1a14f1a49c06",
        name: "Toyota Liteace / Townace",
        label: null,
        make: "Toyota",
        model: "Liteace",
        years: [{ from: 2008, to: null }],
      }],
    };
    row.status = "not_sent";
    row.reason = "That family is not the same car, so this document cannot be added to it.";
    expect(rowReasonText(row, null)).toBe(row.reason);
    expect(rowReasonText(row, null)).not.toContain("not in your catalogue");
  });
});

describe("the Add vehicle form opened from a book (BU-ENG-28 / BU-ENG-35)", () => {
  // BU-ENG-35: the Pixis Van book prints no model code and only the engine family KF, so a guard that asked for
  // those two blocked a car the book proves. Make, model and build start are the only facts Create cannot do without.
  it("passes a form with make, model and build start but no model code and the engine family KF", () => {
    expect(
      bookFormMissing({ makeSelection: "Toyota", model: "Pixis Van", production_start_year: "2011", engine_code: "KF" }),
    ).toBe("");
    // A book that prints no engine at all is the book's business too: the field stays empty, Create is not stopped.
    expect(bookFormMissing({ makeSelection: "Toyota", model: "Pixis Van", production_start_year: "2011" })).toBe("");
  });

  it("still stops a form with no make or no model (BU-ENG-41: the build start no longer stops it)", () => {
    expect(
      bookFormMissing({ makeSelection: "Other", makeOther: "", model: "Pixis Van", production_start_year: "2011" }),
    ).toBe("Fill in the make before Create, so the book can be put on this car.");
    expect(bookFormMissing({ makeSelection: "Toyota", model: "", production_start_year: "2011" })).toBe(
      "Fill in the model before Create, so the book can be put on this car.",
    );
    // BU-ENG-41: the Crown FCEV book prints no first edition, so the build start is not a fact Create cannot do
    // without: the form says "Not printed in this book" and the car is saved without a year, never a guessed one.
    expect(bookFormMissing({ makeSelection: "Toyota", model: "Crown", production_start_year: "" })).toBe("");
    expect(bookFormMissing({ makeSelection: "Toyota", model: "", production_start_year: "" })).toBe(
      "Fill in the model before Create, so the book can be put on this car.",
    );
  });

  it("a complete form passes", () => {
    expect(
      bookFormMissing({
        makeSelection: "Toyota",
        model: "Succeed",
        chassis_code: "NHP160V",
        engine_code: "1NZ-FXE",
        production_start_year: "2018",
      }),
    ).toBe("");
  });
});

/**
 * BU-ENG-29 — the owner's 400-page Noah book (`NOAH_OM_JP_M28A81_1_2605.pdf`). The 型式 table's real text is
 * `NOAH_PETROL_2026_SPEC_PAGES`; its back cover (PDF p.400) prints `Printed in Japan 01-2605` — 01 = first edition,
 * 2605 = May 2026 — which the reader answers as first_edition_date 2026-05-01.
 */
const noahIdentify = (over: Partial<IdentifyResult> = {}): IdentifyResult => ({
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

/** The row as the read leaves it: nothing matched, so no run came with the answer — only the book's first edition. */
function noahRow(over: Partial<IdentifyResult> = {}): { row: BatchRow; result: IdentifyResult } {
  const result = noahIdentify(over);
  const row = newRow({ name: "NOAH_OM_JP_M28A81_1_2605.pdf", size: 9 * 1024 * 1024, type: "application/pdf" });
  applyIdentify(row, result);
  return { row, result };
}

const noahInput = (row: BatchRow, result: IdentifyResult, specs: BookSpecs | null): QuickAddInput => ({
  book: row.book!,
  result,
  specs,
  catalog: [],
});

describe("the Noah book one-click adds its car with no form (BU-ENG-29)", () => {
  it("plans the two cars the table prints (MZRA92W FF, MZRA97W 4WD) with the book's own May 2026 build start", () => {
    const { row, result } = noahRow();
    const plan = quickAddPlan(noahInput(row, result, readBookSpecs(NOAH_PETROL_2026_SPEC_PAGES)));

    expect(plan.missing).toEqual([]);
    expect(plan.ok).toBe(true);
    expect(plan.sentence).toBe("");
    // BU-ENG-50: the table's one engine cell spans both codes, so MZRA97W is that engine's 4WD car — both are planned.
    expect(plan.cars).toHaveLength(2);
    expect(plan.cars.map((car) => car.payload.chassis_code)).toEqual(["MZRA92W", "MZRA97W"]);
    expect(plan.cars[0].payload).toMatchObject({
      make: "Toyota",
      model: "Noah",
      chassis_code: "MZRA92W",
      engine_code: "M20A-FKS",
      drivetrain: "FF",
      fuel_category: "Gas",
      production_start_year: 2026,
      production_start_month: 5,
      market: "JP",
    });
    expect(plan.cars[1].payload).toMatchObject({ chassis_code: "MZRA97W", engine_code: "M20A-FKS", drivetrain: "4WD" });
    // BU-ENG-48: every 型式 code the table prints that the catalogue lacks is named, not only the first.
    expect(notInCatalogueReason(row, plan)).toBe("Toyota Noah MZRA92W and MZRA97W are not in your catalogue yet.");
  });

  it("one click creates both cars, places the book on one and the row is Ready", async () => {
    const { row, result } = noahRow();
    const createCar = vi.fn(async (payload: VehicleCatalogCreatePayload) => recordOf(payload));
    const carScope = vi.fn(async () => ({ model: { platform_id: "fam-mzra92w", name: "Toyota Noah" } }));
    const success = vi.fn();

    const outcome = await addCarsForRow(
      row,
      noahInput(row, result, readBookSpecs(NOAH_PETROL_2026_SPEC_PAGES)),
      deps({ catalogue: async () => [], createCar, carScope, toast: { success, error: () => undefined } }),
    );

    expect(createCar).toHaveBeenCalledTimes(2);
    expect(createCar.mock.calls[0][0]).toMatchObject({
      chassis_code: "MZRA92W",
      engine_code: "M20A-FKS",
      production_start_year: 2026,
      production_start_month: 5,
    });
    expect(createCar.mock.calls[1][0]).toMatchObject({ chassis_code: "MZRA97W", drivetrain: "4WD" });
    expect(outcome.created).toHaveLength(2);
    expect(row.placedFamily?.platform_id).toBe("fam-mzra92w");
    expect(row.status).toBe("ready");
    expect(row.engineChoice).toEqual(["M20A-FKS"]);
    expect(success).toHaveBeenCalledWith("Toyota Noah MZRA92W and Toyota Noah MZRA97W are in your catalogue now.");
  });

  it("a book that prints no edition date still offers no one-click, and says the build start is missing", () => {
    const { row } = noahRow({ first_edition_date: null });
    const plan = quickAddPlan(noahInput(row, noahIdentify({ first_edition_date: null }), readBookSpecs(NOAH_PETROL_2026_SPEC_PAGES)));

    expect(plan.ok).toBe(false);
    expect(plan.missing).toContain("build_start");
    expect(plan.sentence).toBe("The book does not print the build start, so Roam can't add this car by itself.");
  });
});

/**
 * BU-ENG-30 — the owner's Town Ace book (`TOWN-ACE_OM_JP_MBZ226_5_2311.pdf`). The 型式 table's real text is
 * `TOWN_ACE_2023_SPEC_PAGE` (PDF p.326); the back page (PDF p.356) prints `2020年 6月22日 初版`, which the client now
 * reads itself (`first_edition_date` 2020-06). No catalogue family matched, so the server sends no run.
 */
const townAceIdentify = (over: Partial<IdentifyResult> = {}): IdentifyResult => ({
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
  year_from: null,
  year_to: null,
  month_from: null,
  month_to: null,
  first_edition_date: "2020-06",
  years_from_printed_date: false,
  fields: {},
  unsure: [],
  message: "This car is not in the catalogue. Add it to the catalogue first, then upload the document.",
  ...over,
});

function townAceRow(over: Partial<IdentifyResult> = {}): { row: BatchRow; result: IdentifyResult } {
  const result = townAceIdentify(over);
  const row = newRow({ name: "TOWN-ACE_OM_JP_MBZ226_5_2311.pdf", size: 12 * 1024 * 1024, type: "application/pdf" });
  applyIdentify(row, result);
  return { row, result };
}

/** The catalogue's own row for this book's car: it spells the model "Townace", the book prints "Town Ace". */
const townace = {
  id: "f1f0d4c2-0d5e-4c43-9c66-0a6f3e4c2b11",
  make: "Toyota",
  model: "Townace",
  chassis_code: "S402M",
  engine_code: "3SZ-VE",
  production_start_year: 2008,
} as unknown as VehicleCatalogRecord;

const townAceInput = (row: BatchRow, result: IdentifyResult, specs: BookSpecs | null): QuickAddInput => ({
  book: row.book!,
  result,
  specs,
  catalog: [townace],
});

describe("the Town Ace book one-click adds every car its table prints (BU-ENG-30/31)", () => {
  it("plans all four whole cars: the carried 2NR-VE, each body, and each row's own drive, June 2020, JP", () => {
    const { row, result } = townAceRow();
    const plan = quickAddPlan(townAceInput(row, result, readBookSpecs([TOWN_ACE_2023_SPEC_PAGE])));

    expect(plan.missing).toEqual([]);
    expect(plan.ok).toBe(true);
    expect(plan.sentence).toBe("");
    expect(plan.cars.map((car) => car.label)).toEqual([
      "Toyota Townace S403M",
      "Toyota Townace S413M",
      "Toyota Townace S403U",
      "Toyota Townace S413U",
    ]);
    // The engine cell is printed once and the body cell once per group: both carry down. The drive is the row's own.
    expect(plan.cars.map((car) => car.payload)).toMatchObject([
      {
        make: "Toyota",
        model: "Townace",
        chassis_code: "S403M",
        engine_code: "2NR-VE",
        body_type: "Van",
        drivetrain: "FR",
        fuel_category: "Gas",
        production_start_year: 2020,
        production_start_month: 6,
        market: "JP",
      },
      {
        make: "Toyota",
        model: "Townace",
        chassis_code: "S413M",
        engine_code: "2NR-VE",
        body_type: "Van",
        drivetrain: "4WD",
        production_start_year: 2020,
        production_start_month: 6,
        market: "JP",
      },
      {
        make: "Toyota",
        model: "Townace",
        chassis_code: "S403U",
        engine_code: "2NR-VE",
        body_type: "Truck",
        drivetrain: "FR",
        production_start_year: 2020,
        production_start_month: 6,
        market: "JP",
      },
      {
        make: "Toyota",
        model: "Townace",
        chassis_code: "S413U",
        engine_code: "2NR-VE",
        body_type: "Truck",
        drivetrain: "4WD",
        production_start_year: 2020,
        production_start_month: 6,
        market: "JP",
      },
    ]);
    // The row says only that the car is missing: the build start is no longer a question.
    expect(notInCatalogueReason(row, plan)).toBe("Toyota Townace S403M, S413M, S403U and S413U are not in your catalogue yet.");
  });

  it("one click creates all four, places the book on the first and the row is Ready", async () => {
    const { row, result } = townAceRow();
    const createCar = vi.fn(async (payload: VehicleCatalogCreatePayload) => recordOf(payload));
    const carScope = vi.fn(async () => ({ model: { platform_id: "fam-townace", name: "Toyota Townace" } }));
    const success = vi.fn();

    const outcome = await addCarsForRow(
      row,
      townAceInput(row, result, readBookSpecs([TOWN_ACE_2023_SPEC_PAGE])),
      deps({ catalogue: async () => [], createCar, carScope, toast: { success, error: () => undefined } }),
    );

    expect(createCar).toHaveBeenCalledTimes(4);
    expect(
      createCar.mock.calls.map(([payload]) => [
        payload.chassis_code,
        payload.engine_code,
        payload.body_type,
        payload.drivetrain,
        payload.production_start_year,
        payload.production_start_month,
        payload.market,
      ]),
    ).toEqual([
      ["S403M", "2NR-VE", "Van", "FR", 2020, 6, "JP"],
      ["S413M", "2NR-VE", "Van", "4WD", 2020, 6, "JP"],
      ["S403U", "2NR-VE", "Truck", "FR", 2020, 6, "JP"],
      ["S413U", "2NR-VE", "Truck", "4WD", 2020, 6, "JP"],
    ]);
    expect(outcome.created).toHaveLength(4);
    expect(outcome.skipped).toHaveLength(0);
    expect(row.placedFamily?.platform_id).toBe("fam-townace");
    expect(row.status).toBe("ready");
    expect(row.engineChoice).toEqual(["2NR-VE"]);
    expect(success).toHaveBeenCalledWith(
      "Toyota Townace S403M, Toyota Townace S413M, Toyota Townace S403U and Toyota Townace S413U are in your catalogue now.",
    );
  });

  it("a car the catalogue already has is skipped; the other three are added", async () => {
    const { row, result } = townAceRow();
    const existing = {
      id: "car-s403m",
      make: "Toyota",
      model: "Townace",
      chassis_code: "S403M",
      engine_code: "2NR-VE",
      production_start_year: 2020,
      production_start_month: 6,
    } as unknown as VehicleCatalogRecord;
    const createCar = vi.fn(async (payload: VehicleCatalogCreatePayload) => recordOf(payload));
    const carScope = vi.fn(async () => ({ model: { platform_id: "fam-townace", name: "Toyota Townace" } }));
    const success = vi.fn();

    const outcome = await addCarsForRow(
      row,
      townAceInput(row, result, readBookSpecs([TOWN_ACE_2023_SPEC_PAGE])),
      deps({ catalogue: async () => [existing], createCar, carScope, toast: { success, error: () => undefined } }),
    );

    expect(createCar).toHaveBeenCalledTimes(3);
    expect(createCar.mock.calls.map(([payload]) => payload.chassis_code)).toEqual(["S413M", "S403U", "S413U"]);
    expect(outcome.skipped.map((record) => record.id)).toEqual(["car-s403m"]);
    expect(row.placedFamily?.platform_id).toBe("fam-townace");
    expect(row.status).toBe("ready");
  });
});

/**
 * BU-ENG-33 — live, 30 Nov: one click on a batch row added the same catalogue car twice, once per newer edition of a
 * book. The two rows below are the real ones; both are the same Town Ace S403M 2NR-VE, and only the book's first
 * edition build start differs (the 2020 book's 2020-06 vs the 2025 edition's 2025-06).
 */
const townace2020 = {
  id: "2d78b2ab-3a63-4097-8a19-4a879df88381",
  make: "Toyota",
  model: "Townace",
  chassis_code: "S403M",
  engine_code: "2NR-VE",
  production_start_year: 2020,
  production_start_month: 6,
  market: "JP",
} as unknown as VehicleCatalogRecord;

/** The twin the 2025 edition created 4 s later: the same car with the newer book's build start. */
const townace2025 = {
  ...townace2020,
  id: "47a96ec1-07f6-46d2-86f2-11b36cf59403",
  production_start_year: 2025,
} as unknown as VehicleCatalogRecord;

/** The payload the 2025 edition's one click / form sends: same car, the newer book's first-edition build start. */
const townace2025Payload = {
  make: "Toyota",
  model: "Townace",
  chassis_code: "S403M",
  engine_code: "2NR-VE",
  production_start_year: 2025,
  production_start_month: 6,
  market: "JP",
} as VehicleCatalogCreatePayload;

/** The four cars the 2020 book's own one click created (the test above), with the 2020 build start they carry. */
function townace2020BookCars(): VehicleCatalogRecord[] {
  const { row, result } = townAceRow();
  const plan = quickAddPlan(townAceInput(row, result, readBookSpecs([TOWN_ACE_2023_SPEC_PAGE])));
  return plan.cars.map((car) => recordOf(car.payload));
}

describe("a newer edition of a book is the same car, never a second row (BU-ENG-33)", () => {
  it("the 2020 car and the 2025 edition's payload are the same car; a different code or engine is not", () => {
    // A different build start is not a different car: the 2025 edition is the same book, printed later.
    expect(sameCatalogueCar(townace2020, townace2025Payload)).toBe(true);
    // The identity facts still separate cars.
    expect(sameCatalogueCar(townace2020, { ...townace2025Payload, chassis_code: "S413M" })).toBe(false);
    expect(sameCatalogueCar(townace2020, { ...townace2025Payload, engine_code: "3SZ-VE" })).toBe(false);
  });

  it("of the live pair, the catalogue's car is the 2020 one, whichever order the rows come in", () => {
    expect(existingCatalogueCar([townace2020, townace2025], townace2025Payload)?.id).toBe(townace2020.id);
    // Never "first in the list": the earliest build start wins in either order.
    expect(existingCatalogueCar([townace2025, townace2020], townace2025Payload)?.id).toBe(townace2020.id);
    // Only the newer row known: that is the car the catalogue has.
    expect(existingCatalogueCar([townace2025], townace2025Payload)?.id).toBe(townace2025.id);
  });

  it("the 2025 edition's one click adds nothing and puts the book on the 2020 car, not its twin", async () => {
    // The live catalogue: the 2020 book's four cars, plus the S403M twin the 2025 edition made before this fix.
    const rows2020 = townace2020BookCars();
    const catalogue = [townace2020, ...rows2020.slice(1), townace2025];
    const { row, result } = townAceRow({ first_edition_date: "2025-06" });
    const createCar = vi.fn(async (payload: VehicleCatalogCreatePayload) => recordOf(payload));
    const carScope = vi.fn(async () => ({ model: { platform_id: "fam-townace", name: "Toyota Townace" } }));
    const success = vi.fn();

    const outcome = await addCarsForRow(
      row,
      townAceInput(row, result, readBookSpecs([TOWN_ACE_2023_SPEC_PAGE])),
      deps({ catalogue: async () => catalogue, createCar, carScope, toast: { success, error: () => undefined } }),
    );

    expect(createCar).not.toHaveBeenCalled();
    expect(outcome.created).toEqual([]);
    // The book goes on the car the catalogue recorded first — the 2020 row, never the 2025 twin.
    expect(outcome.skipped.map((record) => record.id)).toEqual([
      townace2020.id,
      rows2020[1].id,
      rows2020[2].id,
      rows2020[3].id,
    ]);
    expect(carScope).toHaveBeenCalledWith(townace2020.id);
    expect(row.placedFamily?.platform_id).toBe("fam-townace");
    expect(row.status).toBe("ready");
    expect(outcome.message).toContain("already in your catalogue");
    expect(success).toHaveBeenCalledWith(outcome.message);
    // Nothing moved the catalogue's car to the newer edition's build start.
    expect(townace2020.production_start_year).toBe(2020);
  });

  it("the live bug: a catalogue with only the 2020 car takes no second S403M from the 2025 edition", async () => {
    // What the catalogue held before the twin existed — this used to create a second S403M row 4 s later.
    const rows2020 = townace2020BookCars();
    const catalogue = [townace2020, ...rows2020.slice(1)];
    const { row, result } = townAceRow({ first_edition_date: "2025-06" });
    const createCar = vi.fn(async (payload: VehicleCatalogCreatePayload) => recordOf(payload));
    const success = vi.fn();

    const outcome = await addCarsForRow(
      row,
      townAceInput(row, result, readBookSpecs([TOWN_ACE_2023_SPEC_PAGE])),
      deps({ catalogue: async () => catalogue, createCar, toast: { success, error: () => undefined } }),
    );

    expect(createCar).not.toHaveBeenCalled();
    expect(outcome.created).toEqual([]);
    expect(outcome.skipped[0].id).toBe(townace2020.id);
    expect(outcome.message).toContain("already in your catalogue");
  });
});

describe("a car the catalogue really does not have is still created (BU-ENG-33)", () => {
  it("the one-click still adds the book's car when no record matches", async () => {
    // Same make, model and code as the book, a different engine: not this car. The one-click must still work.
    const otherEngine = {
      id: "car-1nz-fe",
      make: "Toyota",
      model: "Succeed",
      chassis_code: "NHP160V",
      engine_code: "1NZ-FE",
      production_start_year: 2018,
    } as unknown as VehicleCatalogRecord;
    const createCar = vi.fn(async (payload: VehicleCatalogCreatePayload) => recordOf(payload));
    const row = succeedRow();

    const outcome = await addCarsForRow(
      row,
      inputFor(row, readBookSpecs([SUCCEED_SPEC])),
      deps({ catalogue: async () => [otherEngine], createCar }),
    );

    expect(createCar).toHaveBeenCalledTimes(1);
    expect(createCar.mock.calls[0][0]).toMatchObject({ chassis_code: "NHP160V", engine_code: "1NZ-FXE" });
    expect(outcome.created).toHaveLength(1);
    expect(outcome.skipped).toEqual([]);
    expect(row.status).toBe("ready");
  });
});

/**
 * BU-ENG-35 — the owner's 2011 Pixis Van book (`pixisvan_201112.pdf`, 268 pages). It prints no 型式 table at all and
 * only the engine family `KF型` (658 cc, turbo and non-turbo), so the Add vehicle form's Create used to stop for a
 * model code and a full engine code the book never prints. The catalogue holds no Pixis Van car, and its badge twin
 * `Daihatsu Hijet` (S331V KF-VE) must never supply the codes.
 */
const pixisIdentify = (over: Partial<IdentifyResult> = {}): IdentifyResult => ({
  make: "Toyota",
  model: "Pixis Van",
  title: "Toyota Pixis Van 2011 owner's manual",
  doc_type: "owners_manual",
  market: "JP",
  country: "Japan",
  printed_date: null,
  page_offset: 2,
  page_count: 268,
  pages: [{ pdf_page: 254, printed_page: 252, reason: "specifications" }],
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
  month_from: null,
  month_to: null,
  first_edition_date: "2011-12",
  years_from_printed_date: false,
  fields: {},
  unsure: [],
  message: "This car is not in the catalogue. Add it to the catalogue first, then upload the document.",
  ...over,
});

/** The row as the read leaves it: no family matched, so its build start is the book's own first edition, Dec 2011.
 * BU-ENG-36: the read passes the book's own specification pages, so its printed `KF` is the row's engine answer. */
function pixisRow(over: Partial<IdentifyResult> = {}): { row: BatchRow; result: IdentifyResult } {
  const result = pixisIdentify(over);
  const row = newRow({ name: "pixisvan_201112.pdf", size: 5 * 1024 * 1024, type: "application/pdf" });
  applyIdentify(row, result, [PIXIS_VAN_2011_SPEC_PAGE, PIXIS_VAN_2011_MEMO_PAGE]);
  return { row, result };
}

/** The later generation: the 2021-12 book, whose 車両仕様 table prints S700M / S710M and the KF engines (BU-ENG-36). */
function pixis2021Row(over: Partial<IdentifyResult> = {}): { row: BatchRow; result: IdentifyResult } {
  const result = pixisIdentify({
    title: "Toyota Pixis Van 2021 owner's manual",
    first_edition_date: "2021-12",
    pages: [{ pdf_page: 407, printed_page: 403, reason: "specifications" }],
    ...over,
  });
  const row = newRow({ name: "pixisvan_202112.pdf", size: 7 * 1024 * 1024, type: "application/pdf" });
  applyIdentify(row, result, [PIXIS_VAN_2021_SPEC_PAGE, PIXIS_VAN_2021_MEMO_PAGE]);
  return { row, result };
}

/** The catalogue's car, as the create route answers it: no model code, engine KF, 658 cc. */
const pixisRecord = (payload: VehicleCatalogCreatePayload): VehicleCatalogRecord =>
  ({
    id: `pixis-${++seq}`,
    make: payload.make,
    model: payload.model,
    chassis_code: payload.chassis_code ?? null,
    engine_code: payload.engine_code ?? null,
    engine_type: payload.engine_type ?? null,
    engine_displacement_cc: payload.engine_displacement_cc ?? null,
    production_start_year: payload.production_start_year,
    production_start_month: payload.production_start_month ?? null,
  }) as unknown as VehicleCatalogRecord;

const spec2011 = () => readBookSpecs([PIXIS_VAN_2011_SPEC_PAGE, PIXIS_VAN_2011_MEMO_PAGE]);
const spec2021 = () => readBookSpecs([PIXIS_VAN_2021_SPEC_PAGE, PIXIS_VAN_2021_MEMO_PAGE]);

/** The form the Add vehicle button opens: the book's own fill, no "this year" default (BU-ENG-28). */
const pixisForm = (row: BatchRow, specs: BookSpecs | null) => {
  const fill = bookCarFill({ book: row.book!, result: null, specs, catalog: [] });
  return { fill, form: { ...emptyForm(), production_start_year: "", ...fill.form } };
};

describe("BU-ENG-36: the Pixis Van book's one click and form carry what the book prints", () => {
  it("(a) one click adds the two KF cars — turbo and non-turbo — 658 cc, market JP, and records them for the book", async () => {
    const { row } = pixisRow();
    const catalogue: VehicleCatalogRecord[] = [];
    const createCar = vi.fn(async (payload: VehicleCatalogCreatePayload) => {
      const record = pixisRecord(payload);
      catalogue.push(record);
      return record;
    });
    const success = vi.fn();

    const outcome = await addCarsForRow(
      row,
      { book: row.book!, result: null, specs: spec2011(), catalog: [] },
      deps({ catalogue: async () => [...catalogue], createCar, toast: { success, error: () => undefined } }),
    );

    expect(outcome.created).toHaveLength(2);
    const payloads = createCar.mock.calls.map((call) => call[0]);
    expect(
      payloads.map((payload) => [payload.engine_type ?? null, payload.engine_code, payload.engine_displacement_cc, payload.market]),
    ).toEqual([
      [null, "KF", 658, "JP"],
      ["Turbo", "KF", 658, "JP"],
    ]);
    // The book prints no model code, so none is invented and the car is still the book's own car.
    expect(payloads.every((payload) => payload.chassis_code === undefined)).toBe(true);
    expect(payloads.every((payload) => payload.market_source === "manual")).toBe(true);
    // The book that added them is stamped on them when it is uploaded (BU-ENG-36).
    expect(row.addedCarIds).toHaveLength(2);
    expect(new Set(row.addedCarIds)).toEqual(new Set(catalogue.map((record) => record.id)));
    expect(row.placedFamily?.platform_id).toBe("fam-nhp160v");
    expect(row.status).toBe("ready");
    expect(outcome.message).toBe("Toyota Pixis Van and Toyota Pixis Van Turbo are in your catalogue now.");
    expect(success).toHaveBeenCalledWith(outcome.message);
  });

  it("(a) the form's Create makes the book's non-turbo car with the book's facts, on 'Toyota Pixis Van'", async () => {
    const { row } = pixisRow();
    const { fill, form } = pixisForm(row, spec2011());
    // The guard no longer stops for the facts the book never prints.
    expect(bookFormMissing(form)).toBe("");

    const catalogue: VehicleCatalogRecord[] = [];
    const createCar = vi.fn(async (payload: VehicleCatalogCreatePayload) => {
      const record = pixisRecord(payload);
      catalogue.push(record);
      return record;
    });
    const carScope = vi.fn(async () => ({ model: { platform_id: "fam-pixis-van", name: "Toyota Pixis Van" } }));
    const success = vi.fn();

    const outcome = await createCarFromBookForm(
      row,
      form,
      fill.market,
      deps({ catalogue: async () => [...catalogue], createCar, carScope, toast: { success, error: () => undefined } }),
      { bookModelCodes: spec2011()?.model_codes ?? [] },
    );

    expect(outcome.blocked).toBe("");
    expect(createCar).toHaveBeenCalledTimes(1);
    const payload = createCar.mock.calls[0][0];
    expect(payload).toMatchObject({
      make: "Toyota",
      model: "Pixis Van",
      engine_code: "KF",
      engine_displacement_cc: 658,
      production_start_year: 2011,
      production_start_month: 12,
      market: "JP",
      market_source: "manual",
    });
    // The model code and the full engine code stay empty: the book never prints them, and no other car supplies them.
    expect(payload.chassis_code).toBeUndefined();
    expect(payload.full_model_code).toBeUndefined();
    // The turbo car is a second Create, from the book's own turbo row.
    const turbo = bookCarFill({ book: row.book!, result: null, specs: spec2011(), catalog: [] }, fill.choices[1].id);
    await createCarFromBookForm(
      row,
      { ...emptyForm(), production_start_year: "", ...turbo.form },
      turbo.market,
      deps({ catalogue: async () => [...catalogue], createCar, carScope, toast: { success: () => undefined, error: () => undefined } }),
      { bookModelCodes: [] },
    );
    expect(createCar).toHaveBeenCalledTimes(2);
    expect(createCar.mock.calls[1][0].engine_type).toBe("Turbo");
    expect(row.addedCarIds).toHaveLength(2);
    // The car's family is the book's make and model (found after the create, like the one-click path).
    expect(row.placedFamily?.platform_id).toBe("fam-pixis-van");
    expect(row.placedFamily?.name).toBe("Toyota Pixis Van");
    expect(row.status).toBe("ready");
    expect(outcome.message).toBe("Toyota Pixis Van is in your catalogue now.");
    expect(success).toHaveBeenCalledWith(outcome.message);
  });

  it("(c) the 2012 book still lands on the 2011 car(s): no third car", async () => {
    const catalogue: VehicleCatalogRecord[] = [];
    const createCar = vi.fn(async (payload: VehicleCatalogCreatePayload) => {
      const record = pixisRecord(payload);
      catalogue.push(record);
      return record;
    });
    const pixisDeps = () =>
      deps({ catalogue: async () => [...catalogue], createCar, toast: { success: () => undefined, error: () => undefined } });

    const first = pixisRow();
    await addCarsForRow(first.row, { book: first.row.book!, result: null, specs: spec2011(), catalog: [] }, pixisDeps());
    expect(catalogue).toHaveLength(2);

    // The 2012 book prints the same car and the same engine; only its own first edition is a year later.
    const second = pixisRow({ first_edition_date: "2012-12", title: "Toyota Pixis Van 2012 owner's manual" });
    const after = await addCarsForRow(
      second.row,
      { book: second.row.book!, result: null, specs: spec2011(), catalog: [...catalogue] },
      pixisDeps(),
    );

    expect(createCar).toHaveBeenCalledTimes(2);
    expect(after.created).toEqual([]);
    expect(after.skipped).toHaveLength(2);
    expect(catalogue).toHaveLength(2);
    expect(second.row.placedFamily?.platform_id).toBe("fam-nhp160v");
    expect(second.row.status).toBe("ready");
  });

  it("the 2012 book's form Create finds the existing car — one Pixis Van row, never two", async () => {
    const catalogue: VehicleCatalogRecord[] = [];
    const createCar = vi.fn(async (payload: VehicleCatalogCreatePayload) => {
      const record = pixisRecord(payload);
      catalogue.push(record);
      return record;
    });
    const carScope = vi.fn(async () => ({ model: { platform_id: "fam-pixis-van", name: "Toyota Pixis Van" } }));
    const pixisDeps = () =>
      deps({ catalogue: async () => [...catalogue], createCar, carScope, toast: { success: () => undefined, error: () => undefined } });

    const first = pixisRow();
    const firstForm = pixisForm(first.row, spec2011());
    await createCarFromBookForm(first.row, firstForm.form, firstForm.fill.market, pixisDeps(), { bookModelCodes: [] });
    expect(catalogue).toHaveLength(1);

    const second = pixisRow({ first_edition_date: "2012-12", title: "Toyota Pixis Van 2012 owner's manual" });
    const secondForm = pixisForm(second.row, spec2011());
    const after = await createCarFromBookForm(second.row, secondForm.form, secondForm.fill.market, pixisDeps(), { bookModelCodes: [] });

    expect(createCar).toHaveBeenCalledTimes(1);
    expect(after.created).toBeNull();
    expect(after.existing?.id).toBe(catalogue[0].id);
    expect(after.message).toBe("Toyota Pixis Van is already in your catalogue.");
    expect(second.row.placedFamily?.platform_id).toBe("fam-pixis-van");
    expect(second.row.status).toBe("ready");
    expect(catalogue).toHaveLength(1);
  });

  it("(b) the 2021-12 book never matches the no-code 2011 car; it gets its four printed cars", () => {
    const noCode2011 = {
      id: "pixis-2011",
      make: "Toyota",
      model: "Pixis Van",
      chassis_code: null,
      engine_code: "KF",
      engine_type: null,
      production_start_year: 2011,
      production_start_month: 12,
      production_end_year: null,
    } as unknown as VehicleCatalogRecord;
    const { row } = pixis2021Row();
    const specs = spec2021();
    const plan = quickAddPlan({ book: row.book!, result: null, specs, catalog: [noCode2011] });

    expect(plan.ok).toBe(true);
    expect(
      plan.cars.map((car) => [
        car.payload.chassis_code,
        car.payload.engine_code,
        car.payload.engine_type ?? null,
        car.payload.engine_displacement_cc,
        car.payload.drivetrain ?? null,
        car.payload.production_start_year,
        car.payload.production_start_month,
        car.payload.market,
      ]),
    ).toEqual([
      ["S700M", "KF-VE", null, 658, "FR", 2021, 12, "JP"],
      ["S700M", "KF-VET", "Turbo", 658, "FR", 2021, 12, "JP"],
      ["S710M", "KF-VE", null, 658, "4WD", 2021, 12, "JP"],
      ["S710M", "KF-VET", "Turbo", 658, "4WD", 2021, 12, "JP"],
    ]);
    // BU-ENG-37: the four rows are four cars. No car is the engine family `KF`, and no payload is a twin of another.
    expect(plan.cars.some((car) => car.payload.engine_code === "KF")).toBe(false);
    expect(new Set(plan.cars.map((car) => `${car.payload.chassis_code}:${car.payload.engine_code}`)).size).toBe(4);
    // The 2011 code-less car is never the 2021 book's car; the book prints codes and gets its own cars by them.
    for (const car of plan.cars) {
      expect(sameCatalogueCar(noCode2011, car.payload, specs?.model_codes)).toBe(false);
      expect(existingCatalogueCar([noCode2011], car.payload, specs?.model_codes)).toBeUndefined();
    }
    // The two cars of one model code are told apart by the engine the book prints on their rows.
    expect(plan.cars.map((car) => car.label)).toEqual([
      "Toyota Pixis Van S700M KF-VE",
      "Toyota Pixis Van S700M KF-VET",
      "Toyota Pixis Van S710M KF-VE",
      "Toyota Pixis Van S710M KF-VET",
    ]);
  });

  it("(b) the 2021-12 one click adds all four cars beside the 2011 car, and the row is Ready", async () => {
    const noCode2011 = {
      id: "pixis-2011",
      make: "Toyota",
      model: "Pixis Van",
      chassis_code: null,
      engine_code: "KF",
      engine_type: null,
      production_start_year: 2011,
      production_start_month: 12,
    } as unknown as VehicleCatalogRecord;
    const catalogue: VehicleCatalogRecord[] = [noCode2011];
    const createCar = vi.fn(async (payload: VehicleCatalogCreatePayload) => {
      const record = pixisRecord(payload);
      catalogue.push(record);
      return record;
    });
    const closeCar = vi.fn(async () => undefined);
    const { row } = pixis2021Row();

    const outcome = await addCarsForRow(
      row,
      { book: row.book!, result: null, specs: spec2021(), catalog: [...catalogue] },
      deps({ catalogue: async () => [...catalogue], createCar, closeCar, toast: { success: () => undefined, error: () => undefined } }),
    );

    expect(outcome.created).toHaveLength(4);
    expect(createCar.mock.calls.map((call) => [call[0].chassis_code, call[0].engine_code])).toEqual([
      ["S700M", "KF-VE"],
      ["S700M", "KF-VET"],
      ["S710M", "KF-VE"],
      ["S710M", "KF-VET"],
    ]);
    expect(catalogue).toHaveLength(5);
    // The later generation's first book proves the older car's end: the month before 2021-12.
    expect(closeCar).toHaveBeenCalledTimes(1);
    expect(closeCar).toHaveBeenCalledWith("pixis-2011", 2021, 11);
    expect(row.status).toBe("ready");
  });

  it("(b) the 2021-12 form offers the four printed cars, and Create makes each one — never the code-less 2011 car", async () => {
    const noCode2011 = {
      id: "pixis-2011",
      make: "Toyota",
      model: "Pixis Van",
      chassis_code: null,
      engine_code: "KF",
      engine_type: null,
      production_start_year: 2011,
      production_start_month: 12,
    } as unknown as VehicleCatalogRecord;
    const catalogue: VehicleCatalogRecord[] = [noCode2011];
    const createCar = vi.fn(async (payload: VehicleCatalogCreatePayload) => {
      const record = pixisRecord(payload);
      catalogue.push(record);
      return record;
    });
    const carScope = vi.fn(async () => ({ model: { platform_id: "fam-pixis-van", name: "Toyota Pixis Van" } }));
    const pixisDeps = () =>
      deps({ catalogue: async () => [...catalogue], createCar, carScope, toast: { success: () => undefined, error: () => undefined } });
    const { row } = pixis2021Row();
    const specs = spec2021();
    const { fill, form } = pixisForm(row, specs);
    // A table that prints four cars offers four choices; the form is not filled with one of them (BU-ENG-20).
    expect(fill.view.choices).toHaveLength(4);
    expect(form.chassis_code).toBe("");
    expect(form.engine_code).toBe("");

    for (const choice of fill.choices) {
      const picked = bookCarFill({ book: row.book!, result: null, specs, catalog: [] }, choice.id);
      const outcome = await createCarFromBookForm(row, { ...emptyForm(), production_start_year: "", ...picked.form }, picked.market, pixisDeps(), {
        bookModelCodes: specs?.model_codes ?? [],
      });
      expect(outcome.blocked).toBe("");
    }

    expect(createCar).toHaveBeenCalledTimes(4);
    expect(createCar.mock.calls.map((call) => [call[0].chassis_code, call[0].engine_code, call[0].engine_type ?? null])).toEqual([
      ["S700M", "KF-VE", null],
      ["S700M", "KF-VET", "Turbo"],
      ["S710M", "KF-VE", null],
      ["S710M", "KF-VET", "Turbo"],
    ]);
    // The 2011 car is not one of them: no create was the code-less car, and the catalogue holds the five rows.
    expect(createCar.mock.calls.some((call) => !call[0].chassis_code)).toBe(false);
    expect(catalogue).toHaveLength(5);
    expect(row.status).toBe("ready");

    // With the code cleared, the form asks for the pick instead of silently using the code-less car.
    const cleared = await createCarFromBookForm(
      row,
      { ...form, chassis_code: "" },
      fill.market,
      pixisDeps(),
      { bookModelCodes: specs?.model_codes ?? [] },
    );
    expect(cleared.blocked).toContain("model codes");
    expect(createCar).toHaveBeenCalledTimes(4);
  });

  it("(d) the 2011 book still saves engine_codes [KF], and the upload start sends it", () => {
    const { row } = pixisRow();
    expect(row.book?.engine_codes).toEqual(["KF"]);
    expect(row.engineChoice).toEqual(["KF"]);
    expect(uploadEngineCodes(row)).toEqual(["KF"]);
    // The one-click path settles the same answer.
    const played = pixis2021Row({ engine_codes: [] }).row;
    expect(played.engineChoice).toEqual(["KF-VE", "KF-VET"]);
    const start = buildUploadStart({
      found: pixisIdentify({ engine_codes: ["KF"] }),
      targets: [{ platform_id: "fam-pixis-van", name: "Toyota Pixis Van", label: null, make: "Toyota", model: "Pixis Van", years: [] }],
      presetPlatformId: "fam-pixis-van",
      market: "JP",
      docType: "owners_manual",
      title: "Toyota Pixis Van owner's manual",
      sha256: "a".repeat(64),
      pageCount: 268,
      fileBytes: 1024,
      pdfPages: [3, 254],
      offset: 2,
      engineCodes: uploadEngineCodes(row),
      addedCarIds: row.addedCarIds,
      country: "Japan",
    });
    expect(start.engine_codes).toEqual(["KF"]);
  });

  it("(d) a 2021+ book saves engine_codes [KF-VE, KF-VET], exactly as its table prints them", () => {
    const { row } = pixis2021Row({ engine_codes: [] });
    expect(row.book?.engine_codes).toEqual(["KF-VE", "KF-VET"]);
    expect(row.engineChoice).toEqual(["KF-VE", "KF-VET"]);
    expect(uploadEngineCodes(row)).toEqual(["KF-VE", "KF-VET"]);
    const start = buildUploadStart({
      found: pixisIdentify({ engine_codes: [], title: "Toyota Pixis Van 2021 owner's manual" }),
      targets: [{ platform_id: "fam-pixis-van", name: "Toyota Pixis Van", label: null, make: "Toyota", model: "Pixis Van", years: [] }],
      presetPlatformId: "fam-pixis-van",
      market: "JP",
      docType: "owners_manual",
      title: "Toyota Pixis Van owner's manual",
      sha256: "a".repeat(64),
      pageCount: 440,
      fileBytes: 1024,
      pdfPages: [3, 407],
      offset: 2,
      engineCodes: uploadEngineCodes(row),
      addedCarIds: row.addedCarIds,
      country: "Japan",
    });
    expect(start.engine_codes).toEqual(["KF-VE", "KF-VET"]);
  });

  it("a turbo and a non-turbo car are two cars; the same book twice is one", () => {
    const nonTurbo = {
      id: "pixis-non-turbo",
      make: "Toyota",
      model: "Pixis Van",
      engine_code: "KF",
      engine_type: null,
    } as unknown as VehicleCatalogRecord;
    const turbo = { ...nonTurbo, id: "pixis-turbo", engine_type: "Turbo" } as unknown as VehicleCatalogRecord;
    const wantTurbo = { make: "Toyota", model: "Pixis Van", engine_code: "KF", engine_type: "Turbo", production_start_year: 2011 };
    const wantNonTurbo = { ...wantTurbo, engine_type: undefined };
    // No model code, so the turbo word is the only fact that tells the book's two cars apart.
    expect(sameCatalogueCar(nonTurbo, wantTurbo)).toBe(false);
    expect(sameCatalogueCar(turbo, wantNonTurbo)).toBe(false);
    expect(sameCatalogueCar(nonTurbo, wantNonTurbo)).toBe(true);
    expect(sameCatalogueCar(turbo, wantTurbo)).toBe(true);
    // A car the book gives a 型式 code is told apart by its code, exactly as before (BU-ENG-33).
    expect(
      sameCatalogueCar(
        { id: "a", make: "Toyota", model: "Succeed", chassis_code: "NHP160V", engine_code: "1NZ-FXE", engine_type: "Turbo" } as unknown as VehicleCatalogRecord,
        { make: "Toyota", model: "Succeed", chassis_code: "NHP160V", engine_code: "1NZ-FXE", production_start_year: 2018 },
      ),
    ).toBe(true);
    // (b) a book that prints codes never matches the code-less car (BU-ENG-36).
    expect(sameCatalogueCar(nonTurbo, wantNonTurbo, ["S700M", "S710M"])).toBe(false);
  });
});

/**
 * BU-ENG-60 — the plug-in RAV4's two names, with the real 車両仕様 tables of the owner's live books:
 * `Toyota RAV4 PHV 2020 owner's manual` (PDF p. 476 = printed p. 474) and `Toyota RAV4 2022 owner's manual`
 * (PDF p. 500 = printed p. 498). Both print the one car: 型式 AXAP54, A25A-FXS (2.5 L petrol), 4WD, plug-in.
 */
const RAV4_PHV_2020_SPEC = page(
  "474 9-1. 仕様一覧 車両仕様 名称 型式 エンジン 電動機型式 駆動方式 フロント リヤ RAV4 PHV AXAP54 A25A-FXS （2.5L ガソリン） 5NM 4NM 4WD（4 輪駆動）",
  476,
);
const RAV4_2022_SPEC = page(
  "498 9-1. 仕様一覧 車両仕様 名称 型式 エンジン 電動機型式 駆動方式 フロント リヤ RAV4 AXAP54 A25A-FXS （2.5L ガソリン） 5NM 4NM 4WD（4 輪駆動）",
  500,
);

/** The catalogue's live plug-in RAV4, as the 2020 PHV book created it: model `RAV4 PHV`, start 2020-06. */
const rav4PhvCar = {
  id: "rav4-phv-2020",
  make: "Toyota",
  model: "RAV4 PHV",
  chassis_code: "AXAP54",
  engine_code: "A25A-FXS",
  production_start_year: 2020,
  production_start_month: 6,
  platform_id: "fam-axap54",
} as unknown as VehicleCatalogRecord;

/** The copy the 2022 book made: model `RAV4`, start 2022-10 (its edition, not the car's). */
const rav4CopyCar = { ...rav4PhvCar, id: "rav4-2022", model: "RAV4", production_start_year: 2022, production_start_month: 10 } as VehicleCatalogRecord;

const rav4Identify = (model: string, over: Partial<IdentifyResult> = {}): IdentifyResult => ({
  ...succeedIdentify(),
  model,
  title: `Toyota ${model} owner's manual`,
  market: "JP",
  country: "Japan",
  year_from: 2020,
  month_from: 6,
  families: [{
    platform_id: "fam-axap54",
    name: "Toyota RAV4",
    label: null,
    make: "Toyota",
    model: "RAV4",
    years: [{ from: 2019, to: 2025 }],
  }],
  match_problem: null,
  ...over,
});

function rav4Row(model: string, over: Partial<IdentifyResult> = {}): BatchRow {
  const row = newRow({ name: `rav4_${model.replace(/\s+/g, "_")}.pdf`, size: 9 * 1024 * 1024, type: "application/pdf" });
  applyIdentify(row, rav4Identify(model, over), [{ pdf_page: model === "RAV4 PHV" ? 476 : 500, text: model === "RAV4 PHV" ? RAV4_PHV_2020_SPEC.text : RAV4_2022_SPEC.text }]);
  return row;
}

const rav4Deps = (catalog: VehicleCatalogRecord[], over: Partial<QuickAddDeps> = {}): QuickAddDeps =>
  deps({
    catalogue: async () => catalog,
    catalogueFresh: async () => catalog,
    carScope: async () => ({ model: { platform_id: "fam-axap54", name: "Toyota RAV4" } }),
    ...over,
  });

describe("BU-ENG-60: the plug-in RAV4 is one car whatever name the book uses", () => {
  const want2022 = {
    make: "Toyota",
    model: "RAV4",
    chassis_code: "AXAP54",
    engine_code: "A25A-FXS",
    production_start_year: 2022,
    production_start_month: 10,
  };
  const wantPhv = { ...want2022, model: "RAV4 PHV", production_start_year: 2020, production_start_month: 6 };

  it("the 2022 book's car is the catalogue's PHV car (make + 型式 + engine, not the name)", () => {
    expect(existingCatalogueCar([rav4PhvCar], want2022)?.id).toBe(rav4PhvCar.id);
    // The other order: the PHV book's car is the copy the 2022 book made.
    expect(existingCatalogueCar([rav4CopyCar], wantPhv)?.id).toBe(rav4CopyCar.id);
    // Both rows in the catalogue: the car's own first start wins, whichever order the list is in.
    expect(existingCatalogueCar([rav4PhvCar, rav4CopyCar], want2022)?.id).toBe(rav4PhvCar.id);
    expect(existingCatalogueCar([rav4CopyCar, rav4PhvCar], want2022)?.id).toBe(rav4PhvCar.id);
    // A different engine or 型式 is not the same car.
    expect(existingCatalogueCar([{ ...rav4PhvCar, engine_code: "M20A-FKS" } as VehicleCatalogRecord], want2022)).toBeUndefined();
    expect(existingCatalogueCar([{ ...rav4PhvCar, chassis_code: "AXAH54" } as VehicleCatalogRecord], want2022)).toBeUndefined();
    // And a car with no engine code cannot be proved the book's car.
    expect(existingCatalogueCar([{ ...rav4PhvCar, engine_code: null } as unknown as VehicleCatalogRecord], want2022)).toBeUndefined();
  });

  it("the 2022 book after the PHV book makes no second car", async () => {
    const row = rav4Row("RAV4", { year_from: 2022, month_from: 10 });
    const createCar = vi.fn(async (payload: VehicleCatalogCreatePayload) => recordOf(payload));

    const outcome = await addCarsForRow(
      row,
      { book: row.book!, result: null, specs: readBookSpecs([RAV4_2022_SPEC]), catalog: [rav4PhvCar] },
      rav4Deps([rav4PhvCar], { createCar }),
    );

    expect(createCar).not.toHaveBeenCalled();
    expect(outcome.skipped.map((car) => car.id)).toEqual([rav4PhvCar.id]);
    expect(row.placedFamily?.platform_id).toBe("fam-axap54");
    expect(row.status).toBe("ready");
    expect(outcome.message).toBe("Toyota RAV4 AXAP54 is already in your catalogue.");
  });

  it("the PHV book after the 2022 book makes no second car", async () => {
    const row = rav4Row("RAV4 PHV", { year_from: 2020, month_from: 6 });
    const createCar = vi.fn(async (payload: VehicleCatalogCreatePayload) => recordOf(payload));

    const outcome = await addCarsForRow(
      row,
      { book: row.book!, result: null, specs: readBookSpecs([RAV4_PHV_2020_SPEC]), catalog: [rav4CopyCar] },
      rav4Deps([rav4CopyCar], { createCar }),
    );

    expect(createCar).not.toHaveBeenCalled();
    expect(outcome.skipped.map((car) => car.id)).toEqual([rav4CopyCar.id]);
    expect(row.placedFamily?.platform_id).toBe("fam-axap54");
    expect(outcome.message).toBe("Toyota RAV4 PHV AXAP54 is already in your catalogue.");
  });
});

/**
 * BU-ENG-61 — a Ready row's 型式 table prints a code the catalogue lacks (AXAH52), with the real page of
 * `Toyota RAV4 2020 owner's manual` (PDF p. 398 = printed p. 396): AXAH52 FF, AXAH54 4WD, one engine A25A-FXS.
 */
const RAV4_HYBRID_2020_SPEC = page(
  "396 8-1. 仕様一覧 車両仕様 名称 型式 エンジン 電動機型式 駆動方式 フロント リヤ RAV4 AXAH52 A25A-FXS （2.5L ガソリン） 3NM  FF（前輪駆動） AXAH54 4NM 4WD（4 輪駆動）",
  398,
);

const rav4Axah54 = {
  id: "rav4-axah54",
  make: "Toyota",
  model: "RAV4",
  chassis_code: "AXAH54",
  engine_code: "A25A-FXS",
  drivetrain: "AWD",
  production_start_year: 2019,
  production_start_month: 4,
  platform_id: "fam-axah54",
} as unknown as VehicleCatalogRecord;

function rav4HybridRow(): BatchRow {
  const row = newRow({ name: "rav4_hybrid_2020.pdf", size: 13 * 1024 * 1024, type: "application/pdf" });
  applyIdentify(row, rav4Identify("RAV4", {
    year_from: 2020,
    month_from: 8,
    families: [{
      platform_id: "fam-axah54",
      name: "Toyota RAV4",
      label: null,
      make: "Toyota",
      model: "RAV4",
      years: [{ from: 2019, to: 2025 }],
    }],
  }), [{ pdf_page: 398, text: RAV4_HYBRID_2020_SPEC.text }]);
  return row;
}

describe("BU-ENG-61: a Ready row offers the printed cars the catalogue lacks", () => {
  it("names AXAH52 and adds exactly that car, never AXAH54 again", async () => {
    const row = rav4HybridRow();
    const input: QuickAddInput = { book: row.book!, result: null, specs: readBookSpecs([RAV4_HYBRID_2020_SPEC]), catalog: [rav4Axah54] };
    const plan = quickAddPlan(input);

    expect(plan.missingCodes).toEqual(["AXAH52"]);
    expect(plan.missingCars.map((car) => car.payload.chassis_code)).toEqual(["AXAH52"]);
    expect(missingCarsLabel(plan.missingCodes)).toBe("Add the missing cars (AXAH52)");

    const createCar = vi.fn(async (payload: VehicleCatalogCreatePayload) => recordOf(payload));
    const outcome = await addMissingCarsForRow(row, input, rav4Deps([rav4Axah54], {
      createCar,
      carScope: async () => ({ model: { platform_id: "fam-axah54", name: "Toyota RAV4" } }),
    }));

    expect(createCar).toHaveBeenCalledTimes(1);
    const payload = createCar.mock.calls[0][0];
    expect(payload).toMatchObject({
      make: "Toyota",
      model: "RAV4",
      chassis_code: "AXAH52",
      engine_code: "A25A-FXS",
      drivetrain: "FF",
      fuel_category: "Hybrid",
      market: "JP",
      market_source: "manual",
    });
    expect(payload.market_evidence).toContain("AXAH52");
    expect(payload.market_evidence).toContain("p. 398");
    // One car, and the book stays Ready on the family it was already on.
    expect(outcome.created).toHaveLength(1);
    expect(outcome.skipped).toEqual([]);
    expect(row.placedFamily?.platform_id).toBe("fam-axah54");
    expect(row.status).toBe("ready");
  });

  it("offers nothing when the catalogue has every code the book prints", () => {
    const row = rav4HybridRow();
    const axah52 = { ...rav4Axah54, id: "rav4-axah52", chassis_code: "AXAH52", drivetrain: "FF" } as VehicleCatalogRecord;
    const plan = quickAddPlan({ book: row.book!, result: null, specs: readBookSpecs([RAV4_HYBRID_2020_SPEC]), catalog: [rav4Axah54, axah52] });
    expect(plan.missingCodes).toEqual([]);
    expect(plan.missingCars).toEqual([]);
  });

  it("names every missing code once, in the book's own spelling", () => {
    expect(missingCarsLabel(["AXAH52", "ACA36W"])).toBe("Add the missing cars (AXAH52, ACA36W)");
    expect(missingCarsLabel(["AXAH52", "axah52", " "])).toBe("Add the missing cars (AXAH52)");
  });
});
