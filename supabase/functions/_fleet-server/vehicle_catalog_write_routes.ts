/** Vehicle catalog writes live on platform-catalog. Reads stay on fleet-core. */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { requireAuth } from "./rbac_middleware.ts";
import { assertCatalogWriteResponse } from "./catalog_access.ts";
import { checkRateLimit, getClientIp } from "./rate_limiter.ts";
import { parseCatalogMonthFromUnknown } from "../../../packages/types/src/catalogMonthParse.ts";
import {
  VEHICLE_CATALOG_BULK_MAX_ROWS,
  VEHICLE_CATALOG_WRITABLE_KEYS,
  catalogImportNonBlankPatch,
  vehicleCatalogIdentityKey,
  type CatalogImportOnExisting,
} from "../../../packages/types/src/vehicleCatalogCsvImport.ts";
import {
  catalogRowForApi,
  insertRowForLegacyDb,
  isLegacyVehicleCatalogYearNotNullError,
  patchRowForLegacyDb,
  VEHICLE_CATALOG_SUPABASE_SELECT,
} from "./vehicle_catalog_schema_fallback.ts";
import {
  countCatalogDependencies,
  countCatalogDependenciesForIds,
  dependenciesBlockDelete,
  invalidateCatalogExistenceCache,
  stampCatalogProvenance,
} from "./vehicle_catalog_enterprise.ts";
import { ensureBookModelFamily } from "./vehicle_catalog_book_family.ts";

export function registerVehicleCatalogWriteRoutes(
  app: { get?: unknown; post: unknown; patch: unknown; delete: unknown },
  supabase: SupabaseClient,
): void {
  const route = app as {
    get: (path: string, ...handlers: unknown[]) => void;
    post: (path: string, ...handlers: unknown[]) => void;
    patch: (path: string, ...handlers: unknown[]) => void;
    delete: (path: string, ...handlers: unknown[]) => void;
  };
function parseCatalogProductionEndYear(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1900 || n > 2100) return null;
  return n;
}

function assertCatalogProductionSpan(start: number, end: number | null): string | null {
  if (end != null && end < start) return "production_end_year must be >= production_start_year";
  return null;
}

const MAX_ENGINE_TYPE_LEN = 200;

function validateEngineType(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const s = String(raw).trim();
  if (s.length > MAX_ENGINE_TYPE_LEN) {
    return `engine_type must be at most ${MAX_ENGINE_TYPE_LEN} characters`;
  }
  return null;
}

/** The seven catalogue markets, and the proof a client may claim for one (BU-ENG-20). */
const CATALOG_MARKETS = new Set(["JP", "EU", "US", "GCC", "AU", "GEN", "JM"]);

function validateCatalogMarket(body: Record<string, unknown>): string | null {
  const raw = body.market;
  if (raw === undefined || raw === null || raw === "") return null;
  const market = String(raw).trim().toUpperCase();
  if (!CATALOG_MARKETS.has(market)) return "market must be one of JP, EU, US, GCC, AU, GEN, JM";
  if (String(body.market_source ?? "").trim() !== "manual") {
    return "market_source must be manual when market is set";
  }
  if (!String(body.market_evidence ?? "").trim()) return "market_evidence is required when market is set";
  return null;
}

function parseOptionalProductionMonth(
  raw: unknown,
  label: string,
): { ok: true; value: number | null } | { ok: false; error: string } {
  return parseCatalogMonthFromUnknown(raw, label);
}

function assertVehicleCatalogAccess(c: any) {
  return assertCatalogWriteResponse(c);
}

function vehicleCatalogActorId(c: any): string | null {
  const rbacUser = c.get("rbacUser") as { userId?: string; id?: string } | undefined;
  const id = String(rbacUser?.userId ?? rbacUser?.id ?? "").trim();
  return id || null;
}

async function assertCatalogWriteRateLimit(c: any) {
  const clientIp = getClientIp(c);
  const userId = vehicleCatalogActorId(c) || "unknown";
  const rateLimitKey = `catalog:${clientIp}:${userId}`;
  const rateCheck = await checkRateLimit(rateLimitKey, "catalog_write");
  if (!rateCheck.allowed) {
    return c.json(
      {
        error: "rate_limit_exceeded",
        message: `Too many catalog writes. Please wait ${rateCheck.retryAfterSec} seconds.`,
        retryAfter: rateCheck.retryAfterSec,
      },
      429,
    );
  }
  return null;
}

