/**
 * Business Finance — Overview (Stitch Screens 1, 3, 4, 20; phone file 13 screens 1, 18, 19).
 * docs/business-finance-simplify-review.md §5 + §8. One page, no tabs.
 * Totals come from fleet-ops /business-finance/summary (the database adds up).
 * Each "Needs your attention" row is its own query, so one slow source never blanks the page.
 * Phone/tablet: pill strip, date button (Dates sheet) + "⋯" (Refresh, cash still with drivers), three number cards,
 * then the two cards with full-width buttons. Desktop keeps its four cards and two columns.
 */
import { COST_FEATURE } from '@roam/finance-core';
import { usePlan } from '../../../plan/PlanContext';
import { useProfit } from '../../../plan/useProfit';
import React from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Fuel,
  Landmark,
  ListChecks,
  MoreHorizontal,
  ReceiptText,
  RefreshCw,
  Route,
  Shapes,
  TrendingUp,
  Users,
  Wallet,
  Wrench,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import type { BusinessFinanceSummary } from '@roam/finance-core';
import { btn, Chip, IconCircle, jd, MoneyPopup, SCard, headingFont } from '../bfLook';
import { BusinessFinanceStrip } from '../../fleet-financials/settlements/settlementsLook';
import { useIsCompact } from '../../ui/use-mobile';
import { cn } from '../../ui/utils';
import { dayMonth, pct } from './bfUi';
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
import { BarIcon, NotOnPhone, PhoneActions, PhoneFixed, PhoneTitle, usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneStats } from '../../phone/PhoneStats';
import { usePhoneSections } from '../../phone/PhoneSections';
import { PhoneRow, PhoneRowCard } from '../PhoneRow';

type Nav = (page: string, periodHint?: { startYmd: string; endYmd: string }) => void;
type Tone = 'indigo' | 'sky' | 'violet' | 'amber' | 'emerald' | 'rose';

const ink = 'text-[#0b1026] dark:text-slate-50';
const muted = 'text-[#64748b] dark:text-slate-400';
const divider = 'divide-y divide-[#f0f2f8] dark:divide-slate-800';
const skeleton = 'animate-pulse rounded-2xl bg-[#f5f6fe] dark:bg-slate-800/60';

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
    <div className="mt-3" role="alert">
      <p className={cn('flex items-center gap-2 text-[14px]', ink)}>
        <AlertCircle className="h-[18px] w-[18px] shrink-0 text-[#e11d48]" aria-hidden />
        {message}
      </p>
      <button type="button" className={cn(btn.secondary, 'mt-3 w-full md:w-auto')} onClick={onRetry}>
        <RefreshCw className="h-4 w-4" aria-hidden /> Try again
      </button>
    </div>
  );
}

function NumberSkeleton() {
  return (
    <div className="mt-2 space-y-2" aria-hidden>
      <div className={cn(skeleton, 'h-7 w-32 rounded-full')} />
      <div className={cn(skeleton, 'h-3 w-24 rounded-full')} />
    </div>
  );
}

function RowSkeleton() {
  return (
    <div className="flex items-center gap-3 py-4" aria-hidden>
      <div className={cn(skeleton, 'h-9 w-9 rounded-full')} />
      <div className="flex-1 space-y-2">
        <div className={cn(skeleton, 'h-4 w-40 rounded-full')} />
        <div className={cn(skeleton, 'h-3 w-24 rounded-full')} />
      </div>
    </div>
  );
}

/** Number card: 4px coloured top edge, 44px soft icon circle, label, big number, helper. */
function NumberCard({
  edge,
  tone,
  icon,
  label,
  children,
  className,
  testId,
}: {
  edge: string;
  tone: Tone;
  icon: React.ReactNode;
  label: string;
  children: React.ReactNode;
  className?: string;
  testId?: string;
}) {
  return (
    <article
      data-testid={testId}
      className={cn(
        'relative min-w-0 overflow-hidden rounded-[24px] border border-[#eef0f6] bg-white p-4 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] md:p-6 dark:border-slate-800 dark:bg-slate-900',
        className,
      )}
    >
      <span aria-hidden className="absolute inset-x-0 top-0 h-1" style={{ background: edge }} />
      <div className="mt-1 flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <IconCircle tone={tone}>{icon}</IconCircle>
          <p className={cn('mt-3 text-[13px] font-semibold md:text-[14px]', muted)}>{label}</p>
        </div>
      </div>
      {children}
    </article>
  );
}

