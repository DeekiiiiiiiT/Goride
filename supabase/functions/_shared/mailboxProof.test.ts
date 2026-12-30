import { assert } from "jsr:@std/assert@1";
import { mailboxIsProven } from "./mailboxProof.ts";

Deno.test("a password sign-up with somebody else's address is not proof", () => {
  assert(!mailboxIsProven({ email: "boss@example.test", identities: [{ provider: "email", identity_data: { email: "boss@example.test" } }] }));
  assert(!mailboxIsProven({ email: "boss@example.test", identities: [{ provider: "google", identity_data: { email: "other@example.test" } }] }));
  assert(!mailboxIsProven(null));
});

Deno.test("our invite email or a Google/Apple sign-in is", () => {
  assert(mailboxIsProven({ email: "a@example.test", invited_at: "2026-12-30T00:00:00Z" }));
  assert(mailboxIsProven({ email: "a@example.test", identities: [{ provider: "google", identity_data: { email: "A@example.test" } }] }));
});
