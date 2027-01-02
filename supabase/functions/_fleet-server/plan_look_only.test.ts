/** Look only on the server (docs/plans/fleet-packages-by-line.md, tests 22, 24, 26). Every real address is tried in e2e/fleet-packages-trial-server.spec.ts. */
import { assert, assertEquals } from "jsr:@std/assert@1";
import { companyPlan, forgetPlan, looksOnly, type PlanReader } from "./plan_gate.ts";
import { openWhileLooking, weeksNamed } from "./plan_look_only.ts";

Deno.test("looking, leaving, picking and exports open; changes and made-up addresses don't", () => {
  for (const [m, p] of [["GET", "/vehicles"], ["POST", "/trips/export"], ["POST", "/your-plan/change"], ["POST", "/your-plan/ask"], ["POST", "/update-password"], ["POST", "/trips/search"]]) assert(openWhileLooking(m, p), p);
  for (const [m, p] of [["POST", "/vehicles"], ["DELETE", "/vehicles/1"], ["POST", "/team/invite"], ["POST", "/made-up"], ["POST", "/fuel-entries"], ["POST", "/trips"], ["POST", "/trips/export/more"], ["PATCH", "/org/service-lines"], ["POST", "/rentals/turn-on"], ["POST", "/update-user"]]) assert(!openWhileLooking(m, p), p);
});

Deno.test("a change says which weeks and records it is about", () => {
  assertEquals(weeksNamed("POST", "/settlements/pay", { driverId: "d", weekAnchor: "2026-12-21", amount: 5, paidOn: "2027-01-08" }), { days: ["2026-12-21"], records: [] });
  assertEquals(weeksNamed("POST", "/settlements/m-1/approve", {}), { days: [], records: [{ kind: "pay", id: "m-1" }] });
  assertEquals(weeksNamed("POST", "/settlements/verify", { movementId: "m-2" }), { days: [], records: [{ kind: "pay", id: "m-2" }] });
  assertEquals(weeksNamed("POST", "/settlements/week-close", { weekKey: "2026-12-21" })?.days, ["2026-12-21"]);
  assertEquals(weeksNamed("POST", "/recon/runs/rideshare/2026-12-21/steps/tolls/complete", {})?.days, ["2026-12-21"]);
  assertEquals(weeksNamed("PATCH", "/fuel/periods/org%3A2026-12-21/step", {})?.records, [{ kind: "fuel_week", id: "org:2026-12-21" }]);
  assertEquals(weeksNamed("POST", "/fuel-entries", { id: "f", date: "2026-12-22" }), { days: ["2026-12-22"], records: [{ kind: "fuel_entry", id: "f", maybe: true }] });
  assertEquals(weeksNamed("DELETE", "/transactions/t", null)?.records, [{ kind: "money", id: "t" }]);
});

Deno.test("with no week it isn't part of finishing one", () => {
  assertEquals(weeksNamed("POST", "/vehicles", { date: "2026-12-22" }), null);
  assertEquals(weeksNamed("POST", "/settlements/approval-settings", { week: "2026-12-21" }), null);
  assertEquals(weeksNamed("POST", "/fuel-entries", { id: "f" }), null);
  assertEquals(weeksNamed("POST", "/trips", [{ id: "a", date: "2026-12-22" }, { id: "b" }]), null); // every trip needs its day
  assertEquals(weeksNamed("POST", "/trips", []), null);
  assertEquals(weeksNamed("POST", "/transactions", { id: "x", date: "2026-12-22", category: "Insurance" }), null); // only fuel and toll money
  assertEquals(weeksNamed("POST", "/settlements/pay", {}), { days: [], records: [] }); // nothing named: the database says no
});

Deno.test("a plan that can't be read never makes a company look only", async () => {
  const say = (data: unknown): PlanReader => () => Promise.resolve({ data, error: null });
  const down: PlanReader = () => Promise.resolve({ data: null, error: { message: "down" } });
  const look = { mode: "on", states: {}, standing: { is: "look_only", why: "pick", until: null } };
  forgetPlan();
  assert(looksOnly(await companyPlan("a", say(look))));
  assert(!looksOnly(await companyPlan("b", say({ ...look, mode: "watch" }))));
  assert(!looksOnly(await companyPlan("c", down)));
  assert(!looksOnly(await companyPlan("d", say({ mode: "on", states: {} }))));
  forgetPlan();
});
