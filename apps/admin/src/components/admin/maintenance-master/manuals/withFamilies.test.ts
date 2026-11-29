import { describe, expect, it } from "vitest";
import { builtRunLabel, drivetrainOf, familyYears, manualCountry, manualName, manualYear, yearsLabel, withFamilies, type IdentifyResult } from "./manualsApi";

const base = { make: "Toyota", model: "Roomy" } as unknown as IdentifyResult;
const roomy2 = { platform_id: "a", name: "Toyota Roomy 2WD", label: "2WD", make: "Toyota", model: "Roomy", years: [] };
const roomy4 = { platform_id: "b", name: "Toyota Roomy 4WD", label: "4WD", make: "Toyota", model: "Roomy", years: [] };

describe("withFamilies", () => {
  it("keeps the new families list", () => {
    expect(withFamilies({ ...base, families: [roomy2] }).families).toEqual([roomy2]);
  });
  it("reads an older server's single family", () => {
    const { label: _l, ...old } = roomy2;
    const res = withFamilies({ ...base, family: old, close_families: [] } as unknown as IdentifyResult);
    expect(res.families).toEqual([{ ...old, label: null }]);
  });
  it("reads an older server's close families", () => {
    const res = withFamilies({ ...base, family: null, close_families: [roomy2, roomy4] } as unknown as IdentifyResult);
    expect(res.families).toEqual([roomy2, roomy4]);
  });
  it("no match on an older server stays empty", () => {
    expect(withFamilies({ ...base, family: null } as unknown as IdentifyResult).families).toEqual([]);
  });
});

describe("familyYears", () => {
  const fam = (years: Array<{ from: number | null; to: number | null }>) => ({ years });
  it("takes the range that holds the printed year", () => {
    const y = familyYears(fam([{ from: 2016, to: 2020 }, { from: 2020, to: null }]), { printed_date: "2019-01", year_from: null });
    expect(yearsLabel(y)).toBe("2016–2020");
  });
  it("no printed date: the family's whole span", () => {
    const y = familyYears(fam([{ from: 2016, to: 2020 }, { from: 2020, to: null }]), { printed_date: null, year_from: null });
    expect(yearsLabel(y)).toBe("2016 onward");
  });
  it("printed year outside every range: the whole span", () => {
    const y = familyYears(fam([{ from: 2016, to: 2020 }]), { printed_date: "2023", year_from: null });
    expect(yearsLabel(y)).toBe("2016–2020");
  });
  it("no catalogue years: the printed year onward", () => {
    expect(yearsLabel(familyYears(fam([]), { printed_date: null, year_from: 2019 }))).toBe("2019 onward");
  });
});

describe("read from the manual", () => {
  it("names the manual by make, model, year and kind", () => {
    const res = { make: "Toyota", model: "Roomy", model_year: 2019, printed_date: null, doc_type: "owners_manual", title: "x" } as unknown as IdentifyResult;
    expect(manualName(res)).toBe("Toyota Roomy 2019 owner's manual");
  });
  it("year falls back to the printed date", () => {
    expect(manualYear({ model_year: null, printed_date: "2019-10-01" })).toBe(2019);
    expect(manualYear({ model_year: null, printed_date: null })).toBeNull();
  });
  it("country is the manual's own words, else the market", () => {
    expect(manualCountry({ country: "Australia", market: "OTHER" } as never)).toBe("Australia");
    expect(manualCountry({ country: null, market: "JP" } as never)).toBe("Japan");
    expect(manualCountry({ country: null, market: null } as never)).toBe("");
  });
  it("drops the sibling names from the catalogue label", () => {
    expect(drivetrainOf("Roomy / Tank / Thor / Justy · 2WD (M900)")).toBe("2WD (M900)");
    expect(drivetrainOf(null)).toBe("");
  });
});

describe("builtRunLabel", () => {
  it("shows the build months", () => {
    expect(builtRunLabel({ year_from: 2018, month_from: 11, year_to: 2020, month_to: 8 })).toBe("November 2018 – August 2020");
    expect(builtRunLabel({ year_from: 2020, month_from: 12, year_to: null, month_to: null })).toBe("December 2020 – now");
    expect(builtRunLabel({ year_from: 2018, month_from: null, year_to: 2020, month_to: null })).toBe("2018 – 2020");
    expect(builtRunLabel({ year_from: null, year_to: null })).toBe("");
  });
});

describe("realWordCount", () => {
  it("page codes and stray marks are not words (the Roomy book's text layer)", async () => {
    const { realWordCount } = await import("./UploadManualDialog");
    expect(realWordCount("n n l l KBTH040101 KBPA030001 4 7 1 2 9 11 ⎯ ⎯")).toBe(0);
    expect(realWordCount("はじめに ルーミー")).toBe(8);
    expect(realWordCount("Engine oil capacity 3.0 L, with filter.")).toBe(5);
  });
});
