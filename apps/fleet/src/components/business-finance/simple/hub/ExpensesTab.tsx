/**
 * Expense Hub › Expenses (Stitch file 13 phone screens 8, 9, 62; desktop keeps its layout).
 * Spent / Waiting approval / Overdue, then By category + Spent each week (phone: Spending summary sheet),
 * then All expenses (phone: search + Filters sheet + cards; desktop: table).
 * Spent, categories and the chart come from fleet-ops /spend-breakdown (the server adds up);
 * the list is fleet-ops /documents, paged on the server.
 */
import React from 'react';
import {
  ChevronDown,
  Fuel,
  LocateFixed,
  MoreHorizontal,
  Plus,
  ReceiptText,
  Route,
  ShieldCheck,
  Wrench,
  type LucideIcon,
  SlidersHorizontal,
} from 'lucide-react';
import { useExpenseHubSpendBreakdown } from '../../../../hooks/useExpenseHub';
import type { ExpenseDocument } from '../../../../types/expenseHub';
import { dayLabel, dayMonth } from '../bfUi';
import { btn, jd, labelCls, MoneyPopup, StateEmpty } from '../../bfLook';
import { cn } from '../../../ui/utils';
import type { SimplePeriod, SimplePreset } from '../DateFilter';
import { CarsBox, ListError, Pill, PlateBox, RowsSkeleton, StatusChip, hub } from './hubParts';
import { cardCls, ChoicePill, IconBtn, ink, NumberCard, quiet, RemoveChip, SearchBox, SectionTitle } from './hubLook';
import { docState, STATUS_PARAM, weekBars, type StatusFilter } from './hubUi';
import { useHubCars, useHubDocuments, type HubCar } from './hubData';
import { BarIcon, NotOnPhone, PhoneActions, PhonePartsOff, PhoneSearch, usePhoneFrame } from '../../../phone/PhoneFrame';
import { PhoneStats, type PhoneStat } from '../../../phone/PhoneStats';
import { PhoneRow, PhoneRowCard } from '../../PhoneRow';

type Nav = (page: string, periodHint?: { startYmd: string; endYmd: string }) => void;

const PAGE_SIZE = 25;

const SPENT_LINE: Record<SimplePreset, string> = {
  this_week: 'Approved and paid this week',
  last_week: 'Approved and paid last week',
  this_month: 'Approved and paid this month',
  custom: 'Approved and paid in these dates',
};

const CATEGORY_LOOK: Array<{
  match: RegExp;
  label?: string;
  icon: LucideIcon;
  tone: string;
  bar: string;
  open?: { label: string; page: string };
}> = [
  { match: /^fuel/i, icon: Fuel, tone: 'bg-[#e0e7ff] text-[#4f46e5]', bar: 'bg-[#4f46e5]', open: { label: 'Open Fuel', page: 'fuel-analytics' } },
  { match: /^maint/i, icon: Wrench, tone: 'bg-[#e0f2fe] text-[#0284c7]', bar: 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9]', open: { label: 'Open Maintenance', page: 'maintenance-hub' } },
  { match: /^insur/i, icon: ShieldCheck, tone: 'bg-[#d1fae5] text-[#059669]', bar: 'bg-[#059669]' },
  { match: /^tolls?$/i, label: 'Tolls', icon: Route, tone: 'bg-[#f1f5f9] text-[#475569]', bar: 'bg-[#64748b]', open: { label: 'Open Tolls', page: 'toll-tags' } },
  { match: /^(security|track)/i, icon: LocateFixed, tone: 'bg-[#ede9fe] text-[#7c3aed]', bar: 'bg-[#8b5cf6]' },
  { match: /^other/i, icon: MoreHorizontal, tone: 'bg-[#f1f5f9] text-[#475569]', bar: 'bg-[#94a3b8]' },
];

function lookFor(category: string) {
  return (
    CATEGORY_LOOK.find((c) => c.match.test(category.trim())) || {
      match: /.^/,
      icon: ReceiptText,
      tone: 'bg-[#f1f5f9] text-[#475569]',
      bar: 'bg-[#94a3b8]',
    }
  );
}

function KpiSkeleton() {
  return (
    <span className="mt-2 block space-y-2" aria-hidden>
      <span className="block h-8 w-32 animate-pulse rounded-full bg-[#eef0f6] dark:bg-slate-800" />
    </span>
  );
}

