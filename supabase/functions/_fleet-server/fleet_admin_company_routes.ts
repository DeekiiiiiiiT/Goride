/**
 * Roam Fleet Admin revamp — company page reads.
 * GET /fleet-admin/companies/:orgId → that company's cars (plate, driver, tracker) and drivers.
 * Plan: docs/fleet-admin-revamp-plan.md (S6).
 */
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { type ProductAdminUser, requireProductAdmin } from "./product_admin_guard.ts";

type RouteApp = {
  get: (path: string, handler: (c: Context) => Promise<Response> | Response) => unknown;
};

export type CompanyCar = {
  vehicleId: string;
  plate: string | null;
  make: string | null;
  model: string | null;
  year: number | null;
  trackerId: string | null;
  driverName: string | null;
};

export type CompanyDriver = {
  id: string;
  name: string | null;
  email: string | null;
  status: string | null;
  lastSignIn: string | null;
};

const PREFIX = "/make-server-37f42386/fleet-admin/companies";

export function registerFleetAdminCompanyRoutes(
  app: RouteApp,
  supabase: SupabaseClient,
  deps?: { guard?: (c: Context) => Promise<ProductAdminUser | Response> },
) {
  const signIn = (c: Context) => deps?.guard ? deps.guard(c) : requireProductAdmin(c, "fleet");

  app.get("/make-server-37f42386/fleet-admin/drivers", async (c: Context) => {
    const auth = await signIn(c);
    if (auth instanceof Response) return auth;
    try {
      const { data, error } = await supabase.rpc("fleet_admin_drivers");
      if (error) throw new Error(error.message);
      return c.json({ drivers: Array.isArray(data) ? data : [] });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error("[fleet-admin/drivers]:", msg);
      return c.json({ error: "Could not load drivers." }, 500);
    }
  });

  app.get(PREFIX, async (c: Context) => {
    const auth = await signIn(c);
    if (auth instanceof Response) return auth;
    try {
      const { data, error } = await supabase.rpc("fleet_admin_company_counts");
      if (error) throw new Error(error.message);
      return c.json({ counts: Array.isArray(data) ? data : [] });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error("[fleet-admin/companies] counts:", msg);
      return c.json({ error: "Could not count cars and drivers." }, 500);
    }
  });

  app.get(`${PREFIX}/:orgId`, async (c: Context) => {
    const auth = await signIn(c);
    if (auth instanceof Response) return auth;
    const orgId = String(c.req.param("orgId") ?? "").trim();
    if (!orgId) return c.json({ error: "Pick a company first." }, 400);
    try {
      const { data, error } = await supabase.rpc("fleet_admin_company_detail", { p_org: orgId });
      if (error) throw new Error(error.message);
      const row = (data ?? {}) as { cars?: unknown; drivers?: unknown };
      return c.json({
        cars: (Array.isArray(row.cars) ? row.cars : []) as CompanyCar[],
        drivers: (Array.isArray(row.drivers) ? row.drivers : []) as CompanyDriver[],
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error("[fleet-admin/companies] detail:", msg);
      return c.json({ error: "Could not load this company." }, 500);
    }
  });
}
