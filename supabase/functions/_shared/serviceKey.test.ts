import { assertEquals } from "jsr:@std/assert@1";
import { isLocalSupabaseStack, serviceKey } from "./serviceKey.ts";

function withEnv(vars: Record<string, string | undefined>, fn: () => void) {
  const before: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(vars)) {
    before[k] = Deno.env.get(k);
    if (v === undefined) Deno.env.delete(k);
    else Deno.env.set(k, v);
  }
  try {
    fn();
  } finally {
    for (const [k, v] of Object.entries(before)) {
      if (v === undefined) Deno.env.delete(k);
      else Deno.env.set(k, v);
    }
  }
}

Deno.test("hosted project never falls back to the legacy service-role key", () => {
  withEnv({
    SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co",
    SUPABASE_SECRET_KEYS: undefined,
    SUPABASE_SERVICE_ROLE_KEY: "legacy-jwt",
  }, () => {
    assertEquals(isLocalSupabaseStack(), false);
    assertEquals(serviceKey(), "");
  });
});

Deno.test("local test copy uses the local CLI key when SUPABASE_SECRET_KEYS is absent", () => {
  withEnv({
    SUPABASE_URL: "http://kong:8000",
    SUPABASE_SECRET_KEYS: undefined,
    SUPABASE_SERVICE_ROLE_KEY: "local-demo-key",
  }, () => {
    assertEquals(isLocalSupabaseStack(), true);
    assertEquals(serviceKey(), "local-demo-key");
  });
});

Deno.test("SUPABASE_SECRET_KEYS still wins on the local stack", () => {
  withEnv({
    SUPABASE_URL: "http://127.0.0.1:54321",
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: "sb_secret_local" }),
    SUPABASE_SERVICE_ROLE_KEY: "local-demo-key",
  }, () => {
    assertEquals(serviceKey(), "sb_secret_local");
  });
});

Deno.test("a look-alike hosted name is not treated as local", () => {
  withEnv({
    SUPABASE_URL: "https://kong.example.com",
    SUPABASE_SECRET_KEYS: undefined,
    SUPABASE_SERVICE_ROLE_KEY: "legacy-jwt",
  }, () => {
    assertEquals(isLocalSupabaseStack(), false);
    assertEquals(serviceKey(), "");
  });
});
