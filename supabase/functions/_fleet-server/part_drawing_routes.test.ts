/**
 * Catalogue drawings on the Dominion part page: staff only, list + bytes, bad input refused, no storage → 503,
 * the same drawing stored for the page and the part shows once, the part's own drawing first.
 */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  orderDrawings,
  PART_DRAWING_PREFIX,
  registerPartDrawingRoutes,
  type PartDrawing,
  type PartDrawingDb,
  type PartDrawingReader,
} from "./part_drawing_routes.ts";

const PART = "7e57a000-0000-4000-8000-000000000101";
const D_PART = "7e57d000-0000-4000-8000-000000000001";
const D_PAGE = "7e57d000-0000-4000-8000-000000000002";

const drawings: PartDrawing[] = [
  { id: D_PAGE, kind: "page", label: "04465", r2Key: "part-diagrams/pages/p/a.png", contentType: "image/png", createdAt: "2026-12-01T00:00:00Z" },
  { id: D_PART, kind: "part", label: "04465", r2Key: "part-diagrams/x/b.png", contentType: null, createdAt: "2026-11-01T00:00:00Z" },
];

const db: PartDrawingDb = {
  drawingsForParts: async (ids) => (ids.includes(PART) ? orderDrawings(drawings) : []),
  drawingById: async (kind, id) => drawings.find((d) => d.kind === kind && d.id === id) ?? null,
};
const PNG = new Uint8Array([137, 80, 78, 71]);
const reader: PartDrawingReader = { read: async () => PNG };

type Registered = { path: string; handler: (c: unknown) => Promise<Response> };

function register(opts: { reader?: PartDrawingReader | null } = {}) {
  const routes: Registered[] = [];
  registerPartDrawingRoutes(
    { get: (path: string, ...h: unknown[]) => routes.push({ path, handler: h[h.length - 1] as Registered["handler"] }) },
    {} as SupabaseClient,
    { db, reader: "reader" in opts ? opts.reader : reader },
  );
  return routes;
}

function ctx(role: string, query: Record<string, string> = {}, param: Record<string, string> = {}) {
  const userId = "11111111-1111-4111-8111-111111111111";
  return {
    get: (key: string) =>
      key !== "rbacUser" || role === ""
        ? undefined
        : { userId, id: userId, email: "s@test", resolvedRole: role, rawRole: role, organizationId: null, mfaVerified: true, aal: "aal2" },
    json: (body: unknown, status?: number) => new Response(JSON.stringify(body), { status: status ?? 200 }),
    req: {
      raw: new Request("http://test"),
      header: (n: string) => (n.toLowerCase() === "authorization" ? `Bearer x.${btoa(JSON.stringify({ aal: "aal2" }))}.y` : ""),
      query: (n: string) => query[n] ?? "",
      param: (n: string) => param[n] ?? "",
    },
  };
}

const list = (routes: Registered[]) => routes.find((r) => r.path === PART_DRAWING_PREFIX)!;
const file = (routes: Registered[]) => routes.find((r) => r.path === `${PART_DRAWING_PREFIX}/:kind/:id`)!;

Deno.test("drawings: staff only (Fleet owner, driver and signed-out refused)", async () => {
  const routes = register();
  assertEquals((await list(routes).handler(ctx("fleet_owner", { parts: PART }))).status, 403);
  assertEquals((await list(routes).handler(ctx("driver", { parts: PART }))).status, 403);
  assertEquals((await list(routes).handler(ctx("", { parts: PART }))).status, 401);
  assertEquals((await file(routes).handler(ctx("fleet_owner", {}, { kind: "part", id: D_PART }))).status, 403);
  assertEquals((await list(routes).handler(ctx("platform_analyst", { parts: PART }))).status, 200);
});

Deno.test("drawings: list puts the part's own drawing first and never sends storage keys", async () => {
  const res = await list(register()).handler(ctx("platform_support", { parts: `${PART},not-a-uuid` }));
  const body = await res.json() as { items: Array<Record<string, unknown>> };
  assertEquals(body.items.map((i) => i.id), [D_PART, D_PAGE]);
  assertEquals(body.items[0].label, "04465");
  assertEquals(body.items[0].contentType, "image/png");
  assert(!JSON.stringify(body).includes("part-diagrams"));
});

Deno.test("drawings: no valid part ids → empty list, no database read", async () => {
  const res = await list(register()).handler(ctx("platform_support", { parts: "x,y" }));
  assertEquals(await res.json(), { items: [] });
});

Deno.test("drawings: one drawing's bytes, private and never cached", async () => {
  const res = await file(register()).handler(ctx("platform_support", {}, { kind: "page", id: D_PAGE }));
  assertEquals(res.status, 200);
  assertEquals(res.headers.get("Content-Type"), "image/png");
  assertEquals(res.headers.get("Cache-Control"), "private, no-store");
  assertEquals(new Uint8Array(await res.arrayBuffer()), PNG);
});

Deno.test("drawings: bad kind, bad id, unknown id → 404; no storage → 503", async () => {
  const routes = register();
  assertEquals((await file(routes).handler(ctx("platform_support", {}, { kind: "other", id: D_PART }))).status, 404);
  assertEquals((await file(routes).handler(ctx("platform_support", {}, { kind: "part", id: "../x" }))).status, 404);
  assertEquals((await file(routes).handler(ctx("platform_support", {}, { kind: "part", id: D_PAGE }))).status, 404);
  const noStore = register({ reader: null });
  assertEquals((await file(noStore).handler(ctx("platform_support", {}, { kind: "part", id: D_PART }))).status, 503);
});

Deno.test("drawings: the same file stored for the page and the part shows once", () => {
  const same = drawings.map((d) => ({ ...d, r2Key: "part-diagrams/same.png" }));
  assertEquals(orderDrawings(same).length, 1);
  assertEquals(orderDrawings(same)[0].kind, "part");
});
