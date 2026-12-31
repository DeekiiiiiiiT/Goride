/** Finding a mechanic, for Roam Plug. Plan: docs/plans/plug-mechanics.md §8. Anyone may ask, signed in or not.
 *  Which shops can be ordered from is decided in the database (partners.on_plug_orders). Roam Plug asks with /v1/ in front. */
import type { Context, Hono } from "https://deno.land/x/hono@v4.3.11/mod.ts";
import { Bad, missing, openCalls, placeOf, type StockDeps } from "./stockRoutes.ts";

export const MECHANICS_A_MINUTE = 60;
const SIZES = ["car", "suv", "pickup"];

// deno-lint-ignore no-explicit-any
export function registerMechanicsRoutes(app: Hono<any>, deps: StockDeps) {
  const { call, limit, answer } = openCalls(deps, 60, "Couldn't load mechanics");
  const ask = (c: Context) => limit(c, "plug-mechanics", MECHANICS_A_MINUTE);
  const country = (c: Context) => { const v = c.req.query("country") ?? ""; if (!/^[A-Z]{2}$/.test(v)) throw new Bad(400, "Pick a country first"); return v; };
  /** About 100 m: near enough to sort by, never a front door. It isn't kept. */
  const near = (c: Context, name: "lat" | "lng", max: number) => {
    const v = c.req.query(name); if (!v) return null;
    const n = Number(v); if (!/^-?\d{1,3}(\.\d+)?$/.test(v) || Math.abs(n) > max) throw new Bad(400, "Try again");
    return Math.round(n * 1000) / 1000;
  };

  app.get("/mechanics/services", answer(async (c) => {
    const p_country = country(c); await ask(c);
    return await call("plug_services", { p_country });
  }));
  app.get("/mechanics/shops", answer(async (c) => {
    const services = (c.req.query("services") ?? "").split(",").filter(Boolean), size = c.req.query("size") || "car", problem = c.req.query("problem") === "1", after = c.req.query("after") ?? "0", not = c.req.query("not");
    if (services.length > 5 || services.some((s) => !/^[a-z_]{2,40}$/.test(s)) || !SIZES.includes(size) || !/^\d{1,4}$/.test(after) || (not && not.length > 100)) throw new Bad(400, "Try again");
    if (!services.length && !problem) throw new Bad(400, "Pick what you need first");
    const p = { country: country(c), services: [...new Set(services)], problem, size, lat: near(c, "lat", 90), lng: near(c, "lng", 180), sort: c.req.query("sort") === "price" ? "price" : "near", not: not || null, after: Number(after) };
    await ask(c);
    return await call("plug_garages", { p });
  }));
  // One shop's prices and hours are what someone is about to order: never an old copy, or a taken hour is offered again.
  app.get("/shops/:place/services", answer(async (c) => {
    await ask(c);
    const garage = await call<unknown>("plug_garage", { p_place: placeOf(c) });
    if (!garage) throw missing();
    return { garage };
  }, false));
  app.get("/shops/:place/times", answer(async (c) => {
    const day = c.req.query("day");
    if (day && !(/^\d{4}-\d\d-\d\d$/.test(day) && !Number.isNaN(Date.parse(day)))) throw new Bad(400, "Pick a day");
    await ask(c);
    const times = await call<unknown>("plug_times", { p_place: placeOf(c), p_day: day || null });
    if (!times) throw missing();
    return times;
  }, false));
}
