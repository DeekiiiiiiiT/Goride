/**
 * Feature Flags for Fleet Data Isolation
 * 
 * Provides KV-backed feature flags for gradual rollout of strict
 * org filtering, auth hardening, and product line isolation.
 * 
 * Flags are stored in KV at `feature_flag:{name}` with structure:
 * {
 *   enabled: boolean,
 *   enabledForOrgs?: string[],  // Per-org overrides
 *   updatedAt: string,
 *   updatedBy?: string
 * }
 * 
 * Phase 0 of Fleet Data Isolation Implementation.
 */

import * as kv from "./kv_store.tsx";
import * as memCache from "./memory_cache.ts";
import { fromKvStore } from "./fleet_sql_bridge.ts";

export interface FeatureFlagValue {
  enabled: boolean;
  enabledForOrgs?: string[];
  disabledForOrgs?: string[];
  /** When each org was first turned on. Used for the parts tiered-search week. */
  orgEnabledAt?: Record<string, string>;
  updatedAt: string;
  updatedBy?: string;
  description?: string;
}

export interface FeatureFlagStats {
  name: string;
  checkCount: number;
  enabledCount: number;
  disabledCount: number;
  lastChecked?: string;
}

const FLAG_PREFIX = "feature_flag:";
const STATS_PREFIX = "feature_flag_stats:";
const CACHE_TTL_MS = 30_000; // 30 seconds in-memory cache

// Known feature flags for data isolation
export const FEATURE_FLAGS = {
  STRICT_AUTH: "strict_auth",
  STRICT_ORG_FILTER: "strict_org_filter",
  /**
   * New company-isolation rule with shared catalogue reads.
   * OFF = today's behaviour; ON = company data strict, shared catalogue readable
   * by every company, shared records editable only by platform staff.
   */
  STRICT_ORG_ISOLATION: "strict_org_isolation",
  PRODUCT_LINE_FILTER: "product_line_filter",
  /** Unlinked trip credits first, then dispute top-ups; allocation-backed balances. */
  CORRECT_TOLL_SETTLEMENT_ORDER: "correct_toll_settlement_order",
  /** Expense Hub writes + vehicle page read-only projection. */
  EXPENSE_HUB_V1: "expense_hub_v1",
  /** RoamFleet × Roam Rush integration rollout flags */
  SERVICE_LINES_ENABLED: "service_lines_enabled",
  RUSH_COURIER_LINK: "rush_courier_link",
  RUSH_TRIP_PROJECTION: "rush_trip_projection",
  RUSH_SETTLEMENT: "rush_settlement",
  RUSH_UI: "rush_ui",
  /** Deprecated org-UUID join path on POST /driver/join-fleet */
  LEGACY_DRIVER_JOIN: "legacy_driver_join",
  /** Unified fleet.ledger_entries read model for Ledgers desk */
  LEDGER_READ_MODEL: "ledger_read_model",
  /** Driver Detail Activity tab (forensic timeline) */
  DRIVER_ACTIVITY: "driver_activity",
  /**
   * Fuel Management All/Rideshare/Delivery tabs kill switch (S8).
   * Default true — dual-line orgs see tabs unless flipped off.
   */
  FUEL_SERVICE_LINE_TABS: "fuel_service_line_tabs",
  /**
   * Phase 4: project unattributed fuel spend by trip mix in reports (default OFF).
   * Reporting only — never splits driver-week settlement.
   */
  FUEL_SERVICE_LINE_ALLOCATION: "fuel_service_line_allocation",
  /**
   * Adopt / link / dismiss unmatched JAA approved_fuel statement rows (default OFF).
   * Enable only after purge safety (F4) is deployed.
   */
  FUEL_STATEMENT_ADOPT: "fuel_statement_adopt",
  /**
   * Toll recon: wizard / landing / close gate consume server readiness (default ON).
   * Set false to roll back to client counts with shadow mismatch logs.
   */
  TOLL_READINESS_SERVER_AUTHORITATIVE: "tollReadinessServerAuthoritative",
  /**
   * Documented alias for TOLL_PERIOD_WRITE_GUARD env (off|shadow|enforce).
   * Env defaults to enforce; this KV name is reserved for future org overrides.
   */
  TOLL_PERIOD_WRITE_GUARD: "tollPeriodWriteGuard",
  /**
   * Week Reconciliation guided wizard (runs + sources step). Default off until rollout.
   * Client may also enable via VITE_RECON_WIZARD.
   */
  RECON_WIZARD: "recon_wizard",
  /**
   * Week Reconciliation rebuild (audit §9). Default OFF: Fleet keeps the old close path
   * (Driver Settlements → Close Week, Fuel and Toll pages). ON: every week is done inside
   * Week Reconciliation. Turning it off brings the old path back until the old pages are removed.
   */
  RECON_V2: "recon_v2",
  /**
   * I24: refuse pay / write-off / batch pay / settle-from-balance until toll week is sealed.
   * Default off — no behaviour change until enabled per org.
   */
  TOLL_SEAL_BEFORE_PAY: "toll_seal_before_pay",
  /** Fleet Log service line items (May need used on save). Default off per org. */
  SERVICE_ITEMS: "service_items",
  /** Log service: what an inspection found + Found by inspection list. Default off. */
  INSPECTION_FINDINGS: "inspection_findings",
  /** Log service: non-wheel position chips, Other item part number, unknown parts to Dominion. Default off. */
  LOG_SERVICE_PARTS_GAPS: "log_service_parts_gaps",
  /** Log service shows jobs that fit the car's powertrain. Default off. */
  JOB_FIT_FILTER: "job_fit_filter",
  /** Tiered parts search (OEM / sister / engine / aftermarket). Default off. */
  PARTS_TIERED_SEARCH: "parts_tiered_search",
  /** Dominion parts auto-match engine (OE numbers, derived fits, conflicts). Default off. */
  PARTS_AUTO_MATCH_ENABLED: "parts_auto_match_enabled",
  /** Live supplier price/stock adapter. Default off until a vendor feed exists. */
  PARTS_SUPPLIER_API: "parts_supplier_api",
  /**
   * Fuel engine v3 (fuel enterprise audit Part D): open weeks are charged from the fuel bought
   * (cost per km = spend ÷ odometer km). Global default ON — v3 is charged; v2.2 is not used
   * for open weeks. Locked weeks keep the engine they were locked with.
   */
  FUEL_ENGINE_V3: "fuel_engine_v3",
  /** Roam rider-app funnel on Trip Analytics. Off until requests can be tied to a fleet before accept. */
  TRIP_ANALYTICS_ROAM_FUNNEL: "trip_analytics_roam_funnel",
} as const;

