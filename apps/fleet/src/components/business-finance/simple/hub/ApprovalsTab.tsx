/**
 * Expense Hub › Approvals (Stitch Screens 7, 8).
 * Everything waiting for approval (not date-bound, so it matches the amber count bubble and
 * the Overview "waiting for your approval" row). Approve posts the bill; Reject opens Screen 8.
 */
import React from 'react';
import { FileText, Loader2, Search, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useApproveExpenseDocument, useRejectExpenseDocument } from '../../../../hooks/useExpenseHub';
import type { ExpenseDocument } from '../../../../types/expenseHub';
import { bf, dayLabel, jmd } from '../bfUi';
import { CarsBox, CloseButton, HubDialog, ListError, Pill, PlateBox, RowsSkeleton, hub } from './hubParts';
import { isImageReceipt, receiptsOf } from './hubUi';
import { useActorName, useHubCars, useHubDocuments, type HubCar } from './hubData';

export const MIN_REASON = 8;

export function RejectDialog({
  doc,
  onClose,
  onDone,
}: {
  doc: ExpenseDocument;
  onClose: () => void;
  onDone: () => void;
}) {
  const reject = useRejectExpenseDocument();
  const [reason, setReason] = React.useState('');
  const ok = reason.trim().length >= MIN_REASON;
  const save = async () => {
    if (!ok) return;
    try {
      await reject.mutateAsync({ id: doc.id, reason: reason.trim() });
      toast.success('Expense rejected');
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not reject this expense');
    }
  };
  return (
    <HubDialog labelledBy="hub-reject-title" onClose={onClose} busy={reject.isPending} width="max-w-[560px]">
      <div className="flex items-start justify-between">
        <div className={`w-12 h-12 rounded-full flex items-center justify-center ${bf.tone.red}`}>
          <XCircle className="w-5 h-5" aria-hidden />
        </div>
        <CloseButton onClick={onClose} disabled={reject.isPending} />
      </div>
      <h2 id="hub-reject-title" className={`${bf.text} text-[22px] leading-[30px] font-semibold mt-4`}>Reject this expense?</h2>
      <p className={`${bf.body} ${bf.muted} mt-1`}>
        {doc.description}
        {doc.vendorName ? ` · ${doc.vendorName}` : ''} · {jmd(doc.netAmount, true)} · {dayLabel(doc.incurredDate)}
      </p>
      <label htmlFor="hub-reject-reason" className={`${hub.fieldLabel} mt-6`}>Why are you rejecting it?</label>
      <textarea
        id="hub-reject-reason"
        rows={4}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        className={`${hub.input} py-3`}
      />
      <p className={`${bf.small} ${bf.muted} mt-2`}>At least 8 characters. The person who added it will see this.</p>
      <div className="mt-6 flex justify-end gap-3">
        <button type="button" className={`${bf.btn} px-6`} onClick={onClose} disabled={reject.isPending}>Cancel</button>
        <button type="button" className={`${bf.btnDanger} px-7`} onClick={save} disabled={!ok || reject.isPending}>
          {reject.isPending ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null}
          Reject
        </button>
      </div>
    </HubDialog>
  );
}

function CarInfo({ doc, cars }: { doc: ExpenseDocument; cars: Map<string, HubCar> }) {
  const n = doc.allocations?.length || 0;
  if (n > 1) return <CarsBox count={n} />;
  if (n === 1) {
    const car = cars.get(doc.allocations[0].vehicleId);
    return (
      <span className="inline-flex items-center gap-3">
        <PlateBox plate={car?.plate || doc.allocations[0].vehicleId} />
        {car?.name ? <span className={`${bf.small} ${bf.text}`}>{car.name}</span> : null}
      </span>
    );
  }
  return null;
}

/** Small real thumbnail of the first receipt; a file tile for PDFs. Opens the receipt. */
function ReceiptThumb({ doc }: { doc: ExpenseDocument }) {
  const first = receiptsOf(doc)[0];
  if (!first) {
    return (
      <span className={`w-11 h-11 rounded-lg border border-dashed border-[#c7c4d8] dark:border-[#2a2a35] flex items-center justify-center ${bf.small} ${bf.muted}`} title="No receipt">
        —
      </span>
    );
  }
  return (
    <a
      href={first.url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`View receipt ${first.fileName}`}
      className="w-11 h-11 rounded-lg border border-[#c7c4d8] bg-[#f2f4f6] overflow-hidden flex items-center justify-center shrink-0 hover:border-[#4f46e5] dark:bg-[#1f1f2a] dark:border-[#2a2a35]"
    >
      {isImageReceipt(first) ? (
        <img src={first.url} alt="" loading="lazy" className="w-full h-full object-cover" />
      ) : (
        <FileText className={`w-5 h-5 ${bf.muted}`} aria-hidden />
      )}
    </a>
  );
}

