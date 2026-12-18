import { gatePhoneTripCar, isPhoneTrip, tripForOpenWeek } from "./driver_manual_trip.ts";

const K = "7d1f3c2a-1111-4222-8333-944455556666";
const eq = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} !== ${JSON.stringify(b)}`);
};

Deno.test("phone trip: one trip, id = key, start time given", () => {
  eq(isPhoneTrip([{ id: K, capturedAt: "2026-12-17T10:00:00Z" }], K), true);
  eq(isPhoneTrip([{ id: K.toUpperCase(), capturedAt: "x" }], K), true);
  eq(isPhoneTrip([{ id: "manual_ab12", capturedAt: "x" }], K), false);
  eq(isPhoneTrip([{ id: K }], K), false);
  eq(isPhoneTrip([{ id: K, capturedAt: "x" }, { id: "b" }], K), false);
  eq(isPhoneTrip([{ id: K, capturedAt: "x" }], ""), false);
});

Deno.test("car check: his then → post; not his then → hold; car gone → hold; no car → post", () => {
  const car = { currentDriverId: "d1" };
  eq(gatePhoneTripCar({ vehicleId: "v", vehicle: car, driverIds: ["d1"], capturedAt: "2026-12-17T10:00:00Z" }).kind, "post");
  eq(gatePhoneTripCar({ vehicleId: "v", vehicle: { currentDriverId: "d2" }, driverIds: ["d1"], capturedAt: "2026-12-17T10:00:00Z" }), {
    kind: "hold",
    reason: "VEHICLE_NOT_YOURS_AT_CAPTURE",
  });
  eq(gatePhoneTripCar({ vehicleId: "v", vehicle: null, driverIds: ["d1"], capturedAt: "x" }).kind, "hold");
  eq(gatePhoneTripCar({ vehicleId: null, vehicle: null, driverIds: ["d1"], capturedAt: "x" }).kind, "post");
});

Deno.test("add to the open week: booked now, the real start kept", () => {
  const t = tripForOpenWeek({ id: K, date: "2026-12-03T10:00:00Z" }, "2026-12-17T12:00:00Z");
  eq([t.date, t.capturedDate, t.bookedIntoOpenWeek], ["2026-12-17T12:00:00Z", "2026-12-03T10:00:00Z", true]);
});
