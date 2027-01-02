import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { fleetAddresses } from "../scripts/lib/fleetAddresses.mjs";
import { openWhileLooking } from "../supabase/functions/_fleet-server/plan_look_only";
import { receiptLink, runtime } from "./driverPayCheckHelpers";
import { ANDRE, as, asStaff, caller, change, email, HARBOUR, keepPackages, putPackagesBack, q, resetPlans, sell, settle, signIn, sql, stampOf, trialDay } from "./planHelpers";
import { TESTCOPY_API } from "./testcopySlot";

/** Free days, picking and look only, through the real servers (docs/plans/fleet-packages-by-line.md, tests 16 to 27, 49). TEST COPY only; everything is put back. */
type Call = ReturnType<typeof caller>;
let owner: Call, manager: Call, driver: Call, staff: Call, analyst: Call, ownerToken = "", driverToken = "";
const today = new Date(Date.now() - 5 * 36e5).toISOString().slice(0, 10);
const add = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const monday = add(today, -((new Date(today).getUTCDay() + 6) % 7));
const PLAN = "/fleet-core/your-plan", LOOK = [403, "LOOK_ONLY"];
const since = new Date().toISOString();
const headers = (token: string, key = randomUUID()) => ({ apikey: runtime("SUPABASE_ANON_KEY"), Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Idempotency-Key": key });
const act = (who: Call, action: string, data: Record<string, unknown> = {}, key = randomUUID()) => who("POST", `${PLAN}/change`, { key, action, data: { stamp: stampOf(HARBOUR), ...data } });
/** As the screen does it: look at the sum, then send it back. */
const pick = async (data: Record<string, unknown>, action = "choose") => {
  const look = await act(owner, action, { ...data, preview: true });
  expect(look.status, JSON.stringify(look.j)).toBe(200);
  const done = await act(owner, action, { ...data, sumMinor: look.j.sumMinor });
  expect(done.status, JSON.stringify(done.j)).toBe(200);
  return done.j;
};
/** As if look only began this Monday: a week that had already begun may still be finished, and this one hadn't. */
const fromMonday = () => sql(`update fleet.company_standings set from_on=${q(monday)} where organization_id=${q(HARBOUR)} and to_on is null`);
const fill = (date = today) => ({ id: `plan-check-${randomUUID()}`, date, time: "10:15", driverId: ANDRE, vehicleId: "tc_car_01", amount: 4200, liters: 21, odometer: 0, type: "Reimbursement", paymentSource: "RideShare_Cash", receiptUrl: receiptLink() });

test.beforeAll(async () => {
  keepPackages();
  putPackagesBack();
  [owner, manager, driver, staff, analyst, ownerToken, driverToken] = await Promise.all([as("fleetOwner"), as("fleetManager"), as("fleetDriver"), asStaff("dominionOwner"), asStaff("dominionAnalyst"), signIn("fleetOwner", email("fleetOwner")), signIn("fleetDriver", email("fleetDriver"))]);
});
test.beforeEach(() => { resetPlans(); sell(); });
test.afterAll(() => {
  sql(`delete from fleet.fuel_entries where id like 'plan-check-%'; delete from fleet.transactions where id like 'plan-check-%'; delete from fleet.trips where id like 'plan-check-%';`);
  putPackagesBack(true);
});

test("[20, 21] only the owner picks, and only the sum on the screen", async () => {
  trialDay(HARBOUR, 10, "rideshare"); await settle();
  const c = await owner("GET", `${PLAN}/choices`);
  expect([c.status, c.j.canChoose, c.j.lines, c.j.levels.length, c.j.trial.daysLeft]).toEqual([200, true, ["rideshare"], 3, 21]);
  for (const who of [manager, driver]) {
    expect((await who("GET", `${PLAN}/choices`)).status).toBe(403);
    for (const [action, data] of [["choose", { level: "starter", sumMinor: 1 }], ["line_add", { line: "rental", gctRegistered: false, sumMinor: 1 }], ["stop", {}]] as const) expect((await act(who, action, data)).status).toBe(403);
  }
  expect((await owner("POST", `${PLAN}/change`, { key: randomUUID(), action: "company_more_time", data: {} })).status).toBe(400);
  const wrong = await act(owner, "choose", { level: "starter", sumMinor: 1 });
  expect([wrong.status, wrong.j.code]).toEqual([409, "sum_changed"]);
  const own = await act(owner, "choose", { level: "starter", priceMinor: 1, sumMinor: 1 });
  expect(own.status).toBeGreaterThanOrEqual(400);
  const done = await pick({ level: "starter" });
  expect([done.picked, done.startsOn]).toEqual([true, add(today, 21)]);
  expect((await owner("GET", `${PLAN}/choices`)).j.trial.level).toBe("starter");
  const key = randomUUID(), stamp = stampOf(HARBOUR);
  expect((await act(owner, "stop", { stamp }, key)).j.unpicked).toBe(true);
  expect((await act(owner, "stop", { stamp }, key)).status).toBe(200); // the same press again is the same answer
});

test("[49] the address the installed app uses sends no price, and no other service's package", async () => {
  trialDay(HARBOUR, 10, "rideshare"); await pick({ level: "complete", paidBy: "year" });
  expect((await owner("GET", PLAN)).j.trial).toMatchObject({ daysLeft: 21, picked: true });
  for (const who of [owner, manager]) {
    const mine = JSON.stringify((await who("GET", PLAN)).j);
    expect(mine).not.toMatch(/Minor|J\$|"rental (starter|standard|complete)"/i);
  }
});

test("[22] look only: every change address says no, except the written list; lists and exports open", async () => {
  test.setTimeout(600_000);
  trialDay(HARBOUR, 45, "rideshare"); await settle();
  expect((await owner("GET", `${PLAN}/state`)).j.lookOnly).toBe("pick");
  expect((await driver("GET", `${PLAN}/state`)).j).not.toHaveProperty("lookOnly");
  const ID = "00000000-0000-4000-8000-00000000dead", wrong: string[] = [], jobs: (() => Promise<void>)[] = [];
  // A pull in progress carries its own ticket, and starting one is refused.
  const ticket = /^\/(toll\/ttag\/pull\/(rows|page|finish)|jaa-pull\/(rows|finish))$/;
  const tried = new Set<string>(), refused = new Set<string>();
  for (const a of fleetAddresses(process.cwd()) as { method: string; address: string }[]) {
    const method = a.method.toUpperCase() === "ALL" ? "POST" : a.method.toUpperCase(), path = a.address.replace(/:\w+(\{[^}]*\})?\??/g, ID).replace(/\*/g, "x"), name = `${method} ${a.address}`;
    if (method === "GET" || openWhileLooking(method, path) || ticket.test(path)) continue;
    for (const s of ["core", "fuel", "toll", "ops", "pay", "claims"]) jobs.push(async () => {
      for (let go = 0; go < 6; go++) {
        const r = await fetch(`${TESTCOPY_API}/functions/v1/fleet-${s}${path}`, { method, headers: headers(ownerToken), body: "{}" }), text = await r.text();
        if (r.status === 404) return;
        if (r.status === 401 || r.status >= 502) { await new Promise((w) => setTimeout(w, 800)); continue; } // the test copy's sign-in server is slow under this many calls
        tried.add(name);
        if (r.status === 403 && text.includes('"LOOK_ONLY"')) refused.add(name); else wrong.push(`${r.status} fleet-${s} ${name}: ${text.slice(0, 100)}`);
        return;
      }
      wrong.push(`no answer: fleet-${s} ${name}`);
    });
  }
  await Promise.all(Array.from({ length: 5 }, async () => { while (jobs.length) await jobs.pop()!(); }));
  expect(wrong).toEqual([]);
  expect(refused.size).toBeGreaterThan(300);
  expect((await owner("POST", "/fleet-core/made-up-address", {})).status).toBeGreaterThanOrEqual(400);
  for (const path of ["/fleet-core/vehicles", "/fleet-core/trips", "/fleet-fuel/fuel-entries?limit=5", "/fleet-pay/driver-financial-periods/company-owes"]) expect.soft([path, (await owner("GET", path)).status]).toEqual([path, 200]);
  expect((await owner("POST", "/fleet-core/trips/export", {})).j.code).not.toBe("LOOK_ONLY");
  const line = await act(owner, "line_add", { line: "rental", gctRegistered: false, sumMinor: 1 });
  expect([line.status, line.j.code]).toEqual([403, "look_only"]);
  const rpc = await (await fetch(`${TESTCOPY_API}/rest/v1/rpc/toll_v2_command`, { method: "POST", headers: headers(ownerToken), body: JSON.stringify({ p_intent: "seal_week", p_body: { week_start: monday } }) })).json();
  expect(rpc.message).toBe("LOOK_ONLY");
});

test("[23, 25] what a driver sends is kept, and picking opens everything and lets it in", async () => {
  trialDay(HARBOUR, 45, "rideshare"); fromMonday(); await settle();
  const key = randomUUID(), body = fill();
  const send = async () => { const r = await fetch(`${TESTCOPY_API}/functions/v1/fleet-fuel/fuel-entries`, { method: "POST", headers: headers(driverToken, key), body: JSON.stringify(body) }); return { status: r.status, j: await r.json() }; };
  const first = await send();
  expect([first.status, first.j.acceptedForReview]).toEqual([200, true]);
  expect((await send()).j.reviewId).toBe(first.j.reviewId);
  const trip = { id: `plan-check-${randomUUID()}`, date: today, driverId: ANDRE, vehicleId: "tc_car_01", platform: "Roam", amount: 900, status: "Completed" };
  const sentTrip = await driver("POST", "/fleet-core/trips", [trip]);
  expect([sentTrip.status, sentTrip.j.acceptedForReview], JSON.stringify(sentTrip.j)).toEqual([200, true]);
  expect(sql(`select work_type||'|'||feature_key||'|'||status from fleet.driver_work_review where id=${q(sentTrip.j.reviewId)}`)).toBe("manual_trip|base|needs_review");
  const handover = await driver("POST", "/fleet-core/check-ins", { vehicleId: "tc_car_01", odometer: 1000, weekStart: monday });
  expect([handover.status, handover.j.acceptedForReview], JSON.stringify(handover.j)).toEqual([200, true]);
  const review = (id: string) => fetch(`${TESTCOPY_API}/functions/v1/fleet-core/driver-work-review/${id}/actions`, { method: "POST", headers: headers(ownerToken), body: JSON.stringify({ action: "add_anyway" }) });
  expect((await review(first.j.reviewId)).status).toBe(403);
  expect((await owner("POST", "/fleet-core/vehicles", {})).j.code).toBe("LOOK_ONLY");
  const shown = (await owner("GET", "/fleet-core/driver-work-review")).j.items.find((i: { id: string }) => i.id === sentTrip.j.reviewId);
  expect(shown.summary.amount).toBe(900);
  const done = await pick({ level: "standard" });
  expect([done.picked, done.startsOn]).toEqual([false, today]);
  await settle();
  const waiting = (await owner("GET", `/fleet-core/driver-work-review/waiting?week=${monday}`)).j.items.map((i: { id: string }) => i.id);
  expect(waiting.sort()).toEqual([first.j.reviewId, sentTrip.j.reviewId].sort());
  expect((await owner("POST", "/fleet-core/vehicles", {})).j.code).not.toBe("LOOK_ONLY");
  for (const id of [first.j.reviewId, sentTrip.j.reviewId]) { const r = await review(id); expect(r.status, await r.text()).toBe(200); }
  expect(sql(`select date::date||'|'||amount from fleet.trips where id=${q(trip.id)}`)).toMatch(new RegExp(`^${today}\\|900`));
});

test("[24] a week that began before can be finished; a later one can't", async () => {
  trialDay(HARBOUR, 45, "rideshare");
  fromMonday(); await settle();
  const old = add(monday, -5), last = add(monday, -7);
  const then = await owner("POST", "/fleet-fuel/fuel-entries", fill(old));
  expect(then.status, JSON.stringify(then.j)).toBeLessThan(300);
  const now = await owner("POST", "/fleet-fuel/fuel-entries", fill());
  expect([now.status, now.j.code]).toEqual(LOOK);
  const pay = (weekAnchor: string) => owner("POST", "/fleet-pay/settlements/pay", { weekAnchor });
  expect((await pay(last)).j.code).not.toBe("LOOK_ONLY");
  expect((await pay(monday)).j.code).toBe("LOOK_ONLY");
  expect((await owner("POST", `/fleet-pay/settlements/${randomUUID()}/approve`, {})).j.code).toBe("LOOK_ONLY"); // only a payment's number, and not one of theirs
  expect((await owner("POST", "/fleet-pay/settlements/approval-settings", { week: last })).j.code).toBe("LOOK_ONLY");
});

test("[18, 25] day 44 locks nothing; more time and going back to watching end look only", async () => {
  trialDay(HARBOUR, 44, "rideshare"); await settle();
  const open = async () => (await owner("POST", "/fleet-core/vehicles", {})).j.code !== "LOOK_ONLY";
  expect(await open()).toBe(true);
  trialDay(HARBOUR, 45, "rideshare"); await settle();
  expect(await open()).toBe(false);
  const more = { until: add(today, 5), why: "Paying on Friday", stamp: stampOf(HARBOUR) };
  for (const who of [analyst, owner, manager]) expect((await change(who)("company_more_time", more, HARBOUR)).status).toBe(403);
  expect((await change(staff)("company_more_time", more, HARBOUR)).status).toBe(200); await settle();
  expect(await open()).toBe(true);
  expect(sql(`select count(*) from platform.admin_audit_log where action='plan_company_more_time' and at > ${q(since)}`)).toBe("1");
  trialDay(HARBOUR, 45, "rideshare"); await settle();
  expect(await open()).toBe(false);
  expect((await change(staff)("mode", { mode: "watch" })).status).toBe(200); await settle();
  expect(await open()).toBe(true);
});

test("[16, 17, 44] sign-up: 30 days on Standard only while packages are for sale", async () => {
  const status = async () => (await (await fetch(`${TESTCOPY_API}/functions/v1/fleet-core/platform-status?segment=fleet`, { headers: { apikey: runtime("SUPABASE_ANON_KEY") } })).json()).trialDays;
  const made: string[] = [];
  const join = async (kind: string) => {
    const mail = `plan-check-${randomUUID().slice(0, 8)}@local.test`;
    const r = await fetch(`${TESTCOPY_API}/functions/v1/fleet-core/signup`, { method: "POST", headers: { ...headers(runtime("SUPABASE_ANON_KEY")), "X-Roam-Product-Line": "fleet", "X-Forwarded-For": `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` }, body: JSON.stringify({ email: mail, password: `Aa1!${randomUUID()}`, name: "Plan Check", serviceLines: [kind] }) });
    expect(r.status, await r.clone().text()).toBe(200);
    const id = sql(`select id from auth.users where email=${q(mail)}`); made.push(id);
    return sql(`select c.level||'|'||fleet.plan_lines_in(c.id)::text||'|'||coalesce((select (t.ends_on - t.started_on + 1)::text from fleet.company_trials t where t.organization_id=o.id), 'none') from public.organizations o join fleet.company_plans c on c.organization_id=o.id and c.state='current' where o.owner_id=${q(id)}`);
  };
  try {
    expect(await status()).toBe(30);
    expect(await join("rideshare")).toBe("standard|{rideshare}|30");
    expect(await join("rental")).toBe("standard|{rental}|30");
    sql("update fleet.plan_settings set selling=false");
    expect(await status()).toBeUndefined();
    expect(await join("rideshare")).toMatch(/^staff\|.*\|none$/);
  } finally {
    for (const id of made) {
      sql(`delete from platform.user_roles where user_id=${q(id)}; delete from public.kv_store_37f42386 where key in ('driver:${id}','preferences:${id}')`);
      await fetch(`${TESTCOPY_API}/auth/v1/admin/users/${id}`, { method: "DELETE", headers: { apikey: runtime("SUPABASE_SERVICE_ROLE_KEY"), Authorization: `Bearer ${runtime("SUPABASE_SERVICE_ROLE_KEY")}` } });
    }
  }
});
