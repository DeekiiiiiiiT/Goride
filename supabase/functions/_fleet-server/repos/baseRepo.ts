/**
 * Thin repository helpers for fleet.* tables (via public.fleet_* views for PostgREST).
 * Native SQL filters/pagination — never load an entire domain into memory.
 */
import { getServiceClient } from "../service_client.ts";
import { FLEET_DOMAINS, type FleetDomainDef, resolveDomain } from "../fleet_domains.ts";
import type { FleetDomain } from "../fleet_table_flags.ts";
import { isFleetReadTableEnabled } from "../fleet_table_flags.ts";
import { resolveFleetColumn } from "./fleet_column_map.ts";
import {
  isSharedCatalogueKind,
  isStrictOrgIsolationEnabled,
  sharedCatalogueKindForDomain,
} from "../org_scope_policy.ts";

export { resolveFleetColumn };

export function fleetDb() {
  return getServiceClient();
}

export function fleetTable(table: string): string {
  return `fleet_${table}`;
}

export function getDomainDef(domain: FleetDomain): FleetDomainDef {
  const d = FLEET_DOMAINS.find((x) => x.domain === domain);
  if (!d) throw new Error(`Unknown fleet domain: ${domain}`);
  return d;
}

/** Row → legacy KV-like value (prefer payload_json). */
export function rowToKvValue(row: Record<string, unknown>): Record<string, unknown> {
  const payload =
    row.payload_json && typeof row.payload_json === "object" && !Array.isArray(row.payload_json)
      ? { ...(row.payload_json as Record<string, unknown>) }
      : {};
  if (!payload.id && row.id) payload.id = row.id;
  if (!payload.organizationId && row.organization_id) payload.organizationId = row.organization_id;
  // Mirror typed columns into camelCase fields clients already read
  if (!payload.assignedVehicleId && row.assigned_vehicle_id) {
    payload.assignedVehicleId = row.assigned_vehicle_id;
  }
  if (!payload.vehicleId && row.vehicle_id) payload.vehicleId = row.vehicle_id;
  if (!payload.currentDriverId && row.current_driver_id) {
    payload.currentDriverId = row.current_driver_id;
  }
  // Vehicle custody SSOT columns → client camelCase (prefer typed when present)
  if (Object.prototype.hasOwnProperty.call(row, "custody_status") && row.custody_status != null) {
    payload.custodyStatus = row.custody_status;
  }
  if (Object.prototype.hasOwnProperty.call(row, "handed_over_at")) {
    payload.handedOverAt = row.handed_over_at;
  }
  if (Object.prototype.hasOwnProperty.call(row, "handed_over_by")) {
    payload.handedOverBy = row.handed_over_by;
  }
  if (Object.prototype.hasOwnProperty.call(row, "custody_confirmed_at")) {
    payload.custodyConfirmedAt = row.custody_confirmed_at;
  }
  if (Object.prototype.hasOwnProperty.call(row, "custody_confirmed_by")) {
    payload.custodyConfirmedBy = row.custody_confirmed_by;
  }
  if (payload.value == null && row.reading != null) payload.value = row.reading;
  if (payload.odometer == null && row.odometer != null) payload.odometer = row.odometer;
  if (!payload.driverId && row.driver_id) payload.driverId = row.driver_id;
  if (!payload.date && row.date) payload.date = row.date;
  // Toll rows carry attribution in the typed column; without mirroring it the
  // payload looks unattributed and every consumer falls back to plaza-name text.
  if (!payload.plazaId && row.plaza_id) payload.plazaId = row.plaza_id;
  if (!payload.weekStart && row.week_start) payload.weekStart = row.week_start;
  if (!payload.source && row.source) payload.source = row.source;
  if (!payload.referenceId && row.reference_id) payload.referenceId = row.reference_id;
  if (!payload.recordedAt && row.recorded_at) payload.recordedAt = row.recorded_at;
  if (payload.isVerified == null && row.is_verified != null) payload.isVerified = row.is_verified;
  if (payload.isVoided == null && row.is_voided != null) payload.isVoided = row.is_voided;
  if (payload.isAnomaly == null && row.is_anomaly != null) payload.isAnomaly = row.is_anomaly;
  if (payload.isHard == null && row.is_hard != null) payload.isHard = row.is_hard;
  if (!payload.transactionId && row.transaction_id) payload.transactionId = row.transaction_id;
  // Prefer typed SSOT over stale payload (toll filter/label parity — F-26 / Gate 2)
  if (Object.prototype.hasOwnProperty.call(row, "trip_id")) {
    payload.tripId = row.trip_id;
  } else if (!payload.tripId && row.trip_id) {
    payload.tripId = row.trip_id;
  }
  if (Object.prototype.hasOwnProperty.call(row, "is_reconciled")) {
    payload.isReconciled = row.is_reconciled;
  } else if (payload.isReconciled == null && row.is_reconciled != null) {
    payload.isReconciled = row.is_reconciled;
  }
  if (!payload.resolution && row.resolution) payload.resolution = row.resolution;
  if (!payload.paymentMethod && row.payment_method) payload.paymentMethod = row.payment_method;
  if (!payload.paymentSource && row.payment_source) payload.paymentSource = row.payment_source;
  // Typed columns the list screens show. Only fill gaps so a full payload_json row stays unchanged.
  if (!payload.platform && row.platform) payload.platform = row.platform;
  if (!payload.originApp && (row.origin_app === "roam_fleet" || row.origin_app === "roam_plug" || row.origin_app === "manual")) {
    payload.originApp = row.origin_app;
  }
  if (!payload.status && row.status) payload.status = row.status;
  if (payload.amount == null && row.amount != null) payload.amount = row.amount;
  if (!payload.category && row.category) payload.category = row.category;
  if (!payload.type && row.type) payload.type = row.type;
  // Typed service line wins over a stale payload. Payload still saying
  // "unattributed" hid charged personal tolls from the rideshare spend screen.
  if (row.service_line) {
    payload.serviceLine = row.service_line;
    payload.service_line = row.service_line;
  }
  if (row.service_line_source) {
    payload.serviceLineSource = row.service_line_source;
    payload.service_line_source = row.service_line_source;
  }
  if (payload.distance == null && row.distance != null) payload.distance = row.distance;
  if (payload.duration == null && row.duration != null) payload.duration = row.duration;
  if (payload.netToDriver == null && row.net_to_driver != null) payload.netToDriver = row.net_to_driver;
  if (typeof row.parish === "string" && row.parish) payload.parish = row.parish;
  if (typeof row.direction === "string" && row.direction) payload.direction = row.direction;
  if (Array.isArray(row.amenities) && row.amenities.length) payload.amenities = row.amenities;
  if (
    (typeof row.phone === "string" && row.phone) ||
    (typeof row.website === "string" && row.website)
  ) {
    const current = payload.contactInfo && typeof payload.contactInfo === "object" && !Array.isArray(payload.contactInfo)
      ? { ...(payload.contactInfo as Record<string, unknown>) }
      : {};
    if (typeof row.phone === "string" && row.phone) current.phone = row.phone;
    if (typeof row.website === "string" && row.website) current.website = row.website;
    payload.contactInfo = current;
  }
  return payload;
}

