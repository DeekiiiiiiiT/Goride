/** The live C-HR / Roomy cases through the edge copy (same fixtures as the package's vitest). */
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { placeRow, tickNote, tickVersions, tickWholeBook } from "./manual_placement.ts";
import {
  CHR_ALL,
  CHR_BOOKS,
  CHR_FUEL,
  CHR_HYBRID_18_IDS,
  CHR_TURBO_IDS,
  HIACE,
  HIACE_BOOK,
  PROBOX,
  PROBOX_BOOK,
  PROBOX_PETROL_IDS,
  ROOMY,
} from "../../../packages/vehicle-catalog-core/src/manualPlacement.fixtures.ts";

Deno.test("hybrid book: no 1.2 turbo car; PCU on the hybrids", () => {
  assertEquals(tickVersions(null, CHR_ALL, CHR_BOOKS.hybridJp).ids, CHR_HYBRID_18_IDS);
  assertEquals(tickVersions("Power control unit", CHR_ALL, CHR_BOOKS.hybridJp).ids, CHR_HYBRID_18_IDS);
});

Deno.test("engine not answered: nothing ticked, asks", () => {
  assertEquals(tickVersions(null, CHR_ALL, CHR_BOOKS.notAnswered).ask, "engine");
  assertEquals(tickWholeBook(CHR_ALL, CHR_BOOKS.notAnswered).ids, []);
});

Deno.test("1.2 turbo books: the turbos; Automatic transmission = the CVT cars", () => {
  assertEquals(tickVersions(null, CHR_ALL, CHR_BOOKS.turboJp2019).ids, CHR_TURBO_IDS);
  assertEquals(tickVersions("Automatic transmission", CHR_ALL, CHR_BOOKS.turboJp2017).ids, ["ngx10-3ba", "ngx10-cba", "ngx50"]);
});

Deno.test("US 2.0 book: the 2.0 only", () => {
  assertEquals(placeRow({ kind: "fluid", key: "brake_fluid", appliesTo: null, value: {} }, CHR_ALL, CHR_BOOKS.usTwoLitre).ids, ["zgx10"]);
});

Deno.test("unplaceable remark never ticks every car", () => {
  assertEquals(tickVersions("with the electric parking brake", ROOMY, { engineCodes: [] }).ids, []);
});

Deno.test("BU-ENG-21: the Probox CNG note goes on the CNG van only (NCP52V)", () => {
  // The books print ガソリン車 and ＣＮＧ車 side by side (PDF p. 331 / 351 / 339) and NCP52V · 1NZ-FNE（1.5L CNG）
  // in their 型式 table. The stored note the reader wrote is "CNG vehicles".
  for (const note of ["CNG vehicles", "ＣＮＧ車", "CNG車", "圧縮天然ガス", "1NZ-FNE（1.5L CNG）"]) {
    assertEquals(tickVersions(note, PROBOX, PROBOX_BOOK).ids, ["ncp52v"], note);
  }
  // The other line of the same table is for the petrol vans, never the CNG van.
  assertEquals(tickVersions("Gasoline vehicles", PROBOX, PROBOX_BOOK).ids, PROBOX_PETROL_IDS);
});

Deno.test("BU-ENG-21: a fuel word with no matching car stays waiting, never every car", () => {
  // The 2013 book's saved engine answer is 1NZ-FE + 2NZ-FE, so its CNG van is another engine: no car, a reason.
  const t = tickVersions("CNG vehicles", PROBOX, { engineCodes: ["1NZ-FE", "2NZ-FE"], market: "JP", marketGate: true });
  assertEquals(t.ids, []);
  assertEquals(t.resolved, false);
  assertEquals(t.refused?.includes("ncp52v"), true);
  assertEquals(typeof tickNote(t, "CNG vehicles"), "string");
  // A petrol note in a diesel-only scope is no car either.
  const dieselOnly = HIACE.filter((c) => c.id !== "trh200v");
  const p = tickVersions("Gasoline vehicles", dieselOnly, HIACE_BOOK);
  assertEquals(p.ids, []);
  assertEquals(typeof tickNote(p, "Gasoline vehicles"), "string");
});

Deno.test("BU-ENG-21: diesel and petrol notes on the HiAce go on their own engines", () => {
  assertEquals(tickVersions("Diesel vehicles, 2WD", HIACE, HIACE_BOOK).ids, ["kdh201v", "gdh201v"]);
  assertEquals(tickVersions("Diesel vehicles", HIACE, HIACE_BOOK).ids, ["kdh201v", "gdh201v"]);
  assertEquals(tickVersions("Diesel", HIACE, HIACE_BOOK).ids, ["kdh201v", "gdh201v"]);
  assertEquals(tickVersions("Gasoline vehicles, 2WD", HIACE, HIACE_BOOK).ids, ["trh200v"]);
  assertEquals(tickVersions("ガソリン車", HIACE, HIACE_BOOK).ids, ["trh200v"]);
});

Deno.test("BU-ENG-21: a hybrid book's ガソリン line keeps its hybrid car", () => {
  // 2ZR-FXE（1.8L ガソリン）: the hybrid's engine is petrol, so the fuel word includes the hybrid car (ZYX11).
  assertEquals(tickVersions("2ZR-FXE（1.8L ガソリン）", CHR_FUEL, { engineCodes: ["2ZR-FXE", "8NR-FTS"], market: "JP", marketGate: true }).ids, ["zyx11"]);
  assertEquals(tickVersions("ガソリン車", CHR_FUEL, { engineCodes: ["2ZR-FXE"], market: "JP", marketGate: true }).ids, ["zyx11"]);
  // A book written for petrol and hybrid alike (BU-ENG-05's both-fuel note) is every car it covers, never none.
  assertEquals(
    tickVersions("ハイブリッド車特有の語句はガソリン車特有の語句の後ろに書かれています", CHR_FUEL, { engineCodes: [], market: "JP", marketGate: true }).ids,
    ["zyx11", "ngx10"],
  );
  // "Hybrid system" is a part of the car, not a fuel: the part rule still ticks the hybrid car.
  assertEquals(tickVersions("Hybrid system", CHR_FUEL, { engineCodes: [], market: "JP", marketGate: true }).ids, ["zyx11"]);
});
