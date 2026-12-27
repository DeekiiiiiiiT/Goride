import { assertEquals } from "https://deno.land/std@0.208.0/assert/mod.ts";
import { chooseStationProblem, chosenStation } from "./fuel_choose_station.ts";

const fill = (metadata: Record<string, unknown> = {}, more: Record<string, unknown> = {}) =>
  ({ id: "f", ...more, metadata: { jaaMatchedStatementId: "s", locationStatus: "unknown", ...metadata } });

Deno.test("a card fill Roam has no station for can be given one", () => {
  for (const locationStatus of ["unknown", "review_required", "statement_vendor", undefined]) assertEquals(chooseStationProblem(fill({ locationStatus })), null);
});

Deno.test("staff's own choice can be changed; a station Roam matched can't", () => {
  const own = fill({ locationStatus: "verified", verificationMethod: "operator_confirm", matchedStationId: "st_1" });
  assertEquals([chooseStationProblem(own), chosenStation(own)], [null, "st_1"]);
  for (const verificationMethod of ["gps_smart_matching", "jaa_match_merchant_heal", "platform_ops_override"]) {
    const row = fill({ locationStatus: "verified", verificationMethod, matchedStationId: "st_1" });
    assertEquals(chooseStationProblem(row) !== null, true);
    assertEquals(chosenStation(row), "");
  }
  assertEquals(chooseStationProblem(fill({}, { matchedStationId: "st_1" })) !== null, true);
});

Deno.test("refused: cash, expenses, and fills Roam is checking", () => {
  assertEquals(chooseStationProblem({ id: "f", metadata: { locationStatus: "unknown" } }) !== null, true);
  assertEquals(chooseStationProblem(fill({}, { transactionId: "t" })) !== null, true);
  assertEquals(chooseStationProblem(fill({ originalTransactionId: "t" })) !== null, true);
  assertEquals(chooseStationProblem(fill({ stationResolution: { reason: "STATEMENT_MISMATCH" } })) !== null, true);
  assertEquals(chooseStationProblem(fill({ handReview: { reason: "odd pair" } })) !== null, true);
});
