/**
 * Dominion Fuel revamp S2 — one guard and one customer-data strip for every Fuel route
 * (docs/plans/dominion-fuel-revamp.md §4, Rule 8, findings 20 and 22).
 *
 * - The role comes from the database (platform.user_roles), never from the sign-in token.
 * - `requirePlatformAdmin` first (database check + two-step sign-in), then `dominionCan(role, right)`.
 * - A refusal is a 403 in plain words.
 * - Nothing Dominion receives may carry a driver, company, car, card, amount or litres.
 */
import { dominionCan, type DominionAction } from "../../../packages/auth-client/src/dominionPermissions.ts";

import { Refusal } from "../_shared/publicError.ts";

type Rec = Record<string, unknown>;
export type GuardCtx = { req: { header: (name: string) => string | undefined }; json: (body: unknown, status?: number) => Response };
export type FuelUser = { id: string; email: string; role: string };
export type FuelGuardDeps = {
  // deno-lint-ignore no-explicit-any
  requirePlatformAdmin: (c: any) => Promise<{ id: string; email?: string } | Response>;
  /** Active platform role names from the database. */
  roleNames: (userId: string) => Promise<string[]>;
};
/** One call per route: who is asking, or the Response that refuses them. */
// deno-lint-ignore no-explicit-any
export type FuelCan = (c: any, right: DominionAction) => Promise<FuelUser | Response>;

const ROLE_ORDER = ["superadmin", "platform_owner", "platform_support", "platform_analyst"];

export function dbRole(names: string[]): string | null {
  for (const r of ROLE_ORDER) if (names.includes(r)) return r;
  return null;
}

/** Database role + right, or a 403 in plain words. */
export async function requireFuelRight(c: GuardCtx, deps: FuelGuardDeps, right: DominionAction): Promise<FuelUser | Response> {
  const auth = await deps.requirePlatformAdmin(c);
  if (auth instanceof Response) return auth;
  const role = dbRole(await deps.roleNames(auth.id));
  if (!role) return c.json({ error: "You don't have a Dominion role." }, 403);
  if (!dominionCan(role, right)) return c.json({ error: "Your role can't do this." }, 403);
  return { id: auth.id, email: auth.email ?? "", role };
}

export function fuelCanFrom(deps: FuelGuardDeps): FuelCan {
  return (c, right) => requireFuelRight(c, deps, right);
}

/** The owner alone: the role from the database and the two-step sign-in, like every other Dominion door. Throws the refusal. */
export function ownerFrom(deps: FuelGuardDeps): (c: GuardCtx) => Promise<{ id: string; email: string }> {
  return async (c) => {
    const auth = await deps.requirePlatformAdmin(c);
    if (auth instanceof Response) {
      if (auth.status === 401) throw new Refusal("Sign in required", 401);
      const why = await auth.json().catch(() => null /* no words with it: a plain refusal */) as { code?: string } | null;
      if (why?.code === "mfa_required") throw new Refusal("Only the owner can do this, with the two-step login on", 403, "mfa_required");
      throw new Refusal("Only the owner can do this", 403);
    }
    const role = dbRole(await deps.roleNames(auth.id));
    if (role !== "platform_owner" && role !== "superadmin") throw new Refusal("Only the owner can do this", 403);
    return { id: auth.id, email: auth.email ?? "" };
  };
}

/** Keys that would carry customer data into Dominion (Rule 8). */
export const CUSTOMER_KEY =
  /^(organi[sz]ation(_?id)?|org_?id|company(_?id)?|driver(_?id|_?name)?|vehicle(_?id|_?plate)?|plate|card(_?number)?|amount|total_?cost|litres|liters|fuel_?volume|reporter_?key)$/i;

/** Every customer key found anywhere inside `value` (refuse the answer when this isn't empty). */
export function customerKeys(value: unknown, found: string[] = []): string[] {
  if (!value || typeof value !== "object") return found;
  if (Array.isArray(value)) {
    for (const item of value) customerKeys(item, found);
    return found;
  }
  for (const [key, child] of Object.entries(value as Rec)) {
    if (CUSTOMER_KEY.test(key)) found.push(key);
    customerKeys(child, found);
  }
  return found;
}

/** A copy of `value` with every customer key removed, at any depth. */
export function stripCustomer<T>(value: T): T {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => stripCustomer(v)) as unknown as T;
  const out: Rec = {};
  for (const [key, child] of Object.entries(value as Rec)) {
    if (CUSTOMER_KEY.test(key)) continue;
    out[key] = stripCustomer(child);
  }
  return out as T;
}

/**
 * A price reporter as Dominion may see them: a short code that stays the same for the same
 * reporter ("R-7A3F2C"), never the company or driver id inside the key.
 */
export async function reporterCode(key: string | null | undefined): Promise<string | null> {
  if (!key) return null;
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)));
  const hex = Array.from(bytes.slice(0, 3), (b) => b.toString(16).padStart(2, "0")).join("");
  return `R-${hex.toUpperCase()}`;
}
