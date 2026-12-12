/**
 * Expense detail side panel (Stitch Screens 9, 10, 11). One scrolling panel:
 * summary, details, cars, receipts, payments, history, then the buttons.
 * Keeps every old Detail action: submit a draft, record part or full payments, void with a reason.
 */
import React from 'react';
import { AlertCircle, FileText, Loader2, Wallet, X } from 'lucide-react';
import { toast } from 'sonner';
import { usePermissions } from '../../../../hooks/usePermissions';
import { useExpenseHubDocument, useRecordExpensePayment } from '../../../../hooks/useExpenseHub';
import { expenseHubService } from '../../../../services/expenseHubService';
import type { ExpenseAuditEvent, ExpenseDocument } from '../../../../types/expenseHub';
import { bf, dayLabel, jmd } from '../bfUi';
import { CloseButton, HubDialog, PlateBox, Segmented, StatusChip, hub } from './hubParts';
import { docState, isImageReceipt, localYmd, receiptsOf, round2, sharePercent, timeOfDay, todayYmd } from './hubUi';
import { useActorName, useHubCars } from './hubData';
import { MIN_REASON } from './ApprovalsTab';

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
  const n = Number(amount);
  const problem = !(n > 0)
    ? 'Enter how much you paid.'
    : n - remaining > 0.01
      ? `That's more than the ${jmd(remaining, true)} left to pay.`
      : !/^\d{4}-\d{2}-\d{2}$/.test(date)
        ? 'Pick the date you paid.'
        : '';

  const save = async () => {
    if (problem) return;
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
      toast.error(e instanceof Error ? e.message : 'Could not save the payment');
    }
  };

  return (
    <HubDialog labelledBy="hub-pay-title" onClose={onClose} busy={record.isPending} width="max-w-[620px]">
      <div className="flex items-start justify-between">
        <div className={`w-12 h-12 rounded-full flex items-center justify-center ${bf.tone.green}`}>
          <Wallet className="w-5 h-5" aria-hidden />
        </div>
        <CloseButton onClick={onClose} disabled={record.isPending} />
      </div>
      <h2 id="hub-pay-title" className={`${bf.text} text-[22px] leading-[30px] font-semibold mt-4`}>Record a payment</h2>
      <p className={`${bf.body} ${bf.muted} mt-1`}>{jmd(remaining, true)} left to pay</p>

      <label htmlFor="hub-pay-amount" className={`${hub.fieldLabel} mt-6`}>Amount</label>
      <div className="flex gap-3">
        <div className="relative flex-1">
          <span className={`absolute left-4 top-1/2 -translate-y-1/2 ${bf.muted}`}>J$</span>
          <input
            id="hub-pay-amount"
            type="number"
            min="0.01"
            step="0.01"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className={`${hub.input} pl-11 tabular-nums`}
          />
        </div>
        <button type="button" className={`${bf.btn} sm:min-h-[44px] px-4`} onClick={() => setAmount(remaining.toFixed(2))}>
          Pay all
        </button>
      </div>

      <label htmlFor="hub-pay-date" className={`${hub.fieldLabel} mt-5`}>Date paid</label>
      <input id="hub-pay-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={hub.input} />

      <p className={`${hub.fieldLabel} mt-5`}>How it was paid</p>
      <Segmented label="How it was paid" value={method} options={PAY_METHODS} onChange={setMethod} />

      <label htmlFor="hub-pay-note" className={`${hub.fieldLabel} mt-5`}>Note (optional)</label>
      <input
        id="hub-pay-note"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Add a reference number or note..."
        className={hub.input}
      />

      {problem && amount !== '' ? <p className={`${bf.small} ${bf.red} mt-3`}>{problem}</p> : null}
      <div className="mt-6 flex justify-end gap-3">
        <button type="button" className={`${bf.btn} px-6`} onClick={onClose} disabled={record.isPending}>Cancel</button>
        <button type="button" className={`${bf.btnPrimary} px-7`} onClick={save} disabled={Boolean(problem) || record.isPending}>
          {record.isPending ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null}
          Save payment
        </button>
      </div>
    </HubDialog>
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
  const ok = reason.trim().length >= MIN_REASON;
  const save = async () => {
    if (!ok) return;
    setBusy(true);
    try {
      await expenseHubService.voidDocument(doc.id, reason.trim());
      toast.success('Expense voided');
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not void this expense');
    } finally {
      setBusy(false);
    }
  };
  return (
    <HubDialog labelledBy="hub-void-title" onClose={onClose} busy={busy} width="max-w-[560px]">
      <div className="flex items-start justify-between">
        <div className={`w-12 h-12 rounded-full flex items-center justify-center ${bf.tone.red}`}>
          <AlertCircle className="w-5 h-5" aria-hidden />
        </div>
        <CloseButton onClick={onClose} disabled={busy} />
      </div>
      <h2 id="hub-void-title" className={`${bf.text} text-[22px] leading-[30px] font-semibold mt-4`}>Void this expense?</h2>
      <p className={`${bf.body} ${bf.muted} mt-1`}>
        Voiding takes it out of your totals. It stays in the history so you can always see it happened.
      </p>
      <p className={`${bf.body} ${bf.text} mt-4 rounded-lg bg-[#f2f4f6] dark:bg-[#1f1f2a] px-4 py-3`}>
        {doc.description}
        {doc.vendorName ? ` · ${doc.vendorName}` : ''} · {jmd(doc.netAmount, true)}
      </p>
      <label htmlFor="hub-void-reason" className={`${hub.fieldLabel} mt-6`}>Why are you voiding it?</label>
      <textarea id="hub-void-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className={`${hub.input} py-3`} />
      <p className={`${bf.small} ${bf.muted} mt-2`}>At least 8 characters</p>
      <div className="mt-6 flex justify-end gap-3">
        <button type="button" className={`${bf.btn} px-6`} onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className={`${bf.btnDanger} px-7`} onClick={save} disabled={!ok || busy}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null}
          Void expense
        </button>
      </div>
    </HubDialog>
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
      toast.error(e instanceof Error ? e.message : 'Could not send it for approval');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#191c1e]/40 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="hub-detail-title"
        className="w-full sm:max-w-[650px] h-full bg-[#ffffff] dark:bg-[#16161f] shadow-[-12px_0_40px_rgba(25,28,30,0.12)] flex flex-col"
      >
        {query.isLoading ? (
          <div className="p-8 space-y-4" aria-hidden>
            <div className={`${bf.skeleton} h-7 w-48`} />
            <div className={`${bf.skeleton} h-11 w-56`} />
            <div className={`${bf.skeleton} h-4 w-72`} />
            <div className={`${bf.skeleton} h-40 w-full mt-8`} />
          </div>
        ) : query.isError || !doc ? (
          <div className="p-8">
            <div className="flex justify-end"><CloseButton onClick={onClose} /></div>
            <p className={`flex items-center gap-2 mt-6 ${bf.body} ${bf.text}`}>
              <AlertCircle className={`w-[18px] h-[18px] ${bf.red}`} aria-hidden />
              {(query.error as Error)?.message || "Couldn't load this expense."}
            </p>
            <button type="button" className={`${bf.btn} mt-3`} onClick={() => void query.refetch()}>Try again</button>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto">
              <header className={`px-6 sm:px-9 pt-8 pb-6 border-b ${bf.divider}`}>
                <div className="flex items-start justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <h2 id="hub-detail-title" className={`text-[22px] leading-[30px] font-semibold ${bf.text}`}>{doc.description}</h2>
                    <StatusChip state={docState(doc)} />
                  </div>
                  <button type="button" className={`${bf.btn} border-transparent shrink-0`} onClick={onClose}>
                    Close <X className="w-5 h-5" aria-hidden />
                  </button>
                </div>
                <p className={`${bf.kpi} ${bf.text} mt-4`}>{jmd(doc.netAmount, true)}</p>
                <p className={`text-[16px] ${bf.muted} mt-1`}>
                  {[doc.vendorName, withYear(doc.incurredDate), String(doc.category)].filter(Boolean).join(' · ')}
                </p>
                {doc.rejectionReason ? (
                  <p className="mt-4 rounded-lg bg-[#ffdad6] px-4 py-3 text-[14px] text-[#93000a] dark:bg-[#3b1414] dark:text-[#ffb4ab]">
                    Rejected: {doc.rejectionReason}
                  </p>
                ) : null}
                {doc.voidReason ? (
                  <p className="mt-4 rounded-lg bg-[#e6e8ea] px-4 py-3 text-[14px] text-[#464555] dark:bg-[#2a2a35] dark:text-[#a1a1aa]">
                    Voided: {doc.voidReason}
                  </p>
                ) : null}
              </header>

              <div className="px-6 sm:px-9 divide-y divide-[#c7c4d8] dark:divide-[#2a2a35]">
                <section className="py-6">
                  <h3 className={hub.sectionHead}>Details</h3>
                  <dl className="mt-3 space-y-3 text-[16px]">
                    <div className="flex justify-between gap-4"><dt className={bf.muted}>Paid by</dt><dd className={`${bf.text} text-right`}>{payMethodLabel(doc.paymentMethod)}</dd></div>
                    <div className="flex justify-between gap-4"><dt className={bf.muted}>Due</dt><dd className={`${bf.text} text-right`}>{doc.dueDate ? dayLabel(doc.dueDate) : '—'}</dd></div>
                    {doc.taxAmount > 0 ? (
                      <div className="flex justify-between gap-4"><dt className={bf.muted}>GCT in this amount</dt><dd className={`${bf.text} text-right tabular-nums`}>{jmd(doc.taxAmount, true)}</dd></div>
                    ) : null}
                    <div className="flex justify-between gap-4"><dt className={bf.muted}>Notes</dt><dd className={`${bf.text} text-right`}>{doc.notes || '—'}</dd></div>
                  </dl>
                </section>

                <section className="py-6">
                  <h3 className={hub.sectionHead}>{doc.allocations.length > 1 ? 'Cars' : 'Car'}</h3>
                  {doc.allocations.length === 0 ? (
                    <p className={`mt-3 ${bf.body} ${bf.muted}`}>Not for a car (office or company bill)</p>
                  ) : (
                    <div className="mt-3 space-y-3">
                      {doc.allocations.map((a) => {
                        const car = cars.get(a.vehicleId);
                        return (
                          <div key={a.vehicleId} className="flex items-center justify-between gap-3">
                            <span className="flex items-center gap-3 min-w-0">
                              <PlateBox plate={car?.plate || a.vehicleId} />
                              {car?.name ? <span className={`text-[16px] ${bf.text} truncate`}>{car.name}</span> : null}
                            </span>
                            <span className={`${bf.body} ${bf.text} tabular-nums whitespace-nowrap`}>
                              {jmd(a.amount, true)} ({a.sharePercent ?? sharePercent(a.amount, doc.netAmount)}%)
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section className="py-6">
                  <h3 className={hub.sectionHead}>Receipt</h3>
                  {receiptsOf(doc).length === 0 ? (
                    <p className={`mt-3 ${bf.body} ${bf.muted}`}>No receipt added.</p>
                  ) : (
                    <div className="mt-3 space-y-3">
                      {receiptsOf(doc).map((r) => (
                        <div key={r.url} className="flex items-center gap-4 rounded-xl border border-[#c7c4d8] bg-[#f2f4f6] p-3 dark:bg-[#1f1f2a] dark:border-[#2a2a35]">
                          <div className="w-14 h-14 rounded-lg bg-[#ffffff] border border-[#c7c4d8] overflow-hidden flex items-center justify-center shrink-0 dark:bg-[#16161f] dark:border-[#2a2a35]">
                            {isImageReceipt(r) ? (
                              <img src={r.url} alt="" loading="lazy" className="w-full h-full object-cover" />
                            ) : (
                              <FileText className={`w-6 h-6 ${bf.muted}`} aria-hidden />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className={`text-[16px] ${bf.text} truncate`}>{r.fileName}</p>
                            <p className={`${bf.body} ${bf.muted}`}>
                              {r.uploadedAt ? `Uploaded ${dayLabel(localYmd(r.uploadedAt))}` : 'Added with the bill'}
                            </p>
                          </div>
                          <a href={r.url} target="_blank" rel="noopener noreferrer" className={`${bf.btn} shrink-0 px-5`}>
                            View
                          </a>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="py-6">
                  <h3 className={hub.sectionHead}>Payments</h3>
                  {payments.length === 0 ? (
                    <p className={`mt-3 text-[16px] ${bf.muted}`}>
                      Nothing paid yet · <span className={`${bf.text} font-medium`}>{jmd(remaining, true)} left to pay</span>
                    </p>
                  ) : (
                    <div className="mt-3 space-y-2">
                      {payments.map((p) => (
                        <div key={p.id} className="flex items-center justify-between gap-3 text-[16px]">
                          <span className={bf.text}>
                            {dayLabel(p.paymentDate)} · {payMethodLabel(p.paymentMethod)}
                            {p.reference ? ` · ${p.reference}` : ''}
                          </span>
                          <span className={`${bf.text} tabular-nums`}>{jmd(p.amount, true)}</span>
                        </div>
                      ))}
                      <p className={`${bf.body} ${remaining > 0.005 ? bf.text : bf.green} font-medium pt-1`}>
                        {remaining > 0.005 ? `${jmd(remaining, true)} left to pay` : 'Paid in full'}
                      </p>
                    </div>
                  )}
                </section>

                <section className="py-6">
                  <h3 className={hub.sectionHead}>History</h3>
                  <ul className="mt-3 space-y-3">
                    {historyRows(doc, audits).map((h) => (
                      <li key={h.key} className={`flex items-start gap-3 ${bf.body} ${bf.text}`}>
                        <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${/Approved|Payment/.test(h.words) ? 'bg-[#005338]' : /Rejected|Voided/.test(h.words) ? 'bg-[#ba1a1a]' : 'bg-[#777587]'}`} aria-hidden />
                        <span>
                          {h.words} {actorName(h.actor)} · {dayLabel(localYmd(h.at))} · {timeOfDay(h.at)}
                          {h.reason ? <span className={`block ${bf.muted}`}>{h.reason}</span> : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            </div>

            {canPay || canVoid || canSubmit ? (
              <footer className={`px-6 sm:px-9 py-5 border-t ${bf.divider} flex flex-col-reverse sm:flex-row gap-3`}>
                {canSubmit ? (
                  <button type="button" className={`${bf.btnPrimary} flex-1`} disabled={submitting} onClick={() => void submitDraft()}>
                    {submitting ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null}
                    Submit for approval
                  </button>
                ) : null}
                {canPay ? (
                  <button type="button" className={`${bf.btnPrimary} flex-1`} onClick={() => setPaying(true)}>
                    Record payment
                  </button>
                ) : null}
                {canVoid ? (
                  <button type="button" className={`${hub.danger} sm:min-h-[44px] px-7`} onClick={() => setVoiding(true)}>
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
