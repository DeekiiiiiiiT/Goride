import { describe, expect, it } from "vitest";
import type { LibraryModel } from "../manualsApi";
import { builtText, libDocsOf, refOfLibraryModel } from "../ManualMakerPage";

const corolla: LibraryModel = {
  make: "Toyota",
  model: "Corolla",
  versions: 8,
  year_from: 2000,
  year_to: null,
  platform_ids: ["axio-family", "zre210"],
  main_platform_ids: ["zre210"],
  document_platform_ids: [],
  documents: [],
};

describe("the maker page", () => {
  it("a model with no document opens on its own families, never the Axio family a Corolla car sits in", () => {
    expect(refOfLibraryModel(corolla)).toEqual({ key: "toyota|corolla", name: "Toyota Corolla", platformIds: ["zre210"] });
  });
  it("a model with documents opens on the families that hold them", () => {
    const roomy = { ...corolla, model: "Roomy", document_platform_ids: ["m900", "m910"] };
    expect(refOfLibraryModel(roomy).platformIds).toEqual(["m900", "m910"]);
  });
  it("built years and versions in plain words", () => {
    expect(builtText(corolla)).toBe("Built 2000 – now · 8 versions");
    expect(builtText({ ...corolla, year_to: 2022, versions: 1 })).toBe("Built 2000 – 2022 · 1 version");
  });
  it("documents keep their status and build months", () => {
    const docs = libDocsOf({
      ...corolla,
      documents: [
        { key: "a", ids: ["1"], waiting_ids: ["1"], platform_ids: ["zre210"], title: "x", doc_type: "owners_manual", status: "waiting_check", market: "JP", year_from: 2019, year_to: null, month_from: 9, month_to: null, uploaded_at: null },
      ],
    });
    expect(docs[0].status).toBe("waiting_check");
    expect(docs[0].run).toEqual({ from_year: 2019, from_month: 9, to_year: null, to_month: null });
  });
});

describe("the maker page's coverage bar uses the catalogue's real build periods", () => {
  it("a year-only 'from 2020' checked list stays on Sep 2020 – now; the 2019 book is waiting; 2016–18 is empty", async () => {
    const { coverageOf, periodLabel } = await import("./libraryModel");
    const roomy = {
      ...corolla,
      model: "Roomy",
      periods: [
        { from_year: 2016, from_month: 11, to_year: 2020, to_month: 8 },
        { from_year: 2020, from_month: 9, to_year: null, to_month: null },
      ],
      documents: [
        { key: "list", ids: ["1"], waiting_ids: [], platform_ids: ["m900"], title: "list", doc_type: "schedule", status: "checked", market: "JP", year_from: 2020, year_to: null, month_from: null, month_to: null, uploaded_at: null },
        { key: "b19", ids: ["2"], waiting_ids: ["2"], platform_ids: ["m900"], title: "2019", doc_type: "owners_manual", status: "waiting_check", market: "JP", year_from: 2018, year_to: 2020, month_from: 11, month_to: 8, uploaded_at: null },
      ],
    };
    const segs = coverageOf(roomy.periods, libDocsOf(roomy));
    expect(segs.map((s) => [periodLabel(s.period, true), s.state])).toEqual([
      ["Nov 2016 – Oct 2018", "none"],
      ["Nov 2018 – Aug 2020", "waiting"],
      ["Sep 2020 – now", "checked"],
    ]);
  });
});

describe("cover year and printed date", () => {
  it("the cover shows the year in the book's name, never the build start", async () => {
    const { docYear, dayText } = await import("./libraryModel");
    expect(docYear("Toyota Roomy 2019 owner's manual", { from_year: 2018, from_month: 11, to_year: 2020, to_month: 8 })).toBe(2019);
    expect(docYear("Toyota C-HR owner's manual", { from_year: 2016, from_month: null, to_year: 2023, to_month: null })).toBe(2016);
    // 26 June 2019 stays 26 June in every time zone (it used to show "25 Jun 2019, 7:00 pm" in Jamaica).
    expect(dayText("2019-06-26")).toBe("26 Jun 2019");
    expect(dayText(null)).toBe("");
  });
});

describe("a page being tried again says why", () => {
  it("only queued pages with a reason, named the way the book prints them", async () => {
    const { retryLines } = await import("./libraryModel");
    const lines = retryLines([
      { pdf_page: 5, printed_page: 5, status: "queued", error: "The rows on this page clash with rules already saved for this car (same rule code)." },
      { pdf_page: 6, printed_page: 6, status: "queued", error: null },
      { pdf_page: 1, printed_page: null, status: "done", error: null },
    ]);
    expect(lines).toEqual(["Page 5: the last try did not work, so Roam tries again shortly. Why: The rows on this page clash with rules already saved for this car (same rule code)."]);
  });
});
