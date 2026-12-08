import { assertEquals } from "jsr:@std/assert@1";
import { fixKey, parseRuleAnswer, runFinalRulesPass, toRule, type FinalPart } from "./maintenance_manual_final_rules.ts";
import { proposalsForNoCar, runFinalCarsPass } from "./maintenance_manual_final_cars.ts";

const PARTS: FinalPart[] = [
  { id: "p-oil", name: "Engine Oil" },
  { id: "p-rot", name: "Rotate Tires" },
];

const oil = toRule({ id: "r1", manual_id: "m", task_name: "Engine oil", component_id: "p-oil", interval_km: 20000, interval_months: 12, evidence_page: 381, final_tries: 0 });
const rot = toRule({ id: "r2", manual_id: "m", task_name: "Tyre rotation", component_id: null, interval_km: 5000, evidence_page: 381, final_tries: 0 });

Deno.test("rules: answers pass the guards — parts from Roam's list only, plausible figures, a same-figure fix is an approval", () => {
  const out = parseRuleAnswer({
    rules: [
      { id: "R1", action: "fix", fields: { interval_km: 20000, interval_months: 12 } },
      { id: "R2", action: "approve", part: "rotate tires" },
    ],
  }, [oil, rot], PARTS);
  assertEquals(out, [
    { id: "r1", action: "approve", part: null },
    { id: "r2", action: "approve", part: "Rotate Tires" },
  ]);
  // A part not in the list is never made up; a 3 km interval is not a schedule; a close needs its reason.
  assertEquals(parseRuleAnswer({ rules: [{ id: "R2", action: "approve", part: "Tyre Rotation Service" }] }, [oil, rot], PARTS), [{ id: "r2", action: "approve", part: null }]);
  assertEquals(parseRuleAnswer({ rules: [{ id: "R1", action: "fix", fields: { interval_km: 3 } }] }, [oil, rot], PARTS), []);
  assertEquals(parseRuleAnswer({ rules: [{ id: "R1", action: "close", kind: "other", reason: "no" }] }, [oil, rot], PARTS), []);
  assertEquals(parseRuleAnswer({ rules: [{ id: "R1", action: "fix", fields: { interval_km: 15000 } }] }, [oil, rot], PARTS), [
    { id: "r1", action: "fix", fields: { interval_km: 15000 }, part: null },
  ]);
});

type Call = { name: string; args: Record<string, unknown> };

function fakeDb(rules: Array<Record<string, unknown>>, opts: { prevLog?: Array<Record<string, unknown>>; twin?: Record<string, unknown> } = {}) {
  const calls: Call[] = [];
  const inserted: unknown[] = [];
  const query = (table: string) => {
    const q: Record<string, unknown> = {};
    const chain = () => q;
    Object.assign(q, {
      select: chain, order: chain, limit: chain, lt: chain, is: chain, eq: chain, in: chain, like: chain,
      insert: (data: unknown) => {
        inserted.push(data);
        return Promise.resolve({ error: null });
      },
      then: (ok: (r: unknown) => unknown) => {
        if (table === "maintenance_task_templates") return Promise.resolve({ data: rules, error: null }).then(ok);
        if (table === "maintenance_service_categories") return Promise.resolve({ data: PARTS.map((p) => ({ ...p, status: "active" })), error: null }).then(ok);
        if (table === "mm_final_log") return Promise.resolve({ data: opts.prevLog ?? [], error: null }).then(ok);
        return Promise.resolve({ data: [], error: null }).then(ok);
      },
    });
    return q;
  };
  const supabase = {
    from: query,
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      if (name === "mm_final_rule_books_next") return Promise.resolve({ data: [{ manual_id: "m", title: "Hilux", market: "JP", file_key: "k", page_offset: 0 }], error: null });
      if (name === "maintenance_manual_approve") {
        return Promise.resolve({ data: (args.p_rule_ids as string[]).map((id) => ({ rule_id: id, became_active: true })), error: null });
      }
      if (name === "mm_final_rule_fix") return Promise.resolve({ data: {}, error: null });
      if (name === "mm_final_rule_live_twin") return Promise.resolve({ data: opts.twin ? [opts.twin] : [], error: null });
      return Promise.resolve({ data: 1, error: null });
    },
  };
  return { supabase: supabase as never, calls, inserted };
}

