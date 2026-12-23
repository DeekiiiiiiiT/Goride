/**
 * Expense Hub › Approvals (Stitch file 13 phone screens 10, 36; desktop keeps its rows).
 * Everything waiting for approval (not date-bound, so it matches the amber count bubble and
 * the Overview "waiting for your approval" row). Approve posts the bill; Reject opens the Reject sheet.
 */
import React from 'react';
import { FileText, Loader2, XCircle, SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { useApproveExpenseDocument, useRejectExpenseDocument } from '../../../../hooks/useExpenseHub';
import type { ExpenseDocument } from '../../../../types/expenseHub';
import { dayLabel } from '../bfUi';
import { btn, BusyLabel, FailStrip, failReason, helpCls, IconCircle, jd, labelCls, MoneyPopup } from '../../bfLook';
import { cn } from '../../../ui/utils';
import { CarsBox, ListError, Pill, PlateBox, RowsSkeleton, hub } from './hubParts';
import { cardCls, ChoicePill, IconBtn, ink, quiet, SearchBox, tonalBtn } from './hubLook';
import { isImageReceipt, receiptsOf } from './hubUi';
import { useActorName, useHubCars, useHubDocuments, type HubCar } from './hubData';
import { BarIcon, PhoneActions, PhoneHelp, PhoneSearch, usePhoneFrame } from '../../../phone/PhoneFrame';
import { PhoneStats } from '../../../phone/PhoneStats';

export const MIN_REASON = 8;

/** Solid rose final confirm inside a danger pop-up. */
export const dangerSolid = cn(btn.danger, '!border-transparent !bg-[#e11d48] !text-white hover:!bg-[#be123c]');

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
  const [error, setError] = React.useState<string | null>(null);
  const ok = reason.trim().length >= MIN_REASON;
  const busy = reject.isPending;
  const save = async () => {
    if (!ok || busy) return;
    setError(null);
    try {
      await reject.mutateAsync({ id: doc.id, reason: reason.trim() });
      toast.success('Expense rejected');
      onDone();
    } catch (e) {
      setError(failReason(e) || "Couldn't reject this expense. Check your connection and try again.");
    }
  };
  return (
    <MoneyPopup
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      title="Reject this expense?"
      icon={
        <IconCircle tone="rose" size={48}>
          <XCircle className="h-5 w-5" />
        </IconCircle>
      }
      description={
        <>
          {doc.description}
          {doc.vendorName ? ` · ${doc.vendorName}` : ''} · {jd(doc.netAmount)} · {dayLabel(doc.incurredDate)} {String(doc.incurredDate).slice(0, 4)}
        </>
      }
      footer={
        <>
          <button type="button" className={cn(btn.secondary, 'w-full md:w-auto')} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={cn(dangerSolid, 'w-full md:w-auto')} onClick={() => void save()} disabled={!ok || busy}>
            <BusyLabel busy={busy} busyText="Rejecting…">
              Reject
            </BusyLabel>
          </button>
        </>
      }
    >
      <label htmlFor="hub-reject-reason" className={labelCls}>
        Why are you rejecting it?
      </label>
      <textarea
        id="hub-reject-reason"
        rows={4}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        aria-describedby="hub-reject-help"
        className={cn(hub.input, 'py-3')}
      />
      <p id="hub-reject-help" className={helpCls}>
        At least 8 characters. The person who added it will see this.
      </p>
      {error ? (
        <div className="mt-4">
          <FailStrip onRetry={() => void save()}>{error}</FailStrip>
        </div>
      ) : null}
    </MoneyPopup>
  );
}

