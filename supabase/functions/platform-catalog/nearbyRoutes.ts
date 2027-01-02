/** Places near someone, one search, towns to choose, taxi routes and the nearest help, for Roam Plug. Plan: docs/plans/roam-plug-revamp.md §11.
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
/** Places are only told this far out, whatever is asked: nobody takes the whole list. 10 km, and the phone's point can be 900 m off. */
export const FARTHEST = 10_900;
/** With nothing that close, the nearest one may be this far. */
export const NEAREST = 50_000;

/** Repairs and parts are sold through Roam's own partners: nobody is sent to another mechanic or parts store. */
const SOLD = ["mechanic_garage", "tyre_shop", "roadside_assistance", "parts_store"];
const ours = (rows: Row[]) => rows.filter((r) => !SOLD.includes(r.type ?? "") || r.shop === true || r.garage === true);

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

/** A town's code, as the lists give it. */
export function townId(raw: string | undefined, need: boolean): string | null {
  if (!raw && !need) return null;
  if (!/^[A-Z]{2}[A-Z0-9]{2,20}$/.test(raw ?? "")) throw new Bad(400, "Choose a town");
  return raw!;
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

  /** Only screens that know about buses ask for them: the phone app people already have gets exactly what it always got. */
  const withBuses = (c: Context) => c.req.query("buses") === "1";

  app.get("/v1/nearby", answer("Couldn't load places", async (c) => {
    const at = point(c.req.query("lat"), c.req.query("lng"), true)!;
    const metres = Number(c.req.query("metres") || FARTHEST);
    if (!(metres > 0)) throw new Bad(400, "Choose how far");
    const args = { p_country: country(c.req.query("country")), p_lat: at.lat, p_lng: at.lng, p_types: slugs(c.req.query("types")), p_has: slugs(c.req.query("has")), p_must: slugs(c.req.query("must")), p_metres: Math.round(Math.min(metres, FARTHEST)) };
    await limit(c, "plug-near", LOOK_A_MINUTE);
    const found = ours(await call<Row[]>("places", "plug_nearby", args));
    // Nothing that close: the nearest one, so the country isn't an empty screen.
    const near = found.length ? found : ours(await call<Row[]>("places", "plug_nearby", { ...args, p_metres: NEAREST, p_limit: 200 })).slice(0, 1);
    const tolls = near.some((r) => r.type === "toll_plaza") ? new Map((await call<Row[]>("places", "plug_tolls", { p_country: args.p_country })).map((r) => [r.id, r.toll])) : null;
    const rows = tolls ? near.map((r) => (tolls.has(r.id) ? { ...r, toll: tolls.get(r.id) } : r)) : near;
    return { rows: await deps.jaa(rows), next: null };
  }));

  /** Every toll and its prices. The one list that is given away whole: anyone should know what a toll costs. Not /v1/tolls: app copies people already have read that one another way. */
  app.get("/v1/toll-prices", answer("Couldn't load tolls", async (c) => {
    const code = country(c.req.query("country"));
    await limit(c, "plug-near", LOOK_A_MINUTE);
    return { rows: await call<Row[]>("places", "plug_tolls", { p_country: code }), next: null };
  }));

  app.get("/v1/search", answer("Couldn't search", async (c) => {
    const code = country(c.req.query("country")), q = words(c.req.query("q"), 2), at = point(c.req.query("lat"), c.req.query("lng"), false);
    await limit(c, "plug-search", TYPE_A_MINUTE);
    const [towns, places, taxis] = await Promise.all([
      call<Row[]>("geo", "plug_towns", { p_country: code, p_words: q, p_limit: 5 }),
      call<Row[]>("places", "plug_search", { p_country: code, p_words: q, p_lat: at?.lat ?? null, p_lng: at?.lng ?? null }),
      call<Row[]>("places", "plug_taxis", { p_country: code, p_words: q, p_lat: at?.lat ?? null, p_lng: at?.lng ?? null }),
    ]);
    return { towns, places: ours(places), taxis };
  }));

  app.get("/v1/towns", answer("Couldn't load towns", async (c) => {
    const args = { p_country: country(c.req.query("country")), p_words: words(c.req.query("q"), 0), p_limit: 30 }, from = townId(c.req.query("from"), false);
    await limit(c, "plug-search", TYPE_A_MINUTE);
    // Where to, from a town: with the fare where one taxi (or one bus) goes there.
    return { rows: from ? await call<Row[]>("places", withBuses(c) ? "plug_destinations_all" : "plug_destinations", { ...args, p_from: from }) : await call<Row[]>("geo", "plug_towns", args), next: null };
  }));

  /** The town to leave from (picked, or the nearest with taxis) and where its taxis go. */
  app.get("/v1/go", answer("Couldn't load routes", async (c) => {
    const code = country(c.req.query("country")), from = townId(c.req.query("from"), false), at = point(c.req.query("lat"), c.req.query("lng"), false);
    await limit(c, "plug-near", LOOK_A_MINUTE);
    return await call<Row>("places", withBuses(c) ? "plug_go_all" : "plug_go", { p_country: code, p_from: from, p_lat: at?.lat ?? null, p_lng: at?.lng ?? null });
  }));

  app.get("/v1/ways", answer("Couldn't load ways to get there", async (c) => {
    const args = { p_country: country(c.req.query("country")), p_from: townId(c.req.query("from"), true), p_to: townId(c.req.query("to"), true) }, at = point(c.req.query("lat"), c.req.query("lng"), false);
    await limit(c, "plug-near", LOOK_A_MINUTE);
    return await call<Row | null>("places", withBuses(c) ? "plug_ways_all" : "plug_ways", { ...args, p_lat: at?.lat ?? null, p_lng: at?.lng ?? null }) ?? { from: null, to: null, ways: [], near: [], ...(withBuses(c) ? { buses: [] } : {}) };
  }));

  /** Every route people can see, for the website. It is asked rarely: the website keeps the answer. */
  app.get("/v1/all-routes", answer("Couldn't load routes", async (c) => {
    const code = country(c.req.query("country"));
    await limit(c, "plug-all-routes", 30);
    return await call<Row>("places", "plug_all_routes", { p_country: code });
  }));

  /** One taxi, or two with one change: "route.ab" or "route.ab~route.ba". Null for one that isn't live. */
  app.get("/v1/routes/:id", answer("Couldn't load this route", async (c) => {
    const id = c.req.param("id");
    if (id.length > 80) return { route: null };
    await limit(c, "plug-near", LOOK_A_MINUTE);
    return { route: await call<Row | null>("places", "plug_route", { p_id: id }) };
  }));

  /** One bus, one way: "bus.ab" or "bus.ba". Null for one that isn't live. */
  app.get("/v1/buses/:id", answer("Couldn't load this bus", async (c) => {
    const id = c.req.param("id");
    if (id.length > 80) return { bus: null };
    await limit(c, "plug-near", LOOK_A_MINUTE);
    return { bus: await call<Row | null>("places", "plug_bus", { p_id: id }) };
  }));

  /** The nearest ten of each kind of help. */
  app.get("/v1/help", answer("Couldn't load help near you", async (c) => {
    const code = country(c.req.query("country")), at = point(c.req.query("lat"), c.req.query("lng"), true)!;
    await limit(c, "plug-near", LOOK_A_MINUTE);
    return { help: await call<Row>("places", "plug_help", { p_country: code, p_lat: at.lat, p_lng: at.lng }) };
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
