/** Run: deno test --no-check --allow-env --allow-net reportServerError.test.ts */
/// <reference lib="deno.ns" />
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { Hono } from "npm:hono@4.3.11";
import { createFleetFunction } from "./edgeKernel.ts";
import {
  maskPath,
  reportServerError,
  resetErrorReportMemory,
  scrubText,
  sendToSentry,
  withErrorReports,
} from "./reportServerError.ts";

const DSN = "https://publickey@o1.ingest.example/42";

/** Stand in for Sentry and collect what would be sent. */
async function withSentry(
  run: (sent: { url: string; body: string }[]) => Promise<void>,
  answer: () => Promise<Response> = () => Promise.resolve(new Response("{}")),
  dsn: string | null = DSN,
): Promise<void> {
  const realFetch = globalThis.fetch;
  const before = Deno.env.get("SENTRY_SERVER_DSN");
  const sent: { url: string; body: string }[] = [];
  if (dsn) Deno.env.set("SENTRY_SERVER_DSN", dsn);
  else Deno.env.delete("SENTRY_SERVER_DSN");
  globalThis.fetch = ((url: string, init: RequestInit) => {
    sent.push({ url: String(url), body: String(init.body) });
    return answer();
  }) as typeof fetch;
  resetErrorReportMemory();
  try {
    await run(sent);
  } finally {
    globalThis.fetch = realFetch;
    if (before === undefined) Deno.env.delete("SENTRY_SERVER_DSN");
    else Deno.env.set("SENTRY_SERVER_DSN", before);
  }
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

Deno.test("tokens, emails, phones, ids and query strings never leave", () => {
  const dirty = "Bearer abc.def.ghi eyJhbGciOi.eyJzdWIi.sig sb_secret_abc123 jane@roam.co +1 (876) 555-1234 " +
    "https://x.co/a?token=zzz 3f2c1a10-1111-4222-8333-444455556666 password: hunter2 api_key=qqq";
  const clean = scrubText(dirty);
  for (const secret of ["abc.def", "eyJ", "sb_secret_abc", "jane", "555", "zzz", "3f2c1a10", "hunter2", "qqq"]) {
    assertEquals(clean.includes(secret), false, `${secret} in ${clean}`);
  }
  assertEquals(scrubText("duplicate key value violates unique constraint"), "duplicate key value violates unique constraint");
  assertEquals(
    maskPath("/make-server-37f42386/trips/3f2c1a10-1111-4222-8333-444455556666/fuel/42?x=1"),
    "/make-server-37f42386/trips/:id/fuel/:id",
  );
});

Deno.test("one report per problem, then quiet", async () => {
  await withSentry(async (sent) => {
    for (let i = 0; i < 5; i++) await reportServerError(new Error("boom"), { where: "fleet-ops", path: `/x/${i}` });
    assertEquals(sent.length, 1);
    assertEquals(sent[0].url, "https://o1.ingest.example/api/42/envelope/");
    const event = JSON.parse(sent[0].body.split("\n")[2]);
    assertEquals(event.exception.values[0].value, "fleet-ops /x/:id: boom");
    await reportServerError(new Error("other"), { where: "fleet-ops", path: "/x/1" });
    assertEquals(sent.length, 2);
    for (let i = 0; i < 60; i++) await reportServerError(new Error(`kind ${"abcdefghij"[i % 10]}${"klmnopq"[i % 7]}`), { where: "x" });
    assertEquals(sent.length, 30);
  });
});

Deno.test("Sentry down or not set up never breaks the request and is said honestly", async () => {
  await withSentry(async () => {
    await reportServerError(new Error("boom"), { where: "x" });
    assertEquals((await sendToSentry({ title: "t", key: "k" })).delivered, false);
  }, () => Promise.reject(new Error("offline")));
  await withSentry(async () => {
    assertEquals(await sendToSentry({ title: "t", key: "k" }), { delivered: false, reason: "Sentry answered 429" });
  }, () => Promise.resolve(new Response("", { status: 429 })));
  await withSentry(async (sent) => {
    await reportServerError(new Error("boom"), { where: "x" });
    assertEquals((await sendToSentry({ title: "t", key: "k" })).delivered, false);
    assertEquals(sent.length, 0);
  }, undefined, null);
});

Deno.test("the kernel reports crashes and 5xx answers, not 4xx or planned maintenance", async () => {
  await withSentry(async (sent) => {
    const domain = new Hono();
    domain.get("/admin/crash", () => {
      throw new Error("db gone");
    });
    domain.get("/admin/caught", (c) => c.json({ error: "jane@roam.co has no trip" }, 500));
    domain.get("/admin/refused", (c) => c.json({ error: "no" }, 403));
    domain.get("/admin/hangup", () => {
      throw new Error("connection closed before message completed");
    });
    const app = createFleetFunction({ slug: "fleet-test", domainApp: domain, serve: false });
    assertEquals((await app.request("/fleet-test/admin/refused")).status, 403);
    assertEquals((await app.request("/fleet-test/admin/hangup")).status, 500);
    await settle();
    assertEquals(sent.length, 0);
    assertEquals((await app.request("/fleet-test/admin/crash?email=jane@roam.co")).status, 500);
    assertEquals((await app.request("/fleet-test/admin/caught")).status, 500);
    await settle();
    assertEquals(sent.length, 2);
    assertEquals(sent[0].body.includes("db gone"), true);
    assertEquals(sent.some((s) => s.body.includes("jane")), false);
  });
});

Deno.test("a cron door that crashes answers 500 and reports", async () => {
  await withSentry(async (sent) => {
    const door = withErrorReports("fleet-test-cron", () => {
      throw new Error("no upstream");
    });
    assertEquals((await door(new Request("https://x.co/fleet-test-cron", { method: "POST" }))).status, 500);
    await settle();
    assertEquals(sent.length, 1);
  });
});
