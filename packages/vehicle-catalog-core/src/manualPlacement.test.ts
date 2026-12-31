import { describe, expect, it } from "vitest";
import { placeCondition } from "./specCondition.ts";
import {
  canonicalRemarkWords,
  flatWords,
  gateCovers,
  gearboxKindsOf,
  gearboxOf,
  hasGearbox,
  marketFits,
  marketOfCar,
  marketsNamedBy,
  placeRow,
  placingRemark,
  powertrainOfCar,
  remarkTargets,
  specKeyFor,
  specValueCore,
  tickNote,
  tickVersions,
  tickWholeBook,
  toMarket,
  unknownRemarkWords,
  withoutFigureWords,
  type PlaceBook,
  type PlaceCar,
} from "./manualPlacement.ts";
import { CHR, CHR_ALL, CHR_BOOKS, CHR_FUEL, CHR_HYBRID_18_IDS, CHR_TURBO_IDS, CROWN, CROWN_CODES_ONLY, CROWN_FAMILY_ONLY, CROWN_FCEV_BOOK, CROWN_HEV_BOOK, CROWN_IDS, CROWN_PHEV_BOOK, CROWN_PHEV_NO_CODES, HIACE, HIACE_BOOK, PIXIS_VAN_2011_BOOK, PIXIS_VAN_2011_CARS, PIXIS_VAN_2011_IDS, PIXIS_VAN_2021_CARS, PIXIS_VAN_2021_IDS, PIXIS_VAN_BOOK, PIXIS_VAN_CARS, PIXIS_VAN_IDS, PROBOX, PROBOX_BOOK, PROBOX_PETROL_IDS, ROOMY } from "./manualPlacement.fixtures.ts";

describe("markets", () => {
  it("seven codes; OTHER is retired", () => {
    expect(toMarket("eu")).toBe("EU");
    expect(toMarket("OTHER")).toBeNull();
    expect(toMarket("")).toBeNull();
  });

  it("a JP type code proves a Japanese build; anything else proves nothing", () => {
    expect(marketOfCar({ full_model_code: "CBA-NGX10-AHXEX" })).toEqual({ market: "JP", source: "jp_type_code", evidence: "CBA-" });
    expect(marketOfCar({ full_model_code: "6AA-MAXH10-AHXEX" })?.market).toBe("JP");
    for (const code of ["DLA-CR5", "6LA-ZC5", "ZBA-ZC8", "XBU-DE5"]) expect(marketOfCar({ full_model_code: code })?.market).toBe("JP");
    expect(marketOfCar({ full_model_code: "GD-HA6" })).toBeNull();
    expect(marketOfCar({ full_model_code: "NGX10" })).toBeNull();
    expect(marketOfCar({ full_model_code: null })).toBeNull();
  });

  it("'Except EU area' in a European book is still Europe, never Japan", () => {
    expect(marketsNamedBy("Except EU area", "EU")).toMatchObject({ include: ["EU"], otherEdition: null, merged: false });
    expect(marketsNamedBy("EU area", "EU")).toMatchObject({ include: ["EU"], merged: false });
    expect(marketFits({ bookMarket: "EU", remark: "Except EU area", carMarket: "JP" }).fits).toBe(false);
    expect(marketFits({ bookMarket: "EU", remark: "Except EU area", carMarket: "EU" }).fits).toBe(true);
  });

  it("a market other than the book's is another edition", () => {
    expect(marketsNamedBy("EU area", "GEN")).toMatchObject({ include: [], otherEdition: "EU" });
    expect(marketFits({ bookMarket: "JP", remark: "Gulf countries", carMarket: "JP" })).toEqual({ fits: false, why: "other-edition" });
    expect(marketFits({ bookMarket: "US", remark: "US models", carMarket: "US" })).toEqual({ fits: true, why: "remark" });
  });

  it("two markets in one line, or a place with no code, is asked", () => {
    expect(marketsNamedBy("EU area: EN228; Except EU area: unleaded gasoline only", "EU")?.merged).toBe(true);
    expect(marketFits({ bookMarket: "US", remark: "Canada", carMarket: "US" }).why).toBe("unknown-remark");
  });

  it("an unknown car market never fits", () => {
    expect(marketFits({ bookMarket: "JP", remark: null, carMarket: null })).toEqual({ fits: false, why: "unknown-car" });
    expect(marketFits({ bookMarket: "JP", remark: null, carMarket: "JP" })).toEqual({ fits: true, why: "book" });
    expect(marketFits({ bookMarket: "JP", remark: null, carMarket: "EU" }).fits).toBe(false);
  });

  it("no market remark → null", () => {
    expect(marketsNamedBy("4WD", "JP")).toBeNull();
    expect(marketsNamedBy("Engine", "JP")).toBeNull();
  });
});

describe("gateCovers", () => {
  it("wrong engine, unknown engine, the right engine", () => {
    expect(gateCovers({ engineCodes: ["2ZR-FXE"] }, CHR.NGX10_CBA)).toEqual({ fits: false, why: "wrong-engine" });
    expect(gateCovers({ engineCodes: ["2ZR-FXE"] }, CHR.ZYX10)).toEqual({ fits: true, why: "fits" });
    expect(gateCovers({ engineCodes: ["2ZRFXE"] }, CHR.ZYX10).fits).toBe(true);
    expect(gateCovers({ engineCodes: ["2ZR-FXE"] }, { id: "x", label: "x", engineCode: null })).toEqual({ fits: false, why: "unknown-engine" });
  });

  it("not answered / whole line: no engine gate", () => {
    expect(gateCovers({}, CHR.NGX10_CBA).fits).toBe(true);
    expect(gateCovers({ engineCodes: [] }, CHR.NGX10_CBA).fits).toBe(true);
  });

  it("the market gate, once on", () => {
    expect(gateCovers({ market: "JP", marketGate: true }, { ...CHR.ZYX10, market: null })).toEqual({ fits: false, why: "unknown-market" });
    expect(gateCovers({ market: "JP", marketGate: true }, { ...CHR.ZYX10, market: "EU" })).toEqual({ fits: false, why: "wrong-market" });
    expect(gateCovers({ market: "JP", marketGate: true }, { ...CHR.ZYX10, market: "JP" }).fits).toBe(true);
    expect(gateCovers({ market: "JP" }, { ...CHR.ZYX10, market: null }).fits).toBe(true);
  });
});

describe("live case 1 — the JP 1.8 hybrid book (4f3269da)", () => {
  const book = CHR_BOOKS.hybridJp;
  it("its unremarked 0W-16 / 43 L rows go on the 1.8 hybrids only, never a 1.2 turbo", () => {
    expect(tickVersions(null, CHR_ALL, book)).toMatchObject({ ids: CHR_HYBRID_18_IDS, resolved: true });
  });
  it("'Power control unit' goes on the hybrid cars only", () => {
    expect(tickVersions("Power control unit", CHR_ALL, book).ids).toEqual(CHR_HYBRID_18_IDS);
  });
  it("'Gasoline engine' goes on the book's engine", () => {
    expect(tickVersions("Gasoline engine", CHR_ALL, book).ids).toEqual(CHR_HYBRID_18_IDS);
  });
  it("before the owner answers, nothing is ticked and Roam asks for the engine", () => {
    const t = tickVersions(null, CHR_ALL, CHR_BOOKS.notAnswered);
    expect(t).toMatchObject({ ids: [], resolved: false, ask: "engine" });
    expect(tickNote(t, null)).toMatch(/which engine/);
  });
  it("'Power control unit' before the answer: two hybrid engines (1.8, 2.0), so it asks", () => {
    expect(tickVersions("Power control unit", CHR_ALL, CHR_BOOKS.notAnswered)).toMatchObject({ ids: [], ask: "engine" });
  });
  it("the gate reports the cars it turned away", () => {
    expect(tickVersions(null, CHR_ALL, book).refused?.length).toBe(6);
  });
});

describe("live case 2 — the US 2.0 book (066ea17a)", () => {
  it("places on the 2.0 only", () => {
    expect(tickVersions(null, CHR_ALL, CHR_BOOKS.usTwoLitre).ids).toEqual(["zgx10"]);
    expect(tickVersions("Multidrive", CHR_ALL, CHR_BOOKS.usTwoLitre).ids).toEqual(["zgx10"]);
  });
  it("with the market gate on, a US book places nothing on unproven or JP cars", () => {
    const jp = CHR_ALL.map((c) => ({ ...c, market: "JP" }));
    expect(tickVersions(null, jp, { ...CHR_BOOKS.usTwoLitre, market: "US", marketGate: true })).toMatchObject({ ids: [], ask: "none-in-scope" });
  });
});

describe("live case 3 — the two JP 1.2 turbo books", () => {
  it("place on the 1.2 turbos", () => {
    expect(tickVersions(null, CHR_ALL, CHR_BOOKS.turboJp2019).ids).toEqual(CHR_TURBO_IDS);
  });
  it("'Automatic transmission' is the CVT cars (a Toyota book calls the CVT an automatic)", () => {
    expect(tickVersions("Automatic transmission", CHR_ALL, CHR_BOOKS.turboJp2017).ids).toEqual(["ngx10-3ba", "ngx10-cba", "ngx50"]);
  });
  it("the MT car takes the manual gearbox line only", () => {
    expect(tickVersions("Manual transmission", CHR_ALL, CHR_BOOKS.turboJp2017).ids).toEqual(["ngx10-mt"]);
  });
  it("a 2ZR-FXE line in a 1.2 turbo book is another book's car, not a missing vehicle", () => {
    const t = tickVersions("Vehicles with 2ZR-FXE engine", CHR_ALL, CHR_BOOKS.turboJp2019);
    expect(t.missing).toBeUndefined();
    expect(t).toMatchObject({ ids: [], ask: "none-in-scope" });
  });
});

describe("fail-closed", () => {
  it("Step 5b item 4: an equipment word is an option on every car; only part / figure words still wait", () => {
    // Step 5b reverses the old answer for a word that names an OPTION of the car ("with the electric parking brake"): the
    // figure is kept as that option on every car the book covers, so it is no longer a wait. It never becomes a car's
    // plain figure (docs/manuals-self-running-audit.md §5 "Step 5b", items 3-4).
    const whole = tickVersions(null, CHR_ALL, CHR_BOOKS.turboJp2019).ids;
    const t = tickVersions("with the electric parking brake", CHR_ALL, CHR_BOOKS.turboJp2019);
    expect(t).toMatchObject({ ids: whole, resolved: true });
    // A remark left with nothing but a part / figure word still proves no car. Batch C3: "without ..." is the book's own
    // labelled option on every car the book covers - never a wait.
    const part = tickVersions("Rear", CHR_ALL, CHR_BOOKS.turboJp2019);
    expect(part).toMatchObject({ ids: [], resolved: false, ask: "remark" });
    expect(tickNote(part, "Rear")).toMatch(/cannot tell/);
    expect(tickVersions("without the electric parking brake", CHR_ALL, CHR_BOOKS.turboJp2019))
      .toMatchObject({ ids: whole, resolved: true });
  });
  it("the reader's merged market line ticks nothing", () => {
    expect(tickVersions("EU area: EN228; Except EU area: unleaded gasoline only", CHR_ALL, { ...CHR_BOOKS.european, market: "EU" }))
      .toMatchObject({ ids: [], ask: "merged" });
  });
  it("'EU area' in a book recorded GEN is another edition", () => {
    expect(tickVersions("EU area", CHR_ALL, { ...CHR_BOOKS.european, market: "GEN" })).toMatchObject({ ids: [], otherMarket: "Europe" });
  });
  it("tyres and bulbs: the book's cars, only when the engine is known", () => {
    expect(tickWholeBook(CHR_ALL, CHR_BOOKS.hybridJp).ids).toEqual(CHR_HYBRID_18_IDS);
    expect(tickWholeBook(CHR_ALL, CHR_BOOKS.notAnswered)).toMatchObject({ ids: [], ask: "engine" });
    expect(placeRow({ kind: "tyre", key: "tyre_front", appliesTo: "17-inch tires", value: {} }, CHR_ALL, CHR_BOOKS.hybridJp).ids)
      .toEqual(CHR_HYBRID_18_IDS);
  });
  it("a CVT fluid with no heading goes on the CVT cars of the book", () => {
    expect(placeRow({ kind: "fluid", key: "transmission_fluid", appliesTo: null, value: { value: "Toyota Genuine CVT Fluid FE" } }, CHR_ALL, CHR_BOOKS.turboJp2019).ids)
      .toEqual(["ngx10-3ba", "ngx10-cba", "ngx50"]);
  });
});

describe("the Roomy (one book, two engines)", () => {
  const whole = { engineCodes: [] as string[] };
  it("engine codes on the page prove the car even before the owner answers", () => {
    expect(tickVersions("1KR-VET", ROOMY, {}).ids).toEqual(["vet-2wd"]);
    expect(tickVersions("1KR-FE", ROOMY, {}).ids).toEqual(["fe-2wd", "fe-4wd"]);
  });
  it("4WD is one engine, so it is proven; 2WD is two engines, so it waits for the book's engine", () => {
    expect(tickVersions("4WD", ROOMY, {}).ids).toEqual(["fe-4wd"]);
    expect(tickVersions("2WD", ROOMY, {})).toMatchObject({ ids: [], ask: "engine" });
    expect(tickVersions("2WD", ROOMY, whole).ids).toEqual(["fe-2wd", "vet-2wd"]);
  });
  it("turbo / except turbo", () => {
    expect(tickVersions("Turbo", ROOMY, whole).ids).toEqual(["vet-2wd"]);
    expect(tickVersions("Except turbo", ROOMY, whole).ids).toEqual(["fe-2wd", "fe-4wd"]);
  });
  it("a 1KR-VET line in a family with no 1KR-VET is a missing vehicle", () => {
    expect(tickVersions("1KR-VET", ROOMY.slice(0, 2), whole)).toMatchObject({ ids: [], missing: "1KR-VET" });
  });
});

describe("parts and gearboxes", () => {
  it("remarkTargets", () => {
    expect(remarkTargets("power control unit")).toEqual({ parts: ["electric_drive"], rest: "" });
    expect(remarkTargets("intercooler").parts).toEqual(["turbo"]);
    expect(remarkTargets("gasoline engine").parts).toEqual(["engine"]);
  });
  it("hasGearbox: a real automatic is AT / DCT; a CVT is not one by itself", () => {
    expect(hasGearbox("4AT", "automatic")).toBe(true);
    expect(hasGearbox("7DCT", "automatic")).toBe(true);
    expect(hasGearbox("CVT", "automatic")).toBe(false);
    expect(hasGearbox("MT", "automatic")).toBe(false);
    expect(hasGearbox("eCVT", "cvt")).toBe(false);
    expect(hasGearbox(null, "automatic")).toBe(false);
  });
});

describe("code review fixes (29 Nov)", () => {
  const whole = { engineCodes: [] as string[] };
  it("an 'Automatic transmission' line goes on the real automatics when the model has one, never its CVT cars", () => {
    const cars = [
      { id: "at", label: "1.5 4AT", engineCode: "1NZ-FE", transmission: "4AT" },
      { id: "cvt", label: "1.8 CVT", engineCode: "2ZR-FE", transmission: "CVT" },
    ];
    expect(tickVersions("Automatic transmission", cars, whole).ids).toEqual(["at"]);
    // A Toyota book whose only automatic is a CVT (the C-HR) still places it on the CVT cars.
    expect(tickVersions("Automatic transmission", CHR_ALL, CHR_BOOKS.turboJp2017).ids).toEqual(["ngx10-3ba", "ngx10-cba", "ngx50"]);
  });
  it("'Diesel engine' never goes on a petrol car, 'Gasoline engine' never on a diesel", () => {
    const cars = [
      { id: "petrol", label: "2.0 petrol", engineCode: "3ZR-FE", engineType: "Petrol" },
      { id: "diesel", label: "2.2 diesel", engineCode: "2AD-FTV", engineType: "Diesel" },
    ];
    expect(tickVersions("Diesel engine", cars, whole).ids).toEqual(["diesel"]);
    expect(tickVersions("Gasoline engine", cars, whole).ids).toEqual(["petrol"]);
    expect(tickVersions("Diesel engine", [cars[0]], whole)).toMatchObject({ ids: [], ask: "none-in-scope" });
  });
  it("a car that exists in another market is never offered as a missing vehicle", () => {
    const cars = CHR_ALL.map((c) => ({ ...c, market: c.id === "ngx10-mt" ? "EU" : "JP" }));
    const t = tickVersions("Manual transmission", cars, { engineCodes: ["8NR-FTS"], market: "JP", marketGate: true });
    expect(t.missing).toBeUndefined();
    expect(t).toMatchObject({ ids: [], ask: "none-in-scope" });
    // ...and when the model really has no such car, it is still a missing vehicle.
    const noMt = cars.filter((c) => c.id !== "ngx10-mt");
    expect(tickVersions("Manual transmission", noMt, { engineCodes: ["8NR-FTS"], market: "JP", marketGate: true }).missing).toBe("MANUAL GEARBOX");
  });
});

describe("the market release (gate ON): only proven cars of the book's own market", () => {
  // Live 29 Nov: every C-HR version carries a JP type code except the manual-gearbox NGX10 (market unknown).
  const cars = CHR_ALL.map((c) => ({ ...c, market: c.id === "ngx10-mt" ? null : "JP" }));
  it("a JP 1.2 turbo book fills the JP turbos and never the unproven MT car", () => {
    const t = tickVersions(null, cars, { engineCodes: ["8NR-FTS"], market: "JP", marketGate: true });
    expect(t.ids).toEqual(["ngx10-3ba", "ngx10-cba", "ngx50"]);
    expect(t.refused).toContain("ngx10-mt");
  });
  it("the European edition fills no Japanese car", () => {
    // ...and since the MT car's market is not proven (it may be the European build), Roam asks for it.
    expect(tickVersions(null, cars, { engineCodes: ["8NR-FTS"], market: "EU", marketGate: true })).toMatchObject({ ids: [], ask: "car-market" });
    const allJp = CHR_ALL.map((c) => ({ ...c, market: "JP" }));
    expect(tickVersions(null, allJp, { engineCodes: ["8NR-FTS"], market: "EU", marketGate: true })).toMatchObject({ ids: [], ask: "none-in-scope" });
  });
  it("cars with no proven market: no car, and Roam asks for the market", () => {
    const unknown = CHR_ALL.map((c) => ({ ...c, market: null }));
    const t = tickWholeBook(unknown, { engineCodes: ["8NR-FTS"], market: "JP", marketGate: true });
    expect(t).toMatchObject({ ids: [], ask: "car-market" });
    expect(tickNote(t, null)).toMatch(/no proven market/);
  });
  it("'Except EU area' in a European book ticks European cars only, never Japan", () => {
    const mixed = [{ ...CHR.NGX10_CBA, market: "JP" }, { ...CHR.NGX10_3BA, id: "eu", market: "EU" }];
    expect(tickVersions("Except EU area", mixed, { engineCodes: ["8NR-FTS"], market: "EU", marketGate: true }).ids).toEqual(["eu"]);
  });
});

