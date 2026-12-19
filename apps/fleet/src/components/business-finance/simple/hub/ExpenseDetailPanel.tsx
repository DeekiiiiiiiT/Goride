/**
 * Expense detail (Stitch file 13 phone screens 33, 34, 35; desktop keeps the side panel).
 * Phone: a full-screen step with Close at the top left and a sticky bottom bar.
 * One scrolling panel: summary, details, cars, receipts, payments, history, then the buttons.
 * Keeps every old Detail action: submit a draft, record part or full payments, void with a reason.
 * Also opened from Bank & Cards (same props).
 */
import React from 'react';
import { AlertCircle, FileText, Wallet, X } from 'lucide-react';
import { toast } from 'sonner';
import { usePermissions } from '../../../../hooks/usePermissions';
import { useExpenseHubDocument, useRecordExpensePayment } from '../../../../hooks/useExpenseHub';
import { expenseHubService } from '../../../../services/expenseHubService';
import type { ExpenseAuditEvent, ExpenseDocument } from '../../../../types/expenseHub';
import { dayLabel } from '../bfUi';
import { btn, BusyLabel, FailStrip, failReason, headingFont, helpCls, IconCircle, jd, labelCls, MoneyPopup } from '../../bfLook';
import { cn } from '../../../ui/utils';
import { PlateBox, Segmented, StatusChip, hub } from './hubParts';
import { ink, quiet, SmallHead } from './hubLook';
import { docState, isImageReceipt, localYmd, receiptsOf, round2, sharePercent, timeOfDay, todayYmd } from './hubUi';
import { useActorName, useHubCars } from './hubData';
import { dangerSolid, MIN_REASON } from './ApprovalsTab';

const PAYABLE = ['approved', 'posted', 'partially_paid'];
const VOIDABLE = ['submitted', 'approved', 'posted', 'partially_paid', 'paid'];

/** Payment method values match what older bills stored. */
export const PAY_METHODS: Array<[string, string]> = [
  ['Bank Transfer', 'Bank transfer'],
  ['Credit Card', 'Card'],
  ['Cash', 'Cash'],
  ['Own Money', 'My own money'],
];

export function payMethodLabel(v?: string): string {
  if (!v) return '—';
  const hit = PAY_METHODS.find(([value]) => value.toLowerCase() === v.toLowerCase());
  return hit ? hit[1] : v;
}

function withYear(ymd: string): string {
  return `${dayLabel(ymd)} ${ymd.slice(0, 4)}`;
}

