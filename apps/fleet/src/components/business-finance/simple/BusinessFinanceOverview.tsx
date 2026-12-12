/**
 * Business Finance — Overview (Stitch Screens 1, 3, 4, 20).
 * docs/business-finance-simplify-review.md §5 + §8. One page, no tabs.
 * Totals come from fleet-ops /business-finance/summary (the database adds up).
 * Each "Needs your attention" row is its own query, so one slow source never blanks the page.
 */
import React from 'react';
import {
  AlertCircle,
  Download,
  Fuel,
  Landmark,
  ListChecks,
  MoreHorizontal,
  ReceiptText,
  RefreshCw,
  Route,
  Upload,
  Users,
  Wallet,
  Wrench,
  Banknote,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import type { BusinessFinanceSummary } from '@roam/finance-core';
import { bf, dayMonth, jmd, pct } from './bfUi';
import { DateFilter, periodFor, periodFromRange, type SimplePeriod } from './DateFilter';
import {
  useApprovalsWaiting,
  useBankWaiting,
  useCardsToReview,
  useFinanceSummary,
  useFuelMissing,
  useOwedToOwner,
  useTollFlags,
  useWalletShort,
} from './useOverviewData';
import { MarkRepaidDialog } from './MarkRepaidDialog';
import { pnlLines } from './pnlLines';

type Nav = (page: string, periodHint?: { startYmd: string; endYmd: string }) => void;

function readOpening(): SimplePeriod {
  if (typeof window !== 'undefined') {
    const qs = new URLSearchParams(window.location.search);
    const from = String(qs.get('from') || '').slice(0, 10);
    const to = String(qs.get('to') || '').slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to) {
      return periodFromRange(from, to);
    }
  }
  return periodFor('last_week');
}

function CardError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="mt-4">
      <p className={`flex items-center gap-2 ${bf.body} ${bf.text}`}>
        <AlertCircle className={`w-[18px] h-[18px] ${bf.red}`} aria-hidden />
        {message}
      </p>
      <button type="button" className={`${bf.btn} mt-3`} onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

function KpiSkeleton({ chip = false }: { chip?: boolean }) {
  return (
    <div className="mt-6 space-y-4" aria-hidden>
      <div className="flex items-center gap-3">
        <div className={`${bf.skeleton} h-11 w-40`} />
        {chip ? <div className={`${bf.skeleton} h-7 w-20 rounded-full`} /> : null}
      </div>
      <div className={`${bf.skeleton} h-4 w-48`} />
    </div>
  );
}

function RowSkeleton({ icon = true }: { icon?: boolean }) {
  return (
    <div className="py-4 flex items-center gap-4" aria-hidden>
      {icon ? <div className={`${bf.skeleton} w-9 h-9`} /> : null}
      <div className="flex-1 space-y-2">
        <div className={`${bf.skeleton} h-4 w-40`} />
        <div className={`${bf.skeleton} h-3 w-24`} />
      </div>
      <div className={`${bf.skeleton} h-8 w-24 rounded-full`} />
    </div>
  );
}

