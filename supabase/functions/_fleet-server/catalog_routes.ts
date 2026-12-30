/**
 * Catalog read API. Any signed-in app user. Reference data only.
 */
import { autoResolveFromBatch } from "./catalog_request_autoresolve.ts";
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { assertPlatformStaffResponse, hasPlatformOwnerAccess, requireAuth } from "./rbac_middleware.ts";
import type { RbacUser } from "./rbac_middleware.ts";
import { assertCatalogWriteResponse } from "./catalog_access.ts";
import { assertNoCustomerIdentity } from "./catalog_parts_shape.ts";
import {
  getCatalogParts,
  getCatalogSchedule,
  getCatalogServiceKit,
  getCatalogVariant,
  resolveCatalogVariant,
  tieredSearchKilled,
} from "./catalog_api.ts";
import { FEATURE_FLAGS, setFeatureFlag } from "./feature_flags.ts";
import { findParts } from "./parts_finder.ts";
import { labelProven } from "./proven_listings.ts";
import { readFindPartsCoverage, readPartGroups, readPartTerm, readPartsBrowse, readSymptoms } from "./parts_catalog_read.ts";
import { enrichCatalogMasterPart, enrichCatalogMasterSearch } from "./catalog_master_enrich.ts";
import {
  finishUpload,
  type FlowDeps,
  startUpload,
  storageDepsFromEnv,
  StorageFlowError,
} from "../_shared/objectStorage/index.ts";
/** No signed-in user means not an owner (hasPlatformOwnerAccess needs a user). */
const isOwnerUser = (u: RbacUser | undefined): boolean => !!u && hasPlatformOwnerAccess(u);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type RouteApp = {
  get: (path: string, ...handlers: unknown[]) => void;
  post: (path: string, ...handlers: unknown[]) => void;
  patch: (path: string, ...handlers: unknown[]) => void;
  delete: (path: string, ...handlers: unknown[]) => void;
};

function fail(c: Context, error: unknown) {
  const dbMessage = error && typeof error === "object" && typeof (error as { message?: unknown }).message === "string"
    ? String((error as { message: string }).message)
    : "";
  const message = error instanceof Error ? error.message : dbMessage || "Could not read the catalog.";
  console.error(`catalog route failed: ${message}`);
  return c.json({ error: message }, 500);
}

/** One row of public.find_parts_car_lines(): one line per maker + model, added up in the database. */
export type CarLineRow = {
  make?: string | null;
  model?: string | null;
  year_from?: number | null;
  year_to?: number | null;
  ongoing?: boolean | null;
  versions?: number | null;
  frames?: string[] | null;
  has_parts?: boolean | null;
};

/** Shapes the database lines for Find parts (same fields the app has always read). */
export function toCarLines(rows: CarLineRow[]) {
  const cars = rows
    .filter((row) => String(row.make ?? "").trim() && String(row.model ?? "").trim())
    .map((row) => ({
      make: String(row.make).trim(),
      model: String(row.model).trim(),
      yearFrom: row.year_from ?? null,
      yearTo: row.ongoing ? null : (row.year_to ?? null),
      versions: Number(row.versions ?? 0),
      frames: [...(row.frames ?? [])].filter(Boolean).sort(),
      hasParts: Boolean(row.has_parts),
    }));
  const makes = [...new Set(cars.map((car) => car.make))].sort();
  const models = [...new Set(cars.map((car) => car.model))].sort();
  const years = new Set<number>();
  for (const car of cars) {
    if (!car.yearFrom) continue;
    const to = car.yearTo ?? car.yearFrom;
    for (let year = car.yearFrom; year <= Math.max(to, car.yearFrom); year += 1) years.add(year);
  }
  return { makes, models, years: [...years].sort((a, b) => b - a), cars };
}

let storageDepsOverride: FlowDeps | null = null;
/** Tests only: swap R2 for an in-memory store. */
export function setCatalogStorageDepsForTests(deps: FlowDeps | null): void {
  storageDepsOverride = deps;
}
function logoStorageDeps(): FlowDeps {
  return storageDepsOverride ?? storageDepsFromEnv();
}
function storageFail(c: Context, error: unknown) {
  if (error instanceof StorageFlowError) return c.json({ error: error.message }, error.status);
  return fail(c, error);
}

function optionalYear(value: unknown): number | null | false {
  if (value == null || value === "") return null;
  const year = Number(value);
  if (!Number.isInteger(year) || year < 1900 || year > 2100) return false;
  return year;
}

/** Match public.source_domain: host only, lowercase, no scheme/path/port, strip leading www. */
export function normalizeTrustedSourceDomain(raw: string): { ok: true; domain: string } | { ok: false } {
  let u = String(raw ?? "").trim();
  if (!u) return { ok: false };
  if (u.includes("://")) {
    u = u.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, "");
  }
  u = u.split("/")[0] ?? "";
  u = u.split("?")[0] ?? "";
  u = u.split(":")[0] ?? "";
  u = u.trim().toLowerCase();
  if (u.startsWith("www.")) u = u.slice(4);
  if (!u || !/^[a-z0-9][a-z0-9.-]*[a-z0-9]$|^[a-z0-9]$/i.test(u)) {
    return { ok: false };
  }
  return { ok: true, domain: u };
}

function makerNorm(maker: string): string {
  return String(maker ?? "").trim().toLowerCase();
}

