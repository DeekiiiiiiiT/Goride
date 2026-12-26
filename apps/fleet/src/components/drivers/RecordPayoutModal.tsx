/**
 * Cash Wallet — fleet pays driver for a company_owes Settlement Week.
 * Never writes Payment_Received / Cash Collection (would inflate cash returned).
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogFooter as DialogFooter,
} from '../ui/responsive-dialog';
import { toast } from 'sonner';
import { Loader2, Calendar, ChevronDown, Info, ArrowLeft } from 'lucide-react';
import { formatJMD } from '../../utils/formatJMD';
import { format } from 'date-fns';
import {
  isSettlementPeriodEnded,
  settlementPeriodOpenMessage,
} from '../../utils/settlementPeriodGate';
import { isPeriodFrozenError } from '../../services/settlementCommandsApi';
import { DriverPayTo, useDriverPayTo } from './DriverPayTo';

export type RecordPayoutSavePayload = {
  amount: number;
  date: string;
  paymentMethod: string;
  referenceNumber?: string;
  notes?: string;
  workPeriodStart: string;
  workPeriodEnd: string;
};

interface RecordPayoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (payload: RecordPayoutSavePayload) => Promise<void>;
  driverId: string;
  driverName: string;
  /** Max payable = company-owes outstanding for the locked week. */
  maxAmount: number;
  workPeriodStart: string;
  workPeriodEnd: string;
  weekLabel?: string;
}

