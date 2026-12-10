/**
 * Business Finance Overview — one query per card (review BF-05).
 * Keys use only the dates + company + scope, so a re-render never reloads.
 * Totals come from the server (fleet-ops /business-finance/summary); the app
 * never adds up ledger rows.
 */
import { useQuery } from '@tanstack/react-query';
import { isIndriveWalletShort, type BusinessFinanceSummary } from '@roam/finance-core';
import { useAuth } from '../../auth/AuthContext';
import { useServiceLineScopeParam } from '../../../hooks/useServiceLineScopeParam';
import { requireAuthHeaders } from '../../../utils/authHeaders';
import { API_ENDPOINTS } from '../../../services/apiConfig';
import { api } from '../../../services/api';
import { expenseHubService } from '../../../services/expenseHubService';
import { bankCardsService } from '../../../services/bankCardsService';
import { fetchTollV2Weeks } from '../../fleet-financials/recon/tolls-v2/useTollV2Weeks';
import { fleetBankDisplayStatus, mergeBankReceiveConfirms } from '../../../utils/fleetBankReceive';
import { fetchOwedToOwner } from '../owedToOwner';

const STALE = 60_000;

export async function fetchBusinessFinanceSummary(
  from: string,
  to: string,
  scope?: string,
): Promise<BusinessFinanceSummary> {
  const qs = new URLSearchParams({ from, to });
  if (scope && scope !== 'all') qs.set('scope', scope);
  const res = await fetch(`${API_ENDPOINTS.fleetOps}/business-finance/summary?${qs}`, {
    headers: await requireAuthHeaders(null),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json?.data) throw new Error(json?.error || `Business Finance failed (${res.status})`);
  return json.data as BusinessFinanceSummary;
}

function useKeyBase(from: string, to: string) {
  const { organizationId } = useAuth();
  const { serviceLineParam } = useServiceLineScopeParam();
  return { organizationId, scope: serviceLineParam, key: [from, to, organizationId || null, serviceLineParam || 'all'] };
}

export function useFinanceSummary(from: string, to: string) {
  const { scope, key } = useKeyBase(from, to);
  return useQuery({
    queryKey: ['bf-summary', ...key],
    queryFn: () => fetchBusinessFinanceSummary(from, to, scope),
    enabled: Boolean(from && to),
    staleTime: STALE,
  });
}

/** Weeks in range whose bank deposit has no statement yet (Bank Deposits page). */
export function useBankWaiting(from: string, to: string, summary: BusinessFinanceSummary | undefined) {
  const { organizationId, key } = useKeyBase(from, to);
  return useQuery({
    queryKey: ['bf-bank-waiting', ...key, (summary?.bankWeeks || []).map((w) => `${w.weekStartYmd}:${w.expected}:${w.platform}`).join('|')],
    enabled: Boolean(summary),
    staleTime: STALE,
    queryFn: async () => {
      const confirms = (await api.getFleetBankConfirms()).data || [];
      const rows = mergeBankReceiveConfirms(summary?.bankWeeks || [], confirms, organizationId);
      return rows
        .filter((r) => fleetBankDisplayStatus(r) === 'needs_statement')
        .map((r) => r.weekStartYmd)
        .sort();
    },
  });
}

/** Card and bank payments in range not in the books yet (Bank & Cards, To review). */
export function useCardsToReview(from: string, to: string) {
  const { key } = useKeyBase(from, to);
  return useQuery({
    queryKey: ['bf-cards-to-review', ...key],
    enabled: Boolean(from && to),
    staleTime: STALE,
    queryFn: async () => {
      const s = (await bankCardsService.summary(from, to)).data;
      return { count: Number(s.counts?.to_review) || 0, amount: Number(s.toReviewAmount) || 0 };
    },
  });
}

/** Fuel fills missing from the books (Fuel page health). */
export function useFuelMissing() {
  const { key } = useKeyBase('', '');
  return useQuery({
    queryKey: ['bf-fuel-missing', key[2]],
    staleTime: STALE,
    queryFn: async () => {
      const h = await api.getFuelReconciliationPeriodsHealth();
      return Math.max(0, Number(h?.totals?.missingCanonicalExpenseCount) || 0);
    },
  });
}

/** Failed checks from last night's toll run (Toll Health). No access → 0. */
export function useTollFlags() {
  const { key } = useKeyBase('', '');
  return useQuery({
    queryKey: ['bf-toll-flags', key[2]],
    staleTime: STALE,
    queryFn: async () => {
      try {
        const night = (await fetchTollV2Weeks()).nightly;
        if (!night) return 0;
        const failed = (night.checks ?? []).filter((c) => !c.ok).length;
        return failed > 0 ? failed : night.ok === false ? 1 : 0;
      } catch (e) {
        if (/FORBIDDEN|NO_COMPANY/.test(String((e as { message?: unknown })?.message ?? e))) return 0;
        throw e;
      }
    },
  });
}

export type WalletShort = { count: number; name: string | null; amount: number };

/** Drivers short on the InDrive wallet in the range. */
export function useWalletShort(from: string, to: string) {
  const { key } = useKeyBase(from, to);
  return useQuery({
    queryKey: ['bf-wallet-short', ...key],
    enabled: Boolean(from && to),
    staleTime: STALE,
    queryFn: async (): Promise<WalletShort> => {
      const fleet = await api.getIndriveWalletFleet({ startDate: from, endDate: to });
      const short = (fleet.drivers || []).filter((d) => isIndriveWalletShort(Number(d.estimatedBalance) || 0));
      const count = Number(fleet.totals?.shortDriverCount) || short.length;
      if (count !== 1 || short.length !== 1) return { count, name: null, amount: 0 };
      let name: string | null = null;
      try {
        const res = await api.getDrivers();
        const list: Array<Record<string, unknown>> = Array.isArray(res)
          ? res
          : Array.isArray((res as { data?: unknown })?.data)
            ? ((res as { data: Array<Record<string, unknown>> }).data)
            : [];
        const hit = list.find((d) => String(d.id) === short[0].driverId);
        name = hit ? String(hit.name || hit.fullName || '').trim() || null : null;
      } catch {
        name = null;
      }
      return { count, name, amount: Math.abs(Number(short[0].estimatedBalance) || 0) };
    },
  });
}

/** Expenses waiting for approval (Expense Hub). */
export function useApprovalsWaiting(from: string, to: string) {
  const { key } = useKeyBase(from, to);
  return useQuery({
    queryKey: ['bf-approvals-waiting', ...key],
    enabled: Boolean(from && to),
    staleTime: STALE,
    queryFn: async () => {
      const s = await expenseHubService.getSummary(from, to);
      return Math.max(0, Number((s as { pendingApprovalCount?: number }).pendingApprovalCount) || 0);
    },
  });
}

/** Company paid fuel the owner paid themselves (running total, not date-bound). */
export function useOwedToOwner() {
  const { key } = useKeyBase('', '');
  return useQuery({
    queryKey: ['bf-owed-to-owner', key[2]],
    staleTime: STALE,
    queryFn: () => fetchOwedToOwner(),
  });
}
