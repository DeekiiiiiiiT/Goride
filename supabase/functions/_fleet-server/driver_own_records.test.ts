import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  isOwnCard,
  isOwnDriverRecord,
  isOwnVehicle,
  likeExact,
  namesAnotherDriver,
  onlyOwnRows,
  ownDriverFrom,
} from "./driver_own_records.ts";
import { companyGate } from "./company_gate.ts";

const me = ownDriverFrom("login-1", "me@example.test", [
  { id: "roster-1", user_id: "login-1", payload_json: { uberDriverId: "UBER-1", assignedVehicleId: "car-9" } },
  { id: "roster-2", user_id: "login-2", payload_json: { email: "me@example.test" } },
]);

Deno.test("a driver is known by sign-in, roster and Uber ids, never by a record that belongs to another login", () => {
  for (const id of ["login-1", "roster-1", "uber-1"]) assert(me.ids.has(id), id);
  assert(!me.ids.has("roster-2"));
});

Deno.test("an unclaimed roster record with the same email is theirs", () => {
  const own = ownDriverFrom("login-1", "Me@Example.test", [{ id: "r", user_id: null, payload_json: { email: "me@example.test" } }]);
  assert(own.ids.has("r"));
});

Deno.test("lists keep only the driver's own rows; staff keep everything", () => {
  const rows = [{ driverId: "ROSTER-1" }, { driverId: "someone" }, { driver_id: "login-1" }, {}];
  assertEquals(onlyOwnRows(rows, me).length, 2);
  assertEquals(onlyOwnRows(rows, null).length, 4);
});

Deno.test("a record naming another driver is refused; one naming nobody is not", () => {
  assert(namesAnotherDriver(me, "someone"));
  assert(!namesAnotherDriver(me, "Uber-1"));
  for (const empty of ["", null, undefined, "unknown"]) assert(!namesAnotherDriver(me, empty));
  assert(!namesAnotherDriver(null, "someone"));
});

Deno.test("own car: named on the car, or on their record when the car names nobody", () => {
  assert(isOwnVehicle({ id: "x", currentDriverId: "roster-1" }, me));
  assert(isOwnVehicle({ id: "CAR-9" }, me));
  assert(!isOwnVehicle({ id: "car-9", currentDriverId: "someone" }, me));
  assert(!isOwnVehicle({ id: "x" }, me));
});

Deno.test("own gas card and own driver record", () => {
  assert(isOwnCard({ assignedDriverId: "login-1" }, me, new Set()));
  assert(isOwnCard({ assignedVehicleId: "CAR-9" }, me, new Set(["car-9"])));
  assert(!isOwnCard({ assignedDriverId: "someone", assignedVehicleId: "car-2" }, me, new Set(["car-9"])));
  assert(isOwnDriverRecord({ id: "roster-1" }, me));
  assert(!isOwnDriverRecord({ id: "roster-2" }, me));
});

Deno.test("email search treats _ and % as letters", () => {
  assertEquals(likeExact("a_b%c@x.y"), "a\\_b\\%c@x.y");
});

const driver = { organizationId: "org-1", resolvedRole: "driver", rawRole: "driver", staffRole: null };
const ask = (method: string, path: string, who: object = driver) =>
  companyGate(who as Parameters<typeof companyGate>[0], method, path, false);

Deno.test("a driver in a company reaches the driver's side only", () => {
  for (const [m, p] of [
    ["GET", "/fleet-core/make-server-37f42386/drivers"],
    ["POST", "/fleet-core/make-server-37f42386/trips/search"],
    ["GET", "/fleet-fuel/make-server-37f42386/fuel-entries"],
    ["GET", "/fleet-core/make-server-37f42386/inventory/driver/car-kit"],
    ["GET", "/fleet-pay/make-server-37f42386/driver-financial-periods"],
    ["GET", "/fleet-ops/make-server-37f42386/service-papers/mine"],
  ]) assertEquals(ask(m, p), "allow", `${m} ${p}`);
  for (const [m, p] of [
    ["GET", "/fleet-core/make-server-37f42386/ledger"],
    ["GET", "/fleet-core/make-server-37f42386/org-billing/payout-accounts"],
    ["GET", "/fleet-core/make-server-37f42386/drivers/roster"],
    ["GET", "/fleet-core/make-server-37f42386/fleet-bank-statements"],
    ["GET", "/fleet-ops/make-server-37f42386/service-papers"],
    ["POST", "/fleet-core/make-server-37f42386/vehicles"],
  ]) assertEquals(ask(m, p), "staff_only", `${m} ${p}`);
});

Deno.test("a driver with a staff seat and other staff are not limited", () => {
  assertEquals(ask("GET", "/fleet-core/make-server-37f42386/ledger", { ...driver, staffRole: "fleet_manager" }), "allow");
  assertEquals(ask("GET", "/fleet-core/make-server-37f42386/ledger", { ...driver, resolvedRole: "fleet_owner" }), "allow");
});
