/**
 * Expense Hub › Expenses (Stitch Screens 2, 19, 21).
 * Spent / Waiting approval / Overdue, then By category + Spent each week, then All expenses.
 * Spent, categories and the chart come from fleet-ops /spend-breakdown (the server adds up);
 * the list is fleet-ops /documents, paged on the server.
 */
import React from 'react';
import {
  Car,
  ChevronDown,
  Fuel,
  LocateFixed,
  MoreHorizontal,
  Plus,
  ReceiptText,
  Route,
  Search,
  ShieldCheck,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { useExpenseHubSpendBreakdown } from '../../../../hooks/useExpenseHub';
import type { ExpenseDocument } from '../../../../types/expenseHub';
import { bf, dayLabel, dayMonth, jmd } from '../bfUi';
import type { SimplePeriod, SimplePreset } from '../DateFilter';
import { CarsBox, ListError, Pill, PlateBox, RowsSkeleton, StatusChip, hub } from './hubParts';
import { docState, STATUS_PARAM, weekBars, type StatusFilter } from './hubUi';
import { useHubCars, useHubDocuments, type HubCar } from './hubData';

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
  { match: /^fuel/i, icon: Fuel, tone: bf.tone.indigo, bar: 'bg-[#4f46e5]', open: { label: 'Open Fuel', page: 'fuel-analytics' } },
  { match: /^maint/i, icon: Wrench, tone: bf.tone.blue, bar: 'bg-[#6366f1]', open: { label: 'Open Maintenance', page: 'maintenance-hub' } },
  { match: /^insur/i, icon: ShieldCheck, tone: bf.tone.green, bar: 'bg-[#005338]' },
  { match: /^tolls?$/i, label: 'Tolls', icon: Route, tone: bf.tone.grey, bar: 'bg-[#464555]', open: { label: 'Open Tolls', page: 'toll-tags' } },
  { match: /^(security|track)/i, icon: LocateFixed, tone: bf.tone.indigo, bar: 'bg-[#4f46e5]' },
  { match: /^other/i, icon: MoreHorizontal, tone: bf.tone.grey, bar: 'bg-[#777587]' },
];

function lookFor(category: string) {
  return (
    CATEGORY_LOOK.find((c) => c.match.test(category.trim())) || {
      match: /.^/,
      icon: ReceiptText,
      tone: bf.tone.grey,
      bar: 'bg-[#777587]',
    }
  );
}

function KpiSkeleton() {
  return (
    <div className="mt-3 space-y-3" aria-hidden>
      <div className={`${bf.skeleton} h-9 w-32`} />
      <div className={`${bf.skeleton} h-4 w-40 hidden sm:block`} />
    </div>
  );
}

function SmallError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="mt-3">
      <p className={`${bf.small} ${bf.red}`}>Couldn&apos;t load this.</p>
      <button type="button" className={`${bf.btn} mt-2`} onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

