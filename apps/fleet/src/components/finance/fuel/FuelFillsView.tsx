/**
 * Ledgers › Fuel › Fill-ups (Stitch: ledgers_fuel_tab_fill_ups_view, fuel_a_week_with_no_fill_ups_yet,
 * fuel_loading_and_a_table_that_failed_to_load, phone_390px_fuel_fill_ups_and_a_fill).
 * Same reads as the old Fuel Management Ledger (fuel-entries list), plus the week totals from the database.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
  Columns3,
  Download,
  Droplet,
  Flag,
  Fuel,
  RotateCw,
  Search,
  Tag,
} from 'lucide-react';
import { useLedgerQuery } from '@roam/platform-ops-ui';
import type { FuelEntry } from '../../../types/fuel';
import { fuelService } from '../../../services/fuelService';
import { useLedgerPeriod } from '../../../contexts/LedgerPeriodContext';
import { Chip, Plate, cx, num, r } from '../../reports/reportsUi';
import { fieldClass } from '../../reports/Overlay';
import { ErrorBox, Paging, Person, SelectBox, Shimmer, StatCard, dayLabel, type DriverOption, type VehicleOption, jmd } from '../ledgerUi';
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
  phoneCard,
  softPanel,
  softTone,
  useLedgerMore,
} from '../ledgerPhone';
import { FuelCardHeader, type FuelView } from './FuelCardHeader';
import { FuelColumnsPanel } from './FuelColumnsPanel';
import { FuelExportDialog } from './FuelExportDialog';
import { FuelFillSidePanel } from './FuelFillSidePanel';
import {
  CHECKS,
  FILL_TYPES,
  PAID_BY,
  TANKS,
  checkChip,
  fillWhen,
  km,
  litres,
  loadFuelColumns,
  matchSearch,
  orderFuelColumns,
  paidBy,
  pricePerL,
  saveFuelColumns,
  stationLines,
  tankLabel,
  weekOf,
  type FuelColumn,
} from './fuelTabModel';

interface Filters {
  paymentSource: string;
  type: string;
  entryMode: string;
  auditStatus: string;
}
const EMPTY: Filters = { paymentSource: '', type: '', entryMode: '', auditStatus: '' };

export interface AdminColumn {
  key: string;
  label: string;
  visible: boolean;
}

/** Old admin column keys → new table keys (Super Admin ledger config). */
const ADMIN_KEY: Record<string, string> = { entryMode: 'tank', isFullTank: 'tank', auditStatus: 'check', geolocation: 'geofence' };

