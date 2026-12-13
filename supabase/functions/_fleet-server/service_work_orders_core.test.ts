import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  allRedAnswered,
  compareBill,
  driverStep,
  jobsFromDue,
  moneyLeft,
  paidTotal,
  paySentence,
  readApproval,
  readCreate,
  woSection,
} from "./service_work_orders_core.ts";

Deno.test("jobsFromDue: overdue and soon ticked, unknown offered, retired dropped, one line per part", () => {
  const { jobs, more } = jobsFromDue([
    { category_id: "11111111-1111-1111-1111-111111111111", category_name: "Front brake pads", due_status: "due_soon", current_odometer: 200000, next_due_km: 200600 },
    { category_id: "22222222-2222-2222-2222-222222222222", category_name: "Engine oil and filter", due_status: "overdue", km_overdue: 1200 },
    { category_name: "Tyre", due_status: "history_unknown" },
    { category_name: "Tyre", due_status: "history_unknown" },
    { category_name: "Old part", due_status: "retired" },
  ]);
  assertEquals(jobs.map((j) => j.name), ["Engine oil and filter", "Front brake pads"]);
  assertEquals(jobs[0].reasonLine, "Overdue by about 1,200 km");
  assertEquals(jobs[1].reasonLine, "In about 600 km");
  assert(jobs.every((j) => j.ticked));
  assertEquals(more.map((j) => j.name), ["Tyre"]);
});

Deno.test("readCreate: needs a job or an inspection; dedupes jobs", () => {
  assert("error" in readCreate({ vehicleId: "v1", jobs: [] }));
  const ok = readCreate({ vehicleId: "v1", jobs: [], inspection: true });
  assert(!("error" in ok));
  const two = readCreate({ vehicleId: "v1", jobs: [{ name: "Oil" }, { name: "oil" }, { name: " " }] });
  assert(!("error" in two) && two.jobs.length === 1 && two.send === true);
});

const lines = [
  { name: "Engine oil", amount: 6800, approved: true },
  { name: "Rear shocks", amount: 18000, approved: false, foundByMechanic: true },
  { name: "Labour", amount: 3000, approved: true },
];

Deno.test("readApproval: totals per pay method", () => {
  const a = readApproval({ lines, payMethod: "driver_pays_back" }, "2026-12-14");
  assert(!("error" in a));
  assertEquals([a.approvedTotal, a.quoteTotal, a.fleetAmount, a.driverAmount, a.paybackDue], [9800, 27800, 0, 9800, "settlement"]);
  const f = readApproval({ lines, payMethod: "fleet_pays_shop" }, "2026-12-14");
  assert(!("error" in f) && f.fleetAmount === 9800 && f.driverAmount === 0 && f.paybackDue === null);
  const s = readApproval({ lines, payMethod: "split", fleetAmount: 5000 }, "2026-12-14");
  assert(!("error" in s) && s.driverAmount === 4800);
  assert("error" in readApproval({ lines, payMethod: "split", fleetAmount: 9800 }, "2026-12-14"));
});

Deno.test("readApproval: refuses nothing ticked, no method, pay-back date before the work order", () => {
  assert("error" in readApproval({ lines: lines.map((l) => ({ ...l, approved: false })), payMethod: "fleet_pays_shop" }, "2026-12-14"));
  assert("error" in readApproval({ lines }, "2026-12-14"));
  assert("error" in readApproval({ lines, payMethod: "driver_pays_back", paybackDue: "date", paybackDueDate: "2026-12-10" }, "2026-12-14"));
  const ok = readApproval({ lines, payMethod: "driver_pays_back", paybackDue: "date", paybackDueDate: "2026-12-21" }, "2026-12-14");
  assert(!("error" in ok) && ok.paybackDueDate === "2026-12-21");
});

Deno.test("compareBill: same, higher, not done, not approved; whole story totals", () => {
  const approved = [
    { id: "a1", name: "Engine oil 5W-30 (4 L)", amount: 6800 },
    { id: "a2", name: "Front brake pads", amount: 4500 },
    { id: "a3", name: "Air filter", amount: 2200 },
    { id: "a4", name: "Labour", amount: 3000 },
  ];
  const bill = [
    { ref: "b1", name: "Engine oil 5W-30", amount: 6800 },
    { ref: "b2", name: "Brake pad replacement (front)", amount: 4500 },
    { ref: "b3", name: "Brake fluid flush", amount: 1800 },
    { ref: "b4", name: "Labour", amount: 5200 },
  ];
  const c = compareBill(approved, bill);
  const by = Object.fromEntries(c.rows.map((r) => [r.name, r.result]));
  assertEquals(by["Engine oil 5W-30 (4 L)"], "same");
  assertEquals(by["Front brake pads"], "same");
  assertEquals(by["Air filter"], "not_done");
  assertEquals(by["Labour"], "higher");
  assertEquals(by["Brake fluid flush"], "not_approved");
  assertEquals([c.notApprovedTotal, c.notDoneTotal, c.higherTotal], [1800, 2200, 2200]);
  assert(!allRedAnswered(c.rows, {}));
  assertEquals(paidTotal(c.rows, {}), 6800 + 4500 + 3000);
  assertEquals(paidTotal(c.rows, { b3: "accepted", b4: "accepted" }), 6800 + 4500 + 1800 + 5200);
  assert(allRedAnswered(c.rows, { b3: "not_paying", b4: "accepted" }));
});