const bigNumber = 'mt-0.5 break-words text-[20px] font-extrabold leading-7 tabular-nums md:text-[28px] md:leading-9';

function Kpis({
  q,
  onNavigate,
  phone,
}: {
  q: ReturnType<typeof useFinanceSummary>;
  onNavigate?: Nav;
  phone: boolean;
}) {
  const s = q.data;
  const retry = () => void q.refetch();
  const loading = q.isLoading;
  const failed = q.isError && !s;
  const words = useProfit();
  const paid = usePlan().has('driver_pay');
  const margin = words.full ? s?.profit.marginPercent : null;
  const onPhone = usePhoneFrame() !== null;

  const moneyIn = (
    <NumberCard edge="#059669" tone="emerald" icon={<ArrowDownLeft className="h-5 w-5" />} label="Money in" testId="bf-kpi-money-in">
      {loading ? <NumberSkeleton /> : failed ? <CardError message="Couldn't load money in." onRetry={retry} /> : s ? (
        <>
          <p className={cn(bigNumber, ink)} style={headingFont}>{jd(s.moneyIn.total)}</p>
          <p className={cn('mt-1 text-[12px] md:text-[13px]', muted)}>Fares and tips</p>
        </>
      ) : null}
    </NumberCard>
  );
  const moneyOut = (
    <NumberCard edge="#e11d48" tone="rose" icon={<ArrowUpRight className="h-5 w-5" />} label="Money out" testId="bf-kpi-money-out">
      {loading ? <NumberSkeleton /> : failed ? <CardError message="Couldn't load money out." onRetry={retry} /> : s ? (
        <>
          <p className={cn(bigNumber, ink)} style={headingFont}>{jd(s.moneyOut.total)}</p>
          <p className={cn('mt-1 text-[12px] leading-4 md:text-[13px]', muted)}>{words.full ? 'Driver pay, fuel, tolls, repairs and bills' : `Not counted here: ${words.notCounted.join(', ')}`}</p>
        </>
      ) : null}
    </NumberCard>
  );
  const profit = words.show ? (
    <NumberCard edge="#4f46e5" tone="indigo" icon={<TrendingUp className="h-5 w-5" />} label={words.name} testId="bf-kpi-profit" className={phone ? 'col-span-2' : undefined}>
      {loading ? <NumberSkeleton /> : failed ? <CardError message="Couldn't load profit." onRetry={retry} /> : s ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className={cn(bigNumber, s.profit.fleetProfit >= 0 ? 'text-[#047857] dark:text-emerald-300' : 'text-[#be123c] dark:text-rose-300')} style={headingFont}>
              {jd(s.profit.fleetProfit)}
            </p>
            {margin != null ? <Chip tone={margin >= 0 ? 'emerald' : 'rose'}>{margin}% margin</Chip> : null}
          </div>
          <p className={cn('mt-1 text-[12px] md:text-[13px]', muted)}>After paying drivers {jd(s.profit.driverPay)}</p>
        </>
      ) : null}
    </NumberCard>
  ) : null;

  if (onPhone && failed) return <SCard><CardError message="Couldn't load your numbers." onRetry={retry} /></SCard>;
  if (onPhone) {
    const wait = <span className={cn(skeleton, 'my-1 block h-4 w-24 rounded-full')} aria-hidden />;
    return (
      <PhoneStats
        label="Money for these dates"
        items={[
          { label: 'Money in', value: s ? jd(s.moneyIn.total) : wait, testId: 'bf-kpi-money-in' },
          { label: 'Money out', value: s ? jd(s.moneyOut.total) : wait, testId: 'bf-kpi-money-out' },
          ...(words.show ? [{ label: words.name, value: s ? jd(s.profit.fleetProfit) : wait, tone: s ? (s.profit.fleetProfit >= 0 ? 'good' as const : 'bad' as const) : undefined, testId: 'bf-kpi-profit' }] : []),
          ...(words.show && words.full ? [{ label: 'Margin', value: s ? (margin != null ? `${margin}%` : '—') : wait }] : []),
        ]}
      />
    );
  }
  if (phone) {
    return (
      <section className="fit-2 grid grid-cols-2 gap-3" aria-label="Money for these dates">
        {moneyIn}
        {moneyOut}
        {profit}
      </section>
    );
  }

  return (
    <section className="grid grid-cols-2 gap-6 lg:grid-cols-4" aria-label="Money for these dates">
      {moneyIn}
      {moneyOut}
      {profit}
      {paid ? <NumberCard edge="#0ea5e9" tone="sky" icon={<Wallet className="h-5 w-5" />} label="Cash still with drivers" testId="bf-kpi-driver-cash">
        {loading ? <NumberSkeleton /> : failed ? <CardError message="Couldn't load driver cash." onRetry={retry} /> : s ? (
          <>
            <p className={cn(bigNumber, 'text-[#4338ca] dark:text-indigo-300')} style={headingFont}>{jd(s.driverCash.stillHeld)}</p>
            <p className={cn('mt-1 text-[13px]', muted)}>
              {s.driverCash.drivers} driver{s.driverCash.drivers === 1 ? '' : 's'}
            </p>
            <button type="button" className={cn(btn.secondary, 'mt-4 w-full')} onClick={() => onNavigate?.('driver-settlements')}>
              Open Driver Settlements
            </button>
          </>
        ) : null}
      </NumberCard> : null}
    </section>
  );
}

