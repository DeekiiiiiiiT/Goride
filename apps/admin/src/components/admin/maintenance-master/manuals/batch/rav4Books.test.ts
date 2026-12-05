/**
 * BU-ENG-62 — the 2013 / 2016 RAV4 型式 table prints both model codes side by side in one cell, then the one engine,
 * then the two drives in the same order (rav4_201312.pdf PDF p.459 / printed p.457). Read in text order, ACA31W printed
 * nothing and ACA36W took the 4WD word. By place on the page ACA31W is the 4WD car and ACA36W the FF one.
 */
import { describe, expect, it } from "vitest";
import type { VehicleCatalogRecord } from "../../../../../types/vehicleCatalog";
import { CROWN_2012_GRS_SPEC_PAGE, MARK_X_2013_SPEC_PAGE, PROBOX_2018_SPEC_PAGE, RAIZE_2021_SPEC_PAGES, RAV4_2013_SPEC_PAGE } from "../bookFixtures";
import { readBookSpecs } from "./bookCar";
import { missingCodeForm, quickAddPlan } from "./quickAddCar";
import type { RowBook } from "./rowStatus";

describe("BU-ENG-62 — side-by-side model codes take their drives by order", () => {
  it("the 2013 RAV4 table gives ACA31W 4WD and ACA36W FF, both 2AZ-FE 2.4 L petrol", () => {
    const specs = readBookSpecs([RAV4_2013_SPEC_PAGE]);
    expect(specs?.model_codes).toEqual(["ACA31W", "ACA36W"]);
    expect(specs?.variants.map((one) => [one.chassis_code, one.engine_code, one.drivetrain, one.engine_displacement_l])).toEqual([
      ["ACA31W", "2AZ-FE", "4WD", 2.4],
      ["ACA36W", "2AZ-FE", "FF", 2.4],
    ]);
    expect(specs?.variants.every((one) => one.fuel_type === "Petrol")).toBe(true);
  });

  it("tables that print each code on its own row read exactly as before", () => {
    expect(readBookSpecs(RAIZE_2021_SPEC_PAGES)?.variants.map((one) => [one.chassis_code, one.drivetrain])).toEqual([
      ["A200A", "FF"],
      ["A210A", "4WD"],
    ]);
    expect(readBookSpecs([CROWN_2012_GRS_SPEC_PAGE])?.variants.map((one) => [one.chassis_code, one.engine_code, one.drivetrain])).toEqual([
      ["GRS210", "4GR-FSE", "FR"],
      ["GRS211", "4GR-FSE", "4WD"],
      ["GRS214", "2GR-FSE", "FR"],
    ]);
  });
});

/**
 * BU-ENG-67 — the Mark X's `GRX130 4GR-FSE（2.5L ガソリン） FR GRX135 4WD GRX133 2GR-FSE（3.5L ガソリン） FR`: the engine
 * cell spans GRX130 and GRX135, so GRX135 is the 2.5 L 4WD car. The owner's "Add the missing cars (GRX135, GRX133)"
 * did nothing: GRX135 was never a car, so the button opened the form on GRX130, which the catalogue already has.
 */
describe("BU-ENG-67 — a drive-only row under a row with its own engine and other drive is that engine's car", () => {
  const catalog = [
    { id: "c1", make: "Toyota", model: "Mark X", chassis_code: "GRX130", engine_code: "4GR-FSE", drivetrain: "2WD", production_start_year: 2009, production_end_year: 2019 },
  ] as unknown as VehicleCatalogRecord[];
  const book = { source: "read", make: "Toyota", model: "Mark X", title: "Toyota Mark X 2013 owner's manual", year_from: 2009, year_to: 2019, market: "JP" } as unknown as RowBook;

  it("reads GRX135 as 4GR-FSE 2.5 L 4WD; GRX130 and GRX133 as printed", () => {
    expect(readBookSpecs([MARK_X_2013_SPEC_PAGE])?.variants.map((one) => [one.chassis_code, one.engine_code, one.drivetrain, one.engine_displacement_l])).toEqual([
      ["GRX130", "4GR-FSE", "FR", 2.5],
      ["GRX135", "4GR-FSE", "4WD", 2.5],
      ["GRX133", "2GR-FSE", "FR", 3.5],
    ]);
  });

  it("the Crown's GRS211 is its 4GR-FSE 4WD car the same way; the Probox's NCP165V (no drive above it) still gets none", () => {
    expect(readBookSpecs([CROWN_2012_GRS_SPEC_PAGE])?.variants.map((one) => [one.chassis_code, one.engine_code, one.drivetrain])).toEqual([
      ["GRS210", "4GR-FSE", "FR"],
      ["GRS211", "4GR-FSE", "4WD"],
      ["GRS214", "2GR-FSE", "FR"],
    ]);
    expect(readBookSpecs([PROBOX_2018_SPEC_PAGE])?.variants.some((one) => one.chassis_code === "NCP165V")).toBe(false);
  });

  it("one click adds both missing cars, and the form for a missing code is never the catalogue's GRX130", () => {
    const plan = quickAddPlan({ book, result: null, specs: readBookSpecs([MARK_X_2013_SPEC_PAGE]), catalog });
    expect(plan.missingCodes).toEqual(["GRX135", "GRX133"]);
    expect(plan.missingCars.map((car) => [car.payload.chassis_code, car.payload.engine_code, car.payload.drivetrain])).toEqual([
      ["GRX135", "4GR-FSE", "4WD"],
      ["GRX133", "2GR-FSE", "FR"],
    ]);
    const form = missingCodeForm(plan, { model: "Mark X", chassis_code: "GRX130", engine_code: "4GR-FSE" }, "GRX135");
    expect([form.chassis_code, form.engine_code, form.drivetrain]).toEqual(["GRX135", "4GR-FSE", "4WD"]);
  });

  it("a missing code the book prints no row for opens on that code with the engine left for the owner", () => {
    const plan = quickAddPlan({ book, result: null, specs: readBookSpecs([MARK_X_2013_SPEC_PAGE]), catalog });
    const form = missingCodeForm(plan, { model: "Mark X", chassis_code: "GRX130", engine_code: "4GR-FSE", drivetrain: "FR" }, "GRX139");
    expect([form.chassis_code, form.engine_code, form.drivetrain, form.model]).toEqual(["GRX139", "", "", "Mark X"]);
  });
});
