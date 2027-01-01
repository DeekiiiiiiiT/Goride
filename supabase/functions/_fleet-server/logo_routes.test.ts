/**
 * Dominion → Logos (docs/plans/dominion-logos.md).
 * deno test --no-check --allow-env supabase/functions/_fleet-server/logo_routes.test.ts
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { logoAddress, MAX_LOGO_BYTES, ownKey, readLogo, registerLogoRoutes } from "./logo_routes.ts";

const OWNER = "11111111-1111-4111-8111-111111111111";
const PNG = btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52));
const PICTURE = `data:image/png;base64,${PNG}`;
const env = (values: Record<string, string>) => (name: string) => values[name];
type Handler = (c: unknown) => Promise<Response>;

function setUp(answers: Record<string, { data?: unknown; error?: { message: string; code?: string } }>) {
  Deno.env.set("PARTNERS_LOCAL_FILES", "http://host.docker.internal:5199");
  Deno.env.delete("R2_PUBLIC_BASE_URL");
  const calls: { name: string; args: Record<string, unknown> }[] = [], put: string[] = [], removed: string[] = [];
  const map = new Map<string, Handler>();
  const add = (m: string) => (path: string, ...h: unknown[]) => { map.set(`${m} ${path}`, h[h.length - 1] as Handler); };
  const supabase = { rpc: (name: string, args: Record<string, unknown>) => { calls.push({ name, args }); return Promise.resolve({ data: null, error: null, ...answers[name] }); } };
  const files = () => ({ put: (key: string) => { put.push(key); return Promise.resolve(); }, remove: (keys: string[]) => { removed.push(...keys); return Promise.resolve(); } });
  registerLogoRoutes({ get: add("GET"), post: add("POST") }, supabase as unknown as SupabaseClient, files as never);
  return { calls, put, removed, run: (route: string, role: string, body: unknown = {}) => map.get(route)!(ctx(role, body)) };
}
const ctx = (role: string, body: unknown) => ({
  get: (k: string) => (k === "rbacUser" ? { userId: OWNER, id: OWNER, resolvedRole: role, rawRole: role } : undefined),
  json: (b: unknown, status?: number) => new Response(JSON.stringify(b), { status: status ?? 200 }),
  req: { header: () => `Bearer x.${btoa(JSON.stringify({ aal: "aal2" }))}.y`, json: () => Promise.resolve(body), query: () => "", param: () => "" },
});
const SAVE = "POST /make-server-37f42386/admin/catalog/logos", LIST = "GET /make-server-37f42386/admin/catalog/logos", APPS = "GET /make-server-37f42386/catalog/v1/logos";

Deno.test("a stored logo becomes a web address", () => {
  const live = env({ R2_PUBLIC_BASE_URL: "https://media.test" });
  assertEquals(logoAddress("catalogue/logos/platform/a.png", live), "https://media.test/catalogue/logos/platform/a.png");
  assertEquals(logoAddress("https://media.test/plug/brands/b.jpg", live), "https://media.test/plug/brands/b.jpg");
  assertEquals(logoAddress("  ", live), null);
  assertEquals(logoAddress("a.png", env({})), null);
});

Deno.test("only our own logo files are ever deleted", () => {
  assertEquals(ownKey("https://media.test/catalogue/logos/platform/a.png"), "catalogue/logos/platform/a.png");
  assertEquals(ownKey("http://127.0.0.1:5199/roam-public/plug/brands/b.jpg"), "plug/brands/b.jpg");
  assertEquals(ownKey("catalogue/logos/platform/a.png"), "catalogue/logos/platform/a.png");
  assertEquals(ownKey("https://media.test/catalogue/cars/a.png"), null);
  assertEquals(ownKey("catalogue/logos/platform/../../cars/a.png"), null);
  assertEquals(ownKey(null), null);
  for (const typedWrong of ["https://example.com/a%zz.png", "https://["]) assertEquals(ownKey(typedWrong), null);
});

Deno.test("only a real PNG of a fair size is taken", () => {
  assert(readLogo(PICTURE) instanceof Uint8Array);
  for (const bad of [undefined, 5, "", "data:image/svg+xml;base64,AAAA", "data:image/png;base64,<script>", `data:image/png;base64,${btoa("<html></html>")}`, `data:image/png;base64,${"A".repeat(MAX_LOGO_BYTES * 2)}`]) {
    assertEquals(typeof readLogo(bad), "string");
  }
});

Deno.test("saving puts the file, saves it, then deletes the old one", async () => {
  const t = setUp({ company_logo_save: { data: { was: "catalogue/logos/platform/old.png" } } });
  const res = await t.run(SAVE, "platform_owner", { group: "bank", id: "b1", picture: PICTURE });
  assertEquals(res.status, 200);
  assertEquals(t.put.length, 1);
  assertEquals(t.calls[0].args.p_key, t.put[0]);
  assertEquals((await res.json()).logo, t.calls[0].args.p_url);
  assertEquals(t.removed, ["catalogue/logos/platform/old.png"]);
});

Deno.test("a save that fails leaves the old logo and no stray file", async () => {
  const t = setUp({ company_logo_save: { error: { message: "That company was not found", code: "P0002" } } });
  assertEquals((await t.run(SAVE, "platform_owner", { group: "bank", id: "b1", picture: PICTURE })).status, 404);
  assertEquals(t.removed, t.put);
});

Deno.test("a saved logo's new file is never deleted", async () => {
  const wrongOld = setUp({ company_logo_save: { data: { was: "https://example.com/a%zz.png" } } });
  assertEquals((await wrongOld.run(SAVE, "platform_owner", { group: "bank", id: "b1", picture: PICTURE })).status, 200);
  assertEquals(wrongOld.removed, []);
  const lostAnswer = setUp({ company_logo_save: { error: { message: "fetch failed" } } });
  assertEquals((await lostAnswer.run(SAVE, "platform_owner", { group: "bank", id: "b1", picture: PICTURE })).status, 500);
  assertEquals(lostAnswer.removed, []);
});

Deno.test("taking a logo away saves nothing new", async () => {
  const t = setUp({ company_logo_save: { data: { was: "catalogue/logos/platform/old.png" } } });
  const res = await t.run(SAVE, "platform_owner", { group: "car_maker", id: "Toyota", picture: null });
  assertEquals((await res.json()).logo, null);
  assertEquals(t.put, []);
  assertEquals(t.removed, ["catalogue/logos/platform/old.png"]);
});

Deno.test("no picture is not the same as taking it away", async () => {
  const t = setUp({});
  assertEquals((await t.run(SAVE, "platform_owner", { group: "car_maker", id: "Toyota" })).status, 422);
  assertEquals(t.calls, []);
});

Deno.test("only the owner saves, staff can look, fleets can do neither", async () => {
  const t = setUp({ company_logo_list: { data: [] } });
  for (const role of ["platform_analyst", "fleet_owner", "driver"]) assertEquals((await t.run(SAVE, role, { group: "bank", id: "b1", picture: PICTURE })).status, 403, role);
  assertEquals(t.put, []);
  assertEquals((await t.run(LIST, "platform_analyst")).status, 200);
  assertEquals((await t.run(LIST, "fleet_owner")).status, 403);
});

Deno.test("the apps get only companies with a logo, and no counts or ids", async () => {
  const t = setUp({ company_logo_list: { data: [
    { group: "bank", id: "1", name: "NCB", aliases: [], logo: null, uses: 4 },
    { group: "bank", id: "2", name: "Scotiabank", aliases: ["BNS"], logo: "https://media.test/s.png", uses: 9 },
  ] } });
  assertEquals((await (await t.run(APPS, "driver")).json()).items, [{ group: "bank", name: "Scotiabank", aliases: ["BNS"], logo: "https://media.test/s.png" }]);
});