const CATEGORY_ROWS: Array<{
  id: keyof BusinessFinanceSummary['moneyOut'];
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: Tone;
  open?: { label: string; page: string };
}> = [
  { id: 'driverPay', label: 'Driver pay', icon: Users, tone: 'indigo', open: { label: 'Open Driver Settlements', page: 'driver-settlements' } },
  { id: 'fuel', label: 'Fuel', icon: Fuel, tone: 'sky', open: { label: 'Open Fuel', page: 'fuel-analytics' } },
  { id: 'tolls', label: 'Tolls', icon: Route, tone: 'violet', open: { label: 'Open Tolls', page: 'toll-tags' } },
  { id: 'maintenance', label: 'Maintenance', icon: Wrench, tone: 'amber', open: { label: 'Open Maintenance', page: 'maintenance-hub' } },
  { id: 'fixed', label: 'Fixed costs', icon: ReceiptText, tone: 'indigo' },
  { id: 'other', label: 'Other', icon: Shapes, tone: 'indigo' },
];

function CardTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
      <h2 className={cn('text-[20px] font-bold leading-7 md:text-[22px]', ink)} style={headingFont}>
        {children}
      </h2>
      {right}
    </div>
  );
}

function WhereMoneyWent({
  q,
  period,
  onNavigate,
  phone,
}: {
  q: ReturnType<typeof useFinanceSummary>;
  period: SimplePeriod;
  onNavigate?: Nav;
  phone: boolean;
}) {
  const s = q.data;
  const total = s?.moneyOut.total ?? 0;
  const words = useProfit();
  const { has } = usePlan();
  const onPhone = usePhoneFrame() !== null;
  if (onPhone && s) {
    const hint = { startYmd: period.from, endYmd: period.to };
    return (
      <PhoneRowCard>
        {CATEGORY_ROWS.filter((row) => words.line(row.id, Number(s.moneyOut[row.id]) || 0)).map((row) => {
          const amount = Number(s.moneyOut[row.id]) || 0;
          const Icon = row.icon;
          // Fixed and other costs are kept in the Expense Hub.
          const open = row.open ?? { label: 'Open Expense Hub', page: 'expense-hub' };
          return (
            <PhoneRow
              key={row.id}
              testId={`bf-cost-${row.id}`}
              lead={<IconCircle tone={row.tone} size={40}><Icon className="h-[18px] w-[18px]" /></IconCircle>}
              title={row.label}
              value={jd(amount)}
              under={<span className="text-[13px] leading-4 text-[#64748b]">{pct(amount, total)}%</span>}
              openLabel={open.label}
              onOpen={() => onNavigate?.(open.page, hint)}
            />
          );
        })}
      </PhoneRowCard>
    );
  }
  return (
    <SCard className={cn('flex flex-col', !phone && 'lg:col-span-7')}>
      <NotOnPhone><CardTitle right={s ? <span className={cn('text-[13px] tabular-nums', muted)}>Total {jd(total)}</span> : null}>Where the money went</CardTitle></NotOnPhone>
      {q.isLoading ? (
        <div className={divider} role="status" aria-label="Loading Business Finance…">
          {[0, 1, 2, 3].map((i) => <RowSkeleton key={i} />)}
        </div>
      ) : !s ? (
        <CardError message="Couldn't load where the money went." onRetry={() => void q.refetch()} />
      ) : (
        <div className={divider}>
          {CATEGORY_ROWS.filter((row) => words.line(row.id, Number(s.moneyOut[row.id]) || 0)).map((row) => {
            const amount = Number(s.moneyOut[row.id]) || 0;
            const share = pct(amount, total);
            const Icon = row.icon;
            const open = row.open && has(COST_FEATURE[row.id]) ? (
              <button
                type="button"
                className={cn(btn.secondary, phone ? 'mt-3 w-full' : 'shrink-0 !h-11 !px-4 text-[14px]')}
                onClick={() => onNavigate?.(row.open!.page, { startYmd: period.from, endYmd: period.to })}
              >
                {row.open.label}
              </button>
            ) : null;
            return (
              <div key={row.id} className="py-4" data-testid={`bf-cost-${row.id}`}>
                <div className="flex items-center gap-3">
                  <IconCircle tone={row.tone} size={40}>
                    <Icon className="h-[18px] w-[18px]" />
                  </IconCircle>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className={cn('text-[14px] font-semibold', ink)}>{row.label}</span>
                      <span className={cn('text-[14px] font-semibold tabular-nums', ink)}>
                        {jd(amount)} ({share}%)
                      </span>
                    </div>
                    <div className="mt-2.5 h-[3px] w-full overflow-hidden rounded-full bg-[#e9ecf5] dark:bg-slate-800">
                      <div className="h-full rounded-full bg-[#4f46e5]" style={{ width: `${share}%` }} />
                    </div>
                  </div>
                  {!phone ? open : null}
                </div>
                {phone ? open : null}
              </div>
            );
          })}
        </div>
      )}
      {has('expenses') ? <div className="mt-auto pt-3">
        <button
          type="button"
          className={cn(btn.secondary, 'w-full md:w-auto')}
          onClick={() => onNavigate?.('expense-hub', { startYmd: period.from, endYmd: period.to })}
        >
          Open Expense Hub
        </button>
      </div> : null}
    </SCard>
  );
}