/** JSON keys pulled with PostgREST aliases (`tollCharges:payload_json->tollCharges`). */
const JSON_KEY_ALIASES = [
  "tollCharges",
  "dropoffTime",
  "requestTime",
  "startTime",
  "pickupTime",
  "tollRefundResolution",
  "description",
  "vendor",
  "time",
  "driverName",
  "vehiclePlate",
  "referenceNumber",
  "isReconciled",
  "resolution",
  "paymentMethod",
  "preUnlinkedTripId",
  "metadata",
  "quantity",
  "merchant",
  "odometerProofUrl",
  "receiptUrl",
  "entrySource",
  "matchedStationId",
  "payloadDate",
  "cashCollected",
] as const;

/** Fuel Review Queue list: typed columns plus the payload fields that screen shows. */
export const FUEL_QUEUE_TX_COLUMNS = [
  "id",
  "organization_id",
  "date",
  "driver_id",
  "vehicle_id",
  "trip_id",
  "type",
  "category",
  "amount",
  "status",
  "description:payload_json->description",
  "paymentMethod:payload_json->paymentMethod",
  "driverName:payload_json->driverName",
  "vehiclePlate:payload_json->vehiclePlate",
  "vendor:payload_json->vendor",
  "merchant:payload_json->merchant",
  "time:payload_json->time",
  "odometer:payload_json->odometer",
  "quantity:payload_json->quantity",
  "odometerProofUrl:payload_json->odometerProofUrl",
  "receiptUrl:payload_json->receiptUrl",
  "entrySource:payload_json->entrySource",
  "matchedStationId:payload_json->matchedStationId",
  "metadata:payload_json->metadata",
].join(",");

