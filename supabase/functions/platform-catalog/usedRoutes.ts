/** How many people get started with Roam Plug. docs/plans/plug-home-and-signup.md §6. Anyone's phone may say it; nothing about who, which phone or where is asked or kept. */
import type { Context, Hono } from "https://deno.land/x/hono@v4.3.11/mod.ts";
import { type StockDeps, whoAsks } from "./stockRoutes.ts";

export const USED = ["first_open", "open", "answer_1", "answer_2", "answer_3", "answer_4", "asked", "later", "wall", "wall_back", "back_week_2"];
const A_MINUTE = 30;
export type Used = { p_what: string; p_way: string; p_country: string | null; p_first: string | null };
/** What the phone said, or nothing when any part of it isn't one of ours. */
export function readUsed(raw: string): Used | null {
  if (raw.length > 1024) return null;
  let b: Record<string, unknown> | null;
  try { b = JSON.parse(raw); } catch { return null; }
  if (!b || typeof b !== "object" || Array.isArray(b)) return null;
  const { what, way, country, first } = b;
  if (typeof what !== "string" || !USED.includes(what) || (way !== "foot" && way !== "drive")) return null;
  if (country != null && (typeof country !== "string" || !/^[A-Z]{2}$/.test(country))) return null;
  if (what !== "back_week_2") return { p_what: what, p_way: way, p_country: country ?? null, p_first: null };
  if (typeof first !== "string" || !/^20\d\d-\d\d-\d\d$/.test(first) || Number.isNaN(Date.parse(first))) return null;
  return { p_what: what, p_way: way, p_country: country ?? null, p_first: first };
}
// deno-lint-ignore no-explicit-any
export function registerUsedRoutes(app: Hono<any>, deps: { limit: StockDeps["rpc"]; count: StockDeps["rpc"]; salt: string }) {
  app.post("/used", async (c: Context) => {
    const say = (status: 200 | 400 | 413 | 429 | 500, body: Record<string, unknown>, more = {}) => c.json(body, status, { "Cache-Control": "no-store", ...more });
    try {
      if (Number(c.req.header("content-length") || 0) > 1024) return say(413, { error: "Try again" });
      const used = readUsed(await c.req.text());
      if (!used) return say(400, { error: "Try again" });
      const raw = new TextEncoder().encode([deps.salt, whoAsks(c.req.raw.headers)].join("|"));
      const who = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", raw)), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
      const wait = await deps.limit("take_token", { p_key: `plug-used:${who}`, p_max: A_MINUTE, p_window_seconds: 60 });
      if (wait.error) throw new Error(wait.error.message);
      if (wait.data != null) return say(429, { error: "Wait a minute, then try again" }, { "Retry-After": String(wait.data) });
      const done = await deps.count("count_use", used);
      if (done.error) throw new Error(done.error.message);
      return say(200, { ok: true });
    } catch (err) {
      console.error("[used]", err instanceof Error ? err.message : "failed");
      return say(500, { error: "Couldn't count it" });
    }
  });
}
