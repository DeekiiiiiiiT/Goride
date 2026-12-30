/** The two public servers as they really start, with a pretend sign-in service and database: are the limits and doors on the right addresses?
 *  Run with --no-check: other people's files behind these two aren't typed tightly enough. */
import { assert, assertEquals } from "jsr:@std/assert@1";

type Row = Record<string, unknown>;
type Handler = (req: Request) => Response | Promise<Response>;
const asked: { method: string; path: string; query: string; body: string }[] = [];
let answer: (path: string, method: string) => unknown = () => [];
class Broken { constructor(readonly status: number, readonly body: Row) {} }

const env: Record<string, string> = { SUPABASE_URL: "https://stack.test", SUPABASE_SERVICE_ROLE_KEY: "service", SUPABASE_SECRET_KEYS: '{"default":"service"}', SUPABASE_PUBLISHABLE_KEYS: '{"default":"anon"}', SUPABASE_ANON_KEY: "anon", PLUG_USER_HASH_PEPPER: "pepper", GEMINI_API_KEY: "" };
for (const [k, v] of Object.entries(env)) Deno.env.set(k, v);
globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
  const req = new Request(input, init), url = new URL(req.url), path = url.pathname;
  if (path === "/auth/v1/user") return Response.json({ id: "0b1f3f2a-1111-4222-8333-444455556666", email: "a@b.c", app_metadata: { role: "platform_owner" }, user_metadata: {}, aud: "authenticated", created_at: "" });
  asked.push({ method: req.method, path, query: url.search, body: await req.text() });
  const said = answer(path.replace("/rest/v1/", ""), req.method);
  if (said instanceof Broken) return Response.json(said.body, { status: said.status });
  const one = req.headers.get("accept")?.includes("vnd.pgrst.object") && Array.isArray(said);
  return Response.json(one ? (said as unknown[])[0] ?? null : said);
}) as typeof fetch;
const handlers: Handler[] = [];
Object.defineProperty(Deno, "serve", { value: (h: Handler) => { handlers.push(h); return {}; }, configurable: true });
await import("./index.ts"); await import("../platform-catalog/index.ts");
const [explorer, catalog] = handlers;

const token = (aal: string) => `Bearer x.${btoa(JSON.stringify({ sub: "0b1f3f2a-1111-4222-8333-444455556666", aal }))}.y`;
async function call(server: Handler, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  asked.length = 0;
  const r = await server(new Request(`https://edge.test${path}`, { method, headers: { Authorization: token("aal1"), ...headers }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) }));
  return { status: r.status, body: await r.json().catch(() => null /* no JSON came back */) };
}
const person = (more: (path: string, method: string) => unknown = () => undefined) => { answer = (path, method) => more(path, method) ?? (path === "profile" ? [{ user_id: "u", display_name: "Ann" }] : path === "platform_feature_flags" ? [{ enabled: true }] : path === "rpc/hit_limit" ? true : []); };
const opts = { sanitizeOps: false, sanitizeResources: false };
const VEHICLE = "0b1f3f2a-2222-4222-8333-444455556666", KEY = "0b1f3f2a-3333-4222-8333-444455556666";

