/** Roam Fleet's own view of its AI share: "Photo reading this month: 212 of 1,000", and the 80% and 100% notices. */
import type { Hono } from "npm:hono@4.3.11";
import { getServiceClient } from "./service_client.ts";
import { requirePermission, type RbacUser } from "./rbac_middleware.ts";

const BASE = "/make-server-37f42386/ai-allowance";

/** The notice this owner hasn't seen this month: 100, 80 or none. */
export function noticeDue(reads: number, limit: number, seen: number[]): 80 | 100 | null {
  if (reads >= limit) return seen.includes(100) ? null : 100;
  return reads >= limit * 0.8 && !seen.includes(80) ? 80 : null;
}

export function registerAiAllowanceRoutes(app: Hono) {
  // Only their own company, always the one on the sign-in.
  app.get(BASE, requirePermission("nav.settings"), async (c) => {
    const user = c.get("rbacUser" as never) as RbacUser;
    if (!user.organizationId) return c.json({ error: "No company on this account" }, 404);
    const { data, error } = await getServiceClient().rpc("ai_allowance_mine", { p_org: user.organizationId, p_user: user.userId });
    const row = (Array.isArray(data) ? data[0] : data) as { reads: number; month_limit: number; month: string; seen: number[] } | null;
    if (error || !row) {
      console.error("[ai-allowance] mine:", error?.message);
      return c.json({ error: "Couldn't load. Try again." }, 500);
    }
    return c.json({
      reads: row.reads, limit: row.month_limit, month: row.month,
      notice: user.resolvedRole === "fleet_owner" ? noticeDue(row.reads, row.month_limit, row.seen ?? []) : null,
    });
  });

  app.post(`${BASE}/notice-seen`, requirePermission("nav.settings"), async (c) => {
    const user = c.get("rbacUser" as never) as RbacUser;
    const { level } = await c.req.json().catch(() => ({}));
    if (!user.organizationId || (level !== 80 && level !== 100)) return c.json({ error: "Not a notice" }, 400);
    const { error } = await getServiceClient().rpc("ai_allowance_notice_seen", { p_org: user.organizationId, p_user: user.userId, p_level: level });
    if (error) {
      console.error("[ai-allowance] notice seen:", error.message);
      return c.json({ error: "Couldn't save. Try again." }, 500);
    }
    return c.json({ ok: true });
  });
}
