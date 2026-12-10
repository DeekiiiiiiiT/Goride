/**
 * Audit Log Helper — Roam staff actions.
 *
 * Rows live in platform.admin_audit_log (migration 20261210101219). Until that table exists,
 * a failed insert falls back to the old KV key `audit:{timestamp}:{suffix}` so nothing is lost
 * (the migration copies those KV rows in).
 */

import { createClient } from "jsr:@supabase/supabase-js@2.119.2";
import { serviceKey } from "../_shared/serviceKey.ts";
import * as kv from "./kv_store.tsx";

export interface AuditEntry {
  actorId: string;
  actorName: string;
  action: string;
  targetId: string;
  targetEmail: string;
  details?: string;
  timestamp: string;
  orgId?: string | null;
  kind?: string;
}

export type AuditKind =
  | "tracker"
  | "toll_platform"
  | "week_calculator"
  | "storage"
  | "feature"
  | "sign_up"
  | "account"
  | "staff"
  | "security"
  | "settings"
  | "other";

export const AUDIT_KINDS: AuditKind[] = [
  "tracker", "toll_platform", "week_calculator", "storage", "feature", "sign_up", "account", "staff", "security", "settings", "other",
];

/** Same grouping as platform.admin_audit_kind() in SQL. */
export function auditKind(action: string): AuditKind {
  const a = action || "";
  if (a.startsWith("tracker")) return "tracker";
  if (a.startsWith("toll_platform")) return "toll_platform";
  if (a.startsWith("week_calculator")) return "week_calculator";
  if (a.startsWith("storage")) return "storage";
  if (a.includes("service_lines") || a.includes("feature_flag") || a.includes("org_modules")) return "feature";
  if (a.startsWith("approve_") || a.startsWith("reject_")) return "sign_up";
  if (a.startsWith("suspend_") || a.startsWith("reactivate_") || a.startsWith("delete_") || a.startsWith("full_delete")) return "account";
  if (a.startsWith("staff") || a.endsWith("platform_staff") || a.endsWith("platform_role") || a.startsWith("role.")) return "staff";
  if (a.includes("password") || a.includes("sign_out") || a.includes("logout") || a === "terminate_all_sessions") return "security";
  if (a.includes("settings")) return "settings";
  return "other";
}

const db = () => createClient(Deno.env.get("SUPABASE_URL") ?? "", serviceKey());

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Log an admin action. Call AFTER the action succeeds. Never throws.
 */
export async function logAdminAction(params: {
  actorId: string;
  actorName: string;
  action: string;
  targetId: string;
  targetEmail: string;
  details?: string;
  /** Company the action was about, so the company's Activity tab and the Company filter find it. */
  orgId?: string | null;
}): Promise<void> {
  const now = new Date();
  try {
    const { error } = await db()
      .schema("platform")
      .from("admin_audit_log")
      .insert({
        at: now.toISOString(),
        actor_id: UUID.test(params.actorId || "") ? params.actorId : null,
        actor_name: params.actorName || "",
        action: params.action,
        kind: auditKind(params.action),
        product: params.action.includes("enterprise") ? "enterprise" : "roam",
        target_id: params.targetId || null,
        target_email: params.targetEmail || null,
        org_id: params.orgId || null,
        details: params.details ?? null,
      });
    if (!error) return;
    console.warn(`[AuditLog] table insert failed, using KV: ${error.message}`);
  } catch (e: any) {
    console.warn(`[AuditLog] table insert threw, using KV: ${e?.message}`);
  }
  try {
    const key = `audit:${now.toISOString().replace(/[:.]/g, "-")}:${Math.random().toString(36).slice(2, 8)}`;
    const entry: AuditEntry = { ...params, timestamp: now.toISOString() };
    await kv.set(key, entry);
  } catch (e: any) {
    // Never let audit logging break the main action
    console.error(`[AuditLog] Failed to write audit entry: ${e.message}`);
  }
}

export type AuditRow = {
  id: number;
  at: string;
  actorId: string | null;
  actorName: string;
  action: string;
  kind: string;
  targetId: string | null;
  targetEmail: string | null;
  orgId: string | null;
  details: string | null;
};

export async function auditPage(filter: {
  actorId?: string | null;
  orgId?: string | null;
  /** With orgId: also older rows about this owner email that have no company id. */
  orgEmail?: string | null;
  kind?: string | null;
  since?: string | null;
  q?: string | null;
  beforeAt?: string | null;
  beforeId?: number | null;
  limit: number;
  /** Include Enterprise admin actions (the Dominion-wide log does; Fleet Admin does not). */
  allProducts?: boolean;
}): Promise<AuditRow[]> {
  const { data, error } = await db().rpc("fleet_admin_audit_page", {
    p_actor: filter.actorId || null,
    p_org: filter.orgId || null,
    p_kind: filter.kind || null,
    p_since: filter.since || null,
    p_q: filter.q || null,
    p_before_at: filter.beforeAt || null,
    p_before_id: filter.beforeId ?? null,
    p_limit: filter.limit,
    p_all_products: filter.allProducts === true,
    p_org_email: filter.orgEmail || null,
  });
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? (data as AuditRow[]) : [];
}

function toEntry(r: AuditRow): AuditEntry {
  return {
    actorId: r.actorId || "",
    actorName: r.actorName,
    action: r.action,
    targetId: r.targetId || "",
    targetEmail: r.targetEmail || "",
    details: r.details ?? undefined,
    timestamp: r.at,
    orgId: r.orgId,
    kind: r.kind,
  };
}

/** True when the error means the round 4 SQL (table + read function) is not in the database yet. */
function tableMissing(message: string): boolean {
  return /fleet_admin_audit_page|admin_audit_log|does not exist|schema cache|PGRST20[0-9]/i.test(message);
}

/** Old KV read, used only until the round 4 SQL is pasted. */
async function kvAuditLogs(limit: number, actorId?: string): Promise<AuditEntry[]> {
  const raw = await kv.getByPrefix("audit:");
  if (!raw || raw.length === 0) return [];
  return (raw as AuditEntry[])
    .filter((r) => r && r.timestamp && (!actorId || r.actorId === actorId))
    .sort((x, y) => new Date(y.timestamp).getTime() - new Date(x.timestamp).getTime())
    .slice(0, limit);
}

/**
 * Retrieve audit log entries, sorted newest-first.
 */
export async function getAuditLogs(limit = 200): Promise<AuditEntry[]> {
  try {
    return (await auditPage({ limit, allProducts: true })).map(toEntry);
  } catch (e) {
    if (e instanceof Error && tableMissing(e.message)) return kvAuditLogs(limit);
    throw e;
  }
}

/**
 * Retrieve audit log entries by a specific actor.
 */
export async function getAuditLogsByActor(actorId: string, limit = 200): Promise<AuditEntry[]> {
  if (!UUID.test(actorId)) return [];
  try {
    return (await auditPage({ actorId, limit, allProducts: true })).map(toEntry);
  } catch (e) {
    if (e instanceof Error && tableMissing(e.message)) return kvAuditLogs(limit, actorId);
    throw e;
  }
}

/** The company a customer login belongs to, for the audit row's Company column. */
export function orgIdOfUser(user: { app_metadata?: Record<string, unknown>; user_metadata?: Record<string, unknown> } | null | undefined): string | null {
  const v = user?.app_metadata?.organizationId ?? user?.user_metadata?.organizationId;
  return typeof v === "string" && v.trim() ? v.trim() : null;
}