describe("fuel words (BU-ENG-21): a value for CNG / diesel / petrol / hybrid cars narrows to them", () => {
  it("the Probox CNG note goes on the CNG van only (NCP52V)", () => {
    // The books print ガソリン車 and ＣＮＧ車 side by side (PDF p. 331 / 351 / 339), and NCP52V · 1NZ-FNE（1.5L CNG）
    // in their 型式 table. The stored note the reader wrote is "CNG vehicles".
    for (const note of ["CNG vehicles", "ＣＮＧ車", "CNG車", "圧縮天然ガス", "1NZ-FNE（1.5L CNG）"]) {
      expect(tickVersions(note, PROBOX, PROBOX_BOOK).ids, note).toEqual(["ncp52v"]);
    }
    // The other line of the same table is for the petrol vans, never the CNG van.
    expect(tickVersions("Gasoline vehicles", PROBOX, PROBOX_BOOK).ids).toEqual(PROBOX_PETROL_IDS);
  });

  it("a fuel word with no matching car stays waiting, never every car", () => {
    // The 2013 book's saved engine answer is 1NZ-FE + 2NZ-FE, so its CNG van is another engine: no car, a reason.
    const t = tickVersions("CNG vehicles", PROBOX, { engineCodes: ["1NZ-FE", "2NZ-FE"], market: "JP", marketGate: true });
    expect(t).toMatchObject({ ids: [], resolved: false, refused: ["ncp52v"] });
    expect(tickNote(t, "CNG vehicles")).toMatch(/none of these cars/);
    // A petrol note in a diesel-only scope is no car either.
    const p = tickVersions("Gasoline vehicles", HIACE.filter((c) => c.id !== "trh200v"), HIACE_BOOK);
    expect(p.ids).toEqual([]);
    expect(tickNote(p, "Gasoline vehicles")).toBeTruthy();
  });

  it("diesel and petrol notes on the HiAce go on their own engines", () => {
    expect(tickVersions("Diesel vehicles, 2WD", HIACE, HIACE_BOOK).ids).toEqual(["kdh201v", "gdh201v"]);
    expect(tickVersions("Diesel vehicles", HIACE, HIACE_BOOK).ids).toEqual(["kdh201v", "gdh201v"]);
    expect(tickVersions("Diesel", HIACE, HIACE_BOOK).ids).toEqual(["kdh201v", "gdh201v"]);
    expect(tickVersions("Gasoline vehicles, 2WD", HIACE, HIACE_BOOK).ids).toEqual(["trh200v"]);
    expect(tickVersions("ガソリン車", HIACE, HIACE_BOOK).ids).toEqual(["trh200v"]);
  });

  it("a hybrid book's ガソリン line keeps its hybrid car", () => {
    // 2ZR-FXE（1.8L ガソリン）: the hybrid's engine is petrol, so the fuel word includes the hybrid car (ZYX11).
    expect(tickVersions("2ZR-FXE（1.8L ガソリン）", CHR_FUEL, { engineCodes: ["2ZR-FXE", "8NR-FTS"], market: "JP", marketGate: true }).ids).toEqual(["zyx11"]);
    // BU-ENG-48 (Claude's check): `ガソリン車` is the petrol CAR. In a scope holding only the hybrid it is another car's
    // figure, so it waits for the petrol car instead of landing on the hybrid (live: 0 such Japanese remarks).
    // (The petrol C-HR is in the catalogue but the gate turned it away, so the reason is "another book's car".)
    expect(tickVersions("ガソリン車", CHR_FUEL, { engineCodes: ["2ZR-FXE"], market: "JP", marketGate: true })).toMatchObject({ ids: [], resolved: false });
    // A book written for petrol and hybrid alike (BU-ENG-05's both-fuel note) is every car it covers, never none.
    expect(tickVersions("ハイブリッド車特有の語句はガソリン車特有の語句の後ろに書かれています", CHR_FUEL, { engineCodes: [], market: "JP", marketGate: true }).ids)
      .toEqual(["zyx11", "ngx10"]);
    // "Hybrid system" is a part of the car, not a fuel: the part rule still ticks the hybrid car.
    expect(tickVersions("Hybrid system", CHR_FUEL, { engineCodes: [], market: "JP", marketGate: true }).ids).toEqual(["zyx11"]);
  });
});

describe("BU-ENG-37: the 2021-12 Pixis Van's four cars are four cars", () => {
  it("a KF-VET figure ticks only the two turbo cars; a KF-VE figure only the two non-turbo ones", () => {
    expect(tickVersions("KF-VET", PIXIS_VAN_CARS, PIXIS_VAN_BOOK).ids).toEqual(PIXIS_VAN_IDS.turbo);
    expect(tickVersions("KF-VE", PIXIS_VAN_CARS, PIXIS_VAN_BOOK).ids).toEqual(PIXIS_VAN_IDS.nonTurbo);
    expect(tickVersions("KF-VET（ガソリン）", PIXIS_VAN_CARS, PIXIS_VAN_BOOK).ids).toEqual(PIXIS_VAN_IDS.turbo);
    // The engine code is matched whole: a `KF-VET` figure never ticks the older `KF` car either (BU-ENG-36's 2011 car).
    const kfOnly = [{ id: "kf", label: "Pixis Van 2011", engineCode: "KF", drivetrain: "FR", market: "JP" }];
    expect(tickVersions("KF-VET", kfOnly, PIXIS_VAN_BOOK).ids).toEqual([]);
    expect(tickVersions("KF-VE", kfOnly, PIXIS_VAN_BOOK).ids).toEqual([]);
  });

  it("ターボ車 ticks the turbo cars and ターボ車以外 the non-turbo ones — the book's own words", () => {
    expect(tickVersions("ターボ車", PIXIS_VAN_CARS, PIXIS_VAN_BOOK).ids).toEqual(PIXIS_VAN_IDS.turbo);
    expect(tickVersions("ターボ車以外", PIXIS_VAN_CARS, PIXIS_VAN_BOOK).ids).toEqual(PIXIS_VAN_IDS.nonTurbo);
  });

  it("a 2WD figure ticks only the S700M cars and a 4WD figure only the S710M cars", () => {
    expect(tickVersions("2WD 車（後輪駆動）", PIXIS_VAN_CARS, PIXIS_VAN_BOOK).ids).toEqual(PIXIS_VAN_IDS.s700m);
    expect(tickVersions("4WD 車（4 輪駆動）", PIXIS_VAN_CARS, PIXIS_VAN_BOOK).ids).toEqual(PIXIS_VAN_IDS.s710m);
  });
});

// ---------------------------------------------------------------------------
// BU-ENG-38 (30 Nov 2026): the Pixis Van cars carry the gearboxes and drives their own pages print, the books'
// remarks name them, a differential remark names a differential, and the words that describe a figure never stop a
// placement. Every remark below is one the live books produced (read-only, 30 Nov).
// ---------------------------------------------------------------------------

describe("BU-ENG-38 (a): a gearbox remark ticks the cars that gearbox and its other words name", () => {
  it("the 2011–2021 generation (5MT / 4AT, 2WD / 4WD, turbo / non-turbo)", () => {
    expect(tickVersions("Turbo, A/T", PIXIS_VAN_2011_CARS, PIXIS_VAN_2011_BOOK).ids).toEqual(["tb-4at-2wd", "tb-4at-4wd"]);
    expect(tickVersions("Except turbo, M/T", PIXIS_VAN_2011_CARS, PIXIS_VAN_2011_BOOK).ids).toEqual(["na-5mt-2wd", "na-5mt-4wd"]);
    expect(tickVersions("Automatic transmission, 4WD", PIXIS_VAN_2011_CARS, PIXIS_VAN_2011_BOOK).ids).toEqual(["na-4at-4wd", "tb-4at-4wd"]);
    expect(tickVersions("M/T, 2WD", PIXIS_VAN_2011_CARS, PIXIS_VAN_2011_BOOK).ids).toEqual(["na-5mt-2wd", "tb-5mt-2wd"]);
    // The reader dropped the slash on four rows ("Except turbo, AT"): the upper-case token is still the gearbox.
    expect(tickVersions("Except turbo, AT", PIXIS_VAN_2011_CARS, PIXIS_VAN_2011_BOOK).ids).toEqual(["na-4at-2wd", "na-4at-4wd"]);
    expect(tickVersions("Except turbo, MT", PIXIS_VAN_2011_CARS, PIXIS_VAN_2011_BOOK).ids).toEqual(["na-5mt-2wd", "na-5mt-4wd"]);
  });

  it("the 2021– generation (CVT / 5MT beside the four 車両仕様 rows)", () => {
    expect(tickVersions("Turbo, A/T", PIXIS_VAN_2021_CARS, PIXIS_VAN_BOOK).ids).toEqual(PIXIS_VAN_2021_IDS.turboAutomatic);
    expect(tickVersions("Except turbo, M/T", PIXIS_VAN_2021_CARS, PIXIS_VAN_BOOK).ids).toEqual(PIXIS_VAN_2021_IDS.nonTurboManual);
    expect(tickVersions("Automatic transmission, 4WD", PIXIS_VAN_2021_CARS, PIXIS_VAN_BOOK).ids).toEqual(PIXIS_VAN_2021_IDS.fourWheelAutomatic);
    // The live remark uses the book's own table wording (p.404, printed p.400): マニュアルトランスミッション＆トランスファー.
    expect(tickVersions("Manual transmission, 2WD", PIXIS_VAN_2021_CARS, PIXIS_VAN_BOOK).ids).toEqual(["s700m-kfve-5mt", "s700m-kfvet-5mt"]);
  });

  it("A/T, M/T, A車 and M車 are the book's gearbox words; T車 and T/M name no gearbox Roam can prove", () => {
    // p.255 / p.256 print `M/T車` / `A/T車`; the reader also wrote them short as `A車` / `M車`.
    expect(gearboxOf("a t")).toBe("automatic");
    expect(gearboxOf("m t")).toBe("manual");
    expect(tickVersions("A車", PIXIS_VAN_2011_CARS, PIXIS_VAN_2011_BOOK).ids).toEqual(PIXIS_VAN_2011_IDS.automatic);
    expect(tickVersions("M車", PIXIS_VAN_2011_CARS, PIXIS_VAN_2011_BOOK).ids).toEqual(PIXIS_VAN_2011_IDS.manual);
    // Step 5b item 3 reverses the 4c answer: an option word is an option on ANY key, so "with rear heater" beside a
    // gearbox word is the manual cars' rear-heater figure (kept as that option), not a wait.
    expect(tickVersions("M車, with rear heater", PIXIS_VAN_2011_CARS, PIXIS_VAN_2011_BOOK).ids)
      .toEqual(PIXIS_VAN_2011_IDS.manual);
    // `T車` and `T/M` are not words these books print: the reader's truncations carry two different rows' figures
    // (live: `T車` 5.3 and `T/M` 5.4). Step 5b item 4 keeps each as the option the page prints on every car instead of a
    // wait, and the book still has no gearbox for that figure — nothing is guessed about one.
    for (const note of ["T車", "T/M"]) {
      expect(tickVersions(note, PIXIS_VAN_2011_CARS, PIXIS_VAN_2011_BOOK).ids, note).toEqual(PIXIS_VAN_2011_CARS.map((c) => c.id));
    }
  });
});

describe("BU-ENG-38 (b): a gearbox remark on a scope with no gearbox on record is a missing vehicle", () => {
  it("says the gearbox is missing, so the book's banner offers that car", () => {
    expect(tickVersions("A/T", PIXIS_VAN_CARS, PIXIS_VAN_BOOK)).toMatchObject({ ids: [], resolved: false, missing: "AUTOMATIC GEARBOX" });
    expect(tickVersions("M/T", PIXIS_VAN_CARS, PIXIS_VAN_BOOK)).toMatchObject({ ids: [], resolved: false, missing: "MANUAL GEARBOX" });
    expect(tickVersions("CVT", PIXIS_VAN_CARS, PIXIS_VAN_BOOK)).toMatchObject({ ids: [], resolved: false, missing: "CVT" });
    const note = tickNote(tickVersions("Automatic transmission", PIXIS_VAN_CARS, PIXIS_VAN_BOOK), "Automatic transmission");
    expect(note).toMatch(/AUTOMATIC GEARBOX/);
  });

  it("when some cars record a gearbox and some do not, nothing changes: Roam asks", () => {
    const mixed = [{ id: "mt", label: "5MT car", engineCode: "KF", transmission: "5MT", market: "JP" }, { id: "none", label: "no gearbox", engineCode: "KF", market: "JP" }];
    expect(tickVersions("A/T", mixed, { market: "JP", marketGate: true })).toMatchObject({ ids: [], ask: "remark" });
    // Every car on record without the gearbox the page names: still a missing vehicle, exactly as before.
    const allRecorded = [PIXIS_VAN_2021_CARS[0], PIXIS_VAN_2021_CARS[1]];
    expect(tickVersions("CVT", allRecorded, PIXIS_VAN_BOOK).ids).toEqual(["s700m-kfve-cvt"]);
    expect(tickVersions("Automatic transmission", [{ ...PIXIS_VAN_2021_CARS[1] }], PIXIS_VAN_BOOK).missing).toBe("AUTOMATIC GEARBOX");
  });
});

describe("BU-ENG-38 (c): on a differential key, Front / Rear name the differential, not the car", () => {
  const cars = [
    { id: "ff", label: "FF car", engineCode: "1KR-FE", drivetrain: "FF", market: "JP" },
    { id: "fr", label: "FR car", engineCode: "1KR-FE", drivetrain: "FR", market: "JP" },
    { id: "4wd", label: "4WD car", engineCode: "1KR-FE", drivetrain: "4WD", market: "JP" },
  ];
  const book = { market: "JP", marketGate: true };
  const diff = (appliesTo: string) => placeRow({ kind: "fluid", key: "differential_oil_capacity_l", appliesTo, value: { value: "1.1", unit: "L" } }, cars, book);
  const ids = (appliesTo: string) => diff(appliesTo).ids;

  it("Rear ticks the rear-drive and 4WD cars", () => {
    expect(ids("Rear")).toEqual(["fr", "4wd"]);
  });

  // C4c-4 (docs/manuals-self-running-audit.md Step 4c, 3 Dec 2026): a front differential has its own key now, so its
  // figure is kept and placed on the front-drive / four-wheel-drive cars. Live: the HiAce 2017 book's "Front, 4WD"
  // 1.3 L and "Rear, 4WD" 3.4 L used to wait and land on the same two vans.
  it("Front places under the front differential's own key", () => {
    expect(ids("Front"), "Front").toEqual(["ff", "4wd"]);
    // A word after the part ("(4WD vehicles)", "4WD, front") narrows the cars again, exactly as on the rear one.
    expect(ids("Front (4WD vehicles)")).toEqual(["4wd"]);
    expect(ids("4WD, front")).toEqual(["4wd"]);
    for (const note of ["Front", "Front (4WD vehicles)", "4WD, front"]) {
      expect(specKeyFor("fluid", "differential_oil_capacity_l", note).key, note).toBe("differential_front_oil_capacity_l");
    }
  });

  it("on an FF + 4WD scope, Rear is only the 4WD and Front is both", () => {
    const ff4wd = cars.filter((c) => c.id !== "fr");
    const tick = (appliesTo: string) => placeRow({ kind: "fluid", key: "differential_oil_capacity_l", appliesTo, value: { value: "0.5", unit: "L" } }, ff4wd, book).ids;
    expect(tick("Rear")).toEqual(["4wd"]);
    expect(tick("Front")).toEqual(["ff", "4wd"]);
  });

  it("the differential word is only read on a differential key", () => {
    expect(placeRow({ kind: "fluid", key: "brake_fluid", appliesTo: "Rear", value: {} }, cars, book).ids).toEqual([]);
  });
});

describe("BU-ENG-38 (d): wording that describes the figure never stops a placement", () => {
  const cars = PIXIS_VAN_2021_CARS;
  const place = (appliesTo: string | null, key = "coolant_capacity_l") =>
    placeRow({ kind: "fluid", key, appliesTo, value: { value: "5.8", unit: "L" } }, cars, PIXIS_VAN_BOOK);

  it("drain / including transfer still place; total capacity and an option word wait (S1/S2)", () => {
    const plain = place(null);
    expect(plain.ids.length).toBeGreaterThan(0);
    // `drain` is the capacity the key holds, and the coverage / row qualifier words narrow nothing: those place.
    for (const note of ["drain", "including transfer", "including transmission", "Except above"]) {
      expect(place(note).ids, note).toEqual(plain.ids);
      expect(tickNote(place(note), note), note).toBeNull();
    }
    // BU-ENG-75/76 (3 Dec 2026): the four words the old list threw away are no longer thrown away. The dry fill is not
    // the drain figure, so it waits (S2). Step 5b item 3: "with rear heater" and "cold-weather specification" are the
    // car's OPTION, so they are kept as that option on every car instead of waiting; "without rear heater" is the
    // opposite figure and which cars lack it is not proved, so it still waits (rule 1: the car is unclear).
    for (const note of ["total capacity"]) {
      const t = place(note);
      expect(t.ids, note).toEqual([]);
      expect(t.resolved, note).toBe(false);
      expect(t.ask, note).toBe("remark");
      expect(tickNote(t, note), note).not.toBeNull();
    }
    // Batch C3: "without rear heater" is the book's labelled option on every car too.
    for (const note of ["with rear heater", "cold-weather specification", "without rear heater"]) {
      const t = place(note);
      expect(t.ids, note).toEqual(plain.ids);
      expect(tickNote(t, note), note).toBeNull();
    }
    expect(tickNote(place("total capacity"), "total capacity")).toMatch(/total/i);
  });

  it("the drain figure places and the total-capacity figure beside it waits", () => {
    // Live: `A/T, 2WD (drain)` 1.7 and `A/T, 2WD (total capacity)` 4.6 are the two quantities of the same gearbox, so
    // the dry fill must not be written under the capacity key as a second value for the same car (S2).
    expect(place("A/T, 2WD (drain)").ids).toEqual(["s700m-kfve-cvt", "s700m-kfvet-cvt"]);
    expect(place("A/T, 2WD (total capacity)").ids).toEqual([]);
    expect(place("M/T, 4WD (including transfer)", "transmission_fluid_capacity_l").ids).toEqual(["s710m-kfve-5mt", "s710m-kfvet-5mt"]);
    // S1: the remark keeps the option word, so the row shows it on the check screen.
    expect(withoutFigureWords("Manual transmission, with rear heater")).toContain("with rear heater");
  });

  it("an EV transaxle remark is a part of the car, so the BEV book's fluid goes on its only car", () => {
    const bev = [{ id: "s781m", label: "Pixis Van (BEV) S781M", engineCode: "1CG", fuelType: "Electric", fuelCategory: "Electric", drivetrain: "FR", market: "JP" }];
    const book = { engineCodes: ["1CG"], market: "JP", marketGate: true };
    expect(placeRow({ kind: "fluid", key: "transmission_fluid", appliesTo: "eAxle (EV transaxle)", value: { value: "e-Transaxle Fluid TE" } }, bev, book).ids).toEqual(["s781m"]);
    expect(placeRow({ kind: "fluid", key: "transmission_fluid_capacity_l", appliesTo: "eAxle (EV transaxle)", value: { value: "3.7", unit: "L" } }, bev, book).ids).toEqual(["s781m"]);
  });
});

