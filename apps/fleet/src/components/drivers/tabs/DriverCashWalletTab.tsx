/**
 * Cash Wallet tab body — KPI row + settlements / payments ledger.
 */
import React from 'react';

/** Weeks added each time the owner asks for older payments. */
const PAYMENT_WEEKS_STEP = 12;
import { format } from 'date-fns';
import type { DateRange } from 'react-day-picker';
import {
  ArrowDown,
  ArrowUp,
  Banknote,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  DollarSign,
  FileText,
  Hourglass,
  Landmark,
  MoreVertical,
  Pencil,
  Plus,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../ui/dropdown-menu';
import { cn } from '../../ui/utils';
import { formatJMD } from '../../../utils/formatJMD';
import type { PeriodWeekOption } from '../../../utils/periodWeekOptions';
import { WeeklySettlementView } from '../WeeklySettlementView';
import { ContentVisibilityList } from '../ContentVisibilityList';
import { Seg, StateBox } from '../look/F';
import { PhoneFixed, PhoneFooter, PhoneHelp, usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneFilters, PhoneStats } from '../../phone/PhoneStats';
import { PhoneFacts, PhoneSheetRow } from '../look/PhoneRows';
import { btn } from '../../money/moneyLook';
import {
  isCashWriteOffTransaction,
  isDriverPayoutTransaction,
} from '../../../utils/driverCashPayment';
import type { DriverMetrics, FinancialTransaction, Trip } from '../../../types/data';
import { parseDisplayDate } from '../../../utils/displayDate';

export type WalletCollectionTotals = {
  callOutstanding: number;
  fleetOwes: number;
  cashReturned: number;
};

export type WalletPeriodPrefill = {
  start: Date;
  end: Date;
  amount: number;
};

export type PaymentGroup = {
  key: string;
  label: string;
  total: number;
  writeOffTotal: number;
  payoutTotal: number;
  rows: FinancialTransaction[];
};

export type DriverCashWalletTabProps = {
  financialDateRange?: DateRange;
  periodFrom?: Date;
  periodTo?: Date;
  onPeriodSelect?: (period: PeriodWeekOption) => void;
  walletCollectionTotals: WalletCollectionTotals;
  pendingClearance: number;
  walletView: 'ledger' | 'settlements';
  setWalletView: (v: 'ledger' | 'settlements') => void;
  allTrips: Trip[];
  transactions: FinancialTransaction[];
  csvMetrics?: DriverMetrics[];
  walletCashWeeks: any[];
  callOutstandingByMonday: Record<string, any>;
  canEditTransactions: boolean;
  onLogPayment?: (start: Date, end: Date, amount: number) => void;
  onWriteOff?: (start: Date, end: Date, maxAmount: number) => void;
  onPayDriver?: (start: Date, end: Date, maxAmount: number) => void;
  onDeleteWriteOff?: (txId: string) => void;
  paymentsLogTab: 'cash' | 'bank';
  setPaymentsLogTab: (t: 'cash' | 'bank') => void;
  cashReceivedTransactions: FinancialTransaction[];
  bankTransferTransactions: FinancialTransaction[];
  activePaymentTransactions: FinancialTransaction[];
  groupedPaymentTransactions: PaymentGroup[];
  expandedPaymentGroups: Set<string>;
  togglePaymentGroup: (key: string) => void;
  openWalletPeriodPrefill: WalletPeriodPrefill | null;
  openFleetOwesPrefill: WalletPeriodPrefill | null;
  onOpenLogPayment: (opts: {
    initialWorkPeriodStart?: string;
    initialWorkPeriodEnd?: string;
    initialAmount?: number;
  }) => void;
  onOpenPayout: (opts: { workPeriodStart: string; workPeriodEnd: string; maxAmount: number }) => void;
  onVerifyTransaction: (id: string) => void;
  onEditTransaction: (tx: FinancialTransaction) => void;
  onDeleteTransaction: (id: string) => void;
};

export function DriverCashWalletTab({
  financialDateRange: _financialDateRange,
  periodFrom,
  periodTo,
  onPeriodSelect,
  walletCollectionTotals,
  pendingClearance,
  walletView,
  setWalletView,
  allTrips,
  transactions,
  csvMetrics,
  walletCashWeeks,
  callOutstandingByMonday,
  canEditTransactions,
  onLogPayment,
  onWriteOff,
  onPayDriver,
  onDeleteWriteOff,
  paymentsLogTab,
  setPaymentsLogTab,
  cashReceivedTransactions,
  bankTransferTransactions,
  activePaymentTransactions,
  groupedPaymentTransactions,
  expandedPaymentGroups,
  togglePaymentGroup,
  openWalletPeriodPrefill,
  openFleetOwesPrefill,
  onOpenLogPayment,
  onOpenPayout,
  onVerifyTransaction,
  onEditTransaction,
  onDeleteTransaction,
}: DriverCashWalletTabProps) {
  // Show the newest weeks first and add older ones on request, so the list never scrolls inside its own box (Stitch).
  const phone = usePhoneFrame() !== null;
  const [shownWeeks, setShownWeeks] = React.useState(PAYMENT_WEEKS_STEP);
  React.useEffect(() => setShownWeeks(PAYMENT_WEEKS_STEP), [paymentsLogTab]);
  const visiblePaymentGroups = groupedPaymentTransactions.slice(0, shownWeeks);
  const hiddenWeeks = groupedPaymentTransactions.length - visiblePaymentGroups.length;
  void periodFrom;
  void periodTo;
  void onPeriodSelect;
  const openLogCash = () =>
    onOpenLogPayment({
      initialWorkPeriodStart: openWalletPeriodPrefill?.start.toISOString(),
      initialWorkPeriodEnd: openWalletPeriodPrefill?.end.toISOString(),
      initialAmount: openWalletPeriodPrefill?.amount ?? walletCollectionTotals.callOutstanding,
    });
  const openPayDriver = () => {
    if (!openFleetOwesPrefill) return;
    onOpenPayout({
      workPeriodStart: format(openFleetOwesPrefill.start, 'yyyy-MM-dd'),
      workPeriodEnd: format(openFleetOwesPrefill.end, 'yyyy-MM-dd'),
      maxAmount: openFleetOwesPrefill.amount,
    });
  };
  const driverOwes = walletCollectionTotals.callOutstanding;
  const fleetOwes = walletCollectionTotals.fleetOwes;

  if (phone) {
    const views = (
      <PhoneFixed order={5} className="rfd rfd-skin">
        <Seg
          ariaLabel="Show"
          wide
          solid
          value={walletView}
          onChange={setWalletView}
          options={[
            { value: 'settlements', label: 'Settlements' },
            { value: 'ledger', label: 'Payments log' },
          ]}
        />
      </PhoneFixed>
    );
    const buttons = canEditTransactions ? (
      <PhoneFooter>
        <div className="flex gap-3">
          {fleetOwes >= 0.005 ? (
            <button type="button" className={`${btn.secondary} flex-1`} onClick={openPayDriver}>Pay driver</button>
          ) : null}
          <button type="button" className={`${btn.primary} flex-1`} onClick={openLogCash}>
            <Plus className="h-4 w-4" aria-hidden />
            Log cash
          </button>
        </div>
      </PhoneFooter>
    ) : null;
    if (walletView === 'settlements') {
      return (
        <div className="space-y-3">
          {views}
          <PhoneStats
            label="Cash wallet"
            items={[
              { label: 'Driver owes', value: formatJMD(driverOwes, 2), tone: driverOwes > 0.005 ? 'bad' : 'good' },
              { label: 'Fleet owes', value: formatJMD(fleetOwes, 2), tone: fleetOwes > 0.005 ? 'brand' : undefined },
              { label: 'Cash returned', value: formatJMD(walletCollectionTotals.cashReturned, 2) },
              { label: 'Awaiting bank clear', value: formatJMD(pendingClearance, 2) },
            ]}
          />
          <PhoneHelp>
            <p>Driver owes and Fleet owes cover the open weeks, after cash still held, fuel and tolls. Cash returned is cash we have checked. Awaiting bank clear is bank and mobile transfers we haven&apos;t checked yet.</p>
          </PhoneHelp>
          <WeeklySettlementView
            trips={allTrips}
            transactions={transactions}
            csvMetrics={csvMetrics || []}
            cashWeeks={walletCashWeeks}
            callOutstandingByMonday={callOutstandingByMonday}
            onLogPayment={onLogPayment}
            onWriteOff={onWriteOff}
            onPayDriver={onPayDriver}
            onDeleteWriteOff={onDeleteWriteOff}
          />
          {buttons}
        </div>
      );
    }
    const bank = paymentsLogTab === 'bank';
    return (
      <div className="space-y-3">
        {views}
        <PhoneFilters title="Filters" active={bank} onClear={() => setPaymentsLogTab('cash')}>
          <div className="rfd rfd-skin">
            <p className="mb-2 text-[14px] font-semibold text-[#0b1026]">Payment type</p>
            <Seg
              wide
              ariaLabel="Payment type"
              value={paymentsLogTab}
              onChange={setPaymentsLogTab}
              options={[
                { value: 'cash', label: `Cash returned (${cashReceivedTransactions.length})` },
                { value: 'bank', label: `Bank transfers (${bankTransferTransactions.length})` },
              ]}
            />
          </div>
        </PhoneFilters>
        <p className="px-1 text-[14px] font-medium text-[#475569]">
          {bank ? 'Bank, mobile and cheque transfers' : 'Cash, write-offs and payouts'} · {activePaymentTransactions.length}
        </p>
        {groupedPaymentTransactions.length === 0 ? (
          <div className="rff-card">
            <StateBox kind="empty" text={bank ? 'No bank, mobile money, or check transfers recorded.' : 'No cash payments or write-offs recorded.'} />
          </div>
        ) : (
          <ul className="m-0 list-none space-y-2.5 p-0" aria-label="Payments log">
            {visiblePaymentGroups.map((group) => (
              <React.Fragment key={group.key}>
                <li className="flex items-baseline justify-between gap-3 px-1 pt-2 text-[14px] text-[#475569]">
                  <span className="font-semibold text-[#0b1026]">{group.label}</span>
                  <span className="text-right tabular-nums">
                    {formatJMD(group.total, 2)} {bank ? 'received' : 'returned'}
                    {group.writeOffTotal > 0.005 ? ` · −${formatJMD(group.writeOffTotal, 2)} written off` : ''}
                    {group.payoutTotal > 0.005 ? ` · −${formatJMD(group.payoutTotal, 2)} paid` : ''}
                  </span>
                </li>
                {group.rows.map((tx) => (
                  <PaymentRow key={tx.id} tx={tx} canEdit={canEditTransactions} onVerify={onVerifyTransaction} onEdit={onEditTransaction} onDelete={onDeleteTransaction} />
                ))}
              </React.Fragment>
            ))}
          </ul>
        )}
        {hiddenWeeks > 0 ? (
          <button type="button" className={`${btn.secondary} w-full`} onClick={() => setShownWeeks((n) => n + PAYMENT_WEEKS_STEP)}>
            Show older weeks ({hiddenWeeks} more)
          </button>
        ) : null}
        {buttons}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* The settlement week picker lives in the driver page toolbar. */}
      <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
        <WalletTile
          label="Driver owes"
          icon={<ArrowDown className="h-4 w-4" />}
          tone={driverOwes > 0.005 ? 'bad' : 'good'}
          value={formatJMD(driverOwes, 2)}
          sentence="Cash still held on the open weeks."
        />
        <WalletTile
          label="Fleet owes"
          icon={<ArrowUp className="h-4 w-4" />}
          tone={fleetOwes > 0.005 ? 'info' : 'neutral'}
          value={formatJMD(fleetOwes, 2)}
          sentence="Money to pay the driver for the open weeks."
        />
        <WalletTile
          label="Cash returned"
          icon={<Banknote className="h-4 w-4" />}
          tone="neutral"
          value={formatJMD(walletCollectionTotals.cashReturned, 2)}
          sentence="Cash the driver has handed in and we have checked."
        />
        <WalletTile
          label="Awaiting bank clear"
          icon={<Hourglass className="h-4 w-4" />}
          tone="neutral"
          value={formatJMD(pendingClearance, 2)}
          sentence="Bank and mobile transfers we haven't checked yet."
        />
      </div>

      <div className="space-y-3">
        <h3 className="rfd-h3">Cash records</h3>
        <Seg
          ariaLabel="Show"
          wide
          solid
          value={walletView}
          onChange={setWalletView}
          options={[
            { value: 'settlements', label: 'Settlements' },
            { value: 'ledger', label: 'Payments log' },
          ]}
        />
      </div>

      {walletView === 'settlements' ? (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_300px] xl:items-start">
          {/* Stitch: side rail on desktop; on tablet and phone the two cards sit under the weeks. */}
          <div className="order-1">
            <WeeklySettlementView
              trips={allTrips}
              transactions={transactions}
              csvMetrics={csvMetrics || []}
              cashWeeks={walletCashWeeks}
              callOutstandingByMonday={callOutstandingByMonday}
              onLogPayment={onLogPayment}
              onWriteOff={onWriteOff}
              onPayDriver={onPayDriver}
              onDeleteWriteOff={onDeleteWriteOff}
            />
          </div>
          {/* Side cards: the two open-week actions (Stitch). */}
          <aside className="order-2 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-1" aria-label="Open weeks">
            <section className="rff-card space-y-4 !p-6" aria-labelledby="rff-collect">
              <h4 id="rff-collect" className="rfd-h3">Collect cash</h4>
              <div className={cn('rounded-2xl p-4', driverOwes > 0.005 ? 'bg-rose-50 dark:bg-rose-500/10' : 'bg-[var(--rfd-panel)]')}>
                <p className="text-[13px] text-[var(--rfd-body)]">Cash still held on open weeks</p>
                <p className={cn('rff-stat-value mt-1 !text-[22px]', driverOwes > 0.005 ? 'rff-bad' : 'rff-good')}>
                  {formatJMD(driverOwes, 2)}
                </p>
              </div>
              {canEditTransactions ? (
                <button type="button" className="rfd-btn rfd-btn-secondary w-full" onClick={openLogCash}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Log cash
                </button>
              ) : null}
            </section>
            <section className="rff-card space-y-4 !p-6" aria-labelledby="rff-paydriver">
              <h4 id="rff-paydriver" className="rfd-h3">Pay driver</h4>
              <div className="rounded-2xl bg-[var(--rfd-panel)] p-4">
                <p className="text-[13px] text-[var(--rfd-body)]">Fleet owes on open weeks</p>
                <p className={cn('rff-stat-value mt-1 !text-[22px]', fleetOwes > 0.005 && 'rff-info')}>
                  {formatJMD(fleetOwes, 2)}
                </p>
                <p className="mt-1 text-[13px] text-[var(--rfd-muted)]">After cash still held, fuel and tolls.</p>
              </div>
              {canEditTransactions ? (
                <button
                  type="button"
                  className="rfd-btn rfd-btn-secondary w-full"
                  disabled={fleetOwes < 0.005}
                  onClick={openPayDriver}
                >
                  Pay driver
                </button>
              ) : null}
              <p className="text-[13px] text-[var(--rfd-muted)]">
                {fleetOwes < 0.005
                  ? driverOwes > 0.005
                    ? 'Nothing to pay: the driver still holds cash for these weeks.'
                    : 'Nothing to pay on open weeks.'
                  : 'Each week card pays one week at a time.'}
              </p>
            </section>
          </aside>
        </div>
      ) : (
        <section className="rff-card space-y-5" aria-labelledby="rff-paylog">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h3 id="rff-paylog" className="rfd-h2">Payments log</h3>
              <p className="mt-1 text-[15px] text-[var(--rfd-body)]">
                {paymentsLogTab === 'cash'
                  ? 'Cash the driver handed in, write-offs, and money we paid out — by settlement week.'
                  : 'Bank, mobile money and cheque transfers, including ones not checked yet.'}
              </p>
            </div>
            {canEditTransactions ? (
              <button type="button" className="rfd-btn rfd-btn-primary w-full sm:w-auto" onClick={openLogCash}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Log cash
              </button>
            ) : null}
          </div>

          <div className="rff-underline" role="group" aria-label="Payment type">
            <button
              type="button"
              data-on={paymentsLogTab === 'cash' ? 'true' : undefined}
              aria-pressed={paymentsLogTab === 'cash'}
              onClick={() => setPaymentsLogTab('cash')}
            >
              Cash returned ({cashReceivedTransactions.length})
            </button>
            <button
              type="button"
              data-on={paymentsLogTab === 'bank' ? 'true' : undefined}
              aria-pressed={paymentsLogTab === 'bank'}
              onClick={() => setPaymentsLogTab('bank')}
            >
              Bank transfers ({bankTransferTransactions.length})
            </button>
          </div>

          <p className="rff-sub">
            {paymentsLogTab === 'cash'
              ? `${activePaymentTransactions.length} cash or write-off entr${activePaymentTransactions.length !== 1 ? 'ies' : 'y'} on record`
              : `${activePaymentTransactions.length} bank, mobile or cheque entr${activePaymentTransactions.length !== 1 ? 'ies' : 'y'} on record`}
            {transactions.length > 0 ? ` · ${transactions.length.toLocaleString()} money entries this period` : ''}
          </p>

          <div className="md:overflow-x-auto md:rounded-2xl md:border md:border-[var(--rfd-line)]">
            <div className="md:min-w-[860px]">
              <div className={cn(LOG_GRID, 'hidden md:grid bg-[var(--rfd-panel)] px-5 py-3.5 text-[13px] font-semibold text-[var(--rfd-muted)] border-b border-[var(--rfd-line)]')}>
                <span>Date</span>
                <span>Settlement week</span>
                <span>Description</span>
                <span>Method</span>
                <span>Status</span>
                <span className="text-right">Amount</span>
                <span />
              </div>
              {groupedPaymentTransactions.length > 0 ? (
                <ContentVisibilityList
                  items={visiblePaymentGroups}
                  getKey={(g) => g.key}
                  maxHeightPx={560}
                  estimateRowPx={64}
                  renderRow={(group) => {
                    const expanded = expandedPaymentGroups.has(group.key);
                    return (
                      <div className="md:border-b md:border-[var(--rfd-line-soft)] md:last:border-0">
                        <button
                          type="button"
                          aria-expanded={expanded}
                          className="flex min-h-12 w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-xl px-1 py-2 text-left text-[14px] font-semibold text-[var(--rfd-ink)] hover:bg-[var(--rfd-hover)] md:rounded-none md:bg-[var(--rfd-panel)] md:px-5"
                          onClick={() => togglePaymentGroup(group.key)}
                        >
                          {expanded ? (
                            <ChevronDown className="h-4 w-4 text-[var(--rfd-muted)]" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="h-4 w-4 text-[var(--rfd-muted)]" aria-hidden="true" />
                          )}
                          <span>{group.label}</span>
                          <span className="font-normal text-[var(--rfd-body)]">
                            · {group.rows.length} entr{group.rows.length !== 1 ? 'ies' : 'y'}
                          </span>
                          {/* Phone: money on its own line under the week; tablet and up: one line. */}
                          <span className="flex basis-full flex-wrap items-baseline gap-x-2 pl-6 md:basis-auto md:pl-0">
                            <span className="rfd-num"><span className="hidden md:inline">· </span>{formatJMD(group.total, 2)}</span>
                            <span className="font-normal text-[var(--rfd-muted)]">
                              {paymentsLogTab === 'bank' ? 'bank received' : 'cash returned'}
                              {group.writeOffTotal > 0.005 ? ` · write-offs −${formatJMD(group.writeOffTotal, 2)}` : ''}
                              {group.payoutTotal > 0.005 ? ` · paid −${formatJMD(group.payoutTotal, 2)}` : ''}
                            </span>
                          </span>
                        </button>
                        {expanded && (
                          <div className="space-y-3 pb-3 md:space-y-0 md:pb-0">
                            {group.rows.map((tx) => (
                              <PaymentRow
                                key={tx.id}
                                tx={tx}
                                canEdit={canEditTransactions}
                                onVerify={onVerifyTransaction}
                                onEdit={onEditTransaction}
                                onDelete={onDeleteTransaction}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  }}
                />
              ) : null}
              {hiddenWeeks > 0 ? (
                <button
                  type="button"
                  className="rfd-btn rfd-btn-secondary mt-4 w-full"
                  onClick={() => setShownWeeks((n) => n + PAYMENT_WEEKS_STEP)}
                >
                  Show older weeks ({hiddenWeeks} more)
                </button>
              ) : null}
              {groupedPaymentTransactions.length > 0 ? null : (
                <StateBox
                  kind="empty"
                  text={
                    paymentsLogTab === 'bank'
                      ? 'No bank, mobile money, or check transfers recorded.'
                      : 'No cash payments or write-offs recorded.'
                  }
                />
              )}
            </div>
          </div>

          <p className="rff-sub">
            {paymentsLogTab === 'cash'
              ? 'Only cash, write-offs and payouts appear here. Bank money is on the Bank transfers tab.'
              : 'Only bank, mobile money and cheque transfers appear here. Cash is on the Cash returned tab.'}
          </p>
        </section>
      )}
    </div>
  );
}

const LOG_GRID = 'grid-cols-[120px_150px_minmax(0,1fr)_130px_120px_130px_88px] gap-x-3 items-center';

function txStatusChip(status: string | undefined) {
  const s = String(status || '');
  if (s === 'Completed' || s === 'Verified') return <span className="rfd-chip rfd-chip-dot rfd-chip-good">Checked</span>;
  if (s === 'Pending') return <span className="rfd-chip rfd-chip-dot rfd-chip-info">Pending</span>;
  if (s === 'Failed') return <span className="rfd-chip rfd-chip-dot rfd-chip-bad">Failed</span>;
  return <span className="rfd-chip rfd-chip-neutral">{s || '—'}</span>;
}

/** One payment: a table row on desktop/tablet, a card on phone. */
function PaymentRow({
  tx,
  canEdit,
  onVerify,
  onEdit,
  onDelete,
}: {
  tx: FinancialTransaction;
  canEdit: boolean;
  onVerify: (id: string) => void;
  onEdit: (tx: FinancialTransaction) => void;
  onDelete: (id: string) => void;
}) {
  const phone = usePhoneFrame() !== null;
  const isWriteOff = isCashWriteOffTransaction(tx);
  const isPayout = isDriverPayoutTransaction(tx);
  const pending = String(tx.status || '').toLowerCase() === 'pending';
  const d = parseDisplayDate(tx.date);
  const dateLabel = d ? format(d, 'MMM d, yyyy') : '-';
  const s = tx.metadata?.workPeriodStart;
  const e = tx.metadata?.workPeriodEnd;
  const untagged = !s;
  const weekLabel = (() => {
    if (!s) return null;
    const sd = parseDisplayDate(String(s).split('T')[0]);
    const ed = e ? parseDisplayDate(String(e).split('T')[0]) : null;
    if (!sd) return '—';
    return ed ? `${format(sd, 'MMM d')} – ${format(ed, 'MMM d')}` : format(sd, 'MMM d, yyyy');
  })();
  const weekCell = untagged ? (
    isWriteOff || isPayout ? (
      <span className="rfd-chip rfd-chip-neutral">Untagged</span>
    ) : (
      <button
        type="button"
        className="rfd-chip rfd-chip-warn min-h-8 hover:underline"
        onClick={() => onEdit(tx)}
        title="Choose a settlement week so this counts as cash returned"
      >
        Untagged — choose week
      </button>
    )
  ) : (
    <span className={pending ? 'text-[var(--rfd-primary)]' : undefined}>
      {weekLabel}
      {pending ? ' · Not checked' : ''}
    </span>
  );
  const method = isWriteOff ? 'Company loss' : tx.paymentMethod || 'Cash';
  const MethodIcon = isWriteOff
    ? null
    : tx.paymentMethod === 'Bank Transfer'
      ? Landmark
      : tx.paymentMethod === 'Mobile Money'
        ? Wallet
        : tx.paymentMethod === 'Check'
          ? FileText
          : DollarSign;
  const amount = (
    <span className={cn('rfd-num whitespace-nowrap font-bold', isWriteOff ? 'rff-bad' : isPayout ? 'text-[var(--rfd-ink)]' : 'text-[var(--rfd-ink)]')}>
      {isWriteOff || isPayout ? '−' : '+'}
      {formatJMD(Math.abs(Number(tx.amount) || 0), 2)}
    </span>
  );
  const kindChip = isWriteOff ? (
    <span className="rfd-chip rfd-chip-bad">Write-off</span>
  ) : isPayout ? (
    <span className="rfd-chip rfd-chip-good">Driver payout</span>
  ) : null;
  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="rfd-icon-btn" aria-label="Open menu">
          <MoreVertical className="h-4 w-4" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="rfd">
        {canEdit && !isWriteOff && !isPayout && (
          <>
            <DropdownMenuItem onClick={() => onEdit(tx)}>
              <Pencil className="mr-2 h-4 w-4" />
              Edit
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        {canEdit && (
          <DropdownMenuItem onClick={() => onDelete(tx.id)} className="text-red-600 focus:text-red-600">
            <Trash2 className="mr-2 h-4 w-4" />
            {isWriteOff ? 'Undo write-off' : isPayout ? 'Undo payout' : 'Delete'}
          </DropdownMenuItem>
        )}
        {!canEdit && <DropdownMenuItem disabled>No changes allowed</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const verifyBtn =
    !isWriteOff && tx.status === 'Pending' ? (
      <button
        type="button"
        className="rfd-icon-btn text-[var(--rfd-primary)]"
        onClick={() => onVerify(tx.id)}
        title="Verify Transaction"
        aria-label="Verify this payment"
      >
        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
      </button>
    ) : null;

  if (phone) {
    const unverified = !isWriteOff && tx.status === 'Pending';
    const needsWeek = untagged && !isWriteOff && !isPayout;
    return (
      <PhoneSheetRow
        title={tx.description || (isWriteOff ? 'Write-off' : isPayout ? 'Driver payout' : 'Payment')}
        sub={[dateLabel, method].join(' · ')}
        value={amount}
        chip={needsWeek ? <span className="rfd-chip rfd-chip-warn">Choose week</span> : kindChip ?? txStatusChip(tx.status)}
        sheetTitle={isWriteOff ? 'Write-off' : isPayout ? 'Driver payout' : 'Payment'}
      >
        {(close) => (
          <>
            <PhoneFacts
              items={[
                { label: 'Amount', value: amount, strong: true },
                { label: 'Date', value: dateLabel },
                { label: 'Settlement week', value: weekLabel || 'None' },
                { label: 'Method', value: method },
                { label: 'Status', value: txStatusChip(tx.status) },
                tx.referenceNumber && { label: 'Reference', value: tx.referenceNumber },
              ]}
            />
            {tx.description ? <p className="mt-2 text-[14px] leading-5 text-[#475569]">{tx.description}</p> : null}
            {unverified || canEdit ? (
              <div className="mt-5 flex flex-col gap-3">
                {unverified ? (
                  <button type="button" className={btn.primary} onClick={() => { close(); onVerify(tx.id); }}>
                    <CheckCircle2 className="h-4 w-4" aria-hidden />
                    Verify this payment
                  </button>
                ) : null}
                {canEdit && !isWriteOff && !isPayout ? (
                  <button type="button" className={btn.secondary} onClick={() => { close(); onEdit(tx); }}>
                    {needsWeek ? <CalendarDays className="h-4 w-4" aria-hidden /> : <Pencil className="h-4 w-4" aria-hidden />}
                    {needsWeek ? 'Choose settlement week' : 'Edit'}
                  </button>
                ) : null}
                {canEdit ? (
                  <button type="button" className={btn.danger} onClick={() => { close(); onDelete(tx.id); }}>
                    <Trash2 className="h-4 w-4" aria-hidden />
                    {isWriteOff ? 'Undo write-off' : isPayout ? 'Undo payout' : 'Delete'}
                  </button>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </PhoneSheetRow>
    );
  }

  return (
    <>
      {/* Desktop / tablet row */}
      <div className={cn(LOG_GRID, 'hidden md:grid border-t border-[var(--rfd-line-soft)] px-5 py-3 text-[14px] text-[var(--rfd-ink)]')}>
        <span className="tabular-nums">{dateLabel}</span>
        <span className="text-[var(--rfd-body)]">{weekCell}</span>
        <div className="flex min-w-0 flex-col gap-1 pr-2">
          <span className="truncate font-medium" title={tx.description || undefined}>{tx.description || '—'}</span>
          {kindChip && <span>{kindChip}</span>}
          {tx.referenceNumber && <span className="text-[12px] text-[var(--rfd-muted)]">Ref: {tx.referenceNumber}</span>}
        </div>
        <span className="inline-flex items-center gap-1.5 text-[var(--rfd-body)]">
          {MethodIcon ? <MethodIcon className="h-3.5 w-3.5" aria-hidden="true" /> : null}
          {method}
        </span>
        <span>{txStatusChip(tx.status)}</span>
        <span className="text-right">{amount}</span>
        <span className="flex items-center justify-end gap-0.5">
          {verifyBtn}
          {menu}
        </span>
      </div>

    </>
  );
}

function WalletTile({
  label,
  icon,
  tone,
  value,
  sentence,
}: {
  label: string;
  icon: React.ReactNode;
  tone: 'good' | 'bad' | 'info' | 'neutral';
  value: string;
  sentence: string;
}) {
  const ink = tone === 'bad' ? 'rff-bad' : tone === 'good' ? 'rff-good' : tone === 'info' ? 'rff-info' : '';
  const wash =
    tone === 'bad'
      ? 'bg-rose-100 text-rose-600'
      : tone === 'good'
        ? 'bg-emerald-100 text-emerald-600'
        : tone === 'info'
          ? 'bg-indigo-100 text-indigo-600'
          : 'bg-[var(--rfd-panel)] text-[var(--rfd-body)]';
  return (
    <section className="rff-card flex flex-col !p-4 md:!p-6" aria-label={label}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] font-medium text-[var(--rfd-body)] md:text-[15px]">{label}</p>
        <span className={cn('hidden h-10 w-10 shrink-0 items-center justify-center rounded-full sm:flex', wash)} aria-hidden="true">
          {icon}
        </span>
      </div>
      <p className={cn('rff-stat-value mt-2 !text-[18px] md:mt-3 md:!text-[26px]', ink)}>{value}</p>
      <p className="mt-1 hidden text-[13px] text-[var(--rfd-muted)] md:block">{sentence}</p>
    </section>
  );
}
