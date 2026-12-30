import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { assertCatalogStaffReadResponse, assertCatalogWriteResponse } from "./catalog_access.ts";
import { registerCatalogRoutes } from "./catalog_routes.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { Context } from "npm:hono@4.3.11";

const MFA2_AUTH = `Bearer xx.${btoa(JSON.stringify({ aal: "aal2" }))}.sig`;

function mockContext(role: string): Context {
  return {
    get: (key: string) =>
      key === "rbacUser"
        ? { resolvedRole: role, rawRole: role, userId: "u1", organizationId: "org-1" }
        : undefined,
    req: { header: (name: string) => (name === "Authorization" ? MFA2_AUTH : "") },
    json: (body: unknown, status = 200) => new Response(JSON.stringify(body), { status }),
  } as unknown as Context;
}

Deno.test("vehicle catalog GET allows platform_analyst (staff read)", () => {
  assertEquals(assertCatalogStaffReadResponse(mockContext("platform_analyst")), null);
});

Deno.test("catalog admin writes block platform_analyst (catalog.write)", () => {
  const denied = assertCatalogWriteResponse(mockContext("platform_analyst"));
  assertEquals(denied?.status, 403);
});

Deno.test("catalog admin writes allow platform_support", () => {
  assertEquals(assertCatalogWriteResponse(mockContext("platform_support")), null);
});

Deno.test("only the owner saves a sister family", async () => {
  let save: ((c: Context) => Promise<Response>) | undefined;
  let saved = 0;
  const none = () => {};
  const post = (path: string, ...handlers: unknown[]) => { if (path.endsWith("/admin/catalog/body-families")) save = handlers.at(-1) as typeof save; };
  const supabase = { rpc: () => { saved += 1; return Promise.resolve({ data: {}, error: null }); } } as unknown as SupabaseClient;
  registerCatalogRoutes({ get: none, post, patch: none, delete: none, put: none } as never, supabase);
  const as = (role: string) => {
    const c = mockContext(role) as unknown as { req: Record<string, unknown> };
    c.req.json = () => Promise.resolve({ action: "rename" });
    return save!(Object.assign(c, { header: none }) as unknown as Context);
  };
  assertEquals((await as("platform_support")).status, 403);
  assertEquals((await as("platform_analyst")).status, 403);
  assertEquals(saved, 0);
  assertEquals((await as("platform_owner")).status, 200);
  assertEquals(saved, 1);
});