function Kpis({
  period,
  onReviewWaiting,
}: {
  period: SimplePeriod;
  onReviewWaiting: () => void;
}) {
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

  const card = `${bf.card} p-4 sm:p-6 flex flex-col justify-between min-h-[112px] sm:min-h-[152px]`;
  const kpi = 'text-[24px] leading-[32px] sm:text-[36px] sm:leading-[44px] font-semibold tracking-[-0.02em] tabular-nums mt-1 sm:mt-2';
  return (
    <section className="grid grid-cols-3 gap-3 sm:gap-6">
      <article className={card}>
        <div>
          <p className={`${bf.label} ${bf.muted}`}>Spent</p>
          {spend.isLoading ? <KpiSkeleton /> : spend.isError && !spend.data ? <SmallError onRetry={() => void spend.refetch()} /> : (
            <p className={`${kpi} ${spent > 0.005 ? bf.text : bf.muted}`}>{jmd(spent)}</p>
          )}
        </div>
        {spend.data ? <p className={`${bf.small} ${bf.muted} mt-3 hidden sm:block`}>{SPENT_LINE[period.preset]}</p> : null}
      </article>

      <article className={card}>
        <div>
          <p className={`${bf.label} ${bf.muted}`}>
            Waiting<span className="hidden sm:inline"> approval</span>
          </p>
          {waiting.isLoading ? <KpiSkeleton /> : waiting.isError && !waiting.data ? <SmallError onRetry={() => void waiting.refetch()} /> : (
            <p className={`${kpi} ${waitingCount > 0 ? 'text-[#b45309] dark:text-[#fcd34d]' : bf.muted}`}>{waitingCount}</p>
          )}
        </div>
        {waiting.data ? (
          <div className="mt-3 hidden sm:flex items-center justify-between gap-3">
            <span className={`${bf.small} ${bf.muted} tabular-nums`}>{jmd(waitingAmount)}</span>
            {waitingCount > 0 ? (
              <button type="button" className={bf.btn} onClick={onReviewWaiting}>
                Review
              </button>
            ) : null}
          </div>
        ) : null}
      </article>

      <article className={card}>
        <div>
          <p className={`${bf.label} ${bf.muted}`}>Overdue</p>
          {overdue.isLoading ? <KpiSkeleton /> : overdue.isError && !overdue.data ? <SmallError onRetry={() => void overdue.refetch()} /> : (
            <p className={`${kpi} ${overdueCount > 0 ? bf.red : bf.muted}`}>{overdueCount}</p>
          )}
        </div>
        {overdue.data ? (
          <p className={`${bf.small} ${bf.muted} mt-3 hidden sm:block tabular-nums`}>
            {overdueCount > 0 && firstDue ? (
              <>
                {jmd(overdueAmount)} · due {dayLabel(firstDue)}
              </>
            ) : (
              'Nothing overdue'
            )}
          </p>
        ) : null}
      </article>
    </section>
  );
}

