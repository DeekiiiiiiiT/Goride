import { describe, expect, it } from "vitest";
import { pickBookEngine, type IdentifyResult } from "../manualsApi";
import { engineChoiceLabel, engineWords } from "./engineWords";
import { applyIdentify, newRow, rowEngineLabel } from "./rowStatus";
import { addFiles } from "./batchFiles";

// The C-HR's own engines as the server now offers them (size + fuel from vehicle_catalog).
const chr = [
  { code: "2ZR-FXE", type: "Hybrid", cars: 3, litres: 1.8, fuel: "Hybrid(petrol)" },
  { code: "8NR-FTS", type: "Turbo", cars: 1, litres: 1.2, fuel: "Petrol" },
  { code: "M20A-FXS", type: "Hybrid (2.0L)", cars: 1, litres: 2, fuel: "Hybrid(petrol)" },
];

describe("engine words (finding 4)", () => {
  it("a size the book prints is matched against litres, not the type text", () => {
    // 2ZR-FXE's type says only "Hybrid": only its 1.8 litres can match the book's "1.8 hybrid".
    expect(pickBookEngine({ engine: "1.8 hybrid", engines: chr })).toEqual(["2ZR-FXE"]);
    expect(pickBookEngine({ engine: "2.0L hybrid", engines: chr })).toEqual(["M20A-FXS"]);
    expect(pickBookEngine({ engine: "1.8L", engines: chr })).toEqual(["2ZR-FXE"]);
  });

  it("reads the name from the size and the fuel", () => {
    expect(engineWords({ type: "Hybrid", litres: 1.8, fuel: "Hybrid(petrol)" })).toBe("1.8 hybrid");
    expect(engineWords({ type: "Turbo", litres: 1.2, fuel: "Petrol" })).toBe("1.2 turbo petrol");
    expect(engineWords({ type: "Hybrid (2.0L)", litres: 2, fuel: "Hybrid(petrol)" })).toBe("2.0 hybrid");
  });

  it("a choice card says the words and the car count, with the code kept in small print by the screen", () => {
    expect(engineChoiceLabel({ code: "2ZR-FXE", type: "Hybrid", cars: 3, litres: 1.8, fuel: "Hybrid(petrol)" })).toBe("1.8 hybrid · 3 cars");
    expect(engineChoiceLabel({ code: "8NR-FTS", type: "Turbo", cars: 1, litres: 1.2, fuel: "Petrol" })).toBe("1.2 turbo petrol · 1 car");
  });

  it("the free-text type is only the fallback when there is no size", () => {
    expect(engineWords({ type: "Hybrid", litres: null, fuel: null })).toBe("Hybrid");
  });

  it("a row fills its engine words from the book it settled on", () => {
    const result: IdentifyResult = {
      make: "Toyota",
      model: "C-HR",
      title: "Toyota C-HR 2018 owner's manual",
      doc_type: "owners_manual",
      market: "JP",
      country: "Japan",
      printed_date: "2018-04-01",
      page_offset: 0,
      page_count: 516,
      pages: [{ pdf_page: 1, printed_page: 1, reason: "cover" }],
      model_codes: [],
      engine_codes: [],
      engine: "1.8 hybrid",
      engines: chr,
      match_problem: null,
      families: [{ platform_id: "chr", name: "C-HR", label: "C-HR · 2WD (ZYX10)", make: "Toyota", model: "C-HR", years: [{ from: 2016, to: 2019 }] }],
      year_from: 2016,
      year_to: 2019,
      month_from: 11,
      month_to: 11,
      years_from_printed_date: false,
      fields: {},
      unsure: [],
      message: "ok",
    };
    const rows = addFiles([{ name: "chr_2018_om.pdf", size: 1000, type: "application/pdf" }]).rows;
    applyIdentify(rows[0], result);
    expect(pickBookEngine(result)).toEqual(["2ZR-FXE"]);
    expect(rows[0].status).toBe("ready");
    expect(rowEngineLabel(rows[0])).toBe("1.8 hybrid");
  });
});
