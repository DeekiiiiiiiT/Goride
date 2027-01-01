/**
 * RBAC Permission System — Roam Fleet
 *
 * Single source of truth for all roles, permissions, and access-control helpers.
 * This file is pure TypeScript — no React, no side-effects, no imports from
 * components or services.  It can be imported on both client and (in a copy)
 * server side.
 *
 * Created: Phase 1 of the RBAC rollout (see /solution.md).
 */

// ---------------------------------------------------------------------------
// 1. Roles
// ---------------------------------------------------------------------------

/**
 * Every role the system recognises.
 * Legacy values ('superadmin', 'admin') are kept so that existing Supabase
 * Auth user_metadata values still type-check; `resolveRole()` maps them to
 * their canonical equivalents at runtime.
 */
export type Role =
  // Platform-level (Super Admin side)
  | 'platform_owner'
  | 'platform_support'
  | 'platform_catalog_editor'
  | 'platform_analyst'
  // Product admin roles (product-specific admin access)
  | 'dash_admin'
  | 'dash_ops'
  | 'rides_admin'
  | 'rides_ops'
  | 'driver_admin'
  | 'driver_ops'
  | 'haul_admin'
  | 'haul_ops'
  | 'courier_admin'
  | 'courier_ops'
  | 'dash_concierge'
  | 'fleet_admin'
  | 'fleet_ops'
  | 'enterprise_admin'
  | 'enterprise_ops'
  // Customer-level (Fleet Manager side)
  | 'fleet_owner'
  | 'fleet_manager'
  | 'fleet_accountant'
  | 'fleet_rental_desk'
  | 'fleet_viewer'
  // Driver
  | 'driver'
  | 'unassigned'
  // Hauler (Roam Haul consumer)
  | 'hauler'
  /** Roam Plug public driver. No fleet org and no fleet money access. */
  | 'explorer_user';

/** Roles that have historically been stored in Supabase user_metadata. */
export type LegacyRole = 'superadmin' | 'admin' | 'manager' | 'viewer';

export type AnyRole = Role | LegacyRole;

// ---------------------------------------------------------------------------
// 2. Role metadata
// ---------------------------------------------------------------------------

export type RoleTier = 'platform' | 'customer' | 'driver';

export interface RoleMeta {
  level: number;
  label: string;
  description: string;
  tier: RoleTier;
}

