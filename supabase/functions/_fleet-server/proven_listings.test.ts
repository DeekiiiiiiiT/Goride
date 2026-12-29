import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { isProven, labelProven, provenGroups } from "./proven_listings.ts";

const row = (g: string, trust = "confirmed", route: string | null = "owner_browser") => ({ interchange_group_id: g, trust, trust_route: route });

Deno.test("proven: only a listing a page check passed, and one doubtful listing on the car is enough to say no", () => {
  const got = provenGroups([row("a"), row("a"), row("b", "confirmed", null), row("c", "needs_checking"), row("d"), row("d", "needs_checking", null)]);
  assertEquals([...got], ["a"]);
});

Deno.test("proven: the car maker's own number only", () => {
  const proven = new Set(["a"]);
  const p = { groupId: "a", brand: "Toyota", tier: 1, matchStatus: "live" };
  assertEquals(isProven(p, "TOYOTA", proven), true);
  assertEquals(isProven({ ...p, brand: "KYB", tier: 4 }, "Toyota", proven), false);
  assertEquals(isProven({ ...p, brand: "Daihatsu" }, "Toyota", proven), false);
  assertEquals(isProven({ ...p, matchStatus: "needs_checking" }, "Toyota", proven), false);
  assertEquals(isProven({ ...p, groupId: "z" }, "Toyota", proven), false);
  assertEquals(isProven({ ...p, brand: "" }, "", proven), false);
});

Deno.test("part page: proven rows say Confirmed, the rest keep their label, and no car means no change", async () => {
  let reads = 0;
  const q: Record<string, unknown> = {};
  for (const k of ["select", "eq", "order"]) q[k] = () => q;
  q.range = () => { reads++; return Promise.resolve({ data: [row("a")], error: null }); };
  const db = { from: () => q } as unknown as SupabaseClient;
  const item = (groupId: string) => ({ groupId, brand: "Toyota", tier: 1, matchStatus: "live", status: "needs_checking" });
  const body = (pickedVariantId: string | null) => ({ pickedVariantId, car: { make: "Toyota" }, plainSections: [{ items: [item("a"), item("b")] }] });
  assertEquals((await labelProven(db, body("car"))).plainSections[0].items.map((i) => i.status), ["verified", "needs_checking"]);
  assertEquals((await labelProven(db, body(null))).plainSections[0].items.map((i) => i.status), ["needs_checking", "needs_checking"]);
  assertEquals(reads, 1);
});
