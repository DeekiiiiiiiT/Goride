/** The two callers of a lane's own seal wait for one that is already running, and try a failed one again. */
import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { sealEarningsWeekViaHttp } from "./earnings_seal_http.ts";
import { sealFuelWeekViaHttp } from "./fuel_seal_http.ts";
import { WeekSealLogError } from "./week_seal_log.ts";

const RUNNING = { status: 409, body: { error: "Seal lane already in progress", code: "CLOSE_IN_PROGRESS" } };
const FAILED = { status: 500, body: { error: "boom" } };
const DONE = { status: 200, body: { published: 3 } };

async function withAnswers<T>(answers: Array<{ status: number; body: unknown }>, run: () => Promise<T>) {
  const real = { fetch: globalThis.fetch, setTimeout: globalThis.setTimeout };
  let asked = 0;
  Deno.env.set("SUPABASE_URL", "http://127.0.0.1:1");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-key");
  globalThis.fetch = (() => {
    const answer = answers[Math.min(asked++, answers.length - 1)];
    return Promise.resolve(new Response(JSON.stringify(answer.body), { status: answer.status }));
  }) as typeof fetch;
  globalThis.setTimeout = ((fn: () => void) => real.setTimeout(fn, 0)) as typeof setTimeout;
  try {
    return { result: await run(), asked: () => asked };
  } finally {
    globalThis.fetch = real.fetch;
    globalThis.setTimeout = real.setTimeout;
  }
}

for (const [lane, seal] of [["earnings", sealEarningsWeekViaHttp], ["fuel", sealFuelWeekViaHttp]] as const) {
  const ask = () => seal({ organizationId: "org", weekKey: "2026-12-14" });
  Deno.test(`${lane}: a running seal is waited for without using up a try`, async () => {
    const { result, asked } = await withAnswers([RUNNING, RUNNING, RUNNING, RUNNING, FAILED, FAILED, DONE], ask);
    assertEquals([result.published, asked()], [3, 7]);
  });
  Deno.test(`${lane}: three failed tries, or one that never ends, is an error`, async () => {
    await assertRejects(() => withAnswers([FAILED], ask), Error, "boom");
    const err = await assertRejects(() => withAnswers([RUNNING], ask), WeekSealLogError, "already in progress");
    assertEquals(err.code, "CLOSE_IN_PROGRESS");
  });
}
