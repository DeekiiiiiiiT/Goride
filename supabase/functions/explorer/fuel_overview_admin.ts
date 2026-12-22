import type { Hono } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { customerKeys } from "./fuel_guard.ts";

type Guard = (c: { req: { header: (name: string) => string | undefined }; json: (body: unknown, status?: number) => Response }) => Promise<{ id: string } | Response>;

// One customer-data rule for every Dominion Fuel answer (fuel_guard.ts, plan Rule 8).
export { customerKeys };

export function attachFuelOverviewRoute(
  app: Hono,
  deps: {
    admin: () => SupabaseClient;
    requirePlatformAdmin: Guard;
  },
) {
  app.get("/admin/fuel/overview", async (c) => {
    const auth = await deps.requirePlatformAdmin(c);
    if (auth instanceof Response) return auth;

    const { data, error } = await deps.admin().schema("places").rpc("fuel_overview");
    if (error || data == null) {
      return c.json({ error: "Could not load fuel overview" }, 500);
    }
    if (customerKeys(data).length > 0) {
      return c.json({ error: "Could not load fuel overview" }, 500);
    }
    return c.json(data, 200, { "Cache-Control": "private, max-age=30" });
  });
}
