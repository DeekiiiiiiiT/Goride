/**
 * Cash detail overlay — plain add/subtract from passenger cash → cash still owed.
 * Look: Stitch cash_detail_sheet (web: side panel from the right; phone: bottom sheet).
 */
import React, { useMemo } from 'react';
import { format } from 'date-fns';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '../ui/sheet';
import { Trash2, X } from 'lucide-react';
import type { CashWeekData } from '../../utils/cashSettlementCalc';
import type { FinancialTransaction } from '../../types/data';
import { formatJMD } from '../../utils/formatJMD';
import {
  cashPaymentWeekKey,
  isCashReturnedForWeek,
  isCashWriteOffForWeek,
  isDriverCashPaymentTransaction,
  isSettlementPaidForWeek,
  isPendingDriverPayoutForWeek,
} from '../../utils/driverCashPayment';
import type { WalletCallOutstanding } from '../../utils/walletCallOutstanding';
import { cn } from '../ui/utils';
import { parseDisplayDate } from '../../utils/displayDate';
import { useIsMobile } from '../ui/use-mobile';

interface CashWalletWeekDetailProps {
  week: CashWeekData | null;
  transactions: FinancialTransaction[];
  callOutstanding?: WalletCallOutstanding;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onWriteOff?: (periodStart: Date, periodEnd: Date, maxAmount: number) => void;
  onPayDriver?: (periodStart: Date, periodEnd: Date, maxAmount: number) => void;
  onDeleteWriteOff?: (txId: string) => void;
  onDeletePayout?: (txId: string) => void;
  /** Optional: opens Log cash for this week (Stitch header button on "Cash returned"). */
  onLogCash?: (periodStart: Date, periodEnd: Date) => void;
}

const fmt = (n: number) => formatJMD(Math.abs(n), 2);

/** One line of the week's sum: label + quiet explanation on the left, signed amount on the right. */
function Row({
  label,
  hint,
  amount,
  sign,
  bold,
  tone,
}: {
  label: string;
  hint?: string;
  amount: number;
  sign?: 'plus' | 'minus' | 'none';
  bold?: boolean;
  tone?: 'muted' | 'owed' | 'credit' | 'total' | 'loss';
}) {
  const prefix = sign === 'minus' ? '−' : sign === 'plus' ? '+' : '';
  return (
    <div className="flex items-start justify-between gap-4 border-b border-[color:var(--rfd-line)] py-3 last:border-b-0">
      <div className="min-w-0">
        <p className={cn('text-[15px]', bold ? 'font-bold text-[color:var(--rfd-ink)]' : 'text-[color:var(--rfd-ink)]')}>
          {label}
        </p>
        {hint ? <p className="mt-0.5 text-[13px] text-[color:var(--rfd-body)]">{hint}</p> : null}
      </div>
      <span
        className={cn(
          'rfd-num shrink-0 text-[15px] tabular-nums',
          bold ? 'font-bold text-[color:var(--rfd-ink)]' : 'font-medium',
          tone === 'owed' && 'font-bold text-rose-700 dark:text-rose-300',
          tone === 'loss' && 'text-rose-700 dark:text-rose-300',
          (tone === 'credit' || tone === 'muted') && 'text-[color:var(--rfd-body)]',
          tone === 'total' && 'text-[color:var(--rfd-ink)]',
          !tone && 'text-[color:var(--rfd-ink)]',
        )}
      >
        {prefix && amount > 0.0005 ? prefix : ''}
        {fmt(amount)}
      </span>
    </div>
  );
}

