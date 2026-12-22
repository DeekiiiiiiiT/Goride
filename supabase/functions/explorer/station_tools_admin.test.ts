import { assertEquals } from "jsr:@std/assert";
import { Hono } from "npm:hono@4.3.11";
import { fuelCanFrom, customerKeys } from "./fuel_guard.ts";
import { changeTitle } from "./fuel_overview_admin.ts";
import { attachStationToolsRoutes, distanceM, orderedPair, pinsOrder, suggestedName, type FixRow } from "./station_tools_admin.ts";

/** The real guard, with the database role faked from the Authorization header. */
function canAs() {
  const requirePlatformAdmin = async (c: { req: { header: (n: string) => string | undefined }; json: (b: unknown, s?: number) => Response }) => {
    const header = c.req.header("Authorization") || "";
    for (const id of ["owner", "support", "analyst", "nobody"]) if (header.includes(id)) return { id };
    return c.json({ error: "Forbidden" }, 403);
  };
  const roles: Record<string, string[]> = { owner: ["platform_owner"], support: ["platform_support"], analyst: ["platform_analyst"], nobody: [] };
  return fuelCanFrom({ requirePlatformAdmin, roleNames: async (id) => roles[id] ?? [] });
}

/** A tiny fake Supabase client: records writes, answers reads from fixed tables. */
function fakeSb(tables: Record<string, Array<Record<string, unknown>>>, rpc: Record<string, unknown> = {}) {
  const writes: Array<{ table: string; row: unknown }> = [];
  const from = (table: string) => {
    let rows = [...(tables[table] || [])];
    let headCount = false;
    const q: Record<string, unknown> = {
      select: (_cols: string, opts?: { head?: boolean }) => {
        headCount = Boolean(opts?.head);
        return q;
      },
      eq: (k: string, v: unknown) => {
        rows = rows.filter((r) => r[k] === v);
        return q;
      },
      in: (k: string, vs: unknown[]) => {
        rows = rows.filter((r) => vs.includes(r[k]));
        return q;
      },
      is: (k: string, v: unknown) => {
        rows = rows.filter((r) => (r[k] ?? null) === v);
        return q;
      },
      order: () => q,
      maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
      upsert: (row: unknown) => {
        writes.push({ table, row });
        return Promise.resolve({ error: null });
      },
      then: (ok: (v: unknown) => unknown) => Promise.resolve(headCount ? { count: rows.length, data: null, error: null } : { data: rows, error: null }).then(ok),
    };
    return q;
  };
  const schema = () => ({ from, rpc: (name: string) => Promise.resolve({ data: rpc[name] ?? [], error: null }) });
  return { sb: { schema, rpc: (name: string) => Promise.resolve({ data: rpc[name] ?? [], error: null }) }, writes };
}

function appWith(sb: unknown) {
  const app = new Hono();
  attachStationToolsRoutes(app, { admin: () => sb, can: canAs() });
  return app;
}

const PLACES = [
  { id: "a", name: "Twin A", address: null, status: "pending", lat: 18, lng: -77 },
  { id: "b", name: "Twin B", address: null, status: "verified", lat: 18.0002, lng: -77 },
];

Deno.test("data fixes and fills: no Dominion role is refused, an analyst may look", async () => {
  const { sb } = fakeSb({ station_list_row: [], place: PLACES, station_check: [] }, { fleet_station_fill_weeks: [] });
  const app = appWith(sb);
  const refused = await app.request("/admin/fixes?queue=pins", { headers: { Authorization: "Bearer nobody" } });
  assertEquals(refused.status, 403);
  const fills = await app.request("/admin/register/a/fills", { headers: { Authorization: "Bearer nobody" } });
  assertEquals(fills.status, 403);
  const ok = await app.request("/admin/fixes?queue=pins", { headers: { Authorization: "Bearer analyst" } });
  assertEquals(ok.status, 200);
  const bad = await app.request("/admin/fixes?queue=everything", { headers: { Authorization: "Bearer owner" } });
  assertEquals(bad.status, 400);
});

