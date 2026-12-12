/**
 * Owner 12 Dec — warranty on a saved job, and warranty claims.
 *
 *   PUT  /maintenance-work-order-lines/:lineId/warranty         set / change / remove (months null) the warranty
 *   POST /maintenance-work-order-lines/:lineId/warranty-claim   log (or update) a claim on that job
 *   GET  /maintenance-last-fitted/:vehicleId?categoryId=&date=  the car's last saved jobs of this kind on or before
 *                                                               the date, newest first, up to 8 (warranty + size
 *                                                               reminder in Log service)
 *
 * The warranty change only touches that job's warranty keys and flag (public.fleet_set_line_warranty): no void,
 * no re-post, no money or ledger change.
 */
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { requireAuth, requirePermission } from "./rbac_middleware.ts";
import { getOrgId } from "./org_scope.ts";

type RouteApp = {
  get: (path: string, ...handlers: unknown[]) => void;
  put: (path: string, ...handlers: unknown[]) => void;
  post: (path: string, ...handlers: unknown[]) => void;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const CLAIM_OUTCOMES = ["waiting", "replaced_free", "refunded", "rejected"] as const;
export type ClaimOutcome = (typeof CLAIM_OUTCOMES)[number];

/** A Supabase error is a plain object: print its message, not [object Object]. */
function errText(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object" && "message" in e) return String((e as { message?: unknown }).message);
  return String(e);
}

function actorOf(c: Context): string | null {
  const id = (c.get("rbacUser") as { userId?: string } | undefined)?.userId;
  return id && UUID_RE.test(String(id)) ? String(id) : null;
}

/** Plain words for the RPC's refusals (never SQL on screen). */
export function warrantyRpcError(message: string): { status: 400 | 401 | 404; code: string; error: string } | null {
  if (message.includes("line_not_found")) return { status: 404, code: "line_not_found", error: "That job was not found." };
  if (message.includes("warranty_invalid")) {
    return { status: 400, code: "warranty_invalid", error: "The warranty must be from 1 month to 20 years." };
  }
  if (message.includes("claim_invalid")) {
    return { status: 400, code: "claim_invalid", error: "The claim could not be saved. Check what happened and the date." };
  }
  if (message.includes("actor_required")) return { status: 401, code: "actor_required", error: "Sign in again." };
  return null;
}

/** Months from the body: an explicit null removes the warranty; otherwise a whole number 1–240 (missing = refused). */
export function readMonths(raw: unknown): { ok: true; months: number | null } | { ok: false } {
  if (raw === null) return { ok: true, months: null };
  if (raw === undefined || raw === "") return { ok: false };
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 240) return { ok: false };
  return { ok: true, months: n };
}

export function readOutcome(raw: unknown): ClaimOutcome | null {
  return (CLAIM_OUTCOMES as readonly string[]).includes(String(raw)) ? (raw as ClaimOutcome) : null;
}

function text(raw: unknown, max: number): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  return t ? t.slice(0, max) : null;
}

export type ClaimInfo = {
  claimId: string;
  originalLineId: string | null;
  replacementLineId: string | null;
  claimedOn: string | null;
  outcome: ClaimOutcome | null;
  note: string | null;
  /** The claimed job's date (for "Warranty replacement for the 10 Mar battery"). */
  originalDate: string | null;
};

/**
 * The claims for the lines on one history page, in one query by line ids (org-scoped). Each line gets
 * `warranty_claim` (it was claimed) and / or `warranty_replacement_for` (it is the free replacement).
 * Only extra labels: if the lookup fails the rows come back as they were, so Service history still loads.
 */
export async function attachWarrantyClaims(
  supabase: SupabaseClient,
  orgId: string,
  rows: Record<string, unknown>[],
): Promise<Record<string, unknown>[]> {
  try {
    return await withWarrantyClaims(supabase, orgId, rows);
  } catch (e: unknown) {
    console.warn("[line-warranty] claims lookup skipped:", errText(e));
    return rows;
  }
}

