/** Ask a shop to hold a part, the customer's side. Plan: docs/plans/plug-store-stock.md §16.5. The rules are in the database (partners.plug_ask_hold). */
import type { Context, Hono } from "npm:hono@4.3.11";
import type { SupabaseClient, User } from "npm:@supabase/supabase-js@2";
import { z } from "https://deno.land/x/zod@v3.24.2/mod.ts";

export type HoldsDeps = {
  admin: () => SupabaseClient; who: (c: Context) => Promise<User>;
  allowed: (sb: SupabaseClient, userId: string, flag: string) => Promise<boolean>;
  /** False: too many this hour. */
  hit: (sb: SupabaseClient, userId: string, action: string, max: number) => Promise<boolean>;
  profile: (sb: SupabaseClient, user: User) => Promise<string | null>;
};
type Refusal = { code?: string; message?: string; details?: string | null };
const OOPS = "Something went wrong. Try again.";
const id = z.string().uuid();

export const askBody = z.object({
  place: z.string().min(1).max(100),
  item: id,
  qty: z.number().int("Use a whole number").min(1, "Ask for 1 or more").max(10, "10 at most"),
  price: z.number().min(0).max(9_999_999_999).nullable(),
  // deno-lint-ignore no-control-regex
  name: z.string().transform((v) => v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim()).pipe(z.string().min(2, "Type your name").max(60, "Use 60 letters or fewer")),
  phone: z.string().trim().min(5, "Type your phone number").max(30, "Check this phone number").regex(/^\+?[\d\s().-]+$/, "Check this phone number"),
  day: z.enum(["today", "tomorrow"]),
}).strict();

/** A refusal from the database (SQLSTATE PTxxx, details in DETAIL), or something broken. */
export function answerFor(e: Refusal): { status: number; body: Record<string, unknown> } {
  const status = /^PT(4\d\d)$/.exec(e.code ?? "")?.[1];
  if (status) {
    let extra: Record<string, unknown> = {};
    try { extra = JSON.parse(e.details || "{}"); } catch { /* no details */ }
    return { status: Number(status), body: { code: "refused", ...extra, error: e.message || OOPS } };
  }
  if (["23505", "40P01", "55P03", "40001"].includes(e.code ?? "")) return { status: 409, body: { code: "busy", error: OOPS } };
  console.error("[holds] database error", e.code ?? "", e.message ?? "");
  return { status: 500, body: { code: "server_error", error: OOPS } };
}

export function registerHolds(app: Hono, deps: HoldsDeps) {
  const run = (what: (c: Context, sb: SupabaseClient, user: User) => Promise<Response>) => async (c: Context) => {
    c.header("Cache-Control", "no-store");
    let user: User;
    try { user = await deps.who(c); } catch (err) {
      // No sign-in, someone who isn't in Roam Plug, or the sign-in check itself failing: three different answers.
      const why = err instanceof Error ? err.message : "";
      if (why === "Sign in required") return c.json({ code: "signed_out", error: why }, 401);
      if (why.startsWith("This account can't")) return c.json({ code: "no_account", error: why }, 403);
      console.error("[holds] sign-in check failed");
      return c.json({ code: "try_again", error: OOPS }, 503);
    }
    try { return await what(c, deps.admin(), user); } catch (err) {
      const { status, body } = answerFor(err as Refusal);
      return c.json(body, status as 400);
    }
  };
  const call = async <T>(sb: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await sb.schema("partners").rpc(fn, args);
    if (error) throw error;
    return data as T;
  };
  /** The request's own key, with a print of what it asks for: a repeat gets the first answer, never a second ask. */
  const key = async (c: Context, asked: string): Promise<string | null> => {
    const k = (c.req.header("Idempotency-Key") ?? "").trim();
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(k)) return null;
    const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${c.req.path}\n${asked}`));
    return `${k}|${Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32)}`;
  };
  const missing = (c: Context) => c.json({ code: "not_found", error: "We couldn't find that." }, 404);

  app.post("/holds", run(async (c, sb, user) => {
    const text = await c.req.text();
    let sent: unknown = null;
    if (text.length <= 4096) try { sent = JSON.parse(text); } catch { /* refused below */ }
    const got = askBody.safeParse(sent);
    if (!got.success) {
      const errors: Record<string, string> = {};
      for (const i of got.error.issues) errors[String(i.path[0] ?? "")] ??= i.message;
      return c.json({ code: "invalid", error: errors.name || errors.phone || errors.qty || "Check what you typed and try again.", fieldErrors: errors }, 422);
    }
    const k = await key(c, text);
    if (!k) return c.json({ code: "request_key", error: OOPS }, 422);
    if (!(await deps.allowed(sb, user.id, "plug.parts"))) return c.json({ code: "off", error: "Parts is turned off right now." }, 403);
    if (!(await deps.hit(sb, user.id, "hold", 60))) return c.json({ code: "too_many", error: "Too many tries this hour. Call the shop." }, 429);
    await deps.profile(sb, user);
    return c.json(await call<{ id: string }>(sb, "plug_ask_hold", { p_user: user.id, d: got.data, p_key: k }), 201);
  }));
  app.get("/holds", run(async (c, sb, user) => c.json({ rows: await call<Record<string, unknown>[]>(sb, "plug_my_holds", { p_user: user.id }) })));
  app.get("/holds/:id", run(async (c, sb, user) => {
    const ask = id.safeParse(c.req.param("id"));
    if (!ask.success) return missing(c);
    const [hold] = await call<unknown[]>(sb, "plug_my_holds", { p_user: user.id, p_ask: ask.data });
    return hold ? c.json({ hold }) : missing(c);
  }));
  app.post("/holds/:id/cancel", run(async (c, sb, user) => {
    const ask = id.safeParse(c.req.param("id"));
    if (!ask.success) return missing(c);
    const k = await key(c, "");
    if (!k) return c.json({ code: "request_key", error: OOPS }, 422);
    return c.json(await call<{ id: string }>(sb, "plug_cancel_hold", { p_user: user.id, p_ask: ask.data, p_key: k }));
  }));
}
