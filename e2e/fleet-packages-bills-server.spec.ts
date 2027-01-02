import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { runtime } from "./driverPayCheckHelpers";
import { as, asStaff, BANK, bill, caller, change, email, HARBOUR, keepPackages, PALM, putOn, putPackagesBack, q, resetPlans, sell, setBank, settle, signIn, sql, stampOf, trialDay } from "./planHelpers";
import { TESTCOPY_API } from "./testcopySlot";

/** Bills, payments and Open for sale through the real servers (docs/plans/fleet-packages-by-line.md, tests 28 to 43, 46 to 48, 53, 54; the sums are in supabase/tests). TEST COPY only. */
type Call = ReturnType<typeof caller>;
let owner: Call, manager: Call, driver: Call, staff: Call, analyst: Call, ownerToken = "", managerToken = "";
const PLAN = "/fleet-core/your-plan", ADMIN = "/fleet-core/fleet-admin/packages";
const day = (n = 0) => new Date(Date.now() - 5 * 36e5 + n * 864e5).toISOString().slice(0, 10);
const file = (path: string, token: string) => fetch(`${TESTCOPY_API}/functions/v1/fleet-ops/${path}`, { headers: { apikey: runtime("SUPABASE_ANON_KEY"), ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
const paying = async () => { putOn(HARBOUR, "starter", "rideshare"); setBank(); await settle(); };
const pay = (amountMinor: number, more: Record<string, unknown> = {}, key = randomUUID()) => change(staff)("payment_add", { amountMinor, receivedOn: day(), how: "transfer", reference: `T-${randomUUID().slice(0, 8)}`, ...more }, HARBOUR, key);

test.beforeAll(async () => {
  keepPackages(); putPackagesBack();
  [owner, manager, driver, staff, analyst, ownerToken, managerToken] = await Promise.all([as("fleetOwner"), as("fleetManager"), as("fleetDriver"), asStaff("dominionOwner"), asStaff("dominionAnalyst"), signIn("fleetOwner", email("fleetOwner")), signIn("fleetManager", email("fleetManager"))]);
});
test.beforeEach(() => { resetPlans(); sell(); });
test.afterAll(() => putPackagesBack(true));

test("the owner reads their own bills, nobody else does, and never another company's", async () => {
  await paying();
  const id = bill(HARBOUR, 3);
  putOn(PALM, "starter", "rental");
  const theirs = bill(PALM, 3);
  const list = (await owner("GET", `${PLAN}/bills`)).j;
  expect([list.count, list.bills.length, list.bills[0].id, list.bills[0].number, list.bills[0].state]).toEqual([1, 1, id, "RF-000001", "waiting"]);
  const one = await owner("GET", `${PLAN}/bills/${id}`);
  expect([one.status, one.j.bank.number]).toEqual([200, BANK.number]);
  expect(one.j.bill.rows.reduce((s: number, r: { minor: number }) => s + r.minor, 0)).toBe(one.j.bill.totalMinor); // what is written adds up
  for (const bad of [theirs, randomUUID(), "nothing"]) expect((await owner("GET", `${PLAN}/bills/${bad}`)).status).toBeGreaterThanOrEqual(400);
  for (const who of [manager, driver]) for (const p of ["bills", `bills/${id}`]) expect((await who("GET", `${PLAN}/${p}`)).status).toBe(403);
  expect((await owner("GET", `${ADMIN}/bills`)).status).toBe(403);
});

test("the printed bill: a real PDF for its owner and for Roam, and for nobody else", async () => {
  await paying();
  const id = bill(HARBOUR, 3);
  putOn(PALM, "starter", "rental");
  const theirs = bill(PALM, 3);
  const ok = await file(`your-plan/bill-file/${id}`, ownerToken);
  expect([ok.status, ok.headers.get("content-type")]).toEqual([200, "application/pdf"]);
  expect(Buffer.from(await ok.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
  expect((await file(`your-plan/bill-file/${theirs}`, ownerToken)).status).toBeGreaterThanOrEqual(400);
  expect((await file(`your-plan/bill-file/${id}`, managerToken)).status).toBe(403);
  expect((await file(`your-plan/bill-file/${id}`, "")).status).toBe(401);
  expect((await file(`fleet-admin/packages/bill-file/${id}`, ownerToken)).status).toBe(403);
});

test("late blocks changes at every door and a payment opens them at once; the installed app's address says nothing on money", async () => {
  await paying();
  const id = bill(HARBOUR, 29), total = Number(sql(`select total_minor from fleet.bills where id=${q(id)}`));
  await settle();
  expect((await owner("GET", `${PLAN}/state`)).j).toMatchObject({ lookOnly: "late", tells: true });
  expect((await manager("GET", `${PLAN}/state`)).j.tells).toBeUndefined();
  expect(JSON.stringify((await owner("GET", PLAN)).j)).not.toMatch(/Minor|J\$|RF-/);
  const write = () => owner("POST", "/fleet-core/vehicles", { id: "plan-check-none" });
  const shut = await write();
  expect([shut.status, shut.j.code]).toEqual([403, "LOOK_ONLY"]);
  expect((await owner("GET", `${PLAN}/bills/${id}`)).status).toBe(200);
  expect((await file(`your-plan/bill-file/${id}`, ownerToken)).status).toBe(200);
  const part = await pay(total - 100);
  expect([part.status, part.j.uses[0].needMinor]).toEqual([200, 100]);
  expect((await owner("GET", `${PLAN}/choices`)).j.standing.why).toBe("late"); // the last dollar counts
  expect((await pay(100)).status).toBe(200);
  await settle();
  expect((await owner("GET", `${PLAN}/state`)).j.lookOnly).toBeUndefined();
  expect((await write()).j.code).not.toBe("LOOK_ONLY");
  sql("delete from fleet.vehicles where id='PLAN-CHECK-NONE'"); // it went in: the fake data stays as it was
});

test("a payment is recorded once, its reference is used once, and looking saves nothing", async () => {
  await paying();
  bill(HARBOUR, 3);
  const count = () => sql(`select count(*) from fleet.payments where organization_id=${q(HARBOUR)}`);
  expect((await pay(5000, { preview: true })).status).toBe(200);
  expect(count()).toBe("0");
  const key = randomUUID(), body = { reference: "ABC 12" };
  const [a, b] = await Promise.all([pay(5000, body, key), pay(5000, body, key)]);
  expect([a.status, b.status, a.j.paymentId === b.j.paymentId, count()]).toEqual([200, 200, true, "1"]);
  const twice = await pay(7000, { reference: "abc-12" });
  expect([twice.status, count()]).toEqual([409, "1"]);
  expect(twice.j.error).toContain("already recorded");
  for (const [amount, more] of [[0, {}], [-5, {}], [1.5, {}], [100, { receivedOn: day(1) }], [100, { how: "card" }], [100, { reference: "  " }]] as const) expect((await pay(amount, more)).status).toBeGreaterThanOrEqual(400);
  expect(count()).toBe("1");
});

test("staff who can only look read every bill and change none; the owner can't reach Roam's buttons", async () => {
  await paying();
  const id = bill(HARBOUR, 3);
  const seen = await analyst("GET", `${ADMIN}/bills?billId=${id}`);
  expect([seen.status, seen.j.bill.number, seen.j.canChange]).toEqual([200, "RF-000001", false]);
  for (const who of [analyst, owner, manager]) for (const [action, data] of [["bill_cancel", { billId: id, why: "x" }], ["payment_add", { amountMinor: 100, receivedOn: day(), how: "cash", reference: "1" }], ["bills_make", {}], ["sale_details", { trialDays: 5 }], ["selling", { on: false }], ["company_more_time", { billId: id, until: day(40), why: "x" }]] as const) expect((await change(who)(action, data, HARBOUR)).status).toBe(403);
  expect((await owner("POST", `${PLAN}/change`, { key: randomUUID(), action: "payment_add", data: { stamp: stampOf(HARBOUR), amountMinor: 100 } })).status).toBe(400);
  expect(sql("select count(*) from fleet.payments")).toBe("0");
});

test("cancel, make again, and a cancelled payment is owed again with a week's grace", async () => {
  await paying();
  const id = bill(HARBOUR, 29), total = Number(sql(`select total_minor from fleet.bills where id=${q(id)}`));
  const paid = await pay(total);
  expect((await change(staff)("payment_cancel", { paymentId: paid.j.paymentId, why: "It bounced" }, HARBOUR)).j.owed[0]).toMatchObject({ number: "RF-000001", until: day(7) });
  expect((await owner("GET", `${PLAN}/choices`)).j.standing.why).toBeNull();
  expect((await change(staff)("bill_cancel", { billId: id, why: "Wrong price" }, PALM)).status).toBeGreaterThanOrEqual(400); // not that company's bill
  expect((await change(staff)("bill_cancel", { billId: id, why: "Wrong price" }, HARBOUR)).status).toBe(200);
  const again = await change(staff)("bill_again", { billId: id }, HARBOUR);
  expect([again.status, again.j.number, again.j.totalMinor]).toEqual([200, "RF-000002", total]);
  expect((await change(staff)("bill_again", { billId: id }, HARBOUR)).status).toBe(409);
});

test("open for sale: refused while things are missing, refused on a changed list, then it starts who was ticked", async () => {
  sql("update fleet.plan_settings set selling=false, sold_on=null");
  const sale = async () => (await staff("GET", `${ADMIN}/sale`)).j;
  let d = await sale();
  expect(d.missing).toEqual([{ what: "bank" }]);
  const all = () => d.companies.map((c: { id: string }) => ({ id: c.id, start: c.id === HARBOUR }));
  expect((await change(staff)("selling", { on: true, companies: all() })).status).toBe(409);
  expect((await change(staff)("sale_details", { bank: { ...BANK, number: "not a number" } })).j.field).toBe("number");
  expect((await change(staff)("sale_details", { bank: BANK, trialDays: 14 })).status).toBe(200);
  expect(sql("select count(*) from fleet.plan_commands where data::text like '%000 001%'")).toBe("0"); // the details aren't copied into the log
  d = await sale();
  expect([d.missing, d.trialDays]).toEqual([[], 14]);
  const short = await change(staff)("selling", { on: true, companies: all().slice(1) });
  expect([short.status, short.j.code]).toEqual([409, "changed"]);
  expect((await change(staff)("selling", { on: true, companies: all() })).j).toMatchObject({ selling: true, started: 1 });
  expect(sql(`select started_on || '|' || ends_on from fleet.company_trials where organization_id=${q(HARBOUR)}`)).toBe(`${day()}|${day(13)}`);
  expect(sql(`select level || '|' || keep_free from fleet.company_plans where organization_id=${q(PALM)} and state='current'`)).toBe("staff|true");
  expect((await change(staff)("selling", { on: false })).status).toBe(200);
  expect((await sale()).selling).toBe(false);
});

test("the nightly run makes a month's bill once, also when pressed by hand, and never in the free days", async () => {
  putOn(HARBOUR, "starter", "rideshare");
  sql(`update fleet.company_plans set bills_done=null where organization_id=${q(HARBOUR)}`);
  trialDay(PALM, 5, "rental");
  const made = await change(staff)("bills_make");
  expect([made.status, made.j.made, made.j.failed]).toEqual([200, 1, 0]);
  expect((await change(staff)("bills_make")).j.made).toBe(0);
  expect(sql("select string_agg(organization_id::text, ',') from fleet.bills")).toBe(HARBOUR);
  const list = (await staff("GET", `${ADMIN}/bills`)).j;
  expect([list.started, list.count, list.counts.waiting]).toEqual([true, 1, 1]);
});
