/**
 * Pass E / Pass 5: draft week-statement restatements awaiting Close Week sign-off.
 */
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { addDays, format, parseISO } from 'date-fns';
import { ArrowRight, Loader2, RefreshCw } from 'lucide-react';
import { cn } from '../components/ui/utils';
import {
  btn,
  DriverAvatar,
  headingFont,
  MCard,
  MChip,
  Panel,
  rowBtn,
  StateEmpty,
  StateError,
  StateLoading,
  tableCls,
} from '../components/fleet-financials/settlements/settlementsLook';
import { DesktopRecommendedBanner } from '../components/layout/DesktopRecommendedBanner';
import { requireAuthHeaders } from '../utils/authHeaders';
import { fetchWithRetry } from '../services/api';
import { API_ENDPOINTS } from '../services/apiConfig';
import { pickLatestRestatementDrafts } from '../utils/latestRestatementDrafts';

export type RestatementRow = {
  id?: string;
  driverId: string;
  driverName?: string;
  weekKey: string;
  kind: string;
  version: number;
  status: string;
  reason?: string | null;
  createdAt?: string;
};

/** Shared with Driver Settlements hub badge — one React Query cache. */
export const RESTATEMENT_QUEUE_QUERY_KEY = ['week-statement-restatements'] as const;

export async function listWeekStatementRestatements(): Promise<RestatementRow[]> {
  const response = await fetchWithRetry(
    // Week close (and its restatements) lives in fleet-core; fleet-pay has no such route (404).
    `${API_ENDPOINTS.fleetCore}/settlements/week-close/restatements?pageSize=100`,
    { headers: await requireAuthHeaders(null) },
  );
  if (!response.ok) {
    throw new Error(`Failed to load restatements (${response.status})`);
  }
  const json = (await response.json()) as { rows?: RestatementRow[] };
  return pickLatestRestatementDrafts(json.rows || []);
}

function weekLabel(weekKey: string): string {
  try {
    const start = parseISO(`${weekKey}T12:00:00`);
    const end = addDays(start, 6);
    return `${format(start, 'MMM d')} – ${format(end, 'MMM d, yyyy')}`;
  } catch {
    return weekKey;
  }
}

function StatusChip({ status }: { status: string }) {
  const s = String(status || 'draft').toLowerCase();
  const tone = s === 'draft' ? 'amber' : s === 'closed' || s === 'signed' ? 'emerald' : 'neutral';
  return <MChip tone={tone}>{s.charAt(0).toUpperCase() + s.slice(1)}</MChip>;
}

/** "late_fuel_receipt" → "Late fuel receipt". */
function kindLabel(kind: string): string {
  const s = String(kind || '').replace(/[_-]+/g, ' ').trim().toLowerCase();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '—';
}

function rowKey(row: RestatementRow) {
  return row.id || `${row.driverId}|${row.weekKey}|${row.kind}|${row.version}`;
}

