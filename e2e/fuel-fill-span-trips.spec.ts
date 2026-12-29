import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { TESTCOPY_API, TESTCOPY_DB_CONTAINER } from "./testcopySlot";

/**
 * A week's km run from the prior fill to the last fill, so its trips must too (29 Dec).
 * Real server, made-up car: a Saturday job after the prior fill counts, a job after the last fill doesn't.
 */
const ORG = "a7e50000-0000-4000-8000-000000000001";
const DRIVER = "a7e50001-0000-4000-8000-000000000101";
const CAR = "tc-fs-car";
const sql = (q: string) =>
  execFileSync("docker", ["exec", "-i", TESTCOPY_DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-At"], { input: q, encoding: "utf8", timeout: 60_000 }).trim();
const j = (v: unknown) => `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;

const clean = () =>
  sql(`delete from fleet.fuel_entries where vehicle_id = '${CAR}'; delete from fleet.trips where vehicle_id = '${CAR}';
    delete from public.fuel_reconciliation_period where org_id::text = '${ORG}' and week_start = '2026-12-21' and status <> 'locked';
    delete from public.vehicle_week_distance where vehicle_id = '${CAR}'; delete from fleet.vehicles where id = '${CAR}';`);
function fill(id: string, date: string, time: string, odometer: number) {
  const p = { id, date, time, odometer, liters: 20, amount: 4000, type: "Manual_Entry", entrySource: "admin-manual", paymentSource: "Gas_Card", vehicleId: CAR, driverId: DRIVER, organizationId: ORG, reconciliationStatus: "Pending", metadata: { entrySource: "admin-manual", isManual: true } };
  sql(`insert into fleet.fuel_entries (id, organization_id, date, vehicle_id, driver_id, amount, liters, type, payment_source, legacy_kv_id, payload_json)
    values ('${id}', '${ORG}', '${date}', '${CAR}', '${DRIVER}', 4000, 20, 'Manual_Entry', 'Gas_Card', 'fuel_entry:${id}', ${j(p)});`);
}
function trip(id: string, requestTime: string, day: string, distance: number) {
  const p = { id, date: requestTime, requestTime, status: "Completed", platform: "InDrive", distance, amount: 1000, vehicleId: CAR, driverId: DRIVER, organizationId: ORG };
  sql(`insert into fleet.trips (id, organization_id, date, driver_id, vehicle_id, platform, status, amount, legacy_kv_id, payload_json, service_line)
    values ('${id}', '${ORG}', '${day}', '${DRIVER}', '${CAR}', 'InDrive', 'Completed', 1000, 'trip:${id}', ${j(p)}, 'rideshare');`);
}

test.beforeAll(clean);
test.afterAll(clean);

test("the week counts the jobs between its two fills", async ({ page, baseURL }) => {
  sql(`insert into fleet.vehicles (id, organization_id, legacy_kv_id, payload_json) values ('${CAR}', '${ORG}', 'vehicle:${CAR}',
    ${j({ id: CAR, make: "Toyota", model: "Roomy", year: 2018, status: "Active", licensePlate: "FS2219", organizationId: ORG, currentDriverId: DRIVER })});`);
  fill("fs-prior", "2026-12-19", "09:00:00", 100000);
  fill("fs-mid", "2026-12-23", "09:00:00", 100200);
  fill("fs-last", "2026-12-25", "20:00:00", 100400);
  trip("fs-t-before", "2026-12-19T13:00:00Z", "2026-12-19", 500);
  trip("fs-t-sat", "2026-12-19T22:00:00Z", "2026-12-19", 30);
  trip("fs-t-week", "2026-12-23T18:00:00Z", "2026-12-23", 100);
  trip("fs-t-after", "2026-12-26T15:00:00Z", "2026-12-26", 70);

  await page.goto(`${baseURL}/`);
  await page.waitForTimeout(3000);
  test.setTimeout(180_000);
  const token = await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) {
      try {
        const v = JSON.parse(localStorage.getItem(k) || "");
        if (v?.access_token) return v.access_token as string;
      } catch { /* not the session */ }
    }
    return "";
  });
  const call = async (path: string, data: object) => {
    const res = await page.request.post(`${TESTCOPY_API}/functions/v1/fleet-fuel${path}`, { data, timeout: 90_000, headers: { Authorization: `Bearer ${token}` } });
    const body = await res.json().catch(() => ({}));
    expect(res.status(), JSON.stringify(body).slice(0, 300)).toBe(200);
    return body;
  };
  const period = await call("/fuel/periods/ensure", { weekStart: "2026-12-21", weekEnd: "2026-12-27" });
  const built = await call(`/fuel/periods/${period.id}/build-snapshots`, {});
  const mine = built.snapshots.find((s: { vehicleId?: string }) => s.vehicleId === CAR);
  expect(mine, "the car's week is in the report").toBeTruthy();
  expect(mine.metadata.spanKm).toBe(400);
  expect(mine.totalTripDistance).toBeCloseTo(130, 1);
  const online = mine.metadata.kmSources.find((s: { category: string }) => s.category === "online");
  expect(online.km).toBeCloseTo(130, 1);

  // The saved week is reused until a job after the prior fill is corrected.
  const first = await call(`/fuel/periods/${period.id}/compute`, {});
  const again = await call(`/fuel/periods/${period.id}/compute`, {});
  expect(again.version).toBe(first.version);
  sql(`update fleet.trips set payload_json = jsonb_set(payload_json, '{distance}', '45') where id = 'fs-t-sat';`);
  const fixed = await call(`/fuel/periods/${period.id}/compute`, {});
  expect(fixed.version).toBeGreaterThan(first.version);
  expect(fixed.reports.find((r: { vehicleId?: string }) => r.vehicleId === CAR).totalTripDistance).toBeCloseTo(145, 1);
});
