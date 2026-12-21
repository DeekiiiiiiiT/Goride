/**
 * Sliced station API for the shared station screens.
 * Only methods used by StationDetailView, BulkAssignModal, PinCalibrationPanel and TransactionReviewWizard.
 */
import { API_ENDPOINTS } from '@roam/api-client';
import { requirePlatformAuthHeaders } from '../auth/platformAuthHeaders';

async function fetchWithRetry(
  url: string,
  options: RequestInit = {},
  retries = 1,
  backoff = 500,
): Promise<Response> {
  try {
    const response = await fetch(url, options);
    if (response.status >= 500 && retries > 0) {
      throw new Error(`Server error: ${response.status}`);
    }
    return response;
  } catch (err: unknown) {
    if ((err as { name?: string })?.name === 'AbortError') throw err;
    if (retries > 0) {
      await new Promise((resolve) => setTimeout(resolve, backoff));
      return fetchWithRetry(url, options, retries - 1, backoff * 2);
    }
    throw err;
  }
}

async function authHeaders(contentType: string | null = 'application/json') {
  return requirePlatformAuthHeaders(contentType);
}

export const stationOpsApi = {
  async syncMasterPin(
    id: string,
    payload: { lat: number; lng: number; transactionId: string },
  ) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/stations/${id}/sync-master-pin`, {
      method: 'PATCH',
      headers: await authHeaders(),
      body: JSON.stringify(payload),
    });
    if (!response.ok) throw new Error('Failed to sync master pin');
    return response.json();
  },

  async bulkAssignStation(entryIds: string[], stationId: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/admin/bulk-assign-station`, {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({ entryIds, stationId }),
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error((errorData as { error?: string }).error || 'Failed to bulk assign station');
    }
    return response.json();
  },

  async getStationProofOfWork(id: string) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/stations/${id}/proof-of-work`, {
      headers: await authHeaders(null),
    });
    if (!response.ok) throw new Error('Failed to fetch proof of work');
    return response.json();
  },

  async getPinCalibrationSuggestions() {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/admin/pin-calibration-suggestions`,
      { headers: await authHeaders(null) },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || 'Failed to fetch pin calibration suggestions');
    }
    return response.json() as Promise<{ success: boolean; suggestions: unknown[]; count: number }>;
  },

  async searchStations(query: string): Promise<{ stations: unknown[] }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fleetCore}/stations/search?q=${encodeURIComponent(query)}`,
      { headers: await authHeaders(null) },
    );
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Failed to search stations: ${errText}`);
    }
    return response.json();
  },

  async scanLegacyTransactions() {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/migrate-legacy-vendors`, {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({ dryRun: true }),
    });
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Scan failed: ${errText}`);
    }
    return response.json();
  },

  async processMigrationTransaction(
    transactionId: string,
    action: 'create_vendor' | 'match_station' | 'skip' | 'reject',
    data?: {
      stationId?: string;
      vendorName?: string;
      resolvedBy?: string;
      reason?: string;
    },
  ) {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/process-migration-transaction`, {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({ transactionId, action, data }),
    });
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Failed to process transaction: ${errText}`);
    }
    return response.json();
  },

  /** Vehicles for fuel-type breakdown in StationDetailView. */
  async getVehiclesPage(opts?: { limit?: number; offset?: number }) {
    const limit = opts?.limit ?? 500;
    const offset = opts?.offset ?? 0;
    const qs = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/vehicles?${qs}`, {
      headers: await authHeaders(null),
    });
    if (!response.ok) throw new Error('Failed to fetch vehicles');
    return response.json();
  },

  async getVehicles() {
    const pageSize = 500;
    const maxPages = 40;
    const vehicles: any[] = [];
    for (let i = 0; i < maxPages; i++) {
      const page = await this.getVehiclesPage({ limit: pageSize, offset: i * pageSize });
      const rows = Array.isArray(page) ? page : [];
      vehicles.push(...rows);
      if (rows.length < pageSize) return vehicles;
    }
    return vehicles;
  },
};

/** Alias matching fleet screens that import `{ api }`. */
export const api = stationOpsApi;
