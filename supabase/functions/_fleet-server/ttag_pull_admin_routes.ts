/**
 * Roam Fleet Admin → T-Tag pulls. Staff only, audit trail on save, paged pull log.
 */
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { requireProductAdmin } from "./product_admin_guard.ts";
import { logAdminAction } from "./audit_log.ts";
import {
  handleAdminPullLog,
  handleAdminPullSettingsRead,
  handleAdminPullSettingsSave,
  type PullDeps,
} from "./ttag_pull_handlers.ts";
import { parsePullSettingsInput } from "./ttag_pull_validation.ts";

export const TTAG_ADMIN_PREFIX = "/make-server-37f42386/fleet-admin/ttag-pull";
const EDIT_ROLES = new Set(["platform_owner", "fleet_admin", "superadmin"]);

type RouteApp = {
  get: (path: string, ...handlers: unknown[]) => void;
  put: (path: string, ...handlers: unknown[]) => void;
};

function depsFor(supabase: SupabaseClient): PullDeps {
  return {
    rpc: async (fn, args) => {
      const { data, error } = await supabase.rpc(fn, args);
      return { data, error };
    },
    buildLookups: async () => {
      throw new Error("Admin routes do not build tag lookups.");
    },
  };
}

const LABELS: Record<string, string> = {
  enabled: "On / off",
  weeklyOpenDay: "Weekly open day",
  weeklyOpenTime: "Weekly open time",
  minGapMinutes: "Gap between pulls",
  maxPerDay: "Per day",
  maxPerWeek: "Per week",
  maxPerMonth: "Per month",
  maxPagesPerPull: "Pages per pull",
  maxStartsPerHour: "Starts per hour (all fleets)",
  maxRunning: "Running at once (all fleets)",
  minExtensionVersion: "Earliest extension version",
};

/** Plain audit text, only fields that changed. */
export function describeTtagSettingsChanges(
  before: Record<string, unknown> | null,
  after: Record<string, unknown>,
): string {
  const parts: string[] = [];
  for (const [key, label] of Object.entries(LABELS)) {
    if (before && before[key] === after[key]) continue;
    const show = (v: unknown) => key === "enabled" ? (v ? "on" : "off") : String(v ?? "—");
    parts.push(`${label}: ${show(before?.[key])} → ${show(after[key])}`);
  }
  return parts.length ? parts.join("; ") : "Saved T-Tag pull settings (no changes)";
}

export function registerTtagPullAdminRoutes(app: RouteApp, supabase: SupabaseClient) {
  const deps = depsFor(supabase);

  app.get(TTAG_ADMIN_PREFIX, async (c: Context) => {
    const auth = await requireProductAdmin(c, "fleet");
    if (auth instanceof Response) return auth;
    const result = await handleAdminPullSettingsRead(deps);
    return c.json({ ...result.body, canEdit: EDIT_ROLES.has(auth.role) }, result.status as 200 | 400 | 500);
  });

  app.put(TTAG_ADMIN_PREFIX, async (c: Context) => {
    const auth = await requireProductAdmin(c, "fleet");
    if (auth instanceof Response) return auth;
    if (!EDIT_ROLES.has(auth.role)) {
      return c.json({ code: "FORBIDDEN", message: "Only Fleet Admin can change T-Tag pull settings." }, 403);
    }
    const body = await c.req.json().catch(() => null);
    const parsed = parsePullSettingsInput(body);
    if (!parsed.ok) {
      return c.json({
        code: "VALIDATION_FAILED",
        message: "Check the highlighted fields.",
        fieldErrors: parsed.fieldErrors,
      }, 422);
    }
    const beforeRes = await deps.rpc("ttag_sys_pull_settings", {});
    const before = beforeRes.data && typeof beforeRes.data === "object"
      ? beforeRes.data as Record<string, unknown>
      : null;
    const result = await handleAdminPullSettingsSave(deps, body, auth.id);
    if (result.status === 200) {
      await logAdminAction({
        actorId: auth.id,
        actorName: auth.email,
        action: "toll_platform_ttag_pull_save",
        targetId: "ttag_pull_settings",
        targetEmail: "",
        details: describeTtagSettingsChanges(before, result.body),
      });
    }
    return c.json(result.body, result.status as 200 | 400 | 403 | 422 | 500);
  });

  app.get(`${TTAG_ADMIN_PREFIX}/log`, async (c: Context) => {
    const auth = await requireProductAdmin(c, "fleet");
    if (auth instanceof Response) return auth;
    const params = new URL(c.req.url).searchParams;
    const result = await handleAdminPullLog(deps, params);
    return c.json(result.body, result.status as 200 | 400 | 422 | 500);
  });
}
