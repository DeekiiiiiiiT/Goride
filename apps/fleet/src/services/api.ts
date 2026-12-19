import { getSupabaseFunctionsBaseUrl } from '../utils/supabase/info';
import { supabase } from '../utils/supabase/client';
import { AuthRequiredError, getHeaders as sharedGetHeaders, requireAuthHeaders } from '../utils/authHeaders';
export { AuthRequiredError };
import { noteSignInRejected } from './signInRejected';

/** Failed fleet-core request with HTTP status for Find parts state cards. */
export class FleetCoreRequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "FleetCoreRequestError";
    this.status = status;
  }
}
import { Trip, ImportBatch, CanonicalBatchAuditSnapshot, DriverMetrics, VehicleMetrics, FinancialTransaction, LedgerEntry, LedgerFilterParams, PaginatedLedgerResponse, LedgerDriverOverview, IndriveWalletSummary, IndriveWalletCheck, DisputeRefund } from '../types/data';
import type { AppendCanonicalLedgerResult, CanonicalLedgerEventInput } from '../types/ledgerCanonical';
import { OdometerReading } from '../types/vehicle';
import { TollPlaza } from '../types/toll';
import { API_ENDPOINTS } from './apiConfig';
import { announceReconWeekSave, noteReconWeekResponse, withReconWeekHeader } from './reconWeekContext';
import { catalogPages } from '@roam/api-client';
import { tollApiErrorFromResponse } from './tollApiError';
import { TollV2CommandError } from './tollV2CommandError';
import type { CompatiblePartsResponse } from '../types/partSourcing';
import { MaintenanceSaveError, maintenanceSaveErrorFrom, retryWhileFinishing } from './maintenanceSaveError';
import { resolveMaintenanceLogIdempotencyKey } from '../../../../packages/types/src/maintenanceLogIdempotency.ts';
import type {
  MaintenanceInspectionFinding,
  MaintenanceInspectionTemplate,
  MaintenanceLogLine,
  MaintenancePackageChecklistItem,
  MaintenanceServiceCategory,
  MaintenanceServiceLedgerEntry,
  MaintenanceWorkOrder,
  MaintenanceWorkOrderStatus,
  WorkOrderBoardCard,
  FoundWorkCounts,
  FoundWorkItem,
  PartsNotice,
} from '../types/maintenance';
import { compressImage, OCR_COMPRESS_OPTS } from '../utils/compressImage';
import { isTollCategory } from '../utils/tollCategoryHelper';
import { appendUploadEvidenceMeta, type UploadEvidenceMeta } from '@roam/types/evidence';
import {
  clearPreferencesCache,
  fetchPreferencesCached,
  seedPreferencesCache,
} from './preferencesClient';
import { unwrapFuelEntriesPayload } from '@roam/fuel-core';
import { normalizeLedgerNextCursor } from '../utils/ledgerCursor';