function pickVehicleCatalogRow(raw: Record<string, unknown>, partial: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of VEHICLE_CATALOG_WRITABLE_KEYS) {
    if (!(k in raw)) continue;
    const v = raw[k];
    if (v === undefined) continue;
    if (partial) {
      if (v === "") continue;
      out[k] = v;
    } else {
      /** Omit nulls on create so PostgREST does not require columns that are absent on older DBs. */
      if (v === null) continue;
      if (v === "" && k !== "make" && k !== "model") continue;
      out[k] = v;
    }
  }
  // The market proof is written only by the Add vehicle form (BU-ENG-20), so it is handled here rather than
  // widening the shared CSV / pending-approve allowlist.
  for (const k of ["market", "market_source", "market_evidence"] as const) {
    if (!(k in raw)) continue;
    const v = raw[k];
    if (v === undefined) continue;
    if (partial) {
      if (v === "") continue;
      out[k] = v;
    } else {
      if (v === null || v === "") continue;
      out[k] = v;
    }
  }
  // Never trust client-supplied actor stamps; edge overwrites after pick.
  delete out.created_by;
  delete out.updated_by;
  return out;
}

async function enrichVehicleCatalogLinks(
  supabase: SupabaseClient,
  row: Record<string, unknown>,
  opts: { newCar?: boolean } = {},
): Promise<Record<string, unknown>> {
  const make = String(row.make ?? "").trim();
  const engineCode = String(row.engine_code ?? "").trim();
  const chassis = String(row.chassis_code ?? "").trim();
  // BU-ENG-35: a car whose book prints no model code still gets a family — the book's make and model, the same
  // maker + code lookup and insert `resolve_vehicle_catalog_links` does for a printed code. Without it the new car
  // has no family and the book can never be put on it. Only for a NEW car: a CSV update row that leaves the model
  // code out must never move an existing car into a new family.
  if (!chassis) {
    const model = String(row.model ?? "").trim();
    if (opts.newCar && !row.platform_id && make && model) {
      const familyId = await ensureBookModelFamily(supabase, make, model);
      if (familyId) row.platform_id = familyId;
    }
    if (!engineCode) return row;
    // No model code: the engine family is still resolved from the printed engine code, exactly as before.
    const { data: engineData, error: engineError } = await supabase.rpc("resolve_vehicle_catalog_links", {
      p_make: make,
      p_engine_code: engineCode,
      p_chassis_code: "",
    });
    if (!engineError && engineData != null && typeof engineData === "object") {
      const links = engineData as { engine_family_id?: string | null };
      if (!row.engine_family_id && links.engine_family_id) row.engine_family_id = links.engine_family_id;
    }
    return row;
  }
  const { data, error } = await supabase.rpc("resolve_vehicle_catalog_links", {
    p_make: make,
    p_engine_code: engineCode,
    p_chassis_code: chassis,
  });
  if (error || data == null || typeof data !== "object") return row;
  const links = data as { engine_family_id?: string | null; platform_id?: string | null };
  if (!row.engine_family_id && links.engine_family_id) row.engine_family_id = links.engine_family_id;
  if (!row.platform_id && links.platform_id) row.platform_id = links.platform_id;
  return row;
}

/** Must match client `VEHICLE_CATALOG_UNDO_BATCH_CONFIRM_PHRASE` — legacy, force undo removed (V-04). */
const VEHICLE_CATALOG_UNDO_BATCH_CONFIRM = "UNDO BATCH";

// POST /admin/vehicle-catalog
async function findCatalogByIdentity(
  supabase: SupabaseClient,
  payload: Record<string, unknown>,
): Promise<string | null> {
  const make = String(payload.make ?? "").trim();
  const start = Number(payload.production_start_year);
  if (!make || !Number.isFinite(start)) return null;
  const likeExact = (v: string) => v.replace(/[\\%_]/g, (m) => "\\" + m);
  const { data, error } = await supabase
    .from("vehicle_catalog")
    .select("id, make, model, trim_series, catalog_trim, chassis_code, engine_code, production_start_year, status, status_reason")
    .ilike("make", likeExact(make))
    .eq("production_start_year", start)
    .limit(500);
  if (error) throw error;
  const key = vehicleCatalogIdentityKey(payload);
  // A car a person hid may be added again. One a manual replaced, or that was joined to its twin, is still "already here".
  const hit = ((data ?? []) as Array<Record<string, unknown>>)
    .filter((r) => r.status !== "retired" || /^(placeholder_hidden|joined):/.test(String(r.status_reason ?? "")))
    .sort((a, b) => Number(a.status === "retired") - Number(b.status === "retired"))
    .find((r) => vehicleCatalogIdentityKey(r) === key);
  return hit ? String(hit.id) : null;
}

