/** The phone app's alerts: which phone is whose (docs/plans/plug-website.md §17). A phone's token is never logged or sent back. */
import type { Context, Hono } from "npm:hono@4.3.11";
import type { SupabaseClient, User } from "npm:@supabase/supabase-js@2";

export type PhoneDeps = { admin: () => SupabaseClient; who: (c: Context) => Promise<User>; profile: (sb: SupabaseClient, user: User) => Promise<unknown> };
const TOKEN = /^[\w:%.-]{20,4096}$/, ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The sign-in this call came with. Read only after the sign-in service said the token is good. */
export function sessionOf(header: string): string | null {
  try {
    const id = JSON.parse(atob(header.replace(/^Bearer\s+/i, "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).session_id;
    return typeof id === "string" && ID.test(id) ? id : null;
  } catch { return null; }
}
async function sent(c: Context): Promise<{ token: string; version: number } | null> {
  const raw = await c.req.text(); if (raw.length > 8192) return null;
  try { const b = JSON.parse(raw), v = b?.version ?? 0; return typeof b?.token === "string" && TOKEN.test(b.token) && Number.isInteger(v) && v >= 0 && v <= 1e9 ? { token: b.token, version: v } : null; } catch { return null; }
}

export function registerPhones(app: Hono, deps: PhoneDeps) {
  const tooMany = async (sb: SupabaseClient, key: string, max: number) => { const { data, error } = await sb.schema("partners").rpc("take_token", { p_key: key, p_max: max, p_window_seconds: 3600 }); if (error) throw error; return data != null; };
  const run = (what: (c: Context) => Promise<Response>) => async (c: Context) => {
    try { return await what(c); } catch (err) { console.error("[phones]", (err as { message?: string })?.message || "failed"); return c.json({ error: "Couldn't save it" }, 500); }
  };
  // This phone's own details, sent again when the app opens.
  app.post("/phones", run(async (c) => {
    let user: User; try { user = await deps.who(c); } catch { return c.json({ error: "Sign in required" }, 401); }
    const b = await sent(c); if (!b) return c.json({ error: "Alerts don't work on this phone" }, 422);
    const session = sessionOf(c.req.header("Authorization") || ""); if (!session) return c.json({ error: "Sign in required" }, 401);
    const sb = deps.admin(); if (await tooMany(sb, `plug-phone:${user.id}`, 60)) return c.json({ error: "Too many tries. Wait a while." }, 429);
    await deps.profile(sb, user);
    const { data, error } = await sb.schema("explorer").rpc("save_phone", { p_user: user.id, p_session: session, p_token: b.token, p_version: b.version });
    if (error) throw error;
    return data ? c.json({ ok: true }) : c.json({ error: "Sign in required" }, 401);
  }));
  // Signing out: the sign-in may be gone already, so holding the phone's token is enough. The answer never says if it was there.
  app.post("/phones/forget", run(async (c) => {
    const b = await sent(c); if (!b) return c.json({ error: "Alerts don't work on this phone" }, 422);
    const ip = (c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for") ?? "unknown").split(",")[0].trim().slice(0, 64);
    const print = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip)))].slice(0, 12).map((x) => x.toString(16).padStart(2, "0")).join("");
    const sb = deps.admin(); if (await tooMany(sb, `plug-forget-phone:${print}`, 60)) return c.json({ error: "Too many tries. Wait a while." }, 429);
    const { error } = await sb.schema("explorer").rpc("forget_phone", { p_token: b.token });
    if (error) throw error;
    return c.json({ ok: true });
  }));
}
