/**
 * Reports — data from fleet-ops /reports/* (docs/reports-dashboard-review.md).
 * Every number is added up on the server; the screen only shows it.
 * Keys use only dates + company + scope + compare choice, so a re-render never reloads.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { allocatePair } from '@roam/finance-core';
import type {
  ReportBusiness,
  ReportBusinessSlice,
  ReportOps,
  ReportPeriod,
  ReportPeriodKind,
  ReportTrendPoint,
  ScheduleFrequency,
} from '@roam/finance-core';
import { useAuth } from '../auth/AuthContext';
import { useServiceLineScopeParam } from '../../hooks/useServiceLineScopeParam';
import { requireAuthHeaders } from '../../utils/authHeaders';
import { API_ENDPOINTS } from '../../services/apiConfig';

const STALE = 60_000;

export type CompareMode = 'before' | 'last_year' | 'none';

export type ReportStatus = {
  state: 'checked' | 'draft' | 'in_progress' | 'empty';
  openWeeks: string[];
  weeks: number;
};

export type BusinessReport = ReportBusiness & { status: ReportStatus };
export type OpsReport = { current: ReportOps; compare: ReportOps; status: ReportStatus };

export type OpsTrendTotals = {
  profitPerCar: number;
  costPerKm: number;
  km: number;
  offRoadDays: number;
  trips: number;
  driverMoneyIn: number;
  driverShare: number;
  stillOwed: number;
  fuelSpend: number;
  litres: number;
  kmPerLitre: number;
  tollPasses: number;
  tollPaid: number;
  tollRefunded: number;
  maintenance: number;
  jobsDone: number;
};

export type OpsTrend = {
  points: Array<{
    label: string;
    from: string;
    to: string;
    totals: OpsTrendTotals;
    cars: Array<{ id: string; plate: string; profit: number; costPerKm: number | null }>;
  }>;
};

export type YearReport = {
  year: string;
  from: string;
  to: string;
  running: boolean;
  total: ReportBusinessSlice & { categories: Array<{ kind: string; category: string; amount: number }> };
  months: Array<ReportTrendPoint & { running: boolean }>;
  status: ReportStatus;
};

export type PeriodListItem = {
  kind: ReportPeriodKind;
  from: string;
  to: string;
  fullTo: string;
  title: string;
  status: ReportStatus;
};

export type ReportSchedule = {
  id: string;
  name: string;
  frequency: ScheduleFrequency;
  sendDay: number | null;
  sendDate: string | null;
  sendTime: string;
  covers: 'previous' | 'year_to_date';
  tabs: string[];
  recipients: string[];
  paused: boolean;
  lastSentAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
  nextRunAt: string | null;
};

export type ScheduleInput = Omit<ReportSchedule, 'id' | 'lastSentAt' | 'lastStatus' | 'lastError' | 'nextRunAt'>;

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = { ...(await requireAuthHeaders(null)), ...(init?.body ? { 'Content-Type': 'application/json' } : {}) };
  const res = await fetch(`${API_ENDPOINTS.fleetOps}/reports${path}`, { ...init, headers });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error || `Reports failed (${res.status})`);
  return json as T;
}

function periodQuery(p: ReportPeriod, scope: string | undefined, compare?: CompareMode): URLSearchParams {
  const qs = new URLSearchParams({ period: p.kind, from: p.from, to: p.to });
  if (scope && scope !== 'all') qs.set('scope', scope);
  if (compare === 'last_year') qs.set('compare', 'last_year');
  return qs;
}

function useBase() {
  const { organizationId } = useAuth();
  const { serviceLineParam } = useServiceLineScopeParam();
  return { organizationId: organizationId || null, scope: serviceLineParam as string | undefined };
}

export function useBusinessReport(p: ReportPeriod, compare: CompareMode, enabled = true) {
  const { organizationId, scope } = useBase();
  return useQuery({
    queryKey: ['reports-business', p.kind, p.from, p.to, organizationId, scope || 'all', compare],
    queryFn: async () =>
      (await call<{ data: BusinessReport }>(`/business?${periodQuery(p, scope, compare)}`)).data,
    enabled,
    staleTime: STALE,
  });
}

export function useOpsReport(p: ReportPeriod, compare: CompareMode, enabled = true) {
  const { organizationId, scope } = useBase();
  return useQuery({
    queryKey: ['reports-ops', p.kind, p.from, p.to, organizationId, scope || 'all', compare],
    queryFn: async () => (await call<{ data: OpsReport }>(`/ops?${periodQuery(p, scope, compare)}`)).data,
    enabled,
    staleTime: STALE,
  });
}

export function useOpsTrend(p: ReportPeriod, enabled = true) {
  const { organizationId, scope } = useBase();
  return useQuery({
    queryKey: ['reports-ops-trend', p.kind, p.from, p.to, organizationId, scope || 'all'],
    queryFn: async () => (await call<{ data: OpsTrend }>(`/ops-trend?${periodQuery(p, scope)}`)).data,
    enabled,
    staleTime: STALE,
  });
}

export function useYearReport(year: string, enabled = true) {
  const { organizationId, scope } = useBase();
  return useQuery({
    queryKey: ['reports-year', year, organizationId, scope || 'all'],
    queryFn: async () => {
      const qs = new URLSearchParams({ year });
      if (scope && scope !== 'all') qs.set('scope', scope);
      return (await call<{ data: YearReport }>(`/year?${qs}`)).data;
    },
    enabled,
    staleTime: STALE,
  });
}

export function usePeriodList(kind: Exclude<ReportPeriodKind, 'custom'>, enabled = true) {
  const { organizationId } = useBase();
  return useQuery({
    queryKey: ['reports-periods', kind, organizationId],
    queryFn: async () => (await call<{ data: { items: PeriodListItem[] } }>(`/periods?kind=${kind}`)).data.items,
    enabled,
    staleTime: STALE,
  });
}

/** Ask the server for the file and save it with the name the server gives. */
export async function downloadReport(p: ReportPeriod, format: 'pdf' | 'csv', tabs: string[], scope?: string): Promise<void> {
  const qs = periodQuery(p, scope);
  qs.set('format', format);
  qs.set('tabs', tabs.join(','));
  const res = await fetch(`${API_ENDPOINTS.fleetOps}/reports/export?${qs}`, { headers: await requireAuthHeaders(null) });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json?.error || `Export failed (${res.status})`);
  }
  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition') || '';
  const name = /filename="([^"]+)"/.exec(cd)?.[1] || `Roam Fleet report ${p.from} to ${p.to}.${format}`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function useSchedules(enabled = true) {
  const { organizationId } = useBase();
  return useQuery({
    queryKey: ['reports-schedules', organizationId],
    queryFn: async () => (await call<{ items: ReportSchedule[] }>('/schedules')).items,
    enabled,
    staleTime: STALE,
  });
}

