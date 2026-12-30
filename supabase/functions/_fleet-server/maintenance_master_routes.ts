/**
 * Maintenance master governance routes (§2 server layer).
 */
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { requireAuth, requirePermission, assertPlatformStaffResponse } from "./rbac_middleware.ts";
import {
  assertCatalogGovernResponse,
  assertCatalogWriteResponse,
  bodyRequestsGovernActivation,
  catalogActorId,
  governWriteOrProposal,
} from "./catalog_access.ts";
import { getOrgId } from "./org_scope.ts";
import { isMaintenanceMasterGovernanceEnabled } from "./maintenance_master_flag.ts";
import { ROAM_POLICY_STARTER_SET, matchCategoryId } from "./maintenance_master_starter.ts";
import { enrichMaintenanceDueItems, fetchScheduleExplain } from "./maintenance_master_fleet_enrich.ts";
import { fleetDb } from "./repos/baseRepo.ts";
import { insertMaintenanceAuditLog } from "./maintenance_logging_helpers.ts";
import { familyIdOf, familyNames } from "./maintenance_family_names.ts";
import { type CarScheduleRow, carScheduleCsvCells, describeRules, engineWords, modelCard, pairLoser, settlePair, splitCarSchedule } from "./maintenance_schedule_screens.ts";
import {
  MAINTENANCE_JOBS_ADMIN_ROUTE_GUARDS,
  registerMaintenanceJobsAdminRoutes,
} from "./maintenance_jobs_admin_routes.ts";

import {
  handleGetHardUsePolicy,
  handleGetVehicleHardUse,
  handlePatchVehicleHardUse,
  handlePutHardUsePolicy,
  hardUseHealthRows,
} from "./maintenance_hard_use_routes.ts";

function errMsg(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return String(e);
}

/** Who made a change or asked for one, by name. */
async function staffNames(supabase: SupabaseClient, ids: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (!ids.length) return names;
  const { data } = await supabase.auth.admin.listUsers({ perPage: 200 });
  for (const u of data?.users ?? []) {
    if (!ids.includes(u.id)) continue;
    const meta = u.user_metadata as Record<string, unknown> | undefined;
    names.set(u.id, String(meta?.full_name ?? meta?.name ?? u.email ?? "Staff"));
  }
  return names;
}

async function denyIfGovernanceOff(c: Context, supabase: SupabaseClient): Promise<Response | null> {
  if (!(await isMaintenanceMasterGovernanceEnabled(supabase))) {
    return c.json({ error: "Not found" }, 404);
  }
  return null;
}

