/**
 * Organization Scoping Helpers — Roam Fleet
 *
 * Provides utility functions for stamping records with organizationId on write
 * and filtering records by organizationId on read.
 *
 * Created: Phase 7 of the RBAC rollout (see /solution.md).
 * Updated: Phase 0 of Fleet Data Isolation - Added logging and strict mode support.
 *
 * SAFETY RULES (Legacy Mode - feature flags OFF):
 * - If a record has no organizationId (pre-backfill), it is INCLUDED on read
 *   (graceful fallback during transition).
 * - A caller with no organizationId gets nothing, unless they are platform staff.
 * - A platform role with no fleet selected can see every organization.
 *   A platform role that belongs to a fleet stays on that fleet.
 *
 * STRICT MODE (feature flags ON):
 * - Records without organizationId are EXCLUDED from fleet views
 * - Users without organizationId get empty results (not all records)
 * - Platform roles still bypass filtering
 */

import type { Context } from "npm:hono@4.3.11";
import type { RbacUser, Role } from "./rbac_middleware.ts";
import { PLATFORM_RESOLVED_ROLES } from "./rbac_middleware.ts";
import * as filterStatsCache from "./memory_cache.ts";
import {
  ensureStrictOrgIsolationForContext,
  isSharedCatalogueKind,
  isStampedCompanyValue,
  isStrictOrgIsolationEnabled,
  strictOrgIsolationForContext,
  type SharedCatalogueKind,
} from "./org_scope_policy.ts";

// Platform roles that bypass org scoping (they see all orgs) — SoT: rbac_middleware
const PLATFORM_ROLES: Set<Role> = new Set(PLATFORM_RESOLVED_ROLES);

// Logging configuration
const LOG_FILTER_STATS = true;  // Enable detailed filter logging
const LOG_SAMPLE_RATE = 0.1;    // Log 10% of requests to avoid noise

/**
 * Filter statistics for monitoring and debugging.
 */
export interface FilterStats {
  endpoint?: string;
  inputCount: number;
  outputCount: number;
  removedCount: number;
  orgId: string | null;
  userId: string | null;
  role: string | null;
  removedByReason: {
    noOrgId: number;
    legacyPlaceholder: number;
    orgMismatch: number;
    productLineMismatch: number;
  };
  timestamp: string;
  durationMs: number;
}

/**
 * Early imports / manual trips used this string instead of a real fleet UUID.
 * Must be treated like "no org" for reads so filterByOrg does not hide all rows
 * when the fleet user has a real organizationId (UUID).
 */
const LEGACY_ORG_PLACEHOLDER = "roam-default-org";

/** True if stored organizationId should be visible to any fleet-scoped reader. */
export function isLegacyOrgPlaceholder(organizationId: unknown): boolean {
  if (organizationId == null || organizationId === "") return false;
  return String(organizationId).trim().toLowerCase() === LEGACY_ORG_PLACEHOLDER;
}

export type OrgRecordScopeOptions = {
  /** Shared/catalogue kind for read access. Omit for company-only data. */
  kind?: SharedCatalogueKind | string | null;
  /** True for edit/delete checks: shared unstamped records need platform staff. */
  forWrite?: boolean;
  /** Override the cached switch (unit tests only). */
  strict?: boolean;
};

/**
 * filterByOrg's rule for one record, usable without a request (e.g. the parts-sourcing drain):
 * - Switch OFF: legacy main rule (missing / placeholder visible to all).
 * - Switch ON: company data needs the caller's exact stamp; shared catalogue
 *   records without a company are readable by every company. A write check
 *   refuses an unstamped shared record (the route must allow platform staff).
 */
export function recordVisibleToOrg(
  r: Record<string, unknown>,
  orgId: string,
  options?: OrgRecordScopeOptions,
): boolean {
  const strict = options?.strict ?? isStrictOrgIsolationEnabled();
  if (!strict) {
    if (!r.organizationId) return true;
    if (isLegacyOrgPlaceholder(r.organizationId)) return true;
    return r.organizationId === orgId;
  }
  const wanted = String(orgId || "").trim();
  if (!wanted) return false;
  const stamped = r.organizationId;
  if (isStampedCompanyValue(stamped)) return String(stamped).trim() === wanted;
  if (options?.forWrite) return false;
  return isSharedCatalogueKind(options?.kind);
}