export function RecordPayoutModal({
  isOpen,
  onClose,
  onSave,
  driverId,
  driverName,
  maxAmount,
  workPeriodStart,
  workPeriodEnd,
  weekLabel,
}: RecordPayoutModalProps) {
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  /** Two steps (Stitch): the details, then the final check before anything is saved. */
  const [step, setStep] = useState<'details' | 'check'>('details');
  const byBank = paymentMethod === 'Bank Transfer';
  const payTo = useDriverPayTo([driverId], isOpen && byBank);
  const account = byBank ? payTo.of(driverId)?.data : null;
  const [checking, setChecking] = useState(false);

  // Reset only when the pop-up opens (or moves to another week), so a refresh of the wallet
  // totals never throws the user back to step 1 or overwrites the amount they typed.
  const openedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isOpen) {
      openedForRef.current = null;
      return;
    }
    const key = `${driverId}:${workPeriodStart ?? ''}`;
    if (openedForRef.current === key) return;
    openedForRef.current = key;
    setStep('details');
    setDate(format(new Date(), 'yyyy-MM-dd'));
    setPaymentMethod('Cash');
    setReferenceNumber('');
    setNotes('');
    payTo.clear();
    // Round to cents so HTML max= and prefilled amount never disagree (float noise).
    const rounded = Math.round(Math.max(0, Number(maxAmount) || 0) * 100) / 100;
    setAmount(rounded > 0.005 ? rounded.toFixed(2) : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- payTo.clear only empties the ticks
  }, [isOpen, maxAmount, workPeriodStart, driverId]);

  // Always compare/display in cents — raw float maxAmount can be e.g. 5836.199999999.
  const cap = Math.round(Math.max(0, Number(maxAmount) || 0) * 100) / 100;
  const periodDisplay =
    weekLabel ||
    (workPeriodStart && workPeriodEnd
      ? `${format(new Date(`${workPeriodStart.slice(0, 10)}T12:00:00`), 'MMM d')} – ${format(new Date(`${workPeriodEnd.slice(0, 10)}T12:00:00`), 'MMM d, yyyy')}`
      : '—');

  const needsReference =
    paymentMethod === 'Bank Transfer' || paymentMethod === 'Mobile Money' || paymentMethod === 'Check';

  const parsedAmount = Math.round((Number(amount) || 0) * 100) / 100;

  /** Step 1 checks — same rules as before; nothing is saved until the final check. */
  const validateDetails = (): boolean => {
    if (!(parsedAmount > 0.005)) {
      toast.error('Enter a payout amount greater than zero');
      return false;
    }
    if (parsedAmount > cap + 0.005) {
      toast.error(`You can pay at most ${formatJMD(cap, 2)} (what the fleet owes)`);
      return false;
    }
    if (!date) {
      toast.error('Pick the effective date');
      return false;
    }
    if (!workPeriodStart || !workPeriodEnd) {
      toast.error('Pick the settlement week');
      return false;
    }
    if (
      !isSettlementPeriodEnded({
        periodAnchor: workPeriodStart,
        periodEnd: workPeriodEnd,
      })
    ) {
      toast.error(
        settlementPeriodOpenMessage({
          periodAnchor: workPeriodStart,
          periodEnd: workPeriodEnd,
        }),
      );
      return false;
    }
    if (needsReference && !referenceNumber.trim()) {
      toast.error('Add the reference for a bank, mobile or cheque payout');
      return false;
    }
    if (payTo.unchecked.length) {
      toast.error('Check the new account with the driver, then tick the box');
      return false;
    }
    return true;
  };

  const handleContinue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (checking || !validateDetails()) return;
    setChecking(true);
    try {
      await payTo.confirm();
      setStep('check');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save that. Try again.");
    } finally {
      setChecking(false);
    }
  };

  const handleConfirm = async () => {
    // Re-run the checks in case anything changed (e.g. the week closed meanwhile).
    if (!validateDetails()) {
      setStep('details');
      return;
    }
    setIsSubmitting(true);
    try {
      await onSave({
        amount: parsedAmount,
        date,
        paymentMethod,
        referenceNumber: referenceNumber.trim() || undefined,
        notes: notes.trim() || undefined,
        workPeriodStart: workPeriodStart.slice(0, 10),
        workPeriodEnd: workPeriodEnd.slice(0, 10),
      });
      toast.success(
        paymentMethod === 'Cash'
          ? 'Payout recorded'
          : 'Payout saved — waiting for the bank',
      );
      onClose();
    } catch (err: any) {
      // Parent shows the Close Week overlay — do not also dump PERIOD_FROZEN as a toast.
      if (isPeriodFrozenError(err)) return;
      // The driver changed their account while this was open: back to it, to be checked first.
      if (await payTo.recheck()) setStep('details');
      toast.error(err?.message || 'Failed to save payout');
    } finally {
      setIsSubmitting(false);
    }
  };

  const METHOD_LABELS: Record<string, string> = {
    Cash: 'Cash',
    'Bank Transfer': 'Bank transfer',
    'Mobile Money': 'Mobile money',
    Check: 'Cheque',
  };
  const methodLabel = METHOD_LABELS[paymentMethod] ?? paymentMethod;
  const prettyDate = date ? format(new Date(`${date}T12:00:00`), 'd MMM yyyy') : '—';

  const fieldLabel = 'mb-2 block text-sm font-semibold text-[color:var(--rfd-ink)]';
  const fieldBox = 'rfd-input flex h-12 items-center px-4 text-[15px]';

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="rfd rfd-dialog [&>button.absolute]:flex [&>button.absolute]:h-11 [&>button.absolute]:w-11 [&>button.absolute]:items-center [&>button.absolute]:justify-center [&>button.absolute]:!top-3 [&>button.absolute]:!right-3 [&>button.absolute]:rounded-full [&>button.absolute]:hover:bg-slate-100 max-h-[92dvh] overflow-y-auto sm:max-w-[680px] md:p-8 max-md:!mt-0 max-md:!h-[100dvh] max-md:!max-h-[100dvh] max-md:!rounded-none max-md:!pt-[max(16px,var(--safe-t))]">
        {step === 'details' ? (
          <>
            <DialogHeader className="space-y-1 text-left">
              <p className="text-[13px] font-semibold text-[color:var(--rfd-muted)]">Step 1 of 2</p>
              <DialogTitle className="!text-[24px] md:!text-[26px] !font-bold tracking-tight">Pay driver</DialogTitle>
              <DialogDescription className="text-[15px] text-[color:var(--rfd-body)]">
                Pay money the fleet owes {driverName} for one settlement week.
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={(e) => void handleContinue(e)} noValidate className="mt-5 space-y-5">
              <div className="flex flex-col gap-1 rounded-2xl border border-[color:var(--rfd-line)] bg-[color:var(--rfd-panel)] px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <p className="text-[15px] font-bold text-[color:var(--rfd-ink)]">{periodDisplay}</p>
                <p className="rfd-num text-[15px] font-bold text-[color:var(--rfd-primary)]">
                  Fleet owes: {formatJMD(cap, 2)}
                </p>
              </div>

              <div className="grid gap-5 md:grid-cols-2">
              <div>
                <label htmlFor="payout-amount" className={fieldLabel}>Amount</label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[15px] font-semibold text-[color:var(--rfd-ink)]">
                    J$
                  </span>
                  <input
                    id="payout-amount"
                    type="number"
                    step="0.01"
                    min="0"
                    inputMode="decimal"
                    max={cap > 0 ? cap.toFixed(2) : undefined}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    required
                    autoFocus
                    className={`${fieldBox} rfd-num pl-12 text-right`}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="payout-method" className={fieldLabel}>Method</label>
                <div className="relative">
                  <select
                    id="payout-method"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className={`${fieldBox} appearance-none pr-10`}
                  >
                    <option value="Cash">Cash</option>
                    <option value="Bank Transfer">Bank transfer</option>
                    <option value="Mobile Money">Mobile money</option>
                    <option value="Check">Cheque</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--rfd-muted)]" aria-hidden />
                </div>
              </div>
              </div>

              {byBank ? <DriverPayTo driverId={driverId} driverName={driverName} pay={payTo} /> : null}

              <div className="grid gap-5 md:grid-cols-2">
              {needsReference && (
                <div>
                  <label htmlFor="payout-ref" className={fieldLabel}>Reference</label>
                  <input
                    id="payout-ref"
                    value={referenceNumber}
                    onChange={(e) => setReferenceNumber(e.target.value)}
                    placeholder="Transfer or mobile reference"
                    required
                    className={fieldBox}
                  />
                  <p className="mt-2 text-sm text-[color:var(--rfd-body)]">Needed for anything that is not cash.</p>
                </div>
              )}

              <div>
                <label htmlFor="payout-date" className={fieldLabel}>Effective date</label>
                <div className="relative">
                  <Calendar className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--rfd-muted)]" aria-hidden />
                  <input
                    id="payout-date"
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    required
                    className={`${fieldBox} rfd-date-left-icon pl-11`}
                  />
                </div>
              </div>

              </div>

              <div>
                <label htmlFor="payout-notes" className={fieldLabel}>Notes</label>
                <textarea
                  id="payout-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. October settlement, second half"
                  rows={2}
                  className="rfd-input min-h-[80px] resize-none px-4 py-3"
                />
              </div>

              <div className="flex items-start gap-3 rounded-2xl border border-[color:var(--rfd-line)] bg-[color:var(--rfd-panel)] px-4 py-3 text-sm text-[color:var(--rfd-body)]">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--rfd-ink)]" aria-hidden />
                This is a payout. It does not count as cash returned from the driver.
              </div>

              <DialogFooter className="mt-2 flex-col-reverse gap-3 border-t border-[color:var(--rfd-line)] pt-5 sm:flex-row sm:justify-between">
                <button type="button" className="rfd-btn rfd-btn-secondary w-full sm:w-auto" onClick={onClose} disabled={isSubmitting}>
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || checking || payTo.loading || cap < 0.005}
                  className="rfd-btn rfd-btn-primary w-full sm:w-auto sm:min-w-[160px]"
                >
                  Continue
                </button>
              </DialogFooter>
            </form>
          </>
        ) : (
          <>
            <DialogHeader className="space-y-2 text-left">
              <p className="text-[13px] font-semibold text-[color:var(--rfd-muted)]">Step 2 of 2</p>
              <DialogTitle className="!text-[22px] md:!text-[26px] !font-bold !leading-tight tracking-tight">
                Pay {driverName} {formatJMD(parsedAmount, 2)} by {methodLabel.toLowerCase()} for {periodDisplay}?
              </DialogTitle>
              <DialogDescription className="sr-only">
                Check the payout before it is saved.
              </DialogDescription>
            </DialogHeader>

            <dl className="mt-5 divide-y divide-[color:var(--rfd-line)] rounded-2xl bg-[color:var(--rfd-panel)] px-5 text-[15px] md:rounded-none md:border-y md:border-[color:var(--rfd-line)] md:bg-transparent md:px-0">
              <div className="flex items-center justify-between gap-4 py-3.5">
                <dt className="text-[color:var(--rfd-body)]">To</dt>
                <dd className="text-right font-semibold text-[color:var(--rfd-ink)]">{driverName}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-3.5">
                <dt className="text-[color:var(--rfd-body)]">Amount</dt>
                <dd className="rfd-num text-right font-semibold text-[color:var(--rfd-ink)]">{formatJMD(parsedAmount, 2)}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-3.5">
                <dt className="text-[color:var(--rfd-body)]">Method</dt>
                <dd className="text-right font-semibold text-[color:var(--rfd-ink)]">{methodLabel}</dd>
              </div>
              {account ? (
                <div className="flex items-center justify-between gap-4 py-3.5">
                  <dt className="text-[color:var(--rfd-body)]">Account</dt>
                  <dd className="text-right font-semibold text-[color:var(--rfd-ink)]">{account.bankName || 'Bank'} ••{account.last4}</dd>
                </div>
              ) : null}
              {referenceNumber.trim() ? (
                <div className="flex items-center justify-between gap-4 py-3.5">
                  <dt className="text-[color:var(--rfd-body)]">Reference</dt>
                  <dd className="break-all text-right font-semibold text-[color:var(--rfd-ink)]">{referenceNumber.trim()}</dd>
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-4 py-3.5">
                <dt className="text-[color:var(--rfd-body)]">Effective date</dt>
                <dd className="text-right font-semibold text-[color:var(--rfd-ink)]">{prettyDate}</dd>
              </div>
              {notes.trim() ? (
                <div className="flex items-start justify-between gap-4 py-3.5">
                  <dt className="shrink-0 text-[color:var(--rfd-body)]">Notes</dt>
                  <dd className="text-right text-[color:var(--rfd-ink)]">{notes.trim()}</dd>
                </div>
              ) : null}
            </dl>

            <p className="mt-4 text-[15px] text-[color:var(--rfd-body)]">
              {paymentMethod === 'Cash'
                ? 'This records the payout on the driver’s week. Hand over the cash when you save.'
                : 'This records the payout on the driver’s week. It waits for the bank line to match.'}
            </p>

            <div className="mt-5 flex flex-col gap-3">
              <button
                type="button"
                className="rfd-btn rfd-btn-secondary rfd-btn-sm !min-h-[48px] self-start md:!min-h-[44px]"
                onClick={() => setStep('details')}
                disabled={isSubmitting}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden />
                Back
              </button>
              <div className="flex flex-col gap-3 sm:flex-row sm:justify-between">
                <button type="button" className="rfd-btn rfd-btn-secondary w-full sm:w-auto" onClick={onClose} disabled={isSubmitting}>
                  Not now
                </button>
                <button
                  type="button"
                  className="rfd-btn rfd-btn-primary w-full sm:w-auto sm:min-w-[160px]"
                  onClick={() => void handleConfirm()}
                  disabled={isSubmitting}
                  autoFocus
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Saving…
                    </>
                  ) : (
                    'Pay driver'
                  )}
                </button>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
