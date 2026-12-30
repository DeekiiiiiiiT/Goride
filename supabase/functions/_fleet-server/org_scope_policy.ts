/**
 * ONE place for:
 * 1. the shared/catalogue record kinds, and
 * 2. the on/off switch for strict company isolation.
 *
 * Company data (trips, drivers, vehicles, transactions, budgets, metrics,
 * check-ins, ledger lines, ...) is private: with the switch ON a company sees
 * only records stamped with its own company.
 *
 * Shared/catalogue data (toll plazas, fuel stations, default earnings policies,
 * expense categories, integration catalogue, ledger config, import metadata /
 * insights, maintenance job runs, platform vendors) is readable by every
 * company when it has no company stamp. Only platform staff may change or
 * delete an unstamped shared record. A stamped company copy stays private.
 *
 * The switch is the KV feature flag `strict_org_isolation` and defaults OFF
 * (legacy behaviour). Turning it off is the instant rollback.
 */
import { featureFlagCache } from "./memory_cache.ts";

export const SHARED_CATALOGUE_KINDS = [
  "toll_plazas",
  "stations",
  "earnings_policies",
  "expense_categories",
  "integrations",
  "ledger_config",
  "import_metadata",
  "import_insights",
  "maintenance_job_runs",
  "platform_vendors",
] as const;

export type SharedCatalogueKind = (typeof SHARED_CATALOGUE_KINDS)[number];

const SHARED_KIND_SET = new Set<string>(SHARED_CATALOGUE_KINDS);

const SHARED_PREFIX_TO_KIND: Readonly<Record<string, SharedCatalogueKind>> = {
  "toll_plaza:": "toll_plazas",
  "station:": "stations",
  "learnt_location:": "stations",
  "unverified_vendor:": "stations",
  "earnings_policy:": "earnings_policies",
  "platform_expense_category:": "expense_categories",
  "expense_category:": "expense_categories",
  "integration:": "integrations",
  "ledger_config:": "ledger_config",
  "import_metadata:": "import_metadata",
  "import_insights:": "import_insights",
  "platform_vendor:": "platform_vendors",
  "expense_vendor:": "platform_vendors",
};

const SHARED_DOMAIN_TO_KIND: Readonly<Record<string, SharedCatalogueKind>> = {
  toll_plazas: "toll_plazas",
  stations: "stations",
  earnings_policies: "earnings_policies",
  expense_categories: "expense_categories",
  integrations: "integrations",
  ledger_config: "ledger_config",
  import_metadata: "import_metadata",
  import_insights: "import_insights",
  maintenance_job_runs: "maintenance_job_runs",
  platform_vendors: "platform_vendors",
};

const SHARED_TABLE_TO_KIND: Readonly<Record<string, SharedCatalogueKind>> = {
  ...SHARED_DOMAIN_TO_KIND,
  fleet_toll_plazas: "toll_plazas",
  fleet_stations: "stations",
  fleet_earnings_policies: "earnings_policies",
  fleet_expense_categories: "expense_categories",
  fleet_integrations: "integrations",
  fleet_ledger_config: "ledger_config",
  fleet_import_metadata: "import_metadata",
  fleet_import_insights: "import_insights",
  fleet_maintenance_job_runs: "maintenance_job_runs",
  fleet_platform_vendors: "platform_vendors",
};

export function isSharedCatalogueKind(kind: unknown): kind is SharedCatalogueKind {
  return typeof kind === "string" && SHARED_KIND_SET.has(kind);
}

export function sharedCatalogueKindForPrefix(prefix: string): SharedCatalogueKind | null {
  const p = String(prefix || "");
  if (!p) return null;
  if (Object.prototype.hasOwnProperty.call(SHARED_PREFIX_TO_KIND, p)) {
    return SHARED_PREFIX_TO_KIND[p];
  }
  for (const [keyPrefix, kind] of Object.entries(SHARED_PREFIX_TO_KIND)) {
    if (p.startsWith(keyPrefix)) return kind;
  }
  return null;
}

export function sharedCatalogueKindForKey(key: string): SharedCatalogueKind | null {
  return sharedCatalogueKindForPrefix(key);
}

export function sharedCatalogueKindForDomain(domain: string | null | undefined): SharedCatalogueKind | null {
  if (!domain) return null;
  return SHARED_DOMAIN_TO_KIND[String(domain)] || null;
}

export function sharedCatalogueKindForTable(table: string | null | undefined): SharedCatalogueKind | null {
  if (!table) return null;
  return SHARED_TABLE_TO_KIND[String(table)] || null;
}

