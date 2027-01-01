/**
 * RBAC Middleware — Roam Fleet (Server-Side)
 *
 * Role resolution and request auth live here. The permission catalog is
 * packages/auth-client/src/permissions.ts — do not keep a second copy.
 *
 * Exports:
 *   requireAuth()          — Hono middleware: validates token, sets user context
 *   requirePermission(p)   — Hono middleware: checks user has permission p
 *   requireRole(level)     — Hono middleware: checks user role >= level
 */

import { createClient } from "npm:@supabase/supabase-js@2";
import type { Context, Next } from "npm:hono@4.3.11";
import { jwtAssuranceLevel } from "../_shared/productAdmin.ts";
import { readAccessCache, writeAccessCache } from "./access_cache.ts";
import { canRememberAccess, resolveAccess, type AccessDecision, type AccessSeat, type OpenMembership, type OwnedOrg } from "./access_resolution.ts";
import { hasPermission as catalogHasPermission } from "../../../packages/auth-client/src/permissions.ts";
import { runAsMasterActor } from "./master_actor.ts";
import { requireServiceKey } from "../_shared/serviceKey.ts";
import { refreshStrictOrgIsolationFlag } from "./org_scope_policy.ts";
import { isFieldWorker, companyGate, opensWithoutLogin } from "./company_gate.ts";
import { planGate } from "./plan_gate.ts";
import { keptWorkBeingAdded } from "./plan_held.ts";

// ---------------------------------------------------------------------------
// 1. Types
// ---------------------------------------------------------------------------

export type Role =
  | 'platform_owner'
  | 'platform_support'
  | 'platform_catalog_editor'
  | 'platform_analyst'
  | 'fleet_owner'
  | 'fleet_manager'
  | 'fleet_accountant'
  | 'fleet_rental_desk'
  | 'fleet_viewer'
  | 'driver'
  | 'unassigned';

export type Permission =
  | 'nav.dashboard' | 'nav.imports' | 'nav.drivers' | 'nav.vehicles' | 'nav.maintenance'
  | 'nav.fleet' | 'nav.fuel_overview' | 'nav.fuel_review_queue'
  | 'nav.fuel_audit' | 'nav.fuel_integrity_gap' | 'nav.fuel_reconciliation'
  | 'nav.fuel_cards' | 'nav.fuel_logs' | 'nav.fuel_reports'
  | 'nav.fuel_configuration' | 'nav.toll_logs' | 'nav.toll_reconciliation'
  | 'nav.toll_tag_inventory' | 'nav.toll_claimable_loss' | 'nav.toll_analytics'
  | 'nav.trips' | 'nav.reports' | 'nav.financial_analytics'
  | 'nav.transaction_list' | 'nav.performance' | 'nav.tier_config'
  | 'nav.user_management' | 'nav.settings'
  | 'nav.database_management'
  | 'drivers.create' | 'drivers.edit' | 'drivers.delete' | 'drivers.view'
  | 'drivers.location.view'
  | 'vehicles.create' | 'vehicles.edit' | 'vehicles.delete' | 'vehicles.view'
  | 'vehicles.bypass_catalog_gate'
  | 'maintenance.approve' | 'maintenance.inspect'
  | 'fuel.approve' | 'fuel.split_cash_override' | 'fuel.reject' | 'fuel.create_entry' | 'fuel.edit_entry'
  | 'fuel.delete_entry' | 'fuel.view' | 'fuel.export'
  | 'fuel.finalize' | 'fuel.configure' | 'fuel.reopen' | 'fuel.accept_unexplained' | 'fuel.second_approve'
  | 'toll.manage' | 'toll.view'
  | 'transactions.approve' | 'transactions.reject' | 'transactions.edit'
  | 'transactions.view' | 'transactions.export'
  | 'settlements.collect' | 'settlements.pay' | 'settlements.write_off'
  | 'settlements.reverse' | 'settlements.approve'
  | 'reports.generate' | 'reports.export' | 'reports.view'
  | 'settings.edit'
  | 'users.invite' | 'users.edit_role' | 'users.remove'
  | 'users.view' | 'users.suspend' | 'users.send_reset_email'
  | 'workforce.approve' | 'workforce.pause' | 'workforce.remove'
  | 'fleet_tag.set'
  | 'data.import' | 'catalog.import' | 'data.export' | 'data.backfill'
  | 'expenses.view' | 'expenses.export' | 'expenses.create' | 'expenses.manage_rules'
  | 'expenses.approve' | 'expenses.pay' | 'expenses.manage_vendors'
  | 'recon.view' | 'recon.prepare' | 'recon.approve' | 'recon.external_sources'
  | 'inventory.view' | 'inventory.move' | 'inventory.adjust' | 'inventory.approve'
  | 'inventory.kits.manage' | 'inventory.purchasing' | 'inventory.report' | 'inventory.export'
  | 'rentals.view' | 'rentals.manage' | 'rentals.money' | 'rentals.licence' | 'rentals.override' | 'rentals.settings';