export function RestatementQueuePage({
  onNavigate,
  embedded = false,
}: {
  onNavigate: (page: string, opts?: { weekKey?: string }) => void;
  /** When true, omit page H1 / outer padding — Driver Settlements hub owns chrome. */
  embedded?: boolean;
}) {
  const q = useQuery({
    queryKey: RESTATEMENT_QUEUE_QUERY_KEY,
    queryFn: listWeekStatementRestatements,
  });
  const rows = q.data || [];
  const openWeek = (row: RestatementRow) => onNavigate('close-week', { weekKey: row.weekKey });

  return (
    <div className={cn(embedded ? 'space-y-5' : 'mx-auto max-w-5xl space-y-5 p-4 sm:p-6')} data-testid="restatements-view">
      {!embedded ? (
        <DesktopRecommendedBanner message="Best on a larger screen — open Roam Fleet on desktop to review restatements." />
      ) : null}
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          {!embedded ? (
            <h1
              className="hidden text-[36px] font-extrabold leading-[44px] tracking-[-0.02em] text-[#0b1026] md:block dark:text-slate-50"
              style={headingFont}
            >
              Restatements
            </h1>
          ) : null}
          <p className="max-w-3xl text-[15px] leading-[22px] text-[#475569] dark:text-slate-300">
            Corrections waiting to be signed after a week was already closed. Open the week in Week Reconciliation and
            sign them there. Re-open a week only if Fuel, Tolls or Settlement money must change.
          </p>
        </div>
        <button
          type="button"
          className={cn(btn.secondary, 'self-start md:shrink-0')}
          onClick={() => void q.refetch()}
          disabled={q.isFetching}
        >
          {q.isFetching ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          ) : (
            <RefreshCw className="h-4 w-4 text-[#4f46e5]" aria-hidden />
          )}
          Refresh
        </button>
      </div>

      {q.isError ? (
        <StateError
          title="Restatements couldn't load"
          message={(q.error as Error)?.message || 'Check your connection and try again.'}
          onRetry={() => void q.refetch()}
        />
      ) : q.isLoading ? (
        <StateLoading label="Loading restatements…" />
      ) : rows.length === 0 ? (
        <StateEmpty
          icon="task_alt"
          title="No restatements waiting"
          message="They appear here when a late import or correction lands on a week that was already closed."
        />
      ) : (
        <>
          {/* Phone: one card per correction. */}
          <ul className="space-y-4 md:hidden">
            {rows.map((row) => {
              const name = row.driverName || row.driverId;
              return (
                <li key={rowKey(row)}>
                  <MCard className="space-y-4">
                    <div className="flex items-start gap-3">
                      <DriverAvatar id={row.driverId} name={name} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[17px] font-bold leading-6 text-[#0b1026] dark:text-slate-50">{name}</p>
                        <p className="text-[14px] text-[#475569] dark:text-slate-300">{weekLabel(row.weekKey)}</p>
                      </div>
                      <StatusChip status={row.status} />
                    </div>
                    <Panel className="px-4 py-3">
                      <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{kindLabel(row.kind)}</p>
                      {row.reason ? <p className="mt-0.5 text-[14px] text-[#475569] dark:text-slate-300">{row.reason}</p> : null}
                    </Panel>
                    <button type="button" className={cn(btn.secondary, 'w-full')} onClick={() => openWeek(row)}>
                      Open in Week Reconciliation
                      <ArrowRight className="h-4 w-4" aria-hidden />
                    </button>
                  </MCard>
                </li>
              );
            })}
          </ul>

          {/* Desktop: table. */}
          <div className={cn(tableCls.wrap, 'hidden md:block')}>
            <div className={tableCls.scroll}>
              <table className={tableCls.table}>
                <thead className={tableCls.head}>
                  <tr>
                    <th className={tableCls.th}>Driver</th>
                    <th className={tableCls.th}>Week</th>
                    <th className={tableCls.th}>Kind</th>
                    <th className={tableCls.th}>Status</th>
                    <th className={tableCls.th}>Reason</th>
                    <th className={cn(tableCls.th, 'text-right')}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const name = row.driverName || row.driverId;
                    return (
                      <tr key={rowKey(row)} className={tableCls.row}>
                        <td className={tableCls.td}>
                          <span className="flex items-center gap-3 font-semibold">
                            <DriverAvatar id={row.driverId} name={name} size={40} />
                            <span className="truncate">{name}</span>
                          </span>
                        </td>
                        <td className={cn(tableCls.td, 'whitespace-nowrap')}>{weekLabel(row.weekKey)}</td>
                        <td className={tableCls.td}>{kindLabel(row.kind)}</td>
                        <td className={tableCls.td}>
                          <StatusChip status={row.status} />
                        </td>
                        <td className={cn(tableCls.td, 'max-w-[300px] text-[#475569] dark:text-slate-300')} title={row.reason || ''}>
                          <span className="line-clamp-2">{row.reason || '—'}</span>
                        </td>
                        <td className={cn(tableCls.td, 'text-right')}>
                          <button type="button" className={rowBtn.secondary} onClick={() => openWeek(row)}>
                            Open in Week Reconciliation
                            <ArrowRight className="h-4 w-4" aria-hidden />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
