/**
 * Packages (docs/plans/fleet-packages.md). Roam's side is /fleet-admin/packages, a company's own is /your-plan.
 * The database does every rule and every sum; here we check who is asking and turn a refusal into plain words.
 * A company's own side always works for the company it is signed in to, never one named in the request.
 */
import type { Context, Hono } from "npm:hono@4.3.11";
import { logAdminAction } from "./audit_log.ts";
import { isFieldWorker } from "./company_gate.ts";
import { getOrgId } from "./org_scope.ts";
import { companyPlan, forgetPlan } from "./plan_gate.ts";
import { sentRecord } from "./plan_held.ts";
import { waitingWork } from "./plan_waiting_work.ts";
import { type ProductAdminUser, requireProductAdmin } from "./product_admin_guard.ts";
import { effectiveRole, type RbacUser, requireAuth, requirePermission } from "./rbac_middleware.ts";
import { getServiceClient } from "./service_client.ts";
import * as kv from "./kv_store.tsx";
import { recordBelongsToOrg } from "../_shared/orgRecordScope.ts";

type Json = Record<string, unknown>;
const BASE = "/make-server-37f42386";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Roles that may change a package, a price or a company's plan. Everyone else on the Fleet Admin side can only look. */
const PLAN_EDITORS = new Set(["platform_owner", "superadmin", "fleet_admin"]);
export const canChangePlans = (u: Pick<ProductAdminUser, "role" | "roles">): boolean => [u.role, ...(u.roles ?? [])].some((r) => PLAN_EDITORS.has(r));

const ADMIN_READS = new Set(["packages", "features", "companies", "company", "requests"]);
const ADMIN_ACTIONS: Record<string, string> = {
  package_save: "Saved a package", package_live: "Made a package live", package_retire: "Retired a package", package_delete: "Deleted a package", package_copy: "Copied a package",
  package_start: "Chose the package new companies start on", feature_price: "Priced a feature", feature_pause: "Paused a feature", feature_resume: "Resumed a feature",
  feature_take_away: "Took a feature away from everyone", feature_bring_back: "Brought a feature back", company_package: "Changed a company's package", company_add: "Added a feature for a company",
  company_off: "Turned a feature off for a company", company_on: "Turned a feature back on for a company", company_remove: "Removed a feature a company had extra", company_reads: "Changed a company's photo reading",
  company_cancel: "Cancelled a waiting change", request_no: "Said no to a request", mode: "Switched package checking",
};
const STATUS: Record<string, number> = { gone: 404, changed: 409, used: 409, state: 409, has: 409, taken_away: 409 };

type DbError = { message?: string; details?: string | null; hint?: string | null };
/** "PLAN:<code>" is a refusal with words for the person. Anything else is a fault and is not shown as it is. */
export function planRefusal(e: DbError): { status: number; body: Json } | null {
  const code = /^PLAN:(\w+)/.exec(e.message ?? "")?.[1];
  if (!code) return null;
  let more: Json = {};
  try { if (e.hint) more = JSON.parse(e.hint) as Json; } catch { /* no extras */ }
  return { status: STATUS[code] ?? 422, body: { ...more, error: e.details || "That can't be done.", code } };
}

function fault(c: Context, where: string, e: unknown) {
  console.error(`[plan] ${where} failed:`, e instanceof Error ? e.message : String((e as DbError)?.message ?? e));
  return c.json({ error: "Something went wrong. Try again.", code: "fault" }, 500);
}

async function read(c: Context, what: string, org: string | null, data: Json, more: Json = {}) {
  c.header("Cache-Control", "no-store");
  const { data: out, error } = await getServiceClient().rpc("svc_plan_read", { p_what: what, p_org: org, p_data: data });
  if (error) {
    const no = planRefusal(error);
    return no ? c.json(no.body, no.status as 422) : fault(c, `read ${what}`, error);
  }
  if (!out) return c.json({ error: "We couldn't find that company.", code: "gone" }, 404);
  return c.json({ ...(out as Json), ...more });
}

type Sent = { key: string; action: string; org: string | null; data: Json };
async function sentBy(c: Context): Promise<Sent | Response> {
  const b = await sentRecord(c);
  const data = b?.data ?? {};
  if (!b || typeof b.key !== "string" || !UUID.test(b.key) || typeof b.action !== "string" || typeof data !== "object" || Array.isArray(data) || JSON.stringify(data).length > 20_000) {
    return c.json({ error: "Something is missing. Try again.", code: "wrong" }, 400) as unknown as Response;
  }
  return { key: b.key, action: b.action, org: typeof b.organizationId === "string" && UUID.test(b.organizationId) ? b.organizationId : null, data: data as Json };
}

