/** Run: deno test --no-check --allow-read financeNightly.test.ts */
/// <reference lib="deno.ns" />
import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { doctorProblems, runDoctorScan } from "./financeDoctorReport.ts";
import { readActiveEvents, readPeriods } from "./financeReconReads.ts";
import { fuelEventsMissingAccounts } from "../_fleet-server/fuel_event_accounts.ts";

const scan = (over: Record<string, unknown> = {}) => ({
  rowCount: 10,
  C1: { clusters: 0, posted: 0, real: 0, detail: [] },
  C2: { tripChargeRows: 0, uniquenessDupes: 0, plazaChargeRows: 5, tripReimbursementRows: 2, uniquenessDetail: [] },
  C3: { rows: 0, dollars: 0, detail: [] },
  C4: { rows: 2, dollars: 9, payoutCashRows: 0 },
  C6: { rows: 0, dollars: 0 },
  ...over,
});

Deno.test("finance-doctor asks each company for 60 days and adds the answers", async () => {
  const asked: Record<string, unknown>[] = [];
  const report = await runDoctorScan((fn, args) => {
    if (fn === "finance_doctor_orgs") return Promise.resolve({ data: ["a", "b"], error: null });
    asked.push(args!);
    return Promise.resolve({ data: scan(args!.p_org === "b" ? { C3: { rows: 1, dollars: 0.1, detail: [{ id: "x" }] } } : {}), error: null });
  }, new Date("2026-12-30T04:10:00Z"));
  assertEquals(asked, [
    { p_org: "a", p_from: "2026-10-31T04:10:00.000Z", p_to: "2026-12-31T04:10:00.000Z" },
    { p_org: "b", p_from: "2026-10-31T04:10:00.000Z", p_to: "2026-12-31T04:10:00.000Z" },
  ]);
  assertEquals(report.rowCount, 20);
  assertEquals(report.C2.leftoverPlazaVsTrip, 6);
  assertEquals(report.C3, { rows: 1, dollars: 0.1, detail: [{ id: "x", organizationId: "b" }] });
  assertEquals(doctorProblems(report, true), ["C3: 1 fares booked as toll refunds"]);
});

Deno.test("a clean night is not red, and a failed read is an error, not a clean night", async () => {
  const ok = await runDoctorScan((fn) => Promise.resolve({ data: fn === "finance_doctor_orgs" ? ["a"] : scan(), error: null }));
  assertEquals(doctorProblems(ok, true), []);
  assertEquals(doctorProblems(ok, false).length, 1);
  await assertRejects(() => runDoctorScan(() => Promise.resolve({ data: null, error: { message: "timeout" } })), Error, "timeout");
  await assertRejects(() => runDoctorScan(() => Promise.resolve({ data: null, error: null })), Error, "no list");
});

Deno.test("events are read past the 1,000 row page limit", async () => {
  const pages: (string | null)[] = [];
  const all = Array.from({ length: 2300 }, (_, i) => ({ id: String(i).padStart(5, "0") }));
  const events = await readActiveEvents({
    rpc: (_fn: string, args: { p_after: string | null; p_limit: number }) => {
      pages.push(args.p_after);
      const rest = all.filter((e) => !args.p_after || e.id > args.p_after);
      return Promise.resolve({ data: rest.slice(0, args.p_limit), error: null });
    },
  } as never, ["d1", "d1", ""], "2026-11-01", "2026-12-30");
  assertEquals(events.length, 2300);
  assertEquals(pages, [null, "00999", "01999"]);
});

Deno.test("periods are read past the page limit and come back oldest first", async () => {
  const all = Array.from({ length: 1500 }, (_, i) => ({ id: String(i).padStart(5, "0"), period_anchor: `2026-12-${String(28 - (i % 28)).padStart(2, "0")}` }));
  const query = () => {
    let after = "";
    const q = {
      select: () => q, gte: () => q, order: () => q, limit: () => q,
      gt: (_c: string, v: string) => ((after = v), q),
      then: (done: (r: unknown) => void) => done({ data: all.filter((r) => r.id > after || !after).slice(0, 1000), error: null }),
    };
    return q;
  };
  const rows = await readPeriods({ from: query }, "driver_id", "2026-11-01");
  assertEquals(rows.length, 1500);
  assertEquals(rows[0].period_anchor, "2026-12-01");
});

Deno.test("finance-recon no longer asks for columns that don't exist, or adds up ledger rows itself", async () => {
  const source = await Deno.readTextFile(new URL("../finance-recon/index.ts", import.meta.url));
  assertEquals(source.includes('.from("financial_events")'), false);
  assertEquals(source.includes('.from("ledger_entries")'), false);
  const doctor = await Deno.readTextFile(new URL("../finance-doctor/index.ts", import.meta.url));
  assertEquals(doctor.includes('.from("ledger_entries")'), false);
});

Deno.test("a fuel event of 0 has no accounts and is not a difference; one with money is", async () => {
  const event = (amount_minor: number) => ({
    id: "e", driver_id: "d", period_anchor: "2026-12-21", event_type: "fuel_finalized", amount_minor,
    debit_account_key: null, credit_account_key: null,
  });
  assertEquals(fuelEventsMissingAccounts([event(0)]), []);
  assertEquals(fuelEventsMissingAccounts([event(0), event(500)]).length, 1);
  const source = await Deno.readTextFile(new URL("../finance-recon/index.ts", import.meta.url));
  assertEquals(source.includes("fuelEventsMissingAccounts(fuelEv)"), true);
});