/** True for platform roles (including catalogue editors) that may manage shared catalogue records. */
export function isPlatformCatalogueEditor(c: Context): boolean {
  const user = c.get("rbacUser") as RbacUser | undefined;
  if (!user) return false;
  return (
    PLATFORM_ROLES.has(user.resolvedRole) ||
    user.resolvedRole === "platform_catalog_editor" ||
    user.rawRole === "superadmin"
  );
}

/**
 * Extract the organizationId from the Hono context (set by requireAuth()).
 * Returns null if not available (anon passthrough or platform roles).
 */
export function getOrgId(c: Context): string | null {
  const user = c.get('rbacUser') as RbacUser | undefined;
  if (!user) return null;
  // Keep a platform owner inside the fleet on their account. Seeing every
  // fleet is only for a platform login that has no fleet selected.
  if (user.organizationId) return user.organizationId;
  return null;
}

/**
 * True only for Roam staff with no company selected: the one caller allowed to see every company.
 * Having no company is never enough on its own.
 */
export function seesEveryCompany(c: Context): boolean {
  const user = c.get("rbacUser") as RbacUser | undefined | null;
  if (!user || user.organizationId) return false;
  return isPlatformCatalogueEditor(c);
}

/**
 * Stamp a record with the current user's organizationId before writing to KV.
 * If the user is anon passthrough (no orgId), the record is left untouched
 * so we don't corrupt existing data.
 *
 * Usage: `await kv.set(key, stampOrg(record, c));`
 */
export function stampOrg<T extends Record<string, unknown>>(
  record: T,
  c: Context,
): T {
  const orgId = getOrgId(c);
  if (!orgId) {
    // Platform roles intentionally skip stamping; warn when a fleet user lacks org
    const user = c.get("rbacUser") as RbacUser | undefined;
    if (user && !PLATFORM_ROLES.has(user.resolvedRole)) {
      console.warn(
        `[stampOrg] Called without orgId for non-platform user userId=${user.userId} role=${user.resolvedRole}`,
      );
    }
    return record; // anon passthrough or platform role — don't stamp
  }
  return { ...record, organizationId: orgId };
}

/**
 * Post-stamp sanity check: log error if organizationId is still missing.
 * Does not throw — callers decide whether to abort.
 */
export function assertStampedOrg(
  record: Record<string, unknown>,
  contextLabel: string,
): void {
  const org = record.organizationId;
  if (org == null || org === "") {
    console.error(
      `[assertStampedOrg] Record lacks organizationId after stamp (${contextLabel})`,
    );
  }
}

/**
 * Stamp org on write paths that must always have an org context.
 * Throws if getOrgId(c) is null (platform/anon must not use this helper).
 */
export function stampOrgRequired<T extends Record<string, unknown>>(
  record: T,
  c: Context,
): T {
  const orgId = getOrgId(c);
  if (!orgId) {
    const user = c.get("rbacUser") as RbacUser | undefined;
    throw new Error(
      `[stampOrgRequired] organizationId required but missing (userId=${user?.userId ?? "unknown"} role=${user?.resolvedRole ?? "unknown"})`,
    );
  }
  return { ...record, organizationId: orgId };
}

/**
 * Filter an array of records to only those belonging to the current user's org.
 *
 * Company rule:
 * - A caller with a company sees only records stamped with that same company.
 * - Records with no organizationId or the legacy placeholder are refused.
 * - Platform staff with no fleet selected see everything. Anyone else with no company sees nothing.
 *
 * Usage: `const scoped = filterByOrg(allRecords, c);`
 *
 * When you only have an organization id (cron / seal / rebuild), use
 * {@link filterRecordsByOrganizationId} instead — this function requires Hono Context.
 */
export function filterRecordsByOrganizationId<T extends Record<string, unknown>>(
  records: T[],
  orgId: string | null | undefined,
  options?: OrgRecordScopeOptions,
): T[] {
  const id = String(orgId || "").trim();
  if (!id) return [];
  return records.filter((r) => {
    // Older rows may carry the company as orgId / org_id instead of organizationId.
    const rid = r.organizationId ?? r.orgId ?? r.org_id;
    return recordVisibleToOrg({ ...r, organizationId: rid }, id, options);
  });
}

