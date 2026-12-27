import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { fakeJaa } from "./fakeJaaSite.mjs";
import { A, B, balance, everyday, FILLS, FLEET_LEFT, JAA_LEFT, limits, openBooks, payments, PAYS, transactions } from "./gasCardFake";
import { apiJson, envKey, FUNCTIONS, logins, num, ORG, refreshAdminState, resetJaa, snapshotSeedEntries, sql } from "./jaaPullHelpers";
import { TESTCOPY_SLOT } from "./testcopySlot";

/** Updates from JAA, server side (docs/plans/fleet-gas-card-daily.md §4, §5). LOCAL TEST COPY and a pretend JAA only. */
const LOGIN = { username: "tc-gas", password: "tc-made-up-gas" };
let site: Awaited<ReturnType<typeof fakeJaa>>;

test.beforeAll(async () => { await refreshAdminState(); resetJaa(); snapshotSeedEntries(); site = await fakeJaa(5187); });
test.afterAll(async () => { resetJaa(); await site?.close(); });
test.beforeEach(() => {
  resetJaa();
  Object.assign(site.jaa, { mode: "ok", tries: 0, hits: [], breaks: {}, asked: {}, login: { user: LOGIN.username, pass: LOGIN.password } });
  everyday(site.jaa);
  openBooks(ORG);
});

const signIn = () => apiJson("/jaa-auto/login", { method: "PUT", body: LOGIN });
/** The fleet owner's own sign-in: not Roam staff. */
const fleetToken = async () => {
  const r = await fetch(FUNCTIONS.replace("/functions/v1", "/auth/v1/token?grant_type=password"), { method: "POST", headers: { apikey: envKey(), "Content-Type": "application/json" },
    body: JSON.stringify((logins.accounts as Record<string, unknown>).fleetOwner) });
  return String((await r.json()).access_token || "");
};
const view = async () => (await apiJson("/jaa-auto")).json;
/** Update now, then wait for it to end. Earlier runs are pushed back so the 30-minute wait doesn't stop the check. */
async function update() {
  sql("update fleet.jaa_auto_run set started_at = started_at - interval '1 hour', finished_at = finished_at - interval '1 hour'");
  const r = await apiJson("/jaa-auto/run", { method: "POST" });
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  await expect.poll(async () => (await view()).running, { timeout: 50_000 }).toBe(false);
  return (await view()).runs[0];
}
const account = () => JSON.parse(sql(`select public.fleet_gas_card_account('${ORG}')`));
const left = () => Number(account().balance);
const ok = (run: { outcome: string; reason?: string }) => expect(`${run.outcome} ${run.reason ?? ""}`.trim()).toBe("done");

test("1. One update: signs in once, asks from the 1st of last month, and everything adds up with JAA", async () => {
  expect(account().updatedAt).toBeNull();
  await signIn();
  const run = await update();
  ok(run);
  expect(site.jaa.tries).toBe(1);
  expect(site.jaa.asked["Company Transactions"][0]).toBe("11/01/2026");
  expect(run.result).toMatchObject({ saved: 4, declined: 1, held: 1, notInRoam: 0, already: 0, fees: { count: 4, amount: 1619.2 }, matched: true });
  const a = account();
  expect(Number(a.balance)).toBe(FLEET_LEFT);
  expect(a.updatedAt).not.toBeNull();
  const v = await view();
  expect(v.loginState).toBe("ok");
  expect(v.check).toMatchObject({ jaaBalance: JAA_LEFT, difference: 0, jaaFees: 1619.2, roamFees: 2000, kept: 380.8, waiting: 0 });
  expect(JSON.stringify(v)).not.toContain(LOGIN.password);
  // The drivers' own log of 22 Dec is linked without anyone's page open, and its line isn't counted twice.
  expect(num("select count(*) from fleet.fuel_entries where payload_json->'metadata'->>'jaaReceiptNumber' = 'ZZ9000000003' and payload_json->'metadata' ? 'jaaMatchedDriverEntryId'")).toBe(1);
  // JAA's driver name is never used.
  expect(sql("select payload_json->>'driverId' from fleet.fuel_entries where payload_json->'metadata'->>'jaaReceiptNumber' = 'ZZ9000000001'")).not.toContain("SOMEBODY");
});