export interface RbacUser {
  userId: string;
  email: string;
  rawRole: string;
  resolvedRole: Role;
  /** The organization this user belongs to. For fleet_owners, this is their own userId. */
  organizationId: string | null;
  /** Active organization staff seat, when one exists. Dashboard permissions use this. */
  staffRole?: string | null;
  productLine?: "fleet" | "enterprise" | null;
  portal?: boolean;
}

// ---------------------------------------------------------------------------
// 2. Role resolution (mirror of /utils/permissions.ts resolveRole)
// ---------------------------------------------------------------------------

const VALID_ROLES = new Set<string>([
  'platform_owner', 'platform_support', 'platform_catalog_editor', 'platform_analyst',
  'fleet_owner', 'fleet_manager', 'fleet_accountant', 'fleet_rental_desk', 'fleet_viewer',
  'driver', 'unassigned',
]);

/** Product-scoped admin roles — must not override platform superadmin for RBAC. */
const PRODUCT_ADMIN_ROLES = new Set([
  'fleet_admin', 'fleet_ops', 'driver_admin', 'driver_ops',
  'rides_admin', 'rides_ops', 'dash_admin', 'dash_ops', 'dash_concierge',
  'enterprise_admin', 'enterprise_ops',
]);

const PLATFORM_RAW_ROLES = [
  'superadmin', 'platform_owner', 'platform_support', 'platform_analyst',
] as const;

/** Canonical resolved platform staff roles — single source of truth for org bypass + staff gates. */
export const PLATFORM_RESOLVED_ROLES: ReadonlySet<Role> = new Set([
  'platform_owner',
  'platform_support',
  'platform_analyst',
]);

/** Raw JWT role strings treated as platform staff (includes legacy `superadmin`). */
export const PLATFORM_STAFF_RAW_ROLES: ReadonlySet<string> = new Set([
  ...PLATFORM_RAW_ROLES,
]);

function readRolesArray(meta: Record<string, unknown> | undefined): string[] {
  const raw = meta?.roles;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
    .map((r) => r.trim());
}

function collectAllJwtRoles(
  appMeta: Record<string, unknown>,
  _userMeta?: Record<string, unknown>,
): string[] {
  const roles = new Set<string>();
  if (typeof appMeta.role === 'string' && appMeta.role.trim()) {
    roles.add(appMeta.role.trim());
  }
  for (const r of readRolesArray(appMeta)) roles.add(r);
  return Array.from(roles);
}

/** Pick the RBAC role from app_metadata only; platform roles beat product admin roles. */
export function pickRawRoleForRbac(
  appMeta: Record<string, unknown>,
  _userMeta?: Record<string, unknown>,
): string {
  const allRoles = collectAllJwtRoles(appMeta);

  for (const platformRole of PLATFORM_RAW_ROLES) {
    if (allRoles.includes(platformRole)) return platformRole;
  }

  const appRole = typeof appMeta.role === 'string' ? appMeta.role.trim() : '';
  if (appRole && !PRODUCT_ADMIN_ROLES.has(appRole)) {
    return appRole;
  }

  // Prefer first non-product-admin role from roles[]
  for (const r of readRolesArray(appMeta)) {
    if (!PRODUCT_ADMIN_ROLES.has(r)) return r;
  }

  return '';
}