export function filterByOrg<T extends Record<string, unknown>>(
  records: T[],
  c: Context,
  options?: { endpoint?: string; logStats?: boolean; kind?: SharedCatalogueKind | string | null; forWrite?: boolean }
): T[] {
  const startTime = Date.now();
  const rbacUser = c.get('rbacUser') as RbacUser | undefined;
  const orgId = getOrgId(c);
  const strict = strictOrgIsolationForContext(c);

  // Initialize stats tracking
  const stats: FilterStats = {
    endpoint: options?.endpoint,
    inputCount: records.length,
    outputCount: 0,
    removedCount: 0,
    orgId,
    userId: rbacUser?.userId || null,
    role: rbacUser?.resolvedRole || null,
    removedByReason: {
      noOrgId: 0,
      legacyPlaceholder: 0,
      orgMismatch: 0,
      productLineMismatch: 0,
    },
    timestamp: new Date().toISOString(),
    durationMs: 0,
  };

  let result: T[];

  if (!orgId) {
    // No company: Roam staff see all, anyone else sees nothing
    result = seesEveryCompany(c) ? records : [];
    stats.outputCount = result.length;
    stats.removedCount = records.length - result.length;
  } else {
    result = records.filter((r) => {
      if (!strict) {
        if (!r.organizationId) {
          stats.removedByReason.noOrgId++;
          return true;
        }
        if (isLegacyOrgPlaceholder(r.organizationId)) {
          stats.removedByReason.legacyPlaceholder++;
          return true;
        }
        if (r.organizationId === orgId) return true;
        stats.removedByReason.orgMismatch++;
        return false;
      }
      if (recordVisibleToOrg(r, orgId, { kind: options?.kind, forWrite: options?.forWrite, strict: true })) {
        return true;
      }
      // Record belongs to different org - exclude
      if (!r.organizationId) stats.removedByReason.noOrgId++;
      else if (isLegacyOrgPlaceholder(r.organizationId)) stats.removedByReason.legacyPlaceholder++;
      else stats.removedByReason.orgMismatch++;
      return false;
    });
    stats.outputCount = result.length;
    stats.removedCount = records.length - result.length;
  }

  stats.durationMs = Date.now() - startTime;

  // Log stats based on sample rate or if explicitly requested
  if (options?.logStats || (LOG_FILTER_STATS && Math.random() < LOG_SAMPLE_RATE)) {
    logFilterStats(stats);
  }

  return result;
}

/**
 * Log filter statistics for monitoring.
 */
function logFilterStats(stats: FilterStats): void {
  const summary = `[filterByOrg] ${stats.endpoint || 'unknown'}: ${stats.inputCount} -> ${stats.outputCount} records (removed: ${stats.removedCount}) for org=${stats.orgId || 'null'} role=${stats.role || 'unknown'} in ${stats.durationMs}ms`;
  
  if (stats.removedCount > 0) {
    console.log(summary, {
      removedByReason: stats.removedByReason,
    });
  } else if (stats.inputCount > 100) {
    // Log large unfiltered responses for awareness
    console.log(summary);
  }

  // Cache stats for admin dashboard
  const cacheKey = `filter_stats:${stats.timestamp.split('T')[0]}:${stats.endpoint || 'unknown'}`;
  try {
    filterStatsCache.filterStatsCache.set(cacheKey, stats, 60 * 60 * 1000); // 1 hour
  } catch {
    // Non-critical - ignore cache errors
  }
}

/**
 * Check if a single record belongs to the current user's org.
 * A caller with a company needs an exact company stamp. Platform staff with no fleet
 * selected may reach any record; anyone else with no company may reach none.
 */
export function belongsToOrg(
  record: Record<string, unknown> | null | undefined,
  c: Context,
  options?: OrgRecordScopeOptions,
): boolean {
  if (!record) return false;
  const strict = strictOrgIsolationForContext(c);
  const orgId = getOrgId(c);
  if (!orgId) return seesEveryCompany(c);
  if (!strict) return recordVisibleToOrg(record, orgId, { strict: false });
  const stamped = record.organizationId;
  if (isStampedCompanyValue(stamped)) {
    return String(stamped).trim() === String(orgId).trim();
  }
  if (options?.kind && isSharedCatalogueKind(options.kind)) {
    if (options.forWrite) return isPlatformCatalogueEditor(c);
    return true;
  }
  return false;
}

// ═══════════════════════════════════════════════════════════════════════════
// STRICT MODE FUNCTIONS (Phase 0-3 of Fleet Data Isolation)
// These functions enforce proper tenant isolation without legacy fallbacks.
// ═══════════════════════════════════════════════════════════════════════════

