import { API_ENDPOINTS } from '../services/apiConfig';
import { withProductLineHeaders } from '../config/productLine';
import { supabaseAnonFunctionHeaders } from '@roam/api-client';

/** Edge gateway needs apikey; Authorization must be the user JWT for product-admin routes. */
export function authHeaders(accessToken: string, extra?: Record<string, string>): Record<string, string> {
  return withProductLineHeaders(
    supabaseAnonFunctionHeaders({
      Authorization: `Bearer ${accessToken}`,
      ...extra,
    }),
  );
}

export type FleetAdminCustomer = {
  id: string;
  email: string;
  name: string;
  businessType: string;
  productLine: string;
  organizationId?: string;
  serviceLines?: Array<'rideshare' | 'rush_delivery' | 'rental'>;
  accountStatus: string | null;
  /** The company name saved on the organization (screens fall back to the owner name). */
  companyName?: string | null;
  phone?: string | null;
  rejectedReason?: string | null;
  decidedAt?: string | null;
  decidedBy?: string | null;
  createdAt: string | null;
  lastSignIn: string | null;
  status: string;
  isSuspended: boolean;
};

export async function fetchFleetAdminCustomers(
  accessToken: string,
  refresh = false,
): Promise<FleetAdminCustomer[]> {
  const qs = refresh ? '?refresh=true' : '';
  const res = await fetch(`${API_ENDPOINTS.admin}/fleet-admin/customers${qs}`, {
    headers: authHeaders(accessToken),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || data.error || `HTTP ${res.status}`);
  return data.customers || [];
}

export async function patchFleetOrgServiceLines(
  accessToken: string,
  orgId: string,
  serviceLines: Array<'rideshare' | 'rush_delivery' | 'rental'>,
): Promise<{ serviceLines: string[]; businessType: string }> {
  const res = await fetch(
    `${API_ENDPOINTS.admin}/fleet-admin/organizations/${encodeURIComponent(orgId)}/service-lines`,
    {
      method: 'PATCH',
      headers: authHeaders(accessToken, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ serviceLines }),
    },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || `HTTP ${res.status}`);
  return data;
}

