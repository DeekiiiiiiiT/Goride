import { useState } from 'react';
import { Banknote, ChevronDown, Coins, Landmark } from 'lucide-react';
import { cn } from '../ui/utils';
import type { StatementSummary } from '../../types/statementSummary';
import { computePeriodBalances } from '../../utils/aggregateStatementSummaries';
import { MCard, MoneyPopup, StatCard, btn, headingFont, jd, jdOut, Panel } from '../money/moneyLook';

export type EarningsPlatformTab = 'all' | 'Roam' | 'Uber' | 'InDrive';

export const PLATFORM_TABS: { id: EarningsPlatformTab; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'Roam', label: 'Roam' },
  { id: 'Uber', label: 'Uber' },
  { id: 'InDrive', label: 'InDrive' },
];

export function platformName(tab: EarningsPlatformTab): string {
  return tab === 'all' ? 'All platforms' : tab;
}

/** One reading of a statement summary, used by the card, the table and the driver pop-up (same numbers, same signs). */
export function earningsAmounts(summary: StatementSummary | null | undefined) {
  const { startBalance, endBalance } = computePeriodBalances(summary ?? null);
  return {
    start: startBalance,
    earnings: summary?.totalEarnings ?? 0,
    /** Money out — always shown with a minus. */
    refunds: Math.abs(summary?.tollRefund || summary?.totalRefundsExpenses || summary?.platformTollCredits || 0),
    adjustments: summary?.periodAdjustments ?? 0,
    /** Money out — always shown with a minus. */
    payout: Math.abs(summary?.totalPayout ?? 0),
    cash: summary?.cashCollected ?? 0,
    end: endBalance,
  };
}

function Bar({ w = 'w-24' }: { w?: string }) {
  return <span aria-hidden data-loading-row className={cn('inline-block h-4 animate-pulse rounded-md bg-[#eef0f6] align-middle dark:bg-slate-800', w)} />;
}

type Props = {
  summary: StatementSummary | null;
  loading?: boolean;
  platformTab: EarningsPlatformTab;
  periodText: string;
  driverCount: number;
};

/** The breakdown rows, shared by the desktop card and the phone "All earnings amounts" sheet. */
function AmountRows({ a, loading, payoutOpen, onTogglePayout }: { a: ReturnType<typeof earningsAmounts>; loading?: boolean; payoutOpen: boolean; onTogglePayout?: () => void }) {
  const row = 'flex min-h-[48px] items-center justify-between gap-4 border-b border-[#eef0f6] py-3 text-[15px] dark:border-slate-800';
  const val = (v: string) => (loading ? <Bar /> : <span className="shrink-0 font-semibold tabular-nums text-[#0b1026] dark:text-slate-50" style={headingFont}>{v}</span>);
  return (
    <div>
      <div className={row}>
        <span className="text-[#334155] dark:text-slate-300">Start balance</span>
        {val(jd(a.start))}
      </div>
      <div className={row}>
        <span className="text-[#334155] dark:text-slate-300">Money in · Total earnings</span>
        {val(jd(a.earnings))}
      </div>
      <div className={row}>
        <span className="text-[#334155] dark:text-slate-300">Money out · Refunds &amp; expenses</span>
        {val(jdOut(a.refunds))}
      </div>
      <div className={row}>
        <span className="text-[#334155] dark:text-slate-300">Adjustments from previous periods</span>
        {val(jd(a.adjustments, { sign: 'always' }))}
      </div>
      <div className={cn(row, 'border-b-0')}>
        {onTogglePayout ? (
          <button
            type="button"
            aria-expanded={payoutOpen}
            onClick={onTogglePayout}
            className="-ml-2 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-2 text-left text-[#334155] hover:bg-[#f5f6fe] dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Money out · Payout
            <ChevronDown className={cn('h-4 w-4 text-[#64748b] transition-transform', payoutOpen && 'rotate-180')} aria-hidden />
          </button>
        ) : (
          <span className="text-[#334155] dark:text-slate-300">Money out · Payout</span>
        )}
        {val(jdOut(a.payout))}
      </div>
      {payoutOpen && !loading ? (
        <Panel className="mb-2 space-y-2 px-4 py-3 text-[13px] text-[#475569] dark:text-slate-400">
          <div className="flex justify-between gap-3">
            <span>Platform payout</span>
            <span className="tabular-nums">{jdOut(a.payout)}</span>
          </div>
          {a.cash > 0.005 ? (
            <div className="flex justify-between gap-3">
              <span>Cash collected (info only)</span>
              <span className="tabular-nums">{jd(a.cash)}</span>
            </div>
          ) : null}
        </Panel>
      ) : null}
    </div>
  );
}