function Kpis({
  q,
  onNavigate,
}: {
  q: ReturnType<typeof useFinanceSummary>;
  onNavigate?: Nav;
}) {
  const s = q.data;
  const retry = () => void q.refetch();
  const loading = q.isLoading;
  const failed = q.isError && !s;
  const margin = s?.profit.marginPercent;
  return (
    <section className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
      <article className={`${bf.card} ${bf.topBorder.green} p-4 sm:p-6 flex flex-col justify-between`}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className={`${bf.label} ${bf.muted}`}>Money in</p>
            {s ? <p className={`${bf.kpi} ${bf.text} mt-2`}>{jmd(s.moneyIn.total)}</p> : null}
          </div>
          <div className={`w-10 h-10 rounded-full hidden sm:flex items-center justify-center shrink-0 ${bf.tone.green}`}>
            <Download className="w-5 h-5" aria-hidden />
          </div>
        </div>
        {loading ? <KpiSkeleton /> : failed ? <CardError message="Couldn't load money in." onRetry={retry} /> : (
          <p className={`${bf.small} ${bf.muted} mt-4 hidden sm:block`}>Fares and tips</p>
        )}
      </article>

      <article className={`${bf.card} ${bf.topBorder.red} p-4 sm:p-6 flex flex-col justify-between`}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className={`${bf.label} ${bf.muted}`}>Money out</p>
            {s ? <p className={`${bf.kpi} ${bf.text} mt-2`}>{jmd(s.moneyOut.total)}</p> : null}
          </div>
          <div className={`w-10 h-10 rounded-full hidden sm:flex items-center justify-center shrink-0 ${bf.tone.red}`}>
            <Upload className="w-5 h-5" aria-hidden />
          </div>
        </div>
        {loading ? <KpiSkeleton /> : failed ? <CardError message="Couldn't load money out." onRetry={retry} /> : (
          <p className={`${bf.small} ${bf.muted} mt-4 hidden sm:block`}>Driver pay, fuel, tolls, repairs and bills</p>
        )}
      </article>

      <article className={`${bf.card} ${bf.topBorder.indigo} p-4 sm:p-6 flex flex-col justify-between`}>
        <div>
          <div className="flex items-center justify-between gap-2">
            <p className={`${bf.label} ${bf.muted}`}>Profit</p>
            {s && margin != null ? (
              <span className={`px-2.5 py-1 rounded-full ${bf.label} ${margin >= 0 ? bf.tone.green : bf.tone.red}`}>
                {margin}%<span className="hidden sm:inline"> margin</span>
              </span>
            ) : null}
          </div>
          {s ? (
            <p className={`${bf.kpi} mt-2 ${s.profit.fleetProfit >= 0 ? bf.green : bf.red}`}>
              {jmd(s.profit.fleetProfit)}
            </p>
          ) : null}
        </div>
        {loading ? <KpiSkeleton chip /> : failed ? <CardError message="Couldn't load profit." onRetry={retry} /> : s ? (
          <p className={`${bf.small} ${bf.muted} mt-4 hidden sm:block`}>
            After paying drivers {jmd(s.profit.driverPay)}
          </p>
        ) : null}
      </article>

      <article className={`${bf.card} ${bf.topBorder.primary} p-4 sm:p-6 flex flex-col justify-between`}>
        <div>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className={`${bf.label} ${bf.muted}`}>
                <span className="sm:hidden">Cash with drivers</span>
                <span className="hidden sm:inline">Cash still with drivers</span>
              </p>
              {s ? <p className={`${bf.kpi} ${bf.indigo} mt-2`}>{jmd(s.driverCash.stillHeld)}</p> : null}
            </div>
            <div className={`w-10 h-10 rounded-full hidden sm:flex items-center justify-center shrink-0 ${bf.tone.blue}`}>
              <Wallet className="w-5 h-5" aria-hidden />
            </div>
          </div>
          {s ? (
            <p className={`${bf.small} ${bf.muted} mt-2 hidden sm:block`}>
              {s.driverCash.drivers} driver{s.driverCash.drivers === 1 ? '' : 's'}
            </p>
          ) : null}
        </div>
        {loading ? <KpiSkeleton /> : failed ? <CardError message="Couldn't load driver cash." onRetry={retry} /> : (
          <div className="mt-4 hidden sm:block">
            <button type="button" className={`${bf.btn} w-full`} onClick={() => onNavigate?.('driver-settlements')}>
              Open Driver Settlements
            </button>
          </div>
        )}
      </article>
    </section>
  );
}

