// Gas card updates from JAA: the three small reports, and who may start one.
import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import { Hono } from "npm:hono@4.3.11";
import { readBalance, readLimits, readPayments, registerJaaAutoJob } from "./jaa_auto.ts";
import { platformMfaRequiredResponse, requireAuth, systemCallEnv } from "./rbac_middleware.ts";

const HEAD = "company_code,company_name,CREDIT_LIMIT,BALANCE,textbox7,CREDIT_PERCENTAGE";
Deno.test("balance: CR is money there, DR is money owed, anything else stops the update", () => {
  assertEquals(readBalance(`${HEAD}\r\n00002920,X,N/A,"$20,002.75 CR","$20,002.75 CR","$20,000.00"\r\n`), { companyCode: "00002920", balance: 20002.75, warnAt: 20000 });
  assertEquals(readBalance(`${HEAD}\r\n00002920,X,N/A,$50.10 DR,x,\r\n`), { companyCode: "00002920", balance: -50.1, warnAt: null });
  assertEquals(readBalance(`${HEAD}\r\n00002920,X,N/A,$0.00,x,\r\n`).balance, 0);
  for (const bad of ["19 1002.75 CR", "$12.00", "N/A", ""]) assertThrows(() => readBalance(`${HEAD}\r\n00002920,X,N/A,${bad},x,\r\n`), Error, "changed");
  assertThrows(() => readBalance(`${HEAD}\r\n00002920,X,N/A,$1 CR,x,\r\n00009999,Y,N/A,$1 CR,x,\r\n`), Error, "wrong_account");
  assertThrows(() => readBalance("a,b\r\n1,2\r\n"), Error, "changed");
});

Deno.test("payments: on the account, taken back, not there yet", () => {
  const r = readPayments(`CustomerName,Receipt_Date,RECEIPT_NUMBER,Amount,Receipt_Status_Name\r\nX,12/14/2026,70001-1,30000.0000,ALLOCATED\r\nX,12/15/2026,5-1,100.0000,CANCELLED\r\nX,12/16/2026,6-1,100.0000,PENDING\r\n`);
  assertEquals(r, { rows: [
    { receipt: "70001-1", paidOn: "2026-12-14", amount: 30000, cancelled: false },
    { receipt: "5-1", paidOn: "2026-12-15", amount: 100, cancelled: true },
  ], notReady: 1 });
});

Deno.test("card limits", () => {
  const [l] = readLimits(`CARD_CODE,STATUS_NAME,BUDGET_TOTAL,UNUSED_BUDGET,TOTAL_BUDGET_FREQUENCY,BUDGET_GAS,UNUSED_GAS,FUEL_BUDGET_FRQUENCY\r\n00002920 RN1,Active,0.0000,-10000.0000,MONTHLY,10000.0000,10000.0000,WEEKLY\r\n`);
  assertEquals(l, { cardCode: "00002920RN1", active: true, totalLimit: 0, totalLeft: -10000, totalEvery: "MONTHLY", fuelLimit: 10000, fuelLeft: 10000, fuelEvery: "WEEKLY" });
});

Deno.test("an amount in brackets is a minus; a doubled minus is a changed report", () => {
  const left = (raw: string) => readLimits(`CARD_CODE,STATUS_NAME,BUDGET_TOTAL,UNUSED_BUDGET,TOTAL_BUDGET_FREQUENCY,BUDGET_GAS,UNUSED_GAS,FUEL_BUDGET_FRQUENCY\r\nR1,Active,0,"${raw}",MONTHLY,1,1,WEEKLY\r\n`)[0].totalLeft;
  for (const raw of ["($1,250.50)", "(1250.50)", "$(1,250.50)", "-$1,250.50", "$-1250.5"]) assertEquals(left(raw), -1250.5);
  assertEquals(Object.is(left("(0.00)"), 0), true);
  for (const bad of ["(-5)", "--5", "(5", "5)", "()"]) assertThrows(() => left(bad), Error, "changed");
});

Deno.test("Roam as the caller works only in-process: a web request can't pretend", async () => {
  const app = new Hono();
  app.use("*", requireAuth({ strict: true }));
  app.get("/x", (c) => platformMfaRequiredResponse(c, c.get("rbacUser" as never)) ?? c.json(c.get("rbacUser" as never)));
  assertEquals((await (await app.request("/x", {}, systemCallEnv())).json()).resolvedRole, "platform_owner");
  assertEquals((await app.request("/x", {}, {})).status, 401);
  assertEquals((await app.request("/x")).status, 401);
  assertEquals((await app.request("/x", { headers: { "x-system": "1", env: "{}" } }, { system: true })).status, 401);
});

Deno.test("the schedule's door opens only with the cron secret", async () => {
  Deno.env.set("FLEET_CRON_SECRET", "test-secret-1234");
  const app = new Hono();
  registerJaaAutoJob(app, new Hono());
  for (const h of [{}, { "X-Fleet-Cron-Secret": "wrong" }] as Record<string, string>[]) {
    assertEquals((await app.request("/jobs/jaa-update", { method: "POST", headers: h })).status, 401);
  }
});
