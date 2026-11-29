import { describe, expect, it } from "vitest";
import {
  gateCovers,
  hasGearbox,
  marketFits,
  marketOfCar,
  marketsNamedBy,
  placeRow,
  remarkTargets,
  tickNote,
  tickVersions,
  tickWholeBook,
  toMarket,
} from "./manualPlacement.ts";
import { CHR, CHR_ALL, CHR_BOOKS, CHR_FUEL, CHR_HYBRID_18_IDS, CHR_TURBO_IDS, HIACE, HIACE_BOOK, PROBOX, PROBOX_BOOK, PROBOX_PETROL_IDS, ROOMY } from "./manualPlacement.fixtures.ts";

describe("markets", () => {
  it("seven codes; OTHER is retired", () => {
    expect(toMarket("eu")).toBe("EU");
    expect(toMarket("OTHER")).toBeNull();
    expect(toMarket("")).toBeNull();
  });

  it("a JP type code proves a Japanese build; anything else proves nothing", () => {
    expect(marketOfCar({ full_model_code: "CBA-NGX10-AHXEX" })).toEqual({ market: "JP", source: "jp_type_code", evidence: "CBA-" });
    expect(marketOfCar({ full_model_code: "6AA-MAXH10-AHXEX" })?.market).toBe("JP");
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
  it("an unplaceable remark never falls back to every car", () => {
    const t = tickVersions("with the electric parking brake", CHR_ALL, CHR_BOOKS.turboJp2019);
    expect(t).toMatchObject({ ids: [], resolved: false, ask: "remark" });
    expect(tickNote(t, "with the electric parking brake")).toMatch(/cannot tell/);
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
    expect(remarkTargets("power control unit")).toEqual({ parts: ["hybrid"], rest: "" });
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
    expect(tickVersions("ガソリン車", CHR_FUEL, { engineCodes: ["2ZR-FXE"], market: "JP", marketGate: true }).ids).toEqual(["zyx11"]);
    // A book written for petrol and hybrid alike (BU-ENG-05's both-fuel note) is every car it covers, never none.
    expect(tickVersions("ハイブリッド車特有の語句はガソリン車特有の語句の後ろに書かれています", CHR_FUEL, { engineCodes: [], market: "JP", marketGate: true }).ids)
      .toEqual(["zyx11", "ngx10"]);
    // "Hybrid system" is a part of the car, not a fuel: the part rule still ticks the hybrid car.
    expect(tickVersions("Hybrid system", CHR_FUEL, { engineCodes: [], market: "JP", marketGate: true }).ids).toEqual(["zyx11"]);
  });
});
