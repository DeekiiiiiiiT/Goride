/**
 * Cash Wallet write-off — company forgives driver cash still owed for a Settlement Week.
 * Never writes Payment_Received / Cash Collection (would inflate cash returned / BF money-in).
 */
import React, { useEffect, useState } from 'react';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogFooter as DialogFooter,
} from '../ui/responsive-dialog';
import { toast } from 'sonner';
import { Loader2, Calendar } from 'lucide-react';
import { formatJMD } from '../../utils/formatJMD';
import { format } from 'date-fns';
import {
  isSettlementPeriodEnded,
  settlementPeriodOpenMessage,
} from '../../utils/settlementPeriodGate';

export type CashWriteOffSavePayload = {
  amount: number;
  date: string;
  reason: string;
  notes?: string;
  workPeriodStart: string;
  workPeriodEnd: string;
};

interface CashWriteOffModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (payload: CashWriteOffSavePayload) => Promise<void>;
  driverName: string;
  /** Max writable amount = cash still owed for the locked week. */
  maxAmount: number;
  workPeriodStart: string;
  workPeriodEnd: string;
  weekLabel?: string;
}

export function CashWriteOffModal({
  isOpen,
  onClose,
  onSave,
  driverName,
  maxAmount,
  workPeriodStart,
  workPeriodEnd,
  weekLabel,
}: CashWriteOffModalProps) {
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [reasonMissing, setReasonMissing] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setDate(format(new Date(), 'yyyy-MM-dd'));
    setReason('');
    setReasonMissing(false);
    setNotes('');
    // Round to cents so HTML max= and prefilled amount never disagree (float noise).
    const rounded = Math.round(Math.max(0, Number(maxAmount) || 0) * 100) / 100;
    setAmount(rounded > 0.005 ? rounded.toFixed(2) : '');
  }, [isOpen, maxAmount, workPeriodStart]);

  const cap = Math.round(Math.max(0, Number(maxAmount) || 0) * 100) / 100;
  const periodDisplay =
    weekLabel ||
    (workPeriodStart && workPeriodEnd
      ? `${format(new Date(`${workPeriodStart.slice(0, 10)}T12:00:00`), 'MMM d')} – ${format(new Date(`${workPeriodEnd.slice(0, 10)}T12:00:00`), 'MMM d, yyyy')}`
      : '—');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Math.round((Number(amount) || 0) * 100) / 100;
    if (!(parsed > 0.005)) {
      toast.error('Enter a write-off amount greater than zero');
      return;
    }
    if (parsed > cap + 0.005) {
      toast.error(`You can write off at most ${formatJMD(cap, 2)} (the cash still owed)`);
      return;
    }
    if (!date) {
      toast.error('Pick the effective date');
      return;
    }
    if (!workPeriodStart || !workPeriodEnd) {
      toast.error('Pick the settlement week');
      return;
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
      return;
    }
    const reasonTrim = reason.trim();
    if (!reasonTrim) {
      setReasonMissing(true);
      toast.error('A reason is required for write-offs');
      return;
    }

    setIsSubmitting(true);
    try {
      await onSave({
        amount: parsed,
        date,
        reason: reasonTrim,
        notes: notes.trim() || undefined,
        workPeriodStart: workPeriodStart.slice(0, 10),
        workPeriodEnd: workPeriodEnd.slice(0, 10),
      });
      toast.success('Cash balance written off');
      onClose();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save write-off');
    } finally {
      setIsSubmitting(false);
    }
  };

  const fieldLabel = 'mb-2 block text-sm font-semibold text-[color:var(--rfd-ink)]';
  const fieldBox = 'rfd-input flex h-12 items-center px-4 text-[15px]';

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="rfd rfd-dialog [&>button.absolute]:flex [&>button.absolute]:h-11 [&>button.absolute]:w-11 [&>button.absolute]:items-center [&>button.absolute]:justify-center [&>button.absolute]:!top-3 [&>button.absolute]:!right-3 [&>button.absolute]:rounded-full [&>button.absolute]:hover:bg-slate-100 max-h-[92dvh] overflow-y-auto sm:max-w-[680px] md:p-8 max-md:!mt-0 max-md:!h-[100dvh] max-md:!max-h-[100dvh] max-md:!rounded-none max-md:!pt-[max(16px,env(safe-area-inset-top,0px))]">
        <DialogHeader className="space-y-1 text-left">
          <DialogTitle className="!text-[24px] md:!text-[26px] !font-bold tracking-tight">Write off cash</DialogTitle>
          <DialogDescription className="text-[15px] text-[color:var(--rfd-body)]">
            Forgive cash {driverName} still owes. This is a company loss and does not count as cash returned.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-5">
          <div className="rounded-2xl border border-[color:var(--rfd-line)] bg-[color:var(--rfd-panel)] px-5 py-4">
            <p className="text-[15px] font-bold text-[color:var(--rfd-ink)]">{periodDisplay}</p>
            <p className="mt-0.5 text-sm text-[color:var(--rfd-body)]">
              Most you can write off: <span className="rfd-num font-semibold">{formatJMD(cap, 2)}</span>
            </p>
          </div>

          <div>
            <label htmlFor="writeoff-amount" className={fieldLabel}>Amount</label>
            <div className="relative">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[15px] font-semibold text-[color:var(--rfd-body)]">
                J$
              </span>
              <input
                id="writeoff-amount"
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                max={cap > 0 ? cap.toFixed(2) : undefined}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
                className={`${fieldBox} rfd-num pl-12 text-right`}
              />
            </div>
          </div>

          <div>
            <label htmlFor="writeoff-date" className={fieldLabel}>Effective date</label>
            <div className="relative [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none">
              <Calendar className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--rfd-muted)]" aria-hidden />
              <input
                id="writeoff-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className={`${fieldBox} rfd-date-left-icon pl-11`}
              />
            </div>
          </div>

          <div>
            <label htmlFor="writeoff-reason" className={fieldLabel}>Reason (required)</label>
            <input
              id="writeoff-reason"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (e.target.value.trim()) setReasonMissing(false);
              }}
              placeholder="Why is this balance being written off?"
              required
              aria-invalid={reasonMissing || undefined}
              aria-describedby={reasonMissing ? 'writeoff-reason-error' : undefined}
              className={`${fieldBox} ${reasonMissing ? '!border-rose-600 focus:!shadow-[0_0_0_3px_rgba(225,29,72,0.18)]' : ''}`}
            />
            {reasonMissing ? (
              <p id="writeoff-reason-error" className="mt-2 text-sm font-medium text-rose-700 dark:text-rose-300">
                Enter a reason for this write-off
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="writeoff-notes" className={fieldLabel}>Notes (optional)</label>
            <textarea
              id="writeoff-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Anything else worth keeping."
              rows={3}
              className="rfd-input min-h-[96px] resize-none px-4 py-3"
            />
          </div>

          <DialogFooter className="mt-2 flex-col-reverse gap-3 border-t border-[color:var(--rfd-line)] pt-5 sm:flex-row sm:justify-between">
            <button type="button" className="rfd-btn rfd-btn-secondary w-full sm:w-auto" onClick={onClose} disabled={isSubmitting}>
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || cap < 0.005}
              className="rfd-btn w-full border-0 bg-red-700 text-white hover:bg-red-800 sm:w-auto"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving…
                </>
              ) : (
                'Write off cash'
              )}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