function csvEscape(v: unknown): string {
  const s = v == null ? "" : String(v);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function isUuid(v: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
}

function normalizeSchedulePosition(position: string | null | undefined): string | null {
  if (position == null || position === "") return null;
  return String(position);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function filterScheduleByPosition(query: any, position: string | null | undefined) {
  const pos = normalizeSchedulePosition(position);
  if (pos === null) return query.is("position", null);
  return query.eq("position", pos);
}

/** How an approved support request is applied (same routes the owner uses). */
export function proposalReplay(
  action: string,
  entityId: string,
  payload: Record<string, unknown>,
): { method: string; path: string; body?: Record<string, unknown> } | null {
  if (action === "create_active_rule") return { method: "POST", path: "/admin/maintenance/rules", body: payload };
  if (action === "patch_rule") return { method: "PATCH", path: `/admin/maintenance/rules/${entityId}`, body: payload };
  if (action === "retire_rule") return { method: "POST", path: `/admin/maintenance/rules/${entityId}/retire` };
  return null;
}

type RouteApp = {
  get: (path: string, ...handlers: unknown[]) => void;
  post: (path: string, ...handlers: unknown[]) => void;
  patch: (path: string, ...handlers: unknown[]) => void;
  put: (path: string, ...handlers: unknown[]) => void;
  delete: (path: string, ...handlers: unknown[]) => void;
};

export function registerMaintenanceMasterRoutes(route: RouteApp, supabase: SupabaseClient): void {
  const hardUseDeps = {
    supabase,
    fleetDb,
    getOrgId,
    governanceOn: () => isMaintenanceMasterGovernanceEnabled(supabase),
    actorId: catalogActorId,
    insertAudit: (row: Parameters<typeof insertMaintenanceAuditLog>[1]) => insertMaintenanceAuditLog(supabase, row),
  };
  route.get("/admin/platform-feature-flags/maintenance_master_governance", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const enabled = await isMaintenanceMasterGovernanceEnabled(supabase);
      return c.json({ name: "maintenance_master_governance", enabled });
    } catch (e: unknown) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 500);
    }
  });

  route.get("/admin/maintenance/rules", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    const off = await denyIfGovernanceOff(c, supabase);
    if (off) return off;
    try {
      const scope = c.req.query("scope");
      let q = supabase
        .from("maintenance_task_templates")
        .select("*")
        .not("component_id", "is", null)
        .is("archived_at", null);
      if (scope) q = q.eq("template_scope", scope);
      const { data, error } = await q.order("task_name");
      if (error) throw error;
      return c.json({ items: await describeRules(supabase, (data ?? []) as Array<Record<string, unknown>>) });
    } catch (e: unknown) {
      return c.json({ error: errMsg(e) }, 500);
    }
  });

  route.post("/admin/maintenance/rules", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWriteResponse(c);
    if (denied) return denied;
    try {
      const body = (await c.req.json()) as Record<string, unknown>;
      if (bodyRequestsGovernActivation(body)) {
        return await governWriteOrProposal(
          c,
          supabase,
          {
            entityTable: "maintenance_task_templates",
            entityId: String(body.id ?? "new"),
            action: "create_active_rule",
            payload: body,
          },
          async () => {
            const governDenied = assertCatalogGovernResponse(c);
            if (governDenied) return governDenied;
            // Rebuild step 4: the owner's "Make active" on a new schedule saves it live and updates every car
            // it covers now (it used to answer "Use draft status or proposal flow" and save nothing).
            const row = mapRuleBodyToRow({ ...body, status: "active" });
            const { data, error } = await supabase.from("maintenance_task_templates").insert(row).select("*").single();
            if (error) throw error;
            if (await isMaintenanceMasterGovernanceEnabled(supabase)) {
              await supabase.rpc("recompute_component_schedules_for_rule", { p_rule_id: (data as { id: string }).id });
            }
            return c.json({ item: data });
          },
        );
      }
      const row = mapRuleBodyToRow(body);
      const { data, error } = await supabase.from("maintenance_task_templates").insert(row).select("*").single();
      if (error) throw error;
      return c.json({ item: data });
    } catch (e: unknown) {
      return ruleSaveFailure(c, e);
    }
  });

  route.patch("/admin/maintenance/rules/:id", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWriteResponse(c);
    if (denied) return denied;
    const id = c.req.param("id");
    try {
      const body = (await c.req.json()) as Record<string, unknown>;
      const { data: existing } = await supabase.from("maintenance_task_templates").select("status").eq("id", id).maybeSingle();
      const needsGovern = bodyRequestsGovernActivation(body) ||
        String((existing as { status?: string } | null)?.status ?? "") === "active";
      if (needsGovern) {
        return await governWriteOrProposal(
          c,
          supabase,
          { entityTable: "maintenance_task_templates", entityId: id, action: "patch_rule", payload: body },
          async () => saveRuleAndRecompute(c, supabase, id, body),
        );
      }
      const patch = mapRuleBodyToRow(body, true);
      const { data, error } = await supabase.from("maintenance_task_templates").update(patch).eq("id", id).select("*").single();
      if (error) throw error;
      return c.json({ item: data });
    } catch (e: unknown) {
      return ruleSaveFailure(c, e);
    }
  });

  route.post("/admin/maintenance/rules/:id/retire", requireAuth(), async (c: Context) => {
    try {
      return await governWriteOrProposal(
        c,
        supabase,
        {
          entityTable: "maintenance_task_templates",
          entityId: c.req.param("id"),
          action: "retire_rule",
          payload: {},
        },
        async () => {
          const id = c.req.param("id");
          const now = new Date().toISOString();
          const { data, error } = await supabase
            .from("maintenance_task_templates")
            .update({ status: "retired", archived_at: now, updated_at: now })
            .eq("id", id)
            .select("*")
            .maybeSingle();
          if (error) throw error;
          if (!data) return c.json({ error: "Not found" }, 404);
          if (await isMaintenanceMasterGovernanceEnabled(supabase)) {
            await supabase.rpc("recompute_component_schedules_for_rule", { p_rule_id: id });
          }
          return c.json({ item: data });
        },
      );
    } catch (e: unknown) {
      return ruleSaveFailure(c, e);
    }
  });

  // One car: every part with a schedule, normal and hard use, from the one function the apps' own picker feeds.
  route.get("/admin/maintenance/preview", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    const car = String(c.req.query("car") ?? "").trim();
    if (!isUuid(car)) return c.json({ error: "Pick a car first." }, 400);
    try {
      const [carRes, rowsRes] = await Promise.all([
        supabase
          .from("vehicle_catalog")
          .select("id, make, model, platform_id, engine_family_id, production_start_year, production_end_year, production_start_month, production_end_month, trim_series, catalog_trim, drivetrain, engine_displacement_l, engine_type, transmission, body_type, fuel_type")
          .eq("id", car)
          .maybeSingle(),
        supabase.rpc("mm_car_schedule", { p_catalog_id: car }),
      ]);
      if (carRes.error) throw carRes.error;
      if (rowsRes.error) throw rowsRes.error;
      if (!carRes.data) return c.json({ error: "That car was not found." }, 404);
      return c.json({ catalog: carRes.data, ...splitCarSchedule((rowsRes.data ?? []) as CarScheduleRow[]) });
    } catch (e: unknown) {
      return c.json({ error: errMsg(e) }, 500);
    }
  });

  // The whole section at a glance: every part once, the models with their own numbers, and what waits in Review.
  route.get("/admin/maintenance/overview", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    const off = await denyIfGovernanceOff(c, supabase);
    if (off) return off;
    try {
      const { data, error } = await supabase.rpc("mm_schedule_overview");
      if (error) throw error;
      const overview = data as { parts: unknown[]; models: Array<{ platform_id: string }>; review: Record<string, number> };
      const names = await familyNames(supabase, overview.models.map((m) => m.platform_id));
      const models = overview.models
        .map((m) => ({ ...m, ...modelCard(names.get(m.platform_id)) }))
        .sort((a, b) => a.name.localeCompare(b.name));
      return c.json({ ...overview, models });
    } catch (e: unknown) {
      return c.json({ error: errMsg(e) }, 500);
    }
  });

  route.get("/admin/maintenance/review-list", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    const off = await denyIfGovernanceOff(c, supabase);
    if (off) return off;
    try {
      const { data: conflicts, error: cErr } = await supabase
        .from("maintenance_rule_conflict")
        .select("*")
        .eq("status", "open")
        .order("created_at", { ascending: false });
      if (cErr) throw cErr;
      const { data: proposals, error: pErr } = await supabase
        .from("catalog_governance_proposal")
        .select("*")
        .eq("entity_table", "maintenance_task_templates")
        .eq("status", "pending")
        .order("created_at", { ascending: false });
      if (pErr) throw pErr;
      // Schedules saved as "needs checking" that are still in use. One already in an open pair is shown there.
      const { data: checking, error: nErr } = await supabase
        .from("maintenance_task_templates")
        .select("*")
        .eq("status", "needs_checking")
        .is("archived_at", null)
        .not("component_id", "is", null)
        .order("updated_at", { ascending: false });
      if (nErr) throw nErr;
      const askedBy = await staffNames(supabase, [...new Set((proposals ?? []).map((p) => String(p.proposed_by ?? "")).filter(Boolean))]);
      const inPair = new Set((conflicts ?? []).flatMap((k) => [String(k.rule_id_a), String(k.rule_id_b)]));
      return c.json({
        conflicts: conflicts || [],
        proposals: (proposals ?? []).map((p) => ({ ...p, proposed_by_label: askedBy.get(String(p.proposed_by ?? "")) ?? "Staff" })),
        checking: (checking ?? []).filter((r) => !inPair.has(String(r.id))),
      });
    } catch (e: unknown) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 500);
    }
  });

  // Owner approves a support request: replay it through the same route the owner would use,
  // so every existing rule (impact, review list, history) applies. Then mark it approved.
  route.post("/admin/maintenance/proposals/:id/approve", requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    try {
      const id = c.req.param("id");
      const { data: p, error } = await supabase
        .from("catalog_governance_proposal")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      if (!p || String(p.status) !== "pending") return c.json({ error: "This request is no longer waiting." }, 409);
      const replay = proposalReplay(String(p.action), String(p.entity_id), (p.payload ?? {}) as Record<string, unknown>);
      if (!replay) return c.json({ error: "This kind of request can't be approved here." }, 400);
      const base = c.req.path.slice(0, c.req.path.indexOf("/admin/maintenance"));
      const app = route as unknown as {
        request: (path: string, init?: RequestInit, env?: unknown) => Promise<Response>;
      };
      const res = await app.request(
        `${base}${replay.path}`,
        { method: replay.method, headers: c.req.raw.headers, body: replay.body ? JSON.stringify(replay.body) : undefined },
        c.env,
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        return c.json({ error: body.error || "The change could not be applied." }, res.status as 400);
      }
      const applied = (await res.json().catch(() => ({}))) as { item?: { status?: string } };
      const { error: upErr } = await supabase
        .from("catalog_governance_proposal")
        .update({ status: "approved", reviewed_by: catalogActorId(c), reviewed_at: new Date().toISOString() })
        .eq("id", id);
      if (upErr) throw upErr;
      return c.json({ success: true, status: applied.item?.status ?? null });
    } catch (e: unknown) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 500);
    }
  });

  route.post("/admin/maintenance/proposals/:id/reject", requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    try {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const note = String(body.note ?? "").trim();
      if (!note) return c.json({ error: "Say why you're rejecting it." }, 400);
      const { data, error } = await supabase
        .from("catalog_governance_proposal")
        .update({
          status: "rejected",
          review_note: note,
          reviewed_by: catalogActorId(c),
          reviewed_at: new Date().toISOString(),
        })
        .eq("id", c.req.param("id"))
        .eq("status", "pending")
        .select("id");
      if (error) throw error;
      if (!data?.length) return c.json({ error: "This request is no longer waiting." }, 409);
      return c.json({ success: true });
    } catch (e: unknown) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 500);
    }
  });

  // Rebuild step 4: the owner picks Make → Model → Years → Version; this says which model family and which
  // engine that car belongs to, in plain words, so "One model" and "One engine" can save a real id (MER-01).
  route.get("/admin/maintenance/car-scope", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    const carId = String(c.req.query("vehicle_catalog_id") ?? "");
    if (!isUuid(carId)) return c.json({ error: "Pick the car version first." }, 400);
    try {
      const { data: car, error: carError } = await supabase
        .from("vehicle_catalog")
        .select("id, platform_id, engine_family_id")
        .eq("id", carId)
        .maybeSingle();
      if (carError) throw carError;
      if (!car) return c.json({ error: "That car version was not found." }, 404);
      const row = car as { id: string; platform_id: string | null; engine_family_id: string | null };

      let model: { platform_id: string; name: string; also: string[]; cars: number; card: ReturnType<typeof modelCard> } | null = null;
      if (row.platform_id) {
        const { data: platform, error: pError } = await supabase
          .from("vehicle_platform")
          .select("id, parent_id")
          .eq("id", row.platform_id)
          .maybeSingle();
        if (pError) throw pError;
        if (platform) {
          const familyId = familyIdOf(platform as { id: string; parent_id: string | null });
          const names = (await familyNames(supabase, [familyId])).get(familyId);
          model = { platform_id: familyId, name: names?.name ?? "This model", also: names?.also ?? [], cars: names?.cars ?? 0, card: modelCard(names) };
        }
      }

      let engine: { engine_family_id: string; name: string; cars: number } | null = null;
      if (row.engine_family_id) {
        const { data: eng, error: eError } = await supabase
          .from("engine_family")
          .select("id, displacement_cc, fuel_type")
          .eq("id", row.engine_family_id)
          .maybeSingle();
        if (eError) throw eError;
        const { count, error: cError } = await supabase
          .from("vehicle_catalog_live")
          .select("id", { count: "exact", head: true })
          .eq("engine_family_id", row.engine_family_id);
        if (cError) throw cError;
        const e = (eng ?? {}) as { displacement_cc?: number | null; fuel_type?: string | null };
        engine = {
          engine_family_id: row.engine_family_id,
          name: engineWords(e.displacement_cc, e.fuel_type),
          cars: count ?? 0,
        };
      }

      return c.json({ vehicle_catalog_id: row.id, model, engine });
    } catch (e: unknown) {
      return c.json({ error: e instanceof Error ? e.message : "Could not look up that car." }, 500);
    }
  });

  route.get("/admin/maintenance/health", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    const off = await denyIfGovernanceOff(c, supabase);
    if (off) return off;
    try {
      const { count: fleetCars } = await supabase
        .schema("fleet")
        .from("vehicles")
        .select("*", { count: "exact", head: true })
        .not("vehicle_catalog_id", "is", null);
      const { count: specificRules } = await supabase
        .from("maintenance_task_templates")
        .select("*", { count: "exact", head: true })
        .not("component_id", "is", null)
        .neq("template_scope", "global")
        .eq("status", "active")
        .is("archived_at", null);
      const { count: noDue } = await supabase
        .from("vehicle_component_schedule")
        .select("*", { count: "exact", head: true })
        .is("next_due_date", null)
        .is("next_due_km", null)
        .neq("schedule_status", "retired");
      const { count: odometerNeeded } = await supabase
        .from("vehicle_component_schedule")
        .select("*", { count: "exact", head: true })
        .eq("schedule_status", "odometer_needed");
      const { count: reviewConflicts } = await supabase
        .from("maintenance_rule_conflict")
        .select("*", { count: "exact", head: true })
        .eq("status", "open");
      const { count: needsChecking } = await supabase
        .from("maintenance_task_templates")
        .select("*", { count: "exact", head: true })
        .eq("status", "needs_checking")
        .is("archived_at", null)
        .not("component_id", "is", null);
      const { count: retiredCatsOnCars } = await supabase
        .from("vehicle_component_schedule")
        .select("*", { count: "exact", head: true })
        .eq("schedule_status", "retired");
      const { data: rules } = await supabase
        .from("maintenance_task_templates")
        .select("source_type")
        .not("component_id", "is", null)
        .is("archived_at", null);
      const bySource = { maker_manual: 0, part_maker: 0, roam_policy: 0 };
      for (const r of rules || []) {
        const k = String(r.source_type ?? "roam_policy") as keyof typeof bySource;
        if (k in bySource) bySource[k]++;
      }
      // Step 15 (MER-19): real fleet cars, not catalogue versions minus a count of rules. A car "uses only
      // everyone's schedule" when none of its schedule rows is won by a more specific (model / engine) rule.
      const { data: specificIds } = await supabase
        .from("maintenance_task_templates")
        .select("id")
        .not("component_id", "is", null)
        .neq("template_scope", "global")
        .eq("status", "active")
        .is("archived_at", null);
      const specificRuleIds = (specificIds ?? []).map((r) => String((r as { id: string }).id));
      let carsWithSpecific = 0;
      if (specificRuleIds.length) {
        const { data: won } = await supabase
          .from("vehicle_component_schedule")
          .select("vehicle_id")
          .in("rule_id", specificRuleIds);
        carsWithSpecific = new Set((won ?? []).map((r) => String((r as { vehicle_id: string }).vehicle_id))).size;
      }
      const carsNoSpecific = Math.max(0, (fleetCars ?? 0) - carsWithSpecific);
      // Step 16e: how the nightly hard-use rule left the cars.
      const hardUseRows = await hardUseHealthRows(supabase);
      return c.json({
        lastCheckedAt: new Date().toISOString(),
        rows: [
          { key: "no_specific", label: "Fleet cars on everyone's schedule only (no model or engine schedule)", count: carsNoSpecific, page: "maintenance-templates" },
          {
            key: "by_source",
            label: "Schedules by source",
            count: (rules || []).length,
            detail: `Car maker ${bySource.maker_manual} · Part maker ${bySource.part_maker} · Roam policy ${bySource.roam_policy}`,
            page: "maintenance-templates",
          },
          { key: "no_due", label: "Roam Fleet parts with no due date", count: noDue ?? 0, page: "maintenance-templates" },
          { key: "odometer", label: "Waiting for a first odometer reading", count: odometerNeeded ?? 0, page: "maintenance-templates" },
          {
            key: "review",
            label: "Schedules waiting for review",
            count: (reviewConflicts ?? 0) + (needsChecking ?? 0),
            page: "maintenance-templates",
          },
          { key: "override", label: "More specific schedules overriding everyone's", count: specificRules ?? 0, page: "maintenance-templates" },
          { key: "retired_on_cars", label: "Retired part types still on cars", count: retiredCatsOnCars ?? 0, page: "maintenance-templates" },
          ...hardUseRows,
        ],
        fleetCarsUsingSchedules: fleetCars ?? 0,
        sourceCounts: bySource,
      });
    } catch (e: unknown) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 500);
    }
  });

  route.post("/admin/maintenance/conflicts/:id/retire-both", requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    const off = await denyIfGovernanceOff(c, supabase);
    if (off) return off;
    const id = c.req.param("id");
    try {
      const { data: conflict, error: cErr } = await supabase
        .from("maintenance_rule_conflict")
        .select("*")
        .eq("id", id)
        .eq("status", "open")
        .maybeSingle();
      if (cErr) throw cErr;
      if (!conflict) return c.json({ error: "Conflict not found" }, 404);
      await settlePair(supabase, id, { keep: null, putAway: [conflict.rule_id_a, conflict.rule_id_b], by: catalogActorId(c) });
      return c.json({ success: true, retired: [conflict.rule_id_a, conflict.rule_id_b] });
    } catch (e: unknown) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 500);
    }
  });

  route.get("/admin/maintenance/history/export.csv", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    const off = await denyIfGovernanceOff(c, supabase);
    if (off) return off;
    try {
      const { data, error } = await supabase
        .from("platform_revision")
        .select("created_at, entity_id, actor, old_row, new_row")
        .eq("entity_table", "maintenance_task_templates")
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      const header = "created_at,entity_id,actor,change\n";
      const lines = (data || []).map((row) =>
        [
          csvEscape(row.created_at),
          csvEscape(row.entity_id),
          csvEscape(row.actor),
          csvEscape(JSON.stringify(row.new_row ?? {})),
        ].join(",")
      );
      c.header("Content-Type", "text/csv; charset=utf-8");
      c.header("Content-Disposition", 'attachment; filename="maintenance-history.csv"');
      return c.body(header + lines.join("\n"));
    } catch (e: unknown) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 500);
    }
  });

  route.get("/admin/maintenance/preview/export.csv", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    const off = await denyIfGovernanceOff(c, supabase);
    if (off) return off;
    const car = String(c.req.query("car") ?? "").trim();
    if (!isUuid(car)) return c.json({ error: "car query must be a vehicle_catalog uuid" }, 400);
    try {
      const hard = c.req.query("hard") === "1";
      const { data, error } = await supabase.rpc("mm_car_schedule", { p_catalog_id: car });
      if (error) throw error;
      const { items } = splitCarSchedule((data ?? []) as CarScheduleRow[]);
      const header = "Part,Area,Every km,Every months,Only for,Set for,Source,Book,Page,How sure\n";
      const lines = items.map((r) => carScheduleCsvCells(r, hard).map(csvEscape).join(","));
      c.header("Content-Type", "text/csv; charset=utf-8");
      c.header("Content-Disposition", 'attachment; filename="service-schedule.csv"');
      return c.body(header + lines.join("\n"));
    } catch (e: unknown) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 500);
    }
  });

  route.post("/admin/maintenance/rules/load-roam-policy-starter", requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    const off = await denyIfGovernanceOff(c, supabase);
    if (off) return off;
    try {
      const { data: categories, error: catErr } = await supabase
        .from("maintenance_service_categories")
        .select("id, code, name")
        .eq("kind", "component");
      if (catErr) throw catErr;
      const cats = (categories || []) as Array<{ id: string; code: string; name: string }>;
      const created: string[] = [];
      const skipped: string[] = [];
      const unmatched: string[] = [];
      for (const row of ROAM_POLICY_STARTER_SET) {
        const { data: existing } = await supabase
          .from("maintenance_task_templates")
          .select("id")
          .eq("task_code", row.task_code)
          .maybeSingle();
        if (existing?.id) {
          skipped.push(row.task_code);
          continue;
        }
        const componentId = matchCategoryId(cats, row.category_hint);
        if (!componentId) {
          unmatched.push(row.task_code);
          continue;
        }
        const insertRow = {
          task_name: row.task_name,
          task_code: row.task_code,
          template_scope: "global",
          component_id: componentId,
          interval_km: row.interval_km,
          interval_months: row.interval_months,
          status: "draft",
          source_type: "roam_policy",
          confidence: "uncertain",
          applicable_vehicle_classes: ["car"],
          updated_at: new Date().toISOString(),
        };
        const { error } = await supabase.from("maintenance_task_templates").insert(insertRow);
        if (error) throw error;
        created.push(row.task_code);
      }
      return c.json({ created, skipped, unmatched });
    } catch (e: unknown) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 500);
    }
  });

  route.get("/admin/maintenance/history", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    const kind = String(c.req.query("kind") ?? "").trim();
    const entityId = String(c.req.query("id") ?? "");
    const entityQuery = String(c.req.query("entity") ?? "").trim();
    const TABLES_ALL = [
      "maintenance_service_categories",
      "maintenance_job_section_groups",
      "maintenance_job_sections",
      "maintenance_job_section_members",
      "maintenance_job_relations",
      "maintenance_task_templates",
      "maintenance_supply",
      "maintenance_job_item",
    ];
    let entityTables: string[];
    if (entityQuery) {
      entityTables = [entityQuery];
    } else if (!kind || kind === "schedules") {
      entityTables = ["maintenance_task_templates"];
    } else if (kind === "jobs") {
      entityTables = ["maintenance_service_categories"];
    } else if (kind === "sections") {
      entityTables = [
        "maintenance_job_section_groups",
        "maintenance_job_sections",
        "maintenance_job_section_members",
      ];
    } else if (kind === "links") {
      entityTables = ["maintenance_job_relations"];
    } else if (kind === "supplies") {
      // Supplies and May-need links (docs/supplies-section-full-review.md S14).
      entityTables = ["maintenance_supply", "maintenance_job_item"];
    } else if (kind === "all") {
      entityTables = TABLES_ALL;
    } else {
      return c.json({ error: "Kind must be jobs, sections, links, supplies, schedules, or all." }, 400);
    }
    try {
      let q = supabase
        .from("platform_revision")
        .select("*")
        .in("entity_table", entityTables)
        .order("created_at", { ascending: false })
        .limit(200);
      if (entityId) q = q.eq("entity_id", entityId);
      const { data, error } = await q;
      if (error) throw error;
      const rows = data || [];
      const actorIds = [...new Set(rows.map((r) => r.actor).filter(Boolean))] as string[];
      const actorLabels = await staffNames(supabase, actorIds);
      return c.json({
        items: rows.map((row) => ({ ...row, actor_label: row.actor ? actorLabels.get(String(row.actor)) ?? "Staff" : "Roam setup" })),
      });
    } catch (e: unknown) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 500);
    }
  });

  route.post("/admin/maintenance/conflicts/:id/resolve", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWriteResponse(c);
    if (denied) return denied;
    const id = c.req.param("id");
    try {
      const body = (await c.req.json()) as { pick?: string; winner_rule_id?: string };
      const pick = String(body.pick ?? body.winner_rule_id ?? "").trim();
      if (!pick || !isUuid(pick)) return c.json({ error: "pick must be rule id (Pick A / Pick B)" }, 400);
      const { data: conflict, error: cErr } = await supabase
        .from("maintenance_rule_conflict")
        .select("*")
        .eq("id", id)
        .eq("status", "open")
        .maybeSingle();
      if (cErr) throw cErr;
      if (!conflict) return c.json({ error: "Conflict not found" }, 404);
      const loser = pairLoser(conflict as { rule_id_a: string; rule_id_b: string }, pick);
      if (!loser) return c.json({ error: "That schedule is not one of these two." }, 400);
      await settlePair(supabase, id, { keep: pick, putAway: [loser], by: catalogActorId(c) });
      return c.json({ success: true, winner_rule_id: pick });
    } catch (e: unknown) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 500);
    }
  });

  route.patch(
    "/vehicles/:vehicleId/maintenance/custom-interval",
    requireAuth(),
    requirePermission("vehicles.edit"),
    async (c: Context) => {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "Organization required" }, 400);
      const vehicleId = c.req.param("vehicleId");
      const body = (await c.req.json()) as {
        category_id?: string;
        position?: string | null;
        custom_interval_km?: number | null;
        custom_interval_months?: number | null;
        reason?: string;
      };
      const reason = String(body.reason ?? "").trim();
      if (!reason) return c.json({ error: "reason is required" }, 400);
      const categoryId = String(body.category_id ?? "");
      if (!isUuid(categoryId)) return c.json({ error: "category_id required" }, 400);
      try {
        const { data: roam } = await supabase.rpc("schedule_rule_for_part", {
          p_org: orgId,
          p_vehicle_id: vehicleId,
          p_component_id: categoryId,
          p_position: body.position ?? null,
          p_include_custom: false,
        });
        const rule = Array.isArray(roam) ? roam[0] : roam;
        const roamKm = rule?.interval_km != null ? Number(rule.interval_km) : null;
        const roamMo = rule?.interval_months != null ? Number(rule.interval_months) : null;
        const customKm = body.custom_interval_km != null ? Number(body.custom_interval_km) : null;
        const customMo = body.custom_interval_months != null ? Number(body.custom_interval_months) : null;
        if (
          (roamKm != null && customKm != null && customKm > roamKm) ||
          (roamMo != null && customMo != null && customMo > roamMo)
        ) {
          return c.json({ error: "Custom schedules can only be shorter than Roam's" }, 400);
        }
        const now = new Date().toISOString();
        let scheduleQuery = supabase
          .from("vehicle_component_schedule")
          .update({
            custom_interval_km: customKm,
            custom_interval_months: customMo,
            custom_reason: reason,
            custom_set_at: now,
            schedule_status: "manual_override",
            updated_at: now,
          })
          .eq("organization_id", orgId)
          .eq("vehicle_id", vehicleId)
          .eq("category_id", categoryId);
        scheduleQuery = filterScheduleByPosition(scheduleQuery, body.position);
        const { data, error } = await scheduleQuery.select("*").maybeSingle();
        if (error) throw error;
        if (!data) return c.json({ error: "Schedule row not found" }, 404);
        if (await isMaintenanceMasterGovernanceEnabled(supabase)) {
          const { error: rpcErr } = await supabase.rpc("mm_recompute_schedule_row", {
            p_org: orgId,
            p_vehicle_id: vehicleId,
            p_category_id: categoryId,
            p_position: normalizeSchedulePosition(body.position),
            p_existing_id: data.id,
          });
          if (rpcErr) throw rpcErr;
        }
        const { data: refreshed } = await supabase
          .from("vehicle_component_schedule")
          .select("*")
          .eq("id", data.id)
          .maybeSingle();
        return c.json({ item: refreshed ?? data });
      } catch (e: unknown) {
        return c.json({ error: e instanceof Error ? e.message : String(e) }, 500);
      }
    },
  );

  route.delete(
    "/vehicles/:vehicleId/maintenance/custom-interval",
    requireAuth(),
    requirePermission("vehicles.edit"),
    async (c: Context) => {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "Organization required" }, 400);
      const vehicleId = c.req.param("vehicleId");
      const categoryId = String(c.req.query("category_id") ?? "");
      const position = c.req.query("position");
      if (!isUuid(categoryId)) return c.json({ error: "category_id required" }, 400);
      try {
        let clearQuery = supabase
          .from("vehicle_component_schedule")
          .update({
            custom_interval_km: null,
            custom_interval_months: null,
            custom_reason: null,
            custom_set_at: null,
            custom_set_by: null,
            schedule_status: "active",
            updated_at: new Date().toISOString(),
          })
          .eq("organization_id", orgId)
          .eq("vehicle_id", vehicleId)
          .eq("category_id", categoryId);
        clearQuery = filterScheduleByPosition(clearQuery, position);
        const { data, error } = await clearQuery.select("*").maybeSingle();
        if (error) throw error;
        if (!data) return c.json({ error: "Schedule row not found" }, 404);
        if (await isMaintenanceMasterGovernanceEnabled(supabase)) {
          const { error: rpcErr } = await supabase.rpc("mm_recompute_schedule_row", {
            p_org: orgId,
            p_vehicle_id: vehicleId,
            p_category_id: categoryId,
            p_position: normalizeSchedulePosition(position),
            p_existing_id: data.id,
          });
          if (rpcErr) throw rpcErr;
        }
        return c.json({ item: data });
      } catch (e: unknown) {
        return c.json({ error: e instanceof Error ? e.message : String(e) }, 500);
      }
    },
  );

  route.patch(
    "/vehicles/:vehicleId/maintenance/severe-duty",
    requireAuth(),
    requirePermission("vehicles.edit"),
    // Step 16c: the fleet's override only (keep normal / keep shorter for 90 days with a reason, or back to the
    // numbers). The nightly database rule decides everything else.
    (c: Context) => handlePatchVehicleHardUse(c, hardUseDeps),
  );

  route.get(
    "/vehicles/:vehicleId/maintenance/hard-use",
    requireAuth(),
    requirePermission("vehicles.view"),
    (c: Context) => handleGetVehicleHardUse(c, hardUseDeps),
  );

  route.get("/admin/maintenance/hard-use-policy", requireAuth(), (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    return handleGetHardUsePolicy(c, hardUseDeps);
  });

  route.put("/admin/maintenance/hard-use-policy", requireAuth(), (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    return handlePutHardUsePolicy(c, hardUseDeps);
  });

  registerMaintenanceJobsAdminRoutes(route, supabase);

  route.get(
    "/vehicles/:vehicleId/maintenance/schedule-explain",
    requireAuth(),
    async (c: Context) => {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "Organization required" }, 400);
      const vehicleId = c.req.param("vehicleId");
      const categoryId = String(c.req.query("category_id") ?? "");
      const position = c.req.query("position");
      if (!isUuid(categoryId)) return c.json({ error: "category_id required" }, 400);
      try {
        const explain = await fetchScheduleExplain(
          supabase,
          orgId,
          vehicleId,
          categoryId,
          position && position !== "" ? position : null,
        );
        return c.json(explain);
      } catch (e: unknown) {
        return c.json({ error: e instanceof Error ? e.message : String(e) }, 500);
      }
    },
  );
}

