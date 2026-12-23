/**
 * Driver Service Quality tab — metric cards + cancelled trips list.
 * Cancelled-in-period list derived here (Round 4 Phase 3).
 */
import React, { useMemo } from 'react';
import { format, isWithinInterval, startOfDay, endOfDay } from 'date-fns';
import { CheckCircle2, Star } from 'lucide-react';
import { ContentVisibilityList } from '../ContentVisibilityList';
import { usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneStats } from '../../phone/PhoneStats';
import { PhoneMore } from '../../phone/PhoneMore';
import { PhoneFacts, PhoneRow, PhoneRowList, PhoneSheetRow } from '../look/PhoneRows';
import type { PeriodWeekOption } from '../../../utils/periodWeekOptions';
import type { Trip } from '../../../types/data';
import { parseTripDate } from '../../../utils/driverOperationalMetrics';

function parseDisplayDate(dateStr: string | Date | undefined | null): Date | null {
  if (!dateStr) return null;
  if (dateStr instanceof Date) return Number.isNaN(dateStr.getTime()) ? null : dateStr;
  const d = new Date(dateStr);
  return Number.isNaN(d.getTime()) ? null : d;
}

const PLATFORM_PREFERRED_ORDER = ['Uber', 'InDrive'];
const PLATFORM_PALETTE = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#64748b'];

export type PlatformStat = {
  ratingCount?: number;
  ratingSum?: number;
  trips: number;
  completed: number;
};

export type ServiceQualityMetrics = {
  currentRating: number;
  completionRate: number;
  periodCancelledTrips: number;
  acceptanceRate: number | null;
  totalTrips: number;
  cancellationRate: number;
  platformStats: Record<string, PlatformStat>;
  /** Completed trips from the operational roll-up, when there is one. */
  completedTrips?: number;
};

export type DriverServiceQualityTabProps = {
  metrics: ServiceQualityMetrics;
  allTrips: Trip[];
  serverTripsLoaded: boolean;
  periodFrom?: Date;
  periodTo?: Date;
  onPeriodSelect?: (period: PeriodWeekOption) => void;
};

/** Prefer Uber / InDrive order when present; include any other platforms dynamically. */
export function orderedPlatformKeys(platformStats: Record<string, PlatformStat> | undefined | null): string[] {
  const keys = Object.keys(platformStats || {});
  const preferred = PLATFORM_PREFERRED_ORDER.filter((k) => keys.includes(k));
  const rest = keys.filter((k) => !PLATFORM_PREFERRED_ORDER.includes(k)).sort((a, b) => a.localeCompare(b));
  return [...preferred, ...rest];
}

function platformColor(index: number, key: string): string {
  if (key === 'Uber') return '#3b82f6';
  if (key === 'InDrive') return '#10b981';
  return PLATFORM_PALETTE[index % PLATFORM_PALETTE.length];
}

