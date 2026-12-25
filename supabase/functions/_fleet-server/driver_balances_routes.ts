/**
 * Roam Driver, Home: what is left on the gas card this driver uses and on the toll tag in their car.
 *
 *   GET /driver-balances
 *
 * Read only. The driver, their car and their company all come from their sign-in, never from the request,
 * so nobody can ask for another car's balance. The fleet's own totals and full card or tag numbers are never sent.
 */
import type { Context } from "npm:hono@4.3.11";
import { requireAuth } from "./rbac_middleware.ts";
import { getOrgId } from "./org_scope.ts";
import * as kv from "./kv_store.tsx";
import { getServiceClient } from "./service_client.ts";
import { queryFleet } from "./repos/baseRepo.ts";
import { expandDriverIdVariants, resolveDriverVehicleAssignment } from "./driver_vehicle_assignment.ts";

type RouteApp = { get: (path: string, ...handlers: unknown[]) => void };
type Rec = Record<string, unknown>;

/** Same as Fleet's Tag Inventory (toll_inventory_controller.tsx thresholdFor). */
const DEFAULT_TAG_LOW = 500;
/** A gas card is low when under a fifth of its limit is left. */
const CARD_LOW_SHARE = 0.2;

export type DriverGasCard = {
  /** null = the card has no limit, or the card company hasn't told us yet. */
  left: number | null;
  limit: number | null;
  every: "day" | "week" | "month" | "year" | null;
  /** What was used of the limit; null when the fleet's account, not the card, is what holds it back. */
  used: number | null;
  state: "ok" | "low" | "empty" | "off" | "no_limit" | "unknown";
  updatedAt: string | null;
};
export type DriverTollTag = {
  balance: number | null;
  ending: string;
  state: "ok" | "low" | "empty" | "unknown";
  updatedAt: string | null;
};

const text = (v: unknown) => String(v ?? "").trim();
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "" || typeof v === "boolean") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const when = (v: unknown): string | null => {
  const t = Date.parse(text(v));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

/**
 * The cards of the driver's car, then the driver's own (rental) cards: the order the fuel screens use.
 * A car can carry two (the fleet's own and Roam's); the first one Roam keeps a balance for is shown.
 */
export function pickCards(cards: Rec[], vehicleId: string | null, driverIds: string[]): Rec[] {
  const on = cards.filter((c) => text(c.status).toLowerCase() === "active");
  const mine = new Set(driverIds.map((d) => d.toLowerCase()).filter(Boolean));
  const ofCar = vehicleId ? on.filter((c) => text(c.assignedVehicleId) === vehicleId) : [];
  const own = on.filter((c) => !ofCar.includes(c) && mine.has(text(c.assignedDriverId).toLowerCase()));
  return [...ofCar, ...own].slice(0, 5);
}

/** The tag in the driver's car. */
export function pickTag(tags: Rec[], vehicleId: string | null): Rec | null {
  if (!vehicleId) return null;
  return tags.find((t) => text(t.assignedVehicleId ?? t.vehicleId) === vehicleId && !["inactive", "retired"].includes(text(t.status).toLowerCase())) ?? null;
}

const EVERY: Record<string, DriverGasCard["every"]> = { DAILY: "day", WEEKLY: "week", MONTHLY: "month", ANNUALLY: "year", YEARLY: "year" };

/** From public.driver_gas_card. */
export function presentCard(row: Rec | null): DriverGasCard | null {
  if (!row) return null;
  const left = num(row.left);
  const limit = num(row.limit);
  const heldBy = text(row.heldBy);
  const state: DriverGasCard["state"] = !heldBy
    ? "unknown"
    : heldBy === "off"
    ? "off"
    : left === null
    ? "no_limit"
    : left <= 0
    ? "empty"
    : limit !== null && left < limit * CARD_LOW_SHARE
    ? "low"
    : "ok";
  return {
    left: state === "off" ? null : left,
    limit,
    every: EVERY[text(row.every).toUpperCase()] ?? null,
    used: heldBy === "card" && limit !== null && left !== null ? Math.max(0, Math.round((limit - left) * 100) / 100) : null,
    state,
    updatedAt: when(row.updatedAt),
  };
}

/** The balance T-Tag gave at the last pull; a fleet that never pulled has the one Roam worked out. */
export function presentTag(tag: Rec | null, orgLow: number | null): DriverTollTag | null {
  if (!tag) return null;
  const pulled = num(tag.providerBalance);
  const balance = pulled ?? num(tag.lastCalculatedBalance);
  const own = num(tag.lowBalanceThreshold);
  const low = own && own > 0 ? own : orgLow && orgLow > 0 ? orgLow : DEFAULT_TAG_LOW;
  return {
    balance,
    ending: text(tag.tagNumber).replace(/\s/g, "").slice(-4),
    state: balance === null ? "unknown" : balance <= 0 ? "empty" : balance < low ? "low" : "ok",
    updatedAt: when(pulled !== null ? tag.providerBalanceDate : tag.lastBalanceSyncedAt),
  };
}

async function orgList(domain: "fuel_cards" | "toll_tags", org: string, eq?: Record<string, string>): Promise<Rec[]> {
  const res = await queryFleet(domain, { org, eq, limit: 1000 });
  if (res.error) throw res.error;
  return (res.data as Rec[]).filter((r) => text(r.organizationId) === org);
}

export function registerDriverBalancesRoutes(route: RouteApp) {
  route.get("/driver-balances", requireAuth({ requireOrg: true }), async (c: Context) => {
    try {
      const org = getOrgId(c);
      if (!org) return c.json({ error: "Organization required" }, 400);
      const userId = text((c.get("rbacUser") as { userId?: string } | undefined)?.userId);
      if (!userId) return c.json({ error: "Unauthorized" }, 401);

      const [{ vehicleId }, driverIds] = await Promise.all([
        resolveDriverVehicleAssignment(userId, { organizationId: org }),
        expandDriverIdVariants(userId),
      ]);
      const [cards, tags, settings] = await Promise.all([
        orgList("fuel_cards", org),
        vehicleId ? orgList("toll_tags", org, { vehicle_id: vehicleId }) : Promise.resolve([]),
        kv.get(`organization_settings:${org}`) as Promise<Rec | null>,
      ]);

      let row: Rec | null = null;
      for (const card of pickCards(cards, vehicleId, driverIds)) {
        const { data, error } = await getServiceClient().rpc("driver_gas_card", { p_org: org, p_card: text(card.cardNumber) });
        if (error) throw error;
        row = (data as Rec | null) ?? null;
        if (row) break;
      }
      return c.json({
        gasCard: presentCard(row),
        tollTag: presentTag(pickTag(tags, vehicleId), num(settings?.tollLowBalanceDefaultJmd)),
      });
    } catch (e: unknown) {
      console.error("[driver-balances]", (e as { message?: string })?.message ?? e);
      return c.json({ error: "Couldn't load your balances" }, 500);
    }
  });
}
