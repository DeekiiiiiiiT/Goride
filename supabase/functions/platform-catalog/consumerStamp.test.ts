import { assertEquals } from "jsr:@std/assert@1";
import { consumerStamp } from "./consumerStamp.ts";

Deno.test("a hundred reads write once; again five minutes later, or after a failed write", async () => {
  let now = 1_000_000_000_000, down = false; const saved: string[][] = [];
  const stamp = consumerStamp((app, at, before) => { if (down) return Promise.reject(new Error("no")); saved.push([app, at, before]); return Promise.resolve(); }, () => now);
  await Promise.all(Array.from({ length: 100 }, () => stamp("plug"))); await stamp("fleet");
  assertEquals(saved.map((s) => s[0]), ["plug", "fleet"]); assertEquals(Date.parse(saved[0][1]) - Date.parse(saved[0][2]), 300_000);
  now += 299_999; assertEquals(await stamp("plug"), false); now += 1; assertEquals(await stamp("plug"), true);
  now += 300_000; down = true; assertEquals(await stamp("plug"), false); down = false; assertEquals(await stamp("plug"), true);
});
