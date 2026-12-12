/**
 * Statements — data from fleet-ops /business-finance/statements/* (docs/financial-statements-plan.md).
 * Every number is added up on the server; the screen only shows it.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  BalanceSheet,
  CashFlowStatement,
  OwnerMoneyElsewhere,
  ProfitLossStatement,
  ProjectionBase,
  ReportPeriod,
  SetupView,
  StatementNote,
} from '@roam/finance-core';
import { useAuth } from '../../auth/AuthContext';
import { requireAuthHeaders } from '../../../utils/authHeaders';
import { API_ENDPOINTS } from '../../../services/apiConfig';

export type StatementStatus = {
  state: 'checked' | 'draft' | 'in_progress' | 'empty';
  openWeeks: string[];
  weeks: number;
};

export type ProfitLossReport = {
  fleetName: string;
  period: ReportPeriod;
  title: string;
  compare: { period: ReportPeriod; title: string };
  status: StatementStatus;
  statement: ProfitLossStatement;
  driverCash: { stillHeld: number; drivers: number };
  notes: StatementNote[];
};

export type OwnNote = { body: string; updatedAt: string | null };

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = { ...(await requireAuthHeaders(null)), ...(init?.body ? { 'Content-Type': 'application/json' } : {}) };
  const res = await fetch(`${API_ENDPOINTS.fleetOps}/business-finance/statements${path}`, { ...init, headers });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error || `Statements failed (${res.status})`);
  return json as T;
}

export function useProfitLoss(p: ReportPeriod) {
  const { organizationId } = useAuth();
  return useQuery({
    queryKey: ['fs-profit-loss', p.kind, p.from, p.to, organizationId || null],
    queryFn: async () => {
      const qs = new URLSearchParams({ period: p.kind, from: p.from, to: p.to });
      return (await call<{ data: ProfitLossReport }>(`/profit-loss?${qs}`)).data;
    },
    enabled: Boolean(organizationId),
    staleTime: 60_000,
  });
}

export function useOwnNote(p: ReportPeriod) {
  const { organizationId } = useAuth();
  return useQuery({
    queryKey: ['fs-note', p.from, p.to, organizationId || null],
    queryFn: async () => (await call<{ data: OwnNote }>(`/note?${new URLSearchParams({ from: p.from, to: p.to })}`)).data,
    enabled: Boolean(organizationId),
    staleTime: 60_000,
  });
}

export function useSaveOwnNote(p: ReportPeriod) {
  const qc = useQueryClient();
  const { organizationId } = useAuth();
  return useMutation({
    mutationFn: async (body: string) =>
      (await call<{ data: OwnNote }>('/note', { method: 'POST', body: JSON.stringify({ from: p.from, to: p.to, body }) })).data,
    onSuccess: (data) => qc.setQueryData(['fs-note', p.from, p.to, organizationId || null], data),
  });
}

// ── Set up (FS-01..FS-04) ──

export type SetupData = SetupView & { today: string };
export type SetupWhat = 'books' | 'car' | 'loan' | 'owner-money' | 'insurance-share';

export function useSetup() {
  const { organizationId } = useAuth();
  return useQuery({
    queryKey: ['fs-setup', organizationId || null],
    queryFn: async () => (await call<{ data: SetupData }>('/setup')).data,
    enabled: Boolean(organizationId),
    staleTime: 30_000,
  });
}

/** Money between you and the business that Roam already counts (cars, expenses, bank lines). */
export function useOwnerElsewhere(enabled = true) {
  const { organizationId } = useAuth();
  return useQuery({
    queryKey: ['fs-setup-elsewhere', organizationId || null],
    queryFn: async () => (await call<{ data: OwnerMoneyElsewhere }>('/setup/elsewhere')).data,
    enabled: Boolean(organizationId) && enabled,
    staleTime: 60_000,
  });
}

function useAfterSetupChange() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['fs-setup'] });
    void qc.invalidateQueries({ queryKey: ['fs-setup-elsewhere'] });
    void qc.invalidateQueries({ queryKey: ['fs-profit-loss'] });
    void qc.invalidateQueries({ queryKey: ['fs-balance-sheet'] });
    void qc.invalidateQueries({ queryKey: ['fs-projection'] });
  };
}

