/**
 * Payment / write-off / payout / delete dialogs for Driver Detail.
 * Modal open state lives here; parent opens via setters returned from useDriverDetailModals.
 * Namespace React — Vite HMR must not TDZ useState (ROAM-FLEET-1X).
 */
import * as React from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { LogCashPaymentModal } from './LogCashPaymentModal';
import { CashWriteOffModal, type CashWriteOffSavePayload } from './CashWriteOffModal';
import { RecordPayoutModal, type RecordPayoutSavePayload } from './RecordPayoutModal';
import { PermissionGate } from '../auth/PermissionGate';
import type { FinancialTransaction } from '../../types/data';
import {
  isCashWriteOffTransaction,
  isDriverPayoutTransaction,
} from '../../utils/driverCashPayment';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog';
import * as Lucide from 'lucide-react';
import { toast } from 'sonner';
import { formatJMD } from '../../utils/formatJMD';

const { AlertTriangle, Copy, FileX2, History, Loader2, Undo2 } = Lucide;

export type PaymentModalState = {
  isOpen: boolean;
  initialWorkPeriodStart?: string;
  initialWorkPeriodEnd?: string;
  initialAmount?: number;
  editingTransaction?: FinancialTransaction;
};

export type WriteOffModalState = {
  isOpen: boolean;
  workPeriodStart: string;
  workPeriodEnd: string;
  maxAmount: number;
};

export type PayoutModalState = {
  isOpen: boolean;
  workPeriodStart: string;
  workPeriodEnd: string;
  maxAmount: number;
};

export function useDriverDetailModals() {
  const [paymentModalState, setPaymentModalState] = React.useState<PaymentModalState>({
    isOpen: false,
  });
  const [writeOffModalState, setWriteOffModalState] = React.useState<WriteOffModalState>({
    isOpen: false,
    workPeriodStart: '',
    workPeriodEnd: '',
    maxAmount: 0,
  });
  const [payoutModalState, setPayoutModalState] = React.useState<PayoutModalState>({
    isOpen: false,
    workPeriodStart: '',
    workPeriodEnd: '',
    maxAmount: 0,
  });
  const [transactionToDelete, setTransactionToDelete] = React.useState<string | null>(null);

  return {
    paymentModalState,
    setPaymentModalState,
    writeOffModalState,
    setWriteOffModalState,
    payoutModalState,
    setPayoutModalState,
    transactionToDelete,
    setTransactionToDelete,
  };
}

type SettlementPeriod = {
  start: Date;
  end: Date;
  amountOwed: number;
  amountPaid: number;
  balance: number;
  status: string;
};

export type DriverDetailModalsProps = {
  driverName: string;
  /** Default cash owed when payment modal has no initialAmount. */
  callOutstanding: number;
  logCashPeriods: SettlementPeriod[];
  transactions: FinancialTransaction[];
  paymentModalState: PaymentModalState;
  setPaymentModalState: React.Dispatch<React.SetStateAction<PaymentModalState>>;
  writeOffModalState: WriteOffModalState;
  setWriteOffModalState: React.Dispatch<React.SetStateAction<WriteOffModalState>>;
  payoutModalState: PayoutModalState;
  setPayoutModalState: React.Dispatch<React.SetStateAction<PayoutModalState>>;
  transactionToDelete: string | null;
  setTransactionToDelete: React.Dispatch<React.SetStateAction<string | null>>;
  onSavePayment: (payment: {
    id?: string;
    amount: number;
    date: string;
    notes: string;
    paymentMethod: string;
    referenceNumber?: string;
    transactionType: 'payment' | 'float' | 'adjustment';
    workPeriodStart?: string;
    workPeriodEnd?: string;
  }) => Promise<void>;
  onSaveCashWriteOff: (payload: CashWriteOffSavePayload) => Promise<void>;
  driverId: string;
  onSaveDriverPayout: (payload: RecordPayoutSavePayload) => Promise<void>;
  onConfirmDeleteTransaction: () => Promise<void>;
  /** A delete is in flight: confirm button disabled, dialog stays open. */
  deleteInProgress?: boolean;
  tripGapDiagOpen: boolean;
  setTripGapDiagOpen: (open: boolean) => void;
  tripGapDiagResult: unknown;
  /** Runs the trip check again (Try again). Optional: the button hides without it. */
  onRetryTripGapDiag?: () => void;
  /** The trip check is running. */
  tripGapDiagLoading?: boolean;
};