test("2. The same report again changes nothing; a late line for last month is counted", async () => {
  await signIn();
  ok(await update());
  const again = await update();
  ok(again);
  expect(again.result).toMatchObject({ saved: 0, already: 9 });
  expect(left()).toBe(FLEET_LEFT);
  expect(num("select count(*) from public.kv_store_37f42386 where key like 'jaa_csv_import:%' and value->>'fileName' like 'Update from JAA%'")).toBe(1);
  site.jaa.reports["Company Transactions"] = transactions([...FILLS, { card: B, at: "2026-11-29 23:59:59", receipt: "ZZ9000000009", amount: 1000 }]);
  site.jaa.reports["Company Balance"] = balance(JAA_LEFT - 1000);
  ok(await update());
  expect(left()).toBe(FLEET_LEFT - 1000);
  expect((await view()).check.difference).toBe(0);
});

test("2b. Every card fill's cost reaches the books by itself; one that was missed is caught up, never twice", async () => {
  const fills = "fleet.fuel_entries f where f.type = 'Card_Transaction' and f.payload_json->'metadata'->>'jaaRowKind' = 'approved_fuel' and f.payload_json->'metadata'->>'jaaReceiptNumber' like 'ZZ900000000%'";
  const booked = () => sql(`select count(*) || ' of ' || (select count(*) from ${fills}) || ', ' || coalesce(sum(e.amount_minor), 0) from ledger.entries e where e.entry_type = 'fuel_expense' and e.organization_id = '${ORG}' and e.reference_id in (select f.id from ${fills})`);
  await signIn();
  ok(await update());
  expect(booked()).toBe("3 of 3, 1816620");
  sql(`delete from ledger.entries e where e.entry_type = 'fuel_expense' and e.organization_id = '${ORG}' and e.reference_id in (select f.id from ${fills} and f.amount = 8166.2)`);
  expect(booked()).toBe("2 of 3, 1000000");
  ok(await update());
  await expect.poll(booked, { timeout: 15_000 }).toBe("3 of 3, 1816620");
});

test("3. What is left on a card: its own limit, the account when that is lower, nothing claimed when not set", async () => {
  await signIn();
  ok(await update());
  const card = (code: string) => account().cards.find((c: { cardCode: string }) => c.cardCode === code).left;
  expect(card(A)).toMatchObject({ amount: 5000, limit: 10000, every: "WEEKLY", heldBy: "card" });
  expect(card(B)).toMatchObject({ amount: FLEET_LEFT, limit: null, heldBy: "account" });
  site.jaa.reports["Company Balance"] = balance(1200.5);
  site.jaa.reports["Vehicle Balance"] = limits([{ card: A, limit: 10000, left: 5000 }, { card: B, limit: 0, left: 0, status: "Suspended" }]);
  ok(await update());
  expect(card(A)).toMatchObject({ amount: 1200.5, heldBy: "account" });
  expect(card(B)).toMatchObject({ amount: 0, heldBy: "off" });
  expect((await view()).check.difference).toBe(29826.45);
});

test("4. A wrong password is tried once; the schedule stops until a new login is saved", async () => {
  await apiJson("/jaa-auto/login", { method: "PUT", body: { ...LOGIN, password: "wrong" } });
  await apiJson("/jaa-auto/settings", { method: "PUT", body: { scheduleOn: true, times: ["06:00", "14:00", "14:00"], tellFailed: true } });
  expect(sql("select string_agg(schedule, ',' order by jobname) from cron.job where jobname like 'jaa-gas-update-%'")).toBe("0 11 * * 0,1,2,3,4,5,6,0 19 * * 0,1,2,3,4,5,6");
  expect(await update()).toMatchObject({ outcome: "failed", reason: "refused" });
  expect(site.jaa.tries).toBe(1);
  expect(num("select count(*) from cron.job where jobname like 'jaa-gas-update-%'")).toBe(0);
  const no = await apiJson("/jaa-auto/run", { method: "POST" });
  expect(no.status).toBe(422);
  expect(site.jaa.tries).toBe(1);
  await signIn();
  expect(num("select count(*) from cron.job where jobname like 'jaa-gas-update-%'")).toBe(2);
  ok(await update());
});