export const ROLE_META: Record<Role, RoleMeta> = {
  // Platform
  platform_owner: {
    level: 1000,
    label: 'Platform Owner',
    description: 'Full platform sovereignty — unrestricted access to everything.',
    tier: 'platform',
  },
  platform_support: {
    level: 700,
    label: 'Platform Support',
    description: 'View customer accounts, stations, tolls. Cannot change platform settings.',
    tier: 'platform',
  },
  platform_catalog_editor: {
    level: 720,
    label: 'Catalog editor',
    description: 'Import and maintain Dominion parts catalog by area.',
    tier: 'platform',
  },
  platform_analyst: {
    level: 500,
    label: 'Platform Analyst',
    description: 'Read-only analytics across all customers.',
    tier: 'platform',
  },

  // Product Admin roles
  dash_admin: {
    level: 800,
    label: 'Dash Admin',
    description: 'Full access to Roam Rush admin — merchants, orders, payouts.',
    tier: 'platform',
  },
  dash_ops: {
    level: 600,
    label: 'Dash Operations',
    description: 'Manage merchants and orders in Roam Rush.',
    tier: 'platform',
  },
  rides_admin: {
    level: 800,
    label: 'Rides Admin',
    description: 'Full access to Roam Rides admin — fares, surge, ride ops.',
    tier: 'platform',
  },
  rides_ops: {
    level: 600,
    label: 'Rides Operations',
    description: 'Manage fare rules and surge pricing.',
    tier: 'platform',
  },
  driver_admin: {
    level: 800,
    label: 'Driver Admin',
    description: 'Full access to Driver admin — compliance, support.',
    tier: 'platform',
  },
  driver_ops: {
    level: 600,
    label: 'Driver Operations',
    description: 'Manage driver compliance and support tools.',
    tier: 'platform',
  },
  haul_admin: {
    level: 800,
    label: 'Haul Admin',
    description: 'Full access to Roam Haul admin — catalog, transport, hauler ops.',
    tier: 'platform',
  },
  haul_ops: {
    level: 600,
    label: 'Haul Operations',
    description: 'Manage haulage catalog and hauler operations.',
    tier: 'platform',
  },
  courier_admin: {
    level: 800,
    label: 'Courier Admin',
    description: 'Full access to Dash Courier admin — workforce, compliance, deliveries.',
    tier: 'platform',
  },
  courier_ops: {
    level: 600,
    label: 'Courier Operations',
    description: 'Manage courier compliance and delivery support tools.',
    tier: 'platform',
  },
  dash_concierge: {
    level: 500,
    label: 'In-House Buyer',
    description: 'Place In-House orders from the ops desk.',
    tier: 'platform',
  },
  fleet_admin: {
    level: 800,
    label: 'Fleet Admin',
    description: 'Roam Fleet product admin — rideshare fleet manager accounts.',
    tier: 'platform',
  },
  fleet_ops: {
    level: 600,
    label: 'Fleet Operations',
    description: 'Approve and support rideshare fleet manager signups.',
    tier: 'platform',
  },
  enterprise_admin: {
    level: 800,
    label: 'Enterprise Admin',
    description: 'Roam Enterprise platform administration.',
    tier: 'platform',
  },
  enterprise_ops: {
    level: 600,
    label: 'Enterprise Operations',
    description: 'Multi-vertical fleet platform operations.',
    tier: 'platform',
  },

  // Customer
  fleet_owner: {
    level: 900,
    label: 'Fleet Owner',
    description: 'Full access to the organisation — drivers, vehicles, finances, settings.',
    tier: 'customer',
  },
  fleet_manager: {
    level: 700,
    label: 'Fleet Manager',
    description: 'Manage drivers, vehicles, fuel, tolls, trips. Cannot change settings or invite users.',
    tier: 'customer',
  },
  fleet_accountant: {
    level: 500,
    label: 'Fleet Accountant',
    description: 'View-only access to financial data, fuel logs, reports, and transactions.',
    tier: 'customer',
  },
  fleet_rental_desk: {
    level: 400,
    label: 'Rental desk',
    description: 'Books rentals, hands cars over, takes them back and takes payments.',
    tier: 'customer',
  },
  fleet_viewer: {
    level: 300,
    label: 'Fleet Viewer',
    description: 'Dashboard view only.',
    tier: 'customer',
  },
  unassigned: {
    level: 0,
    label: 'No dashboard access',
    description: 'No fleet dashboard permissions.',
    tier: 'customer',
  },

  // Driver
  driver: {
    level: 100,
    label: 'Driver',
    description: 'Driver portal — earnings, expenses, trips, profile.',
    tier: 'driver',
  },
  hauler: {
    level: 100,
    label: 'Hauler',
    description: 'Roam Haul — freight dispatch, manifest, earnings.',
    tier: 'driver',
  },
  explorer_user: {
    level: 50,
    label: 'Roam Plug',
    description: 'Personal garage, fuel log, and place pins. No fleet access.',
    tier: 'driver',
  },
};

// ---------------------------------------------------------------------------
// 3. Permissions
// ---------------------------------------------------------------------------

/**
 * Every discrete permission in the app.
 * Naming convention:  <domain>.<action>
 *   - nav.*          → allowed to see a sidebar page
 *   - <entity>.*     → allowed to perform an action on that entity
 */
