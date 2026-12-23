/**
 * Week result of a closed rideshare week (Stitch "Week result" screens 1–3, owner 15 Nov 2026).
 * Five numbers only: Revenue − Expenses = Profit, then Fleet profit + Driver profit = Profit.
 * Numbers come from GET /recon/runs/:line/:week/result (every driver's closed statements).
 */
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Banknote, Loader2, Receipt, TrendingDown, TrendingUp, Info } from 'lucide-react';
import { fetchWeekResult, type ReconWeekResult as WeekResult } from '../../../services/reconApi';
import { cn } from '../../ui/utils';
import { headingFont, StatusBox } from './reconLook';
import { PhoneHelp, usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneRow, PhoneRowCard, PhoneRowGroup } from '../../business-finance/PhoneRow';

const CARD =
  'rounded-[24px] border border-[#eef0f6] bg-white p-5 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] md:p-7 dark:border-slate-800 dark:bg-slate-900';
const TILE = 'rounded-[20px] border border-[#e2e8f0] bg-[#f8f9fc] p-5 dark:border-slate-700 dark:bg-slate-800/60';

/** Whole J$ ("J$92,021", "−J$5,500"); the cards show the exact amount. */
export function formatWholeJmd(minor: number): string {
  const major = Math.round(minor / 100);
  return `${major < 0 ? '−' : ''}J$${Math.abs(major).toLocaleString('en-US')}`;
}