for (const [report, how, reason] of [
  ["Company Transactions", "down", "site_down"], ["Company Payments", "changed", "changed"], ["Vehicle Balance", "error page", "changed"], ["Company Balance", "signed out", "site_down"],
] as const) {
  test(`5. ${report} is "${how}": nothing is saved and the last good numbers stay`, async () => {
    await signIn();
    ok(await update());
    const before = account();
    site.jaa.breaks = { [report]: how };
    site.jaa.reports["Company Transactions"] = transactions([...FILLS, { card: B, at: "2026-12-23 10:00:00", receipt: "ZZ9000000010", amount: 700 }]);
    expect(await update()).toMatchObject({ outcome: "failed", reason });
    expect(left()).toBe(FLEET_LEFT);
    expect(num("select count(*) from fleet.fuel_entries where payload_json->'metadata'->>'jaaReceiptNumber' = 'ZZ9000000010'")).toBe(0);
    expect(account().cards).toEqual(before.cards);
    expect((await view()).loginState).toBe("ok");
  });
}

test("6. The login page is down or different: said so, and the login isn't blamed", async () => {
  await signIn();
  for (const [mode, reason] of [["login down", "site_down"], ["login changed", "changed"]]) {
    site.jaa.mode = mode;
    expect(await update()).toMatchObject({ outcome: "failed", reason });
  }
  expect((await view()).loginState).toBe("unchecked");
  expect(site.jaa.tries).toBe(0);
});

test("7. An update that breaks off after saving fills isn't shown, and the next good one settles it", async () => {
  await signIn();
  ok(await update());
  site.jaa.reports["Company Transactions"] = transactions([...FILLS, { card: B, at: "2026-12-23 10:00:00", receipt: "ZZ9000000011", amount: 700 }]);
  // The import dies on its last step: a claim of another import that is still open.
  sql("insert into fleet.jaa_txn_keys (company_code, txn_key, kind, import_id) values ('00002920', 'ZZ9OPEN', 'fuel', 'other-run')");
  expect(await update()).toMatchObject({ outcome: "failed", reason: "busy" });
  sql("delete from fleet.jaa_txn_keys where txn_key = 'ZZ9OPEN'");
  expect(num("select count(*) from fleet.fuel_entries where payload_json->'metadata'->>'jaaReceiptNumber' = 'ZZ9000000011'")).toBe(1);
  expect(left()).toBe(FLEET_LEFT);
  ok(await update());
  expect(left()).toBe(Math.round((FLEET_LEFT - 700) * 100) / 100);
});

test("8. A line whose import died is picked up: at once it stops the update, later it is saved", async () => {
  await signIn();
  const claim = (age: string) => sql(`insert into fleet.jaa_txn_keys (company_code, txn_key, kind, import_id, organization_id, created_at) values ('00002920', 'ZZ9000000001', 'fuel', 'dead-run', '${ORG}', now() - interval '${age}') on conflict (company_code, txn_key) do update set created_at = excluded.created_at, saved_at = null, import_id = 'dead-run'`);
  claim("1 minute");
  expect(await update()).toMatchObject({ outcome: "failed", reason: "busy" });
  claim("11 minutes");
  ok(await update());
  expect(left()).toBe(FLEET_LEFT);
  expect(num("select count(*) from fleet.fuel_entries where payload_json->'metadata'->>'jaaReceiptNumber' = 'ZZ9000000001' and payload_json->'metadata' ? 'jaaRowKind'")).toBe(1);
});

test("9. Another company's report is refused whole", async () => {
  await signIn();
  site.jaa.reports["Company Balance"] = balance(500, "00009999");
  expect(await update()).toMatchObject({ outcome: "failed", reason: "wrong_account" });
  everyday(site.jaa);
  site.jaa.reports["Company Transactions"] = transactions([...FILLS, { ...FILLS[4], card: "00009999RN1", receipt: "ZZ9000000012" }]);
  expect(await update()).toMatchObject({ outcome: "failed", reason: "wrong_account" });
  expect(num("select count(*) from fleet.fuel_entries where payload_json->'metadata'->>'jaaReceiptNumber' like 'ZZ9%'")).toBe(0);
});