export function useScheduleMutations() {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: ['reports-schedules'] });
  const save = useMutation({
    mutationFn: async (v: { id?: string; input: Partial<ScheduleInput> }) =>
      v.id
        ? (await call<{ item: ReportSchedule }>(`/schedules/${v.id}`, { method: 'PATCH', body: JSON.stringify(v.input) })).item
        : (await call<{ item: ReportSchedule }>('/schedules', { method: 'POST', body: JSON.stringify(v.input) })).item,
    onSuccess: done,
  });
  const remove = useMutation({
    mutationFn: async (id: string) => call(`/schedules/${id}`, { method: 'DELETE' }),
    onSuccess: done,
  });
  return { save, remove };
}

/**
 * Cars view of the period: each car's fuel is its share of the fuel the business paid
 * (Business Finance money out), so car profits add up to the Business profit.
 */
export function useCarOps(p: ReportPeriod, compare: CompareMode) {
  const ops = useOpsReport(p, compare);
  const biz = useBusinessReport(p, compare);
  const data =
    ops.data && biz.data
      ? { ...ops.data, ...allocatePair(ops.data, biz.data.current.moneyOut.fuel, biz.data.compare.moneyOut.fuel) }
      : undefined;
  return {
    data,
    isLoading: ops.isLoading || biz.isLoading,
    isError: ops.isError || biz.isError,
    error: ops.error || biz.error,
    refetch: () => Promise.all([ops.refetch(), biz.refetch()]),
  };
}
