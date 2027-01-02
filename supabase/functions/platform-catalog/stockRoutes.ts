/** Which shops have a part, for Roam Plug. Plan: docs/plans/plug-store-stock.md §7. Anyone may ask, signed in or not.
 *  What a customer may see is decided in the database (partners.on_plug_item); this file checks the question, limits it
 *  and passes the answer on. Roam Plug asks with /v1/ in front. */
import type { Context, Hono } from "https://deno.land/x/hono@v4.3.11/mod.ts";
import { clientIp } from "../_shared/clientIp.ts";

export type StockDeps = {
  /** A function in the partners schema. */
  // deno-lint-ignore no-explicit-any
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: any; error: { message?: string } | null }>;
  /** Mixed into the address before it's counted, so what's kept can't be turned back into one. */
  salt: string;
};

export const STOCK_A_MINUTE = 30;
const KINDS = ["look", "call", "whatsapp", "directions"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class Bad extends Error {
  constructor(readonly status: 400 | 404 | 429, message: string, readonly retryAfter?: number) { super(message); }
}

/** The connection a call came from: the one rule every function uses. */
export const whoAsks = clientIp;

/** What every open call here does: ask the database, limit, and answer with one plain sentence when it can't. */
export function openCalls(deps: StockDeps, seconds: number, oops: string) {
  const call = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await deps.rpc(fn, args);
    if (error) throw new Error(`${fn}: ${error.message ?? "failed"}`);
    return data as T;
  };
  /** The connection, scrambled. With more words it's a different one for each of them, so two can't be matched up. */
  const scrambled = async (c: Context, ...more: string[]) => {
    const raw = new TextEncoder().encode([deps.salt, whoAsks(c.req.raw.headers), ...more].join("|"));
    return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", raw)), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
  };
  const limit = async (c: Context, what = "plug-stock", max = STOCK_A_MINUTE) => {
    const wait = await call<number | null>("take_token", { p_key: `${what}:${await scrambled(c)}`, p_max: max, p_window_seconds: 60 });
    if (wait != null) throw new Bad(429, "Wait a minute, then try again", wait);
  };
  /** `keep` false: it can change any second, so it is asked for every time. */
  const answer = (what: (c: Context) => Promise<unknown>, keep = true) => async (c: Context) => {
    try {
      const body = await what(c);
      return c.json(body as Record<string, unknown>, 200, { "Cache-Control": c.req.method === "GET" && keep ? `public, max-age=${seconds}` : "no-store" });
    } catch (err) {
      if (err instanceof Bad) return c.json({ error: err.message }, err.status, { "Cache-Control": "no-store", ...(err.retryAfter ? { "Retry-After": String(err.retryAfter) } : {}) });
      console.error("[stock]", err instanceof Error ? err.message : "failed");
      return c.json({ error: oops }, 500, { "Cache-Control": "no-store" });
    }
  };
  return { call, scrambled, limit, answer };
}
export const missing = () => new Bad(404, "We couldn't find that");
export const placeOf = (c: Context) => (c.req.param("place") ?? "").slice(0, 100);

// deno-lint-ignore no-explicit-any
export function registerStockRoutes(app: Hono<any>, deps: StockDeps) {
  // Kept for 30 seconds, never longer when old: a part sold now is gone within a minute.
  const { call, scrambled, limit, answer: stock } = openCalls(deps, 30, "Couldn't load shops");
  /** A phone sends the same want once a week. This stops one connection from pushing it up the stores' list. */
  const newWant = async (c: Context, want: string) => await call<number | null>("take_token", { p_key: `plug-want:${await scrambled(c, want.toLowerCase())}`, p_max: 5, p_window_seconds: 86400 }) == null;
  const uuid = (v: string | undefined): string => { if (!v || !UUID.test(v)) throw missing(); return v; };
  const car = (c: Context) => {
    const v = c.req.query("variant"), y = c.req.query("year");
    if (v && !UUID.test(v)) throw new Bad(400, "Choose a car first");
    if (y && !/^(19|20)\d\d$/.test(y)) throw new Bad(400, "Check the year");
    return { p_car: v || null, p_year: y ? Number(y) : null };
  };
  /** Whether this car's ID label is in. Without it, only a part every version takes is said to fit. */
  const label = (c: Context) => ({ p_label: c.req.query("label") === "1" });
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
    const args = { p_part: uuid(c.req.param("id")), ...car(c), ...label(c) };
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
    const args = { p_place: null, p_query: words(c.req.query("q"), true), ...car(c), ...label(c), p_after: after(c) };
    await limit(c);
    return await call("plug_find", args);
  }));
  /** The person stopped typing and nobody had it. We look again ourselves before we keep the words. */
  app.post("/nobody-had", stock(async (c) => {
    const b = await c.req.json().catch(() => null) as { q?: unknown; partId?: unknown; variant?: unknown } | null;
    const v = typeof b?.variant === "string" && UUID.test(b.variant) ? b.variant : null;
    if (b?.partId !== undefined) {
      const part = uuid(typeof b.partId === "string" ? b.partId : undefined);
      await limit(c);
      const has = await call<{ shops: unknown[]; swaps: unknown[] } | null>("plug_part_shops", { p_part: part, p_car: null, p_year: null });
      if (has && !has.shops.length && !has.swaps.length && await newWant(c, part)) await call("plug_nobody_had_part", { p_part: part, p_car: v });
      return { ok: true };
    }
    const q = words(b?.q, true);
    await limit(c);
    const found = await call<{ rows: unknown[] }>("plug_find", { p_place: null, p_query: q, p_car: null, p_year: null, p_after: 0 });
    if (!found.rows.length && await newWant(c, q ?? "")) await call("plug_nobody_had", { p_query: q, p_car: v });
    return { ok: true };
  }));
  app.get("/shops/:place", stock(async (c) => {
    const place = placeOf(c);
    await limit(c);
    const shop = await call<unknown>("plug_shop", { p_place: place });
    if (!shop) throw missing();
    return { shop };
  }));
  app.get("/shops/:place/parts", stock(async (c) => {
    const args = { p_place: placeOf(c), p_query: words(c.req.query("q"), false), ...car(c), ...label(c), p_after: after(c) };
    // Only what's for their own vehicle, and the part they tapped to get here. Copies of the app from before this don't ask for it.
    const mine = c.req.query("mine") === "1", item = c.req.query("item");
    await limit(c);
    const found = mine ? await call<unknown>("plug_shop_parts", { ...args, p_item: item && UUID.test(item) ? item : null }) : await call<unknown>("plug_find", args);
    if (!found) throw missing();
    return found;
  }));
  /** The photos Roam checked. Not found when the part isn't showing in this shop now. */
  app.get("/shops/:place/parts/:item/photos", stock(async (c) => {
    const args = { p_place: placeOf(c), p_item: uuid(c.req.param("item")) };
    await limit(c);
    const photos = await call<unknown[] | null>("plug_item_photos", args);
    if (!photos) throw missing();
    return { photos };
  }));
  /** One more look or tap for the shop's own numbers. The answer never says whether it counted. Its own limit: it never uses up searches. */
  app.post("/shops/:place/count", stock(async (c) => {
    const place = placeOf(c);
    const b = await c.req.json().catch(() => null) as { kind?: unknown } | null;
    if (typeof b?.kind !== "string" || !KINDS.includes(b.kind)) throw new Bad(400, "Try again");
    await limit(c, "plug-count");
    await call("plug_count", { p_place: place, p_kind: b.kind, p_who: await scrambled(c, place, b.kind) });
    return { ok: true };
  }));
}