test("10. Payments: one JAA takes back comes off, one not on the account yet waits", async () => {
  await signIn();
  ok(await update());
  site.jaa.reports["Company Payments"] = payments([PAYS[0], { ...PAYS[1], status: "CANCELLED" }, { receipt: "90003-1", on: "2026-12-23", amount: 100, status: "PENDING" }]);
  const run = await update();
  ok(run);
  expect(run.result.paymentsNotReady).toBe(1);
  expect(left()).toBe(Math.round((FLEET_LEFT - 30000) * 100) / 100);
  // JAA corrects an amount: the fleet has the new one.
  site.jaa.reports["Company Payments"] = payments([{ ...PAYS[0], amount: 25000 }, PAYS[1]]);
  ok(await update());
  expect(left()).toBe(FLEET_LEFT + 5000);
  // A cancelled payment comes back when JAA says so.
  site.jaa.reports["Company Payments"] = payments(PAYS);
  ok(await update());
  expect(left()).toBe(FLEET_LEFT);
});

test("11. A held line: staff say it is fuel, or leave it out; money back can't become fuel", async () => {
  await signIn();
  site.jaa.reports["Company Transactions"] = transactions([...FILLS, { card: A, at: "2026-12-18 07:00:00", receipt: "ZZ9000000013", amount: -300 }]);
  ok(await update());
  const waiting = async () => (await apiJson("/jaa-unmatched?status=open")).json as Array<{ id: string; receiptNumber: string; amount: number; reason: string }>;
  const find = async (r: string) => (await waiting()).find((w) => w.receiptNumber === r)!;
  const odd = await find("ZZ9000000005"), back = await find("ZZ9000000013");
  expect([odd.reason, odd.amount, back.reason, back.amount]).toEqual(["response", 1000, "refund", -300]);
  expect((await apiJson(`/jaa-import/unmatched/${odd.id}/resolve`, { method: "POST", body: {} })).status).toBe(409);
  expect((await apiJson(`/jaa-import/unmatched/${odd.id}/resolve`, { method: "POST", body: { isFuel: true } })).json).toMatchObject({ saved: true });
  expect(left()).toBe(Math.round((FLEET_LEFT - 1000) * 100) / 100);
  expect((await apiJson(`/jaa-import/unmatched/${back.id}/resolve`, { method: "POST", body: { isFuel: true } })).status).toBe(409);
  expect((await apiJson(`/jaa-import/unmatched/${back.id}/leave-out`, { method: "POST", body: {} })).status).toBe(200);
  ok(await update());
  expect(await waiting()).toHaveLength(0);
  expect(left()).toBe(Math.round((FLEET_LEFT - 1000) * 100) / 100);
});

test("11b. A line from a day no fleet had the card can still be saved, once staff say yes to that", async () => {
  await signIn();
  // Card A went from another fleet to this one, with a gap in November.
  sql(`update fleet.gas_card_holder set from_at = '2026-12-01T05:00:00Z' where card_code = '${A}';
    insert into fleet.gas_card_holder (card_code, organization_id, from_at, to_at) values ('${A}', 'another-fleet', '2026-09-01T05:00:00Z', '2026-10-15T05:00:00Z')`);
  site.jaa.reports["Company Transactions"] = transactions([{ card: A, at: "2026-11-20 07:00:00", receipt: "ZZ9000000014", amount: 900, answer: "PENDING REVIEW" }]);
  ok(await update());
  const row = ((await apiJson("/jaa-unmatched?status=open")).json as Array<{ id: string; receiptNumber: string }>).find((w) => w.receiptNumber === "ZZ9000000014")!;
  const yes = () => apiJson(`/jaa-import/unmatched/${row.id}/resolve`, { method: "POST", body: { isFuel: true } });
  const first = await yes();
  expect([first.status, first.json.error]).toEqual([409, "JAA_NO_FLEET"]);
  expect((await yes()).json).toMatchObject({ saved: true });
});