const baseDeps = {
  model: "m",
  pagePdf: () => Promise.resolve(new Uint8Array([1])),
  checkGuards: () => Promise.resolve(),
  now: () => new Date(),
};

Deno.test("rules pass, on: approved rules go live through the book page's writer and the cars are recomputed; a rule gets its part type", async () => {
  const db = fakeDb([
    { id: "r1", manual_id: "m", task_name: "Engine oil", component_id: "p-oil", interval_km: 20000, interval_months: 12, evidence_page: 381, final_tries: 0 },
    { id: "r2", manual_id: "m", task_name: "Tyre rotation", component_id: null, interval_km: 5000, evidence_page: 381, final_tries: 0 },
  ]);
  const answer = { rules: [{ id: "R1", action: "approve" }, { id: "R2", action: "approve", part: "Rotate Tires" }] };
  const out = await runFinalRulesPass({ ...baseDeps, supabase: db.supabase, mode: "on", readPage: () => Promise.resolve(answer) }, { budgetMs: 120_000 });
  assertEquals([out.approved, out.parts, out.closed], [2, 1, 0]);
  assertEquals(db.calls.find((c) => c.name === "mm_final_rule_fix")?.args, { p_rule_id: "r2", p_patch: { component_id: "p-rot" } });
  assertEquals(db.calls.filter((c) => c.name === "recompute_component_schedules_for_rule").length, 2);
});

Deno.test("rules pass, on: other intervals need two reads that agree; a rule with no part type in the list waits, then closes", async () => {
  const rule = { id: "r1", manual_id: "m", task_name: "Engine oil", component_id: "p-oil", interval_km: 20000, interval_months: 12, evidence_page: 381, final_tries: 0 };
  const answer = { rules: [{ id: "R1", action: "fix", fields: { interval_km: 10000, interval_months: 6 } }] };
  const deps = { ...baseDeps, readPage: () => Promise.resolve(answer) };

  const first = fakeDb([rule]);
  const out1 = await runFinalRulesPass({ ...deps, supabase: first.supabase, mode: "on" }, { budgetMs: 120_000 });
  assertEquals([out1.fixed, out1.approved], [0, 0]);
  assertEquals(first.calls.some((c) => c.name === "mm_final_rule_fix"), false);

  const second = fakeDb([{ ...rule, final_tries: 1 }], { prevLog: [{ spec_id: "r1", after: { proposed: { interval_km: 10000, interval_months: 6 } } }] });
  const out2 = await runFinalRulesPass({ ...deps, supabase: second.supabase, mode: "on" }, { budgetMs: 120_000 });
  assertEquals([out2.fixed, out2.approved], [1, 1]);
  assertEquals(second.calls.find((c) => c.name === "mm_final_rule_fix")?.args.p_patch, { interval_km: 10000, interval_months: 6 });

  const noPart = fakeDb([{ id: "r2", manual_id: "m", task_name: "Power steering fluid", component_id: null, interval_km: 40000, evidence_page: 381, final_tries: 1 }]);
  const out3 = await runFinalRulesPass({ ...baseDeps, supabase: noPart.supabase, mode: "on", readPage: () => Promise.resolve({ rules: [{ id: "R1", action: "approve" }] }) }, { budgetMs: 120_000 });
  assertEquals([out3.approved, out3.closed], [0, 1]);
  assertEquals(noPart.calls.some((c) => c.name === "maintenance_manual_approve"), false);
});

Deno.test("rules pass, dry: only the log is written", async () => {
  const db = fakeDb([{ id: "r1", manual_id: "m", task_name: "Engine oil", component_id: "p-oil", interval_km: 20000, interval_months: 12, evidence_page: 381, final_tries: 0 }]);
  const out = await runFinalRulesPass({ ...baseDeps, supabase: db.supabase, mode: "dry", readPage: () => Promise.resolve({ rules: [{ id: "R1", action: "approve" }] }) }, { budgetMs: 120_000 });
  assertEquals(out.approved, 1);
  assertEquals(db.calls.map((c) => c.name), ["mm_final_rule_books_next", "mm_final_rule_live_twin"]);
  assertEquals((db.inserted[0] as Array<{ action: string }>)[0].action, "approve");
});