describe("BU-ENG-39: the body the page prints decides the car, never the other body", () => {
  // The Lite Ace / Town Ace book's 型式 table prints S402M / S412M バン (FR / 4WD) and S402U / S412U トラック
  // (FR / 4WD), and its service pages tag a figure "Van, full load" / "Truck, light load". Live after the paste.
  const cars = [
    { id: "lite-van-2wd", label: "2008–2020 · 2WD · 3SZ-VE", engineCode: "3SZ-VE", bodyType: "Van", drivetrain: "2WD", market: "JP" },
    { id: "lite-van-4wd", label: "2008–2020 · 4WD · 3SZ-VE", engineCode: "3SZ-VE", bodyType: "Van", drivetrain: "4WD", market: "JP" },
    { id: "towa-van-2wd", label: "2008–2020 · 2WD · 3SZ-VE", engineCode: "3SZ-VE", bodyType: "Van", drivetrain: "2WD", market: "JP" },
    { id: "towa-van-4wd", label: "2008–2020 · 4WD · 3SZ-VE", engineCode: "3SZ-VE", bodyType: "Van", drivetrain: "4WD", market: "JP" },
    { id: "lite-truck-2wd", label: "2008–2020 · 2WD · 3SZ-VE", engineCode: "3SZ-VE", bodyType: "Truck", drivetrain: "2WD", market: "JP" },
    { id: "lite-truck-4wd", label: "2008–2020 · 4WD · 3SZ-VE", engineCode: "3SZ-VE", bodyType: "Truck", drivetrain: "4WD", market: "JP" },
    { id: "towa-truck-2wd", label: "2008–2020 · 2WD · 3SZ-VE", engineCode: "3SZ-VE", bodyType: "Truck", drivetrain: "2WD", market: "JP" },
    { id: "towa-truck-4wd", label: "2008–2020 · 4WD · 3SZ-VE", engineCode: "3SZ-VE", bodyType: "Truck", drivetrain: "4WD", market: "JP" },
  ];
  const book = { engineCodes: ["3SZ-VE"], market: "JP", marketGate: true };
  const VAN = ["lite-van-2wd", "lite-van-4wd", "towa-van-2wd", "towa-van-4wd"];
  const TRUCK = ["lite-truck-2wd", "lite-truck-4wd", "towa-truck-2wd", "towa-truck-4wd"];

  it("a van figure ticks every van; a truck figure every truck; neither the other body", () => {
    expect(tickVersions("Van, full load", cars, book).ids).toEqual(VAN);
    expect(tickVersions("Truck, light load", cars, book).ids).toEqual(TRUCK);
    expect(tickVersions("バン", cars, book).ids).toEqual(VAN);
    expect(tickVersions("トラック", cars, book).ids).toEqual(TRUCK);
  });

  it("a truck figure never ticks a van — also with a drive word beside it", () => {
    expect(tickVersions("Truck, 4WD", cars, book).ids).toEqual(["lite-truck-4wd", "towa-truck-4wd"]);
    expect(tickVersions("Van, 2WD", cars, book).ids).toEqual(["lite-van-2wd", "towa-van-2wd"]);
    for (const note of ["Truck, full load", "Truck, light load", "トラック", "Truck, 4WD"]) {
      const ids = tickVersions(note, cars, book).ids;
      expect(ids.some((id) => VAN.includes(id)), note).toBe(false);
    }
  });

  it("a tyre row that names a body is placed by it, not the whole book", () => {
    const tyre = (appliesTo: string) => placeRow({ kind: "tyre", key: "front", appliesTo, value: { value: "220", unit: "kPa" } }, cars, book).ids;
    expect(tyre("Truck, full load")).toEqual(TRUCK);
    expect(tyre("Van, light load")).toEqual(VAN);
    // A tyre row that names no body still covers the whole book, exactly as before.
    expect(tyre("165R13 8PR")).toEqual([...VAN, ...TRUCK]);
  });

  it("a body the book's cars do not have asks the owner; it is never guessed", () => {
    expect(tickVersions("Bus", cars, book)).toMatchObject({ ids: [], resolved: false, ask: "remark" });
  });
});
describe("BU-ENG-41: the book's powertrain and its printed codes decide the cars", () => {
  const crownBook = (book: Record<string, unknown>) => book as never;
  /** The owner said the book is for the whole line: the engine check never empties these ticks. */
  const whole = crownBook({ engineCodes: [] });

  it("(e) a PHEV book never ticks an HEV car on the same engine", () => {
    // The Crown HEV is on A25A-FXS, the same engine as the PHEV: only the powertrain tells them apart.
    expect(tickVersions(null, [...CROWN], crownBook(CROWN_PHEV_BOOK)).ids).toEqual(CROWN_IDS.phev);
    expect(tickVersions(null, [...CROWN], crownBook(CROWN_PHEV_BOOK)).ids).not.toContain("crown-hev");
    // And never the cars of another model on that same pattern (the Prius pair on M20A-FXS).
    expect(tickVersions(null, [...CROWN], crownBook({ engineCodes: ["M20A-FXS"], market: "JP", marketGate: true, powertrain: "phev" })).ids).toEqual(["prius-phev"]);
    // The HEV book gets the HEV car, not the PHEV.
    expect(tickVersions(null, [...CROWN], crownBook(CROWN_HEV_BOOK)).ids).toEqual(CROWN_IDS.hev);
  });

  it("(e) the FCEV book ticks its fuel-cell car only", () => {
    expect(tickVersions(null, [...CROWN], crownBook(CROWN_FCEV_BOOK)).ids).toEqual(CROWN_IDS.fcev);
    expect(tickVersions(null, [...CROWN], crownBook(CROWN_FCEV_BOOK)).ids).not.toContain("crown-hev");
  });

  it("(e) a book that proves its powertrain and prints no table fills only that powertrain", () => {
    expect(tickVersions(null, [...CROWN], crownBook(CROWN_PHEV_NO_CODES)).ids).toEqual(CROWN_IDS.phev);
  });

  it("(e) a book that prints 型式 codes fills only the cars those codes name", () => {
    expect(tickVersions(null, [...CROWN], crownBook(CROWN_CODES_ONLY)).ids).toEqual(CROWN_IDS.phev);
    // A code no car carries: the families the book is linked to decide, and both Crown cars are in that family.
    expect(tickVersions(null, [...CROWN], crownBook(CROWN_FAMILY_ONLY)).ids).toEqual(["crown-hev", "crown-phev"]);
  });

  it("(e) 'inverter' ticks every car with an electric drive, never the petrol or mild-hybrid ones", () => {
    expect(tickVersions("Inverter", [...CROWN], whole).ids).toEqual(CROWN_IDS.electricDrive);
    expect(tickVersions("Inverter", [...CROWN], whole).ids).not.toContain("crown-ice");
    // The same coolant inside the PHEV book's own scope: its car only.
    expect(tickVersions("Inverter", [...CROWN], crownBook(CROWN_PHEV_BOOK)).ids).toEqual(CROWN_IDS.phev);
    // A mild hybrid has no electric drive to cool.
    const mhev = [{ id: "mhev", label: "1.5 Mild Hybrid", engineType: "Mild Hybrid", fuelType: "Petrol", fuelCategory: "Gas", powertrain: "mhev", market: "JP" }];
    expect(tickVersions("Inverter", mhev, whole)).toMatchObject({ ids: [], missing: "ELECTRIC DRIVE" });
  });

  it("BU-ENG-65: 'Drive battery coolant' / 駆動用電池 / 'traction battery' is an electric-drive part", () => {
    // The RAV4 PHEV 2026 book (PDF p.622) prints the traction battery's coolant as 駆動用電池 / トヨタ純正駆動用バッテリー
    // クーラント; the reader saved the remark as "Drive battery coolant". It is the electric-drive car's, never a
    // petrol car's and never a mild hybrid's.
    expect(remarkTargets("drive battery coolant")).toEqual({ parts: ["electric_drive"], rest: "" });
    expect(remarkTargets("traction battery")).toEqual({ parts: ["electric_drive"], rest: "" });
    expect(tickVersions("Drive battery coolant", [...CROWN], whole).ids).toEqual(CROWN_IDS.electricDrive);
    expect(tickVersions("Traction battery", [...CROWN], whole).ids).toEqual(CROWN_IDS.electricDrive);
    expect(tickVersions("駆動用電池", [...CROWN], whole).ids).toEqual(CROWN_IDS.electricDrive);
    // A PHEV-only book's scope: its own car only, the same as the PCU already is.
    expect(tickVersions("駆動用電池", [...CROWN], crownBook(CROWN_PHEV_BOOK)).ids).toEqual(CROWN_IDS.phev);
    expect(tickVersions("Drive battery coolant", [...CROWN], crownBook(CROWN_PHEV_BOOK)).ids).toEqual(CROWN_IDS.phev);
    // A petrol car's book proves no electric-drive car, so the value waits (never a wrong car).
    const petrolBook = crownBook({ engineCodes: [], powertrain: "ice", market: "JP", marketGate: true });
    expect(tickVersions("Drive battery coolant", [{ id: "crown-ice", label: "Crown 2.4 turbo", engineType: "Turbo", fuelType: "Petrol", fuelCategory: "Gas", powertrain: "ice", market: "JP" }], petrolBook)).toMatchObject({ ids: [], missing: "ELECTRIC DRIVE" });
  });

  it("BU-ENG-44: the Harrier's 'Motor and inverter' / 'Rear motor transaxle' words; a rear motor is a 4WD car's", () => {
    // Harrier Hybrid 2012 p.512 prints these remarks; the same Harrier car range has a 2WD and a 4WD hybrid.
    const harrier = [
      { id: "petrol", label: "2.4", engineCode: "2AZ-FE", engineType: "Petrol", drivetrain: "2WD", powertrain: "ice", market: "JP" },
      { id: "hev-2wd", label: "2.5 hybrid", engineCode: "2AR-FXE", engineType: "Hybrid", drivetrain: "2WD", powertrain: "hev", market: "JP" },
      { id: "hev-4wd", label: "2.5 hybrid", engineCode: "2AR-FXE", engineType: "Hybrid", drivetrain: "4WD", powertrain: "hev", market: "JP" },
    ];
    const book = { engineCodes: [] as string[] };
    expect(tickVersions("Motor and inverter", harrier, book).ids).toEqual(["hev-2wd", "hev-4wd"]);
    expect(tickVersions("Electric motor and inverter", harrier, book).ids).toEqual(["hev-2wd", "hev-4wd"]);
    expect(tickVersions("Rear motor transaxle fluid", harrier, book).ids).toEqual(["hev-4wd"]);
    expect(tickVersions("Rear motor transaxle", harrier, book).ids).toEqual(["hev-4wd"]);
    expect(tickVersions("Rear electric motor", harrier, book).ids).toEqual(["hev-4wd"]);
    // No 4WD hybrid in scope: the rear motor's figure is a missing 4WD car, never the 2WD one.
    expect(tickVersions("Rear motor transaxle", harrier.slice(0, 2), book)).toMatchObject({ ids: [], missing: "4WD" });
    // "Motor oil" is still not an electric-drive part.
    expect(tickVersions("Motor oil", harrier, book).ids).not.toEqual(["hev-2wd", "hev-4wd"]);
  });

  it("(e) 'FC stack' ticks only a fuel-cell car, in the book's own words too", () => {
    expect(tickVersions("FC stack", [...CROWN], whole).ids).toEqual(CROWN_IDS.fcev);
    expect(tickVersions("FC スタック", [...CROWN], whole).ids).toEqual(CROWN_IDS.fcev);
    expect(tickVersions("Fuel cell stack", [...CROWN], whole).ids).toEqual(CROWN_IDS.fcev);
    expect(tickVersions("FC stack", [...CROWN], crownBook(CROWN_FCEV_BOOK)).ids).toEqual(CROWN_IDS.fcev);
  });

  it("(e) 'plug-in hybrid vehicles' ticks only the plug-in hybrids, in either language", () => {
    expect(tickVersions("plug-in hybrid vehicles", [...CROWN], whole).ids).toEqual(CROWN_IDS.plugin);
    expect(tickVersions("プラグインハイブリッド車", [...CROWN], whole).ids).toEqual(CROWN_IDS.plugin);
    expect(tickVersions("PHV", [...CROWN], whole).ids).toEqual(CROWN_IDS.plugin);
  });

  it("the car's own powertrain is read from its column, else from its fuel and engine words", () => {
    expect(powertrainOfCar({ id: "a", label: "", powertrain: "phev" })).toBe("phev");
    expect(powertrainOfCar({ id: "a", label: "", fuelType: "Electric", fuelCategory: "Electric" })).toBe("bev");
    expect(powertrainOfCar({ id: "a", label: "", fuelType: "Hydrogen", fuelCategory: "Hydrogen", engineType: "Fuel Cell" })).toBe("fcev");
    // Only a named hydrogen engine is ice; a hydrogen car whose engine is not named is not proven (Claude's check, 1 Dec).
    expect(powertrainOfCar({ id: "a", label: "", fuelType: "Hydrogen", fuelCategory: "Hydrogen", engineType: "Hydrogen Engine Turbo" })).toBe("ice");
    expect(powertrainOfCar({ id: "a", label: "", fuelType: "Hydrogen", fuelCategory: "Hydrogen", engineType: "Turbo" })).toBeNull();
    expect(powertrainOfCar({ id: "a", label: "", fuelType: "Hybrid(petrol)", engineType: "Plug-in Hybrid" })).toBe("phev");
    expect(powertrainOfCar({ id: "a", label: "", fuelType: "Hybrid(petrol)", engineType: "Mild Hybrid" })).toBe("mhev");
    expect(powertrainOfCar({ id: "a", label: "", fuelType: "Petrol", fuelCategory: "Gas" })).toBe("ice");
    expect(powertrainOfCar({ id: "a", label: "" })).toBeNull();
  });

  it("the book's powertrain never fills a car whose own powertrain is not proven", () => {
    const bare = [{ id: "bare", label: "Crown A25A-FXS", engineCode: "A25A-FXS", market: "JP" }];
    expect(tickVersions(null, bare, crownBook(CROWN_PHEV_NO_CODES)).ids).toEqual([]);
  });

  it("a hydrogen and an LPG word reach only their own fuel, and a flex-fuel word a petrol engine", () => {
    const cars = [
      { id: "fcev", label: "Fuel cell", fuelType: "Hydrogen", fuelCategory: "Hydrogen", engineType: "Fuel Cell", powertrain: "fcev", market: "JP" },
      { id: "h2ice", label: "Hydrogen engine", fuelType: "Hydrogen", fuelCategory: "Hydrogen", engineType: "Turbo", powertrain: "ice", market: "JP" },
      { id: "lpg", label: "LPG", fuelType: "LPG", fuelCategory: "LPG", powertrain: "ice", market: "JP" },
      { id: "lpghev", label: "LPG hybrid", fuelType: "Hybrid(LPG)", fuelCategory: "Hybrid", powertrain: "hev", market: "JP" },
      { id: "flex", label: "Flex", fuelType: "Petrol/E85", fuelCategory: "Gas", powertrain: "ice", market: "JP" },
    ];
    expect(tickVersions("Hydrogen fuel cell", cars, whole).ids).toEqual(["fcev"]);
    expect(tickVersions("水素", cars, whole).ids).toEqual(["fcev", "h2ice"]);
    expect(tickVersions("LPG", cars, whole).ids).toEqual(["lpg", "lpghev"]);
    expect(tickVersions("E85", cars, whole).ids).toEqual(["flex"]);
  });
});

// ---------------------------------------------------------------------------
// BU-ENG-42 (1 Dec 2026): the Crown S210 cars the books print. The 2012 book's own 仕様一覧 (PDF p.391, printed p.389)
// prints リヤディファレンシャル 4GR-FSE 1.15 L / 2GR-FSE 1.35 L, and its engine-oil page (p.389) prints エンジンオイル FR 車 5.9 / 6.3
// and 4WD 車 6.0 / 6.4. Adding the 4WD GRS211 made two old rules matter: a differential figure that names an engine, and
// an engine named together with 後輪駆動 / FR.
// ---------------------------------------------------------------------------

describe("BU-ENG-42 (a): a differential figure that names an engine is that engine's car", () => {
  // 型式 · engine · drive, exactly the table's rows (GRS211 is the 4WD 2.5 L, GRS214 the 3.5 L).
  const cars = [
    { id: "grs210", label: "Crown GRS210", engineCode: "4GR-FSE", drivetrain: "FR", market: "JP" },
    { id: "grs211", label: "Crown GRS211", engineCode: "4GR-FSE", drivetrain: "4WD", market: "JP" },
    { id: "grs214", label: "Crown GRS214", engineCode: "2GR-FSE", drivetrain: "FR", market: "JP" },
  ];
  const book = { market: "JP", marketGate: true, engineCodes: ["4GR-FSE", "2GR-FSE"] };
  const diff = (appliesTo: string) =>
    placeRow({ kind: "fluid", key: "differential_oil_capacity_l", appliesTo, value: { value: "1.35", unit: "L" } }, cars, book).ids;

  it("Rear differential, 2GR-FSE is the 3.5 L car only; Rear differential, 4GR-FSE the two 4GR cars", () => {
    expect(diff("Rear differential, 2GR-FSE")).toEqual(["grs214"]);
    expect(diff("Rear differential, 4GR-FSE")).toEqual(["grs210", "grs211"]);
    // The live reader also splits the cell the other way round (Rear, 2GR-FSE / Rear, 4GR-FSE).
    expect(diff("Rear, 2GR-FSE")).toEqual(["grs214"]);
    expect(diff("Rear, 4GR-FSE")).toEqual(["grs210", "grs211"]);
  });

  it("a differential figure with no engine still ticks every rear-drive and 4WD car", () => {
    expect(diff("Rear differential")).toEqual(["grs210", "grs211", "grs214"]);
    expect(diff("Rear")).toEqual(["grs210", "grs211", "grs214"]);
    // C4c-4: フロントディファレンシャル（4WD 車）: a front differential has its own key now, so it is the 4WD car's
    // figure and never the rear one (docs/manuals-self-running-audit.md Step 4c).
    expect(diff("Front differential, 4WD")).toEqual(["grs211"]);
    expect(diff("4WD, front differential")).toEqual(["grs211"]);
  });
});

describe("BU-ENG-42 (b): an engine named with FR is the rear-drive car of that engine", () => {
  const cars = [
    { id: "grs210", label: "Crown GRS210", engineCode: "4GR-FSE", drivetrain: "FR", market: "JP" },
    { id: "grs211", label: "Crown GRS211", engineCode: "4GR-FSE", drivetrain: "4WD", market: "JP" },
    { id: "grs214", label: "Crown GRS214", engineCode: "2GR-FSE", drivetrain: "FR", market: "JP" },
    // A car the catalogue still records with its coarse two-wheel-drive word (the live Hiace vans): its own record does
    // not say which wheels are driven, so an FR figure keeps it, exactly as it ticks today.
    { id: "coarse", label: "Crown S210", engineCode: "4GR-FSE", drivetrain: "2WD", market: "JP" },
  ];
  const book = { market: "JP", marketGate: true, engineCodes: ["4GR-FSE", "2GR-FSE"] };
  const tick = (appliesTo: string) => tickVersions(appliesTo, cars, book).ids;

  it("4GR-FSE / 2GR-FSE, FR is the rear-drive cars, never the 4WD car of the same engine", () => {
    expect(tick("4GR-FSE / 2GR-FSE, FR")).toEqual(["grs210", "grs214", "coarse"]);
    expect(tick("4GR-FSE, FR")).toEqual(["grs210", "coarse"]);
    expect(tick("2GR-FSE, FR")).toEqual(["grs214"]);
  });

  it("the same engine with 4WD is still the 4WD car, and both words narrow twice", () => {
    expect(tick("4GR-FSE / 2GR-FSE, 4WD")).toEqual(["grs211"]);
    expect(tick("Rear differential, 4GR-FSE")).toEqual(["grs210", "grs211", "coarse"]);
  });

  it("a bare 2WD figure still ticks the FR cars (BU-ENG-36's rule, untouched)", () => {
    expect(tick("2WD")).toEqual(["grs210", "grs214", "coarse"]);
  });

  it("a bare FR figure names no engine, so Roam asks instead of filling every rear-drive car", () => {
    // The hybrid books print their engine-oil table per engine (A25A-FXS p.661, 8GR-FXS p.663); a row whose remark lost
    // the engine must not put one engine's figure on the other engine's car.
    for (const note of ["FR", "rear wheel drive"]) {
      expect(tickVersions(note, cars, book), note).toMatchObject({ ids: [], resolved: false, ask: "remark" });
    }
  });
});

// -------------------------------------------------------------------------------------------------------------------
// BU-ENG-43: the commuter (bus) books and the van books share a make and an engine, so only the book's own 型式 table
// keeps each figure on its own vehicle. The rows are the live Toyota ones (read 1 Dec 2026) after
// docs/manuals_regius_commuter_LIVE_apply.sql: four 型式 codes on the bus tables, the van codes on the van tables.
// -------------------------------------------------------------------------------------------------------------------

