/// <reference lib="deno.ns" />
import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { sendJobAlerts } from "./jobAlerts.ts";
import type { SentryMessage } from "./reportServerError.ts";

const alerts = [
  { id: 1, key: "job:a", title: "Scheduled job a failed", detail: "3 of 3 runs failed.", recovered: false },
  { id: 2, key: "job:b", title: "Scheduled job b failed", detail: "", recovered: true },
];
function database(answer: { data: unknown; error: { message: string } | null } = { data: alerts, error: null }) {
  const marks: unknown[] = [];
  return {
    marks,
    rpc: (fn: string, args?: Record<string, unknown>) => {
      if (fn === "job_alerts_scan") return Promise.resolve(answer);
      marks.push(args);
      return Promise.resolve({ data: null, error: null });
    },
  };
}

Deno.test("each alert is sent and marked, and Sentry groups it per problem", async () => {
  const db = database();
  const sent: SentryMessage[] = [];
  const out = await sendJobAlerts(db.rpc, (m) => (sent.push(m), Promise.resolve({ delivered: true })));
  assertEquals(out, { found: 2, sent: 2, notSent: 0 });
  assertEquals(sent.map((m) => m.key), ["job-alert|job:a", "job-alert|job:b"]);
  assertEquals(sent[1].title, "Scheduled job b failed (it works again now)");
  assertEquals(db.marks, [{ p_id: 1, p_error: null }, { p_id: 2, p_error: null }]);
});

Deno.test("an alert that can't be sent is kept with the reason", async () => {
  const before = Deno.env.get("SENTRY_SERVER_DSN");
  Deno.env.delete("SENTRY_SERVER_DSN");
  try {
    const db = database();
    const out = await sendJobAlerts(db.rpc);
    assertEquals([out.sent, out.notSent], [0, 2]);
    assertEquals((db.marks[0] as { p_error: string }).p_error, "SENTRY_SERVER_DSN is not set or not valid");
  } finally {
    if (before !== undefined) Deno.env.set("SENTRY_SERVER_DSN", before);
  }
});

Deno.test("a scan that fails is an error, never 'nothing wrong'", async () => {
  await assertRejects(() => sendJobAlerts(database({ data: null, error: { message: "no such function" } }).rpc), Error, "no such function");
});
