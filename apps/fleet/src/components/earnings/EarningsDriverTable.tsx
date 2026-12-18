import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Search, X } from 'lucide-react';
import { api } from '../../services/api';
import { cn } from '../ui/utils';
import { useIsMobile } from '../ui/use-mobile';
import type { EarningsPlatformTab } from './EarningsSummaryCard';
import { earningsAmounts } from './EarningsSummaryCard';
import { EarningsDriverOverlay } from './EarningsDriverOverlay';
import { aggregateStatementSummaries } from '../../utils/aggregateStatementSummaries';
import type { StatementSummary } from '../../types/statementSummary';
import { DriverAvatar, MCard, StateError, StateNoMatch, btn, headingFont, inputCls, jd, jdOut } from '../money/moneyLook';

const PAGE_SIZE = 10;

function metricsFromSummaries(summaries: StatementSummary[], platformTab: EarningsPlatformTab) {
  const filtered = platformTab === 'all' ? summaries : summaries.filter((s) => s.platform === platformTab);
  return earningsAmounts(aggregateStatementSummaries(filtered));
}

function Bar() {
  return <span aria-hidden data-loading-row className="ml-auto inline-block h-4 w-20 animate-pulse rounded-md bg-[#eef0f6] dark:bg-slate-800" />;
}

type Props = {
  startDate: string;
  endDate: string;
  platformTab: EarningsPlatformTab;
  driverSummaries?: StatementSummary[];
  /** Statement amounts still on their first load (roster may already be here). */
  loading?: boolean;
  search: string;
  onSearchChange: (q: string) => void;
  page: number;
  onPageChange: (p: number) => void;
  /** Phone: the filter button that sits beside the search box. */
  filterButton?: React.ReactNode;
  /** Total drivers (for the summary helper). */
  onDriverCount?: (n: number) => void;
};

export function useEarningsRoster() {
  return useQuery({
    queryKey: ['drivers-roster', 'earnings'],
    queryFn: () => api.getDriversRoster(),
    staleTime: 60_000,
  });
}