/** Fresh Idempotency-Key for toll money POSTs (retries / double-clicks). */
function newTollIdempotencyKey(prefix = 'toll'): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}:${crypto.randomUUID()}`;
    }
  } catch {
    /* fall through */
  }
  return `${prefix}:${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function tollMoneyHeaders(idempotencyKey?: string): Promise<Record<string, string>> {
  const headers = await requireAuthHeaders();
  headers['Idempotency-Key'] = idempotencyKey || newTollIdempotencyKey();
  return headers;
}

// Auth headers are centralized in utils/authHeaders (single source of truth for
// session-JWT scoping + product-line headers; throws AuthRequiredError logged out).
// `getHeaders` accepts a deprecated `{ requireAuth }` option for back-compat with
// existing call sites; auth is now enforced by default.
async function getHeaders(
  contentType: string | null = 'application/json',
  _options?: { allowAnon?: boolean; requireAuth?: boolean }
): Promise<Record<string, string>> {
  return sharedGetHeaders(contentType, _options);
}

export interface TripFilterParams {
    driverId?: string;
    driverName?: string;
    driverIds?: string[];
    startDate?: string;
    endDate?: string;
    status?: string;
    limit?: number;
    offset?: number;
    /** F-04 keyset: last row date (YYYY-MM-DD) when paging past deep OFFSET */
    cursorDate?: string;
    /** F-04 keyset: last row id tiebreaker */
    cursorId?: string;
    platform?: string;
    tripType?: string;
    vehicleId?: string;
    anchorPeriodId?: string; // Phase 6: Direct lookup
    minEarnings?: string;
    maxEarnings?: string;
    minDistance?: string;
    hasTip?: string;
    hasSurge?: string;
    platforms?: string[];
    paymentMethod?: string;
    zone?: string;
    hour?: number | null;
    dow?: number | null;
    compare?: boolean;
    population?: 'rideshare' | 'delivery' | 'all';
    organizationId?: string; // Super Admin: scope to specific customer org
    serviceLine?: 'rideshare' | 'rush_delivery' | 'all';
    sortKey?: string;
    sortDir?: 'asc' | 'desc';
}

export interface PaginatedTripResponse {
    data: Trip[];
    page: number;
    limit: number;
    total: number;
}

function headerValue(headers: HeadersInit | undefined, name: string): string {
  if (!headers) return '';
  const target = name.toLowerCase();
  if (headers instanceof Headers) return headers.get(name) || '';
  if (Array.isArray(headers)) {
    const hit = headers.find(([key]) => String(key).toLowerCase() === target);
    return hit ? String(hit[1] ?? '') : '';
  }
  for (const [key, value] of Object.entries(headers as Record<string, string>)) {
    if (key.toLowerCase() === target) return String(value ?? '');
  }
  return '';
}

/**
 * GET/HEAD may retry. A POST retries only when the caller opted in with an
 * Idempotency-Key and did not send If-Match (a version lock makes the replay a
 * different request). Fuel finalize sends both, so a 546 is not re-posted.
 */
export function requestMayAutoRetry(options: RequestInit = {}): boolean {
  const method = String(options.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD') return true;
  const idem = headerValue(options.headers, 'Idempotency-Key');
  const ifMatch = headerValue(options.headers, 'If-Match');
  return Boolean(idem) && !ifMatch;
}

// Performance optimization: Reduced to 1 retry (2 total attempts)
// Server already retries 2x, so total attempts = 2 server × 2 frontend = 4
let lastFleetCoreLatencyMs: number | null = null;

export function getLastFleetCoreLatencyMs() {
  return lastFleetCoreLatencyMs;
}

export async function fetchWithRetry(url: string, options: RequestInit = {}, retries = 1, backoff = 500): Promise<Response> {
  // WRA-27 / WRA-69: lane header when needed; recon desk returns X-Recon-Week-Version on its own saves.
  const week = withReconWeekHeader(url, options);
  const response = await fetchWithRetryInner(url, week.options, retries, backoff);
  noteSignInRejected(response);
  await noteReconWeekResponse(week.sent, response, url, options.method);
  announceReconWeekSave(url, options.method, response.ok);
  return response;
}

async function fetchWithRetryInner(url: string, options: RequestInit = {}, retries = 1, backoff = 500): Promise<Response> {
  const attempts = requestMayAutoRetry(options) ? retries : 0;
  const fleetCorePrefix = typeof API_ENDPOINTS !== "undefined" ? API_ENDPOINTS.fleetCore : "";
  const trackLatency = Boolean(fleetCorePrefix && url.startsWith(fleetCorePrefix));
  const started = trackLatency ? performance.now() : 0;
  try {
    const response = await fetch(url, options);
    if (trackLatency) {
      lastFleetCoreLatencyMs = Math.round(performance.now() - started);
      window.dispatchEvent(new CustomEvent("fleet-core-latency", { detail: lastFleetCoreLatencyMs }));
    }
    // If 5xx error, retry
    if (response.status >= 500 && attempts > 0) {
        throw new Error(`Server error: ${response.status}`);
    }
    return response;
  } catch (err: any) {
    if (trackLatency) {
      lastFleetCoreLatencyMs = Math.round(performance.now() - started);
      window.dispatchEvent(new CustomEvent("fleet-core-latency", { detail: lastFleetCoreLatencyMs }));
    }
    if (err?.name === 'AbortError') throw err;
    if (attempts > 0) {
      // Wait before retrying
      await new Promise(resolve => setTimeout(resolve, backoff));
      return fetchWithRetryInner(url, options, attempts - 1, backoff * 2);
    }
    throw err;
  }
}

/** Parse JSON `{ error: string }` from failed financial GET responses when possible (matches server `return c.json({ error })`). */
async function parseFinancialApiErrorBody(response: Response): Promise<string> {
  const raw = await response.text();
  try {
    const j = JSON.parse(raw);
    if (j && typeof j.error === 'string') return j.error;
  } catch {
    /* keep raw */
  }
  return raw || '(empty body)';
}

/**
 * If the response is a 403/422 with a `VEHICLE_PENDING_CATALOG` body, throw a
 * structured error so the UI helper in `utils/catalogGateErrors.ts` can
 * render a consistent toast. Returns silently otherwise.
 */
export async function throwIfCatalogGateBlocked(response: Response, fallbackMessage: string): Promise<void> {
  if (response.status !== 403 && response.status !== 422 && response.status !== 404) return;
  let body: any = null;
  try { body = await response.clone().json(); } catch { /* ignore */ }
  if (!body || body.code !== 'VEHICLE_PENDING_CATALOG') return;
  const err = new Error(body.error || fallbackMessage) as Error & { code?: string; status?: number; details?: unknown };
  err.code = body.code;
  err.status = response.status;
  err.details = body;
  throw err;
}

function tollMoneyErrorMessage(code: unknown, fallback: string): string {
  if (code === 'PERIOD_SEALED') {
    return 'This week is locked. Reopen it before changing this toll.';
  }
  return typeof code === 'string' && code.trim() ? code : fallback;
}

/** A refused fuel-week change, in words a person can act on (the server code stays on .code). */
export function fuelWeek409Error(body: unknown): Error & { status: number; code: string; body: unknown } {
  const b = (body ?? {}) as { error?: string; message?: string };
  const code = b.error || 'version_conflict';
  const message =
    b.message ||
    (code === 'period_locked'
      ? 'This fuel week is already locked. Reopen it to change it.'
      : code === 'version_conflict'
        ? 'This fuel week changed while you were working on it. Reload the page and try again.'
        : 'The fuel week could not be saved. Try again.');
  const err = new Error(message) as Error & { status: number; code: string; body: unknown };
  err.status = 409;
  err.code = code;
  err.body = body;
  return err;
}

export const api = {
  async getOdometerHistory(vehicleId: string): Promise<OdometerReading[]> {
    // Phase 1: Use JWT for proper org scoping
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/odometer-history/${vehicleId}`, {
      headers: await getHeaders(null, { requireAuth: true })
    });
    if (!response.ok) throw new Error("Failed to fetch odometer history");
    return response.json();
  },

  async getOdometerCurrent(vehicleId: string): Promise<{
    km: number;
    source: string | null;
    recordedAt: string | null;
    readingId: string | null;
    vehicleId: string;
    isVerified: boolean;
  }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/odometer/current/${encodeURIComponent(vehicleId)}`, {
      headers: await getHeaders(null, { requireAuth: true }),
    });
    if (!response.ok) throw new Error("Failed to fetch current odometer");
    return response.json();
  },

  async getOdometerLedger(
    vehicleId: string,
    filters: {
      source?: string;
      from?: string;
      to?: string;
      includeVoided?: boolean;
      anomaliesOnly?: boolean;
      limit?: number;
      offset?: number;
    } = {},
  ): Promise<{ data: any[]; total: number }> {
    const params = new URLSearchParams();
    if (filters.source) params.set("source", filters.source);
    if (filters.from) params.set("from", filters.from);
    if (filters.to) params.set("to", filters.to);
    if (filters.includeVoided) params.set("includeVoided", "true");
    if (filters.anomaliesOnly) params.set("anomaliesOnly", "true");
    if (filters.limit != null) params.set("limit", String(filters.limit));
    if (filters.offset != null) params.set("offset", String(filters.offset));
    const qs = params.toString();
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/odometer/ledger/${encodeURIComponent(vehicleId)}${qs ? `?${qs}` : ""}`,
      { headers: await getHeaders(null, { requireAuth: true }) },
    );
    if (!response.ok) throw new Error("Failed to fetch odometer ledger");
    return response.json();
  },

  async addOdometerReading(reading: Partial<OdometerReading>) {
    // Phase 1: Use JWT for proper org scoping
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/odometer-history`, {
      method: 'POST',
      headers: await getHeaders(),
      body: JSON.stringify(reading)
    });
    if (!response.ok) throw new Error("Failed to save odometer reading");
    return response.json();
  },

  async deleteOdometerReading(id: string, vehicleId: string, source?: string) {
    const params = new URLSearchParams({ vehicleId });
    if (source) params.set('source', source);
    // Phase 1: Use JWT for proper org scoping
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/odometer-history/${id}?${params.toString()}`, {
      method: 'DELETE',
      headers: await getHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to delete odometer reading");
    return response.json();
  },

  async updateAnchor(id: string, payload: { date?: string, value?: number, type: string, vehicleId: string }) {
    // Phase 1: Use JWT for proper org scoping
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/anchors/${id}`, {
      method: 'PATCH',
      headers: await getHeaders(),
      body: JSON.stringify(payload)
    });
    if (!response.ok) throw new Error("Failed to update anchor");
    return response.json();
  },

  async getBatches(): Promise<ImportBatch[]> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/batches`, {
      headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to fetch batches");
    return response.json();
  },

  async createBatch(batch: ImportBatch) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/batches`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(batch)
    });
    if (!response.ok) throw new Error("Failed to create batch");
    return response.json();
  },

  /** Phase 7: merge audit fields into `batch:{id}` (org-scoped). */
  async patchImportBatch(
    id: string,
    patch: Partial<
      Pick<
        ImportBatch,
        | 'canonicalEventsInserted'
        | 'canonicalEventsSkipped'
        | 'canonicalEventsFailed'
        | 'canonicalAppendCompletedAt'
        | 'periodStart'
        | 'periodEnd'
        | 'uploadedBy'
        | 'processedBy'
        | 'contentFingerprint'
        | 'status'
        | 'usesPaymentLineSsot'
        | 'paymentLedgerLineCount'
        | 'recordCount'
        | 'rowsCommitted'
        | 'rowsParsed'
        | 'rowsDuplicate'
        | 'rowsRejected'
        | 'rowsSpilled'
        | 'sourceId'
        | 'coverageStart'
        | 'coverageEnd'
        | 'semanticKey'
      > & {
        paymentLedgerLinesImported?: number;
        paymentLedgerLinesSkipped?: number;
      }
    >,
  ): Promise<{ success: boolean; data: ImportBatch }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/batches/${id}`, {
      method: 'PATCH',
      headers: await getHeaders(),
      body: JSON.stringify(patch),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || `Failed to update batch (${response.status})`);
    }
    return response.json();
  },

  /** Phase 7: scan canonical ledger rows for `batchId` (org-scoped recount). Prefer `batch_totals` when present. */
  async getCanonicalBatchAudit(batchId: string): Promise<CanonicalBatchAuditSnapshot> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/ledger/canonical-batch-audit/${encodeURIComponent(batchId)}`,
      { headers: await getHeaders(null) },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || `Canonical batch audit failed (${response.status})`);
    }
    const body = await response.json();
    if (!body?.success || !body?.data) {
      throw new Error('Invalid canonical batch audit response');
    }
    const data = body.data as CanonicalBatchAuditSnapshot & {
      batch_totals?: CanonicalBatchAuditSnapshot['batchTotals'];
    };
    const totalsRows = data.batchTotals || data.batch_totals;
    if (Array.isArray(totalsRows) && totalsRows.length > 0) {
      const byEventType: Record<string, number> = { ...(data.byEventType || {}) };
      let total = 0;
      for (const row of totalsRows) {
        const t = String(row.entry_type || row.entryType || 'unknown');
        const n = Number(row.entry_count ?? row.entryCount ?? 0) || 0;
        byEventType[t] = (byEventType[t] || 0) + n;
        total += n;
      }
      return {
        batchId: data.batchId || batchId,
        total: data.total != null ? Number(data.total) : total,
        byDriver: data.byDriver || {},
        byEventType,
        batchTotals: totalsRows,
      };
    }
    return data as CanonicalBatchAuditSnapshot;
  },

  async getBatchDeletePreview(id: string): Promise<{
    batch: ImportBatch;
    trips: number;
    transactions: number;
    ledgerEntries: number;
    /** Support Adjustment dispute refunds (`dispute-refund:*`) tagged with this `batchId` */
    disputeRefunds?: number;
    driverMetrics: { affected: number; safeToDelete: number; shared: number; details: any[] };
    vehicleMetrics: { affected: number; safeToDelete: number; shared: number; details: any[] };
  }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/batches/${id}/delete-preview`, {
      headers: await requireAuthHeaders(null)
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || `Batch delete preview failed (${response.status})`);
    }
    return response.json();
  },

  async deleteBatch(id: string) {
    // Phase 1: Use JWT for proper org scoping
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/batches/${id}`, {
      method: 'DELETE',
      headers: await getHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to delete batch");
    return response.json();
  },

  async saveTrips(trips: Trip[]) {
    // Phase 1: Use JWT for proper org scoping
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/trips`, {
      method: 'POST',
      headers: await getHeaders(),
      body: JSON.stringify(trips),
    });

    if (!response.ok) {
      await throwIfCatalogGateBlocked(response, "Cannot save trip — vehicle is pending catalog approval");
      let errorMessage = response.statusText;
      try {
          const errorBody = await response.json();
          if (errorBody.error) {
              errorMessage = errorBody.error;
          }
      } catch (e) {
          // Ignore json parse error, use statusText
      }
      throw new Error(`Failed to save trips: ${errorMessage}`);
    }
    return response.json() as Promise<{
      success?: boolean;
      count?: number;
      duplicatesKept?: number;
      /** CLOSE-01: uploaded trips held back because their pay week is closed. */
      heldTripIds?: string[];
      closedWeeks?: Array<{ week: string; trips: number }>;
    }>;
  },

  async deleteTrip(id: string): Promise<{ success?: boolean; weekRebuilt?: boolean; weekMissing?: boolean }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/trips/${id}`, {
      method: 'DELETE',
      headers: await getHeaders(null)
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || "Failed to delete trip");
    return body;
  },

  async saveDriverMetrics(metrics: DriverMetrics[]) {
      // Phase 1: Use JWT for proper org scoping
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/driver-metrics`, {
        method: 'POST',
        headers: await getHeaders(),
        body: JSON.stringify(metrics),
      });
      if (!response.ok) throw new Error(`Failed to save driver metrics`);
      return response.json();
  },

  async saveVehicleMetrics(metrics: VehicleMetrics[]) {
      // Phase 1: Use JWT for proper org scoping
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/vehicle-metrics`, {
        method: 'POST',
        headers: await getHeaders(),
        body: JSON.stringify(metrics),
      });
      if (!response.ok) {
        await throwIfCatalogGateBlocked(response, "Cannot save vehicle metrics — vehicle is pending catalog approval");
        throw new Error(`Failed to save vehicle metrics`);
      }
      return response.json();
  },

  async getVehicleMetrics(): Promise<VehicleMetrics[]> {
    // Phase 1: Use JWT for proper org scoping
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/vehicle-metrics`, {
        headers: await getHeaders(null, { requireAuth: true })
    });
    if (!response.ok) throw new Error("Failed to fetch vehicle metrics");
    const txt = await response.text();
    try { return JSON.parse(txt); } catch (e) { console.error(`getVehicleMetrics JSON parse error, len=${txt.length}, snippet=${txt.slice(0, 200)}`); throw new Error(`Vehicle metrics response is not valid JSON (len=${txt.length})`); }
  },

  async getDriverMetrics(): Promise<DriverMetrics[]> {
    // Phase 1: Use JWT for proper org scoping
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/driver-metrics`, {
        headers: await getHeaders(null, { requireAuth: true })
    });
    if (!response.ok) throw new Error("Failed to fetch driver metrics");
    const txt = await response.text();
    try { return JSON.parse(txt); } catch (e) { console.error(`getDriverMetrics JSON parse error, len=${txt.length}, snippet=${txt.slice(0, 200)}`); throw new Error(`Driver metrics response is not valid JSON (len=${txt.length})`); }
  },

  async getTripsFiltered(params: TripFilterParams): Promise<PaginatedTripResponse> {
    // Phase 1: Use JWT for proper org scoping
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/trips/search`, {
        method: 'POST',
        headers: await getHeaders(),
        body: JSON.stringify(params)
    });
    
    if (!response.ok) {
        throw new Error(`Failed to search trips: ${response.statusText}`);
    }
    
    return response.json();
  },

  /** F-08: server CSV for current filters (capped). */
  async exportTripsFiltered(params: TripFilterParams): Promise<Blob> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/trips/export`, {
      method: 'POST',
      headers: await getHeaders(),
      body: JSON.stringify(params),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || `Export failed (${response.status})`);
    }
    return response.blob();
  },

  async getTripStats(params: TripFilterParams): Promise<any> {
    // Phase 1: Use JWT for proper org scoping
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/trips/stats`, {
        method: 'POST',
        headers: await getHeaders(),
        body: JSON.stringify(params)
    });
    
    if (!response.ok) {
        throw new Error(`Failed to fetch trip stats: ${response.statusText}`);
    }
    
    return response.json();
  },

  async getTripAnalytics(body: Record<string, unknown>): Promise<any> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/trips/analytics`, {
      method: 'POST',
      headers: await getHeaders(),
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || `Trip analytics failed (${response.status})`);
    }
    return response.json();
  },

  async getStoredTrip(tripId: string): Promise<{ trip: Trip; weekOpen: boolean }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/trips/ledger-trip`, {
      method: 'POST',
      headers: await getHeaders(),
      body: JSON.stringify({ tripId }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'Could not open that trip');
    return { trip: body.trip as Trip, weekOpen: body.weekOpen !== false };
  },

  /** Is this driver's pay week open for the day? (Log trips checks before saving.) */
  async getPayWeekStatus(driverId: string, day: string): Promise<{ status: 'open' | 'closed' | 'missing'; weekStart: string; weekEnd: string }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/trips/pay-week-status`, {
      method: 'POST',
      headers: await getHeaders(),
      body: JSON.stringify({ driverId, day }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'Could not check that pay week');
    return { status: body.status, weekStart: body.weekStart, weekEnd: body.weekEnd };
  },

  /** Latest day (before the given day) that has any trips — for the empty week view. */
  async getLastDayWithTrips(before: string): Promise<string | null> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/trips/last-day-with-trips`, {
      method: 'POST',
      headers: await getHeaders(),
      body: JSON.stringify({ before }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'Could not look up older trips');
    return body.day ?? null;
  },

  async getTripById(tripId: string): Promise<Record<string, unknown>> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/trips/analytics/trip`, {
      method: 'POST',
      headers: await getHeaders(),
      body: JSON.stringify({ tripId }),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Could not open that trip');
    }
    const body = await response.json();
    return body.trip as Record<string, unknown>;
  },

  async reviewTripAnomaly(body: { tripId: string; rule: string; action: 'dismiss' | 'keep'; reason?: string }): Promise<void> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/trips/analytics/review`, {
      method: 'POST',
      headers: await getHeaders(),
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Could not save the review');
    }
  },

  async saveTripAnalyticsSettings(body: Record<string, unknown>): Promise<void> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/trips/analytics/settings`, {
      method: 'POST',
      headers: await getHeaders(),
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Could not save thresholds');
    }
  },

  async getTrips(options?: { limit?: number; offset?: number; serviceLine?: string }): Promise<Trip[]> {
    // Default to a reasonable limit to prevent connection resets on large datasets
    const limit = options?.limit ?? 200;
    const offset = options?.offset ?? 0;
    
    let url = `${API_ENDPOINTS.fleetCore}/trips?limit=${limit}&offset=${offset}`;
    if (options?.serviceLine === 'rideshare' || options?.serviceLine === 'rush_delivery') {
      url += `&serviceLine=${options.serviceLine}`;
    }

    // Phase 1: Use JWT for proper org scoping
    const response = await fetchWithRetry(url, {
        headers: await getHeaders(null, { requireAuth: true })
    });
    
    if (!response.ok) {
      throw new Error(`Failed to fetch trips: ${response.statusText}`);
    }
    
    // Use text + JSON.parse for safer parsing with better error diagnostics
    const text = await response.text();
    try {
      return JSON.parse(text);
    } catch (parseErr) {
      console.error(`getTrips JSON parse error at limit=${limit}, response length=${text.length}, snippet=${text.slice(0, 200)}`);
      throw new Error(`Trips response is not valid JSON (length=${text.length}). Possibly truncated.`);
    }
  },

  async getUnifiedVehicleLogs(vehicleId: string) {
    // Phase 1: Use JWT for proper org scoping
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/vehicles/${vehicleId}/unified-logs`, {
        headers: await getHeaders(null, { requireAuth: true })
    });
    if (!response.ok) throw new Error("Failed to fetch unified logs");
    return response.json();
  },

  async clearAllData() {
    // Phase 1: Use JWT for proper org scoping
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/trips`, {
      method: 'DELETE',
      headers: await getHeaders(null)
    });
    
    if (!response.ok) {
      throw new Error(`Failed to clear data: ${response.statusText}`);
    }
    
    return response.json();
  },

  // Audit Endpoints (Phase 4)
  async logAuditAction(payload: { 
    entityId: string, 
    entityType: string, 
    action: string, 
    oldValue?: any, 
    newValue?: any, 
    reason: string, 
    userId: string 
  }) {
    // Phase 1: Use JWT for proper org scoping
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/audit/logs`, {
      method: 'POST',
      headers: await getHeaders(),
      body: JSON.stringify(payload)
    });
    if (!response.ok) throw new Error("Failed to create audit log");
    return response.json();
  },

  async getAuditLogs(entityId: string) {
    // Phase 1: Use JWT for proper org scoping
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/audit/logs/${entityId}`, {
      headers: await getHeaders(null, { requireAuth: true })
    });
    if (!response.ok) throw new Error("Failed to fetch audit logs");
    return response.json();
  },

  async verifyIntegrity(record: any, signature: string) {
    // Phase 1: Use JWT for proper org scoping
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/audit/verify-integrity`, {
      method: 'POST',
      headers: await getHeaders(),
      body: JSON.stringify({ record, signature })
    });
    if (!response.ok) throw new Error("Failed to verify integrity");
    return response.json();
  },

  async getIntegrations() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/settings/integrations`, {
      headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to fetch integrations");
    return response.json();
  },

  async saveIntegration(integration: any) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/settings/integrations`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(integration)
    });
    if (!response.ok) throw new Error("Failed to save integration");
    return response.json();
  },

  /** Uber Vehicles/Fleet — server secrets + client-credentials connect (never send Client Secret from browser). */
  async getUberFleetStatus() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/uber/status`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to load Uber Fleet status');
    }
    return response.json();
  },

  async connectUberFleet() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/uber/connect`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(body.error || 'Uber connect failed') as Error & { code?: string; details?: unknown };
      err.code = body.code;
      err.details = body.details;
      throw err;
    }
    return body;
  },

  async disconnectUberFleet() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/uber/disconnect`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'Uber disconnect failed');
    return body;
  },

  async syncUberFleet() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/uber/sync`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(body.error || 'Uber sync failed') as Error & { code?: string; details?: unknown };
      err.code = body.code;
      err.details = body.details;
      throw err;
    }
    return body;
  },

  async getBudgets() {
      const response = await fetchWithRetry(`${API_ENDPOINTS.financial}/budgets`, {
          headers: await requireAuthHeaders(null)
      });
      if (!response.ok) throw new Error("Failed to fetch budgets");
      return response.json();
  },

  async saveBudget(budget: any) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.financial}/budgets`, {
          method: 'POST',
          headers: await requireAuthHeaders(),
          body: JSON.stringify(budget)
      });
      if (!response.ok) throw new Error("Failed to save budget");
      return response.json();
  },

  async getVehicleTankStatus(vehicleId: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/vehicles/${vehicleId}/tank-status`, {
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to fetch tank status");
    return response.json();
  },

  // Fuel Audit Endpoints (Phase 4 & 5 & 6)
  async getFuelAuditSummary(vehicleId?: string) {
    const url = vehicleId 
      ? `${API_ENDPOINTS.fuel}/fuel-audit/summary?vehicleId=${vehicleId}`
      : `${API_ENDPOINTS.fuel}/fuel-audit/fleet-stats`;
    const response = await fetchWithRetry(url, {
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to fetch audit summary");
    return response.json();
  },

  async getFlaggedTransactions() {
    // Flagged transactions are just fuel entries with isFlagged: true
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-entries`, {
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to fetch flagged transactions");
    const all = await response.json();
    return all.filter((e: any) => e.isFlagged);
  },

  async getFuelCycles(params: {
    vehicleId?: string;
    vehicleIds?: string[];
    weekStart?: string;
    weekEnd?: string;
  }) {
    const qs = new URLSearchParams();
    const ids = Array.from(
      new Set([
        ...(params.vehicleIds || []).map((id) => String(id).trim()).filter(Boolean),
        ...(params.vehicleId ? [String(params.vehicleId).trim()] : []),
      ]),
    );
    if (ids.length === 0) throw new Error('vehicleId or vehicleIds required');
    if (ids.length === 1) qs.set('vehicleId', ids[0]);
    else qs.set('vehicleIds', ids.join(','));
    if (params.weekStart) qs.set('weekStart', params.weekStart);
    if (params.weekEnd) qs.set('weekEnd', params.weekEnd);
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/cycles?${qs}`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) throw new Error('Failed to fetch fuel cycles');
    // Server returns SlimFuelCycle (transactionIds); useFuelCycles hydrates transactions.
    return response.json() as Promise<{ cycles: import('../types/fuel').SlimFuelCycle[] }>;
  },

  /**
   * High-level fuel log KPI roll-up for a date range (optionally one vehicle).
   * Server computes totals from entries in range — see /fuel/log-summary.
   */
  /** Roam gas cards: this company's fuel money left, this month, each card, monthly statements. */
  async getFuelCardAccount() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel/card-account`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body?.error || 'Could not load your fuel card account');
    }
    return response.json() as Promise<import('../types/fuelCardAccount').FleetCardAccount>;
  },

  async getTelematicsDays(from: string, to: string) {
    const qs = new URLSearchParams({ from, to });
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/telematics/days?${qs}`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body?.error || 'Could not load tracking data');
    }
    const json = (await response.json()) as {
      days: import('../components/fuel/integrity/telematicsEvidence').TelematicsDay[];
    };
    return json.days ?? [];
  },

  /** Roam Tracking "Where is it now": every tracked vehicle of this company, live from the tracking server. */
  async getTelematicsNow() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/telematics/now`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body?.error || 'The tracking server isn’t answering right now.');
    }
    return (await response.json()) as import('../components/vehicles/tracking/trackingNow').TrackingNowAnswer;
  },

  /** Roam Tracking "Was it at the pump?": each fill (on a tracked car) checked against the car's tracker. */
  async checkPumpFills(entryIds: string[]) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/telematics/pump-check`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({ entryIds }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body?.error || 'The tracking server isn’t answering right now.');
    return body as import('../components/fuel/pump-check/pumpCheck').PumpCheckAnswer;
  },

  /** The car's path around one fill, for the pump check map. Read live; never stored. */
  async getPumpCheckPath(entryId: string) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/telematics/pump-check/${encodeURIComponent(entryId)}/path`,
      { headers: await requireAuthHeaders(null) },
    );
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body?.error || 'The tracking server isn’t answering right now.');
    return body as import('../components/fuel/pump-check/pumpCheck').PumpPath;
  },

  async getFuelLogSummary(params: { startDate?: string; endDate?: string; vehicleId?: string }) {
    const qs = new URLSearchParams();
    if (params.startDate) qs.set('startDate', params.startDate);
    if (params.endDate) qs.set('endDate', params.endDate);
    if (params.vehicleId) qs.set('vehicleId', params.vehicleId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel/log-summary${suffix}`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) throw new Error('Failed to fetch fuel log summary');
    return response.json() as Promise<{
      totalFills: number;
      totalSpend: number;
      cashSpend?: number;
      gasCardSpend?: number;
      companyCashSpend?: number;
      totalVolume: number;
      totalKm: number;
      totalCycles: number;
      totalDistance: number;
      totalFuel: number;
      sourcePortal?: number;
      sourceAdmin?: number;
      sourceAnchors?: number;
      truncated?: boolean;
      entryCount?: number;
    }>;
  },

  /**
   * Owed to owner — Company paid fills the owner paid from his own pocket and
   * not yet paid back. Server filters and adds up; both dates required.
   */
  async getFuelOwedToOwner(params: { from: string; to: string }) {
    const qs = new URLSearchParams({ from: params.from, to: params.to });
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel/owed-to-owner?${qs.toString()}`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) throw new Error('Could not load what is owed to the owner');
    return response.json() as Promise<import('../components/business-finance/owedToOwner').OwedToOwnerResponse>;
  },

  /** Marks owner-paid fills as paid back. Not a new expense — only clears the owed amount. */
  async markFuelOwedToOwnerRepaid(entryIds: string[]) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/owed-to-owner/repaid`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ entryIds }),
      },
      0,
    );
    if (!response.ok) throw new Error('Could not mark these fills paid back');
    return response.json() as Promise<import('../components/business-finance/owedToOwner').OwedToOwnerRepaidResponse>;
  },

  async getFuelExceptionAssignments(): Promise<Record<string, { note: string; at: string; by?: string }>> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel/exception-assignments`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) return {};
    const data = await response.json().catch(() => ({}));
    return data?.assignments && typeof data.assignments === 'object' ? data.assignments : {};
  },

  async putFuelExceptionAssignment(
    cycleId: string,
    note: string,
  ): Promise<{ note: string; at: string; by?: string }> {
    const enc = encodeURIComponent(cycleId);
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel/exception-assignments/${enc}`, {
      method: 'PUT',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({ note }),
    });
    if (!response.ok) throw new Error('Failed to save exception assignment');
    const data = await response.json();
    return data?.assignment || { note, at: new Date().toISOString() };
  },

  async recalculateFuelCycles(vehicleId?: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/cycles/recalculate`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(vehicleId ? { vehicleId } : {}),
    });
    if (!response.ok) throw new Error('Failed to recalculate fuel cycles');
    return response.json();
  },

  async closeFuelWeekCycles(vehicleId: string, weekEnd: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/cycles/close-week`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({ vehicleId, weekEnd }),
    });
    if (!response.ok) throw new Error('Failed to close week cycles');
    return response.json();
  },

  async applyJaaFuelMatches(pairs: unknown[]) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/jaa/apply-matches`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({ pairs }),
    });
    if (!response.ok) throw new Error('Failed to apply JAA fuel matches');
    return response.json();
  },

  async resolveFuelAnomaly(transactionId: string, status: 'resolved' | 'disputed' | 'rejected', note: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/admin/fuel-audit/resolve`, {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ transactionId, status, note })
    });
    if (!response.ok) throw new Error("Failed to resolve anomaly");
    return response.json();
  },

  async getVehiclesPage(opts?: { limit?: number; offset?: number }) {
    const limit = opts?.limit ?? 500;
    const offset = opts?.offset ?? 0;
    const qs = new URLSearchParams({
      limit: String(limit),
      offset: String(offset),
    });
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/vehicles?${qs}`, {
        headers: await getHeaders(null),
    });
    if (!response.ok) throw new Error("Failed to fetch vehicles");
    return response.json();
  },

  /**
   * Fetch every org vehicle by paging past the server's default 500 cap.
   * Caps at 40 pages (20_000) — same honesty pattern as trip period fetch.
   */
  async fetchAllVehicles(): Promise<{ vehicles: any[]; truncated: boolean }> {
    const pageSize = 500;
    const maxPages = 40;
    const vehicles: any[] = [];
    let truncated = false;
    for (let i = 0; i < maxPages; i++) {
      const page = await this.getVehiclesPage({ limit: pageSize, offset: i * pageSize });
      const rows = Array.isArray(page) ? page : [];
      vehicles.push(...rows);
      if (rows.length < pageSize) return { vehicles, truncated: false };
    }
    truncated = true;
    return { vehicles, truncated };
  },

  /** All vehicles for the org (paginated). Prefer this over a single capped page. */
  async getVehicles() {
    const { vehicles } = await this.fetchAllVehicles();
    return vehicles;
  },

  /** Same as getVehicles, but keeps the truncation honesty flag (20k ceiling). */
  async getVehiclesWithMeta(): Promise<{ vehicles: any[]; truncated: boolean }> {
    return this.fetchAllVehicles();
  },

  async saveVehicle(vehicle: any) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/vehicles`, {
        method: 'POST',
        headers: await getHeaders(),
        body: JSON.stringify(vehicle)
    });
    if (!response.ok) {
      await throwIfCatalogGateBlocked(response, "Cannot save vehicle — pending catalog approval");
      const err = await response.json().catch(() => ({})) as { error?: string; code?: string };
      const message =
        typeof err?.error === 'string' && err.error.trim()
          ? err.error
          : 'Failed to save vehicle';
      const thrown = new Error(message) as Error & { code?: string };
      if (err.code) thrown.code = err.code;
      throw thrown;
    }
    return response.json() as Promise<{
      success?: boolean;
      data?: unknown;
      picture?: { status: string; url: string | null };
      catalogMatched?: boolean;
      catalogStatus?: 'matched' | 'pending_catalog' | 'needs_info';
    }>;
  },

  /** Studio picture status for one vehicle (audit §3.6). Polled by the add flow while a picture is being made. */
  async getVehiclePicture(vehicleId: string) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/vehicles/${encodeURIComponent(vehicleId)}/picture`,
      { headers: await getHeaders(null, { requireAuth: true }) },
    );
    if (!response.ok) throw new Error('Could not check the picture');
    const body = (await response.json()) as { picture?: { status: string; url: string | null } };
    return body.picture ?? { status: 'none', url: null };
  },

  /** Latest fitness + registration checks (dates, who checked, when). No file is ever kept. */
  async getVehicleDocumentChecks(vehicleId: string) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/vehicles/${encodeURIComponent(vehicleId)}/document-checks`,
      { headers: await getHeaders(null, { requireAuth: true }) },
    );
    if (!response.ok) throw new Error('Could not load document checks');
    const body = (await response.json()) as {
      checks?: Array<{
        docType: 'fitness' | 'registration';
        issueDate: string | null;
        expiryDate: string | null;
        readAt: string;
        readByName: string | null;
      }>;
    };
    return body.checks ?? [];
  },

  /** Change a vehicle's standard colour; the server unlinks the old picture and looks up the new one. */
  async setVehicleColor(vehicleId: string, colorStandard: string) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/vehicles/${encodeURIComponent(vehicleId)}/color`,
      {
        method: 'POST',
        headers: await getHeaders(),
        body: JSON.stringify({ colorStandard }),
      },
    );
    if (!response.ok) {
      const err = (await response.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || 'Could not change the colour');
    }
    const body = (await response.json()) as { picture?: { status: string; url: string | null } };
    return body.picture ?? { status: 'none', url: null };
  },

  async handOverVehicle(vehicleId: string) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/vehicles/${encodeURIComponent(vehicleId)}/hand-over`,
      {
        method: 'POST',
        headers: await getHeaders(),
        body: JSON.stringify({}),
      },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err?.error || 'Failed to mark vehicle handed over');
    }
    return response.json() as Promise<{ vehicle: any; already?: boolean }>;
  },

  async confirmVehicleCustody(vehicleId: string) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/vehicles/${encodeURIComponent(vehicleId)}/confirm-custody`,
      {
        method: 'POST',
        headers: await getHeaders(),
        body: JSON.stringify({}),
      },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err?.error || 'Failed to confirm vehicle custody');
    }
    return response.json() as Promise<{ vehicle: any; already?: boolean }>;
  },

  async getCheckInEligibility(driverId?: string) {
    const qs = driverId ? `?driverId=${encodeURIComponent(driverId)}` : '';
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/check-ins/eligibility${qs}`, {
      headers: await getHeaders(null),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err?.error || 'Failed to load check-in eligibility');
    }
    return response.json() as Promise<{
      needsCheckIn: boolean;
      eligible: boolean;
      reason: string | null;
      custodyStatus: 'none' | 'assigned' | 'handed_over' | 'in_custody';
      vehicleId: string | null;
      vehicleLabel: string | null;
      weekStart: string;
    }>;
  },

  async deleteVehicle(id: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/vehicles/${id}`, {
        method: 'DELETE',
        headers: await getHeaders(null),
    });
    if (!response.ok) throw new Error("Failed to delete vehicle");
    return response.json();
  },

    async saveFuelEntry(entry: any) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-entries`, {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(entry)
    });
    if (!response.ok) {
      await throwIfCatalogGateBlocked(response, "Cannot save fuel entry — vehicle is pending catalog approval");
      throw new Error("Failed to save fuel entry");
    }
    return response.json();
  },

  async getDrivers() {
    // Phase 1: Use JWT for proper org scoping
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/drivers`, {
        headers: await getHeaders(null, { requireAuth: true })
    });
    if (!response.ok) throw new Error("Failed to fetch drivers");
    const txt = await response.text();
    try { return JSON.parse(txt); } catch (e) { console.error(`getDrivers JSON parse error, len=${txt.length}, snippet=${txt.slice(0, 200)}`); throw new Error(`Drivers response is not valid JSON (len=${txt.length})`); }
  },

  /** Pre-aggregated Drivers list — one row per driver (trips + earnings server-side). */
  async getDriversRoster(): Promise<{
    data: Array<{
      id: string;
      name: string;
      status: string;
      phone: string;
      email: string;
      vehicle: string;
      totalTrips: number;
      todaysTrips: number;
      acceptanceRate: number;
      totalEarnings: number;
      monthlyEarnings: number;
      todaysEarnings: number;
      licenseFrontUrl?: string;
      licenseBackUrl?: string;
      proofOfAddressUrl?: string;
      proofOfAddressType?: string;
      uberDriverId?: string;
      inDriveDriverId?: string;
      createdAt?: string;
      licenseExpiry?: string;
      licenseNumber?: string;
      avatarUrl?: string;
      organizationId?: string;
      tier?: string;
      bankInfo?: unknown;
      serviceLines?: Array<'rideshare' | 'rush_delivery'>;
      dispatchBlocked?: boolean;
      dispatchBlockReason?: string;
      overdueFollowUpCount?: number;
    }>;
    meta?: {
      truncated?: boolean;
      earningsSource?: string;
      totalDrivers?: number;
      durationMs?: number;
    };
  }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/drivers/roster`, {
      headers: await getHeaders(null, { requireAuth: true }),
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`Failed to fetch drivers roster: ${errText || response.status}`);
    }
    const json = await response.json();
    if (Array.isArray(json)) return { data: json, meta: {} };
    if (json?.success && Array.isArray(json.data)) {
      return { data: json.data, meta: json.meta || {} };
    }
    throw new Error(json?.error || 'Drivers roster returned unexpected shape');
  },

  async getDriverCompliance(driverId: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/drivers/${encodeURIComponent(driverId)}/compliance`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to fetch driver compliance');
    }
    return response.json() as Promise<{
      success: boolean;
      driverId: string;
      licenseNumber: string | null;
      licenseExpiry: string | null;
      documents: Array<{
        id: string;
        name: string;
        type: string;
        status: string;
        expiryDate: string;
        uploadDate: string;
        url?: string;
        verifiedAt?: string;
        verifiedBy?: string;
      }>;
      complianceVerifications?: Record<string, unknown>;
    }>;
  },

  async verifyDriverDocument(driverId: string, documentId: string, status: 'Verified' | 'Rejected' = 'Verified') {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/drivers/${encodeURIComponent(driverId)}/compliance/verify`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ documentId, status }),
      },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to verify document');
    }
    return response.json();
  },

  async getDriverReconciliation(driverId: string, from: string, to: string) {
    const qs = new URLSearchParams({ from, to });
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/drivers/${encodeURIComponent(driverId)}/reconciliation?${qs}`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to fetch driver reconciliation');
    }
    return response.json();
  },

  async getDriverOperationalPeriods(driverId: string, from?: string, to?: string) {
    const qs = new URLSearchParams();
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    const q = qs.toString();
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/drivers/${encodeURIComponent(driverId)}/operational-periods${q ? `?${q}` : ''}`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to fetch operational periods');
    }
    const json = await response.json();
    return (json?.data || []) as Array<{
      driverId: string;
      periodAnchor: string;
      periodEnd: string;
      tripCount: number;
      completedCount: number;
      cancelledCount: number;
      distanceKm: number;
      durationMinutes: number;
      ratingSum: number;
      ratingCount: number;
      acceptanceRate: number | null;
      cancellationRate: number | null;
      platformBreakdown: Record<string, unknown>;
    }>;
  },

  async rebuildDriverOperationalPeriods(driverId: string, from?: string, to?: string) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/drivers/${encodeURIComponent(driverId)}/operational-periods/rebuild`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ from, to }),
      },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to rebuild operational periods');
    }
    return response.json();
  },

  async rebuildOrgOperationalPeriods(from?: string, to?: string) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/drivers/operational-periods/rebuild-org`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ from, to }),
      },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || err.message || 'Failed to rebuild org operational periods');
    }
    return response.json() as Promise<{
      success: boolean;
      organizationId: string;
      weeksUpserted: number;
      driversTouched: number;
    }>;
  },

  async getFleetOperationalRollup(from: string, to: string) {
    const qs = new URLSearchParams({ from, to });
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/drivers/operational-rollup?${qs}`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to fetch operational rollup');
    }
    const json = await response.json();
    return (json?.data || []) as Array<{
      driverId: string;
      tripCount: number;
      completedCount: number;
      cancelledCount: number;
      distanceKm: number;
      durationMinutes: number;
      ratingSum: number;
      ratingCount: number;
      acceptanceRate: number | null;
      cancellationRate: number | null;
    }>;
  },

  async getDriverAudit(driverId: string) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/drivers/${encodeURIComponent(driverId)}/audit`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to fetch driver audit');
    }
    return response.json();
  },

  async getDriverActivity(
    driverId: string,
    params: {
      from: string;
      to: string;
      serviceLines?: string;
      eventTypes?: string;
      sort?: 'asc' | 'desc';
      cursor?: string;
      limit?: number;
      platform?: string;
    },
  ) {
    const q = new URLSearchParams();
    q.set('from', params.from);
    q.set('to', params.to);
    if (params.serviceLines) q.set('serviceLines', params.serviceLines);
    if (params.eventTypes) q.set('eventTypes', params.eventTypes);
    if (params.sort) q.set('sort', params.sort);
    if (params.cursor) q.set('cursor', params.cursor);
    if (params.limit) q.set('limit', String(params.limit));
    if (params.platform) q.set('platform', params.platform);
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/drivers/${encodeURIComponent(driverId)}/activity?${q}`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || err.message || 'Failed to fetch driver activity');
    }
    return response.json();
  },

  async getDriverActivitySummary(
    driverId: string,
    params: { from: string; to: string; serviceLines?: string },
  ) {
    const q = new URLSearchParams();
    q.set('from', params.from);
    q.set('to', params.to);
    if (params.serviceLines) q.set('serviceLines', params.serviceLines);
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/drivers/${encodeURIComponent(driverId)}/activity/summary?${q}`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to fetch activity summary');
    }
    return response.json();
  },

  /** Import Uber app activity timeline (paste/Excel text) into Activity tab events. */
  async importUberActivityTimeline(
    driverId: string,
    body: {
      text: string;
      timeZone?: string;
      replaceFrom?: string;
      replaceTo?: string;
      importBatchId?: string;
      /** True for Chronological Excel/CSV (oldest→newest). False for Uber app paste. */
      assumeChronological?: boolean;
      /** Uber Driver UUID from the file (S3 mismatch guard). */
      uberDriverUuid?: string;
      fileName?: string;
    },
  ) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/drivers/${encodeURIComponent(driverId)}/activity/import-uber-timeline`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(null),
        body: JSON.stringify(body),
      },
    );
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || data.error || 'Failed to import Uber activity timeline');
    }
    return data as {
      success: boolean;
      inserted: number;
      replaced: number;
      importBatchId: string;
      dateRange: { from: string; to: string };
      warnings: string[];
      stats: Record<string, number>;
      summary: {
        days: number;
        eventCount: number;
        offersAccepted: number;
        tripsCompleted: number;
        driverCancels: number;
        riderCancels: number;
      };
    };
  },

  getDriverActivityExportUrl(
    driverId: string,
    params: { from: string; to: string; serviceLines?: string },
  ) {
    const q = new URLSearchParams();
    q.set('from', params.from);
    q.set('to', params.to);
    if (params.serviceLines) q.set('serviceLines', params.serviceLines);
    return `${API_ENDPOINTS.fleetCore}/drivers/${encodeURIComponent(driverId)}/activity/export.csv?${q}`;
  },

  /** Authenticated CSV download (Bearer) — do not use window.open. */
  async downloadDriverActivityCsv(
    driverId: string,
    params: { from: string; to: string; serviceLines?: string },
  ) {
    const url = this.getDriverActivityExportUrl(driverId, params);
    const response = await fetchWithRetry(url, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || err.message || 'Failed to export activity');
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = `driver-activity-${driverId}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(objectUrl);
  },

  /** Append an ops audit event (write-off, payout, delete tx, compliance verify, etc.). */
  async appendDriverAudit(
    driverId: string,
    payload: {
      action: string;
      reason?: string;
      before?: unknown;
      after?: unknown;
    },
  ) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/drivers/${encodeURIComponent(driverId)}/audit`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(payload),
      },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to append driver audit');
    }
    return response.json();
  },

  async getDriverNotes(driverId: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/drivers/${encodeURIComponent(driverId)}/notes`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to fetch driver notes');
    }
    return response.json() as Promise<{
      success: boolean;
      notes: Array<{
        id: string;
        text: string;
        createdAt: string;
        createdBy: string;
        followUpDate?: string | null;
        assignedTo?: string | null;
      }>;
    }>;
  },

  async addDriverNote(
    driverId: string,
    text: string,
    followUpDate?: string,
    assignedTo?: string,
  ) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/drivers/${encodeURIComponent(driverId)}/notes`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({
        text,
        ...(followUpDate ? { followUpDate } : {}),
        ...(assignedTo ? { assignedTo } : {}),
      }),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to add driver note');
    }
    return response.json();
  },

  async saveDriver(driver: any) {
    // Phase 1: Use JWT for proper org scoping
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/drivers`, {
        method: 'POST',
        headers: await getHeaders(),
        body: JSON.stringify(driver)
    });
    if (!response.ok) throw new Error("Failed to save driver");
    return response.json();
  },

  async fetchPendingTollClaims(): Promise<FinancialTransaction[]> {
    // Phase 1: Use JWT for proper org scoping
    const response = await fetchWithRetry(`${API_ENDPOINTS.financial}/transactions`, {
        headers: await getHeaders(null, { requireAuth: true })
    });
    if (!response.ok) throw new Error("Failed to fetch transactions");
    const allTx: FinancialTransaction[] = await response.json();
    
    // Filter for Cash Tolls that are Pending
    return allTx.filter(tx => 
        isTollCategory(tx.category) && 
        tx.status === 'Pending' && 
        (tx.paymentMethod === 'Cash' || !!tx.receiptUrl)
    );
  },

  async getTransactions(driverIdOrIds?: string | string[], options?: { limit?: number; offset?: number; startDate?: string; endDate?: string; desk?: 'settlements'; fuelQueue?: boolean; fuelExpenseLedger?: boolean; search?: string }) {
    let url = `${API_ENDPOINTS.financial}/transactions`;
    const params = new URLSearchParams();
    if (driverIdOrIds) {
        const ids = Array.isArray(driverIdOrIds) ? driverIdOrIds.filter(Boolean).join(',') : driverIdOrIds;
        if (ids) {
            params.set('driverIds', ids);
        }
    }
    if (options?.limit !== undefined) params.set('limit', String(options.limit));
    if (options?.offset !== undefined) params.set('offset', String(options.offset));
    if (options?.startDate) params.set('startDate', options.startDate);
    if (options?.endDate) params.set('endDate', options.endDate);
    if (options?.desk) params.set('desk', options.desk);
    if (options?.fuelQueue) params.set('fuelQueue', '1');
    if (options?.fuelExpenseLedger) params.set('fuelExpenseLedger', '1');
    if (options?.search) params.set('search', options.search);
    const qs = params.toString();
    if (qs) url += `?${qs}`;
    // Phase 1: Use JWT for proper org scoping
    const response = await fetchWithRetry(url, {
        headers: await getHeaders(null, { requireAuth: true })
    });
    if (!response.ok) throw new Error("Failed to fetch transactions");
    return response.json();
  },

  /** Paginate until exhausted — optional date window shrinks payload for driver detail. */
  async getAllTransactionsForDrivers(
    driverIdOrIds: string | string[],
    pageSize = 5000,
    maxRows = 50000,
    opts?: { startDate?: string; endDate?: string; fuelQueue?: boolean },
  ) {
    const ids = Array.isArray(driverIdOrIds) ? driverIdOrIds.filter(Boolean) : [driverIdOrIds].filter(Boolean);
    if (ids.length === 0) return [] as FinancialTransaction[];

    const all: FinancialTransaction[] = [];
    let offset = 0;
    while (offset < maxRows) {
      const page = await this.getTransactions(ids, {
        limit: pageSize,
        offset,
        startDate: opts?.startDate,
        endDate: opts?.endDate,
        fuelQueue: opts?.fuelQueue,
      });
      const batch = Array.isArray(page) ? page.filter(Boolean) : [];
      all.push(...batch);
      if (batch.length < pageSize) break;
      offset += pageSize;
    }
    return all;
  },

  /**
   * Page through org transactions for a date window (Fuel Management logs).
   * Safety ceiling: 40 pages × 1500 = 60k rows — marks truncated if still full pages.
   */
  async getAllTransactionsInRange(options: {
    startDate: string;
    endDate: string;
    pageSize?: number;
    maxPages?: number;
    /** Fuel Review Queue: fuel rows and the columns that screen shows. */
    fuelQueue?: boolean;
  }): Promise<FinancialTransaction[]> {
    const pageSize = options.pageSize ?? 1500;
    const maxPages = options.maxPages ?? 40;
    const accumulated: FinancialTransaction[] = [];
    let hitFullPageCeiling = false;
    for (let page = 0; page < maxPages; page++) {
      const batch = await this.getTransactions(undefined, {
        startDate: options.startDate,
        endDate: options.endDate,
        limit: pageSize,
        offset: page * pageSize,
        fuelQueue: options.fuelQueue,
      });
      const rows = Array.isArray(batch) ? batch.filter(Boolean) : [];
      if (rows.length === 0) break;
      accumulated.push(...rows);
      if (rows.length < pageSize) break;
      if (page === maxPages - 1) hitFullPageCeiling = true;
    }
    if (hitFullPageCeiling) {
      (accumulated as FinancialTransaction[] & { truncated?: boolean; totalCount?: number }).truncated = true;
      (accumulated as FinancialTransaction[] & { truncated?: boolean; totalCount?: number }).totalCount =
        accumulated.length;
    }
    return accumulated;
  },

  /** Pending fuel transactions with station gate hold (Station Database → Evidence inbox). */
  async getStationGateEvidence(options?: { limit?: number }) {
    const params = new URLSearchParams();
    if (options?.limit != null) params.set('limit', String(options.limit));
    const qs = params.toString();
    const url = `${API_ENDPOINTS.financial}/admin/station-gate-evidence${qs ? `?${qs}` : ''}`;
    const response = await fetchWithRetry(url, {
      headers: await getHeaders(null),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || 'Failed to fetch station gate evidence');
    }
    return response.json();
  },

  async saveTransaction(transaction: Partial<FinancialTransaction>) {
    // Phase 1: Use JWT for proper org scoping
    const response = await fetchWithRetry(`${API_ENDPOINTS.financial}/transactions`, {
        method: 'POST',
        headers: await getHeaders(),
        body: JSON.stringify(transaction)
    });
    if (!response.ok) {
      const msg = await parseFinancialApiErrorBody(response);
      throw new Error(msg || 'Failed to save transaction');
    }
    const result = await response.json();
    return result.data || result;
  },

  async deleteTransaction(id: string, opts?: { cascade?: boolean }) {
    const trimmed = typeof id === 'string' ? id.trim() : '';
    if (!trimmed) throw new Error('Missing transaction id');
    const cascade = opts?.cascade !== false;
    const qs = cascade ? '' : '?cascade=false';
    // Phase 1: Use JWT for proper org scoping
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/transactions/${encodeURIComponent(trimmed)}${qs}`,
      {
        method: 'DELETE',
        headers: await getHeaders(null)
      }
    );
    if (!response.ok) {
      const msg = await parseFinancialApiErrorBody(response);
      throw new Error(msg || 'Failed to delete transaction');
    }
    const text = await response.text();
    if (!text) return { success: true } as const;
    try {
      return JSON.parse(text);
    } catch {
      return { success: true } as const;
    }
  },

  async uploadFile(file: File, evidenceMeta?: UploadEvidenceMeta) {
    // Force-downscale camera photos — raw uploads hang / get auth-blocked mid-flight
    const processedFile = await compressImage(file, OCR_COMPRESS_OPTS);

    const formData = new FormData();
    formData.append('file', processedFile);
    // Stamp orgId from session when callers omit it (keeps ephemeral paths attributable)
    let meta = evidenceMeta;
    if (meta && !meta.orgId) {
      const { data: { session } } = await supabase.auth.getSession();
      const user = session?.user;
      const app = (user?.app_metadata || {}) as Record<string, unknown>;
      const fromApp = typeof app.organizationId === 'string' ? app.organizationId.trim() : '';
      const role = typeof app.role === 'string' ? app.role : '';
      const orgId =
        fromApp ||
        (role === 'fleet_owner' || role === 'admin' ? user?.id : undefined);
      if (orgId) meta = { ...meta, orgId };
    }
    appendUploadEvidenceMeta(formData, meta);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 60000);
    try {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/upload`, {
          method: 'POST',
          headers: await requireAuthHeaders(null),
          body: formData,
          signal: controller.signal,
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || "Failed to upload file");
      }
      return response.json();
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        throw new Error('Upload timed out. Please try again with a clearer, closer photo.');
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
    }
  },

  async scanReceipt(file: File) {
    // Always downscale for OCR — raw phone photos never reach the server and spin forever
    const processedFile = await compressImage(file, OCR_COMPRESS_OPTS);
    const formData = new FormData();
    formData.append('file', processedFile);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 45000);
    try {
      const response = await fetchWithRetry(`${API_ENDPOINTS.financial}/scan-receipt`, {
          method: 'POST',
          headers: await requireAuthHeaders(null),
          body: formData,
          signal: controller.signal,
      });
      if (!response.ok) {
          const err = await response.json().catch(() => ({}));
          throw new Error(err.error || "Failed to scan receipt");
      }
      return response.json();
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        throw new Error('Receipt scan timed out. Please try again or enter details manually.');
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
    }
  },

  /** Pump display / fuel receipt OCR via Gemini (amount + liters). */
  async processFuelReceipt(file: File): Promise<{
    odometer: number | null;
    liters: number | null;
    amount: number | null;
    pricePerLiter: number | null;
    date: string | null;
    stationName: string | null;
    confidence_score?: number;
  }> {
    const processedFile = await compressImage(file, OCR_COMPRESS_OPTS);
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read image'));
      reader.readAsDataURL(processedFile);
    });

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 45000);
    try {
      const response = await fetchWithRetry(`${API_ENDPOINTS.ai}/ai/process-fuel-receipt`, {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ imageBase64: dataUrl }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.message || err.error || 'Failed to scan pump display');
      }
      return response.json();
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        throw new Error('Pump scan timed out. Please enter total and liters manually.');
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
    }
  },

  async parseDocument(
    file: File,
    type: 'license' | 'address' | 'vehicle_registration' | 'fitness_certificate',
    backFile?: File,
  ) {
    const formData = new FormData();
    formData.append('file', file);
    if (backFile) {
      formData.append('backFile', backFile);
    }
    formData.append('type', type);
    
    const response = await fetchWithRetry(`${API_ENDPOINTS.ai}/parse-document`, {
        method: 'POST',
        headers: await requireAuthHeaders(null),
        body: formData
    });
    // Handle 503 specifically? Or just let it throw?
    // If it throws, frontend catches and allows manual entry.
    if (!response.ok) {
        const err = await response.json().catch(() => ({})) as { error?: string; code?: string };
        const message = err.error || "Failed to parse document";
        const thrown = new Error(message) as Error & { code?: string };
        if (err.code) thrown.code = err.code;
        throw thrown;
    }
    return response.json() as Promise<{
      success?: boolean;
      // Loose on purpose: AddDriverModal reads these straight into string fields (was `any` before 3b9c9805).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      data?: Record<string, any>;
      fields?: Record<string, unknown>;
      colorStandard?: string | null;
      flags?: string[];
      fileSha256?: string;
    }>;
  },

  async getPreferences() {
    return fetchPreferencesCached(async () => {
      const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/settings/preferences`, {
          headers: await requireAuthHeaders(null)
      });
      if (!response.ok) throw new Error("Failed to fetch preferences");
      return response.json();
    });
  },

  async savePreferences(preferences: any) {
    clearPreferencesCache();
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/settings/preferences`, {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(preferences)
    });
    if (!response.ok) throw new Error("Failed to save preferences");
    const result = await response.json();
    seedPreferencesCache(preferences);
    return result;
  },

  async updateOrgServiceLines(serviceLines: Array<'rideshare' | 'rush_delivery'>) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/org/service-lines`, {
      method: 'PATCH',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({ serviceLines }),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err?.error || 'Failed to update service lines');
    }
    return response.json();
  },

  async getRushCourierCashBalances() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/rush/courier-cash-balances`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) throw new Error('Failed to fetch courier cash balances');
    return response.json();
  },

  async getRushDeliverySettlementSummary(since?: string) {
    const qs = since ? `?since=${encodeURIComponent(since)}` : '';
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/rush/delivery-settlement-summary${qs}`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) throw new Error('Failed to fetch delivery settlement summary');
    return response.json();
  },

  async getRushTripRecon(since?: string) {
    const qs = since ? `?since=${encodeURIComponent(since)}` : '';
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/rush/trip-recon${qs}`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) throw new Error('Failed to run trip recon');
    return response.json();
  },

  async createWorkforceInvite(payload: {
    serviceLine?: 'rideshare' | 'rush_delivery';
    invitedEmail?: string;
    invitedPhone?: string;
  }) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/workforce/invites`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err?.error || 'Failed to create invite');
    }
    return response.json();
  },

  async createWorkforceInviteByRoamTag(payload: {
    roamTag: string;
    serviceLine?: 'rideshare' | 'rush_delivery';
  }) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/workforce/invites/by-roam-tag`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({
        roamTag: payload.roamTag,
        serviceLine: payload.serviceLine ?? 'rush_delivery',
      }),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err?.error || 'Failed to invite by Roam Tag');
    }
    return response.json();
  },

  async getWorkforceInvites() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/workforce/invites`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) throw new Error('Failed to fetch workforce invites');
    return response.json();
  },

  async cancelWorkforceInvite(inviteId: string) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/workforce/invites/${encodeURIComponent(inviteId)}/cancel`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
      },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err?.error || 'Failed to cancel invite');
    }
    return response.json();
  },

  // ── Fleet Tag + join requests ──────────────────────────────────────────
  async getFleetTag() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/fleet-tag/me`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err?.error || 'Failed to load Fleet Tag');
    }
    return response.json() as Promise<{
      fleet_tag: string | null;
      has_fleet_tag: boolean;
      organization_id: string;
      organization_name: string | null;
    }>;
  },

  async ensureFleetTag() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/fleet-tag/me`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({}),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err?.error || 'Failed to ensure Fleet Tag');
    }
    return response.json() as Promise<{
      fleet_tag: string | null;
      has_fleet_tag: boolean;
      organization_id: string;
      organization_name: string | null;
    }>;
  },

  async updateFleetTag(fleetTag: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/fleet-tag/me`, {
      method: 'PATCH',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({ fleetTag }),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err?.error || 'Failed to update Fleet Tag');
    }
    return response.json() as Promise<{
      fleet_tag: string | null;
      has_fleet_tag: boolean;
      organization_id: string;
      organization_name: string | null;
    }>;
  },

  async getJoinRequests(status?: 'pending' | 'approved' | 'denied') {
    const qs = status ? `?status=${status}` : '';
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/workforce/join-requests${qs}`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err?.error || 'Failed to load join requests');
    }
    return response.json() as Promise<{
      requests: Array<{
        id: string;
        organization_id: string;
        requester_user_id: string;
        service_line: 'rideshare' | 'rush_delivery';
        status: string;
        created_at: string;
        resolved_at: string | null;
        resolved_by: string | null;
        verification?: 'approved' | 'pending';
        holdsVehicle?: boolean;
      }>;
    }>;
  },

  async approveJoinRequest(id: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/workforce/join-requests/${id}/approve`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({}),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err?.error || 'Failed to approve join request');
    }
    return response.json();
  },

  async denyJoinRequest(id: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/workforce/join-requests/${id}/deny`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({}),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err?.error || 'Failed to deny join request');
    }
    return response.json();
  },

  // ── Toll Info ──────────────────────────────────────────────────────────
  async getTollInfo() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.toll}/toll-info`, {
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw await tollApiErrorFromResponse(response, "Failed to fetch toll info");
    return response.json();
  },

  async saveTollInfo(schedule: any) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.toll}/toll-info`, {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(schedule)
    });
    if (!response.ok) throw await tollApiErrorFromResponse(response, "Failed to save toll rates");
    return response.json();
  },

  async getOfficialTollRate(params: {
    plazaId?: string;
    plazaName?: string;
    classId: string;
    asOf?: string;
    paymentMethod?: 'withTag' | 'withoutTag';
    fromPlazaName?: string;
    toPlazaName?: string;
  }) {
    const qs = new URLSearchParams();
    if (params.plazaId) qs.set('plazaId', params.plazaId);
    if (params.plazaName) qs.set('plazaName', params.plazaName);
    qs.set('classId', params.classId);
    if (params.asOf) qs.set('asOf', params.asOf);
    if (params.paymentMethod) qs.set('paymentMethod', params.paymentMethod);
    if (params.fromPlazaName) qs.set('fromPlazaName', params.fromPlazaName);
    if (params.toPlazaName) qs.set('toPlazaName', params.toPlazaName);
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.toll}/toll-info/rate?${qs.toString()}`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) throw await tollApiErrorFromResponse(response, "Failed to resolve official toll rate");
    return response.json() as Promise<{ success: boolean; rate: any | null }>;
  },

  /** Dry-run a draft rate card against unsettled tolls. Writes nothing. */
  async previewTollRateImpact(draft: any) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.toll}/toll-info/impact-preview`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(draft),
    });
    if (!response.ok) throw await tollApiErrorFromResponse(response, 'Failed to preview rate impact');
    return response.json();
  },

  async getTollInfoVersions() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.toll}/toll-info/versions`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) throw await tollApiErrorFromResponse(response, "Failed to fetch toll info versions");
    return response.json();
  },

  async saveFleetState(state: {
      drivers: DriverMetrics[],
      vehicles: VehicleMetrics[],
      trips: Trip[], 
      financials: any,
      metadata?: any,
      insights?: any 
  }) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/fleet/sync`, {
          method: 'POST',
          headers: await requireAuthHeaders(),
          body: JSON.stringify(state)
      });
      
      if (!response.ok) {
          throw new Error(`Failed to save fleet state: ${response.statusText}`);
      }
      
      return response.json();
  },

  async getDashboardStats() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/dashboard/stats`, {
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to fetch dashboard stats");
    return response.json();
  },

  /** Fix 2: Aggregated init — stats + trips + driverMetrics + vehicleMetrics in one call */
  async getDashboardInit(): Promise<{ stats: any; trips: any[]; driverMetrics: any[]; vehicleMetrics: any[] }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/dashboard/init`, {
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to fetch dashboard init bundle");
    return response.json();
  },

  // Station Management (Phase 3)
  async addStationAlias(id: string, alias: { lat: number, lng: number, label: string }) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/stations/${id}/alias`, {
        method: 'PATCH',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(alias)
    });
    if (!response.ok) throw new Error("Failed to add alias");
    return response.json();
  },

  async syncMasterPin(id: string, payload: { lat: number, lng: number, transactionId: string }) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/stations/${id}/sync-master-pin`, {
        method: 'PATCH',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(payload)
    });
    if (!response.ok) throw new Error("Failed to sync master pin");
    return response.json();
  },

  async getIntegrityMetrics() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/analytics/integrity-metrics`, {
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to fetch integrity metrics");
    return response.json();
  },

  async promoteLearntLocationToMaster(payload: { learntId: string, action: 'merge' | 'create', targetStationId?: string, stationData?: any }) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/stations/promote-learnt`, {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(payload)
    });
    if (!response.ok) {
      // Phase 7-8 fix: Show actual error message from server
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || `Promotion failed with status ${response.status}`);
    }
    return response.json();
  },

  /** Evidence Inbox — create learnt staging from GPS if needed (Secure Ledger / Verify Location). */
  async ensureLearntForGateHeldTransaction(transactionId: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/admin/evidence-inbox/ensure-learnt`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({ transactionId }),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || 'Failed to ensure learnt staging');
    }
    return response.json() as Promise<{ success: boolean; learntId: string }>;
  },

  /** Evidence Inbox — permanently delete a gate-held transaction (and linked learnt / fuel_entry if any). */
  async deleteGateHeldEvidence(transactionId: string) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/admin/evidence-inbox/gate-held/${encodeURIComponent(transactionId)}`,
      {
        method: 'DELETE',
        headers: await requireAuthHeaders(null),
      },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || 'Failed to delete gate-held transaction');
    }
    return response.json() as Promise<{ success: boolean; transactionDeleted: boolean; learntDeleted: boolean }>;
  },

  /** Evidence Inbox — merge gate-held fuel reimbursement into a station (same as Learnt merge). */
  async mergeGateHeldTransactionToStation(transactionId: string, targetStationId: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/admin/evidence-inbox/merge-to-station`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({ transactionId, targetStationId }),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || 'Failed to merge transaction to station');
    }
    return response.json();
  },

  async getStations() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/stations`, {
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to fetch stations");
    return response.json();
  },

  async checkStationDuplicate(plusCode: string, lat: number, lng: number, excludeId?: string, category?: string) {
    const params = new URLSearchParams();
    if (plusCode) params.append('plusCode', plusCode);
    if (lat) params.append('lat', String(lat));
    if (lng) params.append('lng', String(lng));
    if (excludeId) params.append('excludeId', excludeId);
    if (category) params.append('category', category);
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/stations/check-duplicate?${params.toString()}`, {
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to check for station duplicates");
    return response.json();
  },

  async reconcileLedgerOrphans() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/admin/reconcile-ledger-orphans`, {
        method: 'POST',
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to reconcile orphans");
    return response.json();
  },

  async getSpatialReviewQueue(): Promise<{ items: any[]; count: number }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/admin/spatial-review-queue`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) throw new Error('Failed to fetch spatial review queue');
    return response.json();
  },

  async deleteSpatialReviewRecord(payload: { recordType: 'fuel_entry' | 'transaction'; id: string }) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/admin/spatial-review/delete`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as any).error || 'Failed to delete record');
    }
    return response.json();
  },

  async bulkAssignStation(entryIds: string[], stationId: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/admin/bulk-assign-station`, {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ entryIds, stationId })
    });
    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        console.error("[BulkAssign API Error]", errorData);
        throw new Error(errorData.error || "Failed to bulk assign station");
    }
    return response.json();
  },

  async saveStation(station: any) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/stations`, {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(station)
    });
    // Handle 409 Conflict (duplicate station detected) — surface the structured response
    if (response.status === 409) {
      const dupeData = await response.json();
      const error: any = new Error(dupeData.message || 'Duplicate station detected');
      error.duplicate = true;
      error.existingStation = dupeData.existingStation;
      throw error;
    }
    if (!response.ok) throw new Error("Failed to save station");
    return response.json();
  },

  async deleteStation(id: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/stations/${id}`, {
        method: 'DELETE',
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to delete station");
    return response.json();
  },

  async getStationProofOfWork(id: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/stations/${id}/proof-of-work`, {
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to fetch proof of work");
    return response.json();
  },

  async getLearntLocations() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/learnt-locations`, {
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to fetch learnt locations");
    return response.json();
  },

  async rescanLearntLocations(radius: number = 75) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/learnt-locations/rescan`, {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ radius })
    });
    if (!response.ok) throw new Error("Bulk re-scan failed");
    return response.json();
  },

  async promoteLearntLocation(id: string, stationDetails: any) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/learnt-locations/promote`, {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ id, stationDetails })
    });
    if (!response.ok) throw new Error("Failed to promote location");
    return response.json();
  },

  async rejectLearntLocation(id: string, reason: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/learnt-locations/${id}/reject`, {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ reason })
    });
    if (!response.ok) throw new Error("Failed to reject location");
    return response.json();
  },

  async deleteLearntLocation(id: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/learnt-locations/${id}`, {
        method: 'DELETE',
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to delete learnt location");
    return response.json();
  },

  async mergeLearntLocation(id: string, targetStationId: string, updateMasterPin: boolean = false) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/learnt-locations/merge`, {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ id, targetStationId, updateMasterPin })
    });
    if (!response.ok) throw new Error("Failed to merge location");
    return response.json();
  },

  async runFuelBackfill() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/admin/backfill-fuel-integrity`, {
        method: 'POST',
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Backfill job failed");
    return response.json();
  },

  async runPaymentSourceBackfill() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/admin/backfill-payment-sources`, {
        method: 'POST',
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Payment source backfill failed");
    return response.json();
  },

  // --- Synchronization Helpers (Phase 1) ---
  async getLinkedFuelEntry(idOrTransactionId: string): Promise<any | null> {
    if (!idOrTransactionId) return null;
    try {
      const entriesResponse = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-entries`, {
        headers: await requireAuthHeaders(null)
      });
      if (!entriesResponse.ok) return null;
      const entries = await entriesResponse.json();
      return entries.find((e: any) => e.id === idOrTransactionId || e.transactionId === idOrTransactionId) || null;
    } catch (e) {
      console.error("Error fetching linked fuel entry:", e);
      return null;
    }
  },

  async getFinancials() {
      const response = await fetchWithRetry(`${API_ENDPOINTS.financial}/financials`, {
          headers: await requireAuthHeaders(null)
      });
      if (!response.ok) throw new Error("Failed to fetch financials");
      return response.json();
  },

  async saveFinancials(financials: any) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.financial}/financials`, {
          method: 'POST',
          headers: await requireAuthHeaders(),
          body: JSON.stringify(financials)
      });
      if (!response.ok) throw new Error("Failed to save financials");
      return response.json();
  },

  async getMaintenanceLogs(vehicleId: string) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/maintenance-logs/${vehicleId}`, {
          headers: await getHeaders(null),
      });
      if (!response.ok) throw new Error("Failed to fetch maintenance logs");
      return response.json();
  },

  async getAllMaintenanceLogs() {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/maintenance-logs`, {
          headers: await getHeaders(null),
      });
      if (!response.ok) throw new Error("Failed to fetch all maintenance logs");
      return response.json();
  },

  async saveMaintenanceLog(log: unknown) {
      // A save key makes a retried create safe (one log, never two).
      const body = log && typeof log === "object"
        ? { ...(log as Record<string, unknown>), idempotencyKey: resolveMaintenanceLogIdempotencyKey(log) }
        : log;
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/maintenance-logs`, {
          method: 'POST',
          headers: await getHeaders(),
          body: JSON.stringify(body)
      });
      if (!response.ok) throw await maintenanceSaveErrorFrom(response, "Failed to save maintenance log");
      return response.json() as Promise<{
        success: boolean;
        data?: unknown;
        ledgerPosted?: boolean;
        ledgerWarning?: string;
        error?: string;
      }>;
  },

  /** Edit a log. Callers must send `expectedVersion` when the service has a work order. */
  async updateMaintenanceLog(vehicleId: string, id: string, patch: Record<string, unknown>) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/maintenance-logs/${vehicleId}/${id}`, {
          method: 'PATCH',
          headers: await getHeaders(),
          body: JSON.stringify(patch),
      });
      if (!response.ok) {
        throw await maintenanceSaveErrorFrom(response, "Failed to update maintenance log");
      }
      return response.json() as Promise<{
        success: boolean;
        data?: unknown;
        ledgerPosted?: boolean;
        ledgerWarning?: string;
        error?: string;
      }>;
  },

  async createMaintenanceRequest(payload: unknown) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/maintenance-requests`, {
          method: 'POST',
          headers: await getHeaders(),
          body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || "Failed to submit service request");
      }
      return response.json();
  },

  async getMaintenanceRequests(status = 'Requested') {
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetOps}/maintenance-requests?status=${encodeURIComponent(status)}`,
        { headers: await getHeaders(null) },
      );
      if (!response.ok) throw new Error("Failed to fetch maintenance requests");
      return response.json() as Promise<{ data: unknown[] }>;
  },

  async getMaintenanceSchedule(vehicleId: string) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/maintenance-schedule/${vehicleId}`, {
          headers: await getHeaders(null),
      });
      if (!response.ok) throw new Error("Failed to fetch maintenance schedule");
      return response.json() as Promise<{
        catalogId: string | null;
        catalogMatched: boolean;
        maintenanceStatus: {
          status: string;
          nextTypeLabel: string;
          daysToService: number;
          nextOdo: number;
          remainingKm: number;
        };
        schedule: unknown[];
        /** Step 15: active Dominion packages not on this car (no due dates). */
        packages?: unknown[];
      }>;
  },

  async listMaintenanceCategories(kind?: "system" | "component") {
      const q = kind ? `?kind=${encodeURIComponent(kind)}` : "";
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/maintenance-categories${q}`, {
          headers: await getHeaders(null),
      });
      if (!response.ok) throw new Error("Failed to fetch maintenance categories");
      const json = await response.json() as { items?: unknown[] };
      return { items: (json.items || []) as MaintenanceServiceCategory[] };
  },

  /**
   * Powertrain job fit: every job with fits = yes / no / unknown for this car, plus jobFit
   * (status known / unknown / error). No jobFit in the answer = the job_fit_filter flag is off.
   */
  async getJobFitForVehicle(vehicleId: string) {
      const q = `?kind=component&vehicleId=${encodeURIComponent(vehicleId)}`;
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/maintenance-categories${q}`, {
          headers: await getHeaders(null),
      });
      if (!response.ok) throw new Error("Failed to check which jobs fit this car");
      return (await response.json()) as {
          items: Array<{ id: string; fits?: string }>;
          jobFit?: { status?: string; powertrain?: string | null; fuel?: string | null };
      };
  },

  /** Systems (parent groups) for taxonomy browsing. */
  async listMaintenanceSystems() {
      return this.listMaintenanceCategories("system");
  },

  /** Components under a system (quick-job drill-down). */
  /** Engine-style sections for one group (V1). Groups without sections return groups: []. */
  async getSystemSections(systemId: string) {
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetOps}/maintenance-categories/systems/${encodeURIComponent(systemId)}/sections`,
        { headers: await getHeaders(null) },
      );
      if (!response.ok) throw new Error("Failed to fetch sections");
      return (await response.json()) as import("../components/vehicles/maintenance-logging/log-service/systemSections").SystemSections;
  },

  async listSystemComponents(systemId: string) {
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetOps}/maintenance-categories/systems/${encodeURIComponent(systemId)}/components`,
        { headers: await getHeaders(null) },
      );
      if (!response.ok) throw new Error("Failed to fetch system components");
      const json = await response.json() as { items?: unknown[] };
      return { items: (json.items || []) as MaintenanceServiceCategory[] };
  },

  /** Quick jobs = systems with quick_job_eligible (garage taxonomy). */
  async listQuickJobCategories() {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/maintenance-categories/quick-jobs`, {
          headers: await getHeaders(null),
      });
      if (!response.ok) throw new Error("Failed to fetch quick-job categories");
      const json = await response.json() as { items?: unknown[] };
      return { items: (json.items || []) as MaintenanceServiceCategory[] };
  },

  /** Ops service history (not finance). */
  async getMaintenanceServiceLedger(vehicleId?: string, limit = 100) {
      const qs = new URLSearchParams();
      if (vehicleId) qs.set("vehicleId", vehicleId);
      qs.set("limit", String(limit));
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetOps}/maintenance-service-ledger?${qs.toString()}`,
        { headers: await getHeaders(null) },
      );
      if (!response.ok) throw new Error("Failed to fetch service ledger");
      const json = await response.json() as { items?: MaintenanceServiceLedgerEntry[] };
      return { items: json.items || [] };
  },

  async getMaintenanceOutstanding(vehicleId: string) {
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetOps}/maintenance-outstanding/${encodeURIComponent(vehicleId)}`,
        { headers: await getHeaders(null) },
      );
      if (!response.ok) throw new Error("Failed to fetch outstanding maintenance");
      return await response.json() as {
        vehicleId: string;
        odometer: number;
        items: Array<{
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
      };
  },

  async getMaintenancePackageChecklist(vehicleId: string, templateId: string) {
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetOps}/maintenance-package-checklist/${encodeURIComponent(vehicleId)}/${encodeURIComponent(templateId)}`,
        { headers: await getHeaders(null) },
      );
      if (!response.ok) throw new Error("Failed to fetch package checklist");
      return await response.json() as {
        vehicleId: string;
        templateId: string;
        odometer: number;
        items: MaintenancePackageChecklistItem[];
      };
  },

  async listWorkOrders(vehicleId: string) {
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetOps}/maintenance-work-orders?vehicleId=${encodeURIComponent(vehicleId)}`,
        { headers: await getHeaders(null) },
      );
      if (!response.ok) throw new Error("Failed to fetch work orders");
      const json = await response.json() as { items?: unknown[] };
      return { items: (json.items || []) as MaintenanceWorkOrder[] };
  },

  async listMaintenanceWorkOrders(params?: { vehicleId?: string; status?: string; board?: boolean }) {
    const qs = new URLSearchParams();
    if (params?.vehicleId) qs.set("vehicleId", params.vehicleId);
    if (params?.status) qs.set("status", params.status);
    if (params?.board) qs.set("board", "true");
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetOps}/maintenance-work-orders${suffix}`,
      { headers: await getHeaders(null) },
    );
    if (!response.ok) throw new Error("Failed to fetch work orders");
    const json = await response.json() as { items?: unknown[] };
    return { items: (json.items || []) as MaintenanceWorkOrder[] };
  },

  async getMaintenanceAlerts(status?: "open" | "closed") {
    const q = status ? `?status=${encodeURIComponent(status)}` : "";
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/maintenance-alerts${q}`, {
      headers: await getHeaders(null),
    });
    if (!response.ok) throw new Error("Failed to fetch maintenance alerts");
    return response.json() as Promise<{ items: Array<Record<string, unknown>> }>;
  },

  async getMaintenanceScheduleExplain(vehicleId: string, categoryId: string, position: string | null) {
    const params = new URLSearchParams({ category_id: categoryId });
    if (position) params.set("position", position);
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetOps}/vehicles/${encodeURIComponent(vehicleId)}/maintenance/schedule-explain?${params}`,
      { headers: await getHeaders(null) },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || "Failed to load schedule explain");
    }
    return response.json() as Promise<Record<string, unknown>>;
  },

  async patchMaintenanceCustomInterval(
    vehicleId: string,
    body: {
      category_id: string;
      position?: string | null;
      custom_interval_km?: number | null;
      custom_interval_months?: number | null;
      reason: string;
    },
  ) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetOps}/vehicles/${encodeURIComponent(vehicleId)}/maintenance/custom-interval`,
      { method: "PATCH", headers: await getHeaders(), body: JSON.stringify(body) },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || "Custom schedule failed");
    }
    return response.json();
  },

  async clearMaintenanceCustomInterval(vehicleId: string, categoryId: string, position: string | null) {
    const params = new URLSearchParams({ category_id: categoryId });
    if (position) params.set("position", position);
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetOps}/vehicles/${encodeURIComponent(vehicleId)}/maintenance/custom-interval?${params}`,
      { method: "DELETE", headers: await getHeaders() },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || "Clear custom failed");
    }
    return response.json();
  },

  /** Step 16c: how Roam decided hard use for this car (the numbers, the sentence, any fleet keep). */
  async getVehicleHardUse(vehicleId: string): Promise<import("../types/hardUse").VehicleHardUse> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetOps}/vehicles/${encodeURIComponent(vehicleId)}/maintenance/hard-use`,
      { headers: await getHeaders() },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || "Could not load hard use");
    }
    return response.json();
  },

  /** Step 16c: the fleet keeps normal or shorter schedules for a while (reason required), or hands back to the numbers. */
  async patchVehicleHardUse(
    vehicleId: string,
    body: { mode: import("../types/hardUse").HardUseMode; reason?: string },
  ): Promise<import("../types/hardUse").VehicleHardUse> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetOps}/vehicles/${encodeURIComponent(vehicleId)}/maintenance/severe-duty`,
      { method: "PATCH", headers: await getHeaders(), body: JSON.stringify(body) },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || "Hard use update failed");
    }
    return response.json();
  },

  async triageMaintenanceWorkOrder(
    id: string,
    body: { action: "approve" | "merge" | "decline"; reason?: string; mergeIntoWorkOrderId?: string },
  ) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetOps}/maintenance-work-orders/${encodeURIComponent(id)}/triage`,
      {
        method: "POST",
        headers: await getHeaders(),
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || "Triage failed");
    }
    return response.json();
  },

  async getMaintenanceKpiMonthly() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/maintenance-kpi-monthly`, {
      headers: await getHeaders(null),
    });
    if (!response.ok) throw new Error("Failed to fetch maintenance KPIs");
    return response.json() as Promise<{ items: Array<Record<string, unknown>> }>;
  },

  async clearVehicleDoNotDrive(vehicleId: string, reason: string) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetOps}/maintenance-vehicles/${encodeURIComponent(vehicleId)}/clear-do-not-drive`,
      {
        method: "PATCH",
        headers: await getHeaders(),
        body: JSON.stringify({ reason }),
      },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || "Failed to clear do not drive");
    }
    return response.json() as Promise<{ item: Record<string, unknown> }>;
  },

  /** Delete ONE job from a saved service. Other jobs stay; the books are re-posted at the new total. */
  async voidWorkOrderLine(lineId: string, reason: string) {
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetOps}/maintenance-work-order-lines/${encodeURIComponent(lineId)}/void`,
        {
          method: "POST",
          headers: await getHeaders(),
          body: JSON.stringify({ reason }),
        },
      );
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || "Failed to delete job");
      }
      return response.json() as Promise<{
        jobName?: string;
        newTotal?: number;
        remainingJobs?: number;
        serviceVoided?: boolean;
        ledgerWarning?: string;
      }>;
  },

  /** Void a completed service: hides it from history, reverses the books entry, refreshes due dates. */
  async voidWorkOrder(id: string, reason: string) {
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetOps}/maintenance-work-orders/${encodeURIComponent(id)}/void`,
        {
          method: "POST",
          headers: await getHeaders(),
          body: JSON.stringify({ reason }),
        },
      );
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || "Failed to delete service");
      }
      return response.json() as Promise<{ item: MaintenanceWorkOrder }>;
  },

  async getWorkOrder(id: string) {
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetOps}/maintenance-work-orders/${encodeURIComponent(id)}`,
        { headers: await getHeaders(null) },
      );
      if (!response.ok) throw new Error("Failed to fetch work order");
      const json = await response.json() as { data?: MaintenanceWorkOrder } & MaintenanceWorkOrder;
      return (json.data || json) as MaintenanceWorkOrder;
  },

  async createWorkOrder(payload: {
    vehicleId: string;
    status?: MaintenanceWorkOrderStatus;
    performedAtDate?: string | null;
    odometer?: number | null;
    provider?: string | null;
    currency?: string;
    templateId?: string | null;
    packageComplete?: boolean;
    logMode?: "package" | "quick_job";
    notes?: string | null;
    invoiceUrl?: string | null;
    lines?: MaintenanceLogLine[];
    completeNow?: boolean;
    idempotencyKey?: string;
    discount?: number;
  }) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/maintenance-work-orders`, {
          method: "POST",
          headers: await getHeaders(),
          body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({})) as { code?: string; error?: string; step?: string };
        const code = err.code;
        if (code === "odometer_required") {
          throw new MaintenanceSaveError(response.status, { ...err, error: "Odometer is required and must be greater than zero" }, "");
        }
        if (
          code === "discount_too_large"
          || code === "discount_disabled"
          || code === "discount_invalid"
        ) {
          throw new MaintenanceSaveError(response.status, {
            ...err,
            error: err.error
              || (code === "discount_invalid" ? "Enter a valid discount amount." : "Discount could not be applied."),
          }, "");
        }
        throw new MaintenanceSaveError(response.status, err, "Failed to create work order");
      }
      const json = await response.json() as {
        item?: MaintenanceWorkOrder;
        data?: MaintenanceWorkOrder;
        ledgerPosted?: boolean;
        ledgerWarning?: string;
        idempotentReplay?: boolean;
      };
      return json;
  },

  /**
   * Edit a finished service (owner 2 Dec): saves the corrected copy as a new service and voids the old one, in one
   * server step. Same body as createWorkOrder; the same idempotencyKey on a retry finishes a half-done save.
   */
  async replaceWorkOrder(
    oldWorkOrderId: string,
    payload: {
      vehicleId: string;
      status?: MaintenanceWorkOrderStatus;
      performedAtDate?: string | null;
      odometer?: number | null;
      provider?: string | null;
      currency?: string;
      templateId?: string | null;
      packageComplete?: boolean;
      logMode?: "package" | "quick_job";
      notes?: string | null;
      invoiceUrl?: string | null;
      lines?: MaintenanceLogLine[];
      completeNow?: boolean;
      idempotencyKey: string;
      discount?: number;
    },
  ) {
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetOps}/maintenance-work-orders/${encodeURIComponent(oldWorkOrderId)}/replace`,
        {
          method: "POST",
          headers: await getHeaders(),
          body: JSON.stringify({ ...payload, completeNow: true }),
        },
      );
      if (!response.ok) {
        const err = await response.json().catch(() => ({})) as { code?: string; error?: string };
        if (err.code === "odometer_required") {
          throw new MaintenanceSaveError(response.status, { ...err, error: "Odometer is required and must be greater than zero" }, "");
        }
        throw new MaintenanceSaveError(response.status, err, "Couldn't save the changes");
      }
      return response.json() as Promise<{
        item?: MaintenanceWorkOrder;
        data?: MaintenanceWorkOrder;
        ledgerPosted?: boolean;
        ledgerWarning?: string;
        idempotentReplay?: boolean;
        replacedWorkOrderId?: string;
      }>;
  },

  async reserveMaintenanceLogNumber(idempotencyKey?: string) {
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetOps}/maintenance/log-number`,
        {
          method: "POST",
          headers: await getHeaders(),
          body: JSON.stringify({ idempotencyKey: idempotencyKey ?? undefined }),
        },
      );
      if (!response.ok) throw new Error("Failed to reserve log number");
      const json = await response.json() as { logNumber?: string; idempotentReplay?: boolean };
      return json.logNumber ?? "";
  },

  async getMaintenanceDueItems(vehicleId: string) {
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetOps}/maintenance-due/${encodeURIComponent(vehicleId)}`,
        { headers: await getHeaders(null) },
      );
      if (!response.ok) throw new Error("Failed to load due items");
      return response.json() as Promise<{ items: unknown[] }>;
  },

  /** Step 7: the car's scheduled parts and when each was last done (Fill in history). */
  async getMaintenanceHistory(vehicleId: string) {
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetOps}/maintenance/vehicles/${encodeURIComponent(vehicleId)}/history`,
        { headers: await getHeaders(null) },
      );
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((json as { error?: string }).error || "Could not load the service history");
      return json as {
        vehicle: {
          id: string;
          licensePlate: string | null;
          make: string | null;
          model: string | null;
          year: string | number | null;
          odometer: number | null;
          odometerDate: string | null;
        };
        parts: Array<{
          schedule_id: string;
          category_id: string;
          category_name: string;
          position: string | null;
          last_km: number | null;
          last_date: string | null;
          last_source: "work_order" | "service_log" | "manual" | null;
          from_service_vendor: string | null;
          check_next_service: boolean;
          history_unknown: boolean;
        }>;
        unknownCount: number;
      };
  },

  /** Step 7: save last-done km/date, or "Check at next service", for parts on one car. */
  async saveMaintenanceHistory(
    vehicleId: string,
    rows: Array<{ schedule_id: string; last_km: number | null; last_date: string | null; check_next_service: boolean }>,
  ) {
      const response = await fetch(
        `${API_ENDPOINTS.fleetOps}/maintenance/vehicles/${encodeURIComponent(vehicleId)}/history`,
        { method: "POST", headers: await getHeaders(null), body: JSON.stringify({ rows }) },
      );
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((json as { error?: string }).error || "Could not save the service history");
      return json as { success: boolean; filled: number; ticked: number; kept: number };
  },

  /** Step 11: the Work orders tab — tiles, open work orders, done recently, cancelled. */
  async getWorkOrderBoard() {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/maintenance/work-orders/board`, {
        headers: await getHeaders(null),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((json as { error?: string }).error || "Could not load work orders");
      return json as {
        tiles: { atGarage: number; waiting: number; doneThisMonth: number; needsDecision: number };
        open: WorkOrderBoardCard[];
        done: WorkOrderBoardCard[];
        cancelled: WorkOrderBoardCard[];
      };
  },

  /** Step 11: move a work order on the board — "It's at the garage" (in_shop) or Cancel (with a reason). */
  async moveWorkOrder(id: string, body: { status: "in_shop" | "cancelled"; cancelReason?: string }) {
      const response = await fetch(`${API_ENDPOINTS.fleetOps}/maintenance-work-orders/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: await getHeaders(),
        body: JSON.stringify(body),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((json as { error?: string }).error || "Could not update the work order");
      return json;
  },

  async updateWorkOrder(id: string, patch: Partial<{
    status: MaintenanceWorkOrderStatus;
    vendorId: string | null;
    priority: string | null;
    performedAtDate: string | null;
    odometer: number | null;
    provider: string | null;
    currency: string;
    templateId: string | null;
    packageComplete: boolean;
    logMode: "package" | "quick_job";
    notes: string | null;
    invoiceUrl: string | null;
    lines: MaintenanceLogLine[];
    /** Required on content edits (date, lines, notes…); board-only status / vendor changes may skip it. */
    expectedVersion: number;
  }>) {
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetOps}/maintenance-work-orders/${encodeURIComponent(id)}`,
        {
          method: "PATCH",
          headers: await getHeaders(),
          body: JSON.stringify(patch),
        },
      );
      if (!response.ok) {
        throw await maintenanceSaveErrorFrom(response, "Failed to update work order");
      }
      const json = await response.json() as { data?: MaintenanceWorkOrder } & MaintenanceWorkOrder;
      return (json.data || json) as MaintenanceWorkOrder;
  },

  async completeWorkOrder(id: string, patch?: {
    performedAtDate?: string | null;
    odometer?: number | null;
    provider?: string | null;
    currency?: string;
    templateId?: string | null;
    packageComplete?: boolean;
    logMode?: "package" | "quick_job";
    notes?: string | null;
    invoiceUrl?: string | null;
    lines?: MaintenanceLogLine[];
    totalCost?: number | null;
  }, opts?: { retryDelayMs?: number }) {
      // "Finish saving": a log that is still finishing elsewhere answers 409; wait 3 s and try again (5×).
      const response = await retryWhileFinishing(async () => {
        const res = await fetchWithRetry(
          `${API_ENDPOINTS.fleetOps}/maintenance-work-orders/${encodeURIComponent(id)}/complete`,
          {
            method: "POST",
            headers: await getHeaders(),
            body: JSON.stringify(patch || {}),
          },
        );
        if (!res.ok) throw await maintenanceSaveErrorFrom(res, "Failed to complete work order");
        return res;
      }, { delayMs: opts?.retryDelayMs });
      return response.json() as Promise<{
        success?: boolean;
        data?: MaintenanceWorkOrder;
        item?: MaintenanceWorkOrder;
        idempotentReplay?: boolean;
        ledgerPosted?: boolean;
        ledgerWarning?: string;
        error?: string;
      }>;
  },

  async listFoundWork(vehicleId?: string) {
    const qs = vehicleId ? `?vehicleId=${encodeURIComponent(vehicleId)}` : "";
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetOps}/maintenance-found-work${qs}`,
      { headers: await getHeaders(null) },
    );
    // A 404 (switch off: code inspection_findings_off) keeps its status and code; the body is read once (IF-23).
    if (!response.ok) throw await maintenanceSaveErrorFrom(response, "Failed to load found work");
    const json = await response.json() as { items?: FoundWorkItem[]; partsGapsEnabled?: boolean };
    return { items: Array.isArray(json.items) ? json.items : [], partsGapsEnabled: typeof json.partsGapsEnabled === "boolean" ? json.partsGapsEnabled : null };
  },

  async foundWorkCounts() {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetOps}/maintenance-found-work/counts`,
      { headers: await getHeaders(null) },
    );
    // A 404 (switch off: code inspection_findings_off) keeps its status and code; the body is read once (IF-23).
    if (!response.ok) throw await maintenanceSaveErrorFrom(response, "Failed to load found work counts");
    return (await response.json()) as FoundWorkCounts;
  },

  async markFoundWorkNotNeeded(lineId: string) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetOps}/maintenance-found-work/${encodeURIComponent(lineId)}/not-needed`,
      { method: "POST", headers: await getHeaders() },
    );
    if (!response.ok) throw await maintenanceSaveErrorFrom(response, "Failed to mark found work not needed");
    return response.json() as Promise<{
      lineId?: string;
      workOrderId?: string;
      vehicleId?: string;
      closedAt?: string;
    }>;
  },

  async listInspectionTemplates() {
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetOps}/maintenance-inspection-templates`,
        { headers: await getHeaders(null) },
      );
      if (!response.ok) throw new Error("Failed to fetch inspection templates");
      const json = await response.json() as { items?: unknown[] };
      return { items: (json.items || []) as MaintenanceInspectionTemplate[] };
  },

  async saveInspectionFindings(payload: {
    vehicleId: string;
    workOrderId?: string | null;
    odometer?: number;
    date?: string;
    findings: Array<{
      itemId?: string | null;
      systemId?: string | null;
      componentId?: string | null;
      status: "pass" | "attention" | "fail";
      notes?: string | null;
      photoUrl?: string | null;
      declined?: boolean;
      safetyCritical?: boolean;
      doNotDrive?: boolean;
    }>;
  }) {
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetOps}/maintenance-inspection-findings`,
        {
          method: "POST",
          headers: await getHeaders(),
          body: JSON.stringify(payload),
        },
      );
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || "Failed to save inspection findings");
      }
      return response.json() as Promise<{
        items?: MaintenanceInspectionFinding[];
        data?: MaintenanceInspectionFinding[];
      }>;
  },

  async declineInspectionFinding(id: string) {
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetOps}/maintenance-inspection-findings/${encodeURIComponent(id)}`,
        {
          method: "PATCH",
          headers: await getHeaders(),
          body: JSON.stringify({ declined: true }),
        },
      );
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || "Failed to decline finding");
      }
      return response.json();
  },

  async bootstrapMaintenanceSchedule(vehicleId: string, currentOdometer?: number) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/maintenance-schedule/${vehicleId}/bootstrap`, {
          method: 'POST',
          headers: await getHeaders(),
          body: JSON.stringify({ currentOdometer: currentOdometer ?? null }),
      });
      if (!response.ok) throw new Error("Failed to bootstrap maintenance schedule");
      return response.json() as Promise<{
        created: number;
        catalogId?: string;
        message?: string;
        globalApplied?: number;
        catalogApplied?: number;
        skippedDuplicates?: number;
        warnings?: string[];
      }>;
  },

  async getMaintenanceFleetSummary() {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/maintenance-fleet-summary`, {
          headers: await getHeaders(null),
      });
      if (!response.ok) throw new Error("Failed to fetch maintenance fleet summary");
      return response.json();
  },

  async getMaintenanceServiceHistory(params?: {
    vehicleId?: string;
    part?: string;
    from?: string;
    q?: string;
    page?: number;
  }) {
    const qs = new URLSearchParams();
    if (params?.vehicleId) qs.set("vehicle", params.vehicleId);
    if (params?.part) qs.set("part", params.part);
    if (params?.from) qs.set("from", params.from);
    if (params?.q) qs.set("q", params.q);
    if (params?.page) qs.set("page", String(params.page));
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetOps}/maintenance/service-history?${qs.toString()}`,
      { headers: await getHeaders(null) },
    );
    if (!response.ok) throw new Error("Failed to fetch maintenance service history");
    return response.json() as Promise<{ items: Array<Record<string, unknown>>; page: number; total: number }>;
  },

  async checkMaintenanceOdometer(input: {
    vehicleId: string;
    date: string;
    reading: number;
  }) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/maintenance/odometer/check`, {
      method: "POST",
      headers: await getHeaders(),
      body: JSON.stringify(input),
    });
    if (!response.ok) throw new Error("Failed to check odometer reading");
    return response.json() as Promise<{
      expected: number | null;
      before: { reading: number; recordedAt: string; sourceLabel: string } | null;
      after: { reading: number; recordedAt: string; sourceLabel: string } | null;
      isAnomaly: boolean;
      anomalyReason: string | null;
    }>;
  },

  async getLogServiceContext(vehicleId: string) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetOps}/maintenance/log-service-context/${encodeURIComponent(vehicleId)}`,
      { headers: await getHeaders(null) },
    );
    if (!response.ok) throw new Error("Failed to fetch log service context");
    return response.json() as Promise<{
      vehicleId: string;
      odometer: number;
      discountEnabled: boolean;
      packages: Array<{
        templateId: string;
        label: string;
        intervalText: string | null;
        status: "overdue" | "due_soon" | "ok" | "mandatory";
        kmLabel: string | null;
        sortScore: number;
      }>;
      suggestedOperations: Array<{
        categoryId: string;
        categoryName: string;
        systemName: string | null;
        iconKey: string | null;
        status: "overdue" | "due_soon";
      }>;
      inspectionPointCount: number;
    }>;
  },

  async getMaintenanceOdometerHistory(vehicleId: string, filters?: { source?: string; flagged?: boolean }) {
    const qs = new URLSearchParams();
    if (filters?.source) qs.set("source", filters.source);
    if (filters?.flagged) qs.set("flagged", "true");
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetOps}/maintenance/odometer-history/${encodeURIComponent(vehicleId)}?${qs.toString()}`,
      { headers: await getHeaders(null) },
    );
    if (!response.ok) throw new Error("Failed to fetch odometer history");
    return response.json() as Promise<{ items: Array<Record<string, unknown>> }>;
  },

  async acceptMaintenanceOdometerReading(id: string) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetOps}/maintenance/odometer/${encodeURIComponent(id)}/accept`,
      { method: "POST", headers: await getHeaders() },
    );
    if (!response.ok) throw new Error("Failed to accept odometer reading");
    return response.json();
  },

  async voidMaintenanceOdometerReading(id: string, reason: string) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetOps}/maintenance/odometer/${encodeURIComponent(id)}/void`,
      {
        method: "POST",
        headers: await getHeaders(),
        body: JSON.stringify({ reason }),
      },
    );
    if (!response.ok) throw new Error("Failed to void odometer reading");
    return response.json();
  },

  async getCompatibleParts(vehicleId: string, componentId?: string) {
      const q = componentId ? `?component_id=${encodeURIComponent(componentId)}` : "";
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetCore}/vehicles/${encodeURIComponent(vehicleId)}/compatible-parts${q}`,
        { headers: await getHeaders(null) },
      );
      if (!response.ok) {
        const err = await response.text().catch(() => "");
        throw new Error(err || "Failed to fetch compatible parts");
      }
      return response.json() as Promise<CompatiblePartsResponse>;
  },

  async setOrgPartStock(body: {
    partId?: string;
    universalPartId?: string;
    qty: number;
    location?: string | null;
    reorderPoint?: number | null;
  }) {
      const { orgPartStockIdempotencyKey } = await import('../utils/orgPartStockIdempotency');
      const idempotencyKey = orgPartStockIdempotencyKey(
        body.partId,
        body.universalPartId,
        body.location ?? null,
        body.qty,
      );
      const headers = await getHeaders();
      headers['Idempotency-Key'] = idempotencyKey;
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/org-part-stock`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || "Could not update stock");
      }
      return response.json();
  },

  async requestPartsSourcing(vehicleId: string, needText: string, extra?: Record<string, unknown>) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts-sourcing-requests`, {
        method: "POST",
        headers: await getHeaders(),
        body: JSON.stringify({ vehicleId, needText, ...extra }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error((body as { error?: string }).error || "Failed to submit parts request");
      }
      return response.json();
  },

  async listMyPartsRequests() {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts-sourcing-requests`, {
        headers: await getHeaders(null),
      });
      if (!response.ok) throw new Error("Failed to load parts requests");
      return response.json() as Promise<{ items: Array<Record<string, unknown>> }>;
  },

  async appendPartsSourcingNote(requestId: string, note: string) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts/sourcing-request-note`, {
        method: "POST",
        headers: await getHeaders(),
        body: JSON.stringify({ id: requestId, note }),
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || "Could not send note");
      }
      return response.json();
  },

  async submitPartFitFeedback(body: { partId: string; outcome: "fit" | "no_fit" | "modified"; catalogId?: string | null; vehicleId?: string; workOrderLineId?: string | null; notes?: string }) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/part-fit-feedback`, {
        method: "POST",
        headers: await getHeaders(),
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error("Failed to save fit feedback");
      return response.json();
  },

  async findParts(query: Record<string, string>) {
      const params = new URLSearchParams(query);
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts/find?${params}`, { headers: await getHeaders(null) });
      if (!response.ok) throw new Error((await response.json().catch(() => ({})) as { error?: string }).error || "Could not find parts");
      return response.json();
  },

  /** LC-21: close matches for the part in your hand (one job, ≥4 letters, ≤5 hits). */
  async partsMatch(vehicleId: string, componentId: string, q: string) {
      const params = new URLSearchParams({ vehicleId, componentId, q });
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts/match?${params}`, { headers: await getHeaders(null) });
      if (!response.ok) throw new Error((await response.json().catch(() => ({})) as { error?: string }).error || "Could not search parts");
      return response.json();
  },

  async partsBrowse(variantId?: string) {
      const q = variantId ? `?variantId=${encodeURIComponent(variantId)}` : "";
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts/browse${q}`, { headers: await getHeaders(null) });
      if (!response.ok) throw new Error("Could not load parts");
      return response.json();
  },

  async partsLookup(partId: string, variantId?: string) {
      const q = new URLSearchParams({ partId });
      if (variantId) q.set("variantId", variantId);
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts/lookup?${q}`, { headers: await getHeaders(null) });
      if (!response.ok) {
        const body = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(body.error || "Could not load part detail");
      }
      return response.json();
  },

  async partsBrakesOverview(variantId: string, year?: number | null) {
      const q = new URLSearchParams({ variantId });
      if (year != null && year > 0) q.set("year", String(year));
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts/brakes-overview?${q}`, { headers: await getHeaders(null) });
      if (!response.ok) {
        const body = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(body.error || "Could not load brakes");
      }
      return response.json();
  },

  async partsCatalogMakers() {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts/catalog-makers`, { headers: await getHeaders(null) });
      if (!response.ok) throw new Error("Could not load maker logos");
      return response.json() as Promise<{ items: Array<{ make: string; logoUrl: string | null }> }>;
  },

  async partsComponentFitHints(variantId: string, componentId: string) {
      const q = new URLSearchParams({ variantId, componentId });
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts/component-fit-hints?${q}`, { headers: await getHeaders(null) });
      if (!response.ok) throw new Error("Could not load fit hints");
      return response.json();
  },

  async partsTerm(q: string, vehicleId: string) {
      const params = new URLSearchParams({ q, vehicleId });
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts/term?${params}`, { headers: await getHeaders(null) });
      if (!response.ok) throw new Error("Could not search parts");
      return response.json();
  },

  async partsSymptoms(variantId?: string) {
      const q = variantId ? `?variantId=${encodeURIComponent(variantId)}` : "";
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts/symptoms${q}`, { headers: await getHeaders(null) });
      if (!response.ok) throw new Error("Could not load problems");
      return response.json();
  },

  async partsActivity() {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts/activity`, { headers: await getHeaders(null) });
      if (!response.ok) throw new Error("Could not load parts activity");
      return response.json();
  },

  async partsRequestDraftGet() {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts/request-draft`, { headers: await getHeaders(null) });
      if (!response.ok) throw new Error("Could not load draft");
      return response.json();
  },

  async partsRequestDraftSave(payload: Record<string, unknown>) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts/request-draft`, {
        method: "PUT",
        headers: await getHeaders(null),
        body: JSON.stringify({ payload }),
      });
      if (!response.ok) throw new Error("Could not save draft");
      return response.json();
  },

  async partsVehicleContext(vehicleId: string, componentId?: string) {
      const q = new URLSearchParams({ vehicleId });
      if (componentId) q.set("componentId", componentId);
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts/vehicle-context?${q}`, { headers: await getHeaders(null) });
      if (!response.ok) {
        const raw = await response.text();
        let message = "Could not load the car";
        try {
          const body = JSON.parse(raw) as { error?: string };
          if (typeof body.error === "string" && body.error.trim()) message = body.error.trim();
        } catch {
          if (raw.trim()) message = raw.trim();
        }
        throw new FleetCoreRequestError(response.status, message);
      }
      return response.json();
  },

  async requestFindPart(body: Record<string, unknown>) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts/request`, {
        method: "POST",
        headers: await getHeaders(),
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error((await response.json().catch(() => ({})) as { error?: string }).error || "Could not send the request");
      return response.json();
  },

  /** LC-17: Add quote / Edit quote on a job that's still Not done yet (the quote + note only). */
  async setFoundQuote(lineId: string, body: { quote: number | null; quoteDetail: unknown; note: string | null }) {
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetOps}/maintenance-found-work/${encodeURIComponent(lineId)}/quote`,
        { method: "PUT", headers: await getHeaders(), body: JSON.stringify(body) },
      );
      if (!response.ok) throw await maintenanceSaveErrorFrom(response, "Could not save the quote");
      return response.json() as Promise<{ lineId: string; quoteAmount: number | null }>;
  },

  /** Owner 12 Dec: set / change / remove (months null) a saved job's warranty — nothing else on the service changes. */
  async setLineWarranty(lineId: string, body: { months: number | null; from?: string | null; terms?: string | null }) {
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetOps}/maintenance-work-order-lines/${encodeURIComponent(lineId)}/warranty`,
        { method: "PUT", headers: await getHeaders(), body: JSON.stringify(body) },
      );
      if (!response.ok) throw await maintenanceSaveErrorFrom(response, "Could not save the warranty");
      return response.json() as Promise<{ lineId: string; warrantyMonths: number | null; warrantyUntil: string | null }>;
  },

  /** Owner 12 Dec: log (or update) a warranty claim on a saved job. */
  async logLineWarrantyClaim(
    lineId: string,
    body: { outcome: "waiting" | "replaced_free" | "refunded" | "rejected"; claimedOn: string | null; note: string | null; replacementLineId?: string | null },
  ) {
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetOps}/maintenance-work-order-lines/${encodeURIComponent(lineId)}/warranty-claim`,
        { method: "POST", headers: await getHeaders(), body: JSON.stringify(body) },
      );
      if (!response.ok) throw await maintenanceSaveErrorFrom(response, "Could not save the claim");
      return response.json() as Promise<{ claimId: string; status: string; outcome: string }>;
  },

  /** Owner 12 Dec: the car's last saved jobs of this kind on or before the date (newest first, up to 8). */
  async lastFittedForJob(vehicleId: string, categoryId: string, date: string, excludeWorkOrderId?: string | null) {
      const qs = new URLSearchParams({ categoryId, date });
      if (excludeWorkOrderId) qs.set("excludeWorkOrderId", excludeWorkOrderId);
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetOps}/maintenance-last-fitted/${encodeURIComponent(vehicleId)}?${qs.toString()}`,
        { headers: await getHeaders(null) },
      );
      if (!response.ok) throw new Error("Could not check the last one fitted");
      return response.json() as Promise<{ items: Array<Record<string, unknown>> }>;
  },

  /** Scan service papers: Papers to check (docs/service-papers-scan-plan.md F2). */
  async listServicePapers(view: "open" | "all" = "open") {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/service-papers?view=${view}`, { headers: await getHeaders(null) });
      if (!response.ok) throw new Error("Couldn't load the papers.");
      return response.json() as Promise<{ papers: Array<Record<string, unknown>> }>;
  },

  async countServicePapers() {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/service-papers/count`, { headers: await getHeaders(null) });
      if (!response.ok) return 0;
      const body = (await response.json()) as { count?: number };
      return Number(body.count) || 0;
  },

  /** F3: one paper with its pages, read lines, driver, car, possible expense and twin. */
  async getServicePaper(id: string) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/service-papers/${encodeURIComponent(id)}`, { headers: await getHeaders(null) });
      if (!response.ok) throw await maintenanceSaveErrorFrom(response, "Couldn't load this paper.");
      return response.json() as Promise<Record<string, unknown>>;
  },

  /** F3 actions: open, reject, needs-page, join, expense-match, log. */
  async servicePaperAction(id: string, action: "open" | "reject" | "needs-page" | "join" | "expense-match" | "log" | "payback-retry" | "payback-paid" | "car" | "split", body: Record<string, unknown> = {}) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/service-papers/${encodeURIComponent(id)}/${action}`, {
        method: "POST",
        headers: await getHeaders(),
        body: JSON.stringify(body),
      });
      if (!response.ok) throw await maintenanceSaveErrorFrom(response, "Couldn't save. Try again.");
      return response.json() as Promise<Record<string, unknown>>;
  },

  // ---- Service work orders (docs/service-work-orders-plan.md) ----
  async listServiceWorkOrders() {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/service-work-orders`, { headers: await getHeaders(null) });
      if (!response.ok) throw await maintenanceSaveErrorFrom(response, "Couldn't load the work orders.");
      return response.json() as Promise<Record<string, unknown>>;
  },

  /** New work order panel: the cars, drivers, recent shops and (with a car) its jobs from the due list. */
  async startServiceWorkOrder(vehicleId?: string | null) {
      const q = vehicleId ? `?vehicleId=${encodeURIComponent(vehicleId)}` : "";
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/service-work-orders/start${q}`, { headers: await getHeaders(null) });
      if (!response.ok) throw await maintenanceSaveErrorFrom(response, "Couldn't load the car.");
      return response.json() as Promise<Record<string, unknown>>;
  },

  async createServiceWorkOrder(body: Record<string, unknown>) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/service-work-orders`, {
        method: "POST",
        headers: await getHeaders(),
        body: JSON.stringify(body),
      });
      if (!response.ok) throw await maintenanceSaveErrorFrom(response, "The work order didn't save. Try again.");
      return response.json() as Promise<{ id: string; resent?: boolean }>;
  },

  async getServiceWorkOrder(id: string) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/service-work-orders/${encodeURIComponent(id)}`, { headers: await getHeaders(null) });
      if (!response.ok) throw await maintenanceSaveErrorFrom(response, "Couldn't load the work order.");
      return response.json() as Promise<Record<string, unknown>>;
  },

  async serviceWorkOrderAction(
    id: string,
    action: "send" | "cancel" | "approve" | "new-quote" | "money-sent" | "bill-answer" | "logged",
    body: Record<string, unknown> = {},
  ) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/service-work-orders/${encodeURIComponent(id)}/${action}`, {
        method: "POST",
        headers: await getHeaders(),
        body: JSON.stringify(body),
      });
      if (!response.ok) throw await maintenanceSaveErrorFrom(response, "That didn't save. Try again.");
      return response.json() as Promise<Record<string, unknown>>;
  },

  async listDriverMoneyOwed() {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/driver-money-owed`, { headers: await getHeaders(null) });
      if (!response.ok) throw await maintenanceSaveErrorFrom(response, "Couldn't load the list.");
      return response.json() as Promise<Record<string, unknown>>;
  },

  async markDriverMoneyOwed(id: string, how: "settlement" | "bank" | "returned" | "write_off") {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/driver-money-owed/${encodeURIComponent(id)}/paid`, {
        method: "POST",
        headers: await getHeaders(),
        body: JSON.stringify({ how }),
      });
      if (!response.ok) throw await maintenanceSaveErrorFrom(response, "That didn't save. Try again.");
      return response.json() as Promise<Record<string, unknown>>;
  },

  /** Fleet scans a paper itself (source 'fleet'); pages are already uploaded with the paper's captureId. */
  async createServicePaper(body: Record<string, unknown>) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/service-papers`, {
        method: "POST",
        headers: await getHeaders(),
        body: JSON.stringify(body),
      });
      if (!response.ok) throw await maintenanceSaveErrorFrom(response, "The paper didn't send. Try again.");
      return response.json() as Promise<{ id: string; resent: boolean }>;
  },

  /** LC-14: add a job an inspection found to that saved inspection (J$ 0, not done yet). */
  async addFoundJobToInspection(workOrderId: string, body: { jobId: string; places: string[]; note: string | null; quote?: number | null; quoteDetail?: unknown }) {
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetOps}/maintenance-work-orders/${encodeURIComponent(workOrderId)}/found-jobs`,
        { method: "POST", headers: await getHeaders(), body: JSON.stringify(body) },
      );
      if (!response.ok) throw await maintenanceSaveErrorFrom(response, "Could not add this job to the inspection");
      return response.json() as Promise<{ workOrderId?: string; lineId?: string | null; created?: boolean; alreadyListed?: boolean }>;
  },

  /** Slice C: "Plan it — I'll buy it first" (fleet-ops). 404 log_service_parts_gaps_off when the switch is off. */
  async planMaintenanceJob(body: {
    vehicleId: string;
    jobId: string;
    places: string[];
    partId: string | null;
    note: string | null;
    idempotencyKey: string;
  }) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/maintenance-planned-jobs`, {
        method: "POST",
        headers: await getHeaders(),
        body: JSON.stringify(body),
      });
      if (!response.ok) throw await maintenanceSaveErrorFrom(response, "Could not plan this job");
      return response.json() as Promise<{ workOrderId?: string; lineId?: string; created?: boolean; alreadyListed?: boolean }>;
  },

  /** Slice C: "Part on file" messages for the maintenance bell. 404 when the switch is off. */
  async partsNotices() {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts/notices`, { headers: await getHeaders(null) });
      if (response.status === 404) return { items: [], unreadCount: 0, off: true as const };
      if (!response.ok) throw new Error("Could not load parts messages");
      const json = await response.json() as { items?: PartsNotice[]; unreadCount?: number };
      return { items: Array.isArray(json.items) ? json.items : [], unreadCount: Number(json.unreadCount ?? 0), off: false as const };
  },

  async markPartsNoticesRead(ids: string[]) {
      if (!ids.length) return { marked: 0 };
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts/notices/read`, {
        method: "POST",
        headers: await getHeaders(),
        body: JSON.stringify({ ids }),
      });
      if (!response.ok) throw new Error("Could not mark messages read");
      return response.json() as Promise<{ marked: number }>;
  },

  async partsMyVehicles() {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts/my-vehicles`, { headers: await getHeaders(null) });
      if (!response.ok) throw new Error("Could not load your vehicles");
      return response.json() as Promise<{ items: Array<Record<string, unknown>> }>;
  },

  async partsSavedSearches() {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts/saved-searches`, { headers: await getHeaders(null) });
      if (!response.ok) throw new Error("Could not load saved searches");
      return response.json();
  },

  async savePartsSearch(body: { name: string; url: string }) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts/saved-searches`, {
        method: "POST",
        headers: await getHeaders(),
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error("Could not save this search");
      return response.json();
  },

  async reportWrongFit(body: { id: string; table?: "parts_sourcing_requests" | "part_quote_request" }) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts/wrong-fit`, {
        method: "POST",
        headers: await getHeaders(),
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error("Could not report the wrong part");
      return response.json();
  },

  async notifyPartsAdmin(body: { kind?: string; title?: string; body: string }) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts/notify-admin`, {
        method: "POST",
        headers: await getHeaders(),
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error("Could not send that notice");
      return response.json();
  },

  async requestCatalogAddition(body: { make: string; model: string; year: number; vehicleId: string }) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts/catalog-request`, {
        method: "POST",
        headers: await getHeaders(),
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error((await response.json().catch(() => ({})) as { error?: string }).error || "Could not ask Roam to add this car");
      return response.json();
  },

  async uploadPartRequestPhoto(file: File) {
      const body = new FormData();
      body.append("file", file);
      const headers = await getHeaders(null);
      delete (headers as Record<string, string>)["Content-Type"];
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/parts/request-photo`, {
        method: "POST",
        headers,
        body,
      });
      if (!response.ok) throw new Error("Could not upload the photo");
      return response.json() as Promise<{ photo_url: string }>;
  },

  async downloadFitmentReport(query: Record<string, string>) {
      const params = new URLSearchParams(query).toString();
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.fleetCore}/parts/fitment-report?${params}`,
        { headers: await getHeaders(null) },
      );
      if (!response.ok) throw new Error("Could not download fitment report");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "fitment-report.csv";
      anchor.click();
      URL.revokeObjectURL(url);
  },

  async requestPartQuote(body: Record<string, unknown>) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/part-quotes`, {
        method: "POST",
        headers: await getHeaders(),
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error("Failed to request a quote");
      return response.json();
  },

  async createWarrantyClaim(body: Record<string, unknown>) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/part-warranty-claims`, {
        method: "POST",
        headers: await getHeaders(),
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error("Failed to open warranty claim");
      return response.json();
  },

  async listPartRepeatAlerts() {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/part-repeat-alerts`, { headers: await getHeaders() });
      if (!response.ok) throw new Error("Failed to load repeat part alerts");
      return response.json() as Promise<{ items: Array<Record<string, unknown>> }>;
  },

  async dismissPartRepeatAlert(id: string) {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/part-repeat-alerts/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: await getHeaders(),
        body: JSON.stringify({}),
      });
      if (!response.ok) throw new Error("Failed to dismiss the alert");
      return response.json();
  },

  async listWarrantyClaims() {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/part-warranty-claims`, { headers: await getHeaders() });
      if (!response.ok) throw new Error("Failed to load warranty claims");
      return response.json() as Promise<{ items: Array<Record<string, unknown>> }>;
  },

  async listPartCores() {
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/part-cores`, { headers: await getHeaders() });
      if (!response.ok) throw new Error("Failed to load core returns");
      return response.json() as Promise<{ pendingAmount: number; overdueCount: number; pendingCount: number }>;
  },

  async getTollTags() {
    const tags: any[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 50; page++) {
      const qs = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
      const response = await fetchWithRetry(`${API_ENDPOINTS.toll}/toll-tags${qs}`, {
        headers: await requireAuthHeaders(null),
      });
      if (!response.ok) throw await tollApiErrorFromResponse(response, 'Failed to fetch toll tags');
      const body = await response.json();
      if (Array.isArray(body)) return body;
      tags.push(...(Array.isArray(body?.tags) ? body.tags : []));
      cursor = typeof body?.nextCursor === 'string' && body.nextCursor ? body.nextCursor : null;
      if (!cursor) return tags;
    }
    return tags;
  },

  async getTollTag(id: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.toll}/toll-tags/${encodeURIComponent(id)}`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) throw await tollApiErrorFromResponse(response, 'Could not open this tag');
    return response.json();
  },

  async getTollLowBalance() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.toll}/toll-tags/low-balance`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) throw await tollApiErrorFromResponse(response, 'Could not load toll tags');
    return response.json();
  },

  async saveTollTag(tag: any) {
    const isUpdate = Boolean(tag?.id && tag?.expectedUpdatedAt);
    const url = isUpdate
      ? `${API_ENDPOINTS.toll}/toll-tags/${encodeURIComponent(tag.id)}`
      : `${API_ENDPOINTS.toll}/toll-tags`;
    const response = await fetchWithRetry(url, {
      method: isUpdate ? 'PATCH' : 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(tag),
    });
    if (!response.ok) {
      await throwIfCatalogGateBlocked(response, 'Cannot assign toll tag — vehicle is pending catalog approval');
      const err = await tollApiErrorFromResponse(response, 'Failed to save toll tag');
      if (response.status === 409) err.name = 'TollTagConflictError';
      throw err;
    }
    return response.json();
  },

  async deleteTollTag(id: string, opts?: { reason?: string; expectedUpdatedAt?: string }) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.toll}/toll-tags/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({
        reason: opts?.reason || '',
        expectedUpdatedAt: opts?.expectedUpdatedAt,
      }),
    });
    if (!response.ok) throw await tollApiErrorFromResponse(response, 'Failed to retire toll tag');
    return response.json();
  },

  async markTollTopupRequested(id: string, expectedUpdatedAt?: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.toll}/toll-tags/${encodeURIComponent(id)}/topup-requested`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({ expectedUpdatedAt }),
    });
    if (!response.ok) throw await tollApiErrorFromResponse(response, 'Could not mark this tag as requested');
    return response.json();
  },

  async assignTollTag(tagId: string, vehicleId: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.toll}/toll-tags/assign`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({ tagId, vehicleId }),
    });
    if (!response.ok) {
      await throwIfCatalogGateBlocked(response, 'Cannot assign toll tag — vehicle is pending catalog approval');
      throw await tollApiErrorFromResponse(response, 'Failed to assign toll tag');
    }
    return response.json();
  },

  async unassignTollTag(tagId: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.toll}/toll-tags/unassign`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({ tagId }),
    });
    if (!response.ok) throw await tollApiErrorFromResponse(response, 'Failed to unassign toll tag');
    return response.json();
  },

  async importTollFileV2(opts: {
    kind: 'tag_statement' | 'topups' | 'uber' | 'indrive';
    commandId: string;
    file: File;
    paymentsTransaction?: File;
    tripActivity?: File;
  }) {
    const formData = new FormData();
    formData.append('kind', opts.kind);
    formData.append('command_id', opts.commandId);
    formData.append('file', opts.file);
    if (opts.paymentsTransaction) {
      formData.append('payments_transaction', opts.paymentsTransaction);
    }
    if (opts.tripActivity) {
      formData.append('trip_activity', opts.tripActivity);
    }
    const response = await fetchWithRetry(`${API_ENDPOINTS.toll}/toll/v2/import`, {
      method: 'POST',
      headers: await requireAuthHeaders(null),
      body: formData,
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      const error = new Error(err.code || err.error || 'Toll import failed') as Error & {
        status?: number;
        code?: string;
      };
      error.status = response.status;
      error.code = err.code;
      throw error;
    }
    return response.json();
  },

  /** Driver offline P1.1: phone cash tolls held for Fleet (closed week, car not his, tolls off). */
  /** P1.2: hand-overs and kit checks from drivers' phones that wait for a Fleet decision. */
  async listHeldDriverWork(): Promise<HeldDriverWork[]> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/driver-work-review`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) throw new Error('Could not load driver work needing review');
    const data = (await response.json().catch(() => ({}))) as { items?: HeldDriverWork[] };
    return data.items ?? [];
  },

  async decideHeldDriverWork(id: string, action: string, reason: string | null, key: string): Promise<void> {
    const response = await fetch(`${API_ENDPOINTS.fleetCore}/driver-work-review/${encodeURIComponent(id)}/actions`, {
      method: 'POST',
      headers: { ...(await requireAuthHeaders()), 'Idempotency-Key': key },
      body: JSON.stringify({ action, reason }),
    });
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as { code?: string };
      throw Object.assign(new Error(heldTollErrorText(String(data.code || '')).replace('this toll', 'this item').replace('the toll', 'it')), {
        code: data.code,
        status: response.status,
      });
    }
  },

  async listHeldDriverTolls(): Promise<HeldDriverToll[]> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.toll}/toll/v2/driver-cash-review`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) throw new Error('Could not load driver cash tolls');
    const data = (await response.json().catch(() => ({}))) as { items?: HeldDriverToll[] };
    return data.items ?? [];
  },

  /** One Fleet decision on a held toll; the key makes a double tap or lost reply count once. */
  /** amountMinor: J$ minor units Fleet read off the receipt (needed when the toll came without an amount). */
  async decideHeldDriverToll(id: string, action: string, reason: string | null, key: string, amountMinor?: number): Promise<void> {
    const response = await fetch(
      `${API_ENDPOINTS.toll}/toll/v2/driver-cash-review/${encodeURIComponent(id)}/actions`,
      {
        method: 'POST',
        headers: { ...(await requireAuthHeaders()), 'Idempotency-Key': key },
        body: JSON.stringify({ action, reason, ...(amountMinor ? { amount_minor: amountMinor } : {}) }),
      },
    );
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as { code?: string };
      throw Object.assign(new Error(heldTollErrorText(String(data.code || ''))), { code: data.code, status: response.status });
    }
  },

  async tollV2Command(intent: string, body: Record<string, unknown>) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.toll}/toll/v2/commands/${encodeURIComponent(intent)}`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(body),
      },
    );
    const data = (await response.json().catch(() => ({}))) as {
      code?: string;
      error?: string;
      current_state?: Record<string, unknown>;
    };
    if (!response.ok) {
      const code = String(data.code || 'REQUEST_FAILED');
      const msg =
        (typeof data.error === 'string' && data.error.trim()) ||
        (code === 'VERSION_CHANGED'
          ? 'Someone else changed this toll.'
          : 'That toll command could not be completed.');
      throw new TollV2CommandError(msg, response.status, code, data.current_state ?? {});
    }
    return data;
  },

  // -----------------------------------------------------------------------
  // Toll Plaza CRUD (Phase 3 — Toll Database)
  // -----------------------------------------------------------------------

  async getTollPlazas(): Promise<TollPlaza[]> {
    return catalogPages<TollPlaza>('fleet', '/v1/tolls', 'plazas');
  },

  async getTollPlaza(id: string): Promise<TollPlaza> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.toll}/toll-plazas/${id}`, {
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw await tollApiErrorFromResponse(response, 'Failed to fetch toll plaza');
    return response.json();
  },

  async saveTollPlaza(plaza: Partial<TollPlaza>): Promise<{ success: boolean; data: TollPlaza }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.toll}/toll-plazas`, {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(plaza)
    });
    if (!response.ok) throw await tollApiErrorFromResponse(response, 'Failed to save toll plaza');
    return response.json();
  },

  async deleteTollPlaza(id: string): Promise<void> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.toll}/toll-plazas/${id}`, {
        method: 'DELETE',
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw await tollApiErrorFromResponse(response, 'Failed to delete toll plaza');
  },

  async updateUserPassword(userId: string, password: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/update-password`, {
        method: 'POST',
        headers: await getHeaders(),
        body: JSON.stringify({ userId, password })
    });
    if (!response.ok) throw new Error("Failed to update password");
    return response.json();
  },

  async updateUser(userId: string, fields: { name?: string; role?: string }) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/update-user`, {
      method: 'POST',
      headers: await getHeaders(),
      body: JSON.stringify({ userId, ...fields })
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || "Failed to update user");
    }
    return response.json();
  },

  // ─── Phase 9: Team Management API ──────────────────────────────────────────

  async teamInvite(data: { email: string; name: string; role: string }) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/team/invite`, {
      method: 'POST',
      headers: await getHeaders(),
      body: JSON.stringify(data)
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || "Failed to invite team member");
    }
    return response.json();
  },

  async getTeamMembers() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/team/members`, {
      headers: await getHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to fetch team members");
    return response.json();
  },

  async updateTeamMemberRole(userId: string, role: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/team/members/${userId}/role`, {
      method: 'PUT',
      headers: await getHeaders(),
      body: JSON.stringify({ role })
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || "Failed to update role");
    }
    return response.json();
  },

  async getTeamDirectory() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/team/staff`, {
      headers: await getHeaders(null),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to load team');
    }
    return response.json() as Promise<{
      seats: Array<Record<string, unknown>>;
      invites: Array<Record<string, unknown>>;
    }>;
  },

  async getWorkforceMembers() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/workforce/members`, {
      headers: await getHeaders(null),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to load workforce');
    }
    return response.json() as Promise<{ members: Array<Record<string, unknown>> }>;
  },

  async getTeamAudit() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/team/audit`, {
      headers: await getHeaders(null),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to load activity');
    }
    return response.json() as Promise<{ events: Array<Record<string, unknown>> }>;
  },

  async sendStaffResetEmail(userId: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/team/staff/${userId}/password-reset-email`, {
      method: 'POST',
      headers: await getHeaders(),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to send reset email');
    }
    return response.json();
  },

  /** WRA-31: mobile number for Week Reconciliation SMS alerts. Empty clears it. */
  async setStaffAlertPhone(userId: string, phone: string): Promise<{ alertPhone: string | null }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/team/staff/${userId}/alert-phone`, {
      method: 'PUT',
      headers: await getHeaders(),
      body: JSON.stringify({ phone }),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || err.message || 'Failed to save the mobile number');
    }
    return response.json();
  },

  async setStaffStatus(userId: string, status: 'active' | 'suspended') {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/team/staff/${userId}`, {
      method: 'PATCH',
      headers: await getHeaders(),
      body: JSON.stringify({ status }),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to update seat');
    }
    return response.json();
  },

  async revokeStaffInvite(inviteId: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/team/staff/invites/${inviteId}`, {
      method: 'DELETE',
      headers: await getHeaders(null),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to revoke invite');
    }
    return response.json();
  },

  async resendStaffInvite(inviteId: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/team/staff/invites/${inviteId}/resend`, {
      method: 'POST',
      headers: await getHeaders(),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to resend invite');
    }
    return response.json();
  },

  async myStaffInvites() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/team/staff/invites/mine`, {
      headers: await getHeaders(null),
    });
    if (!response.ok) return { invites: [] as Array<{ id: string; role: string; organizationName: string }> };
    return response.json() as Promise<{ invites: Array<{ id: string; role: string; organizationName: string }> }>;
  },

  async acceptStaffInvite(inviteId: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/team/staff/invites/accept`, {
      method: 'POST',
      headers: await getHeaders(),
      body: JSON.stringify({ inviteId }),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to accept invite');
    }
    return response.json();
  },

  async offboardingCheck(userId: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/workforce/members/${userId}/offboarding-check`, {
      headers: await getHeaders(null),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to check offboarding');
    }
    return response.json() as Promise<{
      displayName: string;
      clear: boolean;
      blockers: Array<{ code: string; label: string; amount?: number }>;
    }>;
  },

  async endWorkforceMember(userId: string, body: { confirmName?: string; serviceLine?: string }) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/workforce/members/${userId}/end`, {
      method: 'POST',
      headers: await getHeaders(),
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(data.error || 'Failed to remove from fleet') as Error & { blockers?: unknown; displayName?: string };
      err.blockers = data.blockers;
      err.displayName = data.displayName;
      throw err;
    }
    return data;
  },

  async pauseWorkforceMember(userId: string, serviceLine: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/workforce/members/${userId}/pause`, {
      method: 'POST',
      headers: await getHeaders(),
      body: JSON.stringify({ serviceLine }),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to pause');
    }
    return response.json();
  },

  async resumeWorkforceMember(userId: string, serviceLine: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/workforce/members/${userId}/resume`, {
      method: 'POST',
      headers: await getHeaders(),
      body: JSON.stringify({ serviceLine }),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to resume');
    }
    return response.json();
  },

  async startOwnershipTransfer(toUserId: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/team/ownership-transfer`, {
      method: 'POST',
      headers: await getHeaders(),
      body: JSON.stringify({ toUserId }),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to start transfer');
    }
    return response.json();
  },

  async acceptOwnershipTransfer(transferId: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/team/ownership-transfer/${transferId}/accept`, {
      method: 'POST',
      headers: await getHeaders(),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to accept transfer');
    }
    return response.json();
  },

  async cancelOwnershipTransfer(transferId: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/team/ownership-transfer/${transferId}/cancel`, {
      method: 'POST',
      headers: await getHeaders(),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to cancel transfer');
    }
    return response.json();
  },

  async setOwnerMfaRequired(requireOwnerMfa: boolean) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/team/security`, {
      method: 'PATCH',
      headers: await getHeaders(),
      body: JSON.stringify({ requireOwnerMfa }),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to update security');
    }
    return response.json();
  },

  async removeTeamMember(userId: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/team/members/${userId}`, {
      method: 'DELETE',
      headers: await getHeaders(null)
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || "Failed to remove team member");
    }
    return response.json();
  },

  // Phase 10: Claim an unlinked driver by email
  async claimDriver(driverEmail: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/team/claim-driver`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({ driverEmail })
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || "Failed to claim driver");
    }
    return response.json();
  },

  async parseTollCsvWithAI(csvContent: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.ai}/parse-toll-csv`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({ csvContent })
    });
    if (!response.ok) throw new Error("Failed to parse toll CSV");
    return response.json();
  },

  async parseTollImageWithAI(file: File) {
    const formData = new FormData();
    formData.append('file', file);

    const response = await fetchWithRetry(`${API_ENDPOINTS.ai}/parse-toll-image`, {
        method: 'POST',
        headers: await requireAuthHeaders(null),
        body: formData
    });
    
    if (!response.ok) {
        throw new Error("Failed to parse toll image");
    }
    return response.json();
  },

  async scanOdometerWithAI(file: File, externalSignal?: AbortSignal) {
    // Always downscale — raw phone photos hang Edge/OCR and spin forever on hot devices
    const processedFile = await compressImage(file, OCR_COMPRESS_OPTS);
    const formData = new FormData();
    formData.append('file', processedFile);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 45000);
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        clearTimeout(timeoutId);
        throw new DOMException('Aborted', 'AbortError');
      }
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }

    try {
      const response = await fetchWithRetry(`${API_ENDPOINTS.ai}/scan-odometer`, {
          method: 'POST',
          headers: await requireAuthHeaders(null),
          body: formData,
          signal: controller.signal,
      });

      if (!response.ok) {
          throw new Error("Failed to scan odometer");
      }
      return response.json();
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        if (externalSignal?.aborted) throw err;
        throw new Error('That took too long. Try a closer photo, or enter the reading manually.');
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  },

  async verifyOdometerWithAI(
    currentOdo: number,
    previousOdo: number,
    tripsDistance: number = 0,
    previousDate?: string,
    currentDate?: string,
  ) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.ai}/ai/verify-odometer`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({ currentOdo, previousOdo, tripsDistance, previousDate, currentDate }),
    });
    if (!response.ok) {
      throw new Error('Failed to verify odometer');
    }
    return response.json() as Promise<{
      isValid: boolean;
      confidence: number;
      correction?: number | null;
      message?: string;
    }>;
  },

  async getClaims(driverId?: string) {
    const url = driverId 
        ? `${API_ENDPOINTS.claims}/claims?driverId=${driverId}` 
        : `${API_ENDPOINTS.claims}/claims`;
    const response = await fetchWithRetry(url, {
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to fetch claims");
    return response.json();
  },

  async saveClaim(claim: any) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.claims}/claims`, {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(claim)
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || err.message || 'Failed to save claim');
    }
    return response.json();
  },

  async deleteClaim(id: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.claims}/claims/${id}`, {
        method: 'DELETE',
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to delete claim");
    return response.json();
  },

  /** P1.2: phone hand-overs waiting for the fleet to type the odometer from the photo. */
  async getCheckInsNeedingOdometer(): Promise<WeeklyCheckInRow[]> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/check-ins?odometerPending=1&limit=100`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) throw new Error('Could not load hand-overs');
    const rows = (await response.json().catch(() => [])) as WeeklyCheckInRow[];
    return Array.isArray(rows) ? rows.filter((r) => r && r.odometerPending === true && r.reviewStatus === 'pending_review') : [];
  },

  async getCheckIns(weekStart?: string) {
    let url = `${API_ENDPOINTS.fleetCore}/check-ins`;
    if (weekStart) {
        url += `?weekStart=${weekStart}`;
    }
    const response = await fetchWithRetry(url, {
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to fetch check-ins");
    return response.json();
  },

  async saveCheckIn(payload: {
    id: string;
    driverId: string;
    vehicleId: string;
    timestamp: string;
    odometer: number;
    weekStart: string;
    method?: string;
    reviewStatus?: string;
    verified?: boolean;
    isVerified?: boolean;
    manualReadingReason?: string;
    source?: string;
    managerNotes?: string;
  }) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/check-ins`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to save check-in');
    }
    return response.json();
  },

  async reconcileTollTransaction(transaction: FinancialTransaction, trip: Trip) {
    // 1. Update Transaction: Link to trip and mark reconciled
    // Auto-assign driver from the matched trip to ensure data consistency
    const updatedTx = { 
        ...transaction, 
        tripId: trip.id, 
        isReconciled: true,
        driverId: trip.driverId,
        driverName: trip.driverName
    };
    await this.saveTransaction(updatedTx);

    // 2. Return updated objects
    // Note: We DO NOT update the trip's tollCharges. 
    // The Trip record from the platform (Uber/Lyft) is the Source of Truth for revenue.
    // Linking a toll expense is for verification/audit, not for modifying the Trip invoice.
    return { transaction: updatedTx, trip };
  },

  async approveExpense(
    id: string,
    notes?: string,
    odometerReading?: number,
    stationOpts?: { matchedStationId?: string; stationLocation?: string }
  ) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.financial}/expenses/approve`, {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({
            id,
            notes,
            odometerReading,
            ...(stationOpts?.matchedStationId ? { matchedStationId: stationOpts.matchedStationId } : {}),
            ...(stationOpts?.stationLocation ? { stationLocation: stationOpts.stationLocation } : {}),
        })
    });
    if (!response.ok) {
      // Review Queue guards (RQ-01/02/03/11) explain why — show that, not a generic line.
      const err = await response.json().catch(() => ({} as { error?: string; code?: string }));
      throw Object.assign(new Error(err?.error || "Failed to approve expense"), { code: err?.code, status: response.status });
    }
    const result = await response.json();
    return result.data || result;
  },

  async rejectExpense(id: string, reason?: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.financial}/expenses/reject`, {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ id, reason })
    });
    if (!response.ok) {
      // Review Queue guards (RQ-01/02/03/11) explain why — show that, not a generic line.
      const err = await response.json().catch(() => ({} as { error?: string; code?: string }));
      throw Object.assign(new Error(err?.error || "Failed to reject expense"), { code: err?.code, status: response.status });
    }
    const result = await response.json();
    return result.data || result;
  },

  async unreconcileTollTransaction(transaction: FinancialTransaction, trip: Trip) {
    // 1. Update Transaction: Remove link
    // We explicitly set tripId to null to break the relationship
    const txToSave = { ...transaction, tripId: null, isReconciled: false };
    
    // Note: We cast to any because Typescript might complain about null if defined as string, 
    // but JSON allows null and Supabase treats it as clearing the field.
    await this.saveTransaction(txToSave as any);

    // 2. Return updated objects
    // Note: We DO NOT modify the trip's financials.
    return { transaction: txToSave, trip };
  },

  // ── Unified driver financial periods (Expenses / Settlement / Payout SSOT) ──
  async getDriverFinancialPeriods(driverId: string, serviceLine?: 'rideshare' | 'rush_delivery') {
    const qs = new URLSearchParams({ driverId });
    if (serviceLine) qs.set('serviceLine', serviceLine);
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetPay}/driver-financial-periods?${qs.toString()}`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) throw new Error("Failed to fetch driver financial periods");
    return response.json();
  },

  /** Org-wide company_owes Settlement Weeks for Driver Settlements (Pay). */
  async getCompanyOwesPeriods(opts?: {
    periodAnchor?: string;
    periodStart?: string;
    periodEnd?: string;
    minAmount?: number;
    limit?: number;
    serviceLine?: 'rideshare' | 'rush_delivery';
  }) {
    const qs = new URLSearchParams();
    if (opts?.periodAnchor) qs.set("periodAnchor", opts.periodAnchor);
    if (opts?.periodStart) qs.set("periodStart", opts.periodStart);
    if (opts?.periodEnd) qs.set("periodEnd", opts.periodEnd);
    if (opts?.minAmount != null) qs.set("minAmount", String(opts.minAmount));
    if (opts?.limit != null) qs.set("limit", String(opts.limit));
    if (opts?.serviceLine) qs.set("serviceLine", opts.serviceLine);
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetPay}/driver-financial-periods/company-owes?${qs.toString()}`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) throw new Error("Failed to fetch company-owes periods");
    return response.json();
  },

  /** Org-wide driver_owes weeks for Driver Settlements (Collect). */
  async getDriverOwesPeriods(opts?: {
    periodAnchor?: string;
    periodStart?: string;
    periodEnd?: string;
    minAmount?: number;
    limit?: number;
    serviceLine?: 'rideshare' | 'rush_delivery';
  }) {
    const qs = new URLSearchParams();
    if (opts?.periodAnchor) qs.set("periodAnchor", opts.periodAnchor);
    if (opts?.periodStart) qs.set("periodStart", opts.periodStart);
    if (opts?.periodEnd) qs.set("periodEnd", opts.periodEnd);
    if (opts?.minAmount != null) qs.set("minAmount", String(opts.minAmount));
    if (opts?.limit != null) qs.set("limit", String(opts.limit));
    if (opts?.serviceLine) qs.set("serviceLine", opts.serviceLine);
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetPay}/driver-financial-periods/driver-owes?${qs.toString()}`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) throw new Error("Failed to fetch driver-owes periods");
    return response.json();
  },

  /** Pre-finalize cash-held weeks for Driver Settlements (Collect). */
  async getCashHeldPeriods(opts?: {
    periodAnchor?: string;
    periodStart?: string;
    periodEnd?: string;
    minAmount?: number;
    limit?: number;
    serviceLine?: 'rideshare' | 'rush_delivery';
  }) {
    const qs = new URLSearchParams();
    if (opts?.periodAnchor) qs.set("periodAnchor", opts.periodAnchor);
    if (opts?.periodStart) qs.set("periodStart", opts.periodStart);
    if (opts?.periodEnd) qs.set("periodEnd", opts.periodEnd);
    if (opts?.minAmount != null) qs.set("minAmount", String(opts.minAmount));
    if (opts?.limit != null) qs.set("limit", String(opts.limit));
    if (opts?.serviceLine) qs.set("serviceLine", opts.serviceLine);
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetPay}/driver-financial-periods/cash-held?${qs.toString()}`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) throw new Error("Failed to fetch cash-held periods");
    return response.json();
  },

  /** Recently settled weeks with settlement_paid > 0. */
  async getSettlementPaidPeriods(opts?: {
    periodStart?: string;
    periodEnd?: string;
    limit?: number;
  }) {
    const qs = new URLSearchParams();
    if (opts?.periodStart) qs.set("periodStart", opts.periodStart);
    if (opts?.periodEnd) qs.set("periodEnd", opts.periodEnd);
    if (opts?.limit != null) qs.set("limit", String(opts.limit));
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetPay}/driver-financial-periods/settlement-paid?${qs.toString()}`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) throw new Error("Failed to fetch settlement-paid periods");
    return response.json();
  },

  /** Closed Settlement Weeks (settlement_status=settled) for Driver Settlements → Reconciled. */
  async getReconciledPeriods(opts?: {
    periodStart?: string;
    periodEnd?: string;
    minAmount?: number;
    limit?: number;
    serviceLine?: 'rideshare' | 'rush_delivery';
  }) {
    const qs = new URLSearchParams();
    if (opts?.periodStart) qs.set("periodStart", opts.periodStart);
    if (opts?.periodEnd) qs.set("periodEnd", opts.periodEnd);
    if (opts?.minAmount != null) qs.set("minAmount", String(opts.minAmount));
    if (opts?.limit != null) qs.set("limit", String(opts.limit));
    if (opts?.serviceLine) qs.set("serviceLine", opts.serviceLine);
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetPay}/driver-financial-periods/reconciled?${qs.toString()}`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) throw new Error("Failed to fetch reconciled periods");
    return response.json();
  },

  async getDriverFinancialPeriodDetail(driverId: string, periodAnchor: string) {
    const qs = new URLSearchParams({ driverId });
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetPay}/driver-financial-periods/${periodAnchor}?${qs.toString()}`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) throw new Error("Failed to fetch driver financial period detail");
    return response.json();
  },

  async rebuildDriverFinancialPeriods(driverId: string, periodAnchor?: string) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetPay}/driver-financial-periods/rebuild`,
      {
        method: "POST",
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ driverId, periodAnchor }),
      },
    );
    if (!response.ok) {
      let detail = "Failed to rebuild driver financial periods";
      try {
        const body = await response.json();
        if (body?.error) detail = String(body.error);
      } catch {
        /* keep default */
      }
      throw new Error(detail);
    }
    return response.json();
  },

  /** Heal Fleet owes after Undo left settlement mirror orphans behind. */
  async repairOrphanSettlementMirrors(opts?: {
    periodStart?: string;
    periodEnd?: string;
    limit?: number;
  }) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetPay}/driver-financial-periods/repair-orphan-mirrors`,
      {
        method: "POST",
        headers: await requireAuthHeaders(),
        body: JSON.stringify({
          periodStart: opts?.periodStart,
          periodEnd: opts?.periodEnd,
          limit: opts?.limit,
        }),
      },
    );
    if (!response.ok) {
      let detail = "Failed to repair settlement mirrors";
      try {
        const body = await response.json();
        if (body?.error) detail = String(body.error);
      } catch {
        /* keep default */
      }
      throw new Error(detail);
    }
    return response.json() as Promise<{
      success: boolean;
      drivers: number;
      purged: number;
      weeksSynced: number;
    }>;
  },

  /** Unlock Pay before tolls are clear — reason required (audited). */
  async forceReleaseDriverFinancialPeriod(
    driverId: string,
    periodAnchor: string,
    reason: string,
  ) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetPay}/driver-financial-periods/force-release`,
      {
        method: "POST",
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ driverId, periodAnchor, reason }),
      },
    );
    if (!response.ok) {
      let detail = "Failed to force-release period";
      try {
        const body = await response.json();
        if (body?.error) detail = String(body.error);
      } catch {
        /* keep default */
      }
      throw new Error(detail);
    }
    return response.json();
  },

  async backfillDriverFinancialPeriods(opts?: { driverId?: string; dryRun?: boolean }) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetPay}/driver-financial-periods/backfill`,
      {
        method: "POST",
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ dryRun: opts?.dryRun !== false, driverId: opts?.driverId }),
      },
    );
    if (!response.ok) throw new Error("Failed to backfill driver financial periods");
    return response.json();
  },

  async getDriverFinancialPeriodsHealth() {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetPay}/driver-financial-periods/health`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) throw new Error("Failed to fetch financial period health");
    return response.json();
  },

  async verifyDriverFinancialPeriodsParity(driverId?: string) {
    const qs = new URLSearchParams();
    if (driverId) qs.set("driverId", driverId);
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetPay}/driver-financial-periods/verify-parity?${qs.toString()}`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) throw new Error("Failed to verify financial period parity");
    return response.json();
  },

  async processDriverFinancialOutbox(limit = 50) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetPay}/driver-financial-periods/process-outbox`,
      {
        method: "POST",
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ limit }),
      },
    );
    if (!response.ok) throw new Error("Failed to process financial outbox");
    return response.json();
  },

  // ── Payment ledger lines (Uber payments_transaction.csv grain) ───────

  async importPaymentLedgerLines(
    lines: import('@roam/types/paymentLedgerLine').PaymentLedgerLine[],
  ): Promise<{ imported: number; skipped: number; total: number; message: string }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetPay}/payment-ledger-lines/import`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({ lines }),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || 'Failed to import payment ledger lines');
    }
    return response.json();
  },

  async importDriverQualitySnapshots(
    batchId: string,
    snapshots: Array<Record<string, unknown>>,
  ): Promise<{ imported: number; batchId: string }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetPay}/payment-ledger-lines/driver-quality-snapshots/import`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ batchId, snapshots }),
      },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || 'Failed to import driver quality snapshots');
    }
    return response.json();
  },

  async getPaymentLedgerLines(params?: {
    tripId?: string;
    batchId?: string;
    driverId?: string;
    from?: string;
    to?: string;
    platform?: string;
  }): Promise<{ data: import('@roam/types/paymentLedgerLine').PaymentLedgerLine[]; total: number }> {
    const qs = new URLSearchParams();
    if (params?.tripId) qs.set('tripId', params.tripId);
    if (params?.batchId) qs.set('batchId', params.batchId);
    if (params?.driverId) qs.set('driverId', params.driverId);
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.platform) qs.set('platform', params.platform);
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetPay}/payment-ledger-lines?${qs.toString()}`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || 'Failed to fetch payment ledger lines');
    }
    return response.json();
  },

  async getPerformanceReport(startDate: string, endDate: string, options?: { dailyRideTarget?: number, dailyEarningsTarget?: number, summaryOnly?: boolean, limit?: number, offset?: number }): Promise<{ data: any[], total: number, limit: number, offset: number }> {
    const params = new URLSearchParams({ startDate, endDate });
    if (options?.dailyRideTarget) params.append('dailyRideTarget', options.dailyRideTarget.toString());
    if (options?.dailyEarningsTarget) params.append('dailyEarningsTarget', options.dailyEarningsTarget.toString());
    if (options?.summaryOnly !== undefined) params.append('summaryOnly', options.summaryOnly.toString());
    if (options?.limit !== undefined) params.append('limit', options.limit.toString());
    if (options?.offset !== undefined) params.append('offset', options.offset.toString());

    const response = await fetchWithRetry(`${API_ENDPOINTS.ai}/performance-report?${params.toString()}`, {
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to fetch performance report");
    return response.json();
  },

  async resetDataByDate(payload: { 
    type?: 'upload' | 'record', 
    startDate?: string, 
    endDate?: string, 
    targets?: ('trips' | 'transactions')[],
    driverId?: string,
    preview?: boolean,
    keys?: string[]
  }) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/reset-by-date`, {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(payload)
    });
    
    if (!response.ok) {
        throw new Error("Failed to reset data by date");
    }
    
    return response.json();
  },

  async getFuelEntriesByVehicle(vehicleId: string): Promise<any[]> {
    const { trailingDaysWindow, FUEL_ALERTS_TRAILING_DAYS } = await import('../utils/fuelWeekPeriod');
    const win = trailingDaysWindow(FUEL_ALERTS_TRAILING_DAYS);
    const qs = `vehicleId=${vehicleId}&limit=500&startDate=${win.startDate}&endDate=${win.endDate}`;
    // Check both potential key formats in the database for backward compatibility
    const [resUnderscore, resHyphen] = await Promise.all([
      fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-entries?${qs}`, {
        headers: await requireAuthHeaders(null)
      }),
      fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-entries?${qs}&prefix=fuel-entry`, {
        headers: await requireAuthHeaders(null)
      })
    ]);

    const dataUnderscore = resUnderscore.ok
      ? unwrapFuelEntriesPayload<{ id?: string }>(
          await resUnderscore.json(),
          resUnderscore.headers.get('X-Total-Count'),
        )
      : [];
    const dataHyphen = resHyphen.ok
      ? unwrapFuelEntriesPayload<{ id?: string }>(
          await resHyphen.json(),
          resHyphen.headers.get('X-Total-Count'),
        )
      : [];

    const combined = [...dataUnderscore, ...dataHyphen];
    // Deduplicate by ID
    return Array.from(new Map(combined.map((item) => [item.id, item])).values());
  },

  async getCheckInsByVehicle(vehicleId: string): Promise<any[]> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/check-ins?vehicleId=${encodeURIComponent(vehicleId)}&limit=5000`,
      {
        headers: await requireAuthHeaders(null)
      }
    );
    if (!response.ok) throw new Error("Failed to fetch check-ins");
    const checkIns = await response.json();
    return Array.isArray(checkIns)
      ? checkIns.filter((c: any) => !c.vehicleId || c.vehicleId === vehicleId)
      : [];
  },

  async backfillWalletCredits(): Promise<{ success: boolean; created: number; skipped: number; total: number }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel/backfill-wallet-credits`, {
        method: 'POST',
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({ error: 'Unknown error' }));
      throw new Error(err.error || "Wallet credit backfill failed");
    }
    return response.json();
  },

  async lockTransaction(id: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/transactions/${id}/lock`, {
        method: 'PATCH',
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to lock transaction");
    return response.json();
  },

  async deleteCheckIn(id: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/check-ins/${id}`, {
        method: 'DELETE',
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to delete check-in");
    return response.json();
  },

  async deleteMaintenanceLog(id: string, vehicleId: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetOps}/maintenance-logs/${vehicleId}/${id}`, {
        method: 'DELETE',
        headers: await getHeaders(null),
    });
    if (!response.ok) throw new Error("Failed to delete maintenance log");
    return response.json();
  },

  async deleteFuelEntry(id: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-entries/${id}`, {
        method: 'DELETE',
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to delete fuel entry");
    return response.json();
  },

  async getAllFuelEntries(organizationId?: string) {
    const url = organizationId
      ? `${API_ENDPOINTS.fuel}/fuel-entries?organizationId=${organizationId}`
      : `${API_ENDPOINTS.fuel}/fuel-entries`;
    const response = await fetchWithRetry(url, {
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to fetch fuel entries");
    return unwrapFuelEntriesPayload(await response.json(), response.headers.get('X-Total-Count'));
  },

  async getForensicErrorLogs() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/system/audit-trail`, {
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to fetch forensic logs");
    return response.json();
  },

  async signAuditReport(reportData: any) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/audit/sign-report`, {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ reportData, reportType: 'forensic-audit' })
    });
    if (!response.ok) throw new Error("Failed to sign audit report");
    return response.json();
  },

  async getAuditConfig() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/audit-config`, {
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to fetch audit config");
    return response.json();
  },

  async saveAuditConfig(config: Record<string, any>) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/audit-config`, {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(config)
    });
    if (!response.ok) throw new Error("Failed to save audit config");
    return response.json();
  },

  // Phase 8 (Deadhead): Fleet-wide and per-vehicle deadhead attribution
  async getFleetDeadhead(periodStart?: string, periodEnd?: string, vehicleIds?: string[]) {
    const params = new URLSearchParams();
    if (periodStart) params.set('periodStart', periodStart);
    if (periodEnd) params.set('periodEnd', periodEnd);
    if (vehicleIds?.length) params.set('vehicleIds', vehicleIds.join(','));
    const qs = params.toString() ? `?${params.toString()}` : '';
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-audit/deadhead/fleet${qs}`, {
        headers: await requireAuthHeaders(null)
    });
    if (response.status === 503) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.error || 'We couldn\'t load trip distances for this week. Your numbers haven\'t changed.');
    }
    if (!response.ok) throw new Error("Failed to fetch fleet deadhead attribution");
    return response.json();
  },

  async getVehicleDeadhead(vehicleId: string, periodStart?: string, periodEnd?: string) {
    const params = new URLSearchParams();
    if (periodStart) params.set('periodStart', periodStart);
    if (periodEnd) params.set('periodEnd', periodEnd);
    const qs = params.toString() ? `?${params.toString()}` : '';
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-audit/deadhead/${vehicleId}${qs}`, {
        headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to fetch vehicle deadhead attribution");
    return response.json();
  },

  async recalculateAllIntegrity(opts?: { vehicleId?: string }) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/admin/fuel-audit/recalculate-all`, {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(opts?.vehicleId ? { vehicleId: opts.vehicleId } : {}),
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || "Recalculate failed");
    }
    return response.json();
  },

  // --- Finalized Reports ---

  async listFuelReconciliationPeriods(opts: {
    from?: string;
    to?: string;
  }): Promise<any[]> {
    const qs = new URLSearchParams();
    if (opts.from) qs.set('from', opts.from);
    if (opts.to) qs.set('to', opts.to);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel/periods${suffix}`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Failed to list fuel periods');
    }
    const data = await response.json();
    return Array.isArray(data?.periods) ? data.periods : [];
  },

  async getFuelReconciliationPeriod(periodId: string): Promise<any | null> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/periods/${encodeURIComponent(periodId)}`,
      { headers: await requireAuthHeaders(null) },
    );
    if (response.status === 404) return null;
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Failed to get fuel period');
    }
    return response.json();
  },

  async getFuelPeriodClosable(periodId: string): Promise<{
    blockers: Array<{ code: string; message: string }>;
    implausibleFills?: Array<{
      date: string;
      amount: number;
      liters: number;
      odometer: number | null;
      reasons: string[];
      ids: string[];
    }>;
    inputsVersion?: number;
    status?: string;
  }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/periods/${encodeURIComponent(periodId)}/closable`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Could not check whether this week can lock');
    }
    return response.json();
  },

  /** Fuel checks part (audit Part J screens 4, 5): waiting card fills + possible missed fills. */
  async getFuelWeekChecks(periodId: string): Promise<import('../utils/fuelChecksModel').FuelWeekChecksResponse> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/periods/${encodeURIComponent(periodId)}/checks`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Could not load the fuel checks');
    }
    return response.json();
  },

  /** Fleet Policy → "How Roam sorts the km" (Part J screen 15, F-30). */
  async getFuelBrainPolicy(): Promise<{ policy: import('../utils/fuelPolicyRulesModel').BrainPolicy | null }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel/brain-policy`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Could not load how Roam sorts the km');
    }
    return response.json();
  },

  /** Driver Settlements: a driver's fuel lines for one week (Part J screens 13, 14). */
  async getDriverWeekFuelLines(
    driverId: string,
    weekStart: string,
  ): Promise<import('../utils/driverFuelLinesModel').DriverWeekFuelResponse> {
    const qs = new URLSearchParams({ driverId, weekStart });
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel/driver-week-lines?${qs.toString()}`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || "Could not load this week's fuel lines");
    }
    return response.json();
  },

  /** Undo a "Close with a note" while the week is open (Part J screen 5 "Reopen"). */
  async reopenFuelFlagDisposition(args: { entryId: string; flagCode: string; periodId: string }) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel/flags/disposition/reopen`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(args),
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Could not reopen this check');
    }
    return response.json();
  },

  /** F-13: a car's km per litre for the 8 weeks ending with `weekStart`. */
  async getVehicleEconomyWeeks(
    vehicleId: string,
    weekStart: string,
  ): Promise<import('../utils/fuelChecksModel').VehicleEconomyResponse> {
    const qs = new URLSearchParams({ weekStart });
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/vehicles/${encodeURIComponent(vehicleId)}/economy-weeks?${qs.toString()}`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Could not load the car economy');
    }
    return response.json();
  },

  async getFuelWeekSnapshot(periodId: string): Promise<{
    version: number | null;
    reports: any[];
    reused?: boolean;
    totalSpend?: number | null;
  } | null> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/periods/${encodeURIComponent(periodId)}/snapshot`,
      { headers: await requireAuthHeaders(null) },
    );
    if (response.status === 404) return null;
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      if (/not having enough compute resources/i.test(errText)) {
        throw new Error("This week's numbers are still updating.");
      }
      throw new Error(errText || 'Could not load this week');
    }
    return response.json();
  },

  async computeFuelWeek(periodId: string): Promise<{
    version: number | null;
    reports: any[];
    reused?: boolean;
    totalSpend?: number | null;
  }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/periods/${encodeURIComponent(periodId)}/compute`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: '{}',
      },
    );
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Could not prepare this week');
    }
    return response.json();
  },

  async enqueueFuelPeriodFinalize(args: {
    periodId: string;
    version: number;
    idempotencyKey: string;
    snapshots?: any[];
    totalSpend?: number;
    secondApproverThreshold?: number;
    /** Bulk finalize ack — server may stamp system second_approve for high-spend weeks. */
    allowServiceSecondApprove?: boolean;
    /** Rev6 break-glass: force client money despite SNAPSHOT_MISMATCH (reason ≥8). */
    snapshotVersion?: number | null;
    forceReason?: string;
  }) {
    const forceReason = String(args.forceReason || '').trim();
    const force = forceReason.length >= 8;
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/periods/${encodeURIComponent(args.periodId)}/finalize`,
      {
        method: 'POST',
        headers: {
          ...(await requireAuthHeaders()),
          'Idempotency-Key': args.idempotencyKey,
          'If-Match': String(args.version),
          ...(force ? { 'X-Fuel-Force-Client-Money': '1' } : {}),
        },
        body: JSON.stringify({
          snapshots: args.snapshots || [],
          totalSpend: args.totalSpend,
          secondApproverThreshold: args.secondApproverThreshold,
          allowServiceSecondApprove: args.allowServiceSecondApprove === true,
          ...(args.snapshotVersion ? { snapshotVersion: args.snapshotVersion } : {}),
          ...(force ? { forceReason } : {}),
        }),
      },
    );
    if (response.status === 409) {
      const body = (await response.json().catch(() => ({}))) as { error?: string; message?: string };
      const code = body.error || 'version_conflict';
      const err = new Error(body.message || code) as Error & { status?: number; code?: string; body?: unknown };
      err.status = 409;
      err.code = code;
      err.body = body;
      throw err;
    }
    if (response.status === 422) {
      const body = (await response.json().catch(() => ({}))) as {
        code?: string;
        error?: string;
        mismatches?: unknown;
        message?: string;
      };
      if (body.code === 'SNAPSHOT_MISMATCH' || body.error === 'SNAPSHOT_MISMATCH') {
        const err = new Error(
          body.message ||
            'Server money check refused this close (SNAPSHOT_MISMATCH). Review mismatches or force with a reason.',
        ) as Error & {
          status?: number;
          code?: string;
          mismatches?: unknown;
          body?: unknown;
        };
        err.status = 422;
        err.code = 'SNAPSHOT_MISMATCH';
        err.mismatches = body.mismatches;
        err.body = body;
        throw err;
      }
      const refuseErr = new Error(body.message || body.error || 'Finalize refused') as Error & {
        status?: number;
        code?: string;
        body?: unknown;
      };
      refuseErr.status = 422;
      refuseErr.code = body.code || body.error;
      refuseErr.body = body;
      throw refuseErr;
    }
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Finalize job failed');
    }
    return response.json();
  },

  async ensureFuelReconciliationPeriod(args: { weekStart: string; weekEnd: string }) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel/periods/ensure`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(args),
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Ensure period failed');
    }
    return response.json();
  },

  async secondApproveFuelPeriod(args: { periodId: string; note?: string }) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/periods/${encodeURIComponent(args.periodId)}/second-approve`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ note: args.note }),
      },
    );
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Second approve failed');
    }
    return response.json();
  },

  async recommendFuelGapCharge(args: {
    periodId: string;
    snapshotId?: string;
    bucketId: string;
    vehicleId: string;
    amount: number;
    overLoggedKm: number;
    reason: string;
    confidenceTier: string;
    startYmd: string;
    endYmd: string;
  }) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/periods/${encodeURIComponent(args.periodId)}/gap-charges/recommend`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({
          snapshotId: args.snapshotId,
          bucketId: args.bucketId,
          vehicleId: args.vehicleId,
          amount: args.amount,
          overLoggedKm: args.overLoggedKm,
          reason: args.reason,
          confidenceTier: args.confidenceTier,
          startYmd: args.startYmd,
          endYmd: args.endYmd,
        }),
      },
    );
    const body = await response.json().catch(() => ({}));
    if (response.status === 409) {
      return body as { recommendation: Record<string, unknown>; error?: string; message?: string };
    }
    if (!response.ok) {
      const err = new Error(
        (body as { message?: string; error?: string })?.message ||
          (body as { error?: string })?.error ||
          'Gap charge recommend failed',
      ) as Error & { status?: number; body?: unknown };
      err.status = response.status;
      err.body = body;
      throw err;
    }
    return body as { recommendation: Record<string, unknown> };
  },

  async listFuelGapCharges(args: { periodId: string; status?: string }) {
    const qs = args.status ? `?status=${encodeURIComponent(args.status)}` : '';
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/periods/${encodeURIComponent(args.periodId)}/gap-charges${qs}`,
      {
        method: 'GET',
        headers: await requireAuthHeaders(),
      },
    );
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(
        (body as { error?: string })?.error || 'Gap charge list failed',
      ) as Error & { status?: number; body?: unknown };
      err.status = response.status;
      err.body = body;
      throw err;
    }
    return body as { recommendations: Record<string, unknown>[] };
  },

  async approveFuelGapCharge(args: { periodId: string; bucketId: string }) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/periods/${encodeURIComponent(args.periodId)}/gap-charges/approve`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ bucketId: args.bucketId }),
      },
    );
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(
        (body as { message?: string; error?: string })?.message ||
          (body as { error?: string })?.error ||
          'Gap charge approve failed',
      ) as Error & { status?: number; body?: unknown };
      err.status = response.status;
      err.body = body;
      throw err;
    }
    return body as {
      recommendation: Record<string, unknown>;
      transactionId?: string;
      transaction?: { id?: string };
      reused?: boolean;
    };
  },

  async getFuelPeriodEvidencePack(periodId: string) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/periods/${encodeURIComponent(periodId)}/evidence-pack`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Evidence pack failed');
    }
    return response.json();
  },

  /** P-9: read-only week hydrate (period, step notes, snapshot summaries) — not money SoT. */
  async getFuelWeekBundle(weekStart: string) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/weeks/${encodeURIComponent(weekStart)}/bundle`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Fuel week bundle failed');
    }
    return response.json() as Promise<{
      weekStart: string;
      weekEnd: string;
      period: Record<string, unknown> | null;
      counts: Record<string, unknown>;
      countsEvaluated: boolean;
      snapshotCount: number;
      snapshotSummaries?: Array<Record<string, unknown>>;
      stepNotes?: Array<{ step: string; note: string; at: string }>;
      secondApproveActorIds?: string[];
      provenance?: { source?: string; generatedAt?: string; note?: string };
    }>;
  },

  async enqueueFuelPeriodReopen(args: {
    periodId: string;
    version: number;
    reason: string;
    idempotencyKey: string;
  }) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/periods/${encodeURIComponent(args.periodId)}/reopen`,
      {
        method: 'POST',
        headers: {
          ...(await requireAuthHeaders()),
          'Idempotency-Key': args.idempotencyKey,
          'If-Match': String(args.version),
        },
        body: JSON.stringify({ reason: args.reason }),
      },
    );
    if (response.status === 409) {
      const body = await response.json().catch(() => ({}));
      const err = new Error('version_conflict') as Error & { status?: number; body?: unknown };
      err.status = 409;
      err.body = body;
      throw err;
    }
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Reopen job failed');
    }
    return response.json();
  },

  async reviewFuelPeriodLeakage(args: {
    periodId: string;
    disposition: string;
    note?: string;
  }) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/periods/${encodeURIComponent(args.periodId)}/leakage-review`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ disposition: args.disposition, note: args.note }),
      },
    );
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Leakage review failed');
    }
    return response.json();
  },

  async reviewFuelPeriodImplausibleFills(args: { periodId: string; note: string }) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/periods/${encodeURIComponent(args.periodId)}/implausible-fills/accept`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ note: args.note }),
      },
    );
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Unusual fill accept failed');
    }
    return response.json();
  },

  async reviewFuelPeriodLeftoverOverride(args: {
    periodId: string;
    mode: 'company' | 'percentage' | 'fixed';
    driverPercent?: number;
    driverFixedAmount?: number;
    appliesTo?: Array<'variance' | 'unattributedKm' | 'noOdometerFills'>;
    note: string;
  }) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/periods/${encodeURIComponent(args.periodId)}/leftover-override`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(args),
      },
    );
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Leftover override failed');
    }
    return response.json();
  },

  async reviewFuelPeriodOdometerChain(args: { periodId: string; note: string }) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/periods/${encodeURIComponent(args.periodId)}/odometer-chain-review`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ note: args.note }),
      },
    );
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Odometer chain review failed');
    }
    return response.json();
  },

  /** Accept OVER-LOG stop-to-stop windows (single or bulk). Does not post a driver charge. */
  async acceptFuelPeriodStopToStopGaps(args: {
    periodId: string;
    accepts: Array<{
      bucketId?: string;
      vehicleId: string;
      startOdometer: number;
      endOdometer: number;
      startDate: string;
      endDate: string;
      kind?: string;
      remediationKind?: string;
      chainAnomaly?: boolean;
      confidenceTier?: string;
      rideShareDistance?: number;
      personalDistance?: number;
      companyMiscDistance?: number;
      unaccountedDistance?: number;
    }>;
    note: string;
    disposition?: 'trips_overstated' | 'gps_noise' | 'known_variance' | 'other';
    version?: number;
  }) {
    const headers = await requireAuthHeaders();
    if (args.version != null) {
      (headers as Record<string, string>)['If-Match'] = String(args.version);
    }
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/periods/${encodeURIComponent(args.periodId)}/stop-to-stop-gap-accept`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          accepts: args.accepts,
          note: args.note,
          disposition: args.disposition,
        }),
      },
    );
    if (response.status === 409) {
      throw fuelWeek409Error(await response.json().catch(() => null));
    }
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Stop-to-stop gap accept failed');
    }
    return response.json();
  },

  async revokeFuelPeriodStopToStopGapAccept(args: {
    periodId: string;
    bucketId?: string;
    vehicleId: string;
    startOdometer: number;
    endOdometer: number;
    endDate: string;
  }) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/periods/${encodeURIComponent(args.periodId)}/stop-to-stop-gap-accept/revoke`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({
          bucketId: args.bucketId,
          vehicleId: args.vehicleId,
          startOdometer: args.startOdometer,
          endOdometer: args.endOdometer,
          endDate: args.endDate,
        }),
      },
    );
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Stop-to-stop gap accept revoke failed');
    }
    return response.json();
  },

  async reviewFuelPeriodDataQualityVehicle(args: {
    periodId: string;
    vehicleId: string;
    note?: string;
    version?: number;
  }) {
    const headers = await requireAuthHeaders();
    if (args.version != null) {
      (headers as Record<string, string>)['If-Match'] = String(args.version);
    }
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/periods/${encodeURIComponent(args.periodId)}/data-quality-vehicle-review`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ vehicleId: args.vehicleId, note: args.note }),
      },
    );
    if (response.status === 409) {
      throw fuelWeek409Error(await response.json().catch(() => null));
    }
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Data quality vehicle review failed');
    }
    return response.json();
  },

  async upsertFuelFlagDisposition(args: {
    entryId: string;
    flagCode: string;
    action: 'accepted' | 'corrected' | 'escalated';
    note?: string;
    periodId?: string | null;
    severity?: string;
  }) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel/flags/disposition`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({
        entryId: args.entryId,
        flagCode: args.flagCode,
        action: args.action,
        note: args.note,
        periodId: args.periodId || null,
        severity: args.severity || '',
      }),
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Flag disposition failed');
    }
    return response.json();
  },

  async listFuelFlagDispositions(opts?: {
    periodId?: string;
    entryIds?: string[];
  }): Promise<{
    dispositions: Array<{
      id?: string;
      entryId: string;
      flagCode: string;
      action: string;
      note?: string | null;
      actorId?: string | null;
      at?: string | null;
      periodId?: string | null;
    }>;
    truncated: boolean;
  }> {
    const qs = new URLSearchParams();
    if (opts?.periodId) qs.set('periodId', opts.periodId);
    if (opts?.entryIds?.length) qs.set('entryIds', opts.entryIds.join(','));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/flags/dispositions${suffix}`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Failed to list flag dispositions');
    }
    const data = await response.json();
    return {
      dispositions: Array.isArray(data?.dispositions) ? data.dispositions : [],
      truncated: Boolean(data?.truncated),
    };
  },

  async reviewFuelPeriodUnattributed(args: {
    periodId: string;
    note: string;
    amount?: number;
  }) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/periods/${encodeURIComponent(args.periodId)}/unattributed-review`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ note: args.note, amount: args.amount }),
      },
    );
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Unattributed fill review failed');
    }
    return response.json();
  },

  async updateFuelPeriodStep(args: { periodId: string; step: string; note?: string }) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/periods/${encodeURIComponent(args.periodId)}/step`,
      {
        method: 'PATCH',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ step: args.step, note: args.note }),
      },
    );
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Step update failed');
    }
    return response.json();
  },

  async materializeFuelPeriod(args: {
    periodId: string;
    weekStart: string;
    weekEnd: string;
    totalSpend: number;
    gasCardSpend?: number;
    cashFromEarnings?: number;
    companyShare: number;
    driverShare: number;
    unexplained: number;
    vehicleCount?: number;
    driverCount?: number;
    computedFromHash?: string;
    counts?: Record<string, { actionable: number; informational: number }>;
    /** F-5: money-bearing inputs timed out / missing. */
    degradedInputs?: boolean;
  }) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/periods/${encodeURIComponent(args.periodId)}/materialize`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(args),
      },
    );
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Materialize failed');
    }
    return response.json();
  },

  async backfillFuelReconciliationPeriods(opts?: { weekStarts?: string[] }) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel/periods/backfill`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(opts || {}),
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Backfill failed');
    }
    return response.json();
  },

  async recomputeFuelReconciliationPeriods(opts?: { from?: string; to?: string }) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel/periods/recompute`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(opts || {}),
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Recompute failed');
    }
    return response.json();
  },

  async getFuelPeriodJob(jobId: string) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/jobs/${encodeURIComponent(jobId)}`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(errText || 'Job not found');
    }
    return response.json();
  },

  async pollFuelPeriodJob(
    jobId: string,
    onTick?: (job: { state?: string; cursor?: { step?: string }; progress_done?: number; progress_total?: number }) => void,
  ) {
    const deadline = Date.now() + 120_000;
    let latest = await this.getFuelPeriodJob(jobId);
    while (Date.now() < deadline) {
      onTick?.(latest);
      if (latest?.state === 'succeeded' || latest?.state === 'failed') return latest;
      await new Promise((resolve) => setTimeout(resolve, 1500));
      latest = await this.getFuelPeriodJob(jobId);
    }
    return latest;
  },

  async getFinalizedReports(opts?: {
    vehicleId?: string;
    vehicleIds?: string[];
    driverId?: string;
    driverIds?: string[];
    /** Inclusive Monday YMD — C5a window */
    weekStartFrom?: string;
    weekStartTo?: string;
  }): Promise<any[]> {
    const qs = new URLSearchParams();
    if (opts?.vehicleId) qs.set('vehicleId', opts.vehicleId);
    if (opts?.vehicleIds?.length) qs.set('vehicleIds', opts.vehicleIds.join(','));
    if (opts?.driverId) qs.set('driverId', opts.driverId);
    if (opts?.driverIds?.length) qs.set('driverIds', opts.driverIds.join(','));
    if (opts?.weekStartFrom) qs.set('weekStartFrom', opts.weekStartFrom);
    if (opts?.weekStartTo) qs.set('weekStartTo', opts.weekStartTo);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/finalized-reports${suffix}`, {
      headers: await requireAuthHeaders(null)
    });
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Failed to fetch finalized reports: ${errText}`);
    }
    const rows = await response.json();
    return Array.isArray(rows) ? rows.map((r: any) => this.normalizeFinalizedReport(r)) : [];
  },

  async saveFinalizedReports(reports: any[]): Promise<{ success: boolean; saved: number; failures?: string[] }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/finalized-reports`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(reports)
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok && response.status !== 207) {
      throw new Error((body as any).error || `Failed to save finalized reports`);
    }
    return body;
  },

  normalizeFinalizedReport(raw: any): any {
    if (!raw || typeof raw !== 'object') return raw;
    return {
      ...raw,
      companyUsageCost: raw.companyUsageCost ?? raw.companyOpsCost ?? 0,
      personalUsageCost: raw.personalUsageCost ?? raw.personalCost ?? 0,
      miscellaneousCost: raw.miscellaneousCost ?? raw.miscCost ?? 0,
    };
  },

  async getFuelReconciliationPeriodsHealth(): Promise<{
    success: boolean;
    totals: {
      missingCanonicalExpenseCount: number;
      unresolvedLeakageVehicleWeeks: number;
      actionableFinalizeCount: number;
    };
  }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-reconciliation/periods-health`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) throw new Error('Failed to fetch fuel period health');
    return response.json();
  },

  async getFuelReconciliationSettings(): Promise<{
    success: boolean;
    fuelPnlOffsetEnabled: boolean;
  }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-reconciliation/settings`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) throw new Error('Failed to fetch fuel reconciliation settings');
    return response.json();
  },

  async updateFuelReconciliationSettings(patch: {
    fuelPnlOffsetEnabled?: boolean;
  }): Promise<{
    success: boolean;
    fuelPnlOffsetEnabled: boolean;
  }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-reconciliation/settings`, {
      method: 'PATCH',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(patch),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as any).error || 'Failed to update fuel reconciliation settings');
    }
    return response.json();
  },

  async getFuelPnlOffsetBackfillStatus(): Promise<{
    success: boolean;
    eligibleCount: number;
    totalAmount: number;
    sample: unknown[];
    message: string;
  }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-pnl-offset-backfill/status`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) throw new Error('Failed to fetch fuel P&L offset backfill status');
    return response.json();
  },

  async runFuelPnlOffsetBackfill(opts?: { dryRun?: boolean }): Promise<{
    success: boolean;
    dryRun: boolean;
    eligibleCount: number;
    totalAmount: number;
    appliedCount: number;
    applied: string[];
    errors: string[];
  }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-pnl-offset-backfill/backfill`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({ dryRun: opts?.dryRun !== false }),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as any).error || 'Failed to run fuel P&L offset backfill');
    }
    return response.json();
  },



  /**
   * Heal Consumption Reconciliation ↔ Driver Fuel Expense drift.
   * Always call with dryRun: true first; execute with dryRun: false.
   */
  async syncFuelExpenses(opts?: {
    dryRun?: boolean;
    weekStart?: string;
    driverId?: string;
  }): Promise<{
    success: boolean;
    report?: Record<string, unknown>;
    message?: string;
    error?: string;
  }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/finalized-reports/sync-expenses`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({
          dryRun: opts?.dryRun !== false,
          ...(opts?.weekStart ? { weekStart: String(opts.weekStart).split('T')[0] } : {}),
          ...(opts?.driverId ? { driverId: opts.driverId } : {}),
        }),
      },
    );
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error((data as { error?: string }).error || 'Fuel expense sync failed');
    }
    return data;
  },

  /**
   * One-time maintenance: delete fuel settlement transactions that no longer have a matching
   * finalized reconciliation snapshot (e.g. after deleting finalized reports before cascade-delete).
   * Always call with dryRun: true first; execute requires confirm: "CLEANUP_ORPHAN_FUEL_SETTLEMENTS".
   */
  async cleanupOrphanedFuelSettlements(opts: {
    dryRun: boolean;
    confirm?: string;
  }): Promise<{
    success: boolean;
    dryRun?: boolean;
    finalizedReportWeeks?: number;
    wouldDeleteTransactions?: number;
    wouldResetFuelEntries?: number;
    sampleTransactionIds?: string[];
    sampleFuelEntryIds?: string[];
    deletedTransactions?: number;
    resetFuelEntries?: number;
    error?: string;
  }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/finalized-reports/cleanup-orphaned-settlements`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({
          dryRun: opts.dryRun,
          ...(opts.confirm ? { confirm: opts.confirm } : {}),
        }),
      }
    );
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error((data as { error?: string }).error || 'Cleanup request failed');
    }
    return data;
  },

  // ═══════════════════════════════════════════════════════════════════
  // LEDGER API
  // ═══════════════════════════════════════════════════════════════════

  async getLedgerEntries(params: LedgerFilterParams = {}): Promise<PaginatedLedgerResponse> {
    const qp = new URLSearchParams();
    if (params.driverId) qp.set('driverId', params.driverId);
    if (params.driverIds?.length) qp.set('driverIds', params.driverIds.join(','));
    if (params.vehicleId) qp.set('vehicleId', params.vehicleId);
    if (params.startDate) qp.set('startDate', params.startDate);
    if (params.endDate) qp.set('endDate', params.endDate);
    if (params.eventType) qp.set('eventType', params.eventType);
    if (params.eventTypes?.length) qp.set('eventTypes', params.eventTypes.join(','));
    if (params.direction) qp.set('direction', params.direction);
    if (params.platform) qp.set('platform', params.platform);
    if (params.isReconciled !== undefined) qp.set('isReconciled', String(params.isReconciled));
    if (params.batchId) qp.set('batchId', params.batchId);
    if (params.sourceType) qp.set('sourceType', params.sourceType);
    if (params.minAmount !== undefined) qp.set('minAmount', String(params.minAmount));
    if (params.maxAmount !== undefined) qp.set('maxAmount', String(params.maxAmount));
    if (params.searchTerm) qp.set('searchTerm', params.searchTerm);
    if (params.limit) qp.set('limit', String(params.limit));
    // Prefer keyset cursor; keep offset only as legacy fallback when no cursor is set.
    const cursor =
      params.cursor ||
      (params.afterEffectiveAt && params.afterId
        ? `${params.afterEffectiveAt}|${params.afterId}`
        : undefined);
    if (cursor) {
      qp.set('cursor', cursor);
      qp.set('afterEffectiveAt', params.afterEffectiveAt || cursor.split('|')[0]);
      qp.set('afterId', params.afterId || cursor.split('|').slice(1).join('|'));
    } else if (params.offset != null) {
      qp.set('offset', String(params.offset));
    }
    if (params.afterEffectiveAt && !cursor) qp.set('afterEffectiveAt', params.afterEffectiveAt);
    if (params.afterId && !cursor) qp.set('afterId', params.afterId);
    if (params.sortBy) qp.set('sortBy', params.sortBy);
    if (params.sortDir) qp.set('sortDir', params.sortDir);

    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/ledger?${qp.toString()}`,
      { headers: await requireAuthHeaders(null) }
    );
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Ledger query failed: ${errText}`);
    }
    const body = await response.json();
    const nextCursor =
      normalizeLedgerNextCursor(body?.nextCursor) ??
      normalizeLedgerNextCursor(body?.next_cursor) ??
      null;
    const hasMore =
      typeof body?.hasMore === 'boolean'
        ? body.hasMore
        : typeof body?.has_more === 'boolean'
          ? body.has_more
          : Boolean(nextCursor);
    return {
      ...body,
      data: body?.data ?? body?.rows ?? [],
      hasMore,
      nextCursor,
      updatedAt: body?.updatedAt ?? body?.meta?.updatedAt ?? null,
      total: body?.total,
      page: body?.page,
      limit: body?.limit ?? params.limit ?? 50,
    } as PaginatedLedgerResponse;
  },

  async getLedgerCount(): Promise<{
    ledgerEntries: number;
    trips: number;
    transactions: number;
  }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/ledger/count`,
      { headers: await requireAuthHeaders(null) }
    );
    if (!response.ok) throw new Error('Failed to fetch ledger count');
    return response.json();
  },

  /** One-time: delete all legacy `ledger:%` KV rows. Requires `data.backfill` and session auth. */
  async purgeAllLegacyLedger(opts: { dryRun?: boolean; confirm?: string }): Promise<{
    success: boolean;
    dryRun: boolean;
    legacyKeysFound: number;
    deletedCount: number;
  }> {
    const headers = await getHeaders('application/json');
    const response = await fetchWithRetry(`${API_ENDPOINTS.financial}/ledger/purge-legacy-all`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        dryRun: !!opts.dryRun,
        ...(opts.confirm ? { confirm: opts.confirm } : {}),
      }),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || 'Failed to purge legacy ledger');
    }
    return response.json();
  },

  /** Strips stuck Uber payment metrics + Uber `ledger_event:*` rows (resolves Roam id + `uberDriverId` from `driver:*`). */
  async stripUberPaymentDriverMetrics(driverId: string): Promise<{
    success: boolean;
    resolvedAliases?: string[];
    deletedDriverMetricKeys?: number;
    deletedLedgerEventKeys?: number;
    deletedIdempotencyKeys?: number;
    /** @deprecated use deletedDriverMetricKeys */
    deletedKeys?: number;
  }> {
    const headers = await getHeaders('application/json');
    const response = await fetchWithRetry(`${API_ENDPOINTS.financial}/maintenance/strip-uber-payment-driver-metrics`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ driverId }),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || 'Failed to strip Uber payment driver metrics');
    }
    const json = await response.json();
    return {
      ...json,
      deletedKeys: json.deletedDriverMetricKeys ?? json.deletedKeys,
    };
  },

  async getLedgerSummary(params: Partial<LedgerFilterParams> = {}): Promise<any> {
    const qp = new URLSearchParams();
    if (params.driverId) qp.set('driverId', params.driverId);
    if (params.driverIds?.length) qp.set('driverIds', params.driverIds.join(','));
    if (params.startDate) qp.set('startDate', params.startDate);
    if (params.endDate) qp.set('endDate', params.endDate);
    if (params.eventType) qp.set('eventType', params.eventType);
    if (params.direction) qp.set('direction', params.direction);
    if (params.platform) qp.set('platform', params.platform);

    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/ledger/summary?${qp.toString()}`,
      { headers: await requireAuthHeaders(null) }
    );
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Ledger summary failed: ${errText}`);
    }
    return response.json();
  },

  /**
   * Get statement summaries for one or all platforms
   * - Uber: Aggregates from statement_line, payout_cash, payout_bank events
   * - Roam/InDrive: Computed from fare_earning, tip, promotion, toll_charge events
   */
  async getStatementSummary(params: {
    platform?: 'Uber' | 'Roam' | 'InDrive' | 'all';
    startDate: string;
    endDate: string;
    driverId?: string;
  }): Promise<{
    success: boolean;
    summaries: Array<{
      platform: 'Uber' | 'Roam' | 'InDrive';
      periodStart: string;
      periodEnd: string;
      sourceType: 'csv_import' | 'computed';
      netFare: number;
      promotions: number;
      tips: number;
      totalEarnings: number;
      tollStory?: 'uber_csv_credits' | 'no_platform_tolls' | 'trip_toll_expense';
      uberTollCredits?: number;
      platformTollCredits?: number;
      statementTollExpense?: number;
      tolls: number;
      tollCharges?: number;
      tollRefunds?: number;
      tollReimbursements?: number;
      tollAdjustments: number;
      totalRefundsExpenses: number;
      periodAdjustments: number;
      cashCollected: number;
      bankTransfer: number;
      totalPayout: number;
      payoutObserved?: boolean;
      payoutReconciliationGap?: number;
      tripCount?: number;
    }>;
    fleetTollSnapshot?: {
      tagSpend: number;
      tagSpendByPlatform: {
        Uber: number;
        Roam: number;
        InDrive: number;
        Unlinked: number;
      };
      platformCredits: number;
      chargedToDrivers: number;
      netTollLoss: number;
      periodMatched: boolean;
    };
    periodStart: string;
    periodEnd: string;
  }> {
    const qp = new URLSearchParams();
    qp.set('startDate', params.startDate);
    qp.set('endDate', params.endDate);
    if (params.platform) qp.set('platform', params.platform);
    if (params.driverId) qp.set('driverId', params.driverId);

    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/ledger/statement-summary?${qp.toString()}`,
      { headers: await requireAuthHeaders(null) }
    );
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Statement summary failed: ${errText}`);
    }
    return response.json();
  },

  /** Money → Wallet: cash in hand + debt + platform bank Balance + Roam Cash placeholder. */
  async getFleetWalletSnapshot(params: {
    startDate: string;
    endDate: string;
  }): Promise<{ success: boolean; snapshot: import('../types/fleetWallet').FleetWalletSnapshot }> {
    const qp = new URLSearchParams();
    qp.set('startDate', params.startDate);
    qp.set('endDate', params.endDate);
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/ledger/wallet-snapshot?${qp.toString()}`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Wallet snapshot failed: ${errText}`);
    }
    return response.json();
  },

  async getOrgPaymentMethods(): Promise<{
    success: boolean;
    data: import('../types/orgBilling').OrgPaymentMethod[];
  }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/org-billing/payment-methods`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) throw new Error(await response.text());
    return response.json();
  },

  async createOrgPaymentMethod(body: {
    brand: string;
    last4: string;
    expMonth: number;
    expYear: number;
    nickname?: string;
    isDefault?: boolean;
  }) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/org-billing/payment-methods`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) throw new Error(await response.text());
    return response.json();
  },

  async patchOrgPaymentMethod(
    id: string,
    body: { nickname?: string; isDefault?: boolean },
  ) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/org-billing/payment-methods/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) throw new Error(await response.text());
    return response.json();
  },

  async deleteOrgPaymentMethod(id: string) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/org-billing/payment-methods/${encodeURIComponent(id)}`,
      { method: 'DELETE', headers: await requireAuthHeaders() },
    );
    if (!response.ok) throw new Error(await response.text());
    return response.json();
  },

  async getOrgPayoutAccounts(): Promise<{
    success: boolean;
    data: import('../types/orgBilling').OrgPayoutAccount[];
  }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/org-billing/payout-accounts`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) throw new Error(await response.text());
    return response.json();
  },

  async createOrgPayoutAccount(body: {
    bankName: string;
    accountHolderName: string;
    accountType: 'checking' | 'savings';
    accountNumber: string;
    isDefault?: boolean;
  }) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/org-billing/payout-accounts`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) throw new Error(await response.text());
    return response.json();
  },

  async patchOrgPayoutAccount(
    id: string,
    body: {
      bankName?: string;
      accountHolderName?: string;
      accountType?: 'checking' | 'savings';
      isDefault?: boolean;
    },
  ) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/org-billing/payout-accounts/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) throw new Error(await response.text());
    return response.json();
  },

  async deleteOrgPayoutAccount(id: string) {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/org-billing/payout-accounts/${encodeURIComponent(id)}`,
      { method: 'DELETE', headers: await requireAuthHeaders() },
    );
    if (!response.ok) throw new Error(await response.text());
    return response.json();
  },

  async getLedgerDriverOverview(params: {
    driverId: string;
    startDate: string;
    endDate: string;
    platforms?: string[];
  }): Promise<LedgerDriverOverview> {
    const qp = new URLSearchParams();
    qp.set('driverId', params.driverId);
    qp.set('startDate', params.startDate);
    qp.set('endDate', params.endDate);
    if (params.platforms?.length) qp.set('platforms', params.platforms.join(','));

    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/ledger/driver-overview?${qp.toString()}`,
      { headers: await requireAuthHeaders(null) }
    );
    if (!response.ok) {
      const msg = await parseFinancialApiErrorBody(response);
      throw new Error(`Ledger driver overview failed: ${msg}`);
    }
    const json = await response.json();
    return json.data;
  },

  /** Deep read-only compare: completed money trips vs `ledger_event:*` fare rows. */
  async getLedgerTripLedgerGapDiagnostic(params: {
    driverId: string;
    startDate: string;
    endDate: string;
  }): Promise<any> {
    const qp = new URLSearchParams();
    qp.set('driverId', params.driverId);
    qp.set('startDate', params.startDate);
    qp.set('endDate', params.endDate);
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/ledger/diagnostic-trip-ledger-gap?${qp.toString()}`,
      { headers: await requireAuthHeaders(null) }
    );
    if (!response.ok) {
      const msg = await parseFinancialApiErrorBody(response);
      throw new Error(`Trip/ledger gap diagnostic failed: ${msg}`);
    }
    return response.json();
  },

  async getDriverIndriveWallet(params: {
    driverId: string;
    startDate: string;
    endDate: string;
  }): Promise<IndriveWalletSummary> {
    const qp = new URLSearchParams();
    qp.set('driverId', params.driverId);
    qp.set('startDate', params.startDate);
    qp.set('endDate', params.endDate);
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/ledger/driver-indrive-wallet?${qp.toString()}`,
      { headers: await requireAuthHeaders(null) }
    );
    if (!response.ok) {
      const msg = await parseFinancialApiErrorBody(response);
      throw new Error(`InDrive wallet summary failed: ${msg}`);
    }
    const json = await response.json();
    if (!json?.data) throw new Error('InDrive wallet summary: empty response');
    return json.data as IndriveWalletSummary;
  },

  /** Fleet-wide InDrive wallet summaries — one call replaces Wallet Center N+1. Canonical loads + bonuses + fees. */
  async getIndriveWalletFleet(params: {
    startDate: string;
    endDate: string;
  }): Promise<{
    success: boolean;
    totals: {
      periodLoads: number;
      /** InDrive bonuses credited in the period — never part of loads. */
      periodBonuses: number;
      periodFees: number;
      /** Part of periodFees InDrive took from drivers' bonus balances. */
      periodFeesFromBonus: number;
      shortDriverCount: number;
    };
    drivers: Array<{
      driverId: string;
      periodLoads: number;
      periodBonuses: number;
      periodFees: number;
      periodFeesFromBonus?: number;
      lifetimeLoads: number;
      lifetimeBonuses: number;
      lifetimeInDriveFees: number;
      sinceFeesFromBalance?: number;
      sinceFeesFromBonus?: number;
      /** Main balance + bonus balance. */
      estimatedBalance: number;
      balance?: number;
      bonusBalance?: number;
      countingFrom?: string;
      lastCheck?: IndriveWalletCheck | null;
    }>;
  }> {
    const qp = new URLSearchParams();
    qp.set('startDate', params.startDate);
    qp.set('endDate', params.endDate);
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/ledger/indrive-wallet/fleet?${qp.toString()}`,
      { headers: await requireAuthHeaders(null) }
    );
    if (!response.ok) {
      const msg = await parseFinancialApiErrorBody(response);
      throw new Error(`InDrive wallet fleet summary failed: ${msg}`);
    }
    const json = await response.json();
    if (!json?.success) throw new Error('InDrive wallet fleet summary: empty response');
    return {
      success: true,
      totals: {
        periodLoads: Number(json.totals?.periodLoads) || 0,
        periodBonuses: Number(json.totals?.periodBonuses) || 0,
        periodFees: Number(json.totals?.periodFees) || 0,
        periodFeesFromBonus: Number(json.totals?.periodFeesFromBonus) || 0,
        shortDriverCount: Number(json.totals?.shortDriverCount) || 0,
      },
      drivers: Array.isArray(json.drivers) ? json.drivers : [],
    };
  },

  /** One driver's InDrive balance checks, newest first. */
  async getIndriveWalletChecks(driverId: string): Promise<IndriveWalletCheck[]> {
    const qp = new URLSearchParams({ driverId });
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/ledger/indrive-wallet/checks?${qp.toString()}`,
      { headers: await requireAuthHeaders(null) }
    );
    if (!response.ok) {
      const msg = await parseFinancialApiErrorBody(response);
      throw new Error(`Could not load balance checks: ${msg}`);
    }
    const json = await response.json();
    return Array.isArray(json?.checks) ? (json.checks as IndriveWalletCheck[]) : [];
  },

  /** Save what the driver's InDrive app showed at the end of a day. The wallet counts from it. */
  async addIndriveWalletCheck(body: {
    driverId: string;
    day: string;
    balance: number;
    bonusBalance: number;
    note?: string;
  }): Promise<{ success: boolean; id: string }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.financial}/ledger/indrive-wallet/checks`, {
      method: 'POST',
      headers: { ...(await requireAuthHeaders(null)), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const msg = await parseFinancialApiErrorBody(response);
      throw new Error(msg || 'Could not save the balance check');
    }
    return response.json();
  },

  async deleteIndriveWalletCheck(id: string): Promise<void> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/ledger/indrive-wallet/checks/${encodeURIComponent(id)}`,
      { method: 'DELETE', headers: await requireAuthHeaders(null) }
    );
    if (!response.ok) {
      const msg = await parseFinancialApiErrorBody(response);
      throw new Error(msg || 'Could not remove the balance check');
    }
  },

  async createLedgerEntry(entry: Partial<LedgerEntry>): Promise<{ success: boolean; data?: LedgerEntry; skipped?: boolean; message?: string }> {
    console.log('[Ledger] Creating entry:', entry.eventType, entry.sourceType, entry.sourceId);
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/ledger`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(entry),
      }
    );
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Ledger create failed: ${errText}`);
    }
    return response.json();
  },

  async createLedgerBatch(entries: Partial<LedgerEntry>[]): Promise<{ success: boolean; created: number; skipped: number; total: number }> {
    console.log(`[Ledger] Creating batch of ${entries.length} entries`);
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/ledger/batch`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ entries }),
      }
    );
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Ledger batch create failed: ${errText}`);
    }
    return response.json();
  },

  /** Phase 2: idempotent canonical ledger events (`ledger_event:*`). Same idempotencyKey → skipped on retry. */
  async appendCanonicalLedgerEvents(
    events: CanonicalLedgerEventInput[],
    opts?: { confirmSignedWeek?: boolean; confirmDuplicateFile?: boolean },
  ): Promise<AppendCanonicalLedgerResult> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/ledger/canonical-events/append`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({
          events,
          confirmSignedWeek: opts?.confirmSignedWeek === true,
          confirmDuplicateFile: opts?.confirmDuplicateFile === true,
        }),
      },
    );
    if (response.status === 409) {
      const body = await response.json().catch(() => ({}));
      const err = new Error(body.message || 'This import was blocked') as Error & {
        code?: string;
        signedWeeks?: unknown;
        sourceFileHash?: string;
      };
      err.code = body.error === 'DUPLICATE_FILE_HASH' ? 'DUPLICATE_FILE_HASH' : 'SIGNED_WEEK';
      err.signedWeeks = body.signedWeeks;
      err.sourceFileHash = body.sourceFileHash;
      throw err;
    }
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Canonical ledger append failed: ${errText}`);
    }
    return response.json();
  },

  /** Remove canonical ledger_event rows for sourceType + sourceIds (after deleting trips / ops rows). */
  async deleteLedgerBySource(payload: {
    sourceType: string;
    sourceIds: string[];
  }): Promise<{ success: boolean; deleted: number; idemDeleted: number }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.financial}/ledger/delete-by-source`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || 'deleteLedgerBySource failed');
    }
    return response.json();
  },

  /** Dry-run: list canonical ledger rows whose source trip/transaction/fuel/toll row is missing. Requires session + data.backfill. */
  async ledgerSourceOrphanAudit(): Promise<{
    success: boolean;
    scanned: number;
    orphanCount: number;
    orphans: Array<{
      key: string;
      id: string;
      sourceType: string;
      sourceId: string;
      eventType?: string;
    }>;
  }> {
    const headers = await getHeaders(null);
    const response = await fetchWithRetry(`${API_ENDPOINTS.financial}/admin/ledger-source-orphan-audit`, {
      headers,
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || 'Orphan audit failed');
    }
    return response.json();
  },

  /** Remove orphaned ledger_event rows (optional dryRun). Requires session + data.backfill. */
  async ledgerSourceOrphanCleanup(payload: {
    dryRun?: boolean;
    confirm?: string;
  }): Promise<{
    success: boolean;
    dryRun?: boolean;
    scanned?: number;
    deleted?: number;
    idemDeleted?: number;
    sourceGroups?: Record<string, number>;
    distinctSourceIds?: number;
  }> {
    const headers = await getHeaders('application/json');
    const response = await fetchWithRetry(`${API_ENDPOINTS.financial}/admin/ledger-source-orphan-cleanup`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || 'Orphan cleanup failed');
    }
    return response.json();
  },

  async getEvidenceStorageSummary(): Promise<import('@roam/types/evidence').EvidenceStorageSummary> {
    const headers = await getHeaders(null);
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/admin/evidence-storage/summary`, {
      headers,
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || 'Evidence storage summary failed');
    }
    return response.json();
  },

  async getCanonicalLedgerEvents(params: {
    /** One id or comma-separated Roam/Uber/InDrive ids (server expands case). */
    driverId?: string;
    startDate?: string;
    endDate?: string;
    /** Comma-separated, e.g. `payout_bank` — same ledger source as PERIOD Transferred to Bank. */
    eventTypes?: string;
    eventType?: string;
    platform?: string;
    direction?: string;
    batchId?: string;
    vehicleId?: string;
    isReconciled?: boolean;
    searchTerm?: string;
    minAmount?: number;
    maxAmount?: number;
    limit?: number;
    /** @deprecated Prefer cursor / afterEffectiveAt+afterId. */
    offset?: number;
    /** Pipe-encoded `${effectiveAt}|${id}` */
    cursor?: string;
    afterEffectiveAt?: string;
    afterId?: string;
  }): Promise<{
    data: Record<string, unknown>[];
    page?: number;
    limit: number;
    hasMore: boolean;
    nextCursor?: string | null;
    updatedAt?: string | null;
  }> {
    const qp = new URLSearchParams();
    if (params.driverId) qp.set('driverId', params.driverId);
    if (params.startDate) qp.set('startDate', params.startDate);
    if (params.endDate) qp.set('endDate', params.endDate);
    if (params.eventTypes) qp.set('eventTypes', params.eventTypes);
    if (params.eventType) qp.set('eventType', params.eventType);
    if (params.platform) qp.set('platform', params.platform);
    if (params.direction) qp.set('direction', params.direction);
    if (params.batchId) qp.set('batchId', params.batchId);
    if (params.vehicleId) qp.set('vehicleId', params.vehicleId);
    if (params.isReconciled !== undefined) qp.set('isReconciled', String(params.isReconciled));
    if (params.searchTerm) qp.set('searchTerm', params.searchTerm);
    if (params.minAmount !== undefined) qp.set('minAmount', String(params.minAmount));
    if (params.maxAmount !== undefined) qp.set('maxAmount', String(params.maxAmount));
    if (params.limit != null) qp.set('limit', String(params.limit));
    const cursor =
      params.cursor ||
      (params.afterEffectiveAt && params.afterId
        ? `${params.afterEffectiveAt}|${params.afterId}`
        : undefined);
    if (cursor) {
      qp.set('cursor', cursor);
      qp.set('afterEffectiveAt', params.afterEffectiveAt || cursor.split('|')[0]);
      qp.set('afterId', params.afterId || cursor.split('|').slice(1).join('|'));
    } else if (params.offset != null) {
      qp.set('offset', String(params.offset));
    }
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/ledger/canonical-events?${qp.toString()}`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Canonical ledger query failed: ${errText}`);
    }
    const body = await response.json();
    const nextCursor =
      normalizeLedgerNextCursor(body?.nextCursor) ??
      normalizeLedgerNextCursor(body?.next_cursor) ??
      null;
    const hasMore =
      typeof body?.hasMore === 'boolean'
        ? body.hasMore
        : typeof body?.has_more === 'boolean'
          ? body.has_more
          : Boolean(nextCursor);
    return {
      data: body?.data ?? body?.rows ?? [],
      page: body?.page,
      limit: body?.limit ?? params.limit ?? 50,
      hasMore,
      nextCursor,
      updatedAt: body?.updatedAt ?? body?.meta?.updatedAt ?? null,
    };
  },

  /** Idempotently sync historical fixed expenses + generic transactions into Business Finance. */
  async syncBusinessFinanceExpenses(dryRun = false): Promise<{
    success: boolean;
    dryRun: boolean;
    stats: Record<string, { scanned: number; eligible: number; appended: number; skipped: number; errors: number }>;
  }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/ledger/canonical-backfill`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({
          dryRun,
          types: 'fixed_expenses,generic_transactions',
        }),
      },
    );
    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Business Finance expense sync failed: ${error}`);
    }
    return response.json();
  },

  /** Ops-only Uber bank receive confirms — never touches Cash Returned / Settlement math. */
  async getFleetBankConfirms(): Promise<{ data: Array<{
    organizationId?: string;
    driverId?: string;
    weekStartYmd: string;
    status: 'unconfirmed' | 'confirmed';
    amountReceived: number;
    expectedAmount?: number;
    confirmedAt?: string;
    confirmedBy?: string;
    recipient?: 'org' | 'driver';
    confirmMethod?: 'statement' | 'manual';
    bankDateYmd?: string;
    statementFileName?: string;
    platform?: 'uber' | 'indrive' | 'roam';
  }> }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.financial}/fleet-bank-confirms`, {
      headers: await getHeaders(null, { requireAuth: true }),
    });
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Fleet bank confirms failed: ${errText}`);
    }
    return response.json();
  },

  /** Confirm fleet bank receive for an org week (preferred). Legacy driverId still accepted by server. */
  async upsertFleetBankConfirm(payload: {
    organizationId?: string;
    weekStartYmd: string;
    amountReceived: number;
    expectedAmount?: number;
    confirmMethod?: 'statement' | 'manual';
    bankDateYmd?: string;
    statementFileName?: string;
    platform?: 'uber' | 'indrive' | 'roam';
    /** @deprecated Legacy only — server uses session company. */
    driverId?: string;
  }): Promise<{ success: boolean; data: Record<string, unknown> }> {
    const { organizationId: _org, ...body } = payload;
    const response = await fetchWithRetry(`${API_ENDPOINTS.financial}/fleet-bank-confirms`, {
      method: 'PUT',
      headers: await getHeaders(),
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Fleet bank confirm save failed: ${errText}`);
    }
    return response.json();
  },

  /** Unconfirm org-week bank receive — Settlement Bank Settled returns to Pending. */
  async deleteFleetBankConfirm(payload: {
    organizationId?: string;
    weekStartYmd: string;
    platform?: 'uber' | 'indrive' | 'roam';
    /** @deprecated Legacy driver-keyed confirms. */
    driverId?: string;
  }): Promise<{ success: boolean }> {
    const params = new URLSearchParams({
      weekStartYmd: payload.weekStartYmd,
    });
    if (payload.driverId) params.set('driverId', payload.driverId);
    if (payload.platform) params.set('platform', payload.platform);
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/fleet-bank-confirms?${params.toString()}`,
      {
        method: 'DELETE',
        headers: await getHeaders(null, { requireAuth: true }),
      },
    );
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Fleet bank unconfirm failed: ${errText}`);
    }
    return response.json();
  },

  async getOrganizationSettings(_organizationId?: string): Promise<{
    data: {
      organizationId: string;
      uberOrganizationUuid: string | null;
      roamOrganizationUuid: string | null;
      inDriveOrganizationUuid: string | null;
      tollLowBalanceDefaultJmd: number | null;
      downtimeCostPerDayJmd: number | null;
    };
  }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/organization-settings`,
      { headers: await getHeaders(null, { requireAuth: true }) },
    );
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Organization settings failed: ${errText}`);
    }
    return response.json();
  },

  async upsertOrganizationSettings(payload: {
    organizationId?: string;
    uberOrganizationUuid?: string | null;
    roamOrganizationUuid?: string | null;
    inDriveOrganizationUuid?: string | null;
    tollLowBalanceDefaultJmd?: number | null;
    downtimeCostPerDayJmd?: number | null;
  }): Promise<{ success: boolean; data: Record<string, unknown> }> {
    const { organizationId: _org, ...body } = payload;
    const response = await fetchWithRetry(`${API_ENDPOINTS.financial}/organization-settings`, {
      method: 'PUT',
      headers: await getHeaders(),
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Organization settings save failed: ${errText}`);
    }
    return response.json();
  },

  /** Persist a client-parsed bank statement batch (ops reopen). Never feeds Cash Returned. */
  async saveFleetBankStatement(payload: {
    id?: string;
    fileName: string;
    lines: Array<{ lineIndex: number; dateYmd: string; amount: number; description: string }>;
    dismissedLineIndexes?: number[];
  }): Promise<{ success: boolean; data: Record<string, unknown> }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.financial}/fleet-bank-statements`, {
      method: 'PUT',
      headers: await getHeaders(),
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Fleet bank statement save failed: ${errText}`);
    }
    return response.json();
  },

  async getFleetBankStatements(): Promise<{ data: Array<Record<string, unknown>> }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.financial}/fleet-bank-statements`, {
      headers: await getHeaders(null, { requireAuth: true }),
    });
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Fleet bank statements failed: ${errText}`);
    }
    return response.json();
  },

  async updateLedgerEntry(id: string, updates: Partial<LedgerEntry>): Promise<{ success: boolean; data?: LedgerEntry }> {
    console.log('[Ledger] Updating entry:', id, Object.keys(updates));
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/ledger/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(updates),
      }
    );
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Ledger update failed: ${errText}`);
    }
    return response.json();
  },

  async deleteLedgerEntry(id: string): Promise<{ success: boolean }> {
    console.log('[Ledger] Deleting entry:', id);
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/ledger/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        headers: await requireAuthHeaders(null),
      }
    );
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Ledger delete failed: ${errText}`);
    }
    return response.json();
  },

  async getLedgerEarningsHistory(params: {
    driverId: string;
    periodType?: 'daily' | 'weekly' | 'monthly';
    startDate?: string;
    endDate?: string;
    cursor?: string;
    mode?: 'periods' | 'ledger';
  }, options?: { signal?: AbortSignal }): Promise<{
    success: boolean;
    data: any[];
    durationMs: number;
    readModel?: string;
    hasMore?: boolean;
    nextCursor?: string | null;
    truncated?: boolean;
  }> {
    const qp = new URLSearchParams();
    qp.set('driverId', params.driverId);
    if (params.periodType) qp.set('periodType', params.periodType);
    if (params.startDate) qp.set('startDate', params.startDate);
    if (params.endDate) qp.set('endDate', params.endDate);
    if (params.cursor) qp.set('cursor', params.cursor);
    if (params.mode) qp.set('mode', params.mode);

    const response = await fetchWithRetry(
      `${API_ENDPOINTS.financial}/ledger/driver-earnings-history?${qp.toString()}`,
      { headers: await requireAuthHeaders(null), signal: options?.signal }
    );
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Ledger earnings history failed: ${errText}`);
    }
    return response.json();
  },

  // Phase 6.3: Deprecated — repair-driver returns 410. Prefer ensureLedgerFromTripIds.
  async repairDriverLedger(
    driverId: string,
    tripIds?: string[],
    _force?: boolean,
  ): Promise<{ success: boolean; driverId: string; stats: any; durationMs: number }> {
    console.warn(
      '[Ledger] repairDriverLedger is deprecated; forwarding to ensureLedgerFromTripIds',
    );
    const ids = tripIds?.length
      ? tripIds
      : [];
    const result = await this.ensureLedgerFromTripIds(ids);
    return {
      success: result.success,
      driverId,
      stats: result.stats,
      durationMs: result.durationMs,
    };
  },

  /**
   * Repair Now / authenticated backfill — POST /ledger/ensure-from-trip-ids (session + RBAC).
   * Import pipelines use admin/driver clients → `/ledger/ensure-from-trip-ids/import`.
   */
  async ensureLedgerFromTripIds(
    tripIds: string[],
  ): Promise<{ success: boolean; stats: Record<string, number>; durationMs: number }> {
    const ids = [...new Set(tripIds.map((id) => String(id).trim()).filter(Boolean))];
    if (ids.length === 0) {
      return { success: true, stats: {}, durationMs: 0 };
    }
    const SLICE = 10_000;
    let durationMs = 0;
    const agg: Record<string, number> = {
      tripIdsRequested: 0,
      tripsLoaded: 0,
      skippedNoMoney: 0,
      ledgerRowsWritten: 0,
      unresolvedAfterGenerate: 0,
      errors: 0,
      forceDeleted: 0,
    };
    for (let i = 0; i < ids.length; i += SLICE) {
      const url = `${API_ENDPOINTS.fleetCore}/ledger/ensure-from-trip-ids`;
      const response = await fetchWithRetry(url, {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ tripIds: ids.slice(i, i + SLICE) }),
      });
      if (!response.ok) {
        const msg = await parseFinancialApiErrorBody(response);
        throw new Error(`Ledger ensure-from-trip-ids failed: ${msg}`);
      }
      const json = await response.json();
      durationMs += Number(json.durationMs) || 0;
      const st = json.stats || {};
      for (const key of Object.keys(agg)) {
        if (typeof st[key] === 'number') agg[key] += st[key];
      }
    }
    return { success: true, stats: agg, durationMs };
  },

  // Phase 2 Diagnostic: Cash field inspection for a driver's stored trips
  async getCashDiagnostic(driverId: string): Promise<any> {
    const response = await fetch(
      `${API_ENDPOINTS.financial}/ledger/cash-diagnostic/${driverId}`,
      {
        headers: await requireAuthHeaders(null),
      }
    );
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Cash diagnostic failed: ${errText}`);
    }
    return response.json();
  },

  // ─── Bulk Delete ─────────────────────────────────────────────────────

  async bulkDeletePreview(payload: {
    prefix: string;
    startDate?: string;
    endDate?: string;
    dateField?: string;
    driverId?: string;
    platform?: string;
    fields?: string[];
  }): Promise<{ items: any[]; totalCount: number }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/bulk-delete-preview`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || `Bulk delete preview failed (${response.status})`);
    }
    return response.json();
  },

  async bulkDeleteExecute(payload: {
    keys: string[];
    cleanupStorage?: boolean;
  }): Promise<{ success: boolean; deletedCount: number; filesDeletedCount: number }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.admin}/bulk-delete-execute`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || `Bulk delete execute failed (${response.status})`);
    }
    return response.json();
  },

  // ═══════════════════════════════════════════════════════════════════
  // Phase 1: Per-Driver Ledger Summary (for DriversPage migration)
  // ═══════════════════════════════════════════════════════════════════

  async getLedgerDriversSummary(date?: string): Promise<{
    success: boolean;
    data: Record<string, {
      lifetimeEarnings: number;
      monthlyEarnings: number;
      todayEarnings: number;
      lifetimeTripCount: number;
      monthlyTripCount: number;
      todayTripCount: number;
    }>;
    meta: {
      totalDrivers: number;
      totalEntriesProcessed: number;
      dateUsed: string;
      monthRange: string;
      skippedNoDriver: number;
      skippedBadDate: number;
      durationMs: number;
      readModel?: string;
    };
  }> {
    try {
      const params = new URLSearchParams();
      if (date) params.set('date', date);
      const qs = params.toString();
      const qp = qs ? `?${qs}` : '';
      // Phase 1: Use JWT for proper org scoping
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.financial}/ledger/drivers-summary${qp}`,
        { headers: await getHeaders(null, { requireAuth: true }) }
      );
      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Ledger drivers-summary failed: ${errText}`);
      }
      return response.json();
    } catch (err: any) {
      console.error('[API] getLedgerDriversSummary failed:', err.message || err);
      return {
        success: false,
        data: {},
        meta: {
          totalDrivers: 0,
          totalEntriesProcessed: 0,
          dateUsed: date || new Date().toISOString().split('T')[0],
          monthRange: '',
          skippedNoDriver: 0,
          skippedBadDate: 0,
          durationMs: 0,
        },
      };
    }
  },

  // ═══════════════════════════════════════════════════════════════════
  // Phase 3: Fleet-Wide Ledger Summary (for ExecutiveDashboard & FinancialsView)
  // ═══════════════════════════════════════════════════════════════════

  async getLedgerFleetSummary(params?: {
    days?: number;
    startDate?: string;
    endDate?: string;
  }): Promise<{
    success: boolean;
    data: {
      totalEarnings: number;
      totalTripCount: number;
      totalCashCollected: number;
      dailyTrend: Array<{ date: string; earnings: number; tripCount: number }>;
      topDrivers: Array<{ driverId: string; driverName: string; earnings: number; tripCount: number }>;
      platformBreakdown: Array<{ platform: string; earnings: number; tripCount: number }>;
      revenueByType: { fare: number; tip: number; promotion: number; other: number };
    };
    meta: {
      periodStart: string;
      periodEnd: string;
      totalEntriesProcessed: number;
      durationMs: number;
      readModel?: string;
    };
  }> {
    try {
      const qp = new URLSearchParams();
      if (params?.days) qp.set('days', String(params.days));
      if (params?.startDate) qp.set('startDate', params.startDate);
      if (params?.endDate) qp.set('endDate', params.endDate);
      const qs = qp.toString() ? `?${qp.toString()}` : '';
      const response = await fetchWithRetry(
        `${API_ENDPOINTS.financial}/ledger/fleet-summary${qs}`,
        { headers: await requireAuthHeaders(null) }
      );
      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Ledger fleet-summary failed: ${errText}`);
      }
      return response.json();
    } catch (err: any) {
      console.error('[API] getLedgerFleetSummary failed:', err.message || err);
      return {
        success: false,
        data: {
          totalEarnings: 0,
          totalTripCount: 0,
          totalCashCollected: 0,
          dailyTrend: [],
          topDrivers: [],
          platformBreakdown: [],
          revenueByType: { fare: 0, tip: 0, promotion: 0, other: 0 },
        },
        meta: {
          periodStart: '',
          periodEnd: '',
          totalEntriesProcessed: 0,
          durationMs: 0,
        },
      };
    }
  },

  // ========================================================================
  // Unverified Vendors API
  // ========================================================================

  async getUnverifiedVendors(status?: 'pending' | 'resolved'): Promise<{
    vendors: any[];
    summary: {
      total: number;
      pending: number;
      resolved: number;
      totalAmountAtRisk: number;
    };
  }> {
    const url = status 
      ? `${API_ENDPOINTS.fleetCore}/unverified-vendors?status=${status}`
      : `${API_ENDPOINTS.fleetCore}/unverified-vendors`;
    
    const response = await fetchWithRetry(url, {
      headers: await requireAuthHeaders(null)
    });
    
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Failed to fetch unverified vendors: ${errText}`);
    }
    
    return response.json();
  },

  async getUnverifiedVendorById(vendorId: string): Promise<{
    vendor: any;
    transactions: any[];
    drivers: any[];
    vehicles: any[];
    suggestedMatches: any[];
  }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/unverified-vendors/${vendorId}`,
      {
        headers: await requireAuthHeaders(null)
      }
    );
    
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Failed to fetch vendor details: ${errText}`);
    }
    
    return response.json();
  },

  async createUnverifiedVendor(data: {
    transactionId: string;
    vendorName: string;
    sourceType: 'no_gps' | 'unmatched_name' | 'manual_entry';
  }): Promise<{ success: boolean; vendor: any }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/unverified-vendors`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(data)
      }
    );
    
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Failed to create vendor: ${errText}`);
    }
    
    return response.json();
  },

  async bulkCreateUnverifiedVendors(transactions: Array<{
    id: string;
    vendor: string;
    sourceType: 'no_gps' | 'unmatched_name' | 'manual_entry';
  }>): Promise<{
    success: boolean;
    vendors: any[];
    summary: {
      processedTransactions: number;
      uniqueVendors: number;
    };
  }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/unverified-vendors/bulk`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ transactions })
      }
    );
    
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Failed to bulk create vendors: ${errText}`);
    }
    
    return response.json();
  },

  async resolveVendorToStation(
    vendorId: string,
    stationId: string,
    resolvedBy: string
  ): Promise<{
    success: boolean;
    vendor: any;
    station: any;
    updatedTransactions: any[];
    summary: {
      transactionsUpdated: number;
      totalAmount: number;
      resolvedAt: string;
    };
  }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/unverified-vendors/${vendorId}/resolve`,
      {
        method: 'PUT',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ stationId, resolvedBy })
      }
    );
    
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Failed to resolve vendor: ${errText}`);
    }
    
    return response.json();
  },

  async createStationFromVendor(
    vendorId: string,
    stationData: {
      name: string;
      brand?: string;
      address?: string;
      location?: { lat: number; lng: number };
      phone?: string;
      services?: string[];
    },
    resolvedBy: string
  ): Promise<{
    success: boolean;
    newStationCreated: boolean;
    vendor: any;
    station: any;
    updatedTransactions: any[];
    summary: {
      transactionsUpdated: number;
    };
  }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/unverified-vendors/${vendorId}/create-station`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ stationData, resolvedBy })
      }
    );
    
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Failed to create station: ${errText}`);
    }
    
    return response.json();
  },

  async rejectUnverifiedVendor(
    vendorId: string,
    rejectedBy: string,
    reason: string,
    action: 'flag' | 'dismiss' = 'flag'
  ): Promise<{
    success: boolean;
    vendor: any;
    updatedTransactions: any[];
    summary: {
      transactionsAffected: number;
      action: string;
      rejectedAt: string;
    };
  }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/unverified-vendors/${vendorId}`,
      {
        method: 'DELETE',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ rejectedBy, reason, action })
      }
    );
    
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Failed to reject vendor: ${errText}`);
    }
    
    return response.json();
  },

  // ========================================================================
  // Transaction-Level Resolution API (Individual Transaction Handling)
  // ========================================================================

  async resolveTransactionToStation(
    vendorId: string,
    transactionId: string,
    stationId: string
  ): Promise<{
    success: boolean;
    transaction: any;
    vendor: any;
    remainingTransactions: number;
  }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/unverified-vendors/${vendorId}/transactions/${transactionId}/resolve`,
      {
        method: 'PUT',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ stationId })
      }
    );
    
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Failed to resolve transaction: ${errText}`);
    }
    
    return response.json();
  },

  async createStationFromTransaction(
    vendorId: string,
    transactionId: string,
    stationData: {
      name: string;
      brand?: string;
      address?: string;
      city?: string;
      state?: string;
    }
  ): Promise<{
    success: boolean;
    station: any;
    transaction: any;
    vendor: any;
    remainingTransactions: number;
  }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/unverified-vendors/${vendorId}/transactions/${transactionId}/create-station`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(stationData)
      }
    );
    
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Failed to create station: ${errText}`);
    }
    
    return response.json();
  },

  async rejectTransaction(
    vendorId: string,
    transactionId: string,
    reason: string
  ): Promise<{
    success: boolean;
    transaction: any;
    vendor: any;
    remainingTransactions: number;
  }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/unverified-vendors/${vendorId}/transactions/${transactionId}`,
      {
        method: 'DELETE',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ reason })
      }
    );
    
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Failed to reject transaction: ${errText}`);
    }
    
    return response.json();
  },

  async searchStations(query: string): Promise<{ stations: any[] }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/stations/search?q=${encodeURIComponent(query)}`,
      {
        headers: await requireAuthHeaders(null)
      }
    );
    
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Failed to search stations: ${errText}`);
    }
    
    return response.json();
  },

  // Phase 8: Legacy Data Migration - Scan for orphaned transactions
  async scanLegacyTransactions(): Promise<{
    success: boolean;
    dryRun: boolean;
    preview: {
      totalOrphanedTransactions: number;
      totalOrphanedFuelLogs: number;
      reviewQueueCount: number;
      totalAmountAffected: number;
      transactions: any[];
    };
    message: string;
  }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/migrate-legacy-vendors`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ dryRun: true })
      }
    );
    
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Scan failed: ${errText}`);
    }
    
    return response.json();
  },

  // Phase 8: Process individual migration transaction
  async processMigrationTransaction(
    transactionId: string,
    action: 'create_vendor' | 'match_station' | 'skip' | 'reject',
    data?: {
      stationId?: string;
      vendorName?: string;
      resolvedBy?: string;
      reason?: string;
    }
  ): Promise<{
    success: boolean;
    action: string;
    message: string;
    vendor?: any;
    station?: any;
    transaction?: any;
  }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/process-migration-transaction`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ transactionId, action, data })
      }
    );
    
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Failed to process transaction: ${errText}`);
    }
    
    return response.json();
  },
};