function resolveOrganizationId(
  appMeta: Record<string, unknown>,
  userId: string,
  resolved: Role,
): string | null {
  const fromApp = appMeta.organizationId;
  if (typeof fromApp === 'string' && fromApp.trim()) return fromApp.trim();
  if (resolved === 'fleet_owner') return userId;
  return null;
}

/**
 * Drivers often have fleet_id only on driver_profiles / fleet.drivers, not in JWT
 * app_metadata.organizationId (common after invite / hand-over). Heal org so
 * requireOrg endpoints (vehicles, drivers) work for weekly check-in + expenses.
 */
async function healDriverOrganizationId(userId: string): Promise<string | null> {
  try {
    const { getServiceClient } = await import('./service_client.ts');
    const sb = getServiceClient();

    const { data: profile } = await sb
      .from('driver_profiles')
      .select('fleet_id')
      .eq('user_id', userId)
      .maybeSingle();
    const fromProfile = typeof profile?.fleet_id === 'string' ? profile.fleet_id.trim() : '';
    if (fromProfile) return fromProfile;

    const { data: byId } = await sb
      .from('fleet_drivers')
      .select('organization_id')
      .eq('id', userId)
      .maybeSingle();
    const fromDriverId =
      typeof byId?.organization_id === 'string' ? byId.organization_id.trim() : '';
    if (fromDriverId) return fromDriverId;

    const { data: byUser } = await sb
      .from('fleet_drivers')
      .select('organization_id')
      .eq('user_id', userId)
      .maybeSingle();
    const fromUserCol =
      typeof byUser?.organization_id === 'string' ? byUser.organization_id.trim() : '';
    if (fromUserCol) return fromUserCol;
  } catch (err) {
    console.warn('[RBAC] healDriverOrganizationId failed', err);
  }
  return null;
}

export function hasPlatformStaffAccess(user: RbacUser): boolean {
  return PLATFORM_RESOLVED_ROLES.has(user.resolvedRole)
    || PLATFORM_STAFF_RAW_ROLES.has(user.rawRole);
}

/** Platform owner / superadmin only — full delete and other destructive platform ops. */
export function hasPlatformOwnerAccess(user: RbacUser): boolean {
  return user.resolvedRole === 'platform_owner'
    || user.rawRole === 'superadmin'
    || user.rawRole === 'platform_owner';
}

/**
 * Roam's own scheduled work calling its routes in-process: app.request(path, init, systemCallEnv()).
 * Only objects made here count, and a web request can never carry one, so nobody outside can be this caller.
 */
const systemEnvs = new WeakSet<object>();
export function systemCallEnv(): Record<string, unknown> {
  const env = {};
  systemEnvs.add(env);
  return env;
}
function isSystemCall(c: Context): boolean {
  const env = c.env as unknown;
  return typeof env === "object" && env !== null && systemEnvs.has(env);
}
const SYSTEM_USER: RbacUser = {
  userId: "", email: "Roam schedule", rawRole: "platform_owner", resolvedRole: "platform_owner", organizationId: null,
};

/**
 * Platform staff and owners are not signed in until the token is aal2.
 * Fleet owners and other product roles are left alone.
 * Returns null when the request may continue.
 */
export function platformMfaRequiredResponse(
  c: Context,
  user: RbacUser | null | undefined,
): Response | null {
  if (!user || isSystemCall(c)) return null;
  if (!hasPlatformStaffAccess(user) && !hasPlatformOwnerAccess(user)) return null;
  const authHeader = c.req.header("Authorization") ?? "";
  if (jwtAssuranceLevel(authHeader) === "aal2") return null;
  return c.json(
    {
      error: "Forbidden",
      message: "Two-step login required",
      code: "mfa_required",
    },
    403,
  ) as unknown as Response;
}

type SupabaseAuthUser = {
  id: string;
  email?: string | null;
  app_metadata?: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
};

