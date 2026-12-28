import { assert, assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { takeAiRead } from "./ai_allowance.ts";
import { cleanExtra, cleanLimits } from "./ai_allowance_admin.ts";
import { noticeDue } from "./ai_allowance_routes.ts";
import { AiAllowanceError, blockedAnswer, ProviderBlockedError } from "./ai_blocked.ts";
import { budgetReached } from "./api_usage_logger.ts";

const WHO = { for: "fleet" as const, userId: "u1", orgId: "o1" };
const answer = (data: unknown, calls: unknown[] = []) => (fn: string, args: Record<string, unknown>) => {
  calls.push([fn, args]);
  return Promise.resolve({ data, error: null });
};

Deno.test("a read is counted, and given back for the same day and month", async () => {
  const calls: unknown[] = [];
  const giveBack = await takeAiRead("gemini", WHO, answer([{ allowed: true, day: "2026-12-28", month: "2026-12" }], calls));
  await giveBack();
  const who = { p_for: "fleet", p_user: "u1", p_org: "o1" };
  assertEquals(calls, [["take_ai_read", who], ["give_back_ai_read", { ...who, p_day: "2026-12-28", p_month: "2026-12" }]]);
});

Deno.test("our own work is never counted", async () => {
  await takeAiRead("gemini", { for: "roam", userId: "u1" }, () => { throw new Error("asked the counter"); });
});

Deno.test("our own work stops with a quarter of the month left for customers", () => {
  const budget = { provider: "gemini" as const, monthlyBudgetUSD: 80, dailyBudgetUSD: 15, hardStop: true, customerDailyUSD: 10, roamDailyUSD: 5 };
  const at = (month: number, day = 0, pot = 0) => ({ month, day, pot });
  assertEquals([budgetReached(budget, "roam", at(59.99)), budgetReached(budget, "roam", at(60))?.reason], [null, "budget_monthly"]);
  for (const who of ["fleet", "plug"] as const) assertEquals([budgetReached(budget, who, at(79.99)), budgetReached(budget, who, at(80))?.reason], [null, "budget_monthly"]);
  // The day: each has its own pot, inside one total.
  assertEquals([budgetReached(budget, "roam", at(1, 5, 5))?.reason, budgetReached(budget, "fleet", at(1, 5, 5)), budgetReached(budget, "fleet", at(1, 15, 9))?.reason], ["budget_daily", null, "budget_daily"]);
  // A provider without pots (OpenAI) keeps its whole month.
  assertEquals(budgetReached({ ...budget, provider: "openai", customerDailyUSD: 0, roamDailyUSD: 0 }, "roam", at(79)), null);
});

Deno.test("the counter can't be reached: the read goes ahead", async () => {
  await takeAiRead("gemini", WHO, () => Promise.reject(new Error("down")));
  await takeAiRead("gemini", WHO, () => Promise.resolve({ data: null, error: { message: "down" } }));
});

Deno.test("a used share stops the read and says when it starts again", async () => {
  const at = "2026-12-29T05:00:00+00:00";
  const day = await assertRejects(() => takeAiRead("gemini", WHO, answer([{ allowed: false, reason: "person_day", retry_at: at }])), AiAllowanceError);
  assertEquals([day.reason, day.retryAt, day.monthUsed, day.httpStatus], ["allowance_day", at, false, 429]);
  for (const reason of ["person_month", "company_month"]) {
    const month = await assertRejects(() => takeAiRead("gemini", WHO, answer([{ allowed: false, reason, retry_at: at }])), AiAllowanceError);
    assert(month.monthUsed);
  }
});

Deno.test("people get plain words, never a price or a provider's name", () => {
  const all = (["killswitch", "budget_daily", "budget_monthly"] as const).map((r) => new ProviderBlockedError("gemini", r, "Gemini daily cap $15 reached"));
  for (const e of [...all, new AiAllowanceError("gemini", "allowance_day", null), new AiAllowanceError("gemini", "allowance_month", null)]) {
    for (const app of ["fleet", "plug"] as const) assert(!/gemini|google|openai|\$|budget|cap/i.test(blockedAnswer(e, app).body.error));
  }
  assertEquals(blockedAnswer(new AiAllowanceError("gemini", "allowance_day", null), "plug").body.error, "That's today's photo limit. Type the reading.");
});

Deno.test("limits: six whole numbers, a day never more than its month", () => {
  const good = { personDay: 40, personMonth: 400, plugDay: 20, plugMonth: 100, companyMonth: 500, companyDriver: 200 };
  assertEquals(cleanLimits({ ...good, other: 1 }), good);
  for (const bad of [{ personDay: 0 }, { plugMonth: 1.5 }, { companyMonth: "500" }, { companyDriver: 100_001 }, { personDay: 401 }]) {
    assertEquals(typeof cleanLimits({ ...good, ...bad }), "string");
  }
  assertEquals(typeof cleanLimits(null), "string");
});

Deno.test("give more: 2, 3 or 5 times with a reason; null puts it back", () => {
  const good = { kind: "company", id: "o1", times: 3, thisMonth: true, reason: " Big month " };
  assertEquals(cleanExtra(good), { ...good, reason: "Big month" });
  assertEquals(cleanExtra({ kind: "person", id: "u1", times: null }), { kind: "person", id: "u1", times: null, thisMonth: false, reason: "" });
  for (const bad of [{ times: 4 }, { times: undefined }, { reason: " " }, { kind: "roam" }, { id: "" }, { thisMonth: undefined }]) {
    assertEquals(typeof cleanExtra({ ...good, ...bad }), "string");
  }
});

Deno.test("notices: 80% once, 100% once", () => {
  assertEquals(noticeDue(799, 1000, []), null);
  assertEquals(noticeDue(800, 1000, []), 80);
  assertEquals(noticeDue(900, 1000, [80]), null);
  assertEquals(noticeDue(1000, 1000, [80]), 100);
  assertEquals(noticeDue(1200, 1000, [80, 100]), null);
});

Deno.test("every paid AI call says who it is for", async () => {
  const root = new URL("../", import.meta.url);
  let seen = 0;
  for (const dir of ["_fleet-server/", "explorer/"]) {
    for await (const f of Deno.readDir(new URL(dir, root))) {
      if (!/\.tsx?$/.test(f.name) || /\.test\.|api_usage_logger/.test(f.name)) continue;
      const code = await Deno.readTextFile(new URL(dir + f.name, root));
      for (const m of code.matchAll(/trackedProviderCall(?:<[^(]*>)?\(\{/g)) {
        seen++;
        const call = code.slice(m.index, m.index + 900);
        assert(/\bfor: |\.\.\.aiCallerOf\(c\)|\.\.\.who\b|\.\.\.about\b/.test(call), `${f.name}: ${call.slice(0, 160)}`);
      }
      // Nobody goes round the gate.
      assert(!/generativelanguage\.googleapis\.com|api\.openai\.com/.test(code) || /trackedProviderCall|checkProviderGuards/.test(code) || /pricing|command_center/.test(f.name), f.name);
    }
  }
  assert(seen > 15, `only ${seen} calls found`);
});
