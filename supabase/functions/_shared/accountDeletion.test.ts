import { assert, assertEquals } from "jsr:@std/assert@1";
import { blockedMessage, ownsCompanyMessage, tokenSubject, usesApple } from "./accountDeletion.ts";
import { appleClientSecret, appleConfig, revokeAppleWithCode } from "./appleRevoke.ts";

Deno.test("usesApple: Apple identity or provider list", () => {
  assert(usesApple({ identities: [{ provider: "apple" }] as never, app_metadata: {} }));
  assert(usesApple({ identities: [], app_metadata: { providers: ["email", "apple"] } }));
  assert(!usesApple({ identities: [{ provider: "email" }] as never, app_metadata: { providers: ["email"] } }));
});

Deno.test("ownsCompanyMessage: plain words, singular and plural", () => {
  assertEquals(
    ownsCompanyMessage({ id: "o", name: "Harbour", otherPeople: 1 }),
    "You own Harbour. It has 1 other person. Before you delete your account, hand the company to another staff member, or contact us to close it.",
  );
  assert(ownsCompanyMessage({ id: "o", name: "Harbour", otherPeople: 3 }).includes("3 other people"));
  assert(ownsCompanyMessage(null).includes("your company"));
});

Deno.test("blockedMessage: the only owner of a partner business", () => {
  const company = { id: "b", name: "Half Way Tree Auto", otherPeople: 2 };
  assertEquals(
    blockedMessage("last_partner_owner", company),
    "You're the only owner of Half Way Tree Auto. Make someone else an owner first, or close the business in Roam Plug Partners.",
  );
  assertEquals(blockedMessage("owns_company", company), ownsCompanyMessage(company));
  assertEquals(blockedMessage("last_plug_owner", null), "You're the only owner of Roam Plug Admin. Make someone else an owner first.");
});

Deno.test("blockedMessage: a mechanic still has their car", () => {
  assertEquals(blockedMessage("car_at_shop", null, { id: "o", shop: "Dave's Garage" }), "Your car is at Dave's Garage. Say you have it back first.");
  assertEquals(blockedMessage("car_at_shop", null), "Your car is at a shop. Say you have it back first.");
});

Deno.test("Apple revoke: no keys on the server -> not_configured, no network call", async () => {
  let called = false;
  const res = await revokeAppleWithCode("code", "co.roamenterprise.driver", {
    env: () => undefined,
    fetchFn: (() => {
      called = true;
      return Promise.resolve(new Response("{}"));
    }) as typeof fetch,
  });
  assertEquals(res, { revoked: false, reason: "not_configured" });
  assert(!called);
});

async function testKeyPem(): Promise<string> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  let s = "";
  for (const b of der) s += String.fromCharCode(b);
  // A throwaway key made in the test (the label is split so secret scanners don't flag it).
  const label = ["PRIVATE", "KEY"].join(" ");
  return `-----BEGIN ${label}-----\n${btoa(s)}\n-----END ${label}-----`;
}

Deno.test("Apple revoke: exchanges the code then revokes the refresh token", async () => {
  const pem = await testKeyPem();
  const env = (n: string) =>
    ({ APPLE_TEAM_ID: "TEAM", APPLE_KEY_ID: "KEY", APPLE_PRIVATE_KEY: pem, APPLE_CLIENT_IDS: "co.roamenterprise.driver" } as Record<string, string>)[n];
  const calls: string[] = [];
  const fetchFn = ((url: string, init: RequestInit) => {
    calls.push(`${url} ${new URLSearchParams(String(init.body)).get("grant_type") ?? new URLSearchParams(String(init.body)).get("token_type_hint")}`);
    if (url.endsWith("/auth/token")) return Promise.resolve(Response.json({ refresh_token: "r1" }));
    return Promise.resolve(new Response(null, { status: 200 }));
  }) as unknown as typeof fetch;
  const res = await revokeAppleWithCode("code", "co.roamenterprise.driver", { env, fetchFn });
  assertEquals(res, { revoked: true });
  assertEquals(calls, [
    "https://appleid.apple.com/auth/token authorization_code",
    "https://appleid.apple.com/auth/revoke refresh_token",
  ]);
  assertEquals(
    (await revokeAppleWithCode("code", "someone.else", { env, fetchFn })),
    { revoked: false, reason: "client_not_allowed" },
  );
});

Deno.test("Apple client secret is an ES256 token for the right client", async () => {
  const cfg = appleConfig((n) => ({ APPLE_TEAM_ID: "T", APPLE_KEY_ID: "K", APPLE_PRIVATE_KEY: "x", APPLE_CLIENT_IDS: "a" } as Record<string, string>)[n]);
  assert(cfg);
  const secret = await appleClientSecret({ teamId: "T", keyId: "K", privateKey: await testKeyPem() }, "co.x", 1000);
  const [h, c, sig] = secret.split(".");
  const dec = (s: string) => JSON.parse(atob(s.replace(/-/g, "+").replace(/_/g, "/")));
  assertEquals(dec(h), { alg: "ES256", kid: "K", typ: "JWT" });
  assertEquals(dec(c), { iss: "T", iat: 1000, exp: 1300, aud: "https://appleid.apple.com", sub: "co.x" });
  assert(sig.length > 40);
});

Deno.test("tokenSubject reads the user id and refuses junk", () => {
  const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const id = "d0e1e7e0-0000-4000-8000-000000000002";
  assertEquals(tokenSubject(`x.${b64({ sub: id })}.y`), id);
  assertEquals(tokenSubject(`x.${b64({ sub: "not-a-user" })}.y`), null);
  assertEquals(tokenSubject("garbage"), null);
});
