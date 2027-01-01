import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { SlidersHorizontal } from 'lucide-react';
import { api } from '../../services/api';
import { cn } from '../ui/utils';
import { useIsMobile } from '../ui/use-mobile';
import { EarningsPeriodFilter, PeriodPickerBody, initialEarningsPeriod, periodFromUrl, type EarningsPeriodValue } from './EarningsPeriodFilter';
import { EarningsSummaryCard, EarningsSummaryPhone, PLATFORM_TABS, platformName, type EarningsPlatformTab } from './EarningsSummaryCard';
import { EarningsDriverTable, useEarningsRoster } from './EarningsDriverTable';
import { aggregateStatementSummaries } from '../../utils/aggregateStatementSummaries';
import { LogoTile } from '@roam/roam-shared';
import { useCompanyLogos } from '../../hooks/useCompanyLogos';
import type { StatementSummary } from '../../types/statementSummary';
import { MoneyHeader, MoneyPageStrip, MoneyPopup, PillTabs, StateError, btn, periodLabel, readParam, writeParams } from '../money/moneyLook';
import { BarIcon, PhoneActions, PhoneFixed } from '../phone/PhoneFrame';

const PLATFORMS: EarningsPlatformTab[] = ['all', 'Roam', 'Uber', 'InDrive'];

function platformFromUrl(): EarningsPlatformTab {
  const p = (readParam('platform') ?? '').toLowerCase();
  return PLATFORMS.find((x) => x.toLowerCase() === p) ?? 'all';
}