export function rbacUserFromSupabaseUser(user: SupabaseAuthUser): RbacUser {
  const appMeta = (user.app_metadata || {}) as Record<string, unknown>;
  const meta = (user.user_metadata || {}) as Record<string, unknown>;
  const rawRole = pickRawRoleForRbac(appMeta, meta);
  const resolved = resolveRole(rawRole);
  return {
    userId: user.id,
    email: user.email || '',
    rawRole,
    resolvedRole: resolved,
    organizationId: resolveOrganizationId(appMeta, user.id, resolved),
  };
}

export function isPlatformStaffFromAuthUser(user: SupabaseAuthUser): boolean {
  return hasPlatformStaffAccess(rbacUserFromSupabaseUser(user));
}

export function isPlatformOwnerFromAuthUser(user: SupabaseAuthUser): boolean {
  return hasPlatformOwnerAccess(rbacUserFromSupabaseUser(user));
}

export function resolveRole(raw: string | null | undefined): Role {
  if (!raw) return 'unassigned';
  switch (raw) {
    case 'superadmin': return 'platform_owner';
    case 'admin':      return 'fleet_owner';
    case 'manager':    return 'fleet_manager';
    case 'viewer':     return 'fleet_viewer';
    // Enterprise customer seats → nearest fleet RBAC for /team/* gates
    case 'enterprise_owner':
      return 'fleet_owner';
    case 'enterprise_dispatcher':
    case 'enterprise_customs':
    case 'enterprise_warehouse':
      return 'fleet_manager';
    case 'enterprise_finance':
      return 'fleet_accountant';
    case 'enterprise_viewer':
      return 'fleet_viewer';
  }
  if (VALID_ROLES.has(raw)) return raw as Role;
  return 'unassigned';
}

/** Dashboard permissions follow an active staff seat. Driver checks keep resolvedRole. */
export function effectiveRole(user: RbacUser): Role {
  if (user.staffRole) {
    const seated = resolveRole(user.staffRole);
    if (seated !== 'unassigned') return seated;
  }
  return user.resolvedRole;
}

// ---------------------------------------------------------------------------
// 3. Role metadata (levels)
// ---------------------------------------------------------------------------

const ROLE_LEVELS: Record<Role, number> = {
  platform_owner:   1000,
  platform_support: 700,
  platform_catalog_editor: 720,
  platform_analyst: 500,
  fleet_owner:      900,
  fleet_manager:    700,
  fleet_accountant: 500,
  fleet_rental_desk: 400,
  fleet_viewer:     300,
  unassigned:       0,
  driver:           100,
};

// ---------------------------------------------------------------------------
// 4. Permission checks — catalog lives in @roam/auth-client
// ---------------------------------------------------------------------------

export function hasPermission(role: Role, permission: Permission): boolean {
  return catalogHasPermission(role, permission);
}

export function getRoleLevel(role: Role): number {
  return ROLE_LEVELS[role] ?? 0;
}

// ---------------------------------------------------------------------------
// 6. Supabase client (service-role for token validation)
// ---------------------------------------------------------------------------

let _supabase: ReturnType<typeof createClient> | null = null;
function getSupabase() {
  if (!_supabase) {
    _supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      requireServiceKey()
    );
  }
  return _supabase;
}

// ---------------------------------------------------------------------------
// 7. Middleware: requireAuth()
//
// Extracts the Bearer token, validates it via supabase.auth.getUser().
//
// Phase 2 of Fleet Data Isolation:
// - Added `strict` option to reject anon key (no passthrough)
// - Added `requireOrg` option to require organizationId in context
// - Feature flag `strict_auth` can globally enable strict mode
//
// Options:
// - strict: Reject anon key instead of passthrough (default: check feature flag)
// - requireOrg: Require organizationId in user context (default: false)
// - allowedEndpoints: Whitelist of endpoints that allow anon access even in strict mode
// ---------------------------------------------------------------------------

export interface RequireAuthOptions {
  /** Reject anon key instead of passthrough. If not set, checks `feature:strict_auth` flag. */
  strict?: boolean;
  /**
   * A company is required by default (company_gate.ts). This also closes the joining and
   * own-account addresses that list leaves open.
   */
  requireOrg?: boolean;
  /** Allow anon access for specific use cases (health check, public status). */
  allowAnon?: boolean;
}

