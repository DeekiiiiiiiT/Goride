import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { type CarScheduleRow, carScheduleCsvCells, engineWords, modelCard, pairLoser, settlePair, splitCarSchedule } from "./maintenance_schedule_screens.ts";

const row = (over: Partial<CarScheduleRow>): CarScheduleRow => ({
  component_id: "c1", component_name: "Engine oil", component_code: "oil", area_id: "a1", area_name: "Engine", area_code: "sys_engine",
  rule_id: "r1", template_scope: "platform", status: "active", interval_km: 10000, interval_months: 12, hard_km: 5000, hard_months: 12,
  hard_use: "sooner", source_type: "maker_manual", confidence: "confirmed", evidence_url: null, manual_id: "m1", manual_title: "Toyota Roomy",
  evidence_page: 5, printed_page: 5, only_for: "Turbo", everyone_km: 5000, everyone_months: 6, not_on_car_reason: null, ...over,
});

/** Records every step; `fail` makes the named step return an error. */
function fakeDb(fail?: string) {
  const steps: string[] = [];
  const answer = (step: string) => {
    steps.push(step);
    return Promise.resolve({ error: fail && step.startsWith(fail) ? new Error("no") : null });
  };
  return {
    steps,
    db: {
      from: (table: string) => ({
        update: (v: Record<string, unknown>) => ({
          in: (_: string, ids: string[]) => answer(`away ${table} ${v.status} ${v.archived_at ? "put away" : "left out"} ${ids}`),
          eq: (_: string, id: string) => answer(table === "maintenance_rule_conflict" ? `close ${id} ${v.picked_rule_id}` : `keep ${id} ${v.status}`),
        }),
      }),
      rpc: (_: string, p: { p_rule_id: string }) => answer(`cars ${p.p_rule_id}`),
    // deno-lint-ignore no-explicit-any
    } as any,
  };
}

Deno.test("a part that is not on the car never shows as a schedule", () => {
  const out = splitCarSchedule([row({}), row({ component_id: "c2", rule_id: null, not_on_car_reason: "Timing chain" })]);
  assertEquals(out.items.map((r) => r.component_id), ["c1"]);
  assertEquals(out.not_on_car.map((r) => r.reason), ["Timing chain"]);
});

Deno.test("the export gives the numbers on screen, in plain words", () => {
  assertEquals(carScheduleCsvCells(row({}), false), ["Engine oil", "Engine", 10000, 12, "Turbo", "This model", "Car maker", "Toyota Roomy", 5, "Checked"]);
  assertEquals(carScheduleCsvCells(row({}), true).slice(2, 4), [5000, 12]);
});

Deno.test("only one of the pair can be kept", () => {
  assertEquals(pairLoser({ rule_id_a: "a", rule_id_b: "b" }, "a"), "b");
  assertEquals(pairLoser({ rule_id_a: "a", rule_id_b: "b" }, "b"), "a");
  assertEquals(pairLoser({ rule_id_a: "a", rule_id_b: "b" }, "z"), null);
});

Deno.test("keeping one puts the other fully away and refreshes the cars of both", async () => {
  const { db, steps } = fakeDb();
  await settlePair(db, "p1", { keep: "a", putAway: ["b"], by: "u1" });
  assertEquals(steps, ["away maintenance_task_templates retired put away b", "keep a active", "cars b", "cars a", "close p1 a"]);
});

Deno.test("a failed step leaves the pair open", async () => {
  const { db, steps } = fakeDb("cars");
  await assertRejects(() => settlePair(db, "p1", { keep: null, putAway: ["a", "b"], by: null }));
  assertEquals(steps.some((s) => s.startsWith("close")), false);
});

Deno.test("a model reads in plain words, open-ended when any build is still made", () => {
  const p = (from: number | null, to: number | null) => ({ from_year: from, from_month: null, to_year: to, to_month: null });
  const base = { name: "", also: ["Daihatsu Thor"], cars: 2, make: "Toyota", model: "Roomy", drivetrain: "4WD", car_id: "v1", body_type: "Hatchback" };
  const card = modelCard({ ...base, periods: [p(2016, 2020), p(2020, null)] } as unknown as Parameters<typeof modelCard>[0]);
  assertEquals([card.name, card.year_from, card.year_to, card.also], ["Toyota Roomy", 2016, null, ["Daihatsu Thor"]]);
  assertEquals(modelCard({ ...base, periods: [p(2010, 2016)] } as unknown as Parameters<typeof modelCard>[0]).year_to, 2016);
  assertEquals(modelCard(undefined).name, "A model");
});

Deno.test("an engine reads in plain words, never a code", () => {
  assertEquals(engineWords(996, "Petrol"), "1.0 L petrol engine");
  assertEquals(engineWords(null, null), "One engine");
});