async function trustedSourceDisplayNames(
  supabase: SupabaseClient,
  userIds: string[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const ids = [...new Set(userIds.filter((id) => UUID_RE.test(id)))];
  if (!ids.length) return out;
  const { data, error } = await supabase.schema("auth").from("users").select("id, email, raw_user_meta_data").in(
    "id",
    ids,
  );
  if (error || !data) return out;
  for (const row of data as Array<{ id: string; email?: string | null; raw_user_meta_data?: Record<string, unknown> | null }>) {
    const meta = row.raw_user_meta_data ?? {};
    const name = typeof meta.full_name === "string" ? meta.full_name : typeof meta.name === "string"
      ? meta.name
      : null;
    out.set(row.id, (name && name.trim()) || row.email || row.id);
  }
  return out;
}

function assertCatalogWrite(c: Context): Response | null {
  return assertCatalogWriteResponse(c);
}

function staffJson(c: Context, body: unknown) {
  assertNoCustomerIdentity(body);
  return c.json(body as Record<string, unknown>);
}

/** DB trust preview rows use `vehicleId` (catalog UUID); Dominion must not see that key name. */
function dominionSanitizeListingTrustPreview(out: Record<string, unknown>): void {
  const mapRows = (rows: Array<Record<string, unknown>>) =>
    rows.map(({ vehicleId, ...rest }) => ({ catalogId: vehicleId, ...rest }));
  if (Array.isArray(out.listingTrustPreview)) {
    out.listingTrustPreview = mapRows(out.listingTrustPreview as Array<Record<string, unknown>>);
  }
  const preview = out.preview;
  if (preview && typeof preview === "object" && !Array.isArray(preview)) {
    const p = preview as Record<string, unknown>;
    if (Array.isArray(p.listingTrustPreview)) {
      p.listingTrustPreview = mapRows(p.listingTrustPreview as Array<Record<string, unknown>>);
    }
  }
}

export function registerCatalogRoutes(route: RouteApp, supabase: SupabaseClient) {
  const base = "/make-server-37f42386/catalog/v1";

  route.get(`${base}/variants/:id`, requireAuth(), async (c: Context) => {
    try {
      const id = c.req.param("id")?.trim() ?? "";
      if (!UUID_RE.test(id)) return c.json({ error: "Invalid variant" }, 400);
      const item = await getCatalogVariant(supabase, id);
      if (!item) return c.json({ error: "Variant not found" }, 404);
      assertNoCustomerIdentity(item);
      return c.json(item);
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get(`${base}/variants/:id/parts`, requireAuth(), async (c: Context) => {
    try {
      const id = c.req.param("id")?.trim() ?? "";
      if (!UUID_RE.test(id)) return c.json({ error: "Invalid variant" }, 400);
      const yearRaw = c.req.query("year");
      const year = yearRaw ? Number(yearRaw) : null;
      const result = await getCatalogParts(supabase, id, {
        componentId: c.req.query("component"),
        vehicleYear: Number.isFinite(year) ? year : null,
      });
      assertNoCustomerIdentity(result);
      return c.json(result);
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get(`${base}/variants/:id/schedule`, requireAuth(), async (c: Context) => {
    try {
      const id = c.req.param("id")?.trim() ?? "";
      if (!UUID_RE.test(id)) return c.json({ error: "Invalid variant" }, 400);
      const yearRaw = c.req.query("year");
      const year = yearRaw ? Number(yearRaw) : null;
      const result = await getCatalogSchedule(supabase, id, Number.isFinite(year) ? year : null);
      assertNoCustomerIdentity(result);
      return c.json(result);
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get(`${base}/variants/:id/service-kit`, requireAuth(), async (c: Context) => {
    try {
      const id = c.req.param("id")?.trim() ?? "";
      if (!UUID_RE.test(id)) return c.json({ error: "Invalid variant" }, 400);
      const result = await getCatalogServiceKit(supabase, id, c.req.query("task")?.trim() || null);
      assertNoCustomerIdentity(result);
      return c.json(result);
    } catch (error) {
      return fail(c, error);
    }
  });

  route.post(`${base}/resolve`, requireAuth(), async (c: Context) => {
    try {
      const body = await c.req.json() as Record<string, unknown>;
      const result = await resolveCatalogVariant(supabase, {
        make: body.make != null ? String(body.make) : undefined,
        model: body.model != null ? String(body.model) : undefined,
        year: body.year != null ? String(body.year) : undefined,
        chassis: body.chassis != null ? String(body.chassis) : undefined,
        engine: body.engine != null ? String(body.engine) : undefined,
        frameNumber: body.frameNumber != null ? String(body.frameNumber) : undefined,
      });
      assertNoCustomerIdentity(result);
      return c.json(result);
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/matrix", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const { data, error } = await supabase.rpc("catalog_coverage_matrix");
      if (error) throw error;
      return staffJson(c, { matrix: data ?? {} });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/signals", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const variantId = c.req.query("variantId")?.trim() || "";
      const [demand, fit, unmatched, partDemand, tasks] = await Promise.all([
        // RE-41: Dominion never sees fleet or vehicle counts (master-data rule); which cars and parts are asked for is enough.
        supabase.from("catalog_signal_variant_demand").select("variant_id, refreshed_at"),
        supabase.from("catalog_signal_fit").select("part_id, variant_id, fit_count, no_fit_count, modified_count"),
        supabase.from("catalog_signal_unmatched_numbers").select("part_number, component_id, variant_id, occurrences"),
        supabase.from("catalog_signal_part_demand").select("variant_id, component_id"),
        supabase.from("catalog_task").select("id, vehicle_catalog_id, component_id, kind, note, status, created_at").eq("status", "open").order("created_at", { ascending: false }).limit(100),
      ]);
      const body = {
        demand: demand.data || [],
        fit: fit.data || [],
        unmatched: unmatched.data || [],
        partDemand: partDemand.data || [],
        tasks: tasks.data || [],
        variantId: variantId || null,
      };
      return staffJson(c, body);
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/compare", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const variantId = c.req.query("variantId")?.trim() || "";
      if (!UUID_RE.test(variantId)) return c.json({ error: "Pick a variant." }, 400);
      const legacy = await getCatalogParts(supabase, variantId, { killed: true });
      const readyRow = await getCatalogParts(supabase, variantId, { killed: false });
      const forcedTiered = await (async () => {
        const { data, error } = await supabase.rpc("parts_for_vehicle", {
          p_catalog_id: variantId,
          p_component_id: null,
          p_vehicle_year: null,
        });
        if (error) throw error;
        return data || [];
      })();
      return staffJson(c, {
        variantId,
        ready: readyRow.ready,
        legacy: legacy.items,
        tiered: forcedTiered,
      });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/blast", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const kind = c.req.query("kind")?.trim() || "";
      const id = c.req.query("id")?.trim() || "";
      if (!["variant", "platform", "engine_family"].includes(kind) || !UUID_RE.test(id)) {
        return c.json({ error: "A platform, engine, or variant is required." }, 400);
      }
      const { data, error } = await supabase.rpc("catalog_blast_radius", { p_kind: kind, p_id: id });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      return staffJson(c, {
        variantCount: Number((row as { variant_count?: number } | null)?.variant_count ?? 0),
        makeCount: Number((row as { make_count?: number } | null)?.make_count ?? 0),
      });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.post("/make-server-37f42386/admin/catalog/tiered-kill", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    try {
      const body = await c.req.json() as { killed?: boolean };
      const killed = body.killed === true;
      await setFeatureFlag(FEATURE_FLAGS.PARTS_TIERED_SEARCH, killed, {
        description: killed
          ? "Emergency stop. Every variant uses the old parts list."
          : "Off. Ready variants use tiered parts. This switch is only an emergency stop.",
        updatedBy: "catalog",
        enabledForOrgs: [],
      });
      return staffJson(c, { killed, active: await tieredSearchKilled() });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.post("/make-server-37f42386/admin/catalog/refresh-demand", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    try {
      const { data, error } = await supabase.rpc("refresh_catalog_variant_demand");
      if (error) throw error;
      const ready = await supabase.rpc("refresh_variant_parts_readiness");
      if (ready.error) throw ready.error;
      return staffJson(c, { refreshed: data ?? 0 });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.post("/make-server-37f42386/admin/catalog/seed-in-use", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    return c.json({ error: "Parts are entered from a source, not seeded." }, 410);
  });

  route.get("/make-server-37f42386/admin/catalog/parts/master", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const variant = (c.req.query("variantId") ?? "").trim();
      if (variant && !UUID_RE.test(variant)) return c.json({ error: "Choose a vehicle" }, 400);
      const limit = Number(c.req.query("limit") ?? "25");
      const offset = Number(c.req.query("offset") ?? "0");
      const yearRaw = Number(c.req.query("year") ?? "");
      const year = Number.isFinite(yearRaw) && yearRaw > 0 ? yearRaw : null;
      const { data, error } = await supabase.rpc("admin_catalog_master_search", {
        p_q: c.req.query("q") ?? "",
        p_match: c.req.query("match") ?? "all",
        p_brand: c.req.query("brand") ?? "",
        p_assembly: c.req.query("assembly") ?? "",
        p_variant_id: variant || null,
        p_status: c.req.query("status") ?? "",
        p_limit: Number.isFinite(limit) ? limit : 25,
        p_offset: Number.isFinite(offset) ? offset : 0,
        p_make: c.req.query("make") ?? "",
        p_model: c.req.query("model") ?? "",
        p_year: year,
      });
      if (error) throw error;
      let payload = (data ?? { rows: [], total: 0, chips: {}, facets: {} }) as Record<string, unknown>;
      payload = await enrichCatalogMasterSearch(supabase, payload);
      const { data: areaFacets } = await supabase.rpc("admin_catalog_area_facets");
      if (areaFacets && payload.facets && typeof payload.facets === "object") {
        (payload.facets as Record<string, unknown>).areaCounts = areaFacets;
      }
      return staffJson(c, payload);
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/parts/master/export", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const variant = (c.req.query("variantId") ?? "").trim();
      if (variant && !UUID_RE.test(variant)) return c.json({ error: "Choose a vehicle" }, 400);
      const yearRaw = Number(c.req.query("year") ?? "");
      const year = Number.isFinite(yearRaw) && yearRaw > 0 ? yearRaw : null;
      const { data, error } = await supabase.rpc("admin_catalog_master_search", {
        p_q: c.req.query("q") ?? "",
        p_match: c.req.query("match") ?? "all",
        p_brand: c.req.query("brand") ?? "",
        p_assembly: c.req.query("assembly") ?? "",
        p_variant_id: variant || null,
        p_status: c.req.query("status") ?? "",
        p_limit: 50,
        p_offset: 0,
        p_make: c.req.query("make") ?? "",
        p_model: c.req.query("model") ?? "",
        p_year: year,
      });
      if (error) throw error;
      const body = (data && typeof data === "object" ? data : {}) as {
        groups?: {
          oem?: Array<Record<string, string>>;
          engine?: Array<Record<string, string>>;
          aftermarket?: Array<Record<string, string>>;
          universal?: Array<Record<string, string>>;
        };
      };
      const header = "vehicle,manufacturer,part_number,part_name,part_kind,category_slug,job,position,year_from,year_to,evidence_url";
      const cell = (value: string) => {
        const text = String(value ?? "").replaceAll('"', '""');
        return /[",\n]/.test(text) ? `"${text}"` : text;
      };
      const line = (row: Record<string, string>, kind: string) => [
        row.fittedCars || row.fits || "",
        row.brand || "",
        row.number || "",
        row.name || "",
        kind,
        row.assembly || "",
        "",
        "",
        "",
        "",
        row.source || "",
      ].map(cell).join(",");
      const groups = body.groups ?? {};
      const lines = [
        ...(groups.oem ?? []).map((row) => line(row, "factory")),
        ...(groups.engine ?? []).map((row) => line(row, "factory")),
        ...(groups.aftermarket ?? []).map((row) => line(row, "aftermarket")),
        ...(groups.universal ?? []).map((row) => line(row, "universal")),
      ];
      return staffJson(c, { csv: [header, ...lines].join("\n") });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/parts/master/:partId", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const partId = c.req.param("partId");
      if (!UUID_RE.test(partId)) return c.json({ error: "Choose a part" }, 400);
      const { data, error } = await supabase.rpc("admin_catalog_master_part", { p_part_id: partId });
      if (error) throw error;
      const body = (data && typeof data === "object" ? data : {}) as Record<string, unknown> & { error?: string };
      if (body.error) return c.json({ error: body.error }, 404);
      const enriched = await enrichCatalogMasterPart(supabase, body);
      return staffJson(c, enriched);
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/parts-overview", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const { data, error } = await supabase.rpc("admin_parts_overview");
      if (error) throw error;
      const body = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
      body.matchTypesOff = await tieredSearchKilled();
      return staffJson(c, body);
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/find-parts", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const yearRaw = Number(c.req.query("year") ?? "");
      const year = Number.isFinite(yearRaw) && yearRaw > 0 ? yearRaw : null;
      const body = await findParts(supabase, {
        make: c.req.query("make"),
        model: c.req.query("model"),
        year,
        variantId: c.req.query("variantId"),
        componentId: c.req.query("componentId"),
        position: c.req.query("pos") || c.req.query("position"),
        side: c.req.query("side"),
        orgId: null,
      });
      return staffJson(c, await labelProven(supabase, body));
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/find-parts/coverage", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const variantId = (c.req.query("variantId") ?? "").trim();
      if (!UUID_RE.test(variantId)) return c.json({ error: "Choose a vehicle" }, 400);
      return staffJson(c, await readFindPartsCoverage(supabase, variantId));
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/parts/browse", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      return staffJson(c, await readPartsBrowse(supabase));
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/parts/term", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const q = (c.req.query("q") ?? "").trim();
      return staffJson(c, await readPartTerm(supabase, q));
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/symptoms", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      return staffJson(c, await readSymptoms(supabase, { includeInactive: true }));
    } catch (error) {
      return fail(c, error);
    }
  });

  route.post("/make-server-37f42386/admin/catalog/symptoms", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    const user = c.get("rbacUser") as RbacUser | undefined;
    if (!user || !hasPlatformOwnerAccess(user)) {
      return c.json({ error: "Only the owner can change parts." }, 403);
    }
    try {
      const body = await c.req.json() as {
        id?: string;
        label?: string;
        hint?: string | null;
        sortOrder?: number;
        active?: boolean;
        reason?: string;
        components?: Array<{ componentId?: string; rank?: number }>;
      };
      const reason = String(body.reason ?? "").trim();
      if (!reason) return c.json({ error: "A reason is required." }, 400);
      const label = String(body.label ?? "").trim();
      if (!label) return c.json({ error: "A problem needs a name." }, 400);
      const id = body.id && UUID_RE.test(body.id) ? body.id : crypto.randomUUID();
      const row = {
        id,
        label,
        hint: body.hint ? String(body.hint) : null,
        sort_order: Number.isFinite(Number(body.sortOrder)) ? Number(body.sortOrder) : 100,
        active: body.active !== false,
        updated_at: new Date().toISOString(),
        updated_by: user.userId,
      };
      const { data: before } = await supabase.from("part_symptom").select("*").eq("id", id).maybeSingle();
      const { error } = await supabase.from("part_symptom").upsert(row);
      if (error) throw error;
      if (Array.isArray(body.components)) {
        const { error: clearError } = await supabase.from("part_symptom_component").delete().eq("symptom_id", id);
        if (clearError) throw clearError;
        const links = body.components
          .filter((item) => item.componentId && UUID_RE.test(String(item.componentId)))
          .map((item, index) => ({
            symptom_id: id,
            component_id: String(item.componentId),
            rank: Number.isFinite(Number(item.rank)) ? Number(item.rank) : index + 1,
          }));
        if (links.length) {
          const { error: linkError } = await supabase.from("part_symptom_component").insert(links);
          if (linkError) throw linkError;
        }
      }
      const { error: logError } = await supabase.schema("fleet").from("master_change_log").insert({
        dataset: "part_symptom",
        record_id: id,
        action: before ? "update" : "insert",
        before_json: before ?? null,
        after_json: row,
        actor: user.userId,
        reason,
      });
      if (logError) throw logError;
      return staffJson(c, { id });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.post("/make-server-37f42386/admin/catalog/parts/alias", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    const user = c.get("rbacUser") as RbacUser | undefined;
    if (!user || !hasPlatformOwnerAccess(user)) {
      return c.json({ error: "Only the owner can change parts." }, 403);
    }
    try {
      const body = await c.req.json() as { term?: string; componentId?: string; reason?: string };
      const term = String(body.term ?? "").trim().toLowerCase();
      const reason = String(body.reason ?? "").trim();
      if (!term || !reason) return c.json({ error: "A word and a reason are required." }, 400);
      if (!body.componentId || !UUID_RE.test(body.componentId)) return c.json({ error: "Choose a part." }, 400);
      const { data: component, error: componentError } = await supabase
        .from("maintenance_service_categories")
        .select("name, plain_name")
        .eq("id", body.componentId)
        .maybeSingle();
      if (componentError) throw componentError;
      const canonical = String((component as { plain_name?: string; name?: string } | null)?.plain_name
        || (component as { name?: string } | null)?.name
        || term);
      const { error } = await supabase.from("part_term_synonym").upsert({
        term,
        maintenance_component_id: body.componentId,
        canonical,
      });
      if (error) throw error;
      const { error: logError } = await supabase.schema("fleet").from("master_change_log").insert({
        dataset: "part_term_synonym",
        record_id: term,
        action: "upsert",
        before_json: null,
        after_json: { term, componentId: body.componentId },
        actor: user.userId,
        reason,
      });
      if (logError) throw logError;
      return staffJson(c, { ok: true });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/symptoms/summary", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const { data, error } = await supabase.from("part_symptom").select("id, active");
      if (error) throw error;
      const rows = data || [];
      return staffJson(c, {
        problems: rows.length,
        live: rows.filter((row) => (row as { active?: boolean }).active !== false).length,
      });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/body-families", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const { data, error } = await supabase.rpc("admin_body_families");
      if (error) throw error;
      return staffJson(c, data ?? {});
    } catch (error) {
      return fail(c, error);
    }
  });

  route.post("/make-server-37f42386/admin/catalog/body-families", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    try {
      const body = await c.req.json();
      const { data, error } = await supabase.rpc("admin_save_body_family", { p_input: body });
      if (error) return c.json({ error: error.message }, 400);
      return staffJson(c, data ?? {});
    } catch (error) {
      return fail(c, error);
    }
  });

  route.post("/make-server-37f42386/admin/catalog/parts/reach-preview", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    try {
      const body = await c.req.json() as {
        variantId?: string;
        tickedVariantIds?: string[];
        componentOpCode?: string;
        groupId?: string;
        yearFrom?: number | string | null;
        yearTo?: number | string | null;
      };
      if (!UUID_RE.test(String(body.variantId ?? ""))) return c.json({ error: "Choose a vehicle" }, 400);
      const groupRaw = String(body.groupId ?? "").trim();
      if (groupRaw && !UUID_RE.test(groupRaw)) return c.json({ error: "Choose the part" }, 400);
      const yearFrom = optionalYear(body.yearFrom);
      const yearTo = optionalYear(body.yearTo);
      if (yearFrom === false || yearTo === false) return c.json({ error: "Enter a real year" }, 400);
      const ticked = Array.isArray(body.tickedVariantIds) ? body.tickedVariantIds.filter((id) => UUID_RE.test(id)) : [];
      const { data, error } = await supabase.rpc("listing_reach_preview", {
        p_variant: body.variantId,
        p_ticked: ticked,
        p_op: String(body.componentOpCode ?? "").trim(),
        p_group: groupRaw || null,
        p_year_from: yearFrom,
        p_year_to: yearTo,
      });
      if (error) return c.json({ error: error.message }, 400);
      return staffJson(c, data ?? { sister: [], engine: [] });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/parts/group/:groupId", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const groupId = c.req.param("groupId");
      let variantId = (c.req.query("variantId") ?? "").trim();
      if (!UUID_RE.test(groupId)) return c.json({ error: "Choose the part" }, 400);
      // F-09: Edit from All parts has no car picked; use a car this part is already listed on.
      if (!UUID_RE.test(variantId)) {
        const { data: first, error: firstError } = await supabase
          .from("part_listing")
          .select("vehicle_catalog_id")
          .eq("interchange_group_id", groupId)
          .order("created_at", { ascending: true })
          .limit(1)
          .maybeSingle();
        if (firstError) return c.json({ error: firstError.message }, 400);
        variantId = String((first as { vehicle_catalog_id?: string } | null)?.vehicle_catalog_id ?? "");
        if (!UUID_RE.test(variantId)) return c.json({ error: "This part is not on any car yet. Add it from Add parts." }, 400);
      }
      const { data, error } = await supabase.rpc("guided_part_group", { p_group: groupId, p_variant: variantId });
      if (error) return c.json({ error: error.message }, 400);
      return staffJson(c, { ...((data ?? {}) as Record<string, unknown>), variantId });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.post("/make-server-37f42386/admin/catalog/parts/exclude", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    try {
      const body = await c.req.json();
      const { data, error } = await supabase.rpc("admin_exclude_listing", { p_input: body });
      if (error) return c.json({ error: error.message }, 400);
      return staffJson(c, data ?? {});
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/tasks", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const { data, error } = await supabase.from("catalog_task").select("id, vehicle_catalog_id, component_id, kind, note, status, created_at").order("created_at", { ascending: false }).limit(200);
      if (error) throw error;
      return staffJson(c, { items: data || [] });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.patch("/make-server-37f42386/admin/catalog/tasks/:id", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    try {
      const id = c.req.param("id");
      const body = await c.req.json() as { status?: string };
      const status = body.status === "done" || body.status === "dismissed" ? body.status : "";
      if (!status) return c.json({ error: "Pick done or dismissed." }, 400);
      const { error } = await supabase.from("catalog_task").update({ status }).eq("id", id);
      if (error) throw error;
      return staffJson(c, { ok: true });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.post("/make-server-37f42386/admin/catalog/reference-offer", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    try {
      const body = await c.req.json() as {
        partId?: string;
        supplierId?: string;
        unitPrice?: number;
        currency?: string;
        supplierSku?: string;
      };
      const partId = String(body.partId ?? "");
      const supplierId = String(body.supplierId ?? "");
      const supplierSku = String(body.supplierSku ?? "").trim();
      const unitPrice = Number(body.unitPrice);
      if (!UUID_RE.test(partId) || !UUID_RE.test(supplierId) || !supplierSku || !Number.isFinite(unitPrice) || unitPrice < 0) {
        return c.json({ error: "A confirmed part, supplier, price, and supplier code are required." }, 400);
      }
      const { data: part, error: partErr } = await supabase
        .from("part_master")
        .select("id, catalog_decision")
        .eq("id", partId)
        .maybeSingle();
      if (partErr) throw partErr;
      if (!part || (part as { catalog_decision?: string }).catalog_decision !== "confirmed") {
        return c.json({ error: "Only a confirmed catalog part can have a reference price." }, 400);
      }
      const { data, error } = await supabase.from("supplier_part_offer").insert({
        supplier_id: supplierId,
        part_id: partId,
        supplier_sku: supplierSku.slice(0, 80),
        unit_price: unitPrice,
        currency: body.currency ? String(body.currency).slice(0, 8) : "JMD",
        source: "manual",
        organization_id: null,
        is_active: true,
        price_observed_at: new Date().toISOString(),
      }).select("id, part_id, supplier_id, supplier_sku, unit_price, currency").single();
      if (error) throw error;
      return staffJson(c, { offer: data });
    } catch (error) {
      return fail(c, error);
    }
  });

  const guided = async (c: Context, name: string) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    try {
      const body = await c.req.json() as Record<string, unknown>;
      const actor = c.get("rbacUser") as { userId?: string; id?: string } | undefined;
      const actorId = String(actor?.userId ?? actor?.id ?? "");
      if (UUID_RE.test(actorId)) {
        body.verifiedBy = body.verifiedBy ?? actorId;
        body.createdBy = body.createdBy ?? actorId;
      }
      const { data, error } = await supabase.rpc(name, { p_input: body });
      if (error) return c.json({ error: error.message }, 400);
      return staffJson(c, data ?? {});
    } catch (error) {
      return fail(c, error);
    }
  };

  route.post("/make-server-37f42386/admin/catalog/parts/preview", requireAuth(), (c: Context) => guided(c, "preview_guided_fit"));
  route.post("/make-server-37f42386/admin/catalog/parts/guided", requireAuth(), (c: Context) => guided(c, "save_guided_part"));
  route.patch("/make-server-37f42386/admin/catalog/parts/:groupId/fit", requireAuth(), async (c: Context) => {
    const body = await c.req.json() as Record<string, unknown>;
    body.groupId = c.req.param("groupId");
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    try {
      const actor = c.get("rbacUser") as { userId?: string; id?: string } | undefined;
      const actorId = String(actor?.userId ?? actor?.id ?? "");
      if (UUID_RE.test(actorId)) {
        body.verifiedBy = body.verifiedBy ?? actorId;
        body.createdBy = body.createdBy ?? actorId;
      }
      const { data, error } = await supabase.rpc("replace_guided_fit", { p_input: body });
      if (error) return c.json({ error: error.message }, 400);
      return staffJson(c, data ?? {});
    } catch (error) {
      return fail(c, error);
    }
  });
  route.post("/make-server-37f42386/admin/catalog/parts/remove", requireAuth(), (c: Context) => guided(c, "remove_guided_variant"));
  route.post("/make-server-37f42386/admin/catalog/applicability", requireAuth(), (c: Context) => guided(c, "save_component_applicability"));
  route.post("/make-server-37f42386/admin/catalog/specs", requireAuth(), (c: Context) => guided(c, "save_catalog_spec"));
  route.post("/make-server-37f42386/admin/catalog/universal-parts", requireAuth(), (c: Context) => guided(c, "save_universal_part"));
  route.get("/make-server-37f42386/admin/catalog/variants/:id/checklist", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    try {
      const id = c.req.param("id")?.trim() ?? "";
      if (!UUID_RE.test(id)) return c.json({ error: "Invalid variant" }, 400);
      const { data, error } = await supabase.rpc("variant_parts_checklist", { p_catalog_id: id });
      if (error) return c.json({ error: error.message }, 400);
      return staffJson(c, data ?? { jobs: [], specs: [], supplies: [] });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/spec-keys", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const { data, error } = await supabase.from("spec_key").select("key, label, value_type, unit, allowed_values").order("label");
      if (error) throw error;
      return staffJson(c, { items: data || [] });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/universal-parts", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const { data, error } = await supabase
        .from("universal_part")
        .select("id, spec_key, spec_value, manufacturer, part_number, name, extra, evidence_url")
        .order("manufacturer");
      if (error) throw error;
      return staffJson(c, { items: data || [] });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/vehicle-options", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const make = (c.req.query("make") ?? "").trim();
      const model = (c.req.query("model") ?? "").trim();
      const withCars = c.req.query("cars") === "1";
      if (withCars) {
        // The database adds up one line per maker + model (find_parts_car_lines), so this stays one small
        // request however many cars or parts there are (was ~11 requests and a 500 on live, 20 Dec 2026).
        const { data, error } = await supabase.rpc("find_parts_car_lines");
        if (error) throw error;
        const same = (a: unknown, b: string) => !b || String(a ?? "").trim().toLowerCase() === b.toLowerCase();
        // One json array (not rows), so the API's 1,000-row answer limit never cuts the list.
        const lines = (Array.isArray(data) ? data as CarLineRow[] : []).filter((row) => same(row.make, make) && same(row.model, model));
        return staffJson(c, toCarLines(lines));
      }
      // Every car, not the first 500 (plan F-05): read in pages of 1,000.
      type OptionRow = { id?: string; make?: string; model?: string; production_start_year?: number; production_end_year?: number; chassis_code?: string | null };
      const rows: OptionRow[] = [];
      for (let from = 0; from < 20000; from += 1000) {
        let query = supabase.from("vehicle_catalog_live").select("id, make, model, production_start_year, production_end_year, chassis_code");
        if (make) query = query.ilike("make", make);
        if (model) query = query.ilike("model", model);
        const { data, error } = await query.order("id").range(from, from + 999);
        if (error) throw error;
        const page = (data || []) as OptionRow[];
        rows.push(...page);
        if (page.length < 1000) break;
        if (from + 1000 >= 20000) console.warn("vehicle-options: stopped at 20,000 cars; some makers may be missing");
      }
      const makes = [...new Set(rows.map((row) => String(row.make ?? "")).filter(Boolean))].sort();
      const models = [...new Set(rows.map((row) => String(row.model ?? "")).filter(Boolean))].sort();
      const years = new Set<number>();
      for (const row of rows) {
        const from = Number(row.production_start_year ?? 0);
        const to = Number(row.production_end_year ?? from);
        if (!from) continue;
        for (let year = from; year <= (to || from); year += 1) years.add(year);
      }
      return staffJson(c, { makes, models, years: [...years].sort((a, b) => b - a) });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/part-jobs", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const { data, error } = await supabase.rpc("guided_part_jobs");
      if (error) throw error;
      return staffJson(c, { items: data || [] });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/part-categories", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const { data, error } = await supabase.from("part_category").select("id, label, slug").order("sort_order");
      if (error) throw error;
      return staffJson(c, { items: data || [] });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/same-model", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const variantId = (c.req.query("variantId") ?? "").trim();
      const { data: mine, error } = await supabase.from("vehicle_catalog").select("make, model, production_start_year, production_end_year").eq("id", variantId).maybeSingle();
      if (error) throw error;
      if (!mine) return staffJson(c, { items: [] });
      const row = mine as { make?: string; model?: string };
      const { data, error: listError } = await supabase
        .from("vehicle_catalog_live")
        .select("id, make, model, chassis_code, production_start_year, production_end_year, drivetrain")
        .ilike("make", String(row.make ?? ""))
        .ilike("model", String(row.model ?? ""))
        .limit(80);
      if (listError) throw listError;
      return staffJson(c, { items: data || [] });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.post("/make-server-37f42386/admin/catalog/universal-parts/delete", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    try {
      const body = await c.req.json() as { id?: string };
      if (!body.id) return c.json({ error: "Choose the universal part" }, 400);
      const { error } = await supabase.from("universal_part").delete().eq("id", body.id);
      if (error) throw error;
      return staffJson(c, { ok: true });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/engine-families", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const q = (c.req.query("q") ?? "").trim();
      const { data, error } = await supabase.rpc("list_self_serve_engine_families", { p_q: q, p_limit: 30 });
      if (error) {
        let query = supabase.from("engine_family").select("id, code, notes").order("code").limit(30);
        if (q) query = query.ilike("code", `%${q}%`);
        const fallback = await query;
        if (fallback.error) throw fallback.error;
        return staffJson(c, { items: fallback.data ?? [] });
      }
      return staffJson(c, { items: data ?? [] });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/engine-families/:id", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const id = c.req.param("id");
      if (!UUID_RE.test(id)) return c.json({ error: "Invalid engine" }, 400);
      const { data, error } = await supabase.rpc("self_serve_engine_family_detail", { p_engine_family_id: id });
      if (error) return c.json({ error: error.message }, 400);
      if (!data) return c.json({ error: "Engine not found" }, 404);
      return staffJson(c, data);
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/part-types", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const owner = isOwnerUser(c.get("rbacUser") as RbacUser | undefined);
      const { data, error } = await supabase.rpc("list_self_serve_part_types", {
        p_include_draft: owner,
      });
      if (error) return c.json({ error: error.message }, 400);
      return staffJson(c, { types: data ?? [] });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/parts/lookup", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const brand = (c.req.query("brand") ?? "").trim();
      const number = (c.req.query("number") ?? "").trim();
      if (!brand || !number) return c.json({ error: "Brand and number are required" }, 400);
      const { data, error } = await supabase.rpc("self_serve_part_lookup", { p_brand: brand, p_number: number });
      if (error) return c.json({ error: error.message }, 400);
      return staffJson(c, data ?? { found: false });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/parts/add/preview", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const vehicleIds = (c.req.query("vehicleIds") ?? "").split(",").filter((id) => UUID_RE.test(id));
      let excludedVehicleIds: string[] = [];
      const excludedRaw = c.req.query("excludedVehicleIds");
      if (excludedRaw) {
        try {
          const parsed = JSON.parse(excludedRaw) as unknown;
          if (Array.isArray(parsed)) {
            excludedVehicleIds = parsed.filter((id): id is string => typeof id === "string" && UUID_RE.test(id));
          }
        } catch {
          excludedVehicleIds = excludedRaw.split(",").filter((id) => UUID_RE.test(id));
        }
      }
      const factoryRaw = c.req.query("factoryNumbers");
      let factoryNumbers: unknown[] = [];
      if (factoryRaw) {
        try { factoryNumbers = JSON.parse(factoryRaw) as unknown[]; } catch { factoryNumbers = []; }
      }
      let listings: unknown[] = [];
      const listingsRaw = c.req.query("listings");
      if (listingsRaw) {
        try { listings = JSON.parse(listingsRaw) as unknown[]; } catch { listings = []; }
      }
      const p_input = {
        fitMode: c.req.query("fitMode"),
        engineFamilyId: c.req.query("engineFamilyId"),
        engineCode: c.req.query("engineCode"),
        specKey: c.req.query("specKey"),
        specValue: c.req.query("specValue"),
        brand: c.req.query("brand"),
        partNumber: c.req.query("partNumber"),
        partTypeName: c.req.query("partTypeName"),
        tradeTerm: c.req.query("tradeTerm"),
        sourceType: c.req.query("sourceType"),
        catalogCarMaker: c.req.query("catalogCarMaker"),
        evidenceUrl: c.req.query("evidenceUrl"),
        position: c.req.query("position"),
        positionScheme: c.req.query("positionScheme"),
        vehicleIds,
        listings,
        excludedVehicleIds,
        factoryNumbers,
      };
      const { data, error } = await supabase.rpc("self_serve_part_add_preview", { p_input });
      if (error) return c.json({ error: error.message }, 400);
      // The database answers per car with `vehicleId`; Dominion never sends that name (it means a
      // customer car), so the catalogue car id goes out as `catalogId`.
      const out = (data ?? {}) as Record<string, unknown>;
      dominionSanitizeListingTrustPreview(out);
      return staffJson(c, out);
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/parts/add/link-hints", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const url = (c.req.query("url") ?? "").trim();
      if (!url) return c.json({ error: "Paste a link first" }, 400);
      // The maker the person picked on screen (F-01): when present, trust is checked for that maker.
      const maker = (c.req.query("maker") ?? "").trim();
      const { data, error } = await supabase.rpc("self_serve_link_hints", {
        p_url: url,
        p_maker: maker || null,
      });
      if (error) return c.json({ error: error.message }, 400);
      return staffJson(c, (data ?? {}) as Record<string, unknown>);
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/makers", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const { data, error } = await supabase.rpc("list_catalog_makers_summary");
      if (error) return c.json({ error: error.message }, 400);
      const items = Array.isArray(data) ? data : [];
      return staffJson(c, { items });
    } catch (error) {
      return fail(c, error);
    }
  });

  // Vehicles home dashboard: catalogue completeness, most complete cars, recent car/spec edits.
  route.get("/make-server-37f42386/admin/catalog/vehicles-dashboard", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const ids = (c.req.query("ids") ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter((s) => UUID_RE.test(s))
        .slice(0, 100);
      const { data, error } = await supabase.rpc("admin_vehicles_dashboard", { p_car_ids: ids.length ? ids : null });
      if (error) return c.json({ error: error.message }, 400);
      return staffJson(c, (data && typeof data === "object" ? data : {}) as Record<string, unknown>);
    } catch (error) {
      return fail(c, error);
    }
  });

  route.patch("/make-server-37f42386/admin/catalog/makers/:make", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    try {
      const make = decodeURIComponent(c.req.param("make") ?? "").trim();
      if (!make) return c.json({ error: "make required" }, 400);
      const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (typeof body.country === "string") patch.country = body.country.trim() || null;
      if (typeof body.logo_storage_path === "string") {
        patch.logo_storage_path = body.logo_storage_path.trim() || null;
      }
      const { data, error } = await supabase.from("catalog_maker").upsert({ make, ...patch }, { onConflict: "make" }).select().maybeSingle();
      if (error) throw error;
      return staffJson(c, data ?? { make });
    } catch (error) {
      return fail(c, error);
    }
  });

  // Maker logos live in Cloudflare R2 (roam-public/catalogue/logos/…), served from media.roamfleet.co.
  // Plan: docs/cloudflare-r2-storage-migration-audit.md (M3). Step 1: one-time upload link.
  route.post("/make-server-37f42386/admin/catalog/makers/:make/logo/start", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    try {
      const make = decodeURIComponent(c.req.param("make") ?? "").trim();
      if (!make) return c.json({ error: "make required" }, 400);
      const user = c.get("rbacUser") as RbacUser | undefined;
      const body = await c.req.json().catch(() => ({})) as { contentType?: unknown; size?: unknown };
      const started = await startUpload({
        purpose: "catalogue-logos",
        scopeId: "platform",
        userId: user?.userId ?? "",
        contentType: String(body.contentType ?? ""),
        size: Number(body.size),
      }, logoStorageDeps());
      return c.json(started);
    } catch (error) {
      return storageFail(c, error);
    }
  });

  // Step 2 (after the browser PUT the file to R2): check it, move it into place, save the key.
  route.post("/make-server-37f42386/admin/catalog/makers/:make/logo/finish", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    try {
      const make = decodeURIComponent(c.req.param("make") ?? "").trim();
      if (!make) return c.json({ error: "make required" }, 400);
      const user = c.get("rbacUser") as RbacUser | undefined;
      const body = await c.req.json().catch(() => ({})) as { ticket?: unknown };
      const deps = logoStorageDeps();
      const done = await finishUpload({ ticket: String(body.ticket ?? ""), userId: user?.userId ?? "" }, deps);
      if (done.purpose !== "catalogue-logos") return c.json({ error: "Wrong upload ticket" }, 400);

      const { data: before } = await supabase.from("catalog_maker").select("logo_storage_path").eq("make", make).maybeSingle();
      const { data, error } = await supabase
        .from("catalog_maker")
        .upsert({ make, logo_storage_path: done.key, updated_at: new Date().toISOString() }, { onConflict: "make" })
        .select()
        .maybeSingle();
      if (error) {
        await deps.store.remove("public", [done.key]).catch(() => {});
        throw error;
      }
      const oldKey = (before as { logo_storage_path?: string | null } | null)?.logo_storage_path?.trim();
      if (oldKey && oldKey !== done.key && oldKey.startsWith("catalogue/logos/")) {
        await deps.store.remove("public", [oldKey]).catch((e) => console.warn("[maker-logo] old logo not removed", e));
      }
      return staffJson(c, {
        make,
        logo_storage_path: done.key,
        publicUrl: done.publicUrl,
        row: data ?? { make, logo_storage_path: done.key },
      });
    } catch (error) {
      return storageFail(c, error);
    }
  });

  route.post("/make-server-37f42386/admin/catalog/specs/bulk", requireAuth(), (c: Context) => guided(c, "save_catalog_specs_bulk"));

  route.get("/make-server-37f42386/admin/catalog/variants/:id/revisions", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const id = c.req.param("id")?.trim() ?? "";
      if (!UUID_RE.test(id)) return c.json({ error: "Invalid variant" }, 400);
      const limit = Math.min(200, Math.max(1, Number(c.req.query("limit") ?? 50)));
      const { data, error } = await supabase.rpc("list_vehicle_catalog_revisions", {
        p_variant_id: id,
        p_limit: limit,
      });
      if (error) return c.json({ error: error.message }, 400);
      return staffJson(c, { items: Array.isArray(data) ? data : [] });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/add-part/sister-vehicles", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const raw = (c.req.query("ids") ?? "").trim();
      const ids = raw.split(",").map((s) => s.trim()).filter((id) => UUID_RE.test(id));
      if (!ids.length) return staffJson(c, { items: [] });
      const { data, error } = await supabase.rpc("self_serve_sister_vehicles", { p_vehicle_ids: ids });
      if (error) return c.json({ error: error.message }, 400);
      return staffJson(c, (data ?? { items: [] }) as Record<string, unknown>);
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/parts/add/vehicle-spec-values", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const raw = (c.req.query("vehicleIds") ?? "").trim();
      const specKey = (c.req.query("specKey") ?? "").trim();
      const ids = raw.split(",").map((s) => s.trim()).filter((id) => UUID_RE.test(id));
      if (!ids.length || !specKey) return staffJson(c, { items: [] as Array<{ vehicleId: string; value: string | null }> });
      const { data, error } = await supabase
        .from("catalog_spec_value")
        .select("vehicle_catalog_id, value")
        .eq("spec_key", specKey)
        .eq("scope", "variant")
        .in("vehicle_catalog_id", ids);
      if (error) throw error;
      const items = (data ?? []).map((row) => ({
        vehicleId: String((row as { vehicle_catalog_id: string }).vehicle_catalog_id),
        value: (row as { value: string | null }).value,
      }));
      return staffJson(c, { items });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.post("/make-server-37f42386/admin/catalog/parts/add", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    try {
      const body = await c.req.json() as Record<string, unknown>;
      const actor = c.get("rbacUser") as { userId?: string; id?: string } | undefined;
      const actorId = String(actor?.userId ?? actor?.id ?? "");
      if (UUID_RE.test(actorId)) body.actorId = actorId;
      const rawCatalogCarMaker = body.catalogCarMaker ?? (body as { catalog_car_maker?: unknown }).catalog_car_maker;
      if (typeof rawCatalogCarMaker === "string" && rawCatalogCarMaker.trim()) {
        body.catalogCarMaker = rawCatalogCarMaker.trim();
      }
      const { data, error } = await supabase.rpc("save_self_serve_part", { p_input: body });
      if (error) return c.json({ error: error.message }, 400);
      const payload = (data ?? {}) as Record<string, unknown>;
      // LC-21c: close the Pending catalog requests this save answers.
      payload.requestsClosed = await autoResolveFromBatch(supabase, String(payload.batchId ?? ""), String(body.actorId ?? "") || null);
      const chassisInput = body.listings ? { listings: body.listings } : { vehicleIds: body.vehicleIds ?? [] };
      const { data: chassisList, error: chassisErr } = await supabase.rpc("self_serve_save_chassis_list", { p_input: chassisInput });
      if (!chassisErr && chassisList) payload.chassisList = chassisList;
      dominionSanitizeListingTrustPreview(payload);
      return staffJson(c, payload);
    } catch (error) {
      return fail(c, error);
    }
  });

  route.post("/make-server-37f42386/admin/catalog/parts/add/catalog-page", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    try {
      const body = await c.req.json() as Record<string, unknown>;
      const actor = c.get("rbacUser") as { userId?: string; id?: string } | undefined;
      const actorId = String(actor?.userId ?? actor?.id ?? "");
      if (UUID_RE.test(actorId)) body.actorId = actorId;
      const { data, error } = await supabase.rpc("save_self_serve_catalog_page", { p_input: body });
      if (error) return c.json({ error: error.message }, 400);
      const pagePayload = (data ?? {}) as Record<string, unknown>;
      pagePayload.requestsClosed = await autoResolveFromBatch(supabase, String(pagePayload.batchId ?? ""), String(body.actorId ?? "") || null);
      return staffJson(c, pagePayload);
    } catch (error) {
      return fail(c, error);
    }
  });

  route.post("/make-server-37f42386/admin/catalog/parts/add/fluid-bundle", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    try {
      const body = await c.req.json() as Record<string, unknown>;
      const actor = c.get("rbacUser") as { userId?: string; id?: string } | undefined;
      const actorId = String(actor?.userId ?? actor?.id ?? "");
      if (UUID_RE.test(actorId)) body.actorId = actorId;
      const { data, error } = await supabase.rpc("save_self_serve_fluid_bundle", { p_input: body });
      if (error) return c.json({ error: error.message }, 400);
      const fluidPayload = (data ?? {}) as Record<string, unknown>;
      fluidPayload.requestsClosed = await autoResolveFromBatch(supabase, String(fluidPayload.batchId ?? ""), String(body.actorId ?? "") || null);
      return staffJson(c, fluidPayload);
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/parts/recent", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const limit = Math.min(50, Math.max(1, Number(c.req.query("limit") ?? 20) || 20));
      const { data, error } = await supabase.rpc("self_serve_part_recent", { p_limit: limit });
      if (error) return c.json({ error: error.message }, 400);
      return staffJson(c, { items: data ?? [] });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.post("/make-server-37f42386/admin/catalog/parts/undo", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    try {
      const body = await c.req.json() as { batchId?: string };
      const batchId = String(body.batchId ?? "").trim();
      if (!UUID_RE.test(batchId)) return c.json({ error: "Choose a save to undo" }, 400);
      const actor = c.get("rbacUser") as { userId?: string; id?: string } | undefined;
      const actorId = String(actor?.userId ?? actor?.id ?? "");
      const { data, error } = await supabase.rpc("part_import_undo", { p_batch_id: batchId, p_actor: actorId || null });
      if (error) return c.json({ error: error.message }, 400);
      return staffJson(c, data ?? { ok: true });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.post("/make-server-37f42386/admin/catalog/part-type-requests", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    try {
      const body = await c.req.json() as Record<string, unknown>;
      const name = String(body.name ?? "").trim();
      const reason = String(body.reason ?? "").trim();
      if (!name || !reason) return c.json({ error: "Name and reason are required" }, 400);
      const actor = c.get("rbacUser") as { userId?: string; id?: string } | undefined;
      const actorId = String(actor?.userId ?? actor?.id ?? "");
      const { data, error } = await supabase.from("part_type_request").insert({
        name,
        area: body.area ? String(body.area) : null,
        example_number: body.exampleNumber ? String(body.exampleNumber) : null,
        reason,
        requester_id: UUID_RE.test(actorId) ? actorId : null,
        status: "pending",
      }).select("*").single();
      if (error) throw error;
      return staffJson(c, { request: data });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/part-type-requests", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const status = (c.req.query("status") ?? "pending").trim();
      const mine = (c.req.query("mine") ?? "").trim() === "1";
      const actor = c.get("rbacUser") as { userId?: string; id?: string } | undefined;
      const actorId = String(actor?.userId ?? actor?.id ?? "");
      const owner = isOwnerUser(actor as RbacUser | undefined);
      if (mine) {
        if (!UUID_RE.test(actorId)) return staffJson(c, { items: [] });
        const { data, error } = await supabase.from("part_type_request").select("*")
          .eq("requester_id", actorId)
          .eq("status", status)
          .order("created_at", { ascending: false })
          .limit(50);
        if (error) throw error;
        return staffJson(c, { items: data ?? [] });
      }
      if (!owner) return c.json({ error: "Owner only" }, 403);
      const { data, error } = await supabase.from("part_type_request").select("*").eq("status", status).order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      return staffJson(c, { items: data ?? [] });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.post("/make-server-37f42386/admin/catalog/part-type-requests/:id/decide", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    if (!isOwnerUser(c.get("rbacUser") as RbacUser | undefined)) {
      return c.json({ error: "Owner only" }, 403);
    }
    try {
      const id = c.req.param("id");
      if (!UUID_RE.test(id)) return c.json({ error: "Invalid request" }, 400);
      const body = await c.req.json() as Record<string, unknown>;
      const action = String(body.action ?? "").trim();
      const actor = c.get("rbacUser") as { userId?: string; id?: string } | undefined;
      const actorId = String(actor?.userId ?? actor?.id ?? "");
      const { data, error } = await supabase.rpc("decide_part_type_request", {
        p_request_id: id,
        p_action: action,
        p_actor: UUID_RE.test(actorId) ? actorId : null,
        p_decline_reason: body.declineReason ? String(body.declineReason) : null,
        p_new_type: body.newType ?? null,
      });
      if (error) return c.json({ error: error.message }, 400);
      return staffJson(c, data ?? {});
    } catch (error) {
      return fail(c, error);
    }
  });

  // Parts that go in place of each other: only a person's own check counts (plug-partners plan §16.26).
  route.get("/make-server-37f42386/admin/catalog/swap-groups", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const state = (c.req.query("state") ?? "check").trim();
      if (!["check", "checked", "changed"].includes(state)) return c.json({ error: "Unknown list" }, 400);
      const { data, error } = await supabase.rpc("swap_groups", { p_state: state });
      if (error) throw error;
      return staffJson(c, data ?? {});
    } catch (error) {
      return fail(c, error);
    }
  });

  // partIds: the ones that fit in place of each other; [] when none do; null takes the check back.
  route.post("/make-server-37f42386/admin/catalog/swap-groups/:id/check", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    try {
      const id = c.req.param("id");
      const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
      const parts = body.partIds;
      const fine = parts === null || (Array.isArray(parts) && parts.length <= 200 && parts.every((p) => typeof p === "string" && UUID_RE.test(p)));
      if (!UUID_RE.test(id) || !fine) return c.json({ error: "Invalid group" }, 400);
      const actor = c.get("rbacUser") as { userId?: string; id?: string } | undefined;
      const actorId = String(actor?.userId ?? actor?.id ?? "");
      const { data, error } = await supabase.rpc("set_part_swap_check", {
        p_actor: UUID_RE.test(actorId) ? actorId : null,
        p_group: id,
        p_fit: parts,
        p_how: body.how == null ? null : String(body.how),
        p_version: String(body.version ?? ""),
      });
      // The function's own words for the person; anything else is a fault.
      const status = ({ PT404: 404, PT409: 409, PT422: 422 } as const)[error?.code as "PT404"];
      if (error && status) return c.json({ error: error.message, ...JSON.parse(error.details || "{}") }, status);
      if (error) throw error;
      return staffJson(c, data ?? {});
    } catch (error) {
      return fail(c, error);
    }
  });

  // Parts that shops asked Roam to list: the part and how many shops, never which ones (plug-partners plan §16.18).
  route.get("/make-server-37f42386/admin/catalog/shop-part-requests", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const state = (c.req.query("state") ?? "waiting").trim();
      if (!["waiting", "added", "no"].includes(state)) return c.json({ error: "Unknown list" }, 400);
      const { data, error } = await supabase.rpc("shop_part_requests", { p_state: state });
      if (error) throw error;
      return staffJson(c, data ?? {});
    } catch (error) {
      return fail(c, error);
    }
  });

  route.post("/make-server-37f42386/admin/catalog/shop-part-requests/:id/answer", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    try {
      const id = c.req.param("id");
      if (!UUID_RE.test(id)) return c.json({ error: "Invalid request" }, 400);
      const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
      const partId = body.partId == null ? null : String(body.partId);
      if (partId && !UUID_RE.test(partId)) return c.json({ error: "Invalid part" }, 400);
      const actor = c.get("rbacUser") as { userId?: string; id?: string } | undefined;
      const actorId = String(actor?.userId ?? actor?.id ?? "");
      const { data, error } = await supabase.rpc("answer_shop_part_request", {
        p_id: id,
        p_part: partId,
        p_reason: body.reason == null ? null : String(body.reason),
        p_actor: UUID_RE.test(actorId) ? actorId : null,
      });
      // These two are the function's own words for the person; anything else is a fault.
      if (error && (error.code === "P0002" || error.code === "22023")) return c.json({ error: error.message }, error.code === "P0002" ? 404 : 400);
      if (error) throw error;
      return staffJson(c, data ?? {});
    } catch (error) {
      return fail(c, error);
    }
  });

  route.post("/make-server-37f42386/admin/catalog/part-types", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    if (!isOwnerUser(c.get("rbacUser") as RbacUser | undefined)) {
      return c.json({ error: "Owner only" }, 403);
    }
    try {
      const body = await c.req.json() as Record<string, unknown>;
      // R11 (docs/part-type-learning-audit.md §3, PT-07): a part type always sits under a part group. There is no
      // Engine fallback any more — the screen sends the group the owner picked and the server refuses a missing one.
      const areaId = String(body.areaId ?? "").trim();
      if (!UUID_RE.test(areaId)) return c.json({ error: "Choose a part group" }, 400);
      const groups = await readPartGroups(supabase);
      if (!groups.some((group) => group.id === areaId)) return c.json({ error: "Choose a part group" }, 400);
      const { data, error } = await supabase.rpc("upsert_self_serve_part_type", { p_input: body });
      if (error) return c.json({ error: error.message }, 400);
      return staffJson(c, data ?? {});
    } catch (error) {
      return fail(c, error);
    }
  });

  route.patch("/make-server-37f42386/admin/catalog/part-types/:id", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    if (!isOwnerUser(c.get("rbacUser") as RbacUser | undefined)) {
      return c.json({ error: "Owner only" }, 403);
    }
    try {
      const id = c.req.param("id");
      if (!UUID_RE.test(id)) return c.json({ error: "Invalid part type" }, 400);
      const body = await c.req.json() as Record<string, unknown>;
      body.id = id;
      const { data, error } = await supabase.rpc("upsert_self_serve_part_type", { p_input: body });
      if (error) return c.json({ error: error.message }, 400);
      return staffJson(c, data ?? {});
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/part-types/:id/top-brands", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const id = c.req.param("id");
      if (!UUID_RE.test(id)) return c.json({ error: "Invalid part type" }, 400);
      const limit = Math.min(10, Math.max(1, Number(c.req.query("limit") ?? 4) || 4));
      const { data, error } = await supabase.rpc("self_serve_top_brands", { p_part_type_id: id, p_limit: limit });
      if (error) return c.json({ error: error.message }, 400);
      return staffJson(c, { brands: data ?? [] });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/add-part/vehicles", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const q = (c.req.query("q") ?? "").trim();
      const make = (c.req.query("make") ?? "").trim();
      const model = (c.req.query("model") ?? "").trim();
      const chassis = (c.req.query("chassis") ?? "").trim();
      const engine = (c.req.query("engine") ?? "").trim();
      const year = Number(c.req.query("year") ?? 0);
      const yearFrom = Number(c.req.query("yearFrom") ?? 0);
      const yearTo = Number(c.req.query("yearTo") ?? 0);
      let query = supabase
        .from("vehicle_catalog_live")
        .select("id, make, model, chassis_code, engine_code, production_start_year, production_end_year, version_name:trim_series, platform_id, drivetrain")
        .order("make")
        .order("model")
        .limit(80);
      if (make) query = query.ilike("make", make);
      if (model) query = query.ilike("model", model);
      if (chassis) query = query.ilike("chassis_code", `%${chassis}%`);
      if (engine) query = query.ilike("engine_code", `%${engine}%`);
      if (q) {
        // Every word must match somewhere ("Swift ZC13S" = model Swift AND chassis ZC13S).
        // Commas and brackets would break the filter syntax, so they split words too.
        const words = q.split(/[\s,()]+/).map((w) => w.trim()).filter(Boolean).slice(0, 5);
        for (const w of words) {
          query = query.or(`make.ilike.%${w}%,model.ilike.%${w}%,chassis_code.ilike.%${w}%,engine_code.ilike.%${w}%`);
        }
      }
      const { data, error } = await query;
      if (error) throw error;
      let items = data ?? [];
      const filterYear = (v: { production_start_year?: number | null; production_end_year?: number | null }, y: number) => {
        const start = Number(v.production_start_year ?? 0);
        const end = Number(v.production_end_year ?? 9999);
        return y >= start && y <= end;
      };
      if (Number.isFinite(year) && year > 0) {
        items = items.filter((v) => filterYear(v, year));
      }
      if (Number.isFinite(yearFrom) && yearFrom > 0) {
        items = items.filter((v) => filterYear(v, yearFrom));
      }
      if (Number.isFinite(yearTo) && yearTo > 0) {
        items = items.filter((v) => {
          const start = Number(v.production_start_year ?? 0);
          return yearTo >= start;
        });
      }
      return staffJson(c, { items });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/trusted-sources", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const [{ data: makes, error: makeErr }, { data: rows, error: rowErr }] = await Promise.all([
        supabase.from("vehicle_catalog_live").select("make").order("make", { ascending: true }),
        supabase.from("trusted_source").select("id, kind, maker, domain, added_by, added_at").order("kind").order("maker").order("domain"),
      ]);
      if (makeErr) throw makeErr;
      if (rowErr) throw rowErr;
      const makerSet = new Set<string>();
      for (const r of makes ?? []) {
        const m = String((r as { make?: string }).make ?? "").trim();
        if (m) makerSet.add(m);
      }
      const userIds = (rows ?? []).map((x) => String((x as { added_by?: string | null }).added_by ?? "")).filter((id) =>
        UUID_RE.test(id)
      );
      const names = await trustedSourceDisplayNames(supabase, userIds);
      type SiteRow = {
        id: string;
        domain: string;
        addedBy: string | null;
        addedAt: string | null;
      };
      const carByMaker = new Map<string, SiteRow[]>();
      const partByMaker = new Map<string, SiteRow[]>();
      for (const raw of rows ?? []) {
        const row = raw as { id: string; kind: string; maker: string; domain: string; added_by?: string | null; added_at?: string | null };
        const site: SiteRow = {
          id: row.id,
          domain: row.domain,
          addedBy: row.added_by ? (names.get(row.added_by) ?? null) : null,
          addedAt: row.added_at ?? null,
        };
        if (row.kind === "car_maker") {
          const list = carByMaker.get(row.maker) ?? [];
          list.push(site);
          carByMaker.set(row.maker, list);
        } else {
          const list = partByMaker.get(row.maker) ?? [];
          list.push(site);
          partByMaker.set(row.maker, list);
        }
      }
      // Every maker with trusted sites always shows (even with no cars in the catalogue yet),
      // plus catalogue makes with none. Matched ignoring case so "TOYOTA" and "Toyota" are one card.
      const carGroups = new Map<string, { maker: string; sites: SiteRow[] }>();
      for (const [maker, sites] of carByMaker) {
        const key = maker.trim().toLowerCase();
        const g = carGroups.get(key);
        if (g) g.sites.push(...sites);
        else carGroups.set(key, { maker, sites: [...sites] });
      }
      for (const maker of makerSet) {
        const key = maker.toLowerCase();
        if (!carGroups.has(key)) carGroups.set(key, { maker, sites: [] });
      }
      const carMakers = [...carGroups.values()].sort((a, b) => a.maker.localeCompare(b.maker));
      const partMakers = [...partByMaker.keys()].sort((a, b) => a.localeCompare(b)).map((maker) => ({
        maker,
        sites: partByMaker.get(maker) ?? [],
      }));
      return staffJson(c, { carMakers, partMakers });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.post("/make-server-37f42386/admin/catalog/trusted-sources", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    if (!isOwnerUser(c.get("rbacUser") as RbacUser | undefined)) {
      return c.json({ error: "Only the owner can change parts." }, 403);
    }
    try {
      const user = c.get("rbacUser") as { userId?: string; id?: string } | undefined;
      const actorId = String(user?.userId ?? user?.id ?? "");
      const body = await c.req.json() as { kind?: string; maker?: string; domain?: string };
      const kind = String(body.kind ?? "").trim();
      const maker = String(body.maker ?? "").trim();
      const norm = normalizeTrustedSourceDomain(String(body.domain ?? ""));
      if (!norm.ok) return c.json({ error: "Type a website address, like amayama.com." }, 400);
      if (kind !== "car_maker" && kind !== "part_maker") return c.json({ error: "Invalid kind" }, 400);
      if (!maker) return c.json({ error: "Maker is required" }, 400);
      const { data: exists } = await supabase.from("trusted_source").select("id").eq("kind", kind).eq("maker_norm", makerNorm(maker)).eq(
        "domain",
        norm.domain,
      ).maybeSingle();
      if (exists) {
        return c.json({ error: `${norm.domain} is already trusted for ${maker}.` }, 409);
      }
      const { data: inserted, error } = await supabase.from("trusted_source").insert({
        kind,
        maker,
        domain: norm.domain,
        added_by: UUID_RE.test(actorId) ? actorId : null,
      }).select("id, kind, maker, domain, added_by, added_at").single();
      if (error) {
        if (error.code === "23505") {
          return c.json({ error: `${norm.domain} is already trusted for ${maker}.` }, 409);
        }
        throw error;
      }
      const { error: recErr } = await supabase.rpc("trust_recompute_auto");
      if (recErr) throw recErr;
      await supabase.schema("fleet").from("master_change_log").insert({
        dataset: "trusted_source",
        record_id: String(inserted?.id ?? ""),
        action: "insert",
        before_json: null,
        after_json: inserted ?? null,
        actor: UUID_RE.test(actorId) ? actorId : null,
        reason: "Trusted source added",
      });
      return staffJson(c, inserted ?? {});
    } catch (error) {
      return fail(c, error);
    }
  });

  route.delete("/make-server-37f42386/admin/catalog/trusted-sources/:id{[0-9a-fA-F-]{36}}", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    if (!isOwnerUser(c.get("rbacUser") as RbacUser | undefined)) {
      return c.json({ error: "Only the owner can change parts." }, 403);
    }
    try {
      const user = c.get("rbacUser") as { userId?: string; id?: string } | undefined;
      const actorId = String(user?.userId ?? user?.id ?? "");
      const id = c.req.param("id")?.trim() ?? "";
      if (!UUID_RE.test(id)) return c.json({ error: "Invalid id" }, 400);
      const { data: removed, error } = await supabase.from("trusted_source").delete().eq("id", id).select("*").maybeSingle();
      if (error) throw error;
      if (!removed) return c.json({ error: "Not found" }, 404);
      const { error: recErr } = await supabase.rpc("trust_recompute_auto");
      if (recErr) throw recErr;
      await supabase.schema("fleet").from("master_change_log").insert({
        dataset: "trusted_source",
        record_id: id,
        action: "delete",
        before_json: removed,
        after_json: null,
        actor: UUID_RE.test(actorId) ? actorId : null,
        reason: "Trusted source removed",
      });
      return staffJson(c, removed);
    } catch (error) {
      return fail(c, error);
    }
  });

  route.post("/make-server-37f42386/admin/catalog/trusted-sources/maker", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    if (!isOwnerUser(c.get("rbacUser") as RbacUser | undefined)) {
      return c.json({ error: "Only the owner can change parts." }, 403);
    }
    try {
      const body = await c.req.json() as { kind?: string; maker?: string };
      const kind = String(body.kind ?? "").trim();
      const maker = String(body.maker ?? "").trim();
      if (kind !== "car_maker" && kind !== "part_maker") return c.json({ error: "Invalid kind" }, 400);
      if (!maker) return c.json({ error: "Maker is required" }, 400);
      return staffJson(c, { kind, maker });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.patch("/make-server-37f42386/admin/catalog/trusted-sources/maker", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    if (!isOwnerUser(c.get("rbacUser") as RbacUser | undefined)) {
      return c.json({ error: "Only the owner can change parts." }, 403);
    }
    try {
      const user = c.get("rbacUser") as { userId?: string; id?: string } | undefined;
      const actorId = String(user?.userId ?? user?.id ?? "");
      const body = await c.req.json() as { kind?: string; from?: string; to?: string };
      const kind = String(body.kind ?? "").trim();
      const fromMaker = String(body.from ?? "").trim();
      const toMaker = String(body.to ?? "").trim();
      if (kind !== "car_maker" && kind !== "part_maker") return c.json({ error: "Invalid kind" }, 400);
      if (!fromMaker || !toMaker) return c.json({ error: "from and to are required" }, 400);
      const { data: updated, error } = await supabase.from("trusted_source").update({ maker: toMaker }).eq("kind", kind).eq(
        "maker_norm",
        makerNorm(fromMaker),
      ).select("id");
      if (error) throw error;
      const { error: recErr } = await supabase.rpc("trust_recompute_auto");
      if (recErr) throw recErr;
      await supabase.schema("fleet").from("master_change_log").insert({
        dataset: "trusted_source",
        record_id: `rename:${kind}:${fromMaker}`,
        action: "update",
        before_json: { kind, from: fromMaker },
        after_json: { kind, to: toMaker, rowCount: updated?.length ?? 0 },
        actor: UUID_RE.test(actorId) ? actorId : null,
        reason: "Trusted source maker renamed",
      });
      return staffJson(c, { updated: updated?.length ?? 0 });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.delete("/make-server-37f42386/admin/catalog/trusted-sources/maker", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    if (!isOwnerUser(c.get("rbacUser") as RbacUser | undefined)) {
      return c.json({ error: "Only the owner can change parts." }, 403);
    }
    try {
      const user = c.get("rbacUser") as { userId?: string; id?: string } | undefined;
      const actorId = String(user?.userId ?? user?.id ?? "");
      const body = await c.req.json() as { kind?: string; maker?: string };
      const kind = String(body.kind ?? "").trim();
      const maker = String(body.maker ?? "").trim();
      if (kind !== "car_maker" && kind !== "part_maker") return c.json({ error: "Invalid kind" }, 400);
      if (!maker) return c.json({ error: "Maker is required" }, 400);
      const { data: removed, error } = await supabase.from("trusted_source").delete().eq("kind", kind).eq("maker_norm", makerNorm(maker)).select(
        "*",
      );
      if (error) throw error;
      const { error: recErr } = await supabase.rpc("trust_recompute_auto");
      if (recErr) throw recErr;
      await supabase.schema("fleet").from("master_change_log").insert({
        dataset: "trusted_source",
        record_id: `maker:${kind}:${maker}`,
        action: "delete",
        before_json: { kind, maker },
        after_json: { removedCount: removed?.length ?? 0 },
        actor: UUID_RE.test(actorId) ? actorId : null,
        reason: "Trusted source maker removed",
      });
      return staffJson(c, { removed: removed ?? [] });
    } catch (error) {
      return fail(c, error);
    }
  });

  route.patch("/make-server-37f42386/admin/catalog/listings/:id/trust", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    if (!isOwnerUser(c.get("rbacUser") as RbacUser | undefined)) {
      return c.json({ error: "Only the owner can change parts." }, 403);
    }
    try {
      const id = c.req.param("id")?.trim() ?? "";
      if (!UUID_RE.test(id)) return c.json({ error: "Invalid listing" }, 400);
      const body = await c.req.json() as { trust?: string; reason?: string | null };
      const trust = String(body.trust ?? "").trim().toLowerCase();
      if (trust !== "confirmed" && trust !== "needs_checking" && trust !== "auto") {
        return c.json({ error: "Invalid trust" }, 400);
      }
      const reason = body.reason != null ? String(body.reason) : null;
      const { data, error } = await supabase.rpc("admin_part_listing_patch_trust", {
        p_listing_id: id,
        p_trust: trust,
        p_reason: reason,
      });
      if (error) return c.json({ error: error.message }, 400);
      return staffJson(c, data ?? {});
    } catch (error) {
      return fail(c, error);
    }
  });

  route.patch("/make-server-37f42386/admin/catalog/listings/:id/years", requireAuth(), async (c: Context) => {
    const denied = assertCatalogWrite(c);
    if (denied) return denied;
    if (!isOwnerUser(c.get("rbacUser") as RbacUser | undefined)) {
      return c.json({ error: "Only the owner can change parts." }, 403);
    }
    try {
      const id = c.req.param("id")?.trim() ?? "";
      if (!UUID_RE.test(id)) return c.json({ error: "Invalid listing" }, 400);
      const body = await c.req.json() as { yearFrom?: number | null; yearTo?: number | null };
      const yf = optionalYear(body.yearFrom);
      const yt = optionalYear(body.yearTo);
      if (yf === false || yt === false) return c.json({ error: "Enter a real year" }, 400);
      if (yf != null && yt != null && yf > yt) return c.json({ error: "yearFrom must be <= yearTo" }, 400);
      const { data, error } = await supabase.rpc("admin_part_listing_patch_years", {
        p_listing_id: id,
        p_year_from: yf,
        p_year_to: yt,
      });
      if (error) return c.json({ error: error.message }, 400);
      return staffJson(c, data ?? {});
    } catch (error) {
      return fail(c, error);
    }
  });

  route.get("/make-server-37f42386/admin/catalog/advanced-tables", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const offset = Math.max(0, Number(c.req.query("offset") ?? 0) || 0);
      const page = 50;
      const end = offset + page - 1;
      const [partsCount, brandsCount, listingsCount, parts, brands, listings] = await Promise.all([
        supabase.from("part_master").select("id", { count: "exact", head: true }),
        supabase.from("part_master").select("id", { count: "exact", head: true }).not("interchange_group_id", "is", null),
        supabase.from("part_listing").select("id", { count: "exact", head: true }),
        supabase.from("part_master").select("id, name, oem_part_number, manufacturer, category_id").order("id").range(offset, end),
        supabase.from("part_master").select("id, interchange_group_id, manufacturer, oem_part_number").not("interchange_group_id", "is", null).order("id").range(offset, end),
        supabase.from("part_listing").select("id, vehicle_catalog_id, interchange_group_id, position, evidence_url").order("id").range(offset, end),
      ]);
      if (partsCount.error) throw partsCount.error;
      if (brandsCount.error) throw brandsCount.error;
      if (listingsCount.error) throw listingsCount.error;
      if (parts.error) throw parts.error;
      if (brands.error) throw brands.error;
      if (listings.error) throw listings.error;
      return staffJson(c, {
        offset,
        page,
        parts: { count: partsCount.count ?? 0, rows: parts.data || [] },
        brands: { count: brandsCount.count ?? 0, rows: brands.data || [] },
        listings: { count: listingsCount.count ?? 0, rows: listings.data || [] },
      });
    } catch (error) {
      return fail(c, error);
    }
  });
}