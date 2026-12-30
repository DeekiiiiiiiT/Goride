/** Reads the odometer from a photo of the dashboard. The photo isn't kept. */
import type { Context, Hono } from "npm:hono@4.3.11";
import type { SupabaseClient, User } from "npm:@supabase/supabase-js@2";
import { blockedReply } from "../_fleet-server/ai_allowance.ts";
import { ProviderBlockedError } from "../_fleet-server/api_usage_logger.ts";
import { publicError } from "../_shared/publicError.ts";
import { cleanJpeg } from "./plug_things.ts";

export type OdometerDeps = {
  admin: () => SupabaseClient;
  who: (c: Context) => Promise<User>;
  hit: (sb: SupabaseClient, userId: string, action: string, max: number) => Promise<boolean>;
  profile: (sb: SupabaseClient, user: User) => Promise<unknown>;
  /** Is there money left for Roam Plug's photos today? */
  open: (sb: SupabaseClient) => Promise<boolean>;
  /** Does this server have a key to read with? */
  ready: () => boolean;
  read: (photo: Uint8Array, userId: string) => Promise<unknown>;
};
const MOST = 5 * 1024 * 1024;

export function registerOdometerScan(app: Hono, deps: OdometerDeps) {
  app.post("/odometer-scan", async (c) => {
    try {
      const user = await deps.who(c), file = (await c.req.parseBody()).file;
      if (!(file instanceof File) || !file.size) return c.json({ error: "Take a photo first" }, 400);
      // Refused before anything is paid for or counted.
      if (file.size > MOST) return c.json({ error: "That photo is too large. Type the reading.", code: "too_big" }, 413);
      if (!deps.ready()) return c.json({ error: "Odometer reading is not available right now", code: "down" }, 503);
      // Where and when the photo was taken never leaves with it.
      const photo = cleanJpeg(new Uint8Array(await file.arrayBuffer()));
      if (!photo) return c.json({ error: "We couldn't open that photo. Type the reading.", code: "unreadable" }, 422);
      const sb = deps.admin();
      if (!(await deps.open(sb))) return c.json({ error: "We can't read photos right now. Type the reading.", code: "limit" }, 429);
      await deps.profile(sb, user);
      if (!(await deps.hit(sb, user.id, "scan", 30))) return c.json({ error: "Too many scans this hour", code: "limit" }, 429);
      return c.json(await deps.read(photo, user.id) as Record<string, unknown>);
    } catch (err) {
      if (err instanceof ProviderBlockedError) return blockedReply(c, err, "plug");
      const { status, body } = publicError("odometer scan", err, "Could not read the odometer");
      return c.json(body, status);
    }
  });
}
