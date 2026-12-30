/** Data quality: who may look and change, what is refused before the database, and which words reach the screen. */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { registerVehicleQualityRoutes } from "./vehicle_quality_routes.ts";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER = "11111111-1111-4111-8111-111111111111";
type Handler = (c: unknown) => Promise<Response>;

function ctx(role: string, body: unknown = {}, query: Record<string, string> = {}) {
  return {
    get: (key: string) => key !== "rbacUser" || !role ? undefined
      : { userId: USER, id: USER, email: "s@test", resolvedRole: role, rawRole: role, organizationId: null, mfaVerified: true, aal: "aal2" },
    header: () => {},
    json: (b: unknown, status?: number) => new Response(JSON.stringify(b), { status: status ?? 200 }),
    req: {
      raw: new Request("http://test"),
      header: (n: string) => (n.toLowerCase() === "authorization" ? `Bearer x.${btoa(JSON.stringify({ aal: "aal2" }))}.y` : ""),
      query: (k: string) => query[k], param: () => "", json: async () => body,
    },
  };
}
function setUp(answer: { data?: unknown; error?: unknown } = { data: [] }) {
  const asked: Array<[string, unknown]> = [];
  const result = { data: answer.data ?? null, error: answer.error ?? null };
  const list: Record<string, unknown> = { then: (done: (r: unknown) => void) => done(result) };
  for (const step of ["select", "eq", "gte", "order", "limit"]) list[step] = () => list;
  const db = {
    rpc: async (name: string, args: unknown) => { asked.push([name, args]); return result; },
    from: (table: string) => { asked.push([table, null]); return list; },
  } as unknown as SupabaseClient;
  const routes = new Map<string, Handler>();
  const add = (verb: string) => (p: string, ...h: Handler[]) => { routes.set(`${verb} ${p.split("/vehicle-quality/")[1]}`, h[h.length - 1]); };
  registerVehicleQualityRoutes({ get: add("GET") as never, post: add("POST") as never }, db);
  return { asked, routes };
}

Deno.test("staff look; only the owner changes anything", async () => {
  const { routes, asked } = setUp();
  assertEquals([...routes.keys()], ["GET overview", "GET fits", "GET gone", "GET gap", "GET in-use", "GET makers",
    "POST fits/confirm", "POST gone/remove", "POST undo", "POST makers/retry"]);
  for (const [name, handler] of routes) {
    const body = { ids: [A], make: "Kia" };
    const query = { gap: "manual" };
    assertEquals((await handler(ctx("", body, query))).status >= 401, true, `${name} signed out`);
    assertEquals((await handler(ctx("driver", body, query))).status, 403, `${name} driver`);
    const before = asked.length;
    assertEquals((await handler(ctx("platform_support", body, query))).status, name.startsWith("GET") ? 200 : 403, `${name} staff`);
    assertEquals(asked.length > before, name.startsWith("GET"), `${name}: a refused change never reaches the database`);
    assertEquals((await handler(ctx("platform_owner", body, query))).status, 200, `${name} owner`);
  }
});

Deno.test("bad lists are refused before the database", async () => {
  const { routes, asked } = setUp();
  for (const ids of [undefined, [], ["x"], "all", [A, null], Array.from({ length: 5001 }, () => A)]) {
    for (const path of ["POST fits/confirm", "POST gone/remove", "POST undo"]) assertEquals((await routes.get(path)!(ctx("platform_owner", { ids }))).status, 400);
  }
  assertEquals((await routes.get("POST fits/confirm")!(ctx("platform_owner", { ids: [A], note: { a: 1 } }))).status, 400);
  assertEquals((await routes.get("POST makers/retry")!(ctx("platform_owner", {}))).status, 400);
  assertEquals((await routes.get("GET gap")!(ctx("platform_owner", {}, { gap: "everything" }))).status, 400);
  assertEquals(asked, []);
});

Deno.test("Undo takes all the fits of a big removal; too many at once is said in words", async () => {
  const { routes } = setUp({ data: { done: 501 } });
  const ids = Array.from({ length: 501 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
  assertEquals((await routes.get("POST undo")!(ctx("platform_owner", { ids }))).status, 200);
  const refused = await routes.get("POST gone/remove")!(ctx("platform_owner", { ids }));
  assertEquals([refused.status, (await refused.json()).error], [400, "That is too many at once"]);
});

Deno.test("the actor is the person signed in, and a repeated id is sent once", async () => {
  const { routes, asked } = setUp({ data: { done: 1, ids: [A] } });
  await routes.get("POST fits/confirm")!(ctx("platform_owner", { ids: [A, A.toUpperCase()], note: "", actor: "someone else" }));
  assertEquals(asked, [["admin_check_fits", { p_ids: [A], p_note: "", p_actor: USER }]]);
  asked.length = 0;
  await routes.get("GET gap")!(ctx("platform_support", {}, { gap: "frame", make: " Kia " }));
  assertEquals(asked, [["vehicle_quality_gap", { p_gap: "frame", p_make: "Kia" }]]);
});

Deno.test("the database's own words reach the screen, a technical error never does", async () => {
  const known = await setUp({ error: { code: "P0001", message: "That maker is up to date." } }).routes.get("POST makers/retry")!(ctx("platform_owner", { make: "Kia" }));
  assertEquals([known.status, await known.json()], [409, { error: "That maker is up to date." }]);
  const odd = await setUp({ error: { code: "42P01", message: 'relation "x" does not exist' } }).routes.get("GET overview")!(ctx("platform_owner"));
  const text = await odd.text();
  assertEquals(odd.status, 500);
  assert(!text.includes("relation") && text.includes("Could not check the car data"));
});