route.post("/make-server-37f42386/admin/vehicle-catalog/bulk", requireAuth(), async (c: any) => {
  const denied = assertVehicleCatalogAccess(c);
  if (denied) return denied;
  const limited = await assertCatalogWriteRateLimit(c);
  if (limited) return limited;
  try {
    const body = (await c.req.json()) as {
      import_batch_id?: string;
      rows?: Array<{ rowIndex?: number; id?: string; payload?: Record<string, unknown> }>;
      /** Rows without an ID that match an existing car (make, model, series, trim, chassis, engine, start year). Default skip. */
      on_existing?: CatalogImportOnExisting;
    };
    const onExisting: CatalogImportOnExisting = body.on_existing === "update" ? "update" : "skip";
    const seenKeys = new Map<string, string>();
    const importBatchId = String(body.import_batch_id ?? "").trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(importBatchId)) {
      return c.json({ error: "import_batch_id must be a UUID" }, 400);
    }
    const rows = Array.isArray(body.rows) ? body.rows : [];
    if (rows.length === 0) return c.json({ error: "rows required" }, 400);
    if (rows.length > VEHICLE_CATALOG_BULK_MAX_ROWS) {
      return c.json({ error: `Max ${VEHICLE_CATALOG_BULK_MAX_ROWS} rows per bulk request` }, 400);
    }

    const actorId = vehicleCatalogActorId(c);
    const results: Array<{
      rowIndex: number;
      ok: boolean;
      id?: string;
      action?: "created" | "updated" | "skipped";
      reason?: "already_in_database" | "duplicate_in_request";
      error?: string;
      item?: Record<string, unknown>;
    }> = [];

    for (const entry of rows) {
      const rowIndex = Number(entry.rowIndex ?? 0);
      const rawPayload = (entry.payload && typeof entry.payload === "object" ? entry.payload : {}) as Record<
        string,
        unknown
      >;
      let existingId = typeof entry.id === "string" ? entry.id.trim() : "";
      // Updates (by ID or by identity match) only write the cells the file actually fills.
      let payload = existingId ? catalogImportNonBlankPatch(rawPayload) : rawPayload;
      try {
        if (!existingId) {
          const key = vehicleCatalogIdentityKey(rawPayload);
          const dupInRequest = seenKeys.get(key);
          if (dupInRequest !== undefined) {
            results.push({ rowIndex, ok: true, action: "skipped", reason: "duplicate_in_request", id: dupInRequest || undefined });
            continue;
          }
          const match = await findCatalogByIdentity(supabase, rawPayload);
          seenKeys.set(key, match ?? "");
          if (match) {
            if (onExisting === "skip") {
              results.push({ rowIndex, ok: true, action: "skipped", reason: "already_in_database", id: match });
              continue;
            }
            existingId = match;
            payload = catalogImportNonBlankPatch(rawPayload);
          }
        }
        if (existingId) {
          const make = payload.make !== undefined ? String(payload.make ?? "").trim() : undefined;
          const model = payload.model !== undefined ? String(payload.model ?? "").trim() : undefined;
          const row = pickVehicleCatalogRow(
            {
              ...payload,
              ...(make !== undefined ? { make } : {}),
              ...(model !== undefined ? { model } : {}),
            },
            true,
          );
          stampCatalogProvenance(row, {
            userId: actorId,
            source: "csv_import",
            importBatchId,
            isCreate: false,
          });
          row.updated_at = new Date().toISOString();
          await enrichVehicleCatalogLinks(supabase, row);
          let upd: any = await supabase
            .from("vehicle_catalog")
            .update(row)
            .eq("id", existingId)
            .select(VEHICLE_CATALOG_SUPABASE_SELECT)
            .single();
          if (upd.error) throw upd.error;
          if (!upd.data) throw new Error("Not found");
          invalidateCatalogExistenceCache(existingId);
          await supabase.rpc("apply_vehicle_catalog_links", { p_vehicle_id: existingId });
          results.push({
            rowIndex,
            ok: true,
            id: existingId,
            action: "updated",
            item: catalogRowForApi(upd.data as Record<string, unknown>),
          });
        } else {
          const make = String(payload.make ?? "").trim();
          const model = String(payload.model ?? "").trim();
          const startNum = Number(payload.production_start_year);
          let endNum: number | null = null;
          if (
            payload.production_end_year !== undefined &&
            payload.production_end_year !== null &&
            payload.production_end_year !== ""
          ) {
            const e = Number(payload.production_end_year);
            if (!Number.isFinite(e) || e < 1900 || e > 2100) {
              throw new Error("production_end_year must be between 1900 and 2100, or omitted for ongoing");
            }
            endNum = e;
          }
          if (!make || !model || !Number.isFinite(startNum) || startNum < 1900 || startNum > 2100) {
            throw new Error("make, model, and production_start_year are required");
          }
          const spanErr = assertCatalogProductionSpan(startNum, endNum);
          if (spanErr) throw new Error(spanErr);
          const row = pickVehicleCatalogRow(
            {
              ...payload,
              make,
              model,
              production_start_year: startNum,
              production_end_year: endNum,
            },
            false,
          );
          stampCatalogProvenance(row, {
            userId: actorId,
            source: "csv_import",
            importBatchId,
            isCreate: true,
          });
          row.updated_at = new Date().toISOString();
          await enrichVehicleCatalogLinks(supabase, row);
          let ins: any = await supabase
            .from("vehicle_catalog")
            .insert(row)
            .select(VEHICLE_CATALOG_SUPABASE_SELECT)
            .single();
          if (ins.error && isLegacyVehicleCatalogYearNotNullError(ins.error)) {
            const legacyRow = insertRowForLegacyDb(row);
            legacyRow.updated_at = row.updated_at;
            ins = await supabase.from("vehicle_catalog").insert(legacyRow).select("*").single();
          }
          if (ins.error) throw ins.error;
          const id = String((ins.data as { id: string }).id);
          invalidateCatalogExistenceCache(id);
          await supabase.rpc("apply_vehicle_catalog_links", { p_vehicle_id: id });
          results.push({
            rowIndex,
            ok: true,
            id,
            action: "created",
            item: catalogRowForApi((ins.data ?? {}) as Record<string, unknown>),
          });
        }
      } catch (err: unknown) {
        results.push({
          rowIndex,
          ok: false,
          error: err instanceof Error ? err.message : (err && typeof err === "object" && "message" in err ? String((err as { message: unknown }).message) : String(err)),
        });
      }
    }

    return c.json({
      import_batch_id: importBatchId,
      results,
      created: results.filter((r) => r.ok && r.action === "created").length,
      updated: results.filter((r) => r.ok && r.action === "updated").length,
      skipped: results.filter((r) => r.ok && r.action === "skipped").length,
      failed: results.filter((r) => !r.ok).length,
    });
  } catch (e: any) {
    console.error("[vehicle-catalog] bulk:", e);
    return c.json({ error: e.message || "Failed to bulk upsert vehicle catalog" }, 500);
  }
});

