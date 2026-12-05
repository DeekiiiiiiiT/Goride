/**
 * BU-ENG-06 — a row Roam could not place is not a dead end (owner, 29 Nov 2026: "where is the option for me to add
 * the vehicle to catalogue like I normally have?"; the row showed "Not in catalogue" and only Remove).
 *
 * The row's panel offers the same choices the one-file dialog had: the close model families the read found, the
 * car picker (MmCarPicker → getCarScope → placeFamily), and the catalogue's own Add vehicle form. After a pick the
 * row works itself out again like any other row: country, pages, engine.
 */
import { describe, expect, it } from "vitest";
import { pickBookEngine, type IdentifyResult } from "../manualsApi";
import {
  applyIdentify,
  needsPlacement,
  placeChoices,
  placeFamily,
  clearPlacement,
  rowFamilies,
} from "./rowStatus";
import { newRow, type BatchRow } from "./rowStatus";

/** One catalogue family as the identify answer carries it (years required, as the server sends them). */
type IdentifyFamily = IdentifyResult["families"][number];

const family = (over: Partial<IdentifyFamily> = {}): IdentifyFamily => ({
  platform_id: "ncp50v",
  name: "Toyota Probox",
  label: "NCP50V — Toyota Probox",
  make: "Toyota",
  model: "Probox",
  years: [{ from: 2002, to: 2014 }],
  ...over,
});

/** The row's read, as the Probox book gives it (kept generic so each case can say what it needs). */
const read = (over: Partial<IdentifyResult> = {}): IdentifyResult => ({
  make: "Toyota",
  model: "Probox Van & Wagon",
  title: "Toyota Probox Van & Wagon 2010 owner's manual",
  doc_type: "owners_manual",
  market: "JP",
  country: "Japan",
  printed_date: "2010-06-01",
  model_year: 2010,
  page_offset: 2,
  page_count: 380,
  pages: [
    { pdf_page: 333, printed_page: 331, reason: "specifications" },
    { pdf_page: 20, printed_page: 18, reason: "maintenance" },
  ],
  model_codes: ["NCP50V", "NCP51V", "NCP52V", "NCP55V", "NCP58G", "NCP59G"],
  engine_codes: ["1NZ-FE", "2NZ-FE"],
  engine: "1.5 petrol",
  engines: [],
  match_problem: "not_in_catalogue",
  families: [],
  close_families: [],
  year_from: 2010,
  year_to: null,
  month_from: 6,
  month_to: null,
  years_from_printed_date: true,
  fields: {},
  unsure: [],
  message: "",
  ...over,
});

const proboxRow = (result: IdentifyResult): BatchRow => {
  const row = newRow({ name: "probox_201006.pdf", size: 7_610_001, type: "application/pdf" });
  applyIdentify(row, result);
  return row;
};

