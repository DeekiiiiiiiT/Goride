/**
 * A driver's login only ever reaches that driver's own records.
 *
 * company_gate.ts decides which addresses a driver may call at all. This file answers the
 * second question for the ones that return lists: which rows are theirs. Staff are not limited
 * here (a driver who also has a staff seat counts as staff).
 */
import type { Context } from "npm:hono@4.3.11";
import type { RbacUser } from "./rbac_middleware.ts";
import { isFieldWorker } from "./company_gate.ts";
import { collectDriverAliasIds, type DriverIdentityLike } from "./driver_identity.ts";
import { getServiceClient } from "./service_client.ts";

type Rec = Record<string, unknown>;

export type OwnDriver = {
  /** Every id this person is known by: sign-in, roster, Uber, InDrive. All lower case. */
  ids: ReadonlySet<string>;
  /** The same ids as stored, for database filters. */
  storedIds: readonly string[];
  records: readonly Rec[];
};

const clean = (v: unknown): string => String(v ?? "").trim();
const lower = (v: unknown): string => clean(v).toLowerCase();

export function ownDriverFrom(userId: string, email: string, rows: readonly Rec[]): OwnDriver {
  const mine = rows.filter((r) =>
    clean(r.user_id) === userId || clean(r.id) === userId ||
    (!!email && !clean(r.user_id) && lower((r.payload_json as Rec | undefined)?.email) === lower(email))
  );
  const stored = new Set<string>([userId]);
  const records: Rec[] = [];
  for (const row of mine) {
    const record: Rec = { ...((row.payload_json as Rec | undefined) ?? {}), id: clean(row.id) };
    records.push(record);
    for (const id of [clean(row.id), ...collectDriverAliasIds(record as DriverIdentityLike)]) {
      if (id) stored.add(id);
    }
  }
  for (const id of [...stored]) stored.add(id.toLowerCase());
  return { ids: new Set([...stored].map((id) => id.toLowerCase())), storedIds: [...stored], records };
}

/** null = the caller is staff and is not limited. Read once per request; a failed read stops the request. */
export async function ownDriverOf(c: Context): Promise<OwnDriver | null> {
  const user = c.get("rbacUser") as RbacUser | undefined | null;
  if (!user || !isFieldWorker(user)) return null;
  const known = c.get("ownDriver") as OwnDriver | undefined;
  if (known) return known;
  const org = clean(user.organizationId);
  const roster = () => getServiceClient().from("fleet_drivers").select("id, user_id, payload_json").eq("organization_id", org);
  const reads = [roster().eq("user_id", user.userId).limit(5), roster().eq("id", user.userId).limit(1)];
  if (user.email) reads.push(roster().is("user_id", null).ilike("payload_json->>email", likeExact(user.email)).limit(5));
  const rows: Rec[] = [];
  for (const res of await Promise.all(reads)) {
    if (res.error) throw new Error(res.error.message);
    rows.push(...((res.data ?? []) as Rec[]));
  }
  const own = ownDriverFrom(user.userId, user.email, rows);
  c.set("ownDriver", own);
  return own;
}

/** An email as a plain ILIKE value: "_" and "%" are letters, not wildcards. */
export function likeExact(value: string): string {
  return clean(value).replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

const NOBODY = new Set(["", "unknown", "null", "undefined"]);

/** True when a driver id on a record names somebody other than the caller. */
export function namesAnotherDriver(own: OwnDriver | null, driverId: unknown): boolean {
  if (!own) return false;
  const id = lower(driverId);
  return !NOBODY.has(id) && !own.ids.has(id);
}

const DRIVER_FIELDS = ["driverId", "driver_id"] as const;

/** Rows that carry this driver's id. A row that names nobody is not theirs. */
export function onlyOwnRows<T extends Rec>(rows: readonly T[], own: OwnDriver | null): T[] {
  if (!own) return [...rows];
  return rows.filter((row) => DRIVER_FIELDS.some((f) => own.ids.has(lower(row[f]))));
}

export function isOwnDriverRecord(record: Rec, own: OwnDriver): boolean {
  return own.ids.has(lower(record.id)) || own.ids.has(lower(record.userId));
}

/** The car they drive now: the car names them, or their own record names the car. */
export function isOwnVehicle(vehicle: Rec, own: OwnDriver): boolean {
  if ([vehicle.currentDriverId, vehicle.assignedDriverId, vehicle.driverId].some((id) => own.ids.has(lower(id)))) return true;
  const named = clean(vehicle.currentDriverId) || clean(vehicle.assignedDriverId);
  if (named) return false;
  const keys = new Set([vehicle.id, vehicle.licensePlate, vehicle.plateNumber].map(lower).filter(Boolean));
  return own.records.some((r) =>
    [r.assignedVehicleId, r.vehicle, r.vehicleId].some((v) => !!clean(v) && keys.has(lower(v)))
  );
}

/** Company gas cards a driver may see: given to them, or to the car they drive. */
export function isOwnCard(card: Rec, own: OwnDriver, ownVehicleIds: ReadonlySet<string>): boolean {
  if (own.ids.has(lower(card.assignedDriverId))) return true;
  const car = lower(card.assignedVehicleId);
  return !!car && ownVehicleIds.has(car);
}

/** Ids (lower case) of the cars this driver drives now. */
export async function ownVehicleIdsOf(c: Context, own: OwnDriver): Promise<Set<string>> {
  const user = c.get("rbacUser") as RbacUser;
  const { listByOrg } = await import("./repos/baseRepo.ts");
  const cars = (await listByOrg("vehicles", clean(user.organizationId), { limit: 2000 })) as Rec[];
  return new Set(cars.filter((v) => isOwnVehicle(v, own)).map((v) => lower(v.id)));
}

export function notYours(c: Context, what = "record"): Response {
  return c.json({ error: "Forbidden", code: "NOT_YOUR_RECORD", message: `You can only use your own ${what}.` }, 403) as unknown as Response;
}