// POST /admin/vehicle-catalog/undo-batch
route.post("/make-server-37f42386/admin/vehicle-catalog/undo-batch", requireAuth(), async (c: any) => {
  const denied = assertVehicleCatalogAccess(c);
  if (denied) return denied;
  const limited = await assertCatalogWriteRateLimit(c);
  if (limited) return limited;
  try {
    const body = (await c.req.json().catch(() => ({}))) as { import_batch_id?: string };
    const importBatchId = String(body.import_batch_id ?? "").trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(importBatchId)) {
      return c.json({ error: "import_batch_id must be a UUID" }, 400);
    }
    const { data: batchRows, error: qErr } = await supabase
      .from("vehicle_catalog")
      .select("id, import_batch_id, updated_at, created_at")
      .eq("import_batch_id", importBatchId);
    if (qErr) throw qErr;
    const rows = batchRows || [];
    if (rows.length === 0) {
      return c.json({ deleted: 0, retired: 0, kept_edited: 0, import_batch_id: importBatchId });
    }
    let deleted = 0;
    let retired = 0;
    let keptEdited = 0;
    const now = new Date().toISOString();
    for (const row of rows as Array<{ id: string; updated_at?: string; created_at?: string }>) {
      const id = String(row.id);
      const { data: revs } = await supabase
        .from("platform_revision")
        .select("id, created_at")
        .eq("entity_table", "vehicle_catalog")
        .eq("entity_id", id)
        .eq("import_batch_id", importBatchId)
        .order("created_at", { ascending: false })
        .limit(2);
      const revList = revs || [];
      if (revList.length > 1) {
        keptEdited += 1;
        continue;
      }
      const deps = await countCatalogDependencies(supabase, id);
      if (dependenciesBlockDelete(deps)) {
        const { error: rErr } = await supabase
          .from("vehicle_catalog")
          .update({ status: "retired", retired_at: now, updated_at: now })
          .eq("id", id);
        if (rErr) throw rErr;
        retired += 1;
        continue;
      }
      const { error: dErr } = await supabase.from("vehicle_catalog").delete().eq("id", id);
      if (dErr) {
        // The database keeps a car that anything still names: hide it instead.
        const { error: hErr } = await supabase
          .from("vehicle_catalog")
          .update({ status: "retired", status_reason: "import undone", retired_at: now, updated_at: now })
          .eq("id", id);
        if (hErr) throw hErr;
        retired += 1;
        continue;
      }
      deleted += 1;
    }
    invalidateCatalogExistenceCache();
    return c.json({
      deleted,
      retired,
      kept_edited: keptEdited,
      import_batch_id: importBatchId,
    });
  } catch (e: any) {
    console.error("[vehicle-catalog] undo-batch:", e);
    return c.json({ error: e.message || "Failed to undo import batch" }, 500);
  }
});