export function DriverDetailModals({
  driverName,
  callOutstanding,
  logCashPeriods,
  transactions,
  paymentModalState,
  setPaymentModalState,
  writeOffModalState,
  setWriteOffModalState,
  payoutModalState,
  setPayoutModalState,
  transactionToDelete,
  setTransactionToDelete,
  onSavePayment,
  onSaveCashWriteOff,
  driverId,
  onSaveDriverPayout,
  onConfirmDeleteTransaction,
  deleteInProgress = false,
  tripGapDiagOpen,
  setTripGapDiagOpen,
  tripGapDiagResult,
  onRetryTripGapDiag,
  tripGapDiagLoading = false,
}: DriverDetailModalsProps) {
  const [showRawCheck, setShowRawCheck] = React.useState(false);
  const deleteTarget = transactionToDelete
    ? transactions.find((t) => t.id === transactionToDelete)
    : undefined;
  const deletingWriteOff = isCashWriteOffTransaction(deleteTarget);
  const deletingPayout = isDriverPayoutTransaction(deleteTarget);

  return (
    <>
      {/* Trip ↔ Ledger gap diagnostic (server: GET /ledger/diagnostic-trip-ledger-gap) */}
      <Dialog
        open={tripGapDiagOpen}
        onOpenChange={(open) => {
          setTripGapDiagOpen(open);
          if (!open) setShowRawCheck(false);
        }}
      >
        <DialogContent
          className={`rfd rfd-dialog flex max-h-[85vh] w-full max-w-[680px] flex-col gap-0 overflow-y-auto sm:max-w-[680px] ${SHEET_ON_PHONE}`}
        >
          <DialogHeader className="pr-10 text-left">
            <DialogTitle>Check trips and money match</DialogTitle>
            <DialogDescription className="sr-only">
              Checks that every completed trip in these dates has its money recorded.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-[160px] py-6">
            {tripGapDiagResult && !tripGapDiagLoading ? (
              <TripMoneyCheckSummary result={tripGapDiagResult} />
            ) : (
              <div
                className="flex flex-col items-center justify-center gap-3 rounded-2xl bg-[var(--rfd-panel)] px-6 py-10"
                role="status"
              >
                <Loader2 className="h-6 w-6 animate-spin text-[var(--rfd-primary)]" aria-hidden="true" />
                <p className="text-[14px] font-medium text-[var(--rfd-ink)]">Checking…</p>
              </div>
            )}
            {tripGapDiagResult && showRawCheck ? (
              <pre
                className="mt-4 max-h-[40vh] overflow-auto whitespace-pre-wrap break-words rounded-2xl bg-[var(--rfd-panel)] p-4 font-mono text-[12px] text-slate-700 dark:text-slate-300"
                data-testid="trip-check-raw"
              >
                {JSON.stringify(tripGapDiagResult, null, 2)}
              </pre>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-3 border-t border-[var(--rfd-line)] pt-4">
            {tripGapDiagResult ? (
              <>
                {onRetryTripGapDiag ? (
                  <button
                    type="button"
                    className="rfd-btn rfd-btn-secondary"
                    disabled={tripGapDiagLoading}
                    onClick={onRetryTripGapDiag}
                  >
                    Try again
                  </button>
                ) : null}
                <button
                  type="button"
                  className="rfd-btn rfd-btn-secondary"
                  onClick={() =>
                    navigator.clipboard
                      .writeText(JSON.stringify(tripGapDiagResult, null, 2))
                      .then(() => toast.success('Copied'))
                  }
                >
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  Copy
                </button>
                <button
                  type="button"
                  className="ml-auto min-h-11 rounded-xl px-3 text-[14px] font-semibold text-[var(--rfd-ink)] hover:bg-[var(--rfd-hover)]"
                  aria-expanded={showRawCheck}
                  onClick={() => setShowRawCheck((v) => !v)}
                >
                  {showRawCheck ? 'Hide raw data' : 'Show raw data'}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="rfd-btn rfd-btn-secondary ml-auto max-sm:w-full"
                onClick={() => setTripGapDiagOpen(false)}
              >
                Close
              </button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <PermissionGate permission="transactions.edit" fallback={null}>
        <LogCashPaymentModal
          isOpen={paymentModalState.isOpen}
          onClose={() => setPaymentModalState({ isOpen: false })}
          onSave={onSavePayment}
          driverName={driverName}
          cashOwed={
            paymentModalState.initialAmount != null
              ? paymentModalState.initialAmount
              : callOutstanding
          }
          initialWorkPeriodStart={paymentModalState.initialWorkPeriodStart}
          initialWorkPeriodEnd={paymentModalState.initialWorkPeriodEnd}
          initialAmount={paymentModalState.initialAmount}
          initialTransaction={paymentModalState.editingTransaction}
          periods={logCashPeriods}
        />
        <CashWriteOffModal
          isOpen={writeOffModalState.isOpen}
          onClose={() =>
            setWriteOffModalState({
              isOpen: false,
              workPeriodStart: '',
              workPeriodEnd: '',
              maxAmount: 0,
            })
          }
          onSave={onSaveCashWriteOff}
          driverName={driverName}
          maxAmount={writeOffModalState.maxAmount}
          workPeriodStart={writeOffModalState.workPeriodStart}
          workPeriodEnd={writeOffModalState.workPeriodEnd}
        />
        <RecordPayoutModal
          isOpen={payoutModalState.isOpen}
          onClose={() =>
            setPayoutModalState({
              isOpen: false,
              workPeriodStart: '',
              workPeriodEnd: '',
              maxAmount: 0,
            })
          }
          onSave={onSaveDriverPayout}
          driverId={driverId}
          driverName={driverName}
          maxAmount={payoutModalState.maxAmount}
          workPeriodStart={payoutModalState.workPeriodStart}
          workPeriodEnd={payoutModalState.workPeriodEnd}
        />
      </PermissionGate>
      <PermissionGate permission="transactions.edit" fallback={null}>
        <AlertDialog
          open={!!transactionToDelete}
          onOpenChange={(open) => !open && !deleteInProgress && setTransactionToDelete(null)}
        >
          <AlertDialogContent className="rfd rfd-dialog max-w-[440px] gap-0 sm:max-w-[440px]">
            <AlertDialogHeader className="text-left">
              <span
                className="mb-4 flex h-12 w-12 items-center justify-center max-sm:hidden rounded-2xl bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300"
                aria-hidden="true"
              >
                {deletingWriteOff ? (
                  <History className="h-6 w-6" />
                ) : deletingPayout ? (
                  <Undo2 className="h-6 w-6" />
                ) : (
                  <FileX2 className="h-6 w-6" />
                )}
              </span>
              <AlertDialogTitle className="!text-[22px]">
                {deletingWriteOff
                  ? 'Undo this write-off?'
                  : deletingPayout
                    ? 'Undo this payout?'
                    : 'Delete this entry?'}
              </AlertDialogTitle>
              <AlertDialogDescription className="!text-[15px] leading-6">
                {deleteConfirmSentence(deleteTarget, deletingWriteOff, deletingPayout)}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="mt-6 flex-row justify-between gap-3 sm:mt-8 sm:justify-between [&>*]:max-sm:flex-1">
              <AlertDialogCancel
                disabled={deleteInProgress}
                className="mt-0 bg-[var(--rfd-card)] border-[1.5px] border-[var(--rfd-border)] text-[var(--rfd-ink)] hover:bg-[var(--rfd-hover)]"
              >
                Not now
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => {
                  // Keep the dialog open until the server answers; the hook closes it.
                  e.preventDefault();
                  if (deleteInProgress) return;
                  void onConfirmDeleteTransaction();
                }}
                disabled={deleteInProgress}
                aria-busy={deleteInProgress || undefined}
                className={
                  deletingWriteOff || deletingPayout
                    ? 'border-[1.5px] border-rose-600 bg-[var(--rfd-card)] text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/40'
                    : 'bg-rose-700 text-white hover:bg-rose-800'
                }
              >
                {deleteInProgress
                  ? deletingWriteOff || deletingPayout
                    ? 'Undoing…'
                    : 'Deleting…'
                  : deletingWriteOff
                    ? 'Undo write-off'
                    : deletingPayout
                      ? 'Undo payout'
                      : 'Delete entry'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </PermissionGate>
    </>
  );
}

/** Phone: pop-ups sit at the bottom like a sheet (Stitch phone screens). */
const SHEET_ON_PHONE =
  'max-sm:!top-auto max-sm:!bottom-0 max-sm:!left-0 max-sm:!translate-x-0 max-sm:!translate-y-0 max-sm:!max-w-full max-sm:!rounded-b-none max-sm:!rounded-t-[28px]';

/** Size only (no minus sign): the words around it say which way the money goes. */
const MONEY = (n: number) => formatJMD(Math.abs(n), 2);

/** '2026-11-02' + '2026-11-08' → 'Nov 2 – Nov 8, 2026'. */
function plainWeek(start?: unknown, end?: unknown): string | null {
  const parse = (v: unknown) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v ?? ''));
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  };
  const s = parse(start);
  if (!s) return null;
  const e = parse(end);
  const short = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const year = (d: Date) => d.getFullYear();
  if (!e) return `${short(s)}, ${year(s)}`;
  return `${short(s)} – ${short(e)}, ${year(e)}`;
}

function deleteConfirmSentence(
  t: FinancialTransaction | undefined,
  writeOff: boolean,
  payout: boolean,
): string {
  const amount = t && Number.isFinite(t.amount) ? MONEY(t.amount) : null;
  const meta = (t?.metadata || {}) as { workPeriodStart?: string; workPeriodEnd?: string };
  const week = plainWeek(meta.workPeriodStart, meta.workPeriodEnd);
  if (writeOff) {
    return amount && week
      ? `${amount} goes back onto cash still held for ${week}.`
      : 'The cash for that settlement week shows as still held again. Business Finance updates too.';
  }
  if (payout) {
    return amount && week
      ? `${amount} goes back onto what the fleet owes for ${week}.`
      : 'The pay for that settlement week shows as owed to the driver again.';
  }
  if (amount && week) return `The ${amount} entry for ${week} will be removed. This can't be undone.`;
  if (amount) return `The ${amount} entry will be removed. This can't be undone.`;
  return "This entry will be removed. This can't be undone.";
}

const CHECK_PLATFORM_COLORS: Record<string, string> = {
  Uber: '#0ea5e9',
  InDrive: '#059669',
  Roam: '#4f46e5',
};

/** Plain summary of the trip ↔ money check (the raw reply stays under "Show raw data"). */
function TripMoneyCheckSummary({ result }: { result: any }) {
  const missing = Number(result?.gap?.missingAfterOrgScope) || 0;
  const tripsBy = (result?.tripsEligibleCompletedWithMoney?.byPlatform || {}) as Record<string, number>;
  const recordedBy = (result?.ledgerFareEarning?.byPlatformAfterScope || {}) as Record<string, number>;
  const sample: Array<{ id: string; platform?: string; date?: string }> =
    Array.isArray(result?.gap?.sampleMissingTripIdsNoLedgerAtAll) ? result.gap.sampleMissingTripIdsNoLedgerAtAll : [];
  if (result?.success !== true) {
    return (
      <p className="rounded-2xl bg-rose-50 px-4 py-3 text-[14px] text-rose-900" role="alert">
        The check couldn&apos;t run. Try again in a moment.
      </p>
    );
  }
  const platforms = Object.keys(tripsBy).sort((a, b) => (tripsBy[b] || 0) - (tripsBy[a] || 0));
  return (
    <div className="space-y-5">
      <p className="text-[17px] font-semibold leading-6 text-[var(--rfd-ink)]">
        {missing === 0
          ? 'Every completed trip has its money recorded.'
          : `${missing} trip${missing === 1 ? ' has' : 's have'} no money recorded.`}
      </p>
      {platforms.length > 0 ? (
        <ul className="space-y-3 text-[15px] text-[var(--rfd-body)]">
          {platforms.map((p) => {
            const trips = Number(tripsBy[p]) || 0;
            const gap = Math.max(0, trips - (Number(recordedBy[p]) || 0));
            return (
              <li key={p} className="flex items-center gap-3">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: CHECK_PLATFORM_COLORS[p] || '#64748b' }}
                  aria-hidden="true"
                />
                <span>
                  {p} —{' '}
                  {gap === 0
                    ? `all ${trips} trip${trips === 1 ? ' has' : 's have'} a fare entry`
                    : `${gap} trip${gap === 1 ? '' : 's'} missing`}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
      {missing > 0 ? (
        <div className="flex gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-[14px] leading-6 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
          <div className="min-w-0">
            <p>Repair on Overview adds the missing money. The totals change once it finishes.</p>
            {sample.length > 0 ? (
              <ul className="mt-2 space-y-1 text-[13px]">
                {sample.slice(0, 10).map((t) => (
                  <li key={t.id}>
                    {t.date ? String(t.date).slice(0, 10) : 'No date'} · {t.platform || 'Trip'} · …{String(t.id).slice(-6)}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