export function ApprovalsTab({
  canAct,
  onOpenDetail,
  onChanged,
}: {
  canAct: boolean;
  onOpenDetail: (id: string) => void;
  onChanged: () => void;
}) {
  const approve = useApproveExpenseDocument();
  const carsQuery = useHubCars();
  const actorName = useActorName();
  const [searchInput, setSearchInput] = React.useState('');
  const [q, setQ] = React.useState('');
  const [category, setCategory] = React.useState('all');
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [rejecting, setRejecting] = React.useState<ExpenseDocument | null>(null);

  React.useEffect(() => {
    const t = setTimeout(() => setQ(searchInput.trim()), 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  const all = useHubDocuments({ status: 'submitted', limit: 500 });
  const searched = useHubDocuments({ status: 'submitted', q, limit: 500 }, Boolean(q));
  const list = q ? searched : all;
  const cars = React.useMemo(() => new Map((carsQuery.data || []).map((c) => [c.id, c])), [carsQuery.data]);

  const waitingItems = all.data?.items || [];
  const waitingTotal = all.data?.total ?? 0;
  const waitingAmount = waitingItems.reduce((s, d) => s + (Number(d.netAmount) || 0), 0);
  const categories = Array.from(new Set(waitingItems.map((d) => String(d.category)))).sort();
  const items = (list.data?.items || []).filter((d) => category === 'all' || String(d.category) === category);

  const runApprove = async (id: string) => {
    setBusyId(id);
    try {
      await approve.mutateAsync({ id });
      toast.success('Expense approved');
      onChanged();
    } catch (e) {
      // Separation of duties: the person who added a bill can't approve it.
      toast.error(e instanceof Error ? e.message : 'Could not approve this expense');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      {all.data ? (
        <p className={`text-[16px] leading-[24px] ${bf.text}`}>
          <span className="text-[#92400e] dark:text-[#fcd34d] font-semibold tabular-nums">{waitingTotal}</span>{' '}
          {waitingTotal === 1 ? 'expense waiting' : 'expenses waiting'} · {jmd(waitingAmount, true)}
        </p>
      ) : null}
      {!canAct ? (
        <p className={`${bf.small} ${bf.muted}`}>You can see this list. Approving needs approval access.</p>
      ) : null}

      <section className={`${bf.card} overflow-hidden`}>
        <div className={`p-4 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 border-b ${bf.divider}`}>
          <label className="relative block md:w-[420px]">
            <Search className={`absolute left-3.5 top-1/2 -translate-y-1/2 w-[18px] h-[18px] ${bf.muted}`} aria-hidden />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search vendor or description"
              aria-label="Search vendor or description"
              className={`${hub.input} pl-11`}
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Pill on={category === 'all'} onClick={() => setCategory('all')}>All</Pill>
            {categories.map((c) => (
              <Pill key={c} on={category === c} onClick={() => setCategory(c)}>{c}</Pill>
            ))}
          </div>
        </div>

        {list.isLoading ? (
          <RowsSkeleton rows={3} />
        ) : list.isError && !list.data ? (
          <ListError message="Couldn't load the approvals." onRetry={() => void list.refetch()} />
        ) : items.length === 0 ? (
          <p className={`px-6 py-10 text-center ${bf.body} ${bf.muted}`}>
            {q || category !== 'all' ? 'Nothing matches these filters.' : 'Nothing is waiting for approval.'}
          </p>
        ) : (
          <div className="divide-y divide-[#c7c4d8] dark:divide-[#2a2a35]">
            {items.map((d) => {
              const busy = busyId === d.id && approve.isPending;
              return (
                <div key={d.id} className="px-4 sm:px-6 py-5 flex flex-col lg:flex-row lg:items-center gap-4">
                  <button
                    type="button"
                    onClick={() => onOpenDetail(d.id)}
                    className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-[96px_minmax(0,1fr)] lg:grid-cols-[96px_minmax(0,1fr)_minmax(0,0.9fr)] items-center gap-x-4 gap-y-2 text-left min-h-[44px]"
                    aria-label={`Open ${d.description}`}
                  >
                    <span className={`${bf.small} ${bf.text}`}>{dayLabel(d.incurredDate)}</span>
                    <span className="min-w-0">
                      <span className={`block text-[17px] font-semibold ${bf.text} truncate`}>{d.description}</span>
                      <span className={`block ${bf.body} ${bf.muted} truncate`}>{d.vendorName || '—'}</span>
                    </span>
                    <span className="sm:col-start-2 lg:col-start-auto"><CarInfo doc={d} cars={cars} /></span>
                  </button>
                  <div className="flex items-center justify-between lg:justify-end gap-4">
                    <div className="text-left lg:text-right">
                      <p className={`text-[18px] font-semibold tabular-nums ${bf.text}`}>{jmd(d.netAmount, true)}</p>
                      <p className={`${bf.small} ${bf.muted}`}>Added by {actorName(d.createdBy)}</p>
                    </div>
                    <ReceiptThumb doc={d} />
                  </div>
                  {canAct ? (
                    <div className="grid grid-cols-2 lg:flex items-center gap-3">
                      <button type="button" className={`${bf.btnPrimary} px-5`} disabled={busy} onClick={() => void runApprove(d.id)}>
                        {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null}
                        Approve
                      </button>
                      <button type="button" className={`${hub.danger} sm:min-h-[44px] px-5`} disabled={busy} onClick={() => setRejecting(d)}>
                        Reject
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {rejecting ? (
        <RejectDialog
          doc={rejecting}
          onClose={() => setRejecting(null)}
          onDone={() => {
            setRejecting(null);
            onChanged();
          }}
        />
      ) : null}
    </div>
  );
}
