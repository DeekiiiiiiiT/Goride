/**
 * Driver Activity tab — forensic timeline for Driver Detail.
 * Durations come from the server; never subtract adjacent visible timestamps.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import { AlertTriangle, ChevronDown, Download, Lock, SlidersHorizontal } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../../ui/sheet';
import { cn } from '../../ui/utils';
import { api } from '../../../services/api';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import { TabLoadingSkeleton } from '../../ui/TabLoadingSkeleton';
import { ContentVisibilityList } from '../ContentVisibilityList';
import {
  activityServiceLinesForPlatform,
  isUnsupportedActivityPlatform,
  type CoverageHonesty,
  type CoverageWindow,
} from '../../../utils/driverActivityModel';
import { useDriverPeriod } from '../context/DriverPeriodContext';
import { formatInFleetTz, fleetCalendarDay, useFleetTimezone } from '../../../utils/timezoneDisplay';

export type DriverActivityTabProps = {
  driverId: string;
  selectedPlatforms?: Set<string>;
};

type ServiceLineFilter = 'all' | 'roam_rides' | 'roam_rush' | 'fleet_ops' | 'uber';

function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return '—';
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

const EVENT_TYPE_LABELS: Record<string, string> = {
  went_online: 'Went online',
  went_offline: 'Went offline',
  offer_received: 'Offer received',
  offer_accepted: 'Offer accepted',
  offer_declined: 'Offer declined',
  offer_expired: 'Offer expired',
  en_route_pickup: 'En route to pickup',
  arrived_pickup: 'Arrived at pickup',
  job_started: 'On trip started',
  job_completed: 'Job completed',
  driver_cancelled: 'Driver cancelled',
  rider_cancelled: 'Passenger cancelled',
  system_cancelled: 'System cancelled',
  admin_action: 'Admin action',
};

function eventLabel(type: string, payload?: Record<string, unknown>): string {
  if (type === 'admin_action') {
    const action = String(payload?.action || payload?.raw_event_type || '').toLowerCase();
    if (action.includes('force_complete') || action === 'admin_ride_force_complete') {
      return 'Admin force complete';
    }
    if (action.includes('force_cancel') || action === 'admin_ride_force_cancel') {
      return 'Admin force cancel';
    }
  }
  return (
    EVENT_TYPE_LABELS[type] ||
    type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

const STATUS_EVENT_TYPES: Record<string, string[]> = {
  enroute: ['en_route_pickup'],
  on_trip: ['job_started'],
  online: ['went_online'],
  offline: ['went_offline'],
};

function resolveEventTypesFilter(eventType: string, status: string): string | undefined | null {
  if (eventType !== 'all') {
    if (status !== 'all') {
      const allowed = STATUS_EVENT_TYPES[status] || [];
      return allowed.includes(eventType) ? eventType : null;
    }
    return eventType;
  }
  if (status !== 'all') {
    return (STATUS_EVENT_TYPES[status] || []).join(',') || undefined;
  }
  return undefined;
}

function readActivityFiltersFromUrl(): {
  serviceLine: ServiceLineFilter;
  eventType: string;
  status: string;
  sort: 'asc' | 'desc';
} {
  if (typeof window === 'undefined') {
    return { serviceLine: 'all', eventType: 'all', status: 'all', sort: 'desc' };
  }
  const q = new URLSearchParams(window.location.search);
  const sl = q.get('actLine') || 'all';
  const serviceLine: ServiceLineFilter =
    sl === 'roam_rides' || sl === 'roam_rush' || sl === 'fleet_ops' || sl === 'uber' ? sl : 'all';
  const sort = q.get('actSort') === 'asc' ? 'asc' : 'desc';
  return {
    serviceLine,
    eventType: q.get('actEvent') || 'all',
    status: q.get('actStatus') || 'all',
    sort,
  };
}

function writeActivityFiltersToUrl(next: {
  serviceLine: ServiceLineFilter;
  eventType: string;
  status: string;
  sort: 'asc' | 'desc';
}) {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  const setOrDelete = (key: string, value: string, def: string) => {
    if (!value || value === def) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  };
  setOrDelete('actLine', next.serviceLine, 'all');
  setOrDelete('actEvent', next.eventType, 'all');
  setOrDelete('actStatus', next.status, 'all');
  setOrDelete('actSort', next.sort, 'desc');
  window.history.replaceState({}, '', url.toString());
}

function laneName(line: string): string {
  if (line === 'roam_rush') return 'Roam Rush';
  if (line === 'roam_rides') return 'Roam Rides';
  if (line === 'fleet_ops') return 'Fleet ops';
  if (line === 'uber') return 'Uber';
  return line;
}

/** Small summary card: quiet label, big number, "—" when the number is unknown (never 0). */
function SummaryTile({
  label,
  value,
  loading,
}: {
  label: string;
  value: React.ReactNode | null | undefined;
  loading?: boolean;
}) {
  return (
    <div className="rfd-card flex min-h-[104px] flex-col !rounded-[20px] px-4 py-4 md:px-5">
      <p className="text-[14px] leading-5 text-[var(--rfd-body)]">{label}</p>
      {loading ? (
        <div className="rfd-skel mt-2 h-7 w-16 rounded-lg" aria-label="Loading" />
      ) : (
        <p className="rfd-num mt-1 text-[24px] font-extrabold leading-8 text-[var(--rfd-ink)]">{value ?? '—'}</p>
      )}
    </div>
  );
}

