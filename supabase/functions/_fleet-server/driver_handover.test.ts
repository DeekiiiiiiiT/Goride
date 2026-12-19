import { assertEquals } from "jsr:@std/assert@1";
import {
  gatePhoneHandover,
  handoverMissingFields,
  isPhoneHandover,
  odometerToFollow,
  phoneHandoverRecord,
  readHandoverKit,
} from "./driver_handover.ts";

const ID = "11111111-2222-4333-8444-555555555555";
const KIT = "21111111-2222-4333-8444-555555555555";
const base = { id: ID, driverId: "drv-1", vehicleId: "car-1", weekStart: "2026-12-14", capturedAt: "2026-12-17T15:00:00.000Z", photoUrl: "https://x/p.jpg" };

Deno.test("phone hand-over: key must be the check-in id and carry a captured time", () => {
  assertEquals(isPhoneHandover(base, ID), true);
  assertEquals(isPhoneHandover(base, KIT), false);
  assertEquals(isPhoneHandover({ ...base, capturedAt: undefined }, ID), false);
});

Deno.test("odometer may follow from the photo; without a photo it is still required", () => {
  assertEquals(handoverMissingFields({ ...base, odometerPending: true }), false);
  assertEquals(odometerToFollow({ ...base, odometerPending: true }), true);
  assertEquals(handoverMissingFields({ ...base, odometerPending: true, photoUrl: "" }), true);
  assertEquals(handoverMissingFields({ ...base, odometer: 200412 }), false);
});

Deno.test("record keeps the captured time and marks the number to follow for Fleet review", () => {
  const r = phoneHandoverRecord({ ...base, odometerPending: true, timestamp: "2026-12-18T09:00:00Z" });
  assertEquals(r.timestamp, base.capturedAt);
  assertEquals(r.odometer, null);
  assertEquals(r.reviewStatus, "pending_review");
  assertEquals(r.method, "photo_pending");
});

Deno.test("gate: his car, handed over → post; not handed over or not his then → held", () => {
  const car = { id: "car-1", currentDriverId: "drv-1" };
  assertEquals(gatePhoneHandover({ vehicle: car, driverIds: ["drv-1"], capturedAt: base.capturedAt, custodyOk: true }).kind, "post");
  assertEquals(gatePhoneHandover({ vehicle: car, driverIds: ["drv-1"], capturedAt: base.capturedAt, custodyOk: false }).kind, "hold");
  assertEquals(gatePhoneHandover({ vehicle: { ...car, currentDriverId: "other" }, driverIds: ["drv-1"], capturedAt: base.capturedAt, custodyOk: true }).kind, "hold");
  assertEquals(gatePhoneHandover({ vehicle: null, driverIds: ["drv-1"], capturedAt: base.capturedAt, custodyOk: true }).kind, "hold");
});

Deno.test("kit inside the hand-over: needs its own key; No needs an item", () => {
  assertEquals(readHandoverKit({ kit: { clientKey: KIT, allPresent: true } })?.allPresent, true);
  assertEquals(readHandoverKit({ kit: { clientKey: KIT, allPresent: false, missingItemIds: [] } }), null);
  assertEquals(readHandoverKit({ kit: { clientKey: "x", allPresent: true } }), null);
  assertEquals(readHandoverKit({ kit: { clientKey: KIT, allPresent: false, missingItemIds: ["l1", "l1"] } })?.missingItemIds, ["l1"]);
});