async function withWarrantyClaims(
  supabase: SupabaseClient,
  orgId: string,
  rows: Record<string, unknown>[],
): Promise<Record<string, unknown>[]> {
  const ids = [...new Set(rows.map((r) => String(r.line_id ?? "")).filter((id) => UUID_RE.test(id)))];
  if (!ids.length) return rows;
  const list = ids.join(",");
  const { data, error } = await supabase
    .from("part_warranty_claim")
    .select("id, original_line_id, replacement_line_id, claimed_on, outcome, notes")
    .eq("organization_id", orgId)
    .or(`original_line_id.in.(${list}),replacement_line_id.in.(${list})`)
    .limit(500);
  if (error) throw error;
  const claims = (data ?? []) as Array<Record<string, unknown>>;
  if (!claims.length) return rows;

  const origIds = [...new Set(claims.map((c) => String(c.original_line_id ?? "")).filter((id) => UUID_RE.test(id)))];
  const origDates = new Map<string, string>();
  const onPage = new Map(rows.map((r) => [String(r.line_id ?? ""), r]));
  const missing = origIds.filter((id) => !onPage.has(id));
  for (const id of origIds) {
    const row = onPage.get(id);
    if (row?.performed_at_date) origDates.set(id, String(row.performed_at_date).slice(0, 10));
  }
  if (missing.length) {
    const { data: origRows, error: origErr } = await supabase
      .from("fleet_maintenance_service_history_v")
      .select("line_id, performed_at_date")
      .eq("organization_id", orgId)
      .in("line_id", missing);
    if (origErr) throw origErr;
    for (const r of (origRows ?? []) as Array<Record<string, unknown>>) {
      if (r.performed_at_date) origDates.set(String(r.line_id), String(r.performed_at_date).slice(0, 10));
    }
  }

  const info = (c: Record<string, unknown>): ClaimInfo => {
    const orig = c.original_line_id ? String(c.original_line_id) : null;
    return {
      claimId: String(c.id),
      originalLineId: orig,
      replacementLineId: c.replacement_line_id ? String(c.replacement_line_id) : null,
      claimedOn: c.claimed_on ? String(c.claimed_on).slice(0, 10) : null,
      outcome: readOutcome(c.outcome),
      note: typeof c.notes === "string" ? c.notes : null,
      originalDate: orig ? origDates.get(orig) ?? null : null,
    };
  };
  const byOrig = new Map<string, ClaimInfo>();
  const byRepl = new Map<string, ClaimInfo>();
  for (const c of claims) {
    const i = info(c);
    if (i.originalLineId) byOrig.set(i.originalLineId, i);
    if (i.replacementLineId) byRepl.set(i.replacementLineId, i);
  }
  return rows.map((r) => {
    const id = String(r.line_id ?? "");
    const claimed = byOrig.get(id);
    const replacement = byRepl.get(id);
    if (!claimed && !replacement) return r;
    return {
      ...r,
      ...(claimed ? { warranty_claim: claimed } : {}),
      ...(replacement ? { warranty_replacement_for: replacement } : {}),
    };
  });
}