export type Permission =
  // Navigation / page access
  | 'nav.dashboard'
  | 'nav.imports'
  | 'nav.drivers'
  | 'nav.vehicles'
  | 'nav.vehicle_analytics'
  | 'nav.maintenance'
  | 'nav.fleet'
  | 'nav.fuel_overview'
  | 'nav.fuel_review_queue'
  | 'nav.fuel_audit'
  | 'nav.fuel_integrity_gap'
  | 'nav.fuel_reconciliation'
  | 'nav.fuel_cards'
  | 'nav.fuel_logs'
  | 'nav.fuel_reports'
  | 'nav.fuel_configuration'
  | 'nav.toll_logs'
  | 'nav.toll_reconciliation'
  | 'nav.toll_tag_inventory'
  | 'nav.toll_claimable_loss'
  | 'nav.toll_analytics'
  | 'nav.trips'
  | 'nav.reports'
  | 'nav.financial_analytics'
  | 'nav.transaction_list'
  | 'nav.performance'
  | 'nav.tier_config'
  | 'nav.user_management'
  | 'nav.settings'
  | 'nav.database_management'
  // Roam Rush fleet add-on pages
  | 'nav.couriers'
  | 'nav.courier_analytics'
  | 'nav.deliveries'
  | 'nav.delivery_analytics'
  | 'nav.courier_settlements'
  | 'nav.supply_health'
  | 'courier.invite'
  | 'courier.assign_vehicle'
  | 'courier.view_cash_balance'
  // Drivers
  | 'drivers.create'
  | 'drivers.edit'
  | 'drivers.delete'
  | 'drivers.view'
  | 'drivers.location.view'
  // Vehicles
  | 'vehicles.create'
  | 'vehicles.edit'
  | 'vehicles.delete'
  | 'vehicles.view'
  | 'maintenance.approve'
  | 'maintenance.inspect'
  /** Allow operating on a fleet vehicle that has no catalog match (platform-only). */
  | 'vehicles.bypass_catalog_gate'
  // Fuel
  | 'fuel.approve'
  | 'fuel.split_cash_override'
  | 'fuel.reject'
  | 'fuel.create_entry'
  | 'fuel.edit_entry'
  | 'fuel.delete_entry'
  | 'fuel.view'
  | 'fuel.finalize'
  | 'fuel.configure'
  | 'fuel.reopen'
  | 'fuel.accept_unexplained'
  | 'fuel.second_approve'
  | 'fuel.export'
  // Toll
  | 'toll.manage'
  | 'toll.view'
  // Transactions
  | 'transactions.approve'
  | 'transactions.reject'
  | 'transactions.edit'
  | 'transactions.view'
  | 'transactions.export'
  // Driver Settlements desk (Phase 3) — write perms; accountant does NOT get these
  | 'settlements.collect'
  | 'settlements.pay'
  | 'settlements.write_off'
  | 'settlements.reverse'
  | 'settlements.approve'
  // Reports
  | 'reports.generate'
  | 'reports.export'
  | 'reports.view'
  // Settings & Users
  | 'settings.edit'
  | 'users.invite'
  | 'users.edit_role'
  | 'users.remove'
  | 'users.view'
  | 'users.suspend'
  | 'users.send_reset_email'
  | 'workforce.approve'
  | 'workforce.pause'
  | 'workforce.remove'
  | 'fleet_tag.set'
  // Data
  | 'data.import'
  | 'catalog.import'
  | 'data.export'
  | 'data.backfill'
  // Expense Hub — must stay in this catalog. The server imports this file.
  | 'expenses.view'
  | 'expenses.export'
  | 'expenses.create'
  | 'expenses.approve'
  | 'expenses.pay'
  | 'expenses.manage_rules'
  | 'expenses.manage_vendors'
  // Week Reconciliation wizard
  | 'recon.view'
  | 'recon.prepare'
  | 'recon.approve'
  | 'recon.external_sources'
  // Fleet inventory & asset management (EAM)
  | 'inventory.view'
  | 'inventory.move'
  | 'inventory.adjust'
  | 'inventory.approve'
  | 'inventory.kits.manage'
  | 'inventory.purchasing'
  | 'inventory.report'
  | 'inventory.export'
  // Car rental (docs/plans/fleet-rental.md section 3)
  | 'rentals.view'
  | 'rentals.manage'
  | 'rentals.money'
  | 'rentals.licence'
  | 'rentals.override'
  | 'rentals.settings';

// ---------------------------------------------------------------------------
// 4. Role → Permissions map
// ---------------------------------------------------------------------------