export type FeatureFlagName = typeof FEATURE_FLAGS[keyof typeof FEATURE_FLAGS];

/**
 * Check if a feature flag is enabled.
 * 
 * Priority:
 * 1. Per-org disable list (if org in disabledForOrgs, return false)
 * 2. Per-org enable list (if org in enabledForOrgs, return true)
 * 3. Global enabled setting
 * 4. Default to false if flag doesn't exist
 */
export async function isFeatureEnabled(
  flagName: string,
  orgId?: string | null
): Promise<boolean> {
  try {
    // Check memory cache first
    const cacheKey = `flag:${flagName}`;
    const cached = memCache.featureFlagCache?.get(cacheKey);
    if (cached !== null && cached !== undefined) {
      return evaluateFlag(cached, orgId);
    }

    // Fetch from KV
    const key = `${FLAG_PREFIX}${flagName}`;
    const flag = await kv.get(key) as FeatureFlagValue | null;

    if (!flag) {
      // Wave 1C: strict_auth defaults ON when unset; other flags default OFF.
      return flagName === FEATURE_FLAGS.STRICT_AUTH;
    }

    // Cache the flag value
    if (memCache.featureFlagCache) {
      memCache.featureFlagCache.set(cacheKey, flag, CACHE_TTL_MS);
    }

    // Track stats asynchronously (don't block response)
    trackFlagCheck(flagName, evaluateFlag(flag, orgId)).catch(() => {});

    return evaluateFlag(flag, orgId);
  } catch (err) {
    console.error(`[FeatureFlags] Error checking flag ${flagName}:`, err);
    // Wave 1C: auth fails closed (strict ON); other flags fail open (disabled)
    return flagName === FEATURE_FLAGS.STRICT_AUTH;
  }
}

/**
 * Evaluate a flag value with org context.
 */
function evaluateFlag(flag: FeatureFlagValue, orgId?: string | null): boolean {
  if (!flag) return false;

  // Check org-specific overrides first
  if (orgId) {
    // Disable list takes priority (safety first)
    if (flag.disabledForOrgs?.includes(orgId)) {
      return false;
    }
    // Enable list
    if (flag.enabledForOrgs?.includes(orgId)) {
      return true;
    }
  }

  // Fall back to global setting
  return flag.enabled === true;
}

/**
 * Set a feature flag value.
 */
