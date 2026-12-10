/**
 * Roam Fleet product-admin — Maintenance schedule ledger APIs (roamfleet.co/admin).
 * One company's due and overdue service work, for the company page (Fleet Admin revamp).
 * The all-company overview and by-org lists went with the old Maintenance schedule page.
 */
import type { Context } from "npm:hono@4.3.11";
import { requireProductAdmin } from "./product_admin_guard.ts";
import { analyzeComponentRowStatus } from "./maintenance_service_ledger_core.ts";

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Best-effort odometer map for vehicles belonging to an org (KV). */
async function loadOrgVehicleOdo(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  kv: any,
  orgId: string,
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  try {
    const list: unknown[] = (await kv.getByPrefix("vehicle:")) || [];
    for (const raw of list) {
      const v = raw as Record<string, unknown>;
      if (!v || typeof v !== "object") continue;
      const vid = String(v.id ?? "");
      if (!vid) continue;
      const org = String(v.organizationId ?? v.organization_id ?? "");
      if (org && org !== orgId) continue;
      if (!org) continue; // require org stamp for admin attribution
      const odo = Number((v.metrics as { odometer?: number } | undefined)?.odometer ?? v.odometer ?? 0);
      out.set(vid, Number.isFinite(odo) ? odo : 0);
    }
  } catch {
    /* ignore — date-based outstanding still works */
  }
  return out;
}

export function registerFleetAdminMaintenanceLedgerRoutes(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  app: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  kv: any,
) {
  app.get(
    "/make-server-37f42386/fleet-admin/maintenance-ledger/orgs/:orgId",
    async (c: Context) => {
      try {
        const auth = await requireProductAdmin(c, "fleet");
        if (auth instanceof Response) return auth;
        const orgId = String(c.req.param("orgId") || "").trim();
        if (!orgId) return c.json({ error: "orgId required" }, 400);
        const today = todayIso();
        const odoMap = await loadOrgVehicleOdo(kv, orgId);

        const { data: schedules, error: schErr } = await supabase
          .from("vehicle_component_schedule")
          .select(
            "id, vehicle_id, category_id, position, last_performed_km, last_performed_date, next_due_km, next_due_km_max, next_due_date, schedule_status, category:maintenance_service_categories(id, code, name)",
          )
          .eq("organization_id", orgId);
        if (schErr) throw schErr;

        const outstanding = [];
        for (const r of schedules || []) {
          if (String(r.schedule_status ?? "active") === "retired") continue;
          const vid = String(r.vehicle_id);
          const odo =
            odoMap.get(vid) ??
            (r.last_performed_km != null ? Number(r.last_performed_km) : 0);
          const st = analyzeComponentRowStatus(odo, today, {
            next_due_km: r.next_due_km != null ? Number(r.next_due_km) : null,
            next_due_km_max: r.next_due_km_max != null ? Number(r.next_due_km_max) : null,
            next_due_date: r.next_due_date != null ? String(r.next_due_date) : null,
            schedule_status: r.schedule_status != null ? String(r.schedule_status) : null,
          });
          if (st !== "pending" && st !== "overdue") continue;
          const cat = r.category as { code?: string; name?: string } | null;
          outstanding.push({
            vehicleId: vid,
            categoryId: String(r.category_id),
            categoryCode: cat?.code ?? "",
            categoryName: cat?.name ?? "",
            position: r.position != null ? String(r.position) : null,
            status: st,
            lastPerformedDate: r.last_performed_date
              ? String(r.last_performed_date).slice(0, 10)
              : null,
            lastPerformedMiles:
              r.last_performed_km != null ? Number(r.last_performed_km) : null,
            nextDueKm: r.next_due_km != null ? Number(r.next_due_km) : null,
            nextDueDate: r.next_due_date != null ? String(r.next_due_date).slice(0, 10) : null,
          });
        }

        const { data: history, error: histErr } = await supabase
          .from("maintenance_service_ledger")
          .select(
            "id, vehicle_id, performed_at_date, performed_at_miles, category_code, category_name, position, action, created_at",
          )
          .eq("organization_id", orgId)
          .is("voided_at", null)
          .order("performed_at_date", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(100);
        if (histErr) throw histErr;

        const vehicles = new Set<string>();
        for (const r of schedules || []) vehicles.add(String(r.vehicle_id));
        for (const r of history || []) vehicles.add(String(r.vehicle_id));

        return c.json({
          orgId,
          vehicleCount: vehicles.size,
          outstanding,
          history: (history || []).map((r: Record<string, unknown>) => ({
            id: r.id,
            vehicleId: r.vehicle_id,
            performedAtDate: r.performed_at_date,
            performedAtMiles: r.performed_at_miles != null ? Number(r.performed_at_miles) : null,
            categoryCode: r.category_code,
            categoryName: r.category_name,
            position: r.position,
            action: r.action,
            createdAt: r.created_at,
          })),
        });
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        return c.json({ error: msg }, 500);
      }
    },
  );
}
