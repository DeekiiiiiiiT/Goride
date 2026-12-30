/** One ledger for the Vehicles section: who may read and join, and which words reach the screen. */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { registerVehicleLedgerRoutes } from "./vehicle_ledger_routes.ts";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const USER = "11111111-1111-4111-8111-111111111111";
type Handler = (c: unknown) => Promise<Response>;

function ctx(role: string, body: unknown = {}, id = "") {
  return {
    get: (key: string) => key !== "rbacUser" || !role ? undefined
      : { userId: USER, id: USER, email: "s@test", resolvedRole: role, rawRole: role, organizationId: null, mfaVerified: true, aal: "aal2" },
    header: () => {},
    json: (b: unknown, status?: number) => new Response(JSON.stringify(b), { status: status ?? 200 }),
    req: {
      raw: new Request("http://test"),
      header: (n: string) => (n.toLowerCase() === "authorization" ? `Bearer x.${btoa(JSON.stringify({ aal: "aal2" }))}.y` : ""),
      query: () => "", param: () => id, json: async () => body,
    },
  };
}

function setUp(answer: { data?: unknown; error?: unknown } = { data: { cars: 1 } }) {
  const asked: Array<[string, unknown]> = [];
  const list = { select: () => list, like: () => list, order: () => list, limit: async () => ({ data: [], error: null }) };
  const db = {
    rpc: async (name: string, args: unknown) => { asked.push([name, args]); return { data: answer.data ?? null, error: answer.error ?? null }; },
    from: (table: string) => ({ ...list, upsert: async (row: unknown) => { asked.push([table, row]); return { error: answer.error ?? null }; } }),
  } as unknown as SupabaseClient;
  const routes = new Map<string, Handler>();
  const add = (verb: string) => (p: string, ...h: Handler[]) => { routes.set(`${verb} ${p.split("/vehicle-ledger/")[1]}`, h[h.length - 1]); };
  registerVehicleLedgerRoutes({ get: add("GET") as never, post: add("POST") as never }, db);
  return { asked, routes };
}

Deno.test("staff read; only the owner joins, undoes or says two cars differ", async () => {
  const { routes } = setUp();
  assertEquals([...routes.keys()], ["GET manuals", "GET counts", "GET doubles", "POST join", "POST not-same", "POST unjoin/:id"]);
  for (const [name, h] of routes) {
    const body = { keepId: A, dropId: B };
    assert([401, 403].includes((await h(ctx("fleet_owner", body, A))).status), name);
    assert([401, 403].includes((await h(ctx("", body, A))).status), name);
    const staff = (await h(ctx("platform_analyst", body, A))).status;
    if (name.startsWith("GET")) assertEquals(staff, 200, name);
    else assertEquals(staff, 403, name);
    assertEquals((await h(ctx("platform_owner", body, A))).status, 200, name);
  }
});

Deno.test("join sends the car that stays, the car that goes, and who did it", async () => {
  const { routes, asked } = setUp();
  await routes.get("POST join")!(ctx("platform_owner", { keepId: A, dropId: B }));
  assertEquals(asked, [["catalog_join_cars", { p_keep: A, p_drop: B, p_actor: USER }]]);
});

Deno.test("two real, different cars are needed", async () => {
  const { routes, asked } = setUp();
  for (const body of [null, {}, { keepId: A, dropId: A }, { keepId: A, dropId: A.toUpperCase() }, { keepId: "x", dropId: B }]) {
    assertEquals((await routes.get("POST join")!(ctx("platform_owner", body))).status, 400);
    assertEquals((await routes.get("POST not-same")!(ctx("platform_owner", body))).status, 400);
  }
  assertEquals((await routes.get("POST unjoin/:id")!(ctx("platform_owner", {}, "x"))).status, 400);
  assertEquals(asked, []);
});

Deno.test("'different' is kept once, whichever way round", async () => {
  const { routes, asked } = setUp();
  await routes.get("POST not-same")!(ctx("platform_owner", { keepId: B, dropId: A }));
  assertEquals(asked, [["catalog_not_same_car", { car_a: A, car_b: B, decided_by: USER }]]);
});

Deno.test("a message written for people is shown; a database fault is not", async () => {
  const people = setUp({ error: { code: "P0001", message: "Both cars have parts or schedules. They cannot be joined here" } });
  const res = await people.routes.get("POST join")!(ctx("platform_owner", { keepId: A, dropId: B }));
  assertEquals([res.status, (await res.json()).error], [409, "Both cars have parts or schedules. They cannot be joined here"]);
  const fault = setUp({ error: { code: "42P01", message: 'relation "x" does not exist' } });
  const bad = await fault.routes.get("GET counts")!(ctx("platform_owner"));
  assertEquals([bad.status, (await bad.json()).error], [500, "Could not count the vehicles"]);
});