export async function setFeatureFlag(
  flagName: string,
  enabled: boolean,
  options?: {
    enabledForOrgs?: string[];
    disabledForOrgs?: string[];
    description?: string;
    updatedBy?: string;
  }
): Promise<void> {
  const key = `${FLAG_PREFIX}${flagName}`;
  
  // Get existing flag to preserve org lists if not specified
  const existing = await kv.get(key) as FeatureFlagValue | null;
  const enabledForOrgs = options?.enabledForOrgs ?? existing?.enabledForOrgs;
  const nowIso = new Date().toISOString();
  const orgEnabledAt: Record<string, string> = {};
  for (const id of enabledForOrgs ?? []) {
    orgEnabledAt[id] = existing?.orgEnabledAt?.[id] ?? nowIso;
  }

  const flag: FeatureFlagValue = {
    enabled,
    enabledForOrgs,
    disabledForOrgs: options?.disabledForOrgs ?? existing?.disabledForOrgs,
    orgEnabledAt,
    description: options?.description ?? existing?.description,
    updatedAt: nowIso,
    updatedBy: options?.updatedBy,
  };

  await kv.set(key, flag);

  // Invalidate cache
  const cacheKey = `flag:${flagName}`;
  if (memCache.featureFlagCache) {
    memCache.featureFlagCache.invalidate(cacheKey);
  }
  if (flagName === FEATURE_FLAGS.STRICT_ORG_ISOLATION) {
    try {
      const policy = await import("./org_scope_policy.ts");
      policy.applyStrictOrgIsolationFlag(enabled);
    } catch { /* policy module optional during early boot */ }
  }

  console.log(`[FeatureFlags] Set ${flagName} to ${enabled}`, {
    enabledForOrgs: flag.enabledForOrgs?.length ?? 0,
    disabledForOrgs: flag.disabledForOrgs?.length ?? 0,
    updatedBy: flag.updatedBy,
  });
}

/**
 * Add an org to the enabled list for a flag.
 */
export async function enableFlagForOrg(
  flagName: string,
  orgId: string,
  updatedBy?: string
): Promise<void> {
  const key = `${FLAG_PREFIX}${flagName}`;
  const existing = await kv.get(key) as FeatureFlagValue | null;

  const enabledForOrgs = new Set(existing?.enabledForOrgs ?? []);
  enabledForOrgs.add(orgId);

  // Remove from disabled list if present
  const disabledForOrgs = new Set(existing?.disabledForOrgs ?? []);
  disabledForOrgs.delete(orgId);

  await setFeatureFlag(flagName, existing?.enabled ?? false, {
    enabledForOrgs: Array.from(enabledForOrgs),
    disabledForOrgs: Array.from(disabledForOrgs),
    description: existing?.description,
    updatedBy,
  });

  console.log(`[FeatureFlags] Enabled ${flagName} for org ${orgId}`);
}

/**
 * Add an org to the disabled list for a flag.
 */
export async function disableFlagForOrg(
  flagName: string,
  orgId: string,
  updatedBy?: string
): Promise<void> {
  const key = `${FLAG_PREFIX}${flagName}`;
  const existing = await kv.get(key) as FeatureFlagValue | null;

  const disabledForOrgs = new Set(existing?.disabledForOrgs ?? []);
  disabledForOrgs.add(orgId);

  // Remove from enabled list if present
  const enabledForOrgs = new Set(existing?.enabledForOrgs ?? []);
  enabledForOrgs.delete(orgId);

  await setFeatureFlag(flagName, existing?.enabled ?? false, {
    enabledForOrgs: Array.from(enabledForOrgs),
    disabledForOrgs: Array.from(disabledForOrgs),
    description: existing?.description,
    updatedBy,
  });

  console.log(`[FeatureFlags] Disabled ${flagName} for org ${orgId}`);
}

/**
 * Get all feature flags.
 */
export async function getAllFeatureFlags(): Promise<Record<string, FeatureFlagValue>> {
  try {
    const result: Record<string, FeatureFlagValue> = {};

    // getByPrefix returns values only — query keys via fromKvStore for the map
    const { data, error } = await fromKvStore()
      .select("key, value")
      .like("key", `${FLAG_PREFIX}%`) as {
      data: Array<{ key: string; value: unknown }> | null;
      error: { message: string } | null;
    };

    if (error) throw error;

    for (const row of data || []) {
      const flagName = row.key.replace(FLAG_PREFIX, "");
      result[flagName] = row.value as FeatureFlagValue;
    }

    return result;
  } catch (err) {
    console.error("[FeatureFlags] Error getting all flags:", err);
    return {};
  }
}

/**
 * Get a single feature flag's full configuration.
 */
export async function getFeatureFlag(flagName: string): Promise<FeatureFlagValue | null> {
  try {
    const key = `${FLAG_PREFIX}${flagName}`;
    return await kv.get(key) as FeatureFlagValue | null;
  } catch (err) {
    console.error(`[FeatureFlags] Error getting flag ${flagName}:`, err);
    return null;
  }
}

