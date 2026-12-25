/** Places near someone, one search, and towns to choose, for Roam Plug. Plan: docs/plans/roam-plug-revamp.md §11.
 *  Public. The phone sends a point rounded to about 1 km; it is used to answer and never kept. */
import type { Context, Hono } from "https://deno.land/x/hono@v4.3.11/mod.ts";
import { whoAsks } from "./stockRoutes.ts";

type Row = Record<string, unknown> & { id?: string; type?: string };
export type NearbyDeps = {
  // deno-lint-ignore no-explicit-any
  rpc: (schema: string, fn: string, args: Record<string, unknown>) => PromiseLike<{ data: any; error: { message?: string } | null }>;
  /** Adds JAA's published prices to gas stations with a gap. */
  jaa: (rows: Row[]) => Promise<Row[]>;
  salt: string;
};
export const LOOK_A_MINUTE = 60;
export const TYPE_A_MINUTE = 30;
export const FARTHEST = 50_000;

class Bad extends Error {
  constructor(readonly status: 400 | 429, message: string, readonly retryAfter?: number) { super(message); }
}
export function country(raw: string | undefined): string {
  const code = (raw ?? "").toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) throw new Bad(400, "Choose a country");
  return code;
}
/** Both or neither. Rounded again here, so a phone that sends more says no more. */
export function point(lat: string | undefined, lng: string | undefined, need: boolean): { lat: number; lng: number } | null {
  if (!lat && !lng && !need) return null;
  const a = Number(lat || NaN), b = Number(lng || NaN);
  if (!(Math.abs(a) <= 90) || !(Math.abs(b) <= 180)) throw new Bad(400, "Choose where to look");
  return { lat: Math.round(a * 100) / 100, lng: Math.round(b * 100) / 100 };
}
export function slugs(raw: string | undefined): string[] {
  const list = (raw ?? "").split(",").filter(Boolean);
  if (list.length > 40 || list.some((s) => !/^[a-z0-9_]{2,40}$/.test(s))) throw new Bad(400, "Choose what to look for");
  return list;
}
export function words(raw: string | undefined, least: number): string {
  const q = (raw ?? "").replaceAll("\0", "").trim();
  if (q.length > 80) throw new Bad(400, "Use fewer words");
  if (q.length < least) throw new Bad(400, `Type ${least} letters or more`);
  return q;
}

// deno-lint-ignore no-explicit-any
export function registerNearbyRoutes(app: Hono<any>, deps: NearbyDeps) {
  const call = async <T>(schema: string, fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await deps.rpc(schema, fn, args);
    if (error) throw new Error(`${fn}: ${error.message ?? "failed"}`);
    return data as T;
  };
  const limit = async (c: Context, what: string, most: number) => {
    const raw = new TextEncoder().encode(`${deps.salt}|${whoAsks(c.req.raw.headers)}`);
    const who = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", raw)), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
    const wait = await call<number | null>("partners", "take_token", { p_key: `${what}:${who}`, p_max: most, p_window_seconds: 60 });
    if (wait != null) throw new Bad(429, "Wait a minute, then try again", wait);
  };
  const answer = (sorry: string, what: (c: Context) => Promise<Record<string, unknown>>) => async (c: Context) => {
    try {
      return c.json(await what(c), 200, { "Cache-Control": "public, max-age=60" });
    } catch (err) {
      if (err instanceof Bad) return c.json({ error: err.message }, err.status, { "Cache-Control": "no-store", ...(err.retryAfter ? { "Retry-After": String(err.retryAfter) } : {}) });
      console.error("[nearby]", err instanceof Error ? err.message : "failed");
      return c.json({ error: sorry }, 500, { "Cache-Control": "no-store" });
    }
  };

  app.get("/v1/nearby", answer("Couldn't load places", async (c) => {
    const at = point(c.req.query("lat"), c.req.query("lng"), true)!;
    const metres = Number(c.req.query("metres") || FARTHEST);
    if (!(metres > 0)) throw new Bad(400, "Choose how far");
    const args = { p_country: country(c.req.query("country")), p_lat: at.lat, p_lng: at.lng, p_types: slugs(c.req.query("types")), p_has: slugs(c.req.query("has")), p_must: slugs(c.req.query("must")), p_metres: Math.round(Math.min(metres, FARTHEST)) };
    await limit(c, "plug-near", LOOK_A_MINUTE);
    return { rows: await deps.jaa(await call<Row[]>("places", "plug_nearby", args)), next: null };
  }));

  app.get("/v1/search", answer("Couldn't search", async (c) => {
    const code = country(c.req.query("country")), q = words(c.req.query("q"), 2), at = point(c.req.query("lat"), c.req.query("lng"), false);
    await limit(c, "plug-search", TYPE_A_MINUTE);
    const [towns, places] = await Promise.all([
      call<Row[]>("geo", "plug_towns", { p_country: code, p_words: q, p_limit: 5 }),
      call<Row[]>("places", "plug_search", { p_country: code, p_words: q, p_lat: at?.lat ?? null, p_lng: at?.lng ?? null }),
    ]);
    return { towns, places };
  }));

  app.get("/v1/towns", answer("Couldn't load towns", async (c) => {
    const args = { p_country: country(c.req.query("country")), p_words: words(c.req.query("q"), 0), p_limit: 30 };
    await limit(c, "plug-search", TYPE_A_MINUTE);
    return { rows: await call<Row[]>("geo", "plug_towns", args), next: null };
  }));

  /** Beside /v1/places/:id, which older copies of the app use. This one has the hours, phone and prices too. */
  app.get("/v1/place-page/:id", answer("Couldn't load this place", async (c) => {
    const id = c.req.param("id");
    if (id.length > 80) return { place: null };
    await limit(c, "plug-near", LOOK_A_MINUTE);
    const place = await call<Row | null>("places", "plug_place", { p_id: id });
    return { place: place ? (await deps.jaa([place]))[0] : null };
  }));
}