/** Matches the Review Queue predicates: fuel categories, plus manual fuel rows. */
export const FUEL_QUEUE_TX_OR =
  'category.in.("Fuel","Fuel Reimbursement","Fuel Reimbursement Credit"),type.eq.Fuel_Manual_Entry';

const FUEL_QUEUE_CATEGORIES = new Set([
  "Fuel",
  "Fuel Reimbursement",
  "Fuel Reimbursement Credit",
]);

export function isFuelQueueTransactionRow(row: { category?: unknown; type?: unknown }): boolean {
  return FUEL_QUEUE_CATEGORIES.has(String(row.category || "")) || String(row.type || "") === "Fuel_Manual_Entry";
}

/**
 * KV shape for list reads. When the select list omits payload_json, keep the
 * few JSON fields that were asked for by name. A full `select *` row is unchanged.
 */
export function shapeFleetRow(row: Record<string, unknown>): Record<string, unknown> {
  const shaped = rowToKvValue(row);
  for (const key of JSON_KEY_ALIASES) {
    if (shaped[key] == null && row[key] != null) shaped[key] = row[key];
  }
  // Narrow selects pull metadata by alias and have no payload blob. Drop photo data.
  // A full select * row still has payload_json, so its receipt stays intact.
  if (
    !row.payload_json &&
    shaped.metadata &&
    typeof shaped.metadata === "object" &&
    !Array.isArray(shaped.metadata) &&
    "receiptBase64" in (shaped.metadata as Record<string, unknown>)
  ) {
    delete (shaped.metadata as Record<string, unknown>).receiptBase64;
  }
  // trip_id column is the source of truth, including when it is null.
  if (!Object.prototype.hasOwnProperty.call(row, "trip_id") && shaped.tripId == null && row.tripId != null) {
    shaped.tripId = row.tripId;
  }
  const metaTripId = row.metaTripId;
  const metaPre = row.metaPreUnlinkedTripId;
  if ((metaTripId != null || metaPre != null) && (shaped.metadata == null || typeof shaped.metadata !== "object")) {
    shaped.metadata = {
      ...(metaTripId != null ? { tripId: metaTripId } : {}),
      ...(metaPre != null ? { preUnlinkedTripId: metaPre } : {}),
    };
  }
  return shaped;
}

export type FleetQueryFilter =
  | { op: "eq" | "neq" | "gte" | "gt" | "lte" | "lt"; col: string; value: unknown }
  | { op: "in"; col: string; value: unknown[] }
  | { op: "like" | "ilike"; col: string; value: string }
  | { op: "is"; col: string; value: null }
  | { op: "not"; col: string; operator: string; value: unknown }
  | { op: "or"; value: string }
  | { op: "orOrg"; orgId: string }; // exact company data; shared kinds keep unclaimed rows

export type FleetOrderSpec = { col: string; ascending?: boolean };

/** Default when callers omit order — newest first (N-04). */
export const QUERY_FLEET_DEFAULT_ORDER: FleetOrderSpec = { col: "updated_at", ascending: false };

