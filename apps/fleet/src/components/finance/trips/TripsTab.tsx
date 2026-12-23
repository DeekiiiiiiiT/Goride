/**
 * Ledgers › Trips — the new list (Stitch "Ledgers — Trips", docs/trip-ledger-review.md Screen 1, 6, 17, 18, 19).
 * Same reads as the old Trip Ledger: trips/search with paging + keyset, trips/stats, filtered export.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowDownLeft,
  BarChart3,
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
  Columns3,
  Download,
  Plus,
  ReceiptText,
  RotateCw,
  Route as RouteIcon,
  Search,
  Wallet,
} from 'lucide-react';
import {
  api as ledgerApi,
  getTripNetIncome,
  isAppLoggedTrip,
  isTripServerSortKey,
  toTripApiSortKey,
  TRIP_LEDGER_COLUMNS,
  tripCsvValue,
  useLedgerQuery,
  type TripFilterParams,
} from '@roam/platform-ops-ui';
import type { Trip } from '../../../types/data';
import { api } from '../../../services/api';
import { useLedgerPeriod } from '../../../contexts/LedgerPeriodContext';
import { Chip, Plate, cx, num, r } from '../../reports/reportsUi';
import { jmd } from '../ledgerUi';
import {
  FilterSheet,
  PhonePager,
  phoneListCls,
  PhoneRowCard,
  PhoneSearchRow,
  PhoneSelect,
  PhoneStats,
  QuietLine,
  SoftChip,
  deskCard,
  phoneBtn,
  softPanel,
  useLedgerMore,
} from '../ledgerPhone';
import { fieldClass } from '../../reports/Overlay';
import { shortDay } from './LogTripsDialog';
import { TripsColumnsPanel } from './TripsColumnsPanel';
import { TripsExportDialog } from './TripsExportDialog';
import {
  driverIdsForSearch,
  initials,
  isCancelled,
  jamaicaDay,
  isCourier,
  kmLabel,
  loadColumnKeys,
  minutesLabel,
  orderColumns,
  personName,
  platformName,
  saveColumnKeys,
  statusLabel,
  whenParts,
  type TripColumn,
} from './tripsTabModel';
import { PhoneFooter } from '../../phone/PhoneFrame';

type Entry = '' | 'platform' | 'manual';

interface Filters {
  search: string;
  platform: string;
  status: string;
  driverId: string;
  entry: Entry;
}

const EMPTY: Filters = { search: '', platform: '', status: '', driverId: '', entry: '' };

function readUrlFilters(): Filters {
  try {
    const sp = new URLSearchParams(window.location.search);
    const entry = sp.get('entry');
    return {
      search: sp.get('q') || '',
      platform: sp.get('platform') || '',
      status: sp.get('status') || '',
      driverId: sp.get('driver') || '',
      entry: entry === 'manual' || entry === 'platform' ? entry : '',
    };
  } catch {
    return { ...EMPTY };
  }
}

function readUrlSort(): { key: string | null; dir: 'asc' | 'desc' | null } {
  try {
    const sp = new URLSearchParams(window.location.search);
    const key = sp.get('sort');
    const dir = sp.get('dir');
    return {
      key: key && isTripServerSortKey(key) ? key : null,
      dir: dir === 'asc' || dir === 'desc' ? dir : null,
    };
  } catch {
    return { key: null, dir: null };
  }
}

export interface TripsTabProps {
  columnConfig?: Array<{ key: string; label: string; visible: boolean }>;
  drivers: Array<{ id: string; name: string }>;
  vehicles: Array<{ id: string; plate: string }>;
  justAdded: string[];
  canLog: boolean;
  onLogTrips: () => void;
  onOpenTrip: (trip: Trip) => void;
}

const PLATFORM_TONE: Record<string, string> = {
  Uber: 'bg-[#eaedff] text-[#464555] dark:bg-[#2a2a35] dark:text-[#a1a1aa]',
  InDrive: 'bg-[#ccfbf1] text-[#0f766e] dark:bg-[#042f2e] dark:text-[#5eead4]',
  Roam: 'bg-[#e2dfff] text-[#4f46e5] dark:bg-[#1e1b4b] dark:text-[#a5b4fc]',
};

function PlatformChips({ trip }: { trip: Trip }) {
  const name = platformName(trip.platform);
  return (
    <span className="inline-flex items-center gap-1.5 flex-wrap">
      <span className={cx('inline-flex px-2.5 py-0.5 rounded-full', r.xs, PLATFORM_TONE[name] || r.tone.grey)}>{name}</span>
      {isCourier(trip) ? <Chip tone="amber">Courier</Chip> : null}
    </span>
  );
}

function StatusChip({ trip }: { trip: Trip & { cancelActor?: string } }) {
  const label = statusLabel(trip);
  const tone = isCancelled(trip) ? 'red' : String(trip.status).toLowerCase() === 'completed' ? 'green' : 'grey';
  return (
    <Chip tone={tone}>
      <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />
      {label}
    </Chip>
  );
}

function StatementCheck({ trip }: { trip: Trip }) {
  if (platformName(trip.platform) !== 'Uber' || trip.paymentLineRollupMatch === undefined) return <span className={r.faint}>—</span>;
  return trip.paymentLineRollupMatch ? <Chip tone="green">Matches</Chip> : <Chip tone="amber">Check</Chip>;
}

function DriverCell({ trip }: { trip: Trip }) {
  const name = personName(trip.driverName);
  return (
    <span className="inline-flex items-center gap-2.5 min-w-0">
      <span className="inline-flex items-center justify-center w-8 h-8 shrink-0 rounded-full bg-[#eaedff] text-[#464555] text-[12px] font-semibold dark:bg-[#2a2a35] dark:text-[#a1a1aa]">
        {initials(name)}
      </span>
      <span className="truncate font-medium">{name}</span>
      {isAppLoggedTrip(trip) ? (
        <span className={cx('shrink-0 px-2 py-0.5 rounded-full', r.xs, r.tone.grey)}>Typed in</span>
      ) : null}
    </span>
  );
}

function money(v: unknown): React.ReactNode {
  const n = Number(v);
  return v == null || !Number.isFinite(n) ? <span className={r.faint}>—</span> : jmd(n);
}

function cellFor(col: TripColumn, trip: Trip, plateFor: (t: Trip) => string): React.ReactNode {
  switch (col.key) {
    case 'date': {
      const w = whenParts(trip.requestTime || trip.date);
      return (
        <span className="block leading-tight whitespace-nowrap">
          <span className="block">{w.day}</span>
          <span className={cx('block', r.small, r.muted)}>{w.time}</span>
        </span>
      );
    }
    case 'driver':
      return <DriverCell trip={trip} />;
    case 'vehicle': {
      const plate = plateFor(trip);
      return plate ? <Plate plate={plate} /> : <span className={r.faint}>—</span>;
    }
    case 'platform':
      return <PlatformChips trip={trip} />;
    case 'status':
      return <StatusChip trip={trip} />;
    case 'distance':
      return kmLabel(trip.distance);
    case 'duration':
      return minutesLabel(trip.duration);
    case 'amount':
      return money(trip.amount);
    case 'netIncome':
      return money(getTripNetIncome(trip as never));
    case 'paymentMethod':
      return trip.paymentMethod || <span className={r.faint}>—</span>;
    case 'cashCollected':
      return money(trip.cashCollected);
    case 'paymentLineRollupMatch':
      return <StatementCheck trip={trip} />;
    case 'tips':
    case 'surge':
    case 'tolls':
    case 'baseFare':
    case 'taxes':
    case 'airportFees':
    case 'waitTime':
    case 'serviceFee':
    case 'indriveNetIncome':
    case 'indriveBalanceDeduction': {
      const raw = tripCsvValue(trip as never, col.key);
      return raw === '' ? <span className={r.faint}>—</span> : jmd(Number(raw));
    }
    default: {
      const raw = tripCsvValue(trip as never, col.key);
      return raw === '' ? <span className={r.faint}>—</span> : raw;
    }
  }
}

function StatCard({
  icon,
  tone,
  label,
  value,
  sub,
  accent,
}: {
  icon: React.ReactNode;
  tone: string;
  label: string;
  value: React.ReactNode;
  sub: string;
  accent?: boolean;
}) {
  return (
    <div className={cx(r.card, 'p-4 sm:p-5 min-w-0')}>
      <div className="flex items-center gap-3">
        <span className={cx('inline-flex items-center justify-center w-10 h-10 rounded-full shrink-0', tone)}>{icon}</span>
        <span className={cx(r.label, r.muted)}>{label}</span>
      </div>
      <p className={cx(r.cardNumber, 'mt-4 truncate', accent ? 'text-[#3525cd] dark:text-[#a5b4fc]' : r.text)}>{value}</p>
      <p className={cx(r.small, r.muted, 'mt-1')}>{sub}</p>
    </div>
  );
}

function SelectBox({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  children: React.ReactNode;
}) {
  return (
    <select aria-label={label} className={cx(fieldClass.replace('w-full ', ''), 'w-auto min-w-[150px] pr-8')} value={value} onChange={(e) => onChange(e.target.value)}>
      {children}
    </select>
  );
}

export function TripsTab({ columnConfig, drivers, vehicles, justAdded, canLog, onLogTrips, onOpenTrip }: TripsTabProps) {
  const { period, setPeriod } = useLedgerPeriod();
  const [filters, setFilters] = useState<Filters>(readUrlFilters);
  const [searchText, setSearchText] = useState(filters.search);
  const [page, setPage] = useState(() => {
    try {
      return Math.max(0, Number(new URLSearchParams(window.location.search).get('page')) || 0);
    } catch {
      return 0;
    }
  });
  const [pageSize, setPageSize] = useState(50);
  const [sort, setSort] = useState(readUrlSort);
  const [cursor, setCursor] = useState<{ date: string; id: string } | null>(null);
  const [localColumns, setLocalColumns] = useState<string[]>(loadColumnKeys);
  const [showColumns, setShowColumns] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const lastRowsRef = useRef<Trip[]>([]);

  // Search waits for typing to stop.
  useEffect(() => {
    const t = window.setTimeout(() => {
      setFilters((f) => (f.search === searchText ? f : { ...f, search: searchText }));
    }, 300);
    return () => window.clearTimeout(t);
  }, [searchText]);

  // New week or new filters → back to page 1.
  const filterKey = JSON.stringify([filters, period.startDate, period.endDate, sort, pageSize]);
  const firstKey = useRef(filterKey);
  useEffect(() => {
    if (firstKey.current === filterKey) return;
    firstKey.current = filterKey;
    setPage(0);
    setCursor(null);
  }, [filterKey]);

  // Back/forward and ledger links put their filters in the address.
  useEffect(() => {
    const sync = () => {
      const next = readUrlFilters();
      setFilters(next);
      setSearchText(next.search);
      setSort(readUrlSort());
    };
    window.addEventListener('popstate', sync);
    window.addEventListener('goride:ledger-nav', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('goride:ledger-nav', sync);
    };
  }, []);

  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get('ledgerTab') && url.searchParams.get('ledgerTab') !== 'trips') return;
      const set = (k: string, v: string) => (v ? url.searchParams.set(k, v) : url.searchParams.delete(k));
      url.searchParams.set('ledgerTab', 'trips');
      set('q', filters.search);
      set('platform', filters.platform);
      set('status', filters.status);
      set('driver', filters.driverId);
      set('entry', filters.entry);
      set('page', page ? String(page) : '');
      set('sort', sort.key && sort.dir ? sort.key : '');
      set('dir', sort.key && sort.dir ? sort.dir : '');
      window.history.replaceState(window.history.state, '', url.toString());
    } catch {
      /* ignore */
    }
  }, [filters, page, sort]);

  const searchIds = useMemo(() => driverIdsForSearch(filters.search, drivers), [filters.search, drivers]);
  const searchMissed = searchIds !== null && searchIds.length === 0;

  const baseFilters = useMemo<Partial<TripFilterParams>>(() => {
    const f: Partial<TripFilterParams> = {
      startDate: period.startDate || undefined,
      endDate: period.endDate || undefined,
    };
    if (filters.platform) f.platform = filters.platform;
    if (filters.status) f.status = filters.status;
    if (filters.entry) f.tripType = filters.entry;
    let ids = searchIds;
    if (filters.driverId) ids = ids === null ? [filters.driverId] : ids.filter((id) => id === filters.driverId);
    if (ids) f.driverIds = ids;
    return f;
  }, [period.startDate, period.endDate, filters.platform, filters.status, filters.entry, filters.driverId, searchIds]);
  const noMatch = searchMissed || (Array.isArray(baseFilters.driverIds) && baseFilters.driverIds.length === 0);

  const dateDesc = (!sort.key && !sort.dir) || (sort.key === 'date' && sort.dir !== 'asc');
  const rowFilters = useMemo(() => {
    const useKeyset = page > 0 && dateDesc && !!cursor;
    return {
      ...baseFilters,
      limit: pageSize,
      ...(useKeyset ? { cursorDate: cursor!.date, cursorId: cursor!.id, offset: page * pageSize } : { offset: page * pageSize }),
      ...(sort.key && sort.dir ? { sortKey: toTripApiSortKey(sort.key), sortDir: sort.dir } : {}),
    };
  }, [baseFilters, page, pageSize, sort, cursor, dateDesc]);

  const rowsQuery = useLedgerQuery<{ data: Trip[]; total: number }>({
    domain: 'trips',
    filters: rowFilters as never,
    queryFn: (f) => ledgerApi.getTripsFiltered(f as TripFilterParams) as never,
    enabled: !noMatch,
  });
  const statsQuery = useQuery({
    queryKey: ['tripLedgerStats', baseFilters],
    queryFn: () => ledgerApi.getTripStats(baseFilters as TripFilterParams),
    enabled: !noMatch,
    staleTime: 30_000,
  });

  const trips = noMatch ? [] : rowsQuery.data?.data || [];
  const total = noMatch ? 0 : rowsQuery.data?.total || 0;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  useEffect(() => {
    lastRowsRef.current = trips;
  }, [trips]);

  const anyFilter = !!(filters.search || filters.platform || filters.status || filters.driverId || filters.entry);
  const emptyWeek = !noMatch && !rowsQuery.isLoading && !rowsQuery.isError && total === 0 && !anyFilter;
  const lastDayQuery = useQuery({
    queryKey: ['tripsLastDay', period.startDate],
    queryFn: () => api.getLastDayWithTrips(period.startDate),
    enabled: emptyWeek && !!period.startDate,
    staleTime: 5 * 60_000,
  });

  const plateById = useMemo(() => new Map(vehicles.map((v) => [v.id, v.plate])), [vehicles]);
  const plateFor = (t: Trip) => String(t.vehiclePlate || (t.vehicleId ? plateById.get(t.vehicleId) || '' : ''));

  const columnKeys = columnConfig ? columnConfig.filter((c) => c.visible).map((c) => c.key) : localColumns;
  const sharedLabel = (key: string) =>
    columnConfig?.find((c) => c.key === key)?.label || TRIP_LEDGER_COLUMNS.find((c) => c.key === key)?.label;
  const columns = orderColumns(columnKeys, sharedLabel);
  const justAddedSet = useMemo(() => new Set(justAdded), [justAdded]);

  function goToPage(next: number) {
    if (next > page) {
      const last = lastRowsRef.current[lastRowsRef.current.length - 1];
      const d = jamaicaDay(last?.date);
      setCursor(d && last?.id ? { date: d, id: String(last.id) } : null);
    } else {
      setCursor(null);
    }
    setPage(next);
  }

  function toggleSort(col: TripColumn) {
    if (!col.sortKey) return;
    setSort((s) => {
      if (s.key !== col.sortKey) return { key: col.sortKey!, dir: 'desc' };
      if (s.dir === 'desc') return { key: col.sortKey!, dir: 'asc' };
      return { key: null, dir: null };
    });
  }

  function clearFilters() {
    setFilters({ ...EMPTY });
    setSearchText('');
  }

  function goToDay(day: string) {
    // Pay weeks run Monday to Sunday.
    const d = new Date(`${day}T12:00:00Z`);
    const back = (d.getUTCDay() + 6) % 7;
    d.setUTCDate(d.getUTCDate() - back);
    const start = d.toISOString().slice(0, 10);
    d.setUTCDate(d.getUTCDate() + 6);
    setPeriod({ startDate: start, endDate: d.toISOString().slice(0, 10) });
  }

  const s = statsQuery.data as Record<string, number> | undefined;
  const statsBusy = statsQuery.isLoading && !noMatch;
  const statVal = (v: React.ReactNode) => (statsBusy ? <span className={cx(r.skeleton, 'inline-block h-7 w-24 align-middle')} /> : v);
  const showing = total === 0 ? 0 : page * pageSize + 1;
  const filterCount = [filters.platform, filters.status, filters.driverId, filters.entry].filter(Boolean).length;
  const refreshAll = () => {
    void rowsQuery.refetch();
    void statsQuery.refetch();
  };

  // Phone: Refresh, Columns, Export and the other numbers sit in the page's ⋯ sheet.
  useLedgerMore('trips', {
    actions: [
      { id: 'refresh', label: 'Refresh', icon: <RotateCw />, onClick: refreshAll },
      ...(!columnConfig
        ? [{ id: 'columns', label: 'Columns', icon: <Columns3 />, onClick: () => setShowColumns(true), disabled: total === 0 && !anyFilter }]
        : []),
      { id: 'export', label: 'Export', icon: <Download />, onClick: () => setShowExport(true), disabled: total === 0 },
    ],
    numbers: [
      { label: 'Completed', value: num(s?.completed ?? 0) },
      { label: 'Cancelled', value: num(s?.cancelled ?? 0) },
      { label: 'Average trip', value: s?.completed ? jmd(s.avgAmount) : '—', sub: 'Completed trips' },
      { label: 'Average distance', value: s?.avgDistance ? kmLabel(s.avgDistance) : '—', sub: 'Trips with distance' },
    ],
  });

  return (
    <section className={cx(deskCard, 'lg:overflow-hidden space-y-4 lg:space-y-0', r.text)} data-testid="trips-tab">
      {/* Phone (Stitch screen 72): search + filter sheet, Log trips, three number cards. */}
      <div className="space-y-4 max-md:hidden lg:hidden">
        <PhoneSearchRow
          value={searchText}
          onChange={setSearchText}
          placeholder="Search by driver"
          filterCount={filterCount}
          onFilter={() => setShowFilters(true)}
        />
        {canLog ? (
          <PhoneFooter>
          <button type="button" className={phoneBtn.primary} onClick={onLogTrips} data-testid="log-trips-open-phone">
            <Plus className="w-5 h-5" /> Log trips
          </button>
          </PhoneFooter>
        ) : null}
        <PhoneStats
          items={[
            {
              label: 'Trips',
              value: statVal(num(s?.totalTrips ?? 0)),
              sub: `${num(s?.completed ?? 0)} completed · ${num(s?.cancelled ?? 0)} cancelled`,
            },
            { label: 'Money in', value: statVal(jmd(s?.totalEarnings ?? 0)), sub: 'Fares this week' },
            {
              label: 'Cash collected',
              value: statVal(jmd(s?.totalCashCollected ?? 0)),
              sub: 'Held until settled',
              valueClass: 'text-[#3525cd] dark:text-[#a5b4fc]',
              tone: 'brand',
            },
            { label: 'Average trip', value: statVal(s?.completed ? jmd(s.avgAmount) : '—'), slimOnly: true },
          ]}
        />
        {total > 0 && !rowsQuery.isLoading ? (
          <QuietLine>
            Showing {num(showing)}–{num(Math.min(total, (page + 1) * pageSize))} of {num(total)} trips · Page {page + 1} of {pages}
          </QuietLine>
        ) : null}
      </div>
      {showFilters ? (
        <FilterSheet onClose={() => setShowFilters(false)} onReset={clearFilters}>
          <PhoneSelect label="Platform" value={filters.platform} onChange={(v) => setFilters((f) => ({ ...f, platform: v }))}>
            <option value="">All platforms</option>
            <option value="Uber">Uber</option>
            <option value="InDrive">InDrive</option>
            <option value="Roam">Roam</option>
          </PhoneSelect>
          <PhoneSelect label="Status" value={filters.status} onChange={(v) => setFilters((f) => ({ ...f, status: v }))}>
            <option value="">All statuses</option>
            <option value="Completed">Completed</option>
            <option value="Cancelled">Cancelled</option>
            <option value="Processing">In progress (any date)</option>
          </PhoneSelect>
          <PhoneSelect label="Driver" value={filters.driverId} onChange={(v) => setFilters((f) => ({ ...f, driverId: v }))}>
            <option value="">All drivers</option>
            {drivers.map((d) => (
              <option key={d.id} value={d.id}>
                {personName(d.name)}
              </option>
            ))}
          </PhoneSelect>
          <PhoneSelect label="Uploaded or typed in" value={filters.entry} onChange={(v) => setFilters((f) => ({ ...f, entry: v as Entry }))}>
            <option value="">Uploaded and typed in</option>
            <option value="platform">Uploaded only</option>
            <option value="manual">Typed in only</option>
          </PhoneSelect>
          <PhoneSelect label="Sort" value={sort.key && sort.dir ? `${sort.key}:${sort.dir}` : ''} onChange={(v) => {
            const [key, dir] = v.split(':');
            setSort(key && (dir === 'asc' || dir === 'desc') ? { key, dir } : { key: null, dir: null });
          }}>
            <option value="">Newest first</option>
            {columns.filter((c) => c.sortKey).flatMap((c) => [
              <option key={`${c.sortKey}:desc`} value={`${c.sortKey}:desc`}>{c.label} · high to low</option>,
              <option key={`${c.sortKey}:asc`} value={`${c.sortKey}:asc`}>{c.label} · low to high</option>,
            ])}
          </PhoneSelect>
        </FilterSheet>
      ) : null}

      {/* Title + buttons */}
      <div className="hidden lg:flex flex-wrap items-start justify-between gap-4 px-4 sm:px-8 pt-6 sm:pt-8">
        <div>
          <h2 className={r.h2}>Trips</h2>
          <p className={cx(r.body, r.muted, 'mt-1')}>Uploaded Uber trips and the InDrive and Roam trips you type in.</p>
        </div>
        <div className="flex flex-wrap gap-2 w-full sm:w-auto">
          <button type="button" className={r.btn} onClick={() => { void rowsQuery.refetch(); void statsQuery.refetch(); }}>
            <RotateCw className={cx('w-4 h-4', rowsQuery.isFetching && 'animate-spin')} /> Refresh
          </button>
          {!columnConfig ? (
            <button type="button" className={r.btn} onClick={() => setShowColumns(true)} disabled={total === 0 && !anyFilter}>
              <Columns3 className="w-4 h-4" /> Columns
            </button>
          ) : null}
          <button type="button" className={r.btn} onClick={() => setShowExport(true)} disabled={total === 0}>
            <Download className="w-4 h-4" /> Export
          </button>
          {canLog ? (
            <button type="button" className={cx(r.btnPrimary, 'w-full sm:w-auto')} onClick={onLogTrips} data-testid="log-trips-open">
              <Plus className="w-4 h-4" /> Log trips
            </button>
          ) : null}
        </div>
      </div>

      {/* Filters */}
      <div className="hidden lg:flex flex-wrap items-center gap-3 px-4 sm:px-8 pt-6">
        <label className="relative flex-1 min-w-[220px]">
          <span className="sr-only">Search by driver</span>
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#777587]" aria-hidden="true" />
          <input
            className={cx(fieldClass, 'pl-10')}
            placeholder="Search by driver"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
        </label>
        <SelectBox label="Platform" value={filters.platform} onChange={(v) => setFilters((f) => ({ ...f, platform: v }))}>
          <option value="">All platforms</option>
          <option value="Uber">Uber</option>
          <option value="InDrive">InDrive</option>
          <option value="Roam">Roam</option>
        </SelectBox>
        <SelectBox label="Status" value={filters.status} onChange={(v) => setFilters((f) => ({ ...f, status: v }))}>
          <option value="">All statuses</option>
          <option value="Completed">Completed</option>
          <option value="Cancelled">Cancelled</option>
          <option value="Processing">In progress (any date)</option>
        </SelectBox>
        <SelectBox label="Driver" value={filters.driverId} onChange={(v) => setFilters((f) => ({ ...f, driverId: v }))}>
          <option value="">All drivers</option>
          {drivers.map((d) => (
            <option key={d.id} value={d.id}>
              {personName(d.name)}
            </option>
          ))}
        </SelectBox>
        <SelectBox label="Uploaded or typed in" value={filters.entry} onChange={(v) => setFilters((f) => ({ ...f, entry: v as Entry }))}>
          <option value="">Uploaded and typed in</option>
          <option value="platform">Uploaded only</option>
          <option value="manual">Typed in only</option>
        </SelectBox>
        <span className={cx(r.small, r.muted, 'whitespace-nowrap')}>{rowsQuery.isLoading && !noMatch ? '…' : `${num(total)} trips`}</span>
      </div>

      {/* Stats */}
      <div className="hidden lg:grid gap-3 sm:gap-4 grid-cols-2 lg:grid-cols-5 px-4 sm:px-8 py-6">
        <StatCard
          icon={<ReceiptText className="w-5 h-5" />}
          tone={r.tone.indigo}
          label="Trips"
          value={statVal(num(s?.totalTrips ?? 0))}
          sub={`${num(s?.completed ?? 0)} completed · ${num(s?.cancelled ?? 0)} cancelled`}
        />
        <StatCard
          icon={<ArrowDownLeft className="w-5 h-5" />}
          tone={r.tone.green}
          label="Money in"
          value={statVal(jmd(s?.totalEarnings ?? 0))}
          sub="Fares this week"
        />
        <StatCard
          icon={<BarChart3 className="w-5 h-5" />}
          tone={r.tone.indigo}
          label="Average trip"
          value={statVal(s?.completed ? jmd(s.avgAmount) : '—')}
          sub="Completed trips"
        />
        <StatCard
          icon={<RouteIcon className="w-5 h-5" />}
          tone={r.tone.indigo}
          label="Average distance"
          value={statVal(s?.avgDistance ? kmLabel(s.avgDistance) : '—')}
          sub="Trips with distance"
        />
        <StatCard
          icon={<Wallet className="w-5 h-5" />}
          tone={r.tone.indigo}
          label="Cash collected"
          value={statVal(jmd(s?.totalCashCollected ?? 0))}
          sub="Held by drivers until settled"
          accent
        />
      </div>

      {/* Table / cards / states */}
      {rowsQuery.isError && !noMatch ? (
        <div className="lg:px-8 lg:pb-8">
          <div className="rounded-2xl border border-[#ffdad6] bg-[#fff5f4] p-5 flex flex-wrap items-center gap-4 dark:bg-[#3b1414] dark:border-[#7f1d1d]" role="alert">
            <AlertCircle className="w-5 h-5 text-[#ba1a1a] dark:text-[#ffb4ab]" aria-hidden="true" />
            <div className="flex-1 min-w-[200px]">
              <p className={cx(r.label, r.red)}>The trips didn't load</p>
              <p className={cx(r.small, r.muted, 'mt-1')}>
                {rowsQuery.error instanceof Error ? rowsQuery.error.message : 'Something went wrong.'}
              </p>
            </div>
            <button type="button" className={r.btn} onClick={() => void rowsQuery.refetch()}>
              <RotateCw className="w-4 h-4" /> Try again
            </button>
          </div>
        </div>
      ) : rowsQuery.isLoading && !noMatch ? (
        <div className="lg:px-8 lg:pb-8 space-y-3" aria-busy="true" aria-label="Loading trips">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className={cx(r.skeleton, 'h-12 w-full')} />
          ))}
        </div>
      ) : total === 0 ? (
        <div className="px-4 lg:px-8 pb-10 pt-8 lg:pt-4 text-center max-lg:rounded-[24px] max-lg:bg-white max-lg:border max-lg:border-[#eef0f6] dark:max-lg:bg-slate-900 dark:max-lg:border-slate-800" data-testid="trips-empty">
          <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-[#eaedff] text-[#4f46e5] dark:bg-[#1e1b4b] dark:text-[#a5b4fc]">
            <ReceiptText className="w-6 h-6" aria-hidden="true" />
          </span>
          {anyFilter || noMatch ? (
            <>
              <h3 className={cx(r.h3, 'mt-4')}>No trips match these filters</h3>
              <p className={cx(r.body, r.muted, 'mt-1')}>
                {searchMissed ? `No driver is called "${filters.search}".` : 'Try another platform, status or driver.'}
              </p>
              <button type="button" className={cx(r.btn, 'mt-5')} onClick={clearFilters}>
                Clear filters
              </button>
            </>
          ) : (
            <>
              <h3 className={cx(r.h3, 'mt-4')}>No trips this week yet</h3>
              <p className={cx(r.body, r.muted, 'mt-1')}>
                {period.startDate ? `${shortDay(period.startDate)} – ${shortDay(period.endDate)}. ` : ''}
                Upload the Uber statement or type in InDrive and Roam trips.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-3">
                {canLog ? (
                  <button type="button" className={cx(r.btnPrimary, "hidden lg:inline-flex")} onClick={onLogTrips}>
                    <Plus className="w-4 h-4" /> Log trips
                  </button>
                ) : null}
                {lastDayQuery.data ? (
                  <button type="button" className={r.btn} onClick={() => goToDay(lastDayQuery.data as string)}>
                    Go to the last week with trips ({shortDay(lastDayQuery.data as string)})
                  </button>
                ) : null}
              </div>
            </>
          )}
        </div>
      ) : (
        <>
          {/* Wide screens: table */}
          <div className="hidden lg:block overflow-x-auto border-t border-[#c7c4d8]/60 dark:border-[#2a2a35]">
            <table className="w-full min-w-[1120px]">
              <thead className="bg-[#f2f3ff] dark:bg-[#1f1f2a]">
                <tr>
                  {columns.map((col) => {
                    const on = col.sortKey && sort.key === col.sortKey;
                    return (
                      <th
                        key={col.key}
                        className={cx(r.th, 'first:pl-4 sm:first:pl-8 last:pr-4 sm:last:pr-8', col.align === 'right' && 'text-right')}
                        aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                      >
                        {col.sortKey ? (
                          <button
                            type="button"
                            className={cx('inline-flex items-center gap-1 min-h-[44px] hover:text-[#131b2e] dark:hover:text-[#f8fafc]', col.align === 'right' && 'flex-row-reverse')}
                            onClick={() => toggleSort(col)}
                          >
                            {col.label}
                            {on ? (
                              sort.dir === 'asc' ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronsUpDown className="w-3.5 h-3.5 opacity-60" />
                            )}
                          </button>
                        ) : (
                          col.label
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className={cx(rowsQuery.isFetching && 'opacity-70 transition-opacity')}>
                {trips.map((trip) => {
                  const fresh = justAddedSet.has(trip.id);
                  return (
                    <tr
                      key={trip.id}
                      data-testid="trip-row"
                      className={cx(
                        r.row,
                        'cursor-pointer hover:bg-[#f2f3ff]/70 dark:hover:bg-[#1f1f2a] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#4f46e5]',
                        fresh && 'bg-[#e2dfff]/40 dark:bg-[#1e1b4b]/40',
                      )}
                      tabIndex={0}
                      aria-label="Open this trip"
                      onClick={() => onOpenTrip(trip)}
                      onKeyDown={(ev) => {
                        if (ev.key === 'Enter' || ev.key === ' ') {
                          ev.preventDefault();
                          onOpenTrip(trip);
                        }
                      }}
                    >
                      {columns.map((col) => (
                        <td key={col.key} className={cx(r.td, 'first:pl-4 sm:first:pl-8 last:pr-4 sm:last:pr-8', col.align === 'right' && 'text-right whitespace-nowrap')}>
                          {cellFor(col, trip, plateFor)}
                          {fresh && col.key === 'date' ? (
                            <span className="mt-1 inline-block">
                              <Chip tone="indigo">Just added</Chip>
                            </span>
                          ) : null}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Phones: cards */}
          <ul className={cx('lg:hidden space-y-4', phoneListCls, rowsQuery.isFetching && 'opacity-70 transition-opacity')} aria-label="Trips">
            {trips.map((trip) => {
              const w = whenParts(trip.requestTime || trip.date);
              const plate = plateFor(trip);
              const fresh = justAddedSet.has(trip.id);
              const platform = platformName(trip.platform);
              const cancelled = isCancelled(trip);
              const net = getTripNetIncome(trip as never);
              const check =
                platform !== 'Uber' || trip.paymentLineRollupMatch === undefined ? '—' : trip.paymentLineRollupMatch ? 'Matches' : 'Check';
              return (
                <PhoneRowCard
                  key={trip.id}
                  testId="trip-card"
                  highlight={fresh}
                  when={`${w.day} · ${w.time}`}
                  amount={money(trip.amount)}
                  name={personName(trip.driverName)}
                  plate={plate || null}
                  right={
                    <>
                      <SoftChip tone={platform === 'InDrive' ? 'teal' : platform === 'Roam' ? 'indigo' : 'ink'}>{platform}</SoftChip>
                      <SoftChip tone={cancelled ? 'red' : String(trip.status).toLowerCase() === 'completed' ? 'sky' : 'grey'}>{statusLabel(trip)}</SoftChip>
                    </>
                  }
                  chips={
                    fresh || isCourier(trip) || isAppLoggedTrip(trip) ? (
                      <>
                        {fresh ? <SoftChip tone="indigo">Just added</SoftChip> : null}
                        {isCourier(trip) ? <SoftChip tone="amber">Courier</SoftChip> : null}
                        {isAppLoggedTrip(trip) ? <SoftChip>Typed in</SoftChip> : null}
                      </>
                    ) : null
                  }
                  lines={
                    <div className={cx(softPanel, 'px-3 py-2.5 text-[13px] leading-5 text-[#475569] tabular-nums dark:text-slate-300')}>
                      <p>
                        {cancelled ? '— km · — min' : `${kmLabel(trip.distance)} · ${minutesLabel(trip.duration)}`} · {net == null ? '—' : jmd(cancelled ? 0 : net)} net
                      </p>
                      <p>
                        {trip.paymentMethod || '—'} · Cash collected {jmd(Number(trip.cashCollected) || 0)} · Statement check {check}
                      </p>
                    </div>
                  }
                  slimLine={[trip.paymentMethod, `collected ${jmd(Number(trip.cashCollected) || 0)}`].filter(Boolean).join(' · ')}
                  slimChips={
                    <>
                      {fresh ? <SoftChip tone="indigo">Just added</SoftChip> : null}
                      {check === 'Check' ? <SoftChip tone="amber">Check statement</SoftChip> : null}
                      {String(trip.status).toLowerCase() === 'completed' ? null : <SoftChip tone={cancelled ? 'red' : 'grey'}>{statusLabel(trip)}</SoftChip>}
                      <SoftChip tone={platform === 'InDrive' ? 'teal' : platform === 'Roam' ? 'indigo' : 'ink'}>{platform}</SoftChip>
                    </>
                  }
                  action="View trip"
                  onOpen={() => onOpenTrip(trip)}
                />
              );
            })}
          </ul>
          <div className="lg:hidden">
            <PhonePager page={page} pageSize={pageSize} total={total} noun="trips" onPage={goToPage} />
          </div>

          {/* Paging */}
          <div className="hidden lg:flex flex-wrap items-center justify-between gap-3 px-4 sm:px-8 py-4 border-t border-[#c7c4d8]/60 dark:border-[#2a2a35]">
            <p className={cx(r.small, r.muted)}>
              Showing {num(showing)}–{num(Math.min(total, (page + 1) * pageSize))} of {num(total)} trips
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <span className={cx(r.small, r.muted)}>Rows</span>
              <select
                aria-label="Rows per page"
                className={cx(fieldClass, 'w-auto')}
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
              >
                {[25, 50, 100].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              <button type="button" className={r.btn} disabled={page === 0} onClick={() => goToPage(page - 1)}>
                ‹ Previous
              </button>
              <span className={cx(r.small, 'px-1')}>
                Page {page + 1} of {pages}
              </span>
              <button type="button" className={r.btn} disabled={page + 1 >= pages} onClick={() => goToPage(page + 1)}>
                Next ›
              </button>
            </div>
          </div>
        </>
      )}

      {showColumns ? (
        <TripsColumnsPanel
          value={localColumns}
          onChange={(keys) => {
            setLocalColumns(keys);
            saveColumnKeys(keys);
          }}
          onClose={() => setShowColumns(false)}
        />
      ) : null}
      {showExport ? (
        <TripsExportDialog
          total={total}
          pageTrips={trips}
          columns={columns}
          filters={baseFilters as TripFilterParams}
          weekLabel={period.startDate ? `${shortDay(period.startDate)} – ${shortDay(period.endDate)}` : 'All dates'}
          canChangeColumns={!columnConfig}
          onChangeColumns={() => {
            setShowExport(false);
            setShowColumns(true);
          }}
          onClose={() => setShowExport(false)}
          plateFor={plateFor}
        />
      ) : null}
    </section>
  );
}