function mapRuleBodyToRow(body: Record<string, unknown>, patch = false): Record<string, unknown> {
  const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (!patch || body.task_name !== undefined) row.task_name = String(body.task_name ?? "").trim();
  if (!patch || body.task_code !== undefined) row.task_code = body.task_code != null ? String(body.task_code).trim() : null;
  if (!patch || body.template_scope !== undefined) row.template_scope = String(body.template_scope ?? "global");
  if (!patch || body.component_id !== undefined) row.component_id = body.component_id;
  if (!patch || body.interval_km !== undefined) {
    const raw = body.interval_km;
    row.interval_km = raw != null && raw !== "" ? Number(raw) : null;
  }
  if (!patch || body.interval_months !== undefined) {
    row.interval_months = body.interval_months != null && body.interval_months !== "" ? Number(body.interval_months) : null;
  }
  if (!patch || body.status !== undefined) row.status = String(body.status ?? "draft");
  if (!patch || body.source_type !== undefined) row.source_type = String(body.source_type ?? "roam_policy");
  if (!patch || body.confidence !== undefined) row.confidence = String(body.confidence ?? "uncertain");
  if (!patch || body.vehicle_catalog_id !== undefined) row.vehicle_catalog_id = body.vehicle_catalog_id;
  if (!patch || body.platform_id !== undefined) row.platform_id = body.platform_id;
  if (!patch || body.engine_family_id !== undefined) row.engine_family_id = body.engine_family_id;
  if (!patch || body.year_from !== undefined) row.year_from = body.year_from != null ? Number(body.year_from) : null;
  if (!patch || body.year_to !== undefined) row.year_to = body.year_to != null ? Number(body.year_to) : null;
  if (!patch || body.applicable_vehicle_classes !== undefined) {
    row.applicable_vehicle_classes = Array.isArray(body.applicable_vehicle_classes)
      ? body.applicable_vehicle_classes
      : ["car"];
  } else if (!patch) {
    row.applicable_vehicle_classes = ["car"];
  }
  if (!patch || body.description !== undefined) row.description = body.description;
  if (!patch || body.fleet_tip !== undefined) row.fleet_tip = body.fleet_tip;
  if (!patch || body.overdue_effect !== undefined) row.overdue_effect = body.overdue_effect;
  if (!patch || body.evidence_url !== undefined) row.evidence_url = body.evidence_url;
  if (!patch || body.severe_interval_km !== undefined) {
    row.severe_interval_km = body.severe_interval_km != null && body.severe_interval_km !== "" ? Number(body.severe_interval_km) : null;
  }
  if (!patch || body.severe_interval_months !== undefined) {
    row.severe_interval_months =
      body.severe_interval_months != null && body.severe_interval_months !== "" ? Number(body.severe_interval_months) : null;
  }
  // Rebuild step 4: a car-maker rule names its manual and page (MER-07), and "the manual gives one figure"
  // (MER-05) replaces the severe numbers instead of leaving them blank.
  if (!patch || body.manual_id !== undefined) {
    row.manual_id = typeof body.manual_id === "string" && body.manual_id ? body.manual_id : null;
  }
  if (!patch || body.evidence_page !== undefined) {
    row.evidence_page = body.evidence_page != null && body.evidence_page !== "" ? Number(body.evidence_page) : null;
  }
  if (!patch || body.severe_same_as_normal !== undefined) {
    row.severe_same_as_normal = body.severe_same_as_normal === true;
  }
  // The manual itself is the evidence, the same way the manual reader writes it.
  if (typeof row.manual_id === "string" && row.manual_id && !String(row.evidence_url ?? body.evidence_url ?? "").trim()) {
    row.evidence_url = `r2:private/maintenance-manuals/${row.manual_id}.pdf`;
  }
  if (row.severe_same_as_normal === true) {
    row.severe_interval_km = null;
    row.severe_interval_months = null;
    row.severe_interval_km_max = null;
  }
  return row;
}