describe("a book Roam could not place offers the old dialog's choices (BU-ENG-06)", () => {
  it("the Probox Van & Wagon row before the match fix: close families are the picks, never only Remove", () => {
    const row = proboxRow(read({
      close_families: [
        family(),
        family({ platform_id: "ncp51v", label: "NCP51V — Toyota Probox, Toyota Succeed" }),
        family({ platform_id: "ncp55v", label: "NCP55V — Toyota Probox" }),
        family({ platform_id: "ncp58g", name: "Toyota Succeed", label: "NCP58G — Toyota Succeed", model: "Succeed" }),
      ],
    }));

    expect(row.status).toBe("not_in_catalogue");
    expect(row.reason).toContain("is not in your catalogue");
    expect(needsPlacement(row)).toBe(true);
    // "This document fits 4 model families. Pick the one it is for." — the Probox families and the Wagon's Succeed.
    expect(placeChoices(row).map((f) => f.platform_id)).toEqual(["ncp50v", "ncp51v", "ncp55v", "ncp58g"]);
  });

  it("a pick makes the row work itself out again: Ready, with the picked family and no reason", () => {
    const row = proboxRow(read({ close_families: [family(), family({ platform_id: "ncp58g", name: "Toyota Succeed", model: "Succeed" })] }));
    placeFamily(row, placeChoices(row)[0]);

    expect(row.status).toBe("ready");
    expect(row.reason).toBe("");
    expect(needsPlacement(row)).toBe(false);
    expect(placeChoices(row)).toEqual([]);
    expect(rowFamilies(row).map((f) => [f.platform_id, f.name])).toEqual([["ncp50v", "Toyota Probox"]]);
  });

  it("a pick leaves the row asking what the book did not say (country first), like any other row", () => {
    const row = proboxRow(read({ market: null, country: null, close_families: [family()] }));
    placeFamily(row, placeChoices(row)[0]);
    expect(row.status).toBe("needs_you");
    expect(row.reason).toContain("Choose the country");
  });

  it("Change car puts the row back on Roam's own answer", () => {
    const row = proboxRow(read({ close_families: [family()] }));
    placeFamily(row, placeChoices(row)[0]);
    clearPlacement(row);
    expect(row.status).toBe("not_in_catalogue");
    expect(needsPlacement(row)).toBe(true);
  });

  it("a car picked in the car picker is placed by its family, even when the read had no close family", () => {
    const row = proboxRow(read({ close_families: [] }));
    expect(placeChoices(row)).toEqual([]);
    // getCarScope gives the family of the picked car; the panel places the row on it.
    placeFamily(row, { platform_id: "27d59dc8", name: "Toyota Probox", label: null, make: "Toyota", model: "Probox" });
    expect(row.status).toBe("ready");
    expect(rowFamilies(row)[0].platform_id).toBe("27d59dc8");
  });

  it("more than one generation of the car is a question, not 'not in the catalogue', and the picks are the generations", () => {
    const row = proboxRow(read({
      model: "Corolla",
      match_problem: "several_generations",
      families: [],
      close_families: [
        family({ platform_id: "zre210", name: "Toyota Corolla", label: "Toyota · ZRE210", model: "Corolla" }),
        family({ platform_id: "zre212", name: "Toyota Corolla", label: "Toyota · ZRE212", model: "Corolla" }),
      ],
    }));
    expect(row.status).toBe("needs_you");
    expect(row.reason).toContain("more than once");
    expect(placeChoices(row).map((f) => f.platform_id)).toEqual(["zre210", "zre212"]);
    placeFamily(row, placeChoices(row)[1]);
    expect(row.status).toBe("ready");
  });

  it("a book Roam did place shows no picks and no placement", () => {
    const row = proboxRow(read({
      match_problem: null,
      families: [
        family(),
        family({ platform_id: "ncp51v" }),
        family({ platform_id: "ncp55v" }),
        family({ platform_id: "ncp58g", name: "Toyota Succeed", model: "Succeed" }),
      ],
      close_families: [],
      year_from: 2010,
      year_to: 2014,
      month_to: null,
    }));
    expect(row.status).toBe("ready");
    expect(needsPlacement(row)).toBe(false);
    expect(placeChoices(row)).toEqual([]);
    expect(rowFamilies(row).length).toBe(4);
  });

  it("reading the file again forgets a family the owner had picked", () => {
    const row = proboxRow(read({ close_families: [family()] }));
    placeFamily(row, placeChoices(row)[0]);
    applyIdentify(row, read({ close_families: [family()] }));
    expect(row.placedFamily).toBeNull();
    expect(needsPlacement(row)).toBe(true);
  });
});

describe("the fixed Probox row settles its engine from the book, so it is Ready (BU-ENG-01 rule)", () => {
  /** The two engines the Probox cars offer (vehicle_catalog, live 29 Nov 2026), with the codes of their cars. */
  const offered = [
    { code: "1NZ-FE", type: "Petrol", cars: 2, litres: 1.5, fuel: "Petrol", models: ["NCP51V", "NCP55V", "NCP58G"] },
    { code: "2NZ-FE", type: "Petrol", cars: 1, litres: 1.3, fuel: "Petrol", models: ["NCP50V"] },
  ];
  const proboxFamilies = [family(), family({ platform_id: "ncp51v" }), family({ platform_id: "ncp55v" }), family({ platform_id: "ncp58g", name: "Toyota Succeed", model: "Succeed" })];

  it("the code step cannot use NCP52V / NCP59G (not in the catalogue), so the book's engine codes settle them all", () => {
    // The 型式 page prints six model codes and three engine codes; NCP52V and NCP59G are not in the catalogue, and
    // the CNG code 1NZ-FNE is not in the engines these families offer. Since BU-ENG-34 every printed code is kept —
    // the book is the law and the cars it names are offered by the book — so all three are the answer.
    const picked = pickBookEngine({
      engine: "1.5 petrol",
      engine_codes: ["1NZ-FE", "2NZ-FE", "1NZ-FNE"],
      model_codes: ["NCP50V", "NCP51V", "NCP52V", "NCP55V", "NCP58G", "NCP59G"],
      engines: offered,
    });
    expect(picked).toEqual(["1NZ-FE", "2NZ-FE", "1NZ-FNE"]);
  });

  it("the row is Ready: four families, both engines chosen, no question", () => {
    const row = proboxRow(read({ match_problem: null, families: proboxFamilies, close_families: [], engines: offered, engine: null }));
    expect(row.status).toBe("ready");
    expect(row.engineChoice).toEqual(["1NZ-FE", "2NZ-FE"]);
    expect(rowFamilies(row).length).toBe(4);
  });
});
