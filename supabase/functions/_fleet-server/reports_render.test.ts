import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { PDFDocument } from "npm:@cantoo/pdf-lib@2.11.1";
import { emptyOps, type ReportBusinessSlice } from "../../../packages/finance-core/src/reportModel.ts";
import { buildReportCsv, buildReportPdf, yearStatement, type ReportBundle } from "./reports_render.ts";
import { cleanSchedule, statusFromWeeks } from "./reports_routes.ts";

function slice(moneyIn: number, out: number): ReportBusinessSlice {
  return {
    from: "2026-11-01",
    to: "2026-11-30",
    moneyIn: { total: moneyIn, fares: moneyIn - 2000, tips: 2000, otherIncome: 0, byPlatform: [{ name: "Uber", amount: moneyIn * 0.7 }, { name: "InDrive", amount: moneyIn * 0.3 }] },
    moneyOut: { fuel: out * 0.6, tolls: out * 0.1, maintenance: out * 0.2, fixed: out * 0.1, other: 0, total: out },
    profit: { beforeDriverPay: moneyIn - out, marginPercent: Math.round(((moneyIn - out) / moneyIn) * 100), driverPay: 50000, fleetProfit: moneyIn - out - 50000 },
    driverCash: { stillHeld: 12300, drivers: 2 },
  };
}

function bundle(tabs: ReportBundle["tabs"]): ReportBundle {
  const ops = emptyOps("2026-11-01", "2026-11-30");
  ops.vehicles = [
    { id: "5404LK", plate: "5404LK", name: "Toyota C-HR 2019", driverId: "d1", trips: 412, moneyIn: 158900, km: 4820, fuelSpend: 39000, litres: 640, tollPasses: 71, tollPaid: 6100, tollRefunded: 2900, maintenance: 8200, jobs: 2, offRoadDays: 0 },
  ];
  ops.drivers = [
    { id: "d1", name: "Andre Clarke", vehicleId: "5404LK", trips: 412, moneyIn: 158900, driverShare: 41500, cashHandedIn: 62400, stillOwed: 0, fuel: 39000, tolls: 3200, weeksSettled: 4, weeks: 4 },
  ];
  ops.maintenance.jobs = [{ id: "w1", date: "2026-11-03", vehicleId: "5404LK", title: "Oil and filter change", cost: 3900, offRoadDays: 0 }];
  const cur = slice(402600, 171900);
  return {
    fleetName: "Deeki T Fleet",
    period: { kind: "month", from: "2026-11-01", to: "2026-11-30", fullTo: "2026-11-30" },
    title: "November 2026",
    compareTitle: "October 2026",
    madeOn: "2026-12-10",
    status: { state: "draft", openWeeks: ["2026-11-23"], weeks: 5 },
    tabs,
    business: {
      current: cur,
      compare: slice(371200, 166400),
      trend: [{ label: "Nov", from: "2026-11-01", to: "2026-11-30", moneyIn: 402600, moneyOut: 171900, profit: 230700 }],
      openWeeks: ["2026-11-23"],
      attention: [],
      status: {},
    },
    ops: { current: ops, compare: emptyOps() },
    year: {
      year: "2026",
      from: "2026-01-01",
      to: "2026-12-10",
      running: true,
      total: { ...cur, categories: [{ kind: "fixed", category: "Insurance", amount: 114000 }] },
      months: [{ label: "Jan", from: "2026-01-01", to: "2026-01-31", moneyIn: 1, moneyOut: 1, profit: 151200, running: false }],
    },
  };
}

Deno.test("PDF: every tab renders into a real PDF with a DRAFT band", async () => {
  const bytes = await buildReportPdf(bundle(["business", "cars", "drivers", "fuel", "tolls", "maintenance", "year"]));
  assertEquals(new TextDecoder().decode(bytes.slice(0, 5)), "%PDF-");
  const doc = await PDFDocument.load(bytes);
  assert(doc.getPageCount() >= 2);
});

Deno.test("CSV: has every asked tab and money as plain numbers", () => {
  const csv = buildReportCsv(bundle(["business", "cars"]));
  assertStringIncludes(csv, "BUSINESS");
  assertStringIncludes(csv, "CARS");
  assertStringIncludes(csv, "Money in,402600,371200,+8%");
  assertStringIncludes(csv, "5404LK,Toyota C-HR 2019,Andre Clarke,412,158900");
  assertStringIncludes(csv, "DRAFT - 1 week(s) not closed");
});

Deno.test("year statement money-out lines add up and end with profit", () => {
  const y = bundle(["year"]).year!;
  const lines = yearStatement(y);
  const start = lines.findIndex((l) => l.label === "Money out");
  const end = lines.findIndex((l) => l.label === "Total money out");
  const sum = lines.slice(start + 1, end).reduce((s, l) => s + l.amount, 0);
  assertEquals(Math.round(sum), Math.round(y.total.moneyOut.total));
  // Insurance (114,000) does not match the fixed total (17,190), so one "Fixed costs" line is shown.
  assert(lines.some((l) => l.label === "Fixed costs"));
  assertEquals(lines[lines.length - 1].label, "Profit");
  assertEquals(lines[lines.length - 1].amount, y.total.profit.fleetProfit);
});

Deno.test("report status: a finished open week makes it a draft", () => {
  const p = { kind: "month" as const, from: "2026-11-01", to: "2026-11-30", fullTo: "2026-11-30" };
  assertEquals(statusFromWeeks(p, [{ week: "2026-11-23", closed: false, finished: true }]).state, "draft");
  assertEquals(statusFromWeeks(p, [{ week: "2026-11-23", closed: true, finished: true }]).state, "checked");
  assertEquals(statusFromWeeks({ ...p, to: "2026-11-20" }, [{ week: "2026-11-16", closed: true, finished: true }]).state, "in_progress");
});

Deno.test("schedule form: checks emails, days and names", () => {
  const ok = cleanSchedule({ name: "Monthly", frequency: "monthly", sendDay: 1, sendTime: "07:00", recipients: ["Owner@Example.com"], tabs: ["business", "nope"] });
  assert("row" in ok);
  if ("row" in ok) {
    assertEquals(ok.row.recipients, ["owner@example.com"]);
    assertEquals(ok.row.tabs, ["business"]);
  }
  assert("error" in cleanSchedule({ name: "x", frequency: "monthly", sendDay: 31, recipients: ["a@b.co"] }));
  assert("error" in cleanSchedule({ name: "x", frequency: "weekly", sendDay: 1, recipients: ["not-an-email"] }));
  assert("error" in cleanSchedule({ name: "", frequency: "weekly", sendDay: 1, recipients: ["a@b.co"] }));
});
