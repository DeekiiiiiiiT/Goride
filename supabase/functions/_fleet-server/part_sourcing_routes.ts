/**
 * Motor parts sourcing — master data CRUD (Super Admin) + fleet compatible-parts read.
 */
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import * as kv from "./kv_store.tsx";
import { requireAuth, requirePermission, assertPlatformStaffResponse } from "./rbac_middleware.ts";
import { dominionCan } from "../../../packages/auth-client/src/dominionPermissions.ts";
import { filterByOrg, getOrgId } from "./org_scope.ts";
import { resolveCatalogIdForKvVehicle } from "./vehicle_catalog_resolve.ts";
import { registerPartsEnterpriseRoutes } from "./parts_enterprise_routes.ts";
import { registerPartsImportRoutes } from "./parts_import_routes.ts";
import { registerPartsAutoMatchRoutes } from "./parts_auto_match_routes.ts";
import { registerFleetFindPartsRoutes } from "./fleet_find_parts_routes.ts";
import { registerCatalogRoutes } from "./catalog_routes.ts";
import { registerLogoRoutes } from "./logo_routes.ts";
import { enrichFleetParts, getCatalogParts, overlayUniversalStock, assembleMatchSections } from "./catalog_api.ts";
import { listingsForVehicle } from "./listings_for_vehicle.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUuid(s: string): boolean {
  return UUID_RE.test(s.trim());
}

// Wave 5: DRY — use shared assertPlatformStaffResponse from rbac_middleware
const assertPartSourcingPlatformAccess = assertPlatformStaffResponse;

function normCode(v: unknown): string {
  if (v === undefined || v === null) return "";
  return String(v).trim().toUpperCase();
}

async function getVehicleFromKv(c: Context, vehicleId: string): Promise<Record<string, unknown> | null> {
  const raw = await kv.get(`vehicle:${vehicleId}`);
  if (!raw || typeof raw !== "object") return null;
  const scoped = filterByOrg([raw as Record<string, unknown>], c);
  return scoped[0] ?? null;
}

function parseVehicleYear(v: Record<string, unknown>): number | null {
  const y = v.year;
  if (y === undefined || y === null || y === "") return null;
  const n = Number(String(y).trim());
  return Number.isFinite(n) ? n : null;
}

