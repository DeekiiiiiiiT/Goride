import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { evaluateStopToStopFromSnapshots } from "../packages/fuel-core/src/stopToStopConservation";
import { TESTCOPY_API, TESTCOPY_DB_CONTAINER } from "./testcopySlot";

/**
 * The fuel week that could not be finalized (14-20 Dec 2026), rebuilt on the TEST COPY and driven through
 * the real server: a fill deleted after its statement line was matched, a card charge confirmed as a fill,
 * and a stretch note saved from Fuel checks. Uses its own car; removes its rows afterwards.
 * Run: node node_modules/@playwright/test/cli.js test -c playwright.fuel-deleted-fill.config.ts
 */
const ORG = "a7e50000-0000-4000-8000-000000000001";
const DRIVER = "a7e50001-0000-4000-8000-000000000101";
const CAR = "tc-fd-car";
const WEEK = "2026-12-14";
const PERIOD_DAYS = ["2026-12-14", "2026-12-20"];

const sql = (query: string) =>
  execFileSync(
    "docker",
    ["exec", "-i", TESTCOPY_DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-At"],
    { input: query, encoding: "utf8", timeout: 60_000 },
  ).trim();
const q = (v: unknown) => `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;

function putFill(id: string, date: string, time: string, odometer: number | null, liters: number, amount: number, extra: object = {}, metadata: object = {}) {
  const p = {
    id, date, time, odometer, liters, amount, type: "Manual_Entry", entrySource: "admin-manual", paymentSource: "Gas_Card", vehicleId: CAR, driverId: DRIVER,
    organizationId: ORG, reconciliationStatus: "Pending", entryMode: "Anchor",
    metadata: { entrySource: "admin-manual", isManual: true, ...metadata }, ...extra,
  };
  sql(`insert into fleet.fuel_entries (id, organization_id, date, vehicle_id, driver_id, amount, liters, type, payment_source, legacy_kv_id, payload_json)
    values ('${id}', '${ORG}', '${date}', '${CAR}', '${DRIVER}', ${amount}, ${liters}, 'Manual_Entry', 'Gas_Card', 'fuel_entry:${id}', ${q(p)});`);
}
function putReading(fillId: string, at: string, reading: number) {
  sql(`insert into fleet.odometer_readings (id, organization_id, vehicle_id, reading, reading_date, legacy_kv_id, payload_json, source, reference_id, reference_type, recorded_at, is_hard, is_verified, is_voided)
    values ('fuel_${fillId}', '${ORG}', '${CAR}', ${reading}, '${at.slice(0, 10)}', 'odometer_reading:${CAR}:fuel_${fillId}', '{}'::jsonb, 'fuel', '${fillId}', 'fuel_entry', '${at}Z', true, true, false);`);
}
const statement = (id: string, date: string, time: string, km: number, liters: number, linkedTo?: string) =>
  putFill(id, date, time, null, liters, 5000, { entryMode: "Floating", type: "Card_Transaction", entrySource: "fuel-card" }, {
    entrySource: undefined, isManual: undefined, importSource: "jaa_raw", jaaRowKind: "approved_fuel", jaaReceiptNumber: `R-${id}`, jaaMileage: km,
    ...(linkedTo ? { jaaMatchedDriverEntryId: linkedTo, jaaMatchStatus: "matched" } : {}),
  });

function clean() {
  sql(`delete from fleet.fuel_entries where vehicle_id = '${CAR}';
    delete from fleet.odometer_readings where vehicle_id = '${CAR}';
    delete from public.fuel_flag_disposition where entry_id like 'stretch:${CAR}:%';
    delete from fleet.vehicles where id = '${CAR}';`);
}
const fill = (id: string) => JSON.parse(sql(`select payload_json from fleet.fuel_entries where id = '${id}'`) || "null");
const reading = (fillId: string) => sql(`select reading || '|' || is_voided from fleet.odometer_readings where vehicle_id = '${CAR}' and reference_id = '${fillId}'`);

let page: Page;
let periodId = "";
async function call(method: "GET" | "POST" | "DELETE", path: string, data?: object) {
  const token = await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) {
      try {
        const v = JSON.parse(localStorage.getItem(k) || "");
        if (v?.access_token) return v.access_token as string;
      } catch { /* not the session */ }
    }
    return "";
  });
  const res = await page.request.fetch(`${TESTCOPY_API}/functions/v1/fleet-fuel${path}`, {
    method, data, timeout: 90_000, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  });
  return { status: res.status(), body: await res.json().catch(() => ({})) };
}
async function chainFailed() {
  const r = await call("POST", `/fuel/periods/${periodId}/build-snapshots`, {});
  expect(r.status, JSON.stringify(r.body).slice(0, 300)).toBe(200);
  const mine = r.body.snapshots.filter((s: { vehicleId?: string }) => s.vehicleId === CAR);
  expect(mine.length, "the car's week is in the report").toBe(1);
  const windows = mine[0].odometerBuckets as Array<{ startOdometer: number; endOdometer: number }>;
  const weekOpsLiters = (windows as Array<{ actualFuelLiters?: number }>).reduce((s, b) => s + (b.actualFuelLiters || 0), 0);
  return {
    failed: evaluateStopToStopFromSnapshots({ snapshots: mine, weekOpsLiters }).stopToStopChainFailed,
    ends: windows.map((b) => b.endOdometer),
  };
}
const openStretches = async () => {
  const r = await call("GET", `/fuel/periods/${periodId}/closable`);
  expect(r.status).toBe(200);
  return r.body.blockers.filter((b: { code: string }) => b.code === "possible_fill_not_scanned");
};

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }, ti) => {
  clean();
  sql(`insert into fleet.vehicles (id, organization_id, legacy_kv_id, payload_json) values ('${CAR}', '${ORG}', 'vehicle:${CAR}',
    ${q({ id: CAR, make: "Toyota", model: "Roomy", year: 2018, status: "Active", licensePlate: "FD1512", organizationId: ORG, currentDriverId: DRIVER })});
    insert into public.kv_store_37f42386 (key, value) values ('feature_flag:fuel_statement_adopt', '{"name":"fuel_statement_adopt","enabled":true}') on conflict (key) do nothing;`);
  // Ordinary weeks before, so a 462 km stretch stands out.
  let odo = 200131;
  for (let i = 0; i < 12; i++) {
    const day = new Date(Date.UTC(2026, 10, 9 + i * 3)).toISOString().slice(0, 10);
    putFill(`fd-old-${i}`, day, "08:00:00", odo, 14, 3000);
    odo += 260;
  }
  putFill("fd-13", "2026-12-13", "08:00:00", 203251, 14.5, 3000); putReading("fd-13", "2026-12-13T13:00:00", 203251);
  putFill("fd-14", "2026-12-14", "14:38:00", 203451, 28.5, 6000); putReading("fd-14", "2026-12-14T19:38:00", 203451);
  // The owner's typed fill, matched to the 15 Dec card charge; then the 16th and 17th.
  statement("fd-stmt-15", "2026-12-15", "08:55:58", 203608, 22.34, "fd-15");
  putFill("fd-15", "2026-12-15", "08:55:00", 203608, 22.34, 5000, {}, { jaaMatchedStatementId: "fd-stmt-15" });
  putReading("fd-15", "2026-12-15T13:55:00", 203608);
  putFill("fd-16", "2026-12-16", "07:35:59", 203913, 24.13, 5000); putReading("fd-16", "2026-12-16T12:35:59", 203913);
  putFill("fd-17", "2026-12-17", "06:53:00", 204171, 23.708, 5000); putReading("fd-17", "2026-12-17T11:53:00", 204171);
  const ctx = await browser.newContext({ storageState: ti.project.use.storageState as string });
  page = await ctx.newPage();
  await page.goto(`${ti.project.use.baseURL}/`);
  await page.waitForTimeout(3000);
  const period = await call("POST", "/fuel/periods/ensure", { weekStart: WEEK, weekEnd: PERIOD_DAYS[1] });
  expect(period.status, JSON.stringify(period.body)).toBe(200);
  periodId = period.body.id;
});
test.afterAll(() => clean());

test("1. The fault: a reading left behind by a deleted fill blocks the week", async () => {
  sql(`create table if not exists public.fd_hold as select * from fleet.fuel_entries where id = 'fd-15'; delete from fleet.fuel_entries where id = 'fd-15';`);
  try {
    expect((await chainFailed()).failed).toBe(true);
  } finally {
    sql(`insert into fleet.fuel_entries select * from public.fd_hold; drop table public.fd_hold;`);
  }
});

test("2. Deleting the fill in Fleet retires its reading, frees the card charge and leaves the km whole", async () => {
  const r = await call("DELETE", "/fuel-entries/fd-15", { reason: "logged twice" });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  expect(fill("fd-15")).toBeNull();
  expect(reading("fd-15")).toBe("203608|true");
  const stmt = fill("fd-stmt-15");
  expect(stmt.metadata.jaaMatchedDriverEntryId).toBeUndefined();
  expect(stmt.amount).toBe(5000);
  expect(await chainFailed()).toEqual({ failed: false, ends: [203451, 203913, 204171] });
});

test("3. The 15 Dec charge is refused the 16 Dec fill", async () => {
  const r = await call("POST", "/jaa/apply-matches", {
    pairs: [{ status: "matched", statementEntry: fill("fd-stmt-15"), driverEntry: fill("fd-16") }],
  });
  expect(JSON.stringify(r.body)).toContain("not_same_stop");
  expect(fill("fd-stmt-15").metadata.jaaMatchedDriverEntryId).toBeUndefined();
  expect(fill("fd-16").liters).toBe(24.13);
});

test("4. A note saved on the stretch in Fuel checks clears it at Finalize", async () => {
  const checks = await call("GET", `/fuel/periods/${periodId}/checks`);
  const shown = checks.body.possibleFills.filter((f: { flagId: string }) => f.flagId.includes(CAR));
  expect(shown.map((f: { flagId: string }) => f.flagId)).toEqual([`stretch:${CAR}:2026-12-14:2026-12-16`]);
  expect((await openStretches()).length).toBeGreaterThan(0);
  const saved = await call("POST", "/fuel/flags/disposition", {
    entryId: shown[0].flagId, flagCode: "possible_fill_not_scanned", action: "accepted", note: "Checked with the driver", periodId,
  });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  expect(JSON.stringify(await openStretches())).not.toContain(CAR);
});

test("5. Confirming the charge as a fill makes it a stop of its own", async () => {
  const r = await call("POST", "/jaa/adopt-statement", {
    statementId: "fd-stmt-15", odometer: 203608, stationMode: "jaa_text", reason: "Fill on the card statement", driverId: DRIVER, vehicleId: CAR,
  });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  expect(reading(r.body.driverEntryId)).toBe("203608|false");
  expect(await chainFailed()).toEqual({ failed: false, ends: [203451, 203608, 203913, 204171] });
  expect((await call("GET", `/fuel/periods/${periodId}/checks`)).body.possibleFills.filter((f: { flagId: string }) => f.flagId.includes(CAR))).toEqual([]);
});