/**
 * Fetches the configured fleet timezone from the server.
 * Falls back to 'America/Jamaica' if the request fails.
 */
export async function fetchFleetTimezone(): Promise<string> {
  try {
    const res = await fetch(
      `${getSupabaseFunctionsBaseUrl()}/fleet-core/fleet-timezone`,
      {
        headers: await requireAuthHeaders(null),
      },
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return data.timezone || 'America/Jamaica';
  } catch (e) {
    console.log('Failed to fetch fleet timezone, using default:', e);
    return 'America/Jamaica';
  }
}

/** P1.2: a hand-over row as the check-ins list returns it (only what the review card needs). */
export interface WeeklyCheckInRow {
  id: string;
  driverId: string;
  vehicleId: string;
  timestamp: string;
  photoUrl?: string;
  odometer: number | null;
  odometerPending?: boolean;
  reviewStatus?: string;
}

/** P1.2: one held hand-over or kit check (Fleet → Drivers). */
export interface HeldDriverWork {
  id: string;
  workType: 'handover' | 'kit_check' | 'manual_trip' | string;
  driverId: string;
  driverName: string | null;
  vehicleId: string | null;
  vehiclePlate: string | null;
  vehicleInCompany: boolean;
  capturedAt: string | null;
  reason: 'CLOSED_WEEK' | 'VEHICLE_NOT_YOURS_AT_CAPTURE' | 'MODULE_DISABLED' | 'REPORT_CLOSED';
  allowed: string[];
  status: string;
  summary: {
    odometer?: number | null;
    odometerPending?: boolean;
    photoUrl?: string | null;
    kitAllPresent?: boolean | null;
    kitMissingCount?: number;
    amount?: number | null;
    pickup?: string | null;
    dropoff?: string | null;
    distanceKm?: number | null;
    startedAt?: string | null;
    reportNo?: string | null;
    updateKind?: string | null;
    allPresent?: boolean;
    missingItemIds?: string[];
    note?: string | null;
  };
}

export interface HeldDriverToll {
  id: string;
  driverId: string;
  driverName: string | null;
  vehicleId: string | null;
  vehiclePlate: string | null;
  allowed: string[];
  capturedAt: string;
  reason: 'CLOSED_WEEK' | 'VEHICLE_NOT_YOURS_AT_CAPTURE' | 'MODULE_DISABLED' | 'REPORT_CLOSED' | 'AMOUNT_NOT_READ';
  status: 'needs_review' | 'resolved';
  decision: string | null;
  decisionReason: string | null;
  decidedAt: string | null;
  chargeId: string | null;
  toll: { occurredAt: string | null; amountMinor: number | null; plaza: string | null; receiptUrl: string | null; receiptNumber: string | null };
}

function heldTollErrorText(code: string): string {
  switch (code) {
    case 'REASON_REQUIRED':
      return 'Add a reason first.';
    case 'ALREADY_DECIDED':
      return 'Someone already decided this toll.';
    case 'BEING_DECIDED':
      return 'Someone else is deciding this toll right now. Refresh in a moment.';
    case 'CAR_NOT_IN_COMPANY':
      return 'That car is not in your company, so the toll can\'t go on it.';
    case 'ACTION_NOT_ALLOWED':
      return 'That choice isn\'t available for this toll.';
    case 'AMOUNT_REQUIRED':
      return 'Type the amount from the receipt photo first.';
    default:
      return 'Could not save your decision. Try again.';
  }
}
