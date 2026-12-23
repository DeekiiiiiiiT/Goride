/**
 * The JAA list (docs/plans/dominion-jaa.md): the page reader and the Dominion routes. The real guard
 * with only the role faked; JAA's page and the database functions are faked and every call is recorded.
 */
import { assert, assertEquals, assertRejects } from "jsr:@std/assert";
import { Hono } from "npm:hono@4.3.11";
import { fuelCanFrom } from "./fuel_guard.ts";
import { cell, registerJaaAdmin } from "./jaa_admin.ts";
import { FUELS, JaaReadError, jaaOrigin, readJaa, uploadedAt } from "./jaa_reader.ts";

const PAGE_HTML = '<script>var jaaFuel = {"ajaxurl":"https:\\/\\/x\\/wp-admin\\/admin-ajax.php","nonce":"abc123"};</script>';
type Raw = Record<string, unknown>;
const raw = (id: number, fuel: string, over: Raw = {}): Raw => ({
  id,
  region_name: "St. Catherine",
  company_name: "RUBIS",
  station_name: `RUBIS ${id}`,
  address: "1 MAIN STREET",
  fuel_type: fuel,
  fuel_price: "210.50",
  price_date: "2026-12-14",
  batch_id: "b1",
  created_at: "2026-12-15 05:22:51",
  ...over,
});

/** A pretend JAA: `rows` by fuel; `change` can bend one answer. */
function jaa(rows: Record<string, Raw[]>, change?: (url: string, form: URLSearchParams | null) => Response | null) {
  const asked: { url: string; form: URLSearchParams | null; headers: Record<string, string> }[] = [];
  const f = (async (url: string, init: RequestInit = {}) => {
    const form = init.body ? new URLSearchParams(String(init.body)) : null;
    asked.push({ url: String(url), form, headers: init.headers as Record<string, string> });
    const bent = change?.(String(url), form);
    if (bent) return bent;
    if (!form) return new Response(PAGE_HTML);
    const all = rows[form.get("fuel_type")!] ?? [];
    const at = Number(form.get("offset"));
    return Response.json({ success: true, data: { rows: all.slice(at, at + Number(form.get("per_page"))), total: all.length } });
  }) as typeof fetch;
  const waits: number[] = [];
  return { asked, waits, deps: { fetch: f, wait: (ms: number) => (waits.push(ms), Promise.resolve()) } };
}
const full = () => {
  let id = 0;
  return Object.fromEntries(FUELS.map((f, i) => [f, Array.from({ length: i === 0 ? 130 : 3 }, () => raw(++id, f))]));
};

Deno.test("reader: the whole list, one request a second, honest name, nothing about Roam sent", async () => {
  const j = jaa(full());
  const up = await readJaa("https://www.calljaa.com", null, j.deps);
  assertEquals(up?.rows.length, 142);
  assertEquals(up?.batchId, "b1");
  assertEquals(up?.uploadedAt, "2026-12-15T05:22:51.000Z");
  assertEquals(up?.rows[0].price, 210.5);
  assertEquals(j.waits.length, 6);
  assert(j.waits.every((w) => w >= 1000));
  assert(j.asked.every((a) => a.url.startsWith("https://www.calljaa.com/") && a.headers["User-Agent"] === "RoamDominion" && !("Cookie" in a.headers)));
  assertEquals([...new Set(j.asked.flatMap((a) => [...(a.form?.keys() ?? [])]))].sort(), ["action", "company", "fuel_type", "nonce", "offset", "order_by", "per_page", "region"]);
});

Deno.test("reader: the upload we already have costs two requests", async () => {
  const j = jaa(full());
  assertEquals(await readJaa("https://www.calljaa.com", "b1", j.deps), null);
  assertEquals(j.asked.length, 2);
});

Deno.test("reader: anything odd throws, so nothing is saved", async () => {
  const cases: [string, Parameters<typeof jaa>[0], Parameters<typeof jaa>[1]][] = [
    ["no code on the page", full(), (_u, form) => (form ? null : new Response("<html>"))],
    ["missing field", { ...full(), Diesel: [raw(900, "Diesel", { station_name: "" })] }, undefined],
    ["price is words", { ...full(), Diesel: [raw(900, "Diesel", { fuel_price: "n/a" })] }, undefined],
    ["mixed upload", { ...full(), ULSD: [raw(900, "ULSD", { batch_id: "b2" })] }, undefined],
    ["another fuel's row", { ...full(), ULSD: [raw(900, "Diesel")] }, undefined],
    ["repeated row", { ...full(), ULSD: [raw(1, "ULSD")] }, undefined],
    ["cut short", full(), (_u, form) => (form?.get("offset") === "100" ? Response.json({ success: true, data: { rows: [], total: 130 } }) : null)],
    ["not JSON", full(), (_u, form) => (form ? new Response("<html>") : null)],
    ["empty", {}, undefined],
    ["server error", full(), () => new Response("", { status: 500 })],
  ];
  for (const [name, rows, change] of cases) {
    const err = await assertRejects(() => readJaa("https://www.calljaa.com", null, jaa(rows, change).deps), JaaReadError, undefined, name);
    assertEquals(err.blocked, false, name);
  }
});