/** A failed schedule save: a broken database rule is the person's to fix (400, plain words); anything else is 500. */
function ruleSaveFailure(c: Context, e: unknown): Response {
  const raw = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e);
  const plainText = plainRuleSaveError(raw);
  const code = e && typeof e === "object" && "code" in e ? String((e as { code: unknown }).code) : "";
  return c.json({ error: plainText }, plainText !== raw || code === "23514" ? 400 : 500);
}

/** Plain words for the database rules a schedule save can break. Anything else keeps its own message. */
export function plainRuleSaveError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("maintenance_task_templates_scope_check")) {
    return "Pick the model, engine or car version this schedule is for.";
  }
  if (m.includes("maker_manual_evidence_check")) {
    return "A car maker number needs its manual and the page it is on.";
  }
  if (m.includes("part_rule_evidence_check")) {
    return "Add the link to the page you used.";
  }
  if (m.includes("severe_same_as_normal_check")) {
    return "Leave the harder-driving numbers empty when the manual gives one figure.";
  }
  if (m.includes("evidence_page_check")) {
    return "The page number must be 1 or more.";
  }
  return message;
}


async function saveRuleAndRecompute(
  c: Context,
  supabase: SupabaseClient,
  id: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const governDenied = assertCatalogGovernResponse(c);
  if (governDenied) return governDenied;
  const patch = mapRuleBodyToRow(body, true);
  const { data, error } = await supabase.from("maintenance_task_templates").update(patch).eq("id", id).select("*").single();
  if (error) throw error;
  if (await isMaintenanceMasterGovernanceEnabled(supabase)) {
    await supabase.rpc("recompute_component_schedules_for_rule", { p_rule_id: id });
  }
  return c.json({ item: data });
}

