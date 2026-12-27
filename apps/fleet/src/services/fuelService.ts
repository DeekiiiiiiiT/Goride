import { projectId } from '../utils/supabase/info';
import { requireAuthHeaders } from '../utils/authHeaders';
import { FuelCard, FuelEntry, FuelEntryCorrection, MileageAdjustment, FuelScenario, JaaProgram } from '../types/fuel';
import { FinancialTransaction } from '../types/data';
import { API_ENDPOINTS } from './apiConfig';
import { announceReconWeekSave, noteReconWeekResponse, withReconWeekHeader } from './reconWeekContext';
import { catalogGet, catalogPages } from '@roam/api-client';
import { settlementService } from './settlementService';
import { throwIfCatalogGateBlocked } from './api';
import { currentFuelListWindow, trailingDaysWindow, FUEL_ALERTS_TRAILING_DAYS } from '../utils/fuelWeekPeriod';
import { resolveFuelUsageCategory } from '../utils/fuelUsageCategory';
import { buildRematchApplyPairs } from '../utils/jaaGasCardRematch';
import {
  countSealedMatchRefusals,
} from '../../../../packages/roam-shared/src/fuel/jaaMatchSeal';
import { toast } from 'sonner';

async function fetchWithRetry(url: string, options: RequestInit = {}, retries = 3, backoff = 500): Promise<Response> {
  // WRA-27 / WRA-69: apply server version before announcing save so the week page watches from the right baseline.
  const week = withReconWeekHeader(url, options);
  const response = await fetchWithRetryInner(url, week.options, retries, backoff);
  await noteReconWeekResponse(week.sent, response, url, options.method);
  announceReconWeekSave(url, options.method, response.ok);
  return response;
}

async function fetchWithRetryInner(url: string, options: RequestInit = {}, retries = 3, backoff = 500): Promise<Response> {
  try {
    const response = await fetch(url, options);
    if (response.status >= 500 && retries > 0) {
        throw new Error(`Server error: ${response.status}`);
    }
    return response;
  } catch (err) {
    if (retries > 0) {
      await new Promise(resolve => setTimeout(resolve, backoff));
      return fetchWithRetryInner(url, options, retries - 1, backoff * 2);
    }
    throw err;
  }
}


export interface FuelWeekTotals {
  fills: number;
  amount: number;
  liters: number;
  fullTanks: number;
  topUps: number;
  needsLook: number;
  gasCard: number;
  driverCash: number;
  companyPaid: number;
  ownMoney: number;
}

/** The heal run in progress, shared by every caller (see ensurePostedEntries). */
let ensurePostedInFlight: Promise<{ healed: number; blocked: number }> | null = null;

