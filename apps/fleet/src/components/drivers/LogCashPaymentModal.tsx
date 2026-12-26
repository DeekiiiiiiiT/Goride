import { formatJMD } from '../../utils/formatJMD';
import React, { useState, useEffect } from 'react';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogFooter as DialogFooter,
} from "../ui/responsive-dialog";
import { toast } from "sonner";
import { Loader2, Calendar, CalendarCheck, ChevronDown, Banknote, Landmark } from "lucide-react";
import { FinancialTransaction } from '../../types/data';
import { format, parseISO } from "date-fns";
import { DEFAULT_FLEET_TZ, periodEndForAnchor, periodKeyFor } from "@roam/finance-core";
import { isSettlementPeriodEnded } from "../../utils/settlementPeriodGate";
import { logCashPeriodSublabel } from "../../utils/logCashPeriodLabel";

interface SettlementPeriod {
  start: Date;
  end: Date;
  amountOwed: number;
  amountPaid: number;
  balance: number;
  status: string;
}

type CashTxType = 'payment' | 'float' | 'adjustment';

interface LogCashPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialWorkPeriodStart?: string;
  initialWorkPeriodEnd?: string;
  initialAmount?: number;
  initialTransaction?: FinancialTransaction;
  onSave: (payment: { 
    id?: string;
    amount: number; 
    date: string; 
    notes: string;
    paymentMethod: string;
    referenceNumber?: string;
    transactionType: CashTxType;
    workPeriodStart?: string;
    workPeriodEnd?: string;
  }) => Promise<void>;
  driverName: string;
  cashOwed: number;
  periods?: SettlementPeriod[];
  /** Restrict type radios. Dashboard quick action passes `['payment']` only. */
  allowedTypes?: CashTxType[];
  /** Dashboard desk already shows its own collected-amount confirmation. */
  suppressSuccessToast?: boolean;
  /** Driver's weeks still loading — show a loading line instead of "this week only". */
  periodsLoading?: boolean;
  /**
   * Week Reconciliation: the week is already chosen, so it is fixed, and the box shows this label with
   * `cashOwed` (what the wizard's row says) instead of the week's trip cash. The form also asks how the
   * driver paid.
   */
  fixedWeekLabel?: string;
}

/** Two-line week box (Stitch): week on top, "J$… still held" under it. A real select sits on top, invisible. */
function WeekBox({
  main,
  sub,
  children,
}: {
  main: string;
  sub?: string;
  children?: React.ReactNode;
}) {
  return (
  <div className="relative [&:focus-within>div:first-child]:border-[color:var(--rfd-primary)] [&:focus-within>div:first-child]:shadow-[0_0_0_3px_rgba(79,70,229,0.18)]">
    <div className="rfd-input flex min-h-[60px] items-center justify-between gap-3 px-4 py-2.5">
      <div className="min-w-0">
        <p className="truncate text-[15px] font-medium text-[color:var(--rfd-ink)]">{main}</p>
        {sub ? <p className="truncate text-[13px] text-[color:var(--rfd-body)]">{sub}</p> : null}
      </div>
      {children ? <ChevronDown className="h-4 w-4 shrink-0 text-[color:var(--rfd-muted)]" aria-hidden /> : null}
    </div>
    {children}
  </div>
  );
}

const ALL_CASH_TX_TYPES: CashTxType[] = ['payment', 'float', 'adjustment'];