/**
 * STRICT filter: Only return records that explicitly match the user's org.
 * 
 * A company caller sees only exact own-company records; a platform caller with
 * no company selected stays unscoped and sees everything.
 */
export function filterByOrgStrict<T extends Record<string, unknown>>(
  records: T[],
  c: Context,
  options?: { endpoint?: string; logStats?: boolean; kind?: SharedCatalogueKind | string | null; forWrite?: boolean }
): T[] {
  const startTime = Date.now();
  const rbacUser = c.get('rbacUser') as RbacUser | undefined;

  const orgId = getOrgId(c);
  const newStrict = strictOrgIsolationForContext(c);
  const platform = Boolean(rbacUser && PLATFORM_ROLES.has(rbacUser.resolvedRole));

  if (!newStrict) {
    // Switch OFF: exact legacy main behaviour (platform roles bypass org scoping).
    if (platform) return records;
  } else {
    // Switch ON: platform with no company is unscoped; inside a company it is scoped.
    if (platform && !orgId) return records;
  }

  // Initialize stats tracking
  const stats: FilterStats = {
    endpoint: options?.endpoint,
    inputCount: records.length,
    outputCount: 0,
    removedCount: 0,
    orgId,
    userId: rbacUser?.userId || null,
    role: rbacUser?.resolvedRole || null,
    removedByReason: {
      noOrgId: 0,
      legacyPlaceholder: 0,
      orgMismatch: 0,
      productLineMismatch: 0,
    },
    timestamp: new Date().toISOString(),
    durationMs: 0,
  };

  // STRICT: No org context = empty result (not all records)
  if (!orgId) {
    console.warn(`[filterByOrgStrict] No org context for user ${rbacUser?.userId || 'unknown'} (role: ${rbacUser?.resolvedRole || 'unknown'}) - returning empty array`);
    stats.outputCount = 0;
    stats.removedCount = records.length;
    stats.durationMs = Date.now() - startTime;
    logFilterStats(stats);
    return [];
  }

  // STRICT: exact org match, or shared catalogue read when the new switch is ON
  const result = records.filter((r) => {
    if (newStrict && recordVisibleToOrg(r, orgId, {
      kind: options?.kind,
      forWrite: options?.forWrite,
      strict: true,
    })) {
      return true;
    }
    if (!r.organizationId) {
      stats.removedByReason.noOrgId++;
      return false;
    }
    if (isLegacyOrgPlaceholder(r.organizationId)) {
      stats.removedByReason.legacyPlaceholder++;
      return false;
    }
    if (r.organizationId === orgId) {
      return true;
    }
    // Record belongs to different org - exclude
    stats.removedByReason.orgMismatch++;
    return false;
  });

  stats.outputCount = result.length;
  stats.removedCount = records.length - result.length;
  stats.durationMs = Date.now() - startTime;

  // Always log strict filter results for monitoring during rollout
  logFilterStats(stats);

  return result;
}

/**
 * Feature-flag controlled filter.
 * Uses strict mode when feature flag is enabled, legacy mode otherwise.
 * 
 * This is the PRIMARY filter function to use during the rollout period.
 * After stable rollout, this can be replaced with filterByOrgStrict directly.
 */
export async function filterByOrgSafe<T extends Record<string, unknown>>(
  records: T[],
  c: Context,
  options?: { endpoint?: string; kind?: SharedCatalogueKind | string | null; forWrite?: boolean }
): Promise<T[]> {
  const newStrict = await ensureStrictOrgIsolationForContext(c);
  if (newStrict) {
    return filterByOrg(records, c, { ...options, endpoint: options?.endpoint, logStats: true });
  }

  // Import feature flags dynamically to avoid circular dependency
  const { isFeatureEnabled, FEATURE_FLAGS } = await import("./feature_flags.ts");

  const orgId = getOrgId(c);
  const useStrict = await isFeatureEnabled(FEATURE_FLAGS.STRICT_ORG_FILTER, orgId);

  if (useStrict) {
    return filterByOrgStrict(records, c, { ...options, logStats: true });
  }

  return filterByOrg(records, c, options);
}

/**
 * STRICT check if a single record belongs to the current user's org.
 * Returns false for records without organizationId (unlike legacy belongsToOrg).
 */
