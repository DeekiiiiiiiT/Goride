/** Is this driver or car in the caller's company? Asked by routes that take an id in the address. */
import type { Context } from "npm:hono@4.3.11";
import * as kv from "./kv_store.tsx";
import { belongsToOrg, seesEveryCompany } from "./org_scope.ts";
import { getDriverAliasMap } from "./driver_alias_map.ts";
import { ownDriverOf } from "./driver_own_records.ts";

type Rec = Record<string, unknown>;

/** The driver's record when the caller's company has them; null when it doesn't. */
export async function companyDriver(c: Context, driverId: string): Promise<Rec | null> {
  const id = String(driverId || "").trim();
  if (!id) return null;
  let record = await kv.get(`driver:${id}`) as Rec | null;
  if (!record) {
    const aliases = await getDriverAliasMap();
    const canonical = aliases.get(id) ?? aliases.get(id.toLowerCase());
    if (canonical && canonical !== id) record = await kv.get(`driver:${canonical}`) as Rec | null;
  }
  if (!record) return seesEveryCompany(c) ? { id } : null;
  return belongsToOrg(record, c) ? record : null;
}

/** 404 when the driver isn't in the caller's company. A driver's own login may only name themselves. */
export async function denyOtherCompanyDriver(c: Context, driverId: string): Promise<Response | null> {
  if (seesEveryCompany(c)) return null;
  const own = await ownDriverOf(c);
  if (own) return own.ids.has(String(driverId || "").trim().toLowerCase()) ? null : notFound(c, "Driver");
  return (await companyDriver(c, driverId)) ? null : notFound(c, "Driver");
}

/** 404 when the car isn't in the caller's company. */
export async function denyOtherCompanyVehicle(c: Context, vehicleId: string): Promise<Response | null> {
  if (seesEveryCompany(c)) return null;
  const vehicle = await kv.get(`vehicle:${String(vehicleId || "").trim()}`) as Rec | null;
  return vehicle && belongsToOrg(vehicle, c) ? null : notFound(c, "Vehicle");
}

function notFound(c: Context, what: string): Response {
  return c.json({ error: `${what} not found` }, 404) as unknown as Response;
}
