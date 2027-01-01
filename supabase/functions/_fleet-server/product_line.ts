/**
 * Product line scoping — Roam Fleet (rideshare) vs Roam Enterprise (multi-vertical).
 */
import type { Context } from "npm:hono@4.3.11";
import { isFleetBusinessType } from "../_shared/serviceLines.ts";

export type ProductLine = "fleet" | "enterprise";

const VALID: ProductLine[] = ["fleet", "enterprise"];

export function isProductLine(v: unknown): v is ProductLine {
  return typeof v === "string" && (VALID as string[]).includes(v);
}

export function platformSettingsKvKey(productLine: ProductLine): string {
  return `platform:settings:${productLine}`;
}

/** Legacy single key — used for migration fallback only */
export const LEGACY_PLATFORM_SETTINGS_KEY = "platform:settings";

/**
 * Resolve product line from request (header wins, then Origin host).
 */
export function resolveProductLine(c: Context): ProductLine {
  const header = c.req.header("X-Roam-Product-Line")?.trim().toLowerCase();
  if (isProductLine(header)) return header;

  const origin = c.req.header("Origin")?.toLowerCase() || "";
  const referer = c.req.header("Referer")?.toLowerCase() || "";
  const hostHint = origin || referer;
  if (hostHint.includes("roamenterprise")) return "enterprise";
  if (hostHint.includes("roamfleet")) return "fleet";

  return "fleet";
}

export function inferProductLineFromUser(meta: Record<string, unknown> | undefined): ProductLine {
  const pl = meta?.productLine;
  if (isProductLine(pl)) return pl;
  const bt = meta?.businessType;
  if (isFleetBusinessType(bt)) return "fleet";
  if (typeof bt === "string" && bt.length > 0) return "enterprise";
  return "enterprise";
}

/**
 * Which product a person already belongs to when they ask for a new company; null = none yet.
 * What the server wrote (app_metadata) beats what the person can edit. An owner login that says
 * nothing keeps the old reading (Enterprise); only someone with no company and no owner role is new.
 */
export function signupProductLine(user: {
  user_metadata?: Record<string, unknown>;
  app_metadata?: Record<string, unknown>;
}): ProductLine | null {
  const app = user.app_metadata ?? {};
  const meta = user.user_metadata ?? {};
  if (isProductLine(app.productLine)) return app.productLine;
  if (meta.productLine || meta.businessType) return inferProductLineFromUser(meta);
  const roles = [app.role, ...(Array.isArray(app.roles) ? app.roles : [])];
  const known = Boolean(app.organizationId) || roles.includes("admin") || roles.includes("fleet_owner");
  return known ? inferProductLineFromUser(meta) : null;
}

export function assertFleetOwnerProductLine(
  meta: Record<string, unknown> | undefined,
  expected: ProductLine,
): boolean {
  return inferProductLineFromUser(meta) === expected;
}

import {
  ALL_BUSINESS_TYPES,
  type BusinessTypeKey,
} from "../_shared/businessTypes.ts";

export { ALL_BUSINESS_TYPES, type BusinessTypeKey };

export function isEnabledBusinessType(
  settings: Record<string, unknown> | null | undefined,
  businessType: string,
): boolean {
  const map = (settings?.enabledBusinessTypes || {}) as Record<string, boolean>;
  if (map[businessType] === false) return false;
  return true;
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 4: Product Line Filtering for Data Isolation
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Filter records by product line.
 * 
 * LEGACY BEHAVIOR: Records without a productLine field are INCLUDED
 * (graceful fallback for pre-migration data).
 * 
 * When `feature:product_line_filter` is enabled, this filter is applied
 * to ensure Roam Fleet data doesn't appear in Roam Enterprise and vice versa.
 */
export function filterByProductLine<T extends Record<string, unknown>>(
  records: T[],
  productLine: ProductLine,
): T[] {
  return records.filter((r) => {
    // Legacy: Records without productLine are included (pre-migration data)
    if (!r.productLine) return true;
    // Only include records matching the current product line
    return r.productLine === productLine;
  });
}

/**
 * STRICT filter: Only return records that explicitly match the product line.
 * Records without productLine are EXCLUDED.
 */
export function filterByProductLineStrict<T extends Record<string, unknown>>(
  records: T[],
  productLine: ProductLine,
): T[] {
  return records.filter((r) => {
    // STRICT: Exclude records without productLine
    if (!r.productLine) return false;
    return r.productLine === productLine;
  });
}

/**
 * Feature-flag controlled product line filter.
 */
export async function filterByProductLineSafe<T extends Record<string, unknown>>(
  records: T[],
  c: Context,
  options?: { strict?: boolean }
): Promise<T[]> {
  const { isFeatureEnabled, FEATURE_FLAGS } = await import("./feature_flags.ts");
  
  const useProductFilter = await isFeatureEnabled(FEATURE_FLAGS.PRODUCT_LINE_FILTER);
  
  if (!useProductFilter) {
    return records; // Product line filtering disabled
  }

  const productLine = resolveProductLine(c);

  if (options?.strict) {
    return filterByProductLineStrict(records, productLine);
  }
  
  return filterByProductLine(records, productLine);
}
