import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { countryAt } from "./country.ts";

const db = (answer: unknown, error: { message: string } | null = null) => {
  const asked: unknown[] = [];
  return { asked, schema: (_: string) => ({ rpc: async (_fn: string, args: Record<string, unknown>) => { asked.push(args); return { data: answer, error }; } }) };
};

Deno.test("a missing or impossible pin is in no country, and the database isn't asked", async () => {
  const sb = db("JM");
  for (const [lat, lng] of [["", ""], [null, -76.8], [undefined, undefined], ["x", 1], [91, 0], [0, 181]]) assertEquals(await countryAt(sb, lat, lng), null);
  assertEquals(sb.asked.length, 0);
});

Deno.test("a real pin gets the database's answer; a failed check is an error, never 'no country'", async () => {
  assertEquals(await countryAt(db("JM"), "18.0179", -76.8099), "JM");
  assertEquals(await countryAt(db(null), 0, 0), null);
  await assertRejects(() => countryAt(db(null, { message: "down" }), 18, -77), Error, "down");
});