Deno.test("reader: a refusal stops at once and is marked as a block", async () => {
  for (const status of [401, 403, 429]) {
    const j = jaa(full(), () => new Response("", { status }));
    const err = await assertRejects(() => readJaa("https://www.calljaa.com", null, j.deps), JaaReadError);
    assert(err.blocked);
    assertEquals(j.asked.length, 1);
  }
});

Deno.test("reader: only a server on this computer reads the pretend page", () => {
  assertEquals(jaaOrigin("https://csfllzzastacofsvcdsc.supabase.co"), "https://www.calljaa.com");
  assertEquals(jaaOrigin(""), "https://www.calljaa.com");
  assertEquals(jaaOrigin("https://kong.example.com"), "https://www.calljaa.com");
  assertEquals(jaaOrigin("http://kong:8000"), "http://host.docker.internal:54990");
  assertEquals(uploadedAt("nonsense"), null);
});

// ---- Routes ------------------------------------------------------------------------------------
type Calls = { name: string; args: Record<string, unknown> }[];
const ID = "11111111-1111-4111-8111-111111111111";
const BRAND = "22222222-2222-4222-8222-222222222222";

function appWith(calls: Calls, opts: { rpc?: (n: string) => { data?: unknown; error?: { message: string; code?: string } }; read?: typeof readJaa } = {}) {
  const schema = {
    rpc: (name: string, args: Record<string, unknown> = {}) => {
      calls.push({ name, args });
      const a = opts.rpc?.(name) ?? {};
      return Promise.resolve({ data: a.data ?? null, error: a.error ?? null });
    },
    from: () => ({ select: () => ({ order: () => ({ limit: () => ({ maybeSingle: () => Promise.resolve({ data: { batch_id: "b0" }, error: null }) }) }) }) }),
  };
  const app = new Hono();
  registerJaaAdmin(app, {
    admin: () => ({ schema: () => schema }) as never,
    can: fuelCanFrom({
      requirePlatformAdmin: async (c) => {
        const who = (c.req.header("Authorization") || "").replace("Bearer ", "");
        return who ? { id: `user-${who}`, email: "" } : c.json({ error: "Sign in" }, 401);
      },
      roleNames: async (id) => [id.replace("user-", "")],
    }),
    cron: async (r) => (r.headers.get("x-fleet-cron-secret") === "right" ? { ok: true } : { ok: false, status: 403, error: "Forbidden" }),
    nameOf: async () => "Dee",
    read: opts.read,
  });
  return app;
}
const send = (app: Hono, path: string, role: string, body?: unknown, headers: Record<string, string> = {}) =>
  app.request(path, { method: body === undefined ? "GET" : "POST", headers: { ...(role ? { Authorization: `Bearer ${role}` } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });

Deno.test("routes: signed out 401; analyst reads everything and changes nothing", async () => {
  assertEquals((await send(appWith([]), "/admin/jaa/overview", "")).status, 401);
  const calls: Calls = [];
  const app = appWith(calls, { rpc: (n) => ({ data: n === "jaa_price_state" ? [] : { rows: [], total: 0 } }) });
  for (const p of ["overview", "stations", `stations/${ID}`, "prices", "prices/export", "place/p1/prices"]) {
    assertEquals((await send(app, `/admin/jaa/${p}`, "platform_analyst")).status, 200, p);
  }
  calls.length = 0;
  for (const p of ["link", "skip", "undo", "same-as", "add"]) {
    assertEquals((await send(app, `/admin/jaa/stations/${ID}/${p}`, "platform_analyst", {})).status, 403, p);
  }
  assertEquals((await send(app, "/admin/jaa/check", "platform_analyst", {})).status, 403);
  assertEquals(calls, []);
});

Deno.test("routes: answers go to the database with who did it; its refusals come back in plain words", async () => {
  const calls: Calls = [];
  const app = appWith(calls, { rpc: () => ({ data: { ok: true } }) });
  assertEquals((await send(app, `/admin/jaa/stations/${ID}/link`, "platform_owner", { placeId: "p-1" })).status, 200);
  assertEquals(calls[0], { name: "jaa_decide", args: { p_id: ID, p_action: "link", p_place: "p-1", p_reason: null, p_note: null, p_actor: "user-platform_owner" } });
  await send(app, `/admin/jaa/stations/${ID}/skip`, "platform_owner", { reason: "drop table", note: "x" });
  assertEquals(calls[1].args.p_reason, null);
  const taken = appWith([], { rpc: () => ({ error: { message: "Someone already answered this station.", code: "P0409" } }) });
  const res = await send(taken, `/admin/jaa/stations/${ID}/undo`, "platform_owner", {});
  assertEquals([res.status, (await res.json()).error], [409, "Someone already answered this station."]);
  const broken = appWith([], { rpc: () => ({ error: { message: 'relation "x" does not exist', code: "42P01" } }) });
  const bad = await send(broken, `/admin/jaa/stations/${ID}/undo`, "platform_owner", {});
  assertEquals([bad.status, (await bad.json()).error], [500, "Couldn't undo. Nothing was changed."]);
  assertEquals((await send(app, "/admin/jaa/stations/nope/undo", "platform_owner", {})).status, 404);
});

Deno.test("routes: add needs the pin checked, a brand and a spot", async () => {
  const calls: Calls = [];
  const app = appWith(calls, { rpc: () => ({ data: { ok: true, place_id: "p9" } }) });
  const good = { name: "Rubis X", brandId: BRAND, lat: 18, lng: -77, pinChecked: true, reason: "Seen" };
  for (const over of [{ pinChecked: false }, { brandId: "x" }, { lat: "18" }]) {
    assertEquals((await send(app, `/admin/jaa/stations/${ID}/add`, "platform_owner", { ...good, ...over })).status, 400);
  }
  assertEquals(calls, []);
  const res = await send(app, `/admin/jaa/stations/${ID}/add`, "platform_owner", good);
  assertEquals((await res.json()).place_id, "p9");
  assertEquals(calls[0].args.p_actor, "user-platform_owner");
});

Deno.test("routes: checking JAA", async () => {
  const rpc = (n: string) => ({ data: n === "jaa_start_run" ? ID : n === "jaa_save_upload" ? { outcome: "new_upload", new_sites: 2, prices: 9 } : null });
  const row = { id: "1", company: "R", station: "S", address: "", parish: "P", fuel: "Diesel", price: 1, price_date: "2026-12-14" };
  let calls: Calls = [];
  let res = await send(appWith(calls, { rpc, read: async () => ({ batchId: "b1", uploadedAt: null, rows: [row] }) }), "/admin/jaa/check", "platform_owner", {});
  assertEquals(await res.json(), { outcome: "new_upload", newSites: 2, prices: 9 });
  calls = [];
  res = await send(appWith(calls, { rpc, read: async () => null }), "/jobs/jaa-check", "", {}, { "x-fleet-cron-secret": "right" });
  assertEquals((await res.json()).outcome, "nothing_new");
  assertEquals(calls[0].args.p_by, "schedule");
  calls = [];
  res = await send(appWith(calls, { rpc, read: () => Promise.reject(new JaaReadError("JAA's page refused the check.", true)) }), "/admin/jaa/check", "platform_owner", {});
  assertEquals((await res.json()).outcome, "failed");
  assertEquals(calls.at(-1), { name: "jaa_finish_run", args: { p_run: ID, p_outcome: "failed", p_message: "JAA's page refused the check.", p_blocked: true } });
  assertEquals((await send(appWith([], { rpc: () => ({ data: null }) }), "/admin/jaa/check", "platform_owner", {})).status, 409);
  assertEquals((await send(appWith([]), "/jobs/jaa-check", "platform_owner", {})).status, 403);
});

Deno.test("export: a name can't run as a formula", async () => {
  assertEquals(cell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  const app = appWith([], { rpc: () => ({ data: { rows: [{ station_name: "+BAD", price: 200, price_date: "2026-12-14", state: "filling" }] } }) });
  const csv = await (await send(app, "/admin/jaa/prices/export?fuel=diesel", "platform_analyst")).text();
  assert(csv.includes(`"'+BAD"`) && csv.includes("JAA price date") && csv.includes("Filling the gap"));
});