function ByCategory({ period, onNavigate }: { period: SimplePeriod; onNavigate?: Nav }) {
  const spend = useExpenseHubSpendBreakdown(period.from, period.to);
  const rows = [...(spend.data?.spread.byCategory || [])]
    .filter((r) => Math.abs(Number(r.amount) || 0) > 0.005)
    .sort((a, b) => b.amount - a.amount);
  const total = rows.reduce((s, r) => s + Math.max(0, r.amount), 0);
  return (
    <div className={`lg:col-span-6 ${bf.card} p-4 sm:p-6`}>
      <h2 className={`${bf.h2} ${bf.text}`}>By category</h2>
      {spend.isLoading ? (
        <div className="mt-4 space-y-5" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <div className={`${bf.skeleton} w-9 h-9 rounded-full`} />
              <div className="flex-1 space-y-2">
                <div className={`${bf.skeleton} h-4 w-40`} />
                <div className={`${bf.skeleton} h-2 w-full`} />
              </div>
            </div>
          ))}
        </div>
      ) : spend.isError && !spend.data ? (
        <ListError message="Couldn't load spending by category." onRetry={() => void spend.refetch()} />
      ) : rows.length === 0 ? (
        <p className={`mt-4 ${bf.body} ${bf.muted}`}>Nothing spent in these dates.</p>
      ) : (
        <div className="mt-2">
          {rows.map((r) => {
            const look = lookFor(r.category);
            const Icon = look.icon;
            const share = total > 0 ? Math.max(1, Math.round((Math.max(0, r.amount) / total) * 100)) : 0;
            return (
              <div key={r.category} className="py-2.5 flex items-center gap-3">
                <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${look.tone}`}>
                  <Icon className="w-[18px] h-[18px]" aria-hidden />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className={`${bf.small} ${bf.text} truncate`}>{look.label || r.category}</span>
                    <span className={`${bf.small} ${bf.text} tabular-nums`}>{jmd(r.amount)}</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[#e6e8ea] dark:bg-[#2a2a35] overflow-hidden">
                    <div className={`h-full rounded-full ${look.bar}`} style={{ width: `${share}%` }} />
                  </div>
                </div>
                {look.open ? (
                  <button
                    type="button"
                    className={`${bf.btn} shrink-0`}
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

function SpentEachWeek({ period }: { period: SimplePeriod }) {
  const spend = useExpenseHubSpendBreakdown(period.from, period.to);
  const bars = weekBars(spend.data?.spread.seriesDaily || [], period.from, period.to);
  const max = Math.max(0, ...bars.map((b) => b.amount));
  return (
    <div className={`lg:col-span-6 ${bf.card} p-4 sm:p-6 flex flex-col`}>
      <h2 className={`${bf.h2} ${bf.text}`}>Spent each week</h2>
      {spend.isLoading ? (
        <div className="mt-6 h-[220px] flex items-end justify-around gap-4" aria-hidden>
          {[50, 80, 30, 60].map((h, i) => (
            <div key={i} className={`${bf.skeleton} w-12 rounded-t-lg rounded-b-none`} style={{ height: `${h}%` }} />
          ))}
        </div>
      ) : spend.isError && !spend.data ? (
        <ListError message="Couldn't load spending each week." onRetry={() => void spend.refetch()} />
      ) : (
        <div className="mt-6 flex-1 overflow-x-auto">
          <div className="h-[240px] min-w-full flex items-end justify-around gap-3" style={{ minWidth: `${bars.length * 64}px` }}>
            {bars.map((b) => {
              const h = max > 0 ? Math.round((b.amount / max) * 150) : 0;
              const top = max > 0 && b.amount === max;
              return (
                <div key={b.weekStart} className="flex flex-col items-center justify-end h-full w-16">
                  <span className={`${bf.small} ${bf.text} tabular-nums mb-2`}>{jmd(b.amount)}</span>
                  <div
                    className={`w-12 rounded-t-lg ${b.amount > 0 ? (top ? 'bg-[#4f46e5]' : 'bg-[#6366f1]') : 'bg-[#e6e8ea] dark:bg-[#2a2a35]'}`}
                    style={{ height: `${b.amount > 0 ? Math.max(8, h) : 16}px` }}
                    aria-label={`Week of ${dayMonth(b.weekStart)}: ${jmd(b.amount)}`}
                  />
                  <span className={`${bf.small} ${bf.muted} mt-2 whitespace-nowrap`}>{dayMonth(b.weekStart)}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function CarCell({ doc, cars }: { doc: ExpenseDocument; cars: Map<string, HubCar> }) {
  const n = doc.allocations?.length || 0;
  if (n > 1) return <CarsBox count={n} />;
  if (n === 1) {
    const car = cars.get(doc.allocations[0].vehicleId);
    return <PlateBox plate={car?.plate || doc.allocations[0].vehicleId} />;
  }
  return <span className={`${bf.small} ${bf.muted}`}>No car</span>;
}

const FILTERS: Array<[StatusFilter, string]> = [
  ['all', 'All'],
  ['waiting', 'Waiting approval'],
  ['approved', 'Approved'],
  ['paid', 'Paid'],
  ['overdue', 'Overdue'],
];

function AllExpenses({
  period,
  initialVehicleId,
  onOpenDetail,
  onEmpty,
}: {
  period: SimplePeriod;
  initialVehicleId?: string;
  onOpenDetail: (id: string) => void;
  onEmpty: (empty: boolean) => void;
}) {
  const carsQuery = useHubCars();
  const [status, setStatus] = React.useState<StatusFilter>('all');
  const [carId, setCarId] = React.useState(initialVehicleId || 'all');
  const [searchInput, setSearchInput] = React.useState('');
  const [q, setQ] = React.useState('');
  const [page, setPage] = React.useState(0);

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

  const cars = React.useMemo(() => new Map((carsQuery.data || []).map((c) => [c.id, c])), [carsQuery.data]);
  const shownTo = Math.min(total, page * PAGE_SIZE + items.length);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <section className={`${bf.card} overflow-hidden`}>
      <div className={`p-4 sm:px-6 sm:py-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4 border-b ${bf.divider}`}>
        <h2 className={`${bf.h2} ${bf.text}`}>All expenses</h2>
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <label className="relative block md:w-64">
            <Search className={`absolute left-3 top-1/2 -translate-y-1/2 w-[18px] h-[18px] ${bf.muted}`} aria-hidden />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search vendor or description"
              aria-label="Search vendor or description"
              className={`${hub.input} pl-10 sm:min-h-[40px] text-[14px]`}
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {FILTERS.map(([id, label]) => (
              <Pill key={id} on={status === id} onClick={() => setStatus(id)}>
                {label}
              </Pill>
            ))}
            <label className="relative">
              <span className="sr-only">Car</span>
              <select
                value={carId}
                onChange={(e) => setCarId(e.target.value)}
                className="appearance-none min-h-[44px] sm:min-h-[36px] pl-3.5 pr-9 rounded-lg border border-[#c7c4d8] bg-[#ffffff] text-[14px] font-medium text-[#191c1e] dark:bg-[#16161f] dark:border-[#2a2a35] dark:text-[#f8fafc]"
              >
                <option value="all">All cars</option>
                {(carsQuery.data || []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.plate}
                  </option>
                ))}
              </select>
              <ChevronDown className={`pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 ${bf.muted}`} aria-hidden />
            </label>
          </div>
        </div>
      </div>

      {docs.isLoading ? (
        <RowsSkeleton rows={5} />
      ) : docs.isError && !docs.data ? (
        <ListError message="Couldn't load your expenses." onRetry={() => void docs.refetch()} />
      ) : items.length === 0 ? (
        <p className={`px-4 sm:px-6 py-10 text-center ${bf.body} ${bf.muted}`}>
          {unfiltered ? 'No expenses in these dates.' : 'Nothing matches these filters.'}
        </p>
      ) : (
        <>
          {/* Desktop table (Screen 2) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left">
              <thead className={`bg-[#f2f4f6] dark:bg-[#1f1f2a] border-b ${bf.divider}`}>
                <tr className={`${bf.small} ${bf.muted}`}>
                  <th className="px-6 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">What</th>
                  <th className="px-4 py-3 font-medium">Vendor</th>
                  <th className="px-4 py-3 font-medium">Car</th>
                  <th className="px-4 py-3 font-medium text-right">Amount</th>
                  <th className="px-6 py-3 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#c7c4d8] dark:divide-[#2a2a35]">
                {items.map((d) => (
                  <tr
                    key={d.id}
                    tabIndex={0}
                    onClick={() => onOpenDetail(d.id)}
                    onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onOpenDetail(d.id))}
                    className="cursor-pointer hover:bg-[#f7f9fb] focus:outline-none focus-visible:bg-[#f2f4f6] dark:hover:bg-[#1f1f2a]"
                    aria-label={`Open ${d.description}`}
                  >
                    <td className={`px-6 py-5 ${bf.body} ${bf.text} whitespace-nowrap`}>{dayLabel(d.incurredDate)}</td>
                    <td className={`px-4 py-5 ${bf.body} ${bf.text} font-medium`}>{d.description}</td>
                    <td className={`px-4 py-5 ${bf.body} ${bf.muted}`}>{d.vendorName || '—'}</td>
                    <td className="px-4 py-5"><CarCell doc={d} cars={cars} /></td>
                    <td className={`px-4 py-5 ${bf.body} ${bf.text} font-medium text-right tabular-nums whitespace-nowrap`}>{jmd(d.netAmount, true)}</td>
                    <td className="px-6 py-5 text-right"><StatusChip state={docState(d)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Phone cards (Screen 21) */}
          <div className="md:hidden p-3 space-y-3 bg-[#f7f9fb] dark:bg-[#0b0b14]">
            {items.map((d) => {
              const n = d.allocations?.length || 0;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => onOpenDetail(d.id)}
                  className={`${bf.card} w-full text-left p-4 flex flex-col gap-3`}
                >
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className={`block text-[17px] font-semibold ${bf.text}`}>{d.description}</span>
                      <span className={`block ${bf.body} ${bf.muted} mt-0.5`}>
                        {d.vendorName ? `${d.vendorName} · ` : ''}
                        {dayLabel(d.incurredDate)}
                      </span>
                    </span>
                    <span className={`text-[17px] font-semibold tabular-nums ${bf.text} whitespace-nowrap`}>{jmd(d.netAmount, true)}</span>
                  </span>
                  <span className="flex items-center justify-between gap-3">
                    <span>{n > 0 ? <CarCell doc={d} cars={cars} /> : null}</span>
                    <StatusChip state={docState(d)} />
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}

      {docs.data && total > 0 ? (
        <div className={`px-4 sm:px-6 py-4 border-t ${bf.divider} flex items-center justify-between gap-3`}>
          <span className={`${bf.small} ${bf.muted}`}>
            Showing {shownTo} of {total}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" className={bf.btn} disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>
              Previous
            </button>
            <button type="button" className={bf.btn} disabled={page >= pages - 1} onClick={() => setPage((p) => Math.min(pages - 1, p + 1))}>
              Next
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/** Screen 19: nothing yet in these dates. */
function NothingYet({ canCreate, onNewExpense }: { canCreate: boolean; onNewExpense: () => void }) {
  return (
    <section className={`${bf.card} px-6 py-12 sm:py-16 flex flex-col items-center text-center`}>
      <div className="w-[220px] h-[140px] rounded-2xl bg-[#eceef0] dark:bg-[#1f1f2a] flex items-center justify-center gap-6" aria-hidden>
        <div className="w-16 h-20 rounded-lg bg-[#ffffff] dark:bg-[#16161f] border border-[#c7c4d8] dark:border-[#2a2a35] flex items-center justify-center">
          <ReceiptText className="w-8 h-8 text-[#777587]" />
        </div>
        <Car className="w-14 h-14 text-[#4f46e5]" />
      </div>
      <h2 className={`${bf.h2} ${bf.text} mt-6`}>No expenses yet</h2>
      <p className={`${bf.body} ${bf.muted} mt-2`}>Add your first bill. You can attach a photo of the receipt.</p>
      {canCreate ? (
        <button type="button" className={`${bf.btnPrimary} mt-6 px-7`} onClick={onNewExpense}>
          <Plus className="w-[18px] h-[18px]" aria-hidden />
          New expense
        </button>
      ) : null}
    </section>
  );
}

export function ExpensesTab({
  period,
  initialVehicleId,
  canCreate,
  onNewExpense,
  onOpenDetail,
  onReviewWaiting,
  onNavigate,
}: {
  period: SimplePeriod;
  initialVehicleId?: string;
  canCreate: boolean;
  onNewExpense: () => void;
  onOpenDetail: (id: string) => void;
  onReviewWaiting: () => void;
  onNavigate?: Nav;
}) {
  const spend = useExpenseHubSpendBreakdown(period.from, period.to);
  const [listEmpty, setListEmpty] = React.useState(false);
  const nothingSpent = Boolean(spend.data) && !(Math.abs(spend.data?.spread.periodTotal || 0) > 0.005);
  const nothingYet = listEmpty && nothingSpent;

  return (
    <div className="space-y-6">
      <Kpis period={period} onReviewWaiting={onReviewWaiting} />
      {nothingYet ? <NothingYet canCreate={canCreate} onNewExpense={onNewExpense} /> : null}
      <div className={nothingYet ? 'hidden' : 'space-y-6'}>
        <section className="hidden sm:grid grid-cols-1 lg:grid-cols-12 gap-6">
          <ByCategory period={period} onNavigate={onNavigate} />
          <SpentEachWeek period={period} />
        </section>
        <AllExpenses period={period} initialVehicleId={initialVehicleId} onOpenDetail={onOpenDetail} onEmpty={setListEmpty} />
      </div>
    </div>
  );
}
