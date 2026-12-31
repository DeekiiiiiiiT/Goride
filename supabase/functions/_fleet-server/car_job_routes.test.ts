/** Pending catalog jobs: who may look and change, what is refused before the database, and what a refusal says. */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { registerCarJobRoutes } from "./car_job_routes.ts";
import { withPrivacyGuard } from "./research_privacy.ts";

const CAR = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BOOK = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const USER = "11111111-1111-4111-8111-111111111111";
type Handler = (c: unknown) => Promise<Response>;

function ctx(role: string, { body = {}, query = {}, params = {} }: { body?: unknown; query?: Record<string, string>; params?: Record<string, string> } = {}) {
  return {
    get: (key: string) => key !== "rbacUser" || !role ? undefined
      : { userId: USER, email: "s@test", resolvedRole: role, rawRole: role, organizationId: null, mfaVerified: true, aal: "aal2" },
    header: () => {},
    json: (b: unknown, status?: number) => new Response(JSON.stringify(b), { status: status ?? 200 }),
    req: {
      raw: new Request("http://test"),
      header: (n: string) => (n.toLowerCase() === "authorization" ? `Bearer x.${btoa(JSON.stringify({ aal: "aal2" }))}.y` : ""),
      query: (k: string) => query[k], param: (k: string) => params[k] ?? "", json: () => Promise.resolve(body),
    },
  };
}
function setUp(answer: { data?: unknown; error?: unknown } = { data: { ok: true } }) {
  const asked: Array<[string, unknown]> = [];
  const db = { rpc: (name: string, args: unknown) => { asked.push([name, args]); return Promise.resolve({ data: answer.data ?? null, error: answer.error ?? null }); } } as unknown as SupabaseClient;
  const routes = new Map<string, Handler>();
  const add = (verb: string) => (p: string, ...h: Handler[]) => { routes.set(`${verb} ${p.split("/admin/car-jobs")[1] || "/"}`, h[h.length - 1]); };
  registerCarJobRoutes(withPrivacyGuard({ get: add("GET"), post: add("POST"), delete: add("DELETE") }) as never, db);
  return { asked, routes };
}
const GOOD = { body: { carId: CAR, reason: "The manual says so" }, params: { id: CAR, manual: BOOK, what: "schedule", part: "FILT-OF" } };

Deno.test("staff look; whoever may change the catalogue changes", async () => {
  const { routes, asked } = setUp();
  assertEquals([...routes.keys()], ["GET /", "GET /count", "GET /:id", "GET /:id/book/:manual", "POST /", "POST /:id/gaps/:what", "DELETE /:id/gaps/:what", "POST /:id/not-on-car/:part", "DELETE /:id/not-on-car/:part"]);
  for (const [name, handler] of routes) {
    assert((await handler(ctx("", GOOD))).status >= 401, `${name} signed out`);
    assertEquals((await handler(ctx("driver", GOOD))).status, 403, `${name} driver`);
    const before = asked.length;
    assertEquals((await handler(ctx("platform_analyst", GOOD))).status, name.startsWith("GET") ? 200 : 403, `${name} analyst`);
    assertEquals(asked.length > before, name.startsWith("GET"), `${name}: a refused change never reaches the database`);
    for (const role of ["platform_support", "platform_owner"]) assertEquals((await handler(ctx(role, GOOD))).status, 200, `${name} ${role}`);
  }
});

Deno.test("every change saves who made it", async () => {
  const { routes, asked } = setUp();
  for (const [name, handler] of routes) if (!name.startsWith("GET")) await handler(ctx("platform_owner", GOOD));
  assertEquals(asked, [
    ["start_car_job", { p_car: CAR, p_actor: USER }],
    ["close_car_job_gap", { p_car: CAR, p_what: "schedule", p_actor: USER }],
    ["open_car_job_gap", { p_car: CAR, p_what: "schedule", p_actor: USER }],
    ["set_part_not_on_car", { p_car: CAR, p_part: "FILT-OF", p_reason: "The manual says so", p_actor: USER }],
    ["unset_part_not_on_car", { p_car: CAR, p_part: "FILT-OF", p_all: false, p_actor: USER }],
  ]);
});

Deno.test("a bad car, book, list or part is refused before the database", async () => {
  const { routes, asked } = setUp();
  for (const [name, handler] of routes) {
    if (name === "GET /count") continue;
    const bad = { body: { carId: "x" }, query: { list: "everything" }, params: { id: "x", manual: "x", what: "a b", part: "'; drop" } };
    assertEquals((await handler(ctx("platform_owner", bad))).status, 400, name);
  }
  assertEquals(asked, []);
});

Deno.test("a refusal is said in words, and what went wrong inside stays in the log", async () => {
  const no = await setUp({ data: { refused: "listed" } }).routes.get("POST /:id/not-on-car/:part")!(ctx("platform_owner", GOOD));
  assertEquals([no.status, (await no.json()).code], [409, "listed"]);
  const gone = await setUp({ data: null }).routes.get("GET /:id")!(ctx("platform_owner", GOOD));
  assertEquals([gone.status, (await gone.json()).code], [404, "no_car"]);
  const broke = await setUp({ error: { code: "42P01", message: "relation secret does not exist" } }).routes.get("GET /")!(ctx("platform_owner", GOOD));
  assertEquals([broke.status, await broke.json()], [500, { error: "Could not read the cars" }]);
});