function CoverageBanner({
  coverage,
  honesty,
  tz,
}: {
  coverage: CoverageWindow[];
  honesty?: CoverageHonesty | null;
  tz: string;
}) {
  if (honesty?.message) {
    return (
      <div
        className="rounded-[20px] border-[1.5px] border-dashed border-[var(--rfd-border)] bg-[var(--rfd-panel)] px-5 py-4 text-[15px] text-[var(--rfd-body)]"
        data-testid="activity-coverage-banner"
        role="status"
      >
        {honesty.message}
      </div>
    );
  }
  const uncovered = coverage.filter((c) => !c.recorded);
  if (!uncovered.length) return null;
  const wholly = coverage.every((c) => !c.recorded);
  return (
    <div
      className="rounded-[20px] border-[1.5px] border-dashed border-[var(--rfd-border)] bg-[var(--rfd-panel)] px-5 py-4 text-[15px] text-[var(--rfd-body)]"
      data-testid="activity-coverage-banner"
      role="status"
    >
      {wholly
        ? uncovered[0]?.reason || 'Activity was not recorded for this window.'
        : `Some of this week wasn't recorded (from ${formatInFleetTz(uncovered[0].from, tz)}).`}
    </div>
  );
}

function UnsupportedPlatformState({ platform }: { platform: string }) {
  return (
    <div
      className="rfd rounded-[20px] border border-amber-200 bg-amber-50 px-5 py-6 text-[15px] text-amber-950"
      data-testid="activity-unsupported-platform"
      role="status"
    >
      <p className="font-medium">Per-event activity isn&apos;t available for {platform}.</p>
      <p className="mt-1 text-amber-800">
        {platform} reports weekly totals only — see Overview → Time Metrics.
      </p>
    </div>
  );
}

function emptyIdleCopy(
  honesty?: CoverageHonesty | null,
  opts?: { uberPlatform?: boolean },
): string {
  if (opts?.uberPlatform) {
    return 'No Uber activity timeline imported for this period. Add it in Data Center → Uber → Activity timeline.';
  }
  if (honesty && !honesty.presenceRecorded && honesty.tripsRecorded) {
    return 'Online and offline times were not recorded this week. Trips may still show below.';
  }
  if (honesty?.presenceRecorded) {
    return 'The driver was not online this week.';
  }
  return 'No activity this week.';
}

/** 3670 min → "about 2 days"; 95 min → "about 2 hours"; 12 min → "12 minutes". */
function plainLag(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60000));
  if (min < 60) return `${min} minute${min === 1 ? '' : 's'}`;
  const h = Math.round(min / 60);
  if (h < 36) return `about ${h} hour${h === 1 ? '' : 's'}`;
  const d = Math.round(h / 24);
  return `about ${d} days`;
}

