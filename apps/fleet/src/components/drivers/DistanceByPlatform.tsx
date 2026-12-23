import React, { useMemo, useState } from 'react';
import { cn } from '../ui/utils';

// --- Types ---

interface PlatformDistanceData {
  open: number;
  enroute: number;
  onTrip: number;
  unavailable: number;
  riderCancelled: number;
  driverCancelled: number;
  deliveryFailed: number;
  total: number;
}

interface DistanceByPlatformProps {
  perPlatformDistance: Record<string, PlatformDistanceData> | undefined;
  loading?: boolean;
  /** Inside a phone sheet: no card and no heading of its own. */
  bare?: boolean;
}

// --- Constants ---

/** Stitch order: Uber, InDrive, Roam. Any other platform with distance follows. */
const PLATFORMS = [
  { key: 'Uber', label: 'Uber', brandColor: '#38bdf8' },
  { key: 'InDrive', label: 'InDrive', brandColor: '#0e7490' },
  { key: 'Roam', label: 'Roam', brandColor: '#4f46e5' },
] as const;

const SEGMENT_COLORS = {
  // Same colours as the Time metrics donut on Overview.
  open: '#38bdf8',
  enroute: '#8b5cf6',
  onTrip: '#4f46e5',
  unavailable: '#cbd5e1',
  riderCancelled: '#0e7490',
  driverCancelled: '#7c3aed',
  deliveryFailed: '#e11d48',
} as const;

const LEGEND_ITEMS = [
  { key: 'open' as const, label: 'Waiting', color: SEGMENT_COLORS.open, tooltip: 'Distance travelled while online and waiting for a request.' },
  { key: 'enroute' as const, label: 'To pickup', color: SEGMENT_COLORS.enroute, tooltip: 'Distance travelled heading to the pickup.' },
  { key: 'onTrip' as const, label: 'On trip', color: SEGMENT_COLORS.onTrip, tooltip: 'Distance travelled during the trip (pickup to drop-off).' },
  { key: 'unavailable' as const, label: 'Unavailable', color: SEGMENT_COLORS.unavailable, tooltip: 'Distance travelled while marked unavailable.' },
  { key: 'riderCancelled' as const, label: 'Passenger cancelled', color: SEGMENT_COLORS.riderCancelled, tooltip: 'Distance travelled on trips the passenger cancelled.' },
  { key: 'driverCancelled' as const, label: 'Driver cancelled', color: SEGMENT_COLORS.driverCancelled, tooltip: 'Distance travelled on trips the driver cancelled.' },
  { key: 'deliveryFailed' as const, label: 'Failed delivery', color: SEGMENT_COLORS.deliveryFailed, tooltip: 'Distance travelled on deliveries that failed.' },
];

const km = (n: number) => `${(Number(n) || 0).toFixed(1)} km`;

type PlatformRow = { key: string; label: string; brandColor: string; data: PlatformDistanceData | undefined };

// --- Sub-components ---

function PlatformBar({ row, loading }: { row: PlatformRow; loading?: boolean }) {
  const data = row.data;
  const hasData = !!data && data.total > 0;
  const segSum = hasData ? LEGEND_ITEMS.reduce((s, it) => s + Math.max(0, Number(data![it.key]) || 0), 0) : 0;
  const label = hasData
    ? `${row.label}: ${km(data!.total)}. ${LEGEND_ITEMS.map((it) => `${it.label} ${km(Number(data![it.key]) || 0)}`).join(', ')}.`
    : `${row.label}: no trips for this platform.`;

  return (
    <div className="min-w-0">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: row.brandColor }} aria-hidden="true" />
          <span className="truncate text-[15px] font-semibold text-[var(--rfd-ink)]">{row.label}</span>
        </span>
        {hasData ? <span className="rfd-num shrink-0 text-[15px] text-[var(--rfd-ink)]">{km(data!.total)}</span> : null}
      </div>
      {loading ? (
        <span className="rfd-skel block h-3 w-full rounded-full" aria-hidden="true" />
      ) : hasData && segSum > 0 ? (
        <div
          className="flex h-3 w-full overflow-hidden rounded-full bg-[var(--rfd-panel)]"
          role="img"
          aria-label={label}
        >
          {LEGEND_ITEMS.map((it) => {
            const v = Math.max(0, Number(data![it.key]) || 0);
            if (v <= 0) return null;
            return (
              <span
                key={it.key}
                className="h-full border-r border-white/70 last:border-r-0"
                style={{ width: `${(v / segSum) * 100}%`, backgroundColor: it.color }}
                title={`${it.label}: ${v.toFixed(2)} km — ${it.tooltip}`}
              />
            );
          })}
        </div>
      ) : (
        <p className="text-[13px] text-[var(--rfd-muted)]">No trips for this platform</p>
      )}
    </div>
  );
}

