/**
 * Shared maintenance schedule bootstrap (global + catalog templates).
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { computeInitialScheduleRow } from "./maintenance_schedule_engine.ts";
import { bootstrapVehicleComponentSchedules } from "./maintenance_service_ledger_core.ts";
import { filterMaintenancePackageTemplates } from "./maintenance_package_templates.ts";
import { isMaintenanceMasterGovernanceEnabled } from "./maintenance_master_flag.ts";

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function normalizeMaintenanceTaskName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

function maintenanceTemplateMergeKey(t: Record<string, unknown>): string {
  const code = t.task_code != null ? String(t.task_code).trim() : "";
  if (code.length > 0) return `code:${code}`;
  return `name:${normalizeMaintenanceTaskName(String(t.task_name ?? ""))}`;
}

type MaintenanceTemplateRow = Record<string, unknown> & {
  id: string;
  template_scope?: string;
  applicable_vehicle_classes?: unknown;
};

function mergeGlobalAndCatalogTemplates(
  globalRows: MaintenanceTemplateRow[],
  catalogRows: MaintenanceTemplateRow[],
): { merged: MaintenanceTemplateRow[]; catalogOverridesGlobal: number } {
  const acc = new Map<string, MaintenanceTemplateRow>();
  let catalogOverridesGlobal = 0;
  for (const g of globalRows) {
    acc.set(maintenanceTemplateMergeKey(g), g);
  }
  for (const c of catalogRows) {
    const k = maintenanceTemplateMergeKey(c);
    const prev = acc.get(k);
    if (prev && String(prev.template_scope ?? "global") === "global") {
      catalogOverridesGlobal++;
    }
    acc.set(k, c);
  }
  const list = [...acc.values()];
  list.sort((a, b) => {
    const so = Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0);
    if (so !== 0) return so;
    return String(a.task_name ?? "").localeCompare(String(b.task_name ?? ""));
  });
  return { merged: list, catalogOverridesGlobal };
}

export type BootstrapRunResult =
  | { ok: true; emptyTemplates: true; catalogId: string }
  | {
    ok: true;
    emptyTemplates: false;
    catalogId: string;
    created: number;
    globalApplied: number;
    catalogApplied: number;
    skippedDuplicates: number;
    warnings?: string[];
  }
  | { ok: false; error: string; catalogId: string };

export async function executeMaintenanceBootstrap(args: {
  supabase: SupabaseClient;
  organizationId: string;
  vehicleId: string;
  currentOdo: number;
  catalogId: string;
}): Promise<BootstrapRunResult> {
  const sb = args.supabase;

  // Part schedules come from the part rules (and the maker’s maintenance note). Service packages were removed
  // (28 Nov), so this no longer waits for a package template before setting up the car’s part schedules.
  if (await isMaintenanceMasterGovernanceEnabled(sb)) {
    const { error: recomputeErr } = await sb.rpc("recompute_component_schedules_for_car", {
      p_org: args.organizationId,
      p_vehicle_id: args.vehicleId,
    });
    if (recomputeErr) {
      return { ok: false, error: recomputeErr.message, catalogId: args.catalogId };
    }
    return {
      ok: true,
      emptyTemplates: false,
      catalogId: args.catalogId,
      created: 0,
      globalApplied: 0,
      catalogApplied: 0,
      skippedDuplicates: 0,
    };
  }

  const { data: catalogMeta, error: catalogMetaErr } = await sb
    .from("vehicle_catalog")
    .select("vehicle_class")
    .eq("id", args.catalogId)
    .maybeSingle();
  if (catalogMetaErr) throw catalogMetaErr;
  const vehicleClass = String((catalogMeta as { vehicle_class?: string } | null)?.vehicle_class ?? "car")
    .trim()
    .toLowerCase() || "car";

  const { data: sched, error: schedErr } = await sb.rpc("schedule_for_variant", {
    p_catalog_id: args.catalogId,
    p_vehicle_year: null,
  });
  let templates: MaintenanceTemplateRow[] = [];
  let catalogOverridesGlobal = 0;
  if (!schedErr && Array.isArray(sched)) {
    const ids = (sched as Array<{ template_id?: string }>).map((row) => row.template_id).filter(Boolean) as string[];
    if (ids.length) {
      const { data: rows, error: rowErr } = await sb
        .from("maintenance_task_templates")
        .select("*")
        .in("id", ids)
        .is("component_id", null)
        .is("archived_at", null);
      if (rowErr) throw rowErr;
      templates = filterMaintenancePackageTemplates((rows || []) as MaintenanceTemplateRow[]);
      catalogOverridesGlobal = templates.filter((t) => String(t.template_scope) !== "global").length;
    }
  } else {
    const { data: globalTemplatesRaw, error: gErr } = await sb
      .from("maintenance_task_templates")
      .select("*")
      .eq("template_scope", "global")
      .is("component_id", null)
      .is("archived_at", null);
    if (gErr) throw gErr;
    const globalTemplates = ((globalTemplatesRaw || []) as MaintenanceTemplateRow[]).filter((t) => {
      const classes = Array.isArray(t.applicable_vehicle_classes)
        ? (t.applicable_vehicle_classes as unknown[]).map((c) => String(c).trim().toLowerCase())
        : ["car"];
      return classes.includes(vehicleClass);
    });
    const { data: catalogTemplates, error: cErr } = await sb
      .from("maintenance_task_templates")
      .select("*")
      .eq("vehicle_catalog_id", args.catalogId)
      .in("template_scope", ["variant"])
      .is("component_id", null)
      .is("archived_at", null);
    if (cErr) throw cErr;
    const merged = mergeGlobalAndCatalogTemplates(globalTemplates, (catalogTemplates || []) as MaintenanceTemplateRow[]);
    templates = merged.merged;
    catalogOverridesGlobal = merged.catalogOverridesGlobal;
  }
  const globalApplied = templates.filter((t) => String(t.template_scope ?? "") === "global").length;
  const catalogApplied = templates.filter((t) => String(t.template_scope ?? "") === "variant").length;
  if (!templates.length) {
    return {
      ok: true,
      emptyTemplates: true,
      catalogId: args.catalogId,
    };
  }

  const today = todayIso();
  const bootstrapErrors: string[] = [];
  for (const t of templates) {
    const computed = computeInitialScheduleRow(t as Record<string, unknown>, args.currentOdo, today);
    if (!computed.ok) {
      bootstrapErrors.push(`${(t as { task_name?: string }).task_name ?? t.id}: ${computed.reason}`);
    }
  }

  let created = 0;
  try {
    created = await bootstrapVehicleComponentSchedules({
      sb,
      organizationId: args.organizationId,
      vehicleId: args.vehicleId,
      currentOdo: args.currentOdo,
      baselineDate: today,
      templateIds: templates.map((t) => t.id),
    });
  } catch (e) {
    console.warn(
      "[maintenance-bootstrap] component schedule bootstrap failed:",
      e instanceof Error ? e.message : String(e),
    );
  }

  if (bootstrapErrors.length && created === 0) {
    return { ok: false, error: bootstrapErrors.join("; "), catalogId: args.catalogId };
  }
  return {
    ok: true,
    emptyTemplates: false,
    catalogId: args.catalogId,
    created,
    globalApplied,
    catalogApplied,
    skippedDuplicates: catalogOverridesGlobal,
    warnings: bootstrapErrors.length ? bootstrapErrors : undefined,
  };
}