export const fuelService = {
  // --- Fuel Cards ---
  /** Fuel log photos-first S2: drivers whose phones still hold fills, oldest first. */
  async getPhoneOutbox(): Promise<{
    drivers: Array<{
      driverId: string;
      driverName: string | null;
      vehicleId: string | null;
      pendingCount: number;
      oldestPendingAt: string | null;
      lastSeenAt: string | null;
      appVersion: string | null;
      lastError: string | null;
      phones: number;
    }>;
    totalPending: number;
  }> {
    const response = await fetch(`${API_ENDPOINTS.fuel}/fuel/phone-outbox`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) throw new Error('Could not load waiting phones');
    return response.json();
  },

  /** Fuel log photos-first: Review Queue "Save numbers" on a fill from a driver's phone. */
  async saveFillNumbers(transactionId: string, body: { total: number; liters: number; odometer?: number }): Promise<FinancialTransaction> {
    const response = await fetch(
      `${API_ENDPOINTS.fuel}/fuel/fill/${encodeURIComponent(transactionId)}/numbers`,
      { method: 'POST', headers: await requireAuthHeaders(), body: JSON.stringify(body) },
    );
    const json = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(String((json as { error?: string }).error || 'Could not save the numbers'));
    return (json as { data: FinancialTransaction }).data;
  },

  async getFuelCards(): Promise<FuelCard[]> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-cards`, {
      headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to fetch fuel cards");
    return response.json();
  },

  async saveFuelCard(card: FuelCard): Promise<FuelCard> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-cards`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(card)
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || "Failed to save fuel card");
    }
    const result = await response.json();
    return result.data || result;
  },

  async deleteFuelCard(id: string): Promise<void> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-cards/${id}`, {
      method: 'DELETE',
      headers: await requireAuthHeaders(null)
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || "Failed to delete fuel card");
    }
  },

  async getJaaPrograms(): Promise<JaaProgram[]> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/jaa-programs`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) throw new Error("Failed to fetch JAA programs");
    return response.json();
  },

  async saveJaaProgram(program: Partial<JaaProgram>): Promise<JaaProgram> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/jaa-programs`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(program),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || "Failed to save JAA program");
    }
    const result = await response.json();
    return result.data || result;
  },

  // --- Fuel Entries ---
  async getFuelAmountSum(options: { startDate: string; endDate: string }): Promise<number> {
    const query = new URLSearchParams();
    query.set('sumOnly', '1');
    query.set('startDate', options.startDate);
    query.set('endDate', options.endDate);
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-entries?${query.toString()}`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) throw new Error('Failed to total fuel fills');
    const body = await response.json();
    return Number(body?.sum) || 0;
  },

  /** Ledgers › Fuel: week totals for the current filters, added up by the database. */
  async getFuelWeekTotals(options: {
    startDate: string;
    endDate: string;
    search?: string;
    paymentSource?: string;
    entryMode?: string;
    type?: string;
    auditStatus?: string;
    driverId?: string;
    vehicleId?: string;
  }): Promise<FuelWeekTotals> {
    const query = new URLSearchParams();
    query.set('totalsOnly', '1');
    query.set('startDate', options.startDate);
    query.set('endDate', options.endDate);
    for (const k of ['search', 'paymentSource', 'entryMode', 'type', 'auditStatus', 'driverId', 'vehicleId'] as const) {
      const v = options[k];
      if (v) query.set(k, v);
    }
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-entries?${query.toString()}`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) throw new Error('Could not add up the fill-ups');
    const body = await response.json();
    // An older server ignores totalsOnly and sends the list back: never show that as totals.
    if (!body || Array.isArray(body) || typeof body.fills !== 'number') throw new Error('Could not add up the fill-ups');
    return body as FuelWeekTotals;
  },

  async getFuelEntries(options?: {
    limit?: number;
    offset?: number;
    startDate?: string;
    endDate?: string;
    search?: string;
    paymentSource?: string;
    entryMode?: string;
    type?: string;
    auditStatus?: string;
    driverId?: string;
    vehicleId?: string;
    organizationId?: string;
    sortKey?: string;
    sortDir?: 'asc' | 'desc';
    /** Keyset paging (newest first, sortKey date desc): rows after this fill. */
    cursorDate?: string;
    cursorId?: string;
    /** Server-stamped service line filter. */
    serviceLine?: 'all' | 'rideshare' | 'rush_delivery' | 'unattributed';
  }): Promise<FuelEntry[]> {
    const fallback = currentFuelListWindow();
    const startDate = options?.startDate || fallback.startDate;
    const endDate = options?.endDate || fallback.endDate;
    const query = new URLSearchParams();
    query.append("limit", String(options?.limit || 500));
    query.append("offset", String(options?.offset ?? 0));
    query.append("startDate", startDate);
    query.append("endDate", endDate);
    if (options?.search) query.append("search", options.search);
    if (options?.paymentSource) query.append("paymentSource", options.paymentSource);
    if (options?.entryMode) query.append("entryMode", options.entryMode);
    if (options?.type) query.append("type", options.type);
    if (options?.auditStatus) query.append("auditStatus", options.auditStatus);
    if (options?.driverId) query.append("driverId", options.driverId);
    if (options?.vehicleId) query.append("vehicleId", options.vehicleId);
    if (options?.organizationId) query.append("organizationId", options.organizationId);
    if (options?.sortKey) query.append("sortKey", options.sortKey);
    if (options?.sortDir) query.append("sortDir", options.sortDir);
    if (options?.cursorDate && options?.cursorId) {
      query.append("cursorDate", options.cursorDate);
      query.append("cursorId", options.cursorId);
    }
    if (options?.serviceLine && options.serviceLine !== 'all') {
      query.append("serviceLine", options.serviceLine);
    }
    // V-01: ledger needs filtered total in body
    query.append("shape", "envelope");

    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-entries?${query.toString()}`, {
      headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to fetch fuel entries");
    const { unwrapFuelEntriesPayload } = await import('@roam/fuel-core');
    const totalHeader = response.headers.get('X-Total-Count');
    const payload = await response.json();
    return unwrapFuelEntriesPayload<FuelEntry>(payload, totalHeader);
  },

  /**
   * Page through fuel-entries until the date window is fully loaded.
   * Safety ceiling: 40 pages × 1500 = 60k rows — throws if exceeded.
   */
  async getAllFuelEntriesInRange(options: {
    startDate: string;
    endDate: string;
    pageSize?: number;
    maxPages?: number;
    serviceLine?: 'all' | 'rideshare' | 'rush_delivery' | 'unattributed';
  }): Promise<FuelEntry[]> {
    const pageSize = options.pageSize ?? 1500;
    const maxPages = options.maxPages ?? 40;
    const accumulated: FuelEntry[] = [];
    let totalCount: number | undefined;
    for (let page = 0; page < maxPages; page++) {
      const batch = await this.getFuelEntries({
        limit: pageSize,
        offset: page * pageSize,
        startDate: options.startDate,
        endDate: options.endDate,
        serviceLine: options.serviceLine,
      });
      if (typeof (batch as any).totalCount === 'number') {
        totalCount = (batch as any).totalCount;
      }
      if (!Array.isArray(batch) || batch.length === 0) break;
      accumulated.push(...batch);
      if (totalCount != null && accumulated.length >= totalCount) break;
      if (batch.length < pageSize) break;
    }
    if (
      totalCount != null &&
      accumulated.length < totalCount &&
      accumulated.length >= pageSize * maxPages
    ) {
      const err = new Error(
        `Fuel entries safety ceiling: loaded ${accumulated.length} of ${totalCount}. Narrow the period.`,
      );
      (err as any).partialCount = accumulated.length;
      (err as any).totalCount = totalCount;
      throw err;
    }
    if (totalCount != null) {
      (accumulated as any).totalCount = totalCount;
    }
    return accumulated;
  },

  /**
   * Lightweight per-line totals for the date window (S3).
   * Uses limit=1 + X-Total-Count / envelope total — never understates badges.
   */
  async getFuelEntryLineCounts(options: {
    startDate: string;
    endDate: string;
  }): Promise<{
    all: number;
    rideshare: number;
    rush_delivery: number;
    unattributed: number;
  }> {
    const lines = ['all', 'rideshare', 'rush_delivery', 'unattributed'] as const;
    const results = await Promise.all(
      lines.map(async (serviceLine) => {
        const batch = await this.getFuelEntries({
          startDate: options.startDate,
          endDate: options.endDate,
          limit: 1,
          offset: 0,
          serviceLine: serviceLine === 'all' ? undefined : serviceLine,
        });
        const withTotal = batch as FuelEntry[] & { totalCount?: number };
        const total =
          typeof withTotal.totalCount === 'number'
            ? withTotal.totalCount
            : Array.isArray(batch)
              ? batch.length
              : 0;
        return [serviceLine, total] as const;
      }),
    );
    const map = Object.fromEntries(results) as Record<(typeof lines)[number], number>;
    return {
      all: map.all ?? 0,
      rideshare: map.rideshare ?? 0,
      rush_delivery: map.rush_delivery ?? 0,
      unattributed: map.unattributed ?? 0,
    };
  },

  /** Sticky T1 explicit service line (Review Queue / bulk). */
  async setFuelEntriesServiceLine(
    ids: string[],
    serviceLine: 'rideshare' | 'rush_delivery',
  ): Promise<{ updated: number; missing: string[] }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-entries/set-service-line`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({ ids, serviceLine }),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to set service line');
    }
    return response.json();
  },

  /** Append-only correction history for a sealed fuel entry (reason + field diffs). */
  async getFuelEntryCorrections(id: string): Promise<FuelEntryCorrection[]> {
    const enc = encodeURIComponent(id);
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-entries/${enc}/corrections`, {
      headers: await requireAuthHeaders(null),
    });
    if (!response.ok) return [];
    const data = await response.json().catch(() => ({}));
    return Array.isArray(data?.corrections) ? data.corrections : [];
  },

  /**
   * Thin paged wrapper over getAllFuelEntriesInRange for callers that page the
   * fuel log (FuelManagement). Loads the full date window under the safety ceiling.
   */
  async getFuelEntriesPaged(options: {
    startDate: string;
    endDate: string;
    pageSize?: number;
    maxPages?: number;
  }): Promise<FuelEntry[]> {
    return this.getAllFuelEntriesInRange(options);
  },

  async getFuelEntry(id: string): Promise<FuelEntry | null> {
    const enc = encodeURIComponent(id);
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-entries/${enc}`, {
      headers: await requireAuthHeaders(null)
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("Failed to fetch fuel entry");
    return response.json();
  },

  async getFuelActivityBounds(): Promise<{ minDate: string | null }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-entries/activity-bounds`, {
      headers: await requireAuthHeaders(null)
    });
    if (!response.ok) return { minDate: null };
    const data = await response.json().catch(() => ({}));
    const minDate = typeof data?.minDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.minDate)
      ? data.minDate
      : null;
    return { minDate };
  },

  /**
   * Heal Approved fuel expenses missing fuel_entry (Posted guarantee).
   * One run at a time: the page, the awaiting-statement panel and actions all call this, and two
   * runs at once each created the same missing log line (25 Nov: every 5179KZ row made twice).
   * Single try (no automatic re-send) for the same reason; the next refresh runs it again.
   */
  ensurePostedEntries(limit = 40): Promise<{ healed: number; blocked: number }> {
    if (ensurePostedInFlight) return ensurePostedInFlight;
    ensurePostedInFlight = (async () => {
      try {
        const response = await fetch(`${API_ENDPOINTS.fuel}/fuel/ensure-posted-entries`, {
          method: 'POST',
          headers: await requireAuthHeaders(),
          body: JSON.stringify({ limit }),
        });
        if (!response.ok) {
          console.warn('[FuelService] ensurePostedEntries failed', response.status);
          return { healed: 0, blocked: 0 };
        }
        const result = await response.json().catch(() => ({}));
        return { healed: Number(result.healed) || 0, blocked: Number(result.blocked) || 0 };
      } finally {
        ensurePostedInFlight = null;
      }
    })();
    return ensurePostedInFlight;
  },

  async saveFuelEntry(entry: FuelEntry): Promise<FuelEntry> {
    // Phase 2: Staged Reconciliation - Default to Pending for new or legacy logs
    if (!entry.reconciliationStatus) {
        entry.reconciliationStatus = 'Pending';
    }
    // N-18: stamp usageCategory so Phase 4 server_entries can become authority.
    const usageCategory = resolveFuelUsageCategory(entry);
    if (usageCategory) entry.usageCategory = usageCategory;

    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-entries`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(entry)
    });
    if (!response.ok) {
      await throwIfCatalogGateBlocked(response, "Cannot save fuel entry — vehicle is pending catalog approval");
      const errorBody = await response.json().catch(() => ({} as Record<string, unknown>));
      console.error('[FuelService] Save fuel entry failed:', response.status, errorBody);
      const err = new Error(
        String(errorBody.error || errorBody.message || `Failed to save fuel entry (${response.status})`),
      ) as Error & { code?: string; status?: number; conflictingEntryId?: string };
      err.code = typeof errorBody.code === 'string' ? errorBody.code : undefined;
      err.status = response.status;
      if (typeof errorBody.conflictingEntryId === 'string') {
        err.conflictingEntryId = errorBody.conflictingEntryId;
      }
      throw err;
    }
    const result = await response.json();
    // If the server gate-held the entry (no GPS + no manual station override),
    // return the original entry with gateHeld flag so the UI can handle it
    if (result.gateHeld) {
      return { ...entry, gateHeld: true, learntLocationId: result.learntLocationId } as FuelEntry & {
        gateHeld?: boolean;
        learntLocationId?: string;
      };
    }
    // Soft-dedup reuses an existing row — callers must not toast "created"
    if (result.softDuplicateOf) {
      const soft = {
        ...(result.data || result),
        softDuplicateOf: String(result.softDuplicateOf),
      } as FuelEntry & { softDuplicateOf?: string };
      await this.rematchGasCardLogAfterSave(soft).catch((err) => {
        console.warn('[FuelService] Late JAA rematch after soft-dup failed', err);
      });
      return soft;
    }
    const saved = (result.data || result) as FuelEntry;
    await this.rematchGasCardLogAfterSave(saved).catch((err) => {
      console.warn('[FuelService] Late JAA rematch after save failed', err);
    });
    return saved;
  },

  /**
   * After a gas-card ops log is saved, try to link open Unmatched statement rows
   * (CSV may have landed earlier). Failures are non-fatal — save already succeeded.
   * Sealed-week refusals are soft: toast + skip, never undo the save (V10).
   */
  async rematchGasCardLogAfterSave(saved: FuelEntry): Promise<number> {
    const [existing, inventory] = await Promise.all([
      this.getFuelEntries({
        ...trailingDaysWindow(FUEL_ALERTS_TRAILING_DAYS),
        limit: 500,
        vehicleId: saved.vehicleId || undefined,
      }),
      this.getFuelCards().catch(() => [] as FuelCard[]),
    ]);
    const toApply = buildRematchApplyPairs(saved, existing, inventory);
    if (toApply.length === 0) return 0;
    try {
      const applied = await this.applyJaaFuelMatches(toApply);
      const sealed = countSealedMatchRefusals(applied.results || []);
      if (sealed > 0) {
        toast.warning('Week is closed — rematch skipped');
        console.warn('[FuelService] Late JAA rematch skipped sealed week', {
          sealed,
          savedId: saved.id,
        });
      }
      return (applied.results || []).filter((r) => r.ok !== false).length;
    } catch (err) {
      console.warn('[FuelService] Late JAA rematch after save failed', err);
      return 0;
    }
  },

  /** Atomic Gas Card + Cash — one pump stop, two ledger rows (server stamps invariants). */
  async saveSplitFill(args: {
    fillGroupId: string;
    cashTransaction: Record<string, unknown>;
    cardFuelEntry: Record<string, unknown>;
  }): Promise<{
    fillGroupId: string;
    cashTransactionId: string;
    cardFuelEntryId: string;
    cashTransaction: Record<string, unknown>;
    cardFuelEntry: Record<string, unknown>;
    idempotent?: boolean;
  }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel/split-fill`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(args),
    });
    if (!response.ok) {
      await throwIfCatalogGateBlocked(response, 'Cannot save split fuel fill — vehicle is pending catalog approval');
      const errorBody = await response.json().catch(() => ({} as Record<string, unknown>));
      console.error('[FuelService] Save split fill failed:', response.status, errorBody);
      const err = new Error(
        String(errorBody.message || errorBody.error || `Failed to save split fill (${response.status})`),
      ) as Error & { code?: string; status?: number };
      err.code = typeof errorBody.code === 'string' ? errorBody.code : undefined;
      err.status = response.status;
      throw err;
    }
    const result = await response.json();
    return result.data || result;
  },

  /** Set split cash on the server. Fresh rows under 14 days are refused. */
  async resolveSplitFillCash(args: {
    fillGroupId: string;
    action: 'accept_derived' | 'enter_cash' | 'void';
    cashAmount?: number;
    reason?: string;
  }): Promise<{
    cashTransaction: Record<string, unknown>;
    fuelEntries: Record<string, unknown>[];
  }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/fuel/split-fill/${encodeURIComponent(args.fillGroupId)}/resolve`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({
          action: args.action,
          cashAmount: args.cashAmount,
          reason: args.reason,
        }),
      },
    );
    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({} as Record<string, unknown>));
      const err = new Error(
        String(errorBody.error || errorBody.message || `Failed to resolve split cash (${response.status})`),
      ) as Error & { code?: string; status?: number };
      err.code = typeof errorBody.code === 'string' ? errorBody.code : undefined;
      err.status = response.status;
      throw err;
    }
    const result = await response.json();
    return result.data || result;
  },

  /** Persist JAA↔driver links server-side (also auto GOD-station attach when merchant unique). */
  async applyJaaFuelMatches(pairs: unknown[]): Promise<{
    success: boolean;
    results: Array<{
      ok?: boolean;
      code?: string;
      error?: string;
      statementId?: string;
      driverId?: string;
      stationHeal?: { attached?: boolean };
    }>;
  }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/jaa/apply-matches`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({ pairs }),
    });
    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      throw new Error(errorBody.error || 'Failed to apply JAA fuel matches');
    }
    return response.json();
  },

  async adoptJaaStatement(input: {
    statementId: string;
    reason: string;
    driverId?: string;
    vehicleId?: string;
    odometer?: number | null;
    stationMode?: 'jaa_text' | 'verified';
    matchedStationId?: string | null;
    stationName?: string | null;
    stationAddress?: string | null;
  }): Promise<{ success: boolean; statementId?: string; driverEntryId?: string }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/jaa/adopt-statement`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(input),
    });
    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      throw new Error(errorBody.error || 'Failed to adopt statement');
    }
    return response.json();
  },

  /** Which Roam station a gas card fill was at. `remembered`: the card's name for it is known from now on. */
  async chooseFillStation(input: { entryId: string; stationId: string }): Promise<{ success: boolean; remembered: boolean }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/jaa/choose-station`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(input),
    });
    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      throw new Error(errorBody.error || "The station didn't save. Try again.");
    }
    return response.json();
  },

  async linkJaaStatement(input: {
    statementId: string;
    driverEntryId: string;
    reason: string;
  }): Promise<{ success: boolean }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/jaa/link-statement`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(input),
    });
    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      throw new Error(errorBody.error || 'Failed to link statement');
    }
    return response.json();
  },

  async dismissJaaStatement(input: {
    statementId: string;
    reason: string;
  }): Promise<{ success: boolean }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/jaa/dismiss-statement`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(input),
    });
    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      throw new Error(errorBody.error || 'Failed to dismiss statement');
    }
    return response.json();
  },

  async requestDriverLogForJaaStatement(input: {
    statementId: string;
    message?: string;
  }): Promise<{ success: boolean }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/jaa/request-driver-log`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(input),
    });
    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      throw new Error(errorBody.error || 'Failed to request driver log');
    }
    return response.json();
  },

  /** Alias for ImportsPage fuel statement persistence */
  createFuelEntry(entry: FuelEntry): Promise<FuelEntry> {
    return this.saveFuelEntry(entry);
  },

  async deleteFuelEntry(id: string, reason?: string): Promise<void> {
    const enc = encodeURIComponent(id);
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-entries/${enc}`, {
      method: 'DELETE',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({ reason: reason || '' }),
    });
    if (!response.ok) {
      // The server says why a fill can't be deleted (driver app, statement, closed week).
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      throw new Error(body?.error || 'Failed to delete fuel entry');
    }
  },

  // --- Mileage Adjustments ---
  async getMileageAdjustments(): Promise<MileageAdjustment[]> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/mileage-adjustments`, {
      headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to fetch mileage adjustments");
    return response.json();
  },

  async saveMileageAdjustment(adj: MileageAdjustment): Promise<MileageAdjustment> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/mileage-adjustments`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(adj)
    });
    if (!response.ok) throw new Error("Failed to save mileage adjustment");
    const result = await response.json();
    return result.data || result;
  },

  async deleteMileageAdjustment(id: string): Promise<void> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/mileage-adjustments/${id}`, {
      method: 'DELETE',
      headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to delete mileage adjustment");
  },

  // --- Fuel Scenarios ---
  async getFuelScenarios(): Promise<FuelScenario[]> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/scenarios`, {
      headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to fetch fuel scenarios");
    return response.json();
  },

  async saveFuelScenario(scenario: FuelScenario): Promise<FuelScenario> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/scenarios`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(scenario)
    });
    if (!response.ok) {
      // Surface the server's actual validation message (e.g. "Personal Usage
      // must be a number between 0 and 100") instead of a generic string —
      // otherwise server-side validation failures are indistinguishable from
      // network errors in the UI.
      const errBody = await response.json().catch(() => null);
      throw new Error(errBody?.error || "Failed to save fuel scenario");
    }
    const result = await response.json();
    return result.data || result;
  },

  async deleteFuelScenario(id: string): Promise<void> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/scenarios/${id}`, {
      method: 'DELETE',
      headers: await requireAuthHeaders(null)
    });
    if (!response.ok) {
      const errBody = await response.json().catch(() => null);
      throw new Error(errBody?.error || "Failed to delete fuel scenario");
    }
  },

  // --- Phase 4: Finalization & Ledger ---
  async finalizeReconciliation(reports: any[]): Promise<void> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/reconciliation/finalize`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({ reports })
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || "Failed to finalize reconciliation");
    }
  },

  // --- Synchronization Helpers (Phase 1) ---
  async getLinkedTransaction(transactionId: string): Promise<any | null> {
    if (!transactionId) return null;
    try {
      // We import api dynamically or use fetch to avoid circular dependency
      const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/../financial-operations/transactions/${transactionId}`, {
        headers: await requireAuthHeaders(null)
      });
      if (!response.ok) return null;
      return response.json();
    } catch (e) {
      console.error("Error fetching linked transaction:", e);
      return null;
    }
  },

  // --- Gas Stations ---
  async getStations(opts?: {
    limit?: number;
    offset?: number;
    fields?: 'list' | 'full';
  }): Promise<any[]> {
    const limit = opts?.limit ?? 500;
    const offset = opts?.offset ?? 0;
    const page = await catalogGet<{ stations: unknown[] }>(
      'fleet',
      `/v1/stations?limit=${limit}&offset=${offset}`,
    );
    return page.stations || [];
  },

  /** Page through the station catalogue (never request an unbounded dump). */
  async getAllStations(): Promise<any[]> {
    return catalogPages('fleet', '/v1/stations', 'stations');
  },

  async checkStationDuplicate(plusCode: string, lat: number, lng: number, excludeId?: string, category?: string): Promise<any> {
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

  async saveStation(station: any): Promise<any> {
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
    const result = await response.json();
    // Return full result when it includes cleanup metadata, otherwise just station data
    if (result.autoCleanedLearnt !== undefined) {
      return result;
    }
    return result.data || result;
  },

  async deleteStation(id: string): Promise<void> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/stations/${id}`, {
      method: 'DELETE',
      headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to delete station");
  },

  // --- Demote Station & Cascade ---
  // Demotes a verified station to unverified, unlinks all fuel entries, and creates
  // a learnt location for re-matching via the admin's normal workflow.
  async demoteStation(stationId: string): Promise<{
    success: boolean;
    stationName: string;
    unlinkedEntries: number;
    learntLocationId: string | null;
    message: string;
  }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/stations/demote`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({ stationId })
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to demote station');
    }
    return response.json();
  },

  // --- One-Time Migration: Patch station statuses ---
  async migrateStationStatuses(): Promise<{ patchedCount: number; totalStations: number }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/stations/migrate-status`, {
      method: 'POST',
      headers: await requireAuthHeaders()
    });
    if (!response.ok) throw new Error("Failed to run station status migration");
    return response.json();
  },

  async getMigrationFlag(key: string): Promise<{ done: boolean }> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/migrations/${encodeURIComponent(key)}`,
      { headers: await requireAuthHeaders(null) },
    );
    if (!response.ok) return { done: false };
    return response.json();
  },

  async setMigrationFlag(key: string): Promise<void> {
    const response = await fetchWithRetry(
      `${API_ENDPOINTS.fuel}/migrations/${encodeURIComponent(key)}`,
      {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ done: true }),
      },
    );
    if (!response.ok) throw new Error('Failed to set migration flag');
  },

  async getParentCompanies(): Promise<any[]> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/parent-companies`, {
      headers: await requireAuthHeaders(null)
    });
    if (!response.ok) throw new Error("Failed to fetch parent companies");
    return response.json();
  },

  async geocodeAddress(address: string): Promise<{ lat: number; lng: number; formattedAddress?: string; city?: string; parish?: string }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/geo/geocode`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({ address })
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Geocoding failed");
    }
    return response.json();
  },

  async reverseGeocode(lat: number, lng: number): Promise<{ formattedAddress: string; streetAddress: string; city: string; parish: string; country: string; lat: number; lng: number }> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/geo/reverse-geocode`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify({ lat, lng })
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Reverse geocoding failed");
    }
    return response.json();
  },

  async saveParentCompanies(companies: any[]): Promise<void> {
    const response = await fetchWithRetry(`${API_ENDPOINTS.fuel}/parent-companies`, {
      method: 'POST',
      headers: await requireAuthHeaders(),
      body: JSON.stringify(companies)
    });
    if (!response.ok) throw new Error("Failed to save parent companies");
  },

  /**
   * Generates a cleanup map for a fuel entry, identifying all linked ledger records
   * that must be removed to maintain system integrity.
   */
  async getCleanupMap(entryId: string): Promise<{ entry: FuelEntry | null, relatedTransactions: FinancialTransaction[] }> {
    try {
      const entry = await this.getFuelEntry(entryId);
      
      if (!entry) {
        return { entry: null, relatedTransactions: [] };
      }

      const relatedTransactions = await settlementService.getRelatedTransactions(entry);
      return { entry, relatedTransactions };
    } catch (error) {
      console.error("[FuelService] Failed to generate cleanup map:", error);
      return { entry: null, relatedTransactions: [] };
    }
  },

};