function roleNameFromJoin(roles: unknown): string {
  const row = Array.isArray(roles) ? roles[0] : roles;
  if (!row || typeof row !== "object") return "";
  const name = (row as { name?: unknown }).name;
  return typeof name === "string" ? name : "";
}

async function loadAccessFacts(userId: string): Promise<{
  seats: AccessSeat[];
  ownedOrgs: OwnedOrg[];
  memberships: OpenMembership[];
}> {
  const { getServiceClient } = await import("./service_client.ts");
  const db = getServiceClient();
  const [seatRes, orgRes, memRes] = await Promise.all([
    db.schema("platform").from("user_roles")
      .select("id, status, scope_id, granted_at, roles(name)")
      .eq("user_id", userId)
      .eq("scope_type", "organization")
      .order("granted_at", { ascending: true })
      .order("id", { ascending: true }),
    db.from("organizations").select("id, product_line").eq("owner_id", userId),
    db.from("fleet_workforce_memberships")
      .select("organization_id, service_line, status")
      .eq("user_id", userId)
      .neq("status", "ended"),
  ]);
  if (seatRes.error) throw new Error(seatRes.error.message);
  if (orgRes.error) throw new Error(orgRes.error.message);
  if (memRes.error) throw new Error(memRes.error.message);

  const seats: AccessSeat[] = (seatRes.data || []).map((row) => {
    const rec = row as {
      id?: string;
      status?: string;
      scope_id?: string;
      granted_at?: string;
      roles?: unknown;
    };
    return {
      id: String(rec.id || ""),
      status: String(rec.status || ""),
      scopeId: typeof rec.scope_id === "string" ? rec.scope_id : "",
      roleName: roleNameFromJoin(rec.roles),
      grantedAt: String(rec.granted_at || ""),
    };
  });
  const ownedOrgs: OwnedOrg[] = [];
  for (const row of orgRes.data || []) {
    const rec = row as { id?: string; product_line?: string };
    const id = String(rec.id || "");
    if (!id) continue;
    const productLine: OwnedOrg["productLine"] =
      rec.product_line === "enterprise" ? "enterprise" : "fleet";
    ownedOrgs.push({ id, productLine });
  }
  const memberships: OpenMembership[] = (memRes.data || []).map((row) => {
    const rec = row as { organization_id?: string; service_line?: string; status?: string };
    return {
      organizationId: typeof rec.organization_id === "string" ? rec.organization_id : "",
      serviceLine: String(rec.service_line || ""),
      status: String(rec.status || ""),
    };
  }).filter((m) => m.organizationId);
  return { seats, ownedOrgs, memberships };
}

/**
 * Same access decision a signed-in request gets, for the login routes.
 * Staff (manager / accountant / viewer) get the Fleet portal from an active
 * seat, never from a role saved on the login. Fails closed on lookup errors.
 */
export async function resolveLoginAccess(user: SupabaseAuthUser): Promise<AccessDecision> {
  const appMeta = (user.app_metadata || {}) as Record<string, unknown>;
  const meta = (user.user_metadata || {}) as Record<string, unknown>;
  const rawRole = pickRawRoleForRbac(appMeta, meta);
  try {
    return resolveAccess({
      jwtRole: rawRole,
      jwtOrgId: resolveOrganizationId(appMeta, user.id, resolveRole(rawRole)),
      ...(await loadAccessFacts(user.id)),
    });
  } catch (err) {
    console.warn('[RBAC] login access lookup failed closed', err);
    return { rawRole: '', resolvedRole: 'unassigned', staffRole: null, organizationId: null, productLine: null, portal: false };
  }
}