describe("BU-ENG-43: a commuter (bus) figure never lands on a van, and a van figure never on a bus", () => {
  const FAM = {
    bus: "fam-trh223b",
    trh228: "fam-trh228b",
    kdh223: "fam-kdh223b",
    gdh223: "fam-gdh223b",
    kdh: "fam-kdh201v",
    trh200: "fam-trh200v",
    gdh: "fam-gdh201v",
  };
  const bus = [
    { id: "trh223b", label: "Hiace · Bus · 2TR-FE", engineCode: "2TR-FE", fuelType: "Petrol", fuelCategory: "Gas", bodyType: "Bus", drivetrain: "2WD", transmission: "4AT", market: "JP", modelCode: "TRH223B", platformId: FAM.bus },
    { id: "trh228b", label: "Hiace · Bus · 2TR-FE · 4WD", engineCode: "2TR-FE", fuelType: "Petrol", fuelCategory: "Gas", bodyType: "Bus", drivetrain: "4WD", market: "JP", modelCode: "TRH228B", platformId: FAM.trh228 },
    { id: "kdh223b", label: "Hiace · Bus · 1KD-FTV", engineCode: "1KD-FTV", fuelType: "Diesel", fuelCategory: "Diesel", bodyType: "Bus", drivetrain: "2WD", market: "JP", modelCode: "KDH223B", platformId: FAM.kdh223 },
    { id: "gdh223b", label: "Hiace · Bus · 1GD-FTV", engineCode: "1GD-FTV", fuelType: "Diesel", fuelCategory: "Diesel", bodyType: "Bus", drivetrain: "2WD", market: "JP", modelCode: "GDH223B", platformId: FAM.gdh223 },
  ];
  const van = [
    { id: "kdh201v", label: "Hiace · Van · 1KD-FTV", engineCode: "1KD-FTV", fuelType: "Diesel", fuelCategory: "Diesel", bodyType: "Van", drivetrain: "2WD", transmission: "4AT", market: "JP", modelCode: "KDH201V", platformId: FAM.kdh },
    { id: "trh200v", label: "Hiace · Van · 1TR-FE", engineCode: "1TR-FE", fuelType: "Petrol", fuelCategory: "Gas", bodyType: "Van", drivetrain: "2WD", transmission: "4AT", market: "JP", modelCode: "TRH200V", platformId: FAM.trh200 },
    { id: "gdh201v", label: "Hiace · Van · 1GD-FTV", engineCode: "1GD-FTV", fuelType: "Diesel", fuelCategory: "Diesel", bodyType: "Van", drivetrain: "2WD", transmission: "6AT", market: "JP", modelCode: "GDH201V", platformId: FAM.gdh },
  ];
  const cars = [...bus, ...van];
  const VAN_CODES_OLD = ["TRH200V", "TRH200K", "TRH211K", "TRH221K", "TRH216K", "TRH226K", "KDH201V"];
  const VAN_CODES_NEW = ["TRH200V", "TRH200K", "TRH211K", "TRH221K", "TRH216K", "TRH226K", "GDH201V"];
  // The HiAce Commuter 2020 book (its table prints TRH223B / TRH228B / GDH223B, PDF p.478), and the two HiAce van books
  // (2010 p.371: TRH200V … KDH201V; 2019 p.465: TRH200V … GDH201V).
  const commuterBook = { engineCodes: ["2TR-FE", "1GD-FTV"], market: "JP", marketGate: true, modelCodes: ["TRH223B", "TRH228B", "GDH223B"], families: [FAM.bus] };
  const vanBook2010 = { engineCodes: ["1KD-FTV", "1TR-FE", "2TR-FE"], market: "JP", marketGate: true, modelCodes: VAN_CODES_OLD, families: [FAM.kdh, FAM.trh200] };
  const vanBook2019 = { engineCodes: ["1GD-FTV", "1TR-FE", "2TR-FE"], market: "JP", marketGate: true, modelCodes: VAN_CODES_NEW, families: [FAM.gdh, FAM.trh200] };
  const tick = (appliesTo: string, book: typeof commuterBook) => tickVersions(appliesTo, cars, book).ids.sort();

  it("the commuter book's own table keeps it on the bus: 2TR-FE is both bus cars, never the van", () => {
    expect(tick("2TR-FE", commuterBook)).toEqual(["trh223b", "trh228b"]);
    expect(tick("2TR-FE, FR", commuterBook)).toEqual(["trh223b"]);
    expect(tick("2TR-FE, 4WD", commuterBook)).toEqual(["trh228b"]);
    expect(tick("Bus", commuterBook)).toEqual(["gdh223b", "trh223b", "trh228b"]);
  });

  it("a diesel figure in the commuter book is the diesel bus, though a 1GD-FTV van exists", () => {
    expect(tick("1GD-FTV", commuterBook)).toEqual(["gdh223b"]);
    expect(tick("Diesel", commuterBook)).toEqual(["gdh223b"]);
    // 1KD-FTV is not this book's engine at all (the 2020 table prints 2TR-FE and 1GD-FTV).
    expect(tick("1KD-FTV", commuterBook)).toEqual([]);
  });

  it("the van book's figure never lands on a bus, though the bus is in its scope", () => {
    expect(tick("1TR-FE", vanBook2010)).toEqual(["trh200v"]);
    expect(tick("1KD-FTV", vanBook2010)).toEqual(["kdh201v"]);
    expect(tick("1GD-FTV", vanBook2019)).toEqual(["gdh201v"]);
    // The bus never gets a van figure, and the van never gets a bus word.
    expect(tick("Bus", vanBook2010)).toEqual([]);
    expect(tickVersions("Van, full load", cars, commuterBook)).toMatchObject({ ids: [] });
    // 2TR-FE is printed by the bus tables only: the van book's 2TR-FE figure waits instead of ticking the bus.
    expect(tickVersions("2TR-FE", cars, vanBook2010)).toMatchObject({ ids: [] });
  });

  it("a whole-book row (a tyre) covers the book's own body only", () => {
    expect(tickWholeBook(cars, commuterBook, null).ids.sort()).toEqual(["gdh223b", "trh223b", "trh228b"]);
    expect(tickWholeBook(cars, vanBook2019, null).ids.sort()).toEqual(["gdh201v", "trh200v"]);
    expect(tickWholeBook(cars, vanBook2010, null).ids.sort()).toEqual(["kdh201v", "trh200v"]);
    // The body word narrows on top of the 型式 gate, the other way round.
    expect(tick("Van, full load", vanBook2019).sort()).toEqual(["gdh201v", "trh200v"]);
  });
});

describe("BU-ENG-45: the HiAce / Regius Ace wordings that still waited (FR, 4WD, speeds, LSD)", () => {
  // The live shapes, read 1 Dec: the two 2WD vans and the 6AT diesel (all the catalogue calls coarse "2WD"), the
  // 4WD vans and 2TR-FE cars the paste adds from the books' own 型式 tables, and the bus books' own FR / 4WD buses.
  const FAM = {
    kdh: "fam-kdh201v",
    gdh: "fam-gdh201v",
    trh200: "fam-trh200v",
    trh221: "fam-trh221k",
    trh216: "fam-trh216k",
    trh226: "fam-trh226k",
    kdh206: "fam-kdh206v",
    gdh206: "fam-gdh206v",
    bus: "fam-trh223b",
    trh228: "fam-trh228b",
  };
  const van = [
    { id: "kdh201v", label: "2004- · 2WD · 1KD-FTV", engineCode: "1KD-FTV", fuelType: "Diesel", fuelCategory: "Diesel", bodyType: "Van", drivetrain: "2WD", transmission: "4AT", market: "JP", modelCode: "KDH201V", platformId: FAM.kdh },
    { id: "trh200v", label: "2004- · 2WD · 1TR-FE", engineCode: "1TR-FE", fuelType: "Petrol", fuelCategory: "Gas", bodyType: "Van", drivetrain: "2WD", transmission: "4AT", market: "JP", modelCode: "TRH200V", platformId: FAM.trh200 },
    { id: "gdh201v", label: "2017- · 2WD · 1GD-FTV", engineCode: "1GD-FTV", fuelType: "Diesel", fuelCategory: "Diesel", bodyType: "Van", drivetrain: "2WD", transmission: "6AT", market: "JP", modelCode: "GDH201V", platformId: FAM.gdh },
    // The 型式 table prints KDH206V (1KD-FTV, 4WD) — hiacevan_201007.pdf p.371 (printed p.369).
    { id: "kdh206v", label: "2004- · 4WD · 1KD-FTV", engineCode: "1KD-FTV", fuelType: "Diesel", fuelCategory: "Diesel", bodyType: "Van", drivetrain: "4WD", transmission: null, market: "JP", modelCode: "KDH206V", platformId: FAM.kdh206 },
    // … and GDH206V (1GD-FTV, 4WD) — hiacevan_201811.pdf p.467 (printed p.465).
    { id: "gdh206v", label: "2017- · 4WD · 1GD-FTV", engineCode: "1GD-FTV", fuelType: "Diesel", fuelCategory: "Diesel", bodyType: "Van", drivetrain: "4WD", transmission: null, market: "JP", modelCode: "GDH206V", platformId: FAM.gdh206 },
    // … and the 2TR-FE cars the same table prints (TRH221K FR, TRH216K / TRH226K 4WD).
    { id: "trh221k", label: "2004- · FR · 2TR-FE", engineCode: "2TR-FE", fuelType: "Petrol", fuelCategory: "Gas", bodyType: null, drivetrain: "FR", transmission: null, market: "JP", modelCode: "TRH221K", platformId: FAM.trh221 },
    { id: "trh216k", label: "2004- · 4WD · 2TR-FE", engineCode: "2TR-FE", fuelType: "Petrol", fuelCategory: "Gas", bodyType: null, drivetrain: "4WD", transmission: null, market: "JP", modelCode: "TRH216K", platformId: FAM.trh216 },
    { id: "trh226k", label: "2004- · 4WD · 2TR-FE", engineCode: "2TR-FE", fuelType: "Petrol", fuelCategory: "Gas", bodyType: null, drivetrain: "4WD", transmission: null, market: "JP", modelCode: "TRH226K", platformId: FAM.trh226 },
  ];
  const bus = [
    { id: "trh223b", label: "2004- · 2WD · 2TR-FE", engineCode: "2TR-FE", fuelType: "Petrol", fuelCategory: "Gas", bodyType: "Bus", drivetrain: "2WD", transmission: "4AT", market: "JP", modelCode: "TRH223B", platformId: FAM.bus },
    { id: "trh228b", label: "2004- · 4WD · 2TR-FE", engineCode: "2TR-FE", fuelType: "Petrol", fuelCategory: "Gas", bodyType: "Bus", drivetrain: "4WD", transmission: null, market: "JP", modelCode: "TRH228B", platformId: FAM.trh228 },
  ];
  const cars = [...van, ...bus];
  const VAN_CODES = ["TRH200V", "TRH221K", "TRH216K", "TRH226K", "KDH201V", "KDH206V", "GDH201V", "GDH206V"];
  const vanBook = { engineCodes: ["1KD-FTV", "1TR-FE", "2TR-FE", "1GD-FTV"], market: "JP", marketGate: true, modelCodes: VAN_CODES, families: [FAM.kdh, FAM.gdh, FAM.trh200] };
  const busBook = { engineCodes: ["2TR-FE"], market: "JP", marketGate: true, modelCodes: ["TRH223B", "TRH228B"], families: [FAM.bus] };
  const tick = (appliesTo: string, book: typeof vanBook) => tickVersions(appliesTo, cars, book).ids.sort();
  const row = (kind: string, key: string, appliesTo: string) => placeRow({ kind, key, appliesTo, value: { unit: "L", value: "1" } }, cars, vanBook);

  it("a rear-drive word is the rear-drive cars of the fuel already picked, never the 4WD ones", () => {
    // `Diesel vehicles, FR` / `Diesel, FR` (the engine-oil page of the 2013 book, PDF p.414).
    expect(tick("Diesel, FR", vanBook)).toEqual(["gdh201v", "kdh201v"]);
    expect(tick("Diesel vehicles (FR)", vanBook)).toEqual(["gdh201v", "kdh201v"]);
    expect(tick("Gasoline, FR", vanBook)).toEqual(["trh200v", "trh221k"]);
    // A bare FR still asks: the Crown books print one FR figure for both engines (BU-ENG-42).
    expect(tickVersions("FR", cars, vanBook)).toMatchObject({ ids: [] });
    expect(tickNote(tickVersions("FR", cars, vanBook), "FR")).toContain("cannot tell");
  });

  it("a 4WD figure is the 4WD cars the book's table prints, and never a 2WD car", () => {
    expect(tick("4WD", vanBook)).toEqual(["gdh206v", "kdh206v", "trh216k", "trh226k"]);
    expect(tick("Diesel vehicles, 4WD", vanBook)).toEqual(["gdh206v", "kdh206v"]);
    expect(tick("Gasoline, 4WD", vanBook)).toEqual(["trh216k", "trh226k"]);
    // The book's own page calls the two front/rear differentials; a 4WD transfer is on the 4WD cars only.
    expect(tick("Transfer (4WD)", vanBook)).toEqual(["gdh206v", "kdh206v", "trh216k", "trh226k"]);
  });

  it("4-speed and 6-speed are gearboxes, not engine codes: the figure never lands on the wrong gearbox", () => {
    expect(tick("4-speed automatic", vanBook)).toEqual(["kdh201v", "trh200v"]);
    expect(tick("6-speed automatic", vanBook)).toEqual(["gdh201v"]);
    expect(tick("6-speed automatic, 4WD", vanBook)).toEqual([]);
    // The plain reason names the speeds, never a "6-SPEED" engine.
    expect(tickVersions("4-speed automatic", [van[2]], vanBook).missing).toBe("4-SPEED AUTOMATIC GEARBOX");
  });

  it("a bus book's rear differential is the FR bus, never the 4WD one", () => {
    const diff = placeRow({ kind: "fluid", key: "differential_oil_capacity_l", appliesTo: "Rear differential, FR", value: { value: "1.6", unit: "L" } }, cars, busBook);
    expect(diff.ids).toEqual(["trh223b"]);
  });

  it("Step 5b item 3: an LSD (and a body width it cannot place) is an option, never a wait", () => {
    // The book's rear-differential table (hiacevan_201007.pdf p.366 / printed p.364) has 標準ボデー 3.10 / ワイドボデー
    // 3.25 without LSD and 3.35 / 3.55 with it. Step 5b keeps each as the option the page prints: the "with LSD" figure is
    // the LSD option of the cars the rest of the remark places, and "wide body" is an option on them too — a wait would
    // park three figures the maker prints. The condition is handed in as every real caller does (planDraftTicks,
    // planCarMatch), so a "without X" remark is the base figure and places.
    const diff = (note: string) => {
      const value = { value: "3.35", unit: "L" };
      const row = { kind: "fluid", key: "differential_oil_capacity_l", appliesTo: note, value };
      return placeRow(row, cars, vanBook, null,
        placeCondition("fluid", row.key, placingRemark("fluid", row.key, note, value), cars));
    };
    for (const note of ["Rear differential, with LSD", "Rear differential, without LSD", "Rear differential, with LSD, standard body", "4WD, wide body"]) {
      const t = diff(note);
      expect(t.ids.length, note).toBeGreaterThan(0);
      expect(t.resolved, note).toBe(true);
    }
    // A seat count is never read as an engine code: the row is placed by its body+drive words, never by a "3-SEATER" car.
    const seat = placeRow({ kind: "tyre", key: "front", appliesTo: "Long van, FR, Deluxe (3-seater), light load", value: { size: "185/75R15" } }, cars, vanBook);
    expect(seat.missing).toBeUndefined();
    expect(String(tickNote(seat, "Long van, FR, Deluxe (3-seater), light load") ?? "")).not.toContain("3-SEATER");
    expect(seat.ids.sort()).toEqual(["gdh201v", "kdh201v", "trh200v"]);
    // A figure that only names the drive and seats still narrows to the rear-drive vans, as the "3 passengers" rows do.
    expect(row("tyre", "front", "Long van, FR, light load").ids.sort()).toEqual(["gdh201v", "kdh201v", "trh200v"]);
    // Step 5b item 4: a trim the catalogue does not record ("Deluxe") is the option the page prints, on the FR vans the
    // rest of the remark places — never the Deluxe van's pressure written as every FR van's own figure.
    const deluxe = row("tyre", "front", "Long van, FR, Deluxe (3 passengers), light load");
    expect(deluxe.ids.sort()).toEqual(["gdh201v", "kdh201v", "trh200v"]);
    expect(tickNote(deluxe, "Long van, FR, Deluxe (3 passengers), light load")).toBeNull();
  });
});

describe("BU-ENG-45 check: the new Hiace words never move another book's figures", () => {
  const ff = { id: "ff", label: "2WD", engineCode: "3ZR-FAE", fuelType: "Petrol", fuelCategory: "Gas", bodyType: "SUV", drivetrain: "2WD", transmission: "CVT", market: "JP", modelCode: "ZGX10", platformId: "f" };
  const awd = { ...ff, id: "awd", drivetrain: "4WD", modelCode: "NGX50" };
  const book = { engineCodes: ["3ZR-FAE"], market: "JP", marketGate: true, modelCodes: ["ZGX10", "NGX50"], families: ["f"] };
  it("a 'Standard tyre' row keeps the whole book", () => {
    const t = placeRow({ kind: "tyre", key: "front", appliesTo: "Standard tyre", value: { unit: "kPa", value: "230" } }, [ff, awd], book);
    expect(t.ids.sort()).toEqual(["awd", "ff"]);
  });
  it("a plain 'Rear differential' never lands on a coarse-2WD car", () => {
    const t = placeRow({ kind: "fluid", key: "differential_oil_capacity_l", appliesTo: "Rear differential", value: { unit: "L", value: "0.5" } }, [ff, awd], book);
    expect(t.ids).not.toContain("ff");
  });
});