Deno.test("rules pass, on: another edition already has the rule live — same figures close as a duplicate, other figures wait one read", async () => {
  const rule = { id: "r1", manual_id: "m", task_name: "Engine oil", component_id: "p-oil", interval_km: 20000, interval_months: 12, evidence_page: 381, final_tries: 0 };
  const deps = { ...baseDeps, mode: "on" as const, readPage: () => Promise.resolve({ rules: [{ id: "R1", action: "approve" }] }) };
  const same = fakeDb([rule], { twin: { twin_id: "t", twin_title: "Hilux 2018", same: true } });
  const out = await runFinalRulesPass({ ...deps, supabase: same.supabase }, { budgetMs: 120_000 });
  assertEquals([out.approved, out.closed], [0, 1]);
  assertEquals(same.calls.some((c) => c.name === "maintenance_manual_approve"), false);
  assertEquals(same.calls.find((c) => c.name === "mm_final_rule_close")?.args.p_reason, "The same rule is already live from Hilux 2018.");
  const other = fakeDb([rule], { twin: { twin_id: "t", twin_title: "Hilux 2018", same: false } });
  const out2 = await runFinalRulesPass({ ...deps, supabase: other.supabase }, { budgetMs: 120_000 });
  assertEquals([out2.approved, out2.closed], [0, 0]);
  assertEquals(other.calls.some((c) => c.name === "mm_final_rule_tried"), true);
});

Deno.test("fixKey: the same figures in any order are one proposal", () => {
  assertEquals(fixKey({ interval_months: 6, interval_km: 10000 }), fixKey({ interval_km: 10000, interval_months: 6 }));
});

Deno.test("cars: only a version a set-aside value names, in a family Roam can tell, is added", () => {
  const out = proposalsForNoCar([
    { key: "TURBO", kind: "turbo", spec_ids: ["a", "b"], title: "Pixis Van turbo", built: "2011–2021", platform_id: "fam" },
    { key: "4WD", kind: "drivetrain", spec_ids: ["c"], title: "x", built: "y", platform_id: "fam" },
    { key: "MANUAL GEARBOX", kind: "gearbox", spec_ids: ["a"], title: "x", built: "y", platform_id: null },
  ], new Set(["a"]));
  assertEquals(out.map((p) => [p.key, p.reopen]), [["TURBO", ["a"]]]);
});

Deno.test("cars pass: on reopens the values and adds the version; dry only logs", async () => {
  const calls: Call[] = [];
  const inserted: unknown[] = [];
  const q: Record<string, unknown> = {};
  const chain = () => q;
  let table = "";
  Object.assign(q, {
    select: chain, eq: chain, limit: chain,
    maybeSingle: () => Promise.resolve({ data: { id: "m", title: "Pixis Van", market: "JP" }, error: null }),
    insert: (d: unknown) => {
      inserted.push(d);
      return Promise.resolve({ error: null });
    },
    then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: table === "maintenance_manual_spec_row" ? [{ id: "a" }] : [], error: null }).then(ok),
  });
  const supabase = {
    from: (t: string) => ((table = t), q),
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      if (name === "mm_final_car_books_next") return Promise.resolve({ data: [{ manual_id: "m" }], error: null });
      return Promise.resolve({ data: 1, error: null });
    },
  } as never;
  const proposal = { key: "TURBO", kind: "turbo", spec_ids: ["a"], title: "Pixis Van turbo", built: "2011–2021", platform_id: "fam" };
  const added: string[] = [];
  const deps = {
    supabase,
    missing: () => Promise.resolve([proposal]),
    add: (_b: Record<string, unknown>, p: { key: string }) => {
      added.push(p.key);
      return Promise.resolve({ carId: "car-new", written: 0, waiting: 1, failures: [] });
    },
    now: () => new Date(),
  };
  const on = await runFinalCarsPass({ ...deps, mode: "on" }, { budgetMs: 60_000 });
  assertEquals([on.added, on.reopened], [1, 1]);
  assertEquals(added, ["TURBO"]);
  assertEquals(calls.map((c) => c.name), ["mm_final_car_books_next", "mm_final_reopen_no_car", "mm_final_car_book_done"]);

  calls.length = 0;
  added.length = 0;
  const dry = await runFinalCarsPass({ ...deps, mode: "dry" }, { budgetMs: 60_000 });
  assertEquals([dry.added, added.length], [1, 0]);
  assertEquals(calls.map((c) => c.name), ["mm_final_car_books_next"]);
});