export function FuelFillsView({
  view,
  onView,
  drivers,
  vehicles,
  columnConfig,
}: {
  view: FuelView;
  onView: (v: FuelView) => void;
  drivers: DriverOption[];
  vehicles: VehicleOption[];
  columnConfig?: AdminColumn[];
}) {
  const { period, setPeriod } = useLedgerPeriod();
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [sort, setSort] = useState<{ key: string | null; dir: 'asc' | 'desc' | null }>({ key: null, dir: null });
  const [localColumns, setLocalColumns] = useState<string[]>(loadFuelColumns);
  const [showColumns, setShowColumns] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [open, setOpen] = useState<FuelEntry | null>(null);
  const [showFilters, setShowFilters] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setSearch(searchText), 300);
    return () => window.clearTimeout(t);
  }, [searchText]);
  useEffect(() => setPage(0), [filters, search, period.startDate, period.endDate, sort, pageSize]);

  const driverName = useMemo(() => {
    const m = new Map(drivers.map((d) => [d.id, d.name]));
    return (id?: string, fallback?: string) => (id && m.get(id)) || fallback || '';
  }, [drivers]);
  const car = useMemo(() => {
    const m = new Map(vehicles.map((v) => [v.id, v]));
    return (id?: string) => (id ? m.get(id) : undefined);
  }, [vehicles]);

  const matched = useMemo(() => matchSearch(search, drivers, vehicles), [search, drivers, vehicles]);
  const startDate = period.startDate;
  const endDate = period.endDate;
  const base = useMemo(
    () => ({
      startDate,
      endDate,
      paymentSource: filters.paymentSource || undefined,
      type: filters.type || undefined,
      entryMode: filters.entryMode || undefined,
      auditStatus: filters.auditStatus || undefined,
      driverId: matched.driverId,
      vehicleId: matched.vehicleId,
      search: matched.search,
    }),
    [startDate, endDate, filters, matched],
  );

  const rowsQuery = useLedgerQuery<{ data: FuelEntry[]; total: number }>({
    domain: 'fuel',
    filters: {
      ...base,
      limit: pageSize,
      offset: page * pageSize,
      ...(sort.key && sort.dir ? { sortKey: sort.key, sortDir: sort.dir } : {}),
    },
    enabled: Boolean(startDate && endDate),
    queryFn: async (f) => {
      const rows = await fuelService.getFuelEntries(f as Parameters<typeof fuelService.getFuelEntries>[0]);
      const total = (rows as unknown as { totalCount?: number }).totalCount ?? rows.length;
      return { data: Array.isArray(rows) ? rows : [], total };
    },
  });
  const totalsQuery = useQuery({
    queryKey: ['ledger', 'fuel', 'totals', base],
    queryFn: () => fuelService.getFuelWeekTotals(base as Parameters<typeof fuelService.getFuelWeekTotals>[0]),
    enabled: Boolean(startDate && endDate),
    staleTime: 30_000,
  });

  const entries = rowsQuery.data?.data ?? [];
  const total = rowsQuery.data?.total ?? 0;
  const anyFilter = Boolean(search || Object.values(filters).some(Boolean));
  const emptyWeek = !rowsQuery.isLoading && !rowsQuery.isError && total === 0 && !anyFilter;

  // "Go to the last week with fill-ups": the newest fill before this week.
  const lastFillQuery = useQuery({
    queryKey: ['ledger', 'fuel', 'last-before', startDate],
    enabled: emptyWeek && Boolean(startDate),
    staleTime: 60_000,
    queryFn: async () => {
      const to = new Date(`${startDate}T12:00:00Z`);
      to.setUTCDate(to.getUTCDate() - 1);
      const from = new Date(to);
      from.setUTCDate(from.getUTCDate() - 365);
      const rows = await fuelService.getFuelEntries({
        startDate: from.toISOString().slice(0, 10),
        endDate: to.toISOString().slice(0, 10),
        limit: 1,
        sortKey: 'date',
        sortDir: 'desc',
      });
      return rows[0]?.date ? String(rows[0].date).slice(0, 10) : null;
    },
  });

  const columns = useMemo<FuelColumn[]>(() => {
    if (columnConfig?.length) {
      return orderFuelColumns(columnConfig.filter((c) => c.visible).map((c) => ADMIN_KEY[c.key] || c.key));
    }
    return orderFuelColumns(localColumns);
  }, [columnConfig, localColumns]);

  const t = totalsQuery.data;
  const statBusy = totalsQuery.isLoading;
  const sv = (v: React.ReactNode) => (statBusy ? <span className={cx(r.skeleton, 'inline-block h-7 w-24 align-middle')} /> : totalsQuery.isError ? '—' : v);
  const avg = t && t.liters > 0 ? t.amount / t.liters : null;

  function toggleSort(col: FuelColumn) {
    if (!col.sortKey) return;
    setSort((s) => {
      if (s.key !== col.sortKey) return { key: col.sortKey!, dir: 'desc' };
      if (s.dir === 'desc') return { key: col.sortKey!, dir: 'asc' };
      return { key: null, dir: null };
    });
  }

  function refresh() {
    void rowsQuery.refetch();
    void totalsQuery.refetch();
  }

  function clearFilters() {
    setFilters(EMPTY);
    setSearchText('');
    setSearch('');
  }

  const ctx = {
    driverName: (id?: string) => driverName(id) || id || '',
    plate: (id?: string) => car(id)?.plate || id || '',
  };

  function cell(col: FuelColumn, e: FuelEntry): React.ReactNode {
    switch (col.key) {
      case 'date': {
        const w = fillWhen(e);
        return (
          <span className="whitespace-nowrap">
            <span className="block font-medium">{w.day}</span>
            {w.time ? <span className={cx('block', r.small, r.muted)}>{w.time}</span> : null}
          </span>
        );
      }
      case 'driverId': {
        const n = driverName(e.driverId, (e as { driverName?: string }).driverName);
        return n ? <Person name={n} /> : <span className={r.faint}>—</span>;
      }
      case 'vehicleId': {
        const p = car(e.vehicleId)?.plate || (e as { vehiclePlate?: string }).vehiclePlate;
        return p ? <Plate plate={p} /> : <span className={r.faint}>—</span>;
      }
      case 'location': {
        const s = stationLines(e);
        return s.name ? (
          <span className="block max-w-[220px]">
            <span className="block truncate">{s.name}</span>
            {s.area ? <span className={cx('block truncate', r.small, r.muted)}>{s.area}</span> : null}
          </span>
        ) : (
          <span className={r.faint}>—</span>
        );
      }
      case 'liters':
        return litres(e.liters);
      case 'pricePerLiter':
        return <span className={r.muted}>{pricePerL(e)}</span>;
      case 'amount':
        return <span className="font-semibold">{jmd(Math.abs(Number(e.amount) || 0))}</span>;
      case 'paymentSource': {
        const p = paidBy(e);
        return p ? <Chip tone={p.tone}>{p.label}</Chip> : <span className={r.faint}>—</span>;
      }
      case 'odometer':
        return km(e.odometer);
      case 'tank': {
        const tl = tankLabel(e);
        return tl ? <Chip tone={tl === 'Full tank' ? 'indigo' : 'grey'}>{tl}</Chip> : <span className={r.faint}>—</span>;
      }
      case 'check': {
        const c = checkChip(e);
        return c ? <Chip tone={c.tone}>{c.label}</Chip> : <span className={r.faint}>—</span>;
      }
      default: {
        const v = col.csv(e, ctx);
        return v === '' ? <span className={r.faint}>—</span> : <span className={cx(col.key.endsWith('Id') && 'tabular-nums text-[12px]')}>{String(v)}</span>;
      }
    }
  }

  const weekText = startDate ? `${dayLabel(startDate)} – ${dayLabel(endDate)}` : '';
  const filterCount = Object.values(filters).filter(Boolean).length;
  const spentSplit = t
    ? [
        t.gasCard ? `Gas card ${jmd(t.gasCard)}` : '',
        t.driverCash ? `Driver's cash ${jmd(t.driverCash)}` : '',
        t.companyPaid ? `Company ${jmd(t.companyPaid)}` : '',
        t.ownMoney ? `Driver's own ${jmd(t.ownMoney)}` : '',
      ]
        .filter(Boolean)
        .join(' · ') || 'Nothing spent'
    : ' ';

  // Phone: Refresh, Columns, Export and the other numbers sit in the page's ⋯ sheet.
  useLedgerMore('fuel', {
    actions: [
      { id: 'refresh', label: 'Refresh', icon: <RotateCw />, onClick: refresh },
      ...(!columnConfig?.length ? [{ id: 'columns', label: 'Columns', icon: <Columns3 />, onClick: () => setShowColumns(true) }] : []),
      { id: 'export', label: 'Export', icon: <Download />, onClick: () => setShowExport(true), disabled: total === 0 },
    ],
    numbers: [
      { label: 'Litres', value: totalsQuery.isError ? '—' : litres(t?.liters ?? 0), sub: t ? `All ${num(t.fills)} fill-ups` : undefined },
      { label: 'Average price', value: totalsQuery.isError ? '—' : avg ? `${jmd(avg)} / L` : '—', sub: t ? `Across ${num(t.fills)} fill-ups` : undefined },
    ],
  });

  return (
    <section className={cx(deskCard, 'lg:overflow-hidden space-y-4 lg:space-y-0', r.text)} data-testid="fuel-fills">
      <FuelCardHeader
        view={view}
        onView={onView}
        buttons={
          <>
            <button type="button" className={r.btn} onClick={refresh}>
              <RotateCw className={cx('w-4 h-4', rowsQuery.isFetching && 'animate-spin')} /> Refresh
            </button>
            {!columnConfig?.length ? (
              <button type="button" className={r.btn} onClick={() => setShowColumns(true)}>
                <Columns3 className="w-4 h-4" /> Columns
              </button>
            ) : null}
            <button type="button" className={r.btn} onClick={() => setShowExport(true)} disabled={total === 0}>
              <Download className="w-4 h-4" /> Export
            </button>
          </>
        }
      />

      {/* Phone (Stitch file 13 screen 73): search + filter sheet, three number cards. */}
      <div className="space-y-4 max-md:hidden lg:hidden">
        <PhoneSearchRow
          value={searchText}
          onChange={setSearchText}
          placeholder="Search car, driver or station"
          filterCount={filterCount}
          onFilter={() => setShowFilters(true)}
        />
        <PhoneStats
          items={[
            {
              label: 'Fill-ups',
              value: sv(num(t?.fills ?? 0)),
              sub: t ? `${num(t.fullTanks)} full · ${num(t.topUps)} top-${t.topUps === 1 ? 'up' : 'ups'}` : undefined,
            },
            { label: 'Spent on fuel', short: 'Spent', value: sv(jmd(t?.amount ?? 0)), sub: t ? spentSplit : undefined },
            { label: 'Litres', value: sv(litres(t?.liters ?? 0)), slimOnly: true },
            {
              label: 'Needs a look', short: 'To check',
              value: sv(num(t?.needsLook ?? 0)),
              valueClass: t?.needsLook ? 'text-[#b45309] dark:text-[#fcd34d]' : undefined,
              tone: t?.needsLook ? 'warn' : undefined,
              sub: t ? (t.needsLook ? 'Open it to see why' : 'All clear') : undefined,
            },
          ]}
        />
        {total > 0 && !rowsQuery.isLoading ? (
          <QuietLine>
            Showing {num(page * pageSize + 1)}–{num(Math.min(total, (page + 1) * pageSize))} of {num(total)} fill-ups · Page {page + 1} of{' '}
            {Math.max(1, Math.ceil(total / pageSize))}
          </QuietLine>
        ) : null}
      </div>
      {showFilters ? (
        <FilterSheet onClose={() => setShowFilters(false)} onReset={() => setFilters(EMPTY)}>
          <PhoneSelect label="Paid by" value={filters.paymentSource} onChange={(v) => setFilters((f) => ({ ...f, paymentSource: v }))}>
            <option value="">Anyone paid</option>
            {PAID_BY.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </PhoneSelect>
          <PhoneSelect label="Fill type" value={filters.type} onChange={(v) => setFilters((f) => ({ ...f, type: v }))}>
            <option value="">All fill types</option>
            {FILL_TYPES.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </PhoneSelect>
          <PhoneSelect label="Tank" value={filters.entryMode} onChange={(v) => setFilters((f) => ({ ...f, entryMode: v }))}>
            <option value="">Full tank and top-up</option>
            {TANKS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </PhoneSelect>
          <PhoneSelect label="Check" value={filters.auditStatus} onChange={(v) => setFilters((f) => ({ ...f, auditStatus: v }))}>
            <option value="">Any check</option>
            {CHECKS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </PhoneSelect>
        </FilterSheet>
      ) : null}

      {/* Filters */}
      <div className="hidden lg:flex flex-wrap items-center gap-3 px-4 sm:px-8 pt-6">
        <label className="relative flex-1 min-w-[220px]">
          <span className="sr-only">Search car, driver or station</span>
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#777587]" aria-hidden="true" />
          <input
            className={cx(fieldClass, 'pl-10')}
            placeholder="Search car, driver or station"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
        </label>
        <SelectBox label="Paid by" value={filters.paymentSource} onChange={(v) => setFilters((f) => ({ ...f, paymentSource: v }))}>
          <option value="">Anyone paid</option>
          {PAID_BY.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </SelectBox>
        <SelectBox label="Fill type" value={filters.type} onChange={(v) => setFilters((f) => ({ ...f, type: v }))}>
          <option value="">All fill types</option>
          {FILL_TYPES.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </SelectBox>
        <SelectBox label="Tank" value={filters.entryMode} onChange={(v) => setFilters((f) => ({ ...f, entryMode: v }))}>
          <option value="">Full tank and top-up</option>
          {TANKS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </SelectBox>
        <SelectBox label="Check" value={filters.auditStatus} onChange={(v) => setFilters((f) => ({ ...f, auditStatus: v }))}>
          <option value="">Any check</option>
          {CHECKS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </SelectBox>
        <span className={cx(r.small, r.muted, 'whitespace-nowrap')}>{rowsQuery.isLoading ? '…' : `${num(total)} fill-ups`}</span>
      </div>

      {/* Week totals (the database adds them up) */}
      <div className="hidden lg:grid gap-4 lg:grid-cols-5 px-8 py-6">
        <StatCard
          icon={<Fuel className="w-5 h-5" />}
          tone={r.tone.amber}
          label="Fill-ups"
          value={sv(num(t?.fills ?? 0))}
          sub={t ? `${num(t.fullTanks)} full ${t.fullTanks === 1 ? 'tank' : 'tanks'} · ${num(t.topUps)} top-${t.topUps === 1 ? 'up' : 'ups'}` : ' '}
        />
        <StatCard
          icon={<ArrowUpRight className="w-5 h-5" />}
          tone={r.tone.red}
          label="Spent on fuel"
          value={sv(jmd(t?.amount ?? 0))}
          sub={spentSplit}
        />
        <StatCard
          icon={<Droplet className="w-5 h-5" />}
          tone={r.tone.blue}
          label="Litres"
          value={sv(litres(t?.liters ?? 0))}
          sub={t ? `All ${num(t.fills)} fill-ups` : ' '}
        />
        <StatCard
          icon={<Tag className="w-5 h-5" />}
          tone={r.tone.indigo}
          label="Average price"
          value={sv(avg ? `${jmd(avg)} / L` : '—')}
          sub={t ? `Across ${num(t.fills)} fill-ups` : ' '}
        />
        <StatCard
          icon={<Flag className="w-5 h-5" />}
          tone={r.tone.amber}
          label="Needs a look"
          value={sv(num(t?.needsLook ?? 0))}
          valueClass={t?.needsLook ? r.amber : undefined}
          sub={t ? (t.needsLook ? 'Open it to see why' : 'All clear') : ' '}
        />
      </div>

      {rowsQuery.isError ? (
        <div className="lg:px-8 lg:pb-8">
          <ErrorBox title="Couldn't load the fill-ups" error={rowsQuery.error} onRetry={refresh} />
        </div>
      ) : rowsQuery.isLoading ? (
        <div className="lg:px-8 lg:pb-8">
          <Shimmer />
        </div>
      ) : total === 0 ? (
        <div className={cx(phoneCard, 'text-center lg:rounded-none lg:border-0 lg:bg-transparent dark:lg:bg-transparent lg:shadow-none lg:px-8 lg:pb-10 lg:pt-4')} data-testid="fuel-empty">
          <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-[#fef3c7] text-[#d97706] dark:bg-[#3a2a0a] dark:text-[#fcd34d]">
            <Fuel className="w-6 h-6" aria-hidden="true" />
          </span>
          {anyFilter ? (
            <>
              <h3 className={cx(r.h3, 'mt-4')}>No fill-ups match these filters</h3>
              <p className={cx(r.body, r.muted, 'mt-1')}>Try another payer, fill type or check.</p>
              <button type="button" className={cx(r.btn, 'mt-5')} onClick={clearFilters}>
                Clear filters
              </button>
            </>
          ) : (
            <>
              <h3 className={cx(r.h3, 'mt-4')}>No fill-ups this week yet</h3>
              <p className={cx(r.body, r.muted, 'mt-1 max-w-[520px] mx-auto')}>
                {weekText ? `${weekText}. ` : ''}Drivers log fill-ups in the driver app; gas card charges arrive with the card statement.
              </p>
              {lastFillQuery.data ? (
                <button
                  type="button"
                  className={cx(r.btn, 'mt-5')}
                  onClick={() => {
                    const w = weekOf(lastFillQuery.data as string);
                    setPeriod({ startDate: w.start, endDate: w.end });
                  }}
                >
                  Go to the last week with fill-ups ({dayLabel(lastFillQuery.data as string)})
                </button>
              ) : null}
            </>
          )}
        </div>
      ) : (
        <>
          <div className="hidden lg:block overflow-x-auto border-t border-[#c7c4d8]/60 dark:border-[#2a2a35]">
            <table className="w-full min-w-[1080px]">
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
                {entries.map((e) => (
                  <tr
                    key={e.id}
                    data-testid="fuel-row"
                    className={cx(
                      r.row,
                      'cursor-pointer hover:bg-[#f2f3ff]/70 dark:hover:bg-[#1f1f2a] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#4f46e5]',
                      open?.id === e.id && 'bg-[#e2dfff]/40',
                    )}
                    tabIndex={0}
                    aria-label="Open this fill-up"
                    onClick={() => setOpen(e)}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter' || ev.key === ' ') {
                        ev.preventDefault();
                        setOpen(e);
                      }
                    }}
                  >
                    {columns.map((col) => (
                      <td key={col.key} className={cx(r.td, 'first:pl-4 sm:first:pl-8 last:pr-4 sm:last:pr-8', col.align === 'right' && 'text-right whitespace-nowrap')}>
                        {cell(col, e)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phones: cards */}
          <ul className={cx('lg:hidden space-y-4', phoneListCls, rowsQuery.isFetching && 'opacity-70 transition-opacity')} aria-label="Fill-ups">
            {entries.map((e) => {
              const w = fillWhen(e);
              const s = stationLines(e);
              const p = paidBy(e);
              const c = checkChip(e);
              const tl = tankLabel(e);
              const plate = car(e.vehicleId)?.plate || (e as { vehiclePlate?: string }).vehiclePlate;
              const name = driverName(e.driverId, (e as { driverName?: string }).driverName);
              return (
                <PhoneRowCard
                  key={e.id}
                  testId="fuel-card"
                  highlight={open?.id === e.id}
                  when={`${w.day}${w.time ? ` · ${w.time}` : ''}`}
                  amount={jmd(Math.abs(Number(e.amount) || 0))}
                  name={name || undefined}
                  plate={plate || null}
                  lines={
                    <div className={cx(softPanel, 'px-3 py-2.5 text-[13px] leading-5 text-[#475569] tabular-nums dark:text-slate-300')}>
                      <p className="truncate">{[s.name, s.area].filter(Boolean).join(', ') || '—'}</p>
                      <p>
                        {litres(e.liters)} · {pricePerL(e)}
                        {e.odometer ? ` · ${km(e.odometer)}` : ''}
                      </p>
                    </div>
                  }
                  chips={
                    p || c || tl ? (
                      <>
                        {p ? <SoftChip tone={softTone(p.tone)}>{p.label}</SoftChip> : null}
                        {tl ? <SoftChip tone={tl === 'Full tank' ? 'indigo' : 'grey'}>{tl}</SoftChip> : null}
                        {c ? <SoftChip tone={softTone(c.tone)}>{c.label}</SoftChip> : null}
                      </>
                    ) : null
                  }
                  slimLine={[litres(e.liters), s.name].filter(Boolean).join(" · ")}
                  slimChips={c ? <SoftChip tone={softTone(c.tone)}>{c.label}</SoftChip> : p ? <SoftChip tone={softTone(p.tone)}>{p.label}</SoftChip> : null}
                  action="View fill-up"
                  onOpen={() => setOpen(e)}
                />
              );
            })}
          </ul>
          <div className="lg:hidden">
            <PhonePager page={page} pageSize={pageSize} total={total} noun="fill-ups" onPage={setPage} />
          </div>

          <div className="hidden lg:block">
            <Paging page={page} pageSize={pageSize} total={total} noun="fill-ups" onPage={setPage} onPageSize={setPageSize} />
          </div>
        </>
      )}

      {open ? (
        <FuelFillSidePanel
          entry={open}
          driverName={driverName(open.driverId, (open as { driverName?: string }).driverName)}
          car={car(open.vehicleId)}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {showColumns ? (
        <FuelColumnsPanel
          value={localColumns}
          onChange={(keys) => {
            setLocalColumns(keys);
            saveFuelColumns(keys);
          }}
          onClose={() => setShowColumns(false)}
        />
      ) : null}
      {showExport ? (
        <FuelExportDialog
          total={total}
          pageEntries={entries}
          columns={columns}
          filters={base}
          weekLabel={weekText || 'All dates'}
          canChangeColumns={!columnConfig?.length}
          onChangeColumns={() => {
            setShowExport(false);
            setShowColumns(true);
          }}
          ctx={ctx}
          onClose={() => setShowExport(false)}
        />
      ) : null}
    </section>
  );
}
