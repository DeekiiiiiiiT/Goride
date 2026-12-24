/** Which shops have a part, for Roam Plug. Plan: docs/plans/plug-store-stock.md §7. Anyone may ask, signed in or not.
 *  What a customer may see is decided in the database (partners.on_plug_item); this file checks the question, limits it
 *  and passes the answer on. Roam Plug asks with /v1/ in front. */
import type { Context, Hono } from "https://deno.land/x/hono@v4.3.11/mod.ts";

export type StockDeps = {
  /** A function in the partners schema. */
  // deno-lint-ignore no-explicit-any
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: any; error: { message?: string } | null }>;
  /** Mixed into the address before it's counted, so what's kept can't be turned back into one. */
  salt: string;
};

export const STOCK_A_MINUTE = 30;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class Bad extends Error {
  constructor(readonly status: 400 | 404 | 429, message: string, readonly retryAfter?: number) { super(message); }
}

/** Cloudflare writes cf-connecting-ip itself, over whatever a caller sent. Without it we take the first in
 *  the list: a caller can type that one, but the last is our own proxy, and everyone would share its limit. An IPv6 home has millions of addresses: its first half counts. */
export function whoAsks(headers: Headers): string {
  const ip = (headers.get("cf-connecting-ip") ?? headers.get("x-forwarded-for")?.split(",")[0] ?? "").trim().toLowerCase();
  if (!ip.includes(":") || ip.startsWith("::ffff:")) return ip || "unknown";
  const [head, tail] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const all = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return all.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, "")).join(":");
}

// deno-lint-ignore no-explicit-any
export function registerStockRoutes(app: Hono<any>, deps: StockDeps) {
  const call = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await deps.rpc(fn, args);
    if (error) throw new Error(`${fn}: ${error.message ?? "failed"}`);
    return data as T;
  };
  const limit = async (c: Context) => {
    const raw = new TextEncoder().encode(`${deps.salt}|${whoAsks(c.req.raw.headers)}`);
    const key = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", raw)), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
    const wait = await call<number | null>("take_token", { p_key: `plug-stock:${key}`, p_max: STOCK_A_MINUTE, p_window_seconds: 60 });
    if (wait != null) throw new Bad(429, "Wait a minute, then try again", wait);
  };
  /** Kept for 30 seconds, never longer when old: a part sold now is gone within a minute. */
  const stock = (what: (c: Context) => Promise<unknown>) => async (c: Context) => {
    try {
      const body = await what(c);
      return c.json(body as Record<string, unknown>, 200, { "Cache-Control": c.req.method === "GET" ? "public, max-age=30" : "no-store" });
    } catch (err) {
      if (err instanceof Bad) return c.json({ error: err.message }, err.status, { "Cache-Control": "no-store", ...(err.retryAfter ? { "Retry-After": String(err.retryAfter) } : {}) });
      console.error("[stock]", err instanceof Error ? err.message : "failed");
      return c.json({ error: "Couldn't load shops" }, 500, { "Cache-Control": "no-store" });
    }
  };
  const missing = () => new Bad(404, "We couldn't find that");
  const uuid = (v: string | undefined): string => { if (!v || !UUID.test(v)) throw missing(); return v; };
  const car = (c: Context) => {
    const v = c.req.query("variant"), y = c.req.query("year");
    if (v && !UUID.test(v)) throw new Bad(400, "Choose a car first");
    if (y && !/^(19|20)\d\d$/.test(y)) throw new Bad(400, "Check the year");
    return { p_car: v || null, p_year: y ? Number(y) : null };
  };
  const words = (raw: unknown, need: boolean): string | null => {
    const q = typeof raw === "string" ? raw.replaceAll("\0", "").trim() : "";
    if (q.length > 80) throw new Bad(400, "Use fewer words");
    if (need && q.replace(/[\s\-./]/g, "").length < 3) throw new Bad(400, "Type 3 letters or more");
    return q || null;
  };
  const after = (c: Context): number => {
    const v = c.req.query("after");
    if (v && !/^\d{1,3}$/.test(v)) throw new Bad(400, "Try again");
    return v ? Number(v) : 0;
  };

  app.get("/parts/:id", stock(async (c) => {
    const id = uuid(c.req.param("id"));
    await limit(c);
    const part = await call<unknown>("plug_part", { p_part: id });
    if (!part) throw missing();
    return { part };
  }));
  app.get("/parts/:id/shops", stock(async (c) => {
    const args = { p_part: uuid(c.req.param("id")), ...car(c) };
    await limit(c);
    const found = await call<unknown>("plug_part_shops", args);
    if (!found) throw missing();
    return found;
  }));
  app.get("/car-stock", stock(async (c) => {
    const args = car(c);
    if (!args.p_car) throw new Bad(400, "Choose a car first");
    await limit(c);
    return { parts: await call<unknown>("plug_car_stock", args) };
  }));
  app.get("/find-parts", stock(async (c) => {
    const args = { p_place: null, p_query: words(c.req.query("q"), true), ...car(c), p_after: after(c) };
    await limit(c);
    return await call("plug_find", args);
  }));
  /** The person stopped typing and nobody had it. We look again ourselves before we keep the words. */
  app.post("/nobody-had", stock(async (c) => {
    const b = await c.req.json().catch(() => null) as { q?: unknown; variant?: unknown } | null;
    const q = words(b?.q, true);
    const v = typeof b?.variant === "string" && UUID.test(b.variant) ? b.variant : null;
    await limit(c);
    const found = await call<{ rows: unknown[] }>("plug_find", { p_place: null, p_query: q, p_car: null, p_year: null, p_after: 0 });
    if (!found.rows.length) await call("plug_nobody_had", { p_query: q, p_car: v });
    return { ok: true };
  }));
  app.get("/shops/:place", stock(async (c) => {
    const place = (c.req.param("place") ?? "").slice(0, 100);
    await limit(c);
    const shop = await call<unknown>("plug_shop", { p_place: place });
    if (!shop) throw missing();
    return { shop };
  }));
  app.get("/shops/:place/parts", stock(async (c) => {
    const args = { p_place: (c.req.param("place") ?? "").slice(0, 100), p_query: words(c.req.query("q"), false), ...car(c), p_after: after(c) };
    await limit(c);
    const found = await call<unknown>("plug_find", args);
    if (!found) throw missing();
    return found;
  }));
}