/** Exact amount for the tooltip ("J$92,021.20"). */
export function formatExactJmd(minor: number): string {
  const body = (Math.abs(minor) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${minor < 0 ? '−' : ''}J$${body}`;
}

function Shimmer({ className }: { className: string }) {
  return <span className={`block animate-pulse rounded-xl bg-[#eef0f6] dark:bg-slate-700 ${className}`} aria-hidden />;
}

function BigCard({
  label,
  icon,
  minor,
  helper,
  tone = 'plain',
  chip,
  loading,
  testId,
}: {
  label: string;
  icon: React.ReactNode;
  minor?: number;
  helper?: string;
  tone?: 'plain' | 'profit' | 'loss';
  chip?: React.ReactNode;
  loading?: boolean;
  testId: string;
}) {
  const color = tone === 'profit' ? 'text-[#0b1026] dark:text-slate-50' : tone === 'loss' ? 'text-[#be123c]' : 'text-[#0b1026] dark:text-slate-50';
  return (
    <div className={cn(TILE, 'min-w-0 flex-1')} data-testid={testId}>
      <div className="flex items-center justify-between">
        <span className="text-[14px] font-medium text-[#475569] dark:text-slate-300">{label}</span>
        {icon}
      </div>
      {loading || minor == null ? (
        <Shimmer className="mt-2 h-12 w-40" />
      ) : (
        <p
          style={headingFont} className={cn('mt-2 text-[28px] font-extrabold leading-9 tracking-tight tabular-nums md:text-[30px]', color)}
          title={formatExactJmd(minor)}
        >
          {formatExactJmd(minor)}
        </p>
      )}
      {chip ? <div className="mt-1">{chip}</div> : helper ? <p className="mt-1 text-[14px] text-[#475569] dark:text-slate-400">{helper}</p> : null}
    </div>
  );
}

function Sign({ children }: { children: string }) {
  return (
    <span style={headingFont} className={cn('hidden shrink-0 select-none px-1 text-[26px] font-bold text-[#475569] md:block')} aria-hidden>
      {children}
    </span>
  );
}

/** Phone: the same five numbers as rows, first view, no scrolling. */
function PhoneResult({ result, loss, shared }: { result: WeekResult | null; loss: boolean; shared: boolean }) {
  const amount = (minor: number | undefined) => (minor == null ? <Shimmer className="h-5 w-28" /> : formatExactJmd(minor));
  const pct = (n: number | null | undefined) => (shared && n != null ? ` · ${n}%` : '');
  return (
    <div className="space-y-3" data-testid="recon-week-result">
      <PhoneHelp text="Revenue is money in: fares and tips. Expenses are fuel and tolls. Fleet profit is what is left after paying drivers. Driver profit is the drivers' cut after expenses, added up for all drivers that week." />
      <PhoneRowCard>
        <PhoneRow testId="week-result-revenue" title="Revenue" sub="Fares and tips" value={amount(result?.revenueMinor)} />
        <PhoneRow testId="week-result-expenses" title="Expenses" sub="Fuel and tolls" value={result ? <>− {formatExactJmd(result.expensesMinor)}</> : amount(undefined)} />
        <PhoneRow
          testId="week-result-profit"
          bold
          title={loss ? 'Loss' : 'Profit'}
          sub={result && !loss && result.marginPercent != null ? `${result.marginPercent}% margin` : undefined}
          value={amount(result?.profitMinor)}
          valueClass={cn('text-[20px]', loss && 'text-[#be123c]')}
        />
      </PhoneRowCard>
      <PhoneRowCard data-testid="week-result-shared">
        <PhoneRowGroup>How the profit was shared</PhoneRowGroup>
        <PhoneRow
          testId="week-result-fleet-profit"
          title={`Fleet profit${pct(result?.fleetSharePercent)}`}
          value={amount(result?.fleetProfitMinor)}
          valueClass={result && result.fleetProfitMinor < 0 ? 'text-[#be123c]' : undefined}
        />
        <PhoneRow testId="week-result-driver-profit" title={`Driver profit${pct(result?.driverSharePercent)}`} value={amount(result?.driverProfitMinor)} valueClass="text-[#4338ca]" />
        {result && shared ? (
          <div className="px-4 py-3">
            <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#e0e7ff]" data-testid="week-result-split-bar">
              <div className="h-full bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9]" style={{ width: `${result.fleetSharePercent}%` }} />
            </div>
          </div>
        ) : null}
      </PhoneRowCard>
      {result && !shared ? (
        <p className="rounded-2xl bg-white px-4 py-3 text-[14px] leading-5 text-[#475569]" data-testid="week-result-loss-note">
          {result.revenueMinor === 0 ? 'No fares this week, so the costs show as a loss.' : 'Drivers were still paid for their trips, so the fleet carried the loss.'}
        </p>
      ) : null}
      {!result ? (
        <p className="flex items-center justify-center gap-2 text-[14px] text-[#475569]" data-testid="week-result-adding-up">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Adding up the week. About 2 minutes.
        </p>
      ) : null}
    </div>
  );
}

/** The five numbers. `result` null = still adding up (Stitch screen 3). Exported for tests. */
export function WeekResultCards({ result }: { result: WeekResult | null }) {
  const loading = !result;
  const loss = !!result && result.profitMinor < 0;
  const shared = !!result && result.fleetSharePercent != null && result.driverSharePercent != null;
  const onPhone = usePhoneFrame() !== null;
  if (onPhone) return <PhoneResult result={result} loss={loss} shared={shared} />;
  return (
    <div className="space-y-4" data-testid="recon-week-result">
      <div className="flex flex-col items-stretch gap-3 md:flex-row md:items-center md:gap-4">
        <BigCard
          testId="week-result-revenue"
          label="Revenue"
          icon={<Banknote className="h-[18px] w-[18px] text-[#94a3b8]" aria-hidden />}
          minor={result?.revenueMinor}
          helper="Money in · Fares and tips"
          loading={loading}
        />
        <Sign>−</Sign>
        <BigCard
          testId="week-result-expenses"
          label="Expenses"
          icon={<Receipt className="h-[18px] w-[18px] text-[#94a3b8]" aria-hidden />}
          minor={result?.expensesMinor}
          helper="Money out · Fuel + tolls"
          loading={loading}
        />
        <Sign>=</Sign>
        <BigCard
          testId="week-result-profit"
          label="Profit"
          icon={
            loss ? (
              <TrendingDown className="h-[18px] w-[18px] text-[#e11d48]" aria-hidden />
            ) : (
              <TrendingUp className={`h-[18px] w-[18px] ${loading ? 'text-[#94a3b8]' : 'text-[#059669]'}`} aria-hidden />
            )
          }
          minor={result?.profitMinor}
          tone={loss ? 'loss' : 'profit'}
          loading={loading}
          chip={
            loading ? (
              <Shimmer className="h-7 w-28" />
            ) : loss ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ffe4e6] px-2.5 py-0.5 text-[13px] font-semibold text-[#be123c]">
                <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden /> Loss
              </span>
            ) : result!.marginPercent != null ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#e0f2fe] px-2.5 py-0.5 text-[13px] font-semibold text-[#0369a1]">
                <TrendingUp className="h-3.5 w-3.5" aria-hidden />
                {result!.marginPercent}% margin
              </span>
            ) : null
          }
        />
      </div>

      <div className={CARD} data-testid="week-result-shared">
        <h3 style={headingFont} className={cn('mb-5 text-[18px] font-bold text-[#0b1026] dark:text-slate-50')}>How the profit was shared</h3>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-10">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[14px] font-medium text-[#475569] dark:text-slate-300">Fleet profit</span>
              {shared ? (
                <span className="rounded-full bg-[#0b1026] px-2.5 py-0.5 text-[13px] font-semibold text-white dark:bg-slate-200 dark:text-slate-900">{result!.fleetSharePercent}%</span>
              ) : null}
            </div>
            {loading ? (
              <Shimmer className="mt-2 h-10 w-36" />
            ) : (
              <p
                style={headingFont} className={cn('mt-1 text-[28px] font-extrabold leading-9 tracking-tight tabular-nums md:text-[32px] md:leading-10', result!.fleetProfitMinor < 0 ? 'text-[#be123c]' : 'text-[#0b1026] dark:text-slate-50')}
                title={formatExactJmd(result!.fleetProfitMinor)}
                data-testid="week-result-fleet-profit"
              >
                {formatExactJmd(result!.fleetProfitMinor)}
              </p>
            )}
            <p className="mt-1 text-[14px] text-[#475569] dark:text-slate-400">After paying drivers</p>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[14px] font-medium text-[#475569] dark:text-slate-300">Driver profit</span>
              {shared ? (
                <span className="rounded-full bg-[#e0e7ff] px-2.5 py-0.5 text-[13px] font-semibold text-[#4338ca]">{result!.driverSharePercent}%</span>
              ) : null}
            </div>
            {loading ? (
              <Shimmer className="mt-2 h-10 w-36" />
            ) : (
              <p
                style={headingFont} className={cn('mt-1 text-[28px] font-extrabold leading-9 tracking-tight tabular-nums text-[#4338ca] md:text-[32px] md:leading-10 dark:text-indigo-300')}
                title={formatExactJmd(result!.driverProfitMinor)}
                data-testid="week-result-driver-profit"
              >
                {formatExactJmd(result!.driverProfitMinor)}
              </p>
            )}
            <p className="mt-1 text-[14px] text-[#475569] dark:text-slate-400">Driver&apos;s cut after expenses</p>
            <p className="mt-0.5 text-[13px] text-[#64748b]">Added up for all drivers that week</p>
          </div>
        </div>
        {loading ? (
          <div className="mt-6 flex h-3 w-full overflow-hidden rounded-full" aria-hidden>
            <div className="h-full w-1/3 bg-[#e2e8f0]" />
            <div className="h-full flex-1 bg-[#e0e7ff]" />
          </div>
        ) : shared ? (
          <div className="mt-6 flex h-3 w-full overflow-hidden rounded-full bg-[#eef0f6]" data-testid="week-result-split-bar">
            <div className="h-full bg-[#0b1026] dark:bg-slate-300" style={{ width: `${result!.fleetSharePercent}%` }} />
            <div className="h-full bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9]" style={{ width: `${result!.driverSharePercent}%` }} />
          </div>
        ) : (
          <p className="mt-6 flex items-start gap-2 rounded-2xl bg-[#f5f6fe] px-4 py-3 text-[14px] leading-5 text-[#475569] dark:bg-slate-800/60 dark:text-slate-300" data-testid="week-result-loss-note">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#4f46e5]" aria-hidden />{' '}
            {result && result.revenueMinor === 0
              ? 'No fares this week, so the costs show as a loss. Fuel bought this week often paid for trips in the week before.'
              : 'Drivers were still paid for their trips, so the fleet carried the loss.'}
          </p>
        )}
      </div>

      {loading ? (
        <p className="flex items-center justify-center gap-2 pt-2 text-[15px] text-[#475569] dark:text-slate-300" data-testid="week-result-adding-up">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Adding up the week… this takes about 2 minutes.
        </p>
      ) : null}
    </div>
  );
}

/** Loads the week result and keeps asking while the close is still writing the statements. */
export function ReconWeekResult({ weekKey, version }: { weekKey: string; version: number }) {
  const q = useQuery({
    queryKey: ['recon-week-result', 'rideshare', weekKey, version],
    queryFn: () => fetchWeekResult('rideshare', weekKey),
    refetchInterval: (query) => (query.state.data && query.state.data.ready ? false : 10_000),
    staleTime: 60_000,
    retry: 1,
  });
  if (q.isError) {
    return (
      <StatusBox tone="bad" title="Couldn't load the week result">
        Reload the week.
      </StatusBox>
    );
  }
  return <WeekResultCards result={q.data && q.data.ready ? q.data.result : null} />;
}