test("11c. A fleet can't take a Roam card number, or turn a Roam card off or on", async () => {
  const mine = JSON.parse(sql(`select payload_json from fleet.fuel_cards where payload_json->>'cardNumber' = '${A}' limit 1`));
  const token = await fleetToken();
  const save = async (body: unknown) => {
    const r = await fetch(`${FUNCTIONS}/fleet-fuel/fuel-cards`, { method: "POST", headers: { "Content-Type": "application/json", apikey: envKey(), Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    return { status: r.status };
  };
  expect((await save({ cardNumber: B, status: "Active" })).status).toBe(403);
  expect((await save({ cardNumber: "0000 2920 rn9999", status: "Active" })).status).toBe(403);
  expect((await save({ ...mine, status: "Inactive" })).status).toBe(403);
  expect((await save({ ...mine, status: "Active" })).status).toBe(200);
  // The same card saved twice by staff: removing one record leaves the fleet holding the card.
  const holds = () => num(`select count(*) from fleet.gas_card_holder where card_code = '${B}' and to_at is null and organization_id = '${ORG}'`);
  expect(holds()).toBe(1);
  sql(`begin; insert into fleet.fuel_cards (id, legacy_kv_id, organization_id, payload_json) values ('tc-twice', 'fuel_card:tc-twice', '${ORG}', '{"id":"tc-twice","cardNumber":"${B}","status":"Active"}'); delete from fleet.fuel_cards where payload_json->>'id' = 'tc-twice'; commit;`);
  expect(holds()).toBe(1);
});

test("12. Update now: apart by the chosen wait, never two at once, not while a pull runs", async () => {
  expect((await apiJson("/jaa-auto/run", { method: "POST" })).status).toBe(422); // no login yet
  await signIn();
  site.jaa.breaks = { "Company Balance": "slow" };
  expect((await apiJson("/jaa-auto/run", { method: "POST" })).status).toBe(200);
  const second = await apiJson("/jaa-auto/run", { method: "POST" });
  expect([second.status, second.json.message]).toEqual([409, expect.stringContaining("already updating")]);
  const upload = await apiJson("/jaa-import", { method: "POST", body: { fileText: "x", fileName: "x.csv" } });
  expect(upload.status).toBe(409);
  await expect.poll(async () => (await view()).running, { timeout: 40_000 }).toBe(false);
  const soon = await apiJson("/jaa-auto/run", { method: "POST" });
  expect([soon.status, soon.json.message]).toEqual([429, expect.stringMatching(/again at \d+:\d\d [AP]M/)]);
  // The wait is a setting: a bad one is refused, leaving it out keeps it, and 0 means at once, with no daily limit.
  const settings = (more: object) => apiJson("/jaa-auto/settings", { method: "PUT", body: { scheduleOn: false, times: ["06:00"], tellFailed: true, ...more } });
  expect((await settings({ waitMinutes: 5000 })).status).toBe(422);
  await settings({ waitMinutes: 10 });
  await settings({});
  expect((await view()).waitMinutes).toBe(10);
  sql("update fleet.jaa_auto_run set started_at = started_at - interval '11 minutes'");
  expect((await view()).nextAllowedAt).toBeNull();
  await settings({ waitMinutes: 0 });
  sql("insert into fleet.jaa_auto_run (started_by, outcome, finished_at, from_date, to_date) select '', 'failed', now(), current_date, current_date from generate_series(1, 8)");
  expect((await view()).nextAllowedAt).toBeNull();
});

test("13. The schedule's door: only the server's key; nobody else gets in", async () => {
  await signIn();
  const job = `${FUNCTIONS}/fleet-fuel/jobs/jaa-update`;
  expect((await fetch(job, { method: "POST" })).status).toBe(401);
  for (const path of ["/jaa-auto", "/jaa-auto/run"]) expect((await fetch(`${FUNCTIONS}/fleet-fuel${path}`, { method: path.endsWith("run") ? "POST" : "GET" })).status).toBe(401);
  const key = execFileSync("docker", ["exec", `supabase_edge_runtime_Goride${TESTCOPY_SLOT === "a" ? "" : `_${TESTCOPY_SLOT}`}`, "printenv", "FLEET_CRON_SECRET"], { encoding: "utf8" }).trim();
  expect((await fetch(job, { method: "POST", headers: { "X-Fleet-Cron-Secret": key } })).status).toBe(202);
  await expect.poll(async () => (await view()).running, { timeout: 40_000 }).toBe(false);
  const run = (await view()).runs[0];
  ok(run);
  expect(run.by).toBe("Schedule");
  expect(left()).toBe(FLEET_LEFT);
});

/** The schedule's own call, as the database makes it. */
async function scheduled() {
  const key = execFileSync("docker", ["exec", `supabase_edge_runtime_Goride${TESTCOPY_SLOT === "a" ? "" : `_${TESTCOPY_SLOT}`}`, "printenv", "FLEET_CRON_SECRET"], { encoding: "utf8" }).trim();
  expect((await fetch(`${FUNCTIONS}/fleet-fuel/jobs/jaa-update`, { method: "POST", headers: { "X-Fleet-Cron-Secret": key } })).status).toBe(202);
  await expect.poll(async () => (await view()).running, { timeout: 50_000 }).toBe(false);
  return (await view()).runs[0];
}
const retryJob = () => sql("select schedule from cron.job where jobname = 'jaa-gas-update-retry'");
/** Whole minutes until the next try; null when none waits. The job is set for that same minute. */
async function retryIn() {
  const at = (await view()).retryAt as string | null;
  expect(retryJob() === "").toBe(at === null);
  if (!at) return null;
  const d = new Date(at);
  expect(retryJob()).toBe(`${d.getUTCMinutes()} ${d.getUTCHours()} ${d.getUTCDate()} ${d.getUTCMonth() + 1} *`);
  return Math.round((d.getTime() - Date.now()) / 60_000);
}
/** Jamaica clock time, some minutes from now. */
const clock = (minutes: number) => new Date(Date.now() + (minutes - 300) * 60_000).toISOString().slice(11, 16);
/** A login JAA has accepted, and planned times around now. */
async function planned(...minutes: number[]) {
  await signIn();
  ok(await update());
  expect((await apiJson("/jaa-auto/settings", { method: "PUT", body: { scheduleOn: true, times: minutes.map(clock), tellFailed: true } })).status).toBe(200);
  sql("update fleet.jaa_auto_run set started_at = started_at - interval '1 day', finished_at = finished_at - interval '1 day'");
}

test("15. JAA down at a planned time: again after 20 minutes, then after an hour, then it waits for the next time", async () => {
  await planned(-1);
  site.jaa.mode = "login down";
  for (const [least, most] of [[19, 20], [59, 60]]) {
    expect(await scheduled()).toMatchObject({ outcome: "failed", reason: "site_down" });
    const minutes = await retryIn();
    expect(minutes).toBeGreaterThanOrEqual(least);
    expect(minutes).toBeLessThanOrEqual(most);
    sql("select cron.unschedule('jaa-gas-update-retry'); update fleet.jaa_auto set retry_at = null where id");
  }
  expect(await scheduled()).toMatchObject({ outcome: "failed", reason: "site_down" });
  expect(await retryIn()).toBeNull();
  // It answers again: the try works and nothing more is planned.
  site.jaa.mode = "ok";
  ok(await scheduled());
  expect(await retryIn()).toBeNull();
});

test("16. No later try: a changed page, someone's own update, the next planned time is near, the schedule is off", async () => {
  await planned(-1);
  site.jaa.mode = "login changed";
  expect(await scheduled()).toMatchObject({ outcome: "failed", reason: "changed" });
  expect(await retryIn()).toBeNull();
  site.jaa.mode = "login down";
  expect(await update()).toMatchObject({ outcome: "failed", reason: "site_down" });
  expect(await retryIn()).toBeNull();
  resetJaa();
  site.jaa.mode = "ok";
  await planned(-1, 25);
  site.jaa.mode = "login down";
  expect(await scheduled()).toMatchObject({ outcome: "failed", reason: "site_down" });
  expect(await retryIn()).toBeNull();
  await apiJson("/jaa-auto/settings", { method: "PUT", body: { scheduleOn: false, times: [clock(-1)], tellFailed: true } });
  expect(await scheduled()).toMatchObject({ outcome: "failed", reason: "site_down" });
  expect(await retryIn()).toBeNull();
});

test("17. A login JAA hasn't accepted, or refuses, is never tried again by itself", async () => {
  await planned(-1);
  await signIn(); // saved again: not accepted yet
  site.jaa.mode = "login down";
  expect(await scheduled()).toMatchObject({ outcome: "failed", reason: "site_down" });
  expect(await retryIn()).toBeNull();
  site.jaa.mode = "ok";
  site.jaa.login = { user: LOGIN.username, pass: "changed at JAA" };
  expect(await scheduled()).toMatchObject({ outcome: "failed", reason: "refused" });
  expect(await retryIn()).toBeNull();
  expect(num("select count(*) from cron.job where jobname like 'jaa-gas-update-%'")).toBe(0);
});

test("18. A try that waits goes away with the schedule, a new login or no login", async () => {
  const waiting = async () => { site.jaa.mode = "login down"; await scheduled(); expect(await retryIn()).not.toBeNull(); site.jaa.mode = "ok"; };
  await planned(-1);
  await waiting();
  await apiJson("/jaa-auto/settings", { method: "PUT", body: { scheduleOn: false, times: [clock(-1)], tellFailed: true } });
  expect(await retryIn()).toBeNull();
  resetJaa();
  await planned(-1);
  await waiting();
  await signIn();
  expect(await retryIn()).toBeNull();
  resetJaa();
  await planned(-1);
  await waiting();
  await apiJson("/jaa-auto/login", { method: "DELETE" });
  expect(await retryIn()).toBeNull();
});

test("19. The database makes the try once at its minute; not when an update has worked since, or when it is long past", async () => {
  test.setTimeout(180_000);
  const real = sql("select pg_get_functiondef('private.invoke_jaa_gas_update()'::regprocedure)");
  const calls = () => num("select count(*) from private.tc_retry_calls");
  sql(`create table private.tc_retry_calls (at timestamptz default now());
    create or replace function private.invoke_jaa_gas_update() returns bigint language plpgsql security definer set search_path to '' as $$ begin insert into private.tc_retry_calls default values; return 1; end $$;`);
  try {
    await planned(-1);
    site.jaa.mode = "login down";
    await scheduled();
    expect(await retryIn()).not.toBeNull();
    // Its real minute is 20 away: the same job, set for the next one.
    const at = new Date(Math.ceil((Date.now() + 3_000) / 60_000) * 60_000);
    sql(`update fleet.jaa_auto set retry_at = '${at.toISOString()}' where id;
      select cron.schedule('jaa-gas-update-retry', '${at.getUTCMinutes()} ${at.getUTCHours()} ${at.getUTCDate()} ${at.getUTCMonth() + 1} *', 'select private.jaa_gas_retry()')`);
    await expect.poll(calls, { timeout: 90_000 }).toBe(1);
    expect(await retryIn()).toBeNull();
    // Someone's own update worked in the meantime.
    await scheduled();
    expect(await retryIn()).not.toBeNull();
    site.jaa.mode = "ok";
    ok(await update());
    expect((await view()).retryAt).toBeNull();
    sql("select private.jaa_gas_retry()");
    expect([calls(), retryJob()]).toEqual([1, ""]);
    // The database was down at that minute.
    sql("update fleet.jaa_auto_run set outcome = 'failed', reason = 'site_down'; update fleet.jaa_auto set retry_at = now() - interval '11 minutes' where id; select private.jaa_gas_retry()");
    expect(calls()).toBe(1);
  } finally {
    sql(`${real};\ndrop table private.tc_retry_calls;`);
  }
});

test("14. Settings that make no sense are refused; removing the login turns everything off", async () => {
  const put = (body: unknown) => apiJson("/jaa-auto/settings", { method: "PUT", body });
  expect((await put({ scheduleOn: true, times: ["06:00"] })).status).toBe(422);
  await signIn();
  for (const times of [[], ["25:00"], ["01:00", "02:00", "03:00", "04:00"]]) expect((await put({ scheduleOn: true, times })).status).toBe(422);
  expect((await put({ scheduleOn: true, times: ["06:00"] })).status).toBe(200);
  expect((await apiJson("/jaa-auto/login", { method: "DELETE" })).json).toMatchObject({ loginState: "none", scheduleOn: false, username: null });
  expect(num("select count(*) from cron.job where jobname like 'jaa-gas-update-%'")).toBe(0);
  expect(num("select count(*) from vault.secrets where name = 'jaa_gas_card_login_password'")).toBe(0);
  for (const body of [{ fromMonth: "2026-13", amount: 5 }, { fromMonth: "2026-12", amount: "" }, { fromMonth: "2026-12", amount: -1 }]) expect((await apiJson("/jaa-auto/fee", { method: "PUT", body })).status).toBe(422);
  // A new price from December leaves November as it was.
  await signIn();
  ok(await update());
  expect((await apiJson("/jaa-auto/fee", { method: "PUT", body: { fromMonth: "2026-12", amount: 600 } })).status).toBe(200);
  expect(left()).toBe(Math.round((FLEET_LEFT - 200) * 100) / 100);
});
