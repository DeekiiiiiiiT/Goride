import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Banknote, ChevronRight, CreditCard, Landmark, Wallet } from 'lucide-react';
import { api } from '../../services/api';
import { EarningsPeriodFilter, type EarningsPeriodValue } from '../earnings/EarningsPeriodFilter';
import type { FleetWalletSnapshot } from '../../types/fleetWallet';
import { cn } from '../ui/utils';
import { useIsMobile } from '../ui/use-mobile';
import { MoneyPopup, Panel, StateError, btn, headingFont, jd } from '../money/moneyLook';

type Props = {
  period: EarningsPeriodValue;
  onPeriodChange: (next: EarningsPeriodValue) => void;
  onNavigate?: (page: string) => void;
  onOpenDriver?: (driverId: string) => void;
  /** The Wallet tab pills, placed beside the period button on desktop. */
  tabs?: ReactNode;
};

const edge = {
  indigo: 'before:bg-[#4f46e5]',
  sky: 'before:bg-[#0369a1]',
  emerald: 'before:bg-[#047857]',
  rose: 'before:bg-[#be123c]',
} as const;
const iconTone = {
  indigo: 'bg-[#e0e7ff] text-[#4f46e5]',
  sky: 'bg-[#e0f2fe] text-[#0369a1]',
  emerald: 'bg-[#d1fae5] text-[#047857]',
  rose: 'bg-[#ffe4e6] text-[#be123c]',
} as const;
const amountTone = {
  indigo: 'text-[#0b1026] dark:text-slate-50',
  sky: 'text-[#0369a1] dark:text-sky-400',
  emerald: 'text-[#047857] dark:text-emerald-400',
  rose: 'text-[#be123c] dark:text-rose-400',
} as const;
type Tone = keyof typeof edge;