export function registerMaintenanceLineWarrantyRoutes(route: RouteApp, supabase: SupabaseClient) {
  route.put(
    "/maintenance-work-order-lines/:lineId/warranty",
    requireAuth(),
    requirePermission("vehicles.edit"),
    async (c: Context) => {
      try {
        const orgId = getOrgId(c);
        if (!orgId) return c.json({ error: "Organization required" }, 400);
        const lineId = c.req.param("lineId");
        if (!UUID_RE.test(lineId)) return c.json({ error: "Invalid id" }, 400);
        const actorId = actorOf(c);
        if (!actorId) return c.json({ code: "actor_required", error: "Sign in again." }, 401);
        const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
        const months = readMonths(body.months);
        if (!months.ok) {
          return c.json({ code: "warranty_invalid", error: "The warranty must be from 1 month to 20 years." }, 400);
        }
        const { data, error } = await supabase.rpc("fleet_set_line_warranty", {
          p_organization_id: orgId,
          p_actor_id: actorId,
          p_line_id: lineId,
          p_months: months.months,
          p_from: text(body.from, 120),
          p_terms: text(body.terms, 300),
        });
        if (error) {
          const mapped = warrantyRpcError(error.message ?? String(error));
          if (mapped) return c.json({ code: mapped.code, error: mapped.error }, mapped.status);
          throw error;
        }
        return c.json(data ?? { lineId });
      } catch (e: unknown) {
        console.error("[line-warranty] PUT:", errText(e));
        return c.json({ error: "The warranty could not be saved. Try again." }, 500);
      }
    },
  );

  route.post(
    "/maintenance-work-order-lines/:lineId/warranty-claim",
    requireAuth(),
    requirePermission("vehicles.edit"),
    async (c: Context) => {
      try {
        const orgId = getOrgId(c);
        if (!orgId) return c.json({ error: "Organization required" }, 400);
        const lineId = c.req.param("lineId");
        if (!UUID_RE.test(lineId)) return c.json({ error: "Invalid id" }, 400);
        const actorId = actorOf(c);
        if (!actorId) return c.json({ code: "actor_required", error: "Sign in again." }, 401);
        const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
        const outcome = readOutcome(body.outcome);
        if (!outcome) return c.json({ code: "claim_invalid", error: "Pick what happened with the claim." }, 400);
        const claimedOn = typeof body.claimedOn === "string" && DATE_RE.test(body.claimedOn) ? body.claimedOn : null;
        const repl = typeof body.replacementLineId === "string" && UUID_RE.test(body.replacementLineId)
          ? body.replacementLineId
          : null;
        const { data, error } = await supabase.rpc("fleet_log_line_warranty_claim", {
          p_organization_id: orgId,
          p_actor_id: actorId,
          p_original_line_id: lineId,
          p_replacement_line_id: repl,
          p_claimed_on: claimedOn,
          p_outcome: outcome,
          p_note: text(body.note, 500),
        });
        if (error) {
          const mapped = warrantyRpcError(error.message ?? String(error));
          if (mapped) return c.json({ code: mapped.code, error: mapped.error }, mapped.status);
          throw error;
        }
        return c.json(data ?? {});
      } catch (e: unknown) {
        console.error("[line-warranty] claim:", errText(e));
        return c.json({ error: "The claim could not be saved. Try again." }, 500);
      }
    },
  );

  route.get(
    "/maintenance-last-fitted/:vehicleId",
    requireAuth(),
    async (c: Context) => {
      try {
        const orgId = getOrgId(c);
        if (!orgId) return c.json({ error: "Organization required" }, 400);
        const vehicleId = c.req.param("vehicleId");
        const categoryId = c.req.query("categoryId") ?? "";
        const date = c.req.query("date") ?? "";
        const excludeWorkOrder = c.req.query("excludeWorkOrderId") ?? "";
        if (!vehicleId || !UUID_RE.test(categoryId) || !DATE_RE.test(date)) {
          return c.json({ error: "vehicleId, categoryId and date are required" }, 400);
        }
        let q = supabase
          .from("fleet_maintenance_service_history_v")
          .select("line_id, work_order_id, performed_at_date, provider, brand, part_number, category_name, positions, values_json")
          .eq("organization_id", orgId)
          .eq("vehicle_id", vehicleId)
          .eq("category_id", categoryId)
          .lte("performed_at_date", date)
          .order("performed_at_date", { ascending: false })
          // A few, so a tyre job can find the last one on the same wheel.
          .limit(8);
        if (UUID_RE.test(excludeWorkOrder)) q = q.neq("work_order_id", excludeWorkOrder);
        const { data, error } = await q;
        if (error) throw error;
        const rows = (data ?? []) as Record<string, unknown>[];
        if (!rows.length) return c.json({ items: [] });
        return c.json({ items: await attachWarrantyClaims(supabase, orgId, rows) });
      } catch (e: unknown) {
        console.error("[line-warranty] last-fitted:", errText(e));
        return c.json({ error: "Could not check the last one fitted." }, 500);
      }
    },
  );
}
