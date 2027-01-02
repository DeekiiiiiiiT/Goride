/**
 * One check for every signed-in Fleet request: is this in the company's package?
 * requireAuth() calls it right after the company check. The database works the answer out
 * (fleet.plan_features); nothing here or on a screen decides it again.
 *
 * If the answer can't be read, the stored copy of the last one is used, so a fleet keeps exactly what it had.
 * With no copy either, only Base works. It never opens everything.
 */
import type { Context } from "npm:hono@4.3.11";
import { routePathOf } from "./company_gate.ts";
import { reportServerError } from "../_shared/reportServerError.ts";
import { type FeatureKey, featureOfRecord, planRuleFor } from "./plan_addresses.ts";
import { alreadyKept, heldKind, heldWhileLooking, keepDriverWork, sentBody, sentRecord } from "./plan_held.ts";
import { openWhileLooking, weeksNamed } from "./plan_look_only.ts";

export type FeatureState = { state: "on" | "view" | "off"; why: string; paused: boolean };
export type Standing = { is: "trial" | "ok" | "choose_soon" | "look_only" | "staff"; why: "pick" | "stopped" | "late" | null; until: string | null;
  /** The second reason, when a late bill isn't the only one. */
  also?: "pick" | "stopped" | null;
  /** A bill's reminder, or a year that ends within a month. */
  tells?: boolean };
export type CompanyPlanState = {
  mode: "watch" | "on";
  /** Whether they may change things at all. null = it couldn't be read, and then nobody is look only. */
  standing: Standing | null;
  /** null = packages are not for this company (Enterprise, Delivery). */
  states: Partial<Record<FeatureKey, FeatureState>> | null;
  /** live = worked out now, copy = the last answer, none = nothing could be read. */
  from: "live" | "copy" | "none";
};

const ttlMs = () => Number(Deno.env.get("PLAN_CACHE_MS")) || 60_000; // the test copy uses a few seconds; read when used, not when the file loads
const SHORT_MS = 10_000;
/** A refusal never rests on an older answer than this: somebody who just picked a package is let in at once, on every server copy. */
export const FRESH_MS = 3_000;
const cache = new Map<string, { at: number; until: number; plan: CompanyPlanState }>();

export type PlanReader = (fn: "svc_plan_state" | "svc_plan_copy", orgId: string) => Promise<{ data: unknown; error: { message: string } | null }>;
const readPlan: PlanReader = async (fn, orgId) => {
  const { getServiceClient } = await import("./service_client.ts");
  return await getServiceClient().rpc(fn, { p_org: orgId });
};

/** After a change, so this server copy answers with the new plan at once. Others read it again before they refuse anything, or within a minute. */
export function forgetPlan(orgId?: string | null): void {
  if (orgId) cache.delete(orgId);
  else cache.clear();
}

type Raw = { mode?: string; states?: CompanyPlanState["states"]; standing?: Standing | null } | null;
const asPlan = (raw: unknown, from: "live" | "copy"): CompanyPlanState => {
  const r = raw as Raw;
  return { mode: r?.mode === "on" ? "on" : "watch", states: r?.states ?? null, standing: r?.standing ?? null, from };
};

export async function companyPlan(orgId: string, read: PlanReader = readPlan, oldest = Infinity): Promise<CompanyPlanState> {
  const known = cache.get(orgId);
  if (known && known.until > Date.now() && Date.now() - known.at < oldest) return known.plan;
  let plan: CompanyPlanState;
  let keep = ttlMs();
  try {
    const live = await read("svc_plan_state", orgId);
    if (live.error) throw new Error(live.error.message);
    plan = asPlan(live.data, "live");
  } catch (e) {
    console.error("[plan] the company's package could not be worked out, using the stored copy:", e instanceof Error ? e.message : e);
    void reportServerError(e, { where: "fleet-plan" });
    keep = SHORT_MS;
    try {
      const copy = await read("svc_plan_copy", orgId);
      if (copy.error) throw new Error(copy.error.message);
      // No row: either not a company packages are for, or never worked out. Only Base is sure.
      plan = copy.data ? asPlan(copy.data, "copy") : { mode: "on", states: null, standing: null, from: "none" };
    } catch (e2) {
      console.error("[plan] the stored copy could not be read either:", e2 instanceof Error ? e2.message : e2);
      plan = { mode: "on", states: null, standing: null, from: "none" };
    }
  }
  cache.set(orgId, { at: Date.now(), until: Date.now() + keep, plan });
  return plan;
}

/** What a company's weeks hold. Everything, until packages are really on and say otherwise. */
export async function weekParts(orgId: string): Promise<{ pay: boolean; tolls: boolean; fuel: boolean }> {
  const plan = await companyPlan(orgId);
  const has = (k: FeatureKey) => plan.mode !== "on" || !plan.states || plan.states[k]?.state !== "off";
  return { pay: has("driver_pay"), tolls: has("tolls"), fuel: has("fuel") };
}