export function RecordPaymentDialog({
  doc,
  remaining,
  onClose,
  onDone,
}: {
  doc: ExpenseDocument;
  remaining: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const record = useRecordExpensePayment();
  const [amount, setAmount] = React.useState(remaining.toFixed(2));
  const [date, setDate] = React.useState(todayYmd());
  const [method, setMethod] = React.useState(
    PAY_METHODS.some(([v]) => v === doc.paymentMethod) ? String(doc.paymentMethod) : 'Bank Transfer',
  );
  const [note, setNote] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const busy = record.isPending;
  const n = Number(amount);
  const problem = !(n > 0)
    ? 'Enter how much you paid.'
    : n - remaining > 0.01
      ? `That's more than the ${jd(remaining)} left to pay.`
      : !/^\d{4}-\d{2}-\d{2}$/.test(date)
        ? 'Pick the date you paid.'
        : '';

  const save = async () => {
    if (problem || busy) return;
    setError(null);
    try {
      await record.mutateAsync({
        id: doc.id,
        amount: round2(n),
        paymentDate: date,
        paymentMethod: method,
        reference: note.trim() || undefined,
      });
      toast.success(Math.abs(n - remaining) <= 0.01 ? 'Paid in full' : 'Part payment saved');
      onDone();
    } catch (e) {
      setError(failReason(e) || "Couldn't save the payment. Check your connection and try again.");
    }
  };

  return (
    <MoneyPopup
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      title="Record a payment"
      description={`${jd(remaining)} left to pay`}
      icon={
        <IconCircle tone="emerald" size={48}>
          <Wallet className="h-5 w-5" />
        </IconCircle>
      }
      footer={
        <>
          <button type="button" className={cn(btn.secondary, 'w-full md:w-auto')} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={cn(btn.primary, 'w-full md:w-auto')} onClick={() => void save()} disabled={Boolean(problem) || busy}>
            <BusyLabel busy={busy}>Save payment</BusyLabel>
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <div>
          <label htmlFor="hub-pay-amount" className={labelCls}>
            Amount
          </label>
          <div className="flex gap-3">
            <div className="relative flex-1">
              <span className={cn('absolute left-4 top-1/2 -translate-y-1/2 text-[15px]', quiet)}>J$</span>
              <input
                id="hub-pay-amount"
                type="number"
                min="0.01"
                step="0.01"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                aria-describedby={problem && amount !== '' ? 'hub-pay-problem' : undefined}
                className={cn(hub.input, 'pl-11 tabular-nums')}
              />
            </div>
            <button type="button" className={cn(btn.secondary, 'shrink-0 !px-4')} onClick={() => setAmount(remaining.toFixed(2))}>
              Pay all
            </button>
          </div>
          {problem && amount !== '' ? (
            <p id="hub-pay-problem" className="mt-1.5 text-[13px] font-medium text-[#be123c]">
              {problem}
            </p>
          ) : null}
        </div>
        <div>
          <label htmlFor="hub-pay-date" className={labelCls}>
            Date paid
          </label>
          <input id="hub-pay-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={hub.input} />
        </div>
        <div>
          <p className={labelCls}>How it was paid</p>
          <Segmented label="How it was paid" value={method} options={PAY_METHODS} onChange={setMethod} />
        </div>
        <div>
          <label htmlFor="hub-pay-note" className={labelCls}>
            Note (optional)
          </label>
          <input
            id="hub-pay-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Add a reference number or note..."
            className={hub.input}
          />
        </div>
        {error ? <FailStrip onRetry={() => void save()}>{error}</FailStrip> : null}
      </div>
    </MoneyPopup>
  );
}

export function VoidDialog({
  doc,
  onClose,
  onDone,
}: {
  doc: ExpenseDocument;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const ok = reason.trim().length >= MIN_REASON;
  const save = async () => {
    if (!ok || busy) return;
    setBusy(true);
    setError(null);
    try {
      await expenseHubService.voidDocument(doc.id, reason.trim());
      toast.success('Expense voided');
      onDone();
    } catch (e) {
      setError(failReason(e) || "Couldn't void this expense. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <MoneyPopup
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      title="Void this expense?"
      description="Voiding takes it out of your totals. It stays in the history so you can always see it happened."
      icon={
        <IconCircle tone="rose" size={48}>
          <AlertCircle className="h-5 w-5" />
        </IconCircle>
      }
      footer={
        <>
          <button type="button" className={cn(btn.secondary, 'w-full md:w-auto')} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={cn(dangerSolid, 'w-full md:w-auto')} onClick={() => void save()} disabled={!ok || busy}>
            <BusyLabel busy={busy} busyText="Voiding…">
              Void expense
            </BusyLabel>
          </button>
        </>
      }
    >
      <p className={cn('rounded-2xl bg-[#f5f6fe] px-4 py-3 text-[15px] dark:bg-slate-800/60', ink)}>
        {doc.description}
        {doc.vendorName ? ` · ${doc.vendorName}` : ''} · <span className="tabular-nums">{jd(doc.netAmount)}</span>
      </p>
      <label htmlFor="hub-void-reason" className={cn(labelCls, 'mt-5')}>
        Why are you voiding it?
      </label>
      <textarea
        id="hub-void-reason"
        rows={3}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        aria-describedby="hub-void-help"
        className={cn(hub.input, 'py-3')}
      />
      <p id="hub-void-help" className={helpCls}>
        At least 8 characters
      </p>
      {error ? (
        <div className="mt-4">
          <FailStrip onRetry={() => void save()}>{error}</FailStrip>
        </div>
      ) : null}
    </MoneyPopup>
  );
}

const HISTORY_WORDS: Record<string, string> = {
  create: 'Added by',
  submit: 'Sent for approval by',
  'transition:submitted': 'Sent for approval by',
  'transition:approved': 'Approved by',
  'transition:rejected': 'Rejected by',
  'transition:voided': 'Voided by',
  record_payment: 'Payment recorded by',
};

function historyRows(doc: ExpenseDocument, audits: ExpenseAuditEvent[]) {
  const rows = [...audits]
    .filter((a) => a && a.at && HISTORY_WORDS[a.action])
    .sort((a, b) => a.at.localeCompare(b.at))
    .map((a) => ({ key: a.id, words: HISTORY_WORDS[a.action], actor: a.actorId, at: a.at, reason: a.reason }));
  if (!rows.length) {
    rows.push({ key: 'created', words: 'Added by', actor: doc.createdBy, at: doc.createdAt, reason: undefined });
    if (doc.approvedAt) rows.push({ key: 'approved', words: 'Approved by', actor: doc.approvedBy, at: doc.approvedAt, reason: undefined });
  }
  return rows;
}

const section = 'py-5';
const row = 'flex justify-between gap-4 text-[15px]';

export function ExpenseDetailPanel({
  documentId,
  writesEnabled,
  onClose,
  onChanged,
}: {
  documentId: string;
  writesEnabled: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { can } = usePermissions();
  const query = useExpenseHubDocument(documentId);
  const carsQuery = useHubCars();
  const actorName = useActorName();
  const [paying, setPaying] = React.useState(false);
  const [voiding, setVoiding] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !paying && !voiding && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, paying, voiding]);

  const doc = query.data?.document;
  const payments = query.data?.payments || [];
  const audits = ((query.data?.audits as ExpenseAuditEvent[] | undefined) || []).filter(Boolean);
  const paid = round2(payments.reduce((s, p) => s + (Number(p.amount) || 0), 0));
  const remaining = doc ? round2(doc.netAmount - paid) : 0;
  const cars = new Map((carsQuery.data || []).map((c) => [c.id, c]));

  const canPay = Boolean(doc) && can('expenses.pay') && writesEnabled && PAYABLE.includes(doc!.status) && remaining > 0;
  const canVoid = Boolean(doc) && can('expenses.approve') && writesEnabled && VOIDABLE.includes(doc!.status);
  const canSubmit = Boolean(doc) && can('expenses.create') && writesEnabled && doc!.status === 'draft';

  const submitDraft = async () => {
    if (!doc) return;
    setSubmitting(true);
    try {
      await expenseHubService.submitDocument(doc.id);
      toast.success('Sent for approval');
      onChanged();
    } catch (e) {
      toast.error(failReason(e) || "Couldn't send it for approval. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const phoneClose = (
    <button type="button" className={cn(btn.secondary, '!h-11 shrink-0 !px-4 md:hidden')} onClick={onClose}>
      Close
    </button>
  );
  const deskClose = (
    <button
      type="button"
      aria-label="Close"
      className="-mr-2 hidden h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#475569] hover:bg-[#f5f6fe] md:inline-flex dark:text-slate-300 dark:hover:bg-slate-800"
      onClick={onClose}
    >
      <X className="h-5 w-5" aria-hidden />
    </button>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#0b1026]/40 backdrop-blur-[2px]"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="hub-detail-title"
        className="flex h-[100dvh] w-full flex-col bg-white shadow-[-12px_0_40px_rgba(15,23,42,0.18)] md:max-w-[650px] md:rounded-l-[28px] dark:bg-slate-900"
      >
        {query.isLoading ? (
          <div className="space-y-4 p-6 md:p-8" role="status" aria-label="Loading expense…">
            <div className="flex items-center gap-3">
              {phoneClose}
              <span className="sr-only">Loading expense…</span>
            </div>
            <div className="h-7 w-48 animate-pulse rounded-full bg-[#eef0f6] dark:bg-slate-800" />
            <div className="h-10 w-56 animate-pulse rounded-full bg-[#eef0f6] dark:bg-slate-800" />
            <div className="h-4 w-72 animate-pulse rounded-full bg-[#f5f6fe] dark:bg-slate-800/60" />
            <div className="mt-8 h-40 w-full animate-pulse rounded-2xl bg-[#f5f6fe] dark:bg-slate-800/60" />
          </div>
        ) : query.isError || !doc ? (
          <div className="p-6 md:p-8">
            <div className="flex justify-between">
              {phoneClose}
              <span />
              {deskClose}
            </div>
            <div role="alert" className="mt-8 flex flex-col items-center gap-3 text-center">
              <IconCircle tone="rose" size={48}>
                <AlertCircle className="h-5 w-5" />
              </IconCircle>
              <p className={cn('text-[17px] font-bold', ink)} style={headingFont}>
                Couldn&apos;t load this expense.
              </p>
              <p className={cn('text-[15px]', quiet)}>{failReason(query.error) || 'Check your connection and try again.'}</p>
              <button type="button" className={btn.secondary} onClick={() => void query.refetch()}>
                Try again
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto">
              <header className="border-b border-[#f0f2f8] px-5 pb-6 pt-[max(16px,env(safe-area-inset-top,0px))] md:px-9 md:pt-8 dark:border-slate-800">
                <div className="mb-4 md:hidden">{phoneClose}</div>
                <div className="flex items-start justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <h2 id="hub-detail-title" className={cn('text-[22px] font-bold leading-[30px]', ink)} style={headingFont}>
                      {doc.description}
                    </h2>
                    <StatusChip state={docState(doc)} />
                  </div>
                  {deskClose}
                </div>
                <p className={cn('mt-4 text-[28px] font-bold leading-9 tabular-nums md:text-[32px] md:font-extrabold md:leading-10', ink)} style={headingFont}>
                  {jd(doc.netAmount)}
                </p>
                <p className={cn('mt-1 text-[15px]', quiet)}>
                  {[doc.vendorName, withYear(doc.incurredDate), String(doc.category)].filter(Boolean).join(' · ')}
                </p>
                {doc.rejectionReason ? (
                  <p className="mt-4 rounded-2xl bg-[#ffe4e6] px-4 py-3 text-[14px] text-[#be123c] dark:bg-rose-950/40 dark:text-rose-300">
                    Rejected: {doc.rejectionReason}
                  </p>
                ) : null}
                {doc.voidReason ? (
                  <p className="mt-4 rounded-2xl bg-[#f1f5f9] px-4 py-3 text-[14px] text-[#334155] dark:bg-slate-800 dark:text-slate-300">
                    Voided: {doc.voidReason}
                  </p>
                ) : null}
              </header>

              <div className="divide-y divide-[#f0f2f8] px-5 md:px-9 dark:divide-slate-800">
                <section className={section}>
                  <SmallHead>Details</SmallHead>
                  <dl className="mt-3 space-y-3">
                    <div className={row}>
                      <dt className={quiet}>Paid by</dt>
                      <dd className={cn('text-right', ink)}>{payMethodLabel(doc.paymentMethod)}</dd>
                    </div>
                    <div className={row}>
                      <dt className={quiet}>Due</dt>
                      <dd className={cn('text-right', ink)}>{doc.dueDate ? withYear(doc.dueDate) : '—'}</dd>
                    </div>
                    {doc.taxAmount > 0 ? (
                      <div className={row}>
                        <dt className={quiet}>GCT in this amount</dt>
                        <dd className={cn('text-right tabular-nums', ink)}>{jd(doc.taxAmount)}</dd>
                      </div>
                    ) : null}
                    <div className={row}>
                      <dt className={quiet}>Notes</dt>
                      <dd className={cn('text-right', ink)}>{doc.notes || '—'}</dd>
                    </div>
                  </dl>
                </section>

                <section className={section}>
                  <SmallHead>{doc.allocations.length > 1 ? 'Cars' : 'Car'}</SmallHead>
                  {doc.allocations.length === 0 ? (
                    <p className={cn('mt-3 text-[15px]', quiet)}>Not for a car (office or company bill)</p>
                  ) : (
                    <div className="mt-3 space-y-3">
                      {doc.allocations.map((a) => {
                        const car = cars.get(a.vehicleId);
                        return (
                          <div key={a.vehicleId} className="flex items-center justify-between gap-3">
                            <span className="flex min-w-0 items-center gap-2.5">
                              <PlateBox plate={car?.plate || a.vehicleId} />
                              {car?.name ? <span className={cn('truncate text-[15px]', ink)}>{car.name}</span> : null}
                            </span>
                            <span className={cn('whitespace-nowrap text-[15px] tabular-nums', ink)}>
                              {jd(a.amount)} ({a.sharePercent ?? sharePercent(a.amount, doc.netAmount)}%)
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section className={section}>
                  <SmallHead>Receipt</SmallHead>
                  {receiptsOf(doc).length === 0 ? (
                    <p className={cn('mt-3 text-[15px]', quiet)}>No receipt added.</p>
                  ) : (
                    <div className="mt-3 space-y-3">
                      {receiptsOf(doc).map((r) => (
                        <div key={r.url} className="flex items-center gap-3 rounded-2xl bg-[#f5f6fe] p-3 dark:bg-slate-800/60">
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#d7dbe8] bg-white dark:border-slate-600 dark:bg-slate-900">
                            {isImageReceipt(r) ? (
                              <img src={r.url} alt="" loading="lazy" className="h-full w-full object-cover" />
                            ) : (
                              <FileText className="h-5 w-5 text-[#4f46e5]" aria-hidden />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className={cn('truncate text-[15px] font-medium', ink)}>{r.fileName}</p>
                            <p className={cn('text-[13px]', quiet)}>
                              {r.uploadedAt ? `Uploaded ${dayLabel(localYmd(r.uploadedAt))}` : 'Added with the bill'}
                            </p>
                          </div>
                          <a href={r.url} target="_blank" rel="noopener noreferrer" className={cn(btn.secondary, 'shrink-0 !px-5')}>
                            View
                          </a>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className={section}>
                  <SmallHead>Payments</SmallHead>
                  {payments.length === 0 ? (
                    <p className={cn('mt-3 text-[15px]', quiet)}>
                      Nothing paid yet · <span className={cn('font-semibold tabular-nums', ink)}>{jd(remaining)} left to pay</span>
                    </p>
                  ) : (
                    <div className="mt-3 space-y-2">
                      {payments.map((p) => (
                        <div key={p.id} className={cn(row, 'items-start')}>
                          <span className={ink}>
                            {dayLabel(p.paymentDate)} · {payMethodLabel(p.paymentMethod)}
                            {p.reference ? ` · ${p.reference}` : ''}
                          </span>
                          <span className={cn('whitespace-nowrap tabular-nums', ink)}>{jd(p.amount)}</span>
                        </div>
                      ))}
                      <p className={cn('pt-1 text-[15px] font-semibold tabular-nums', remaining > 0.005 ? ink : 'text-[#047857] dark:text-emerald-300')}>
                        {remaining > 0.005 ? `${jd(remaining)} left to pay` : 'Paid in full'}
                      </p>
                    </div>
                  )}
                </section>

                <section className={section}>
                  <SmallHead>History</SmallHead>
                  <ul className="mt-3 space-y-3">
                    {historyRows(doc, audits).map((h) => (
                      <li key={h.key} className={cn('flex items-start gap-3 text-[15px]', ink)}>
                        <span
                          className={`mt-2 h-2 w-2 shrink-0 rounded-full ${/Approved|Payment/.test(h.words) ? 'bg-[#059669]' : /Rejected|Voided/.test(h.words) ? 'bg-[#e11d48]' : 'bg-[#94a3b8]'}`}
                          aria-hidden
                        />
                        <span>
                          {h.words} {actorName(h.actor)} · {withYear(localYmd(h.at))} · {timeOfDay(h.at)}
                          {h.reason ? <span className={cn('block', quiet)}>{h.reason}</span> : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            </div>

            {canPay || canVoid || canSubmit ? (
              <footer className="flex shrink-0 flex-col gap-3 border-t border-[#f0f2f8] bg-white px-5 pb-[max(16px,env(safe-area-inset-bottom,0px))] pt-4 md:flex-row md:px-9 md:py-5 dark:border-slate-800 dark:bg-slate-900">
                {canSubmit ? (
                  <button type="button" className={cn(btn.primary, 'w-full md:flex-1')} disabled={submitting} onClick={() => void submitDraft()}>
                    <BusyLabel busy={submitting} busyText="Sending…">
                      Submit for approval
                    </BusyLabel>
                  </button>
                ) : null}
                {canPay ? (
                  <button type="button" className={cn(btn.primary, 'w-full md:flex-1')} onClick={() => setPaying(true)}>
                    Record payment
                  </button>
                ) : null}
                {canVoid ? (
                  <button type="button" className={cn(hub.danger, 'w-full md:w-auto md:!px-7')} onClick={() => setVoiding(true)}>
                    Void expense
                  </button>
                ) : null}
              </footer>
            ) : null}
          </>
        )}
      </aside>

      {paying && doc ? (
        <RecordPaymentDialog
          doc={doc}
          remaining={remaining}
          onClose={() => setPaying(false)}
          onDone={() => {
            setPaying(false);
            onChanged();
          }}
        />
      ) : null}
      {voiding && doc ? (
        <VoidDialog
          doc={doc}
          onClose={() => setVoiding(false)}
          onDone={() => {
            setVoiding(false);
            onChanged();
          }}
        />
      ) : null}
    </div>
  );
}