describe("BU-ENG-46: an engine code the remark prints always narrows the cars", () => {
  // The live car shapes, read 1 Dec 2026 (vehicle_catalog, project csfllzzastacofsvcdsc). Each of these puts a figure
  // on a car of another engine today, because the gearbox / drive branch returned before the engine code was read.
  const probox: PlaceCar[] = [
    { id: "ncp51v", label: "2002–2014 · 2WD · 1NZ-FE · DX Comfort", engineCode: "1NZ-FE", drivetrain: "2WD", transmission: "4AT / MT", bodyType: "Station Wagon", market: "JP", fuelType: "Petrol", fuelCategory: "Gas", modelCode: "NCP51V" },
    { id: "ncp55v", label: "2002–2014 · 4WD · 1NZ-FE · DX Comfort", engineCode: "1NZ-FE", drivetrain: "4WD", transmission: "4AT", bodyType: "Station Wagon", market: "JP", fuelType: "Petrol", fuelCategory: "Gas", modelCode: "NCP55V" },
    { id: "ncp160v", label: "2014– · 2WD · 1NZ-FE · DX Comfort", engineCode: "1NZ-FE", drivetrain: "2WD", transmission: "CVT", bodyType: "Station Wagon", market: "JP", fuelType: "Petrol", fuelCategory: "Gas", modelCode: "NCP160V" },
    { id: "nsp160v", label: "2014– · 2WD · 1NR-FE · DX Comfort", engineCode: "1NR-FE", drivetrain: "2WD", transmission: "CVT", bodyType: "Station Wagon", market: "JP", fuelType: "Petrol", fuelCategory: "Gas", modelCode: "NSP160V" },
    { id: "ncp50v", label: "2002–2014 · 2WD · 2NZ-FE · DX Comfort", engineCode: "2NZ-FE", drivetrain: "2WD", transmission: "4AT / MT", bodyType: "Station Wagon", market: "JP", fuelType: "Petrol", fuelCategory: "Gas", modelCode: "NCP50V" },
  ];
  const axio: PlaceCar[] = [
    { id: "nre161", label: "2015– · 2WD · 2NR-FKE · WxB", engineCode: "2NR-FKE", drivetrain: "2WD", transmission: "CVT", bodyType: "Sedan", market: "JP", fuelType: "Petrol", fuelCategory: "Gas", modelCode: "NRE161" },
    { id: "zre162g", label: "2012– · 2WD · 2ZR-FAE · WxB", engineCode: "2ZR-FAE", drivetrain: "2WD", transmission: "CVT", bodyType: "Sedan", market: "JP", fuelType: "Petrol", fuelCategory: "Gas", modelCode: "ZRE162G" },
    { id: "nze164", label: "2012– · 4WD · 1NZ-FE · WxB", engineCode: "1NZ-FE", drivetrain: "4WD", transmission: "CVT", bodyType: "Sedan", market: "JP", fuelType: "Petrol", fuelCategory: "Gas", modelCode: "NZE164" },
    { id: "nze161", label: "2012–2015 · 2WD · 1NZ-FE · WxB", engineCode: "1NZ-FE", drivetrain: "2WD", transmission: "CVT / 5MT", bodyType: "Sedan", market: "JP", fuelType: "Petrol", fuelCategory: "Gas", modelCode: "NZE161" },
  ];
  const vitz: PlaceCar[] = [
    { id: "ksp130", label: "2010–2016 · 2WD · 1KR-FE · F", engineCode: "1KR-FE", drivetrain: "2WD", transmission: "CVT", bodyType: "Hatchback", market: "JP", fuelType: "Petrol", fuelCategory: "Gas", modelCode: "KSP130" },
    { id: "ksp90", label: "2005–2010 · 2WD · 1KR-FE · F", engineCode: "1KR-FE", drivetrain: "2WD", transmission: "CVT", bodyType: "Hatchback", market: "JP", fuelType: "Petrol", fuelCategory: "Gas", modelCode: "KSP90" },
    { id: "nsp130", label: "2017– · FF · 1NR-FKE", engineCode: "1NR-FKE", drivetrain: "FF", transmission: null, bodyType: null, market: "JP", fuelType: "Petrol", fuelCategory: "Gas", modelCode: "NSP130" },
  ];
  const hiace: PlaceCar[] = [
    { id: "kdh201v", label: "2004– · 2WD · 1KD-FTV", engineCode: "1KD-FTV", drivetrain: "2WD", transmission: "4AT", bodyType: "Van", market: "JP", fuelType: "Diesel", fuelCategory: "Diesel", modelCode: "KDH201V" },
    { id: "trh200v", label: "2004– · 2WD · 1TR-FE", engineCode: "1TR-FE", drivetrain: "2WD", transmission: "4AT", bodyType: "Van", market: "JP", fuelType: "Petrol", fuelCategory: "Gas", modelCode: "TRH200V" },
    { id: "gdh201v", label: "2017– · 2WD · 1GD-FTV", engineCode: "1GD-FTV", drivetrain: "2WD", transmission: "6AT", bodyType: "Van", market: "JP", fuelType: "Diesel", fuelCategory: "Diesel", modelCode: "GDH201V" },
    { id: "trh223b", label: "2004– · 2WD · 2TR-FE", engineCode: "2TR-FE", drivetrain: "2WD", transmission: "4AT", bodyType: "Bus", market: "JP", fuelType: "Petrol", fuelCategory: "Gas", modelCode: "TRH223B" },
  ];
  const prius: PlaceCar[] = [
    { id: "zvw60", label: "2023– · FF · 2ZR-FXE", engineCode: "2ZR-FXE", engineType: "Hybrid", drivetrain: "FF", transmission: null, bodyType: null, market: "JP", fuelType: "Hybrid(petrol)", fuelCategory: "Hybrid", powertrain: "hev", modelCode: "ZVW60" },
    { id: "mxwh60", label: "2023– · FF · M20A-FXS", engineCode: "M20A-FXS", engineType: "Hybrid", drivetrain: "FF", transmission: null, bodyType: null, market: "JP", fuelType: "Hybrid(petrol)", fuelCategory: "Hybrid", powertrain: "hev", modelCode: "MXWH60" },
  ];
  const book = (engineCodes: string[] | null = null): PlaceBook => ({ engineCodes, market: "JP", marketGate: true, powertrain: null, modelCodes: null, families: [] });
  const tick = (appliesTo: string, cars: PlaceCar[], b: PlaceBook = book()) => tickVersions(appliesTo, cars, b);
  const ids = (appliesTo: string, cars: PlaceCar[], b: PlaceBook = book()) => tick(appliesTo, cars, b).ids.sort();
  const tyre = (appliesTo: string, cars: PlaceCar[], b: PlaceBook = book()) =>
    placeRow({ kind: "tyre", key: "front", appliesTo, value: { size: "185/60R15" } }, cars, b);

  it("engine + FF: the engine's own front-drive cars, never the other engine's car", () => {
    // Probox "1NZ-FE, FF" landed on NSP160V (1NR-FE); "1NR-FE, FF" on NCP160V / NCP51V (1NZ-FE).
    expect(ids("1NZ-FE, FF", probox)).toEqual(["ncp160v", "ncp51v"]);
    expect(ids("1NR-FE, FF", probox)).toEqual(["nsp160v"]);
  });

  it("engine + 2WD: the engine narrows first, then the drive", () => {
    // Probox "CVT, 1NZ-FE, 2WD" landed on NSP160V (1NR-FE CVT 2WD).
    expect(ids("CVT, 1NZ-FE, 2WD", probox)).toEqual(["ncp160v"]);
    // Vitz "1NR-FE, 2WD": the scope is 1KR-FE / 1NR-FKE cars, so it waits with the plain missing reason.
    const t = tick("1NR-FE, 2WD", vitz);
    expect(t).toMatchObject({ ids: [], missing: "1NR-FE" });
    expect(tickNote(t, "1NR-FE, 2WD")).toContain("no 1NR-FE version");
  });

  it("engine + CVT / A/T / M/T: the gearbox never hides a named engine", () => {
    // Probox "2NZ-FE, A/T" landed on NCP51V / NCP55V (1NZ-FE); "2NZ-FE, M/T" on NCP51V.
    expect(ids("2NZ-FE, A/T", probox)).toEqual(["ncp50v"]);
    expect(ids("2NZ-FE, M/T", probox)).toEqual(["ncp50v"]);
    expect(ids("1NZ-FE, M/T", probox)).toEqual(["ncp51v"]);
    // Vitz "1NZ-FE, FF" / "Automatic transmission, 1NR-FE, FF" landed on KSP130 (1KR-FE).
    expect(tick("1NZ-FE, FF", vitz)).toMatchObject({ ids: [], missing: "1NZ-FE" });
    expect(tick("Automatic transmission, 1NR-FE, FF", vitz)).toMatchObject({ ids: [], missing: "1NR-FE" });
  });

  it("engine + 'automatic transmission', both orders: the engine's automatic car only", () => {
    // Hiace "Automatic transmission, 1TR-FE" landed on KDH201V (1KD-FTV); "…, 1KD-FTV" on TRH200V (1TR-FE).
    expect(ids("Automatic transmission, 1TR-FE", hiace)).toEqual(["trh200v"]);
    expect(ids("Automatic transmission, 1KD-FTV", hiace)).toEqual(["kdh201v"]);
    expect(ids("1TR-FE, automatic transmission", hiace)).toEqual(["trh200v"]);
    // Corolla Axio "1NZ-FE, automatic transmission" landed on NRE161 (2NR-FKE) and ZRE162G (2ZR-FAE).
    expect(ids("1NZ-FE, automatic transmission", axio)).toEqual(["nze161", "nze164"]);
    expect(ids("2NR-FKE, automatic transmission", axio)).toEqual(["nre161"]);
    // Regius Ace "Automatic transmission, 1TR-FE": the 1TR-FE van records no gearbox, so the row asks for that gearbox
    // and is never put on another engine's automatic car.
    expect(tickVersions("Automatic transmission, 1TR-FE", [{ ...hiace[1], transmission: null }], book(["1TR-FE", "1KD-FTV"])).missing).toBe("AUTOMATIC GEARBOX");
  });

  it("an engine-only tyre row is that engine's cars, and an engine word in a label is a version", () => {
    // Prius front / rear / spare "2ZR-FXE" landed on MXWH60 (M20A-FXS); "M20A-FXS" on ZVW60 (2ZR-FXE).
    expect(tyre("2ZR-FXE", prius, book(["2ZR-FXE", "M20A-FXS"])).ids).toEqual(["zvw60"]);
    expect(tyre("M20A-FXS, standard tyre", prius, book(["2ZR-FXE", "M20A-FXS"])).ids).toEqual(["mxwh60"]);
    // Axio "2NR-FKE engine vehicles" landed on NZE164 (1NZ-FE).
    expect(tyre("2NR-FKE engine vehicles", axio, book(["1NZ-FE", "2NR-FKE", "2ZR-FAE"])).ids).toEqual(["nre161"]);
    // A size string names no engine: the row still takes the whole book.
    expect(tyre("195/50R19 88H", prius, book(["2ZR-FXE", "M20A-FXS"])).ids.sort()).toEqual(["mxwh60", "zvw60"]);
  });

  it("'except / other than / without <engine>' still excludes that engine and keeps the others", () => {
    // Axio "Except 2NR-FKE engine vehicles, FF (front-wheel drive)" kept NRE161 (2NR-FKE) and missed the FF 1NZ-FE /
    // 2ZR-FAE cars; "Except 2NR-FKE engine, FF" kept only NRE161.
    expect(tyre("Except 2NR-FKE engine vehicles, FF (front-wheel drive)", axio, book(["1NZ-FE", "2NR-FKE", "2ZR-FAE"])).ids.sort()).toEqual(["nze161", "zre162g"]);
    // The book's own Japanese wording is the same line (2NR-FKEエンジン車以外).
    expect(tyre("2NR-FKEエンジン車以外, FF", axio, book(["1NZ-FE", "2NR-FKE", "2ZR-FAE"])).ids.sort()).toEqual(["nze161", "zre162g"]);
    // An "except" about something else leaves the engine narrowing alone ("Except turbo, 1NZ-FE" is still 1NZ-FE).
    expect(ids("Except turbo, 1NZ-FE", axio)).toEqual(["nze161", "nze164"]);
  });

  it("a named engine the scope does not have waits with the plain missing reason (fail-closed)", () => {
    const t = tick("1NZ-FE, FF", vitz);
    expect(t).toMatchObject({ ids: [], resolved: false, missing: "1NZ-FE" });
    expect(tickNote(t, "1NZ-FE, FF")).toBe(
      "The manual gives this figure for 1NZ-FE, and the cars this book covers have no 1NZ-FE version, so no car is ticked.",
    );
  });

  it("the differential branch reads the engine too (the engine's rear-drive car only)", () => {
    const row = (appliesTo: string) =>
      placeRow({ kind: "fluid", key: "differential_oil_capacity_l", appliesTo, value: { value: "1.2", unit: "L" } }, hiace, book(["1KD-FTV", "1TR-FE", "1GD-FTV"]));
    // "Rear differential, FR" alone is every coarse-2WD car the BU-ENG-45 rule counts as rear-drive; the named engine
    // keeps only its own.
    expect(row("Rear differential, FR").ids.sort()).toEqual(["gdh201v", "kdh201v", "trh200v"]);
    expect(row("Rear differential, FR, 1KD-FTV").ids).toEqual(["kdh201v"]);
  });

  it("nothing outside an engine-named remark changes", () => {
    // A gearbox speed is a gearbox, never an engine (BU-ENG-45): 4-speed and 6-speed cars stay apart.
    const speeds: PlaceCar[] = [
      { ...hiace[0], id: "kdh4", transmission: "4AT" },
      { ...hiace[2], id: "gdh6", transmission: "6AT" },
    ];
    expect(tickVersions("4-speed automatic", speeds, book(["1KD-FTV", "1GD-FTV"])).ids).toEqual(["kdh4"]);
    // "Standard tyre" names no engine: the whole book still ticks (BU-ENG-45 check).
    expect(tyre("Standard tyre", hiace, book(["1KD-FTV", "1TR-FE", "1GD-FTV", "2TR-FE"])).ids.sort()).toEqual(["gdh201v", "kdh201v", "trh200v", "trh223b"]);
  });
});

/**
 * BU-ENG-48 — one book for three cars: the Toyota Raize (raize OR rise, 1 Dec 2026).
 *
 * The five newer books (`RAIZE_OM_JP_MB1206_4_2205`, `2311`, `2411`, `2509`, `2610`) print one 型式 table
 * (`A201A WA-VE / A202A WA-VEX / A210A 1KR-VET`, all three called `ガソリン`) and split their figures between
 * `ガソリン車` and `ハイブリッド車` parts. A202A is the hybrid: it is the one engine the book's petrol-car parts leave out
 * (real pages: 2205 PDF p.609, printed p.605 — `ガソリン車 … WA-VE エンジン 4.2 / 1KR-VET エンジン 4.7`, then
 * `ハイブリッド車 … ガソリンエンジン 4.1 / パワーコントロールユニット 2.1`; and p.611, printed p.607 — the battery row's
 * `型式 ガソリン車 … M-42 / N-55` and `ハイブリッド車 LN0`). The figures below are quoted from those pages and from the
 * jump-start pages (p.593 / p.594) and the fuel table (p.606, printed p.602).
 */
describe("BU-ENG-48 — the Raize book's ガソリン車 / ハイブリッド車 figures land on their own car", () => {
  const RAIZE: PlaceCar[] = [
    { id: "a201a", label: "Raize · A201A · WA-VE · FF", engineCode: "WA-VE", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "FF", transmission: "CVT", market: "JP" },
    { id: "a202a", label: "Raize · A202A · WA-VEX · FF · hybrid", engineCode: "WA-VEX", engineType: "Hybrid", fuelType: "Hybrid(petrol)", fuelCategory: "Hybrid", drivetrain: "FF", transmission: "eCVT", market: "JP", powertrain: "hev" },
    { id: "a210a", label: "Raize · A210A · 1KR-VET · 4WD", engineCode: "1KR-VET", engineType: "Turbo", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "4WD", transmission: "CVT", market: "JP" },
  ];
  const BOOK = { engineCodes: ["WA-VE", "WA-VEX", "1KR-VET"], market: "JP", marketGate: true };
  const ids = (remark: string) => tickVersions(remark, RAIZE, BOOK).ids.slice().sort();

  it("petrol figures go on A201A / A210A only, never on the hybrid", () => {
    // p.609: the radiator's `ガソリン車` part names each petrol engine.
    expect(ids("ガソリン車, WA-VE エンジン")).toEqual(["a201a"]);
    expect(ids("ガソリン車, 1KR-VET エンジン")).toEqual(["a210a"]);
    // p.606 (printed p.602): `指定燃料 容量 ガソリン車 ハイブリッド車 … 36 33`; p.611: the battery, M-42 / N-55 vs LN0.
    expect(ids("ガソリン車, 指定燃料")).toEqual(["a201a", "a210a"]);
    expect(ids("ガソリン車")).toEqual(["a201a", "a210a"]);
    expect(ids("ガソリン車, パーキングブレーキ")).toEqual(["a201a", "a210a"]);
    // p.593 / p.594: the jump-start steps are the petrol car's.
    expect(ids("ガソリン車, ブースターケーブル")).toEqual(["a201a", "a210a"]);
  });

  it("hybrid figures go on A202A only, never on a petrol car", () => {
    // p.609: the hybrid's radiator part — its engine is printed as `ガソリンエンジン`, and its power control unit.
    expect(ids("ハイブリッド車, ガソリンエンジン")).toEqual(["a202a"]);
    expect(ids("ハイブリッド車, パワーコントロールユニット")).toEqual(["a202a"]);
    // p.606 fuel 33 L and p.611 battery LN0.
    expect(ids("ハイブリッド車, 指定燃料")).toEqual(["a202a"]);
    expect(ids("ハイブリッド車")).toEqual(["a202a"]);
    // p.610 (printed p.606): `ハイブリッドトランスミッション … 3.78`.
    expect(ids("ハイブリッドトランスミッション")).toEqual(["a202a"]);
  });

  it("the 2021 book's petrol figures land on A200A, and it has no hybrid figure at all", () => {
    const CARS_2021: PlaceCar[] = [
      { id: "a200a", label: "Raize · A200A · 1KR-VET · FF", engineCode: "1KR-VET", engineType: "Turbo", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "FF", transmission: "CVT", market: "JP" },
    ];
    const BOOK_2021 = { engineCodes: ["1KR-VET"], market: "JP", marketGate: true };
    // The 2021 book prints no ガソリン車 / ハイブリッド車 word (0 pages of either), so its figures are the car's.
    expect(tickVersions("1KR-VET エンジン搭載車", CARS_2021, BOOK_2021).ids).toEqual(["a200a"]);
    expect(tickVersions("ラジエーター", CARS_2021, BOOK_2021).ids).toEqual(["a200a"]);
  });

  it("Claude's check: the reader's English car-kind words narrow exactly as the Japanese do", () => {
    // Live remarks are English ("Gasoline vehicles" ×80, "Gasoline vehicle" ×27).
    expect(ids("Gasoline vehicles")).toEqual(["a201a", "a210a"]);
    expect(ids("Gasoline vehicle")).toEqual(["a201a", "a210a"]);
    expect(ids("Petrol cars")).toEqual(["a201a", "a210a"]);
    expect(ids("Hybrid vehicles")).toEqual(["a202a"]);
    // The hybrid's radiator part prints its engine as ガソリンエンジン: in English that line is still the hybrid's.
    expect(ids("Hybrid vehicles, gasoline engine")).toEqual(["a202a"]);
    expect(ids("Gasoline vehicles, WA-VE engine")).toEqual(["a201a"]);
    // Naming both kinds restricts nothing.
    expect(ids("Gasoline vehicles and hybrid vehicles")).toEqual(["a201a", "a202a", "a210a"]);
  });

  it("Claude's check: with no car of that kind in scope the value waits, never on the other kind", () => {
    const petrolOnly = RAIZE.filter((v) => v.id !== "a202a");
    const hybridOnly = RAIZE.filter((v) => v.id === "a202a");
    expect(tickVersions("ハイブリッド車, ガソリンエンジン", petrolOnly, BOOK)).toMatchObject({ ids: [], missing: "HYBRID" });
    expect(tickVersions("Hybrid vehicles, gasoline engine", petrolOnly, BOOK)).toMatchObject({ ids: [], missing: "HYBRID" });
    expect(tickVersions("ガソリン車", hybridOnly, BOOK)).toMatchObject({ ids: [], missing: "PETROL CAR" });
    expect(tickVersions("Gasoline vehicles", hybridOnly, BOOK)).toMatchObject({ ids: [], missing: "PETROL CAR" });
    // A diesel / petrol book (Hiace): "Gasoline vehicles" still keeps only the petrol cars.
    const hiace: PlaceCar[] = [
      { id: "trh", label: "Hiace · TRH200V · 1TR-FE", engineCode: "1TR-FE", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "2WD", transmission: "AT", market: "JP" },
      { id: "kdh", label: "Hiace · KDH201V · 1KD-FTV", engineCode: "1KD-FTV", engineType: null, fuelType: "Diesel", fuelCategory: "Diesel", drivetrain: "2WD", transmission: "AT", market: "JP" },
    ];
    expect(tickVersions("Gasoline vehicles", hiace, { engineCodes: ["1TR-FE", "1KD-FTV"], market: "JP", marketGate: true }).ids).toEqual(["trh"]);
  });

  it("a book's own both-fuel note is not a car kind (the C-HR book's wording)", () => {
    // `ハイブリッド車特有の語句はガソリン車特有の語句の後ろに書かれています` names both kinds and restricts nothing.
    expect(ids("ハイブリッド車特有の語句はガソリン車特有の語句の後ろに書かれています")).toEqual(["a201a", "a202a", "a210a"]);
  });
});

/**
 * BU-ENG-49 — the book's own gearbox part names, and a hybrid's e-CVT is not a petrol car's gearbox.
 *
 * The 2022+ Raize books print their transmission page as two parts (2205 PDF p.610 / printed p.606; the same page in
 * 2311 / 2411 / 2509, PDF p.594 in 2610):
 *   `トランスミッション オートマチックトランスミッション … トヨタ純正 CVT フルード FE 6.0`
 *   `ハイブリッドトランスミッション … トヨタ純正オートフルード WS 3.78`
 * and the owner's memo page (p.3) prints the same two names as its transmission choices. The reader writes them in
 * English as "Automatic transmission", "CVT", "Hybrid transmission" and "Hybrid transaxle" (live spec rows), so both
 * wordings have to be read as the same two gearboxes: the petrol cars' CVT and the hybrid's own transaxle.
 */
