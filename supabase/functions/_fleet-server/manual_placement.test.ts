/** The live C-HR / Roomy cases through the edge copy (same fixtures as the package's vitest). */
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { placeRow, tickVersions, tickWholeBook } from "./manual_placement.ts";
import {
  CHR_ALL,
  CHR_BOOKS,
  CHR_HYBRID_18_IDS,
  CHR_TURBO_IDS,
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