/** Whether each feature still shows, and whether it is fully on. A report follows the same plan as the screen. */
export async function planLook(orgId: string): Promise<{ has: (k: string) => boolean; on: (k: string) => boolean }> {
  const plan = await companyPlan(orgId);
  const state = (k: string) => (plan.mode !== "on" || !plan.states ? "on" : plan.states[k as FeatureKey]?.state ?? "on");
  return { has: (k) => state(k) !== "off", on: (k) => state(k) === "on" };
}

/** They see everything and change nothing, until they pick a package. Never while packages are only watched. */
export const looksOnly = (plan: CompanyPlanState): boolean => plan.mode === "on" && plan.standing?.is === "look_only";

export type PlanAnswer =
  | { ok: true; watched?: FeatureKey }
  | { ok: false; code: "NOT_IN_PLAN" | "VIEW_ONLY" | "PLAN_UNKNOWN" | "OLD_WEEKS"; feature: FeatureKey };

const LOOKING = new Set(["GET", "HEAD", "OPTIONS"]);

/** May this company do this? `record` is the feature of what is being sent, for shared addresses. */
export function planAnswer(plan: CompanyPlanState, method: string, path: string, record: FeatureKey | null = null): PlanAnswer {
  const rule = planRuleFor(path);
  // A test keeps every address on the list, so a missing one is a mistake of ours, not the customer's.
  if (!rule) return { ok: true };
  const needs: FeatureKey[] = rule.needs === "always" ? (record ? [record] : []) : record ? [...rule.needs, record] : rule.needs;
  if (needs.length === 0) return { ok: true };
  if (!plan.states) return plan.from === "none" ? { ok: false, code: "PLAN_UNKNOWN", feature: needs[0] } : { ok: true };
  const state = (k: FeatureKey) => plan.states?.[k]?.state ?? "off";
  const looking = LOOKING.has(method.toUpperCase()) || rule.looks === true;
  const good = (k: FeatureKey) => state(k) === "on" || (looking && state(k) === "view");
  if (rule.any ? needs.some(good) : needs.every(good)) return { ok: true };
  const feature = rule.any ? (needs.find((k) => state(k) === "view") ?? needs[0]) : needs.find((k) => !good(k))!;
  const refused: PlanAnswer = state(feature) === "view"
    ? { ok: false, code: rule.oldWeeks ? "OLD_WEEKS" : "VIEW_ONLY", feature }
    : { ok: false, code: "NOT_IN_PLAN", feature };
  return plan.mode === "on" ? refused : { ok: true, watched: feature };
}

const NAMES: Partial<Record<FeatureKey, string>> = {
  fuel: "Fuel", tolls: "Tolls", driver_pay: "Driver pay", expenses: "Expenses", maintenance: "Maintenance", inventory: "Inventory", bank_cards: "Bank & Cards",
  statements: "Statements", emailed_reports: "Emailed reports", gas_card_updates: "Automatic gas card updates", tracking: "Tracking", rental: "Rental",
  trip_analytics: "Trip Analytics", driver_analytics: "Driver Analytics", vehicle_analytics: "Vehicle Analytics", split_fill: "Split fill",
  fuel_integrity: "Fuel Integrity", fuel_analytics: "Fuel Analytics", tag_pull: "Automatic tag pull", service_papers: "Service papers", find_parts: "Find parts",
  inspections: "Inspections and driver requests", warranty_claims: "Warranty and claims", driver_car_kit: "Driver's car kit",
  driver_transfer_check: "Driver transfer check", gps_km: "GPS km", at_the_pump: "Was it at the pump?",
};
export const featureName = (k: FeatureKey): string => NAMES[k] ?? "This";

/** After Driver pay is gone, a week the company still owes a driver for stays payable. */
async function isOldWeek(c: Context, orgId: string): Promise<boolean> {
  const body = await sentRecord(c);
  const week = [body?.weekKey, body?.week, body?.periodAnchor, body?.periodStart, body?.weekStart, c.req.query("week"), c.req.query("weekKey")].map((v) => String(v ?? "").slice(0, 10)).find((v) => /^\d{4}-\d{2}-\d{2}$/.test(v));
  const { getServiceClient } = await import("./service_client.ts");
  const { data, error } = await getServiceClient().rpc("svc_plan_old_weeks", { p_org: orgId });
  if (error) throw new Error(error.message);
  const open = ((data as string[] | null) ?? []).map((d) => String(d).slice(0, 10));
  // No week named (approving one payment by its number): allowed while any such week is left.
  return week ? open.includes(week) : open.length > 0;
}

/** Pressing these only reads a photo, which is what a pause stops. */
const PHOTO_READS = new Set(["/scan-receipt", "/ai/process-fuel-receipt", "/parse-invoice"]);