// POST /admin/vehicle-catalog
route.post("/make-server-37f42386/admin/vehicle-catalog", requireAuth(), async (c: any) => {
  const denied = assertVehicleCatalogAccess(c);
  if (denied) return denied;
  const limited = await assertCatalogWriteRateLimit(c);
  if (limited) return limited;
  try {
    const body = (await c.req.json()) as Record<string, unknown>;
    const make = String(body.make ?? "").trim();
    const model = String(body.model ?? "").trim();
    const startNum = Number(body.production_start_year);
    let endNum: number | null = null;
    if (body.production_end_year !== undefined && body.production_end_year !== null && body.production_end_year !== "") {
      const e = Number(body.production_end_year);
      if (!Number.isFinite(e) || e < 1900 || e > 2100) {
        return c.json({ error: "production_end_year must be between 1900 and 2100, or omitted for ongoing" }, 400);
      }
      endNum = e;
    }
    // BU-ENG-41: the build start may be missing. A car the owner adds from a book that prints no first edition (the
    // Crown FCEV's last pages have no text layer) is saved without one — the column is nullable, and inventing a year
    // would be a guess. Such a car can have no end date either.
    const startMissing =
      body.production_start_year === undefined || body.production_start_year === null || body.production_start_year === "";
    if (!make || !model) {
      return c.json({ error: "make, model, and production_start_year are required" }, 400);
    }
    if (!startMissing && (!Number.isFinite(startNum) || startNum < 1900 || startNum > 2100)) {
      return c.json({ error: "production_start_year must be between 1900 and 2100" }, 400);
    }
    if (startMissing && endNum != null) {
      return c.json({ error: "a car with no build start cannot have a production end" }, 400);
    }
    const spanErr = startMissing ? null : assertCatalogProductionSpan(startNum, endNum);
    if (spanErr) return c.json({ error: spanErr }, 400);
    const psm = parseOptionalProductionMonth(body.production_start_month, "production_start_month");
    if (!psm.ok) return c.json({ error: psm.error }, 400);
    const pem = parseOptionalProductionMonth(body.production_end_month, "production_end_month");
    if (!pem.ok) return c.json({ error: pem.error }, 400);
    if (endNum == null && pem.value != null) {
      return c.json({ error: "production_end_month must be empty when production is ongoing" }, 400);
    }
    const eiErr = validateEngineType(body.engine_type);
    if (eiErr) return c.json({ error: eiErr }, 400);
    const marketErr = validateCatalogMarket(body);
    if (marketErr) return c.json({ error: marketErr }, 400);
    const row = pickVehicleCatalogRow(
      {
        ...body,
        make,
        model,
        production_start_year: startMissing ? null : startNum,
        production_end_year: endNum,
        production_start_month: psm.value,
        production_end_month: pem.value,
      },
      false,
    );
    if (row.engine_type !== undefined && row.engine_type !== null && row.engine_type !== "") {
      row.engine_type = String(row.engine_type).trim();
    }
    if (row.market != null) row.market = String(row.market).trim().toUpperCase();
    if (row.market_source != null) row.market_source = String(row.market_source).trim();
    if (row.market_evidence != null) row.market_evidence = String(row.market_evidence).trim();
    if (row.market != null) {
      row.market_set_at = new Date().toISOString();
      row.market_set_by = vehicleCatalogActorId(c);
    }
    if (
      row.chassis_code != null &&
      row.chassis_code !== "" &&
      (row.generation_code == null || row.generation_code === "")
    ) {
      row.generation_code = row.chassis_code;
    }
    stampCatalogProvenance(row, {
      userId: vehicleCatalogActorId(c),
      source: "manual",
      isCreate: true,
    });
    row.updated_at = new Date().toISOString();
    await enrichVehicleCatalogLinks(supabase, row, { newCar: true });
    /**
     * Prefer PostgREST insert first so **new columns** (fuel economy, etc.) are applied whenever the
     * DB + schema cache include them. An older `edge_insert_vehicle_catalog_row` RPC on the project may
     * omit newer columns but still return success — that made NOTIFY useless because RPC ran first.
     * Keep RPC as fallback when insert fails (legacy `year`, stale cache, missing RPC-handled paths).
     */
    let ins: any = await supabase.from("vehicle_catalog").insert(row).select(VEHICLE_CATALOG_SUPABASE_SELECT).single();

    if (ins.error && isLegacyVehicleCatalogYearNotNullError(ins.error)) {
      const legacyRow = insertRowForLegacyDb(row);
      legacyRow.updated_at = row.updated_at;
      ins = await supabase.from("vehicle_catalog").insert(legacyRow).select("*").single();
    }

    // A second Create of the same car is a duplicate, not a failure: answer in the owner's words (BU-ENG-23), never the
    // raw "duplicate key value violates unique constraint idx_vehicle_catalog_variant_identity" the database sends.
    if (ins.error && String((ins.error as { code?: string }).code ?? "") === "23505") {
      return c.json({ error: "This car is already in your catalogue.", code: "ALREADY_IN_CATALOGUE" }, 409);
    }
    if (ins.error) throw ins.error;
    const item = catalogRowForApi((ins.data ?? {}) as Record<string, unknown>);
    const newId = String((ins.data as { id?: string })?.id ?? "");
    if (newId) {
      invalidateCatalogExistenceCache(newId);
      await supabase.rpc("apply_vehicle_catalog_links", { p_vehicle_id: newId });
    }
    return c.json({ item });
  } catch (e: any) {
    console.error("[vehicle-catalog] create:", e);
    return c.json({ error: e.message || "Failed to create vehicle catalog entry" }, 500);
  }
});