async function command(c: Context, s: Sent, user: { id: string; name: string }): Promise<{ out: Json } | { no: Response }> {
  c.header("Cache-Control", "no-store");
  const { data: out, error } = await getServiceClient().rpc("svc_plan_command", { p_key: s.key, p_user: user.id, p_by: user.name, p_action: s.action, p_org: s.org, p_data: s.data });
  if (error) {
    const no = planRefusal(error);
    return { no: (no ? c.json(no.body, no.status as 422) : fault(c, s.action, error)) as unknown as Response };
  }
  return { out: (out ?? {}) as Json };
}

/** The company's own staff, named for the history. */
async function nameOf(user: RbacUser): Promise<string> {
  const { data } = await getServiceClient().auth.admin.getUserById(user.userId);
  const m = (data?.user?.user_metadata ?? {}) as { name?: string; full_name?: string };
  return (m.name || m.full_name || user.email || "Staff").slice(0, 120);
}
const isOwner = (u: RbacUser) => effectiveRole(u) === "fleet_owner";

export function registerPlanRoutes(app: Hono): void {
  // ── Roam Fleet Admin ──────────────────────────────────────────────────────────────────────────
  app.get(`${BASE}/fleet-admin/packages/:what`, async (c: Context) => {
    const admin = await requireProductAdmin(c as never, "fleet");
    if (admin instanceof Response) return admin;
    const what = c.req.param("what") ?? "";
    if (!ADMIN_READS.has(what)) return c.json({ error: "Not found", code: "gone" }, 404);
    const org = c.req.query("organizationId") ?? null;
    if (what === "company" && !UUID.test(org ?? "")) return c.json({ error: "We couldn't find that company.", code: "gone" }, 404);
    const q = c.req.query();
    const data: Json = {};
    for (const k of ["q", "packageId", "feature", "state"]) if (q[k]) data[k] = q[k].slice(0, 100);
    for (const k of ["hasExtra", "changeWaiting", "noPrice"]) if (q[k] === "true") data[k] = true;
    for (const k of ["from", "limit"]) if (/^\d{1,5}$/.test(q[k] ?? "")) data[k] = Number(q[k]);
    return await read(c, what, what === "company" ? org : null, data, { canChange: canChangePlans(admin) });
  });

  app.post(`${BASE}/fleet-admin/packages/change`, async (c: Context) => {
    const admin = await requireProductAdmin(c as never, "fleet");
    if (admin instanceof Response) return admin;
    if (!canChangePlans(admin)) return c.json({ error: "Your login can only look at packages.", code: "not_allowed" }, 403);
    const s = await sentBy(c);
    if (s instanceof Response) return s;
    if (!(s.action in ADMIN_ACTIONS)) return c.json({ error: "That isn't known.", code: "wrong" }, 400);
    if (s.action.startsWith("company_") && !s.org) return c.json({ error: "We couldn't find that company.", code: "gone" }, 404);
    const done = await command(c, { ...s, org: s.action.startsWith("company_") ? s.org : null }, { id: admin.id, name: admin.email });
    if ("no" in done) return done.no;
    if (s.data.preview !== true && done.out.again !== true) {
      forgetPlan(s.action.startsWith("company_") ? s.org : null);
      const about = [s.data.name, s.data.feature, s.data.mode].filter((x) => typeof x === "string").join(", ");
      await logAdminAction({
        actorId: admin.id, actorName: admin.email, action: `plan_${s.action}`, targetId: String(s.org ?? s.data.packageId ?? done.out.packageId ?? s.data.feature ?? "packages"), targetEmail: "",
        details: `${ADMIN_ACTIONS[s.action]}${about ? `: ${about}` : ""}${s.data.why ? `. Why: ${String(s.data.why).slice(0, 300)}` : ""}`, orgId: s.org,
      } as never);
    }
    return c.json(done.out);
  });

  // ── The company's own plan ────────────────────────────────────────────────────────────────────
  // What works now: any sign-in, drivers too. No price, no package name.
  app.get(`${BASE}/your-plan/state`, requireAuth({ requireOrg: true }), async (c: Context) => {
    c.header("Cache-Control", "no-store");
    const plan = await companyPlan(getOrgId(c)!);
    return c.json({ mode: plan.mode, features: plan.states, sure: plan.from === "live" });
  });

  app.get(`${BASE}/your-plan`, requireAuth({ requireOrg: true }), async (c: Context) => {
    const user = c.get("rbacUser") as RbacUser;
    if (isFieldWorker(user)) return c.json({ error: "This is for fleet staff.", code: "STAFF_ONLY" }, 403);
    const owner = isOwner(user);
    const res = await read(c, "mine", getOrgId(c)!, {}, { isOwner: owner });
    if (owner || res.status !== 200) return res;
    // Prices and what was asked of Roam are between the owner and Roam.
    const all = await res.json() as Json;
    return c.json({ package: all.package, features: ((all.features ?? []) as Json[]).map(({ priceMinor: _p, chargedBy: _c, ...f }) => f), losing: all.losing, team: all.team, packages: [], requests: [], isOwner: false });
  });

  app.post(`${BASE}/your-plan/ask`, requireAuth({ requireOrg: true }), async (c: Context) => {
    const user = c.get("rbacUser") as RbacUser;
    if (isFieldWorker(user)) return c.json({ error: "This is for fleet staff.", code: "STAFF_ONLY" }, 403);
    const s = await sentBy(c);
    if (s instanceof Response) return s;
    const owner = isOwner(user);
    if (!(owner ? ["ask", "team_forward", "team_dismiss"] : ["team_ask"]).includes(s.action)) return c.json({ error: "Only the owner can ask Roam for this.", code: "not_allowed" }, 403);
    const done = await command(c, { ...s, org: getOrgId(c)! }, { id: user.userId, name: await nameOf(user) });
    return "no" in done ? done.no : c.json(done.out);
  });

  // A car that left keeps every record and stops counting from the next 1st. No day = it is back.
  app.post(`${BASE}/vehicles/:id/left-fleet`, requireAuth({ requireOrg: true }), requirePermission("vehicles.edit"), async (c: Context) => {
    const b = await c.req.json().catch(() => ({})) as Json;
    const on = b.on === null ? null : String(b.on ?? "");
    const why = String(b.why ?? "");
    if (on !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(on) || Number.isNaN(Date.parse(on)) || !["sold", "written_off", "gave_back"].includes(why))) return c.json({ error: "Pick the day and what happened.", code: "wrong" }, 400);
    if (on !== null && on > new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10)) return c.json({ error: "Pick today or a day before it.", code: "wrong" }, 400);
    const { data, error } = await getServiceClient().rpc("svc_car_left_fleet", { p_org: getOrgId(c)!, p_vehicle: c.req.param("id"), p_on: on, p_why: on === null ? null : why });
    if (error) return fault(c, "car left", error);
    return data ? c.json({ ok: true }) : c.json({ error: "That car isn't in your fleet.", code: "gone" }, 404);
  });

  // Driver work waiting in a week: listed before the week closes, and moved on.
  app.get(`${BASE}/driver-work-review/waiting`, requireAuth({ requireOrg: true }), requirePermission("drivers.view"), async (c: Context) => {
    const week = c.req.query("week") ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) return c.json({ error: "Pick a week.", code: "wrong" }, 400);
    try {
      const org = getOrgId(c)!, items = await waitingWork(org, week), names = new Map<string, string>();
      for (const id of new Set(items.map((i) => String(i.driverId)))) {
        const d = await kv.get(`driver:${id}`) as Json | null;
        if (d && recordBelongsToOrg(d, org)) names.set(id, String(d.driverName || d.name || ""));
      }
      return c.json({ items: items.map((i) => ({ ...i, driverName: names.get(String(i.driverId)) || null })) });
    } catch (e) { return fault(c, "waiting work", e); }
  });
  app.post(`${BASE}/driver-work-review/:id/next-week`, requireAuth({ requireOrg: true }), requirePermission("drivers.edit"), async (c: Context) => {
    const b = await c.req.json().catch(() => ({})) as Json;
    const week = String(b.week ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(week) || !UUID.test(c.req.param("id") ?? "")) return c.json({ error: "Something is missing. Try again.", code: "wrong" }, 400);
    const { data, error } = await getServiceClient().rpc("svc_plan_move_work", { p_org: getOrgId(c)!, p_id: c.req.param("id"), p_week: week });
    if (error) return fault(c, "move work", error);
    return data ? c.json({ ok: true }) : c.json({ error: "That was already dealt with.", code: "gone" }, 404);
  });
}
