import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { correctionKeyOf, correctionLedgerKeys, OldImportPageError, prepareImportedCorrections, replacesTripWithCorrection, takeOutCorrection } from "./trip_import_corrections.ts";

const none = () => null;
const nothingBooked = async () => new Set<string>();
const ORG = "00000000-0000-4000-8000-000000000001";

const trip = {
  id: "t1",
  amount: 580,
  grossEarnings: 580,
  netPayout: 80,
  uberTips: 80,
  uberFareComponents: 500,
  cashCollected: 500,
  fareBreakdown: { baseFare: 500, tips: 80, surge: 0 },
  foldedCorrections: [{ key: "uber_tx:a", earningsGross: 80, fareBreakdown: { base: 0, tip: 80 } }],
};

Deno.test("a correction to an older trip is never saved as a trip", async () => {
  const saved = await prepareImportedCorrections([{ id: "old", correctionOnly: true }, { id: "t2" }], none, ORG, nothingBooked);
  assertEquals(saved, [{ id: "t2" }]);
});

Deno.test("an older open page cannot replace a stored trip with its correction", async () => {
  const sent = { id: "t", missingTripActivityInExport: true, transactionType: "trip fare adjust order" };
  assertEquals(replacesTripWithCorrection(sent, { id: "t" }), true);
  await assertRejects(() => prepareImportedCorrections([sent], () => ({ id: "t" }), ORG, nothingBooked), OldImportPageError);
  // Nothing stored, or a trip that was stored that way before: saved as it always was.
  assertEquals(replacesTripWithCorrection(sent, null), false);
  assertEquals(replacesTripWithCorrection(sent, { id: "t", missingTripActivityInExport: true }), false);
  assertEquals(replacesTripWithCorrection({ ...sent, transactionType: "trip completed order, trip fare adjust order" }, { id: "t" }), false);
  // A new page says what it is.
  assertEquals(replacesTripWithCorrection({ ...sent, correctionOnly: true }, { id: "t" }), false);
});

Deno.test("a correction caught up by hand is recognised as booked", () => {
  assertEquals(correctionLedgerKeys("uber_tx:a").map(correctionKeyOf), ["uber_tx:a", "uber_tx:a"]);
  assertEquals(new Set(correctionLedgerKeys("uber_tx:a")).size, 2);
});

Deno.test("a correction already booked on its own is taken out of the trip", async () => {
  const [saved] = await prepareImportedCorrections([trip], none, ORG, async () => new Set(["uber_tx:a"]));
  assertEquals(saved.amount, 500);
  assertEquals(saved.grossEarnings, 500);
  assertEquals(saved.netPayout, 0);
  assertEquals(saved.uberTips, 0);
  assertEquals(saved.uberFareComponents, 500);
  assertEquals(saved.cashCollected, 500);
  assertEquals(saved.fareBreakdown, { baseFare: 500, tips: 0, surge: 0 });
  assertEquals("foldedCorrections" in saved, false);
});

Deno.test("a correction not booked yet stays in the trip", async () => {
  const [saved] = await prepareImportedCorrections([trip], none, ORG, nothingBooked);
  assertEquals(saved.amount, 580);
  assertEquals("foldedCorrections" in saved, false);
});

Deno.test("taking out a minus correction gives the fare back", () => {
  const out = takeOutCorrection({ amount: 809.85, uberFareComponents: 809.85, uberTips: 0 }, {
    key: "k",
    earningsGross: -1190.15,
    fareBreakdown: { base: -1190.15, tip: 0 },
  });
  assertEquals(out.amount, 2000);
  assertEquals(out.uberFareComponents, 2000);
});