type AttentionRow = {
  key: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: Tone;
  text: string;
  button: string;
  onClick: () => void;
};

function AttentionItem({ row, phone }: { row: AttentionRow; phone: boolean }) {
  const Icon = row.icon;
  return (
    <div className={cn('py-4', !phone && 'flex items-center justify-between gap-3')} data-testid={`bf-attention-${row.key}`}>
      <div className="flex min-w-0 items-center gap-3">
        <IconCircle tone={row.tone} size={40}>
          <Icon className="h-[18px] w-[18px]" />
        </IconCircle>
        <p className={cn('text-[14px] leading-5', ink)}>{row.text}</p>
      </div>
      <button type="button" className={cn(btn.secondary, phone ? 'mt-3 w-full' : 'shrink-0 !h-11 !px-4 text-[14px]')} onClick={row.onClick}>
        {row.button}
      </button>
    </div>
  );
}

function NeedsAttention({
  period,
  summary,
  onNavigate,
  phone,
  onCount,
}: {
  period: SimplePeriod;
  summary: ReturnType<typeof useFinanceSummary>;
  onNavigate?: Nav;
  phone: boolean;
  /** Tells the phone's tab how many things wait. */
  onCount: (n: number) => void;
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

  const { has } = usePlan();
  const sources = [
    { q: bank, feature: 'bank_cards', what: 'bank statements', waiting: summary.isLoading },
    { q: cards, feature: 'bank_cards', what: 'card and bank payments' },
    { q: fuel, feature: 'fuel', what: 'fuel fills' },
    { q: tolls, feature: 'tolls', what: 'tag tolls' },
    { q: wallet, feature: 'driver_pay', what: 'InDrive wallets' },
    { q: approvals, feature: 'expenses', what: 'approvals' },
    { q: owed, feature: 'fuel', what: 'fuel you paid' },
  ].filter((s) => has(s.feature));

  const found: AttentionRow[] = [];
  for (const week of bank.data || []) {
    found.push({
      key: `bank-${week}`,
      icon: Landmark,
      tone: 'sky',
      text: `Week of ${dayMonth(week)} is waiting for a bank statement`,
      button: 'Open Bank & Cards',
      onClick: () => onNavigate?.('fleet-financials'),
    });
  }
  if (cards.data && cards.data.count > 0) {
    const n = cards.data.count;
    found.push({
      key: 'cards',
      icon: Landmark,
      tone: 'rose',
      text: `${n} card and bank payment${n === 1 ? ' is' : 's are'} not recorded yet (${jd(cards.data.amount)})`,
      button: 'Open Bank & Cards',
      onClick: () => onNavigate?.('fleet-financials'),
    });
  }
  if ((fuel.data || 0) > 0) {
    const n = fuel.data || 0;
    found.push({
      key: 'fuel',
      icon: Fuel,
      tone: 'amber',
      text: `${n} fuel fill${n === 1 ? ' is' : 's are'} missing from your books`,
      button: 'Open Fuel',
      onClick: () => onNavigate?.('fuel-analytics', hint),
    });
  }
  if ((tolls.data || 0) > 0) {
    const n = tolls.data || 0;
    found.push({
      key: 'tolls',
      icon: Route,
      tone: 'rose',
      text: `${n} tag toll check${n === 1 ? '' : 's'} failed last night`,
      button: 'Open Tolls',
      onClick: () => onNavigate?.('toll-tags'),
    });
  }
  if (wallet.data && wallet.data.count > 0) {
    const w = wallet.data;
    found.push({
      key: 'wallet',
      icon: Wallet,
      tone: 'rose',
      text:
        w.count === 1 && w.name
          ? `${w.name} is ${jd(w.amount)} short on the InDrive wallet`
          : `${w.count} driver${w.count === 1 ? ' is' : 's are'} short on the InDrive wallet`,
      button: 'Open InDrive Wallet',
      onClick: () => onNavigate?.('indrive-wallet', hint),
    });
  }
  if ((approvals.data || 0) > 0) {
    const n = approvals.data || 0;
    found.push({
      key: 'approvals',
      icon: ListChecks,
      tone: 'indigo',
      text: `${n} expense${n === 1 ? ' is' : 's are'} waiting for your approval`,
      button: 'Open Approvals',
      onClick: () => onNavigate?.('expense-hub-approvals', hint),
    });
  }
  if (owed.data && owed.data.total > 0.005 && owed.data.rows.length) {
    found.push({
      key: 'owed',
      icon: Banknote,
      tone: 'emerald',
      text: `The company owes you ${jd(owed.data.total)} for fuel you paid`,
      button: 'Mark repaid',
      onClick: () => setRepaidOpen(true),
    });
  }

  const FEATURE: Record<string, string> = { cards: 'bank_cards', fuel: 'fuel', tolls: 'tolls', wallet: 'driver_pay', approvals: 'expenses', owed: 'fuel' };
  const rows = found.filter((x) => has(FEATURE[x.key] ?? 'bank_cards'));
  const loadingCount = sources.filter((s) => s.q.isLoading || s.waiting).length;
  const failed = sources.filter((s) => s.q.isError);
  const onPhone = usePhoneFrame() !== null;
  const count = rows.length + failed.length;
  React.useEffect(() => onCount(count), [onCount, count]);
  const repaid = repaidOpen && owed.data ? (
    <MarkRepaidDialog
      rows={owed.data.rows}
      onClose={() => setRepaidOpen(false)}
      onDone={() => {
        setRepaidOpen(false);
        void qc.invalidateQueries({ queryKey: ['bf-owed-to-owner'] });
      }}
    />
  ) : null;

  if (onPhone) {
    const lead = (tone: Tone, Icon: React.ComponentType<{ className?: string }>) => <IconCircle tone={tone} size={40}><Icon className="h-[18px] w-[18px]" /></IconCircle>;
    return (
      <div aria-live="polite">
        {!rows.length && !loadingCount && !failed.length ? (
          <SCard><p className={cn('py-4 text-center text-[15px]', muted)}>Nothing needs you right now.</p></SCard>
        ) : (
          <PhoneRowCard>
            {rows.map((row) => (
              <PhoneRow key={row.key} testId={`bf-attention-${row.key}`} lead={lead(row.tone, row.icon)} title={row.text} openLabel={row.button} onOpen={row.onClick} />
            ))}
            {Array.from({ length: loadingCount }).map((_, i) => <div key={`sk-${i}`} className="px-4"><RowSkeleton /></div>)}
            {failed.map((s) => (
              <PhoneRow key={s.what} lead={lead('rose', AlertCircle)} title={`Couldn't check ${s.what}.`} sub="Try again" onOpen={() => void s.q.refetch()} />
            ))}
          </PhoneRowCard>
        )}
        {repaid}
      </div>
    );
  }

  return (
    <SCard className={cn(!phone && 'lg:col-span-5 order-first lg:order-none')}>
      <div className="mb-2 flex items-center gap-2.5">
        <h2 className={cn('text-[20px] font-bold leading-7 md:text-[22px]', ink)} style={headingFont}>
          Needs your attention
        </h2>
        {rows.length ? <Chip tone="amber">{rows.length}</Chip> : null}
      </div>
      <div className={divider} aria-live="polite">
        {rows.map((row) => <AttentionItem key={row.key} row={row} phone={phone} />)}
        {Array.from({ length: loadingCount }).map((_, i) => <RowSkeleton key={`sk-${i}`} />)}
        {failed.map((s) => (
          <div key={s.what} className={cn('py-4', !phone && 'flex items-center justify-between gap-3')} role="alert">
            <p className={cn('flex items-center gap-2 text-[14px]', ink)}>
              <AlertCircle className="h-[18px] w-[18px] shrink-0 text-[#e11d48]" aria-hidden />
              Couldn&apos;t check {s.what}.
            </p>
            <button type="button" className={cn(btn.secondary, phone ? 'mt-3 w-full' : 'shrink-0 !h-11 !px-4 text-[14px]')} onClick={() => void s.q.refetch()}>
              Try again
            </button>
          </div>
        ))}
        {!rows.length && !loadingCount && !failed.length ? (
          <p className={cn('py-6 text-[15px]', muted)}>Nothing needs you right now.</p>
        ) : null}
      </div>
      {repaid}
    </SCard>
  );
}

/** Phone "⋯" sheet: Refresh, and the cash still with drivers (the desktop's fourth card). */
function MoreSheet({
  q,
  fetching,
  onRefresh,
  onNavigate,
  onClose,
}: {
  q: ReturnType<typeof useFinanceSummary>;
  fetching: boolean;
  onRefresh: () => void;
  onNavigate?: Nav;
  onClose: () => void;
}) {
  const s = q.data;
  return (
    <MoneyPopup open onOpenChange={(o) => (!o ? onClose() : undefined)} title="More Business Finance actions">
      <div className="space-y-4">
        <button
          type="button"
          className={cn(btn.secondary, 'w-full')}
          onClick={() => {
            onRefresh();
            onClose();
          }}
        >
          <RefreshCw className={cn('h-[18px] w-[18px]', fetching && 'animate-spin')} aria-hidden /> Refresh
        </button>
        <div className="rounded-2xl bg-[#f5f6fe] p-4 dark:bg-slate-800/60" data-testid="bf-kpi-driver-cash">
          <div className="flex items-center gap-3">
            <IconCircle tone="sky">
              <Wallet className="h-5 w-5" />
            </IconCircle>
            <div className="min-w-0">
              <p className={cn('text-[13px] font-semibold', muted)}>Cash still with drivers</p>
              {q.isLoading ? (
                <div className={cn(skeleton, 'mt-1 h-6 w-28 rounded-full')} aria-hidden />
              ) : s ? (
                <p className={cn('text-[20px] font-extrabold tabular-nums text-[#4338ca] dark:text-indigo-300')} style={headingFont}>
                  {jd(s.driverCash.stillHeld)}
                </p>
              ) : (
                <p className={cn('text-[14px]', ink)}>Couldn&apos;t load driver cash.</p>
              )}
              {s ? (
                <p className={cn('text-[13px]', muted)}>
                  {s.driverCash.drivers} driver{s.driverCash.drivers === 1 ? '' : 's'}
                </p>
              ) : null}
            </div>
          </div>
          {s ? (
            <button
              type="button"
              className={cn(btn.secondary, 'mt-3 w-full')}
              onClick={() => {
                onClose();
                onNavigate?.('driver-settlements');
              }}
            >
              Open Driver Settlements
            </button>
          ) : q.isError ? (
            <button type="button" className={cn(btn.secondary, 'mt-3 w-full')} onClick={() => void q.refetch()}>
              Try again
            </button>
          ) : null}
        </div>
      </div>
    </MoneyPopup>
  );
}

export function BusinessFinanceOverview({ onNavigate }: { onNavigate?: Nav }) {
  const qc = useQueryClient();
  const phone = useIsCompact();
  const [period, setPeriod] = React.useState<SimplePeriod>(readOpening);
  const [moreOpen, setMoreOpen] = React.useState(false);
  const summary = useFinanceSummary(period.from, period.to);
  const [waiting, setWaiting] = React.useState(0);
  const parts = usePhoneSections('Overview parts', [
    { id: 'costs', label: 'Where money went' },
    { id: 'attention', label: waiting ? `Needs attention · ${waiting}` : 'Needs attention' },
  ]);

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

  const title = (
    <div className="flex items-start gap-3.5">
      <span aria-hidden className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#e0e7ff] text-[#4f46e5] dark:bg-indigo-950/60 dark:text-indigo-300">
        <Landmark className="h-6 w-6" />
      </span>
      <div className="min-w-0">
        <h1 className={cn('text-[28px] font-extrabold leading-9 tracking-[-0.02em] lg:text-[36px] lg:leading-[44px]', ink)} style={headingFont}>
          Business Finance
        </h1>
      </div>
    </div>
  );

  return (
    <div className="min-h-full max-md:!bg-transparent bg-[#f7f8fc] text-[#0b1026] dark:bg-slate-950 dark:text-slate-50" data-testid="bf-overview">
      <PhoneTitle title="Overview" />
      <main className="mx-auto max-w-[1200px] space-y-5 max-md:space-y-4 max-md:!p-0 px-5 py-4 pb-28 sm:px-8 sm:py-8 lg:space-y-6 lg:pb-8">
        {phone ? (
          <>
            <BusinessFinanceStrip current="business-finance" onNavigate={onNavigate ? (p) => onNavigate(p) : undefined} />
            <section className="space-y-3 empty:hidden">
              <NotOnPhone>{title}</NotOnPhone>
              <PhoneActions order={5}>
                <BarIcon label="More Business Finance actions" icon={MoreHorizontal} aria-haspopup="dialog" onClick={() => setMoreOpen(true)} />
              </PhoneActions>
              <PhoneFixed><div className="flex items-center gap-2.5">
                <DateFilter value={period} onChange={setPeriod} />
                <NotOnPhone><button
                  type="button"
                  className={cn(btn.secondary, '!w-[52px] shrink-0 !px-0')}
                  aria-label="More Business Finance actions"
                  onClick={() => setMoreOpen(true)}
                >
                  <MoreHorizontal className="h-5 w-5" aria-hidden />
                </button></NotOnPhone>
              </div></PhoneFixed>
            </section>
          </>
        ) : (
          <section className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            {title}
            <div className="flex flex-wrap items-start gap-3">
              <DateFilter value={period} onChange={setPeriod} />
              <button type="button" className={cn(btn.secondary, '!h-11 !px-4 text-[14px]')} onClick={refresh}>
                <RefreshCw className={cn('h-[18px] w-[18px]', fetching && 'animate-spin')} aria-hidden />
                <span>Refresh</span>
              </button>
            </div>
          </section>
        )}

        <Kpis q={summary} onNavigate={onNavigate} phone={phone} />
        {parts.strip}

        <section className={cn('grid grid-cols-1 gap-5', !phone && 'lg:grid-cols-12 lg:gap-6')}>
          {parts.show('costs') ? <WhereMoneyWent q={summary} period={period} onNavigate={onNavigate} phone={phone} /> : null}
          <div className={parts.show('attention') ? 'contents' : 'hidden'}>
            <NeedsAttention period={period} summary={summary} onNavigate={onNavigate} phone={phone} onCount={setWaiting} />
          </div>
        </section>
      </main>
      {phone && moreOpen ? (
        <MoreSheet q={summary} fetching={fetching} onRefresh={refresh} onNavigate={onNavigate} onClose={() => setMoreOpen(false)} />
      ) : null}
    </div>
  );
}