/** Desktop + tablet: the full summary card. */
export function EarningsSummaryCard({ summary, loading, platformTab, periodText, driverCount }: Props) {
  const [payoutOpen, setPayoutOpen] = useState(false);
  const a = earningsAmounts(summary);
  const who = `All ${driverCount} driver${driverCount === 1 ? '' : 's'} · ${periodText}`;

  return (
    <MCard className="!p-6 md:!p-7" data-testid="earnings-summary">
      <div className="flex items-start justify-between gap-4 border-b border-[#eef0f6] pb-5 dark:border-slate-800">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-[#475569] dark:text-slate-400">End balance</p>
          <p className="mt-1 text-[32px] font-extrabold leading-10 tabular-nums text-[#0b1026] dark:text-slate-50" style={headingFont} data-testid="earnings-end-balance">
            {loading ? <Bar w="w-48 h-8" /> : jd(a.end)}
          </p>
          <p className="mt-1 text-[13px] text-[#64748b] dark:text-slate-400">
            {who}
            {platformTab !== 'all' ? ` · ${platformTab}` : ''}
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-[#f1f5f9] px-3 py-1 text-[13px] font-semibold text-[#334155] dark:bg-slate-800 dark:text-slate-200">
          {driverCount} driver{driverCount === 1 ? '' : 's'}
        </span>
      </div>
      <div className="pt-2">
        <AmountRows a={a} loading={loading} payoutOpen={payoutOpen} onTogglePayout={() => setPayoutOpen((v) => !v)} />
      </div>
      <Panel className="mt-3 flex items-center justify-between gap-4 px-4 py-4">
        <span className="text-[15px] font-bold text-[#0b1026] dark:text-slate-50">End balance</span>
        <span className="text-[17px] font-extrabold tabular-nums text-[#0b1026] dark:text-slate-50" style={headingFont}>
          {loading ? <Bar /> : jd(a.end)}
        </span>
      </Panel>
    </MCard>
  );
}

/** Phone: three number cards + "See all amounts" (breakdown sheet). */
export function EarningsSummaryPhone({ summary, loading, platformTab, periodText, driverCount }: Props) {
  const [sheet, setSheet] = useState(false);
  const [payoutOpen, setPayoutOpen] = useState(true);
  const a = earningsAmounts(summary);
  const pname = platformName(platformTab);
  return (
    <div className="space-y-3" data-testid="earnings-summary">
      <StatCard
        tone="indigo"
        icon={<Landmark className="h-5 w-5" />}
        value={loading ? <Bar w="w-40 h-7" /> : <span data-testid="earnings-end-balance">{jd(a.end)}</span>}
        label="End balance"
        helper={`All ${driverCount} driver${driverCount === 1 ? '' : 's'} · ${periodText}`}
      />
      <div className="grid grid-cols-2 gap-3">
        <StatCard tone="sky" compact icon={<Coins className="h-5 w-5" />} value={loading ? <Bar /> : jd(a.earnings)} label={`Total earnings · Money in · ${pname}`} />
        <StatCard tone="rose" compact icon={<Banknote className="h-5 w-5" />} value={loading ? <Bar /> : jdOut(a.payout)} label={`Payout · Money out · ${pname}`} />
      </div>
      <button type="button" onClick={() => setSheet(true)} className={cn(btn.secondary, 'w-full')}>
        See all amounts
        <ChevronDown className="h-4 w-4" aria-hidden />
      </button>
      <MoneyPopup
        open={sheet}
        onOpenChange={setSheet}
        title="All earnings amounts"
        description={`${periodText} · ${pname}`}
        footer={
          <button type="button" onClick={() => setSheet(false)} className={cn(btn.secondary, 'w-full')}>
            Close
          </button>
        }
      >
        <Panel className="px-4 pb-3 pt-1">
          <AmountRows a={a} loading={loading} payoutOpen={payoutOpen} onTogglePayout={() => setPayoutOpen((v) => !v)} />
          <div className="mt-2 flex items-center justify-between gap-3 rounded-2xl border border-[#e2e8f0] bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-900">
            <span className="text-[15px] font-bold text-[#0b1026] dark:text-slate-50">End balance</span>
            <span className="text-[20px] font-extrabold tabular-nums text-[#0b1026] dark:text-slate-50" style={headingFont}>
              {jd(a.end)}
            </span>
          </div>
        </Panel>
      </MoneyPopup>
    </div>
  );
}
