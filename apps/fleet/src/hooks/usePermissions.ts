/**
 * usePermissions — React hook for RBAC permission checks.
 *
 * Wraps the pure helpers from /utils/permissions.ts and reads the resolved
 * role from AuthContext.  Any component can call this to decide what to
 * show / hide / disable.
 *
 * Created: Phase 2 of the RBAC rollout (see /solution.md).
 */

import { useAuth } from '../components/auth/AuthContext';
import {
  hasPermission,
  getPermissions,
  getRoleLevel,
  canViewPage,
  type Permission,
  type Role,
} from '../utils/permissions';
import { planAllows } from '../plan/pageFeatures';
import { usePlan, usePlanPage } from '../plan/PlanContext';

export interface UsePermissionsReturn {
  /** The resolved canonical role, or null if not logged in. */
  role: Role | null;

  /** The organization ID of the current user, or null. */
  organizationId: string | null;

  /**
   * Raw JWT role when available (Enterprise seats via Fleet auth shim).
   * Falls back to resolvedRole.
   */
  jwtRole: string | null;

  /** Check a single permission. Returns false if not logged in. */
  can: (permission: Permission) => boolean;

  /** True if the user has ANY of the listed permissions. */
  canAny: (...permissions: Permission[]) => boolean;

  /** True if the user has ALL of the listed permissions. */
  canAll: (...permissions: Permission[]) => boolean;

  /**
   * Check whether the user may see a sidebar page.
   * Uses PAGE_PERMISSION_MAP internally.  Pages not in the map default to visible.
   */
  canView: (pageId: string) => boolean;

  /** Level-based comparison: true if user's role level >= minimumRole's level. */
  isAtLeast: (minimumRole: Role) => boolean;

  /** Full list of the user's permissions. */
  permissions: readonly Permission[];
}

export function usePermissions(): UsePermissionsReturn {
  const auth = useAuth() as {
    resolvedRole: Role | null;
    organizationId: string | null;
    jwtRole?: string | null;
  };
  const { resolvedRole, organizationId } = auth;

  // The plan can take a right away, never give one.
  const plan = usePlan();
  const here = usePlanPage();
  const allowed = (r: Role, permission: Permission) => hasPermission(r, permission) && planAllows(permission, plan.stateOf, here);

  const role = resolvedRole ?? null;
  const jwtRole = auth.jwtRole ?? role;

  const can = (permission: Permission): boolean => {
    if (!role) return false;
    return allowed(role, permission);
  };

  const canAny = (...permissions: Permission[]): boolean => {
    if (!role) return false;
    return permissions.some((p) => allowed(role, p));
  };

  const canAll = (...permissions: Permission[]): boolean => {
    if (!role) return false;
    return permissions.every((p) => allowed(role, p));
  };

  const canView = (pageId: string): boolean => {
    if (!role) return false;
    return canViewPage(role, pageId) && plan.pageOf(pageId)?.state !== 'off';
  };

  const isAtLeast = (minimumRole: Role): boolean => {
    if (!role) return false;
    return getRoleLevel(role) >= getRoleLevel(minimumRole);
  };

  const permissions = role ? getPermissions(role).filter((p) => allowed(role, p)) : ([] as const);

  return { role, organizationId, jwtRole, can, canAny, canAll, canView, isAtLeast, permissions };
}