export function EarningsDriverTable({
  startDate,
  endDate,
  platformTab,
  driverSummaries = [],
  loading = false,
  search,
  onSearchChange,
  page,
  onPageChange,
  filterButton,
}: Props) {
  const phone = useIsMobile();
  const [selectedDriver, setSelectedDriver] = useState<{ id: string; name: string; avatarUrl?: string; uberDriverId?: string } | null>(null);
  const rosterQuery = useEarningsRoster();
  const drivers = rosterQuery.data?.data ?? [];

  // Name only: internal ids never affect the search.
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return drivers;
    return drivers.filter((d) => (d.name || '').toLowerCase().includes(q));
  }, [drivers, search]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(0, page), pageCount - 1);
  const pageDrivers = filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
  const from = filtered.length ? safePage * PAGE_SIZE + 1 : 0;
  const to = Math.min(filtered.length, safePage * PAGE_SIZE + PAGE_SIZE);

  const byDriver = useMemo(() => {
    const map = new Map<string, StatementSummary[]>();
    for (const row of driverSummaries) {
      const id = String(row.driverId || '');
      if (!id) continue;
      const list = map.get(id) ?? [];
      list.push(row);
      map.set(id, list);
    }
    return map;
  }, [driverSummaries]);

  const rowsFor = (driver: { id: string; uberDriverId?: string }) => {
    const uberId = driver.uberDriverId;
    return byDriver.get(driver.id) ?? (uberId ? byDriver.get(uberId) ?? [] : []);
  };

  const open = (driver: { id: string; name?: string; avatarUrl?: string; uberDriverId?: string }) =>
    setSelectedDriver({ id: driver.id, name: driver.name?.trim() || 'Unknown driver', avatarUrl: driver.avatarUrl, uberDriverId: driver.uberDriverId });

  const busy = rosterQuery.isLoading || loading;

  const searchBox = (
    <div className="relative min-w-0 flex-1 md:w-[280px] md:flex-none">
      <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748b]" aria-hidden />
      <input
        type="search"
        value={search}
        onChange={(e) => onSearchChange(e.target.value)}
        placeholder="Search driver name"
        aria-label="Search driver name"
        className={cn(inputCls, 'pl-11 pr-11 [&::-webkit-search-cancel-button]:hidden')}
        data-testid="earnings-search"
      />
      {search ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onSearchChange('')}
          className="absolute right-1 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-[#64748b] hover:bg-[#f5f6fe]"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      ) : null}
    </div>
  );

  const pager = (
    <div className="mt-5 flex flex-col gap-3 border-t border-[#eef0f6] pt-4 md:flex-row md:items-center md:justify-between dark:border-slate-800">
      <span className="text-[13px] text-[#64748b] dark:text-slate-400" data-testid="earnings-pager-text">
        {rosterQuery.isLoading ? 'Loading drivers…' : `Showing ${from}–${to} of ${filtered.length} driver${filtered.length === 1 ? '' : 's'}`}
      </span>
      <div className="flex items-center gap-2">
        <span className="mr-auto text-[13px] text-[#64748b] md:order-first md:mr-2 dark:text-slate-400">
          Page {safePage + 1} of {pageCount}
        </span>
        {!phone ? (
          <button type="button" className={btn.secondary} disabled={safePage <= 0} onClick={() => onPageChange(0)}>
            First
          </button>
        ) : null}
        <button type="button" className={btn.secondary} disabled={safePage <= 0} onClick={() => onPageChange(safePage - 1)}>
          Previous
        </button>
        <button type="button" className={btn.secondary} disabled={safePage >= pageCount - 1} onClick={() => onPageChange(safePage + 1)}>
          Next
        </button>
      </div>
    </div>
  );

  const noMatch = search.trim() ? (
    <StateNoMatch message={`No drivers match “${search.trim()}”.`} onClear={() => onSearchChange('')} />
  ) : (
    <p className="py-10 text-center text-[15px] text-[#475569] dark:text-slate-400">No drivers yet. Drivers you add show here with their earnings.</p>
  );

  const overlay = (
    <EarningsDriverOverlay
      open={Boolean(selectedDriver)}
      onOpenChange={(next) => {
        if (!next) setSelectedDriver(null);
      }}
      driver={selectedDriver}
      startDate={startDate}
      endDate={endDate}
      platformTab={platformTab}
      summaries={selectedDriver && !loading ? rowsFor(selectedDriver) : undefined}
    />
  );

  if (rosterQuery.isError) {
    return (
      <StateError
        title="Couldn't load drivers"
        message="Check your connection and try again."
        onRetry={() => void rosterQuery.refetch()}
      />
    );
  }

  if (phone) {
    return (
      <div className="space-y-4" data-testid="earnings-drivers">
        <div className="flex items-center gap-3">
          {searchBox}
          {filterButton}
        </div>
        {rosterQuery.isLoading ? (
          <div aria-hidden className="space-y-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-[220px] animate-pulse rounded-[24px] bg-white dark:bg-slate-900" />
            ))}
          </div>
        ) : pageDrivers.length === 0 ? (
          noMatch
        ) : (
          <ul className="space-y-4">
            {pageDrivers.map((driver) => {
              const m = metricsFromSummaries(rowsFor(driver as { id: string; uberDriverId?: string }), platformTab);
              const name = driver.name?.trim() || 'Unknown driver';
              return (
                <li key={driver.id}>
                  <MCard className="!p-5" data-testid="earnings-driver-card">
                    <div className="flex items-center gap-3">
                      <DriverAvatar id={driver.id} name={name} avatarUrl={driver.avatarUrl} />
                      <p className="min-w-0 truncate text-[16px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>
                        {name}
                      </p>
                    </div>
                    <dl className="mt-4 space-y-2 text-[13px] text-[#475569] dark:text-slate-400">
                      <div className="flex items-baseline justify-between gap-3">
                        <dt>Money in · Total earnings</dt>
                        <dd className="text-[20px] font-extrabold tabular-nums text-[#0b1026] dark:text-slate-50" style={headingFont}>
                          {busy ? <Bar /> : jd(m.earnings)}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3">
                        <dt>Money out · Payout</dt>
                        <dd className="text-[15px] font-semibold tabular-nums text-[#0b1026] dark:text-slate-100">{busy ? <Bar /> : jdOut(m.payout)}</dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3">
                        <dt>Net earnings</dt>
                        <dd className="text-[17px] font-bold tabular-nums text-[#0b1026] dark:text-slate-50">{busy ? <Bar /> : jd(m.end)}</dd>
                      </div>
                    </dl>
                    <button type="button" onClick={() => open(driver)} className={cn(btn.secondary, 'mt-4 w-full')} aria-label={`View earnings for ${name}`}>
                      View earnings
                      <ChevronRight className="h-4 w-4" aria-hidden />
                    </button>
                  </MCard>
                </li>
              );
            })}
          </ul>
        )}
        {pager}
        {overlay}
      </div>
    );
  }

  const th = 'px-3 py-3 text-right text-[13px] font-semibold text-[#475569] dark:text-slate-400';
  return (
    <MCard className="!p-6 md:!p-7" data-testid="earnings-drivers">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <h2 className="text-[22px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>
            Driver earnings
          </h2>
          <span className="rounded-full bg-[#f1f5f9] px-3 py-1 text-[13px] font-semibold text-[#334155] dark:bg-slate-800 dark:text-slate-200">
            {drivers.length} driver{drivers.length === 1 ? '' : 's'}
          </span>
        </div>
        {searchBox}
      </div>

      {!rosterQuery.isLoading && pageDrivers.length === 0 ? (
        noMatch
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] border-separate border-spacing-0 text-[15px]">
            <thead>
              <tr className="bg-[#f5f6fe] dark:bg-slate-800/60">
                <th scope="col" className="rounded-l-2xl px-3 py-3 text-left text-[13px] font-semibold text-[#475569] dark:text-slate-400">
                  Driver
                </th>
                <th scope="col" className={th}>Total earnings (money in)</th>
                <th scope="col" className={th}>Refunds &amp; expenses (money out)</th>
                <th scope="col" className={th}>Adjustments</th>
                <th scope="col" className={th}>Payout (money out)</th>
                <th scope="col" className={th}>Net earnings</th>
                <th scope="col" className="w-16 rounded-r-2xl px-3 py-3">
                  <span className="sr-only">Open</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rosterQuery.isLoading
                ? Array.from({ length: 6 }).map((_, i) => (
                    <tr key={i} aria-hidden>
                      <td colSpan={7} className="border-b border-[#eef0f6] py-3 dark:border-slate-800">
                        <div className="h-11 animate-pulse rounded-2xl bg-[#f5f6fe] dark:bg-slate-800/60" />
                      </td>
                    </tr>
                  ))
                : pageDrivers.map((driver) => {
                    const m = metricsFromSummaries(rowsFor(driver as { id: string; uberDriverId?: string }), platformTab);
                    const name = driver.name?.trim() || 'Unknown driver';
                    const td = 'border-b border-[#eef0f6] px-3 py-3 text-right tabular-nums text-[#0b1026] dark:border-slate-800 dark:text-slate-100';
                    return (
                      <tr
                        key={driver.id}
                        className="cursor-pointer hover:bg-[#f8f9fe] dark:hover:bg-slate-800/40"
                        onClick={() => open(driver)}
                        data-testid="earnings-driver-row"
                      >
                        <td className="border-b border-[#eef0f6] px-3 py-3 dark:border-slate-800">
                          <span className="flex items-center gap-3">
                            <DriverAvatar id={driver.id} name={name} avatarUrl={driver.avatarUrl} size={36} />
                            <span className="font-semibold text-[#0b1026] dark:text-slate-50">{name}</span>
                          </span>
                        </td>
                        <td className={td}>{busy ? <Bar /> : jd(m.earnings)}</td>
                        <td className={td}>{busy ? <Bar /> : jdOut(m.refunds)}</td>
                        <td className={td}>{busy ? <Bar /> : jd(m.adjustments, { sign: 'always' })}</td>
                        <td className={td}>{busy ? <Bar /> : jdOut(m.payout)}</td>
                        <td className={cn(td, 'font-bold')} style={headingFont}>
                          {busy ? <Bar /> : jd(m.end)}
                        </td>
                        <td className="border-b border-[#eef0f6] px-3 py-3 text-right dark:border-slate-800">
                          <button
                            type="button"
                            aria-label={`View earnings for ${name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              open(driver);
                            }}
                            className="inline-flex h-11 w-11 items-center justify-center rounded-full border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#f5f6fe] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                          >
                            <ChevronRight className="h-4 w-4" aria-hidden />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
            </tbody>
          </table>
        </div>
      )}
      {pager}
      {overlay}
    </MCard>
  );
}
