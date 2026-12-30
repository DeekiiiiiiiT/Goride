/**
 * BU-ENG-23 — pressing Create twice on the same car.
 *
 * The second insert is refused by the catalogue's own unique index (idx_vehicle_catalog_variant_identity). Before, the
 * route answered 500 with the database's raw words ("duplicate key value violates unique constraint …"); it now says
 * what the owner did in their own words.
 *
 * deno test --no-check --allow-env supabase/functions/_fleet-server/vehicle_catalog_create_duplicate.test.ts
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { registerVehicleCatalogWriteRoutes } from "./vehicle_catalog_write_routes.ts";

const OWNER = "11111111-1111-4111-8111-111111111111";

/** A database that answers every vehicle_catalog insert with the unique index's own error. */
function fakeDb() {
  const inserted: Record<string, unknown>[] = [];
  const client = {
    from(table: string) {
      const api: Record<string, unknown> = {
        insert(row: Record<string, unknown>) {
          if (table === "vehicle_catalog" || table === "vehicle_catalog_live") inserted.push(row);
          return api;
        },
        select() {
          return api;
        },
        single() {
          return Promise.resolve(
            table === "vehicle_catalog"
              ? {
                data: null,
                error: {
                  code: "23505",
                  message: 'duplicate key value violates unique constraint "idx_vehicle_catalog_variant_identity"',
                },
              }
              : { data: null, error: null },
          );
        },
        maybeSingle() {
          return Promise.resolve({ data: null, error: null });
        },
        eq() {
          return api;
        },
        // BU-ENG-35's book-family step looks a family up by maker + code before the insert.
        ilike() {
          return api;
        },
        limit() {
          return api;
        },
        then(resolve: (value: unknown) => unknown) {
          return Promise.resolve({ data: null, error: null }).then(resolve);
        },
      };
      return api;
    },
    rpc() {
      return Promise.resolve({ data: null, error: null });
    },
  };
  return { client: client as unknown as SupabaseClient, inserted };
}

type Handler = (c: Context) => Promise<Response>;

function routes(client: SupabaseClient) {
  const map = new Map<string, Handler>();
  const add = (method: string) => (path: string, ...handlers: unknown[]) =>
    map.set(`${method} ${path}`, handlers[handlers.length - 1] as Handler);
  registerVehicleCatalogWriteRoutes({ get: add("GET"), post: add("POST"), patch: add("PATCH"), delete: add("DELETE") }, client);
  return map;
}

const ctx = (body: unknown): Context =>
  ({
    get: (key: string) =>
      key === "rbacUser" ? { userId: OWNER, resolvedRole: "platform_owner", rawRole: "platform_owner" } : undefined,
    json: (b: unknown, status?: number) => new Response(JSON.stringify(b), { status: status ?? 200 }),
    req: {
      json: () => Promise.resolve(body),
      // Two-step login: platform staff and owners are not signed in until the token is aal2.
      header: () => `Bearer x.${btoa(JSON.stringify({ aal: "aal2" }))}.y`,
      param: () => "",
    },
  }) as unknown as Context;

const CREATE = "POST /make-server-37f42386/admin/vehicle-catalog";

/** The empty car the owner made by mistake: no code, engine, market or family. */
const NOAH_VOXY = { make: "Toyota", model: "Noah/Voxy", production_start_year: 2010 };

Deno.test("a second Create answers in plain words, never the database's raw duplicate-key error", async () => {
  const { client, inserted } = fakeDb();
  const create = routes(client).get(CREATE);
  assert(create, "the create route is registered");

  const res = await create(ctx(NOAH_VOXY));
  assertEquals(res.status, 409);
  const body = (await res.json()) as { error?: string; code?: string };
  assertEquals(body.error, "This car is already in your catalogue.");
  assertEquals(body.code, "ALREADY_IN_CATALOGUE");
  assert(!String(body.error).includes("duplicate key"), "the raw database words never reach the owner");
  assert(!String(body.error).includes("idx_vehicle_catalog_variant_identity"), "no index name either");
  assertEquals(inserted.length, 1, "the insert was attempted once");
});