Deno.test("compareBill: the tax follows the lines the fleet accepts and never needs its own answer", () => {
  const approved = [
    { id: "a1", name: "Engine oil", amount: 6400 },
    { id: "a2", name: "Oil filter", amount: 1800 },
    { id: "a3", name: "Labour - oil change", amount: 2000 },
    { id: "a4", name: "GCT (tax)", amount: 1530 },
  ];
  const bill = [
    { ref: "b1", name: "Engine oil", amount: 6400 },
    { ref: "b2", name: "Oil filter", amount: 2200 },
    { ref: "b3", name: "Labour - oil change", amount: 2000 },
    { ref: "b4", name: "Front brake pads", amount: 8500 },
    { ref: "b5", name: "GCT 15%", amount: 2865 },
  ];
  const c = compareBill(approved, bill);
  assertEquals(c.higherTotal, 400);
  // Only the filter and the pads need an answer.
  assert(allRedAnswered(c.rows, { b2: "accepted", b4: "not_paying" }));
  // Pays 6400 + 2200 + 2000 = 10600, plus 15% of it = 1590.
  assertEquals(paidTotal(c.rows, { b2: "accepted", b4: "not_paying" }), 10600 + 1590);
  // Not accepting the higher filter: pays the approved 1800 → 10200 + 1530.
  assertEquals(paidTotal(c.rows, { b2: "not_paying", b4: "not_paying" }), 10200 + 1530);
  // A discount comes off only in the share the fleet pays for.
  const all = c.rows.reduce((s, r) => s + (r.bill ?? 0), 0);
  const paid = 10200 + 1530;
  assertEquals(paidTotal(c.rows, { b2: "not_paying", b4: "not_paying" }, 1000), Math.round((paid - 1000 * (paid / all)) * 100) / 100);
});

Deno.test("moneyLeft: pay-back and driver to return", () => {
  assertEquals(moneyLeft({ payMethod: "driver_pays_back", accepted: 19300, fleetAmount: 0, driverPaid: 19300, moneySent: null }), { direction: "to_driver", amount: 19300 });
  assertEquals(moneyLeft({ payMethod: "driver_pays_back", accepted: 19300, fleetAmount: 0, driverPaid: 21100, moneySent: null }), { direction: "to_driver", amount: 19300 });
  assertEquals(moneyLeft({ payMethod: "split", accepted: 19300, fleetAmount: 10000, driverPaid: null, moneySent: null }), { direction: "to_driver", amount: 9300 });
  assertEquals(moneyLeft({ payMethod: "money_to_driver", accepted: 8300, fleetAmount: 9500, driverPaid: null, moneySent: 9500 }), { direction: "from_driver", amount: 1200 });
  assertEquals(moneyLeft({ payMethod: "money_to_driver", accepted: 9500, fleetAmount: 9500, driverPaid: null, moneySent: 9500 }), null);
  assertEquals(moneyLeft({ payMethod: "fleet_pays_shop", accepted: 9500, fleetAmount: 9500, driverPaid: null, moneySent: null }), null);
  // Money never marked sent: the driver paid the shop and is paid back what the fleet accepts.
  assertEquals(moneyLeft({ payMethod: "money_to_driver", accepted: 9500, fleetAmount: 9500, driverPaid: 10000, moneySent: null }), { direction: "to_driver", amount: 9500 });
  assertEquals(moneyLeft({ payMethod: "money_to_driver", accepted: 9500, fleetAmount: 9500, driverPaid: 9000, moneySent: 0 }), { direction: "to_driver", amount: 9000 });
});

Deno.test("sections, driver steps and pay sentence", () => {
  assertEquals([woSection("quote_in"), woSection("final_in"), woSection("sent"), woSection("done")], ["needs_ok", "needs_ok", "in_progress", "done"]);
  assertEquals([driverStep("sent"), driverStep("at_shop"), driverStep("quote_in"), driverStep("final_in"), driverStep("done")], [-1, 0, 1, 2, 3]);
  assertEquals(
    paySentence({ pay_method: "driver_pays_back", approved_total: 19300, driver_amount: 19300, payback_due: "settlement" }),
    "You pay the shop J$19,300.00. The fleet pays you back on your next settlement.",
  );
});

Deno.test("matchQuote: on the work order, found by the mechanic, labour, not on the quote", async () => {
  const { matchQuote } = await import("./service_work_orders_core.ts");
  const m = matchQuote(
    [{ id: "j1", name: "Engine oil and filter" }, { id: "j2", name: "Front brake pads" }, { id: "j3", name: "Spark plugs" }],
    [
      { ref: "p1", name: "Engine oil 5W-30 4L", amount: 6800, qty: 1 },
      { ref: "p2", name: "Oil filter", amount: 1200, qty: 1 },
      { ref: "p3", name: "Brake pads front", amount: 4500, qty: 1 },
      { ref: "p4", name: "Rear shock absorbers (pair)", amount: 18000, qty: 2 },
      { ref: "p5", name: "Labour", amount: 3000, qty: null },
    ],
  );
  const by = Object.fromEntries(m.lines.map((l) => [l.ref, [l.jobLineId, l.foundByMechanic]]));
  assertEquals(by.p1, ["j1", false]);
  assertEquals(by.p2, ["j1", false]);
  assertEquals(by.p3, ["j2", false]);
  assertEquals(by.p4, [null, true]);
  assertEquals(by.p5, [null, false]);
  assertEquals(m.notOnQuote.map((j) => j.id), ["j3"]);
});

Deno.test("money sent, extra accepted, driver paid only what was sent: nothing owed (never J$0)", () => {
  assertEquals(moneyLeft({ payMethod: "money_to_driver", accepted: 12000, fleetAmount: 12000, driverPaid: 10000, moneySent: 10000 }), null);
});
