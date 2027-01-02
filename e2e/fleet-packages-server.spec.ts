import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { ANDRE, as, asStaff, backOn, caller, change, dropCustom, HARBOUR, keepPackages, off, PALM, putOn, putPackagesBack, q, resetPlans, settle, sql, stampOf } from "./planHelpers";
import { receiptLink, runtime } from "./driverPayCheckHelpers";
import { TESTCOPY_API } from "./testcopySlot";

/** The server side of docs/plans/fleet-packages.md, section 12. TEST COPY only; everything is put back. */
type Call = ReturnType<typeof caller>;
let owner: Call, manager: Call, driver: Call, staff: Call, analyst: Call, rental: Call;
const today = new Date(Date.now() - 5 * 36e5);
const monday = new Date(today.getTime() - ((today.getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10);
const day = today.toISOString().slice(0, 10);

test.beforeAll(async () => {
  resetPlans();
  [owner, manager, driver, staff, analyst, rental] = await Promise.all([as("fleetOwner"), as("fleetManager"), as("fleetDriver"), asStaff("dominionOwner"), asStaff("dominionAnalyst"), as("rentalOwner")]);
});
test.afterAll(() => {
  resetPlans();
  sql(`delete from fleet.fuel_entries where id like 'plan-check-%'; delete from fleet.transactions where id like 'plan-check-%'`);
});

/** Switched from watching to refusing, the way staff do it. */
const checking = async () => { if (sql("select mode from fleet.plan_settings") !== "on") expect((await change(staff)("mode", { mode: "on" })).status).toBe(200); };
const fill = (id = `plan-check-${randomUUID()}`) => ({
  id, date: day, time: "10:15", driverId: ANDRE, vehicleId: "tc_car_01", amount: 4200, liters: 21, odometer: 0, type: "Reimbursement", paymentSource: "RideShare_Cash", receiptUrl: receiptLink(),
});
const sendFill = async (body: unknown, key: string) => {
  const r = await fetch(`${TESTCOPY_API}/functions/v1/fleet-fuel/fuel-entries`, { method: "POST", headers: { apikey: runtime("SUPABASE_ANON_KEY"), Authorization: `Bearer ${driverToken}`, "Content-Type": "application/json", "Idempotency-Key": key }, body: JSON.stringify(body) });
  return { status: r.status, j: await r.json() };
};
let driverToken = "";
test.beforeAll(async () => { const { signIn, email } = await import("./planHelpers"); driverToken = await signIn("fleetDriver", email("fleetDriver")); });
/** A fill with no GPS waits for its station check as a cash record, as it always has; either way it must be there once. */
const fills = (id: string) => Number(sql(`select (select count(*) from fleet.fuel_entries where id=${q(id)}) + (select count(*) from fleet.transactions where id=${q(id)})`));
const kept = (key: string) => sql(`select work_type||'|'||reason_code||'|'||status||'|'||(payload_json::text like '%http%') from fleet.driver_work_review where client_item_id=${q(key)}`);

test("[10] watch mode: nobody is refused, and it is written down", async () => {
  off(HARBOUR, "find_parts"); await settle();
  expect((await owner("GET", "/fleet-core/parts/search?q=filter")).j.code).not.toBe("NOT_IN_PLAN");
  expect(Number(sql(`select count(*) from fleet.plan_watch where organization_id=${q(HARBOUR)} and feature_key='find_parts'`))).toBeGreaterThan(0);
  backOn(HARBOUR, "find_parts"); sql(`delete from fleet.plan_watch where organization_id=${q(HARBOUR)}`);
});

test("[26-28] who can look and who can change", async () => {
  const mine = await staff("GET", "/fleet-core/fleet-admin/packages/packages");
  expect(mine.j.canChange).toBe(true);
  expect(mine.j.packages.length).toBeGreaterThan(2);
  const looks = await analyst("GET", "/fleet-core/fleet-admin/packages/packages");
  expect([looks.status, looks.j.canChange]).toEqual([200, false]);
  expect((await change(analyst)("mode", { mode: "on" })).status).toBe(403);
  expect((await owner("GET", "/fleet-core/fleet-admin/packages/packages")).status).toBe(403);
  expect((await change(owner)("mode", { mode: "on" })).status).toBe(403);
  expect((await change(staff)("ask", {})).status).toBe(400);
});

test("[18] the same press twice is one change, and a stale page is told", async () => {
  const key = randomUUID(), stamp = stampOf(PALM);
  const a = await change(staff)("company_reads", { stamp, reads: 50, priceMinor: 100000, why: "check" }, PALM, key);
  expect(a.status).toBe(200);
  expect((await change(staff)("company_reads", { stamp, reads: 50, priceMinor: 100000, why: "check" }, PALM, key)).j.again).toBe(true);
  const late = await change(staff)("company_reads", { stamp, reads: 90, priceMinor: 1, why: "check" }, PALM);
  expect([late.status, late.j.code]).toEqual([409, "changed"]);
  expect(sql(`select count(*) from fleet.plan_commands where key=${q(key)}`)).toBe("1");
  expect(sql(`select distinct platform.admin_audit_kind(action) from platform.admin_audit_log where action='plan_company_reads'`)).toBe("feature");
});

test("[11, 12] with a feature off every server says so, and old records stay to look at", async () => {
  await checking();
  off(PALM, "fuel", "tolls", "maintenance", "expenses", "statements", "driver_pay", "bank_cards"); await settle();
  for (const [server, path] of [["fleet-fuel", "/fuel-entries"], ["fleet-fuel", "/fuel-cards"], ["fleet-toll", "/toll/v2/driver-cash/mine"], ["fleet-ops", "/expense-hub/summary"], ["fleet-ops", "/bank-cards/accounts"],
    ["fleet-pay", "/driver-financial-periods"], ["fleet-claims", "/claims"]] as const) {
    const r = await rental("GET", `/${server}${path}`);
    expect.soft([path, r.status, r.j.code]).toEqual([path, 403, expect.stringMatching(/NOT_IN_PLAN|VIEW_ONLY/)]);
    expect.soft(JSON.stringify(r.j)).not.toMatch(/database|table|schema/i);
  }
  expect((await rental("GET", "/fleet-core/vehicles")).status).toBe(200);
  off(HARBOUR, "driver_pay", "fuel"); await settle();
  expect((await owner("GET", "/fleet-fuel/fuel-entries?limit=5")).status).toBe(200);
  const add = await owner("POST", "/fleet-fuel/fuel-entries", fill());
  expect([add.status, add.j.code]).toEqual([403, "VIEW_ONLY"]);
});

test("[25, 46] a driver's fill is kept once with its photo, and goes in when the feature is on", async () => {
  await checking();
  off(HARBOUR, "driver_pay", "fuel"); await settle();
  const key = randomUUID(), body = fill();
  const first = await sendFill(body, key);
  expect([first.status, first.j.acceptedForReview]).toEqual([200, true]);
  expect((await sendFill(body, key)).j.reviewId).toBe(first.j.reviewId);
  expect(kept(key)).toBe("fuel_fill|MODULE_DISABLED|needs_review|true");
  const list = (await owner("GET", "/fleet-core/driver-work-review")).j.items.find((i: { id: string }) => i.id === first.j.reviewId);
  expect(list.summary).toMatchObject({ amount: 4200, litres: 21 });
  expect(list.summary.photos.length).toBe(1);
  const act = (k: string) => fetch(`${TESTCOPY_API}/functions/v1/fleet-core/driver-work-review/${first.j.reviewId}/actions`, { method: "POST", headers: { ...ownerHeaders(), "Idempotency-Key": k }, body: JSON.stringify({ action: "add_anyway" }) });
  const early = await act(randomUUID());
  expect(early.status).toBe(409);
  expect(fills(body.id)).toBe(0);
  backOn(HARBOUR, "driver_pay", "fuel"); await settle();
  const added = await act(randomUUID());
  expect(added.status, await added.clone().text()).toBe(200);
  expect(fills(body.id)).toBe(1);
  // The phone never heard back and sends it again: still one.
  expect((await sendFill(body, key)).j.acceptedForReview).toBe(true);
  expect(fills(body.id)).toBe(1);
});
let ownerToken = "";
const ownerHeaders = () => ({ apikey: runtime("SUPABASE_ANON_KEY"), Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" });
test.beforeAll(async () => { const { signIn, email } = await import("./planHelpers"); ownerToken = await signIn("fleetOwner", email("fleetOwner")); });

test("[52-54] a pause holds the driver's work, stops photo reading, and lets staff carry on", async () => {
  await checking();
  expect((await change(staff)("feature_pause", { feature: "fuel", why: "check" })).status).toBe(200); await settle();
  const key = randomUUID(), body = fill();
  expect((await sendFill(body, key)).j.acceptedForReview).toBe(true);
  expect(kept(key)).toBe("fuel_fill|PAUSED|needs_review|true");
  const read = await driver("POST", "/fleet-core/ai/process-fuel-receipt", { imageBase64: "data:image/jpeg;base64,AA==" });
  expect([read.status, read.j.code]).toEqual([409, "PAUSED"]);
  const typed = fill();
  expect((await owner("POST", "/fleet-fuel/fuel-entries", typed)).status).toBeLessThan(300);
  const waiting = await owner("GET", `/fleet-core/driver-work-review/waiting?week=${monday}`);
  expect(waiting.j.items.length).toBe(1);
  const preview = await owner("GET", `/fleet-core/settlements/week-close/preview?weekKey=${monday}`);
  expect.soft(JSON.stringify(preview.j.weekBlockers ?? preview.j)).toContain("DRIVER_WORK_WAITING");
  expect((await owner("POST", `/fleet-core/driver-work-review/${waiting.j.items[0].id}/next-week`, { week: monday })).j.ok).toBe(true);
  expect((await owner("GET", `/fleet-core/driver-work-review/waiting?week=${monday}`)).j.items.length).toBe(0);
  const nextMonday = new Date(Date.parse(monday) + 7 * 864e5).toISOString().slice(0, 10), lastMonday = new Date(Date.parse(monday) - 7 * 864e5).toISOString().slice(0, 10);
  const there = await owner("GET", `/fleet-core/driver-work-review/waiting?week=${nextMonday}`);
  expect(there.j.items.map((i: { id: string }) => i.id)).toEqual([waiting.j.items[0].id]);
  const listed = (await owner("GET", "/fleet-core/driver-work-review")).j.items.find((i: { id: string }) => i.id === waiting.j.items[0].id);
  expect(listed.laterWeek).toBe(nextMonday);
  // As if it happened last week and was moved into this one: it goes into this week's pay, its real day kept.
  const realDay = new Date(Date.parse(monday) - 2 * 864e5).toISOString().slice(0, 10);
  sql(`update fleet.driver_work_review set captured_at='${realDay}T15:15:00Z', later_week='${monday}', payload_json=jsonb_set(payload_json,'{body,date}','"${realDay}"') where client_item_id=${q(key)}`);
  expect((await owner("GET", `/fleet-core/driver-work-review/waiting?week=${lastMonday}`)).j.items.length).toBe(0);
  // One that can't go in is ahead of it in the line, and doesn't stop it.
  const stuck = randomUUID();
  sql(`insert into fleet.driver_work_review (organization_id, user_id, destination, driver_id, captured_at, work_type, feature_key, reason_code, payload_json, client_item_id, status)
    select organization_id, user_id, destination, driver_id, captured_at - interval '1 day', work_type, feature_key, 'PAUSED', '{"server":"nowhere","path":"/nothing","body":null}', ${q(stuck)}, 'needs_review' from fleet.driver_work_review where client_item_id=${q(key)}`);
  expect(fills(body.id)).toBe(0);
  expect((await change(staff)("feature_resume", { feature: "fuel", why: "check" })).status).toBe(200); await settle();
  const run = await fetch(`${TESTCOPY_API}/functions/v1/fleet-core/driver-work-review/run`, { method: "POST", headers: { "X-Fleet-Cron-Secret": runtime("FLEET_CRON_SECRET") } });
  expect(await run.json()).toEqual({ added: 1, left: 1 });
  expect(fills(body.id)).toBe(1);
  expect(sql(`select coalesce((select date::text from fleet.transactions where id=${q(body.id)}), (select date::text from fleet.fuel_entries where id=${q(body.id)}))`).slice(0, 10)).toBe(monday);
  sql(`delete from fleet.driver_work_review where client_item_id=${q(stuck)}`);
  expect((await fetch(`${TESTCOPY_API}/functions/v1/fleet-core/driver-work-review/run`, { method: "POST" })).status).toBe(401);
});

test("[46] split fills, tolls, papers, requests and inspections are kept too", async () => {
  await checking();
  off(HARBOUR, "driver_pay", "tolls", "split_fill", "service_papers", "inspections", "driver_car_kit"); await settle();
  const id = () => `plan-check-${randomUUID()}`, photo = receiptLink();
  const work: [string, string, unknown][] = [
    ["split_fill", "/fleet-fuel/fuel/split-fill", { fillGroupId: randomUUID(), cashTransaction: { id: id(), date: day, time: "09:00", amount: -1000, category: "Fuel", receiptUrl: photo, metadata: { splitPumpTotal: 5000 } }, cardFuelEntry: { id: id(), amount: 4000 } }],
    ["toll_receipt", "/fleet-toll/toll/v2/driver-cash", { amount_minor: 42000, occurred_at: new Date().toISOString(), receipt_url: photo }],
    ["service_paper", "/fleet-ops/service-papers", { captureId: randomUUID(), vehicleId: "tc_car_01", capturedAt: new Date().toISOString(), note: "Oil change", pages: [{ pageNo: 1, kind: "page", fileUrl: photo, mime: "image/jpeg", bytes: 9 }] }],
    ["maintenance_request", "/fleet-ops/maintenance-requests", { vehicleId: "tc_car_01", notes: "Brakes squeal", photoUrls: [photo] }],
    ["inspection", "/fleet-ops/maintenance-inspection-findings", { vehicleId: "tc_car_01", findings: [], photoUrls: [photo] }],
    ["car_kit", "/fleet-core/inventory/driver/kit-check", { allPresent: false, missingItemIds: [], photoUrls: [photo] }],
  ];
  for (const [type, path, body] of work) {
    const r = await driver("POST", path, body);
    expect.soft([type, r.status, r.j.acceptedForReview]).toEqual([type, 200, true]);
    expect.soft(sql(`select work_type||'|'||(payload_json::text like '%http%') from fleet.driver_work_review where id=${q(String(r.j.reviewId ?? randomUUID()))}`)).toBe(`${type}|true`);
  }
  backOn(HARBOUR, "driver_pay", "tolls", "split_fill", "service_papers", "inspections", "driver_car_kit"); await settle();
});

test("[29, 50] a company sees only its own plan; a manager asks the owner, the owner asks Roam", async () => {
  await checking();
  const mine = await owner("GET", "/fleet-core/your-plan");
  expect([mine.status, mine.j.isOwner]).toEqual([200, true]);
  expect(JSON.stringify(mine.j)).not.toMatch(/Palm Coast|"(cost|madeBy|made_by|by)"/i);
  const theirs = await manager("GET", "/fleet-core/your-plan");
  expect(theirs.j.isOwner).toBe(false);
  expect(JSON.stringify(theirs.j)).not.toMatch(/priceMinor/);
  expect((await driver("GET", "/fleet-core/your-plan")).status).toBe(403);
  const state = await driver("GET", "/fleet-core/your-plan/state");
  expect([state.status, state.j.mode, state.j.features.fuel.state]).toEqual([200, "on", "on"]);
  off(HARBOUR, "rental");
  const ask = (c: Call, action: string, data: unknown) => c("POST", "/fleet-core/your-plan/ask", { key: randomUUID(), action, data, organizationId: PALM });
  expect((await ask(manager, "ask", { kind: "feature", feature: "rental" })).status).toBe(403);
  expect((await ask(manager, "team_ask", { kind: "feature", feature: "rental" })).status).toBe(200);
  const team = (await owner("GET", "/fleet-core/your-plan")).j.team;
  expect(team.length).toBe(1);
  expect((await ask(owner, "team_forward", { requestId: team[0].id })).status).toBe(200);
  expect((await ask(owner, "ask", { kind: "feature", feature: "rental" })).j.already).toBe(true);
  const asked = (await staff("GET", "/fleet-core/fleet-admin/packages/requests")).j.requests;
  expect(asked.map((r: { organizationId: string }) => r.organizationId)).toEqual([HARBOUR]);
  expect((await change(staff)("request_no", { requestId: asked[0].id, why: "Not yet" })).status).toBe(200);
  expect((await owner("GET", "/fleet-core/your-plan")).j.requests[0]).toMatchObject({ state: "declined", answer: "Not yet" });
});

test("[36] the toll calls that go straight to the database are closed too", async () => {
  await checking();
  off(HARBOUR, "driver_pay", "tolls"); await settle();
  const rpc = async (fn: string, body: unknown) => (await fetch(`${TESTCOPY_API}/rest/v1/rpc/${fn}`, { method: "POST", headers: ownerHeaders(), body: JSON.stringify(body) })).json();
  expect((await rpc("toll_v2_command", { p_intent: "seal_week", p_body: {} })).message).toMatch(/VIEW_ONLY|NOT_IN_PLAN/);
  const table = await fetch(`${TESTCOPY_API}/rest/v1/fleet_toll_ledger?select=id&limit=1`, { headers: ownerHeaders() });
  expect(table.status).toBeGreaterThanOrEqual(400);
  backOn(HARBOUR, "driver_pay", "tolls");
});

test("[8, 9] a company's services and its packages change together, through every door", async () => {
  keepPackages();
  try {
    sql("update fleet.packages set state='live' where service_line is not null");
    putOn(HARBOUR, "standard", "rideshare");
    const lines = (c: Call, serviceLines: string[], org = HARBOUR) => c("PATCH", `/fleet-core/fleet-admin/organizations/${org}/service-lines`, { serviceLines });
    const now = () => sql(`select o.service_lines::text||fleet.plan_lines_in(c.id)::text from public.organizations o join fleet.company_plans c on c.organization_id=o.id and c.state='current' where o.id=${q(HARBOUR)}`);
    sql("update fleet.plan_settings set mode='watch'"); await settle(); // only watching: the plan guard lets it by, and the bill rule still says no
    const own = await owner("POST", "/fleet-ops/rentals/turn-on", { gctRegistered: false });
    expect([own.status, own.j.error ?? own.j.message]).toEqual([403, "Ask Roam to add Rental to your plan."]);
    expect(now()).toBe("{rideshare}{rideshare}");
    const added = await lines(staff, ["rideshare", "rental"]);
    expect([added.status, added.j.serviceLines]).toEqual([200, ["rideshare", "rental"]]);
    expect(now()).toBe("{rideshare,rental}{rideshare,rental}");
    const no = await lines(staff, ["rideshare", "rush_delivery"]);
    expect([no.status, no.j.error]).toEqual([422, "Delivery has no packages yet, so it can't be added to a company that pays for each service."]);
    expect((await lines(analyst, ["rideshare"])).status).toBe(403);
    expect(now()).toBe("{rideshare,rental}{rideshare,rental}");
    const sums = await staff("GET", `/fleet-core/fleet-admin/packages/sums?priceMinor=120000&minChargeMinor=360000&bands=${encodeURIComponent('[{"from":11,"percent":10},{"from":26,"percent":20}]')}`);
    expect(sums.j.sums.map((s: { minor: number }) => s.minor)).toEqual([360000, 600000, 1200000, 3300000, 5220000]);
    expect((await change(staff)("package_start", {})).status).toBe(400);
    expect((await owner("POST", "/fleet-core/fleet/module-checkout", { serviceLines: ["rush_delivery"] })).status).toBe(404);
  } finally { putPackagesBack(true); }
});

/** docs/plans/fleet-packages-by-line.md, tests 4 and 45. */
test("[4] another company's custom package: never listed, never asked for, never picked", async () => {
  const made = await change(staff)("custom_save", { forOrg: PALM, name: "Check only Palm", charged: "flat", priceMinor: 8500000, features: ["base", "expenses"] });
  expect(made.status).toBe(200);
  const id = made.j.packageId as string;
  try {
    expect((await change(staff)("company_package", { packageId: id, stamp: stampOf(HARBOUR) }, HARBOUR)).status).toBe(409);
    expect((await change(staff)("package_live", { packageId: id, version: Number(sql(`select row_version from fleet.packages where id=${q(id)}`)) })).status).toBe(200);
    expect(JSON.stringify((await rental("GET", "/fleet-core/your-plan")).j.packages)).toContain("Check only Palm");
    expect(JSON.stringify((await owner("GET", "/fleet-core/your-plan")).j)).not.toContain("Check only Palm");
    expect((await owner("POST", "/fleet-core/your-plan/ask", { key: randomUUID(), action: "ask", data: { kind: "package", packageId: id } })).status).toBeGreaterThanOrEqual(400);
    expect((await change(staff)("company_package", { packageId: id, stamp: stampOf(HARBOUR) }, HARBOUR)).status).toBeGreaterThanOrEqual(400);
    expect(sql(`select count(*) from fleet.plan_requests where package_id=${q(id)}`)).toBe("0");
  } finally { resetPlans(); dropCustom(); }
});

test("[45] Contact sales: the owner only, once, and its number stays off the staff log", async () => {
  resetPlans();
  const data = { contactName: "Ann Lee", phone: "876 555 0142", vehicles: 60, note: "Two branches" };
  const call = (who: Call, d: Record<string, unknown> = data) => who("POST", "/fleet-core/your-plan/ask", { key: randomUUID(), action: "contact_sales", data: d });
  expect((await call(manager)).status).toBe(403);
  expect((await call(driver)).status).toBe(403);
  const bad = await call(owner, { ...data, phone: "ring me" });
  expect([bad.status, bad.j.field]).toEqual([422, "phone"]);
  expect((await call(owner)).j.already).toBe(false);
  expect((await call(owner)).j.already).toBe(true);
  const list = (await staff("GET", "/fleet-core/fleet-admin/packages/requests?state=asked")).j.requests;
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({ what: "Contact sales", contactName: "Ann Lee", phone: "876 555 0142", vehicles: 60, lines: ["rideshare"], talkedAt: null });
  for (const [action, d] of [["request_talked", { requestId: list[0].id }], ["custom_save", { forOrg: HARBOUR, name: "No", features: ["base"] }]] as const) {
    expect((await change(analyst)(action, d)).status).toBe(403);
    expect((await change(owner)(action, d)).status).toBe(403);
  }
  expect((await change(staff)("request_talked", { requestId: list[0].id })).status).toBe(200);
  expect((await change(staff)("contact_sales", data, HARBOUR)).status).toBe(400); // only its own owner asks
  const mine = (await owner("GET", "/fleet-core/your-plan")).j;
  expect(mine.requests[0]).toMatchObject({ kind: "custom", state: "asked" });
  expect(mine.requests[0]).not.toHaveProperty("talkedAt");
  expect(JSON.stringify((await manager("GET", "/fleet-core/your-plan")).j)).not.toContain("555 0142");
  expect(sql("select count(*) from fleet.plan_commands where data::text like '%555 0142%'")).toBe("0");
  resetPlans();
});
