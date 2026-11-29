import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { analyzeMaintenanceScheduleRow } from "../../../packages/finance-core/src/maintenanceOverdueDetails.ts";
import { canonicalOdometerForVehicle } from "./canonical_vehicle_odometer.ts";
import { loadDiscountEnabled, loadOrgDueSoonSettings, loadTrustedOdometerMap } from "./maintenance_logging_helpers.ts";

export type LogServicePackageCard = {
  templateId: string;
  label: string;
  intervalText: string | null;
  status: "overdue" | "due_soon" | "ok" | "mandatory";
  kmLabel: string | null;
  sortScore: number;
};

export type LogServiceSuggestedOp = {
  categoryId: string;
  categoryName: string;
  systemName: string | null;
  iconKey: string | null;
  status: "overdue" | "due_soon";
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function buildLogServiceContext(args: {
  supabase: SupabaseClient;
  c: Context;
  orgId: string;
  vehicleId: string;
}): Promise<{
  vehicleId: string;
  odometer: number;
  packages: LogServicePackageCard[];
  suggestedOperations: LogServiceSuggestedOp[];
  inspectionPointCount: number;
  discountEnabled: boolean;
}> {
  const { supabase, c, orgId, vehicleId } = args;
  const trustedOdo = await loadTrustedOdometerMap(orgId);
  const trusted = trustedOdo.get(vehicleId);
  const odo = trusted?.reading ?? await canonicalOdometerForVehicle(supabase, vehicleId, 0, c);
  const today = todayIso();
  const { dueSoonKm, dueSoonDays } = await loadOrgDueSoonSettings(orgId);

  // Service packages were removed (28 Nov): the maker’s maintenance note and the part schedules cover every
  // job, so Log a service offers no package cards.
  const packages: LogServicePackageCard[] = [];

  const { data: compRows } = await supabase
    .from("vehicle_component_schedule")
    .select(
      "category_id, next_due_km, next_due_km_max, next_due_date, schedule_status, category:maintenance_service_categories(id, name, icon_key, parent_id)",
    )
    .eq("organization_id", orgId)
    .eq("vehicle_id", vehicleId);

  const systemIds = new Set<string>();
  for (const row of compRows || []) {
    const cat = row.category as { parent_id?: string | null } | null;
    if (cat?.parent_id) systemIds.add(String(cat.parent_id));
  }
  const { data: systems } = systemIds.size
    ? await supabase
      .from("maintenance_service_categories")
      .select("id, name")
      .in("id", [...systemIds])
    : { data: [] as { id: string; name: string }[] };
  const systemNameById = new Map<string, string>();
  for (const s of systems || []) systemNameById.set(String(s.id), String(s.name));

  const suggestedOperations: LogServiceSuggestedOp[] = [];
  for (const row of compRows || []) {
    const schStRow = row.schedule_status != null ? String(row.schedule_status) : "active";
    if (schStRow === "retired") continue;
    const cat = row.category as {
      id?: string;
      name?: string;
      icon_key?: string;
      parent_id?: string | null;
    } | null;
    if (!cat?.id) continue;
    const nextMiles = row.next_due_km != null ? Number(row.next_due_km) : null;
    const nextMax = row.next_due_km_max != null ? Number(row.next_due_km_max) : null;
    const nextDate = row.next_due_date != null ? String(row.next_due_date).slice(0, 10) : null;
    const schSt = row.schedule_status != null ? String(row.schedule_status) : "active";
    const analysis = analyzeMaintenanceScheduleRow(
      odo,
      today,
      nextMiles,
      nextMax,
      nextDate,
      schSt,
      { dueSoonKm, dueSoonDays },
    );
    if (analysis.status !== "overdue" && analysis.status !== "pending") continue;
    suggestedOperations.push({
      categoryId: String(cat.id),
      categoryName: String(cat.name ?? "Service"),
      systemName: cat.parent_id ? systemNameById.get(String(cat.parent_id)) ?? null : null,
      iconKey: cat.icon_key != null ? String(cat.icon_key) : null,
      status: analysis.status === "overdue" ? "overdue" : "due_soon",
    });
  }

  suggestedOperations.sort((a, b) => {
    if (a.status !== b.status) return a.status === "overdue" ? -1 : 1;
    return a.categoryName.localeCompare(b.categoryName);
  });

  const { data: inspTpl } = await supabase
    .from("maintenance_inspection_templates")
    .select("id")
    .limit(1)
    .maybeSingle();
  let inspectionPointCount = 24;
  if (inspTpl?.id) {
    const { count } = await supabase
      .from("maintenance_inspection_items")
      .select("id", { count: "exact", head: true })
      .eq("template_id", String(inspTpl.id));
    if (count != null && count > 0) inspectionPointCount = count;
  }

  const discountEnabled = await loadDiscountEnabled(orgId);

  return {
    vehicleId,
    odometer: odo,
    packages: packages.slice(0, 12),
    suggestedOperations: suggestedOperations.slice(0, 8),
    inspectionPointCount,
    discountEnabled,
  };
}
