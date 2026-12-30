import { assertEquals } from "jsr:@std/assert@1";
import { PLAIN_SERVER_ERROR, plainErrorBody, plainServerError } from "./plainServerError.ts";

Deno.test("database words are replaced, the code stays", () => {
  for (const said of [
    'duplicate key value violates unique constraint "trips_pkey"',
    'relation "fleet.secret_table" does not exist',
    "permission denied for table bank_accounts",
    'invalid input syntax for type uuid: "x"',
    'null value in column "org_id" of relation "x" violates not-null constraint',
    "Could not find the 'nope' column of 'drivers' in the schema cache",
    "canceling statement due to statement timeout",
  ]) {
    assertEquals(plainErrorBody({ error: said, code: "X", details: "Key (id)=(1)" }), { error: PLAIN_SERVER_ERROR, code: "X" }, said);
  }
});

Deno.test("our own sentences are left alone", () => {
  for (const ours of ["Week is closed", "That driver isn't in your company.", "An invite is already waiting for this email.", "File too large"]) {
    assertEquals(plainErrorBody({ error: ours, details: ["a"] }), null, ours);
  }
  assertEquals(plainErrorBody([1]), null);
});

Deno.test("status and headers survive; good answers and other files are not read", async () => {
  const bad = await plainServerError(Response.json({ error: "PGRST116 no rows" }, { status: 500, headers: { "X-Request-Id": "r1" } }));
  assertEquals([bad?.res.status, bad?.res.headers.get("X-Request-Id"), await bad?.res.json()], [500, "r1", { error: PLAIN_SERVER_ERROR }]);
  assertEquals(await plainServerError(Response.json({ error: "duplicate key value" })), null);
  assertEquals(await plainServerError(new Response("duplicate key value", { status: 500 })), null);
});