function SmallError({ onRetry }: { onRetry: () => void }) {
  return (
    <span className="mt-1 flex flex-wrap items-center gap-2" role="alert">
      <span className="text-[13px] font-medium text-[#be123c]">Couldn&apos;t load this.</span>
      <button type="button" className={cn(btn.secondary, '!h-11 !px-3 !text-[14px]')} onClick={onRetry}>
        Try again
      </button>
    </span>
  );
}

function Kpis({ period, onReviewWaiting }: { period: SimplePeriod; onReviewWaiting: () => void }) {
  const spend = useExpenseHubSpendBreakdown(period.from, period.to);
  const waiting = useHubDocuments({ status: 'submitted', limit: 500 });
  const overdue = useHubDocuments({ status: 'overdue', limit: 500 });

  const spent = spend.data?.spread.periodTotal ?? 0;
  const waitingItems = waiting.data?.items || [];
  const waitingCount = waiting.data?.total ?? 0;
  const waitingAmount = waitingItems.reduce((s, d) => s + (Number(d.netAmount) || 0), 0);
  const overdueItems = overdue.data?.items || [];
  const overdueCount = overdue.data?.total ?? 0;
  const overdueAmount = overdueItems.reduce((s, d) => s + (Number(d.netAmount) || 0), 0);
  const firstDue = overdueItems.map((d) => String(d.dueDate || '')).filter(Boolean).sort()[0];

  /** A number, "…" while it loads, or a tap to load it again. */
  const stat = (label: string, q: { isLoading: boolean; isError: boolean; data?: unknown; refetch: () => unknown }, value: string, rest: Partial<PhoneStat> = {}): PhoneStat =>
    q.isLoading
      ? { label, value: '…' }
      : q.isError && !q.data
        ? { label, value: 'Try again', tone: 'bad', onClick: () => void q.refetch() }
        : { label, value, ...rest };

  return (
    <PhoneStats
      items={[
        stat('Spent', spend, jd(spent)),
        stat(waitingCount ? `Waiting approval · ${waitingCount}` : 'Waiting approval', waiting, jd(waitingAmount), waitingCount ? { tone: 'warn', onClick: onReviewWaiting } : {}),
        ...(overdueCount > 0 || (overdue.isError && !overdue.data)
          ? [
              stat(`Overdue${overdueCount ? ` · ${overdueCount}` : ''}`, overdue, jd(overdueAmount), { tone: 'bad' }),
              stat('First due', overdue, firstDue ? dayLabel(firstDue) : 'No date'),
            ]
          : []),
      ]}
    >
    <section className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-6">
      <NumberCard
        label="Spent"
        edge="indigo"
        valueTone={spent > 0.005 ? undefined : quiet}
        value={spend.isLoading ? <KpiSkeleton /> : spend.isError && !spend.data ? <SmallError onRetry={() => void spend.refetch()} /> : jd(spent)}
        helper={spend.data ? SPENT_LINE[period.preset] : null}
      />
      <NumberCard
        label="Waiting approval"
        edge="amber"
        valueTone={waitingCount > 0 ? 'text-[#b45309] dark:text-amber-300' : quiet}
        value={waiting.isLoading ? <KpiSkeleton /> : waiting.isError && !waiting.data ? <SmallError onRetry={() => void waiting.refetch()} /> : waitingCount}
        helper={waiting.data ? jd(waitingAmount) : null}
        action={
          waiting.data && waitingCount > 0 ? (
            <button type="button" className={cn(btn.secondary, '!h-11 !px-4')} onClick={onReviewWaiting}>
              Review
            </button>
          ) : null
        }
      />
      <NumberCard
        label="Overdue"
        edge="rose"
        valueTone={overdueCount > 0 ? 'text-[#e11d48] dark:text-rose-300' : quiet}
        value={overdue.isLoading ? <KpiSkeleton /> : overdue.isError && !overdue.data ? <SmallError onRetry={() => void overdue.refetch()} /> : overdueCount}
        helper={
          overdue.data ? (
            overdueCount > 0 && firstDue ? (
              <>
                {jd(overdueAmount)} · due {dayLabel(firstDue)}
              </>
            ) : (
              'Nothing overdue'
            )
          ) : null
        }
      />
    </section>
    </PhoneStats>
  );
}

