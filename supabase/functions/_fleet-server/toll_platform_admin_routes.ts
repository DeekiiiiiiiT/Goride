/**
 * Roam Fleet Admin → Toll platforms (roamfleet.co/admin).
 * How Uber / InDrive / Roam pay tolls back is one Roam-wide list; saving it updates every fleet.
 * Fleets no longer see or change it (migration 20261121222218_toll_platform_rules_roam_wide).
 */
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { requireProductAdmin } from "./product_admin_guard.ts";
import { logAdminAction } from "./audit_log.ts";

const PREFIX = "/make-server-37f42386/fleet-admin/toll-platforms";
const EDIT_ROLES = new Set(["platform_owner", "fleet_admin", "superadmin"]);

type RouteApp = {
  get: (path: string, ...handlers: unknown[]) => void;
  put: (path: string, ...handlers: unknown[]) => void;
};

export type TollPlatformRow = {
  platform: string;
  paysTollsBack?: boolean;
  paybackMode?: string;
  takesDisputes?: boolean;
  disputeWindowDays?: number | null;
};

/** Keeps only the fields staff may change, so nothing else reaches the database. */
export function cleanPlatformRows(input: unknown): TollPlatformRow[] | null {
  if (!Array.isArray(input) || input.length === 0) return null;
  const out: TollPlatformRow[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    if (typeof r.platform !== "string" || !r.platform) return null;
    const row: TollPlatformRow = { platform: r.platform };
    if (typeof r.paysTollsBack === "boolean") row.paysTollsBack = r.paysTollsBack;
    if (typeof r.paybackMode === "string") row.paybackMode = r.paybackMode;
    if (typeof r.takesDisputes === "boolean") row.takesDisputes = r.takesDisputes;
    if (r.disputeWindowDays === null || typeof r.disputeWindowDays === "number") {
      row.disputeWindowDays = r.disputeWindowDays as number | null;
    }
    out.push(row);
  }
  return out;
}

const NAME: Record<string, string> = { uber: "Uber", indrive: "InDrive", roam: "Roam", bolt: "Bolt", cash: "Cash rides" };
const onOff = (v: unknown) => (v ? "on" : "off");

/** Audit text: only what changed, e.g. "Uber: days to dispute 30 → 14". */
export function describeTollChanges(before: unknown, after: TollPlatformRow[]): string {
  const old = new Map<string, Record<string, unknown>>();
  const list = before && typeof before === "object" ? (before as { platforms?: unknown }).platforms : null;
  if (Array.isArray(list)) for (const r of list) if (r && typeof r === "object" && typeof (r as { platform?: unknown }).platform === "string") old.set((r as { platform: string }).platform, r as Record<string, unknown>);
  const parts: string[] = [];
  for (const r of after) {
    const o = old.get(r.platform);
    const name = NAME[r.platform] ?? r.platform;
    if (!o) {
      parts.push(`${name}: saved`);
      continue;
    }
    if (r.paysTollsBack !== undefined && r.paysTollsBack !== o.paysTollsBack) parts.push(`${name}: pays tolls back ${onOff(o.paysTollsBack)} → ${onOff(r.paysTollsBack)}`);
    if (r.paybackMode !== undefined && r.paybackMode !== o.paybackMode) parts.push(`${name}: how ${o.paybackMode ?? "—"} → ${r.paybackMode}`);
    if (r.takesDisputes !== undefined && r.takesDisputes !== o.takesDisputes) parts.push(`${name}: takes disputes ${onOff(o.takesDisputes)} → ${onOff(r.takesDisputes)}`);
    if (r.disputeWindowDays !== undefined && r.disputeWindowDays !== o.disputeWindowDays) parts.push(`${name}: days to dispute ${o.disputeWindowDays ?? "—"} → ${r.disputeWindowDays ?? "—"}`);
  }
  return parts.length ? parts.join("; ") : "Saved toll platforms (no changes)";
}

export function registerTollPlatformAdminRoutes(app: RouteApp, supabase: SupabaseClient) {
  app.get(PREFIX, async (c: Context) => {
    const auth = await requireProductAdmin(c, "fleet");
    if (auth instanceof Response) return auth;
    const { data, error } = await supabase.rpc("toll_sys_platform_defaults");
    if (error) {
      console.error("[toll-platforms] read failed", error.message);
      return c.json({ error: "Could not load the toll platforms." }, 500);
    }
    return c.json({ ...(data as Record<string, unknown>), canEdit: EDIT_ROLES.has(auth.role) });
  });

  app.put(PREFIX, async (c: Context) => {
    const auth = await requireProductAdmin(c, "fleet");
    if (auth instanceof Response) return auth;
    if (!EDIT_ROLES.has(auth.role)) {
      return c.json({ error: "Only the fleet owner can change the toll platforms." }, 403);
    }
    const body = await c.req.json().catch(() => null) as { platforms?: unknown } | null;
    const rows = cleanPlatformRows(body?.platforms);
    if (!rows) return c.json({ error: "Send the platforms to save." }, 400);
    const { data: before } = await supabase.rpc("toll_sys_platform_defaults");
    const { data, error } = await supabase.rpc("toll_sys_platform_defaults_save", {
      p_rows: rows,
      p_by: auth.id,
    });
    if (error) {
      const msg = error.message === "BAD_REQUEST" && error.details ? error.details : "Could not save the toll platforms.";
      if (error.message !== "BAD_REQUEST") console.error("[toll-platforms] save failed", error.message);
      return c.json({ error: msg }, error.message === "BAD_REQUEST" ? 400 : 500);
    }
    await logAdminAction({
      actorId: auth.id,
      actorName: auth.email,
      action: "toll_platform_save",
      targetId: "toll_platforms",
      targetEmail: "",
      details: describeTollChanges(before, rows),
    });
    return c.json(data);
  });
}