/**
 * Track flag check statistics (async, non-blocking).
 */
async function trackFlagCheck(flagName: string, result: boolean): Promise<void> {
  try {
    const statsKey = `${STATS_PREFIX}${flagName}`;
    const existing = await kv.get(statsKey) as FeatureFlagStats | null;

    const stats: FeatureFlagStats = {
      name: flagName,
      checkCount: (existing?.checkCount ?? 0) + 1,
      enabledCount: (existing?.enabledCount ?? 0) + (result ? 1 : 0),
      disabledCount: (existing?.disabledCount ?? 0) + (result ? 0 : 1),
      lastChecked: new Date().toISOString(),
    };

    await kv.set(statsKey, stats);
  } catch {
    // Ignore stats errors - they're non-critical
  }
}

/**
 * Get statistics for a feature flag.
 */
export async function getFeatureFlagStats(flagName: string): Promise<FeatureFlagStats | null> {
  try {
    const statsKey = `${STATS_PREFIX}${flagName}`;
    return await kv.get(statsKey) as FeatureFlagStats | null;
  } catch (err) {
    console.error(`[FeatureFlags] Error getting stats for ${flagName}:`, err);
    return null;
  }
}

/**
 * Get statistics for all feature flags.
 */
export async function getAllFeatureFlagStats(): Promise<Record<string, FeatureFlagStats>> {
  try {
    const { data, error } = await fromKvStore()
      .select("key, value")
      .like("key", `${STATS_PREFIX}%`) as {
      data: Array<{ key: string; value: unknown }> | null;
      error: { message: string } | null;
    };

    if (error) throw error;

    const result: Record<string, FeatureFlagStats> = {};
    for (const row of data || []) {
      const flagName = row.key.replace(STATS_PREFIX, "");
      result[flagName] = row.value as FeatureFlagStats;
    }

    return result;
  } catch (err) {
    console.error("[FeatureFlags] Error getting all stats:", err);
    return {};
  }
}

/**
 * Initialize default feature flags if they don't exist.
 * Called once on server startup or via admin endpoint.
 */