export async function approveFleetCustomer(
  accessToken: string,
  userId: string,
): Promise<void> {
  const res = await fetch(`${API_ENDPOINTS.admin}/fleet-admin/customers/${userId}/approve`, {
    method: 'POST',
    headers: authHeaders(accessToken, { 'Content-Type': 'application/json' }),
    body: '{}',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
}

// ---------------------------------------------------------------------------
// Fleet Customer Lifecycle Actions
// ---------------------------------------------------------------------------

export async function suspendFleetCustomer(
  accessToken: string,
  userId: string,
  reason: string,
): Promise<{ success: boolean; status: string }> {
  const res = await fetch(`${API_ENDPOINTS.admin}/fleet-admin/customers/${userId}/suspend`, {
    method: 'POST',
    headers: authHeaders(accessToken, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ reason }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || `HTTP ${res.status}`);
  return data;
}

export async function reactivateFleetCustomer(
  accessToken: string,
  userId: string,
): Promise<{ success: boolean; status: string }> {
  const res = await fetch(`${API_ENDPOINTS.admin}/fleet-admin/customers/${userId}/reactivate`, {
    method: 'POST',
    headers: authHeaders(accessToken, { 'Content-Type': 'application/json' }),
    body: '{}',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || `HTTP ${res.status}`);
  return data;
}

export async function signOutFleetCustomer(
  accessToken: string,
  userId: string,
): Promise<{ success: boolean }> {
  const res = await fetch(`${API_ENDPOINTS.admin}/fleet-admin/customers/${userId}/sign-out`, {
    method: 'POST',
    headers: authHeaders(accessToken, { 'Content-Type': 'application/json' }),
    body: '{}',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || `HTTP ${res.status}`);
  return data;
}

export async function deleteFleetCustomer(
  accessToken: string,
  userId: string,
  reason?: string,
): Promise<{ success: boolean; message: string }> {
  const res = await fetch(`${API_ENDPOINTS.admin}/fleet-admin/customers/${userId}`, {
    method: 'DELETE',
    headers: authHeaders(accessToken, reason ? { 'Content-Type': 'application/json' } : undefined),
    body: reason ? JSON.stringify({ reason }) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || `HTTP ${res.status}`);
  return data;
}

// ---------------------------------------------------------------------------
// Storage Center (Roam ops)
// ---------------------------------------------------------------------------

export type FleetStorageBucketRow = {
  id: string;
  label: string;
  purpose: string;
  folder?: string;
  fileCount: number;
  totalBytes: number;
  reachable: boolean;
};

export type FleetEvidenceSummary = {
  activeCount: number;
  scheduledCount: number;
  deletedCount: number;
  pendingHoldCount: number;
  totalBytes: number;
  expiringWithin7Days: number;
  lastCleanupAt: string | null;
  lastCleanupPurged: number;
  bucketReachable: boolean;
  ttlEnabled: boolean;
};

export type FleetStorageOverview = {
  ttlEnabled: boolean;
  totalBytes: number;
  status: 'healthy' | 'ttl_off';
  canPurge: boolean;
  buckets: FleetStorageBucketRow[];
  evidence: FleetEvidenceSummary;
};

export type LockedRecord = {
  resourceId?: string;
  resourceType?: string;
  userName?: string;
  timestamp?: string;
};

/** Records someone is editing right now (locks last 5 minutes). Roam staff only. */
export async function fetchLockedRecords(accessToken: string): Promise<LockedRecord[]> {
  const res = await fetch(`${API_ENDPOINTS.fleetCore}/sync/audit-trail`, {
    headers: authHeaders(accessToken),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || `HTTP ${res.status}`);
  const all = Array.isArray(data.locks) ? (data.locks as LockedRecord[]) : [];
  // Locks run out after 5 minutes but stay stored: only list the ones still running.
  const now = Date.now();
  return all.filter((l) => {
    const t = l.timestamp ? Date.parse(l.timestamp) : NaN;
    return Number.isFinite(t) && now - t < 5 * 60 * 1000;
  });
}

export async function fetchFleetStorageOverview(
  accessToken: string,
): Promise<FleetStorageOverview> {
  const res = await fetch(`${API_ENDPOINTS.admin}/fleet-admin/storage/overview`, {
    headers: authHeaders(accessToken),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || `HTTP ${res.status}`);
  return data as FleetStorageOverview;
}

export async function runFleetEvidenceCleanup(
  accessToken: string,
  dryRun: boolean,
  orgId?: string,
): Promise<{ success: boolean; purged: number; wouldPurge?: number; kvPatched: number }> {
  const res = await fetch(`${API_ENDPOINTS.admin}/fleet-admin/storage/cleanup`, {
    method: 'POST',
    headers: authHeaders(accessToken, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ dryRun, orgId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || `HTTP ${res.status}`);
  return data;
}

export type FleetStorageOrgRollup = {
  orgId: string;
  ephemeral: {
    fileCount: number;
    bytes: number;
    pendingHold: number;
    scheduled: number;
  };
  totalBytes: number;
};

export type FleetStorageByOrgResult = {
  generatedAt: string;
  orgs: FleetStorageOrgRollup[];
  unattributed: {
    ephemeralUnknown: { count: number; bytes: number };
  };
};

export type FleetStorageOrgDetail = {
  orgId: string;
  evidence: FleetEvidenceSummary;
  ephemeral: {
    byStatus: Record<string, { count: number; bytes: number }>;
    byType: Record<string, { count: number; bytes: number }>;
    recent: Array<{
      id: string;
      storage_path: string;
      evidence_type: string;
      status: string;
      size: number;
      uploaded_at: string;
    }>;
  };
  totals: {
    ephemeralBytes: number;
    totalBytes: number;
  };
  canPurge: boolean;
};

export async function fetchFleetStorageByOrg(
  accessToken: string,
): Promise<FleetStorageByOrgResult> {
  const res = await fetch(`${API_ENDPOINTS.admin}/fleet-admin/storage/by-org`, {
    headers: authHeaders(accessToken),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || `HTTP ${res.status}`);
  return data as FleetStorageByOrgResult;
}

export async function fetchFleetStorageOrgDetail(
  accessToken: string,
  orgId: string,
): Promise<FleetStorageOrgDetail> {
  const res = await fetch(
    `${API_ENDPOINTS.admin}/fleet-admin/storage/orgs/${encodeURIComponent(orgId)}`,
    {
      headers: authHeaders(accessToken),
    },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || `HTTP ${res.status}`);
  return data as FleetStorageOrgDetail;
}

// ---------------------------------------------------------------------------
// Maintenance schedule ledger (ops truth — by customer)
// ---------------------------------------------------------------------------

export type FleetMaintLedgerOrgDetail = {
  orgId: string;
  vehicleCount: number;
  outstanding: Array<{
    vehicleId: string;
    categoryId: string;
    categoryCode: string;
    categoryName: string;
    position: string | null;
    status: "pending" | "overdue";
    lastPerformedDate: string | null;
    lastPerformedMiles: number | null;
    nextDueKm: number | null;
    nextDueDate: string | null;
  }>;
  history: Array<{
    id: string;
    vehicleId: string;
    performedAtDate: string;
    performedAtMiles: number | null;
    categoryCode: string | null;
    categoryName: string | null;
    position: string | null;
    action: string | null;
    createdAt: string;
  }>;
};

export type WeekCalculatorState =
  | 'disconnected'
  | 'stopped'
  | 'working'
  | 'idle'
  | 'needs_a_look';

export type WeekCalculatorNight = {
  at: string;
  kind: string;
  mismatches?: number;
};

export type WeekCalculatorStatus = {
  connected: boolean;
  state: WeekCalculatorState;
  message: string;
  canFlip: boolean;
  closeRunning: boolean;
  queueWaiting: number;
  nights: WeekCalculatorNight[];
  holdLargerFleets: boolean;
  holdNote: string;
  costNote: string;
  dailyTempBytes?: number;
  dailyTempOk?: boolean;
  dailyTempLimitBytes?: number;
  topSpillSource?: string | null;
  warning?: string | null;
};

export async function fetchWeekCalculator(
  accessToken: string,
): Promise<WeekCalculatorStatus> {
  const res = await fetch(`${API_ENDPOINTS.admin}/fleet-admin/recon-worker`, {
    headers: authHeaders(accessToken),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || `HTTP ${res.status}`);
  return data as WeekCalculatorStatus;
}

export async function setWeekCalculator(
  accessToken: string,
  on: boolean,
): Promise<WeekCalculatorStatus> {
  const res = await fetch(`${API_ENDPOINTS.admin}/fleet-admin/recon-worker/${on ? 'on' : 'off'}`, {
    method: 'POST',
    headers: authHeaders(accessToken, { 'Content-Type': 'application/json' }),
    body: '{}',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || `HTTP ${res.status}`);
  return data as WeekCalculatorStatus;
}

export async function fetchFleetMaintLedgerOrgDetail(
  accessToken: string,
  orgId: string,
): Promise<FleetMaintLedgerOrgDetail> {
  const res = await fetch(
    `${API_ENDPOINTS.admin}/fleet-admin/maintenance-ledger/orgs/${encodeURIComponent(orgId)}`,
    {
      headers: authHeaders(accessToken),
    },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || `HTTP ${res.status}`);
  return data as FleetMaintLedgerOrgDetail;
}

/** Roam-wide: how each ride platform pays tolls back. Saving updates every fleet. */
export type TollPlatformRule = {
  platform: string;
  paysTollsBack: boolean;
  paybackMode: string;
  takesDisputes: boolean;
  disputeWindowDays: number | null;
  updatedAt?: string | null;
};

export type TollPlatformsRead = { platforms: TollPlatformRule[]; canEdit: boolean; companiesUpdated?: number };

export async function fetchTollPlatforms(accessToken: string): Promise<TollPlatformsRead> {
  const res = await fetch(`${API_ENDPOINTS.admin}/fleet-admin/toll-platforms`, { headers: authHeaders(accessToken) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || `HTTP ${res.status}`);
  return { platforms: Array.isArray(data.platforms) ? data.platforms : [], canEdit: data.canEdit === true };
}

export async function saveTollPlatforms(
  accessToken: string,
  platforms: Array<Pick<TollPlatformRule, 'platform' | 'paysTollsBack' | 'paybackMode' | 'takesDisputes' | 'disputeWindowDays'>>,
): Promise<TollPlatformsRead> {
  const res = await fetch(`${API_ENDPOINTS.admin}/fleet-admin/toll-platforms`, {
    method: 'PUT',
    headers: authHeaders(accessToken, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ platforms }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || `HTTP ${res.status}`);
  return {
    platforms: Array.isArray(data.platforms) ? data.platforms : [],
    canEdit: true,
    companiesUpdated: typeof data.companiesUpdated === 'number' ? data.companiesUpdated : undefined,
  };
}