// PATCH /admin/vehicle-catalog/:id
route.patch("/make-server-37f42386/admin/vehicle-catalog/:id", requireAuth(), async (c: any) => {
  const denied = assertVehicleCatalogAccess(c);
  if (denied) return denied;
  const limited = await assertCatalogWriteRateLimit(c);
  if (limited) return limited;
  try {
    const id = c.req.param("id");
    const body = (await c.req.json()) as Record<string, unknown>;
    const expectedUpdatedAt =
      body.expected_updated_at ?? body.expectedUpdatedAt ?? body.updated_at ?? null;
    if (expectedUpdatedAt != null && expectedUpdatedAt !== "") {
      const { data: existing, error: exErr } = await supabase
        .from("vehicle_catalog")
        .select("updated_at")
        .eq("id", id)
        .maybeSingle();
      if (exErr) throw exErr;
      if (!existing) return c.json({ error: "Not found" }, 404);
      if (String(existing.updated_at) !== String(expectedUpdatedAt)) {
        return c.json(
          {
            error: "Record was updated elsewhere — refresh and try again",
            code: "STALE_WRITE",
          },
          409,
        );
      }
    }
    if (body.production_end_year === "") body.production_end_year = null;
    if (body.engine_type === "") body.engine_type = null;
    if (body.production_end_year === null || body.production_end_year === undefined) {
      if (body.production_end_month === "" || body.production_end_month === undefined) {
        body.production_end_month = null;
      }
    }
    const marketErr = validateCatalogMarket(body);
    if (marketErr) return c.json({ error: marketErr }, 400);
    const row = pickVehicleCatalogRow(body, true);
    if (row.market != null) row.market = String(row.market).trim().toUpperCase();
    if (row.market_source != null) row.market_source = String(row.market_source).trim();
    if (row.market_evidence != null) row.market_evidence = String(row.market_evidence).trim();
    if (row.market != null) {
      row.market_set_at = new Date().toISOString();
      row.market_set_by = vehicleCatalogActorId(c);
    }
    if (row.production_start_year !== undefined) {
      const y = Number(row.production_start_year);
      if (!Number.isFinite(y) || y < 1900 || y > 2100) {
        return c.json({ error: "production_start_year must be between 1900 and 2100" }, 400);
      }
      row.production_start_year = y;
    }
    if (row.production_end_year !== undefined) {
      if (row.production_end_year === null) {
        row.production_end_year = null;
      } else {
        const e = parseCatalogProductionEndYear(row.production_end_year);
        if (e === null) {
          return c.json({ error: "production_end_year must be between 1900 and 2100, or empty for ongoing" }, 400);
        }
        row.production_end_year = e;
      }
    }
    const startForCheck =
      row.production_start_year !== undefined
        ? Number(row.production_start_year)
        : undefined;
    const endForCheck =
      row.production_end_year === undefined
        ? undefined
        : row.production_end_year === null
          ? null
          : Number(row.production_end_year);
    if (startForCheck !== undefined && endForCheck !== undefined) {
      const spanErr = assertCatalogProductionSpan(startForCheck, endForCheck);
      if (spanErr) return c.json({ error: spanErr }, 400);
    }
    if (row.production_start_month !== undefined && row.production_start_month !== null) {
      const p = parseOptionalProductionMonth(row.production_start_month, "production_start_month");
      if (!p.ok) return c.json({ error: p.error }, 400);
      row.production_start_month = p.value;
    }
    if (row.production_end_month !== undefined && row.production_end_month !== null) {
      const p = parseOptionalProductionMonth(row.production_end_month, "production_end_month");
      if (!p.ok) return c.json({ error: p.error }, 400);
      row.production_end_month = p.value;
    }
    if (endForCheck === null && row.production_end_month !== undefined && row.production_end_month !== null) {
      return c.json({ error: "production_end_month must be empty when production is ongoing" }, 400);
    }
    if (body.engine_type !== undefined) {
      const eiErr = validateEngineType(body.engine_type);
      if (eiErr) return c.json({ error: eiErr }, 400);
    }
    if (row.engine_type !== undefined && row.engine_type !== null && row.engine_type !== "") {
      row.engine_type = String(row.engine_type).trim();
    }
    if (row.engine_code !== undefined && row.engine_code !== null) {
      row.engine_code = String(row.engine_code).trim() || null;
    }
    if (row.make !== undefined) row.make = String(row.make).trim();
    if (row.model !== undefined) row.model = String(row.model).trim();
    stampCatalogProvenance(row, {
      userId: vehicleCatalogActorId(c),
      isCreate: false,
    });
    row.updated_at = new Date().toISOString();
    const keys = Object.keys(row).filter((k) => k !== "updated_at" && k !== "updated_by");
    if (keys.length === 0) {
      return c.json({ error: "No fields to update" }, 400);
    }
    const catalogSelect =
      `${VEHICLE_CATALOG_SUPABASE_SELECT},powertrain,fuel,powertrain_status,powertrain_note,powertrain_last_confirmed_by,powertrain_last_confirmed_at`;
    let upd: any = await supabase.from("vehicle_catalog").update(row).eq("id", id).select(catalogSelect).single();
    if (upd.error && isLegacyVehicleCatalogYearNotNullError(upd.error)) {
      const legacyRow = patchRowForLegacyDb(row);
      legacyRow.updated_at = row.updated_at;
      upd = await supabase.from("vehicle_catalog").update(legacyRow).eq("id", id).select("*").single();
    }
    if (upd.error) throw upd.error;
    if (!upd.data) return c.json({ error: "Not found" }, 404);
    invalidateCatalogExistenceCache(id);
    await supabase.rpc("apply_vehicle_catalog_links", { p_vehicle_id: id });
    return c.json({ item: catalogRowForApi(upd.data as Record<string, unknown>) });
  } catch (e: any) {
    console.error("[vehicle-catalog] patch:", e);
    return c.json({ error: e.message || "Failed to update vehicle catalog entry" }, 500);
  }
});

