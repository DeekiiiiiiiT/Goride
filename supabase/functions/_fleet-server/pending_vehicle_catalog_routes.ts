/** Catalogue lookups for the fleet, a fleet's own requests, and how many wait in Dominion (the answers are in fleet_car_answers.ts). */
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import * as kv from "./kv_store.tsx";
import {
  requireAuth,
  requirePermission,
  assertPlatformStaffResponse,
  hasPermission,
  type RbacUser,
} from "./rbac_middleware.ts";
import { filterByOrg, getOrgId } from "./org_scope.ts";
import { catalogRowForApi, isVehicleCatalogSchemaMismatchError } from "./vehicle_catalog_schema_fallback.ts";
import { filterCatalogRowsByFleetMonth, type CatalogVariantRow } from "../../../packages/types/src/vehicleCatalogResolution.ts";
import { isEnforcementEnabled, listRecentCatalogGateEvents } from "./vehicle_catalog_gate.ts";
import { resolveDriverVehicleAssignment } from "./driver_vehicle_assignment.ts";
import { resolveMyPendingCatalogScope } from "./pending_catalog_my_scope.ts";
import { OPEN_REQUEST } from "./vehicle_catalog_pending_queries.ts";
import { reportInBackground } from "../_shared/reportServerError.ts";

// Wave 5: DRY — use shared assertPlatformStaffResponse from rbac_middleware
const assertPlatformVehicle = assertPlatformStaffResponse;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const FACET_PAGE = 1000;
const FACET_MAX_OFFSET = 50_000;
/** Max calendar years expanded per catalog row when production_end_year is null (ongoing). */
const FACET_YEAR_FORWARD_SPAN = 35;

function collectFacetCalendarYears(rows: Record<string, unknown>[]): number[] {
  const set = new Set<number>();
  const nowY = new Date().getFullYear();
  const capHigh = nowY + 1;
  for (const row of rows) {
    let y0 = Number(row.production_start_year);
    let y1Raw: number | null = null;
    if (row.production_end_year !== undefined && row.production_end_year !== null && row.production_end_year !== "") {
      const e = Number(row.production_end_year);
      if (Number.isFinite(e)) y1Raw = e;
    }
    if (!Number.isFinite(y0) || y0 < 1900) {
      const legacy = Number((row as { year?: unknown }).year);
      if (Number.isFinite(legacy) && legacy >= 1900) {
        y0 = legacy;
        y1Raw = legacy;
      } else {
        continue;
      }
    }
    let hi: number;
    if (y1Raw != null && Number.isFinite(y1Raw)) {
      hi = Math.min(y1Raw, y0 + FACET_YEAR_FORWARD_SPAN);
    } else {
      hi = Math.min(capHigh, y0 + FACET_YEAR_FORWARD_SPAN);
    }
    if (hi < y0) hi = y0;
    for (let y = y0; y <= hi; y++) {
      if (y >= 1900 && y <= capHigh) set.add(y);
    }
  }
  return Array.from(set).sort((a, b) => a - b);
}

