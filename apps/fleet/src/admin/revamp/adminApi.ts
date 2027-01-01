/**
 * Roam Fleet Admin revamp — server calls the new screens add on top of fleetAdminService.ts.
 */
import { API_ENDPOINTS } from '../../services/apiConfig';
import { withProductLineHeaders } from '../../config/productLine';
import { supabaseAnonFunctionHeaders } from '@roam/api-client';
import { recoveryRedirectForSurface } from '@roam/auth-client';
import type { FleetAdminCustomer } from '../fleetAdminService';

function headers(token: string, json = false): Record<string, string> {
  return withProductLineHeaders(
    supabaseAnonFunctionHeaders({
      Authorization: `Bearer ${token}`,
      ...(json ? { 'Content-Type': 'application/json' } : {}),
    }),
  );
}

async function call<T>(token: string, path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(`${API_ENDPOINTS.admin}/fleet-admin${path}`, {
    method: init?.method ?? (init?.body === undefined ? 'GET' : 'POST'),
    headers: headers(token, init?.body !== undefined),
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || data.error || `The server could not do that (code ${res.status}). Try again.`);
  return data as T;
}

/* ── Company page ────────────────────────────────────────────────────────── */

export type CompanyCar = {
  vehicleId: string;
  plate: string | null;
  make: string | null;
  model: string | null;
  year: number | null;
  trackerId: string | null;
  driverName: string | null;
};

export type CompanyDriver = {
  id: string;
  name: string | null;
  email: string | null;
  status: string | null;
  lastSignIn: string | null;
};

export type CompanyCounts = { orgId: string; cars: number; drivers: number };

export const fetchCompanyCounts = async (token: string) =>
  (await call<{ counts: CompanyCounts[] }>(token, '/companies')).counts ?? [];

export const fetchAllDrivers = async (token: string) =>
  (await call<{ drivers: Array<CompanyDriver & { organizationId: string }> }>(token, '/drivers')).drivers ?? [];

export const fetchCompanyDetail = (token: string, orgId: string) =>
  call<{ cars: CompanyCar[]; drivers: CompanyDriver[] }>(token, `/companies/${encodeURIComponent(orgId)}`);

/* ── Sign-ups ────────────────────────────────────────────────────────────── */

export const rejectFleetCustomer = (token: string, userId: string, reason: string) =>
  call<{ success: true }>(token, `/customers/${encodeURIComponent(userId)}/reject`, { body: { reason } });

/* ── People (owners come from customers; staff from team-members) ─────────── */

export type TeamMember = {
  id: string;
  email: string;
  name: string;
  role: string;
  organizationId: string | null;
  organizationName: string | null;
  createdAt: string | null;
  lastSignIn: string | null;
  status: 'active' | 'inactive';
  isSuspended: boolean;
};

export const fetchTeamMembers = async (token: string) =>
  (await call<{ members: TeamMember[] }>(token, '/team-members')).members ?? [];

/** Drivers reset on Roam Driver; owners and staff reset on Roam Fleet. */
export const sendPasswordReset = (token: string, email: string, app: 'fleet' | 'driver' = 'fleet') =>
  call<{ success: true; message: string }>(token, '/reset-password', {
    body: { email, redirectTo: recoveryRedirectForSurface(app) },
  });

export const signOutEverywhere = (token: string, userId: string) =>
  call<{ success: true }>(token, '/force-logout', { body: { userId } });

/* ── Labels shared by every screen ───────────────────────────────────────── */

export type CompanyStatus = 'active' | 'waiting' | 'suspended' | 'rejected';

export function companyStatus(c: FleetAdminCustomer): CompanyStatus {
  if (c.accountStatus === 'pending_approval') return 'waiting';
  if (c.accountStatus === 'rejected') return 'rejected';
  if (c.isSuspended || c.accountStatus === 'suspended') return 'suspended';
  return 'active';
}

export function companyName(c: FleetAdminCustomer): string {
  return (c.companyName || '').trim() || (c.name || '').trim() || c.email;
}

export function companyId(c: FleetAdminCustomer): string {
  return c.organizationId || c.id;
}

export function businessTypeLabel(t: string | null | undefined): string {
  switch ((t || '').toLowerCase()) {
    case 'rideshare':
      return 'Rideshare fleet';
    case 'delivery':
    case 'rush_delivery':
      return 'Delivery fleet';
    case 'taxi':
      return 'Taxi fleet';
    case 'logistics':
      return 'Logistics fleet';
    default:
      return t ? t.charAt(0).toUpperCase() + t.slice(1) : 'Fleet';
  }
}

export function roleLabel(role: string): 'Owner' | 'Manager' | 'Accountant' | 'Rental desk' | 'Viewer' | 'Dispatcher' | 'Driver' {
  switch (role) {
    case 'fleet_accountant':
      return 'Accountant';
    case 'fleet_rental_desk':
      return 'Rental desk';
    case 'fleet_viewer':
    case 'viewer':
      return 'Viewer';
    case 'enterprise_dispatcher':
      return 'Dispatcher';
    case 'driver':
      return 'Driver';
    case 'admin':
    case 'fleet_owner':
      return 'Owner';
    default:
      return 'Manager';
  }
}

/* ── Roam staff roles (Staff & access) ─────────────────────────────── */

export type StaffRoleKind = 'owner' | 'support' | 'viewer';

/** Login role → the three kinds on the Staff & access screen. */
export function staffRoleKind(role: string | null | undefined): StaffRoleKind {
  switch (role) {
    case 'platform_owner':
    case 'superadmin':
    case 'fleet_admin':
      return 'owner';
    case 'platform_support':
    case 'fleet_ops':
      return 'support';
    default:
      return 'viewer';
  }
}

/** Roles that let a login change things in Fleet Admin, and roles that only look (same lists as the server's product_admin_guard.ts). */
const FLEET_ADMIN_CHANGE_ROLES = new Set(['superadmin', 'platform_owner', 'platform_support', 'fleet_admin', 'fleet_ops']);
const FLEET_ADMIN_LOOK_ROLES = new Set(['fleet_admin_viewer', 'platform_analyst']);

/** Look-only staff: has a look-only role and no role that can change things (the server decides the same way). */
export function isViewOnlyLogin(user: { app_metadata?: Record<string, unknown> | null } | null | undefined): boolean {
  const app = user?.app_metadata ?? {};
  const roles = Array.isArray(app.roles) && app.roles.length ? app.roles.map(String) : app.role ? [String(app.role)] : [];
  return roles.some((r) => FLEET_ADMIN_LOOK_ROLES.has(r)) && !roles.some((r) => FLEET_ADMIN_CHANGE_ROLES.has(r));
}

export const STAFF_ROLE_LABEL: Record<StaffRoleKind, string> = { owner: 'Owner', support: 'Support', viewer: 'Viewer' };

/* ── Audit log ───────────────────────────────────────────────────────────── */

export type AuditKind =
  | 'tracker'
  | 'toll_platform'
  | 'week_calculator'
  | 'storage'
  | 'feature'
  | 'sign_up'
  | 'account'
  | 'staff'
  | 'security'
  | 'settings'
  | 'other';

export const AUDIT_KIND_LABEL: Record<AuditKind, string> = {
  tracker: 'Tracker',
  toll_platform: 'Toll platform',
  week_calculator: 'Week calculator',
  storage: 'Storage',
  feature: 'Feature',
  sign_up: 'Sign-up',
  account: 'Account',
  staff: 'Staff',
  security: 'Security',
  settings: 'Settings',
  other: 'Other',
};

export const AUDIT_KIND_ICON: Record<AuditKind, string> = {
  tracker: 'gps_fixed',
  toll_platform: 'toll',
  week_calculator: 'calculate',
  storage: 'cloud',
  feature: 'toggle_on',
  sign_up: 'person_add',
  account: 'block',
  staff: 'shield_person',
  security: 'lock_reset',
  settings: 'tune',
  other: 'history',
};

export type AuditEntry = {
  id: number;
  at: string;
  actorId: string | null;
  actorName: string;
  action: string;
  kind: AuditKind;
  targetId: string | null;
  targetEmail: string | null;
  orgId: string | null;
  details: string | null;
};

export type AuditFilter = { staff?: string; org?: string; orgEmail?: string; kind?: string; days?: number; q?: string };

function auditQuery(f: AuditFilter, extra?: Record<string, string>): string {
  const p = new URLSearchParams();
  if (f.staff) p.set('staff', f.staff);
  if (f.org) p.set('org', f.org);
  if (f.org && f.orgEmail) p.set('orgEmail', f.orgEmail);
  if (f.kind) p.set('kind', f.kind);
  if (f.days) p.set('days', String(f.days));
  if (f.q) p.set('q', f.q);
  for (const [k, v] of Object.entries(extra ?? {})) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
}

export const fetchAuditLog = (token: string, f: AuditFilter, before?: { at: string; id: number }, limit = 50) =>
  call<{ entries: AuditEntry[]; more: boolean }>(
    token,
    `/audit-log${auditQuery(f, { limit: String(limit), ...(before ? { beforeAt: before.at, beforeId: String(before.id) } : {}) })}`,
  );

/** Downloads the CSV through fetch (the sign-in token can't ride on a plain link). */
export async function downloadAuditCsv(token: string, f: AuditFilter): Promise<void> {
  const res = await fetch(`${API_ENDPOINTS.admin}/fleet-admin/audit-log.csv${auditQuery(f)}`, { headers: headers(token) });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.message || data.error || `HTTP ${res.status}`);
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = `roam-fleet-audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ── Staff & access ──────────────────────────────────────────────────────── */

export type StaffMember = {
  id: string;
  email: string;
  name: string;
  role: string;
  invitedAt: string | null;
  lastSignIn: string | null;
  twoStep: boolean;
  banned: boolean;
};

export const fetchStaff = (token: string) => call<{ staff: StaffMember[]; you: string; canEdit: boolean }>(token, '/staff');

const adminLink = () => `${window.location.origin}/admin`;

export const inviteStaff = (token: string, body: { name: string; email: string; role: StaffRoleKind }) =>
  call<{ success: boolean }>(token, '/staff/invite', { body: { ...body, redirectTo: adminLink() } });
/** An invited person takes the role waiting for them. The server says no unless they came in through a link we emailed. */
export const acceptAdminInvite = (token: string) => call<{ success: boolean }>(token, '/staff/accept', { method: 'POST' });
export const hasWaitingInvite = (user: { app_metadata?: Record<string, unknown> | null } | null | undefined): boolean =>
  Boolean(user?.app_metadata?.invitedRole);
export const changeStaffRole = (token: string, id: string, role: StaffRoleKind) =>
  call<{ success: boolean }>(token, `/staff/${encodeURIComponent(id)}`, { method: 'PATCH', body: { role } });
export const removeStaff = (token: string, id: string) =>
  call<{ success: boolean }>(token, `/staff/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const resendStaffInvite = (token: string, id: string) =>
  call<{ success: boolean }>(token, `/staff/${encodeURIComponent(id)}/resend`, { body: { redirectTo: adminLink() } });
export const cancelStaffInvite = (token: string, id: string) =>
  call<{ success: boolean }>(token, `/staff/${encodeURIComponent(id)}/invite`, { method: 'DELETE' });

/** A Roam platform login is changed in Dominion, not here. */
export const isPlatformStaffRole = (role: string) => ['superadmin', 'platform_owner', 'platform_support', 'platform_analyst'].includes(role);