// DELETE /admin/vehicle-catalog/:id
route.delete("/make-server-37f42386/admin/vehicle-catalog/:id", requireAuth(), async (c: any) => {
  const denied = assertVehicleCatalogAccess(c);
  if (denied) return denied;
  const limited = await assertCatalogWriteRateLimit(c);
  if (limited) return limited;
  try {
    const id = c.req.param("id");
    const { data: existing, error: loadErr } = await supabase
      .from("vehicle_catalog")
      .select("id, status")
      .eq("id", id)
      .maybeSingle();
    if (loadErr) throw loadErr;
    if (!existing) return c.json({ error: "Not found" }, 404);
    const status = String((existing as { status?: string }).status ?? "active");
    const { data: depRows, error: depErr } = await supabase.rpc("catalog_car_dependents", { p_id: id });
    if (depErr) throw depErr;
    const depTotal = (depRows || []).reduce(
      (sum: number, row: { row_count?: number }) => sum + Number(row.row_count ?? 0),
      0,
    );
    const now = new Date().toISOString();
    if (status === "draft" && depTotal === 0) {
      const { error } = await supabase.from("vehicle_catalog").delete().eq("id", id);
      if (error) throw error;
      invalidateCatalogExistenceCache(id);
      return c.json({ success: true, deleted: true });
    }
    // Hiding keeps every link, so a car with parts, specs or a fleet car behind it can be hidden too.
    const { data, error } = await supabase
      .from("vehicle_catalog")
      .update({ status: "retired", status_reason: "hidden by staff", retired_at: now, updated_at: now })
      .eq("id", id)
      .select("id, status")
      .maybeSingle();
    if (error) throw error;
    invalidateCatalogExistenceCache(id);
    return c.json({ success: true, retired: true, item: data });
  } catch (e: any) {
    console.error("[vehicle-catalog] delete:", e);
    return c.json({ error: e.message || "Failed to delete vehicle catalog entry" }, 500);
  }
});

const POWERTRAIN_CODES = new Set(["ice", "mhev", "hev", "phev", "erev", "bev", "fcev"]);
const FUEL_CODES = new Set(["petrol", "diesel", "cng", "hydrogen", "electric"]);