export type FleetQueryOpts = {
  org?: string | null;
  dateFrom?: string | null;
  dateTo?: string | null; // inclusive YMD — converts to lt(nextDay)
  filters?: FleetQueryFilter[];
  eq?: Record<string, unknown>;
  in?: Record<string, unknown[]>;
  /** Primary sort (also used when `orders` is omitted). */
  order?: FleetOrderSpec;
  /** Multi-column sort; when set, takes precedence over `order`. */
  orders?: FleetOrderSpec[];
  limit?: number;
  offset?: number;
  /** When true, return exact count (and optionally head-only). */
  count?: boolean;
  head?: boolean;
  /** Return { key, value } rows instead of bare values. */
  withKeys?: boolean;
  /** Filter legacy_kv_id by this prefix (defaults to domain's first prefix). */
  legacyPrefix?: string;
  /** Next page after this (date, id). Skips OFFSET so a long driver history is not re-sorted. */
  keysetAfter?: { date: string; id: string };
  /**
   * PostgREST select list. Default `*` (full row, including payload_json).
   * List screens pass only the columns they show.
   */
  columns?: string;
};

export type FleetQueryResult = {
  data: Array<Record<string, unknown> | { key: string; value: Record<string, unknown> }>;
  count: number | null;
  error: Error | null;
};