/** One logged entry (cash returned / write-off / payout). */
function EntryRow({
  title,
  meta,
  amount,
  sign,
  undoLabel,
  onUndo,
}: {
  title: string;
  meta: string;
  amount: number;
  sign: '+' | '−';
  undoLabel?: string;
  onUndo?: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-[color:var(--rfd-line)] py-3 last:border-b-0">
      <p className="min-w-0 text-[15px] text-[color:var(--rfd-ink)]">
        {title} <span className="text-[13px] text-[color:var(--rfd-body)]">· {meta}</span>
      </p>
      <div className="flex shrink-0 items-center gap-1">
        <span className="rfd-num text-[15px] font-semibold text-[color:var(--rfd-ink)]">
          {sign}
          {fmt(amount)}
        </span>
        {onUndo ? (
          <button
            type="button"
            aria-label={undoLabel}
            title={undoLabel}
            onClick={onUndo}
            className="rfd-icon-btn !h-11 !w-11 text-rose-600 hover:!bg-rose-50 hover:!text-rose-700 dark:hover:!bg-rose-500/10"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

function SectionHead({ title, action }: { title: string; action?: React.ReactNode }) {
  return (
    <div className="mb-1 flex min-h-11 items-center justify-between gap-3">
      <h3 className="font-[family-name:var(--rfd-heading)] text-base font-semibold text-[color:var(--rfd-ink)]">{title}</h3>
      {action}
    </div>
  );
}

const dateText = (raw: unknown) => {
  const d = parseDisplayDate(raw as string);
  return d && !Number.isNaN(d.getTime()) ? format(d, 'MMM d, yyyy') : '—';
};

export function CashWalletWeekDetail({
  week,
  transactions,
  callOutstanding,
  open,
  onOpenChange,
  onWriteOff,
  onPayDriver,
  onDeleteWriteOff,
  onDeletePayout,
  onLogCash,
}: CashWalletWeekDetailProps) {
  const isMobile = useIsMobile();
  // FinancialTransaction.metadata is a wider shape than CashPaymentLike — cast at the boundary.
  const asCash = (t: FinancialTransaction) => t as Parameters<typeof isCashReturnedForWeek>[0];

  const payments = useMemo(() => {
    if (!week) return [];
    const monday = format(week.start, 'yyyy-MM-dd');
    return (transactions || [])
      .filter((t) => isCashReturnedForWeek(asCash(t), monday))
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  }, [week, transactions]);

  const writeOffs = useMemo(() => {
    if (!week) return [];
    const monday = format(week.start, 'yyyy-MM-dd');
    return (transactions || [])
      .filter((t) => isCashWriteOffForWeek(asCash(t), monday))
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  }, [week, transactions]);

  const payouts = useMemo(() => {
    if (!week) return [];
    const monday = format(week.start, 'yyyy-MM-dd');
    return (transactions || [])
      .filter(
        (t) =>
          isSettlementPaidForWeek(asCash(t), monday) || isPendingDriverPayoutForWeek(asCash(t), monday),
      )
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  }, [week, transactions]);

  const pendingTagged = useMemo(() => {
    if (!week) return [];
    const monday = format(week.start, 'yyyy-MM-dd');
    return (transactions || []).filter((t) => {
      if (!isDriverCashPaymentTransaction(asCash(t))) return false;
      if (cashPaymentWeekKey(asCash(t)) !== monday) return false;
      const st = String(t.status || '').toLowerCase();
      return st === 'pending';
    });
  }, [week, transactions]);

  if (!week) return null;

  const periodLabel = `${format(week.start, 'MMM d')} – ${format(week.end, 'MMM d, yyyy')}`;
  const br = week.breakdown;
  const b = callOutstanding?.breakdown;
  const isSettled = callOutstanding?.callDirection === 'settled';
  const fleetOwes = callOutstanding?.callDirection === 'fleet_owes';
  const cashOwed =
    callOutstanding &&
    callOutstanding.callDirection !== 'fleet_owes' &&
    callOutstanding.callDirection !== 'settled'
      ? callOutstanding.callAmount
      : 0;

  const chip = !callOutstanding
    ? null
    : isSettled
      ? { label: 'Settled', tone: 'good' }
      : fleetOwes
        ? { label: 'Fleet owes', tone: 'info' }
        : callOutstanding.callDirection === 'driver_owes'
          ? { label: 'Driver owes', tone: 'bad' }
          : { label: 'Cash with driver', tone: 'warn' };

  // Hero: the cash the driver still has (Stitch). Without the full sum, fall back to who owes whom.
  const heroLabel = b ? 'Cash still held' : fleetOwes ? 'Fleet owes' : isSettled ? 'Settled' : 'Cash still owed';
  const heroAmount = b ? b.stillHeld : isSettled ? 0 : callOutstanding?.callAmount ?? 0;

  const whoOwesAmount = isSettled ? 0 : fleetOwes ? callOutstanding!.callAmount : cashOwed;
  const whoOwesLine = isSettled
    ? 'Nothing left to collect or pay for this week'
    : fleetOwes
      ? 'Fleet pays the driver'
      : 'Driver pays the fleet';

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={isMobile ? 'bottom' : 'right'}
        hideCloseButton
        className={cn(
          'rfd rfd-dialog !gap-0 !p-0 flex flex-col border-[color:var(--rfd-line)] bg-[color:var(--rfd-card)]',
          isMobile ? 'max-h-[92dvh] rounded-t-[24px]' : 'w-full rounded-l-[24px] sm:!max-w-[480px]',
        )}
      >
        {isMobile ? <div className="mx-auto mt-3 h-1.5 w-12 shrink-0 rounded-full bg-[color:var(--rfd-border)]" aria-hidden /> : null}
        <SheetHeader className="flex-row items-start justify-between gap-3 border-b border-[color:var(--rfd-line)] !px-6 !py-5 text-left">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <SheetTitle className="!text-[24px] !font-bold tracking-tight">Cash detail</SheetTitle>
              {chip ? <span className={`rfd-chip rfd-chip-dot rfd-chip-${chip.tone}`}>{chip.label}</span> : null}
            </div>
            <SheetDescription className="mt-1 !text-[15px]">{periodLabel}</SheetDescription>
          </div>
          <SheetClose className="rfd-icon-btn shrink-0" aria-label="Close">
            <X className="h-5 w-5" />
          </SheetClose>
        </SheetHeader>

        <div className="min-h-0 flex-1 space-y-7 overflow-y-auto px-6 py-6">
          {callOutstanding ? (
            <div className="rounded-2xl border border-[color:var(--rfd-line)] bg-[color:var(--rfd-panel)] px-5 py-4">
              <p className="text-sm font-semibold text-[color:var(--rfd-body)]">{heroLabel}</p>
              <p className="rfd-big mt-1 !text-[28px] !leading-9">{fmt(heroAmount)}</p>
              <p className="mt-1 text-sm text-[color:var(--rfd-body)]">
                {b
                  ? 'Cash from trips, minus what came back, minus fuel and tolls.'
                  : 'The lines below show how this is worked out.'}
              </p>
            </div>
          ) : null}

          {b && (
            <section>
              <SectionHead title={isSettled ? 'How this week reconciled' : 'How this week adds up'} />
              <Row
                label="Cash from trips"
                hint={
                  br && (br.uberCash > 0.005 || br.nonUberTripCash > 0.005)
                    ? [
                        br.uberCash > 0.005 ? `Uber ${fmt(br.uberCash)}` : null,
                        br.nonUberTripCash > 0.005 ? `InDrive/Roam ${fmt(br.nonUberTripCash)}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : 'what passengers paid in cash'
                }
                amount={b.passengerCash}
                sign="plus"
              />

              {b.personalToll > 0.005 && (
                <Row label="Tolls charged to driver" hint="tolls billed to the driver" amount={b.personalToll} sign="plus" />
              )}

              <Row label="Cash returned" hint="handed in and logged for this week" amount={b.cashReturned} sign="minus" tone="credit" />
              <Row label="Fuel credit" hint="the fleet's share of fuel" amount={b.fuelCredit} sign="minus" tone="credit" />
              <Row label="Toll credit" hint="toll plaza cash the driver paid" amount={b.cashTollCredit} sign="minus" tone="credit" />

              {(b.cashWrittenOff || 0) > 0.005 && (
                <Row
                  label="Written off"
                  hint="a company loss, not cash received"
                  amount={b.cashWrittenOff}
                  sign="minus"
                  tone="loss"
                />
              )}

              <Row label="Cash still held" hint="cash the driver still has after what came back" amount={b.stillHeld} bold tone="total" />

              {callOutstanding?.finalized ? (
                <Row
                  label="Driver keeps"
                  hint="driver's pay after fuel, taken off the cash they have"
                  amount={b.netPayoutApplied}
                  sign="minus"
                  tone="credit"
                />
              ) : (
                <div className="border-b border-[color:var(--rfd-line)] py-3">
                  <p className="text-[15px] text-[color:var(--rfd-ink)]">Driver keeps</p>
                  <p className="mt-0.5 text-[13px] text-amber-800 dark:text-amber-300">Not final yet, so this is left out for now.</p>
                </div>
              )}

              {(b.settlementPaid || 0) > 0.005 && (
                <Row label="Paid to driver" hint="payouts to the driver for this week" amount={b.settlementPaid} sign="minus" tone="credit" />
              )}

              <div className="mt-4 flex items-start justify-between gap-4 rounded-2xl bg-[color:var(--rfd-panel)] px-5 py-4">
                <div className="min-w-0">
                  <p className="text-[15px] font-bold text-[color:var(--rfd-primary)]">
                    {isSettled ? 'Reconciled' : fleetOwes ? 'Who owes whom' : 'Cash still owed'}
                  </p>
                  <p className="mt-0.5 text-[13px] text-[color:var(--rfd-body)]">
                    {whoOwesLine}
                    {!isSettled && !callOutstanding?.finalized ? ' · same as the cash still held until pay is final' : ''}
                  </p>
                </div>
                <p className={cn('rfd-num shrink-0 text-[17px] font-extrabold', fleetOwes ? 'text-[color:var(--rfd-primary)]' : isSettled ? 'text-[color:var(--rfd-ink)]' : 'text-rose-700 dark:text-rose-300')}>
                  {fleetOwes && whoOwesAmount > 0.0005 ? '−' : ''}
                  {fmt(whoOwesAmount)}
                </p>
              </div>
            </section>
          )}

          <section>
            <SectionHead
              title="Cash returned"
              action={
                onLogCash ? (
                  <button type="button" className="rfd-btn rfd-btn-secondary rfd-btn-sm" onClick={() => onLogCash(week.start, week.end)}>
                    Log cash
                  </button>
                ) : undefined
              }
            />
            {payments.length === 0 ? (
              <p className="py-3 text-sm text-[color:var(--rfd-muted)]">No cash logged for this week yet.</p>
            ) : (
              <div>
                {payments.map((tx) => (
                  <EntryRow
                    key={tx.id}
                    title={tx.description || 'Cash payment'}
                    meta={`${dateText(tx.date)}${tx.paymentMethod ? ` · ${tx.paymentMethod}` : ''}`}
                    amount={tx.amount || 0}
                    sign="+"
                  />
                ))}
              </div>
            )}
            {(br?.surplusPayments || 0) > 0.005 && (
              <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-[13px] text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                {fmt(br.surplusPayments)} of cash dated this week has no week picked. Pick its week on the Payments log so it counts.
              </p>
            )}
            {pendingTagged.length > 0 && (
              <p className="mt-2 rounded-xl bg-sky-50 px-3 py-2 text-[13px] text-sky-900 dark:bg-sky-500/10 dark:text-sky-200">
                {pendingTagged.length} pending transfer
                {pendingTagged.length !== 1 ? 's' : ''} for this week — they count once they are checked.
              </p>
            )}
          </section>

          <section>
            <SectionHead
              title="Write-offs"
              action={
                onWriteOff && cashOwed > 0.005 ? (
                  <button
                    type="button"
                    className="rfd-btn rfd-btn-danger rfd-btn-sm"
                    onClick={() => onWriteOff(week.start, week.end, cashOwed)}
                  >
                    Write off cash
                  </button>
                ) : undefined
              }
            />
            {writeOffs.length === 0 ? (
              <p className="py-3 text-sm text-[color:var(--rfd-muted)]">Nothing written off for this week.</p>
            ) : (
              <div>
                {writeOffs.map((tx) => (
                  <EntryRow
                    key={tx.id}
                    title={tx.description || 'Cash write-off'}
                    meta={`${dateText(tx.date)}${tx.metadata?.writeOffReason ? ` · ${String(tx.metadata.writeOffReason)}` : ' · Company loss'}`}
                    amount={tx.amount || 0}
                    sign="−"
                    undoLabel="Undo this write-off"
                    onUndo={onDeleteWriteOff && tx.id ? () => onDeleteWriteOff(tx.id!) : undefined}
                  />
                ))}
              </div>
            )}
          </section>

          <section>
            <SectionHead
              title="Paid to driver"
              action={
                onPayDriver && fleetOwes && (callOutstanding!.callAmount || 0) > 0.005 ? (
                  <button
                    type="button"
                    className="rfd-btn rfd-btn-primary rfd-btn-sm"
                    onClick={() => onPayDriver(week.start, week.end, callOutstanding!.callAmount)}
                  >
                    Pay driver
                  </button>
                ) : undefined
              }
            />
            {payouts.length === 0 ? (
              <p className="py-3 text-sm text-[color:var(--rfd-muted)]">Nothing paid to the driver for this week.</p>
            ) : (
              <div>
                {payouts.map((tx) => {
                  const pending = String(tx.status || '').toLowerCase() === 'pending';
                  return (
                    <EntryRow
                      key={tx.id}
                      title={tx.description || 'Payout to driver'}
                      meta={`${dateText(tx.date)}${tx.paymentMethod ? ` · ${tx.paymentMethod}` : ''}${pending ? ' · Waiting for the bank' : ''}`}
                      amount={tx.amount || 0}
                      sign="−"
                      undoLabel="Undo this payout"
                      onUndo={onDeletePayout && tx.id ? () => onDeletePayout(tx.id!) : undefined}
                    />
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <div className="flex shrink-0 justify-end border-t border-[color:var(--rfd-line)] px-6 py-4">
          <SheetClose asChild>
            <button type="button" className="rfd-btn rfd-btn-secondary w-full md:w-auto">Close</button>
          </SheetClose>
        </div>
      </SheetContent>
    </Sheet>
  );
}
