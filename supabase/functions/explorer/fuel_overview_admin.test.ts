import { assertEquals } from "jsr:@std/assert";
import { Hono } from "npm:hono@4.3.11";
import { attachFuelOverviewRoute, customerKeys } from "./fuel_overview_admin.ts";

const sample = {
  generated_at: "2026-10-29T20:58:00Z",
  stations: { total: 205, verified: 57, pending: 148 },
  prices: { live: 5, review_waiting: 1 },
  benchmark: { name: "Benchmark", freshness: "current" },
  gas_cards: { programs: 1 },
};

/** A fake database: the overview rpc plus the extra Fuel home tables (counts, change log, checks). */
function fakeDb(overview: unknown = sample) {
  const tables: Record<string, Array<Record<string, unknown>>> = {
    station_check: [
      { id: "c1", status: "open", first_seen: "2026-12-18T10:00:00Z" },
      { id: "c2", status: "closed", resolution: "linked", resolved_at: "2026-12-20T10:00:00Z", place_id: "p1", resolved_place_id: "p1" },
    ],
    master_change_log: [
      { action: "update", before_json: { status: "pending", place_type: "gas_station", name: "Rubis Old Harbour Road" }, after_json: { status: "verified", place_type: "gas_station", name: "Rubis Old Harbour Road" }, created_at: "2026-12-21T10:00:00Z", dataset: "place" },
      { action: "update", before_json: { place_type: "supermarket", name: "Shop" }, after_json: { place_type: "supermarket", name: "Shop" }, created_at: "2026-12-21T11:00:00Z", dataset: "place" },
    ],
    place: [{ id: "p1", name: "Blaize Old Harbour Road" }],
    published_fuel_price: [{ published_at: "2026-12-20T09:00:00Z" }],
  };
  const from = (table: string) => {
    let rows = [...(tables[table] || [])];
    let head = false;
    const q: Record<string, unknown> = {
      select: (_c: string, o?: { head?: boolean }) => ((head = Boolean(o?.head)), q),
      eq: (k: string, v: unknown) => ((rows = rows.filter((r) => r[k] === undefined || r[k] === v)), q),
      in: () => q,
      or: () => q,
      order: () => q,
      limit: () => q,
      then: (ok: (v: unknown) => unknown) => Promise.resolve(head ? { count: rows.length, data: null, error: null } : { data: rows, error: null }).then(ok),
    };
    return q;
  };
  const rpc = (name: string) => Promise.resolve({ data: name === "fuel_overview" ? overview : "2026-12-17", error: null });
  // The change log is read through public.fleet_recent_station_changes (the fleet schema is not exposed).
  const topRpc = (name: string) =>
    Promise.resolve({ data: name === "fleet_recent_station_changes" ? [...tables.master_change_log].sort((x, y) => String(y.created_at).localeCompare(String(x.created_at))) : null, error: null });
  return () => ({ schema: () => ({ rpc, from }), rpc: topRpc }) as never;
}

Deno.test("fuel overview: 401 with no token and 403 for non-platform staff", async () => {
  const app = new Hono();
  attachFuelOverviewRoute(app, {
    admin: fakeDb(),
    requirePlatformAdmin: async (c) => {
      const header = c.req.header("Authorization") || "";
      if (!header.startsWith("Bearer ")) return c.json({ error: "Unauthorized" }, 401);
      if (header.includes("platform")) return { id: "staff" };
      return c.json({ error: "Forbidden" }, 403);
    },
  });

  const missing = await app.request("/admin/fuel/overview");
  assertEquals(missing.status, 401);

  const outsider = await app.request("/admin/fuel/overview", {
    headers: { Authorization: "Bearer outsider" },
  });
  assertEquals(outsider.status, 403);

  const staff = await app.request("/admin/fuel/overview", {
    headers: { Authorization: "Bearer platform" },
  });
  assertEquals(staff.status, 200);
  assertEquals(staff.headers.get("cache-control"), "private, max-age=30");
});

Deno.test("fuel overview payload has no customer fields", async () => {
  const app = new Hono();
  attachFuelOverviewRoute(app, {
    admin: fakeDb(),
    requirePlatformAdmin: async () => ({ id: "staff" }),
  });
  const res = await app.request("/admin/fuel/overview", {
    headers: { Authorization: "Bearer platform" },
  });
  const body = await res.json();
  assertEquals(customerKeys(body), []);
  assertEquals(res.status, 200);
  assertEquals(body.checks.oldest, "2026-12-18T10:00:00Z");
  // Only gas stations make it into Recent activity, newest first, with the station's name.
  assertEquals(body.recent.map((r: { title: string; name: string | null }) => `${r.title} · ${r.name ?? ""}`), [
    "Station verified · Rubis Old Harbour Road",
    "Station check closed · Near Blaize Old Harbour Road",
    "Prices published · ",
    "Refinery week added · Petrojam 2026-12-17",
  ]);
});

Deno.test("a customer key in the overview is refused", async () => {
  const app = new Hono();
  attachFuelOverviewRoute(app, {
    admin: fakeDb({ ...sample, driver: "x" }),
    requirePlatformAdmin: async () => ({ id: "staff" }),
  });
  const res = await app.request("/admin/fuel/overview", {
    headers: { Authorization: "Bearer platform" },
  });
  assertEquals(res.status, 500);
  assertEquals(await res.json(), { error: "Could not load fuel overview" });
});
