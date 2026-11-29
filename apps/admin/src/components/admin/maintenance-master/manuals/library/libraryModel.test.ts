import { describe, expect, it } from "vitest";
import type { ManualSummary, ModelFamilyRow } from "../manualsApi";
import { assignShelves, coverageOf, documentsOf, groupLibrary, makeModelOf, periodLabel, stripYears, versionOf } from "./libraryModel";

const before = { from_year: 2016, from_month: 11, to_year: 2020, to_month: 8 };
const after = { from_year: 2020, from_month: 9, to_year: null, to_month: null };

const manual = (id: string, over: Partial<ManualSummary>): ManualSummary => ({
  id,
  market: "JP",
  title: "Toyota Roomy 2019 owner's manual",
  status: "reading",
  page_from: 1,
  page_to: 482,
  page_count: 484,
  progress_page: null,
  created_at: "2026-11-28T10:43:00Z",
  ...over,
});

const family = (id: string, code: string, drive: string, manuals: ManualSummary[]): ModelFamilyRow => ({
  platform_id: id,
  code,
  maker: "family",
  label: `Roomy / Tank / Thor / Justy · ${drive} (${code.slice(0, 4)})`,
  name: "Toyota Roomy 2016–2020",
  also_sold_as: ["Toyota Tank", "Daihatsu Thor", "Subaru Justy"],
  catalogue_cars: 3,
  manual_status: "reading",
  manuals,
  make: "Toyota",
  model: "Roomy",
  drivetrain: drive,
  periods: [before, after],
});

const book2019 = { file_sha256: "abc", doc_type: "owners_manual", year_from: 2018, month_from: 11, year_to: 2020, month_to: 8, pages_count: 8 };

describe("the library joins what the old list showed twice", () => {
  const rows = [
    family("m900", "M900A", "2WD", [manual("a", { ...book2019, status: "waiting_check" })]),
    family("m910", "M910A", "4WD", [manual("b", { ...book2019, status: "reading" })]),
  ];

  it("one Roomy model, with 2WD and 4WD as versions", () => {
    const makers = groupLibrary(rows);
    expect(makers.map((m) => m.make)).toEqual(["Toyota"]);
    expect(makers[0].models).toHaveLength(1);
    expect(makers[0].models[0].versions).toEqual(["2WD (M900)", "4WD (M910)"]);
    expect(makers[0].models[0].alsoSoldAs).toEqual(["Toyota Tank", "Daihatsu Thor", "Subaru Justy"]);
  });

  it("one 2019 book that fits both, as done as its least done copy", () => {
    const docs = documentsOf(rows);
    expect(docs).toHaveLength(1);
    expect(docs[0].copies.map((c) => c.version)).toEqual(["2WD (M900)", "4WD (M910)"]);
    expect(docs[0].status).toBe("reading");
    expect(docs[0].pagesToRead).toBe(8);
    expect(periodLabel(docs[0].run)).toBe("November 2018 – August 2020");
  });

  it("the coverage ribbon: nothing Nov 2016 – Oct 2018, the 2019 book Nov 2018 – Aug 2020, nothing from Sep 2020", () => {
    const segs = coverageOf([before, after], documentsOf(rows));
    expect(segs.map((s) => [periodLabel(s.period, true), s.state])).toEqual([
      ["Nov 2016 – Oct 2018", "none"],
      ["Nov 2018 – Aug 2020", "reading"],
      ["Sep 2020 – now", "none"],
    ]);
  });
});

describe("names", () => {
  it("a family code is never shown as a version", () => {
    const f = { ...family("x", "M900-2WD-FAMILY", "2WD", []), label: "M900-2WD-FAMILY" };
    expect(versionOf(f)).toBe("2WD");
  });

  it("an older server's name still gives make and model", () => {
    expect(stripYears("Toyota Roomy 2016–2020")).toBe("Toyota Roomy");
    expect(stripYears("Toyota Roomy 2020–")).toBe("Toyota Roomy");
    const old = { ...family("x", "M900A", "2WD", []), make: undefined, model: undefined, drivetrain: undefined };
    expect(makeModelOf(old)).toEqual({ make: "Toyota", model: "Roomy" });
    expect(versionOf(old)).toBe("2WD (M900)");
  });
});

describe("the real Roomy shelf: two older year-only documents and the 2019 book", () => {
  const m900 = family("m900", "M900A", "2WD", [
    manual("a", { ...book2019, status: "reading", created_at: "2026-11-28T10:43:00Z" }),
    manual("b", { title: "Toyota Roomy 2021 owner's manual", file_sha256: "b21", doc_type: "owners_manual", status: "waiting_check", year_from: 2020, year_to: null, created_at: "2026-11-27T15:49:00Z" }),
    manual("c", { title: "Toyota Roomy — Maintenance list (Japan, June 2021)", file_sha256: "c21", doc_type: "schedule", status: "checked", year_from: 2020, year_to: null, created_at: "2026-11-27T11:58:00Z" }),
  ]);
  const docs = documentsOf([m900]);

  it("a year-only '2020 onward' stays on the Sep 2020 – now shelf, never the older one", () => {
    const shelves = assignShelves([before, after], docs);
    expect(shelves.get(0)?.map((d) => d.key)).toEqual(["abc"]);
    expect(shelves.get(1)?.map((d) => d.key)).toEqual(["b21", "c21"]);
  });

  it("the ribbon: nothing, then the 2019 book reading, then checked from Sep 2020", () => {
    expect(coverageOf([before, after], docs).map((s) => [periodLabel(s.period, true), s.state, s.docs.length])).toEqual([
      ["Nov 2016 – Oct 2018", "none", 0],
      ["Nov 2018 – Aug 2020", "reading", 1],
      ["Sep 2020 – now", "checked", 2],
    ]);
  });
});

describe("one book, one check: one book listed under both families it covers", () => {
  const one = manual("a", { ...book2019, status: "waiting_check" });
  const rows = [family("m900", "M900A", "2WD", [one]), family("m910", "M910A", "4WD", [one])];
  it("is one document that fits 2WD and 4WD", () => {
    const docs = documentsOf(rows);
    expect(docs).toHaveLength(1);
    expect(docs[0].copies.map((c) => c.version)).toEqual(["2WD (M900)", "4WD (M910)"]);
    expect(new Set(docs[0].copies.map((c) => c.manual.id)).size).toBe(1);
    expect(docs[0].status).toBe("waiting_check");
  });
});
