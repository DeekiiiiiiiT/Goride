import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { lookAlikePairs, nameWords, pairKey } from "./maintenance_jobs_lookalike.ts";

const J = (id: string, name: string, groupId: string) => ({ id, name, groupId });
const jobs = [
  J("1", "Air cleaner element", "fil"),
  J("2", "Engine Air Filter", "fil"),
  J("3", "Engine oil", "eng"),
  J("4", "Engine oil (top-up)", "flu"),
  J("5", "Fluids (Washer / Coolant)", "flu"),
  J("6", "Washer fluid", "flu"),
  J("7", "Spark Plugs", "eng"),
  J("8", "Spark Plug Wires", "eng"),
  J("9", "Oil Pan Gasket", "eng"),
  J("10", "Air cleaner housing", "eng"),
];

Deno.test("look-alike pairs: same words, bracket twins and combined jobs", () => {
  const keys = lookAlikePairs(jobs, new Set()).map((p) => pairKey(p.aId, p.bId)).sort();
  assertEquals(keys, [pairKey("1", "2"), pairKey("3", "4"), pairKey("5", "6")].sort());
});

Deno.test("look-alike pairs leave out dismissed pairs", () => {
  const keys = lookAlikePairs(jobs, new Set([pairKey("2", "1")])).map((p) => pairKey(p.aId, p.bId));
  assertEquals(keys.includes(pairKey("1", "2")), false);
  assertEquals(keys.length, 2);
});

Deno.test("plural 'fluids' is dropped like 'fluid'", () => {
  assertEquals([...nameWords("Brake fluids")], ["brake"]);
});