export const MAINTENANCE_MASTER_ROUTE_GUARDS: Record<
  string,
  "catalog.write" | "catalog.govern" | "staff_read" | "vehicles.edit" | "vehicles.view"
> = {
  "GET /admin/platform-feature-flags/maintenance_master_governance": "staff_read",
  "GET /admin/maintenance/overview": "staff_read",
  "GET /admin/maintenance/review-list": "staff_read",
  "GET /admin/maintenance/car-scope": "staff_read",
  "GET /admin/maintenance/health": "staff_read",
  "POST /admin/maintenance/conflicts/:id/retire-both": "catalog.govern",
  "GET /admin/maintenance/history/export.csv": "staff_read",
  "GET /admin/maintenance/preview/export.csv": "staff_read",
  "POST /admin/maintenance/rules/load-roam-policy-starter": "catalog.govern",
  "GET /admin/maintenance/rules": "staff_read",
  "POST /admin/maintenance/rules": "catalog.write",
  "PATCH /admin/maintenance/rules/:id": "catalog.write",
  "POST /admin/maintenance/rules/:id/retire": "catalog.govern",
  "GET /admin/maintenance/preview": "staff_read",
  "GET /admin/maintenance/history": "staff_read",
  "POST /admin/maintenance/proposals/:id/approve": "catalog.govern",
  "POST /admin/maintenance/proposals/:id/reject": "catalog.govern",
  "POST /admin/maintenance/conflicts/:id/resolve": "catalog.write",
  "PATCH /vehicles/:vehicleId/maintenance/custom-interval": "vehicles.edit",
  "DELETE /vehicles/:vehicleId/maintenance/custom-interval": "vehicles.edit",
  "PATCH /vehicles/:vehicleId/maintenance/severe-duty": "vehicles.edit",
  "GET /vehicles/:vehicleId/maintenance/hard-use": "vehicles.view",
  "GET /admin/maintenance/hard-use-policy": "staff_read",
  "PUT /admin/maintenance/hard-use-policy": "catalog.govern",
  "GET /vehicles/:vehicleId/maintenance/schedule-explain": "vehicles.view",
  ...MAINTENANCE_JOBS_ADMIN_ROUTE_GUARDS,
};