export function requireAuth(options?: RequireAuthOptions) {
  return async (c: Context, next: Next) => {
    // Sub-apps mounted at `/` with `use("*", requireAuth)` would otherwise block
    // public auth routes registered later on the parent app (fleet-login, signup).
    const path = c.req.path || "";
    if (opensWithoutLogin(path)) {
      await next();
      return;
    }

    // Refresh the strict company isolation switch once per request. Turning it
    // off takes effect on the next request. If it can't be read, companies stay apart.
    try {
      const strictOrgIsolation = await refreshStrictOrgIsolationFlag();
      c.set("strictOrgIsolation", strictOrgIsolation);
    } catch (err) {
      console.warn("[RBAC] strict_org_isolation flag refresh failed; keeping companies apart", err);
      c.set("strictOrgIsolation", true);
    }

    if (isSystemCall(c)) {
      c.set("rbacUser", { ...SYSTEM_USER });
      await runAsMasterActor(SYSTEM_USER.email, () => next());
      return;
    }

    // A driver's kept work going in once the feature is on: the item names the driver, never the request.
    const added = await keptWorkBeingAdded(c);
    if (added) {
      const { data } = await getSupabase().auth.admin.getUserById(added.userId);
      const caller: RbacUser = { userId: added.userId, email: data?.user?.email || "", rawRole: "driver", resolvedRole: "driver", organizationId: added.orgId };
      c.set("rbacUser", caller);
      const no = await planGate(c, added.orgId, { userId: added.userId, driver: true, adding: true });
      if (no) return no;
      await runAsMasterActor(caller.email || caller.userId, () => next());
      return;
    }

    const authHeader = c.req.header('Authorization');
    const token = authHeader?.replace('Bearer ', '');

    if (!token) {
      return c.json({ error: 'Unauthorized: No token provided' }, 401);
    }

    const sb = getSupabase();

    try {
      const { data, error } = await sb.auth.getUser(token);

      if (error || !data?.user) {
        const errMsg = (error?.message || '').toLowerCase();
        // Banned/suspended users must never become anon/admin passthrough
        if (
          errMsg.includes('ban') ||
          errMsg.includes('suspend') ||
          errMsg.includes('disabled') ||
          errMsg.includes('forbidden')
        ) {
          console.warn('[RBAC] Rejected banned/suspended user');
          return c.json({
            error: 'Forbidden: Account suspended',
            code: 'ACCOUNT_SUSPENDED',
            message: 'Your account has been suspended. Please contact support.',
          }, 403);
        }

        // Token is likely the anon key
        if (options?.allowAnon) {
          c.set('rbacUser', null);
          await next();
          return;
        }

        // Always reject non-user JWTs — no fleet_owner passthrough
        console.warn('[RBAC] Rejected anon/non-user token - valid JWT required');
        return c.json({
          error: 'Unauthorized: Valid authentication required',
          code: 'AUTH_REQUIRED',
          message: 'This endpoint requires a valid user session. Please log in.',
        }, 401);
      }

      const appMeta = (data.user.app_metadata || {}) as Record<string, unknown>;
      const meta = data.user.user_metadata || {};
      const rawRole = pickRawRoleForRbac(appMeta, meta);
      const jwtOrg = resolveOrganizationId(appMeta, data.user.id, resolveRole(rawRole));
      let decision = readAccessCache<AccessDecision>(data.user.id);
      if (!decision) {
        try {
          decision = resolveAccess({
            jwtRole: rawRole,
            jwtOrgId: jwtOrg,
            ...(await loadAccessFacts(data.user.id)),
          });
          if (canRememberAccess(decision)) writeAccessCache(data.user.id, decision);
        } catch (seatErr) {
          console.warn('[RBAC] access lookup failed closed', seatErr);
          decision = resolveAccess({
            jwtRole: rawRole === 'driver' || rawRole === 'courier' ? rawRole : '',
            jwtOrgId: null,
            seats: [],
            ownedOrgs: [],
            memberships: [],
          });
        }
      }

      if (!decision.organizationId && decision.rawRole === 'driver') {
        const healed = await healDriverOrganizationId(data.user.id);
        if (healed) decision = { ...decision, organizationId: healed };
      }

      const rbacUser: RbacUser = {
        userId: data.user.id,
        email: data.user.email || '',
        rawRole: decision.rawRole,
        resolvedRole: decision.resolvedRole,
        organizationId: decision.organizationId,
        staffRole: decision.staffRole,
        productLine: decision.productLine,
        portal: decision.portal,
      };

      c.set('rbacUser', rbacUser);

      // No company means no company data, on every route (see company_gate.ts for the short list
      // of joining / own-account steps). requireOrg closes even those for a route that asks.
      const gate = companyGate(
        { ...rbacUser, trustedRoles: collectAllJwtRoles(appMeta) },
        c.req.method,
        path,
        jwtAssuranceLevel(authHeader ?? "") === "aal2",
      );
      if (gate === "needs_two_step") {
        return c.json({ error: "Forbidden", message: "Two-step login required", code: "mfa_required" }, 403);
      }
      if (gate === "staff_only") {
        console.warn(`[RBAC] driver login refused ${c.req.method} ${path} (user ${rbacUser.userId})`);
        return c.json({ error: "Forbidden", code: "STAFF_ONLY", message: "This is for fleet staff." }, 403);
      }
      const isPlatformRole = ['platform_owner', 'platform_support', 'platform_catalog_editor', 'platform_analyst'].includes(rbacUser.resolvedRole);
      const closedByRoute = options?.requireOrg === true && !rbacUser.organizationId && !isPlatformRole;
      if (gate === "needs_company" || closedByRoute) {
        console.warn(`[RBAC] no company: user ${rbacUser.userId} (role=${rbacUser.resolvedRole}) refused ${c.req.method} ${path}`);
        return c.json({
          error: 'Forbidden: Organization context required',
          code: 'ORG_REQUIRED',
          message: 'Your account is not associated with an organization. Please contact support.',
        }, 403);
      }

      // Is this in the company's package? (plan_gate.ts)
      const outsidePlan = await planGate(c, rbacUser.organizationId, { userId: rbacUser.userId, driver: isFieldWorker(rbacUser) });
      if (outsidePlan) return outsidePlan;

      await runAsMasterActor(rbacUser.email || rbacUser.userId, () => next());
    } catch (err) {
      // Fail closed — never synthesize fleet_owner on auth errors
      console.error('[RBAC] Auth error (fail closed):', err);
      return c.json({
        error: 'Authentication error',
        code: 'AUTH_ERROR',
      }, 500);
    }
  };
}