export function BalancesTab({ period, onPeriodChange, onNavigate, onOpenDriver, tabs }: Props) {
  const phone = useIsMobile();
  const [breakdownOpen, setBreakdownOpen] = useState(false);
  const { startDate, endDate } = period;

  const walletQuery = useQuery({
    queryKey: ['fleet-wallet-snapshot', startDate, endDate],
    queryFn: () => api.getFleetWalletSnapshot({ startDate, endDate }),
    enabled: Boolean(startDate && endDate),
    staleTime: 30_000,
  });

  const snapshot: FleetWalletSnapshot | null = walletQuery.data?.snapshot ?? null;
  // First load only: a refresh keeps the numbers on screen.
  const loading = walletQuery.isLoading;
  const failed = walletQuery.isError && !snapshot;

  const outstanding = snapshot ? (snapshot.balance.outstanding ?? snapshot.balance.amount ?? 0) : 0;
  const expected = snapshot ? (snapshot.balance.expected ?? snapshot.balance.amount ?? 0) : 0;
  const bankReceived = snapshot?.balance.bankReceived ?? 0;
  const byPlatform = snapshot?.balance.byPlatform ?? { roam: 0, uber: 0, indrive: 0 };

  const balanceLine =
    outstanding > 0.005 && snapshot?.balance.payoutScheduledLabel
      ? `Awaiting bank confirmation · Payout scheduled: ${snapshot.balance.payoutScheduledLabel}`
      : outstanding > 0.005
        ? 'Awaiting bank confirmation'
        : bankReceived > 0.005
          ? 'Bank deposits confirmed for this period'
          : 'No fleet bank deposits expected this period';

  const platformLine = `Roam ${jd(byPlatform.roam)} · Uber ${jd(byPlatform.uber)} · InDrive ${jd(byPlatform.indrive)}`;

  const periodButton = <EarningsPeriodFilter value={period} onChange={onPeriodChange} className="w-full md:w-auto md:min-w-[320px]" />;

  const header = (
    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
      {tabs}
      {periodButton}
    </div>
  );

  if (failed) {
    return (
      <div className="flex flex-col gap-5" data-testid="wallet-balances">
        {header}
        <StateError title="Couldn't load balances" message="Check your connection and try again." onRetry={() => walletQuery.refetch()} />
      </div>
    );
  }

  const cashRows = snapshot?.cashInHand.topHolders ?? [];
  const debtRows = snapshot?.debt.topDebtors ?? [];
  const debtFailed = Boolean(snapshot?.debt.error);

  const balanceTile = (
    <Tile tone="indigo" label="Balance" icon={<Landmark className="h-5 w-5" />} testId="wallet-balance">
      <Amount tone="indigo" loading={loading} value={jd(outstanding)} />
      <p className="mt-1 text-[14px] text-[#475569] dark:text-slate-400">{loading ? <Shimmer w="w-48" /> : balanceLine}</p>
      {!loading ? (
        <p className="text-[14px] text-[#475569] dark:text-slate-400">
          Expected {jd(expected)} · Received {jd(bankReceived)}
        </p>
      ) : null}
      {!loading ? (
        phone ? (
          <button
            type="button"
            className={cn(btn.secondary, 'mt-4 w-full justify-between')}
            onClick={() => setBreakdownOpen(true)}
            data-testid="wallet-bank-breakdown-button"
          >
            See bank breakdown
            <ChevronRight className="h-4 w-4" aria-hidden />
          </button>
        ) : (
          <>
            <Panel className="mt-4 p-4">
              <p className="text-[13px] text-[#475569] dark:text-slate-400">{'Expected by platform (Bank & Cards)'}</p>
              <p className="mt-1 text-[14px] text-[#0F172A] dark:text-slate-100">{platformLine}</p>
            </Panel>
            <p className="mt-4 text-[13px] text-[#475569] dark:text-slate-400">Money coming in to the bank for this period.</p>
          </>
        )
      ) : null}
    </Tile>
  );

  const roamCashTile = phone ? (
    <section className="rounded-[24px] border border-[#eef0f6] bg-white p-4 dark:border-slate-800 dark:bg-slate-900" data-testid="wallet-roam-cash">
      <div className="flex items-center gap-3">
        <span aria-hidden className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#f1f5f9] text-[#4f46e5]">
          <Wallet className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold text-[#0F172A] dark:text-slate-100">Roam Cash</p>
          <p className="text-[13px] text-[#64748B]">Coming soon</p>
        </div>
        <span className="text-[20px] font-bold text-[#0F172A] dark:text-slate-100" aria-label="No amount yet">—</span>
      </div>
      <p className="mt-2 text-[13px] text-[#475569] dark:text-slate-400">Roam Cash isn&apos;t switched on yet.</p>
    </section>
  ) : (
    <Tile tone="indigo" label="Roam Cash" icon={<Wallet className="h-5 w-5" />} noEdge testId="wallet-roam-cash">
      <p className="text-[36px] font-extrabold leading-[44px] text-[#0F172A] dark:text-slate-100" aria-label="No amount yet">—</p>
      <p className="mt-1 text-[14px] text-[#475569] dark:text-slate-400">Coming soon</p>
      <p className="mt-4 text-[13px] text-[#475569] dark:text-slate-400">Roam Cash isn&apos;t switched on yet.</p>
    </Tile>
  );

  const cashTile = (
    <Tile tone={phone ? 'emerald' : 'sky'} label="Cash in Hand" icon={<Banknote className="h-5 w-5" />} testId="wallet-cash">
      <Amount tone={phone ? 'emerald' : 'sky'} loading={loading} value={jd(snapshot?.cashInHand.amount ?? 0)} />
      <p className="mt-1 text-[14px] text-[#475569] dark:text-slate-400">
        Cash drivers are holding
        {!loading && (snapshot?.cashInHand.driverCount ?? 0) > 0
          ? ` · ${snapshot!.cashInHand.driverCount} driver${snapshot!.cashInHand.driverCount === 1 ? '' : 's'}`
          : ''}
      </p>
      <DriverRows rows={cashRows} loading={loading} onRowClick={onOpenDriver} empty="No cash with drivers this period." />
      {onNavigate ? (
        <button type="button" className={cn(btn.secondary, 'mt-4 w-full')} onClick={() => onNavigate('driver-settlements')} data-testid="wallet-collect-cash">
          <Banknote className="h-4 w-4" aria-hidden />
          Collect cash
        </button>
      ) : null}
    </Tile>
  );

  const debtTile = (
    <Tile tone="rose" label="Debt" icon={<CreditCard className="h-5 w-5" />} testId="wallet-debt">
      {debtFailed ? (
        <div className="mt-2 space-y-3">
          <p className="text-[15px] font-semibold text-[#0F172A] dark:text-slate-100">Couldn&apos;t load debt</p>
          <p className="text-[14px] text-[#475569] dark:text-slate-400">Balance and Cash in Hand are still correct. Try again to load debt.</p>
          <button type="button" className={btn.secondary} onClick={() => walletQuery.refetch()}>
            Try again
          </button>
        </div>
      ) : (
        <>
          <Amount tone="rose" loading={loading} value={jd(snapshot?.debt.amount ?? 0)} />
          <p className="mt-1 text-[14px] text-[#475569] dark:text-slate-400">
            Roam rider change debt
            {!loading && (snapshot?.debt.driverCount ?? 0) > 0
              ? ` · ${snapshot!.debt.driverCount} driver${snapshot!.debt.driverCount === 1 ? '' : 's'}`
              : ''}
          </p>
          <p className="text-[14px] text-[#475569] dark:text-slate-400">Money drivers owe for rider change on Roam trips.</p>
          <DriverRows rows={debtRows} loading={loading} empty="No rider change debt this period." />
        </>
      )}
    </Tile>
  );

  return (
    <div className="flex flex-col gap-5" data-testid="wallet-balances">
      {header}
      {phone ? (
        <div className="flex flex-col gap-4">
          {balanceTile}
          {cashTile}
          {debtTile}
          {roamCashTile}
        </div>
      ) : (
        <div className="grid grid-cols-2 items-start gap-6">
          {balanceTile}
          {roamCashTile}
          {cashTile}
          {debtTile}
        </div>
      )}

      <MoneyPopup open={breakdownOpen} onOpenChange={setBreakdownOpen} title="Bank breakdown">
        <div className="space-y-4" data-testid="wallet-bank-breakdown">
          <p className="text-[14px] text-[#475569] dark:text-slate-400">{'Expected by platform (Bank & Cards)'}</p>
          <ul className="divide-y divide-[#F1F5F9] rounded-2xl bg-[#f5f6fe] dark:divide-slate-800 dark:bg-slate-800/60">
            {(
              [
                ['Roam', byPlatform.roam],
                ['Uber', byPlatform.uber],
                ['InDrive', byPlatform.indrive],
              ] as const
            ).map(([name, amt]) => (
              <li key={name} className="flex min-h-[52px] items-center justify-between px-4 text-[15px]">
                <span className="text-[#0F172A] dark:text-slate-100">{name}</span>
                <span className="font-semibold tabular-nums text-[#0F172A] dark:text-slate-100">{jd(amt)}</span>
              </li>
            ))}
          </ul>
          <div className="space-y-1 text-[14px] text-[#475569] dark:text-slate-400">
            <p>
              Expected {jd(expected)} · Received {jd(bankReceived)}
            </p>
            <p>Money coming in to the bank for this period.</p>
          </div>
          <button type="button" className={cn(btn.secondary, 'w-full')} onClick={() => setBreakdownOpen(false)}>
            Close
          </button>
        </div>
      </MoneyPopup>
    </div>
  );
}

function Shimmer({ w }: { w: string }) {
  return <span aria-hidden data-loading-row className={cn('inline-block h-4 animate-pulse rounded-md bg-[#eef0f6] align-middle dark:bg-slate-800', w)} />;
}

function Amount({ tone, loading, value }: { tone: Tone; loading: boolean; value: string }) {
  return (
    <p className={cn('mt-3 text-[32px] font-extrabold leading-[40px] tracking-[-0.02em] tabular-nums md:text-[36px] md:leading-[44px]', amountTone[tone])} style={headingFont}>
      {loading ? <Shimmer w="h-9 w-48" /> : value}
    </p>
  );
}

function Tile({
  tone,
  label,
  icon,
  children,
  noEdge,
  testId,
}: {
  tone: Tone;
  label: string;
  icon: ReactNode;
  children: ReactNode;
  noEdge?: boolean;
  testId?: string;
}) {
  return (
    <section
      data-testid={testId}
      className={cn(
        'relative overflow-hidden rounded-[24px] border border-[#eef0f6] bg-white p-5 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] md:p-8',
        'dark:border-slate-800 dark:bg-slate-900',
        !noEdge && "before:absolute before:inset-x-0 before:top-0 before:h-1 before:content-['']",
        !noEdge && edge[tone],
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[16px] font-semibold text-[#0F172A] dark:text-slate-100">{label}</h2>
        <span aria-hidden className={cn('inline-flex h-11 w-11 items-center justify-center rounded-full', iconTone[tone])}>
          {icon}
        </span>
      </div>
      {children}
    </section>
  );
}

function DriverRows({
  rows,
  loading,
  onRowClick,
  empty,
}: {
  rows: Array<{ driverId: string; name: string; amount: number }>;
  loading: boolean;
  onRowClick?: (driverId: string) => void;
  empty: string;
}) {
  if (loading) {
    return (
      <div className="mt-4 space-y-2 rounded-2xl bg-[#f5f6fe] p-4 dark:bg-slate-800/60" aria-hidden>
        <Shimmer w="w-full" />
        <Shimmer w="w-full" />
        <Shimmer w="w-2/3" />
      </div>
    );
  }
  if (rows.length === 0) {
    return <p className="mt-4 rounded-2xl bg-[#f5f6fe] p-4 text-[14px] text-[#475569] dark:bg-slate-800/60 dark:text-slate-400">{empty}</p>;
  }
  return (
    <ul className="mt-4 divide-y divide-[#E8EAF6] rounded-2xl bg-[#f5f6fe] px-2 dark:divide-slate-700 dark:bg-slate-800/60">
      {rows.map((r) =>
        onRowClick ? (
          <li key={r.driverId}>
            <button
              type="button"
              className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl px-3 text-left text-[15px] hover:bg-white/70 dark:hover:bg-slate-800"
              onClick={() => onRowClick(r.driverId)}
              aria-label={`Open ${r.name}'s wallet, ${jd(r.amount)}`}
              data-testid="wallet-driver-row"
            >
              <span className="truncate text-[#0F172A] dark:text-slate-100">{r.name}</span>
              <span className="flex shrink-0 items-center gap-2 font-semibold tabular-nums text-[#0F172A] dark:text-slate-100">
                {jd(r.amount)}
                <ChevronRight className="h-4 w-4 text-[#64748B]" aria-hidden />
              </span>
            </button>
          </li>
        ) : (
          <li key={r.driverId} className="flex min-h-[52px] items-center justify-between gap-3 px-3 text-[15px]">
            <span className="truncate text-[#0F172A] dark:text-slate-100">{r.name}</span>
            <span className="shrink-0 font-semibold tabular-nums text-[#0F172A] dark:text-slate-100">{jd(r.amount)}</span>
          </li>
        ),
      )}
    </ul>
  );
}