describe("BU-ENG-49 — the petrol CVT fluid never ticks the hybrid, the hybrid transaxle's never a petrol car", () => {
  const RAIZE: PlaceCar[] = [
    { id: "a201a", label: "Raize · A201A · WA-VE · FF", engineCode: "WA-VE", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "FF", transmission: "CVT", market: "JP" },
    { id: "a202a", label: "Raize · A202A · WA-VEX · FF · hybrid", engineCode: "WA-VEX", engineType: "Hybrid", fuelType: "Hybrid(petrol)", fuelCategory: "Hybrid", drivetrain: "FF", transmission: "eCVT", market: "JP", powertrain: "hev" },
    { id: "a210a", label: "Raize · A210A · 1KR-VET · 4WD", engineCode: "1KR-VET", engineType: "Turbo", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "4WD", transmission: "CVT", market: "JP" },
  ];
  const BOOK = { engineCodes: ["WA-VE", "WA-VEX", "1KR-VET"], market: "JP", marketGate: true };
  const ids = (remark: string) => tickVersions(remark, RAIZE, BOOK).ids.slice().sort();
  const CAR_2021: PlaceCar[] = [
    { id: "a200a", label: "Raize · A200A · 1KR-VET · FF", engineCode: "1KR-VET", engineType: "Turbo", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "FF", transmission: "CVT", market: "JP" },
  ];
  const BOOK_2021 = { engineCodes: ["1KR-VET"], market: "JP", marketGate: true };

  it("reads the Japanese part names as the two gearboxes the page prints (never as the hybrid fuel)", () => {
    expect(flatWords(canonicalRemarkWords("オートマチックトランスミッション"))).toBe("automatic transmission");
    expect(flatWords(canonicalRemarkWords("ハイブリッドトランスミッション"))).toBe("hybrid transaxle");
    // A gearbox part is not a car kind: no `ハイブリッド車` word is invented out of it.
    expect(canonicalRemarkWords("ハイブリッドトランスミッション")).not.toContain("hybrid car");
    // The reader's own English for the second part is the same part.
    expect(flatWords(canonicalRemarkWords("Hybrid transmission"))).toBe("hybrid transaxle");
    expect(gearboxOf(flatWords(canonicalRemarkWords("オートマチックトランスミッション")))).toBe("automatic");
    expect(gearboxOf(flatWords(canonicalRemarkWords("ハイブリッドトランスミッション")))).toBeNull();
  });

  it("the 6.0 L CVT fluid (Automatic transmission) goes on the two petrol cars only, never the hybrid", () => {
    expect(ids("オートマチックトランスミッション")).toEqual(["a201a", "a210a"]);
    expect(ids("Automatic transmission")).toEqual(["a201a", "a210a"]);
    // The reader's `CVT` is the same petrol gearbox, and a hybrid's e-CVT is never a CVT.
    expect(ids("CVT")).toEqual(["a201a", "a210a"]);
    expect(ids("オートマチックトランスミッション, 1KR-VET")).toEqual(["a210a"]);
  });

  it("the 3.78 L WS fluid (Hybrid transaxle) goes on the hybrid only, never a petrol car", () => {
    expect(ids("ハイブリッドトランスミッション")).toEqual(["a202a"]);
    expect(ids("Hybrid transaxle")).toEqual(["a202a"]);
    expect(ids("Hybrid transmission")).toEqual(["a202a"]);
  });

  it("a scope of nothing but hybrids keeps its own gearbox: there the only non-manual is the hybrid's", () => {
    const hybridOnly = RAIZE.filter((v) => v.id === "a202a");
    expect(tickVersions("Automatic transmission", hybridOnly, BOOK).ids).toEqual(["a202a"]);
    expect(tickVersions("オートマチックトランスミッション", hybridOnly, BOOK).ids).toEqual(["a202a"]);
  });

  it("the 2021 book's one petrol car takes the automatic-transmission fluid (there is no hybrid in it)", () => {
    expect(tickVersions("オートマチックトランスミッション", CAR_2021, BOOK_2021).ids).toEqual(["a200a"]);
    expect(tickVersions("Automatic transmission", CAR_2021, BOOK_2021).ids).toEqual(["a200a"]);
  });

  it("a real automatic car is still the AT fluid's (a Crown 8AT is not narrowed away)", () => {
    const crown: PlaceCar[] = [
      { id: "ars220", label: "Crown · ARS220 · 8AT", engineCode: "8AR-FTS", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "FR", transmission: "8AT", market: "JP" },
      { id: "ars221", label: "Crown · ARS221 · eCVT hybrid", engineCode: "A25A-FXS", engineType: "Hybrid", fuelType: "Hybrid(petrol)", fuelCategory: "Hybrid", drivetrain: "4WD", transmission: "eCVT", market: "JP", powertrain: "hev" },
    ];
    const crownBook = { engineCodes: ["8AR-FTS", "A25A-FXS"], market: "JP", marketGate: true };
    expect(tickVersions("Automatic transmission", crown, crownBook).ids).toEqual(["ars220"]);
    expect(tickVersions("Hybrid transaxle", crown, crownBook).ids).toEqual(["ars221"]);
  });
});

/**
 * BU-ENG-55 / 56 — the reader's short section labels, and a no-remark row whose key the book prints again.
 *
 * Live (1 Dec): the 2022+ Raize rows say `Hybrid, gasoline engine` (the hybrid's radiator coolant, 4.1 L), bare
 * `Gasoline` (the petrol cars' fuel tank 36 L and battery M-42) and a no-remark `0W-16` / `0W-20` from the viscosity
 * chart page. The book's own sections (2205 PDF p.609 / p.611; its engine-oil pages p.606 / p.608) are:
 *   radiator  `ガソリン車 … WA-VE エンジン 4.2 / 1KR-VET エンジン 4.7`, `ハイブリッド車 … ガソリンエンジン 4.1`
 *   battery   `型式 ガソリン車 … M-42 / N-55`, `ハイブリッド車 LN0`
 *   oil       `WA-VE、WA-VEX エンジン搭載車 … SP 0W-16`, then `1KR-VET エンジン搭載車 … SP 0W-20`
 */
describe("BU-ENG-55 — a section label is the car kind in a book that holds both kinds", () => {
  const RAIZE: PlaceCar[] = [
    { id: "a201a", label: "Raize · A201A · WA-VE · FF", engineCode: "WA-VE", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "FF", transmission: "CVT", market: "JP" },
    { id: "a202a", label: "Raize · A202A · WA-VEX · FF · hybrid", engineCode: "WA-VEX", engineType: "Hybrid", fuelType: "Hybrid(petrol)", fuelCategory: "Hybrid", drivetrain: "FF", transmission: "eCVT", market: "JP", powertrain: "hev" },
    { id: "a210a", label: "Raize · A210A · 1KR-VET · 4WD", engineCode: "1KR-VET", engineType: "Turbo", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "4WD", transmission: "CVT", market: "JP" },
  ];
  const BOOK = { engineCodes: ["WA-VE", "WA-VEX", "1KR-VET"], market: "JP", marketGate: true };
  const ids = (remark: string) => tickVersions(remark, RAIZE, BOOK).ids.slice().sort();

  it("the hybrid's own section label (`Hybrid, gasoline engine`) narrows to the hybrid", () => {
    // The reader wrote the book's `ハイブリッド車` part as `Hybrid, gasoline engine`; the `gasoline engine` is the
    // hybrid's own engine part, never a reason to keep the petrol cars.
    expect(ids("Hybrid, gasoline engine")).toEqual(["a202a"]);
    expect(ids("Hybrid, power control unit")).toEqual(["a202a"]);
  });

  it("a bare `Gasoline` / `Petrol` label narrows to the petrol cars", () => {
    expect(ids("Gasoline")).toEqual(["a201a", "a210a"]);
    expect(ids("Petrol")).toEqual(["a201a", "a210a"]);
  });

  it("an engine part is not a label: `Gasoline engine` keeps today's reading", () => {
    // No comma after the fuel word, so it is a part (the hybrid's engine is petrol too), exactly as before.
    expect(ids("Gasoline engine")).toEqual(["a201a", "a202a", "a210a"]);
  });

  it("a hybrid-only scope keeps today's reading (the C-HR's ガソリン line)", () => {
    const hybridOnly = RAIZE.filter((v) => v.id === "a202a");
    expect(tickVersions("Gasoline", hybridOnly, BOOK).ids).toEqual(["a202a"]);
    expect(tickVersions("Gasoline engine", hybridOnly, BOOK).ids).toEqual(["a202a"]);
  });

  it("the 2021 book's petrol-only scope is unchanged", () => {
    const petrol: PlaceCar[] = [
      { id: "a200a", label: "Raize · A200A · 1KR-VET · FF", engineCode: "1KR-VET", engineType: "Turbo", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "FF", transmission: "CVT", market: "JP" },
    ];
    expect(tickVersions("Gasoline", petrol, { engineCodes: ["1KR-VET"], market: "JP", marketGate: true }).ids).toEqual(["a200a"]);
  });
});

describe("BU-ENG-52 / 56 — a no-remark row whose key the book prints again waits", () => {
  const RAIZE: PlaceCar[] = [
    { id: "a201a", label: "Raize · A201A · WA-VE · FF", engineCode: "WA-VE", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "FF", transmission: "CVT", market: "JP" },
    { id: "a202a", label: "Raize · A202A · WA-VEX · FF · hybrid", engineCode: "WA-VEX", engineType: "Hybrid", fuelType: "Hybrid(petrol)", fuelCategory: "Hybrid", drivetrain: "FF", transmission: "eCVT", market: "JP", powertrain: "hev" },
    { id: "a210a", label: "Raize · A210A · 1KR-VET · 4WD", engineCode: "1KR-VET", engineType: "Turbo", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "4WD", transmission: "CVT", market: "JP" },
  ];
  const BOOK = { engineCodes: ["WA-VE", "WA-VEX", "1KR-VET"], market: "JP", marketGate: true };
  const row = (key: string, appliesTo: string | null, value: unknown = { value: "1" }) => ({ kind: "fluid", key, appliesTo, value });
  const oil = [
    row("engine_oil_grade", "WA-VE、WA-VEX", { value: "SP 0W-16" }),
    row("engine_oil_grade", "1KR-VET", { value: "0W-20" }),
  ];

  it("the viscosity-chart `0W-16` with no remark waits instead of taking all three cars", () => {
    const tick = placeRow(row("engine_oil_grade", null, { value: "0W-16" }), RAIZE, BOOK, oil);
    expect(tick.ids).toEqual([]);
    expect(tick.ask).toBe("split");
    expect(tickNote(tick, null)).toContain("cannot tell");
    // With no sibling rows in hand the old reading stands (the place that never passed the book's rows).
    expect(placeRow(row("engine_oil_grade", null, { value: "0W-16" }), RAIZE, BOOK).ids).toEqual(["a201a", "a202a", "a210a"]);
  });

  it("the transmission capacity with no remark waits when the page splits it by gearbox", () => {
    const fluid = [
      row("transmission_fluid_capacity_l", "Automatic transmission"),
      row("transmission_fluid_capacity_l", "Hybrid transmission"),
    ];
    expect(placeRow(row("transmission_fluid_capacity_l", null, { unit: "L", value: "3.7" }), RAIZE, BOOK, fluid).ask).toBe("split");
    // The remark the reader did write still places it exactly as before.
    expect(placeRow(row("transmission_fluid_capacity_l", "Automatic transmission"), RAIZE, BOOK, fluid).ids).toEqual(["a201a", "a210a"]);
    expect(placeRow(row("transmission_fluid_capacity_l", "Hybrid transmission"), RAIZE, BOOK, fluid).ids).toEqual(["a202a"]);
  });

  it("a sibling remark that names no version leaves the blank row on the whole book", () => {
    const brothers = [row("engine_oil_capacity_l", "Standard tyre")];
    expect(placeRow(row("engine_oil_capacity_l", null), RAIZE, BOOK, brothers).ids).toEqual(["a201a", "a202a", "a210a"]);
  });

  it("a tyre or bulb row is never held by this rule (it takes the book's cars)", () => {
    const bulb = { kind: "bulb", key: "Room lamp", appliesTo: null, value: { watts: 8 } };
    const siblings = [{ kind: "bulb", key: "Room lamp", appliesTo: "Front personal lamp", value: { watts: 5 } }];
    expect(placeRow(bulb, RAIZE, BOOK, siblings).ids).toEqual(["a201a", "a202a", "a210a"]);
  });
});

describe("BU-ENG-52 / 56 (Claude's check) — a heading splits a blank row only when the book's cars differ", () => {
  const row = (key: string, appliesTo: string | null, value: unknown = { value: "1" }) => ({ kind: "fluid", key, appliesTo, value });

  it("a one-car, one-engine book keeps its blank oil row on that car (live: Aqua NHP10, Camry AVV50, C-HR NGX10 …)", () => {
    const aqua: PlaceCar[] = [
      { id: "nhp10", label: "Aqua · NHP10 · 1NZ-FXE", engineCode: "1NZ-FXE", engineType: "Hybrid", fuelType: "Hybrid(petrol)", fuelCategory: "Hybrid", drivetrain: "2WD", transmission: "eCVT", market: "JP", powertrain: "hev" },
    ];
    const book = { engineCodes: ["1NZ-FXE"], market: "JP", marketGate: true };
    const siblings = [row("engine_oil_capacity_l", "1NZ-FXE", { unit: "L", value: "3.4" })];
    expect(placeRow(row("engine_oil_grade", null, { value: "0W-16" }), aqua, book, [...siblings, row("engine_oil_grade", "1NZ-FXE", { value: "0W-20" })]).ids).toEqual(["nhp10"]);
  });

  it("several cars with ONE engine keep the blank row on all of them (live: Corolla Axio NZE141 / 161 / 164, all 1NZ-FE)", () => {
    const axio: PlaceCar[] = ["nze141", "nze161", "nze164"].map((id) => ({
      id, label: `Corolla Axio · ${id.toUpperCase()} · 1NZ-FE`, engineCode: "1NZ-FE", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: id === "nze164" ? "4WD" : "2WD", transmission: "CVT", market: "JP",
    }));
    const book = { engineCodes: ["1NZ-FE"], market: "JP", marketGate: true };
    const siblings = [row("engine_oil_grade", "1NZ-FE", { value: "0W-20" })];
    expect(placeRow(row("engine_oil_grade", null, { value: "0W-20" }), axio, book, siblings).ids.slice().sort()).toEqual(["nze141", "nze161", "nze164"]);
  });

  it("a book whose cars have one gearbox keeps its blank transmission row", () => {
    const cars: PlaceCar[] = [
      { id: "a", label: "Car · A · 1NZ-FE", engineCode: "1NZ-FE", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "2WD", transmission: "4AT", market: "JP" },
      { id: "b", label: "Car · B · 2NZ-FE", engineCode: "2NZ-FE", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "2WD", transmission: "4AT", market: "JP" },
    ];
    const book = { engineCodes: ["1NZ-FE", "2NZ-FE"], market: "JP", marketGate: true };
    const siblings = [row("transmission_fluid", "Automatic transmission", { value: "ATF T-IV" })];
    expect(placeRow(row("transmission_fluid", null, { value: "ATF T-IV" }), cars, book, siblings).ids.slice().sort()).toEqual(["a", "b"]);
  });
});

describe("BU-ENG-72: an engine code next to a gearbox word", () => {
  // GR Yaris 2022 book (GR-YARIS_OM_JP_M52P59_1_2210.pdf p.349): "M15A-FKS エンジン搭載車 トヨタ純正 CVT フルード FE 8.42".
  const cars: PlaceCar[] = [
    { id: "gxpa16", label: "GXPA16 · G16E-GTS", engineCode: "G16E-GTS", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "AWD", transmission: "6MT", market: "JP", powertrain: "ice", modelCode: "GXPA16" },
    { id: "mxpa12", label: "MXPA12 · M15A-FKS", engineCode: "M15A-FKS", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "FWD", transmission: "CVT", market: "JP", powertrain: "ice", modelCode: "MXPA12" },
    // The 2024-03 automatic GXPA16 is in the 2022 book's scope too (the book has no end date): a real automatic
    // in scope must not pull the M15A CVT figure off MXPA12.
    { id: "gxpa16at", label: "GXPA16 AT · G16E-GTS", engineCode: "G16E-GTS", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "AWD", transmission: "AT", market: "JP", powertrain: "ice", modelCode: "GXPA16" },
  ];
  const book = { engineCodes: ["M15A-FKS", "G16E-GTS"], market: "JP", marketGate: true, powertrain: "ice", modelCodes: ["MXPA12", "GXPA16"] };

  it("an automatic-transmission figure for one engine goes on that engine's car", () => {
    const tick = placeRow({ kind: "fluid", key: "transmission_fluid_capacity_l", appliesTo: "M15A-FKS, Automatic transmission", value: { value: "8.42", unit: "L" } }, cars, book);
    expect(tick.ids).toEqual(["mxpa12"]);
  });

  it("a manual-transmission figure for the other engine never goes on the CVT car", () => {
    const tick = placeRow({ kind: "fluid", key: "transmission_fluid_capacity_l", appliesTo: "G16E-GTS, Manual transmission", value: { value: "2.0", unit: "L" } }, cars, book);
    expect(tick.ids).toEqual(["gxpa16"]);
  });

  it("a manual-transmission figure for the CVT car's engine finds no car", () => {
    const tick = placeRow({ kind: "fluid", key: "transmission_fluid_capacity_l", appliesTo: "M15A-FKS, Manual transmission", value: { value: "2.0", unit: "L" } }, cars, book);
    expect(tick.ids).toEqual([]);
  });
});

describe("BU-ENG-73: \"AWD (4-wheel drive)\"", () => {
  // Yaris 2023 / 2025 / 2026 books: a figure tagged "AWD (4-wheel drive)" belongs on the AWD MXPA15 only.
  const cars: PlaceCar[] = [
    { id: "mxpa10", label: "MXPA10 · M15A-FKS", engineCode: "M15A-FKS", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "2WD", transmission: "CVT", market: "JP", powertrain: "ice", modelCode: "MXPA10" },
    { id: "mxpa15", label: "MXPA15 · M15A-FKS", engineCode: "M15A-FKS", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "AWD", transmission: "CVT", market: "JP", powertrain: "ice", modelCode: "MXPA15" },
    { id: "ksp210", label: "KSP210 · 1KR-FE", engineCode: "1KR-FE", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "2WD", transmission: "CVT", market: "JP", powertrain: "ice", modelCode: "KSP210" },
  ];
  const book = { engineCodes: ["1KR-FE", "M15A-FKS"], market: "JP", marketGate: true, powertrain: "ice", modelCodes: ["KSP210", "MXPA10", "MXPA15"] };

  it("goes on the AWD car only", () => {
    const tick = placeRow({ kind: "fluid", key: "coolant_capacity_l", appliesTo: "AWD (4-wheel drive)", value: { value: "4.4", unit: "L" } }, cars, book);
    expect(tick.ids).toEqual(["mxpa15"]);
  });

  it("a four-wheel-drive figure for one engine still keeps to that engine", () => {
    const tick = placeRow({ kind: "fluid", key: "coolant_capacity_l", appliesTo: "M15A-FKS, AWD (4-wheel drive)", value: { value: "4.4", unit: "L" } }, cars, book);
    expect(tick.ids).toEqual(["mxpa15"]);
  });
});

// ===============================================================================================================
// S1-S5 (docs/manuals-self-running-audit.md, step 1): stop wrong values being marked "sure".
// Every fixture below is a live pair or row read on 3 Dec 2026 from csfllzzastacofsvcdsc (ids in the comments).
// ===============================================================================================================

/** The book shape the live manuals have: engines answered, market JP, the market gate on. */
const liveBook = (engineCodes: string[] | null = null): PlaceBook => ({ engineCodes, market: "JP", marketGate: true });