export function EarningsPage({ onNavigate }: { onNavigate?: (page: string) => void } = {}) {
  const phone = useIsMobile();
  const logoFor = useCompanyLogos();
  const platformTabs = PLATFORM_TABS.map((t) => ({ ...t, lead: <LogoTile src={logoFor('ride_app', t.id)} size={22} /> }));
  const [period, setPeriod] = useState<EarningsPeriodValue>(periodFromUrl);
  const [platformTab, setPlatformTab] = useState<EarningsPlatformTab>(platformFromUrl);
  const [search, setSearch] = useState(() => readParam('q') ?? '');
  const [page, setPage] = useState(() => Math.max(0, Number(readParam('page') ?? 1) - 1) || 0);
  const [filterOpen, setFilterOpen] = useState(false);

  // Reload, Back and copied links keep the same view.
  useEffect(() => {
    const def = initialEarningsPeriod();
    const isDefault = period.startDate === def.startDate && period.endDate === def.endDate;
    writeParams({
      platform: platformTab === 'all' ? null : platformTab.toLowerCase(),
      from: isDefault ? null : period.startDate,
      to: isDefault ? null : period.endDate,
      q: search.trim() || null,
      page: page > 0 ? String(page + 1) : null,
    });
  }, [period, platformTab, search, page]);

  const changePeriod = (p: EarningsPeriodValue) => {
    setPeriod(p);
    setPage(0);
  };
  const changePlatform = (p: EarningsPlatformTab) => {
    setPlatformTab(p);
    setPage(0);
  };
  const changeSearch = (q: string) => {
    setSearch(q);
    setPage(0);
  };

  const { startDate, endDate } = period;
  const statementQuery = useQuery({
    queryKey: ['statement-summary', 'earnings-fleet', startDate, endDate],
    queryFn: () => api.getStatementSummary({ platform: 'all', startDate, endDate }),
    enabled: Boolean(startDate && endDate),
    staleTime: 30_000,
  });
  const roster = useEarningsRoster();
  const driverCount = roster.data?.data?.length ?? 0;

  const summaries = (statementQuery.data?.summaries ?? []) as StatementSummary[];
  const driverSummaries = ((statementQuery.data as { drivers?: StatementSummary[] } | undefined)?.drivers ?? []) as StatementSummary[];

  const cardSummary = useMemo(() => {
    if (platformTab === 'all') return aggregateStatementSummaries(summaries);
    return summaries.find((s) => s.platform === platformTab) ?? null;
  }, [summaries, platformTab]);

  const periodText = periodLabel(startDate, endDate);
  const loading = statementQuery.isLoading;
  const def = initialEarningsPeriod();
  const filtered = platformTab !== 'all' || startDate !== def.startDate || endDate !== def.endDate;

  const failed = statementQuery.isError;

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 max-md:gap-0" data-testid="earnings-page">
      <MoneyPageStrip current="earnings" onNavigate={onNavigate} />
      <MoneyHeader
        title="Earnings"
        actions={phone ? undefined : <EarningsPeriodFilter value={period} onChange={changePeriod} className="min-w-[280px]" />}
      />

      {!phone ? (
        <PillTabs label="Platform" value={platformTab} onChange={changePlatform} items={platformTabs} className="self-start" />
      ) : (
        <>
          <PhoneActions>
            <BarIcon label="Filter earnings" icon={SlidersHorizontal} dot={filtered} aria-haspopup="dialog" onClick={() => setFilterOpen(true)} data-testid="earnings-filter-button" />
          </PhoneActions>
          <PhoneFixed>
            <p className="text-[13px] text-[#475569]" data-testid="earnings-period-line">
              {periodText} · {platformName(platformTab)}
            </p>
          </PhoneFixed>
        </>
      )}

      {failed ? (
        <StateError
          title="Couldn't load earnings"
          message="We couldn't load earnings for this period. Check your connection and try again."
          onRetry={() => void statementQuery.refetch()}
        />
      ) : (
        <>
          <div aria-busy={loading || undefined}>
            {loading ? (
              <p role="status" className="sr-only">
                Loading earnings…
              </p>
            ) : null}
            {phone ? (
              <EarningsSummaryPhone summary={cardSummary} loading={loading} platformTab={platformTab} periodText={periodText} driverCount={driverCount} />
            ) : (
              <EarningsSummaryCard summary={cardSummary} loading={loading} platformTab={platformTab} periodText={periodText} driverCount={driverCount} />
            )}
          </div>
          <EarningsDriverTable
            startDate={startDate}
            endDate={endDate}
            platformTab={platformTab}
            driverSummaries={driverSummaries}
            loading={loading}
            search={search}
            onSearchChange={changeSearch}
            page={page}
            onPageChange={setPage}
          />
        </>
      )}

      {phone ? (
        <MoneyPopup
          open={filterOpen}
          onOpenChange={setFilterOpen}
          title="Filter earnings"
          description={`${periodText} · ${platformName(platformTab)}`}
          footer={
            <>
              <button type="button" onClick={() => setFilterOpen(false)} className={cn(btn.primary, 'w-full')}>
                Show earnings
              </button>
              <button
                type="button"
                onClick={() => {
                  changePlatform('all');
                  changePeriod(initialEarningsPeriod());
                }}
                className={cn(btn.secondary, 'w-full')}
              >
                Reset filters
              </button>
            </>
          }
        >
          {filterOpen ? (
            <div className="space-y-6">
              <fieldset>
                <legend className="mb-3 text-[14px] font-semibold text-[#0b1026] dark:text-slate-100">Platform</legend>
                <div className="grid grid-cols-2 gap-2">
                  {platformTabs.map((t) => {
                    const on = t.id === platformTab;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => changePlatform(t.id)}
                        className={cn(
                          'inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[14px] text-[15px] font-semibold',
                          on
                            ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white'
                            : 'border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100',
                        )}
                      >
                        {t.lead}
                        {t.id === 'all' ? 'All platforms' : t.label}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
              <div>
                <p className="mb-2 text-[14px] font-semibold text-[#0b1026] dark:text-slate-100">Period</p>
                <PeriodPickerBody key={`${startDate}-${endDate}`} value={period} onPick={changePeriod} />
              </div>
            </div>
          ) : null}
        </MoneyPopup>
      ) : null}
    </div>
  );
}