/**
 * Middleware for endpoints that MUST have organization context.
 * Combines requireAuth() with requireOrg: true.
 * 
 * Use this for fleet data endpoints like /drivers, /trips, /ledger.
 */
export function requireAuthWithOrg(options?: Omit<RequireAuthOptions, 'requireOrg'>) {
  return requireAuth({ ...options, requireOrg: true });
}

// ---------------------------------------------------------------------------
// 8. Middleware: requirePermission(permission)
//
// Must be placed AFTER requireAuth() in the middleware chain.
// Checks that the authenticated user's resolved role includes the given
// permission. Returns 403 if not.
// ---------------------------------------------------------------------------

export function requirePermission(permission: Permission) {
  return requireAnyPermission(permission);
}

/** Pass if the role has any of the listed permissions (rollout aliases). */
export function requireAnyPermission(...permissions: Permission[]) {
  return async (c: Context, next: Next) => {
    const user = c.get('rbacUser') as RbacUser | undefined;

    if (!user) {
      console.log(`[RBAC] requireAnyPermission(${permissions.join('|')}): No rbacUser in context — did you forget requireAuth()?`);
      return c.json({ error: 'Unauthorized: No user context' }, 401);
    }

    const ok = permissions.some((p) => hasPermission(effectiveRole(user), p));
    if (!ok) {
      console.log(`[RBAC] FORBIDDEN: User ${user.userId} (role=${user.resolvedRole}) missing any of "${permissions.join(', ')}"`);
      return c.json({
        error: 'Forbidden',
        message: `You do not have the required permission.`,
        required: permissions,
        currentRole: user.resolvedRole,
      }, 403);
    }

    await next();
  };
}

// ---------------------------------------------------------------------------
// 9. Middleware: requireRole(minimumLevel)
//
// Alternative to permission check — ensures the user's role level is >=
// the specified minimum. Useful for broad "must be at least fleet_manager"
// checks.
// ---------------------------------------------------------------------------