export function registerPendingVehicleCatalogRoutes(
  app: { get: unknown; post: unknown },
  supabase: SupabaseClient,
) {
  const route = app as {
    get: (path: string, ...handlers: unknown[]) => void;
    post: (path: string, ...handlers: unknown[]) => void;
  };

  /**
   * Distinct make / model / calendar-year values from `vehicle_catalog` for
   * fleet UIs (align modal). Same permission as matches; does not expose full
   * rows—only facet strings for dropdowns.
   */
  route.get(
    "/make-server-37f42386/vehicle-catalog-facets",
    requireAuth(),
    requirePermission("vehicles.view"),
    async (c) => {
      try {
        const level = (c.req.query("level") ?? "").trim().toLowerCase();
        const make = (c.req.query("make") ?? "").trim();
        const model = (c.req.query("model") ?? "").trim();
        const vehicleClassRaw = (c.req.query("vehicle_class") ?? "").trim().toLowerCase();
        const vehicleClass =
          vehicleClassRaw === "car" || vehicleClassRaw === "motorcycle" ? vehicleClassRaw : "";

        const applyClassFilter = <T extends { eq: (col: string, val: string) => T }>(q: T): T => {
          if (vehicleClass) return q.eq("vehicle_class", vehicleClass);
          return q;
        };

        if (level === "make") {
          const makes = new Set<string>();
          let from = 0;
          for (;;) {
            let q = supabase.from("vehicle_catalog_live").select("make");
            q = applyClassFilter(q);
            const { data, error } = await q.range(from, from + FACET_PAGE - 1);
            if (error) throw error;
            if (!data?.length) break;
            for (const r of data) {
              const m = String((r as { make?: unknown }).make ?? "").trim();
              if (m.length >= 1) makes.add(m);
            }
            if (data.length < FACET_PAGE) break;
            from += FACET_PAGE;
            if (from > FACET_MAX_OFFSET) break;
          }
          const list = Array.from(makes).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
          return c.json({ makes: list });
        }

        if (level === "model") {
          if (make.length < 2) return c.json({ error: "make is required (min 2 characters)" }, 400);
          const models = new Set<string>();
          let from = 0;
          for (;;) {
            let q = supabase
              .from("vehicle_catalog_live")
              .select("model")
              .ilike("make", `%${make}%`);
            q = applyClassFilter(q);
            const { data, error } = await q.range(from, from + FACET_PAGE - 1);
            if (error) throw error;
            if (!data?.length) break;
            for (const r of data) {
              const m = String((r as { model?: unknown }).model ?? "").trim();
              if (m.length >= 1) models.add(m);
            }
            if (data.length < FACET_PAGE) break;
            from += FACET_PAGE;
            if (from > FACET_MAX_OFFSET) break;
          }
          const list = Array.from(models).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
          return c.json({ models: list });
        }

        if (level === "year") {
          if (make.length < 2 || model.length < 2) {
            return c.json({ error: "make and model are required (min 2 characters each)" }, 400);
          }
          const acc: Record<string, unknown>[] = [];
          let from = 0;
          for (;;) {
            let q = supabase
              .from("vehicle_catalog_live")
              .select("*")
              .ilike("make", `%${make}%`)
              .ilike("model", `%${model}%`);
            q = applyClassFilter(q);
            const { data, error } = await q.range(from, from + FACET_PAGE - 1);
            if (error) throw error;
            if (!data?.length) break;
            acc.push(...(data as Record<string, unknown>[]));
            if (data.length < FACET_PAGE) break;
            from += FACET_PAGE;
            if (from > FACET_MAX_OFFSET) break;
          }
          const years = collectFacetCalendarYears(acc);
          return c.json({ years });
        }

        return c.json({ error: "Invalid level (use make, model, or year)" }, 400);
      } catch (e: unknown) {
        return c.json({ error: e instanceof Error ? e.message : String(e) }, 500);
      }
    },
  );

  route.get(
    "/make-server-37f42386/vehicle-catalog-matches",
    requireAuth(),
    requirePermission("vehicles.view"),
    async (c) => {
      try {
        const make = (c.req.query("make") ?? "").trim();
        const model = (c.req.query("model") ?? "").trim();
        const yearQ = c.req.query("year");
        const trimQ = (c.req.query("trim_series") ?? "").trim();
        const chassisQ = (c.req.query("chassis_code") ?? "").trim();
        const bodyQ = (c.req.query("body_type") ?? "").trim();
        const monthQ = (c.req.query("month") ?? "").trim();
        // Hybrid catalog matching: extra disambiguators sent by
        // CatalogVariantPicker so we get a precise candidate list at create time.
        const drivetrainQ = (c.req.query("drivetrain") ?? "").trim();
        const transmissionQ = (c.req.query("transmission") ?? "").trim();
        const fuelTypeQ = (c.req.query("fuel_type") ?? "").trim();
        const fuelGradeQ = (c.req.query("fuel_grade") ?? "").trim();
        const engineCodeQ = (c.req.query("engine_code") ?? "").trim();
        const engineTypeQ = (c.req.query("engine_type") ?? "").trim();
        const catalogTrimQ = (c.req.query("catalog_trim") ?? "").trim();
        const fullModelCodeQ = (c.req.query("full_model_code") ?? "").trim();
        const vehicleClassQ = (c.req.query("vehicle_class") ?? "").trim().toLowerCase();
        const vehicleClassFilter =
          vehicleClassQ === "car" || vehicleClassQ === "motorcycle" ? vehicleClassQ : "";
        const fleetMonth = monthQ === "" ? null : parseInt(monthQ, 10);
        const monthFilter =
          fleetMonth != null && Number.isFinite(fleetMonth) && fleetMonth >= 1 && fleetMonth <= 12
            ? fleetMonth
            : null;

        const buildMatchesQuery = (useLegacyYear: boolean) => {
          let q = supabase.from("vehicle_catalog_live").select("*").limit(40);
          if (yearQ != null && yearQ !== "") {
            const y = parseInt(yearQ, 10);
            if (Number.isFinite(y)) {
              if (useLegacyYear) q = q.eq("year", y);
              else q = q.lte("production_start_year", y).or(`production_end_year.is.null,production_end_year.gte.${y}`);
            }
          }
          if (make.length >= 2) q = q.ilike("make", `%${make}%`);
          if (model.length >= 2) q = q.ilike("model", `%${model}%`);
          if (trimQ.length >= 1) q = q.ilike("trim_series", `%${trimQ}%`);
          if (chassisQ.length >= 1) {
            if (useLegacyYear) q = q.ilike("generation_code", `%${chassisQ}%`);
            else q = q.ilike("chassis_code", `%${chassisQ}%`);
          }
          if (bodyQ.length >= 1) q = q.ilike("body_type", `%${bodyQ}%`);
          if (drivetrainQ.length >= 1) q = q.ilike("drivetrain", `%${drivetrainQ}%`);
          if (transmissionQ.length >= 1) q = q.ilike("transmission", `%${transmissionQ}%`);
          if (fuelTypeQ.length >= 1) q = q.ilike("fuel_type", `%${fuelTypeQ}%`);
          if (fuelGradeQ.length >= 1) q = q.ilike("fuel_grade", `%${fuelGradeQ}%`);
          if (engineCodeQ.length >= 1) q = q.ilike("engine_code", `%${engineCodeQ}%`);
          if (engineTypeQ.length >= 1) q = q.ilike("engine_type", `%${engineTypeQ}%`);
          if (catalogTrimQ.length >= 1) q = q.ilike("catalog_trim", `%${catalogTrimQ}%`);
          if (fullModelCodeQ.length >= 1) q = q.ilike("full_model_code", `%${fullModelCodeQ}%`);
          if (vehicleClassFilter) q = q.eq("vehicle_class", vehicleClassFilter);
          return q.order("make").order("model");
        };

        let { data, error } = await buildMatchesQuery(false);
        if (error && isVehicleCatalogSchemaMismatchError(error)) {
          const r2 = await buildMatchesQuery(true);
          data = r2.data;
          error = r2.error;
        }
        if (error) {
          // Some optional disambiguator columns may not exist on legacy schemas;
          // re-run without them so we still return useful candidates instead of
          // 500ing the picker. The narrowing is done client-side in that case.
          if (drivetrainQ || transmissionQ || fuelTypeQ || fuelGradeQ || engineCodeQ || engineTypeQ || catalogTrimQ || fullModelCodeQ) {
            console.warn("[vehicle-catalog-matches] disambiguator filter failed, retrying without optional cols:", error.message);
            const fallback = await supabase
              .from("vehicle_catalog_live")
              .select("*")
              .limit(40)
              .ilike("make", make.length >= 2 ? `%${make}%` : "%")
              .ilike("model", model.length >= 2 ? `%${model}%` : "%")
              .order("make")
              .order("model");
            if (fallback.error) throw fallback.error;
            data = fallback.data;
          } else {
            throw error;
          }
        }
        let rows = data || [];
        if (monthFilter != null && yearQ != null && yearQ !== "") {
          const y = parseInt(yearQ, 10);
          if (Number.isFinite(y)) {
            const mapped = rows.map((raw) => {
              const row = raw as Record<string, unknown>;
              if (row.production_start_year != null) return row as CatalogVariantRow;
              const yn = Number(row.year);
              if (!Number.isFinite(yn)) return row as CatalogVariantRow;
              return {
                ...row,
                production_start_year: yn,
                production_start_month: null,
                production_end_year: yn,
                production_end_month: null,
              } as CatalogVariantRow;
            });
            const filtered = filterCatalogRowsByFleetMonth(mapped, y, monthFilter);
            rows = filtered.length > 0 ? filtered : mapped;
          }
        }
        const items = rows.map((row) => catalogRowForApi(row as Record<string, unknown>));
        // exactCount = items.length capped at 40 (the SELECT limit). Picker uses
        // this to decide auto-match (1) vs force-pick (>=2) vs no-match (0).
        return c.json({ items, exactCount: items.length, truncated: items.length === 40 });
      } catch (e: unknown) {
        return c.json({ error: e instanceof Error ? e.message : String(e) }, 500);
      }
    },
  );

  /** Tenant-safe read: only when org has a fleet vehicle linked to this catalog id (or platform role). */
  route.get(
    "/make-server-37f42386/fleet/vehicle-catalog/:catalogId",
    requireAuth(),
    requirePermission("vehicles.view"),
    async (c) => {
      try {
        const catalogId = c.req.param("catalogId")?.trim() ?? "";
        if (!UUID_RE.test(catalogId)) return c.json({ error: "Invalid catalog id" }, 400);

        const u = c.get("rbacUser") as { resolvedRole?: string; role?: string } | undefined;
        const r = u?.resolvedRole || u?.role;
        const platformRead =
          r === "platform_owner" || r === "superadmin" || r === "platform_support" || r === "platform_analyst";

        if (!platformRead) {
          const orgId = getOrgId(c);
          if (!orgId) return c.json({ error: "Organization required" }, 403);
          const vehiclesRaw = await kv.getByPrefix("vehicle:");
          const list = Array.isArray(vehiclesRaw) ? vehiclesRaw : [];
          const scoped = filterByOrg(list as Record<string, unknown>[], c);
          const hasLink = scoped.some(
            (v) => String((v as { vehicle_catalog_id?: string }).vehicle_catalog_id ?? "") === catalogId,
          );
          if (!hasLink) return c.json({ error: "Forbidden" }, 403);
        }

        const { data, error } = await supabase.from("vehicle_catalog").select("*").eq("id", catalogId).maybeSingle();
        if (error) throw error;
        if (!data) return c.json({ error: "Not found" }, 404);
        return c.json({ item: catalogRowForApi(data as Record<string, unknown>) });
      } catch (e: unknown) {
        return c.json({ error: e instanceof Error ? e.message : String(e) }, 500);
      }
    },
  );

  // Driver app needs this on Start Trip — do not require vehicles.view on the route
  // (driver RBAC is empty). Staff with vehicles.view get org-wide; drivers get
  // their assigned vehicle only.
  route.get(
    "/make-server-37f42386/vehicle-catalog-pending/my",
    requireAuth(),
    async (c) => {
      try {
        const orgId = getOrgId(c);
        if (!orgId) {
          return c.json({ error: "Organization required" }, 403);
        }
        const rbacUser = c.get("rbacUser") as RbacUser | undefined;
        const userId = rbacUser?.userId?.trim() || "";
        if (!userId) {
          return c.json({ items: [] });
        }
        const canViewVehicles = Boolean(
          rbacUser?.resolvedRole && hasPermission(rbacUser.resolvedRole, "vehicles.view"),
        );

        let assignedVehicleId: string | null = null;
        if (!canViewVehicles) {
          const resolved = await resolveDriverVehicleAssignment(userId, {
            organizationId: orgId,
          });
          assignedVehicleId = resolved.vehicleId;
        }

        const scope = resolveMyPendingCatalogScope({
          canViewVehicles,
          assignedVehicleId,
          fleetVehicleIdHint: c.req.query("fleet_vehicle_id"),
        });
        if (scope.mode === "empty") {
          return c.json({ items: [] });
        }

        let q = supabase
          .from("vehicle_catalog_pending_requests")
          .select("id, fleet_vehicle_id, status, proposed_make, proposed_model, proposed_year, source, rejection_reason, created_at, updated_at")
          .eq("organization_id", orgId)
          .in("status", [...OPEN_REQUEST, "rejected"]);
        if (scope.vehicleId) q = q.eq("fleet_vehicle_id", scope.vehicleId);
        const { data, error } = await q.order("created_at", { ascending: false }).limit(1000);
        if (error) throw error;
        // The newest one a car has. One that was sent back counts only while the car still waits.
        const newest = new Map<string, { fleet_vehicle_id: string; status: string }>();
        for (const row of (data ?? []) as Array<{ fleet_vehicle_id: string; status: string }>) if (!newest.has(row.fleet_vehicle_id)) newest.set(row.fleet_vehicle_id, row);
        const items = await Promise.all([...newest.values()].map(async (row) => {
          if (row.status !== "rejected") return row;
          const car = await kv.get(`vehicle:${row.fleet_vehicle_id}`) as Record<string, unknown> | null;
          return car && !(car.vehicle_catalog_id && car.catalogStatus === "matched") ? row : null;
        }));
        return c.json({ items: items.filter(Boolean) });
      } catch (e: unknown) {
        reportInBackground(e, { where: "fleet car request: list" });
        return c.json({ error: "Couldn't load the waiting cars" }, 500);
      }
    },
  );

  /** How many Fleet cars wait for an answer. The cars themselves are cards in the job list. */
  route.get(
    "/make-server-37f42386/admin/vehicle-catalog-pending-requests",
    requireAuth(),
    async (c) => {
      const denied = assertPlatformVehicle(c);
      if (denied) return denied;
      const { count, error } = await supabase.from("vehicle_catalog_pending_requests").select("id", { count: "exact", head: true }).in("status", OPEN_REQUEST);
      if (error) {
        reportInBackground(error, { where: "fleet car request: count" });
        return c.json({ error: "Couldn't count the waiting cars" }, 500);
      }
      return c.json({ items: [], total: count ?? 0 });
    },
  );

  route.get(
    "/make-server-37f42386/admin/catalog-gate-status",
    requireAuth(),
    async (c) => {
      const denied = assertPlatformVehicle(c);
      if (denied) return denied;
      const enforcing = isEnforcementEnabled();
      return c.json({
        enforcing,
        env: Deno.env.get("ENFORCE_VEHICLE_CATALOG_GATE") ?? "true",
      });
    },
  );

  route.get(
    "/make-server-37f42386/admin/catalog-gate-events",
    requireAuth(),
    async (c) => {
      const denied = assertPlatformVehicle(c);
      if (denied) return denied;
      try {
        const limit = Math.min(parseInt(c.req.query("limit") ?? "50", 10) || 50, 200);
        const items = await listRecentCatalogGateEvents(limit);
        return c.json({ items, enforcing: isEnforcementEnabled() });
      } catch (e: unknown) {
        return c.json({ error: e instanceof Error ? e.message : String(e) }, 500);
      }
    },
  );
}
