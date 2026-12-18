import { gateNewReport, gateReportUpdate, isPhoneReport, isUniqueRace } from "./driver_reports_offline.ts";

const K = "7d1f3c2a-1111-4222-8333-944455556666";
const eq = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} !== ${JSON.stringify(b)}`);
};
const his = { currentDriverId: "d1" };
const notHis = { currentDriverId: "d2" };
const at = "2026-12-17T10:00:00Z";

Deno.test("phone report: a UUID key and the saved time", () => {
  eq(isPhoneReport(K, { capturedAt: at }), true);
  eq(isPhoneReport(K, {}), false);
  eq(isPhoneReport("abc", { capturedAt: at }), false);
  eq(isPhoneReport(null, { capturedAt: at }), false);
});

Deno.test("new report: his car then → post; not his → held; no car → post", () => {
  eq(gateNewReport({ vehicleId: "v", vehicle: his, driverIds: ["d1"], capturedAt: at }).kind, "post");
  eq(gateNewReport({ vehicleId: "v", vehicle: notHis, driverIds: ["d1"], capturedAt: at }), { kind: "hold", reason: "VEHICLE_NOT_YOURS_AT_CAPTURE" });
  eq(gateNewReport({ vehicleId: null, vehicle: null, driverIds: ["d1"], capturedAt: at }).kind, "post");
});

Deno.test("update: a closed report stays closed; another driver's car is held", () => {
  eq(gateReportUpdate({ reportStatus: "fixed", vehicle: his, driverIds: ["d1"], capturedAt: at }), { kind: "hold", reason: "REPORT_CLOSED" });
  eq(gateReportUpdate({ reportStatus: "sent", vehicle: notHis, driverIds: ["d1"], capturedAt: at }), { kind: "hold", reason: "VEHICLE_NOT_YOURS_AT_CAPTURE" });
  eq(gateReportUpdate({ reportStatus: "seen", vehicle: his, driverIds: ["d1"], capturedAt: at }).kind, "post");
});

Deno.test("unique race is spotted by code or words", () => {
  eq(isUniqueRace({ code: "23505" }), true);
  eq(isUniqueRace({ message: "duplicate key value violates unique constraint" }), true);
  eq(isUniqueRace({ code: "500" }), false);
});