export async function initializeDefaultFlags(): Promise<void> {
  const defaults: Array<{
    name: FeatureFlagName;
    enabled: boolean;
    description: string;
  }> = [
    {
      name: FEATURE_FLAGS.STRICT_AUTH,
      // Wave 1C: fail-closed by default. Emergency disable via admin feature-flag API
      // (see docs/fleet-data-isolation-rollout.md). Money controllers also pass strict: true.
      enabled: true,
      description: "Reject anonymous key on data endpoints (require valid JWT)",
    },
    {
      name: FEATURE_FLAGS.STRICT_ORG_FILTER,
      enabled: false,
      description: "Exclude records without organizationId from fleet views",
    },
    {
      name: FEATURE_FLAGS.STRICT_ORG_ISOLATION,
      enabled: false,
      description:
        "Strict company isolation with shared catalogue reads; OFF keeps legacy visibility",
    },
    {
      name: FEATURE_FLAGS.PRODUCT_LINE_FILTER,
      enabled: false,
      description: "Filter data by product line (fleet vs enterprise)",
    },
    {
      name: FEATURE_FLAGS.CORRECT_TOLL_SETTLEMENT_ORDER,
      enabled: true,
      description:
        "Apply unlinked trip refunds before dispute refunds; settle via allocation ledger",
    },
    {
      name: FEATURE_FLAGS.RECON_V2,
      enabled: false,
      description: "Week Reconciliation rebuild: every week is done inside Week Reconciliation (off = old close path)",
    },
    {
      name: FEATURE_FLAGS.FUEL_ENGINE_V3,
      enabled: true,
      description:
        "Open weeks charge fuel-chain-v3 (fuel bought ÷ odometer km). Locked weeks keep their lock engine; open weeks no longer use v2.2.",
    },
    {
      name: FEATURE_FLAGS.TOLL_SEAL_BEFORE_PAY,
      enabled: false,
      description: "Refuse driver pay until the week's tolls are sealed (collect always allowed)",
    },
    {
      name: FEATURE_FLAGS.EXPENSE_HUB_V1,
      enabled: true,
      description:
        "Expense Hub writes and vehicle Fixed Expenses read-only projection (roll out per org)",
    },
    {
      name: FEATURE_FLAGS.SERVICE_LINES_ENABLED,
      enabled: false,
      description: "Read organizations.service_lines instead of business_type only",
    },
    {
      name: FEATURE_FLAGS.RUSH_COURIER_LINK,
      enabled: false,
      description: "Courier↔fleet invite and membership",
    },
    {
      name: FEATURE_FLAGS.RUSH_TRIP_PROJECTION,
      enabled: false,
      description: "Project Rush orders into fleet.trips",
    },
    {
      name: FEATURE_FLAGS.RUSH_SETTLEMENT,
      enabled: false,
      description: "Include Rush delivery revenue in weekly settlement",
    },
    {
      name: FEATURE_FLAGS.RUSH_UI,
      enabled: false,
      description: "Rush navigation and pages in RoamFleet",
    },
    {
      name: FEATURE_FLAGS.LEGACY_DRIVER_JOIN,
      enabled: false,
      description: "Deprecated POST /driver/join-fleet by org UUID (use invite codes)",
    },
    {
      name: FEATURE_FLAGS.LEDGER_READ_MODEL,
      enabled: false,
      description: "Unified fleet.ledger_entries read model for Ledgers desk (/ledger/search|stats)",
    },
    {
      name: FEATURE_FLAGS.DRIVER_ACTIVITY,
      enabled: false,
      description: "Driver Detail Activity tab — forensic timeline (enable after ingest drift is green)",
    },
    {
      name: FEATURE_FLAGS.FUEL_SERVICE_LINE_TABS,
      enabled: true,
      description:
        "Fuel Management service-line tabs (All / Rideshare / Delivery). Kill switch for dual-line orgs.",
    },
    {
      name: FEATURE_FLAGS.FUEL_SERVICE_LINE_ALLOCATION,
      enabled: false,
      description:
        "Project unattributed fuel spend by trip mix in reports (Phase 4). Settlement stays one per driver-week.",
    },
    {
      name: FEATURE_FLAGS.FUEL_STATEMENT_ADOPT,
      enabled: false,
      description:
        "Adopt / link / dismiss unmatched JAA approved_fuel statement rows into Transaction Logs. Also arms week-close drift gate.",
    },
    {
      name: FEATURE_FLAGS.TOLL_READINESS_SERVER_AUTHORITATIVE,
      enabled: true,
      description:
        "Toll recon readiness is server-authoritative for Finish / landing / close. Default ON after enterprise enforce flip.",
    },
    {
      name: FEATURE_FLAGS.PARTS_TIERED_SEARCH,
      enabled: false,
      description: "Emergency stop. On forces the old parts list for every fleet. Off lets a ready variant use tiered search.",
    },
    {
      name: FEATURE_FLAGS.PARTS_SUPPLIER_API,
      enabled: false,
      description: "Live supplier price and stock adapter. Off until a Jamaican or JDM feed is confirmed.",
    },
    {
      name: FEATURE_FLAGS.TRIP_ANALYTICS_ROAM_FUNNEL,
      enabled: false,
      description: "Show the Roam rider-app request funnel on Trip Analytics. Off until a request can be tied to this fleet before a driver accepts.",
    },
  ];

  for (const def of defaults) {
    const existing = await getFeatureFlag(def.name);
    if (!existing) {
      await setFeatureFlag(def.name, def.enabled, {
        description: def.description,
        updatedBy: "system_init",
      });
      console.log(`[FeatureFlags] Initialized default flag: ${def.name}`);
    }
  }

  // Enforce flip: always arm server-authoritative readiness (idempotent upsert).
  await setFeatureFlag(FEATURE_FLAGS.TOLL_READINESS_SERVER_AUTHORITATIVE, true, {
    description:
      "Toll recon readiness is server-authoritative for Finish / landing / close. Default ON after enterprise enforce flip.",
    updatedBy: "toll_recon_enforce_flip",
  });
}

/**
 * Emergency disable all strict flags.
 * Use for rollback if issues occur in production.
 */
export async function emergencyDisableAll(updatedBy?: string): Promise<void> {
  console.warn("[FeatureFlags] EMERGENCY DISABLE ALL - Rolling back strict flags");

  await setFeatureFlag(FEATURE_FLAGS.STRICT_AUTH, false, { updatedBy });
  await setFeatureFlag(FEATURE_FLAGS.STRICT_ORG_FILTER, false, { updatedBy });
  await setFeatureFlag(FEATURE_FLAGS.STRICT_ORG_ISOLATION, false, { updatedBy });
  await setFeatureFlag(FEATURE_FLAGS.PRODUCT_LINE_FILTER, false, { updatedBy });
  await setFeatureFlag(FEATURE_FLAGS.CORRECT_TOLL_SETTLEMENT_ORDER, false, { updatedBy });

  console.log("[FeatureFlags] All strict flags disabled");
}
