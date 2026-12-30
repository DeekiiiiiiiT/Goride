/// <reference lib="deno.ns" />
import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { osrmMatchUrl } from "./osrm_match_url.ts";
import { fetchWithTimeout } from "../_shared/fetchWithTimeout.ts";

Deno.test("the map-matching server gets rounded points and no real clock time", () => {
  const url = osrmMatchUrl([
    { lat: 18.012345678, lon: -76.798765432, timestamp: 1_798_600_000_123, driverId: "d1" } as never,
    { lat: "18.02", lon: "-76.8", timestamp: 1_798_600_005_999 },
  ]);
  assertStringIncludes(url, "/driving/-76.79877,18.01235;-76.8,18.02?");
  assertStringIncludes(url, "timestamps=0;5&radiuses=60;60");
  assertEquals(/17986|d1/.test(url), false);
});

Deno.test("an outside service that never answers is given up on", async () => {
  let release = () => {};
  const held = new Promise<Response>((resolve) => (release = () => resolve(new Response("late"))));
  const server = Deno.serve({ port: 0, onListen: () => {} }, () => held);
  const started = Date.now();
  let failed = false;
  try {
    await fetchWithTimeout(`http://localhost:${server.addr.port}/`, { timeoutMs: 150 });
  } catch {
    failed = true;
  }
  assertEquals(failed, true);
  assertEquals(Date.now() - started < 3000, true);
  release();
  await server.shutdown();
});

Deno.test("the outside calls that used to wait forever all have a time limit", async () => {
  for (const name of ["catalog_research_gemini.ts", "recon_worker_google.ts"]) {
    const source = await Deno.readTextFile(new URL(`./${name}`, import.meta.url));
    assertEquals(/await fetch\(/.test(source), false, name);
  }
});