route.patch("/make-server-37f42386/admin/vehicle-catalog/:id/powertrain", requireAuth(), async (c: any) => {
  const denied = assertVehicleCatalogAccess(c);
  if (denied) return denied;
  const limited = await assertCatalogWriteRateLimit(c);
  if (limited) return limited;
  try {
    const id = c.req.param("id");
    const body = (await c.req.json()) as Record<string, unknown>;
    const powertrain = String(body.powertrain ?? "").trim();
    const fuel = String(body.fuel ?? "").trim();
    if (!POWERTRAIN_CODES.has(powertrain)) {
      return c.json({ error: "powertrain must be a known code." }, 400);
    }
    if (!FUEL_CODES.has(fuel)) {
      return c.json({ error: "fuel must be a known code." }, 400);
    }
    const actorId = vehicleCatalogActorId(c);
    const now = new Date().toISOString();
    const { data, error } = await supabase
      .from("vehicle_catalog")
      .update({
        powertrain,
        fuel,
        powertrain_status: "confirmed",
        powertrain_note: null,
        powertrain_last_confirmed_by: actorId,
        powertrain_last_confirmed_at: now,
        updated_at: now,
      })
      .eq("id", id)
      .select("id, make, model, powertrain, fuel, powertrain_status, powertrain_note, powertrain_last_confirmed_by, powertrain_last_confirmed_at")
      .maybeSingle();
    if (error) throw error;
    if (!data) return c.json({ error: "Not found" }, 404);
    invalidateCatalogExistenceCache(id);
    return c.json({ item: data });
  } catch (e: any) {
    console.error("[vehicle-catalog] powertrain patch:", e);
    return c.json({ error: e.message || "Failed to update powertrain" }, 500);
  }
});

route.get("/make-server-37f42386/admin/vehicle-catalog/powertrain-check", requireAuth(), async (c: any) => {
  const denied = assertVehicleCatalogAccess(c);
  if (denied) return denied;
  try {
    const { data, error } = await supabase
      .from("vehicle_catalog_live")
      .select(
        "id, make, model, production_start_year, production_end_year, fuel_type, engine_type, fuel_category, powertrain, fuel, powertrain_status, powertrain_note, powertrain_last_confirmed_by, powertrain_last_confirmed_at",
      )
      .eq("vehicle_class", "car")
      .eq("powertrain_status", "needs_check")
      .order("make")
      .order("model");
    if (error) throw error;
    type CheckRow = Record<string, unknown> & {
      disagreement: { fuelType: string; category: string } | null;
    };
    const items: CheckRow[] = ((data || []) as Record<string, unknown>[]).map((row) => {
      const fuelType = row.fuel_type != null ? String(row.fuel_type) : null;
      const fuelCategory = row.fuel_category != null ? String(row.fuel_category) : null;
      const disagreement =
        fuelType === "Hybrid(petrol)" && fuelCategory === "Gas"
          ? { fuelType, category: fuelCategory }
          : null;
      return {
        ...row,
        disagreement,
      };
    });
    items.sort((a, b) => {
      const ad = a.disagreement ? 0 : 1;
      const bd = b.disagreement ? 0 : 1;
      if (ad !== bd) return ad - bd;
      const makeCmp = String(a.make ?? "").localeCompare(String(b.make ?? ""));
      if (makeCmp !== 0) return makeCmp;
      return String(a.model ?? "").localeCompare(String(b.model ?? ""));
    });
    return c.json({ count: items.length, items });
  } catch (e: any) {
    console.error("[vehicle-catalog] powertrain-check:", e);
    return c.json({ error: e.message || "Failed to load powertrain check list" }, 500);
  }
});

route.get("/make-server-37f42386/admin/vehicle-catalog/powertrain-summary", requireAuth(), async (c: any) => {
  const denied = assertVehicleCatalogAccess(c);
  if (denied) return denied;
  try {
    // Count queries, not a row fetch: the API returns at most 1,000 rows (max_rows) and there are 2,679 models.
    const countWhere = async (col?: string, val?: string): Promise<number> => {
      let q = supabase
        .from("vehicle_catalog_live")
        .select("id", { count: "exact", head: true })
        .eq("vehicle_class", "car");
      if (col && val) q = q.eq(col, val);
      const { count, error } = await q;
      if (error) throw error;
      return count ?? 0;
    };
    const codes = [...POWERTRAIN_CODES];
    const [total, needsCheck, ...perCode] = await Promise.all([
      countWhere(),
      countWhere("powertrain_status", "needs_check"),
      ...codes.map((code) => countWhere("powertrain", code)),
    ]);
    const byPowertrain: Record<string, number> = {};
    codes.forEach((code, i) => {
      byPowertrain[code] = perCode[i];
    });
    return c.json({ total, needsCheck, byPowertrain });
  } catch (e: any) {
    console.error("[vehicle-catalog] powertrain-summary:", e);
    return c.json({ error: e.message || "Failed to load powertrain summary" }, 500);
  }
});
}
