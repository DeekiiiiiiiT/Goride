import { describe, expect, it } from "vitest";
import type { FamilyCar, ManualSummary, ModelFamilyRow } from "../manualsApi";
import { assignShelves, coverageOf, coveringShelves, documentsOf, groupLibrary, makeModelOf, periodLabel, sectionKey, sectionLabel, stripYears, versionOf } from "./libraryModel";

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

/** A twin family as live sends it: named for its first car, holding another car's books (BU-ENG-25). */
const twin = (id: string, label: string, make: string, model: string, also: string[], manuals: ManualSummary[]): ModelFamilyRow => ({
  ...family(id, id, "", manuals),
  label,
  name: `${make} ${model}`,
  also_sold_as: also,
  make,
  model,
});

describe("each book is filed under its own car, never its twin family's first car (BU-ENG-25)", () => {
  // Live 30 Nov: 28 Voxy books sat on "… Toyota Noah, Toyota Voxy" families and showed under Noah and Esquire;
  // 7 Succeed books sat on "NCP160V — Toyota Probox, Toyota Succeed" and showed under Probox.
  const voxy = (id: string) => manual(id, { title: "Toyota Voxy 2017 owner's manual", make: "Toyota", model: "Voxy", file_sha256: id });
  const rows = [
    twin("zrr80w", "ZRR80W — Toyota Noah, Toyota Voxy", "Toyota", "Noah", ["Toyota Voxy"], [voxy("v1"), voxy("v2")]),
    twin("zrr80g", "ZRR80G — Toyota Esquire, Toyota Noah, Toyota Voxy", "Toyota", "Esquire", ["Toyota Noah", "Toyota Voxy"], [voxy("v3")]),
    twin("ncp160v", "NCP160V — Toyota Probox, Toyota Succeed", "Toyota", "Probox", ["Toyota Succeed"], [
      manual("p1", { title: "Toyota Probox 2016 owner's manual", make: "Toyota", model: "Probox", file_sha256: "p1" }),
      manual("s1", { title: "Toyota Succeed 2016 owner's manual", make: "Toyota", model: "Succeed", file_sha256: "s1" }),
    ]),
  ];
  const models = groupLibrary(rows)[0].models;
  const byModel = Object.fromEntries(models.map((m) => [m.model, m.docs.map((d) => d.key)]));

  it("Voxy books show under Voxy, not Noah or Esquire", () => {
    expect(byModel).toEqual({ Probox: ["p1"], Succeed: ["s1"], Voxy: ["v1", "v2", "v3"] });
  });

  it("the twin family's other names stay as also sold as", () => {
    const v = models.find((m) => m.model === "Voxy");
    expect(v?.alsoSoldAs.sort()).toEqual(["Toyota Esquire", "Toyota Noah"]);
    expect(v?.versions.length).toBe(2);
    expect(models.find((m) => m.model === "Succeed")?.alsoSoldAs).toEqual(["Toyota Probox"]);
  });

  it("an older server without the book's car keeps the family's car", () => {
    const old = [twin("x", "ZRR80W — Toyota Noah, Toyota Voxy", "Toyota", "Noah", ["Toyota Voxy"], [manual("o1", { file_sha256: "o1" })])];
    expect(groupLibrary(old)[0].models.map((m) => m.model)).toEqual(["Noah"]);
  });
});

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

  it("BU-ENG-66: a reading book the server marks stuck says so, and a normal reading book does not", () => {
    expect(documentsOf(rows)[0].stuck).toBe(false);
    const stuckRows = [
      family("m900", "M900A", "2WD", [manual("a", { ...book2019, stuck: true })]),
      family("m910", "M910A", "4WD", [manual("b", { ...book2019 })]),
    ];
    expect(documentsOf(stuckRows)[0].stuck).toBe(true);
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

// -------------------------------------------------------------------------------------------------------------------
// BU-ENG-40: one library section per vehicle = make + model + body type.
// -------------------------------------------------------------------------------------------------------------------

const car = (model: string, body: string | null, from = 2008, to: number | null = null): FamilyCar => ({
  make: "Toyota",
  model,
  body_type: body,
  from_year: from,
  from_month: null,
  to_year: to,
  to_month: null,
});

/** A twin family that also carries its cars: the shape the fleet-ops list sends after BU-ENG-40. */
const withCars = (id: string, make: string, model: string, cars: FamilyCar[], manuals: ManualSummary[]): ModelFamilyRow => ({
  ...family(id, id, "", manuals),
  make,
  model,
  also_sold_as: [],
  cars,
});

describe("BU-ENG-40: a vehicle is make + model + body", () => {
  it("(a) a Lite Ace / Town Ace book covering van and truck shows in four sections, once each", () => {
    const book = manual("lite-2010", {
      title: "Toyota Lite Ace / Town Ace 2010 owner's manual",
      make: "Toyota",
      model: "Liteace",
      models: ["Liteace", "Townace"],
      body_types: ["Van", "Truck"],
      file_sha256: "lite",
    });
    const cars = [car("Liteace", "Van", 2008, 2020), car("Liteace", "Truck", 2008, 2020), car("Townace", "Van", 2008, 2020), car("Townace", "Truck", 2008, 2020)];
    const sections = groupLibrary([withCars("s402", "Toyota", "Liteace", cars, [book])])[0].models;
    expect(sections.map((m) => sectionLabel(m, false))).toEqual([
      "Toyota Liteace Truck",
      "Toyota Liteace Van",
      "Toyota Townace Truck",
      "Toyota Townace Van",
    ]);
    for (const section of sections) expect(section.docs.map((d) => d.key)).toEqual(["lite"]);
  });

  it("(b) a Voxy book is never under Noah or Esquire; a Regius Ace book never under Hiace", () => {
    const voxy = manual("voxy-2017", { title: "Toyota Voxy 2017 owner's manual", make: "Toyota", model: "Voxy", file_sha256: "voxy" });
    const voxyRows = [withCars("zrr80w", "Toyota", "Noah", [car("Noah", "Minivan", 2014, 2021), car("Voxy", "Minivan", 2014, 2021), car("Esquire", "Minivan", 2014, 2021)], [voxy])];
    const voxySections = groupLibrary(voxyRows)[0].models;
    // The catalogue holds three Minivans in that family; only the Voxy section carries the Voxy book.
    expect(voxySections.map((m) => sectionLabel(m, false))).toEqual(["Toyota Esquire Minivan", "Toyota Noah Minivan", "Toyota Voxy Minivan"]);
    const voxyWithBook = voxySections.filter((m) => m.docs.length);
    expect(voxyWithBook.map((m) => sectionLabel(m, false))).toEqual(["Toyota Voxy Minivan"]);
    expect(voxyWithBook[0].docs.map((d) => d.key)).toEqual(["voxy"]);

    const regius = manual("reg-2010", { title: "Toyota Regius Ace 2010 owner's manual", make: "Toyota", model: "Regiusace", file_sha256: "regius" });
    const hiaceRows = [withCars("kdh", "Toyota", "Hiace", [car("Hiace", "Van"), car("Hiace", "Bus"), car("Regiusace", "Van")], [regius])];
    const hiaceSections = groupLibrary(hiaceRows)[0].models;
    expect(hiaceSections.filter((m) => m.docs.length).map((m) => sectionLabel(m, false))).toEqual(["Toyota Regiusace Van"]);
    expect(hiaceSections.flatMap((m) => m.docs.map((d) => d.key))).toEqual(["regius"]);
  });

  it("(c) the Succeed van and wagon are two sections, and the book is in each body it prints", () => {
    const book = manual("succeed-2010", {
      title: "Toyota Succeed 2010 owner's manual",
      make: "Toyota",
      model: "Succeed",
      body_types: ["Van", "Station Wagon"],
      file_sha256: "succeed",
    });
    const sections = groupLibrary([withCars("ncp51v", "Toyota", "Succeed", [car("Succeed", "Van", 2002, 2014), car("Succeed", "Station Wagon", 2002, 2014)], [book])])[0].models;
    expect(sections.map((m) => sectionLabel(m, false))).toEqual(["Toyota Succeed Station Wagon", "Toyota Succeed Van"]);
    for (const section of sections) expect(section.docs.map((d) => d.key)).toEqual(["succeed"]);
  });

  it("(d) a null-body Noah joins Noah Minivan; two bodies plus a null car get their own 'body not recorded'", () => {
    const noah = manual("noah-2026", { title: "Toyota Noah owner's manual", make: "Toyota", model: "Noah", file_sha256: "noah" });
    const noahSections = groupLibrary([
      withCars("mzra90w", "Toyota", "Noah", [car("Noah", "Minivan", 2022), car("Noah", null, 2026)], [noah]),
    ])[0].models;
    expect(noahSections).toHaveLength(1);
    expect(noahSections[0].body).toBe("Minivan");
    expect(noahSections[0].docs).toHaveLength(1);

    const succeed = manual("succeed-2018", { title: "Toyota Succeed 2018 owner's manual", make: "Toyota", model: "Succeed", file_sha256: "succeed18" });
    const mixed = groupLibrary([
      withCars("ncp160v", "Toyota", "Succeed", [car("Succeed", "Van", 2014), car("Succeed", "Station Wagon", 2014), car("Succeed", null, 2018)], [succeed]),
    ])[0].models;
    expect(mixed.map((m) => m.body)).toEqual([null, "Station Wagon", "Van"]);
    expect(sectionLabel(mixed[0], true)).toBe("Toyota Succeed body not recorded");
  });

  it("(e) the Roomy 2WD and 4WD families are still ONE Roomy section", () => {
    const rows = [
      family("m900", "M900A", "2WD", [manual("a", { ...book2019, status: "waiting_check" })]),
      family("m910", "M910A", "4WD", [manual("b", { ...book2019, status: "reading", file_sha256: "b" })]),
    ];
    const models = groupLibrary(rows)[0].models;
    expect(models).toHaveLength(1);
    expect(models[0].key).toBe("toyota|roomy");
    expect(models[0].versions).toEqual(["2WD (M900)", "4WD (M910)"]);
  });

  it("a book whose model no car carries gets its own section, never its family's main vehicle (BU-ENG-43)", () => {
    const commuter = manual("commuter", {
      title: "Toyota HiAce Commuter 2020 owner's manual",
      make: "Toyota",
      model: "HiAce Commuter",
      file_sha256: "comm",
      year_from: 2020,
      month_from: 4,
      year_to: null,
      month_to: null,
    });
    const sections = groupLibrary([withCars("trh223b", "Toyota", "Hiace", [car("Hiace", "Bus")], [commuter])])[0].models;
    expect(sections.map((m) => sectionLabel(m, false)).sort()).toEqual(["Toyota HiAce Commuter", "Toyota Hiace Bus"]);
    const own = sections.find((m) => m.model === "HiAce Commuter");
    expect(own?.key).toBe("toyota|hiace commuter");
    expect(own?.docs.map((d) => d.key)).toEqual(["comm"]);
    // The bus section keeps its car and stays empty: the book never sits in another vehicle's section.
    const bus = sections.find((m) => m.model === "Hiace");
    expect(bus?.docs).toEqual([]);
    expect(bus?.versions).toHaveLength(1);
    // Its shelf is the book's own build years, so the model page has a period to draw the book on.
    expect(periodLabel(own?.periods[0] ?? null)).toBe("April 2020 – now");
    expect(ownedShelfKeys(groupLibrary([withCars("trh223b", "Toyota", "Hiace", [car("Hiace", "Bus")], [commuter])]))).toEqual(["comm"]);
  });

  // The live Toyota shape (read 1 Dec 2026): one family per 型式 code, its cars, and the books saved on it.
  const toyotaBook = (id: string, model: string, year: number, extra: Partial<ManualSummary> = {}) =>
    manual(id, {
      title: `Toyota ${model} ${year} owner's manual`,
      make: "Toyota",
      model,
      file_sha256: id,
      status: "waiting_check",
      year_from: year,
      month_from: 1,
      year_to: null,
      month_to: null,
      body_types: ["Van"],
      ...extra,
    });
  const hiaceVanBooks = [2010, 2011, 2012, 2013, 2014, 2016].map((y) => toyotaBook(`hiace-${y}`, "Hiace", y));
  const hiaceNewBooks = [2017, 2019, 2020, 2021, 2022, 2024].map((y) => toyotaBook(`hiace-${y}`, "Hiace", y));
  const regiusVanBooks = [2010, 2011, 2012, 2013, 2014, 2016].map((y) => toyotaBook(`regius-${y}`, "Regiusace", y));
  const regiusNewBooks = [2017, 2019].map((y) => toyotaBook(`regius-${y}`, "Regiusace", y));
  const combinedBooks = [2010, 2012, 2013, 2014, 2016, 2017].map((y) =>
    toyotaBook(`combined-${y}`, "Regiusace", y, {
      models: ["Hiace", "Regiusace"],
      body_types: ["Bus"],
      title: `Toyota HiAce Commuter / Regius Ace ${y} owner's manual`,
    }),
  );
  const commuterBooks = [2020, 2021, 2022, 2024].map((y) =>
    toyotaBook(`commuter-${y}`, "HiAce Commuter", y, { models: ["Hiace"], body_types: ["Bus"] }),
  );
  const toyotaRows = (): ModelFamilyRow[] => [
    withCars("kdh201v", "Toyota", "Hiace", [car("Hiace", "Van", 2004), car("Regiusace", "Van", 2004)], [...hiaceVanBooks, ...regiusVanBooks]),
    withCars("gdh201v", "Toyota", "Hiace", [car("Hiace", "Van", 2017)], [...hiaceNewBooks, ...regiusNewBooks]),
    withCars("trh200v", "Toyota", "Hiace", [car("Hiace", "Van", 2004)], []),
    withCars("trh223b", "Toyota", "Hiace", [car("Hiace", "Bus", 2004)], [...commuterBooks, ...combinedBooks]),
  ];

  it("(the Toyota page) the bus books are under Hiace Bus, the van books under their own van sections", () => {
    const sections = groupLibrary(toyotaRows())[0].models;
    const byLabel = new Map(sections.map((m) => [sectionLabel(m, false), m.docs.map((d) => d.key).sort()]));
    expect(byLabel.get("Toyota Hiace Van")).toHaveLength(12);
    expect(byLabel.get("Toyota Hiace Bus")).toHaveLength(10);
    expect(byLabel.get("Toyota Regiusace Van")).toHaveLength(8);
    // No book in two sections, and none on another vehicle.
    const all = sections.flatMap((m) => m.docs.map((d) => d.key));
    expect(all.length).toBe(new Set(all).size);
    expect(byLabel.get("Toyota Regiusace Van")?.some((k) => k.startsWith("commuter-") || k.startsWith("combined-"))).toBe(false);
    expect(byLabel.get("Toyota Hiace Bus")?.filter((k) => k.startsWith("combined-"))).toHaveLength(6);
  });

  it("(the Toyota page, before the books are linked) the commuter books are their own vehicle, not Regiusace", () => {
    // The live state BU-ENG-43 reports: model "HiAce Commuter", no models list, saved on the TRH223B bus family.
    const sections = groupLibrary([
      withCars("trh223b", "Toyota", "Hiace", [car("Hiace", "Bus", 2004)], [...commuterBooks.map((m) => ({ ...m, models: null })), ...combinedBooks]),
      withCars("kdh201v", "Toyota", "Hiace", [car("Hiace", "Van", 2004), car("Regiusace", "Van", 2004)], [...hiaceVanBooks, ...regiusVanBooks]),
    ])[0].models;
    const commuter = sections.find((m) => m.model === "HiAce Commuter");
    expect(commuter?.docs.map((d) => d.key).sort()).toEqual(["commuter-2020", "commuter-2021", "commuter-2022", "commuter-2024"]);
    const regius = sections.find((m) => m.model === "Regiusace");
    expect(regius?.docs.map((d) => d.key).sort().some((k) => k.startsWith("commuter-"))).toBe(false);
    // The combined "HiAce Commuter / Regius Ace" books prove the bus, so they stay under Hiace Bus, never the van.
    expect(sections.find((m) => m.model === "Hiace" && m.body === "Bus")?.docs.map((d) => d.key).sort()).toEqual(
      combinedBooks.map((m) => m.file_sha256).sort(),
    );
  });

  it("the section key is the same one the fleet-ops list sends", () => {
    expect(sectionKey("Toyota", "Liteace", "Van")).toBe("toyota|liteace|van");
    expect(sectionKey("Toyota", "Succeed", null)).toBe("toyota|succeed");
    expect(sectionKey("Toyota", "HiAce Commuter", null)).toBe("toyota|hiace commuter");
  });
});

/** Every section's documents, keyed by the section, for the "one book, one section" checks. */
function ownedShelfKeys(makers: ReturnType<typeof groupLibrary>): string[] {
  return makers.flatMap((mk) => mk.models.flatMap((m) => m.docs.map((d) => d.key))).sort();
}

describe("74-26 a shelf covered by a book on another shelf (C-HR)", () => {
  // C-HR: a 2016–2023 shelf (the EU NGX10) and the JP Nov 2016 – Sep 2019 shelf; the Dec 2016 book runs to 2023.
  const wide = { from_year: 2016, from_month: 1, to_year: 2023, to_month: 12 };
  const early = { from_year: 2016, from_month: 11, to_year: 2019, to_month: 9 };
  const later = { from_year: 2024, from_month: 1, to_year: null, to_month: null };
  const chr = family("chr", "NGX50", "4WD", [
    manual("a", { title: "Toyota C-HR 2017 owner's manual", file_sha256: "c17", doc_type: "owners_manual", status: "waiting_check", year_from: 2016, month_from: 12, year_to: 2023, month_to: null }),
  ]);
  const docs = documentsOf([chr]);

  it("the early shelf shows the book on the wide shelf as covering it; a shelf no book reaches stays empty", () => {
    const shelves = assignShelves([early, wide, later], docs);
    expect(shelves.get(1)?.map((d) => d.key)).toEqual(["c17"]);
    expect(shelves.get(0)).toEqual([]);
    const covering = coveringShelves([early, wide, later], shelves);
    expect(covering.get(0)?.map((o) => [o.doc.key, o.shelf])).toEqual([["c17", 1]]);
    expect(covering.get(2)).toEqual([]);
  });
});