Deno.test({ name: "a new fill without papers is refused; the same fill sent again still gets its first answer", ...opts, fn: async () => {
  const fill = { vehicleId: VEHICLE, clientId: KEY, litres: 35, amount: 6244, odometer: 48210 };
  person((path) => (path === "user_vehicle" ? [{ id: VEHICLE, catalog_variant_id: null, created_at: "2027-01-05T00:00:00Z" }] : undefined));
  assertEquals(await call(explorer, "POST", "/explorer/fuel-logs", fill), { status: 422, body: { error: "Scan your fitness and registration first", code: "papers" } });
  assert(!asked.some((a) => a.path.endsWith("/fuel_log") && a.method === "POST"));
  person((path) => (path === "user_vehicle" ? [{ id: VEHICLE, catalog_variant_id: null, created_at: "2027-01-05T00:00:00Z" }] : path === "fuel_log" ? [{ id: "f", created_at: "2027-01-06", station_id: null, odometer: 48210 }] : undefined));
  assertEquals((await call(explorer, "POST", "/explorer/fuel-logs", fill)).body.again, true);
} });
Deno.test({ name: "suggesting a facility has a limit, and a refused one is never kept", ...opts, fn: async () => {
  person((path) => (path === "facility_type" ? [{ slug: "atm" }] : path === "rpc/hit_limit" ? false : undefined));
  assertEquals((await call(explorer, "POST", "/explorer/places/p1/facility", { facility: "atm" })).status, 429);
  assertEquals(JSON.parse(asked.find((a) => a.path.endsWith("hit_limit"))!.body).p_action, "facility");
  assert(!asked.some((a) => a.path.endsWith("place_change_proposal")));
} });
Deno.test({ name: "an alert address that isn't a browser's own service is never kept", ...opts, fn: async () => {
  person(); const keys = { p256dh: "BNcRdreALRFXTkOOUHK1", auth: "tBHItJI5svbpez7K" };
  assertEquals((await call(explorer, "POST", "/explorer/push-subscriptions", { endpoint: "https://10.0.0.1/admin", ...keys })).status, 400);
  assert(!asked.some((a) => a.path.endsWith("push_subscription")));
  assertEquals((await call(explorer, "POST", "/explorer/push-subscriptions", { endpoint: "https://fcm.googleapis.com/fcm/send/x", ...keys })).status, 200);
} });
Deno.test({ name: "the owner's pages: a sign-in that says owner isn't enough", ...opts, fn: async () => {
  const pages: [string, string, unknown][] = [["GET", "/explorer/admin/coverage", undefined], ["POST", "/explorer/admin/brand-logo", { picture: "x" }], ["POST", "/explorer/admin/taxonomy/category", { code: "zz", reason: "ten letters" }], ["PATCH", "/explorer/admin/taxonomy/category/zz", { label: "x" }]];
  // The sign-in itself says platform_owner every time. What counts is the database's role and the two-step login (aal2).
  const as = (role: string | null) => person((path) => (path === "rpc/rbac_is_platform_user" ? role !== null : path === "user_roles" ? (role ? [{ status: "active", expires_at: null, roles: { name: role } }] : []) : path === "rpc/places_overview" ? {} : undefined));
  for (const [role, aal] of [[null, "aal2"], ["platform_owner", "aal1"], ["platform_support", "aal2"]] as const) for (const [method, path, body] of pages) {
    as(role); assertEquals((await call(explorer, method, path, body, { Authorization: token(aal) })).status, 403, `${role} ${aal} ${path}`);
    assert(!asked.some((a) => a.path.includes("taxonomy") || a.path.includes("coverage_count")), path);
  }
  as("platform_owner"); assertEquals((await call(explorer, "GET", "/explorer/admin/coverage", undefined, { Authorization: token("aal2") })).status, 200);
} });
Deno.test({ name: "the database's own words stay in the log, on both servers", ...opts, fn: async () => {
  const secret = new Broken(400, { message: 'column "secret_column" does not exist', code: "42703" });
  person((path) => (path === "user_vehicle" ? secret : undefined));
  assertEquals(await call(explorer, "GET", "/explorer/garage"), { status: 500, body: { error: "Could not load garage", code: "try_again" } });
  answer = (path) => (path.startsWith("profile") ? secret : []);
  assert(!JSON.stringify((await call(explorer, "GET", "/explorer/saved")).body).includes("secret"));
  answer = () => secret;
  for (const path of ["/platform-catalog/places/p1", "/platform-catalog/geo/parishes"]) { const r = await call(catalog, "GET", path); assertEquals(r.status, 500, path); assert(!JSON.stringify(r.body).includes("secret"), path); }
} });
Deno.test({ name: "too much at once is refused, a photo's size isn't", ...opts, fn: async () => {
  person(); const big = JSON.stringify({ x: "a".repeat(300 * 1024) });
  assertEquals([(await call(explorer, "POST", "/explorer/fuel-logs", big)).status, (await call(catalog, "POST", "/platform-catalog/v1/used", big)).status], [413, 413]);
  assert((await call(explorer, "POST", "/explorer/pins", big)).status !== 413);
  assertEquals((await call(explorer, "POST", "/explorer/pins", JSON.stringify({ x: "a".repeat(2_400_000) }))).status, 413);
  // Every call that takes a photo as a file: a real one is over the everyday limit.
  for (const path of ["odometer-scan", "pump-scan", "vehicle-papers/read", "vehicle-label/read"]) assert((await call(explorer, "POST", `/explorer/${path}`, "a".repeat(3_000_000))).status !== 413, path);
} });
Deno.test({ name: "reading the catalogue over and over writes when it was read once", ...opts, fn: async () => {
  answer = () => []; let writes = 0;
  for (let i = 0; i < 5; i++) { await call(catalog, "GET", "/platform-catalog/geo/parishes", undefined, { "x-roam-app": "plug", "cf-connecting-ip": "1.2.3.4" }); writes += asked.filter((a) => a.path.endsWith("fleet_catalog_consumers")).length; }
  assertEquals(writes, 1);
} });
Deno.test({ name: "typing a new address each time doesn't get past the catalogue's limit", ...opts, fn: async () => {
  answer = () => []; let refused = 0;
  for (let i = 0; i < 125; i++) if ((await call(catalog, "GET", "/platform-catalog/geo/parishes", undefined, { "x-forwarded-for": `9.9.9.${i}, 5.6.7.8` })).status === 429) refused += 1;
  assertEquals(refused, 5);
} });