describe("S1: the page's own option words are never thrown away", () => {
  // Toyota HiAce 2014-2024 book 22826bbc: "Gasoline, with rear heater" 13.2 L (row 15c223c5) and "Gasoline, without
  // rear heater" 11.2 L (row 2a2d3aad), both likely on the same 5 cars TRH226K / TRH221K / TRH216K / TRH200V / TRH211K.
  const hiace: PlaceCar[] = [
    { id: "trh226k", label: "TRH226K - 2TR-FE 4WD", engineCode: "2TR-FE", drivetrain: "4WD", transmission: "AT", fuelType: "Petrol", fuelCategory: "Gas", market: "JP", powertrain: "ice", modelCode: "TRH226K" },
    { id: "trh221k", label: "TRH221K - 2TR-FE FR", engineCode: "2TR-FE", drivetrain: "FR", transmission: "AT", fuelType: "Petrol", fuelCategory: "Gas", market: "JP", powertrain: "ice", modelCode: "TRH221K" },
    { id: "trh216k", label: "TRH216K - 2TR-FE 4WD", engineCode: "2TR-FE", drivetrain: "4WD", transmission: "AT", fuelType: "Petrol", fuelCategory: "Gas", market: "JP", powertrain: "ice", modelCode: "TRH216K" },
    { id: "trh200v", label: "TRH200V - 1TR-FE FR Van", engineCode: "1TR-FE", drivetrain: "FR", transmission: "4AT / MT", bodyType: "Van", fuelType: "Petrol", fuelCategory: "Gas", market: "JP", powertrain: "ice", modelCode: "TRH200V" },
    { id: "trh211k", label: "TRH211K - 2TR-FE", engineCode: "2TR-FE", transmission: "Automatic", fuelType: "Petrol", fuelCategory: "Gas", market: "JP", powertrain: "ice", modelCode: "TRH211K" },
  ];
  const book = liveBook(["1KD-FTV", "1TR-FE", "2TR-FE"]);

  it("the four figure words survive into the remark (they are not stripped any more)", () => {
    expect(withoutFigureWords("A/T (drain)")).toContain("drain");
    expect(withoutFigureWords("A/T (total capacity)")).toContain("total capacity");
    expect(withoutFigureWords("Gasoline, with rear heater")).toContain("rear heater");
    expect(withoutFigureWords("A/T cars, cold-weather specification")).toContain("cold-weather specification");
    // What the page means by the figure, not by the car, still comes out: the load condition and the coverage words.
    expect(withoutFigureWords("Van, full load").toLowerCase()).toContain("van");
    expect(withoutFigureWords("including transfer")).toBe("");
  });

  it("Step 5b item 3: 'with rear heater' is the option, 'without' is the base figure, the bare word ticks all five", () => {
    // The option word is the car's option now: the 13.2 L figure is kept as the rear-heater option of the cars the rest
    // of the remark places ("Gasoline"), never written as their plain figure.
    const coolant = (wording: string, value: { value: string; unit: string }) => {
      const row = { kind: "fluid", key: "coolant_capacity_l", appliesTo: wording, value };
      return placeRow(row, hiace, book, null,
        placeCondition("fluid", row.key, placingRemark("fluid", row.key, wording, value), hiace));
    };
    const petrolCars = hiace.filter((c) => !/diesel/i.test(String(c.fuelType))).map((c) => c.id).sort();
    const withHeater = coolant("Gasoline, with rear heater", { value: "13.2", unit: "L" });
    expect(withHeater.ids.slice().sort()).toEqual(petrolCars);
    expect(withHeater.resolved).toBe(true);
    expect(withHeater.condition).toBe("rear_heater");
    // "without rear heater" is the ordinary figure (C4c-1): it is the cars' base coolant, not an option.
    const withoutHeater = coolant("Gasoline, without rear heater", { value: "11.2", unit: "L" });
    expect(withoutHeater.ids.slice().sort()).toEqual(petrolCars);
    expect(withoutHeater.condition).toBeNull();
    const plain = placeRow({ kind: "fluid", key: "coolant_capacity_l", appliesTo: "Gasoline", value: { value: "13.2", unit: "L" } }, hiace, book);
    expect(plain.ids.slice().sort()).toEqual(hiace.map((c) => c.id).sort());
    expect(plain.resolved).toBe(true);
  });

  it("Step 5b item 3: a gearbox figure with a cold-climate word is that option, never the plain fluid", () => {
    const cars: PlaceCar[] = [
      { id: "trh221k", label: "TRH221K - 2TR-FE FR", engineCode: "2TR-FE", drivetrain: "FR", transmission: "AT", fuelType: "Petrol", fuelCategory: "Gas", market: "JP" },
      { id: "trh226k", label: "TRH226K - 2TR-FE 4WD", engineCode: "2TR-FE", drivetrain: "4WD", transmission: "AT", fuelType: "Petrol", fuelCategory: "Gas", market: "JP" },
    ];
    const t = placeRow({ kind: "fluid", key: "transmission_fluid_capacity_l", appliesTo: "A/T cars, cold-weather specification", value: { value: "7.5", unit: "L" } }, cars, liveBook(null));
    expect(t.ids.slice().sort()).toEqual(["trh221k", "trh226k"]);
    expect(t.resolved).toBe(true);
  });
});

describe("S2: one key holds one system", () => {
  // Toyota RAV4 2019 book 026e4222: coolant "engine" 6 L (row 2df0efb6) and "power control unit" 1.6 L (row
  // 31b481bf), both likely on the same AXAH52 / AXAH54 cars.
  const rav4: PlaceCar[] = [
    { id: "axah52", label: "AXAH52 - A25A-FXS FF", engineCode: "A25A-FXS", drivetrain: "FF", transmission: "eCVT", bodyType: "SUV", fuelType: "Hybrid(petrol)", fuelCategory: "Hybrid", market: "JP", powertrain: "hev", modelCode: "AXAH52" },
    { id: "axah54", label: "AXAH54 - A25A-FXS AWD", engineCode: "A25A-FXS", drivetrain: "AWD", transmission: "eCVT", bodyType: "SUV", fuelType: "Hybrid(petrol)", fuelCategory: "Hybrid", market: "JP", powertrain: "hev", modelCode: "AXAH54" },
  ];
  const book = liveBook(["A25A-FXS"]);

  it("the engine's coolant and the power control unit's coolant are two keys, so no car is under one key twice", () => {
    expect(specKeyFor("fluid", "coolant_capacity_l", "engine").key).toBe("coolant_capacity_l");
    expect(specKeyFor("fluid", "coolant_capacity_l", "Gasoline engine").key).toBe("coolant_capacity_l");
    expect(specKeyFor("fluid", "coolant_capacity_l", "power control unit").key).toBe("hybrid_coolant_capacity_l");
    expect(specKeyFor("fluid", "coolant_capacity_l", "Inverter").key).toBe("hybrid_coolant_capacity_l");
    expect(specKeyFor("fluid", "coolant_capacity_l", "intercooler").key).toBe("intercooler_coolant_capacity_l");
    expect(new Set([
      specKeyFor("fluid", "coolant_capacity_l", "engine").key,
      specKeyFor("fluid", "coolant_capacity_l", "power control unit").key,
    ]).size).toBe(2);
    // Both still place on the hybrid cars; they simply no longer share the key.
    const engine = placeRow({ kind: "fluid", key: "coolant_capacity_l", appliesTo: "engine", value: { value: "6", unit: "L" } }, rav4, book);
    const pcu = placeRow({ kind: "fluid", key: "coolant_capacity_l", appliesTo: "power control unit", value: { value: "1.6", unit: "L" } }, rav4, book);
    expect(engine.ids.slice().sort()).toEqual(["axah52", "axah54"]);
    expect(pcu.ids.slice().sort()).toEqual(["axah52", "axah54"]);
  });

  it("a front differential has its own key now, so both differentials place (C4c-4)", () => {
    // Toyota HiAce 2017 book 06e7c1b2: "Front, 4WD" 1.3 L (row eb8adb1a) and "Rear, 4WD" 3.4 L (row a30fa92d) on the
    // same two 4WD vans TRH219W (car 0408118b) and TRH229W (car fa0819f4).
    const vans: PlaceCar[] = [
      { id: "trh219w", label: "TRH219W - 2TR-FE 4WD", engineCode: "2TR-FE", drivetrain: "4WD", transmission: "AT", fuelType: "Petrol", fuelCategory: "Gas", market: "JP", powertrain: "ice", modelCode: "TRH219W" },
      { id: "trh229w", label: "TRH229W - 2TR-FE 4WD", engineCode: "2TR-FE", drivetrain: "4WD", transmission: "AT", fuelType: "Petrol", fuelCategory: "Gas", market: "JP", powertrain: "ice", modelCode: "TRH229W" },
    ];
    const b = liveBook(["1GD-FTV", "1TR-FE", "2TR-FE"]);
    const front = placeRow({ kind: "fluid", key: "differential_oil_capacity_l", appliesTo: "Front, 4WD", value: { value: "1.3", unit: "L" } }, vans, b);
    expect(front.ids.slice().sort()).toEqual(["trh219w", "trh229w"]);
    expect(front.resolved).toBe(true);
    const rear = placeRow({ kind: "fluid", key: "differential_oil_capacity_l", appliesTo: "Rear, 4WD", value: { value: "3.4", unit: "L" } }, vans, b);
    expect(rear.ids.slice().sort()).toEqual(["trh219w", "trh229w"]);
    // The two differentials no longer share one key, so neither figure can be written over the other.
    expect(specKeyFor("fluid", "differential_oil_capacity_l", "Front, 4WD").key).toBe("differential_front_oil_capacity_l");
    expect(specKeyFor("fluid", "differential_oil_grade", "Front, 4WD").key).toBe("differential_front_oil_grade");
    expect(specKeyFor("fluid", "differential_oil_capacity_l", "Rear, 4WD").key).toBe("differential_oil_capacity_l");
    expect(specKeyFor("fluid", "differential_oil_capacity_l", "Front, 4WD").wait).toBeUndefined();
  });

  it("the drain capacity and the total capacity each get their own key (C4c-4)", () => {
    // Suzuki Pixis Van 2012 book 12ad5acd: transfer "drain" 1.7 L (row 414931d5) and "total capacity" 4.6 L (row
    // 5d2603f4), both likely on the same 8 cars.
    const cars: PlaceCar[] = [
      { id: "pixis-5mt-fr", label: "KF 5MT FR", engineCode: "KF", drivetrain: "FR", transmission: "5MT", fuelType: "Petrol", fuelCategory: "Gas", market: "JP", powertrain: "ice" },
      { id: "pixis-4at-4wd", label: "KF 4AT 4WD", engineCode: "KF", drivetrain: "4WD", transmission: "4AT", fuelType: "Petrol", fuelCategory: "Gas", market: "JP", powertrain: "ice" },
    ];
    const b = liveBook(["KF"]);
    const drain = placeRow({ kind: "fluid", key: "transfer_oil_capacity_l", appliesTo: "drain", value: { value: "1.7", unit: "L" } }, cars, b);
    expect(drain.ids.slice().sort()).toEqual(["pixis-4at-4wd", "pixis-5mt-fr"]);
    const total = placeRow({ kind: "fluid", key: "transfer_oil_capacity_l", appliesTo: "total capacity", value: { value: "4.6", unit: "L" } }, cars, b);
    expect(total.ids.slice().sort()).toEqual(["pixis-4at-4wd", "pixis-5mt-fr"]);
    expect(total.resolved).toBe(true);
    expect(specKeyFor("fluid", "transfer_oil_capacity_l", "total capacity").key).toBe("transfer_total_capacity_l");
    expect(specKeyFor("fluid", "transmission_fluid_capacity_l", "A/T (total capacity)").key).toBe("transmission_total_capacity_l");
    // On a key that has no total figure the word still makes the value wait (the quantity has no home there).
    const coolant = placeRow({ kind: "fluid", key: "coolant_capacity_l", appliesTo: "total capacity", value: { value: "6", unit: "L" } }, cars, b);
    expect(coolant.ids).toEqual([]);
    expect(tickNote(coolant, "total capacity")).toMatch(/total/i);
  });

  it("clutch fluid and power-steering fluid get their own keys (C4c-4)", () => {
    // Live rows: brake_fluid "Clutch" (8 cars), "Clutch fluid (manual transmission)" (3 cars), washer_capacity_l
    // "Power steering" 0.9 L (7 cars, row c7e9ae05), transmission_fluid "Power steering" (7 cars).
    expect(specKeyFor("fluid", "brake_fluid", "Clutch").key).toBe("clutch_fluid");
    expect(specKeyFor("fluid", "brake_fluid", "Clutch fluid (manual transmission)").key).toBe("clutch_fluid");
    expect(specKeyFor("fluid", "brake_fluid", "power steering").key).toBe("power_steering_fluid");
    expect(specKeyFor("fluid", "washer_capacity_l", "Power steering").key).toBe("power_steering_fluid");
    expect(specKeyFor("fluid", "washer_fluid", "Power steering").key).toBe("power_steering_fluid");
    expect(specKeyFor("fluid", "transmission_fluid", "Power steering").key).toBe("power_steering_fluid");
    // A plain brake fluid row is untouched.
    expect(specKeyFor("fluid", "brake_fluid", null)).toEqual({ key: "brake_fluid" });
    expect(specKeyFor("fluid", "brake_fluid", "DOT 3")).toEqual({ key: "brake_fluid" });
  });
});

describe("S3: the same value written two ways is one value", () => {
  it("compares grades by their core grade and fuels by their core fuel", () => {
    // Live rows: "0W-16" and "Toyota Genuine Motor Oil SP 0W-16" on the same car (books 1bea185f, 134d1331).
    expect(specValueCore("fluid", "engine_oil_grade", { value: "0W-16" })).toBe(specValueCore("fluid", "engine_oil_grade", { value: "Toyota Genuine Motor Oil SP 0W-16" }));
    expect(specValueCore("fluid", "engine_oil_grade", { value: "SN 0W-16" })).toBe(specValueCore("fluid", "engine_oil_grade", { value: "0W-16" }));
    expect(specValueCore("fluid", "engine_oil_grade", { value: "0W-16" })).not.toBe(specValueCore("fluid", "engine_oil_grade", { value: "0W-20" }));
    expect(specValueCore("fuel", "fuel_grade", { value: "Regular unleaded" })).toBe(specValueCore("fuel", "fuel_grade", { value: "Regular unleaded gasoline" }));
    expect(specValueCore("fuel", "fuel_grade", { value: "Regular unleaded" })).not.toBe(specValueCore("fuel", "fuel_grade", { value: "Premium unleaded" }));
    // A capacity is its number: 4.6 and 4.60 are one figure.
    expect(specValueCore("fluid", "coolant_capacity_l", { value: "4.6" })).toBe(specValueCore("fluid", "coolant_capacity_l", { value: 4.6 }));
  });

  it("Step 8 item 1: another maker's own name is a wrapper word too, and the code still decides", () => {
    expect(specValueCore("fluid", "transmission_fluid_grade", { value: "Honda Genuine ATF DW-1" })).toBe(
      specValueCore("fluid", "transmission_fluid_grade", { value: "ATF DW-1" }),
    );
    expect(specValueCore("fluid", "transmission_fluid_grade", { value: "Honda HCF-2" })).not.toBe(
      specValueCore("fluid", "transmission_fluid_grade", { value: "Honda ATF DW-1" }),
    );
    expect(specValueCore("fluid", "transmission_fluid_grade", { value: "Nissan CVT Fluid NS-3" })).toBe(
      specValueCore("fluid", "transmission_fluid_grade", { value: "CVT Fluid NS-3" }),
    );
    // A plain-word make is never a wrapper word: "MG" stays part of the name.
    expect(specValueCore("fluid", "coolant_type", { value: "MG Coolant" })).not.toBe(
      specValueCore("fluid", "coolant_type", { value: "Coolant" }),
    );
  });

  it("G8-2: compares a fluid by the maker's code, never by the wrapper words", () => {
    // "Auto Fluid" is "ATF": the live Camry pair ("Toyota Genuine ATF WS" / "Toyota Genuine Auto Fluid WS") is one value.
    expect(specValueCore("fluid", "transmission_fluid_grade", { value: "Toyota Genuine ATF WS" })).toBe(
      specValueCore("fluid", "transmission_fluid_grade", { value: "Toyota Genuine Auto Fluid WS" }),
    );
    expect(specValueCore("fluid", "transmission_fluid_grade", { value: "ATF T-IV" })).toBe(
      specValueCore("fluid", "transmission_fluid_grade", { value: "Toyota ATF Type T-IV" }),
    );
    // The code still decides: FE and TC are different fluids, and so are two pressures' brake fluids.
    expect(specValueCore("fluid", "transmission_fluid_grade", { value: "CVT Fluid FE" })).not.toBe(
      specValueCore("fluid", "transmission_fluid_grade", { value: "Toyota CVT Fluid TC" }),
    );
    expect(specValueCore("fluid", "differential_oil_grade", { value: "Hypoid Gear Oil SX" })).toBe(
      specValueCore("fluid", "differential_oil_grade", { value: "Toyota Genuine Hypoid Gear Oil SX" }),
    );
    expect(specValueCore("fluid", "coolant_grade", { value: "Super Long Life Coolant" })).toBe(
      specValueCore("fluid", "coolant_grade", { value: "Toyota Super Long Life Coolant" }),
    );
    expect(specValueCore("fluid", "brake_fluid_grade", { value: "Brake Fluid 2500H-A" })).toBe(
      specValueCore("fluid", "brake_fluid_grade", { value: "Toyota Genuine Brake Fluid 2500H-A" }),
    );
    // A different code is still a different value.
    expect(specValueCore("fluid", "transmission_fluid_grade", { value: "ATF WS" })).not.toBe(
      specValueCore("fluid", "transmission_fluid_grade", { value: "ATF T-IV" }),
    );
  });
});

describe("S5: a car recorded with both gearboxes takes neither gearbox figure", () => {
  // Toyota Townace / Liteace 2008 book 08de113c: "Manual transmission, 4WD" 2.4 L (row 866d4472) and "Automatic
  // transmission" 4.8 L (row 0e81a528), both likely on the same 8 cars. Every car records its gearbox as "AT / MT"
  // (or "4AT / MT"), so the gearbox word narrowed nothing: both figures landed on all of them.
  const cars: PlaceCar[] = [
    { id: "townace-4wd", label: "Townace 3SZ-VE 4WD Truck", engineCode: "3SZ-VE", drivetrain: "4WD", transmission: "AT / MT", bodyType: "Truck", fuelType: "Petrol", fuelCategory: "Gas", market: "JP", powertrain: "ice" },
    { id: "liteace-fr", label: "Liteace 3SZ-VE FR Truck", engineCode: "3SZ-VE", drivetrain: "FR", transmission: "AT / MT", bodyType: "Truck", fuelType: "Petrol", fuelCategory: "Gas", market: "JP", powertrain: "ice" },
    { id: "townace-van", label: "Townace 3SZ-VE FR Van", engineCode: "3SZ-VE", drivetrain: "FR", transmission: "4AT / MT", bodyType: "Van", fuelType: "Petrol", fuelCategory: "Gas", market: "JP", powertrain: "ice" },
    { id: "liteace-4wd-van", label: "Liteace 3SZ-VE 4WD Van", engineCode: "3SZ-VE", drivetrain: "4WD", transmission: "AT / MT", bodyType: "Van", fuelType: "Petrol", fuelCategory: "Gas", market: "JP", powertrain: "ice" },
  ];
  const book = liveBook(["3SZ-VE"]);
  const manual = { kind: "fluid", key: "transmission_fluid_capacity_l", appliesTo: "Manual transmission, 4WD", value: { value: "2.4", unit: "L" } };
  const auto = { kind: "fluid", key: "transmission_fluid_capacity_l", appliesTo: "Automatic transmission", value: { value: "4.8", unit: "L" } };
  const rows = [manual, auto];

  it("both figures wait on a car that records both gearboxes, and each note names the other figure", () => {
    const m = placeRow(manual, cars, book, rows);
    const a = placeRow(auto, cars, book, rows);
    expect(m.ids).toEqual([]);
    expect(a.ids).toEqual([]);
    expect(m.resolved).toBe(false);
    expect(a.resolved).toBe(false);
    expect(tickNote(m, manual.appliesTo)).toMatch(/4\.8/);
    expect(tickNote(a, auto.appliesTo)).toMatch(/2\.4/);
    // The cause: the catalogue records the car with both gearboxes, so neither word proves one.
    expect(gearboxKindsOf("AT / MT").slice().sort()).toEqual(["automatic", "manual"]);
    expect(gearboxKindsOf("4AT / MT").slice().sort()).toEqual(["automatic", "manual"]);
    expect(gearboxKindsOf("AT")).toEqual(["automatic"]);
  });

  it("with no other gearbox figure in the book the reading stands (nothing is at stake)", () => {
    const a = placeRow(auto, cars, book);
    expect(a.ids.slice().sort()).toEqual(cars.map((c) => c.id).sort());
    const m = placeRow(manual, cars, book);
    expect(m.ids.slice().sort()).toEqual(["liteace-4wd-van", "townace-4wd"]);
  });

  it("reads the other spellings live uses: no spaces, AT/MT swapped, and an automated manual (AMT)", () => {
    // Live vehicle_catalog (3 Dec 2026): "AT / MT" 41 rows, "4AT / MT" 9, "6MT/8AT" 6, "10AT/6MT" 6, "5MT/AMT" 4.
    expect(gearboxKindsOf("6MT/8AT").slice().sort()).toEqual(["automatic", "manual"]);
    expect(gearboxKindsOf("10AT/6MT").slice().sort()).toEqual(["automatic", "manual"]);
    expect(gearboxKindsOf("5MT/AMT").slice().sort()).toEqual(["automatic", "manual"]);
    // One gearbox is still one gearbox: an AMT on its own, a plain automatic, a CVT.
    expect(gearboxKindsOf("5AMT")).toEqual(["automatic"]);
    expect(gearboxKindsOf("AT")).toEqual(["automatic"]);
    expect(gearboxKindsOf("CVT")).toEqual(["cvt"]);
  });

  it("a car recorded 6MT/8AT also takes neither gearbox figure", () => {
    const both: PlaceCar[] = [{ ...cars[0], id: "camry-6mt8at", transmission: "6MT/8AT" }];
    expect(placeRow(manual, both, book, rows).ids).toEqual([]);
    expect(placeRow(auto, both, book, rows).ids).toEqual([]);
  });

  it("a car recorded 5MT/AMT also takes neither gearbox figure", () => {
    const both: PlaceCar[] = [{ ...cars[0], id: "camry-5mtamt", transmission: "5MT/AMT" }];
    expect(placeRow(manual, both, book, rows).ids).toEqual([]);
    expect(placeRow(auto, both, book, rows).ids).toEqual([]);
  });

  it("a car that records ONE gearbox still takes that gearbox's figure", () => {
    const mixed: PlaceCar[] = [
      { ...cars[0], id: "both", transmission: "AT / MT" },
      { ...cars[0], id: "manual-only", transmission: "5MT" },
      { ...cars[0], id: "auto-only", transmission: "4AT" },
    ];
    expect(placeRow(manual, mixed, book, rows).ids.slice().sort()).toEqual(["manual-only"]);
    expect(placeRow(auto, mixed, book, rows).ids.slice().sort()).toEqual(["auto-only"]);
  });

  it("an engine code beside the gearbox still proves the car (BU-ENG-46 keeps)", () => {
    const probox: PlaceCar[] = [
      { id: "ncp50v", label: "NCP50V - 2NZ-FE 2WD", engineCode: "2NZ-FE", drivetrain: "2WD", transmission: "4AT / MT", bodyType: "Station Wagon", fuelType: "Petrol", fuelCategory: "Gas", market: "JP", powertrain: "ice", modelCode: "NCP50V" },
    ];
    const t = placeRow({ kind: "fluid", key: "transmission_fluid_capacity_l", appliesTo: "2NZ-FE, A/T", value: { value: "5.6", unit: "L" } }, probox, liveBook(["1NZ-FE", "2NZ-FE"]));
    expect(t.ids).toEqual(["ncp50v"]);
  });
});