export function DriverActivityTab({ driverId, selectedPlatforms }: DriverActivityTabProps) {
  const { period } = useDriverPeriod();
  const fleetTimezone = useFleetTimezone() || 'America/Jamaica';
  const from = period.from.toISOString();
  const to = period.to.toISOString();
  const weekLabel = `${format(period.from, 'MMM d')} – ${format(period.to, 'MMM d, yyyy')}`;
  const listRef = useRef<HTMLDivElement>(null);

  const platformFilter = useMemo(() => {
    if (!selectedPlatforms || selectedPlatforms.has('All') || selectedPlatforms.size === 0) {
      return null;
    }
    return [...selectedPlatforms][0];
  }, [selectedPlatforms]);

  const unsupported = platformFilter ? isUnsupportedActivityPlatform(platformFilter) : false;

  const initialFilters = useMemo(() => readActivityFiltersFromUrl(), []);
  const [serviceLine, setServiceLine] = useState<ServiceLineFilter>(initialFilters.serviceLine);
  const [eventType, setEventType] = useState<string>(initialFilters.eventType);
  const [statusFilter, setStatusFilter] = useState<string>(initialFilters.status);
  const [sort, setSort] = useState<'desc' | 'asc'>(initialFilters.sort);
  const [cursor, setCursor] = useState<string | null>(null);
  const [accumulated, setAccumulated] = useState<any[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState(false);
  const [focusedIdx, setFocusedIdx] = useState(0);
  const [filtersSheetOpen, setFiltersSheetOpen] = useState(false);

  const uberPlatform =
    Boolean(platformFilter) && String(platformFilter).trim().toLowerCase() === 'uber';
  const serviceLines = uberPlatform
    ? 'uber'
    : serviceLine === 'all'
      ? activityServiceLinesForPlatform(null)
      : serviceLine;
  const resolvedEventTypes = resolveEventTypesFilter(eventType, statusFilter);

  useEffect(() => {
    writeActivityFiltersToUrl({
      serviceLine,
      eventType,
      status: statusFilter,
      sort,
    });
  }, [serviceLine, eventType, statusFilter, sort]);

  const summaryQuery = useQuery({
    // v2: includes tripsCompleted / session / cancel counts for Activity cards
    queryKey: ['driverActivitySummary', 'v2', driverId, from, to, serviceLines],
    queryFn: () => api.getDriverActivitySummary(driverId, { from, to, serviceLines }),
    enabled: Boolean(driverId) && !unsupported,
    staleTime: 30_000,
  });

  const pageQuery = useQuery({
    queryKey: [
      'driverActivity',
      driverId,
      from,
      to,
      serviceLines,
      eventType,
      statusFilter,
      sort,
      cursor,
    ],
    queryFn: () =>
      api.getDriverActivity(driverId, {
        from,
        to,
        serviceLines,
        eventTypes: resolvedEventTypes || undefined,
        sort,
        cursor: cursor || undefined,
        limit: 200,
        platform: platformFilter || undefined,
      }),
    enabled: Boolean(driverId) && !unsupported && resolvedEventTypes !== null,
    staleTime: 60_000,
  });

  useEffect(() => {
    setCursor(null);
    setAccumulated([]);
  }, [driverId, from, to, serviceLines, eventType, statusFilter, sort, platformFilter]);

  useEffect(() => {
    if (resolvedEventTypes === null) {
      setAccumulated([]);
      return;
    }
    if (!pageQuery.data?.data) return;
    setAccumulated((prev) => {
      if (!cursor) return pageQuery.data.data;
      const seen = new Set(prev.map((r: any) => r.id));
      const next = [...prev];
      for (const row of pageQuery.data.data) {
        if (!seen.has(row.id)) next.push(row);
      }
      return next;
    });
  }, [pageQuery.data, cursor, resolvedEventTypes]);

  const events = accumulated;
  const dayGroups = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const e of events) {
      const day = fleetCalendarDay(e.occurred_at, fleetTimezone) || e.occurred_at.slice(0, 10);
      const list = map.get(day) || [];
      list.push(e);
      map.set(day, list);
    }
    return [...map.entries()];
  }, [events, fleetTimezone]);

  const handleExport = useCallback(async () => {
    setExporting(true);
    try {
      await api.downloadDriverActivityCsv(driverId, { from, to, serviceLines });
    } catch (e) {
      console.error('[activity] export failed', e);
    } finally {
      setExporting(false);
    }
  }, [driverId, from, to, serviceLines]);

  const onTimelineKeyDown = useCallback(
    (ev: React.KeyboardEvent) => {
      if (!events.length) return;
      if (ev.key === 'j' || ev.key === 'ArrowDown') {
        ev.preventDefault();
        setFocusedIdx((i) => Math.min(events.length - 1, i + 1));
      } else if (ev.key === 'k' || ev.key === 'ArrowUp') {
        ev.preventDefault();
        setFocusedIdx((i) => Math.max(0, i - 1));
      } else if (ev.key === 'Enter') {
        const row = events[focusedIdx];
        if (row?.job_ref) {
          setExpanded((prev) => {
            const next = new Set(prev);
            if (next.has(row.job_ref)) next.delete(row.job_ref);
            else next.add(row.job_ref);
            return next;
          });
        }
      } else if (ev.key === 'Escape') {
        setExpanded(new Set());
      }
    },
    [events, focusedIdx],
  );

  if (unsupported) {
    return <UnsupportedPlatformState platform={platformFilter || 'Uber'} />;
  }

  if (pageQuery.isLoading && !accumulated.length) {
    return (
      <div className="rfd space-y-3" data-testid="activity-loading">
        <TabLoadingSkeleton />
      </div>
    );
  }

  if (pageQuery.isError) {
    return (
      <div
        className="rfd flex flex-wrap items-center gap-3 rounded-[20px] border border-rose-200 bg-rose-50 px-5 py-4 text-[15px] text-rose-900 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200"
        role="alert"
      >
        <AlertTriangle className="h-5 w-5 shrink-0 text-rose-600" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          Failed to load activity. {(pageQuery.error as Error)?.message}
        </span>
        <button
          type="button"
          className="rfd-btn rfd-btn-secondary rfd-btn-sm max-sm:w-full"
          onClick={() => void pageQuery.refetch()}
        >
          Try again
        </button>
      </div>
    );
  }

  const payload = pageQuery.data;
  if (payload?.unsupportedPlatform) {
    return <UnsupportedPlatformState platform={payload.platform || platformFilter || 'Uber'} />;
  }

  const coverage: CoverageWindow[] = payload?.coverage || [];
  const honesty: CoverageHonesty | null = payload?.coverageHonesty || summaryQuery.data?.coverageHonesty || null;
  const whollyUncovered =
    (honesty && !honesty.presenceRecorded && !honesty.tripsRecorded) ||
    (coverage.length > 0 && coverage.every((c) => !c.recorded) && !honesty?.tripsRecorded);
  const summary = summaryQuery.data;
  const watermark = payload?.watermark as string | null | undefined;
  const lagMs = watermark ? Date.now() - Date.parse(watermark) : 0;
  const stale = lagMs > 15 * 60_000;
  const failedLanes = (payload?.lanes || []).filter((l: any) => !l.ok);

  const toggleCluster = (jobRef: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(jobRef)) next.delete(jobRef);
      else next.add(jobRef);
      return next;
    });
  };

  const filtersActive =
    serviceLine !== 'all' || eventType !== 'all' || statusFilter !== 'all' || sort !== 'desc';
  const clearFilters = () => {
    setServiceLine('all');
    setEventType('all');
    setStatusFilter('all');
    setSort('desc');
  };

  /** The four pickers; a row on desktop, stacked in the phone sheet. */
  const filterControls = (stacked: boolean) => {
    const trigger = cn(
      '!h-12 rounded-[14px] border-[1.5px] border-[var(--rfd-border)] bg-[var(--rfd-card)] px-4 text-[15px] font-medium text-[var(--rfd-ink)]',
      stacked ? 'w-full !h-14' : 'w-auto min-w-[180px]',
    );
    const prefix = (text: string) => <span className="mr-1 text-[var(--rfd-ink)]">{text} —</span>;
    return (
      <>
        <Select value={serviceLine} onValueChange={(v) => setServiceLine(v as ServiceLineFilter)}>
          <SelectTrigger className={trigger} aria-label="Service line">
            <span className="flex min-w-0 items-center">
              {prefix('Service line')}
              <SelectValue placeholder="All lines" />
            </span>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All lines</SelectItem>
            <SelectItem value="roam_rides">Roam Rides</SelectItem>
            <SelectItem value="roam_rush">Roam Rush</SelectItem>
            <SelectItem value="fleet_ops">Fleet ops</SelectItem>
            <SelectItem value="uber">Uber</SelectItem>
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger
            className={trigger}
            aria-label="Status"
            data-testid={stacked ? undefined : 'activity-status-filter'}
          >
            <span className="flex min-w-0 items-center">
              {prefix('Status')}
              <SelectValue placeholder="All statuses" />
            </span>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="enroute">Going to pickup</SelectItem>
            <SelectItem value="on_trip">On trip</SelectItem>
            <SelectItem value="online">Online / open</SelectItem>
            <SelectItem value="offline">Offline / unavailable</SelectItem>
          </SelectContent>
        </Select>
        <Select value={eventType} onValueChange={setEventType}>
          <SelectTrigger className={trigger} aria-label="Event type">
            <span className="flex min-w-0 items-center">
              {prefix('Event type')}
              <SelectValue placeholder="All events" />
            </span>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All events</SelectItem>
            <SelectItem value="went_online">Went online</SelectItem>
            <SelectItem value="went_offline">Went offline</SelectItem>
            <SelectItem value="offer_accepted">Offer accepted</SelectItem>
            <SelectItem value="arrived_pickup">Arrived at pickup</SelectItem>
            <SelectItem value="job_completed">Job completed</SelectItem>
            <SelectItem value="driver_cancelled">Driver cancelled</SelectItem>
            <SelectItem value="rider_cancelled">Passenger cancelled</SelectItem>
            <SelectItem value="admin_action">Admin action</SelectItem>
          </SelectContent>
        </Select>
        <Select value={sort} onValueChange={(v) => setSort(v as 'asc' | 'desc')}>
          <SelectTrigger className={trigger} aria-label="Sort">
            <span className="flex min-w-0 items-center">
              {prefix('Sort')}
              <SelectValue />
            </span>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="desc">Newest first</SelectItem>
            <SelectItem value="asc">Oldest first</SelectItem>
          </SelectContent>
        </Select>
      </>
    );
  };

  const exportButton = (
    <button
      type="button"
      className="rfd-btn rfd-btn-secondary max-md:!w-12 max-md:shrink-0 max-md:!px-0"
      disabled={exporting}
      onClick={() => void handleExport()}
      aria-label={exporting ? 'Downloading…' : 'Download list'}
    >
      <Download className="h-4 w-4 max-md:h-5 max-md:w-5" aria-hidden="true" />
      <span className="max-md:sr-only">{exporting ? 'Downloading…' : 'Download list'}</span>
    </button>
  );

  return (
    <div className="rfd space-y-4 md:space-y-5" data-testid="driver-activity-tab">
      {/* The settlement week picker lives in the driver page toolbar. */}
      {/* When nothing was recorded the block below says so; no second banner. */}
      {!whollyUncovered && <CoverageBanner coverage={coverage} honesty={honesty} tz={fleetTimezone} />}

      {failedLanes.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-3 rounded-[20px] border border-violet-200 bg-[#f3f0ff] px-5 py-4 text-[15px] text-[var(--rfd-ink)] dark:border-violet-900 dark:bg-violet-950/30"
          role="status"
        >
          <AlertTriangle className="h-5 w-5 shrink-0 text-[var(--rfd-primary)]" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            Some lanes failed to load: {failedLanes.map((l: any) => laneName(l.serviceLine)).join(', ')}. Their numbers show — (not 0).
          </span>
          <button type="button" className="rfd-btn rfd-btn-secondary rfd-btn-sm" onClick={() => void pageQuery.refetch()}>
            Try again
          </button>
        </div>
      )}

      {/* Phone: the seven numbers in one small card instead of seven big tiles. */}
      <dl className="rfd-card grid grid-cols-2 gap-x-4 gap-y-3 p-4 md:hidden" aria-label="Activity numbers">
        {[
          ['Online hours', summary?.onlineSeconds != null ? formatDuration(summary.onlineSeconds) : null],
          ['Offers accepted', summary?.offersAccepted],
          ['Trips completed', summary?.tripsCompleted],
          ['Driver cancelled', summary?.driverCancels],
          ['Passenger cancelled', summary?.riderCancels],
          ['Online sessions', summary?.onlineSessions],
          ['Offline sessions', summary?.offlineSessions],
        ].map(([label, value]) => (
          <div key={String(label)} className="min-w-0">
            <dt className="truncate text-[13px] text-[var(--rfd-muted)]">{label as string}</dt>
            <dd className="rfd-num truncate text-[20px] font-bold text-[var(--rfd-ink)]">
              {summaryQuery.isLoading ? <span className="rfd-skel mt-1 block h-6 w-14 rounded-lg" aria-label="Loading" /> : ((value as React.ReactNode) ?? '—')}
            </dd>
          </div>
        ))}
      </dl>
      <div
        className="hidden gap-3 md:grid md:grid-cols-4 md:gap-4 xl:grid-cols-7"
        data-testid="activity-summary-strip"
      >
        <SummaryTile
          label="Online hours"
          value={summary?.onlineSeconds != null ? formatDuration(summary.onlineSeconds) : null}
          loading={summaryQuery.isLoading}
        />
        <SummaryTile label="Offers accepted" value={summary?.offersAccepted} loading={summaryQuery.isLoading} />
        <SummaryTile label="Trips completed" value={summary?.tripsCompleted} loading={summaryQuery.isLoading} />
        <SummaryTile label="Driver cancelled" value={summary?.driverCancels} loading={summaryQuery.isLoading} />
        <SummaryTile label="Passenger cancelled" value={summary?.riderCancels} loading={summaryQuery.isLoading} />
        <SummaryTile label="Online sessions" value={summary?.onlineSessions} loading={summaryQuery.isLoading} />
        <SummaryTile label="Offline sessions" value={summary?.offlineSessions} loading={summaryQuery.isLoading} />
      </div>
      {summary?.basis && summary.basis !== 'event' && (
        <p className="text-[13px] text-[var(--rfd-muted)]">Counted from: {summary.basis}</p>
      )}

      {/* Tablet: the pickers in a row, Download under them. Desktop (Stitch): Download at the right end of the row. */}
      <div className="hidden flex-wrap items-center gap-3 md:flex" data-testid="activity-filters">
        {filterControls(false)}
        <div className="basis-full xl:hidden" aria-hidden="true" />
        <div className="xl:ml-auto">{exportButton}</div>
      </div>

      {/* Phone: one Filters button opens the pickers in a bottom sheet (Stitch phone). */}
      <div className="flex gap-3 md:hidden">
        <button
          type="button"
          className="rfd-btn rfd-btn-secondary flex-1"
          onClick={() => setFiltersSheetOpen(true)}
          aria-haspopup="dialog"
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          Filters
          {filtersActive ? (
            <span className="ml-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-indigo-600 px-1 text-[11px] font-bold text-white">
              on
            </span>
          ) : null}
        </button>
        {exportButton}
      </div>
      <Sheet open={filtersSheetOpen} onOpenChange={setFiltersSheetOpen}>
        <SheetContent side="bottom" className="rfd rfd-dialog rounded-t-[28px] !p-6">
          <span className="mx-auto mb-2 block h-1.5 w-12 rounded-full bg-[var(--rfd-border)]" aria-hidden="true" />
          <SheetHeader className="p-0 text-left">
            <SheetTitle>Filters</SheetTitle>
            <SheetDescription className="sr-only">Choose which activity to show.</SheetDescription>
          </SheetHeader>
          <div className="mt-4 flex flex-col gap-3">{filterControls(true)}</div>
          <div className="mt-6 flex items-center justify-between gap-3">
            <button
              type="button"
              className="min-h-12 rounded-[14px] px-4 text-[15px] font-semibold text-[var(--rfd-ink)] hover:bg-[var(--rfd-hover)] disabled:opacity-50"
              onClick={clearFilters}
              disabled={!filtersActive}
            >
              Clear all
            </button>
            <button type="button" className="rfd-btn rfd-btn-primary" onClick={() => setFiltersSheetOpen(false)}>
              Show {events.length} event{events.length === 1 ? '' : 's'}
            </button>
          </div>
          <button
            type="button"
            className="rfd-btn rfd-btn-secondary mt-3 w-full"
            onClick={() => setFiltersSheetOpen(false)}
          >
            Close
          </button>
        </SheetContent>
      </Sheet>

      {stale && (
        <div className="flex items-center gap-2 text-[13px] text-amber-700" role="status">
          <AlertTriangle className="h-3.5 w-3.5" />
          The newest activity here is {plainLag(lagMs)} old. New events may still be on the way.
        </div>
      )}

      {whollyUncovered ? (
        <div
          className="flex min-h-[140px] flex-col items-center justify-center gap-1 rounded-[24px] border-[1.5px] border-dashed border-[var(--rfd-border)] bg-[var(--rfd-card)] px-4 py-10 text-center"
          data-testid="activity-not-recorded"
        >
          <p className="text-[15px] font-semibold text-[var(--rfd-ink)]">
            {uberPlatform
              ? `No Uber activity timeline for ${weekLabel}.`
              : `Activity was not recorded for ${weekLabel}.`}
          </p>
          <p className="text-[14px] text-[var(--rfd-muted)]">
            {uberPlatform
              ? 'Choose another settlement week above, or import it in Data Center → Uber → Activity timeline.'
              : 'Use the settlement week picker to choose another week.'}
          </p>
        </div>
      ) : events.length === 0 ? (
        <div
          className="rfd-card px-4 py-10 text-center text-[15px]"
          data-testid="activity-empty-idle"
        >
          {emptyIdleCopy(honesty, { uberPlatform })}
          <p className="mt-2 text-[13px] text-[var(--rfd-muted)]">
            Showing {weekLabel}. Use the settlement week picker to choose another week.
          </p>
        </div>
      ) : (
        <div className="rfd-card p-4 md:p-6">
          <div
            ref={listRef}
            className="space-y-5 motion-safe:transition-opacity"
            role="list"
            aria-label="Driver activity timeline"
            tabIndex={0}
            onKeyDown={onTimelineKeyDown}
          >
            {dayGroups.map(([day, rows]) => (
              <div key={day}>
                <div className="sticky top-0 z-10 rounded-[14px] bg-[var(--rfd-panel)] px-4 py-2.5 text-[14px] font-semibold text-[var(--rfd-ink)]">
                  {formatInFleetTz(`${day}T12:00:00`, fleetTimezone, {
                    month: 'long',
                    day: 'numeric',
                    year: 'numeric',
                    timeZoneName: 'short',
                  })}
                </div>
                <ContentVisibilityList
                  items={rows}
                  estimateRowPx={52}
                  getKey={(e: any) => String(e.id)}
                  renderRow={(e: any) => {
                    const isPresence =
                      e.event_type === 'went_online' || e.event_type === 'went_offline';
                    const open = e.segmentOpen && e.event_type === 'went_online';
                    const jobRef = e.job_ref as string | null;
                    const clusterKids = jobRef
                      ? events.filter((x: any) => x.job_ref === jobRef && x.id !== e.id)
                      : [];
                    const isClusterHead =
                      !!jobRef &&
                      rows.find((x: any) => x.job_ref === jobRef)?.id === e.id &&
                      clusterKids.length > 0;
                    const isOpen = jobRef ? expanded.has(jobRef) : false;
                    const timeLabel = formatInFleetTz(e.occurred_at, fleetTimezone, {
                      hour: 'numeric',
                      minute: '2-digit',
                      timeZoneName: 'short',
                    });
                    const gapLabel =
                      e.segmentSeconds != null
                        ? `, ${formatDuration(e.segmentSeconds)} after the previous event`
                        : '';
                    const lane =
                      e.service_line === 'roam_rush'
                        ? { text: 'Rush', cls: 'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200' }
                        : e.service_line === 'fleet_ops'
                          ? { text: 'Ops', cls: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200' }
                          : e.service_line === 'uber'
                            ? { text: 'Uber', cls: 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200' }
                            : { text: 'Rides', cls: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-200' };

                    return (
                      <div
                        role="listitem"
                        className={`flex min-h-[52px] items-start gap-4 border-b border-[var(--rfd-line-soft)] px-2 py-3 text-[15px] last:border-b-0 hover:bg-[var(--rfd-hover)] md:px-4 ${
                          events[focusedIdx]?.id === e.id ? 'rounded-xl ring-2 ring-[var(--rfd-primary)]' : ''
                        }`}
                        aria-label={`${eventLabel(e.event_type, e.payload)} at ${timeLabel}${gapLabel}`}
                      >
                        <span className="mt-1.5 flex w-3 shrink-0 justify-center" aria-hidden>
                          <span
                            className={
                              e.event_type === 'went_online'
                                ? 'h-3 w-3 rounded-full bg-indigo-600'
                                : e.event_type === 'went_offline'
                                  ? 'h-2.5 w-2.5 rounded-[2px] bg-slate-500'
                                  : e.event_type === 'job_completed'
                                    ? 'h-2.5 w-2.5 rotate-45 rounded-[2px] bg-sky-400'
                                    : /cancel/.test(String(e.event_type))
                                      ? 'h-2 w-2 rounded-full bg-rose-600'
                                      : 'h-2 w-2 rounded-full bg-indigo-500'
                            }
                          />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            {isClusterHead ? (
                              <button
                                type="button"
                                className="inline-flex min-h-8 items-center gap-1 font-semibold text-[var(--rfd-ink)] underline-offset-2 hover:underline motion-reduce:transition-none"
                                aria-expanded={isOpen}
                                aria-controls={`cluster-${jobRef}`}
                                onClick={() => toggleCluster(jobRef!)}
                              >
                                Accepted {clusterKids.length + 1} trips
                                {isOpen ? (
                                  <ChevronDown className="h-4 w-4 rotate-180" />
                                ) : (
                                  <ChevronDown className="h-4 w-4" />
                                )}
                              </button>
                            ) : (
                              <span className="font-semibold text-[var(--rfd-ink)]">
                                {eventLabel(e.event_type, e.payload)}
                              </span>
                            )}
                            <span className="rfd-num text-[var(--rfd-body)]"><span className="hidden md:inline">· </span>{timeLabel}</span>
                            {isPresence && e.segmentSeconds != null && !open && (
                              <span className="rfd-num text-[var(--rfd-body)]" aria-hidden>
                                · {formatDuration(e.segmentSeconds)}
                              </span>
                            )}
                            {open && <span className="rfd-chip rfd-chip-dot rfd-chip-info !py-0.5 !text-[12px]">still online</span>}
                            {e.closedBy === 'timeout' && (
                              <span className="rfd-chip rfd-chip-neutral !py-0.5 !text-[12px]">app stopped reporting</span>
                            )}
                            {e.locationWithheld && (
                              <span
                                className="rfd-chip rfd-chip-neutral !py-0.5 !text-[12px]"
                                title="Requires drivers.location.view"
                              >
                                <Lock className="h-3 w-3" aria-hidden="true" /> Location hidden
                              </span>
                            )}
                          </div>
                          {isClusterHead && !isOpen ? (
                            <p className="mt-0.5 text-[14px] text-[var(--rfd-muted)]">
                              Tap to see the {clusterKids.length + 1} trips
                            </p>
                          ) : null}
                          {isClusterHead && isOpen && (
                            <ul
                              id={`cluster-${jobRef}`}
                              className="mt-2 space-y-1 border-l-2 border-[var(--rfd-line)] pl-3 motion-safe:animate-in"
                            >
                              {[e, ...clusterKids]
                                .sort((a, b) =>
                                  String(a.occurred_at).localeCompare(String(b.occurred_at)),
                                )
                                .map((child: any) => (
                                  <li key={child.id} className="text-[14px] text-[var(--rfd-body)]">
                                    {eventLabel(child.event_type, child.payload)}{' '}
                                    <span className="rfd-num text-[var(--rfd-muted)]">
                                      {formatInFleetTz(child.occurred_at, fleetTimezone, {
                                        hour: 'numeric',
                                        minute: '2-digit',
                                        timeZoneName: 'short',
                                      })}
                                    </span>
                                  </li>
                                ))}
                            </ul>
                          )}
                        </div>
                        <span className={`shrink-0 rounded-full px-3 py-1 text-[13px] font-semibold ${lane.cls}`}>
                          {lane.text}
                        </span>
                      </div>
                    );
                  }}
                />
              </div>
            ))}
          </div>

          {payload?.nextCursor && (
            <div className="flex justify-center pt-6">
              <button
                type="button"
                className="rfd-btn rfd-btn-secondary"
                onClick={() => setCursor(payload.nextCursor)}
                disabled={pageQuery.isFetching}
              >
                {pageQuery.isFetching ? 'Loading…' : 'Load more'}
              </button>
            </div>
          )}
        </div>
      )}

      <p className="text-[14px] text-[var(--rfd-muted)]" data-testid="activity-watermark">
        Showing {events.length} events
        {watermark
          ? ` · Data as of ${formatInFleetTz(watermark, fleetTimezone, { timeZoneName: 'short' })}`
          : null}
      </p>
    </div>
  );
}
