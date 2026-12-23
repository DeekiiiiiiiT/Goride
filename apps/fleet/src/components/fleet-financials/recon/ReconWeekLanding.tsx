/**
 * Week Reconciliation — week list (Stitch "Week list" desktop + phone, 18 Dec; audit §7.1, WRA-12/14/16/40).
 * Reads the stored list only (GET /recon/weeks): every week of the line, Outstanding
 * oldest first, Reconciled newest first, 26 at a time.
 */
import React, { useMemo, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { CalendarRange, CheckCircle2, Lock, Search, SlidersHorizontal } from 'lucide-react';
import {
  fetchWeekList,
  type ReconWeekList,
  type ReconWeekListEntry,
} from '../../../services/reconApi';
import { ReconCalculatorBanner } from './ReconCalculatorBanner';
import { HeldDriverTollsCard } from './HeldDriverTollsCard';
import { dayDots, formatDay, formatWeekRange, formatWeekTitle, sourceChip, stepNumberFor, type ChipTone } from './weekListFormat';
import { cn } from '../../ui/utils';
import { useIsMobile } from '../../ui/use-mobile';
import {
  btn,
  Chip,
  CountPill,
  DayDots,
  FailStrip,
  headingFont,
  inputCls,
  labelCls,
  SCard,
  SettlePopup,
  StateEmpty,
} from './reconLook';
import { BarIcon, PhoneActions, PhoneFixed, PhoneSearch, usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneStats } from '../../phone/PhoneStats';
import { PhoneRow } from '../../business-finance/PhoneRow';

const PHONE_LIST =
  'divide-y divide-[#f0f2f8] overflow-hidden rounded-[20px] border border-[#e9ecf5] bg-white shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)]';

type Line = 'rideshare' | 'rush_delivery';
type Tab = 'outstanding' | 'completed';

const CHIP: Record<ChipTone, 'emerald' | 'amber' | 'rose' | 'neutral' | 'indigo'> = {
  done: 'emerald',
  needed: 'amber',
  waiting: 'indigo',
  optional: 'neutral',
  blocks: 'rose',
};

const ACCENT = {
  indigo: 'before:bg-gradient-to-r before:from-[#4f46e5] before:to-[#6366f1]',
  amber: 'before:bg-[#d97706]',
  sky: 'before:bg-[#0ea5e9]',
} as const;

function KpiTile({ label, accent, children, testId }: { label: string; accent: keyof typeof ACCENT; children: React.ReactNode; testId: string }) {
  return (
    <SCard
      className={cn(
        'relative flex flex-col gap-3 overflow-hidden !p-5 before:absolute before:inset-x-0 before:top-0 before:h-1 md:min-h-[200px] md:!p-7',
        ACCENT[accent],
      )}
    >
      <div data-testid={testId} className="flex h-full flex-col gap-3">
        <span className="text-[14px] text-[#475569] dark:text-slate-400">{label}</span>
        {children}
      </div>
    </SCard>
  );
}

function WeekCard({
  week,
  line,
  onOpen,
}: {
  week: ReconWeekListEntry;
  line: Line;
  onOpen: (weekKey: string) => void;
}) {
  const closed = week.state === 'closed';
  const chips = week.sources
    .map((s) => ({ id: s.id, chip: sourceChip(s) }))
    .filter((c): c is { id: string; chip: NonNullable<ReturnType<typeof sourceChip>> } => c.chip != null);
  const dots = dayDots(week.weekKey, week.sources);
  // Weeks adopted from the money record have no closer in Week Reconciliation.
  const adopted = closed && !week.closedBy;
  const title = formatWeekTitle(week.weekKey);

  if (usePhoneFrame()) {
    const missing = chips.filter((c) => c.chip.tone === 'needed' || c.chip.tone === 'blocks').length;
    return (
      <PhoneRow
        testId={`recon-week-${week.weekKey}`}
        buttonTestId={`recon-open-${week.weekKey}`}
        title={title}
        sub={
          closed ? (
            adopted ? 'Closed in Driver Settlements' : `Closed${week.closedAt ? ` ${formatDay(week.closedAt.slice(0, 10))}` : ''}`
          ) : (
            <>
              Next: {week.nextAction.label}
              {missing > 0 ? <span className="block text-[#b45309]">{missing} {missing === 1 ? 'file' : 'files'} needed</span> : null}
              {week.earlierOpenWeek ? (
                <span className="block text-[#b45309]">Close the {formatWeekTitle(week.earlierOpenWeek).replace('Week', 'week')} first</span>
              ) : null}
            </>
          )
        }
        under={
          <>
            {closed ? <Chip tone="neutral" icon={<Lock className="h-3 w-3" aria-hidden />}>Closed</Chip> : <span className="text-[13px] leading-[18px] text-[#64748b]">Step {stepNumberFor(week.nextAction)} of 8</span>}
            <DayDots days={dots.map((d) => d.hasData)} className="!gap-x-1" />
          </>
        }
        openLabel={closed ? 'View week' : 'Open week'}
        onOpen={() => onOpen(week.weekKey)}
      />
    );
  }

  const openBtn = (
    <button
      type="button"
      onClick={() => onOpen(week.weekKey)}
      data-testid={`recon-open-${week.weekKey}`}
      className={cn(closed ? btn.secondary : btn.primary, 'w-full whitespace-nowrap lg:w-auto lg:min-w-[132px]')}
      aria-label={`${closed ? 'View' : 'Open'} ${title} (${line === 'rideshare' ? 'Rideshare' : 'Delivery'})`}
    >
      {closed ? 'View week' : 'Open week'}
    </button>
  );

  return (
    <article data-testid={`recon-week-${week.weekKey}`}>
      <SCard className="flex flex-col gap-4 lg:flex-row lg:items-center lg:gap-6">
        <div className="flex items-start justify-between gap-3 lg:w-[240px] lg:shrink-0 lg:flex-col lg:justify-start">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {closed ? (
                <Chip tone="neutral" icon={<Lock className="h-3 w-3" aria-hidden />}>
                  Closed
                </Chip>
              ) : null}
              <h3 className="text-[19px] font-bold leading-7 text-[#0b1026] md:text-[20px] dark:text-slate-50" style={headingFont}>
                {title}
              </h3>
            </div>
            <p className="text-[14px] text-[#475569] dark:text-slate-400">{formatWeekRange(week.weekKey)}</p>
          </div>
          <DayDots days={dots.map((d) => d.hasData)} className="shrink-0 lg:mt-3" />
        </div>

        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          {closed ? (
            <p className="text-[15px] text-[#475569] dark:text-slate-300">
              {adopted ? 'Closed in Driver Settlements' : `Closed${week.closedAt ? ` ${formatDay(week.closedAt.slice(0, 10))}` : ''}`}
            </p>
          ) : (
            chips.map(({ id, chip }) => (
              <Chip key={id} tone={CHIP[chip.tone]}>
                {chip.text}
              </Chip>
            ))
          )}
        </div>

        <div className="flex flex-col gap-3 lg:w-[220px] lg:shrink-0 lg:items-end">
          {closed ? null : (
            <div className="rounded-2xl bg-[#f5f6fe] px-4 py-3 lg:bg-transparent lg:p-0 lg:text-right dark:bg-slate-800/60 lg:dark:bg-transparent">
              <div className="flex items-center justify-between gap-3 lg:block">
                <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">Next: {week.nextAction.label}</p>
                <p className="shrink-0 text-[14px] text-[#475569] dark:text-slate-400">Step {stepNumberFor(week.nextAction)} of 8</p>
              </div>
              {week.earlierOpenWeek ? (
                <p className="mt-1 text-[13px] font-medium text-[#b45309] dark:text-amber-300">
                  Close the {formatWeekTitle(week.earlierOpenWeek).replace('Week', 'week')} first
                </p>
              ) : null}
            </div>
          )}
          {openBtn}
        </div>
      </SCard>
    </article>
  );
}

export function ReconWeekLanding({
  line,
  onLineChange,
  showLineToggle,
  onOpenWeek,
  onDeliveryActive,
}: {
  line: Line;
  onLineChange: (line: Line) => void;
  /** WRA-15: shown only when Rush deliveries is active (decided by the server). */
  showLineToggle: boolean;
  onOpenWeek: (weekKey: string) => void;
  onDeliveryActive?: (active: boolean) => void;
}) {
  const phone = useIsMobile();
  const onPhone = usePhoneFrame() !== null;
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>('outstanding');
  const [search, setSearch] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);

  const query = useInfiniteQuery({
    queryKey: ['recon-week-list', line, year, tab],
    queryFn: ({ pageParam }) => fetchWeekList(line, { year, status: tab, cursor: pageParam as string | null }),
    initialPageParam: null as string | null,
    getNextPageParam: (last: ReconWeekList) => last.nextCursor,
    staleTime: 30_000,
    retry: false,
  });

  const first = query.data?.pages[0];
  const weeks = useMemo(() => (query.data?.pages ?? []).flatMap((p) => p.weeks), [query.data]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return weeks;
    return weeks.filter((w) => `${formatWeekTitle(w.weekKey)} ${formatWeekRange(w.weekKey)}`.toLowerCase().includes(q));
  }, [weeks, search]);
  const kpis = first?.kpis;
  React.useEffect(() => {
    if (first) onDeliveryActive?.(first.deliveryActive);
  }, [first, onDeliveryActive]);

  const years = useMemo(() => {
    const out: number[] = [];
    for (let y = thisYear; y >= 2025; y -= 1) out.push(y);
    return out;
  }, [thisYear]);

  const lineSwitch = showLineToggle ? (
    <div
      className="grid grid-cols-2 gap-1 rounded-full border border-[#eef0f6] bg-white p-1 shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] dark:border-slate-800 dark:bg-slate-900"
      role="tablist"
      aria-label="Service line"
    >
      {(['rideshare', 'rush_delivery'] as const).map((l) => (
        <button
          key={l}
          type="button"
          role="tab"
          aria-selected={line === l}
          onClick={() => onLineChange(l)}
          className={cn(
            'min-h-[44px] rounded-full px-6 text-[15px] font-semibold transition md:min-w-[150px]',
            line === l
              ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)]'
              : 'text-[#0b1026] hover:bg-[#f5f6fe] dark:text-slate-100 dark:hover:bg-slate-800',
          )}
        >
          {l === 'rideshare' ? 'Rideshare' : 'Delivery'}
        </button>
      ))}
    </div>
  ) : null;

  const yearPicker = (
    <label className="relative flex min-h-[48px] items-center gap-2 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-4 text-[15px] font-semibold text-[#0b1026] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100">
      <CalendarRange className="h-4 w-4 shrink-0" aria-hidden />
      <span className="sr-only">Year</span>
      <select
        className="min-h-[44px] w-full cursor-pointer bg-transparent pr-2 outline-none"
        value={year ?? 'all'}
        onChange={(e) => setYear(e.target.value === 'all' ? null : Number(e.target.value))}
        data-testid="recon-year-picker"
      >
        <option value="all">All years</option>
        {years.map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </select>
    </label>
  );

  const counts = { outstanding: kpis?.openWeeks, completed: kpis?.reconciledWeeks };

  return (
    <div className="space-y-6 max-md:space-y-3" data-testid="recon-week-list">
      <header className="flex flex-wrap items-start justify-between gap-4 max-md:hidden">
        <div className="min-w-0">
          <h1 className="text-[28px] font-extrabold leading-9 tracking-tight text-[#0b1026] md:text-[36px] md:leading-[44px] dark:text-slate-50" style={headingFont}>
            Week Reconciliation
          </h1>
          <p className="mt-1 text-[15px] text-[#475569] dark:text-slate-300">Close one week at a time, oldest first.</p>
          <ReconCalculatorBanner calculator={first?.calculator ?? null} className="mt-3" />
        </div>
        {!phone ? (
          <div className="flex flex-wrap items-center gap-3">
            {lineSwitch}
            <div className="w-[180px]">{yearPicker}</div>
          </div>
        ) : null}
      </header>

      {phone ? (
        <>
          <PhoneSearch value={search} onChange={setSearch} label="Search week" />
          <PhoneActions order={5}>
            <BarIcon label="Filters" icon={SlidersHorizontal} dot={year != null} data-testid="recon-filters" onClick={() => setFiltersOpen(true)} />
          </PhoneActions>
          {lineSwitch ? <PhoneFixed>{lineSwitch}</PhoneFixed> : null}
        </>
      ) : null}

      {line === 'rideshare' ? <HeldDriverTollsCard /> : null}

      <PhoneStats
        items={[
          { label: 'Open weeks', value: <>{kpis?.openWeeks ?? '—'}</>, testId: 'recon-kpi-open' },
          { label: 'Files missing', value: <>{kpis?.requiredSourcesMissing ?? '—'}</>, tone: kpis?.requiredSourcesMissing ? 'warn' : undefined, testId: 'recon-kpi-missing' },
          {
            label: 'Oldest open',
            value: <>{kpis?.oldestOpenWeek ? formatDay(kpis.oldestOpenWeek).replace(/ \d{4}$/, '') : '—'}</>,
            onClick: kpis?.oldestOpenWeek ? () => onOpenWeek(kpis.oldestOpenWeek as string) : undefined,
            testId: 'recon-kpi-oldest',
          },
        ]}
      >
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-6">
        <KpiTile label="Open weeks" accent="indigo" testId="recon-kpi-open">
          <span className="text-[32px] font-extrabold leading-10 tabular-nums text-[#0b1026] md:text-[40px] dark:text-slate-50" style={headingFont}>
            {kpis?.openWeeks ?? '—'}
          </span>
          <span className="mt-auto text-[14px] text-[#475569] dark:text-slate-400">{line === 'rideshare' ? 'Rideshare' : 'Delivery'}</span>
        </KpiTile>
        <KpiTile label="Required sources missing" accent="amber" testId="recon-kpi-missing">
          <span className="text-[32px] font-extrabold leading-10 tabular-nums text-[#0b1026] md:text-[40px] dark:text-slate-50" style={headingFont}>
            {kpis?.requiredSourcesMissing ?? '—'}
          </span>
          <span className="mt-auto text-[14px] text-[#475569] dark:text-slate-400">across open weeks</span>
        </KpiTile>
        <div className="col-span-2 md:col-span-1">
          <KpiTile label="Oldest open week" accent="sky" testId="recon-kpi-oldest">
            {kpis?.oldestOpenWeek ? (
              <div className="flex flex-row items-center justify-between gap-3 md:flex-col md:items-start">
                <div className="min-w-0">
                  <p className="text-[20px] font-bold leading-7 text-[#0b1026] md:text-[24px] dark:text-slate-50" style={headingFont}>
                    {formatWeekTitle(kpis.oldestOpenWeek)}
                  </p>
                  <p className="text-[14px] text-[#475569] dark:text-slate-400">
                    {formatWeekRange(kpis.oldestOpenWeek)}
                    {kpis.oldestOpenNextAction ? ` · Next: ${kpis.oldestOpenNextAction}` : ''}
                  </p>
                </div>
                <button type="button" onClick={() => onOpenWeek(kpis.oldestOpenWeek as string)} className={cn(btn.secondary, 'shrink-0')}>
                  Open week
                </button>
              </div>
            ) : (
              <p className="text-[15px] text-[#475569] dark:text-slate-300">No open weeks.</p>
            )}
          </KpiTile>
        </div>
      </div>
      </PhoneStats>

      <PhoneFixed>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="grid w-full grid-cols-2 gap-1 rounded-full border border-[#eef0f6] bg-white p-1 shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] sm:inline-grid sm:w-auto dark:border-slate-800 dark:bg-slate-900"
          role="tablist"
          aria-label="Weeks"
        >
          {([
            ['outstanding', 'Outstanding'],
            ['completed', 'Reconciled'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              data-testid={`recon-tab-${id}`}
              className={cn(
                'flex min-h-[44px] items-center justify-center gap-2 rounded-full px-5 text-[15px] max-md:min-h-12 font-semibold transition',
                tab === id
                  ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)]'
                  : 'text-[#0b1026] hover:bg-[#f5f6fe] dark:text-slate-100 dark:hover:bg-slate-800',
              )}
            >
              {label}
              {counts[id] != null ? (
                tab === id ? (
                  <span className="rounded-full bg-white/25 px-2 text-[13px] font-bold">{counts[id]}</span>
                ) : (
                  <CountPill n={counts[id] as number} />
                )
              ) : null}
            </button>
          ))}
        </div>
        <div className="hidden items-center gap-4 text-[13px] font-medium text-[#475569] md:flex dark:text-slate-400">
          <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#059669]" aria-hidden />Received</span>
          <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#d97706]" aria-hidden />Needed</span>
          <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#e11d48]" aria-hidden />Blocks closing</span>
        </div>
      </div>
      </PhoneFixed>

      {query.isLoading ? (
        <div className="space-y-4" aria-busy="true" role="status" aria-label="Loading weeks">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-36 animate-pulse rounded-[24px] bg-white shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:bg-slate-900" />
          ))}
        </div>
      ) : query.isError ? (
        <FailStrip onRetry={() => void query.refetch()}>The week list could not load.</FailStrip>
      ) : weeks.length === 0 ? (
        <SCard className="flex items-center gap-3">
          <CheckCircle2 className="h-6 w-6 text-[#059669]" aria-hidden />
          <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">
            {tab === 'outstanding' ? 'Every ended week is closed.' : 'No closed weeks yet.'}
          </p>
        </SCard>
      ) : shown.length === 0 ? (
        <StateEmpty
          icon="search"
          title={query.hasNextPage ? 'No match in the weeks loaded so far.' : 'No week matches that search.'}
          message={query.hasNextPage ? 'Load older weeks to search further back.' : undefined}
        />
      ) : (
        <div className={onPhone ? PHONE_LIST : 'flex flex-col gap-4 md:gap-6'}>
          {shown.map((week) => (
            <WeekCard key={week.weekKey} week={week} line={line} onOpen={onOpenWeek} />
          ))}
        </div>
      )}

      {query.hasNextPage ? (
        <div className="flex justify-center">
          <button type="button" onClick={() => void query.fetchNextPage()} disabled={query.isFetchingNextPage} className={btn.secondary}>
            {query.isFetchingNextPage ? 'Loading…' : 'Load older weeks'}
          </button>
        </div>
      ) : null}
      {weeks.length > 0 ? (
        <p className="text-center text-[13px] text-[#475569] dark:text-slate-400">
          Showing {shown.length} of {tab === 'outstanding' ? kpis?.openWeeks ?? weeks.length : kpis?.reconciledWeeks ?? weeks.length} weeks
        </p>
      ) : null}

      <SettlePopup
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        title="Filter weeks"
        footer={
          <button type="button" className={cn(btn.primary, 'w-full')} onClick={() => setFiltersOpen(false)}>
            Show weeks
          </button>
        }
      >
        <div className="space-y-2">
          <span className={labelCls}>Year</span>
          {phone ? yearPicker : null}
        </div>
      </SettlePopup>
    </div>
  );
}