function CarInfo({ doc, cars }: { doc: ExpenseDocument; cars: Map<string, HubCar> }) {
  const n = doc.allocations?.length || 0;
  if (n > 1) return <CarsBox count={n} />;
  if (n === 1) {
    const car = cars.get(doc.allocations[0].vehicleId);
    return (
      <span className="inline-flex items-center gap-2">
        <PlateBox plate={car?.plate || doc.allocations[0].vehicleId} />
        {car?.name ? <span className={cn('text-[14px]', ink)}>{car.name}</span> : null}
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
      <span
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-dashed border-[#d7dbe8] text-[13px] text-[#64748b] dark:border-slate-600"
        title="No receipt"
      >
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
      className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#d7dbe8] bg-[#f5f6fe] hover:border-[#4f46e5] dark:border-slate-600 dark:bg-slate-800"
    >
      {isImageReceipt(first) ? (
        <img src={first.url} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <FileText className="h-5 w-5 text-[#4f46e5]" aria-hidden />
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
  const onPhone = usePhoneFrame() !== null;
  const carsQuery = useHubCars();
  const actorName = useActorName();
  const [searchInput, setSearchInput] = React.useState('');
  const [q, setQ] = React.useState('');
  const [category, setCategory] = React.useState('all');
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [rejecting, setRejecting] = React.useState<ExpenseDocument | null>(null);
  const [filtersOpen, setFiltersOpen] = React.useState(false);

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
      toast.error(failReason(e) || "Couldn't approve this expense. Check your connection and try again.");
    } finally {
      setBusyId(null);
    }
  };

  const filtered = Boolean(q) || category !== 'all';
  const clearAll = () => {
    setCategory('all');
    setSearchInput('');
    setQ('');
  };

  const stateBlock = list.isLoading ? (
    <div className={cn(cardCls, 'overflow-hidden lg:rounded-none lg:border-0 lg:shadow-none')} role="status" aria-label="Loading approvals…">
      <span className="sr-only">Loading approvals…</span>
      <RowsSkeleton rows={3} />
    </div>
  ) : list.isError && !list.data ? (
    <div className={cn(cardCls, 'lg:rounded-none lg:border-0 lg:shadow-none')}>
      <ListError message="Couldn't load the approvals." onRetry={() => void list.refetch()} />
    </div>
  ) : items.length === 0 ? (
    <div className={cn(cardCls, 'flex flex-col items-center gap-3 px-6 py-10 text-center lg:rounded-none lg:border-0 lg:shadow-none')}>
      <p className={cn('text-[15px]', quiet)}>{filtered ? 'Nothing matches these filters.' : 'Nothing is waiting for approval.'}</p>
      {filtered ? (
        <button type="button" className={btn.secondary} onClick={clearAll}>
          Clear search and filters
        </button>
      ) : null}
    </div>
  ) : null;

  const actions = (d: ExpenseDocument, busy: boolean, wide: boolean) =>
    canAct ? (
      <div className={cn('grid grid-cols-2 gap-3', !wide && 'shrink-0 lg:flex lg:items-center')}>
        <button type="button" className={cn(tonalBtn, '!px-5')} disabled={busy} onClick={() => void runApprove(d.id)}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
          Approve
        </button>
        <button type="button" className={cn(hub.danger, '!px-5')} disabled={busy} onClick={() => setRejecting(d)}>
          Reject
        </button>
      </div>
    ) : null;

  return (
    <div className="space-y-4">
      {all.data ? (
        <PhoneStats
          items={[
            { label: waitingTotal === 1 ? 'Expense waiting' : 'Expenses waiting', value: waitingTotal, tone: waitingTotal ? 'warn' : undefined },
            { label: 'Total', value: jd(waitingAmount) },
          ]}
        >
        <p className={cn('text-[16px] leading-6', ink)}>
          <span className="font-bold tabular-nums text-[#b45309] dark:text-amber-300">{waitingTotal}</span>{' '}
          {waitingTotal === 1 ? 'expense waiting' : 'expenses waiting'} · <span className="tabular-nums">{jd(waitingAmount)}</span>
        </p>
        </PhoneStats>
      ) : null}
      {!canAct ? (
        <PhoneHelp text="You can see this list. Approving needs approval access.">
          <p className={cn('text-[13px]', quiet)}>You can see this list. Approving needs approval access.</p>
        </PhoneHelp>
      ) : null}

      {/* Phone + tablet (Stitch screen 10): search + Category sheet, one card per bill */}
      <section className="space-y-4 lg:hidden">
        <PhoneSearch value={searchInput} onChange={setSearchInput} label="Search vendor or description">
        <div className="flex items-center gap-2.5">
          <SearchBox value={searchInput} onChange={setSearchInput} placeholder="Search vendor or description" />
          <IconBtn kind="filter" label="Filter by category" dot={category !== 'all'} onClick={() => setFiltersOpen(true)} />
        </div>
        </PhoneSearch>
        <PhoneActions>
          <BarIcon label="Filter by category" icon={SlidersHorizontal} dot={category !== 'all'} aria-haspopup="dialog" onClick={() => setFiltersOpen(true)} />
        </PhoneActions>
        {stateBlock ?? (
          <div className="space-y-4 max-md:space-y-3">
            {items.map((d) => {
              const busy = busyId === d.id && approve.isPending;
              if (onPhone) {
                const n = d.allocations?.length || 0;
                const car = n > 1 ? `${n} cars` : n === 1 ? cars.get(d.allocations[0].vehicleId)?.plate : '';
                return (
                  <article key={d.id} className={cn(cardCls, 'space-y-2 !rounded-[20px] p-3')}>
                    <div className="flex items-center gap-3">
                      <ReceiptThumb doc={d} />
                      <button type="button" onClick={() => onOpenDetail(d.id)} className="flex min-h-12 min-w-0 flex-1 items-center gap-3 text-left" aria-label={`Open ${d.description}`}>
                        <span className="min-w-0 flex-1">
                          <span className={cn('block break-words text-[15px] font-semibold leading-5', ink)}>{d.description}</span>
                          <span className={cn('block text-[13px] leading-[18px]', quiet)}>{[d.vendorName, dayLabel(d.incurredDate), car].filter(Boolean).join(' · ')}</span>
                          <span className={cn('block text-[13px] leading-[18px]', quiet)}>Added by {actorName(d.createdBy)}</span>
                        </span>
                        <span className={cn('shrink-0 text-[15px] font-bold tabular-nums', ink)}>{jd(d.netAmount)}</span>
                      </button>
                    </div>
                    {actions(d, busy, true)}
                  </article>
                );
              }
              return (
                <article key={d.id} className={cn(cardCls, 'space-y-4 p-5')}>
                  <div className="flex items-start justify-between gap-3">
                    <button type="button" onClick={() => onOpenDetail(d.id)} className="min-h-[44px] min-w-0 flex-1 text-left" aria-label={`Open ${d.description}`}>
                      <span className={cn('block text-[13px]', quiet)}>{dayLabel(d.incurredDate)}</span>
                      <span className={cn('mt-1 block text-[17px] font-semibold leading-6', ink)}>{d.description}</span>
                      <span className={cn('block text-[14px]', quiet)}>{d.vendorName || '—'}</span>
                    </button>
                    <ReceiptThumb doc={d} />
                  </div>
                  <CarInfo doc={d} cars={cars} />
                  <div>
                    <p className={cn('text-[18px] font-semibold tabular-nums', ink)}>{jd(d.netAmount)}</p>
                    <p className={cn('text-[13px]', quiet)}>Added by {actorName(d.createdBy)}</p>
                  </div>
                  {actions(d, busy, true)}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Desktop (same layout as before): one card with toolbar + rows */}
      <section className={cn(cardCls, 'hidden overflow-hidden lg:block')}>
        <div className="flex flex-row items-center justify-between gap-4 border-b border-[#f0f2f8] p-6 dark:border-slate-800">
          <SearchBox value={searchInput} onChange={setSearchInput} placeholder="Search vendor or description" className="max-w-[420px]" />
          <div className="flex flex-wrap items-center gap-2">
            <Pill on={category === 'all'} onClick={() => setCategory('all')}>
              All
            </Pill>
            {categories.map((c) => (
              <Pill key={c} on={category === c} onClick={() => setCategory(c)}>
                {c}
              </Pill>
            ))}
          </div>
        </div>
        {stateBlock ?? (
          <div className="divide-y divide-[#f0f2f8] dark:divide-slate-800">
            {items.map((d) => {
              const busy = busyId === d.id && approve.isPending;
              return (
                <div key={d.id} className="flex items-center gap-4 px-6 py-5">
                  <button
                    type="button"
                    onClick={() => onOpenDetail(d.id)}
                    className="grid min-h-[44px] min-w-0 flex-1 grid-cols-[96px_minmax(0,1fr)_minmax(0,0.9fr)] items-center gap-x-4 gap-y-2 text-left"
                    aria-label={`Open ${d.description}`}
                  >
                    <span className={cn('text-[13px]', ink)}>{dayLabel(d.incurredDate)}</span>
                    <span className="min-w-0">
                      <span className={cn('block truncate text-[17px] font-semibold', ink)}>{d.description}</span>
                      <span className={cn('block truncate text-[14px]', quiet)}>{d.vendorName || '—'}</span>
                    </span>
                    <span>
                      <CarInfo doc={d} cars={cars} />
                    </span>
                  </button>
                  <div className="flex items-center justify-end gap-4">
                    <div className="text-right">
                      <p className={cn('text-[18px] font-semibold tabular-nums', ink)}>{jd(d.netAmount)}</p>
                      <p className={cn('text-[13px]', quiet)}>Added by {actorName(d.createdBy)}</p>
                    </div>
                    <ReceiptThumb doc={d} />
                  </div>
                  {actions(d, busy, false)}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Phone Category sheet */}
      <MoneyPopup
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        title="Category"
        footer={
          <>
            <button type="button" className={cn(btn.secondary, 'w-full md:w-auto')} onClick={() => setCategory('all')} disabled={category === 'all'}>
              Clear filters
            </button>
            <button type="button" className={cn(btn.primary, 'w-full md:w-auto')} onClick={() => setFiltersOpen(false)}>
              Show approvals
            </button>
          </>
        }
      >
        <div className="flex flex-wrap gap-2">
          <ChoicePill on={category === 'all'} onClick={() => setCategory('all')}>
            All
          </ChoicePill>
          {categories.map((c) => (
            <ChoicePill key={c} on={category === c} onClick={() => setCategory(c)}>
              {c}
            </ChoicePill>
          ))}
        </div>
      </MoneyPopup>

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
