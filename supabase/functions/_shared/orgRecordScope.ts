/**
 * Pure org-scoping helpers for KV/table records (no Hono context).
 * Mirrors fleet org_scope.ts, including the strict_org_isolation switch and
 * the shared/catalogue kinds list from _fleet-server/org_scope_policy.ts.
 */
import {
  isSharedCatalogueKind,
  isStampedCompanyValue,
  isStrictOrgIsolationEnabled,
  type SharedCatalogueKind,
} from "../_fleet-server/org_scope_policy.ts";

const LEGACY_ORG_PLACEHOLDER = "roam-default-org";

/** True if stored organizationId should be visible to any fleet-scoped reader. */
export function isLegacyOrgPlaceholder(organizationId: unknown): boolean {
  if (organizationId == null || organizationId === "") return false;
  return String(organizationId).trim().toLowerCase() === LEGACY_ORG_PLACEHOLDER;
}

/**
 * Visibility for a company caller: the record must carry that exact company.
 * Missing or legacy placeholder stamps are refused. A caller with no company
 * selected (platform) stays unscoped.
 */
export function recordBelongsToOrg(
  record: Record<string, unknown> | null | undefined,
  organizationId: string | null | undefined,
  sharedKind?: SharedCatalogueKind | string | null,
): boolean {
  if (!record) return false;
  if (!organizationId) return true;
  const recOrg = record.organizationId;
  if (!isStrictOrgIsolationEnabled()) {
    // Switch OFF: legacy main rule (unscoped rows visible to every company).
    if (recOrg == null || recOrg === "") return true;
    if (isLegacyOrgPlaceholder(recOrg)) return true;
    return String(recOrg) === organizationId;
  }
  if (isStampedCompanyValue(recOrg)) {
    return String(recOrg).trim() === String(organizationId).trim();
  }
  if (isSharedCatalogueKind(sharedKind)) return true; // shared catalogue is read-only for companies
  if (recOrg == null || recOrg === "") return false;
  if (isLegacyOrgPlaceholder(recOrg)) return false;
  return false;
}

/** Filter records with the strict company rule (same as filterByOrg without Context). */
export function filterRecordsByOrg<T extends Record<string, unknown>>(
  records: T[],
  organizationId: string | null | undefined,
  sharedKind?: SharedCatalogueKind | string | null,
): T[] {
  if (!organizationId) return records;
  return records.filter((r) => recordBelongsToOrg(r, organizationId, sharedKind));
}
