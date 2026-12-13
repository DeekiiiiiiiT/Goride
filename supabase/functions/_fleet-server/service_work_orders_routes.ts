/**
 * Service work orders (docs/service-work-orders-plan.md) — the routes, in fleet-ops.
 *
 * Fleet (vehicles.edit):
 *   GET  /service-work-orders/start?vehicleId=    New work order panel: car, its driver, drivers, jobs from the due list
 *   POST /service-work-orders                     make one (send:true sends it to the driver straight away)
 *   GET  /service-work-orders                     the Work orders tab: tiles + sections
 *   GET  /service-work-orders/:id                 one work order: jobs, quote, final bill, Approved vs Bill
 *   POST /service-work-orders/:id/send            a draft → sent
 *   POST /service-work-orders/:id/cancel          {reason}
 *   POST /service-work-orders/:id/approve         {lines, payMethod, fleetAmount?, paybackDue?, paybackDueDate?}
 *   POST /service-work-orders/:id/new-quote       {reason} back to the driver for new prices
 *   POST /service-work-orders/:id/money-sent      {amount, from, date}
 *   POST /service-work-orders/:id/bill-answer     {ref, answer: accepted|questioned|not_paying}
 *   POST /service-work-orders/:id/logged          {workOrderId} the service was saved from the final bill
 *   GET  /driver-money-owed                       Owed to drivers
 *   POST /driver-money-owed/:id/paid              {how: settlement|bank|write_off|returned}
 *                                                 settlement: to the driver = a pay-back on his open week;
 *                                                 from the driver = taken off his open week
 * Driver (his assigned car only):
 *   GET  /service-work-orders/mine                the open work order for my car (+ one just finished)
 *   POST /service-work-orders/:id/at-shop
 *   POST /service-work-orders/:id/money           {received: true|false}
 * Papers: the quote and the final bill are sent through POST /service-papers with workOrderId + paperRole
 * (service_papers_routes.ts calls linkWorkOrderPaper below).
 *
 * The driver never sees a price before the fleet answers, and never the prices of lines left out.
 */
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { effectiveRole, hasPermission, requireAuth, requirePermission, type RbacUser } from "./rbac_middleware.ts";
import { getOrgId } from "./org_scope.ts";
import { getServiceClient } from "./service_client.ts";
import { applyMaintenancePaybackCorrections, maintenancePaybackSentence, maintenanceReturnSentence } from "./settlement_corrections.ts";
import {
  OPEN_WO_STATUSES,
  UUID_RE,
  WO_STAGE_LABEL,
  allRedAnswered,
  cleanText,
  compareBill,
  driverStep,
  jmd,
  jobsFromDue,
  matchQuote,
  moneyLeft,
  money2,
  paidTotal,
  paySentence,
  paySentenceAfterBill,
  readApproval,
  readCreate,
  woSection,
  type WoStatus,
} from "./service_work_orders_core.ts";

type Rec = Record<string, unknown>;
type RouteApp = {
  get: (path: string, ...handlers: unknown[]) => void;
  post: (path: string, ...handlers: unknown[]) => void;
};

const WO = "fleet_service_work_orders";
const LINES = "fleet_service_work_order_lines";
const OWED = "fleet_driver_money_owed";
const PAPERS = "fleet_service_papers";
const PAPER_PAGES = "fleet_service_paper_pages";
const PAPER_LINES = "fleet_service_paper_lines";
const PRICED_KINDS = ["job", "part", "labour", "fee"];

function db() {
  return getServiceClient();
}

function errText(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object" && "message" in e) return String((e as { message?: unknown }).message);
  return String(e);
}

function userOf(c: Context): RbacUser | undefined {
  return c.get("rbacUser") as RbacUser | undefined;
}

function actorOf(c: Context): string | null {
  const id = userOf(c)?.userId;
  return id && UUID_RE.test(String(id)) ? String(id) : null;
}

function isDriver(user: RbacUser | undefined): boolean {
  return !!user && effectiveRole(user) === "driver";
}

function isFleet(user: RbacUser | undefined): boolean {
  return !!user && hasPermission(effectiveRole(user), "vehicles.edit");
}