export function sharedCatalogueKindForRecord(
  record: Record<string, unknown> | null | undefined,
  fallbackKind?: SharedCatalogueKind | string | null,
): SharedCatalogueKind | null {
  if (fallbackKind && isSharedCatalogueKind(fallbackKind)) return fallbackKind;
  if (record) {
    const explicit = record.sharedCatalogueKind ?? record.catalogueKind ?? record.kind;
    if (isSharedCatalogueKind(explicit)) return explicit;
  }
  return null;
}

export const LEGACY_COMPANY_PLACEHOLDER = "roam-default-org";

export function isUnclaimedCompanyValue(value: unknown): boolean {
  if (value == null) return true;
  const s = String(value).trim();
  if (!s) return true;
  return s.toLowerCase() === LEGACY_COMPANY_PLACEHOLDER;
}

export function isStampedCompanyValue(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && !isUnclaimedCompanyValue(value);
}

export const STRICT_ORG_ISOLATION_FLAG_NAME = "strict_org_isolation";
const STRICT_ORG_ISOLATION_CACHE_KEY = `flag:${STRICT_ORG_ISOLATION_FLAG_NAME}`;
let cachedStrictOrgIsolation = false;

/**
 * Synchronous read for the many existing sync scope helpers. The middleware
 * refreshes this flag once per request before any handler runs.
 */
export function isStrictOrgIsolationEnabled(): boolean {
  try {
    const cached = featureFlagCache.get(STRICT_ORG_ISOLATION_CACHE_KEY) as { enabled?: boolean } | null;
    if (cached !== null && cached !== undefined) return cached.enabled === true;
  } catch { /* cache unavailable in a minimal test */ }
  return cachedStrictOrgIsolation;
}

export function strictOrgIsolationForContext(c: unknown): boolean {
  try {
    const ctx = c as { get?: (key: string) => unknown } | null | undefined;
    const value = ctx?.get?.("strictOrgIsolation");
    if (typeof value === "boolean") return value;
  } catch { /* not a Hono context */ }
  return isStrictOrgIsolationEnabled();
}

export function applyStrictOrgIsolationFlag(enabled: boolean): void {
  cachedStrictOrgIsolation = enabled === true;
}

/** Test helper: flips the cached switch and the shared feature-flag cache. */
export function setStrictOrgIsolationForTests(enabled: boolean): void {
  const on = enabled === true;
  cachedStrictOrgIsolation = on;
  try {
    featureFlagCache.set(
      STRICT_ORG_ISOLATION_CACHE_KEY,
      { enabled: on, updatedAt: new Date().toISOString() },
      60_000,
    );
  } catch { /* cache unavailable */ }
}

/**
 * Read the platform switch fresh from KV. The middleware calls this once per
 * request so turning the switch off takes effect on the next request.
 */
// Read the switch from the database at most once per 15 s per server instance,
// so it does not add a query to every request. Off/on takes effect within 15 s.
const STRICT_ORG_REFRESH_MS = 15_000;
let strictOrgRefreshedAt = 0;

export async function refreshStrictOrgIsolationFlag(): Promise<boolean> {
  if (Date.now() - strictOrgRefreshedAt < STRICT_ORG_REFRESH_MS) return cachedStrictOrgIsolation;
  try {
    const { FEATURE_FLAGS, getFeatureFlag } = await import("./feature_flags.ts");
    const flag = await getFeatureFlag(FEATURE_FLAGS.STRICT_ORG_ISOLATION);
    const enabled = flag?.enabled === true;
    cachedStrictOrgIsolation = enabled;
    strictOrgRefreshedAt = Date.now();
    if (flag) {
      featureFlagCache.set(STRICT_ORG_ISOLATION_CACHE_KEY, flag, 30_000);
    } else {
      featureFlagCache.invalidate(STRICT_ORG_ISOLATION_CACHE_KEY);
    }
    return enabled;
  } catch (err) {
    // Unknown is not "off": keep companies apart until the switch can be read again.
    console.error("[OrgScope] Could not read strict_org_isolation flag; keeping companies apart", err);
    cachedStrictOrgIsolation = true;
    return true;
  }
}

/** Prime the switch from context or KV. Used by async Safe helpers. */
export async function ensureStrictOrgIsolationForContext(c: unknown): Promise<boolean> {
  try {
    const ctx = c as { get?: (key: string) => unknown; set?: (key: string, value: unknown) => void } | null | undefined;
    const existing = ctx?.get?.("strictOrgIsolation");
    if (typeof existing === "boolean") return existing;
    if (isStrictOrgIsolationEnabled()) return true;
    const enabled = await refreshStrictOrgIsolationFlag();
    try { ctx?.set?.("strictOrgIsolation", enabled); } catch { /* ignore */ }
    return enabled;
  } catch {
    return refreshStrictOrgIsolationFlag();
  }
}