export type PlanCaller = { userId: string; /** A driver's own sign-in, with no staff seat. */ driver: boolean; /** Kept work being put in: a pause doesn't hold it again. */ adding?: boolean };

/** Work on a week that began before look only. Null = it couldn't be checked just now. The database finds the weeks of every day and record named, and knows which are still open. */
async function finishesAWeek(c: Context, orgId: string, method: string, path: string): Promise<boolean | null> {
  const named = weeksNamed(method, path, await sentBody(c));
  if (!named) return false;
  const { getServiceClient } = await import("./service_client.ts");
  const { data, error } = await getServiceClient().rpc("svc_plan_last_weeks", { p_org: orgId, p_named: named });
  if (error) { console.error("[plan] the weeks could not be checked:", error.message); return null; }
  return data === true;
}

/** null = go on. Otherwise the reply to send back: a kind refusal, or "Saved" for a driver's work that is kept. */
export async function planGate(c: Context, orgId: string | null | undefined, caller: PlanCaller): Promise<Response | null> {
  if (!orgId) return null;
  const path = routePathOf(c.req.path || "");
  const method = c.req.method;
  const rule = planRuleFor(path);
  let record: FeatureKey | null = null;
  if (path === "/transactions" && method === "POST") {
    record = featureOfRecord(path, await sentRecord(c));
  }
  // Look only comes first: it holds for every address, also the ones every package has and one nobody has placed.
  let plan = await companyPlan(orgId);
  const mayRefuse = (looksOnly(plan) && !openWhileLooking(method, path)) || !planAnswer(plan, method, path, record).ok;
  if (mayRefuse) plan = await companyPlan(orgId, readPlan, FRESH_MS);
  const finishes = openWhileLooking(method, path) || !looksOnly(plan) || await finishesAWeek(c, orgId, method, path);
  if (finishes === null) return c.json({ error: "Try again in a minute.", code: "PLAN_UNKNOWN" }, 503) as unknown as Response;
  if (!finishes) {
    const kind = caller.driver && !caller.adding ? heldWhileLooking(method, path, record) : null, sent = kind && await sentBody(c);
    if (!kind || !sent) return c.json({ error: caller.driver ? "Your fleet can't change anything right now." : "Your fleet can only look right now.", code: "LOOK_ONLY" }, 403) as unknown as Response;
    return await alreadyKept(c, caller.userId, path, sent) ?? await keepDriverWork(c, caller, orgId, path, sent, kind, "MODULE_DISABLED");
  }
  if (!rule) { console.warn(`[plan] ${method} ${path} is not on the packages list`); return null; }
  if (rule.needs === "always" && !record) return null;
  const answer = planAnswer(plan, method, path, record);
  const keep = caller.driver && !caller.adding ? heldKind(method, path, record) : null;
  if (keep) {
    const sent = await sentRecord(c);
    if (sent) {
      const before = await alreadyKept(c, caller.userId, path, sent);
      if (before) return before;
      const paused = plan.states?.[keep.feature]?.paused === true;
      if (!answer.ok && answer.code !== "PLAN_UNKNOWN") return await keepDriverWork(c, caller, orgId, path, sent, keep, "MODULE_DISABLED");
      if (answer.ok && paused) return await keepDriverWork(c, caller, orgId, path, sent, keep, "PAUSED");
    }
  }
  if (answer.ok && PHOTO_READS.has(path) && !caller.adding) {
    const stopped = (rule.needs === "always" ? [] : rule.needs).find((k) => plan.states?.[k]?.paused);
    if (stopped && (!rule.any || stopped === "fuel")) {
      return c.json({ error: "Photo reading is taking a short break. Your photo is saved.", code: "PAUSED", feature: stopped }, 409) as unknown as Response;
    }
  }
  if (answer.ok) {
    if (answer.watched) {
      console.warn(`[plan] would refuse ${method} ${path} (${answer.watched})`);
      const { getServiceClient } = await import("./service_client.ts");
      const { error } = await getServiceClient().rpc("svc_plan_watched", { p_org: orgId, p_address: `${method} ${rule.at}`, p_feature: answer.watched });
      if (error) console.warn("[plan] the watch note was not saved:", error.message);
    }
    return null;
  }
  const name = featureName(answer.feature);
  if (answer.code === "PLAN_UNKNOWN") {
    return c.json({ error: "Try again in a minute.", code: answer.code, feature: answer.feature }, 503) as unknown as Response;
  }
  const error = answer.code === "NOT_IN_PLAN" ? `${name} isn't in your plan.` : `${name} is view only on your plan.`;
  if (answer.code === "OLD_WEEKS" && await isOldWeek(c, orgId)) return null;
  return c.json({ error, code: answer.code === "OLD_WEEKS" ? "VIEW_ONLY" : answer.code, feature: answer.feature, featureName: name }, 403) as unknown as Response;
}
