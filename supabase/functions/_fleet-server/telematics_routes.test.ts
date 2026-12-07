import { assertEquals } from "jsr:@std/assert@1";
import { telematicsRangeError } from "./telematics_routes.ts";

Deno.test("range: a week is fine", () => {
  assertEquals(telematicsRangeError("2026-12-01", "2026-12-07"), null);
});

Deno.test("range: bad dates, backwards, or too long refused", () => {
  assertEquals(telematicsRangeError("1 Dec", "2026-12-07") !== null, true);
  assertEquals(telematicsRangeError("2026-12-07", "2026-12-01") !== null, true);
  assertEquals(telematicsRangeError("2026-01-01", "2026-12-31") !== null, true);
});

import { readTrackingServer, resetNowCache } from "./telematics_routes.ts";

Deno.test("now: no reader secret → not set up, no call made", async () => {
  resetNowCache();
  Deno.env.delete("ROAM_TRACKING_READER");
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (() => { calls += 1; return Promise.reject(new Error("no")); }) as typeof fetch;
  try {
    const r = await readTrackingServer();
    assertEquals("error" in r && r.code, "TRACKING_NOT_SET_UP");
    assertEquals(calls, 0);
  } finally {
    globalThis.fetch = real;
  }
});

Deno.test("now: tracking server down → plain 503", async () => {
  resetNowCache();
  Deno.env.set("ROAM_TRACKING_READER", "reader@test.co:pw");
  const real = globalThis.fetch;
  globalThis.fetch = (() => Promise.reject(new TypeError("connection refused"))) as typeof fetch;
  try {
    const r = await readTrackingServer();
    assertEquals("error" in r && r.code, "TRACKING_SERVER_DOWN");
  } finally {
    globalThis.fetch = real;
    Deno.env.delete("ROAM_TRACKING_READER");
  }
});

Deno.test("now: ten reads in 30 s make one pair of calls (cache)", async () => {
  resetNowCache();
  Deno.env.set("ROAM_TRACKING_READER", "reader@test.co:pw");
  const real = globalThis.fetch;
  const seen: string[] = [];
  globalThis.fetch = ((url: string | URL, init?: RequestInit) => {
    seen.push(String(url));
    assertEquals((init?.headers as Record<string, string>).Authorization, `Basic ${btoa("reader@test.co:pw")}`);
    const body = String(url).endsWith("/api/devices") ? [{ id: 1, uniqueId: "60918244" }] : [];
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  }) as typeof fetch;
  try {
    for (let i = 0; i < 10; i++) {
      const r = await readTrackingServer();
      assertEquals("devices" in r && r.devices.length, 1);
    }
    assertEquals(seen.length, 2);
  } finally {
    globalThis.fetch = real;
    Deno.env.delete("ROAM_TRACKING_READER");
    resetNowCache();
  }
});