export function DriverServiceQualityTab({
  metrics,
  allTrips,
  serverTripsLoaded,
  periodFrom,
  periodTo,
  onPeriodSelect,
}: DriverServiceQualityTabProps) {
  const phone = usePhoneFrame() !== null;
  const cancelledTripsInPeriod = useMemo(() => {
    if (!periodFrom) return [] as Trip[];
    const start = startOfDay(periodFrom);
    const end = endOfDay(periodTo || periodFrom);
    return allTrips
      .filter((t) => {
        if (t.status !== 'Cancelled') return false;
        const d = parseTripDate((t as any).requestTime || t.date);
        return d ? isWithinInterval(d, { start, end }) : false;
      })
      .slice(0, 25);
  }, [allTrips, periodFrom, periodTo]);

  const platforms = useMemo(() => orderedPlatformKeys(metrics.platformStats), [metrics.platformStats]);

  const ratingBreakdown = platforms.map((key, i) => {
    const s = metrics.platformStats[key] || { ratingCount: 0, ratingSum: 0, trips: 0, completed: 0 };
    const count = s.ratingCount || 0;
    const sum = s.ratingSum || 0;
    return {
      label: key,
      value: count > 0 ? (sum / count).toFixed(1) : '—',
      color: platformColor(i, key),
    };
  }).filter((row) => row.value !== '—'); // only platforms with ratings

  // B-07: completed ÷ trips is the completion rate, so it belongs under "Completion Rate".
  // Trips carry no offered/accepted counts, so the per-platform acceptance rate can't be shown.
  const completionBreakdown = platforms.map((key, i) => {
    const s = metrics.platformStats[key] || { trips: 0, completed: 0 };
    return {
      label: key,
      value: s.trips > 0 ? `${Math.round((s.completed / s.trips) * 100)}%` : '—',
      color: platformColor(i, key),
    };
  }).filter((row) => row.value !== '—'); // only platforms with trips

  const cancellationBreakdown = platforms.map((key, i) => {
    const s = metrics.platformStats[key] || { trips: 0, completed: 0 };
    return {
      label: key,
      value:
        s.trips > 0
          ? `${(((s.trips - s.completed) / s.trips) * 100).toFixed(1)}%`
          : '—',
      color: platformColor(i, key),
    };
  }).filter((row) => row.value !== '—');

  // Completed count: the operational roll-up when there is one, else the per-platform sums.
  const completedTrips =
    metrics.completedTrips ??
    platforms.reduce((sum, key) => sum + (metrics.platformStats[key]?.completed || 0), 0);
  const completionPct = Math.max(0, Math.min(100, metrics.completionRate || 0));
  const cancelPct = Math.max(0, Math.min(100, metrics.cancellationRate || 0));
  const loading = !serverTripsLoaded;

  const rateTarget = (text: string) => <p className="mt-2 text-[14px] text-[var(--rfd-muted)] max-md:text-right">{text}</p>;

  if (phone) {
    const accepted = metrics.acceptanceRate !== null && metrics.acceptanceRate > 0 ? `${metrics.acceptanceRate}%` : '—';
    const split = (rows: Array<{ label: string; value: string }>) => rows.map((x) => `${x.label} ${x.value}`).join(' · ') || undefined;
    return (
      <div className="rfd space-y-3">
        <PhoneStats
          label="Service quality"
          items={[
            { label: 'Rating', value: loading ? '…' : metrics.currentRating > 0 ? metrics.currentRating.toFixed(1) : '—', tone: 'warn' },
            { label: 'Completed', value: loading ? '…' : `${completionPct.toFixed(0)}%`, tone: 'good' },
            { label: 'Accepted', value: loading ? '…' : accepted },
            { label: 'Cancelled', value: loading ? '…' : metrics.periodCancelledTrips.toLocaleString('en-US'), tone: metrics.totalTrips > 0 && cancelPct >= 5 ? 'bad' : undefined },
          ]}
        />
        {loading ? (
          <div className="rfd-skel h-40 w-full rounded-[20px]" aria-label="Loading trip issues" />
        ) : cancelledTripsInPeriod.length === 0 ? (
          <div className="rfd-card flex flex-col items-center gap-2 px-5 py-8 text-center" data-testid="service-quality-empty">
            <CheckCircle2 className="h-7 w-7 text-emerald-600" aria-hidden />
            <p className="text-[15px]">No cancelled trips in this period.</p>
          </div>
        ) : (
          <PhoneMore rows={cancelledTripsInPeriod} step={8}>{(rows) => (
            <PhoneRowList label="Recent trip issues">
              {rows.map((t) => {
                const d = parseDisplayDate((t as any).requestTime || t.date);
                const where = (t as any).pickupArea || t.pickupAddress || (t as any).pickupLocation;
                return (
                  <PhoneRow
                    key={t.id}
                    title={d ? format(d, 'MMM d · h:mm a') : 'No date'}
                    sub={[t.platform || 'Trip', where].filter(Boolean).join(' · ')}
                    chip={<span className="rfd-chip rfd-chip-dot rfd-chip-bad">Cancelled</span>}
                  />
                );
              })}
            </PhoneRowList>
          )}</PhoneMore>
        )}
        <PhoneRowList label="More about service quality">
          <PhoneSheetRow title="Targets and platforms" sub="How each number is doing" sheetTitle="Targets and platforms">
            <PhoneFacts
              items={[
                { label: 'Rating', note: ['Last 4 weeks', split(ratingBreakdown)].filter(Boolean).join(' · '), value: metrics.currentRating > 0 ? metrics.currentRating.toFixed(1) : '—' },
                { label: 'Trips completed', note: ['Target 95%', split(completionBreakdown)].filter(Boolean).join(' · '), value: `${completedTrips.toLocaleString('en-US')} · ${completionPct.toFixed(0)}%` },
                { label: 'Trips accepted', note: accepted === '—' ? 'Not in the imported data yet' : 'Target over 85%', value: accepted },
                { label: 'Cancellations', note: metrics.totalTrips > 0 ? ['Target under 5%', split(cancellationBreakdown)].filter(Boolean).join(' · ') : 'No trips this period', value: metrics.totalTrips > 0 ? `${metrics.periodCancelledTrips} of ${metrics.totalTrips} · ${cancelPct.toFixed(1)}%` : '—' },
              ]}
            />
          </PhoneSheetRow>
        </PhoneRowList>
      </div>
    );
  }

  return (
    <div className="rfd space-y-6">
      {/* The settlement week picker lives in the driver page toolbar. Completion and
          cancellation used to be two cards each (count + rate); they are one card each now. */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-6">
        <QualityCard
          title="Rating"
          value={
            metrics.currentRating > 0 ? (
              <span className="inline-flex items-center gap-2">
                {metrics.currentRating.toFixed(1)}
                <Star className="h-7 w-7 text-amber-500" aria-hidden="true" />
              </span>
            ) : (
              '—'
            )
          }
          valueClassName="!text-amber-600"
          note="Last 4 weeks"
          loading={loading}
        >
          {ratingBreakdown.length ? (
            <PlatformRows rows={ratingBreakdown} />
          ) : (
            <p className="hidden text-[14px] text-[var(--rfd-muted)] md:block">No rating by platform in the imported data yet.</p>
          )}
        </QualityCard>
        <QualityCard
          title="Trips completed"
          value={completedTrips.toLocaleString('en-US')}
          note={`${completionPct.toFixed(0)}% of trips completed`}
          loading={loading}
        >
          <RateBar pct={completionPct} label={`${completionPct.toFixed(0)}% of trips completed`} tone="good" hideLabel />
          {rateTarget('Target 95%')}
          {completionBreakdown.length ? <PlatformRows rows={completionBreakdown} className="mt-4" /> : null}
        </QualityCard>
        <QualityCard
          title="Trips accepted"
          value={metrics.acceptanceRate !== null && metrics.acceptanceRate > 0 ? `${metrics.acceptanceRate}%` : '—'}
          note={
            metrics.acceptanceRate !== null && metrics.acceptanceRate > 0
              ? `Accepted ${metrics.acceptanceRate}% of offers`
              : undefined
          }
          loading={loading}
        >
          {metrics.acceptanceRate !== null && metrics.acceptanceRate > 0 ? (
            <>
              <RateBar
                pct={metrics.acceptanceRate}
                label="Share of offers accepted, from platform imports"
                tone={metrics.acceptanceRate >= 80 ? 'good' : metrics.acceptanceRate < 40 ? 'bad' : 'warn'}
              />
              {rateTarget('Target over 85%')}
            </>
          ) : (
            <p className="text-[14px] text-[var(--rfd-muted)]">
              Not in the imported data yet, so there&apos;s nothing to show.
            </p>
          )}
        </QualityCard>
        <QualityCard
          title="Cancellations"
          value={metrics.periodCancelledTrips.toLocaleString('en-US')}
          valueClassName={metrics.totalTrips > 0 && cancelPct >= 5 ? 'max-md:!text-rose-700' : undefined}
          note={
            metrics.totalTrips > 0
              ? `${metrics.periodCancelledTrips} of ${metrics.totalTrips} trips this period`
              : 'No trips this period.'
          }
          loading={loading}
        >
          {metrics.totalTrips > 0 ? (
            <>
              <RateBar pct={cancelPct} label={`${cancelPct.toFixed(1)}% of trips cancelled`} tone={cancelPct < 5 ? 'good' : 'warn'} />
              {rateTarget('Target under 5%')}
            </>
          ) : null}
          {cancellationBreakdown.length ? <PlatformRows rows={cancellationBreakdown} className="mt-4" /> : null}
        </QualityCard>
      </div>

      <section className="rfd-card p-5 md:p-8" aria-labelledby="rfd-trip-issues">
        <div className="flex items-baseline justify-between gap-3 md:block">
          <h3 id="rfd-trip-issues" className="rfd-h3 !text-[18px]">Recent trip issues</h3>
          <p className="shrink-0 text-[14px] text-[var(--rfd-muted)] md:hidden">
            {metrics.periodCancelledTrips === 1 ? '1 issue' : `${metrics.periodCancelledTrips} issues`}
          </p>
          <p className="mt-1 hidden text-[14px] text-[var(--rfd-muted)] md:block">
            {metrics.periodCancelledTrips === 1
              ? '1 cancelled trip this period'
              : `${metrics.periodCancelledTrips} cancelled trips this period`}
            {cancelledTripsInPeriod.length < metrics.periodCancelledTrips && cancelledTripsInPeriod.length > 0
              ? ` · showing the latest ${cancelledTripsInPeriod.length}`
              : ''}
          </p>
        </div>
        {cancelledTripsInPeriod.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center" data-testid="service-quality-empty">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600" aria-hidden="true">
              <CheckCircle2 className="h-6 w-6" />
            </span>
            <p className="text-[15px]">No cancelled trips in this period.</p>
          </div>
        ) : (
          <div className="mt-4">
            <ContentVisibilityList
              items={cancelledTripsInPeriod}
              getKey={(t) => t.id}
              maxHeightPx={560}
              estimateRowPx={58}
              renderRow={(t) => {
                const d = parseDisplayDate((t as any).requestTime || t.date);
                const platform = t.platform || 'Trip';
                return (
                  <div className="flex min-h-[58px] items-center justify-between gap-3 border-b border-[var(--rfd-line-soft)] py-3 text-[15px] last:border-0 md:text-[16px]">
                    <div className="flex min-w-0 flex-col gap-1 md:flex-row md:items-center md:gap-2">
                      <p className="shrink-0">
                        <span className="font-semibold text-[var(--rfd-ink)]">
                          <span className="md:hidden">{d ? format(d, 'MMM d') : '—'}</span>
                          <span className="hidden md:inline">{d ? format(d, 'MMM d, yyyy') : '—'}</span>
                        </span>
                        {d ? <span className="text-[var(--rfd-body)]"> · {format(d, 'h:mm a')}</span> : null}
                      </p>
                      <p className="flex min-w-0 items-center gap-1.5 text-[14px] text-[var(--rfd-body)] md:text-[16px]">
                        <span className="hidden md:inline" aria-hidden="true">·</span>
                        <span
                          className="inline-block h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: platformColor(platforms.indexOf(platform), platform) }}
                          aria-hidden="true"
                        />
                        <span className="shrink-0 font-medium text-[var(--rfd-ink)] md:font-normal">{platform}</span>
                        {(() => {
                          // Stitch shows the area ("Half Way Tree"); fall back through the fields imports fill.
                          const where = (t as any).pickupArea || t.pickupAddress || (t as any).pickupLocation;
                          return where ? <span className="truncate"> · {where}</span> : null;
                        })()}
                      </p>
                    </div>
                    <span className="rfd-chip rfd-chip-dot rfd-chip-bad shrink-0">Cancelled</span>
                  </div>
                );
              }}
            />
          </div>
        )}
      </section>
    </div>
  );
}