// --- Main Component ---

export function DistanceByPlatform({ perPlatformDistance, loading, bare = false }: DistanceByPlatformProps) {
  const [view, setView] = useState<'chart' | 'table'>('chart');

  const rows: PlatformRow[] = useMemo(() => {
    const fixed: PlatformRow[] = PLATFORMS.map((p) => ({ ...p, data: perPlatformDistance?.[p.key] }));
    const known = new Set<string>(PLATFORMS.map((p) => p.key));
    const extra: PlatformRow[] = Object.entries(perPlatformDistance || {})
      .filter(([k, d]) => !known.has(k) && (Number(d?.total) || 0) > 0)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, d]) => ({ key: k, label: k, brandColor: '#64748b', data: d }));
    return [...fixed, ...extra];
  }, [perPlatformDistance]);

  const totalKm = rows.reduce((s, r) => s + (Number(r.data?.total) || 0), 0);

  return (
    <section className={cn('rfd', !bare && 'rfd-card p-6 md:p-8')} aria-label="Distance by platform">
      <div className={cn('flex flex-wrap items-center justify-between gap-3', bare && 'hidden')}>
        <h3 className="text-[15px] font-semibold text-[var(--rfd-ink)] md:text-[17px] md:font-bold md:[font-family:var(--rfd-heading)]">
          Distance by platform
        </h3>
        <div className="flex items-center gap-4">
          <div className="hidden rounded-[14px] border border-[var(--rfd-line)] bg-[var(--rfd-panel)] p-1 sm:inline-flex" role="group" aria-label="Show as">
            {(['table', 'chart'] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className={cn(
                  'min-h-9 rounded-[10px] px-4 text-[15px] font-medium transition-colors',
                  view === v
                    ? 'bg-[var(--rfd-card)] font-semibold text-[var(--rfd-primary)] shadow-sm'
                    : 'text-[var(--rfd-ink)] hover:bg-[var(--rfd-hover)]',
                )}
              >
                {v === 'table' ? 'Table' : 'Chart'}
              </button>
            ))}
          </div>
          {loading ? (
            <span className="rfd-skel block h-6 w-20" aria-hidden="true" />
          ) : (
            <span className="rfd-num text-[17px] font-bold text-[var(--rfd-ink)]">{km(totalKm)}</span>
          )}
        </div>
      </div>

      {view === 'table' ? (
        <div className="mt-6 overflow-x-auto rounded-[20px] border border-[var(--rfd-line)]">
          <table className="w-full min-w-[720px] text-[14px]">
            <thead>
              <tr className="bg-[var(--rfd-panel)] text-[13px] font-semibold text-[var(--rfd-muted)]">
                <th scope="col" className="px-4 py-3 text-left font-semibold">Platform</th>
                {LEGEND_ITEMS.map((it) => (
                  <th key={it.key} scope="col" className="px-3 py-3 text-right font-semibold" title={it.tooltip}>
                    {it.label}
                  </th>
                ))}
                <th scope="col" className="px-4 py-3 text-right font-semibold">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rfd-line)]">
              {rows.map((r) => (
                <tr key={r.key}>
                  <td className="px-4 py-3">
                    <span className="flex items-center gap-2 font-semibold text-[var(--rfd-ink)]">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: r.brandColor }} aria-hidden="true" />
                      {r.label}
                    </span>
                  </td>
                  {LEGEND_ITEMS.map((it) => (
                    <td key={it.key} className="rfd-num px-3 py-3 text-right text-[var(--rfd-body)]">
                      {loading ? '…' : r.data ? (Number(r.data[it.key]) || 0).toFixed(1) : '—'}
                    </td>
                  ))}
                  <td className="rfd-num px-4 py-3 text-right font-semibold text-[var(--rfd-ink)]">
                    {loading ? '…' : r.data ? km(r.data.total) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className={cn('grid grid-cols-1 gap-5 md:grid-cols-3 md:gap-6', !bare && 'mt-6')}>
          {rows.map((r) => (
            <PlatformBar key={r.key} row={r} loading={loading} />
          ))}
        </div>
      )}

      {view === 'chart' ? (
        <ul className="mt-6 flex flex-wrap gap-x-6 gap-y-2 border-t border-[var(--rfd-line)] pt-5 text-[14px] text-[var(--rfd-body)]">
          {LEGEND_ITEMS.map((it) => (
            <li key={it.key} className="flex items-center gap-2" title={it.tooltip}>
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: it.color }} aria-hidden="true" />
              {it.label}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