export function registerPartSourcingRoutes(
  app: { get: unknown; post: unknown; patch: unknown; delete: unknown },
  supabase: SupabaseClient,
) {
  const gate = app as {
    use: (path: string, ...handlers: unknown[]) => void;
  };
  gate.use("/make-server-37f42386/admin/*", requireAuth(), async (c, next) => {
    if (!c.req.path.includes("/admin/part-")) return next();
    // Part pictures carry their own guards (part_picture_admin_routes.ts): Remake, Hide and Show are staff actions
    // (docs/part-pictures-audit.md §3.5), so they are not part-sourcing master writes.
    if (c.req.path.includes("/admin/part-picture")) return next();
    if (c.req.method === "GET" || c.req.method === "HEAD") return next();
    const denied = assertPartSourcingPlatformAccess(c);
    if (denied) return denied;
    const user = c.get("rbacUser") as { resolvedRole?: string; role?: string } | undefined;
    if (!dominionCan(user?.resolvedRole || user?.role, "catalog.write")) {
      return c.json({ error: "Forbidden", message: "You cannot change that" }, 403);
    }
    await next();
  });

  const route = app as {
    get: (path: string, ...handlers: unknown[]) => void;
    post: (path: string, ...handlers: unknown[]) => void;
    patch: (path: string, ...handlers: unknown[]) => void;
    delete: (path: string, ...handlers: unknown[]) => void;
  };

  route.get(
    "/make-server-37f42386/vehicles/:vehicleId/compatible-parts",
    requireAuth(),
    requirePermission("vehicles.view"),
    async (c) => {
      try {
        const vehicleId = c.req.param("vehicleId")?.trim() ?? "";
        if (!vehicleId) return c.json({ error: "vehicleId required" }, 400);
        const v = await getVehicleFromKv(c, vehicleId);
        if (!v) return c.json({ error: "Vehicle not found" }, 404);

        const catalogId = await resolveCatalogIdForKvVehicle(supabase, v);
        if (!catalogId) {
          return c.json({
            items: [],
            catalogMatched: false,
            message: "Link this vehicle to the motor catalog to see compatible parts.",
          });
        }

        const categoryId = c.req.query("category_id")?.trim() || "";
        const componentId = c.req.query("component_id")?.trim() || "";

        const orgId = String((v as { organizationId?: string }).organizationId || getOrgId(c) || "");
        const vehicleYear = parseVehicleYear(v);
        let downtime = 0;
        if (orgId) {
          const settings = await kv.get(`organization_settings:${orgId}`);
          downtime = Number((settings as { downtimeCostPerDayJmd?: number } | null)?.downtimeCostPerDayJmd) || 0;
        }
        const catalog = await getCatalogParts(supabase, catalogId, {
          componentId: componentId && isUuid(componentId) ? componentId : null,
          categoryId: categoryId && isUuid(categoryId) ? categoryId : null,
          vehicleYear,
          hintChassis: normCode(v.vehicle_catalog_chassis_hint ?? v.vehicle_catalog_generation_hint ?? ""),
          hintEngine: normCode(v.vehicle_catalog_engine_code_hint ?? ""),
        });
        const items = await enrichFleetParts(supabase, catalog.mode, catalog.items, orgId || null, downtime);
        const universal = await overlayUniversalStock(supabase, catalog.universal, orgId || null);
        const sections = assembleMatchSections(items, universal);
        return c.json({
          catalogMatched: true,
          catalogId,
          items,
          sections,
          universal,
          count: items.length,
          tiered: catalog.mode === "tiered",
          ready: catalog.ready,
        });
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        return c.json({ error: msg }, 500);
      }
    },
  );

  route.get("/make-server-37f42386/admin/part-categories", requireAuth(), async (c) => {
    const denied = assertPartSourcingPlatformAccess(c);
    if (denied) return denied;
    try {
      const { data, error } = await supabase
        .from("part_category")
        .select("id, parent_id, slug, label, sort_order, created_at, updated_at")
        .order("sort_order", { ascending: true })
        .order("label", { ascending: true });
      if (error) throw error;

      const { data: counts } = await supabase.from("part_master").select("category_id");
      const countByCat: Record<string, number> = {};
      for (const r of counts || []) {
        const cid = String((r as { category_id: string }).category_id);
        countByCat[cid] = (countByCat[cid] || 0) + 1;
      }

      const items = (data || []).map((row: Record<string, unknown>) => ({
        ...row,
        part_count: countByCat[String(row.id)] || 0,
      }));
      return c.json({ items });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      return c.json({ error: msg }, 500);
    }
  });

  route.post("/make-server-37f42386/admin/part-categories", requireAuth(), async (c) => {
    const denied = assertPartSourcingPlatformAccess(c);
    if (denied) return denied;
    try {
      const body = (await c.req.json()) as Record<string, unknown>;
      const slug = String(body.slug ?? "").trim().toLowerCase().replace(/\s+/g, "-");
      const label = String(body.label ?? "").trim();
      const sort_order = body.sort_order != null ? Number(body.sort_order) : 0;
      const parent_id = body.parent_id != null && String(body.parent_id).trim() !== ""
        ? String(body.parent_id).trim()
        : null;
      if (!slug || !label) return c.json({ error: "slug and label are required" }, 400);
      if (parent_id && !isUuid(parent_id)) return c.json({ error: "Invalid parent_id" }, 400);

      const row = {
        slug,
        label,
        sort_order: Number.isFinite(sort_order) ? sort_order : 0,
        parent_id,
        updated_at: new Date().toISOString(),
      };
      const { data, error } = await supabase.from("part_category").insert(row).select("*").single();
      if (error) throw error;
      return c.json({ item: data });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      return c.json({ error: msg }, 500);
    }
  });

  route.patch("/make-server-37f42386/admin/part-categories/:id", requireAuth(), async (c) => {
    const denied = assertPartSourcingPlatformAccess(c);
    if (denied) return denied;
    try {
      const id = c.req.param("id");
      if (!isUuid(id)) return c.json({ error: "Invalid id" }, 400);
      const body = (await c.req.json()) as Record<string, unknown>;
      const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (body.label !== undefined) row.label = String(body.label).trim();
      if (body.slug !== undefined) {
        row.slug = String(body.slug).trim().toLowerCase().replace(/\s+/g, "-");
      }
      if (body.sort_order !== undefined) {
        const n = Number(body.sort_order);
        row.sort_order = Number.isFinite(n) ? n : 0;
      }
      if (body.parent_id !== undefined) {
        const p = body.parent_id;
        row.parent_id = p === null || p === "" ? null : String(p);
        if (row.parent_id && !isUuid(String(row.parent_id))) return c.json({ error: "Invalid parent_id" }, 400);
        if (row.parent_id === id) return c.json({ error: "Category cannot be its own parent" }, 400);
      }
      const keys = Object.keys(row).filter((k) => k !== "updated_at");
      if (keys.length === 0) return c.json({ error: "No fields to update" }, 400);
      const { data, error } = await supabase.from("part_category").update(row).eq("id", id).select("*").single();
      if (error) throw error;
      if (!data) return c.json({ error: "Not found" }, 404);
      return c.json({ item: data });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      return c.json({ error: msg }, 500);
    }
  });

  route.delete("/make-server-37f42386/admin/part-categories/:id", requireAuth(), async (c) => {
    const denied = assertPartSourcingPlatformAccess(c);
    if (denied) return denied;
    try {
      const id = c.req.param("id");
      if (!isUuid(id)) return c.json({ error: "Invalid id" }, 400);
      const { data: children } = await supabase.from("part_category").select("id").eq("parent_id", id).limit(1);
      if (children?.length) return c.json({ error: "Remove child categories first" }, 400);
      const { data: parts } = await supabase.from("part_master").select("id").eq("category_id", id).limit(1);
      if (parts?.length) return c.json({ error: "Reassign or delete parts in this category first" }, 400);
      const { data, error } = await supabase.from("part_category").delete().eq("id", id).select("id");
      if (error) throw error;
      if (!data?.length) return c.json({ error: "Not found" }, 404);
      return c.json({ success: true });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      return c.json({ error: msg }, 500);
    }
  });

  route.get("/make-server-37f42386/admin/part-parts", requireAuth(), async (c) => {
    const denied = assertPartSourcingPlatformAccess(c);
    if (denied) return denied;
    try {
      const categoryId = c.req.query("category_id")?.trim() || "";
      let q = supabase
        .from("part_master")
        .select("*, part_category ( id, slug, label )")
        .order("name", { ascending: true });
      if (categoryId && isUuid(categoryId)) q = q.eq("category_id", categoryId);
      const { data, error } = await q;
      if (error) throw error;
      return c.json({ items: data || [] });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      return c.json({ error: msg }, 500);
    }
  });

  route.post("/make-server-37f42386/admin/part-parts", requireAuth(), async (c) => {
    const denied = assertPartSourcingPlatformAccess(c);
    if (denied) return denied;
    try {
      const body = (await c.req.json()) as Record<string, unknown>;
      const category_id = String(body.category_id ?? "").trim();
      const name = String(body.name ?? "").trim();
      if (!isUuid(category_id) || !name) return c.json({ error: "category_id and name are required" }, 400);
      const row: Record<string, unknown> = {
        category_id,
        name,
        oem_part_number: body.oem_part_number != null && String(body.oem_part_number).trim() !== ""
          ? String(body.oem_part_number).trim()
          : null,
        description: body.description != null && String(body.description).trim() !== ""
          ? String(body.description).trim()
          : null,
        metadata: typeof body.metadata === "object" && body.metadata !== null ? body.metadata : {},
        manufacturer: body.manufacturer != null && String(body.manufacturer).trim() !== "" ? String(body.manufacturer).trim() : null,
        part_kind: body.part_kind != null && String(body.part_kind).trim() !== "" ? String(body.part_kind).trim() : "oem",
        maintenance_component_id: body.maintenance_component_id && isUuid(String(body.maintenance_component_id))
          ? String(body.maintenance_component_id)
          : null,
        interchange_group_id: body.interchange_group_id && isUuid(String(body.interchange_group_id))
          ? String(body.interchange_group_id)
          : null,
        updated_at: new Date().toISOString(),
      };
      const { data, error } = await supabase.from("part_master").insert(row).select("*").single();
      if (error) throw error;
      return c.json({ item: data });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      return c.json({ error: msg }, 500);
    }
  });

  route.patch("/make-server-37f42386/admin/part-parts/:id", requireAuth(), async (c) => {
    const denied = assertPartSourcingPlatformAccess(c);
    if (denied) return denied;
    try {
      const id = c.req.param("id");
      if (!isUuid(id)) return c.json({ error: "Invalid id" }, 400);
      const body = (await c.req.json()) as Record<string, unknown>;
      const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (body.category_id !== undefined) {
        const cid = String(body.category_id).trim();
        if (!isUuid(cid)) return c.json({ error: "Invalid category_id" }, 400);
        row.category_id = cid;
      }
      if (body.name !== undefined) row.name = String(body.name).trim();
      if (body.oem_part_number !== undefined) {
        row.oem_part_number = body.oem_part_number === null || body.oem_part_number === ""
          ? null
          : String(body.oem_part_number).trim();
      }
      if (body.description !== undefined) {
        row.description = body.description === null || body.description === ""
          ? null
          : String(body.description).trim();
      }
      if (body.metadata !== undefined) row.metadata = body.metadata;
      if (body.manufacturer !== undefined) {
        row.manufacturer = body.manufacturer === null || body.manufacturer === "" ? null : String(body.manufacturer).trim();
      }
      if (body.part_kind !== undefined) row.part_kind = String(body.part_kind).trim();
      if (body.maintenance_component_id !== undefined) {
        const cid = body.maintenance_component_id;
        row.maintenance_component_id = cid === null || cid === "" ? null : String(cid);
      }
      if (body.interchange_group_id !== undefined) {
        const gid = body.interchange_group_id;
        row.interchange_group_id = gid === null || gid === "" ? null : String(gid);
      }
      const keys = Object.keys(row).filter((k) => k !== "updated_at");
      if (keys.length === 0) return c.json({ error: "No fields to update" }, 400);
      const { data, error } = await supabase.from("part_master").update(row).eq("id", id).select("*").single();
      if (error) throw error;
      if (!data) return c.json({ error: "Not found" }, 404);
      return c.json({ item: data });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      return c.json({ error: msg }, 500);
    }
  });

  route.delete("/make-server-37f42386/admin/part-parts/:id", requireAuth(), async (c) => {
    const denied = assertPartSourcingPlatformAccess(c);
    if (denied) return denied;
    try {
      const id = c.req.param("id");
      if (!isUuid(id)) return c.json({ error: "Invalid id" }, 400);
      const { data, error } = await supabase.from("part_master").delete().eq("id", id).select("id");
      if (error) throw error;
      if (!data?.length) return c.json({ error: "Not found" }, 404);
      return c.json({ success: true });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      return c.json({ error: msg }, 500);
    }
  });

  route.get("/make-server-37f42386/admin/part-fitment", requireAuth(), async (c) => {
    const denied = assertPartSourcingPlatformAccess(c);
    if (denied) return denied;
    try {
      const catalogId = c.req.query("vehicle_catalog_id")?.trim() || "";
      const partId = c.req.query("part_id")?.trim() || "";
      // part_fitment is retired (RE-12): same JSON shape, read from part_listing.
      const items = await listingsForVehicle(supabase, {
        catalogId: catalogId && isUuid(catalogId) ? catalogId : null,
        partId: partId && isUuid(partId) ? partId : null,
        limit: 500,
      });
      return c.json({ items });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      return c.json({ error: msg }, 500);
    }
  });

  route.post("/make-server-37f42386/admin/part-fitment", requireAuth(), async (c) => {
    const denied = assertPartSourcingPlatformAccess(c);
    if (denied) return denied;
    return c.json({ error: "Fitment is read-only. Add the part on the vehicle." }, 403);
  });

  route.patch("/make-server-37f42386/admin/part-fitment/:id", requireAuth(), async (c) => {
    const denied = assertPartSourcingPlatformAccess(c);
    if (denied) return denied;
    return c.json({ error: "Fitment is read-only. Add the part on the vehicle." }, 403);
  });

  route.delete("/make-server-37f42386/admin/part-fitment/:id", requireAuth(), async (c) => {
    const denied = assertPartSourcingPlatformAccess(c);
    if (denied) return denied;
    return c.json({ error: "Fitment is read-only. Add the part on the vehicle." }, 403);
  });

  route.get(
    "/make-server-37f42386/admin/part-catalog/:vehicleCatalogId/parts-preview",
    requireAuth(),
    async (c) => {
      const denied = assertPartSourcingPlatformAccess(c);
      if (denied) return denied;
      try {
        const vehicleCatalogId = c.req.param("vehicleCatalogId")?.trim() ?? "";
        if (!isUuid(vehicleCatalogId)) return c.json({ error: "Invalid vehicleCatalogId" }, 400);
        const categoryId = c.req.query("category_id")?.trim() || "";

        const { data: catRow, error: catErr } = await supabase
          .from("vehicle_catalog")
          .select("id, chassis_code, engine_code, production_start_year, production_end_year")
          .eq("id", vehicleCatalogId)
          .maybeSingle();
        if (catErr) throw catErr;
        if (!catRow) return c.json({ error: "Catalog row not found" }, 404);

        const vehicleYear = (catRow as { production_start_year?: number }).production_start_year != null
          ? Number((catRow as { production_start_year: number }).production_start_year)
          : null;
        const catalog = await getCatalogParts(supabase, vehicleCatalogId, {
          categoryId: categoryId && isUuid(categoryId) ? categoryId : null,
          vehicleYear,
        });
        return c.json({
          catalogId: vehicleCatalogId,
          items: catalog.items,
          count: catalog.items.length,
          tiered: catalog.mode === "tiered",
          ready: catalog.ready,
        });
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        return c.json({ error: msg }, 500);
      }
    },
  );

  // Fleet → Dominion: missing-part request queue
  route.post(
    "/make-server-37f42386/parts-sourcing-requests",
    requireAuth(),
    requirePermission("vehicles.edit"),
    async (c: Context) => {
      try {
        const body = (await c.req.json()) as Record<string, unknown>;
        const vehicleId = String(body.vehicleId ?? "").trim();
        const needText = String(body.needText ?? "").trim();
        if (!needText) {
          return c.json({ error: "needText is required" }, 400);
        }
        let orgId = String(getOrgId(c) || "").trim();
        if (vehicleId) {
          const vehicle = await getVehicleFromKv(c, vehicleId);
          if (!vehicle) return c.json({ error: "Vehicle not found" }, 404);
          orgId = String(
            (vehicle as { organizationId?: string }).organizationId || orgId,
          ).trim();
        }
        if (!orgId) return c.json({ error: "Organization required" }, 400);
        const urgency = body.urgency ? String(body.urgency) : null;
        if (urgency && !["low", "normal", "urgent"].includes(urgency)) {
          return c.json({ error: "Urgency must be low, normal, or urgent" }, 400);
        }
        const qty = body.qty != null && body.qty !== "" ? Number(body.qty) : null;
        if (qty != null && (!Number.isFinite(qty) || qty <= 0)) {
          return c.json({ error: "Quantity must be at least 1" }, 400);
        }
        const rbacUser = c.get("rbacUser") as { id?: string } | undefined;
        const { data, error } = await supabase
          .from("parts_sourcing_requests")
          .insert({
            organization_id: orgId,
            vehicle_id: vehicleId || null,
            need_text: needText.slice(0, 2000),
            status: "open",
            created_by: rbacUser?.id ?? null,
            maintenance_component_id: body.maintenanceComponentId && isUuid(String(body.maintenanceComponentId))
              ? String(body.maintenanceComponentId)
              : null,
            platform_id: body.platformId && isUuid(String(body.platformId)) ? String(body.platformId) : null,
            engine_family_id: body.engineFamilyId && isUuid(String(body.engineFamilyId)) ? String(body.engineFamilyId) : null,
            urgency,
            qty,
            photo_url: body.photoUrl ? String(body.photoUrl).slice(0, 2000) : null,
          })
          .select("*")
          .single();
        if (error) throw error;
        return c.json({ item: data });
      } catch (e: unknown) {
        return c.json({ error: e instanceof Error ? e.message : String(e) }, 500);
      }
    },
  );

  registerFleetFindPartsRoutes(route, supabase);
  registerCatalogRoutes(route, supabase);
  registerLogoRoutes(route, supabase);
  registerPartsEnterpriseRoutes(route, supabase);
  registerPartsImportRoutes(route, supabase);
  registerPartsAutoMatchRoutes(route, supabase);
}