/** One Service Quality card (Stitch): title, big number, a short note, then a ruled-off detail area. */
function QualityCard({
  title,
  value,
  valueClassName,
  note,
  loading,
  children,
}: {
  title: string;
  value: React.ReactNode;
  valueClassName?: string;
  note?: string;
  loading?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <section className="rfd-card flex flex-col p-5 md:p-8" aria-label={title} aria-busy={loading || undefined}>
      {/* Phone (Stitch): the number sits on the title line. Tablet and up: big number under the title. */}
      <div className="flex items-baseline justify-between gap-3 md:block">
        <h3 className="text-[15px] font-semibold text-[var(--rfd-ink)] md:text-[17px] md:font-bold md:[font-family:var(--rfd-heading)]">
          {title}
        </h3>
        {loading ? (
          <span className="rfd-skel block h-7 w-16 md:mt-3 md:h-10 md:w-24" aria-hidden="true" />
        ) : (
          <p className={`rfd-big !text-[24px] !leading-8 md:mt-2 md:!text-[36px] md:!leading-[44px] ${valueClassName || ''}`}>{value}</p>
        )}
      </div>
      {note && !loading ? <p className="mt-1 text-[15px] text-[var(--rfd-body)]">{note}</p> : null}
      <div className="hidden min-h-4 flex-1 md:block" aria-hidden="true" />
      {/* Phone: no ruled-off area, the detail just follows (Stitch phone). */}
      {children && !loading ? <div className="mt-3 empty:hidden md:mt-4 md:border-t md:border-[var(--rfd-line)] md:pt-5">{children}</div> : null}
    </section>
  );
}