export function requireRole(minimumLevel: number) {
  return async (c: Context, next: Next) => {
    const user = c.get('rbacUser') as RbacUser | undefined;

    if (!user) {
      return c.json({ error: 'Unauthorized: No user context' }, 401);
    }

    const userLevel = getRoleLevel(user.resolvedRole);
    if (userLevel < minimumLevel) {
      console.log(`[RBAC] ROLE_LEVEL: User ${user.userId} (role=${user.resolvedRole}, level=${userLevel}) below minimum ${minimumLevel}`);
      return c.json({
        error: 'Forbidden',
        message: `Insufficient role level. Required: ${minimumLevel}, yours: ${userLevel}.`,
        currentRole: user.resolvedRole,
        currentLevel: userLevel,
        requiredLevel: minimumLevel,
      }, 403);
    }

    await next();
  };
}

// ---------------------------------------------------------------------------
// 10. Middleware: requirePlatformStaff()
//
// Wave 5 DRY: Replaces byte-identical checks in part_sourcing_routes,
// maintenance_routes, pending_vehicle_catalog_routes.
// Requires platform_owner, platform_support, platform_analyst, or legacy superadmin.
// ---------------------------------------------------------------------------

export function requirePlatformStaff() {
  return async (c: Context, next: Next) => {
    const user = c.get('rbacUser') as RbacUser | undefined;

    if (!user) {
      return c.json({ error: 'Unauthorized: No user context' }, 401);
    }

    if (!hasPlatformStaffAccess(user)) {
      console.log(`[RBAC] PLATFORM_STAFF: User ${user.userId} (role=${user.resolvedRole}) denied platform staff access`);
      return c.json({
        error: 'Forbidden',
        message: 'Only platform staff (owner, support, or analyst) can access this resource.',
        currentRole: user.resolvedRole,
      }, 403);
    }

    const mfaBlock = platformMfaRequiredResponse(c, user);
    if (mfaBlock) return mfaBlock;

    await next();
  };
}

/**
 * For addresses that change something: platform staff with the two-step login done, but an
 * analyst only looks (same rule as dominionPermissions.ts). Use requirePlatformStaff() for looking.
 */
export function requirePlatformStaffToChange() {
  const staff = requirePlatformStaff();
  return async (c: Context, next: Next) => {
    let passed = false;
    const refused = await staff(c, async () => { passed = true; });
    if (!passed) return refused;
    if ((c.get('rbacUser') as RbacUser).resolvedRole === 'platform_analyst') {
      return c.json({ error: 'View only', message: 'Your access is look-only. Ask an owner to make this change.' }, 403);
    }
    await next();
  };
}

// ---------------------------------------------------------------------------
// 11. Utility: assertPlatformStaffResponse()
//
// Wave 5 DRY: Inline-call version for existing route patterns that use
// `const denied = assertFn(c); if (denied) return denied;`
// Returns a Response if access denied, or null if allowed.
// ---------------------------------------------------------------------------

export function assertPlatformStaffResponse(c: Context): Response | null {
  const user = c.get('rbacUser') as RbacUser | undefined;
  if (!user) {
    return c.json({ error: 'Unauthorized: No user context' }, 401) as unknown as Response;
  }
  if (!hasPlatformStaffAccess(user)) {
    console.log(`[RBAC] PLATFORM_STAFF: User ${user.userId} (role=${user.resolvedRole}) denied platform staff access`);
    return c.json({
      error: 'Forbidden',
      message: 'Only platform staff (owner, support, or analyst) can access this resource.',
    }, 403) as unknown as Response;
  }
  return platformMfaRequiredResponse(c, user);
}/**
 * The signed-in caller's company, from a bearer token. For routes the middleware skips
 * (e.g. /upload). DSH CR-09: a fill photo's fixed key must use this, never a form field.
 */
export async function callerOrganizationIdFromToken(token: string | undefined | null): Promise<string | null> {
  if (!token) return null;
  try {
    const { data, error } = await getSupabase().auth.getUser(token);
    if (error || !data?.user) return null;
    const decision = await resolveLoginAccess(data.user);
    if (decision.organizationId) return decision.organizationId;
    if (decision.rawRole === 'driver') return await healDriverOrganizationId(data.user.id);
    return null;
  } catch {
    return null;
  }
}