async function bodyOf(c: Context): Promise<Rec> {
  try {
    const b = await c.req.json();
    return b && typeof b === "object" && !Array.isArray(b) ? (b as Rec) : {};
  } catch {
    return {};
  }
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

async function loadWo(orgId: string, id: string): Promise<Rec | null> {
  if (!UUID_RE.test(id)) return null;
  const { data, error } = await db().from(WO).select("*").eq("organization_id", orgId).eq("id", id).maybeSingle();
  if (error) throw error;
  return (data as Rec | null) ?? null;
}

async function linesOf(woId: string): Promise<Rec[]> {
  const { data, error } = await db().from(LINES).select("*").eq("work_order_id", woId).order("sort_order");
  if (error) throw error;
  return (data || []) as Rec[];
}

/** Move a work order on, only from the step it is at (a second tap or a stale screen changes nothing). */
async function moveWo(orgId: string, id: string, from: WoStatus[], patch: Rec): Promise<Rec | null> {
  const { data, error } = await db()
    .from(WO)
    .update(patch)
    .eq("organization_id", orgId)
    .eq("id", id)
    .in("status", from)
    .select("*")
    .maybeSingle();
  if (error) throw error;
  return (data as Rec | null) ?? null;
}

async function carOf(orgId: string, vehicleId: string): Promise<Rec | null> {
  const { data } = await db()
    .from("fleet_vehicles")
    .select("id, license_plate, make, model, year, current_driver_id")
    .eq("organization_id", orgId)
    .eq("id", vehicleId)
    .maybeSingle();
  return (data as Rec | null) ?? null;
}

async function driverRow(orgId: string, driverId: string | null): Promise<Rec | null> {
  if (!driverId) return null;
  const { data } = await db()
    .from("fleet_drivers")
    .select("id, user_id, name, phone")
    .eq("organization_id", orgId)
    .or(`id.eq.${driverId},user_id.eq.${driverId}`)
    .limit(1)
    .maybeSingle();
  return (data as Rec | null) ?? null;
}

function carName(car: Rec | null | undefined): string | null {
  if (!car) return null;
  return [car.make, car.model, car.year].filter(Boolean).join(" ") || null;
}

async function pagesOf(paperId: string | null): Promise<Array<{ pageNo: number; kind: string; url: string }>> {
  if (!paperId) return [];
  const { data } = await db().from(PAPER_PAGES).select("page_no, kind, file_url").eq("paper_id", paperId).order("page_no");
  return ((data || []) as Rec[]).map((p) => ({ pageNo: Number(p.page_no), kind: String(p.kind), url: String(p.file_url) }));
}

async function pricedLinesOf(paperId: string | null): Promise<Array<{ ref: string; name: string; amount: number; qty: number | null }>> {
  if (!paperId) return [];
  const { data } = await db()
    .from(PAPER_LINES)
    .select("id, line_no, kind, raw_text, description, qty, amount")
    .eq("paper_id", paperId)
    .in("kind", PRICED_KINDS)
    .order("line_no");
  const out = ((data || []) as Rec[])
    .filter((l) => money2(l.amount) != null)
    .map((l) => ({
      ref: String(l.id),
      name: String(l.description ?? l.raw_text ?? "").trim() || "Line",
      amount: money2(l.amount) ?? 0,
      qty: money2(l.qty) as number | null,
    }));
  // GCT sits on the paper, not on a line: add it as its own line so every total includes it.
  const { data: p } = await db().from(PAPERS).select("tax").eq("id", paperId).maybeSingle();
  const tax = money2((p as Rec | null)?.tax);
  if (out.length && tax != null && tax > 0) out.push({ ref: `tax-${paperId}`, name: "GCT (tax)", amount: tax, qty: null });
  return out;
}

/** Discounts and credits on a paper (taken off the total). */
async function deductionsOf(paperId: string | null): Promise<number> {
  if (!paperId) return 0;
  const { data } = await db().from(PAPERS).select("discount, credits").eq("id", paperId).maybeSingle();
  const r = (data as Rec | null) ?? {};
  return Math.abs(money2(r.discount) ?? 0) + Math.abs(money2(r.credits) ?? 0);
}

async function paperOf(paperId: string | null): Promise<Rec | null> {
  if (!paperId) return null;
  const { data } = await db()
    .from(PAPERS)
    .select("id, status, read_status, shop_name, invoice_number, service_date, total, odo, note, created_at, driver_paid_amount, needs_page_reason, logged_work_order_id, capture_id")
    .eq("id", paperId)
    .maybeSingle();
  return (data as Rec | null) ?? null;
}

/**
 * The car the driver is assigned to now. No hint from the phone: a hint is trusted for any car in the company
 * when the assignment lookup finds nothing, which would let a driver open another car's work order.
 */
async function driverCarId(user: RbacUser, orgId: string): Promise<string | null> {
  const { resolveDriverVehicleAssignment } = await import("./driver_vehicle_assignment.ts");
  const r = await resolveDriverVehicleAssignment(user.userId, { organizationId: orgId });
  return r.vehicleId;
}

/** Every id the signed-in driver can appear under: their sign-in id and their fleet driver record. */
async function callerDriverIds(user: RbacUser, orgId: string): Promise<string[]> {
  const ids = new Set<string>([user.userId]);
  const { data } = await db().from("fleet_drivers").select("id").eq("user_id", user.userId).eq("organization_id", orgId).limit(5);
  for (const d of (data || []) as Rec[]) if (d.id) ids.add(String(d.id));
  return [...ids];
}

/** The work order is for this driver: it names him, or it is for the car he drives now. */
async function driverOwnsWo(c: Context, orgId: string, wo: Rec): Promise<boolean> {
  const user = userOf(c);
  if (!user || !isDriver(user)) return false;
  if (wo.driver_id && (await callerDriverIds(user, orgId)).includes(String(wo.driver_id))) return true;
  const car = await driverCarId(user, orgId);
  return !!car && car === String(wo.vehicle_id);
}

/**
 * Called by POST /service-papers when the driver sends a work order's quote or final bill.
 * Returns an error sentence, or null when the paper may be linked (then the work order moves on).
 */
export async function checkWorkOrderPaper(orgId: string, vehicleId: string | null, workOrderId: string, role: "quote" | "final"): Promise<string | null> {
  const wo = await loadWo(orgId, workOrderId);
  if (!wo || !vehicleId || String(wo.vehicle_id) !== vehicleId) return "That work order isn't for your car.";
  const okFrom: WoStatus[] = role === "quote" ? ["sent", "at_shop", "quote_in"] : ["approved", "final_in"];
  if (!okFrom.includes(String(wo.status) as WoStatus)) {
    return role === "quote" ? "The fleet already answered these prices." : "The fleet hasn't approved the work yet.";
  }
  return null;
}

export async function linkWorkOrderPaper(
  orgId: string,
  workOrderId: string,
  role: "quote" | "final",
  paperId: string,
  note: string | null,
  driverPaid: number | null,
): Promise<void> {
  const now = new Date().toISOString();
  if (role === "quote") {
    await moveWo(orgId, workOrderId, ["sent", "at_shop", "quote_in"], {
      status: "quote_in",
      quote_paper_id: paperId,
      quote_in_at: now,
      driver_note: note,
      new_quote_reason: null,
    });
    // Sent without tapping "I'm at the shop": he is at the shop.
    await db().from(WO).update({ at_shop_at: now }).eq("id", workOrderId).is("at_shop_at", null);
  } else {
    await moveWo(orgId, workOrderId, ["approved", "final_in"], {
      status: "final_in",
      final_paper_id: paperId,
      final_in_at: now,
      driver_paid_amount: driverPaid,
    });
  }
}

// ---------------------------------------------------------------------------------------------------- shapes

function fleetCard(wo: Rec, car: Rec | undefined, driverName: string | null, jobs: string[], waitingForPage = false) {
  const status = String(wo.status) as WoStatus;
  const when =
    status === "quote_in" ? wo.quote_in_at
    : status === "final_in" ? wo.final_in_at
    : status === "at_shop" ? wo.at_shop_at
    : status === "approved" ? wo.approved_at
    : status === "done" ? wo.done_at
    : status === "cancelled" ? wo.cancelled_at
    : wo.sent_at ?? wo.created_at;
  return {
    id: String(wo.id),
    status,
    stageLabel: waitingForPage ? "Waiting for a page" : WO_STAGE_LABEL[status] ?? status,
    waitingForPage,
    section: woSection(status),
    vehicleId: String(wo.vehicle_id),
    plate: (car?.license_plate as string | null) ?? null,
    carName: carName(car),
    driverName: driverName ?? (wo.driver_name as string | null) ?? null,
    jobs,
    inspection: wo.inspection_requested === true,
    when: (when as string | null) ?? null,
    approvedTotal: money2(wo.approved_total),
    cancelReason: (wo.cancel_reason as string | null) ?? null,
  };
}

// ---------------------------------------------------------------------------------------------------- routes

export function registerServiceWorkOrderRoutes(route: RouteApp, _supabase: SupabaseClient) {
  const fleetOnly = [requireAuth({ requireOrg: true }), requirePermission("vehicles.edit")];
  const signedIn = requireAuth({ requireOrg: true });

  // ------------------------------------------------------------------ driver: my work order
  route.get("/service-work-orders/mine", signedIn, async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      const user = userOf(c);
      if (!orgId || !user) return c.json({ error: "Sign in again." }, 401);
      if (!isDriver(user)) return c.json({ workOrder: null });
      // His car now, or a work order that names him (the phone's car hint is not trusted).
      const vehicleId = await driverCarId(user, orgId);
      const ids = await callerDriverIds(user, orgId);
      const since = new Date(Date.now() - 3 * 86_400_000).toISOString();
      const recent = `status.in.(${OPEN_WO_STATUSES.join(",")}),and(status.eq.done,done_at.gte."${since}"),and(status.eq.cancelled,cancelled_at.gte."${since}",sent_at.not.is.null)`;
      const rows: Rec[] = [];
      for (const pick of [vehicleId ? { col: "vehicle_id", vals: [vehicleId] } : null, { col: "driver_id", vals: ids }]) {
        if (!pick) continue;
        const { data, error } = await db()
          .from(WO)
          .select("*")
          .eq("organization_id", orgId)
          .in(pick.col, pick.vals)
          .or(recent)
          .order("created_at", { ascending: false })
          .limit(5);
        if (error) throw error;
        for (const r of (data || []) as Rec[]) if (!rows.some((x) => x.id === r.id)) rows.push(r);
      }
      rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      const wo = rows.find((r) => OPEN_WO_STATUSES.includes(String(r.status) as WoStatus)) ?? rows[0];
      if (!wo) return c.json({ workOrder: null });
      return c.json({ workOrder: await driverView(orgId, wo) });
    } catch (e) {
      console.error("[work-orders] mine:", errText(e));
      return c.json({ error: "Couldn't load the work order." }, 500);
    }
  });

  route.post("/service-work-orders/:id/at-shop", signedIn, async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "Sign in again." }, 401);
      const wo = await loadWo(orgId, c.req.param("id"));
      if (!wo || !(await driverOwnsWo(c, orgId, wo))) return c.json({ error: "That work order isn't for your car." }, 404);
      if (wo.status === "at_shop") return c.json({ workOrder: await driverView(orgId, wo) });
      const moved = await moveWo(orgId, String(wo.id), ["sent"], { status: "at_shop", at_shop_at: new Date().toISOString() });
      if (!moved) return c.json({ error: "This work order has moved on. Pull down to refresh." }, 409);
      return c.json({ workOrder: await driverView(orgId, moved) });
    } catch (e) {
      console.error("[work-orders] at-shop:", errText(e));
      return c.json({ error: "That didn't save. Try again." }, 500);
    }
  });

  route.post("/service-work-orders/:id/money", signedIn, async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "Sign in again." }, 401);
      const wo = await loadWo(orgId, c.req.param("id"));
      if (!wo || !(await driverOwnsWo(c, orgId, wo))) return c.json({ error: "That work order isn't for your car." }, 404);
      if (wo.pay_method !== "money_to_driver") return c.json({ error: "The fleet isn't sending money for this one." }, 400);
      const received = (await bodyOf(c)).received === true;
      const now = new Date().toISOString();
      const { data, error } = await db()
        .from(WO)
        .update(received ? { money_received_at: now, money_not_received_at: null } : { money_not_received_at: now })
        .eq("id", String(wo.id))
        .in("status", ["approved", "final_in"])
        .select("*")
        .maybeSingle();
      if (error) throw error;
      if (!data) return c.json({ error: "This work order has moved on. Pull down to refresh." }, 409);
      return c.json({ workOrder: await driverView(orgId, data as Rec) });
    } catch (e) {
      console.error("[work-orders] money:", errText(e));
      return c.json({ error: "That didn't save. Try again." }, 500);
    }
  });

  // ------------------------------------------------------------------ fleet: new work order
  route.get("/service-work-orders/start", ...fleetOnly, async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "Organization required" }, 400);
      const vehicleId = String(c.req.query("vehicleId") ?? "").trim();
      const [carsRes, driversRes, shopsRes] = await Promise.all([
        db().from("fleet_vehicles").select("id, license_plate, make, model, year, current_driver_id").eq("organization_id", orgId).order("license_plate").limit(500),
        db().from("fleet_drivers").select("id, user_id, name").eq("organization_id", orgId).order("name").limit(500),
        db()
          .from("maintenance_work_orders")
          .select("provider")
          .eq("organization_id", orgId)
          .not("provider", "is", null)
          .order("opened_at", { ascending: false })
          .limit(200),
      ]);
      const cars = ((carsRes.data || []) as Rec[]).map((v) => ({
        id: String(v.id),
        plate: (v.license_plate as string | null) ?? null,
        name: carName(v),
        driverId: (v.current_driver_id as string | null) ?? null,
      }));
      const drivers = ((driversRes.data || []) as Rec[]).map((d) => ({ id: String(d.id), userId: (d.user_id as string | null) ?? null, name: String(d.name ?? "") }));
      const shops = [...new Set(((shopsRes.data || []) as Rec[]).map((r) => String(r.provider ?? "").trim()).filter((p) => p && !/^driver request$/i.test(p)))].slice(0, 30);
      if (!vehicleId) return c.json({ cars, drivers, shops, car: null });

      const car = cars.find((v) => v.id === vehicleId);
      if (!car) return c.json({ error: "That car wasn't found." }, 404);
      const [dueRes, odoRes, openRes] = await Promise.all([
        db().from("fleet_maintenance_due_v").select("*").eq("organization_id", orgId).eq("vehicle_id", vehicleId),
        db().from("fleet_vehicle_current_odometer_v").select("reading, reading_date").eq("vehicle_id", vehicleId).maybeSingle(),
        db().from(WO).select("id, status").eq("organization_id", orgId).eq("vehicle_id", vehicleId).in("status", OPEN_WO_STATUSES).limit(1),
      ]);
      const { jobs, more } = jobsFromDue((dueRes.data || []) as Rec[]);
      const driver = car.driverId ? drivers.find((d) => d.id === car.driverId || d.userId === car.driverId) ?? null : null;
      const odo = odoRes.data as Rec | null;
      return c.json({
        cars,
        drivers,
        shops,
        car: { ...car, odometer: odo?.reading != null ? Number(odo.reading) : null, odometerDate: (odo?.reading_date as string | null) ?? null },
        driver,
        jobs,
        more,
        openWorkOrderId: ((openRes.data || []) as Rec[])[0]?.id ?? null,
      });
    } catch (e) {
      console.error("[work-orders] start:", errText(e));
      return c.json({ error: "Couldn't load the car." }, 500);
    }
  });

  route.post("/service-work-orders", ...fleetOnly, async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "Organization required" }, 400);
      const parsed = readCreate(await bodyOf(c));
      if ("error" in parsed) return c.json({ error: parsed.error }, 400);
      if (parsed.idempotencyKey) {
        const { data: same } = await db().from(WO).select("id").eq("organization_id", orgId).eq("idempotency_key", parsed.idempotencyKey).maybeSingle();
        if (same) return c.json({ id: String((same as Rec).id), resent: true });
      }
      const car = await carOf(orgId, parsed.vehicleId);
      if (!car) return c.json({ error: "That car wasn't found." }, 400);
      const driverId = parsed.driverId ?? ((car.current_driver_id as string | null) ?? null);
      const driver = await driverRow(orgId, driverId);
      if (parsed.send && !driver) return c.json({ error: "This car has no driver. Pick who it goes to." }, 400);
      const now = new Date().toISOString();
      const { data: row, error } = await db()
        .from(WO)
        .insert({
          organization_id: orgId,
          vehicle_id: parsed.vehicleId,
          driver_id: driver ? String(driver.id) : driverId,
          driver_name: (driver?.name as string | null) ?? null,
          status: parsed.send ? "sent" : "draft",
          inspection_requested: parsed.inspection,
          note_to_mechanic: parsed.note,
          shop_name: parsed.shopName,
          created_by: actorOf(c),
          sent_at: parsed.send ? now : null,
          idempotency_key: parsed.idempotencyKey,
        })
        .select("id")
        .single();
      if (error) {
        if (/one_open_per_car|duplicate|unique/i.test(errText(error))) {
          return c.json({ error: "This car already has an open work order. Open that one instead.", code: "open_exists" }, 409);
        }
        throw error;
      }
      const id = String((row as Rec).id);
      if (parsed.jobs.length) {
        const ins = await db().from(LINES).insert(
          parsed.jobs.map((j, i) => ({
            work_order_id: id,
            kind: "job",
            sort_order: i + 1,
            category_id: j.categoryId,
            name: j.name,
            reason: j.reason,
            reason_line: j.reasonLine,
          })),
        );
        if (ins.error) {
          await db().from(WO).delete().eq("id", id);
          throw ins.error;
        }
      }
      return c.json({ id, resent: false }, 201);
    } catch (e) {
      console.error("[work-orders] create:", errText(e));
      return c.json({ error: "The work order didn't save. Try again." }, 500);
    }
  });

  // ------------------------------------------------------------------ fleet: the tab
  route.get("/service-work-orders", ...fleetOnly, async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "Organization required" }, 400);
      const since = new Date(Date.now() - 60 * 86_400_000).toISOString();
      const { data, error } = await db()
        .from(WO)
        .select("id, vehicle_id, driver_id, driver_name, status, inspection_requested, created_at, sent_at, at_shop_at, quote_in_at, approved_at, final_in_at, done_at, cancelled_at, cancel_reason, approved_total, final_paper_id")
        .eq("organization_id", orgId)
        .or(`status.in.(draft,${OPEN_WO_STATUSES.join(",")}),created_at.gte."${since}"`)
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      const rows = (data || []) as Rec[];
      const ids = rows.map((r) => String(r.id));
      const vehicleIds = [...new Set(rows.map((r) => String(r.vehicle_id)))];
      const finalIds = rows.filter((r) => r.status === "final_in" && r.final_paper_id).map((r) => String(r.final_paper_id));
      const [jobsRes, carsRes, owedRes, pageRes] = await Promise.all([
        ids.length ? db().from(LINES).select("work_order_id, name, sort_order").eq("kind", "job").in("work_order_id", ids).order("sort_order") : Promise.resolve({ data: [] }),
        vehicleIds.length ? db().from("fleet_vehicles").select("id, license_plate, make, model, year").eq("organization_id", orgId).in("id", vehicleIds) : Promise.resolve({ data: [] }),
        db().from(OWED).select("direction, amount, due_kind, due_date").eq("organization_id", orgId).eq("state", "open").limit(500),
        finalIds.length ? db().from(PAPERS).select("id").in("id", finalIds).eq("status", "needs_page") : Promise.resolve({ data: [] }),
      ]);
      const waiting = new Set(((pageRes.data || []) as Rec[]).map((p) => String(p.id)));
      const jobs = new Map<string, string[]>();
      for (const l of (jobsRes.data || []) as Rec[]) {
        const k = String(l.work_order_id);
        jobs.set(k, [...(jobs.get(k) ?? []), String(l.name)]);
      }
      const cars = new Map(((carsRes.data || []) as Rec[]).map((v) => [String(v.id), v]));
      const cards = rows.map((r) => fleetCard(r, cars.get(String(r.vehicle_id)), null, jobs.get(String(r.id)) ?? [], r.status === "final_in" && waiting.has(String(r.final_paper_id))));
      const today = todayIso();
      const owed = (owedRes.data || []) as Rec[];
      const toDriver = owed.filter((o) => o.direction === "to_driver");
      const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
      return c.json({
        tiles: {
          needsOk: cards.filter((w) => w.section === "needs_ok").length,
          atShop: cards.filter((w) => w.status === "at_shop").length,
          atShopCar: cards.find((w) => w.status === "at_shop")?.carName ?? null,
          sent: cards.filter((w) => w.status === "sent").length,
          owedToDrivers: Math.round(toDriver.reduce((s, o) => s + (money2(o.amount) ?? 0), 0) * 100) / 100,
          owedLate: toDriver.filter((o) => o.due_kind === "date" && o.due_date && String(o.due_date) < today).length,
          toReturn: Math.round(owed.filter((o) => o.direction === "from_driver").reduce((s, o) => s + (money2(o.amount) ?? 0), 0) * 100) / 100,
        },
        needsOk: cards.filter((w) => w.section === "needs_ok"),
        inProgress: cards.filter((w) => w.section === "in_progress"),
        drafts: cards.filter((w) => w.section === "draft"),
        doneThisWeek: cards.filter((w) => w.section === "done" && (w.when ?? "") >= weekAgo),
        done: cards.filter((w) => w.section === "done"),
        cancelled: cards.filter((w) => w.section === "cancelled").slice(0, 30),
      });
    } catch (e) {
      console.error("[work-orders] list:", errText(e));
      return c.json({ error: "Couldn't load the work orders." }, 500);
    }
  });

  // ------------------------------------------------------------------ fleet: one work order
  route.get("/service-work-orders/:id", ...fleetOnly, async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "Organization required" }, 400);
      const wo = await loadWo(orgId, c.req.param("id"));
      if (!wo) return c.json({ error: "That work order wasn't found." }, 404);
      return c.json(await fleetView(orgId, wo));
    } catch (e) {
      console.error("[work-orders] one:", errText(e));
      return c.json({ error: "Couldn't load the work order." }, 500);
    }
  });

  route.post("/service-work-orders/:id/send", ...fleetOnly, async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "Organization required" }, 400);
      const wo = await loadWo(orgId, c.req.param("id"));
      if (!wo) return c.json({ error: "That work order wasn't found." }, 404);
      if (!wo.driver_id) return c.json({ error: "Pick who it goes to first." }, 400);
      const moved = await moveWo(orgId, String(wo.id), ["draft"], { status: "sent", sent_at: new Date().toISOString() }).catch((e) => {
        if (/one_open_per_car|duplicate|unique/i.test(errText(e))) return "open_exists" as const;
        throw e;
      });
      if (moved === "open_exists") return c.json({ error: "This car already has an open work order." }, 409);
      if (!moved) return c.json({ error: "This work order has already been sent." }, 409);
      return c.json({ ok: true });
    } catch (e) {
      console.error("[work-orders] send:", errText(e));
      return c.json({ error: "That didn't send. Try again." }, 500);
    }
  });

  route.post("/service-work-orders/:id/cancel", ...fleetOnly, async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "Organization required" }, 400);
      const reason = cleanText((await bodyOf(c)).reason, 300);
      if (!reason || reason.length < 2) return c.json({ error: "Say why, so the driver knows." }, 400);
      const current = await loadWo(orgId, c.req.param("id"));
      if (!current) return c.json({ error: "That work order wasn't found." }, 404);
      // Once approved with the driver paying part, he may already have paid the shop: cancelling would leave
      // him unpaid. The owner logs the final bill instead (or the driver sends it).
      if (["approved", "final_in"].includes(String(current.status)) && (money2(current.driver_amount) ?? 0) > 0) {
        return c.json({ error: "The driver may already have paid the shop. Log the final bill instead, so the driver is paid back." }, 409);
      }
      // Money sent and the final bill is in: the driver spent it on the car. Cancelling would ask for all of it back.
      if (current.status === "final_in" && current.pay_method === "money_to_driver" && (money2(current.money_sent_amount) ?? 0) > 0) {
        return c.json({ error: "The driver already paid the shop with the money you sent. Log the final bill instead, so only the change comes back." }, 409);
      }
      const moved = await moveWo(orgId, String(current.id), ["draft", ...OPEN_WO_STATUSES], {
        status: "cancelled",
        cancelled_at: new Date().toISOString(),
        cancelled_by: actorOf(c),
        cancel_reason: reason,
      });
      if (!moved) return c.json({ error: "This work order is already done or cancelled." }, 409);
      // Money already sent comes back from the driver.
      const sent = money2(moved.money_sent_amount) ?? 0;
      if (moved.pay_method === "money_to_driver" && sent > 0) {
        await db().from(OWED).upsert(
          {
            organization_id: orgId,
            work_order_id: String(moved.id),
            driver_id: moved.driver_id,
            vehicle_id: moved.vehicle_id,
            direction: "from_driver",
            amount: sent,
            due_kind: "settlement",
          },
          { onConflict: "work_order_id,direction", ignoreDuplicates: true },
        );
      }
      return c.json({ ok: true });
    } catch (e) {
      console.error("[work-orders] cancel:", errText(e));
      return c.json({ error: "That didn't save. Try again." }, 500);
    }
  });

  route.post("/service-work-orders/:id/new-quote", ...fleetOnly, async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "Organization required" }, 400);
      const reason = cleanText((await bodyOf(c)).reason, 300);
      if (!reason || reason.length < 2) return c.json({ error: "Say what's wrong with the prices." }, 400);
      const moved = await moveWo(orgId, c.req.param("id"), ["quote_in"], { status: "at_shop", new_quote_reason: reason });
      if (!moved) return c.json({ error: "These prices were already answered." }, 409);
      return c.json({ ok: true });
    } catch (e) {
      console.error("[work-orders] new-quote:", errText(e));
      return c.json({ error: "That didn't save. Try again." }, 500);
    }
  });

  route.post("/service-work-orders/:id/approve", ...fleetOnly, async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "Organization required" }, 400);
      const wo = await loadWo(orgId, c.req.param("id"));
      if (!wo) return c.json({ error: "That work order wasn't found." }, 404);
      if (wo.status !== "quote_in") return c.json({ error: "These prices were already answered." }, 409);
      const parsed = readApproval(await bodyOf(c), String(wo.created_at).slice(0, 10));
      if ("error" in parsed) return c.json({ error: parsed.error }, 400);
      const jobIds = new Set((await linesOf(String(wo.id))).filter((l) => l.kind === "job").map((l) => String(l.id)));

      // Claim the answer first: a second click (or a re-sent request) gets 409 and never touches the lines.
      const moved = await moveWo(orgId, String(wo.id), ["quote_in"], {
        status: "approved",
        approved_at: new Date().toISOString(),
        approved_by: actorOf(c),
        approved_total: parsed.approvedTotal,
        quote_total: parsed.quoteTotal,
        pay_method: parsed.payMethod,
        fleet_amount: parsed.fleetAmount,
        driver_amount: parsed.driverAmount,
        payback_due: parsed.paybackDue,
        payback_due_date: parsed.paybackDueDate,
      });
      if (!moved) return c.json({ error: "These prices were already answered." }, 409);

      // Fresh quote lines each time (a new quote replaces the last answer's lines).
      const del = await db().from(LINES).delete().eq("work_order_id", String(wo.id)).eq("kind", "quote");
      const ins = del.error ? del : await db().from(LINES).insert(
        parsed.lines.map((l, i) => ({
          work_order_id: String(wo.id),
          kind: "quote",
          sort_order: i + 1,
          name: l.name,
          amount: l.amount,
          qty: l.qty,
          approved: l.approved,
          job_line_id: l.jobLineId && jobIds.has(l.jobLineId) ? l.jobLineId : null,
          found_by_mechanic: l.foundByMechanic,
          paper_line_id: l.paperLineId,
        })),
      );
      if (ins.error) {
        // Put it back to "prices in" so the owner can approve again.
        await moveWo(orgId, String(wo.id), ["approved"], {
          status: "quote_in",
          approved_at: null,
          approved_by: null,
          approved_total: null,
          pay_method: null,
          fleet_amount: null,
          driver_amount: null,
          payback_due: null,
          payback_due_date: null,
        });
        throw ins.error;
      }
      return c.json({ ok: true, approvedTotal: parsed.approvedTotal });
    } catch (e) {
      console.error("[work-orders] approve:", errText(e));
      return c.json({ error: "That didn't save. Try again." }, 500);
    }
  });

  route.post("/service-work-orders/:id/money-sent", ...fleetOnly, async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "Organization required" }, 400);
      const b = await bodyOf(c);
      const amount = money2(b.amount);
      if (amount == null || amount <= 0) return c.json({ error: "Enter the amount you sent." }, 400);
      const from = cleanText(b.from, 120);
      if (!from) return c.json({ error: "Pick where the money came from." }, 400);
      const date = cleanText(b.date, 10);
      const at = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T12:00:00Z` : new Date().toISOString();
      const wo = await loadWo(orgId, c.req.param("id"));
      if (!wo) return c.json({ error: "That work order wasn't found." }, 404);
      if (wo.pay_method !== "money_to_driver") return c.json({ error: "This work order isn't paid by sending money to the driver." }, 400);
      const moved = await moveWo(orgId, String(wo.id), ["approved", "final_in"], {
        money_sent_at: at,
        money_sent_amount: amount,
        money_sent_from: from,
      });
      if (!moved) return c.json({ error: "This work order has moved on." }, 409);
      return c.json({ ok: true });
    } catch (e) {
      console.error("[work-orders] money-sent:", errText(e));
      return c.json({ error: "That didn't save. Try again." }, 500);
    }
  });

  route.post("/service-work-orders/:id/bill-answer", ...fleetOnly, async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "Organization required" }, 400);
      const b = await bodyOf(c);
      const ref = cleanText(b.ref, 200);
      const answer = String(b.answer ?? "");
      if (!ref || !["accepted", "questioned", "not_paying"].includes(answer)) return c.json({ error: "Pick Accept, Question or Not paying." }, 400);
      const wo = await loadWo(orgId, c.req.param("id"));
      if (!wo) return c.json({ error: "That work order wasn't found." }, 404);
      if (wo.status !== "final_in") return c.json({ error: "This bill was already checked." }, 409);
      const view = await fleetView(orgId, wo);
      const row = view.bill?.rows.find((r) => r.key === ref);
      if (!row || (row.result !== "higher" && row.result !== "not_approved")) return c.json({ error: "That line has nothing to answer." }, 400);
      const { data: existing } = await db().from(LINES).select("id").eq("work_order_id", String(wo.id)).eq("kind", "final").eq("name", ref).maybeSingle();
      if (existing) {
        const up = await db().from(LINES).update({ final_answer: answer }).eq("id", String((existing as Rec).id));
        if (up.error) throw up.error;
      } else {
        const ins = await db().from(LINES).insert({
          work_order_id: String(wo.id),
          kind: "final",
          name: ref,
          amount: row.bill,
          final_answer: answer,
          paper_line_id: UUID_RE.test(ref) ? ref : null,
        });
        if (ins.error) throw ins.error;
      }
      return c.json(await fleetView(orgId, (await loadWo(orgId, String(wo.id))) as Rec));
    } catch (e) {
      console.error("[work-orders] bill-answer:", errText(e));
      return c.json({ error: "That didn't save. Try again." }, 500);
    }
  });

  route.post("/service-work-orders/:id/logged", ...fleetOnly, async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "Organization required" }, 400);
      const serviceId = cleanText((await bodyOf(c)).workOrderId, 40);
      if (!serviceId || !UUID_RE.test(serviceId)) return c.json({ error: "Save the service first." }, 400);
      const wo = await loadWo(orgId, c.req.param("id"));
      if (!wo) return c.json({ error: "That work order wasn't found." }, 404);
      if (wo.status === "done") return c.json({ ok: true, already: true });
      const { data: svc } = await db()
        .from("maintenance_work_orders")
        .select("id, vehicle_id, status")
        .eq("organization_id", orgId)
        .eq("id", serviceId)
        .maybeSingle();
      if (!svc || String((svc as Rec).vehicle_id) !== String(wo.vehicle_id)) return c.json({ error: "That service isn't for this car." }, 400);
      if (wo.status !== "final_in") return c.json({ error: "The final bill isn't in yet." }, 409);
      const view = await fleetView(orgId, wo);
      // Never close on a bill that hasn't been read: every line would look "not done" and the money would be wrong.
      if (!view.bill || view.bill.reading || !view.bill.hasLines) {
        return c.json({ error: "The bill is still being read. Wait a minute, then try again." }, 409);
      }
      if (view.final?.paper?.status === "needs_page") {
        return c.json({ error: "You asked the driver for another page of the bill. Wait for it, then log the service." }, 409);
      }
      if (!view.bill.allAnswered) return c.json({ error: "Accept or say Not paying on the red lines first." }, 400);
      const accepted = view.bill.paidTotal;
      const left = moneyLeft({
        payMethod: (wo.pay_method as string | null) ?? null,
        accepted,
        fleetAmount: money2(wo.fleet_amount) ?? 0,
        driverPaid: money2(wo.driver_paid_amount),
        moneySent: money2(wo.money_sent_amount),
      });
      if (left) {
        const ins = await db().from(OWED).upsert(
          {
            organization_id: orgId,
            work_order_id: String(wo.id),
            driver_id: wo.driver_id,
            vehicle_id: wo.vehicle_id,
            direction: left.direction,
            amount: left.amount,
            due_kind: wo.payback_due === "date" && left.direction === "to_driver" ? "date" : "settlement",
            due_date: left.direction === "to_driver" ? (wo.payback_due_date as string | null) ?? null : null,
          },
          { onConflict: "work_order_id,direction", ignoreDuplicates: true },
        );
        if (ins.error) throw ins.error;
      }
      // Close only after what's owed is written: a failure above leaves it open, so a retry finishes the job.
      const moved = await moveWo(orgId, String(wo.id), ["final_in"], {
        status: "done",
        done_at: new Date().toISOString(),
        logged_work_order_id: serviceId,
      });
      if (!moved) return c.json({ ok: true, already: true });
      return c.json({ ok: true, owed: left });
    } catch (e) {
      console.error("[work-orders] logged:", errText(e));
      return c.json({ error: "The service saved, but the work order didn't close. Try again." }, 500);
    }
  });

  // ------------------------------------------------------------------ fleet: owed to drivers
  route.get("/driver-money-owed", ...fleetOnly, async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "Organization required" }, 400);
      const monthStart = `${todayIso().slice(0, 7)}-01`;
      const { data, error } = await db()
        .from(OWED)
        .select("*")
        .eq("organization_id", orgId)
        .or(`state.eq.open,paid_at.gte."${monthStart}"`)
        .order("created_at", { ascending: false })
        .limit(300);
      if (error) throw error;
      const rows = (data || []) as Rec[];
      const woIds = [...new Set(rows.map((r) => String(r.work_order_id)))];
      const vehicleIds = [...new Set(rows.map((r) => r.vehicle_id).filter(Boolean).map(String))];
      const driverIds = [...new Set(rows.map((r) => r.driver_id).filter(Boolean).map(String))];
      const [wosRes, carsRes, drvRes] = await Promise.all([
        woIds.length ? db().from(WO).select("id, created_at, approved_total, money_sent_amount, driver_name, status").in("id", woIds) : Promise.resolve({ data: [] }),
        vehicleIds.length ? db().from("fleet_vehicles").select("id, license_plate, make, model, year").eq("organization_id", orgId).in("id", vehicleIds) : Promise.resolve({ data: [] }),
        driverIds.length ? db().from("fleet_drivers").select("id, user_id, name").eq("organization_id", orgId).or(`id.in.(${driverIds.join(",")}),user_id.in.(${driverIds.join(",")})`) : Promise.resolve({ data: [] }),
      ]);
      const wos = new Map(((wosRes.data || []) as Rec[]).map((w) => [String(w.id), w]));
      const cars = new Map(((carsRes.data || []) as Rec[]).map((v) => [String(v.id), v]));
      const names = new Map<string, string>();
      for (const d of (drvRes.data || []) as Rec[]) {
        if (d.id) names.set(String(d.id), String(d.name ?? ""));
        if (d.user_id) names.set(String(d.user_id), String(d.name ?? ""));
      }
      const today = todayIso();
      const items = rows.map((r) => {
        const w = wos.get(String(r.work_order_id));
        const car = r.vehicle_id ? cars.get(String(r.vehicle_id)) : undefined;
        return {
          id: String(r.id),
          workOrderId: String(r.work_order_id),
          workOrderDate: (w?.created_at as string | null) ?? null,
          driverName: (r.driver_id ? names.get(String(r.driver_id)) : null) || (w?.driver_name as string | null) || null,
          plate: (car?.license_plate as string | null) ?? null,
          carName: carName(car),
          direction: String(r.direction),
          amount: money2(r.amount) ?? 0,
          dueKind: String(r.due_kind),
          dueDate: (r.due_date as string | null) ?? null,
          late: r.state === "open" && r.due_kind === "date" && !!r.due_date && String(r.due_date) < today,
          state: String(r.state),
          paidAt: (r.paid_at as string | null) ?? null,
          sent: money2(w?.money_sent_amount),
          cancelled: w?.status === "cancelled",
        };
      });
      const open = items.filter((i) => i.state === "open");
      const toDriver = open.filter((i) => i.direction === "to_driver");
      const fromDriver = open.filter((i) => i.direction === "from_driver");
      const sum = (xs: typeof items) => Math.round(xs.reduce((s, i) => s + i.amount, 0) * 100) / 100;
      return c.json({
        tiles: {
          owed: sum(toDriver),
          owedDrivers: new Set(toDriver.map((i) => i.driverName)).size,
          late: toDriver.filter((i) => i.late).length,
          lateAmount: sum(toDriver.filter((i) => i.late)),
          toReturn: sum(fromDriver),
          toReturnDrivers: new Set(fromDriver.map((i) => i.driverName)).size,
        },
        owedToDrivers: toDriver,
        driversToReturn: fromDriver,
        paidThisMonth: items.filter((i) => i.state !== "open"),
      });
    } catch (e) {
      console.error("[work-orders] owed:", errText(e));
      return c.json({ error: "Couldn't load the list." }, 500);
    }
  });

  route.post("/driver-money-owed/:id/paid", ...fleetOnly, async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "Organization required" }, 400);
      const id = c.req.param("id");
      if (!UUID_RE.test(id)) return c.json({ error: "Not found" }, 404);
      const how = String((await bodyOf(c)).how ?? "");
      const { data: row } = await db().from(OWED).select("*").eq("organization_id", orgId).eq("id", id).maybeSingle();
      const r = row as Rec | null;
      if (!r) return c.json({ error: "Not found" }, 404);
      if (r.state !== "open") return c.json({ error: "This one is already settled." }, 409);
      const toDriver = r.direction === "to_driver";
      const allowed = toDriver ? ["settlement", "bank"] : ["settlement", "returned", "write_off"];
      if (!allowed.includes(how)) return c.json({ error: "Pick how it was settled." }, 400);

      let state = how === "bank" ? "paid_bank" : how === "settlement" ? "paid_settlement" : how === "write_off" ? "written_off" : "paid_bank";
      let ref: string | null = null;
      if (how === "settlement") {
        const wo = await loadWo(orgId, String(r.work_order_id));
        const car = r.vehicle_id ? await carOf(orgId, String(r.vehicle_id)) : null;
        const result = await applyMaintenancePaybackCorrections({
          organizationId: orgId,
          paperId: id, // one line per owed row, ever (maintenance-payback:<owed id> / maintenance-return:<owed id>)
          driverId: (r.driver_id as string | null) ?? null,
          amount: money2(r.amount) ?? 0,
          takeBack: !toDriver,
          sentence: (() => {
            const when = (wo?.done_at ?? wo?.cancelled_at) as string | null | undefined;
            const words = {
              plate: (car?.license_plate as string | null) ?? null,
              shop: (wo?.shop_name as string | null) ?? null,
              day: when ? new Date(String(when)).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : null,
            };
            return toDriver
              ? maintenancePaybackSentence(words)
              : maintenanceReturnSentence({ ...words, amount: money2(r.amount) ?? 0, cancelled: wo?.status === "cancelled" });
          })(),
          workOrderId: (wo?.logged_work_order_id as string | null) ?? null,
          actorId: actorOf(c),
        });
        if (result.state !== "owed") {
          const other = toDriver ? "Pay by bank instead." : "Ask for it back in cash instead.";
          return c.json({ error: result.state === "manual_task" ? `${result.reason} ${other}` : result.reason }, 409);
        }
        ref = result.movementId ? `settlement:${result.movementId}` : `settlement:${result.week}`;
        state = "paid_settlement";
      }
      const { data: done, error } = await db()
        .from(OWED)
        .update({ state, paid_at: new Date().toISOString(), paid_by: actorOf(c), paid_ref: ref })
        .eq("id", id)
        .eq("state", "open")
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!done) return c.json({ error: "This one is already settled." }, 409);
      return c.json({ ok: true, state });
    } catch (e) {
      console.error("[work-orders] owed paid:", errText(e));
      return c.json({ error: "That didn't save. Try again." }, 500);
    }
  });
}

// ---------------------------------------------------------------------------------------------------- views

type BillView = {
  rows: Array<{
    key: string;
    name: string;
    approved: number | null;
    bill: number | null;
    result: "same" | "lower" | "higher" | "not_done" | "not_approved";
    answer: "accepted" | "questioned" | "not_paying" | null;
    tax: boolean;
  }>;
  approvedTotal: number;
  billTotal: number;
  difference: number;
  notApprovedTotal: number;
  notApprovedCount: number;
  notDoneTotal: number;
  notDoneCount: number;
  higherTotal: number;
  toAnswer: number;
  allAnswered: boolean;
  paidTotal: number;
  reading: boolean;
  hasLines: boolean;
};

async function billView(wo: Rec, lines: Rec[]): Promise<BillView | null> {
  if (!wo.final_paper_id) return null;
  const approved = lines
    .filter((l) => l.kind === "quote" && l.approved === true)
    .map((l) => ({ id: String(l.id), name: String(l.name), amount: money2(l.amount) ?? 0 }));
  const paper = await paperOf(String(wo.final_paper_id));
  const bill = await pricedLinesOf(String(wo.final_paper_id));
  const cmp = compareBill(approved, bill);
  const answers: Record<string, "accepted" | "questioned" | "not_paying" | undefined> = {};
  for (const l of lines) if (l.kind === "final" && l.final_answer) answers[String(l.name)] = l.final_answer as "accepted";
  const rows = cmp.rows.map((r) => {
    const key = r.billLineRef ?? r.approvedLineId ?? r.name;
    return { key, name: r.name, approved: r.approved, bill: r.bill, result: r.result, answer: answers[key] ?? null, tax: r.tax === true };
  });
  const red = cmp.rows.filter((r) => !r.tax && (r.result === "higher" || r.result === "not_approved"));
  // A discount or credit on the bill comes off what is paid (never below 0).
  const off = await deductionsOf(String(wo.final_paper_id));
  const billTotal = Math.max(0, Math.round((cmp.billTotal - off) * 100) / 100);
  return {
    rows,
    approvedTotal: cmp.approvedTotal,
    billTotal,
    difference: Math.round((billTotal - cmp.approvedTotal) * 100) / 100,
    notApprovedTotal: cmp.notApprovedTotal,
    notApprovedCount: cmp.rows.filter((r) => r.result === "not_approved").length,
    notDoneTotal: cmp.notDoneTotal,
    notDoneCount: cmp.rows.filter((r) => r.result === "not_done").length,
    higherTotal: cmp.higherTotal,
    toAnswer: red.filter((r) => {
      const a = answers[r.billLineRef ?? r.approvedLineId ?? r.name];
      return a !== "accepted" && a !== "not_paying";
    }).length,
    allAnswered: allRedAnswered(cmp.rows, answers),
    paidTotal: paidTotal(cmp.rows, answers, off),
    reading: !!paper && paper.read_status === "waiting",
    hasLines: bill.length > 0,
  };
}

async function fleetView(orgId: string, wo: Rec) {
  const lines = await linesOf(String(wo.id));
  const jobs = lines.filter((l) => l.kind === "job");
  const car = await carOf(orgId, String(wo.vehicle_id));
  const driver = await driverRow(orgId, (wo.driver_id as string | null) ?? null);
  const quotePaper = await paperOf((wo.quote_paper_id as string | null) ?? null);
  const finalPaper = await paperOf((wo.final_paper_id as string | null) ?? null);
  let quote: Rec | null = null;
  if (wo.quote_paper_id) {
    const priced = await pricedLinesOf(String(wo.quote_paper_id));
    const m = matchQuote(jobs.map((j) => ({ id: String(j.id), name: String(j.name) })), priced);
    quote = {
      paper: quotePaper,
      pages: await pagesOf(String(wo.quote_paper_id)),
      reading: !!quotePaper && quotePaper.read_status === "waiting",
      lines: m.lines,
      notOnQuote: m.notOnQuote,
      total: money2(quotePaper?.total),
    };
  }
  const answered = lines.filter((l) => l.kind === "quote");
  return {
    workOrder: {
      id: String(wo.id),
      status: String(wo.status),
      stageLabel: WO_STAGE_LABEL[String(wo.status) as WoStatus] ?? String(wo.status),
      vehicleId: String(wo.vehicle_id),
      plate: (car?.license_plate as string | null) ?? null,
      carName: carName(car),
      driverId: (wo.driver_id as string | null) ?? null,
      driverName: (driver?.name as string | null) ?? (wo.driver_name as string | null) ?? null,
      inspection: wo.inspection_requested === true,
      note: (wo.note_to_mechanic as string | null) ?? null,
      shopName: (wo.shop_name as string | null) ?? null,
      createdAt: String(wo.created_at),
      sentAt: (wo.sent_at as string | null) ?? null,
      atShopAt: (wo.at_shop_at as string | null) ?? null,
      quoteInAt: (wo.quote_in_at as string | null) ?? null,
      driverNote: (wo.driver_note as string | null) ?? null,
      approvedAt: (wo.approved_at as string | null) ?? null,
      approvedTotal: money2(wo.approved_total),
      quoteTotal: money2(wo.quote_total),
      payMethod: (wo.pay_method as string | null) ?? null,
      fleetAmount: money2(wo.fleet_amount),
      driverAmount: money2(wo.driver_amount),
      paybackDue: (wo.payback_due as string | null) ?? null,
      paybackDueDate: (wo.payback_due_date as string | null) ?? null,
      moneySentAt: (wo.money_sent_at as string | null) ?? null,
      moneySentAmount: money2(wo.money_sent_amount),
      moneySentFrom: (wo.money_sent_from as string | null) ?? null,
      moneyReceivedAt: (wo.money_received_at as string | null) ?? null,
      moneyNotReceivedAt: (wo.money_not_received_at as string | null) ?? null,
      finalInAt: (wo.final_in_at as string | null) ?? null,
      finalPaperId: (wo.final_paper_id as string | null) ?? null,
      driverPaidAmount: money2(wo.driver_paid_amount),
      loggedWorkOrderId: (wo.logged_work_order_id as string | null) ?? null,
      cancelReason: (wo.cancel_reason as string | null) ?? null,
      newQuoteReason: (wo.new_quote_reason as string | null) ?? null,
      paySentence: paySentence(wo),
    },
    jobs: jobs.map((j) => ({ id: String(j.id), name: String(j.name), categoryId: (j.category_id as string | null) ?? null, reason: j.reason, reasonLine: j.reason_line })),
    quote,
    answered: answered.map((l) => ({
      id: String(l.id),
      name: String(l.name),
      amount: money2(l.amount),
      approved: l.approved === true,
      foundByMechanic: l.found_by_mechanic === true,
    })),
    final: finalPaper
      ? { paper: finalPaper, pages: await pagesOf(String(wo.final_paper_id)) }
      : null,
    bill: await billView(wo, lines),
  };
}

/** What the driver sees. No price before the fleet answers; never the price of a line left out. */
async function driverView(orgId: string, wo: Rec) {
  const lines = await linesOf(String(wo.id));
  const status = String(wo.status) as WoStatus;
  const answered = status === "approved" || status === "final_in" || status === "done";
  const quote = lines.filter((l) => l.kind === "quote");
  const car = await carOf(orgId, String(wo.vehicle_id));
  const questioned = lines
    .filter((l) => l.kind === "final" && l.final_answer === "questioned")
    .map((l) => String(l.name));
  let questionedNames: string[] = [];
  if (questioned.length && wo.final_paper_id) {
    const bill = await pricedLinesOf(String(wo.final_paper_id));
    questionedNames = bill.filter((b) => questioned.includes(b.ref)).map((b) => b.name);
  }
  const owed = status === "done" || status === "cancelled"
    ? ((await db().from(OWED).select("direction, amount, due_kind, due_date, state").eq("work_order_id", String(wo.id))).data || []) as Rec[]
    : [];
  return {
    id: String(wo.id),
    status,
    step: driverStep(status),
    plate: (car?.license_plate as string | null) ?? null,
    sentAt: (wo.sent_at as string | null) ?? null,
    createdAt: String(wo.created_at),
    atShopAt: (wo.at_shop_at as string | null) ?? null,
    quoteInAt: (wo.quote_in_at as string | null) ?? null,
    approvedAt: (wo.approved_at as string | null) ?? null,
    doneAt: (wo.done_at as string | null) ?? null,
    cancelledAt: (wo.cancelled_at as string | null) ?? null,
    cancelReason: (wo.cancel_reason as string | null) ?? null,
    newQuoteReason: status === "at_shop" ? (wo.new_quote_reason as string | null) ?? null : null,
    jobs: lines.filter((l) => l.kind === "job").map((l) => ({ name: String(l.name), reason: l.reason, reasonLine: l.reason_line })),
    inspection: wo.inspection_requested === true,
    note: (wo.note_to_mechanic as string | null) ?? null,
    shopName: (wo.shop_name as string | null) ?? null,
    quoteSent: wo.quote_paper_id
      ? { at: (wo.quote_in_at as string | null) ?? null, pages: await pagesOf(String(wo.quote_paper_id)), note: (wo.driver_note as string | null) ?? null }
      : null,
    doThese: answered ? quote.filter((l) => l.approved === true).map((l) => ({ name: String(l.name), amount: money2(l.amount) ?? 0 })) : [],
    notThisTime: answered ? quote.filter((l) => l.approved !== true).map((l) => String(l.name)) : [],
    approvedTotal: answered ? money2(wo.approved_total) : null,
    payMethod: answered ? (wo.pay_method as string | null) ?? null : null,
    paySentence: answered ? (status === "final_in" ? paySentenceAfterBill(wo) : paySentence(wo)) : null,
    driverAmount: answered ? money2(wo.driver_amount) : null,
    paybackDue: answered ? (wo.payback_due as string | null) ?? null : null,
    paybackDueDate: answered ? (wo.payback_due_date as string | null) ?? null : null,
    money: wo.pay_method === "money_to_driver" && answered
      ? {
        amount: money2(wo.money_sent_amount) ?? money2(wo.approved_total),
        sentAt: (wo.money_sent_at as string | null) ?? null,
        receivedAt: (wo.money_received_at as string | null) ?? null,
        notReceivedAt: (wo.money_not_received_at as string | null) ?? null,
      }
      : null,
    finalSent: wo.final_paper_id ? await (async () => {
      const p = await paperOf(String(wo.final_paper_id));
      return {
        at: (wo.final_in_at as string | null) ?? null,
        paperId: String(wo.final_paper_id),
        captureId: (p?.capture_id as string | null) ?? null,
        pageCount: (await pagesOf(String(wo.final_paper_id))).filter((x) => x.kind === "page").length,
        // The fleet asked for another page of the bill: the driver adds it from here.
        needsPage: p?.status === "needs_page" ? ((p.needs_page_reason as string | null) ?? "The fleet needs another page.") : null,
      };
    })() : null,
    quotePaperId: (wo.quote_paper_id as string | null) ?? null,
    askingAbout: questionedNames,
    owedToYou: owed.filter((o) => o.direction === "to_driver").map((o) => ({
      amount: money2(o.amount) ?? 0,
      dueKind: String(o.due_kind),
      dueDate: (o.due_date as string | null) ?? null,
      paid: o.state !== "open",
    }))[0] ?? null,
    toReturn: owed.filter((o) => o.direction === "from_driver" && o.state === "open").map((o) => money2(o.amount) ?? 0)[0] ?? null,
    takenFromSettlement: owed.filter((o) => o.direction === "from_driver" && o.state === "paid_settlement").map((o) => money2(o.amount) ?? 0)[0] ?? null,
    amountWords: answered && wo.approved_total != null ? jmd(money2(wo.approved_total) ?? 0) : null,
  };
}
