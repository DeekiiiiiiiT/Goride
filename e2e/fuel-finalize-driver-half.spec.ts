import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { TESTCOPY_API, TESTCOPY_DB_CONTAINER } from "./testcopySlot";

/**
 * The first live week where the driver paid half the unexplained km could not be finalized (29 Dec):
 * the ledger refused that charge. Real server, made-up car, an old empty week, on the TEST COPY.
 */
const ORG = "a7e50000-0000-4000-8000-000000000001";
const DRIVER = "a7e50001-0000-4000-8000-000000000102";
/** Was in the week on the failed try, and isn't any more. */
const LEFT = "a7e50001-0000-4000-8000-000000000199";
const CAR = "tc-fh-car";
const POLICY = "fh-half-policy";
const WEEK = "2026-06-08";
const PERIOD = `${ORG}:${WEEK}`;
const sql = (q: string) =>
  execFileSync("docker", ["exec", "-i", TESTCOPY_DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-At"], { input: q, encoding: "utf8", timeout: 60_000 }).trim();
const j = (v: unknown) => `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;

const UNBLOCK = "drop trigger if exists tc_fh_block on ledger.financial_events; drop function if exists ledger.tc_fh_block();";
const clean = () =>
  sql(`${UNBLOCK} delete from fleet.fuel_entries where vehicle_id = '${CAR}'; delete from fleet.trips where vehicle_id = '${CAR}'; delete from fleet.odometer_readings where vehicle_id = '${CAR}';
    delete from public.fuel_period_job where period_id = '${PERIOD}';
    delete from public.fuel_week_snapshot where period_id = '${PERIOD}';
    delete from public.fuel_reconciliation_period where id = '${PERIOD}';
    delete from public.vehicle_week_distance where vehicle_id = '${CAR}'; delete from fleet.vehicles where id = '${CAR}';
    delete from fuel.policy_scenarios where id = '${POLICY}';`);
function fill(id: string, date: string, time: string, odometer: number) {
  const p = { id, date, time, odometer, liters: 20, amount: 4000, type: "Manual_Entry", entrySource: "admin-manual", paymentSource: "Gas_Card", vehicleId: CAR, driverId: DRIVER, organizationId: ORG, reconciliationStatus: "Pending", metadata: { entrySource: "admin-manual", isManual: true } };
  sql(`insert into fleet.fuel_entries (id, organization_id, date, vehicle_id, driver_id, amount, liters, type, payment_source, legacy_kv_id, payload_json)
    values ('${id}', '${ORG}', '${date}', '${CAR}', '${DRIVER}', 4000, 20, 'Manual_Entry', 'Gas_Card', 'fuel_entry:${id}', ${j(p)});
    insert into fleet.odometer_readings (id, organization_id, vehicle_id, reading, reading_date, legacy_kv_id, payload_json, source, reference_id, reference_type, recorded_at, is_hard, is_verified, is_voided)
    values ('fuel_${id}', '${ORG}', '${CAR}', ${odometer}, '${date}', 'odometer_reading:${CAR}:fuel_${id}', '{}'::jsonb, 'fuel', '${id}', 'fuel_entry', '${date}T${time}-05:00', true, true, false);`);
}
/** What the ledger still charges the driver for this week, in cents. */
const charged = (driver = DRIVER) =>
  Number(sql(`select coalesce(-sum(amount_minor), 0) from ledger.financial_events
    where driver_id = '${driver}' and period_anchor = '${WEEK}' and event_type in ('fuel_deduction', 'fuel_leftover_driver_share');`));

const FLAG = "feature_flag:fuel_engine_v3";
let flagBefore = "";
// Live charges with the v3 engine; the test copy may not have it on.
test.beforeAll(() => {
  clean();
  flagBefore = sql(`select value from public.kv_store_37f42386 where key = '${FLAG}';`);
  sql(`insert into public.kv_store_37f42386 (key, value) values ('${FLAG}', '{"name":"fuel_engine_v3","enabled":true}') on conflict (key) do update set value = excluded.value;`);
});
test.afterAll(() => {
  clean();
  sql(flagBefore
    ? `update public.kv_store_37f42386 set value = ${j(JSON.parse(flagBefore))} where key = '${FLAG}';`
    : `delete from public.kv_store_37f42386 where key = '${FLAG}';`);
});

test("a week where the driver pays half the unexplained km locks, and charges it once", async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  const rule = { id: "r", category: "Fuel", coverageType: "Percentage", coverageValue: 50, rideShareCoverage: 90, deadheadCoverage: 65, companyUsageCoverage: 100, personalCoverage: 0, commuteCoverage: 0,
    leftoverSplit: { mode: "percentage", driverPercent: 50, driverFixedAmount: 0, appliesTo: ["variance", "unattributedKm", "noOdometerFills"] } };
  sql(`insert into fuel.policy_scenarios (id, org_id, body) values ('${POLICY}', '${ORG}', ${j({ id: POLICY, name: "Half check", isDefault: true, organizationId: ORG, rules: [rule],
    versions: [{ id: "00000000-0000-4000-8000-000000000002", effectiveFrom: "2026-04-06", rules: [rule], driverIds: [DRIVER], createdAt: "2026-04-01T00:00:00Z" }] })});
    insert into fleet.vehicles (id, organization_id, legacy_kv_id, payload_json) values ('${CAR}', '${ORG}', 'vehicle:${CAR}',
    ${j({ id: CAR, make: "Toyota", model: "Roomy", year: 2018, status: "Active", licensePlate: "FH0608", organizationId: ORG, currentDriverId: DRIVER })});`);
  fill("fh-prior", "2026-06-06", "09:00:00", 50000);
  fill("fh-mid", "2026-06-10", "09:00:00", 50200);
  fill("fh-last", "2026-06-12", "20:00:00", 50400);
  const t = { id: "fh-trip", date: "2026-06-10T18:00:00Z", requestTime: "2026-06-10T18:00:00Z", status: "Completed", platform: "InDrive", distance: 200, amount: 1000, vehicleId: CAR, driverId: DRIVER, organizationId: ORG };
  sql(`insert into fleet.trips (id, organization_id, date, driver_id, vehicle_id, platform, status, amount, legacy_kv_id, payload_json, service_line)
    values ('fh-trip', '${ORG}', '2026-06-10', '${DRIVER}', '${CAR}', 'InDrive', 'Completed', 1000, 'trip:fh-trip', ${j(t)}, 'rideshare');`);

  await page.goto(`${baseURL}/`);
  await page.waitForTimeout(3000);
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
    expect(res.ok(), `${path} ${res.status()} ${JSON.stringify(body).slice(0, 1500)}`).toBe(true);
    return body;
  };
  const before = charged();
  await call("/fuel/periods/ensure", { weekStart: WEEK, weekEnd: "2026-06-14" });
  await call(`/fuel/periods/${PERIOD}/data-quality-vehicle-review`, { vehicleId: CAR });
  const snap = await call(`/fuel/periods/${PERIOD}/compute`, {});
  const report = snap.reports.find((r: { vehicleId?: string }) => r.vehicleId === CAR);
  const half = report.metadata.fuelV3.lines.find((l: { purpose: string }) => l.purpose === "unexplained_km").driverMinor;
  expect(report.metadata.chargedBy).toBe("fuel-chain-v3");
  expect(half, "the driver pays part of the unexplained km").toBeGreaterThan(0);
  // An earlier try that stopped half way left part of the charge behind: the retry replaces it.
  const key = `fh-half-try:${Date.now()}`;
  const leftBefore = charged(LEFT);
  sql(`select ledger.post_financial_event(p_idempotency_key => '${key}', p_request_hash => null, p_domain => 'fuel', p_event_type => 'fuel_deduction', p_source_system => 'fuel_ops',
    p_source_id => '${DRIVER}_${WEEK}', p_driver_id => '${DRIVER}', p_vehicle_id => null, p_occurred_at => '${WEEK}T12:00:00Z', p_period_anchor => '${WEEK}', p_amount_minor => -12345,
    p_organization_id => '${ORG}', p_debit_account_key => 'platform:driver_receivable', p_credit_account_key => 'platform:fleet_fuel_expense');`);
  expect(charged() - before).toBe(12345);
  sql(`select ledger.post_financial_event(p_idempotency_key => '${key}:left', p_request_hash => null, p_domain => 'fuel', p_event_type => 'fuel_deduction', p_source_system => 'fuel_ops',
    p_source_id => '${LEFT}_${WEEK}', p_driver_id => '${LEFT}', p_vehicle_id => null, p_occurred_at => '${WEEK}T12:00:00Z', p_period_anchor => '${WEEK}', p_amount_minor => -6789,
    p_organization_id => '${ORG}', p_debit_account_key => 'platform:driver_receivable', p_credit_account_key => 'platform:fleet_fuel_expense');`);
  expect(charged(LEFT) - leftBefore).toBe(6789);
  // That try also kept its old, lower numbers (29 Dec: the retry locked the week with them).
  const old = { ...report, driverShare: 123.45, companyShare: report.companyShare + report.driverShare - 123.45 };
  sql(`insert into public.fuel_period_job (period_id, org_id, kind, state, idempotency_key, period_version, cursor)
    select id, org_id, 'finalize', 'failed', 'finalize:' || id || ':v' || version, version,
      ${j({ snapshots: [old, { id: `${LEFT}_${WEEK}`, driverId: LEFT, weekStart: WEEK, weekEnd: "2026-06-14", driverShare: 67.89 }], completedDriverIds: [DRIVER, LEFT], moneyCommittedDriverIds: [DRIVER, LEFT], failures: [], step: "money", snapshotVersion: snap.version })}
    from public.fuel_reconciliation_period where id = '${PERIOD}';`);
  // A try that stops part way leaves the driver with no part of the charge.
  sql(`create function ledger.tc_fh_block() returns trigger language plpgsql as $f$ begin raise exception 'test copy: refused'; end $f$;
    create trigger tc_fh_block before insert on ledger.financial_events for each row
    when (new.driver_id = '${DRIVER}' and new.period_anchor::text = '${WEEK}' and new.event_type = 'fuel_fleet_share' and new.reverses_event_id is null) execute function ledger.tc_fh_block();`);
  await call(`/fuel/periods/${PERIOD}/finalize`, { snapshotVersion: snap.version });
  await expect.poll(() => sql(`select state || ' ' || coalesce(failures::text, '') from public.fuel_period_job where period_id = '${PERIOD}' and kind = 'finalize';`), { timeout: 60_000 }).toMatch(/^failed .*refused/);
  expect(charged(), "nothing of the failed try is left").toBe(before);
  expect(charged(LEFT), "a driver no longer in the week is not charged").toBe(leftBefore);
  sql(UNBLOCK);
  const again = await call(`/fuel/periods/${PERIOD}/compute`, {});
  await call(`/fuel/periods/${PERIOD}/finalize`, { snapshotVersion: again.version });
  const job = () => sql(`select state || ' ' || coalesce(failures::text, '') from public.fuel_period_job where period_id = '${PERIOD}' and kind = 'finalize' order by created_at desc limit 1;`);
  await expect.poll(job, { timeout: 60_000 }).toMatch(/^(succeeded|failed)/);
  expect(job()).toMatch(/^succeeded/);
  expect(sql(`select status from public.fuel_reconciliation_period where id = '${PERIOD}';`)).toBe("locked");
  expect(charged() - before).toBe(Math.round(report.driverShare * 100));
  expect(sql(`select count(*) from public.fuel_period_job where period_id = '${PERIOD}' and kind = 'finalize';`), "the failed try was reused").toBe("1");
  expect(Number(sql(`select driver_share from public.fuel_reconciliation_period where id = '${PERIOD}';`))).toBeCloseTo(report.driverShare, 2);
  expect(Number(sql(`select -amount_minor from ledger.financial_events where driver_id = '${DRIVER}' and period_anchor = '${WEEK}' and event_type = 'fuel_leftover_driver_share' and reversed_at is null and reverses_event_id is null;`))).toBe(half);

  // Reopening gives all of it back.
  await call(`/fuel/periods/${PERIOD}/reopen`, { reason: "Test copy check of the driver half" });
  await expect.poll(charged, { timeout: 60_000 }).toBe(before);
});
