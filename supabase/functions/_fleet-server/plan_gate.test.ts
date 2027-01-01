/** Packages on the server (docs/plans/fleet-packages.md, tests 10, 12, 33, 34, 46). */
import { assert, assertEquals, assertNotEquals } from "jsr:@std/assert@1";
import { companyPlan, type CompanyPlanState, forgetPlan, planAnswer, type PlanReader } from "./plan_gate.ts";
import { heldKind, keptSummary, typedNumbers, withTyped, workKey, workTime } from "./plan_held.ts";

const plan = (mode: "on" | "watch", states: Record<string, "on" | "view" | "off">): CompanyPlanState => ({
  mode, from: "live", states: Object.fromEntries(Object.entries(states).map(([k, state]) => [k, { state, why: "package", paused: false }])) as CompanyPlanState["states"],
});

Deno.test("off refuses, view only lets them look, on lets everything through", () => {
  const p = plan("on", { fuel: "view", tolls: "off", maintenance: "on" });
  assertEquals(planAnswer(p, "GET", "/fuel-entries"), { ok: true });
  assertEquals(planAnswer(p, "POST", "/fuel-entries"), { ok: false, code: "VIEW_ONLY", feature: "fuel" });
  assertEquals(planAnswer(p, "GET", "/claims"), { ok: false, code: "NOT_IN_PLAN", feature: "tolls" });
  assertEquals(planAnswer(p, "GET", "/vehicles"), { ok: true });
});

Deno.test("watch mode refuses nobody and names what it would have refused", () => {
  assertEquals(planAnswer(plan("watch", { tolls: "off" }), "GET", "/claims"), { ok: true, watched: "tolls" });
});

Deno.test("plan can't be worked out: the stored copy is used, and with no copy only Base works", async () => {
  const copy: PlanReader = (fn) => Promise.resolve(fn === "svc_plan_state" ? { data: null, error: { message: "down" } } : { data: { mode: "on", states: { fuel: { state: "on", why: "package", paused: false } } }, error: null });
  forgetPlan();
  const a = await companyPlan("org-copy", copy);
  assertEquals([a.from, planAnswer(a, "POST", "/fuel-entries").ok], ["copy", true]);
  const none: PlanReader = () => Promise.resolve({ data: null, error: { message: "down" } });
  const b = await companyPlan("org-none", none);
  assertEquals(planAnswer(b, "GET", "/fuel-entries"), { ok: false, code: "PLAN_UNKNOWN", feature: "fuel" });
  assertEquals(planAnswer(b, "GET", "/vehicles"), { ok: true });
  forgetPlan();
});

Deno.test("only what a driver sends in is kept, never what staff look at or Base records", () => {
  assertEquals(heldKind("POST", "/fuel-entries", null)?.type, "fuel_fill");
  assertEquals(heldKind("GET", "/fuel-entries", null), null);
  assertEquals(heldKind("POST", "/transactions", "tolls")?.type, "toll_receipt");
  assertEquals(heldKind("POST", "/transactions", null), null);
  assertEquals(heldKind("POST", "/trips", null), null);
});

Deno.test("the day on the record decides its week, in Jamaica time", () => {
  assertEquals(workTime({ date: "2026-12-27", time: "23:30" }), "2026-12-28T04:30:00.000Z");
  const now = new Date("2026-12-28T12:00:00Z");
  assertEquals(workTime({ occurred_at: "2099-01-01T00:00:00Z" }, now), now.toISOString());
});

Deno.test("an old app that sends no key still can't be kept twice", async () => {
  const one = await workKey(undefined, "u", "/fuel-entries", { a: 1, b: 2 });
  assertEquals(one, await workKey(undefined, "u", "/fuel-entries", { b: 2, a: 1 }));
  assertNotEquals(one, await workKey(undefined, "u2", "/fuel-entries", { a: 1, b: 2 }));
  assert(/^[0-9a-f]{8}-[0-9a-f]{4}-5/.test(one));
});

Deno.test("the fleet sees the numbers and photos, not the whole request", () => {
  const s = keptSummary({ payload_json: { server: "fleet-fuel", path: "/fuel-entries", body: { amount: -4200, liters: 21, receiptUrl: "https://x/a.jpg", secretThing: "no" } } });
  assertEquals(s, { amount: 4200, litres: 21, odometer: null, note: null, photos: ["https://x/a.jpg"] });
});

Deno.test("numbers typed by staff go into the fill, keep its money sign, and never touch other work", () => {
  const t = typedNumbers({ amount: 3600, litres: 18, odometer: -5 });
  assertEquals(t, { amount: 3600, litres: 18, odometer: undefined });
  assertEquals(withTyped("fuel_fill", { id: "a", amount: 0, liters: 0 }, t), { id: "a", amount: 3600, liters: 18 });
  assertEquals(withTyped("fuel_fill", { transaction: { type: "Expense", amount: 0, quantity: 0 } }, t), { transaction: { type: "Expense", amount: -3600, quantity: 18 } });
  assertEquals(withTyped("toll_receipt", { amount_minor: 1 }, t), { amount_minor: 1 });
  assertEquals(typedNumbers({ amount: "3600" }), null);
});