// ===============================================================================================================
// S1b (docs/manuals-self-running-audit.md §0, "Leak left"): an option word left over beside an engine code, a turbo
// or a gearbox word must make the value wait too. 22 live rows were still "sure" after the S1-S5 re-check.
// ===============================================================================================================

describe("S1b: a leftover option word is never ignored, whichever branch placed the cars", () => {
  // Toyota HiAce 2012-2014 book: "2TR-FE, with rear heater" 14 L (row 5427eb49, 4 cars) and "1TR-FE, without rear
  // heater" 12 L (row 3b8023ff, 1 car), both "likely".
  const hiace: PlaceCar[] = [
    { id: "trh226k", label: "TRH226K - 2TR-FE 4WD", engineCode: "2TR-FE", drivetrain: "4WD", transmission: "AT", fuelType: "Petrol", fuelCategory: "Gas", market: "JP", powertrain: "ice", modelCode: "TRH226K" },
    { id: "trh221k", label: "TRH221K - 2TR-FE FR", engineCode: "2TR-FE", drivetrain: "FR", transmission: "AT", fuelType: "Petrol", fuelCategory: "Gas", market: "JP", powertrain: "ice", modelCode: "TRH221K" },
    { id: "trh200v", label: "TRH200V - 1TR-FE FR Van", engineCode: "1TR-FE", drivetrain: "FR", transmission: "4AT / MT", bodyType: "Van", fuelType: "Petrol", fuelCategory: "Gas", market: "JP", powertrain: "ice", modelCode: "TRH200V" },
  ];
  const hiaceBook = liveBook(["1KD-FTV", "1TR-FE", "2TR-FE"]);
  const coolant = (appliesTo: string, cars: PlaceCar[], book = hiaceBook) =>
    placeRow({ kind: "fluid", key: "coolant_capacity_l", appliesTo, value: { value: "13.2", unit: "L" } }, cars, book);

  it("Step 5b item 3: '2TR-FE, with rear heater' is the 2TR-FE cars' option, and '2TR-FE' alone still ticks them", () => {
    // Before Step 5b an option word beside an engine code made the value wait. Now the option is kept on the cars the
    // engine names: the figure is the rear-heater option of those cars, never their plain coolant.
    const withOption = coolant("2TR-FE, with rear heater", hiace);
    expect(withOption.ids.slice().sort()).toEqual(["trh221k", "trh226k"]);
    expect(withOption.resolved).toBe(true);
    const plain = coolant("2TR-FE", hiace);
    expect(plain.ids.slice().sort()).toEqual(["trh221k", "trh226k"]);
    expect(plain.resolved).toBe(true);
  });

  it("Batch C3: '1TR-FE, without rear heater' is that option on the 1TR-FE car, and '1TR-FE' alone ticks it", () => {
    // The book printed the words: the figure is its labelled option on the cars the rest of the remark places.
    const withOption = coolant("1TR-FE, without rear heater", hiace);
    expect(withOption.ids).toEqual(["trh200v"]);
    expect(withOption.resolved).toBe(true);
    expect(coolant("1TR-FE", hiace).ids).toEqual(["trh200v"]);
  });

  it("a version word beside the engine still places (the engine branch keeps working)", () => {
    // The engine narrows first, then the 4WD word; neither is an option, so the value is proved.
    expect(coolant("2TR-FE, 4WD", hiace).ids).toEqual(["trh226k"]);
    expect(coolant("1TR-FE, FR", hiace).ids).toEqual(["trh200v"]);
  });

  // Pixis Van 2021-2024 book: "Automatic transmission, with rear heater, turbo" 6.1 L on the 2 CVT turbo cars (rows
  // 9ecc00e5 / cd6823d7 / f9113efd / d2faf601 / f2ab773b / feedf499), still "likely" after the re-check.
  it("Step 5b item 3: the rear-heater word beside a gearbox and turbo is that option on those cars", () => {
    const withOption = coolant("Automatic transmission, with rear heater, turbo", PIXIS_VAN_2021_CARS, PIXIS_VAN_BOOK);
    expect(withOption.ids.slice().sort()).toEqual(PIXIS_VAN_2021_IDS.turboAutomatic.slice().sort());
    expect(withOption.resolved).toBe(true);
    const plain = coolant("Automatic transmission, turbo", PIXIS_VAN_2021_CARS, PIXIS_VAN_BOOK);
    expect(plain.ids.slice().sort()).toEqual(PIXIS_VAN_2021_IDS.turboAutomatic.slice().sort());
    expect(plain.resolved).toBe(true);
  });

  it("Step 5b item 3: a cold-weather word is the cold_climate option on the cars the rest places", () => {
    const withOption = coolant("Turbo, cold-weather specification", PIXIS_VAN_2021_CARS, PIXIS_VAN_BOOK);
    expect(withOption.ids.slice().sort()).toEqual(PIXIS_VAN_2021_IDS.turbo.slice().sort());
    expect(withOption.resolved).toBe(true);
    expect(coolant("Turbo", PIXIS_VAN_2021_CARS, PIXIS_VAN_BOOK).ids.slice().sort()).toEqual(PIXIS_VAN_2021_IDS.turbo.slice().sort());
  });

  // Pixis Van 2018 book: "Except turbo, A/T (6.1 with rear heater)" 5.7 L (row c827dace) - the bracket holds a second
  // figure for the option, so which figure this row carries is not proved.
  it("a second figure in brackets for an option waits ('(6.1 with rear heater)')", () => {
    const withBracket = coolant("Except turbo, A/T (6.1 with rear heater)", PIXIS_VAN_2021_CARS, PIXIS_VAN_BOOK);
    expect(withBracket.ids).toEqual([]);
    expect(withBracket.resolved).toBe(false);
    expect(withBracket.ask).toBe("remark");
    expect(tickNote(withBracket, "Except turbo, A/T (6.1 with rear heater)")).toMatch(/bracket/i);
    // The same remark without the bracketed second figure places (the non-turbo automatic cars).
    expect(coolant("Except turbo, A/T", PIXIS_VAN_2021_CARS, PIXIS_VAN_BOOK).ids.slice().sort()).toEqual(["s700m-kfve-cvt", "s710m-kfve-cvt"]);
  });

  // Toyota Prius 2015/2016 book: tyre rows "With rear wiper, standard tyre" / "Without rear wiper" 3 cars each (rows
  // 7e92f1a5, f2dfadcd, fb73965c, 82036129).
  it("Step 5b item 3: a tyre row whose label names the rear wiper is that tyre's option, never a wait", () => {
    const tyre = (appliesTo: string) =>
      placeRow({ kind: "tyre", key: "front", appliesTo, value: { size: "195/65R15", pressure_kpa: 240 } }, PIXIS_VAN_2021_CARS, PIXIS_VAN_BOOK);
    for (const label of ["With rear wiper, standard tyre", "With rear wiper, emergency tyre"]) {
      const tick = tyre(label);
      expect(tick.ids.length, label).toBe(PIXIS_VAN_2021_CARS.length);
      expect(tick.resolved, label).toBe(true);
    }
    // Batch C3: "Without rear wiper" is the book's labelled option on every car too.
    const without = tyre("Without rear wiper");
    expect(without.ids.length).toBe(PIXIS_VAN_2021_CARS.length);
    expect(without.resolved).toBe(true);
    const plain = tyre("Standard tyre");
    expect(plain.ids.length).toBe(PIXIS_VAN_2021_CARS.length);
    expect(plain.resolved).toBe(true);
  });
});

describe("Step 4d: the figure's own words decide its cars", () => {
  const CAR = (id: string, transmission: string, extra: Record<string, unknown> = {}) => ({
    id,
    label: id,
    drivetrain: "FR",
    engineType: "2TR-FE",
    engineCode: "2TR-FE",
    transmission,
    fuelType: "Petrol",
    yearFrom: 2015,
    yearTo: 2020,
    ...extra,
  });
  const BOOK = { engineCodes: ["2TR-FE"], marketGate: false } as never;
  const place = (
    row: { kind: string; key: string; appliesTo: string | null; value: unknown },
    cars: ReturnType<typeof CAR>[],
    siblings?: typeof cars,
  ) => placeRow(row as never, cars as never, BOOK, (siblings ?? null) as never,
    placeCondition(row.kind, row.key, row.appliesTo, cars as never));

  it("gives a clutch-fluid figure to the manual cars, and only to them (C4c-9)", () => {
    const cars = [CAR("m1", "5MT"), CAR("a1", "CVT"), CAR("b1", "4AT / MT")];
    expect(place({ kind: "fluid", key: "brake_fluid", appliesTo: "Clutch fluid", value: { value: "DOT4" } }, cars).ids)
      .toEqual(["m1", "b1"]);
  });

  it("names the word when the narrowing leaves no car (C4c-10)", () => {
    const petrol = [CAR("p1", "CVT", { fuelType: "Petrol" })];
    const t = place({ kind: "fluid", key: "engine_oil_grade", appliesTo: "Diesel, JASO DL-1", value: { value: "5W-30" } }, petrol);
    expect(t.ids).toEqual([]);
    expect(t.note).toBe("The cars this book covers have no diesel version, so no car is ticked.");
  });

  it("keeps a narrowing word and an option word on one figure (C4c-8)", () => {
    const cars = [CAR("m1", "5MT"), CAR("a1", "CVT"), CAR("b1", "4AT / MT")];
    const t = place({ kind: "fluid", key: "coolant_capacity_l", appliesTo: "Manual transmission, with rear heater", value: { value: "7.2", unit: "L" } }, cars);
    expect(t.ids).toEqual(["m1", "b1"]);
    expect(t.condition).toBe("rear_heater");
  });

  it("keeps a grade the page allows on the value that recommends it, not as a second value (C4c-5)", () => {
    const cars = [CAR("o1", "AT")];
    const master = { kind: "fluid", key: "engine_oil_grade", appliesTo: null, value: { value: "0W-20", also: ["5W-30"] } };
    const also = { kind: "fluid", key: "engine_oil_grade", appliesTo: null, value: { value: "5W-30" } };
    const siblings = [master, also];
    expect(place(master, cars, siblings).ids).toEqual(["o1"]);
    const other = place(also, cars, siblings);
    expect(other.ids).toEqual([]);
    expect(other.note).toContain("already allowed on 0W-20");
  });
});

/**
 * R8-05b (docs/manuals-self-running-audit.md §4 "R8-05 planned"): a book whose specifications pages each name their own
 * grade's engine. The owner's 3-GK Honda Fit book heads its pages `仕様：13G` (排気量 1,317, p279–281), `仕様：15X`
 * (1,496, p282–283) and `仕様：RS` (1,496, p284–285); the catalogue's GK3 is 1,317 cc and its GK5 is 1,496 cc. The map
 * itself is made in Dominion (identifyFile.ts `pageEngineCcMap`); this is what the placement rule does with it. Facts
 * only: the catalogue rows and the page numbers, no PDF is in the repo.
 */
describe("R8-05b: a page that names its grade's engine narrows the cars by engine size", () => {
  const car = (id: string, cc: number | null, engineCode: string) => ({
    id,
    label: id,
    engineCode,
    engineType: "Petrol",
    engine_displacement_cc: cc,
    fuelType: "Petrol",
    fuelCategory: "Gas",
    market: "JP",
  });
  const GK3 = car("gk3", 1317, "L13B");
  const GK5 = car("gk5", 1496, "L15B");
  // The book's own `{ pdf page → cc }`: 13G on p279–281, 15X / RS on p282–285.
  const MAP = { 279: 1317, 280: 1317, 281: 1317, 282: 1496, 283: 1496, 284: 1496, 285: 1496 };
  const book = (map: unknown = MAP) => ({ engineCodes: [], marketGate: false, pageEngineCc: map }) as never;
  const place = (row: Record<string, unknown>, cars: ReturnType<typeof car>[] = [GK3, GK5], b = book()) =>
    placeRow(row as never, cars as never, b);
  const oil = (evidencePage: number | null, cars: ReturnType<typeof car>[] = [GK3, GK5]) =>
    place({ kind: "fluid", key: "engine_oil_capacity_l", appliesTo: null, value: { value: "3.6", unit: "L" }, evidencePage }, cars);

  it("a 13G page's oil figure ticks the 1.3 car only, and an RS page's tyre the 1.5 one only", () => {
    // 仕様：13G, p280: エンジンオイル 3.6 L — the 1.3 car's own figure.
    expect(oil(280).ids).toEqual(["gk3"]);
    expect(oil(280).resolved).toBe(true);
    // 仕様：RS, p284: the RS's tyres are not the 13G's (a tyre takes the whole book, so the page is the only thing that
    // can tell them apart).
    const tyre = place({ kind: "tyre", key: "front", appliesTo: "185/60R15 84H", value: { size: "185/60R15", pressure_kpa: 230 }, evidencePage: 284 });
    expect(tyre.ids).toEqual(["gk5"]);
    expect(tyre.resolved).toBe(true);
    // A bulb is narrowed the same way: every kind of value follows its page's engine.
    const bulb = place({ kind: "bulb", key: "headlamp", appliesTo: null, value: { bulb_ref: "H4", wattage_w: "60/55" }, evidencePage: 284 });
    expect(bulb.ids).toEqual(["gk5"]);
  });

  it("a car the catalogue gives no size is not ticked, and a page with no size changes nothing", () => {
    const noSize = car("gk-nosize", null, "L13B");
    expect(oil(280, [GK3, noSize]).ids).toEqual(["gk3"]);
    // The same page with no entry in the map: nothing narrows, so both cars are ticked (today's rule).
    expect(oil(300, [GK3, noSize]).ids).toEqual(["gk3", "gk-nosize"]);
  });

  it("a Toyota-style book with no map places exactly as before", () => {
    const row = { kind: "tyre", key: "front", appliesTo: "215/60R17 96H", value: { size: "215/60R17", pressure_kpa: 230 }, evidencePage: 467 };
    // No `仕様：<grade>` pages, so no map: the tyre is every car of the book, as it always was.
    expect(place(row, [GK3, GK5], book(null)).ids).toEqual(["gk3", "gk5"]);
    expect(place(row, [GK3, GK5], book(undefined)).ids).toEqual(["gk3", "gk5"]);
    // And a row with no page at all is unchanged too.
    const plain = { kind: "fluid", key: "engine_oil_capacity_l", appliesTo: null, value: { value: "4.2", unit: "L" } };
    expect(place(plain, [GK3, GK5], book(null)).ids).toEqual(["gk3", "gk5"]);
  });

  it("a page whose engine no car of the book has waits, and says which engine it is for", () => {
    // A 1.5 page (1,496) on a book the catalogue matched only to the 1.3 car: no car is that figure's car.
    const tick = place({ kind: "tyre", key: "front", appliesTo: "185/60R15 84H", value: { size: "185/60R15" }, evidencePage: 284 }, [GK3]);
    expect(tick.ids).toEqual([]);
    expect(tick.resolved).toBe(false);
    expect(tick.note).toContain("1496 cc");
  });
});

describe("R8-05f: a book whose whole scope is one car ticks that car, even with no engine code", () => {
  const car = (id: string, engineCode: string | null) => ({
    id,
    label: id,
    engineCode,
    engineType: "Petrol",
    engine_displacement_cc: 1496,
    fuelType: "Petrol",
    fuelCategory: "Gas",
    market: null,
  });
  const book = { engineCodes: null, marketGate: false } as never;
  const bulb = { kind: "bulb", key: "back_up_lamp", appliesTo: null, value: { bulb_ref: "W16W", wattage_w: "16" }, evidencePage: 445 } as never;

  it("the Fit added from a book (no engine code) takes the book's figures", () => {
    expect(placeRow(bulb, [car("added-fit", null)] as never, book).ids).toEqual(["added-fit"]);
  });

  it("two cars with no proven engine still ask, as before", () => {
    const t = placeRow(bulb, [car("a", null), car("b", null)] as never, book);
    expect(t.ids).toEqual([]);
    expect(t.ask).toBe("engine");
  });
});

describe("R9-4: the words of a remark that no placement table knows", () => {
  it("names the unread part of an unknown hybrid word", () => {
    // The audit's own example: Suzuki's `マイルドハイブリッド`. The fuel table reads ハイブリッド ("hybrid"), so what is
    // left over — the word no table has — is マイルド. The value waits with that gap invisible; this names it.
    expect(unknownRemarkWords("fluid", "coolant_capacity_l", "マイルドハイブリッド", { value: 4.2 })).toEqual(["マイルド"]);
    expect(unknownRemarkWords("fluid", "coolant_capacity_l", "マイルドハイブリッド車", { value: 4.2 })).toEqual(["マイルド"]);
  });

  it("names a maker word written in Latin letters (Nissan e-POWER)", () => {
    expect(unknownRemarkWords("fluid", "engine_oil_capacity_l", "e-POWER vehicles", { value: 3.4 })).toEqual(["e-power"]);
  });

  it("names nothing for a remark every table knows", () => {
    for (const remark of [
      null,
      "",
      "2WD",
      "4WD",
      "Hybrid",
      "Gasoline engine",
      "Except turbo",
      "Automatic transmission",
      "Rear heater",
      "1KR-VET",
      "SUV",
      "Van, full load",
      "EU area",
      "Front differential",
      "Power control unit",
      "Coolant",
    ]) {
      expect(unknownRemarkWords("fluid", "engine_oil_capacity_l", remark, { value: 3.4 })).toEqual([]);
    }
  });

  it("leaves the part, the option and the figure out, and names only what is left", () => {
    // "rear heater" is an option, "coolant" is a part and 4.2 is the figure: the trim word could not place anything.
    expect(unknownRemarkWords("fluid", "coolant_capacity_l", "Coolant, Deluxe grade, rear heater", { value: 4.2 })).toEqual(["deluxe"]);
  });

  it("reads a bulb's own printed note as its remark, like placement does", () => {
    // A bulb's remark is its label + printed note (placingRemark); both are read by the bulb tables here.
    expect(unknownRemarkWords("bulb", "head_lamp", "Halogen", { bulb_ref: "H4", wattage_w: "60/55", grade_note: "LED" })).toEqual([]);
    expect(unknownRemarkWords("bulb", "head_lamp", "Halogen", { bulb_ref: "H4", wattage_w: "60/55", grade_note: "Projector" })).toEqual(["projector"]);
  });
});