Deno.test("not a duplicate: an analyst can't, a reason is needed, the pair is stored smaller id first", async () => {
  const { sb, writes } = fakeSb({ place: PLACES });
  const app = appWith(sb);
  const send = (who: string, body: unknown) =>
    app.request("/admin/register/b/not-duplicate", { method: "POST", headers: { Authorization: `Bearer ${who}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  assertEquals((await send("analyst", { otherId: "a", reason: "Across the road" })).status, 403);
  assertEquals((await send("support", { otherId: "a", reason: "  " })).status, 400);
  assertEquals((await send("support", { otherId: "b", reason: "Same" })).status, 400);
  assertEquals((await send("support", { otherId: "zz", reason: "Gone" })).status, 404);
  const ok = await send("support", { otherId: "a", reason: "Across the road" });
  assertEquals(ok.status, 200);
  assertEquals(writes.length, 1);
  const row = writes[0].row as Record<string, string>;
  assertEquals([row.place_a, row.place_b, row.reason, row.actor], ["a", "b", "Across the road", "support"]);
  assertEquals(orderedPair("z", "c"), { place_a: "c", place_b: "z" });
});

Deno.test("suggested name: brand plus the first real part of the address, else the parish", () => {
  assertEquals(suggestedName({ name: "CRYSTAL VISIONS LTD", brand_name: "TotalEnergies", address: "12 Old Harbour Road, Old Harbour, Jamaica", parish_name: "Saint Catherine", parish_text: null }), "Totalenergies Old Harbour Road");
  assertEquals(suggestedName({ name: "JOHNSON'S PETROLEUM CO LTD", brand_name: null, address: "Street Address Required", parish_name: "Saint Andrew", parish_text: null }), "Johnson's Saint Andrew");
  assertEquals(suggestedName({ name: "X", brand_name: "Rubis", address: null, parish_name: null, parish_text: "Manchester" }), "Rubis Manchester");
});

Deno.test("pins to check: verified first, then the busiest, then by name", () => {
  const r = (id: string, status: string, fills: number, name = id) => ({ id, name, status, fill_count: fills }) as unknown as FixRow;
  const sorted = [r("p1", "pending", 90), r("v1", "verified", 3), r("v2", "verified", 40), r("p2", "pending", 90, "a"), r("p3", "pending", 0)].sort(pinsOrder);
  assertEquals(sorted.map((x) => x.id), ["v2", "v1", "p2", "p1", "p3"]);
  assertEquals(distanceM({ lat: 18, lng: -77 }, { lat: 18.0002, lng: -77 }), 22);
  assertEquals(distanceM({ lat: null, lng: -77 }, { lat: 18, lng: -77 }), null);
});

Deno.test("station fills: weeks, total and the open check's waiting count, no customer keys", async () => {
  const { sb } = fakeSb(
    {
      station_check: [{ id: "chk", why: "pending_station", status: "open", place_id: "a" }],
      station_check_item: [
        { id: "i1", check_id: "chk", released_at: null, withdrawn_at: null, organization_id: "org-1" },
        { id: "i2", check_id: "chk", released_at: "2026-12-20", withdrawn_at: null },
        { id: "i3", check_id: "chk", released_at: null, withdrawn_at: null },
      ],
    },
    {
      fleet_station_fill_weeks: [{ week: "2026-12-14", fills: 2 }, { week: "2026-12-21", fills: 1 }],
      fleet_station_fill_summary: [{ station_id: "a", fill_count: 7, last_fill_at: "2026-12-21" }],
    },
  );
  const res = await appWith(sb).request("/admin/register/a/fills", { headers: { Authorization: "Bearer analyst" } });
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body, {
    total: 7,
    last_fill_at: "2026-12-21",
    weeks: [{ week: "2026-12-14", fills: 2 }, { week: "2026-12-21", fills: 1 }],
    open_check: { id: "chk", why: "pending_station", waiting: 2 },
  });
  assertEquals(customerKeys(body), []);
});

Deno.test("fuel home activity: each change in words", () => {
  assertEquals(changeTitle("insert", null, { status: "pending" }), "Station added");
  assertEquals(changeTitle("update", { status: "pending" }, { status: "verified" }), "Station verified");
  assertEquals(changeTitle("update", { status: "pending" }, { status: "duplicate" }), "Stations merged");
  assertEquals(changeTitle("update", { status: "verified" }, { status: "pending" }), "Moved back to pending");
  assertEquals(changeTitle("update", { pin_state: "unchecked", status: "verified" }, { pin_state: "confirmed", status: "verified" }), "Pin checked");
  assertEquals(changeTitle("update", { lat: 1, lng: 2 }, { lat: 1.1, lng: 2 }), "Pin moved");
  assertEquals(changeTitle("update", { name: "A" }, { name: "B" }), "Station renamed");
  assertEquals(changeTitle("update", { phone: "1" }, { phone: "2" }), "Station updated");
});

Deno.test("pins to check: the fills' spot comes first, with how far the pin is from it", async () => {
  const row = (id: string, status: string) => ({ id, name: id, status, pin_unchecked: true });
  const { sb } = fakeSb(
    { station_list_row: [row("a", "pending"), row("b", "verified")], place: PLACES },
    { fleet_station_pin_suggestions: [{ station_id: "a", lat: 18.0002, lng: -77, fills: 5, days: 4, spread_m: 6 }] },
  );
  const res = await appWith(sb).request("/admin/fixes?queue=pins", { headers: { Authorization: "Bearer analyst" } });
  const body = await res.json();
  assertEquals(body.rows.map((r: FixRow) => r.id), ["a", "b"]);
  assertEquals(body.rows[0].suggest, { lat: 18.0002, lng: -77, fills: 5, days: 4, spread_m: 6, move_m: 22 });
  assertEquals(body.rows[1].suggest, null);
});