function PlatformRows({
  rows,
  className,
}: {
  rows: Array<{ label: string; value: string; color: string }>;
  className?: string;
}) {
  return (
    <>
    {/* Phone: one short line ("Uber 83% · Roam 100%"), like Stitch's rating line. */}
    <p className={`text-[14px] text-[var(--rfd-body)] md:hidden ${className ? 'mt-2' : ''}`}>
      {rows.map((row, i) => (
        <span key={row.label}>
          {i ? ' · ' : ''}
          {row.label} <span className="rfd-num font-semibold text-[var(--rfd-ink)]">{row.value}</span>
        </span>
      ))}
    </p>
    <ul className={`hidden space-y-2.5 text-[15px] md:block ${className || ''}`}>
      {rows.map((row) => (
        <li key={row.label} className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-[var(--rfd-ink)]">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: row.color }} aria-hidden="true" />
            {row.label}
          </span>
          <span className="rfd-num font-semibold text-[var(--rfd-ink)]">{row.value}</span>
        </li>
      ))}
    </ul>
    </>
  );
}

function RateBar({
  pct,
  label,
  tone,
  hideLabel,
}: {
  pct: number;
  label: string;
  tone: 'good' | 'warn' | 'bad';
  /** The card note already says it: keep it for screen readers only. */
  hideLabel?: boolean;
}) {
  const color = tone === 'good' ? '#10b981' : tone === 'warn' ? '#f59e0b' : '#e11d48';
  const width = Math.max(0, Math.min(100, pct));
  return (
    <div>
      {hideLabel ? null : <p className="mb-2 hidden text-[14px] font-semibold text-[var(--rfd-ink)] md:block">{label}</p>}
      <div
        className="h-2 w-full overflow-hidden rounded-full bg-[var(--rfd-panel)]"
        role="progressbar"
        aria-valuenow={Math.round(width)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
      >
        <div className="h-full rounded-full" style={{ width: `${width}%`, backgroundColor: color }} />
      </div>
    </div>
  );
}