function nextYmd(ymd: string): string {
  const [y, m, d] = ymd.slice(0, 10).split("-").map(Number);
  const next = new Date(y, (m || 1) - 1, (d || 1) + 1);
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-${String(
    next.getDate(),
  ).padStart(2, "0")}`;
}

function applyFilter(q: any, f: FleetQueryFilter, domain: FleetDomain): any {
  if (f.op === "or") {
    return q.or(f.value);
  }
  if (f.op === "orOrg") {
    const shared = isSharedCatalogueKind(sharedCatalogueKindForDomain(domain));
    const strict = isStrictOrgIsolationEnabled();
    if (strict && !shared) {
      // Strict company data: exact company stamp only.
      return q.eq("organization_id", f.orgId);
    }
    // Switch OFF (legacy main) or shared catalogue read: own + unclaimed rows.
    return q.or(
      `organization_id.eq.${f.orgId},organization_id.is.null,organization_id.eq.roam-default-org`,
    );
  }
  const col = resolveFleetColumn(f.col) ?? f.col;
  switch (f.op) {
    case "eq":
      return q.eq(col, f.value);
    case "neq":
      return q.neq(col, f.value);
    case "gte":
      return q.gte(col, f.value);
    case "gt":
      return q.gt(col, f.value);
    case "lte":
      return q.lte(col, f.value);
    case "lt":
      return q.lt(col, f.value);
    case "in":
      return q.in(col, f.value);
    case "like":
      return q.like(col, f.value);
    case "ilike":
      return q.ilike(col, f.value);
    case "is":
      return q.is(col, f.value);
    case "not": {
      // PostgREST: .not(column, operator, value) — e.g. not('platform', 'eq', 'Roam Rush')
      return q.not(col, f.operator, f.value);
    }
    default:
      throw new Error(`[queryFleet] unsupported filter op: ${(f as { op: string }).op}`);
  }
}

/**
 * Native filtered/paginated query against a fleet domain table.
 * Prefer this over any full-prefix load + JS filter.
 */
export async function queryFleet(
  domain: FleetDomain,
  opts: FleetQueryOpts = {},
): Promise<FleetQueryResult> {
  try {
    const def = getDomainDef(domain);
    const selectOpts = opts.count
      ? ({ count: "exact", head: !!opts.head } as const)
      : opts.head
        ? ({ count: "exact", head: true } as const)
        : undefined;
    let q: any = fleetDb().from(fleetTable(def.table)).select(opts.columns ?? "*", selectOpts);

    if (opts.legacyPrefix) {
      q = q.like("legacy_kv_id", `${opts.legacyPrefix}%`);
    }
    if (opts.org) {
      const shared = isSharedCatalogueKind(sharedCatalogueKindForDomain(domain));
      if (isStrictOrgIsolationEnabled() && shared) {
        q = q.or(
          `organization_id.eq.${opts.org},organization_id.is.null,organization_id.eq.roam-default-org`,
        );
      } else {
        q = q.eq("organization_id", opts.org);
      }
    }
    if (opts.dateFrom) {
      q = q.gte("date", String(opts.dateFrom).slice(0, 10));
    }
    if (opts.dateTo) {
      q = q.lt("date", nextYmd(String(opts.dateTo).slice(0, 10)));
    }
    if (opts.eq) {
      for (const [col, value] of Object.entries(opts.eq)) {
        const resolved = resolveFleetColumn(col) ?? col;
        q = q.eq(resolved, value);
      }
    }
    if (opts.in) {
      for (const [col, value] of Object.entries(opts.in)) {
        const resolved = resolveFleetColumn(col) ?? col;
        q = q.in(resolved, value);
      }
    }
    if (opts.filters?.length) {
      for (const f of opts.filters) q = applyFilter(q, f, domain);
    }

    const orderList: FleetOrderSpec[] =
      opts.orders && opts.orders.length > 0
        ? opts.orders
        : opts.order
          ? [opts.order]
          : [QUERY_FLEET_DEFAULT_ORDER];
    const orders = opts.keysetAfter && !orderList.some((o) => o.col === "id")
      ? [...orderList, { col: "id", ascending: true }]
      : orderList;
    for (const o of orders) {
      const orderCol = resolveFleetColumn(o.col) ?? o.col;
      // Explicit false stays DESC; only ascending === true sorts ASC (N-04)
      q = q.order(orderCol, { ascending: o.ascending === true });
    }

    if (opts.keysetAfter?.date && opts.keysetAfter?.id) {
      const d = String(opts.keysetAfter.date).slice(0, 10);
      const id = String(opts.keysetAfter.id).replace(/,/g, "");
      q = q.or(`date.gt.${d},and(date.eq.${d},id.gt.${id})`);
      q = q.limit(opts.limit ?? 1000);
    } else if (opts.offset != null || opts.limit != null) {
      const from = opts.offset ?? 0;
      const to = from + (opts.limit ?? 1000) - 1;
      q = q.range(from, to);
    } else if (!opts.head) {
      // Safety cap — never silently pull unbounded tables into memory
      q = q.limit(5000);
    }

    const { data, error, count } = await q;
    if (error) return { data: [], count: null, error: new Error(error.message) };

    if (opts.head) {
      return { data: [], count: count ?? 0, error: null };
    }

    const rows = (data || []) as Record<string, unknown>[];
    if (opts.withKeys) {
      return {
        data: rows.map((r) => ({
          key: String(r.legacy_kv_id || `${def.prefixes[0]}${r.id}`),
          value: shapeFleetRow(r),
        })),
        count: count ?? null,
        error: null,
      };
    }
    return {
      data: rows.map((r) => shapeFleetRow(r)),
      count: count ?? null,
      error: null,
    };
  } catch (e) {
    return {
      data: [],
      count: null,
      error: e instanceof Error ? e : new Error(String(e)),
    };
  }
}

/** All rows for a batch_id (paged under the hood, returns KV values). */
export async function listByBatch(
  domain: FleetDomain,
  batchId: string,
  opts?: { withKeys?: boolean; limit?: number },
): Promise<Array<Record<string, unknown> | { key: string; value: Record<string, unknown> }>> {
  const PAGE = 1000;
  const out: Array<Record<string, unknown> | { key: string; value: Record<string, unknown> }> = [];
  let offset = 0;
  const max = opts?.limit ?? 50000;
  while (offset < max) {
    const res = await queryFleet(domain, {
      eq: { batch_id: batchId },
      order: { col: "legacy_kv_id", ascending: true },
      limit: Math.min(PAGE, max - offset),
      offset,
      withKeys: opts?.withKeys,
    });
    if (res.error) throw res.error;
    out.push(...res.data);
    if (res.data.length < PAGE) break;
    offset += PAGE;
  }
  return out;
}

/** Exact count with optional filters (head-only). */
export async function countBy(
  domain: FleetDomain,
  opts: Omit<FleetQueryOpts, "head" | "count" | "limit" | "offset" | "withKeys"> = {},
): Promise<number> {
  const res = await queryFleet(domain, { ...opts, head: true, count: true, limit: 1 });
  if (res.error) throw res.error;
  return res.count ?? 0;
}

/**
 * Page through matching rows without loading unbound memory in callers that must stream.
 * Yields KV-shaped values (or {key,value} when withKeys).
 */
export async function* iterateFleet(
  domain: FleetDomain,
  opts: Omit<FleetQueryOpts, "limit" | "offset" | "head"> = {},
): AsyncGenerator<Record<string, unknown> | { key: string; value: Record<string, unknown> }> {
  const PAGE = 1000;
  const dateAsc = opts.order?.col === "date" && opts.order.ascending === true && !opts.orders?.length;
  if (!dateAsc) {
    let offset = 0;
    for (;;) {
      const res = await queryFleet(domain, { ...opts, limit: PAGE, offset });
      if (res.error) throw res.error;
      for (const row of res.data) yield row;
      if (res.data.length < PAGE) break;
      offset += PAGE;
    }
    return;
  }

  let after: { date: string; id: string } | undefined;
  for (let guard = 0; guard < 200; guard++) {
    const res = await queryFleet(domain, {
      ...opts,
      limit: PAGE,
      keysetAfter: after,
      orders: [
        { col: "date", ascending: true },
        { col: "id", ascending: true },
      ],
    });
    if (res.error) throw res.error;
    for (const row of res.data) yield row;
    if (res.data.length < PAGE) break;
    const last = res.data[res.data.length - 1] as Record<string, unknown>;
    const date = String(last.date || "").slice(0, 10);
    const id = String(last.id || "");
    if (!date || !id || (after && after.date === date && after.id === id)) break;
    after = { date, id };
  }
}

/** Resolve domain from a KV prefix like `trip:` / `fuel_entry:`. */
export function domainForPrefix(prefix: string): FleetDomainDef | null {
  const exact = FLEET_DOMAINS.find((d) => d.prefixes.some((p) => p === prefix || p === `${prefix}`));
  if (exact) return exact;
  const withColon = prefix.endsWith(":") ? prefix : `${prefix}:`;
  return (
    FLEET_DOMAINS.find((d) => d.prefixes.some((p) => p === withColon)) ||
    FLEET_DOMAINS.find((d) => d.prefixes.some((p) => withColon.startsWith(p) || p.startsWith(withColon))) ||
    null
  );
}

export async function listByOrg(
  domain: FleetDomain,
  organizationId: string | null | undefined,
  opts?: { limit?: number },
): Promise<Record<string, unknown>[]> {
  const res = await queryFleet(domain, {
    org: organizationId || undefined,
    order: { col: "updated_at", ascending: false },
    limit: opts?.limit ?? 5000,
  });
  if (res.error) throw res.error;
  return res.data as Record<string, unknown>[];
}

export async function getById(
  domain: FleetDomain,
  id: string,
): Promise<Record<string, unknown> | null> {
  const def = getDomainDef(domain);
  const { data, error } = await fleetDb().from(fleetTable(def.table)).select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  return rowToKvValue(data as Record<string, unknown>);
}

export async function countTable(domain: FleetDomain, organizationId?: string | null): Promise<number> {
  return countBy(domain, organizationId ? { org: organizationId } : {});
}

export async function getByLegacyKvId(
  domain: FleetDomain,
  legacyKvId: string,
): Promise<Record<string, unknown> | null> {
  const def = getDomainDef(domain);
  const { data, error } = await fleetDb()
    .from(fleetTable(def.table))
    .select("*")
    .eq("legacy_kv_id", legacyKvId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) {
    const id = legacyKvId.includes(":") ? legacyKvId.slice(legacyKvId.indexOf(":") + 1) : legacyKvId;
    return getById(domain, id);
  }
  return rowToKvValue(data as Record<string, unknown>);
}

/** Page through an entire fleet table as KV-shaped values. Prefer filtered helpers. */
export async function listAll(domain: FleetDomain): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  for await (const row of iterateFleet(domain, { order: { col: "legacy_kv_id", ascending: true } })) {
    out.push(row as Record<string, unknown>);
  }
  return out;
}

export function shouldReadTable(domain: FleetDomain): boolean {
  return isFleetReadTableEnabled(domain);
}

/** Convenience: domain from a concrete key. */
export function domainForKey(key: string): FleetDomainDef | null {
  return resolveDomain(key);
}
