import { assert } from "jsr:@std/assert@1";
import { mailboxIsProven, signInMethods } from "./mailboxProof.ts";

Deno.test("a password sign-up with somebody else's address is not proof", () => {
  assert(!mailboxIsProven({ email: "boss@example.test", identities: [{ provider: "email", identity_data: { email: "boss@example.test" } }] }));
  assert(!mailboxIsProven({ email: "boss@example.test", identities: [{ provider: "google", identity_data: { email: "other@example.test" } }] }));
  assert(!mailboxIsProven(null));
});

Deno.test("being invited is not proof: the invite may never have been opened", () => {
  assert(!mailboxIsProven({ email: "a@example.test", invited_at: "2026-12-30T00:00:00Z" }, ["password"]));
  assert(!mailboxIsProven({ email: "a@example.test", invited_at: "2026-12-30T00:00:00Z" }));
});

Deno.test("a code sent to a phone says nothing about the mailbox", () => {
  assert(!mailboxIsProven({ email: "a@example.test", phone: "18765550100" }, ["otp"]));
});

Deno.test("the way of signing in is read from the token", () => {
  const token = (amr: unknown) => `Bearer x.${btoa(JSON.stringify({ amr }))}.y`;
  assert(signInMethods(token([{ method: "otp", timestamp: 1 }])).includes("otp"));
  assert(signInMethods(token(["password"])).includes("password"));
  assert(!signInMethods("Bearer nothing").length);
});

Deno.test("a link we emailed or a Google/Apple sign-in is", () => {
  assert(mailboxIsProven({ email: "a@example.test", invited_at: "2026-12-30T00:00:00Z" }, ["otp"]));
  assert(mailboxIsProven({ email: "a@example.test", identities: [{ provider: "google", identity_data: { email: "A@example.test" } }] }));
});