const CATEGORY_ROWS: Array<{
  id: keyof BusinessFinanceSummary['moneyOut'];
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: string;
  open?: { label: string; page: string };
}> = [
  { id: 'driverPay', label: 'Driver pay', icon: Users, tone: bf.tone.blue, open: { label: 'Open Driver Settlements', page: 'driver-settlements' } },
  { id: 'fuel', label: 'Fuel', icon: Fuel, tone: bf.tone.red, open: { label: 'Open Fuel', page: 'fuel-analytics' } },
  { id: 'tolls', label: 'Tolls', icon: Route, tone: bf.tone.blue, open: { label: 'Open Tolls', page: 'toll-tags' } },
  { id: 'maintenance', label: 'Maintenance', icon: Wrench, tone: bf.tone.indigo, open: { label: 'Open Maintenance', page: 'maintenance-hub' } },
  { id: 'fixed', label: 'Fixed costs', icon: ReceiptText, tone: bf.tone.grey },
  { id: 'other', label: 'Other', icon: MoreHorizontal, tone: bf.tone.grey },
];

function WhereMoneyWent({
  q,
  period,
  onNavigate,
}: {
  q: ReturnType<typeof useFinanceSummary>;
  period: SimplePeriod;
  onNavigate?: Nav;
}) {
  const s = q.data;
  const total = s?.moneyOut.total ?? 0;
  return (
    <div className={`lg:col-span-7 ${bf.card} p-4 sm:p-6 flex flex-col justify-between`}>
      <div>
        <div className={`flex items-center justify-between pb-4 border-b ${bf.divider}`}>
          <h2 className={`${bf.h2} ${bf.text}`}>Where the money went</h2>
          {s ? <span className={`${bf.small} ${bf.muted} tabular-nums`}>Total {jmd(total)}</span> : null}
        </div>
        {q.isLoading ? (
          <div className="divide-y divide-[#c7c4d8] dark:divide-[#2a2a35]">
            {[0, 1, 2, 3].map((i) => <RowSkeleton key={i} />)}
          </div>
        ) : !s ? (
          <CardError message="Couldn't load where the money went." onRetry={() => void q.refetch()} />
        ) : (
          <div className="divide-y divide-[#c7c4d8] dark:divide-[#2a2a35]">
            {CATEGORY_ROWS.map((row) => {
              const amount = Number(s.moneyOut[row.id]) || 0;
              const share = pct(amount, total);
              const Icon = row.icon;
              return (
                <div key={row.id} className="py-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${row.tone}`}>
                      <Icon className="w-[18px] h-[18px]" aria-hidden />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className={`${bf.label} ${bf.text}`}>{row.label}</span>
                        <span className={`${bf.small} ${bf.text} tabular-nums`}>
                          {jmd(amount)} ({share}%)
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-[#e6e8ea] dark:bg-[#2a2a35] overflow-hidden">
                        <div className="h-full rounded-full bg-[#4f46e5]" style={{ width: `${share}%` }} />
                      </div>
                    </div>
                  </div>
                  {row.open ? (
                    <button
                      type="button"
                      className={`${bf.btn} shrink-0`}
                      onClick={() => onNavigate?.(row.open!.page, { startYmd: period.from, endYmd: period.to })}
                    >
                      {row.open.label}
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div className={`pt-4 border-t ${bf.divider} mt-2`}>
        <button
          type="button"
          className={`${bf.btn} w-full sm:w-auto px-4`}
          onClick={() => onNavigate?.('expense-hub', { startYmd: period.from, endYmd: period.to })}
        >
          Open Expense Hub
        </button>
      </div>
    </div>
  );
}

type AttentionRow = {
  key: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: string;
  text: string;
  button: string;
  onClick: () => void;
};

function AttentionItem({ row }: { row: AttentionRow }) {
  const Icon = row.icon;
  return (
    <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <div className={`w-9 h-9 rounded-full hidden sm:flex items-center justify-center shrink-0 ${row.tone}`}>
          <Icon className="w-[18px] h-[18px]" aria-hidden />
        </div>
        <p className={`${bf.small} ${bf.text}`}>{row.text}</p>
      </div>
      <button type="button" className={`${bf.btn} shrink-0 w-full sm:w-auto`} onClick={row.onClick}>
        {row.button}
      </button>
    </div>
  );
}

function NeedsAttention({
  period,
  summary,
  onNavigate,
}: {
  period: SimplePeriod;
  summary: ReturnType<typeof useFinanceSummary>;
  onNavigate?: Nav;
}) {
  const qc = useQueryClient();
  const hint = { startYmd: period.from, endYmd: period.to };
  const bank = useBankWaiting(period.from, period.to, summary.data);
  const cards = useCardsToReview(period.from, period.to);
  const fuel = useFuelMissing();
  const tolls = useTollFlags();
  const wallet = useWalletShort(period.from, period.to);
  const approvals = useApprovalsWaiting(period.from, period.to);
  const owed = useOwedToOwner();
  const [repaidOpen, setRepaidOpen] = React.useState(false);

  const sources = [
    { q: bank, what: 'bank statements', waiting: summary.isLoading },
    { q: cards, what: 'card and bank payments' },
    { q: fuel, what: 'fuel fills' },
    { q: tolls, what: 'tag tolls' },
    { q: wallet, what: 'InDrive wallets' },
    { q: approvals, what: 'approvals' },
    { q: owed, what: 'fuel you paid' },
  ];

  const rows: AttentionRow[] = [];
  for (const week of bank.data || []) {
    rows.push({
      key: `bank-${week}`,
      icon: Landmark,
      tone: bf.tone.blue,
      text: `Week of ${dayMonth(week)} is waiting for a bank statement`,
      button: 'Open Bank & Cards',
      onClick: () => onNavigate?.('fleet-financials'),
    });
  }
  if (cards.data && cards.data.count > 0) {
    const n = cards.data.count;
    rows.push({
      key: 'cards',
      icon: Landmark,
      tone: bf.tone.red,
      text: `${n} card and bank payment${n === 1 ? ' is' : 's are'} not recorded yet (${jmd(cards.data.amount)})`,
      button: 'Open Bank & Cards',
      onClick: () => onNavigate?.('fleet-financials'),
    });
  }
  if ((fuel.data || 0) > 0) {
    const n = fuel.data || 0;
    rows.push({
      key: 'fuel',
      icon: Fuel,
      tone: bf.tone.red,
      text: `${n} fuel fill${n === 1 ? ' is' : 's are'} missing from your books`,
      button: 'Open Fuel',
      onClick: () => onNavigate?.('fuel-analytics', hint),
    });
  }
  if ((tolls.data || 0) > 0) {
    const n = tolls.data || 0;
    rows.push({
      key: 'tolls',
      icon: Route,
      tone: bf.tone.red,
      text: `${n} tag toll check${n === 1 ? '' : 's'} failed last night`,
      button: 'Open Tolls',
      onClick: () => onNavigate?.('toll-tags'),
    });
  }
  if (wallet.data && wallet.data.count > 0) {
    const w = wallet.data;
    rows.push({
      key: 'wallet',
      icon: Wallet,
      tone: bf.tone.red,
      text:
        w.count === 1 && w.name
          ? `${w.name} is ${jmd(w.amount)} short on the InDrive wallet`
          : `${w.count} driver${w.count === 1 ? ' is' : 's are'} short on the InDrive wallet`,
      button: 'Open InDrive Wallet',
      onClick: () => onNavigate?.('indrive-wallet', hint),
    });
  }
  if ((approvals.data || 0) > 0) {
    const n = approvals.data || 0;
    rows.push({
      key: 'approvals',
      icon: ListChecks,
      tone: bf.tone.indigo,
      text: `${n} expense${n === 1 ? ' is' : 's are'} waiting for your approval`,
      button: 'Open Approvals',
      onClick: () => onNavigate?.('expense-hub-approvals', hint),
    });
  }
  if (owed.data && owed.data.total > 0.005 && owed.data.rows.length) {
    rows.push({
      key: 'owed',
      icon: Banknote,
      tone: bf.tone.green,
      text: `The company owes you ${jmd(owed.data.total)} for fuel you paid`,
      button: 'Mark repaid',
      onClick: () => setRepaidOpen(true),
    });
  }

  const loadingCount = sources.filter((s) => s.q.isLoading || s.waiting).length;
  const failed = sources.filter((s) => s.q.isError);

  return (
    <div className={`lg:col-span-5 order-first lg:order-none ${bf.card} p-4 sm:p-6`}>
      <div className={`flex items-center gap-2.5 pb-4 border-b ${bf.divider}`}>
        <h2 className={`${bf.h2} ${bf.text}`}>Needs your attention</h2>
        {rows.length ? (
          <span className={`px-2.5 py-0.5 rounded-full ${bf.label} ${bf.tone.amber}`}>{rows.length}</span>
        ) : null}
      </div>
      <div className="divide-y divide-[#c7c4d8] dark:divide-[#2a2a35]">
        {rows.map((row) => <AttentionItem key={row.key} row={row} />)}
        {Array.from({ length: loadingCount }).map((_, i) => <RowSkeleton key={`sk-${i}`} icon={false} />)}
        {failed.map((s) => (
          <div key={s.what} className="py-4 flex items-center justify-between gap-3">
            <p className={`flex items-center gap-2 ${bf.small} ${bf.text}`}>
              <AlertCircle className={`w-[18px] h-[18px] ${bf.red}`} aria-hidden />
              Couldn&apos;t check {s.what}.
            </p>
            <button type="button" className={`${bf.btn} shrink-0`} onClick={() => void s.q.refetch()}>
              Try again
            </button>
          </div>
        ))}
        {!rows.length && !loadingCount && !failed.length ? (
          <p className={`py-6 ${bf.body} ${bf.muted}`}>Nothing needs you right now.</p>
        ) : null}
      </div>
      {repaidOpen && owed.data ? (
        <MarkRepaidDialog
          rows={owed.data.rows}
          onClose={() => setRepaidOpen(false)}
          onDone={() => {
            setRepaidOpen(false);
            void qc.invalidateQueries({ queryKey: ['bf-owed-to-owner'] });
          }}
        />
      ) : null}
    </div>
  );
}

export function BusinessFinanceOverview({ onNavigate }: { onNavigate?: Nav }) {
  const qc = useQueryClient();
  const [period, setPeriod] = React.useState<SimplePeriod>(readOpening);
  const summary = useFinanceSummary(period.from, period.to);

  React.useEffect(() => {
    if (typeof window === 'undefined' || !window.location.pathname.includes('business-finance')) return;
    const qs = new URLSearchParams(window.location.search);
    qs.set('from', period.from);
    qs.set('to', period.to);
    qs.delete('basis');
    const next = `${window.location.pathname}?${qs.toString()}`;
    if (`${window.location.pathname}${window.location.search}` !== next) {
      window.history.replaceState(window.history.state, '', next);
    }
  }, [period.from, period.to]);

  const refresh = () => {
    for (const key of ['bf-summary', 'bf-bank-waiting', 'bf-cards-to-review', 'bf-fuel-missing', 'bf-toll-flags', 'bf-wallet-short', 'bf-approvals-waiting', 'bf-owed-to-owner']) {
      void qc.invalidateQueries({ queryKey: [key] });
    }
  };
  const fetching = summary.isFetching && !summary.isLoading;

  return (
    <div className={bf.page}>
      <main className={bf.main}>
        <section className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${bf.tone.indigo}`}>
              <Landmark className="w-6 h-6" aria-hidden />
            </div>
            <div>
              <h1 className={`${bf.h1} ${bf.text}`}>Business Finance</h1>
              <p className={`${bf.body} ${bf.muted} mt-0.5`}>How your business did for the dates you picked.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-start gap-3">
            <DateFilter value={period} onChange={setPeriod} />
            <button type="button" className={`${bf.btn} h-11 px-4 rounded-xl`} onClick={refresh}>
              <RefreshCw className={`w-[18px] h-[18px] ${fetching ? 'animate-spin' : ''}`} aria-hidden />
              <span>Refresh</span>
            </button>
          </div>
        </section>

        <Kpis q={summary} onNavigate={onNavigate} />

        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <WhereMoneyWent q={summary} period={period} onNavigate={onNavigate} />
          <NeedsAttention period={period} summary={summary} onNavigate={onNavigate} />
        </section>
      </main>
    </div>
  );
}