export function belongsToOrgStrict(
  record: Record<string, unknown> | null | undefined,
  c: Context,
  options?: OrgRecordScopeOptions,
): boolean {
  if (!record) return false;

  const rbacUser = c.get('rbacUser') as RbacUser | undefined;
  const orgId = getOrgId(c);
  const newStrict = strictOrgIsolationForContext(c);
  const platform = Boolean(rbacUser && PLATFORM_ROLES.has(rbacUser.resolvedRole));

  if (!newStrict) {
    // Switch OFF: exact legacy main behaviour (platform roles bypass org scoping).
    if (platform) return true;
  } else {
    // Switch ON: platform with no company is unscoped; inside a company it is scoped.
    if (platform && !orgId) return true;
  }

  // STRICT: no org context = no access
  if (!orgId) return false;
  const stamped = record.organizationId;
  if (isStampedCompanyValue(stamped)) {
    return String(stamped).trim() === String(orgId).trim();
  }
  if (newStrict && options?.kind && isSharedCatalogueKind(options.kind)) {
    if (options.forWrite) return isPlatformCatalogueEditor(c);
    return true;
  }
  return false;
}

/**
 * Feature-flag controlled single-record check.
 */
export async function belongsToOrgSafe(
  record: Record<string, unknown> | null | undefined,
  c: Context,
  options?: OrgRecordScopeOptions,
): Promise<boolean> {
  const newStrict = await ensureStrictOrgIsolationForContext(c);
  if (newStrict) return belongsToOrg(record, c, options);

  const { isFeatureEnabled, FEATURE_FLAGS } = await import("./feature_flags.ts");

  const orgId = getOrgId(c);
  const useStrict = await isFeatureEnabled(FEATURE_FLAGS.STRICT_ORG_FILTER, orgId);

  if (useStrict) {
    return belongsToOrgStrict(record, c, options);
  }

  return belongsToOrg(record, c, options);
}

/**
 * Get aggregated filter statistics for monitoring dashboard.
 */
export function getFilterStatsFromCache(): FilterStats[] {
  const stats: FilterStats[] = [];
  // This would need implementation with proper cache enumeration
  // For now, stats are logged and can be viewed in logs
  return stats;
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 4: Combined Org + Product Line Filtering
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Combined filter: Organization + Product Line.
 * 
 * Applies both org filtering (via filterByOrgSafe) and product line filtering
 * (via filterByProductLineSafe) based on feature flags.
 * 
 * This is the preferred filter for fleet data endpoints.
 */
export async function filterByOrgAndProduct<T extends Record<string, unknown>>(
  records: T[],
  c: Context,
  options?: { endpoint?: string }
): Promise<T[]> {
  // First, filter by organization
  const orgFiltered = await filterByOrgSafe(records, c, options);

  // Then, filter by product line (if feature flag enabled)
  const { filterByProductLineSafe } = await import("./product_line.ts");
  const filtered = await filterByProductLineSafe(orgFiltered, c);

  return filtered;
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 4: Enhanced Record Stamping
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Stamp a record with organizationId AND productLine before writing.
 * 
 * This replaces the old stampOrg() for new data writes.
 * Ensures both org scoping and product line separation are captured.
 * 
 * Usage: `await kv.set(key, stampRecord(record, c));`
 */
export function stampRecord<T extends Record<string, unknown>>(
  record: T,
  c: Context,
): T {
  const orgId = getOrgId(c);
  
  // Import resolveProductLine synchronously is not possible, so we do it via the header directly
  const productLineHeader = c.req.header("X-Roam-Product-Line")?.trim().toLowerCase();
  const origin = c.req.header("Origin")?.toLowerCase() || "";
  const referer = c.req.header("Referer")?.toLowerCase() || "";
  const hostHint = origin || referer;
  
  let productLine: string = "fleet"; // default
  if (productLineHeader === "fleet" || productLineHeader === "enterprise") {
    productLine = productLineHeader;
  } else if (hostHint.includes("roamenterprise")) {
    productLine = "enterprise";
  } else if (hostHint.includes("roamfleet")) {
    productLine = "fleet";
  }
  
  // Only stamp if we have org context (don't corrupt data for anon passthrough)
  if (!orgId) {
    // Still stamp productLine for legacy records
    return {
      ...record,
      productLine: productLine,
      updatedAt: new Date().toISOString(),
    };
  }
  
  return {
    ...record,
    organizationId: orgId,
    productLine: productLine,
    updatedAt: new Date().toISOString(),
  };
}