function ByCategory({ period, onNavigate, inSheet = false }: { period: SimplePeriod; onNavigate?: Nav; inSheet?: boolean }) {
  const spend = useExpenseHubSpendBreakdown(period.from, period.to);
  const rows = [...(spend.data?.spread.byCategory || [])]
    .filter((r) => Math.abs(Number(r.amount) || 0) > 0.005)
    .sort((a, b) => b.amount - a.amount);
  const total = rows.reduce((s, r) => s + Math.max(0, r.amount), 0);
  return (
    <div className={cn(inSheet ? 'rounded-2xl bg-[#f5f6fe] p-4 dark:bg-slate-800/60' : cn(cardCls, 'p-6 lg:col-span-6'))}>
      <h2 className={cn('text-[17px] font-bold', ink)}>By category</h2>
      {spend.isLoading ? (
        <div className="mt-4 space-y-5" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <div className="h-9 w-9 animate-pulse rounded-full bg-[#eef0f6] dark:bg-slate-800" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-40 animate-pulse rounded-full bg-[#eef0f6] dark:bg-slate-800" />
                <div className="h-2 w-full animate-pulse rounded-full bg-[#eef0f6] dark:bg-slate-800" />
              </div>
            </div>
          ))}
        </div>
      ) : spend.isError && !spend.data ? (
        <ListError message="Couldn't load spending by category." onRetry={() => void spend.refetch()} />
      ) : rows.length === 0 ? (
        <p className={cn('mt-4 text-[15px]', quiet)}>Nothing spent in these dates.</p>
      ) : (
        <div className="mt-2">
          {rows.map((r) => {
            const look = lookFor(r.category);
            const Icon = look.icon;
            const share = total > 0 ? Math.max(1, Math.round((Math.max(0, r.amount) / total) * 100)) : 0;
            return (
              <div key={r.category} className={cn('py-2.5', inSheet ? 'space-y-2' : 'flex items-center gap-3')}>
                <div className="flex flex-1 items-center gap-3">
                  <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${look.tone}`}>
                    <Icon className="h-[18px] w-[18px]" aria-hidden />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className={cn('truncate text-[14px] font-medium', ink)}>{look.label || r.category}</span>
                      <span className={cn('text-[14px] font-semibold tabular-nums', ink)}>{jd(r.amount)}</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#e9ecf5] dark:bg-slate-700">
                      <div className={`h-full rounded-full ${look.bar}`} style={{ width: `${share}%` }} />
                    </div>
                  </div>
                </div>
                {look.open ? (
                  <button
                    type="button"
                    className={cn(btn.secondary, inSheet ? 'w-full' : '!h-11 shrink-0 !px-4 !text-[14px]')}
                    onClick={() => onNavigate?.(look.open!.page, { startYmd: period.from, endYmd: period.to })}
                  >
                    {look.open.label}
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SpentEachWeek({ period, inSheet = false }: { period: SimplePeriod; inSheet?: boolean }) {
  const spend = useExpenseHubSpendBreakdown(period.from, period.to);
  const bars = weekBars(spend.data?.spread.seriesDaily || [], period.from, period.to);
  const max = Math.max(0, ...bars.map((b) => b.amount));
  const barH = inSheet ? 120 : 150;
  return (
    <div className={cn(inSheet ? 'rounded-2xl bg-[#f5f6fe] p-4 dark:bg-slate-800/60' : cn(cardCls, 'flex flex-col p-6 lg:col-span-6'))}>
      <h2 className={cn('text-[17px] font-bold', ink)}>Spent each week</h2>
      {spend.isLoading ? (
        <div className="mt-6 flex h-[200px] items-end justify-around gap-4" aria-hidden>
          {[50, 80, 30, 60].map((h, i) => (
            <div key={i} className="w-10 animate-pulse rounded-t-lg bg-[#eef0f6] dark:bg-slate-800" style={{ height: `${h}%` }} />
          ))}
        </div>
      ) : spend.isError && !spend.data ? (
        <ListError message="Couldn't load spending each week." onRetry={() => void spend.refetch()} />
      ) : (
        <div className="mt-6 flex-1 overflow-x-auto">
          <div
            className={cn('flex min-w-full items-end justify-around gap-2', inSheet ? 'h-[200px]' : 'h-[240px] gap-3')}
            style={{ minWidth: `${bars.length * (inSheet ? 60 : 64)}px` }}
          >
            {bars.map((b) => {
              const h = max > 0 ? Math.round((b.amount / max) * barH) : 0;
              const top = max > 0 && b.amount === max;
              return (
                <div key={b.weekStart} className="flex h-full w-16 flex-col items-center justify-end">
                  <span className={cn('mb-2 text-center text-[12px] font-medium tabular-nums leading-4', ink)}>{jd(b.amount)}</span>
                  <div
                    className={cn(
                      'w-10 rounded-t-lg',
                      b.amount > 0 ? (top ? 'bg-[#4338ca]' : 'bg-gradient-to-t from-[#4f46e5] to-[#818cf8]') : 'bg-[#e9ecf5] dark:bg-slate-700',
                    )}
                    style={{ height: `${b.amount > 0 ? Math.max(8, h) : 12}px` }}
                    aria-label={`Week of ${dayMonth(b.weekStart)}: ${jd(b.amount)}`}
                  />
                  <span className={cn('mt-2 whitespace-nowrap text-[13px]', quiet)}>{dayMonth(b.weekStart)}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function CarCell({ doc, cars, withName = false }: { doc: ExpenseDocument; cars: Map<string, HubCar>; withName?: boolean }) {
  const n = doc.allocations?.length || 0;
  if (n > 1) return <CarsBox count={n} />;
  if (n === 1) {
    const car = cars.get(doc.allocations[0].vehicleId);
    return (
      <span className="inline-flex min-w-0 items-center gap-2">
        <PlateBox plate={car?.plate || doc.allocations[0].vehicleId} />
        {withName && car?.name ? <span className={cn('truncate text-[13px]', quiet)}>{car.name}</span> : null}
      </span>
    );
  }
  return <CarsBoxNoCar />;
}

function CarsBoxNoCar() {
  return (
    <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-lg border border-[#d7dbe8] bg-white px-2 py-0.5 text-[13px] font-semibold leading-5 text-[#64748b] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-400">
      No car
    </span>
  );
}

const FILTERS: Array<[StatusFilter, string]> = [
  ['all', 'All'],
  ['waiting', 'Waiting approval'],
  ['approved', 'Approved'],
  ['paid', 'Paid'],
  ['overdue', 'Overdue'],
];

function CarSelect({ value, onChange, cars, tall = false }: { value: string; onChange: (v: string) => void; cars: HubCar[]; tall?: boolean }) {
  return (
    <label className="relative block">
      <span className="sr-only">Car</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(hub.input, 'appearance-none pr-10', !tall && '!min-h-[44px] !text-[14px] font-semibold')}
      >
        <option value="all">All cars</option>
        {cars.map((c) => (
          <option key={c.id} value={c.id}>
            {c.plate}
            {tall && c.name ? ` · ${c.name}` : ''}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748b]" aria-hidden />
    </label>
  );
}

function AllExpenses({
  period,
  initialVehicleId,
  onOpenDetail,
  onEmpty,
  onMore,
}: {
  period: SimplePeriod;
  initialVehicleId?: string;
  onOpenDetail: (id: string) => void;
  onEmpty: (empty: boolean) => void;
  onMore?: () => void;
}) {
  const carsQuery = useHubCars();
  const onPhone = usePhoneFrame() !== null;
  const [status, setStatus] = React.useState<StatusFilter>('all');
  const [carId, setCarId] = React.useState(initialVehicleId || 'all');
  const [searchInput, setSearchInput] = React.useState('');
  const [q, setQ] = React.useState('');
  const [page, setPage] = React.useState(0);
  const [filtersOpen, setFiltersOpen] = React.useState(false);

  React.useEffect(() => {
    const t = setTimeout(() => setQ(searchInput.trim()), 350);
    return () => clearTimeout(t);
  }, [searchInput]);
  React.useEffect(() => setPage(0), [status, carId, q, period.from, period.to]);

  const docs = useHubDocuments({
    status: STATUS_PARAM[status],
    vehicleId: carId === 'all' ? undefined : carId,
    q: q || undefined,
    startYmd: period.from,
    endYmd: period.to,
    limit: PAGE_SIZE,
    offset: page * PAGE_SIZE,
  });
  const items = docs.data?.items || [];
  const total = docs.data?.total ?? 0;
  const unfiltered = status === 'all' && carId === 'all' && !q;
  React.useEffect(() => {
    onEmpty(Boolean(docs.data) && !docs.isPlaceholderData && unfiltered && total === 0);
  }, [docs.data, docs.isPlaceholderData, unfiltered, total, onEmpty]);

  const carList = carsQuery.data || [];
  const cars = React.useMemo(() => new Map(carList.map((c) => [c.id, c])), [carList]);
  const shownFrom = items.length ? page * PAGE_SIZE + 1 : 0;
  const shownTo = Math.min(total, page * PAGE_SIZE + items.length);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const filtersOn = status !== 'all' || carId !== 'all';
  const clearAll = () => {
    setStatus('all');
    setCarId('all');
    setSearchInput('');
    setQ('');
  };

  const pager =
    docs.data && total > 0 ? (
      <div className="flex items-center justify-between gap-3 px-1 py-2 lg:border-t lg:border-[#f0f2f8] lg:px-6 lg:py-4 dark:lg:border-slate-800">
        <span className={cn('text-[13px] tabular-nums', quiet)}>
          Showing {shownFrom}–{shownTo} of {total}
        </span>
        <div className="flex items-center gap-2">
          <button type="button" className={cn(btn.secondary, '!px-4')} disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>
            Previous
          </button>
          <button type="button" className={cn(btn.secondary, '!px-4')} disabled={page >= pages - 1} onClick={() => setPage((p) => Math.min(pages - 1, p + 1))}>
            Next
          </button>
        </div>
      </div>
    ) : null;

  const listBody = docs.isLoading ? (
    <div className={cn(cardCls, 'overflow-hidden lg:rounded-none lg:border-0 lg:shadow-none')} role="status" aria-label="Loading expenses…">
      <span className="sr-only">Loading expenses…</span>
      <RowsSkeleton rows={5} />
    </div>
  ) : docs.isError && !docs.data ? (
    <div className={cn(cardCls, 'lg:rounded-none lg:border-0 lg:shadow-none')}>
      <ListError message="Couldn't load your expenses." onRetry={() => void docs.refetch()} />
    </div>
  ) : items.length === 0 ? (
    <div className={cn(cardCls, 'flex flex-col items-center gap-3 px-6 py-10 text-center lg:rounded-none lg:border-0 lg:shadow-none')}>
      <p className={cn('text-[15px]', quiet)}>{unfiltered ? 'No expenses in these dates.' : 'Nothing matches these filters.'}</p>
      {!unfiltered ? (
        <button type="button" className={btn.secondary} onClick={clearAll}>
          Clear search and filters
        </button>
      ) : null}
    </div>
  ) : null;

  return (
    <>
      {/* Phone + tablet (Stitch screens 8, 9): car chip, search row, cards */}
      <section className="space-y-4 lg:hidden">
        {carId !== 'all' ? (
          <div>
            <RemoveChip label="Show all cars" onRemove={() => setCarId('all')}>
              Car: {cars.get(carId)?.plate || carId}
            </RemoveChip>
          </div>
        ) : null}
        <PhoneSearch value={searchInput} onChange={setSearchInput} label="Search vendor or description">
        <div className="flex items-center gap-2.5">
          <SearchBox value={searchInput} onChange={setSearchInput} placeholder="Search vendor or description" />
          <IconBtn kind="filter" label="Filter expenses" dot={filtersOn} onClick={() => setFiltersOpen(true)} />
          {onMore ? <IconBtn kind="more" label="More Expense Hub actions" onClick={onMore} /> : null}
        </div>
        </PhoneSearch>
        <PhoneActions>
          <BarIcon label="Filter expenses" icon={SlidersHorizontal} dot={filtersOn} aria-haspopup="dialog" onClick={() => setFiltersOpen(true)} />
        </PhoneActions>
        <NotOnPhone><SectionTitle>All expenses</SectionTitle></NotOnPhone>
        {listBody ?? (onPhone ? (
          <PhoneRowCard>
            {items.map((d) => {
              const n = d.allocations?.length || 0;
              const car = n > 1 ? `${n} cars` : n === 1 ? cars.get(d.allocations[0].vehicleId)?.plate : '';
              return (
                <PhoneRow
                  key={d.id}
                  title={d.description}
                  sub={[d.vendorName, dayLabel(d.incurredDate), car].filter(Boolean).join(' · ')}
                  value={jd(d.netAmount)}
                  under={<StatusChip state={docState(d)} />}
                  openLabel={`Open ${d.description}`}
                  onOpen={() => onOpenDetail(d.id)}
                />
              );
            })}
          </PhoneRowCard>
        ) : (
          <div className="space-y-4">
            {items.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => onOpenDetail(d.id)}
                aria-label={`Open ${d.description}`}
                className={cn(cardCls, 'block w-full p-5 text-left transition active:scale-[0.99]')}
              >
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0">
                    <span className={cn('block text-[17px] font-semibold leading-6', ink)}>{d.description}</span>
                    <span className={cn('mt-1 block text-[14px]', quiet)}>
                      {d.vendorName ? `${d.vendorName} · ` : ''}
                      {dayLabel(d.incurredDate)}
                    </span>
                  </span>
                  <span className={cn('whitespace-nowrap text-[17px] font-semibold tabular-nums', ink)}>{jd(d.netAmount)}</span>
                </span>
                <span className="mt-4 flex items-center justify-between gap-2 border-t border-[#f0f2f8] pt-3 dark:border-slate-800">
                  <span className="min-w-0">
                    <CarCell doc={d} cars={cars} withName />
                  </span>
                  <StatusChip state={docState(d)} />
                </span>
              </button>
            ))}
          </div>
        ))}
        {pager}
      </section>

      {/* Desktop (unchanged layout): one card with toolbar + table */}
      <section className={cn(cardCls, 'hidden overflow-hidden lg:block')}>
        <div className="flex flex-col justify-between gap-4 border-b border-[#f0f2f8] px-6 py-5 xl:flex-row xl:items-center dark:border-slate-800">
          <h2 className={cn('text-[22px] font-bold', ink)}>All expenses</h2>
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <SearchBox value={searchInput} onChange={setSearchInput} placeholder="Search vendor or description" className="md:w-64 md:flex-none" />
            <div className="flex flex-wrap items-center gap-2">
              {FILTERS.map(([id, label]) => (
                <Pill key={id} on={status === id} onClick={() => setStatus(id)}>
                  {label}
                </Pill>
              ))}
              <CarSelect value={carId} onChange={setCarId} cars={carList} />
            </div>
          </div>
        </div>
        {listBody ?? (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="border-b border-[#f0f2f8] bg-[#f8f9fe] dark:border-slate-800 dark:bg-slate-800/40">
                <tr className="text-[12px] font-semibold text-[#64748b] dark:text-slate-400">
                  <th className="px-6 py-3">Date</th>
                  <th className="px-4 py-3">What</th>
                  <th className="px-4 py-3">Vendor</th>
                  <th className="px-4 py-3">Car</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-6 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f0f2f8] dark:divide-slate-800">
                {items.map((d) => (
                  <tr
                    key={d.id}
                    tabIndex={0}
                    onClick={() => onOpenDetail(d.id)}
                    onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onOpenDetail(d.id))}
                    className="cursor-pointer hover:bg-[#f8f9fe] focus:outline-none focus-visible:bg-[#f5f6fe] dark:hover:bg-slate-800/60"
                    aria-label={`Open ${d.description}`}
                  >
                    <td className={cn('whitespace-nowrap px-6 py-5 text-[14px]', ink)}>{dayLabel(d.incurredDate)}</td>
                    <td className={cn('px-4 py-5 text-[14px] font-semibold', ink)}>{d.description}</td>
                    <td className={cn('px-4 py-5 text-[14px]', quiet)}>{d.vendorName || '—'}</td>
                    <td className="px-4 py-5">
                      <CarCell doc={d} cars={cars} />
                    </td>
                    <td className={cn('whitespace-nowrap px-4 py-5 text-right text-[14px] font-semibold tabular-nums', ink)}>{jd(d.netAmount)}</td>
                    <td className="px-6 py-5 text-right">
                      <StatusChip state={docState(d)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pager}
      </section>

      {/* Phone Filters sheet */}
      <MoneyPopup
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        title="Filters"
        footer={
          <>
            <button
              type="button"
              className={cn(btn.secondary, 'w-full md:w-auto')}
              onClick={() => {
                setStatus('all');
                setCarId('all');
              }}
              disabled={!filtersOn}
            >
              Clear filters
            </button>
            <button type="button" className={cn(btn.primary, 'w-full md:w-auto')} onClick={() => setFiltersOpen(false)}>
              Show expenses
            </button>
          </>
        }
      >
        <div className="space-y-5">
          <div>
            <p className={labelCls}>Status</p>
            <div className="flex flex-wrap gap-2">
              {FILTERS.map(([id, label]) => (
                <ChoicePill key={id} on={status === id} onClick={() => setStatus(id)}>
                  {label}
                </ChoicePill>
              ))}
            </div>
          </div>
          <div>
            <p className={labelCls}>Car</p>
            <CarSelect value={carId} onChange={setCarId} cars={carList} tall />
          </div>
        </div>
      </MoneyPopup>
    </>
  );
}

/** Nothing yet in these dates. */
function NothingYet({ canCreate, onNewExpense }: { canCreate: boolean; onNewExpense: () => void }) {
  return (
    <StateEmpty
      icon="receipt_long"
      title="No expenses yet"
      message="Add your first bill. You can attach a photo of the receipt."
      action={
        canCreate ? (
          <NotOnPhone>
            <button type="button" className={cn(btn.secondary, 'mt-2')} onClick={onNewExpense}>
              <Plus className="h-[18px] w-[18px]" aria-hidden />
              New expense
            </button>
          </NotOnPhone>
        ) : null
      }
    />
  );
}

export function ExpensesTab({
  period,
  periodText,
  initialVehicleId,
  canCreate,
  onNewExpense,
  onOpenDetail,
  onReviewWaiting,
  onNavigate,
  onMore,
  summaryOpen = false,
  onSummaryOpenChange,
}: {
  period: SimplePeriod;
  /** "October 2026" — shown on the Spending summary sheet. */
  periodText?: string;
  initialVehicleId?: string;
  canCreate: boolean;
  onNewExpense: () => void;
  onOpenDetail: (id: string) => void;
  onReviewWaiting: () => void;
  onNavigate?: Nav;
  /** Phone ⋯ in the search row opens the page's More actions sheet. */
  onMore?: () => void;
  summaryOpen?: boolean;
  onSummaryOpenChange?: (open: boolean) => void;
}) {
  const spend = useExpenseHubSpendBreakdown(period.from, period.to);
  const [listEmpty, setListEmpty] = React.useState(false);
  const nothingSpent = Boolean(spend.data) && !(Math.abs(spend.data?.spread.periodTotal || 0) > 0.005);
  const nothingYet = listEmpty && nothingSpent;

  return (
    <div className="space-y-5 lg:space-y-6">
      <Kpis period={period} onReviewWaiting={onReviewWaiting} />
      {nothingYet ? <NothingYet canCreate={canCreate} onNewExpense={onNewExpense} /> : null}
      <div className={nothingYet ? 'hidden' : 'space-y-5 lg:space-y-6'}>
        <section className="hidden grid-cols-1 gap-6 lg:grid lg:grid-cols-12">
          <ByCategory period={period} onNavigate={onNavigate} />
          <SpentEachWeek period={period} />
        </section>
        <PhonePartsOff off={nothingYet}>
          <AllExpenses period={period} initialVehicleId={initialVehicleId} onOpenDetail={onOpenDetail} onEmpty={setListEmpty} onMore={onMore} />
        </PhonePartsOff>
      </div>

      {/* Phone Spending summary sheet (Stitch screen 62) */}
      <MoneyPopup
        open={summaryOpen}
        onOpenChange={(o) => onSummaryOpenChange?.(o)}
        title="Spending summary"
        description={`${periodText ? `${periodText} · ` : ''}${SPENT_LINE[period.preset]}`}
        footer={
          <button type="button" className={cn(btn.secondary, 'w-full md:w-auto')} onClick={() => onSummaryOpenChange?.(false)}>
            Close
          </button>
        }
      >
        <div className="space-y-4">
          <ByCategory period={period} onNavigate={onNavigate} inSheet />
          <SpentEachWeek period={period} inSheet />
        </div>
      </MoneyPopup>
    </div>
  );
}