export function LogCashPaymentModal({ 
    isOpen, 
    onClose, 
    onSave, 
    driverName, 
    cashOwed, 
    initialWorkPeriodStart, 
    initialWorkPeriodEnd,
    initialAmount,
    initialTransaction,
    periods = [],
    allowedTypes = ALL_CASH_TX_TYPES,
    suppressSuccessToast = false,
    periodsLoading = false,
    fixedWeekLabel,
}: LogCashPaymentModalProps) {
  const typeOptions = allowedTypes.length > 0 ? allowedTypes : ALL_CASH_TX_TYPES;
  const showTypePicker = typeOptions.length > 1;
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [transactionType, setTransactionType] = useState<CashTxType>(typeOptions[0] ?? 'payment');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [workPeriodStart, setWorkPeriodStart] = useState('');
  const [workPeriodEnd, setWorkPeriodEnd] = useState('');
  const [selectedPeriod, setSelectedPeriod] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const activePeriods = periods.filter((p) => {
    if (!(p.amountOwed > 0)) return false;
    return isSettlementPeriodEnded({
      periodEnd: format(p.end, 'yyyy-MM-dd'),
      periodAnchor: format(p.start, 'yyyy-MM-dd'),
    });
  });
  const blockedOpenPeriods = periods.filter((p) => {
    if (!(p.amountOwed > 0)) return false;
    return !isSettlementPeriodEnded({
      periodEnd: format(p.end, 'yyyy-MM-dd'),
      periodAnchor: format(p.start, 'yyyy-MM-dd'),
    });
  });

  const currentAnchor = String(periodKeyFor(new Date().toISOString(), DEFAULT_FLEET_TZ) || '');
  const currentWeekEnd = currentAnchor ? periodEndForAnchor(currentAnchor) : '';
  const currentPeriodKey = currentAnchor
    ? parseISO(`${currentAnchor}T12:00:00`).toISOString()
    : '';
  const collectingThisWeek = workPeriodStart === currentAnchor;

  // Helper: find a period key that matches a given start date ISO string
  const findPeriodKey = (startIso: string): string => {
    if (!startIso || periods.length === 0) return '';
    const targetDate = new Date(startIso).toISOString().split('T')[0];
    const match = periods.find(p => {
      const pDate = new Date(p.start).toISOString().split('T')[0];
      return pDate === targetDate;
    });
    return match ? new Date(match.start).toISOString() : '';
  };

  const applyPeriodSelection = (value: string, preferInitialAmount?: boolean) => {
    setSelectedPeriod(value);
    if (!value) {
      setWorkPeriodStart('');
      setWorkPeriodEnd('');
      return;
    }
    const period = periods.find(p => new Date(p.start).toISOString() === value);
    if (period) {
      setWorkPeriodStart(format(new Date(period.start), 'yyyy-MM-dd'));
      setWorkPeriodEnd(format(new Date(period.end), 'yyyy-MM-dd'));
      // Prefill = collection gap (passenger − cash returned), not settlement residual
      if (!preferInitialAmount || !initialAmount) {
        const gap = Math.max(0, period.balance);
        if (gap > 0.005) setAmount(gap.toFixed(2));
      }
    }
  };

  // Handle period dropdown change
  const handlePeriodChange = (value: string) => {
    applyPeriodSelection(value, false);
  };

  // Reset form when opened
  useEffect(() => {
    if (isOpen) {
      if (initialTransaction) {
        // Edit Mode
        setAmount(Math.abs(initialTransaction.amount).toFixed(2));
        setDate(new Date(initialTransaction.date).toISOString().split('T')[0]);
        setNotes(initialTransaction.description || '');
        setPaymentMethod(initialTransaction.paymentMethod || 'Cash');
        
        // Infer transaction type
        if (initialTransaction.category === 'Float Issue') {
            setTransactionType('float');
        } else if (initialTransaction.category === 'Adjustment') {
            setTransactionType('adjustment');
        } else {
            setTransactionType('payment');
        }

        setReferenceNumber(initialTransaction.referenceNumber || '');
        
        if (initialTransaction.metadata?.workPeriodStart) {
            const start = initialTransaction.metadata.workPeriodStart.split('T')[0];
            setWorkPeriodStart(start);
            setSelectedPeriod(findPeriodKey(initialTransaction.metadata.workPeriodStart));
        } else {
            setWorkPeriodStart('');
            setSelectedPeriod('');
        }
        
        if (initialTransaction.metadata?.workPeriodEnd) {
            setWorkPeriodEnd(initialTransaction.metadata.workPeriodEnd.split('T')[0]);
        } else {
            setWorkPeriodEnd('');
        }

      } else {
        // Create Mode
        setAmount(initialAmount ? initialAmount.toFixed(2) : '');
        setDate(format(new Date(), 'yyyy-MM-dd'));
        setNotes('');
        setPaymentMethod('Cash');
        setTransactionType(typeOptions[0] ?? 'payment');
        setReferenceNumber('');

        if (initialWorkPeriodStart) {
          const key = findPeriodKey(initialWorkPeriodStart);
          if (key) {
            applyPeriodSelection(key, true);
            if (initialAmount) setAmount(initialAmount.toFixed(2));
          } else {
            setWorkPeriodStart(initialWorkPeriodStart.split('T')[0]);
            setWorkPeriodEnd(initialWorkPeriodEnd ? initialWorkPeriodEnd.split('T')[0] : '');
            setSelectedPeriod('');
          }
        } else if (currentAnchor) {
          // Cash taken during this week is recorded now. Reconciliation works out what is owed.
          setSelectedPeriod(currentPeriodKey);
          setWorkPeriodStart(currentAnchor);
          setWorkPeriodEnd(currentWeekEnd);
          setAmount(initialAmount ? initialAmount.toFixed(2) : '');
        } else {
          setSelectedPeriod('');
          setWorkPeriodStart('');
          setWorkPeriodEnd('');
        }
      }
    }
  }, [isOpen, initialWorkPeriodStart, initialWorkPeriodEnd, initialAmount, initialTransaction]);

  // Get the currently selected period object (for the detail card + over-collect cap)
  const selectedPeriodObj = selectedPeriod
    ? periods.find(p => new Date(p.start).toISOString() === selectedPeriod) 
    : null;

  const cashCollectCreate = transactionType === 'payment' && !initialTransaction;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || parseFloat(amount) <= 0) {
      toast.error("Please enter a valid amount");
      return;
    }

    // Any amount is recorded as-is; settlement math works out who owes whom.
    const parsed = parseFloat(amount);

    // Cash receipt must be tagged to a Settlement Week (Cash Returned SSOT)
    if (transactionType === 'payment' && (!workPeriodStart || !workPeriodEnd)) {
      toast.error("Pick the settlement week this cash is for");
      return;
    }

    if (
      transactionType !== 'payment' &&
      (paymentMethod === 'Bank Transfer' || paymentMethod === 'Mobile Money') &&
      !referenceNumber
    ) {
      toast.error("Reference number is required for non-cash payments");
      return;
    }

    const savedMethod = transactionType === 'payment' && !fixedWeekLabel
      ? (initialTransaction?.paymentMethod || 'Cash')
      : paymentMethod;
    const savedReference = transactionType === 'payment' && !fixedWeekLabel
      ? (initialTransaction?.referenceNumber || undefined)
      : (paidByBank || !fixedWeekLabel ? referenceNumber.trim() || undefined : undefined);

    setIsSubmitting(true);
    try {
      await onSave({
        id: initialTransaction?.id,
        amount: parsed,
        date: date, // Keep as YYYY-MM-DD string to avoid UTC shift in constructor
        notes,
        paymentMethod: savedMethod,
        referenceNumber: savedReference,
        transactionType,
        workPeriodStart: workPeriodStart ? `${workPeriodStart}T12:00:00.000Z` : undefined,
        workPeriodEnd: workPeriodEnd ? `${workPeriodEnd}T12:00:00.000Z` : undefined,
      });
      if (!suppressSuccessToast) {
        toast.success(initialTransaction ? "Transaction updated successfully" : "Cash logged successfully");
      }
      onClose();
    } catch (error: any) {
      if (error?.quiet) {
        // The driver's own message was answered instead: the money is logged.
        if (error.closeForm) onClose();
        return;
      }
      const msg = String(error?.message || error || "");
      if (/23514|cash_nonneg|check constraint/i.test(msg)) {
        toast.error(
          "Cash was saved in the ledger, but the week didn’t update (cash held can’t go negative). Refresh and check the settlement week.",
        );
      } else if (/cash sync|driver_financial|period/i.test(msg)) {
        toast.error(
          "Cash logged but the settlement week didn’t update. Refresh the Settlements desk and try again.",
        );
      } else if (msg && msg !== "Error" && !/failed to fetch/i.test(msg)) {
        toast.error(msg);
      } else {
        toast.error(
          initialTransaction
            ? "Failed to update transaction"
            : "Couldn't save the cash. Try again.",
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  // Format a period for display in the dropdown
  const formatPeriodLabel = (period: SettlementPeriod): string => {
    const start = new Date(period.start);
    const end = new Date(period.end);
    return `${format(start, "MMM d")} – ${format(end, "MMM d, yyyy")}`;
  };

  const formatPeriodSublabel = (period: SettlementPeriod): string => logCashPeriodSublabel(period);

  const fieldLabel = 'mb-2 block text-sm font-semibold text-[color:var(--rfd-ink)]';
  const fieldBox =
    'rfd-input flex h-12 items-center px-4 text-[15px] disabled:cursor-not-allowed disabled:opacity-60';
  const selectBox = `${fieldBox} appearance-none pr-10`;
  const chevron =
    'pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--rfd-muted)]';

  const TYPE_LABELS: Record<CashTxType, string> = {
    payment: 'Receive payment',
    float: 'Cash to driver',
    adjustment: 'Adjustment',
  };

  const paidByBank = !!fixedWeekLabel && paymentMethod === 'Bank Transfer';

  const heldAmount = selectedPeriodObj && !fixedWeekLabel
    ? Number(selectedPeriodObj.balance) || 0
    : cashOwed || 0;
  const heldIsOwed = heldAmount > 0.005;
  const returnedPct =
    selectedPeriodObj && selectedPeriodObj.amountOwed > 0
      ? Math.min(100, Math.max(0, (selectedPeriodObj.amountPaid / selectedPeriodObj.amountOwed) * 100))
      : 0;
  const parsedAmount = parseFloat(amount);
  const remainingAfterLog =
    selectedPeriodObj && transactionType === 'payment' && Number.isFinite(parsedAmount)
      ? Math.max(0, (Number(selectedPeriodObj.balance) || 0) - parsedAmount)
      : null;

  const fixedWeekText = fixedWeekLabel && workPeriodStart && workPeriodEnd
    ? `${format(parseISO(`${workPeriodStart}T12:00:00`), 'MMM d')} – ${format(parseISO(`${workPeriodEnd}T12:00:00`), 'MMM d, yyyy')}`
    : '';
  const fixedWeekDiff = fixedWeekLabel && Number.isFinite(parsedAmount)
    ? Math.round(((cashOwed || 0) - parsedAmount) * 100) / 100
    : null;

  const thisWeekLabel = currentAnchor
    ? `${format(parseISO(`${currentAnchor}T12:00:00`), 'MMM d')} – ${format(parseISO(`${currentWeekEnd}T12:00:00`), 'MMM d, yyyy')}`
    : '';

  const overlaySelect =
    'absolute inset-0 h-full w-full cursor-pointer appearance-none rounded-[14px] opacity-0 focus-visible:opacity-0';

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="rfd rfd-dialog [&>button.absolute]:flex [&>button.absolute]:h-11 [&>button.absolute]:w-11 [&>button.absolute]:items-center [&>button.absolute]:justify-center [&>button.absolute]:!top-3 [&>button.absolute]:!right-3 [&>button.absolute]:rounded-full [&>button.absolute]:hover:bg-slate-100 max-h-[92dvh] overflow-y-auto sm:max-w-[680px] md:p-8 max-md:!mt-0 max-md:!h-[100dvh] max-md:!max-h-[100dvh] max-md:!rounded-none max-md:!pt-[max(16px,var(--safe-t))]">
        <DialogHeader className="flex-row items-start gap-4 space-y-0 text-left">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700" aria-hidden>
            <Banknote className="h-6 w-6" />
          </span>
          <div className="min-w-0 space-y-1 pr-8">
          <DialogTitle className="!text-[24px] md:!text-[26px] !font-bold tracking-tight">
            {initialTransaction ? 'Edit cash entry' : fixedWeekLabel ? 'Log payment' : 'Log cash'}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {initialTransaction
              ? 'Update the details of this cash entry.'
              : fixedWeekLabel
              ? `Record money received from ${driverName} for this week.`
              : `Record cash ${driverName} handed in. Pick the settlement week it counts against.`}
          </DialogDescription>
          </div>
        </DialogHeader>

        <div
          className={`mt-4 flex items-center justify-between gap-4 rounded-2xl border px-5 py-4 ${
            heldIsOwed
              ? 'border-rose-100 bg-rose-50 dark:border-rose-500/20 dark:bg-rose-500/10'
              : 'border-[color:var(--rfd-line)] bg-[color:var(--rfd-panel)]'
          }`}
        >
          <div className="min-w-0">
            <p className={`text-sm font-semibold ${heldIsOwed ? 'text-rose-700 dark:text-rose-300' : 'text-[color:var(--rfd-ink)]'}`}>
              {fixedWeekLabel || 'Cash still held'}
            </p>
            <p className={`text-sm ${heldIsOwed ? 'text-rose-700/90 dark:text-rose-300/90' : 'text-[color:var(--rfd-body)]'}`}>
              {fixedWeekLabel ? fixedWeekText : selectedPeriodObj ? `on ${formatPeriodLabel(selectedPeriodObj)}` : 'across all weeks'}
            </p>
          </div>
          <p
            className={`rfd-num shrink-0 text-[22px] font-extrabold md:text-[26px] ${
              heldIsOwed ? 'text-rose-700 dark:text-rose-300' : 'text-[color:var(--rfd-primary)]'
            }`}
          >
            {periodsLoading && !selectedPeriodObj ? '…' : formatJMD(heldAmount, 2)}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          {fixedWeekLabel ? (
            <fieldset>
              <legend className={fieldLabel}>How they paid</legend>
              <div className="grid grid-cols-2 gap-3">
                {([['Cash', 'Cash', Banknote], ['Bank Transfer', 'Bank transfer', Landmark]] as const).map(([value, text, Icon]) => (
                  <label
                    key={value}
                    className={`relative flex h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl border text-[15px] font-semibold focus-within:ring-2 focus-within:ring-[color:var(--rfd-primary)] ${
                      paymentMethod === value
                        ? 'border-[color:var(--rfd-primary)] bg-[color:var(--rfd-panel)] text-[color:var(--rfd-primary)]'
                        : 'border-[color:var(--rfd-line)] text-[color:var(--rfd-body)]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="how-paid"
                      value={value}
                      checked={paymentMethod === value}
                      onChange={() => setPaymentMethod(value)}
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    />
                    <Icon className="h-4 w-4" aria-hidden />
                    {text}
                  </label>
                ))}
              </div>
              {paidByBank ? (
                <p className="mt-2 text-sm text-[color:var(--rfd-body)]">Log it once the money shows in your bank.</p>
              ) : null}
            </fieldset>
          ) : null}

          <div>
            <label htmlFor="amount" className={fieldLabel}>Amount</label>
            <div className="relative">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[15px] font-semibold text-[color:var(--rfd-ink)]">
                J$
              </span>
              <input
                id="amount"
                type="number"
                step="0.01"
                inputMode="decimal"
                placeholder="0.00"
                className="rfd-input rfd-num h-14 pl-12 pr-4 text-left text-[18px] font-semibold md:text-right [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                autoFocus
              />
            </div>
            <p className="mt-2 text-sm text-[color:var(--rfd-body)]">
              {transactionType === 'payment'
                ? paidByBank ? 'What reached your bank.' : 'What the driver handed over.'
                : transactionType === 'float'
                ? 'What you gave the driver.'
                : 'The amount to put right.'}
            </p>
          </div>

          <div className={`grid grid-cols-1 gap-5 ${showTypePicker ? 'sm:grid-cols-2 sm:gap-4' : ''}`}>
            <div>
              <label htmlFor="date" className={fieldLabel}>Date received</label>
              <div className="relative">
                <Calendar className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--rfd-muted)]" aria-hidden />
                <input
                  id="date"
                  type="date"
                  className={`${fieldBox} rfd-date-left-icon pl-11`}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </div>
            </div>

            {/* Type — hidden when payment-only (Dashboard quick action). Values sent to the server never change. */}
            {showTypePicker ? (
              <div>
                <label htmlFor="cash-type" className={fieldLabel}>Type</label>
                <div className="relative">
                  <select
                    id="cash-type"
                    value={transactionType}
                    onChange={(e) => setTransactionType(e.target.value as CashTxType)}
                    className={selectBox}
                  >
                    {typeOptions.map((t) => (
                      <option key={t} value={t}>{TYPE_LABELS[t]}</option>
                    ))}
                  </select>
                  <ChevronDown className={chevron} aria-hidden />
                </div>
              </div>
            ) : null}
          </div>

          {/* Settlement week — required for cash from the driver */}
          {fixedWeekLabel ? (
            fixedWeekDiff !== null ? (
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-[color:var(--rfd-panel)] px-4 py-3" data-testid="log-cash-left">
                <span className="flex items-center gap-2 text-sm text-[color:var(--rfd-body)]">
                  <CalendarCheck className="h-4 w-4 text-[color:var(--rfd-primary)]" aria-hidden />
                  {fixedWeekDiff < 0 ? 'More than owed by' : 'Left after this'}
                </span>
                <span className="rfd-num text-[15px] font-bold text-[color:var(--rfd-ink)]">{formatJMD(Math.abs(fixedWeekDiff), 2)}</span>
              </div>
            ) : null
          ) : (
          <div>
            <label
              htmlFor={cashCollectCreate ? 'earlier-week' : 'settlement-period'}
              className={fieldLabel}
            >
              {cashCollectCreate ? 'Settlement week' : `Settlement week${transactionType === 'payment' ? ' *' : ''}`}
            </label>
            {cashCollectCreate && currentAnchor ? (
              activePeriods.length > 0 ? (
                <WeekBox
                  main={collectingThisWeek || !selectedPeriodObj ? `This week · ${thisWeekLabel}` : formatPeriodLabel(selectedPeriodObj)}
                  sub={
                    collectingThisWeek || !selectedPeriodObj
                      ? 'Cash taken during this week'
                      : formatPeriodSublabel(selectedPeriodObj)
                  }
                >
                  <select
                    id="earlier-week"
                    value={collectingThisWeek ? '' : selectedPeriod}
                    onChange={(e) => {
                      const value = e.target.value;
                      if (!value) {
                        setSelectedPeriod(currentPeriodKey);
                        setWorkPeriodStart(currentAnchor);
                        setWorkPeriodEnd(currentWeekEnd);
                        setAmount('');
                        return;
                      }
                      applyPeriodSelection(value, false);
                    }}
                    className={overlaySelect}
                  >
                    <option value="">This week · {thisWeekLabel}</option>
                    {activePeriods.map((period) => {
                      const key = new Date(period.start).toISOString();
                      return (
                        <option key={key} value={key}>
                          {formatPeriodLabel(period)} — {formatPeriodSublabel(period)}
                        </option>
                      );
                    })}
                  </select>
                </WeekBox>
              ) : (
                <>
                  <WeekBox main={`This week · ${thisWeekLabel}`} sub="Cash taken during this week" />
                  {periodsLoading ? (
                    <p className="mt-2 flex items-center gap-2 text-sm text-[color:var(--rfd-muted)]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Loading earlier weeks…
                    </p>
                  ) : null}
                </>
              )
            ) : activePeriods.length > 0 ? (
              <WeekBox
                main={selectedPeriodObj ? formatPeriodLabel(selectedPeriodObj) : 'Pick a settlement week'}
                sub={selectedPeriodObj ? formatPeriodSublabel(selectedPeriodObj) : undefined}
              >
                <select
                  id="settlement-period"
                  value={selectedPeriod}
                  onChange={(e) => handlePeriodChange(e.target.value)}
                  className={overlaySelect}
                  required={transactionType === 'payment'}
                >
                  <option value="" disabled>
                    Pick a settlement week…
                  </option>
                  {activePeriods.map((period) => {
                    const key = new Date(period.start).toISOString();
                    return (
                      <option key={key} value={key}>
                        {formatPeriodLabel(period)} — {formatPeriodSublabel(period)}
                      </option>
                    );
                  })}
                </select>
              </WeekBox>
            ) : blockedOpenPeriods.length > 0 ? (
              <div className="flex min-h-12 items-center rounded-[14px] border border-amber-200 bg-amber-50 px-4 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                This week is still open — settle it after it ends
              </div>
            ) : (
              <div className="flex min-h-12 items-center rounded-[14px] border border-[color:var(--rfd-border)] bg-[color:var(--rfd-panel)] px-4 text-sm text-[color:var(--rfd-muted)]">
                No settlement weeks yet
              </div>
            )}

            {selectedPeriodObj ? (
              <>
                {/* Web + tablet: the week's cash at a glance (Stitch log_cash_desktop). */}
                <div className="mt-3 hidden rounded-2xl bg-[color:var(--rfd-panel)] p-4 md:block">
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <p className="text-[13px] text-[color:var(--rfd-body)]">Cash from trips</p>
                      <p className="rfd-num text-[15px] font-bold text-[color:var(--rfd-ink)]">{formatJMD(selectedPeriodObj.amountOwed, 2)}</p>
                    </div>
                    <div>
                      <p className="text-[13px] text-[color:var(--rfd-body)]">Returned</p>
                      <p className="rfd-num text-[15px] font-bold text-[color:var(--rfd-ink)]">{formatJMD(selectedPeriodObj.amountPaid, 2)}</p>
                    </div>
                    <div>
                      <p className="text-[13px] text-[color:var(--rfd-body)]">Still held</p>
                      <p className={`rfd-num text-[15px] font-bold ${selectedPeriodObj.balance > 0.005 ? 'text-rose-700 dark:text-rose-300' : 'text-[color:var(--rfd-ink)]'}`}>
                        {formatJMD(selectedPeriodObj.balance, 2)}
                      </p>
                    </div>
                  </div>
                  {selectedPeriodObj.amountOwed > 0 ? (
                    <>
                      <div
                        className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[color:var(--rfd-line)]"
                        role="progressbar"
                        aria-valuenow={Math.round(returnedPct)}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label="Share of the week's cash returned"
                      >
                        <div className="h-full rounded-full bg-[color:var(--rfd-primary)] transition-all" style={{ width: `${returnedPct}%` }} />
                      </div>
                      <p className="mt-2 text-sm text-[color:var(--rfd-body)]">
                        {Math.round(returnedPct)}% of the week&apos;s cash returned
                      </p>
                    </>
                  ) : null}
                </div>
                {/* Phone: one line — what is left after this entry (Stitch log_cash_phone). */}
                {remainingAfterLog !== null ? (
                  <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-[color:var(--rfd-panel)] px-4 py-3 md:hidden">
                    <span className="flex items-center gap-2 text-sm text-[color:var(--rfd-body)]">
                      <CalendarCheck className="h-4 w-4 text-[color:var(--rfd-primary)]" aria-hidden />
                      Still held after this:
                    </span>
                    <span className="rfd-num text-[15px] font-bold text-[color:var(--rfd-ink)]">{formatJMD(remainingAfterLog, 2)}</span>
                  </div>
                ) : null}
              </>
            ) : transactionType === 'payment' && !cashCollectCreate ? (
              <p className="mt-2 text-sm text-[color:var(--rfd-body)]">
                The week you pick is where this cash counts as returned. The date is only when you got it.
              </p>
            ) : null}
          </div>
          )}

          {transactionType !== 'payment' ? (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 sm:gap-4">
              <div>
                <label htmlFor="method" className={fieldLabel}>Method</label>
                <div className="relative">
                  <select
                    id="method"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className={selectBox}
                  >
                    <option value="Cash">Cash</option>
                    <option value="Bank Transfer">Bank transfer</option>
                    <option value="Mobile Money">Mobile money</option>
                    <option value="Check">Cheque</option>
                    <option value="Other">Other</option>
                  </select>
                  <ChevronDown className={chevron} aria-hidden />
                </div>
              </div>
              <div>
                <label htmlFor="reference" className={fieldLabel}>Reference</label>
                <input
                  id="reference"
                  placeholder={paymentMethod === 'Cash' ? 'Optional for cash' : 'Needed for transfers'}
                  className={fieldBox}
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  disabled={paymentMethod === 'Cash'}
                />
              </div>
            </div>
          ) : null}

          {paidByBank ? (
            <div>
              <label htmlFor="bank-reference" className={fieldLabel}>Reference (optional)</label>
              <input
                id="bank-reference"
                placeholder="From your bank"
                className={fieldBox}
                value={referenceNumber}
                onChange={(e) => setReferenceNumber(e.target.value)}
                maxLength={100}
              />
            </div>
          ) : null}

          <div>
            <label htmlFor="notes" className={fieldLabel}>Notes</label>
            <textarea
              id="notes"
              rows={2}
              placeholder={paidByBank ? 'e.g. Sent from their account' : transactionType === 'payment' ? 'e.g. Handed over at the office' : 'e.g. Cash float for the week'}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="rfd-input min-h-[80px] resize-none px-4 py-3"
            />
          </div>

          <DialogFooter className="mt-2 flex-row gap-3 border-t border-[color:var(--rfd-line)] pt-5 sm:justify-between">
            <button type="button" className="rfd-btn rfd-btn-secondary flex-1 sm:flex-none" onClick={onClose} disabled={isSubmitting}>
              Cancel
            </button>
            <button type="submit" className="rfd-btn rfd-btn-primary flex-1 sm:flex-none sm:min-w-[200px]" disabled={isSubmitting}>
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving…
                </>
              ) : initialTransaction ? (
                'Save changes'
              ) : transactionType === 'payment' ? (
                'Confirm receipt'
              ) : (
                'Confirm'
              )}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