/** All customer-level permissions (fleet_owner gets all of these). */
const ALL_CUSTOMER_PERMISSIONS: Permission[] = [
  // Nav
  'nav.dashboard',
  'nav.imports',
  'nav.drivers',
  'nav.vehicles',
  'nav.vehicle_analytics',
  'nav.maintenance',
  'nav.fleet',
  'nav.fuel_overview',
  'nav.fuel_review_queue',
  'nav.fuel_audit',
  'nav.fuel_integrity_gap',
  'nav.fuel_reconciliation',
  'nav.fuel_cards',
  'nav.fuel_logs',
  'nav.fuel_reports',
  'nav.fuel_configuration',
  'nav.toll_logs',
  'nav.toll_reconciliation',
  'nav.toll_tag_inventory',
  'nav.toll_claimable_loss',
  'nav.toll_analytics',
  'nav.trips',
  'nav.reports',
  'nav.financial_analytics',
  'nav.transaction_list', // gates Ledgers desk (display label; id unchanged)
  'nav.performance',
  'nav.tier_config',
  'nav.user_management',
  'nav.settings',
  'nav.database_management',
  'nav.couriers',
  'nav.courier_analytics',
  'nav.deliveries',
  'nav.delivery_analytics',
  'nav.courier_settlements',
  'nav.supply_health',
  'courier.invite',
  'courier.assign_vehicle',
  'courier.view_cash_balance',
  // Actions
  'drivers.create', 'drivers.edit', 'drivers.delete', 'drivers.view',
  'drivers.location.view',
  'vehicles.create', 'vehicles.edit', 'vehicles.delete', 'vehicles.view', 'maintenance.approve', 'maintenance.inspect',
  // NOTE: 'vehicles.bypass_catalog_gate' is intentionally NOT granted to fleet
  // roles — only platform_owner gets it (added explicitly below).
  'fuel.approve', 'fuel.split_cash_override', 'fuel.reject', 'fuel.create_entry', 'fuel.edit_entry', 'fuel.delete_entry', 'fuel.view', 'fuel.export',
  'fuel.finalize', 'fuel.configure', 'fuel.reopen', 'fuel.accept_unexplained', 'fuel.second_approve',
  'toll.manage', 'toll.view',
  'transactions.approve', 'transactions.reject', 'transactions.edit', 'transactions.view', 'transactions.export',
  'settlements.collect', 'settlements.pay', 'settlements.write_off', 'settlements.reverse', 'settlements.approve',
  'reports.generate', 'reports.export', 'reports.view',
  'settings.edit',
  'users.view', 'users.invite', 'users.edit_role', 'users.suspend', 'users.remove', 'users.send_reset_email',
  'workforce.approve', 'workforce.pause', 'workforce.remove', 'fleet_tag.set',
  'data.import', 'data.export', 'data.backfill',
  'expenses.view', 'expenses.export', 'expenses.create', 'expenses.approve',
  'expenses.pay', 'expenses.manage_rules', 'expenses.manage_vendors',
  'recon.view', 'recon.prepare', 'recon.approve',
  'inventory.view', 'inventory.move', 'inventory.adjust', 'inventory.kits.manage',
  'inventory.purchasing', 'inventory.export', 'inventory.report',
  // Write-off approvals were removed (5 Nov cut-down); approve now guards reverse,
  // driver-report resolve and alert actions, which owners/managers must be able to do.
  'inventory.approve',
  'rentals.view', 'rentals.manage', 'rentals.money', 'rentals.licence', 'rentals.override', 'rentals.settings',
];

/** Expense Hub permissions. Owner and manager get all; accountant gets view + export. */
export const EXPENSE_HUB_PERMISSIONS = [
  'expenses.view',
  'expenses.export',
  'expenses.create',
  'expenses.approve',
  'expenses.pay',
  'expenses.manage_rules',
  'expenses.manage_vendors',
] as const satisfies readonly Permission[];

const FLEET_MANAGER_PERMISSIONS: Permission[] = ALL_CUSTOMER_PERMISSIONS.filter(
  (p) =>
    // Remove settings, user management, database management
    p !== 'nav.settings' &&
    p !== 'nav.database_management' &&
    p !== 'settings.edit' &&
    p !== 'users.invite' &&
    p !== 'users.edit_role' &&
    p !== 'users.suspend' &&
    p !== 'users.remove' &&
    p !== 'users.send_reset_email' &&
    p !== 'workforce.remove' &&
    p !== 'fleet_tag.set' &&
    p !== 'data.backfill' &&
    p !== 'fuel.split_cash_override'
);

const FLEET_ACCOUNTANT_PERMISSIONS: Permission[] = [
  // Nav — limited set
  'nav.dashboard',
  'nav.fuel_logs',
  'nav.fuel_reports',
  'nav.fuel_reconciliation',
  'nav.financial_analytics',
  'nav.transaction_list',
  'nav.reports',
  // Actions — view & export only
  'drivers.view',
  'vehicles.view',
  'fuel.view',
  'fuel.finalize',
  'fuel.configure',
  'fuel.reopen',
  'fuel.accept_unexplained',
  'fuel.second_approve',
  'fuel.export',
  'toll.view',
  'nav.toll_tag_inventory',
  'transactions.view',
  'transactions.export',
  'reports.view',
  'reports.export',
  'data.export',
  'expenses.view',
  'expenses.export',
  'recon.view',
  'recon.prepare',
  'recon.approve',
  'inventory.view',
  'inventory.approve',
  'inventory.purchasing',
  'inventory.export',
  'rentals.view',
  'rentals.money',
];