export function useSaveSetup(what: SetupWhat) {
  const done = useAfterSetupChange();
  return useMutation({
    mutationFn: async (body: Record<string, unknown>) =>
      (await call<{ data: { id?: string } }>(`/setup/${what}`, { method: 'POST', body: JSON.stringify(body) })).data,
    onSuccess: done,
  });
}

export function useDeleteSetup(what: Exclude<SetupWhat, 'books'>) {
  const done = useAfterSetupChange();
  return useMutation({
    mutationFn: async (id: string) => (await call<{ data: unknown }>(`/setup/${what}/${encodeURIComponent(id)}`, { method: 'DELETE' })).data,
    onSuccess: done,
  });
}

// ── Balance Sheet, Cash Flow, Projection, Export (build steps 3–6) ──

export type BalanceSheetReport = { fleetName: string; asAt: string; booksStart: string; sheet: BalanceSheet; truncated: boolean };
export type CashFlowReport = { title: string; period: ReportPeriod; cashFlow: CashFlowStatement; truncated: boolean };
export type ProjectionBaseData = ProjectionBase & {
  today: string;
  weeks: { from: string; to: string };
  startCashKnown: boolean;
  cashCoveredTo: string | null;
};

export function useBalanceSheet(asAt: string, enabled = true) {
  const { organizationId } = useAuth();
  return useQuery({
    queryKey: ['fs-balance-sheet', asAt, organizationId || null],
    queryFn: async () => (await call<{ data: BalanceSheetReport }>(`/balance-sheet?${new URLSearchParams({ asAt })}`)).data,
    enabled: Boolean(organizationId) && enabled,
    staleTime: 60_000,
  });
}

export function useCashFlow(p: ReportPeriod, enabled = true) {
  const { organizationId } = useAuth();
  return useQuery({
    queryKey: ['fs-cash-flow', p.kind, p.from, p.to, organizationId || null],
    queryFn: async () => {
      const qs = new URLSearchParams({ period: p.kind, from: p.from, to: p.to });
      return (await call<{ data: CashFlowReport }>(`/cash-flow?${qs}`)).data;
    },
    enabled: Boolean(organizationId) && enabled,
    staleTime: 60_000,
  });
}

export type UnsortedBankLines = { lines: Array<{ id: string; postedOn: string; text: string; amount: number; suggested: boolean }>; more: boolean };

export function useCashFlowUnsorted(p: ReportPeriod, enabled = true) {
  const { organizationId } = useAuth();
  return useQuery({
    queryKey: ['fs-cash-flow-unsorted', organizationId || null, p.from, p.to],
    queryFn: async () => {
      const qs = new URLSearchParams({ period: p.kind, from: p.from, to: p.to });
      return (await call<{ data: UnsortedBankLines }>(`/cash-flow/unsorted?${qs}`)).data;
    },
    enabled: Boolean(organizationId) && enabled,
    staleTime: 60_000,
  });
}

export function useProjectionBase(enabled = true) {
  const { organizationId } = useAuth();
  return useQuery({
    queryKey: ['fs-projection', organizationId || null],
    queryFn: async () => (await call<{ data: ProjectionBaseData }>('/projection')).data,
    enabled: Boolean(organizationId) && enabled,
    staleTime: 5 * 60_000,
  });
}

/** Ask the server for the statements file and save it with the name the server gives. */
export type ExportCompare = 'before' | 'last_year' | 'none';

export async function downloadStatements(
  p: ReportPeriod,
  format: 'pdf' | 'csv',
  compare: ExportCompare = 'before',
  parts: string[] = ['pl', 'bs', 'cf', 'notes'],
): Promise<void> {
  const qs = new URLSearchParams({ period: p.kind, from: p.from, to: p.to, format, compare, parts: parts.join(',') });
  const res = await fetch(`${API_ENDPOINTS.fleetOps}/business-finance/statements/export?${qs}`, { headers: await requireAuthHeaders(null) });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json?.error || `Export failed (${res.status})`);
  }
  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition') || '';
  const name = /filename="([^"]+)"/.exec(cd)?.[1] || `Roam Fleet statements ${p.from} to ${p.to}.${format}`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
