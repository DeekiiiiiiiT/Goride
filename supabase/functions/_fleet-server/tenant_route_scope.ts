/**
 * Tenant-scope decisions for routes that accept record keys, key prefixes,
 * batch ids or record ids from the browser.
 *
 * The rules mirror org_scope.belongsToOrg / filterByOrg:
 * - A caller with no company (platform session with no fleet selected) is unscoped.
 * - A company caller may reach only records stamped with its own company.
 *   Missing or legacy placeholder stamps are refused until backfilled with proof.
 */
import { recordVisibleToOrg } from "./org_scope.ts";

export type TenantScopedRow = {
  key: string;
  value: unknown;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Same company rule as belongsToOrg(), without needing a Hono context. */
export function recordInTenantScope(
  record: unknown,
  orgId: string | null | undefined,
): boolean {
  const rec = asRecord(record);
  if (!rec) return false;
  if (!orgId) return true;
  return recordVisibleToOrg(rec, String(orgId));
}

/** True only when an existing record would be overwritten across companies. */
export function otherTenantRecord(
  existing: unknown,
  orgId: string | null | undefined,
): boolean {
  if (existing == null) return false;
  return !recordInTenantScope(existing, orgId);
}

/**
 * Vehicle Handover check-ins: a signed-in driver may only file one as themselves.
 * Staff (owner/manager/...) may file for any driver in their company.
 */
export function checkInDriverAllowed(
  callerIsDriver: boolean,
  callerDriverIds: readonly string[],
  bodyDriverId: unknown,
): boolean {
  if (!callerIsDriver) return true;
  const wanted = String(bodyDriverId ?? "").trim();
  if (!wanted) return false;
  return callerDriverIds.some((id) => String(id).trim() === wanted);
}

/** True when the batch exists and belongs to the caller (or caller is unscoped). */
export function batchBelongsToCaller(
  batchRecord: unknown,
  orgId: string | null | undefined,
): boolean {
  if (batchRecord == null) return false;
  if (!orgId) return true;
  return recordInTenantScope(batchRecord, orgId);
}

/**
 * Bulk-delete preview:
 * - broad prefix (e.g. "trip:") -> return only the caller's rows;
 * - specific prefix/key (e.g. "trip:<another company's id>") -> 403 if any
 *   matched row belongs to another company.
 */
export function scopeBulkDeleteRows<T extends TenantScopedRow>(
  rows: T[],
  prefix: string,
  orgId: string | null | undefined,
):
  | { ok: true; rows: T[] }
  | { ok: false; status: 403; error: string } {
  if (!orgId) return { ok: true, rows };
  const specificPrefix = !String(prefix).endsWith(":");
  if (specificPrefix) {
    if (rows.some((row) => !recordInTenantScope(row.value, orgId))) {
      return { ok: false, status: 403, error: "Forbidden" };
    }
    return { ok: true, rows };
  }
  return {
    ok: true,
    rows: rows.filter((row) => recordInTenantScope(row.value, orgId)),
  };
}

/**
 * Bulk-delete execute: validate every key before deleting anything.
 * A key resolving to another company's record refuses the whole request.
 */
export function validateBulkDeleteKeys(
  keys: string[],
  values: unknown[],
  orgId: string | null | undefined,
):
  | { ok: true }
  | { ok: false; status: 403; error: string } {
  if (!orgId) return { ok: true };
  for (let i = 0; i < keys.length; i++) {
    const value = values[i];
    if (value != null && !recordInTenantScope(value, orgId)) {
      return { ok: false, status: 403, error: "Forbidden" };
    }
  }
  return { ok: true };
}