/** Counter staff at a rental company: rentals and nothing else about money or people. */
const FLEET_RENTAL_DESK_PERMISSIONS: Permission[] = [
  'nav.dashboard',
  'vehicles.view',
  'rentals.view',
  'rentals.manage',
  'rentals.money',
];

const FLEET_VIEWER_PERMISSIONS: Permission[] = [
  'nav.dashboard',
  'nav.maintenance',
  'reports.view',
  'recon.view',
  'inventory.view',
  'toll.view',
  'nav.toll_tag_inventory',
  'rentals.view',
];

/**
 * Master map:  Role  →  Permission[]
 *
 * Platform roles are not mapped here because they operate in the Admin Portal
 * which has its own, separate navigation.  Platform permissions will be added
 * in Phase 11 when we gate the Admin sidebar.
 *
 * The `driver` role is empty because drivers use a completely separate code
 * path (DriverLayout / DriverPortal) that never consults this map.
 */
export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  // Platform (empty for now — Phase 11)
  // platform_owner explicitly gets the catalog-gate bypass for emergency
  // overrides (e.g. backfill / migration tools). No customer role gets it.
  platform_owner: [...ALL_CUSTOMER_PERMISSIONS, 'vehicles.bypass_catalog_gate', 'recon.external_sources', 'catalog.import'],
  platform_catalog_editor: ['catalog.import'],
  platform_support: ['recon.external_sources'],
  platform_analyst: [],

  // Product Admin roles — operate in their own admin portals, not Fleet UI
  dash_admin: [],
  dash_ops: [],
  rides_admin: [],
  rides_ops: [],
  driver_admin: [],
  driver_ops: [],
  haul_admin: [],
  haul_ops: [],
  courier_admin: [],
  courier_ops: [],
  dash_concierge: [],
  // Roam product admins, not fleet seats. Empty so the server catalog type-checks.
  fleet_admin: [],
  fleet_ops: [],
  enterprise_admin: [],
  enterprise_ops: [],

  // Customer
  fleet_owner: ALL_CUSTOMER_PERMISSIONS,
  fleet_manager: FLEET_MANAGER_PERMISSIONS,
  fleet_accountant: FLEET_ACCOUNTANT_PERMISSIONS,
  fleet_rental_desk: FLEET_RENTAL_DESK_PERMISSIONS,
  fleet_viewer: FLEET_VIEWER_PERMISSIONS,

  unassigned: [],

  // Driver — car kit reports only (assigned vehicle enforced server-side)
  driver: ['inventory.report', 'maintenance.inspect'],
  hauler: [],
  explorer_user: [],
};

// ---------------------------------------------------------------------------
// 5. Helper functions
// ---------------------------------------------------------------------------

/** All canonical role strings for quick lookup. */
export const VALID_ROLES = new Set<string>(Object.keys(ROLE_META));

const LEGACY_ASSIGNABLE_ROLES = new Set<string>(['superadmin', 'admin', 'manager', 'viewer']);

/** Roles that may be written via server-side assignUserRoles. */
export function isAssignableRole(raw: string): boolean {
  const r = (raw ?? '').trim();
  if (!r) return false;
  return VALID_ROLES.has(r) || LEGACY_ASSIGNABLE_ROLES.has(r);
}

/**
 * Map a raw role string (possibly a legacy value from Supabase user_metadata)
 * to a canonical `Role`.
 *
 *   'superadmin' → 'platform_owner'
 *   'admin'      → 'fleet_owner'
 *   'manager'    → 'fleet_manager'     (legacy TeamMember value)
 *   'viewer'     → 'fleet_viewer'      (legacy TeamMember value)
 *   valid Role   → pass through
 *   unknown      → 'fleet_viewer'      (safest fallback — minimal access)
 */
export function resolveRole(raw: string | null | undefined): Role {
  if (!raw) return 'unassigned';

  // Legacy mappings
  switch (raw) {
    case 'superadmin': return 'platform_owner';
    case 'admin':      return 'fleet_owner';
    case 'manager':    return 'fleet_manager';
    case 'viewer':     return 'fleet_viewer';
  }

  // Already a canonical role?
  if (VALID_ROLES.has(raw)) return raw as Role;

  // Unknown → no dashboard access
  return 'unassigned';
}

/** Check whether a role has a specific permission. */
export function hasPermission(role: Role, permission: Permission): boolean {
  const perms = ROLE_PERMISSIONS[role];
  if (!perms) return false;
  return perms.includes(permission);
}

/** Return every permission granted to a role. */
export function getPermissions(role: Role): readonly Permission[] {
  return ROLE_PERMISSIONS[role] ?? [];
}

