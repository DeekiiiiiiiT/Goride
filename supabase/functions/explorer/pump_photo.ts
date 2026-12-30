/** Log fuel's second photo: the pump or the receipt in, what they paid and the litres out. The photo isn't kept.
 *  Plan: docs/plans/plug-home-and-signup.md §4.6, rules 16 to 18. */
import type { Context, Hono } from "npm:hono@4.3.11";
import type { SupabaseClient, User } from "npm:@supabase/supabase-js@2";
import { blockedReply } from "../_fleet-server/ai_allowance.ts";
import { ProviderBlockedError } from "../_fleet-server/api_usage_logger.ts";
import { type PumpCountry, sureOnly } from "../_fleet-server/pump_words.ts";
import { cleanJpeg } from "./plug_things.ts";

type Numbers = { amount: number | null; litres: number | null };
export type PumpDeps = {
  admin: () => SupabaseClient;
  who: (c: Context) => Promise<User>;
  profile: (sb: SupabaseClient, user: User) => Promise<unknown>;
  /** Is there money left for Roam Plug's photos today? */
  open: (sb: SupabaseClient) => Promise<boolean>;
  /** The paid reader. Null when this server has no key for it. */
  read: ((photo: Uint8Array, country: PumpCountry, userId: string) => Promise<Numbers>) | null;
  /** A test copy on this computer: the numbers are written after the picture. */
  standIn: boolean;
};
const MOST = 5 * 1024 * 1024;
const LIMIT: Record<string, string> = { day: "That's today's photo limit. Type the numbers", month: "That's this month's photo limit. Type the numbers" };

type Country = { currency: string | null; money_sign: string | null; fuel_low: number | string | null; fuel_high: number | string | null };
export function pumpCountry(c: Country | null): PumpCountry {
  const sign = c?.money_sign || "", low = Number(c?.fuel_low), high = Number(c?.fuel_high);
  return { money: [c?.currency, sign ? `(${sign})` : ""].filter(Boolean).join(" ") || "the local money", litre: low > 0 && high > low ? { low: `${sign}${low}`, high: `${sign}${high}` } : null };
}
export function standInPump(bytes: Uint8Array): Numbers {
  const all = new TextDecoder().decode(bytes), at = all.lastIndexOf("ROAMPUMP{");
  return at < 0 ? { amount: null, litres: null } : sureOnly(JSON.parse(all.slice(at + 8)));
}

export function registerPumpPhoto(app: Hono, deps: PumpDeps) {
  app.post("/pump-scan", async (c) => {
    let user: User;
    try { user = await deps.who(c); } catch (err) { return c.json({ error: err instanceof Error ? err.message : "Sign in required" }, 401); }
    const sb = deps.admin(); let slot: string | null = null;
    const giveBack = async () => { if (slot) { const { error } = await sb.schema("explorer").from("pump_read").delete().eq("id", slot); if (error) console.error("[pump photo] not given back", error.message); } };
    try {
      if (Number(c.req.header("Content-Length") || 0) > MOST + 100_000) return c.json({ error: "That photo is too big. Type the numbers", code: "too_big" }, 413);
      const form = await c.req.parseBody(), file = form.file, code = typeof form.country === "string" && /^[A-Z]{2}$/.test(form.country) ? form.country : null;
      if (!(file instanceof File) || !file.size) return c.json({ error: "Take a photo first" }, 400);
      // Refused before anything is paid for or counted.
      if (file.size > MOST) return c.json({ error: "That photo is too big. Type the numbers", code: "too_big" }, 413);
      if (!deps.read && !deps.standIn) return c.json({ error: "We can't read photos right now. Type the numbers", code: "down" }, 503);
      const sent = new Uint8Array(await file.arrayBuffer());
      // Where and when the photo was taken never leaves with it.
      const photo = cleanJpeg(sent);
      if (!photo) return c.json({ error: "We couldn't open that photo. Type the numbers", code: "unreadable" }, 422);
      if (!(await deps.open(sb))) return c.json({ error: "We can't read photos right now. Type the numbers", code: "limit" }, 429);
      await deps.profile(sb, user);
      const { data: country, error: countryError } = code ? await sb.schema("geo").from("country").select("currency,money_sign,fuel_low,fuel_high").eq("code", code).eq("status", "live").maybeSingle() : { data: null, error: null };
      if (countryError) throw countryError;
      const { data, error } = await sb.schema("explorer").rpc("start_pump_read", { p_user: user.id });
      if (error) throw error;
      const { id, refused } = data as { id?: string; refused?: string };
      if (refused || !id) return c.json({ error: LIMIT[refused || "day"], code: "limit" }, 429);
      slot = id;
      const { amount, litres } = deps.read ? await deps.read(photo, pumpCountry(country as Country | null), user.id) : standInPump(sent);
      return c.json({ amount, litres });
    } catch (err) {
      // Nothing was read, so it doesn't use up one of their photos.
      await giveBack();
      if (err instanceof ProviderBlockedError) return blockedReply(c, err, "plug");
      console.error("[pump photo]", (err as { message?: string })?.message || "failed");
      return c.json({ error: "We couldn't read it. Type the numbers", code: "down" }, 503);
    }
  });
}
