/**
 * BU-ENG-74 round 4 (2 Dec) — the misreads the Land Cruiser 250 / Noah / Probox / Pixis Van checks showed.
 * Page texts are the owner's books read with pdf.js (only the stored pages the model check reads); catalogue rows are
 * the live cars. Each test fails without its fix (74-18 Noah, 74-19 Pixis Van, 74-20 Probox).
 */
import { describe, expect, it } from "vitest";
import type { VehicleCatalogRecord } from "../../../../../types/vehicleCatalog";
import { bookPowertrainOf } from "../identifyFile";
import pages from "./__fixtures__/bookCarsRound4Pages.json";
import { modelBookFor } from "./modelBookCheck";

const car = (over: Record<string, unknown>): VehicleCatalogRecord =>
  ({ make: "Toyota", status: "active", merged_into_id: null, market: "JP", ...over }) as unknown as VehicleCatalogRecord;
const book = (model: string, year: number, month: number | null, bookPages: Array<{ pdf_page: number }>) =>
  ({ id: model, make: "Toyota", model, title: model, doc_type: "owners_manual", market: "JP", year_from: year, month_from: month, page_count: 600, pages: bookPages.map((p) => p.pdf_page), model_codes: null }) as never;
const notComplete = (lines: Array<{ kind: string }>) => lines.filter((l) => l.kind !== "complete");

describe("BU-ENG-74 round 4", () => {
  it("74-18 Noah: the HEV book's maintenance pages (stop the hybrid system) make ZWR92W / ZWR96W hybrids, not petrol", () => {
    expect(bookPowertrainOf(pages.noahHev)?.kind).toBe("hev");
    const one = modelBookFor(book("Noah", 2022, null, pages.noahHev), pages.noahHev, []);
    const added = one.list.lines.filter((l) => l.kind === "new").map((l) => ("car" in l ? l.car.payload : null));
    expect(added.map((p) => `${p?.chassis_code} ${p?.fuel_category}`)).toEqual(["ZWR92W Hybrid", "ZWR96W Hybrid"]);
  });

  it("74-21 Sienta: the 2022 HEV book's `駆動機型式` column makes MXPL15G a hybrid, not petrol", () => {
    const mxpl10g = car({ id: "s10", model: "Sienta", chassis_code: "MXPL10G", engine_code: "M15A-FXE", powertrain: "hev", fuel_category: "Hybrid", drivetrain: "FF", production_start_year: 2022, production_start_month: 7 });
    const one = modelBookFor(book("Sienta", 2022, 7, pages.sienta2022), pages.sienta2022, [mxpl10g]);
    const added = one.list.lines.filter((l) => l.kind === "new").map((l) => ("car" in l ? l.car.payload : null));
    expect(added.map((p) => `${p?.chassis_code} ${p?.fuel_category} ${p?.drivetrain}`)).toEqual(["MXPL15G Hybrid 4WD"]);
  });

  it("74-19 Pixis Van: a car with no 型式 of its own is never made Turbo by the Dec 2011 book", () => {
    const plain = car({ id: "4412b252-7ed9-4b4d-adb7-b83c3543f910", model: "Pixis Van", chassis_code: null, engine_code: "KF", powertrain: "ice", fuel_category: "Gas", fuel_type: "Petrol", engine_type: null, drivetrain: "FR", transmission: "5MT", production_start_year: 2011, production_start_month: 12, production_end_year: 2021, production_end_month: 11 });
    const one = modelBookFor(book("Pixis Van", 2011, 12, pages.pixis2011), pages.pixis2011, [plain]);
    expect(one.list.lines.flatMap((l) => ("facts" in l ? l.facts : [])).filter((f) => /turbo/i.test(f.to))).toEqual([]);
  });

  it("74-19 Pixis Van BEV: an electric car never gets a hybrid gearbox", () => {
    const bev = car({ id: "5afcdd0f-05e6-4bc4-af3c-5bec769b8640", model: "Pixis Van (BEV)", chassis_code: "S781M", engine_code: "1CG", powertrain: "bev", fuel_category: "Electric", fuel_type: "Electric", drivetrain: "FR", transmission: null, production_start_year: 2026, production_start_month: 2 });
    const one = modelBookFor(book("Pixis Van (BEV)", 2026, 2, pages.pixisBev), pages.pixisBev, [bev]);
    expect(one.list.lines.flatMap((l) => ("facts" in l ? l.facts : [])).filter((f) => f.key === "transmission")).toEqual([]);
  });

  it("74-20 Probox: the June 2010 table pdf.js joins out of order adds no car and fills nothing; it still saves its codes", () => {
    const ncp50v = car({ id: "f09be94a-4126-4bed-a649-c2d72636a23c", model: "Probox", chassis_code: "NCP50V", engine_code: "2NZ-FE", powertrain: "ice", fuel_category: "Gas", drivetrain: "2WD", transmission: "4AT / MT", production_start_year: 2002, production_start_month: 7, production_end_year: 2014, production_end_month: 8 });
    const one = modelBookFor(book("Probox", 2010, 6, pages.probox2010), pages.probox2010, [ncp50v]);
    expect(notComplete(one.list.lines)).toEqual([]);
    expect(one.list.bookCodes).toEqual(["NCP58G", "NCP59G", "NCP50V", "NCP55V", "NCP51V", "NCP52V"]);
  });
});