/** Return the numeric level for a role (higher = more powerful). */
export function getRoleLevel(role: Role): number {
  return ROLE_META[role]?.level ?? 0;
}

/**
 * Can `managerRole` manage (edit/remove) a user who currently holds `targetRole`?
 * Rule: your level must be strictly greater than the target's level.
 */
export function canManageRole(managerRole: Role, targetRole: Role): boolean {
  return getRoleLevel(managerRole) > getRoleLevel(targetRole);
}

// ---------------------------------------------------------------------------
// 6. Sidebar page ID → required permission map
// ---------------------------------------------------------------------------

/**
 * Maps each sidebar page ID (the string passed to `onNavigate` in AppLayout)
 * to the `nav.*` permission required to see / access it.
 *
 * If a page ID is not in this map, it defaults to VISIBLE (safe fallback so
 * we never accidentally hide something that has no permission defined yet).
 */
export const PAGE_PERMISSION_MAP: Record<string, Permission> = {
  // Top-level
  'dashboard':          'nav.dashboard',
  'imports':            'nav.imports',
  'fleet-financials':   'nav.financial_analytics',
  'fleet-statements':   'nav.financial_analytics',
  'driver-settlements': 'nav.financial_analytics',
  'driver-payouts':     'nav.financial_analytics',
  'indrive-wallet':     'nav.financial_analytics',
  'drivers':            'nav.drivers',
  'driver-analytics':   'nav.drivers',
  'earnings-policy':    'nav.tier_config',
  'earnings':           'nav.tier_config',
  'wallet':             'nav.tier_config',
  'performance':        'nav.performance',
  'tier-config':        'nav.tier_config',
  'tier-config-legacy': 'nav.tier_config',
  'vehicles':           'nav.vehicles',
  'vehicle-analytics':  'nav.vehicle_analytics',
  'maintenance-hub':    'nav.maintenance',
  'fleet':              'nav.fleet',
  'inventory':          'inventory.view',
  'rentals':            'rentals.view',
  'fuel-management':    'nav.fuel_reports',
  'fuel-overview':      'nav.fuel_reports',
  'fuel-analytics':     'nav.fuel_reports',
  'fuel-reimbursements':'nav.fuel_review_queue',
  'fuel-audit':         'nav.fuel_audit',
  'fuel-integrity-gap': 'nav.fuel_integrity_gap',
  'fuel-reconciliation':'nav.fuel_reconciliation',
  'fuel-cards':         'nav.fuel_cards',
  'fuel-logs':          'nav.fuel_logs',
  'fuel-integrity':     'nav.fuel_logs',
  'fuel-flags':         'nav.fuel_logs',
  'fuel-reports':       'nav.fuel_reports',
  'fuel-configuration': 'nav.fuel_configuration',
  'toll-logs':          'nav.toll_logs',
  'toll-tags':          'nav.toll_reconciliation',
  'tag-inventory':      'nav.toll_tag_inventory',
  'claimable-loss':     'nav.toll_claimable_loss',
  'toll-analytics':     'nav.toll_analytics',
  'toll-rate-drift':    'nav.toll_analytics',
  'toll-low-balance':   'nav.toll_tag_inventory',
  'trips':              'nav.trips',
  'trip-analytics':     'nav.trips',
  'reports':            'nav.reports',
  'transactions':       'nav.financial_analytics',
  'business-finance':   'nav.financial_analytics',
  'expense-hub':        'expenses.view',
  'transaction-list':   'nav.transaction_list',
  'couriers':           'nav.couriers',
  'courier-analytics':  'nav.courier_analytics',
  'deliveries':         'nav.deliveries',
  'delivery-analytics': 'nav.delivery_analytics',
  'courier-settlements':'nav.courier_settlements',
  'supply-health':      'nav.supply_health',
  'user-management':    'nav.user_management',
  'settings':           'nav.settings',
  'db-main-ledger':     'nav.database_management',
  'db-trip-ledger':     'nav.database_management',
  'db-fuel-ledger':     'nav.database_management',
  'db-toll-ledger':     'nav.database_management',
};

/**
 * Check whether a role can view a given sidebar page.
 * Pages not in PAGE_PERMISSION_MAP default to visible (safe fallback).
 */
export function canViewPage(role: Role, pageId: string): boolean {
  const perm = PAGE_PERMISSION_MAP[pageId];
  if (!perm) return true; // not mapped → visible by default
  return hasPermission(role, perm);
}
